package handler

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"flipbook/server-go/internal/apperr"
	"flipbook/server-go/internal/config"
	"flipbook/server-go/internal/domain"
	"flipbook/server-go/internal/platform/clerk"
	"flipbook/server-go/internal/platform/postgres"
	"flipbook/server-go/internal/platform/r2"
	"flipbook/server-go/internal/repository"
	"flipbook/server-go/internal/transport/http/httpx"
	"flipbook/server-go/internal/util"
	"github.com/go-chi/chi/v5"
)

// FlipbookHandler serves /api/flipbooks, /api/ebooks, editor, uploads, and signed R2 assets.
type FlipbookHandler struct {
	cfg  config.Config
	r2   *r2.Client
	repo *repository.FlipbookRepo
	txm  *postgres.TxManager

	mu           sync.RWMutex
	leads        map[string][]map[string]any
	readerInputs map[string][]map[string]any
	interactions map[string][]map[string]any
	readerStates map[string]map[string]any
}

// NewFlipbookHandler constructs a FlipbookHandler.
func NewFlipbookHandler(cfg config.Config, r2Client *r2.Client, repo *repository.FlipbookRepo, txm *postgres.TxManager) *FlipbookHandler {
	return &FlipbookHandler{
		cfg:          cfg,
		r2:           r2Client,
		repo:         repo,
		txm:          txm,
		leads:        make(map[string][]map[string]any),
		readerInputs: make(map[string][]map[string]any),
		interactions: make(map[string][]map[string]any),
		readerStates: make(map[string]map[string]any),
	}
}

func (h *FlipbookHandler) List(w http.ResponseWriter, r *http.Request) error {
	id, _ := clerk.IdentityFromContext(r.Context())
	q := r.URL.Query()
	mine := q.Get("mine") == "true"
	if mine && id.ClerkUserID == "" {
		httpx.WriteJSON(w, http.StatusOK, []any{})
		return nil
	}

	page, _ := strconv.Atoi(q.Get("page"))
	limit, _ := strconv.Atoi(q.Get("limit"))
	status := q.Get("status")
	if status == "" {
		status = q.Get("filter")
	}

	items, total, err := h.repo.List(r.Context(), repository.FlipbookListOptions{
		UserID: id.ClerkUserID,
		Mine:   mine,
		Search: q.Get("search"),
		Status: status,
		Page:   page,
		Limit:  limit,
	})
	if err != nil {
		return err
	}

	w.Header().Set("X-Total-Count", strconv.Itoa(total))
	if q.Get("paginated") == "true" {
		if page < 1 {
			page = 1
		}
		if limit < 1 {
			limit = len(items)
		}
		httpx.WriteJSON(w, http.StatusOK, map[string]any{
			"items": items,
			"total": total,
			"page":  page,
			"limit": limit,
		})
		return nil
	}
	httpx.WriteJSON(w, http.StatusOK, items)
	return nil
}

func (h *FlipbookHandler) Detail(w http.ResponseWriter, r *http.Request) error {
	fb, err := h.repo.GetByIDOrSlug(r.Context(), chi.URLParam(r, "id"))
	if err != nil {
		return err
	}
	id, _ := clerk.IdentityFromContext(r.Context())
	if fb.Visibility != "public" && fb.UserID != id.ClerkUserID {
		return apperr.NotFound("Flipbook not found.")
	}
	w.Header().Set("ETag", fmt.Sprintf(`"v%d"`, max(1, fb.Version)))
	httpx.WriteJSON(w, http.StatusOK, fb)
	return nil
}

func (h *FlipbookHandler) Create(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	fb, err := httpx.DecodeJSON[domain.Flipbook](w, r, 16<<20, false)
	if err != nil {
		return err
	}
	if strings.TrimSpace(fb.Title) == "" {
		return apperr.Validation("Title is required.", apperr.FieldError{Field: "title", Code: "REQUIRED", Message: "required"})
	}
	fb.UserID = id.ClerkUserID
	created, err := h.repo.Create(r.Context(), fb)
	if err != nil {
		return err
	}
	w.Header().Set("ETag", fmt.Sprintf(`"v%d"`, max(1, created.Version)))
	httpx.WriteJSON(w, http.StatusCreated, created)
	return nil
}

func parseExpectedVersion(r *http.Request, patch map[string]any) int {
	if im := strings.TrimSpace(r.Header.Get("If-Match")); im != "" {
		im = strings.Trim(im, `"`)
		im = strings.TrimPrefix(im, "W/")
		im = strings.TrimPrefix(im, "v")
		if v, err := strconv.Atoi(im); err == nil && v > 0 {
			return v
		}
	}
	if rawVer, ok := patch["version"].(float64); ok && int(rawVer) > 0 {
		return int(rawVer)
	}
	return 0
}

func (h *FlipbookHandler) Update(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	patch, err := httpx.DecodeJSON[map[string]any](w, r, 16<<20, false)
	if err != nil {
		return err
	}

	expectedVer := parseExpectedVersion(r, patch)
	updated, err := h.repo.UpdateVersioned(r.Context(), chi.URLParam(r, "id"), id.ClerkUserID, expectedVer, func(fb *domain.Flipbook) {
		if v, ok := patch["title"].(string); ok && strings.TrimSpace(v) != "" {
			fb.Title = v
		}
		if v, ok := patch["subtitle"].(string); ok {
			fb.Subtitle = v
		}
		if v, ok := patch["description"].(string); ok {
			fb.Description = v
		}
		if v, ok := patch["visibility"].(string); ok && v != "" {
			fb.Visibility = v
		}
		if v, ok := patch["publishStatus"].(string); ok && v != "" {
			fb.PublishStatus = v
		}
		if v, ok := patch["allowDownload"].(bool); ok {
			fb.AllowDownload = v
		}
		if v, ok := patch["allowPrint"].(bool); ok {
			fb.AllowPrint = v
		}
		if v, ok := patch["allowAiAssistant"].(bool); ok {
			fb.AllowAIAssistant = v
		}
		if v, ok := patch["pages"].([]any); ok {
			fb.Pages = v
		}
		if v, ok := patch["pageManifest"].([]any); ok {
			fb.PageManifest = v
		}
		if v, ok := patch["settings"].(map[string]any); ok {
			fb.Settings = v
		}
		if v, ok := patch["styleConfig"].(map[string]any); ok {
			fb.StyleConfig = v
		}
		if v, ok := patch["leadFormConfig"].(map[string]any); ok {
			fb.LeadFormConfig = v
		}
		if v, ok := patch["readerInputConfig"].(map[string]any); ok {
			fb.ReaderInputConfig = v
		}
		if v, ok := patch["thumbnailUrl"].(string); ok {
			fb.ThumbnailURL = &v
		}
	})
	if err != nil {
		return err
	}
	w.Header().Set("ETag", fmt.Sprintf(`"v%d"`, max(1, updated.Version)))
	httpx.WriteJSON(w, http.StatusOK, updated)
	return nil
}

func (h *FlipbookHandler) Delete(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	if err := h.repo.Delete(r.Context(), chi.URLParam(r, "id"), id.ClerkUserID); err != nil {
		return err
	}
	httpx.WriteNoContent(w)
	return nil
}

func (h *FlipbookHandler) BulkDelete(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	body, err := httpx.DecodeJSON[struct {
		IDs      []string `json:"ids"`
		EbookIDs []string `json:"ebookIds"`
	}](w, r, h.cfg.MaxBodyBytes, false)
	if err != nil {
		return err
	}
	ids := body.IDs
	if len(ids) == 0 {
		ids = body.EbookIDs
	}
	if len(ids) == 0 {
		return apperr.BadRequest("ids array is required.")
	}
	deleted, err := h.repo.BulkDelete(r.Context(), ids, id.ClerkUserID)
	if err != nil {
		return err
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"deletedCount": len(deleted), "deletedIds": deleted})
	return nil
}

func (h *FlipbookHandler) Duplicate(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	copyFB, err := h.repo.Duplicate(r.Context(), chi.URLParam(r, "id"), id.ClerkUserID)
	if err != nil {
		return err
	}
	w.Header().Set("ETag", fmt.Sprintf(`"v%d"`, max(1, copyFB.Version)))
	httpx.WriteJSON(w, http.StatusCreated, copyFB)
	return nil
}

func (h *FlipbookHandler) requireOwnedFlipbook(r *http.Request) (domain.AuthIdentity, domain.Flipbook, error) {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return domain.AuthIdentity{}, domain.Flipbook{}, err
	}
	fb, err := h.repo.GetByIDOrSlug(r.Context(), chi.URLParam(r, "id"))
	if err != nil {
		return domain.AuthIdentity{}, domain.Flipbook{}, err
	}
	if fb.UserID != id.ClerkUserID {
		return domain.AuthIdentity{}, domain.Flipbook{}, apperr.NotFound("Flipbook not found.")
	}
	return id, fb, nil
}

func (h *FlipbookHandler) GetEditor(w http.ResponseWriter, r *http.Request) error {
	_, fb, err := h.requireOwnedFlipbook(r)
	if err != nil {
		return err
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"ebook": fb, "interactions": []any{}})
	return nil
}

func (h *FlipbookHandler) PatchStyle(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	style, err := httpx.DecodeJSON[map[string]any](w, r, h.cfg.MaxBodyBytes, false)
	if err != nil {
		return err
	}
	updated, err := h.repo.Update(r.Context(), chi.URLParam(r, "id"), id.ClerkUserID, func(fb *domain.Flipbook) {
		fb.StyleConfig = style
	})
	if err != nil {
		return err
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"styleConfig": updated.StyleConfig, "ebook": updated})
	return nil
}

func (h *FlipbookHandler) PatchPublishSettings(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	body, err := httpx.DecodeJSON[struct {
		Title               *string  `json:"title"`
		Subtitle            *string  `json:"subtitle"`
		Description         *string  `json:"description"`
		Visibility          *string  `json:"visibility"`
		PublishStatus       *string  `json:"publishStatus"`
		AllowDownload       *bool    `json:"allowDownload"`
		AllowPrint          *bool    `json:"allowPrint"`
		AllowAIAssistant    *bool    `json:"allowAiAssistant"`
		AllowedEmbedOrigins []string `json:"allowedEmbedOrigins"`
	}](w, r, h.cfg.MaxBodyBytes, false)
	if err != nil {
		return err
	}
	updated, err := h.repo.Update(r.Context(), chi.URLParam(r, "id"), id.ClerkUserID, func(fb *domain.Flipbook) {
		if body.Title != nil && strings.TrimSpace(*body.Title) != "" {
			fb.Title = *body.Title
		}
		if body.Subtitle != nil {
			fb.Subtitle = *body.Subtitle
		}
		if body.Description != nil {
			fb.Description = *body.Description
		}
		if body.Visibility != nil {
			fb.Visibility = *body.Visibility
		}
		if body.PublishStatus != nil {
			fb.PublishStatus = *body.PublishStatus
		}
		if body.AllowDownload != nil {
			fb.AllowDownload = *body.AllowDownload
		}
		if body.AllowPrint != nil {
			fb.AllowPrint = *body.AllowPrint
		}
		if body.AllowAIAssistant != nil {
			fb.AllowAIAssistant = *body.AllowAIAssistant
		}
		if body.AllowedEmbedOrigins != nil {
			fb.AllowedEmbedOrigins = body.AllowedEmbedOrigins
		}
	})
	if err != nil {
		return err
	}
	w.Header().Set("ETag", fmt.Sprintf(`"v%d"`, max(1, updated.Version)))
	httpx.WriteJSON(w, http.StatusOK, updated)
	return nil
}

func (h *FlipbookHandler) PatchPages(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	body, err := httpx.DecodeJSON[struct {
		Pages        []any `json:"pages"`
		PageManifest []any `json:"pageManifest"`
	}](w, r, 16<<20, false)
	if err != nil {
		return err
	}
	updated, err := h.repo.Update(r.Context(), chi.URLParam(r, "id"), id.ClerkUserID, func(fb *domain.Flipbook) {
		if body.Pages != nil {
			fb.Pages = body.Pages
		}
		if body.PageManifest != nil {
			fb.PageManifest = body.PageManifest
		}
	})
	if err != nil {
		return err
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"pageManifest": updated.PageManifest, "ebook": updated})
	return nil
}

func (h *FlipbookHandler) PatchPassword(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	body, err := httpx.DecodeJSON[struct {
		Password string `json:"password"`
		Passcode string `json:"passcode"`
		Enabled  *bool  `json:"enabled"`
	}](w, r, h.cfg.MaxBodyBytes, false)
	if err != nil {
		return err
	}
	pw := body.Password
	if pw == "" {
		pw = body.Passcode
	}
	protected := pw != ""
	if body.Enabled != nil {
		protected = *body.Enabled
	}
	updated, err := h.repo.Update(r.Context(), chi.URLParam(r, "id"), id.ClerkUserID, func(fb *domain.Flipbook) {
		fb.PasswordProtected = protected
	})
	if err != nil {
		return err
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"passwordProtected": updated.PasswordProtected, "ebook": updated})
	return nil
}

func (h *FlipbookHandler) PatchLeadForm(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	cfg, err := httpx.DecodeJSON[map[string]any](w, r, h.cfg.MaxBodyBytes, false)
	if err != nil {
		return err
	}
	updated, err := h.repo.Update(r.Context(), chi.URLParam(r, "id"), id.ClerkUserID, func(fb *domain.Flipbook) {
		fb.LeadFormConfig = cfg
	})
	if err != nil {
		return err
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"leadFormConfig": updated.LeadFormConfig, "ebook": updated})
	return nil
}

func (h *FlipbookHandler) PatchReaderInput(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	cfg, err := httpx.DecodeJSON[map[string]any](w, r, h.cfg.MaxBodyBytes, false)
	if err != nil {
		return err
	}
	updated, err := h.repo.Update(r.Context(), chi.URLParam(r, "id"), id.ClerkUserID, func(fb *domain.Flipbook) {
		fb.ReaderInputConfig = cfg
	})
	if err != nil {
		return err
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"readerInputConfig": updated.ReaderInputConfig, "ebook": updated})
	return nil
}

func (h *FlipbookHandler) ListLeads(w http.ResponseWriter, r *http.Request) error {
	_, fb, err := h.requireOwnedFlipbook(r)
	if err != nil {
		return err
	}
	h.mu.RLock()
	list := h.leads[fb.ID]
	h.mu.RUnlock()
	if list == nil {
		list = []map[string]any{}
	}
	httpx.WriteJSON(w, http.StatusOK, list)
	return nil
}

func (h *FlipbookHandler) PostLead(w http.ResponseWriter, r *http.Request) error {
	shareToken := chi.URLParam(r, "shareToken")
	bookOrToken := chi.URLParam(r, "id")
	if bookOrToken == "" {
		bookOrToken = shareToken
	}
	body, err := httpx.DecodeJSON[map[string]any](w, r, h.cfg.MaxBodyBytes, false)
	if err != nil || body == nil {
		return apperr.InvalidJSON("Invalid JSON body.")
	}

	ebookID := bookOrToken
	if conn := h.txm.Conn(r.Context()); conn != nil {
		if shareToken != "" {
			err := conn.QueryRow(r.Context(), `
				SELECT sl.flipbook_id::text
				FROM public.share_links sl
				JOIN public.flipbooks f ON f.id = sl.flipbook_id
				WHERE sl.token = $1 AND sl.revoked_at IS NULL AND f.deleted_at IS NULL
				LIMIT 1`, shareToken).Scan(&ebookID)
			if err != nil {
				return postgres.MapError(err, "Share link not found.")
			}
		} else {
			fb, err := h.repo.GetByIDOrSlug(r.Context(), bookOrToken)
			if err != nil {
				return err
			}
			ebookID = fb.ID
		}
		nameStr, _ := body["name"].(string)
		emailStr, _ := body["email"].(string)
		companyStr, _ := body["company"].(string)
		leadID := util.NewUUIDv4()
		body["id"] = leadID
		body["flipbookId"] = ebookID
		body["createdAt"] = time.Now().UTC().Format(time.RFC3339Nano)
		raw, _ := json.Marshal(body)
		if _, err := conn.Exec(r.Context(), `
			INSERT INTO public.flipbook_leads (id, ebook_id, name, email, company, payload)
			VALUES ($1::uuid, $2::uuid, NULLIF($3, ''), NULLIF($4, ''), NULLIF($5, ''), $6::jsonb)
			ON CONFLICT (id) DO NOTHING`,
			leadID, ebookID, strings.TrimSpace(nameStr), strings.TrimSpace(emailStr), strings.TrimSpace(companyStr), string(raw)); err != nil {
			return postgres.MapError(err, "")
		}
	} else {
		body["id"] = util.NewUUIDv4()
		body["flipbookId"] = ebookID
		body["createdAt"] = time.Now().UTC().Format(time.RFC3339Nano)
		h.mu.Lock()
		h.leads[bookOrToken] = append([]map[string]any{body}, h.leads[bookOrToken]...)
		h.mu.Unlock()
	}

	httpx.WriteJSON(w, http.StatusCreated, map[string]any{"success": true, "lead": body})
	return nil
}

func (h *FlipbookHandler) ListReaderInputs(w http.ResponseWriter, r *http.Request) error {
	_, fb, err := h.requireOwnedFlipbook(r)
	if err != nil {
		return err
	}
	h.mu.RLock()
	list := h.readerInputs[fb.ID]
	h.mu.RUnlock()
	if list == nil {
		list = []map[string]any{}
	}
	httpx.WriteJSON(w, http.StatusOK, list)
	return nil
}

func (h *FlipbookHandler) PostReaderInput(w http.ResponseWriter, r *http.Request) error {
	key := chi.URLParam(r, "id")
	if key == "" {
		key = chi.URLParam(r, "shareToken")
	}
	var body map[string]any
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, h.cfg.MaxBodyBytes)).Decode(&body); err != nil || body == nil {
		return apperr.InvalidJSON("Invalid JSON body.")
	}
	body["id"] = util.NewUUIDv4()
	body["ebookId"] = key
	body["createdAt"] = time.Now().UTC().Format(time.RFC3339Nano)

	h.mu.Lock()
	h.readerInputs[key] = append([]map[string]any{body}, h.readerInputs[key]...)
	h.mu.Unlock()
	httpx.WriteJSON(w, http.StatusCreated, body)
	return nil
}

func (h *FlipbookHandler) CreateInteraction(w http.ResponseWriter, r *http.Request) error {
	_, fb, err := h.requireOwnedFlipbook(r)
	if err != nil {
		return err
	}
	var body map[string]any
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, h.cfg.MaxBodyBytes)).Decode(&body); err != nil || body == nil {
		return apperr.InvalidJSON("Invalid JSON body.")
	}
	now := time.Now().UTC().Format(time.RFC3339Nano)
	body["id"] = util.NewUUIDv4()
	body["ebookId"] = fb.ID
	body["createdAt"] = now
	body["updatedAt"] = now

	h.mu.Lock()
	h.interactions[fb.ID] = append(h.interactions[fb.ID], body)
	h.mu.Unlock()
	httpx.WriteJSON(w, http.StatusCreated, body)
	return nil
}

func (h *FlipbookHandler) UpdateInteraction(w http.ResponseWriter, r *http.Request) error {
	_, fb, err := h.requireOwnedFlipbook(r)
	if err != nil {
		return err
	}
	iid := chi.URLParam(r, "interactionId")
	var patch map[string]any
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, h.cfg.MaxBodyBytes)).Decode(&patch); err != nil || patch == nil {
		return apperr.InvalidJSON("Invalid JSON body.")
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	for _, item := range h.interactions[fb.ID] {
		if item["id"] == iid {
			for k, v := range patch {
				item[k] = v
			}
			item["updatedAt"] = time.Now().UTC().Format(time.RFC3339Nano)
			httpx.WriteJSON(w, http.StatusOK, item)
			return nil
		}
	}
	return apperr.NotFound("Interaction not found.")
}

func (h *FlipbookHandler) DeleteInteraction(w http.ResponseWriter, r *http.Request) error {
	_, fb, err := h.requireOwnedFlipbook(r)
	if err != nil {
		return err
	}
	iid := chi.URLParam(r, "interactionId")
	h.mu.Lock()
	list := h.interactions[fb.ID]
	out := make([]map[string]any, 0, len(list))
	for _, item := range list {
		if item["id"] != iid {
			out = append(out, item)
		}
	}
	h.interactions[fb.ID] = out
	h.mu.Unlock()
	httpx.WriteNoContent(w)
	return nil
}

func (h *FlipbookHandler) GetReaderState(w http.ResponseWriter, r *http.Request) error {
	id, _ := clerk.IdentityFromContext(r.Context())
	key := id.ClerkUserID + ":" + chi.URLParam(r, "id")
	h.mu.RLock()
	st, ok := h.readerStates[key]
	h.mu.RUnlock()
	if !ok {
		st = map[string]any{"currentPage": 1, "bookmarks": []int{}}
	}
	httpx.WriteJSON(w, http.StatusOK, st)
	return nil
}

func (h *FlipbookHandler) PutReaderState(w http.ResponseWriter, r *http.Request) error {
	id, _ := clerk.IdentityFromContext(r.Context())
	key := id.ClerkUserID + ":" + chi.URLParam(r, "id")
	var body map[string]any
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, h.cfg.MaxBodyBytes)).Decode(&body); err != nil {
		return apperr.BadRequest("Invalid JSON body.")
	}
	h.mu.Lock()
	h.readerStates[key] = body
	h.mu.Unlock()
	httpx.WriteJSON(w, http.StatusOK, body)
	return nil
}

// PostUpload handles legacy direct multipart uploads (/api/upload) with %PDF- magic byte checks.
func (h *FlipbookHandler) PostUpload(w http.ResponseWriter, r *http.Request) error {
	const maxUpload = 100 << 20
	r.Body = http.MaxBytesReader(w, r.Body, maxUpload)
	if err := r.ParseMultipartForm(32 << 20); err != nil {
		return apperr.BadRequest("Invalid multipart upload or file exceeds 100MB limit.")
	}
	file, header, err := r.FormFile("file")
	if err != nil {
		return apperr.BadRequest("No file was uploaded.")
	}
	defer file.Close()

	data, err := io.ReadAll(file)
	if err != nil {
		return apperr.BadRequest("Failed to read uploaded file.")
	}

	mimeType := header.Header.Get("Content-Type")
	if mimeType == "" {
		mimeType = "application/octet-stream"
	}
	isPDF := mimeType == "application/pdf" || strings.HasSuffix(strings.ToLower(header.Filename), ".pdf")
	if isPDF && (len(data) < 5 || !bytes.Equal(data[:5], []byte("%PDF-"))) {
		return apperr.BadRequest("Rejected: File does not start with valid PDF magic bytes (%PDF-).")
	}

	ext := strings.ToLower(filepath.Ext(header.Filename))
	switch ext {
	case ".pdf", ".png", ".jpg", ".jpeg", ".webp", ".gif", ".mp3", ".mp4", ".wav":
	default:
		return apperr.Validation("Unsupported file extension.", apperr.FieldError{
			Field:   "file",
			Code:    "UNSUPPORTED_EXTENSION",
			Message: "allowed extensions: .pdf, .png, .jpg, .jpeg, .webp, .gif, .mp3, .mp4, .wav",
		})
	}
	key := fmt.Sprintf("flipbooks/%d-%s%s", time.Now().UnixMilli(), util.RandomHex(6), ext)

	provider := "local"
	fileURL := "/uploads/" + key
	if h.r2.IsConfigured() {
		if err := h.r2.PutObject(r.Context(), key, mimeType, data); err == nil {
			provider = "cloudflare-r2"
			fileURL = "/api/assets/r2/" + url.PathEscape(key)
		}
	}
	if provider == "local" {
		dest := filepath.Join(h.cfg.UploadsDir, filepath.FromSlash(key))
		if err := os.MkdirAll(filepath.Dir(dest), 0o755); err != nil {
			return apperr.Internal("Failed to create upload directory.", err)
		}
		if err := os.WriteFile(dest, data, 0o644); err != nil {
			return apperr.Internal("Failed to persist uploaded file.", err)
		}
	}

	httpx.WriteJSON(w, http.StatusOK, map[string]any{
		"success": true,
		"file": map[string]any{
			"originalName":    header.Filename,
			"filename":        key,
			"size":            len(data),
			"mimetype":        mimeType,
			"url":             fileURL,
			"storageProvider": provider,
		},
	})
	return nil
}

// PostPresign handles legacy /api/uploads/presign for direct browser-to-R2 uploads.
func (h *FlipbookHandler) PostPresign(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	body, err := httpx.DecodeJSON[struct {
		Filename    string `json:"filename"`
		ContentType string `json:"contentType"`
		OrgID       string `json:"orgId"`
		FlipbookID  string `json:"flipbookId"`
	}](w, r, h.cfg.MaxBodyBytes, true)
	if err != nil {
		return err
	}
	owner := strings.TrimSpace(body.OrgID)
	if owner == "" {
		owner = id.ClerkUserID
	}
	bookID := strings.TrimSpace(body.FlipbookID)
	if bookID == "" {
		bookID = "fb-" + util.RandomHex(4)
	}
	ct := strings.TrimSpace(body.ContentType)
	if ct == "" {
		ct = "application/pdf"
	}
	ext := filepath.Ext(body.Filename)
	if ext == "" {
		ext = ".pdf"
	}
	key, err := r2.BuildTenantObjectKey(owner, "flipbooks-"+bookID, ext)
	if err != nil {
		return err
	}

	var presigned any
	if h.r2.IsConfigured() {
		const ttl = 15 * time.Minute
		if uploadURL, err := h.r2.PresignPutObject(r.Context(), key, ct, 0, ttl); err == nil {
			presigned = map[string]any{"uploadUrl": uploadURL, "key": key, "expiresIn": int(ttl.Seconds())}
		}
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{
		"flipbookId":             bookID,
		"r2Key":                  key,
		"presigned":              presigned,
		"fallbackUploadEndpoint": "/api/upload",
	})
	return nil
}

// GetR2Asset handles GET /api/assets/r2/{encodedKey} with HMAC signature or Clerk auth check.
func (h *FlipbookHandler) GetR2Asset(w http.ResponseWriter, r *http.Request) error {
	encodedKey := chi.URLParam(r, "encodedKey")
	rawKey, err := url.PathUnescape(encodedKey)
	if err != nil {
		return apperr.BadRequest("Invalid asset key.")
	}
	key, err := r2.SanitizeKey(rawKey)
	if err != nil {
		return err
	}

	q := r.URL.Query()
	secret := h.cfg.AssetSigningSecret
	if secret == "" {
		secret = h.cfg.ShareCookieSecret
	}
	sigOK := verifyAssetSig("/api/assets/r2/"+encodedKey, q.Get("fid"), q.Get("exp"), q.Get("sig"), secret)
	_, authed := clerk.IdentityFromContext(r.Context())
	if !sigOK && !authed {
		return apperr.Forbidden(apperr.CodeForbidden, "Valid signed asset token required.")
	}

	if h.r2.IsConfigured() {
		if signedGet, err := h.r2.PresignGetObject(r.Context(), key, 5*time.Minute); err == nil {
			http.Redirect(w, r, signedGet, http.StatusFound)
			return nil
		}
	}

	localPath := filepath.Join(h.cfg.UploadsDir, filepath.FromSlash(key))
	data, err := os.ReadFile(localPath)
	if err != nil {
		return apperr.NotFound("Asset not found.")
	}
	w.Header().Set("Content-Type", contentTypeByExt(key))
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(data)
	return nil
}

func verifyAssetSig(assetPath, fid, expStr, sig, secret string) bool {
	if fid == "" || expStr == "" || sig == "" || secret == "" {
		return false
	}
	exp, err := strconv.ParseInt(expStr, 10, 64)
	if err != nil || time.Now().Unix() > exp {
		return false
	}
	cleanPath := strings.SplitN(assetPath, "?", 2)[0]
	expected := util.HMACSignBase64URL(fmt.Sprintf("%s:%s:%d", fid, cleanPath, exp), secret)
	return util.ConstantTimeEqual(sig, expected)
}

func contentTypeByExt(key string) string {
	switch strings.ToLower(filepath.Ext(key)) {
	case ".jpg", ".jpeg":
		return "image/jpeg"
	case ".webp":
		return "image/webp"
	case ".png":
		return "image/png"
	case ".pdf":
		return "application/pdf"
	default:
		return "application/octet-stream"
	}
}
