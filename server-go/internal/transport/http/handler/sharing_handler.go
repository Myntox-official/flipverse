package handler

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"net/http"
	"strings"
	"time"

	"flipbook/server-go/internal/apperr"
	"flipbook/server-go/internal/config"
	"flipbook/server-go/internal/domain"
	"flipbook/server-go/internal/platform/clerk"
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
	shareCookieSecret string
}

// SetMediaVault attaches the optional MediaVaultHandler for resolving public share editor media URLs.
func (h *SharingHandler) SetMediaVault(mv *MediaVaultHandler) {
	h.mediaVault = mv
}

// NewSharingHandler constructs a SharingHandler.
func NewSharingHandler(cfg config.Config, repo *repository.SharingRepo) *SharingHandler {
	secret := util.RandomHex(32)
	if cfg.ShareCookieSecret != "" {
		secret = util.HMACSignBase64URL("share-cookie-v1", cfg.ShareCookieSecret)
	} else if cfg.ClerkSecretKey != "" {
		secret = util.HMACSignBase64URL("share-cookie-v1", cfg.ClerkSecretKey)
	}
	return &SharingHandler{cfg: cfg, repo: repo, shareCookieSecret: secret}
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
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"shareLinks": links})
	return nil
}

func (h *SharingHandler) Create(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	body, err := httpx.DecodeJSON[struct {
		ResourceType      string   `json:"resourceType"`
		ResourceID        string   `json:"resourceId"`
		Label             string   `json:"label"`
		AccessMode        string   `json:"accessMode"`
		Passcode          string   `json:"passcode"`
		AllowDownload     *bool    `json:"allowDownload"`
		AllowPrint        *bool    `json:"allowPrint"`
		IncludeSubfolders bool     `json:"includeSubfolders"`
		ChapterStartPage  *int     `json:"chapterStartPage"`
		ChapterEndPage    *int     `json:"chapterEndPage"`
		AllowedEmails     []string `json:"allowedEmails"`
		ExpiresInHours    *int     `json:"expiresInHours"`
		MaxViews          *int     `json:"maxViews"`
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
	var expiresAt *time.Time
	if body.ExpiresInHours != nil && *body.ExpiresInHours > 0 {
		t := time.Now().UTC().Add(time.Duration(*body.ExpiresInHours) * time.Hour)
		expiresAt = &t
	}

	link, err := h.repo.Create(r.Context(), repository.CreateShareInput{
		UserID:            id.ClerkUserID,
		OrgID:             strings.TrimSpace(r.Header.Get("x-org-id")),
		ResourceType:      domain.ShareResourceType(strings.TrimSpace(body.ResourceType)),
		ResourceID:        strings.TrimSpace(body.ResourceID),
		Label:             body.Label,
		AccessMode:        domain.ShareAccessMode(strings.TrimSpace(body.AccessMode)),
		Passcode:          body.Passcode,
		AllowDownload:     allowDL,
		AllowPrint:        allowPrint,
		IncludeSubfolders: body.IncludeSubfolders,
		ChapterStartPage:  body.ChapterStartPage,
		ChapterEndPage:    body.ChapterEndPage,
		AllowedEmails:     body.AllowedEmails,
		ExpiresAt:         expiresAt,
		MaxViews:          body.MaxViews,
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
		Label             *string `json:"label"`
		AccessMode        *string `json:"accessMode"`
		Passcode          *string `json:"passcode"`
		AllowDownload     *bool   `json:"allowDownload"`
		AllowPrint        *bool   `json:"allowPrint"`
		IncludeSubfolders *bool   `json:"includeSubfolders"`
		ExpiresInHours    *int    `json:"expiresInHours"`
		MaxViews          *int    `json:"maxViews"`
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
		Label:             body.Label,
		AccessMode:        modePtr,
		Passcode:          body.Passcode,
		AllowDownload:     body.AllowDownload,
		AllowPrint:        body.AllowPrint,
		IncludeSubfolders: body.IncludeSubfolders,
		ExpiresAt:         expPtr,
		ClearExpiresAt:    clearExp,
		MaxViews:          body.MaxViews,
		ClearMaxViews:     clearMaxViews,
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
	if res.Flipbook != nil {
		cleaned := sanitizePublicFlipbook(*res.Flipbook)
		res.Flipbook = &cleaned
		if res.Flipbook.StyleConfig != nil {
			if h.mediaVault != nil {
				resolveEditorMediaRefs(r.Context(), h.mediaVault, res.Flipbook.StyleConfig, true)
			}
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
	if _, err := h.repo.Unlock(r.Context(), tok, cand); err != nil {
		return err
	}
	http.SetCookie(w, &http.Cookie{
		Name:     "fv_share_" + tok,
		Value:    h.signCookie(tok),
		Path:     "/",
		HttpOnly: true,
		Secure:   h.cfg.Env == "production",
		SameSite: http.SameSiteLaxMode,
		MaxAge:   3600 * 12,
	})
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"unlocked": true})
	return nil
}
