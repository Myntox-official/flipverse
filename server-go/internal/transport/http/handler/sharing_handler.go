package handler

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"net"
	"net/http"
	"strings"
	"sync"
	"time"

	"flipbook/server-go/internal/apperr"
	"flipbook/server-go/internal/config"
	"flipbook/server-go/internal/domain"
	"flipbook/server-go/internal/platform/clerk"
	"flipbook/server-go/internal/platform/r2"
	"flipbook/server-go/internal/repository"
	"flipbook/server-go/internal/transport/http/httpx"
	"flipbook/server-go/internal/util"
	"github.com/go-chi/chi/v5"
)

// SharingHandler serves unified polymorphic sharing endpoints (/api/shares) for ebooks, chapters, and collections.
type SharingHandler struct {
	cfg               config.Config
	repo              *repository.SharingRepo
	mediaVault        *MediaVaultHandler
	r2                *r2.Client
	shareCookieSecret string
	passcodeMu        sync.Mutex
	passcodeFailures  map[string][]time.Time
}

// SetMediaVault attaches the optional MediaVaultHandler for resolving public share editor media URLs.
func (h *SharingHandler) SetMediaVault(mv *MediaVaultHandler) {
	h.mediaVault = mv
}

// SetR2Client attaches the optional R2 client for signing public share cover/page/PDF URLs.
func (h *SharingHandler) SetR2Client(client *r2.Client) {
	h.r2 = client
}

// NewSharingHandler constructs a SharingHandler.
func NewSharingHandler(cfg config.Config, repo *repository.SharingRepo) *SharingHandler {
	secret := util.RandomHex(32)
	if cfg.ShareCookieSecret != "" {
		secret = util.HMACSignBase64URL("share-cookie-v1", cfg.ShareCookieSecret)
	} else if cfg.ClerkSecretKey != "" {
		secret = util.HMACSignBase64URL("share-cookie-v1", cfg.ClerkSecretKey)
	}
	return &SharingHandler{
		cfg:               cfg,
		repo:              repo,
		shareCookieSecret: secret,
		passcodeFailures:  make(map[string][]time.Time),
	}
}

func (h *SharingHandler) signCookie(token string) string {
	mac := hmac.New(sha256.New, []byte(h.shareCookieSecret))
	_, _ = mac.Write([]byte("share:" + token))
	return base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
}

func (h *SharingHandler) hasValidPasscodeCookie(r *http.Request, token string) bool {
	c, err := r.Cookie("fv_share_" + token)
	if err != nil {
		return false
	}
	return hmac.Equal([]byte(c.Value), []byte(h.signCookie(token)))
}

func (h *SharingHandler) List(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	rType := domain.ShareResourceType(strings.TrimSpace(r.URL.Query().Get("resourceType")))
	rID := strings.TrimSpace(r.URL.Query().Get("resourceId"))
	orgID := strings.TrimSpace(r.Header.Get("x-org-id"))
	links, err := h.repo.ListForResource(r.Context(), id.ClerkUserID, orgID, rType, rID)
	if err != nil {
		return err
	}
	quota := h.repo.QuotaInfo(r.Context(), id.ClerkUserID, orgID)
	httpx.WriteJSON(w, http.StatusOK, map[string]any{
		"shareLinks": links,
		"shareQuota": quota,
	})
	return nil
}

func (h *SharingHandler) Create(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	body, err := httpx.DecodeJSON[struct {
		ResourceType        string   `json:"resourceType"`
		ResourceID          string   `json:"resourceId"`
		Label               string   `json:"label"`
		AccessMode          string   `json:"accessMode"`
		Passcode            string   `json:"passcode"`
		AllowDownload       *bool    `json:"allowDownload"`
		AllowPrint          *bool    `json:"allowPrint"`
		AllowEmbed          *bool    `json:"allowEmbed"`
		AllowedEmbedOrigins []string `json:"allowedEmbedOrigins"`
		IncludeSubfolders   bool     `json:"includeSubfolders"`
		ChapterStartPage    *int     `json:"chapterStartPage"`
		ChapterEndPage      *int     `json:"chapterEndPage"`
		AllowedEmails       []string `json:"allowedEmails"`
		ExpiresInHours      *int     `json:"expiresInHours"`
		MaxViews            *int     `json:"maxViews"`
	}](w, r, h.cfg.MaxBodyBytes, true)
	if err != nil {
		return err
	}

	allowDL := true
	if body.AllowDownload != nil {
		allowDL = *body.AllowDownload
	}
	allowPrint := true
	if body.AllowPrint != nil {
		allowPrint = *body.AllowPrint
	}
	allowEmbed := false
	if body.AllowEmbed != nil {
		allowEmbed = *body.AllowEmbed
	}
	var expiresAt *time.Time
	if body.ExpiresInHours != nil && *body.ExpiresInHours > 0 {
		t := time.Now().UTC().Add(time.Duration(*body.ExpiresInHours) * time.Hour)
		expiresAt = &t
	}

	link, err := h.repo.Create(r.Context(), repository.CreateShareInput{
		UserID:              id.ClerkUserID,
		OrgID:               strings.TrimSpace(r.Header.Get("x-org-id")),
		ResourceType:        domain.ShareResourceType(strings.TrimSpace(body.ResourceType)),
		ResourceID:          strings.TrimSpace(body.ResourceID),
		Label:               body.Label,
		AccessMode:          domain.ShareAccessMode(strings.TrimSpace(body.AccessMode)),
		Passcode:            body.Passcode,
		AllowDownload:       allowDL,
		AllowPrint:          allowPrint,
		AllowEmbed:          allowEmbed,
		AllowedEmbedOrigins: body.AllowedEmbedOrigins,
		IncludeSubfolders:   body.IncludeSubfolders,
		ChapterStartPage:    body.ChapterStartPage,
		ChapterEndPage:      body.ChapterEndPage,
		AllowedEmails:       body.AllowedEmails,
		ExpiresAt:           expiresAt,
		MaxViews:            body.MaxViews,
	})
	if err != nil {
		return err
	}
	httpx.WriteJSON(w, http.StatusCreated, map[string]any{
		"shareLink":  link,
		"shareToken": link.Token,
		"shareUrl":   "/s/" + link.Token,
	})
	return nil
}

func (h *SharingHandler) Update(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	linkID := chi.URLParam(r, "linkId")
	if !util.IsUUID(linkID) {
		return apperr.BadRequest("Invalid share link ID.")
	}
	body, err := httpx.DecodeJSON[struct {
		Label               *string  `json:"label"`
		AccessMode          *string  `json:"accessMode"`
		Passcode            *string  `json:"passcode"`
		AllowDownload       *bool    `json:"allowDownload"`
		AllowPrint          *bool    `json:"allowPrint"`
		AllowEmbed          *bool    `json:"allowEmbed"`
		AllowedEmbedOrigins []string `json:"allowedEmbedOrigins"`
		AllowedEmails       []string `json:"allowedEmails"`
		IncludeSubfolders   *bool    `json:"includeSubfolders"`
		ExpiresInHours      *int     `json:"expiresInHours"`
		MaxViews            *int     `json:"maxViews"`
	}](w, r, h.cfg.MaxBodyBytes, true)
	if err != nil {
		return err
	}

	var modePtr *domain.ShareAccessMode
	if body.AccessMode != nil {
		m := domain.ShareAccessMode(strings.TrimSpace(*body.AccessMode))
		modePtr = &m
	}
	var expPtr *time.Time
	clearExp := false
	if body.ExpiresInHours != nil {
		if *body.ExpiresInHours <= 0 {
			clearExp = true
		} else {
			t := time.Now().UTC().Add(time.Duration(*body.ExpiresInHours) * time.Hour)
			expPtr = &t
		}
	}
	clearMaxViews := body.MaxViews != nil && *body.MaxViews <= 0

	updated, err := h.repo.Update(r.Context(), id.ClerkUserID, strings.TrimSpace(r.Header.Get("x-org-id")), linkID, repository.UpdateShareInput{
		Label:                  body.Label,
		AccessMode:             modePtr,
		Passcode:               body.Passcode,
		AllowDownload:          body.AllowDownload,
		AllowPrint:             body.AllowPrint,
		AllowEmbed:             body.AllowEmbed,
		AllowedEmbedOrigins:    body.AllowedEmbedOrigins,
		HasAllowedEmbedOrigins: body.AllowedEmbedOrigins != nil,
		AllowedEmails:          body.AllowedEmails,
		HasAllowedEmails:       body.AllowedEmails != nil,
		IncludeSubfolders:      body.IncludeSubfolders,
		ExpiresAt:              expPtr,
		ClearExpiresAt:         clearExp,
		MaxViews:               body.MaxViews,
		ClearMaxViews:          clearMaxViews,
	})
	if err != nil {
		return err
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"shareLink": updated})
	return nil
}

func (h *SharingHandler) Revoke(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	linkID := chi.URLParam(r, "linkId")
	if !util.IsUUID(linkID) {
		return apperr.BadRequest("Invalid share link ID.")
	}
	if err := h.repo.Revoke(r.Context(), id.ClerkUserID, strings.TrimSpace(r.Header.Get("x-org-id")), linkID); err != nil {
		return err
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"revoked": true})
	return nil
}

func (h *SharingHandler) Rotate(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	linkID := chi.URLParam(r, "linkId")
	if !util.IsUUID(linkID) {
		return apperr.BadRequest("Invalid share link ID.")
	}
	updated, err := h.repo.Rotate(r.Context(), id.ClerkUserID, strings.TrimSpace(r.Header.Get("x-org-id")), linkID)
	if err != nil {
		return err
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"shareLink": updated})
	return nil
}

func (h *SharingHandler) AddInvite(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	linkID := chi.URLParam(r, "linkId")
	if !util.IsUUID(linkID) {
		return apperr.BadRequest("Invalid share link ID.")
	}
	body, err := httpx.DecodeJSON[struct {
		Email string `json:"email"`
	}](w, r, h.cfg.MaxBodyBytes, true)
	if err != nil {
		return err
	}
	updated, err := h.repo.AddInvite(r.Context(), id.ClerkUserID, strings.TrimSpace(r.Header.Get("x-org-id")), linkID, body.Email)
	if err != nil {
		return err
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"shareLink": updated})
	return nil
}

func (h *SharingHandler) RemoveInvite(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	linkID := chi.URLParam(r, "linkId")
	if !util.IsUUID(linkID) {
		return apperr.BadRequest("Invalid share link ID.")
	}
	email := strings.TrimSpace(chi.URLParam(r, "email"))
	updated, err := h.repo.RemoveInvite(r.Context(), id.ClerkUserID, strings.TrimSpace(r.Header.Get("x-org-id")), linkID, email)
	if err != nil {
		return err
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"shareLink": updated})
	return nil
}

func shareClientIP(r *http.Request) string {
	if xff := strings.TrimSpace(r.Header.Get("X-Forwarded-For")); xff != "" {
		if first, _, ok := strings.Cut(xff, ","); ok {
			return strings.TrimSpace(first)
		}
		return xff
	}
	host, _, err := net.SplitHostPort(strings.TrimSpace(r.RemoteAddr))
	if err == nil && host != "" {
		return host
	}
	return strings.TrimSpace(r.RemoteAddr)
}

func (h *SharingHandler) passcodeRateKey(r *http.Request, tok string) string {
	return shareClientIP(r) + "|" + tok
}

func (h *SharingHandler) checkPasscodeRateLimit(r *http.Request, tok string) error {
	key := h.passcodeRateKey(r, tok)
	cutoff := time.Now().UTC().Add(-15 * time.Minute)
	h.passcodeMu.Lock()
	defer h.passcodeMu.Unlock()
	list := h.passcodeFailures[key]
	kept := list[:0]
	for _, ts := range list {
		if ts.After(cutoff) {
			kept = append(kept, ts)
		}
	}
	if len(kept) == 0 {
		delete(h.passcodeFailures, key)
		return nil
	}
	h.passcodeFailures[key] = kept
	if len(kept) >= 5 {
		return apperr.New(http.StatusTooManyRequests, "RATE_LIMITED", "Too many failed passcode attempts. Please wait 15 minutes and try again.")
	}
	return nil
}

func (h *SharingHandler) recordPasscodeFailure(r *http.Request, tok string) {
	key := h.passcodeRateKey(r, tok)
	now := time.Now().UTC()
	h.passcodeMu.Lock()
	defer h.passcodeMu.Unlock()
	h.passcodeFailures[key] = append(h.passcodeFailures[key], now)
}

func (h *SharingHandler) clearPasscodeFailures(r *http.Request, tok string) {
	key := h.passcodeRateKey(r, tok)
	h.passcodeMu.Lock()
	defer h.passcodeMu.Unlock()
	delete(h.passcodeFailures, key)
}

func (h *SharingHandler) setUnlockCookie(w http.ResponseWriter, tok string) {
	http.SetCookie(w, &http.Cookie{
		Name:     "fv_share_" + tok,
		Value:    h.signCookie(tok),
		Path:     "/",
		HttpOnly: true,
		Secure:   h.cfg.Env == "production",
		SameSite: http.SameSiteLaxMode,
		MaxAge:   3600 * 12,
	})
}

func (h *SharingHandler) ResolvePost(w http.ResponseWriter, r *http.Request) error {
	tok := chi.URLParam(r, "token")
	if tok == "" {
		tok = chi.URLParam(r, "shareToken")
	}
	return h.resolveWithPasscodeBody(w, r, tok)
}

func (h *SharingHandler) resolveWithPasscodeBody(w http.ResponseWriter, r *http.Request, tok string) error {
	passcodeVerified := h.hasValidPasscodeCookie(r, tok)
	if !passcodeVerified && r.ContentLength > 0 {
		body, err := httpx.DecodeJSON[struct {
			Passcode string `json:"passcode"`
			Password string `json:"password"`
		}](w, r, h.cfg.MaxBodyBytes, true)
		if err != nil {
			return err
		}
		cand := body.Passcode
		if cand == "" {
			cand = body.Password
		}
		if cand != "" {
			if err := h.checkPasscodeRateLimit(r, tok); err != nil {
				return err
			}
			if _, err := h.repo.Unlock(r.Context(), tok, cand); err != nil {
				h.recordPasscodeFailure(r, tok)
				return err
			}
			h.clearPasscodeFailures(r, tok)
			h.setUnlockCookie(w, tok)
			passcodeVerified = true
		}
	}
	id, _ := clerk.IdentityFromContext(r.Context())
	res, err := h.repo.Resolve(r.Context(), tok, id.ClerkUserID, id.Email, passcodeVerified)
	if err != nil {
		return err
	}
	if res.RequiresPasscode {
		return apperr.New(http.StatusUnauthorized, "PASSCODE_REQUIRED", "Passcode required to view this shared publication.")
	}
	h.applyPublicShareHeadersAndSanitize(w, r, &res)
	httpx.WriteJSON(w, http.StatusOK, res)
	return nil
}

func (h *SharingHandler) applyPublicShareHeadersAndSanitize(w http.ResponseWriter, r *http.Request, res *domain.ShareResolution) {
	// Never expose invited email roster to public visitors
	res.ShareLink.AllowedEmails = nil

	if res.ShareLink.AccessMode != domain.ShareAccessPublic {
		w.Header().Set("Cache-Control", "private, no-store")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("X-Robots-Tag", "noindex, nofollow")
	}
	if !res.ShareLink.AllowEmbed {
		w.Header().Set("X-Frame-Options", "DENY")
		w.Header().Set("Content-Security-Policy", "frame-ancestors 'none'")
	} else {
		w.Header().Del("X-Frame-Options")
		if len(res.ShareLink.AllowedEmbedOrigins) > 0 {
			w.Header().Set("Content-Security-Policy", "frame-ancestors 'self' "+strings.Join(res.ShareLink.AllowedEmbedOrigins, " "))
		} else {
			w.Header().Set("Content-Security-Policy", "frame-ancestors *")
		}
	}

	if res.Flipbook != nil {
		cleaned := sanitizePublicFlipbook(*res.Flipbook)
		resolveFlipbookR2AssetURLs(r.Context(), h.r2, h.cfg.R2BucketName, h.mediaVault, &cleaned)
		res.Flipbook = &cleaned
		if res.Flipbook.StyleConfig != nil {
			if ctrls, ok := res.Flipbook.StyleConfig["controls"].(map[string]any); ok {
				if showDL, ok := ctrls["showDownload"].(bool); ok {
					ctrls["showDownload"] = showDL && res.ShareLink.AllowDownload
				} else {
					ctrls["showDownload"] = res.ShareLink.AllowDownload
				}
				if showPr, ok := ctrls["showPrint"].(bool); ok {
					ctrls["showPrint"] = showPr && res.ShareLink.AllowPrint
				} else {
					ctrls["showPrint"] = res.ShareLink.AllowPrint
				}
			}
		}
	}
	for i := range res.Books {
		cleaned := sanitizePublicFlipbook(res.Books[i])
		resolveFlipbookR2AssetURLs(r.Context(), h.r2, h.cfg.R2BucketName, h.mediaVault, &cleaned)
		res.Books[i] = cleaned
	}
}

func (h *SharingHandler) Resolve(w http.ResponseWriter, r *http.Request) error {
	tok := chi.URLParam(r, "token")
	if tok == "" {
		tok = chi.URLParam(r, "shareToken")
	}
	id, _ := clerk.IdentityFromContext(r.Context())
	res, err := h.repo.Resolve(r.Context(), tok, id.ClerkUserID, id.Email, h.hasValidPasscodeCookie(r, tok))
	if err != nil {
		return err
	}
	h.applyPublicShareHeadersAndSanitize(w, r, &res)
	httpx.WriteJSON(w, http.StatusOK, res)
	return nil
}

func (h *SharingHandler) Unlock(w http.ResponseWriter, r *http.Request) error {
	tok := chi.URLParam(r, "token")
	if tok == "" {
		tok = chi.URLParam(r, "shareToken")
	}
	body, err := httpx.DecodeJSON[struct {
		Passcode string `json:"passcode"`
		Password string `json:"password"`
	}](w, r, h.cfg.MaxBodyBytes, true)
	if err != nil {
		return err
	}
	cand := body.Passcode
	if cand == "" {
		cand = body.Password
	}
	if err := h.checkPasscodeRateLimit(r, tok); err != nil {
		return err
	}
	if _, err := h.repo.Unlock(r.Context(), tok, cand); err != nil {
		h.recordPasscodeFailure(r, tok)
		return err
	}
	h.clearPasscodeFailures(r, tok)
	h.setUnlockCookie(w, tok)
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"unlocked": true})
	return nil
}
