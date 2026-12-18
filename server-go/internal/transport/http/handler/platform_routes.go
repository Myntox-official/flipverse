package handler

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"sync"
	"time"

	"flipbook/server-go/internal/apperr"
	"flipbook/server-go/internal/config"
	"flipbook/server-go/internal/domain"
	"flipbook/server-go/internal/platform/clerk"
	"flipbook/server-go/internal/platform/postgres"
	"flipbook/server-go/internal/repository"
	"flipbook/server-go/internal/transport/http/httpx"
	"flipbook/server-go/internal/util"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

// PlatformHandler serves Plans, Turnstile, Workers AI, Analytics (pgx.Batch), Jobs, Share links, Developer API, Custom Domains, and Razorpay Billing.
// ponytail: jobs/shareLinks/grants/apiKeys/webhooks/domains use single-instance in-memory maps unless persisted to Neon tables.
type PlatformHandler struct {
	cfg               config.Config
	txm               *postgres.TxManager
	repo              *repository.FlipbookRepo
	mediaVault        *MediaVaultHandler
	httpClient        *http.Client
	outboundClient    *http.Client
	shareCookieSecret string

	mu               sync.RWMutex
	jobs             map[string]map[string]any
	analytics        []map[string]any
	shareLinks       map[string]map[string]any
	grants           map[string][]map[string]any
	apiKeys          map[string]map[string]any
	webhooks         map[string]map[string]any
	domains          map[string]map[string]any
	passcodeMu       sync.Mutex
	passcodeFailures map[string][]time.Time
}

// SetMediaVault attaches the optional MediaVaultHandler for resolving public share editor media URLs.
func (h *PlatformHandler) SetMediaVault(mv *MediaVaultHandler) {
	h.mediaVault = mv
}

// NewPlatformHandler constructs a PlatformHandler.
func NewPlatformHandler(cfg config.Config, txm *postgres.TxManager, repo *repository.FlipbookRepo) *PlatformHandler {
	shareSecret := util.RandomHex(32)
	if cfg.ShareCookieSecret != "" {
		shareSecret = util.HMACSignBase64URL("share-cookie-v1", cfg.ShareCookieSecret)
	}
	return &PlatformHandler{
		cfg:               cfg,
		txm:               txm,
		repo:              repo,
		httpClient:        util.SharedHTTPClient(10 * time.Second),
		outboundClient:    util.SafeOutboundHTTPClient(10*time.Second, cfg.Env == "production"),
		shareCookieSecret: shareSecret,
		jobs:              make(map[string]map[string]any),
		shareLinks:        make(map[string]map[string]any),
		grants:            make(map[string][]map[string]any),
		apiKeys:           make(map[string]map[string]any),
		webhooks:          make(map[string]map[string]any),
		domains:           make(map[string]map[string]any),
		passcodeFailures:  make(map[string][]time.Time),
	}
}

func (h *PlatformHandler) GetPlans(w http.ResponseWriter, _ *http.Request) error {
	w.Header().Set("Cache-Control", "public, max-age=300, stale-while-revalidate=600")
	zero, standardLimit := 0, domain.StandardDailyShareLimit
	httpx.WriteJSON(w, http.StatusOK, map[string]any{
		"free":       map[string]any{"tier": "free", "name": "Free", "priceMonthly": 0, "priceAnnual": 0, "flipbookLimit": 3, "dailyShareLimit": &zero, "storageLimitMB": 1024, "removeWatermark": false, "customLogo": false, "passwordProtection": false, "analytics": false, "leadCapture": false, "customDomain": false},
		"standard":   map[string]any{"tier": "standard", "name": "Standard", "priceMonthly": 19, "priceAnnual": 15, "flipbookLimit": -1, "dailyShareLimit": &standardLimit, "storageLimitMB": 25600, "removeWatermark": true, "customLogo": true, "passwordProtection": true, "analytics": true, "leadCapture": false, "customDomain": false},
		"enterprise": map[string]any{"tier": "enterprise", "name": "Enterprise", "priceMonthly": 49, "priceAnnual": 39, "flipbookLimit": -1, "dailyShareLimit": nil, "storageLimitMB": 256000, "removeWatermark": true, "customLogo": true, "passwordProtection": true, "analytics": true, "leadCapture": true, "customDomain": true},
	})
	return nil
}

func (h *PlatformHandler) PostVerifyTurnstile(w http.ResponseWriter, r *http.Request) error {
	body, err := httpx.DecodeJSON[struct {
		Token string `json:"token"`
	}](w, r, h.cfg.MaxBodyBytes, true)
	if err != nil {
		return err
	}
	if h.cfg.TurnstileSecretKey == "" {
		if h.cfg.Env == "production" {
			httpx.WriteJSON(w, http.StatusOK, map[string]any{"success": false, "error": "Turnstile verification is not configured."})
			return nil
		}
		httpx.WriteJSON(w, http.StatusOK, map[string]any{"success": true})
		return nil
	}
	form := url.Values{}
	form.Set("secret", h.cfg.TurnstileSecretKey)
	form.Set("response", strings.TrimSpace(body.Token))
	if r.RemoteAddr != "" {
		form.Set("remoteip", r.RemoteAddr)
	}
	resp, err := h.httpClient.PostForm("https://challenges.cloudflare.com/turnstile/v0/siteverify", form)
	if err != nil {
		httpx.WriteJSON(w, http.StatusOK, map[string]any{"success": false, "error": "Verification service error"})
		return nil
	}
	defer resp.Body.Close()
	var cf struct {
		Success    bool     `json:"success"`
		ErrorCodes []string `json:"error-codes"`
	}
	if decErr := json.NewDecoder(resp.Body).Decode(&cf); decErr != nil {
		httpx.WriteJSON(w, http.StatusOK, map[string]any{"success": false, "error": "Invalid verification response"})
		return nil
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"success": cf.Success, "error": strings.Join(cf.ErrorCodes, ", ")})
	return nil
}

// Analytics with pgx.Batch bulk insert (eliminates N+1 inserts)
func (h *PlatformHandler) PostAnalyticsIngest(w http.ResponseWriter, r *http.Request) error {
	body, err := httpx.DecodeJSON[struct {
		FlipbookID string `json:"flipbookId"`
		Event      string `json:"event"`
		PageNumber int    `json:"pageNumber"`
		Device     string `json:"device"`
	}](w, r, h.cfg.MaxBodyBytes, false)
	if err != nil || !util.IsUUID(body.FlipbookID) {
		return apperr.BadRequest("valid flipbookId UUID is required.")
	}
	switch body.Event {
	case "", "view", "page_turn", "download", "print", "share", "lead_submit", "ai_chat":
	default:
		return apperr.BadRequest("invalid analytics event type.")
	}
	if body.Event == "" {
		body.Event = "view"
	}
	if body.PageNumber < 1 {
		body.PageNumber = 1
	}
	switch body.Device {
	case "", "desktop", "mobile", "tablet":
	default:
		body.Device = "desktop"
	}
	if body.Device == "" {
		body.Device = "desktop"
	}
	if _, authed := clerk.IdentityFromContext(r.Context()); !authed && h.repo != nil {
		if fb, fErr := h.repo.GetByIDOrSlug(r.Context(), body.FlipbookID); fErr == nil {
			if fb.Visibility == "private" || fb.PublishStatus == "draft" {
				return apperr.NotFound("Flipbook not found.")
			}
		}
	}
	evt := map[string]any{
		"id": util.NewUUIDv4(), "flipbookId": body.FlipbookID, "event": body.Event,
		"pageNumber": body.PageNumber, "device": body.Device, "timestamp": time.Now().UTC().Format(time.RFC3339Nano),
	}
	h.mu.Lock()
	if len(h.analytics) >= 10000 {
		h.analytics = h.analytics[len(h.analytics)-9999:]
	}
	h.analytics = append(h.analytics, evt)
	n := len(h.analytics)
	h.mu.Unlock()
	httpx.WriteJSON(w, http.StatusAccepted, map[string]any{"queued": true, "buffered": n})
	return nil
}

func (h *PlatformHandler) PostAnalyticsFlush(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	if !slices.Contains(h.cfg.AdminUserIDs, id.ClerkUserID) {
		return apperr.Forbidden(apperr.CodeForbidden, "Admin privileges required to flush analytics batches.")
	}
	h.mu.Lock()
	batchItems := h.analytics
	h.analytics = nil
	h.mu.Unlock()

	if conn := h.txm.Conn(r.Context()); conn != nil && len(batchItems) > 0 {
		batch := &pgx.Batch{}
		for _, evt := range batchItems {
			batch.Queue(`INSERT INTO public.analytics_events (id, flipbook_id, event_type, page_number, device_type, created_at) VALUES ($1,$2,$3,$4,$5,$6::timestamptz) ON CONFLICT (id) DO NOTHING`,
				evt["id"], evt["flipbookId"], evt["event"], evt["pageNumber"], evt["device"], evt["timestamp"])
		}
		br := conn.SendBatch(r.Context(), batch)
		_ = br.Close()
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"flushed": len(batchItems)})
	return nil
}

func (h *PlatformHandler) GetFlipbookAnalytics(w http.ResponseWriter, r *http.Request) error {
	_, bookID, err := h.ensureFlipbookOwner(r, chi.URLParam(r, "id"))
	if err != nil {
		return err
	}
	fb, err := h.repo.GetByIDOrSlug(r.Context(), bookID)
	if err != nil {
		return err
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{
		"flipbookId": fb.ID, "totalViews": fb.ViewsCount, "totalEvents": fb.ViewsCount,
		"deviceCounts": map[string]int{"desktop": fb.ViewsCount, "mobile": 0, "tablet": 0},
	})
	return nil
}

// Workers AI Summary & Chat
func (h *PlatformHandler) PostAISummary(w http.ResponseWriter, r *http.Request) error {
	fb, err := h.repo.GetByIDOrSlug(r.Context(), chi.URLParam(r, "id"))
	if err != nil {
		return err
	}
	id, _ := clerk.IdentityFromContext(r.Context())
	if fb.Visibility != "public" && fb.UserID != id.ClerkUserID {
		return apperr.NotFound("Flipbook not found.")
	}
	if !fb.AllowAIAssistant && fb.UserID != id.ClerkUserID {
		return apperr.Forbidden(apperr.CodeForbidden, "AI assistant is disabled for this publication.")
	}
	if h.cfg.CloudflareAccountID != "" && h.cfg.CloudflareAPIToken != "" {
		if raw, err := h.callWorkersAI(r, []map[string]string{
			{"role": "system", "content": `Respond ONLY with valid JSON: {"summary":"...","keyTakeaways":["..."],"readingTimeMinutes":2}`},
			{"role": "user", "content": fb.Title + "\n" + fb.Description},
		}); err == nil {
			var parsed map[string]any
			if json.Unmarshal([]byte(raw), &parsed) == nil && parsed["summary"] != nil {
				httpx.WriteJSON(w, http.StatusOK, parsed)
				return nil
			}
		}
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{
		"summary":            fmt.Sprintf("%s — %d page interactive flipbook.", fb.Title, len(fb.Pages)),
		"keyTakeaways":       []string{"Interactive digital flipbook", fmt.Sprintf("%d pages", len(fb.Pages))},
		"readingTimeMinutes": 1,
	})
	return nil
}

func (h *PlatformHandler) PostAIChat(w http.ResponseWriter, r *http.Request) error {
	fb, err := h.repo.GetByIDOrSlug(r.Context(), chi.URLParam(r, "id"))
	if err != nil {
		return err
	}
	id, _ := clerk.IdentityFromContext(r.Context())
	if fb.Visibility != "public" && fb.UserID != id.ClerkUserID {
		return apperr.NotFound("Flipbook not found.")
	}
	if !fb.AllowAIAssistant && fb.UserID != id.ClerkUserID {
		return apperr.Forbidden(apperr.CodeForbidden, "AI assistant is disabled for this publication.")
	}
	body, err := httpx.DecodeJSON[struct {
		Question string `json:"question"`
	}](w, r, h.cfg.MaxBodyBytes, false)
	if err != nil || strings.TrimSpace(body.Question) == "" {
		return apperr.BadRequest("question is required.")
	}
	if len([]rune(strings.TrimSpace(body.Question))) > 1000 {
		return apperr.Validation("Question must not exceed 1000 characters.", apperr.FieldError{
			Field: "question", Code: "OUT_OF_RANGE", Message: "maximum 1000 characters",
		})
	}
	if h.cfg.CloudflareAccountID != "" && h.cfg.CloudflareAPIToken != "" {
		if ans, err := h.callWorkersAI(r, []map[string]string{
			{"role": "system", "content": "Answer concisely based on the publication."},
			{"role": "user", "content": fb.Title + ": " + body.Question},
		}); err == nil {
			httpx.WriteJSON(w, http.StatusOK, map[string]any{"answer": ans, "citations": []int{}})
			return nil
		}
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{
		"answer":    fmt.Sprintf("AI assistant is currently unavailable for \"%s\".", fb.Title),
		"citations": []int{},
	})
	return nil
}

func (h *PlatformHandler) callWorkersAI(r *http.Request, messages []map[string]string) (string, error) {
	endpoint := fmt.Sprintf("https://api.cloudflare.com/client/v4/accounts/%s/ai/run/@cf/meta/llama-3-8b-instruct", h.cfg.CloudflareAccountID)
	payload, _ := json.Marshal(map[string]any{"messages": messages, "max_tokens": 1024, "temperature": 0.2})
	req, err := http.NewRequestWithContext(r.Context(), http.MethodPost, endpoint, bytes.NewReader(payload))
	if err != nil {
		return "", err
	}
	req.Header.Set("Authorization", "Bearer "+h.cfg.CloudflareAPIToken)
	req.Header.Set("Content-Type", "application/json")
	resp, err := h.httpClient.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	var out struct {
		Result struct {
			Response string `json:"response"`
		} `json:"result"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&out); err != nil || strings.TrimSpace(out.Result.Response) == "" {
		return "", fmt.Errorf("empty workers ai response")
	}
	return strings.TrimSpace(out.Result.Response), nil
}

// Jobs
func (h *PlatformHandler) PostEnqueue(w http.ResponseWriter, r *http.Request) error {
	userID, bookID, err := h.ensureFlipbookOwner(r, chi.URLParam(r, "id"))
	if err != nil {
		return err
	}
	body, err := httpx.DecodeJSON[struct {
		OrgID       string `json:"orgId"`
		R2SourceKey string `json:"r2SourceKey"`
	}](w, r, h.cfg.MaxBodyBytes, true)
	if err != nil {
		return err
	}
	if h.cfg.WorkerEnqueueURL != "" {
		if err := util.ValidateOutboundURL(h.cfg.WorkerEnqueueURL, h.cfg.Env == "production"); err != nil {
			return apperr.BadRequest("Invalid worker enqueue URL configuration.")
		}
	}
	now := time.Now().UTC().Format(time.RFC3339Nano)
	job := map[string]any{
		"id": util.NewUUIDv4(), "flipbookId": bookID, "userId": userID, "orgId": body.OrgID,
		"r2SourceKey": body.R2SourceKey, "status": "queued", "progress": 5, "createdAt": now, "updatedAt": now,
	}
	h.mu.Lock()
	if len(h.jobs) >= 4096 {
		clear(h.jobs)
	}
	h.jobs[job["id"].(string)] = job
	h.mu.Unlock()
	if h.cfg.WorkerEnqueueURL != "" {
		raw, _ := json.Marshal(job)
		req, err := http.NewRequestWithContext(r.Context(), http.MethodPost, h.cfg.WorkerEnqueueURL, bytes.NewReader(raw))
		if err != nil {
			return apperr.Internal("Failed to construct worker enqueue request.", err)
		}
		req.Header.Set("Content-Type", "application/json")
		if h.cfg.WorkerSharedSecret != "" {
			req.Header.Set("x-worker-secret", h.cfg.WorkerSharedSecret)
		}
		resp, doErr := h.outboundClient.Do(req)
		if doErr != nil {
			return apperr.New(http.StatusBadGateway, apperr.CodeServiceUnavailable, "Failed to enqueue conversion job.")
		}
		util.DrainAndClose(resp.Body)
		if resp.StatusCode >= 400 {
			return apperr.New(http.StatusBadGateway, apperr.CodeServiceUnavailable, "Worker rejected conversion job.")
		}
	}
	httpx.WriteJSON(w, http.StatusAccepted, map[string]any{"job": job})
	return nil
}

func (h *PlatformHandler) GetJobStatus(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	h.mu.RLock()
	job, exists := h.jobs[chi.URLParam(r, "jobId")]
	h.mu.RUnlock()
	if !exists || job["userId"] != id.ClerkUserID {
		return apperr.NotFound("Conversion job not found.")
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"job": job})
	return nil
}

func sanitizeShareLink(link map[string]any) map[string]any {
	out := make(map[string]any, len(link))
	for k, v := range link {
		if k == "passcodeHash" {
			continue
		}
		out[k] = v
	}
	return out
}

// Share Links
func (h *PlatformHandler) CreateShareLink(w http.ResponseWriter, r *http.Request) error {
	userID, bookID, err := h.ensureFlipbookOwner(r, chi.URLParam(r, "id"))
	if err != nil {
		return err
	}
	plan, err := h.resolveSharePlanAndRole(r.Context(), userID)
	if err != nil {
		return err
	}
	body, err := httpx.DecodeJSON[struct {
		Label    string `json:"label"`
		Passcode string `json:"passcode"`
	}](w, r, h.cfg.MaxBodyBytes, true)
	if err != nil {
		return err
	}
	if body.Passcode != "" && len(body.Passcode) < 6 {
		return apperr.Validation("Passcode must be at least 6 characters.", apperr.FieldError{
			Field: "passcode", Code: "OUT_OF_RANGE", Message: "minimum length is 6",
		})
	}
	passHash := ""
	if body.Passcode != "" {
		var hashErr error
		passHash, hashErr = util.HashPasscode(body.Passcode)
		if hashErr != nil {
			return apperr.Internal("Failed to hash share passcode.", hashErr)
		}
	}
	if body.Label == "" {
		body.Label = "Shared Link"
	}
	tok := "shr_" + util.RandomHex(12)
	nowUTC := time.Now().UTC()
	link := map[string]any{
		"id": util.NewUUIDv4(), "flipbookId": bookID, "createdBy": userID, "token": tok,
		"label": body.Label, "hasPasscode": body.Passcode != "", "passcodeHash": passHash,
		"viewCount": 0, "revokedAt": nil, "allowDownload": true, "allowPrint": true, "allowAiAssistant": true,
		"createdAt": nowUTC.Format(time.RFC3339Nano),
	}
	h.mu.Lock()
	if plan == domain.PlanStandard {
		today := nowUTC.Format("2006-01-02")
		usedToday := 0
		for _, l := range h.shareLinks {
			if l["createdBy"] == userID {
				if ts, ok := l["createdAt"].(string); ok && strings.HasPrefix(ts, today) {
					usedToday++
				}
			}
		}
		if usedToday >= domain.StandardDailyShareLimit {
			h.mu.Unlock()
			resetsAtUTC := time.Date(nowUTC.Year(), nowUTC.Month(), nowUTC.Day()+1, 0, 0, 0, 0, time.UTC).Format(time.RFC3339)
			qErr := apperr.Forbidden(apperr.CodeQuotaExceeded, fmt.Sprintf("Daily share limit (%d/day) reached on Standard plan.", domain.StandardDailyShareLimit))
			qErr.Meta = map[string]any{
				"limit":       domain.StandardDailyShareLimit,
				"usedToday":   usedToday,
				"resetsAtUtc": resetsAtUTC,
			}
			return qErr
		}
	}
	h.shareLinks[tok] = link
	h.mu.Unlock()
	httpx.WriteJSON(w, http.StatusCreated, map[string]any{"shareLink": sanitizeShareLink(link), "shareToken": tok, "shareUrl": "/s/" + tok})
	return nil
}

// SharesUsedToday returns the number of share links created by userID in the current UTC day.
func (h *PlatformHandler) SharesUsedToday(userID string) int {
	today := time.Now().UTC().Format("2006-01-02")
	h.mu.RLock()
	defer h.mu.RUnlock()
	used := 0
	for _, l := range h.shareLinks {
		if l["createdBy"] == userID {
			if ts, ok := l["createdAt"].(string); ok && strings.HasPrefix(ts, today) {
				used++
			}
		}
	}
	return used
}

func (h *PlatformHandler) resolveSharePlanAndRole(ctx context.Context, userID string) (domain.Plan, error) {
	if h.txm == nil {
		return domain.PlanEnterprise, nil
	}
	conn := h.txm.Conn(ctx)
	if conn == nil {
		return domain.PlanEnterprise, nil
	}
	var planStr, roleStr string
	var isSuspended bool
	err := conn.QueryRow(ctx,
		`SELECT COALESCE(plan_tier, 'free'), COALESCE(role, 'viewer'), COALESCE(is_suspended, false)
		 FROM public.profiles WHERE id = $1 LIMIT 1`, userID,
	).Scan(&planStr, &roleStr, &isSuspended)
	if err != nil {
		return "", apperr.Forbidden(apperr.CodeForbidden, "Account profile could not be verified.")
	}
	if isSuspended {
		return "", apperr.Forbidden(apperr.CodeAccountSuspended, "Account is suspended.")
	}
	if domain.Role(roleStr) == domain.RoleViewer {
		return "", apperr.Forbidden(apperr.CodeForbidden, "Viewers do not have permission to share this ebook.")
	}
	plan := domain.Plan(planStr)
	if plan == domain.PlanFree {
		return "", apperr.Forbidden(apperr.CodePlanUpgrade, "External sharing requires Standard or Enterprise plan.")
	}
	return plan, nil
}

func (h *PlatformHandler) ResolveShare(w http.ResponseWriter, r *http.Request) error {
	tok := chi.URLParam(r, "shareToken")
	if tok == "" {
		tok = chi.URLParam(r, "token")
	}
	h.mu.RLock()
	link, ok := h.shareLinks[tok]
	h.mu.RUnlock()
	if !ok {
		if conn := h.txm.Conn(r.Context()); conn != nil {
			var resType, resID, label, accessMode, passHash string
			var allowDL, allowPr bool
			var revAt *time.Time
			if dbErr := conn.QueryRow(r.Context(), `
				SELECT resource_type, COALESCE(resource_id, flipbook_id::text, ''), label,
				       access_mode, COALESCE(passcode_hash, ''), allow_download, allow_print, revoked_at
				FROM public.share_links WHERE token = $1 LIMIT 1`, tok,
			).Scan(&resType, &resID, &label, &accessMode, &passHash, &allowDL, &allowPr, &revAt); dbErr == nil && resID != "" {
				if revAt != nil {
					return apperr.New(http.StatusGone, apperr.CodeNotFound, "Share link has been revoked.")
				}
				link = map[string]any{
					"flipbookId":       resID,
					"resourceType":     resType,
					"token":            tok,
					"label":            label,
					"accessMode":       accessMode,
					"hasPasscode":      passHash != "",
					"allowDownload":    allowDL,
					"allowPrint":       allowPr,
					"allowAiAssistant": true,
				}
				ok = true
			}
		}
	}
	if !ok {
		return apperr.NotFound("Share link not found.")
	}
	if link["revokedAt"] != nil {
		return apperr.New(http.StatusGone, apperr.CodeNotFound, "Share link has been revoked.")
	}
	fid, _ := link["flipbookId"].(string)
	fb, err := h.repo.GetByIDOrSlug(r.Context(), fid)
	if err != nil {
		return err
	}
	if fb.PublishStatus == "draft" || fb.Visibility == "private" {
		return apperr.NotFound("Share link is no longer active.")
	}
	fb = sanitizePublicFlipbook(fb)
	publicLink := sanitizeShareLink(link)
	if fb.StyleConfig != nil {
		if h.mediaVault != nil {
			resolveEditorMediaRefs(r.Context(), h.mediaVault, fb.StyleConfig, true)
		}
		if ctrls, ok := fb.StyleConfig["controls"].(map[string]any); ok {
			linkAllowDL, _ := publicLink["allowDownload"].(bool)
			linkAllowPr, _ := publicLink["allowPrint"].(bool)
			if showDL, ok := ctrls["showDownload"].(bool); ok {
				ctrls["showDownload"] = showDL && linkAllowDL
			} else {
				ctrls["showDownload"] = linkAllowDL
			}
			if showPr, ok := ctrls["showPrint"].(bool); ok {
				ctrls["showPrint"] = showPr && linkAllowPr
			} else {
				ctrls["showPrint"] = linkAllowPr
			}
		}
	}
	hasPass, _ := link["hasPasscode"].(bool)
	if hasPass && !h.verifyShareCookie(r, fb.ID, tok) {
		httpx.WriteJSON(w, http.StatusOK, map[string]any{
			"requiresPasscode": true,
			"flipbook":         map[string]any{"id": fb.ID, "title": fb.Title},
			"shareLink":        publicLink,
		})
		return nil
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"requiresPasscode": false, "flipbook": fb, "shareLink": publicLink})
	return nil
}

func (h *PlatformHandler) UnlockShare(w http.ResponseWriter, r *http.Request) error {
	tok := chi.URLParam(r, "shareToken")
	if tok == "" {
		tok = chi.URLParam(r, "token")
	}
	h.mu.RLock()
	link, ok := h.shareLinks[tok]
	h.mu.RUnlock()
	if !ok || link["revokedAt"] != nil {
		return apperr.NotFound("Share link not found.")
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
	expectedHash, _ := link["passcodeHash"].(string)
	if hasPass, _ := link["hasPasscode"].(bool); hasPass {
		rateKey := util.ClientIP(r) + "|" + tok
		cutoff := time.Now().UTC().Add(-15 * time.Minute)
		h.passcodeMu.Lock()
		list := h.passcodeFailures[rateKey]
		kept := list[:0]
		for _, ts := range list {
			if ts.After(cutoff) {
				kept = append(kept, ts)
			}
		}
		if len(kept) >= 5 {
			h.passcodeFailures[rateKey] = kept
			h.passcodeMu.Unlock()
			return apperr.RateLimited(900, "Too many failed passcode attempts. Please wait 15 minutes and try again.")
		}
		h.passcodeFailures[rateKey] = kept
		h.passcodeMu.Unlock()

		if !util.VerifyPasscode(cand, expectedHash) {
			h.passcodeMu.Lock()
			if len(h.passcodeFailures) >= 4096 {
				clear(h.passcodeFailures)
			}
			h.passcodeFailures[rateKey] = append(h.passcodeFailures[rateKey], time.Now().UTC())
			h.passcodeMu.Unlock()
			return apperr.Unauthorized("Invalid passcode.")
		}
		h.passcodeMu.Lock()
		delete(h.passcodeFailures, rateKey)
		h.passcodeMu.Unlock()
	}
	fid, _ := link["flipbookId"].(string)
	sameSite := http.SameSiteLaxMode
	if h.cfg.Env == "production" {
		sameSite = http.SameSiteNoneMode
	}
	http.SetCookie(w, &http.Cookie{
		Name: "flipbook_share_session", Value: h.signShareCookie(fid, tok),
		Path: "/", HttpOnly: true, SameSite: sameSite, Secure: h.cfg.Env == "production", MaxAge: 14400,
	})
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"unlocked": true})
	return nil
}

func (h *PlatformHandler) ListShareLinks(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	bookID := chi.URLParam(r, "id")
	h.mu.RLock()
	out := make([]map[string]any, 0)
	for _, l := range h.shareLinks {
		if l["flipbookId"] == bookID && l["createdBy"] == id.ClerkUserID {
			out = append(out, sanitizeShareLink(l))
		}
	}
	h.mu.RUnlock()
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"shareLinks": out})
	return nil
}

func (h *PlatformHandler) RevokeShareLink(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	lid := chi.URLParam(r, "linkId")
	now := time.Now().UTC().Format(time.RFC3339Nano)
	h.mu.Lock()
	defer h.mu.Unlock()
	for _, l := range h.shareLinks {
		if l["id"] == lid && l["createdBy"] == id.ClerkUserID {
			l["revokedAt"] = now
			httpx.WriteJSON(w, http.StatusOK, map[string]any{"shareLink": sanitizeShareLink(l)})
			return nil
		}
	}
	return apperr.NotFound("Share link not found.")
}

func (h *PlatformHandler) ensureFlipbookOwner(r *http.Request, idOrSlug string) (string, string, error) {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return "", "", err
	}
	bookID, err := h.repo.VerifyOwnerID(r.Context(), idOrSlug, id.ClerkUserID)
	if err != nil {
		return "", "", err
	}
	return id.ClerkUserID, bookID, nil
}

func (h *PlatformHandler) ListGrants(w http.ResponseWriter, r *http.Request) error {
	_, bookID, err := h.ensureFlipbookOwner(r, chi.URLParam(r, "id"))
	if err != nil {
		return err
	}
	h.mu.RLock()
	list := h.grants[bookID]
	h.mu.RUnlock()
	if list == nil {
		list = []map[string]any{}
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"grants": list})
	return nil
}

func (h *PlatformHandler) AddGrant(w http.ResponseWriter, r *http.Request) error {
	userID, bookID, err := h.ensureFlipbookOwner(r, chi.URLParam(r, "id"))
	if err != nil {
		return err
	}
	var body struct {
		Email string `json:"email"`
		Role  string `json:"role"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, h.cfg.MaxBodyBytes)).Decode(&body); err != nil || body.Email == "" {
		return apperr.BadRequest("email is required.")
	}
	if body.Role == "" {
		body.Role = "viewer"
	}
	g := map[string]any{"id": util.NewUUIDv4(), "flipbookId": bookID, "grantedBy": userID, "email": body.Email, "role": body.Role, "createdAt": time.Now().UTC().Format(time.RFC3339Nano)}
	h.mu.Lock()
	h.grants[bookID] = append(h.grants[bookID], g)
	h.mu.Unlock()
	httpx.WriteJSON(w, http.StatusCreated, map[string]any{"grant": g})
	return nil
}

func (h *PlatformHandler) DeleteGrant(w http.ResponseWriter, r *http.Request) error {
	_, bookID, err := h.ensureFlipbookOwner(r, chi.URLParam(r, "id"))
	if err != nil {
		return err
	}
	gid := chi.URLParam(r, "grantId")
	h.mu.Lock()
	list := h.grants[bookID]
	out := make([]map[string]any, 0, len(list))
	for _, g := range list {
		if g["id"] != gid {
			out = append(out, g)
		}
	}
	h.grants[bookID] = out
	h.mu.Unlock()
	httpx.WriteNoContent(w)
	return nil
}

func (h *PlatformHandler) signShareCookie(fid, tok string) string {
	pld, _ := json.Marshal(map[string]any{"fid": fid, "tok": tok, "exp": time.Now().Add(4 * time.Hour).UnixMilli()})
	enc := base64.RawURLEncoding.EncodeToString(pld)
	return enc + "." + util.HMACSignBase64URL(enc, h.shareCookieSecret)
}

func (h *PlatformHandler) verifyShareCookie(r *http.Request, fid, tok string) bool {
	c, err := r.Cookie("flipbook_share_session")
	if err != nil || !strings.Contains(c.Value, ".") {
		return false
	}
	parts := strings.SplitN(c.Value, ".", 2)
	if !util.ConstantTimeEqual(parts[1], util.HMACSignBase64URL(parts[0], h.shareCookieSecret)) {
		return false
	}
	raw, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil {
		return false
	}
	var p struct {
		FID string `json:"fid"`
		TOK string `json:"tok"`
		EXP int64  `json:"exp"`
	}
	return json.Unmarshal(raw, &p) == nil && p.FID == fid && p.TOK == tok && time.Now().UnixMilli() < p.EXP
}

// Developer Keys, Webhooks, Custom Domains & Billing
func (h *PlatformHandler) ListDeveloperKeys(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	h.mu.RLock()
	out := make([]map[string]any, 0)
	for _, k := range h.apiKeys {
		if k["ownerId"] == id.ClerkUserID {
			out = append(out, map[string]any{
				"id":        k["id"],
				"name":      k["name"],
				"keyPrefix": k["prefix"],
				"scopes":    k["scopes"],
				"createdAt": k["createdAt"],
			})
		}
	}
	h.mu.RUnlock()
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"keys": out})
	return nil
}

func (h *PlatformHandler) CreateDeveloperKey(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	body, err := httpx.DecodeJSON[struct {
		Name   string   `json:"name"`
		Scopes []string `json:"scopes"`
	}](w, r, h.cfg.MaxBodyBytes, false)
	if err != nil || strings.TrimSpace(body.Name) == "" {
		return apperr.BadRequest("name is required.")
	}
	if len(body.Scopes) == 0 {
		body.Scopes = []string{"flipbooks:read", "flipbooks:write"}
	}
	rawKey := "fb_live_" + util.RandomHex(20)
	keyID := util.NewUUIDv4()
	rec := map[string]any{
		"id": keyID, "ownerId": id.ClerkUserID, "name": strings.TrimSpace(body.Name),
		"prefix": rawKey[:14], "keyHash": util.SHA256Hex(rawKey), "scopes": body.Scopes,
		"createdAt": time.Now().UTC().Format(time.RFC3339Nano),
	}
	h.mu.Lock()
	h.apiKeys[keyID] = rec
	h.mu.Unlock()
	httpx.WriteJSON(w, http.StatusCreated, map[string]any{"id": rec["id"], "name": rec["name"], "apiKey": rawKey, "prefix": rec["prefix"], "scopes": rec["scopes"]})
	return nil
}

func (h *PlatformHandler) DeleteDeveloperKey(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	kid := chi.URLParam(r, "keyId")
	h.mu.Lock()
	if rec, exists := h.apiKeys[kid]; exists && rec["ownerId"] == id.ClerkUserID {
		delete(h.apiKeys, kid)
	}
	h.mu.Unlock()
	httpx.WriteNoContent(w)
	return nil
}

func (h *PlatformHandler) ListDeveloperWebhooks(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	h.mu.RLock()
	out := make([]map[string]any, 0)
	for _, wh := range h.webhooks {
		if wh["ownerId"] == id.ClerkUserID {
			out = append(out, map[string]any{
				"id":        wh["id"],
				"url":       wh["url"],
				"events":    wh["events"],
				"active":    true,
				"createdAt": wh["createdAt"],
			})
		}
	}
	h.mu.RUnlock()
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"webhooks": out})
	return nil
}

func (h *PlatformHandler) CreateDeveloperWebhook(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	body, err := httpx.DecodeJSON[struct {
		URL    string   `json:"url"`
		Events []string `json:"events"`
	}](w, r, h.cfg.MaxBodyBytes, false)
	if err != nil {
		return err
	}
	if err := util.ValidateOutboundURL(body.URL, h.cfg.Env == "production"); err != nil {
		return apperr.Validation("Invalid webhook URL.", apperr.FieldError{Field: "url", Code: "INVALID_URL", Message: err.Error()})
	}
	for _, ev := range body.Events {
		switch ev {
		case "flipbook.created", "flipbook.published", "flipbook.deleted", "lead.captured", "share.unlocked":
		default:
			return apperr.Validation("Unsupported webhook event.", apperr.FieldError{Field: "events", Code: "INVALID_OPTION", Message: ev})
		}
	}
	whID := util.NewUUIDv4()
	rec := map[string]any{"id": whID, "ownerId": id.ClerkUserID, "url": body.URL, "events": body.Events, "secret": "whsec_" + util.RandomHex(16), "createdAt": time.Now().UTC().Format(time.RFC3339Nano)}
	h.mu.Lock()
	h.webhooks[whID] = rec
	h.mu.Unlock()
	httpx.WriteJSON(w, http.StatusCreated, map[string]any{"webhook": rec})
	return nil
}

func (h *PlatformHandler) DeleteDeveloperWebhook(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	wid := chi.URLParam(r, "webhookId")
	h.mu.Lock()
	if wh, exists := h.webhooks[wid]; exists && wh["ownerId"] == id.ClerkUserID {
		delete(h.webhooks, wid)
	}
	h.mu.Unlock()
	httpx.WriteNoContent(w)
	return nil
}

func (h *PlatformHandler) ResolveCustomDomain(w http.ResponseWriter, r *http.Request) error {
	dom := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("domain")))
	if dom == "" {
		return apperr.BadRequest("domain query parameter is required.")
	}
	h.mu.RLock()
	rec, ok := h.domains[dom]
	h.mu.RUnlock()
	if !ok {
		return apperr.NotFound("Custom domain not mapped.")
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"domain": dom, "flipbookId": rec["flipbookId"]})
	return nil
}

func (h *PlatformHandler) AddCustomDomain(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	body, err := httpx.DecodeJSON[struct {
		Domain     string `json:"domain"`
		FlipbookID string `json:"flipbookId"`
	}](w, r, h.cfg.MaxBodyBytes, false)
	if err != nil || body.Domain == "" || body.FlipbookID == "" {
		return apperr.BadRequest("domain and flipbookId are required.")
	}
	fb, err := h.repo.GetByIDOrSlug(r.Context(), body.FlipbookID)
	if err != nil {
		return err
	}
	if fb.UserID != id.ClerkUserID {
		return apperr.NotFound("Flipbook not found.")
	}
	dom := strings.ToLower(strings.TrimSpace(body.Domain))
	rec := map[string]any{"id": util.NewUUIDv4(), "domain": dom, "flipbookId": fb.ID, "ownerId": id.ClerkUserID, "status": "pending", "cnameTarget": "cname.flipbook.app", "createdAt": time.Now().UTC().Format(time.RFC3339Nano)}
	h.mu.Lock()
	h.domains[dom] = rec
	h.mu.Unlock()
	httpx.WriteJSON(w, http.StatusCreated, rec)
	return nil
}

func (h *PlatformHandler) ListFlipbookCustomDomains(w http.ResponseWriter, r *http.Request) error {
	id, bookID, err := h.ensureFlipbookOwner(r, chi.URLParam(r, "id"))
	if err != nil {
		return err
	}
	h.mu.RLock()
	out := make([]map[string]any, 0)
	for _, rec := range h.domains {
		if rec["flipbookId"] == bookID && rec["ownerId"] == id {
			out = append(out, rec)
		}
	}
	h.mu.RUnlock()
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"domains": out})
	return nil
}

func (h *PlatformHandler) GetCustomDomainStatus(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	dom := strings.ToLower(strings.TrimSpace(chi.URLParam(r, "domain")))
	h.mu.RLock()
	rec, ok := h.domains[dom]
	h.mu.RUnlock()
	if !ok || rec["ownerId"] != id.ClerkUserID {
		return apperr.NotFound("Custom domain not found.")
	}
	httpx.WriteJSON(w, http.StatusOK, rec)
	return nil
}

func (h *PlatformHandler) DeleteCustomDomain(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	dom := strings.ToLower(strings.TrimSpace(chi.URLParam(r, "domain")))
	h.mu.Lock()
	if rec, ok := h.domains[dom]; ok && rec["ownerId"] == id.ClerkUserID {
		delete(h.domains, dom)
	}
	h.mu.Unlock()
	httpx.WriteNoContent(w)
	return nil
}

func (h *PlatformHandler) GetBillingPlans(w http.ResponseWriter, _ *http.Request) error {
	w.Header().Set("Cache-Control", "public, max-age=300, stale-while-revalidate=600")
	httpx.WriteJSON(w, http.StatusOK, map[string]any{
		"plans": []map[string]any{
			{
				"slug": "free", "plan": "free", "name": "Free",
				"tagline": "Try interactive 3D flipbooks", "badgeText": nil, "isPopular": false, "isActive": true, "sortOrder": 1,
				"currency": "INR", "monthlyPricePaise": 0, "annualPricePaise": 0, "annualDiscountPct": 0,
				"priceMonthly": 0, "priceAnnual": 0, "priceInrMonthly": 0, "priceInrAnnual": 0,
				"defaultPaidRole": "viewer", "allowedRoles": []string{"viewer"},
				"maxEbooksLifetime": 3, "maxEbooksTotal": 3, "canShareLinks": false, "dailyShareLimit": 0,
				"storageLimitMb": 1024, "storageGb": 1,
				"canCreateOrgs": false, "removeWatermark": false, "customBranding": false, "passwordProtect": false, "readerTelemetry": false,
				"features": []map[string]any{
					{"key": "ebooks", "category": "Creation & Storage", "label": "3 lifetime flipbooks", "detail": "Organize publications in up to 3-level folders and color categories", "included": true},
					{"key": "storage", "category": "Creation & Storage", "label": "1 GB Cloudflare R2 storage", "detail": "Encrypted cloud hosting for PDFs, covers, and page renders", "included": true},
					{"key": "reader", "category": "Creation & Storage", "label": "Interactive 3D page-flip reader", "detail": "Single/double spread layout, thumbnail rail, zoom & fullscreen", "included": true},
					{"key": "sharing", "category": "Sharing & Security", "label": "External share links & QR codes", "detail": "Requires Standard or Enterprise plan", "included": false},
					{"key": "watermark", "category": "Branding & Analytics", "label": "Flipverse branding badge shown", "detail": "White-label watermark removal unlocks on Standard", "included": false},
					{"key": "analytics", "category": "Branding & Analytics", "label": "Reader analytics & telemetry", "detail": "Track views, page turns, downloads & devices on Standard+", "included": false},
					{"key": "orgs", "category": "Teams & Platform", "label": "Organizations, RBAC & embed domain locks", "detail": "Multi-member teams, roles & CSP locks on Enterprise", "included": false},
				},
			},
			{
				"slug": "standard", "plan": "standard", "name": "Standard",
				"tagline": "For creators, educators & growing publishers", "badgeText": "Most Popular", "isPopular": true, "popular": true, "isActive": true, "sortOrder": 2,
				"currency": "INR", "monthlyPricePaise": 99900, "annualPricePaise": 959000, "annualDiscountPct": 20,
				"priceMonthly": 19, "priceAnnual": 15, "priceInrMonthly": 999, "priceInrAnnual": 9590,
				"defaultPaidRole": "editor", "allowedRoles": []string{"editor", "viewer"},
				"maxEbooksLifetime": nil, "maxEbooksTotal": nil, "canShareLinks": true, "dailyShareLimit": domain.StandardDailyShareLimit,
				"storageLimitMb": 25600, "storageGb": 25,
				"canCreateOrgs": false, "removeWatermark": true, "customBranding": true, "passwordProtect": true, "readerTelemetry": true,
				"features": []map[string]any{
					{"key": "ebooks", "category": "Creation & Storage", "label": "Unlimited flipbooks & folders", "detail": "No lifetime creation limit across nested folders & categories", "included": true},
					{"key": "storage", "category": "Creation & Storage", "label": "25 GB Cloudflare R2 storage", "detail": "High-speed global R2 storage for PDFs, audio & custom assets", "included": true},
					{"key": "studio", "category": "Creation & Storage", "label": "Full Editor Studio & hotspots", "detail": "Page spreads, video/audio/link hotspots, backgrounds & TOC", "included": true},
					{"key": "sharing", "category": "Sharing & Security", "label": "200 share link creations / UTC day", "detail": "Quota-free edits, token rotation, invite updates & revocations", "included": true},
					{"key": "security", "category": "Sharing & Security", "label": "Passcode lock, invite-only & expiry", "detail": "6+ char passcodes, email allowlists, max views, download & print gates", "included": true},
					{"key": "qr_embed", "category": "Sharing & Security", "label": "Branded QR codes, chapters & embeds", "detail": "Export PNG/SVG QR codes, share chapter page ranges & responsive iframes", "included": true},
					{"key": "branding", "category": "Branding & Analytics", "label": "Remove watermark & custom branding", "detail": "Custom logo, clickable link URL, backdrop gradients & background audio", "included": true},
					{"key": "analytics", "category": "Branding & Analytics", "label": "Full reader telemetry & analytics", "detail": "Track views, page turns, downloads, prints & desktop/mobile breakdown", "included": true},
					{"key": "ai_assist", "category": "Branding & Analytics", "label": "Workers AI summary & reader Q&A", "detail": "Optional AI reader assistant with instant publish-level toggle", "included": true},
					{"key": "api", "category": "Teams & Platform", "label": "Personal API keys & webhooks", "detail": "Automate flipbook reads, writes & event webhooks", "included": true},
					{"key": "orgs", "category": "Teams & Platform", "label": "Organization workspaces & domain locking", "detail": "Requires Enterprise plan for teams, org-only links & CSP allowlists", "included": false},
				},
			},
			{
				"slug": "enterprise", "plan": "enterprise", "name": "Enterprise",
				"tagline": "Scale with multi-member organizations, domain locking & governance", "badgeText": nil, "isPopular": false, "isActive": true, "sortOrder": 3,
				"currency": "INR", "monthlyPricePaise": 299900, "annualPricePaise": 2879000, "annualDiscountPct": 20,
				"priceMonthly": 49, "priceAnnual": 39, "priceInrMonthly": 2999, "priceInrAnnual": 28790,
				"defaultPaidRole": "admin", "allowedRoles": []string{"admin", "editor", "viewer"},
				"maxEbooksLifetime": nil, "maxEbooksTotal": nil, "canShareLinks": true, "dailyShareLimit": nil,
				"storageLimitMb": 256000, "storageGb": 250,
				"canCreateOrgs": true, "removeWatermark": true, "customBranding": true, "passwordProtect": true, "readerTelemetry": true,
				"features": []map[string]any{
					{"key": "ebooks", "category": "Creation & Storage", "label": "Unlimited flipbooks, chapters & media", "detail": "Everything in Standard across personal & organization workspaces", "included": true},
					{"key": "storage", "category": "Creation & Storage", "label": "250 GB Cloudflare R2 storage", "detail": "10x expanded storage capacity for large multi-team catalogs", "included": true},
					{"key": "sharing", "category": "Sharing & Security", "label": "Unlimited share links & QR actions", "detail": "Zero daily creation limits for books, chapters & folders", "included": true},
					{"key": "org_only", "category": "Sharing & Security", "label": "Org-only links & embed domain lock", "detail": "Gate access to Clerk org members & lock iframes via CSP frame-ancestors", "included": true},
					{"key": "domains", "category": "Branding & Analytics", "label": "Custom reader domains (CNAME)", "detail": "Host branded flipbooks directly under your organization domain", "included": true},
					{"key": "leads", "category": "Branding & Analytics", "label": "Interactive lead capture & telemetry", "detail": "Collect reader leads, view full analytics & trigger GDPR data exports", "included": true},
					{"key": "teams", "category": "Teams & Platform", "label": "Organizations & Admin/Editor/Viewer RBAC", "detail": "Invite members, assign roles, enforce seat caps & transfer admin ownership", "included": true},
					{"key": "audit", "category": "Teams & Platform", "label": "Organization audit logs & API webhooks", "detail": "Track member invitations, role changes & developer automation", "included": true},
				},
			},
		},
	})
	return nil
}

func (h *PlatformHandler) GetBillingOverview(w http.ResponseWriter, r *http.Request) error {
	id, _ := clerk.IdentityFromContext(r.Context())
	plan := "free"
	billingStatus := "free"
	ebooksCount := 0
	var storageBytes int64
	if conn := h.txm.Conn(r.Context()); conn != nil && id.ClerkUserID != "" {
		qCtx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
		defer cancel()
		_ = conn.QueryRow(qCtx, `
			SELECT
				COALESCE(p.plan_tier, 'free'),
				COALESCE(p.billing_status, 'free'),
				COALESCE((SELECT COUNT(*)::int FROM public.flipbooks f WHERE f.user_id = $1 AND f.deleted_at IS NULL), 0),
				COALESCE((SELECT SUM(f.size_bytes)::bigint FROM public.flipbooks f WHERE f.user_id = $1 AND f.deleted_at IS NULL), 0)
			FROM public.profiles p
			WHERE p.id = $1`, id.ClerkUserID).Scan(&plan, &billingStatus, &ebooksCount, &storageBytes)
	}
	var maxLifetime any = 3
	var dailyLimit any = 0
	var storageLimitBytes int64 = 1 << 30
	if plan == "standard" {
		maxLifetime = nil
		dailyLimit = domain.StandardDailyShareLimit
		storageLimitBytes = 25 << 30
	} else if plan == "enterprise" {
		maxLifetime = nil
		dailyLimit = nil
		storageLimitBytes = 250 << 30
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{
		"plan": plan, "billingStatus": billingStatus, "billingCycle": "annual", "subscription": nil, "payments": []any{}, "razorpayKeyId": h.cfg.RazorpayKeyID,
		"quotas": map[string]any{
			"ebooksGeneratedCount": ebooksCount,
			"maxLifetimeEbooks":    maxLifetime,
			"dailySharesUsed":      h.SharesUsedToday(id.ClerkUserID),
			"dailyShareLimit":      dailyLimit,
			"storageUsedBytes":     storageBytes,
			"storageLimitBytes":    storageLimitBytes,
		},
	})
	return nil
}

func (h *PlatformHandler) PostBillingVerify(w http.ResponseWriter, r *http.Request) error {
	body, err := httpx.DecodeJSON[struct {
		PaymentID      string `json:"razorpay_payment_id"`
		SubscriptionID string `json:"razorpay_subscription_id"`
		Signature      string `json:"razorpay_signature"`
	}](w, r, h.cfg.MaxBodyBytes, false)
	if err != nil || body.PaymentID == "" || body.SubscriptionID == "" || body.Signature == "" {
		return apperr.BadRequest("Missing Razorpay verification fields.")
	}
	if h.cfg.RazorpayKeySecret == "" {
		return apperr.New(http.StatusServiceUnavailable, apperr.CodeServiceUnavailable, "Razorpay secret is not configured.")
	}
	mac := hmac.New(sha256.New, []byte(h.cfg.RazorpayKeySecret))
	_, _ = mac.Write([]byte(body.PaymentID + "|" + body.SubscriptionID))
	expected := hex.EncodeToString(mac.Sum(nil))
	if !util.ConstantTimeEqual(expected, body.Signature) {
		return apperr.BadRequest("Invalid Razorpay payment signature.")
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"verified": true, "subscriptionId": body.SubscriptionID})
	return nil
}

func (h *PlatformHandler) PostRazorpayWebhook(w http.ResponseWriter, r *http.Request) error {
	if strings.TrimSpace(h.cfg.RazorpayWebhookSecret) == "" {
		return apperr.New(http.StatusServiceUnavailable, "WEBHOOK_NOT_CONFIGURED", "Razorpay webhook secret is not configured.")
	}
	raw, err := io.ReadAll(http.MaxBytesReader(w, r.Body, h.cfg.MaxBodyBytes))
	if err != nil {
		return apperr.BadRequest("Invalid webhook body.")
	}
	mac := hmac.New(sha256.New, []byte(h.cfg.RazorpayWebhookSecret))
	_, _ = mac.Write(raw)
	if !util.ConstantTimeEqual(hex.EncodeToString(mac.Sum(nil)), r.Header.Get("x-razorpay-signature")) {
		return apperr.WebhookSignatureInvalid("Invalid Razorpay webhook signature.")
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"received": true})
	return nil
}
