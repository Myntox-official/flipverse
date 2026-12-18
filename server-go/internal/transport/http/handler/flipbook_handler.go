package handler

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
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
	"golang.org/x/sync/errgroup"
	"golang.org/x/sync/singleflight"
)

// FlipbookHandler serves /api/flipbooks, /api/ebooks, editor, uploads, and signed R2 assets.
type FlipbookHandler struct {
	cfg        config.Config
	r2         *r2.Client
	repo       *repository.FlipbookRepo
	txm        *postgres.TxManager
	categories *repository.CategoryRepo
	mediaVault *MediaVaultHandler

	mu              sync.RWMutex
	leads           map[string][]map[string]any
	readerInputs    map[string][]map[string]any
	interactions    map[string][]map[string]any
	readerStates    map[string]map[string]any
	pendingUploads  map[string]string
	publicListCache map[string]cachedPublicList
	publicListSF    singleflight.Group
}

type cachedPublicList struct {
	items     []domain.Flipbook
	total     int
	expiresAt time.Time
}

func (h *FlipbookHandler) invalidatePublicListCache() {
	h.mu.Lock()
	clear(h.publicListCache)
	h.mu.Unlock()
}

// SetCategoryRepo attaches the optional CategoryRepo for category hydration and organize endpoints.
func (h *FlipbookHandler) SetCategoryRepo(c *repository.CategoryRepo) {
	h.categories = c
}

// SetMediaVault attaches the optional MediaVaultHandler for resolving workspace media asset IDs.
func (h *FlipbookHandler) SetMediaVault(mv *MediaVaultHandler) {
	h.mediaVault = mv
}

// NewFlipbookHandler constructs a FlipbookHandler.
func NewFlipbookHandler(cfg config.Config, r2Client *r2.Client, repo *repository.FlipbookRepo, txm *postgres.TxManager) *FlipbookHandler {
	return &FlipbookHandler{
		cfg:             cfg,
		r2:              r2Client,
		repo:            repo,
		txm:             txm,
		leads:           make(map[string][]map[string]any),
		readerInputs:    make(map[string][]map[string]any),
		interactions:    make(map[string][]map[string]any),
		readerStates:    make(map[string]map[string]any),
		pendingUploads:  make(map[string]string),
		publicListCache: make(map[string]cachedPublicList),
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

	search := q.Get("search")
	if search == "" {
		search = q.Get("q")
	}

	isGuest := id.ClerkUserID == ""
	mineFlag := "0"
	if mine {
		mineFlag = "1"
	}
	cacheKey := strings.Join([]string{id.ClerkUserID, mineFlag, status, search, q.Get("collectionId"), q.Get("categoryId"), strconv.Itoa(page), strconv.Itoa(limit)}, "\x00")
	h.mu.RLock()
	cached, ok := h.publicListCache[cacheKey]
	h.mu.RUnlock()
	if ok && time.Now().Before(cached.expiresAt) {
		if isGuest {
			w.Header().Set("Cache-Control", "public, max-age=30, stale-while-revalidate=60")
		}
		w.Header().Set("X-Total-Count", strconv.Itoa(cached.total))
		if q.Get("paginated") == "true" {
			if page < 1 {
				page = 1
			}
			if limit < 1 {
				limit = len(cached.items)
			}
			httpx.WriteJSON(w, http.StatusOK, map[string]any{
				"items": cached.items,
				"total": cached.total,
				"page":  page,
				"limit": limit,
			})
			return nil
		}
		httpx.WriteJSON(w, http.StatusOK, cached.items)
		return nil
	}

	val, sfErr, _ := h.publicListSF.Do(cacheKey, func() (any, error) {
		sfCtx, sfCancel := context.WithTimeout(context.WithoutCancel(r.Context()), 15*time.Second)
		defer sfCancel()
		items, total, listErr := h.repo.List(sfCtx, repository.FlipbookListOptions{
			UserID:       id.ClerkUserID,
			Mine:         mine,
			Search:       search,
			Status:       status,
			CollectionID: q.Get("collectionId"),
			CategoryID:   q.Get("categoryId"),
			Page:         page,
			Limit:        limit,
		})
		if listErr != nil {
			return nil, listErr
		}
		if h.categories != nil && h.txm.Conn(sfCtx) == nil {
			h.categories.AttachCategoriesToFlipbooks(sfCtx, items)
		}
		for i := range items {
			h.resolveFlipbookAssetURLs(sfCtx, &items[i])
		}
		entry := cachedPublicList{
			items:     items,
			total:     total,
			expiresAt: time.Now().Add(30 * time.Second),
		}
		h.mu.Lock()
		h.publicListCache[cacheKey] = entry
		h.mu.Unlock()
		return entry, nil
	})
	if sfErr != nil {
		return sfErr
	}
	if r.Context().Err() != nil {
		return postgres.MapError(r.Context().Err(), "")
	}
	res := val.(cachedPublicList)
	if isGuest {
		w.Header().Set("Cache-Control", "public, max-age=30, stale-while-revalidate=60")
	}
	w.Header().Set("X-Total-Count", strconv.Itoa(res.total))
	if q.Get("paginated") == "true" {
		if page < 1 {
			page = 1
		}
		if limit < 1 {
			limit = len(res.items)
		}
		httpx.WriteJSON(w, http.StatusOK, map[string]any{
			"items": res.items,
			"total": res.total,
			"page":  page,
			"limit": limit,
		})
		return nil
	}
	httpx.WriteJSON(w, http.StatusOK, res.items)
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
	if fb.UserID != id.ClerkUserID {
		passHash := fb.PasswordHash
		fb = sanitizePublicFlipbook(fb)
		if fb.PasswordProtected {
			passcode := r.Header.Get("X-Flipbook-Passcode")
			if passHash == "" || passcode == "" || !util.VerifyPasscode(passcode, passHash) {
				fb.Pages = []any{}
				fb.PageManifest = []any{}
				fb.StoragePath = nil
				fb.ManifestURL = nil
				fb.Hotspots = nil
				w.Header().Set("ETag", fmt.Sprintf(`"v%d"`, max(1, fb.Version)))
				httpx.WriteJSON(w, http.StatusOK, fb)
				return nil
			}
		}
	}
	h.resolveFlipbookAssetURLs(r.Context(), &fb)
	w.Header().Set("ETag", fmt.Sprintf(`"v%d"`, max(1, fb.Version)))
	httpx.WriteJSON(w, http.StatusOK, fb)
	return nil
}

func resolveR2AssetURL(ctx context.Context, r2Client *r2.Client, bucketName, raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" || strings.HasPrefix(trimmed, "data:") || strings.HasPrefix(trimmed, "http://") || strings.HasPrefix(trimmed, "https://") {
		return trimmed
	}
	key := trimmed
	if strings.HasPrefix(key, "/api/assets/r2/") {
		key = strings.TrimPrefix(key, "/api/assets/r2/")
	}
	key = strings.TrimLeft(key, "/")
	if bucketName != "" && strings.HasPrefix(key, bucketName+"/") {
		key = strings.TrimPrefix(key, bucketName+"/")
	}
	if r2Client != nil && key != "" && !strings.HasPrefix(trimmed, "/uploads/") {
		if signed, err := r2Client.PresignGetObject(ctx, key, 15*time.Minute); err == nil && signed != "" {
			return signed
		}
		if pub := r2Client.PublicURL(key); pub != "" {
			return pub
		}
	}
	return raw
}

func resolveFlipbookR2AssetURLs(ctx context.Context, r2Client *r2.Client, bucketName string, mv *MediaVaultHandler, fb *domain.Flipbook) {
	if fb == nil {
		return
	}
	if fb.ThumbnailURL != nil && *fb.ThumbnailURL != "" {
		v := resolveR2AssetURL(ctx, r2Client, bucketName, *fb.ThumbnailURL)
		fb.ThumbnailURL = &v
	}
	if fb.StoragePath != nil && *fb.StoragePath != "" {
		v := resolveR2AssetURL(ctx, r2Client, bucketName, *fb.StoragePath)
		fb.StoragePath = &v
	}
	if fb.ManifestURL != nil && *fb.ManifestURL != "" {
		v := resolveR2AssetURL(ctx, r2Client, bucketName, *fb.ManifestURL)
		fb.ManifestURL = &v
	}
	for i := range fb.Pages {
		if m, ok := fb.Pages[i].(map[string]any); ok {
			for _, field := range []string{"imageUrl", "lowResUrl", "highResUrl"} {
				if s, ok := m[field].(string); ok && s != "" {
					m[field] = resolveR2AssetURL(ctx, r2Client, bucketName, s)
				}
			}
		}
	}
	for i := range fb.PageManifest {
		if m, ok := fb.PageManifest[i].(map[string]any); ok {
			for _, field := range []string{"imageUrl", "lowResUrl", "highResUrl"} {
				if s, ok := m[field].(string); ok && s != "" {
					m[field] = resolveR2AssetURL(ctx, r2Client, bucketName, s)
				}
			}
		}
	}
	if mv != nil && fb.StyleConfig != nil {
		allowPublic := fb.Visibility == "public" || fb.PublishStatus == "published" || fb.PublishStatus == "unlisted"
		resolveEditorMediaRefs(ctx, mv, fb.StyleConfig, allowPublic)
	}
}

func (h *FlipbookHandler) resolveAssetURL(ctx context.Context, raw string) string {
	return resolveR2AssetURL(ctx, h.r2, h.cfg.R2BucketName, raw)
}

func (h *FlipbookHandler) resolveFlipbookAssetURLs(ctx context.Context, fb *domain.Flipbook) {
	resolveFlipbookR2AssetURLs(ctx, h.r2, h.cfg.R2BucketName, h.mediaVault, fb)
}

func resolveEditorMediaRefs(ctx context.Context, mv *MediaVaultHandler, style map[string]any, allowPublic bool) {
	if mv == nil || style == nil {
		return
	}
	type mediaTask struct {
		targetMap map[string]any
		urlField  string
		assetID   string
	}
	var tasks []mediaTask
	if logo, ok := style["logo"].(map[string]any); ok {
		if aid, ok := logo["assetId"].(string); ok && aid != "" {
			tasks = append(tasks, mediaTask{targetMap: logo, urlField: "imageUrl", assetID: aid})
		}
	}
	if bg, ok := style["background"].(map[string]any); ok {
		if aid, ok := bg["imageAssetId"].(string); ok && aid != "" {
			tasks = append(tasks, mediaTask{targetMap: bg, urlField: "imageUrl", assetID: aid})
		}
	}
	if audio, ok := style["backgroundAudio"].(map[string]any); ok {
		if aid, ok := audio["assetId"].(string); ok && aid != "" {
			tasks = append(tasks, mediaTask{targetMap: audio, urlField: "audioUrl", assetID: aid})
		}
	}
	if len(tasks) == 0 {
		return
	}
	if len(tasks) == 1 {
		if u := mv.ResolveAssetID(ctx, tasks[0].assetID, allowPublic); u != "" {
			tasks[0].targetMap[tasks[0].urlField] = u
		}
		return
	}
	var mu sync.Mutex
	var g errgroup.Group
	for _, t := range tasks {
		t := t
		g.Go(func() error {
			if u := mv.ResolveAssetID(ctx, t.assetID, allowPublic); u != "" {
				mu.Lock()
				t.targetMap[t.urlField] = u
				mu.Unlock()
			}
			return nil
		})
	}
	_ = g.Wait()
}

// sanitizePublicFlipbook strips owner and internal tenant identifiers before returning a flipbook to non-owners.
func sanitizePublicFlipbook(fb domain.Flipbook) domain.Flipbook {
	fb.UserID = ""
	fb.CreatedBy = ""
	fb.WorkspaceID = ""
	fb.OrgID = nil
	fb.R2Prefix = nil
	fb.PasswordHash = ""
	return fb
}

type createFlipbookRequest struct {
	WorkspaceID         string         `json:"workspaceId"`
	OrgID               *string        `json:"orgId"`
	CollectionID        *string        `json:"collectionId"`
	Title               string         `json:"title"`
	Subtitle            string         `json:"subtitle"`
	Slug                string         `json:"slug"`
	Description         string         `json:"description"`
	Visibility          string         `json:"visibility"`
	PublishStatus       string         `json:"publishStatus"`
	AccessMode          string         `json:"accessMode"`
	Status              string         `json:"status"`
	StoragePath         *string        `json:"storagePath"`
	ThumbnailURL        *string        `json:"thumbnailUrl"`
	ManifestURL         *string        `json:"manifestUrl"`
	R2Prefix            *string        `json:"r2Prefix"`
	AllowedEmbedOrigins []string       `json:"allowedEmbedOrigins"`
	Pages               []any          `json:"pages"`
	PageManifest        []any          `json:"pageManifest"`
	Settings            map[string]any `json:"settings"`
	StyleConfig         map[string]any `json:"styleConfig"`
	LeadFormConfig      map[string]any `json:"leadFormConfig"`
	ReaderInputConfig   map[string]any `json:"readerInputConfig"`
	Hotspots            []any          `json:"hotspots"`
	AllowDownload       bool           `json:"allowDownload"`
	AllowPrint          bool           `json:"allowPrint"`
	AllowAIAssistant    bool           `json:"allowAiAssistant"`
	SizeBytes           int64          `json:"sizeBytes"`
}

func (h *FlipbookHandler) Create(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	req, err := httpx.DecodeJSON[createFlipbookRequest](w, r, 16<<20, false)
	if err != nil {
		return err
	}
	if strings.TrimSpace(req.Title) == "" {
		return apperr.Validation("Title is required.", apperr.FieldError{Field: "title", Code: "REQUIRED", Message: "required"})
	}
	if req.StoragePath != nil && strings.TrimSpace(*req.StoragePath) != "" {
		sp := strings.TrimSpace(*req.StoragePath)
		if err := validateHTTPOrRelativeURL(sp); err != nil {
			cleanKey, keyErr := r2.SanitizeKey(sp)
			if keyErr != nil || strings.Contains(sp, ":") {
				return apperr.Validation("Invalid URL field.", apperr.FieldError{Field: "storagePath", Code: "INVALID_URL", Message: err.Error()})
			}
			if !h.canAccessAssetKey(r.Context(), id.ClerkUserID, cleanKey) {
				return apperr.Forbidden(apperr.CodeForbidden, "Storage key does not belong to your workspace.")
			}
		}
	}
	if req.ThumbnailURL != nil && strings.TrimSpace(*req.ThumbnailURL) != "" {
		if err := validateThumbnailURL(strings.TrimSpace(*req.ThumbnailURL)); err != nil {
			return apperr.Validation("Invalid URL field.", apperr.FieldError{Field: "thumbnailUrl", Code: "INVALID_URL", Message: err.Error()})
		}
	}
	if req.ManifestURL != nil && strings.TrimSpace(*req.ManifestURL) != "" {
		if err := validateHTTPOrRelativeURL(strings.TrimSpace(*req.ManifestURL)); err != nil {
			return apperr.Validation("Invalid URL field.", apperr.FieldError{Field: "manifestUrl", Code: "INVALID_URL", Message: err.Error()})
		}
	}
	wsID := strings.TrimSpace(req.WorkspaceID)
	if wsID == "" {
		wsID = strings.TrimSpace(r.Header.Get("x-org-id"))
	}
	if err := h.requireScopeMutatePermission(r.Context(), id.ClerkUserID, wsID); err != nil {
		return err
	}
	if err := h.verifyStyleAssetRefs(r.Context(), id, wsID, req.StyleConfig); err != nil {
		return err
	}
	fb := domain.Flipbook{
		ID:                  util.NewUUIDv4(),
		UserID:              id.ClerkUserID,
		CreatedBy:           id.ClerkUserID,
		WorkspaceID:         wsID,
		OrgID:               req.OrgID,
		CollectionID:        req.CollectionID,
		Title:               strings.TrimSpace(req.Title),
		Subtitle:            req.Subtitle,
		Slug:                strings.TrimSpace(req.Slug),
		Description:         req.Description,
		StoragePath:         req.StoragePath,
		ThumbnailURL:        req.ThumbnailURL,
		ManifestURL:         req.ManifestURL,
		R2Prefix:            req.R2Prefix,
		Visibility:          req.Visibility,
		PublishStatus:       req.PublishStatus,
		AccessMode:          req.AccessMode,
		AllowedEmbedOrigins: req.AllowedEmbedOrigins,
		Status:              req.Status,
		Pages:               req.Pages,
		PageManifest:        req.PageManifest,
		Settings:            req.Settings,
		StyleConfig:         req.StyleConfig,
		LeadFormConfig:      req.LeadFormConfig,
		ReaderInputConfig:   req.ReaderInputConfig,
		Hotspots:            req.Hotspots,
		AllowDownload:       req.AllowDownload,
		AllowPrint:          req.AllowPrint,
		AllowAIAssistant:    req.AllowAIAssistant,
		SizeBytes:           max(0, req.SizeBytes),
	}
	if sanitized, ok := httpx.SanitizeJSONValue(fb.Settings).(map[string]any); ok {
		fb.Settings = sanitized
	}
	created, err := h.createWithFreeQuotaCheck(r.Context(), id.ClerkUserID, wsID, fb)
	if err != nil {
		return err
	}
	h.invalidatePublicListCache()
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
	if err := h.requireMutatePermission(r.Context(), id.ClerkUserID); err != nil {
		return err
	}
	patch, err := httpx.DecodeJSON[map[string]any](w, r, 16<<20, false)
	if err != nil {
		return err
	}
	if rawStyle, ok := patch["styleConfig"].(map[string]any); ok {
		if err := h.verifyStyleAssetRefs(r.Context(), id, strings.TrimSpace(r.Header.Get("x-org-id")), rawStyle); err != nil {
			return err
		}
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
		if rawCol, hasCol := patch["collectionId"]; hasCol {
			if rawCol == nil {
				fb.CollectionID = nil
			} else if colStr, ok := rawCol.(string); ok {
				if colStr == "" {
					fb.CollectionID = nil
				} else if util.IsUUID(colStr) {
					fb.CollectionID = &colStr
				}
			}
		}
		if v, ok := patch["thumbnailUrl"].(string); ok && strings.TrimSpace(v) != "" {
			if validateThumbnailURL(strings.TrimSpace(v)) == nil {
				cleanThumb := strings.TrimSpace(v)
				fb.ThumbnailURL = &cleanThumb
			}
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
	})
	if err != nil {
		return err
	}
	h.invalidatePublicListCache()
	w.Header().Set("ETag", fmt.Sprintf(`"v%d"`, max(1, updated.Version)))
	httpx.WriteJSON(w, http.StatusOK, updated)
	return nil
}

func (h *FlipbookHandler) Delete(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	if err := h.requireMutatePermission(r.Context(), id.ClerkUserID); err != nil {
		return err
	}
	bookID := chi.URLParam(r, "id")
	if err := h.repo.Delete(r.Context(), bookID, id.ClerkUserID); err != nil {
		return err
	}
	h.invalidatePublicListCache()
	h.purgeFlipbookR2Objects(r.Context(), bookID)
	httpx.WriteNoContent(w)
	return nil
}

func (h *FlipbookHandler) purgeFlipbookR2Objects(ctx context.Context, bookID string) {
	if h.r2 == nil || strings.TrimSpace(bookID) == "" {
		return
	}
	pCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
	defer cancel()
	_ = h.r2.DeletePrefix(pCtx, "flipbooks/"+strings.TrimSpace(bookID)+"/")
}

func (h *FlipbookHandler) BulkDelete(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	if err := h.requireMutatePermission(r.Context(), id.ClerkUserID); err != nil {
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
	for _, bookID := range deleted {
		h.purgeFlipbookR2Objects(r.Context(), bookID)
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"deletedCount": len(deleted), "deletedIds": deleted})
	return nil
}

func (h *FlipbookHandler) Duplicate(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	if err := h.requireMutatePermission(r.Context(), id.ClerkUserID); err != nil {
		return err
	}
	orig, err := h.repo.GetByIDOrSlug(r.Context(), chi.URLParam(r, "id"))
	if err != nil {
		return err
	}
	if orig.UserID != id.ClerkUserID {
		return apperr.NotFound("Flipbook not found.")
	}
	if _, err := h.createWithFreeQuotaCheck(r.Context(), id.ClerkUserID, orig.WorkspaceID, domain.Flipbook{}); err != nil && !errors.Is(err, errQuotaPreflightOnly) {
		return err
	}
	copyFB, err := h.repo.Duplicate(r.Context(), orig.ID, id.ClerkUserID)
	if err != nil {
		return err
	}
	w.Header().Set("ETag", fmt.Sprintf(`"v%d"`, max(1, copyFB.Version)))
	httpx.WriteJSON(w, http.StatusCreated, copyFB)
	return nil
}

var errQuotaPreflightOnly = errors.New("quota preflight only")

func (h *FlipbookHandler) createWithFreeQuotaCheck(ctx context.Context, userID, orgID string, fb domain.Flipbook) (domain.Flipbook, error) {
	var created domain.Flipbook
	run := func(txCtx context.Context) error {
		if conn := h.txm.Conn(txCtx); conn != nil && orgID == "" {
			_, _ = conn.Exec(txCtx, `SELECT pg_advisory_xact_lock(hashtext($1))`, userID)
			plan := "free"
			var activeCount int
			_ = conn.QueryRow(txCtx, `SELECT COALESCE(plan_tier, 'free') FROM public.profiles WHERE id = $1`, userID).Scan(&plan)
			_ = conn.QueryRow(txCtx, `SELECT COUNT(*)::int FROM public.flipbooks WHERE user_id = $1 AND deleted_at IS NULL`, userID).Scan(&activeCount)
			if plan == "free" && activeCount >= 3 {
				return apperr.Forbidden("PLAN_UPGRADE_REQUIRED", "Free plan limit of 3 books reached. Please upgrade to Standard or Enterprise.")
			}
		}
		if fb.ID == "" {
			return errQuotaPreflightOnly
		}
		var cErr error
		created, cErr = h.repo.Create(txCtx, fb)
		return cErr
	}
	if h.txm != nil {
		err := h.txm.WithTx(ctx, run)
		return created, err
	}
	err := run(ctx)
	return created, err
}

func (h *FlipbookHandler) requireScopeMutatePermission(ctx context.Context, userID, orgID string) error {
	if err := h.requireMutatePermission(ctx, userID); err != nil {
		return err
	}
	if orgID != "" && orgID != userID {
		if !util.IsUUID(orgID) {
			return apperr.BadRequest("Invalid organization ID.")
		}
		conn := h.txm.Conn(ctx)
		if conn != nil {
			var roleStr, statusStr string
			if err := conn.QueryRow(ctx,
				`SELECT role, status FROM public.workspace_members WHERE workspace_id = $1::uuid AND user_id = $2 LIMIT 1`,
				orgID, userID,
			).Scan(&roleStr, &statusStr); err != nil {
				return apperr.Forbidden(apperr.CodeForbiddenWorkspace, "You are not a member of the target workspace.")
			}
			if statusStr != string(domain.MemberActive) {
				return apperr.Forbidden(apperr.CodeMemberSuspended, "Your organization membership is suspended.")
			}
			if domain.Role(roleStr) == domain.RoleViewer {
				return apperr.Forbidden(apperr.CodeForbidden, "Viewers have read-only access in this organization.")
			}
		}
	}
	return nil
}

func (h *FlipbookHandler) verifyStyleAssetRefs(ctx context.Context, id domain.AuthIdentity, orgID string, style map[string]any) error {
	if h.mediaVault == nil || h.mediaVault.repo == nil || style == nil {
		return nil
	}
	effectiveOrg := strings.TrimSpace(orgID)
	if effectiveOrg == "" && id.OrgID != "" && util.IsUUID(id.OrgID) {
		effectiveOrg = id.OrgID
	}
	var ids []string
	if logo, ok := style["logo"].(map[string]any); ok {
		if aid, ok := logo["assetId"].(string); ok && strings.TrimSpace(aid) != "" {
			ids = append(ids, strings.TrimSpace(aid))
		}
	}
	if bg, ok := style["background"].(map[string]any); ok {
		if aid, ok := bg["imageAssetId"].(string); ok && strings.TrimSpace(aid) != "" {
			ids = append(ids, strings.TrimSpace(aid))
		}
	}
	if audio, ok := style["backgroundAudio"].(map[string]any); ok {
		if aid, ok := audio["assetId"].(string); ok && strings.TrimSpace(aid) != "" {
			ids = append(ids, strings.TrimSpace(aid))
		}
	}
	for _, aid := range ids {
		asset, aErr := h.mediaVault.repo.GetByID(ctx, aid)
		if aErr != nil {
			return apperr.BadRequest("Referenced media asset does not exist.")
		}
		if effectiveOrg != "" {
			if asset.OrganizationID == nil || *asset.OrganizationID != effectiveOrg {
				return apperr.Forbidden(apperr.CodeForbidden, "Media asset does not belong to this organization workspace.")
			}
		} else if asset.OrganizationID != nil || asset.UserID != id.ClerkUserID {
			return apperr.Forbidden(apperr.CodeForbidden, "Media asset does not belong to your workspace.")
		}
	}
	return nil
}

func (h *FlipbookHandler) requireMutatePermission(ctx context.Context, userID string) error {
	conn := h.txm.Conn(ctx)
	if conn == nil {
		return nil
	}
	var roleStr string
	var isSuspended bool
	if err := conn.QueryRow(ctx,
		`SELECT COALESCE(role, 'viewer'), COALESCE(is_suspended, false) FROM public.profiles WHERE id = $1 LIMIT 1`,
		userID,
	).Scan(&roleStr, &isSuspended); err != nil {
		return apperr.Forbidden(apperr.CodeForbidden, "Account profile could not be verified.")
	}
	if isSuspended {
		return apperr.Forbidden(apperr.CodeAccountSuspended, "Account is suspended.")
	}
	if domain.Role(roleStr) == domain.RoleViewer {
		return apperr.Forbidden(apperr.CodeForbidden, "Viewers have read-only access.")
	}
	return nil
}

func (h *FlipbookHandler) requireOwnedFlipbook(r *http.Request) (domain.AuthIdentity, domain.Flipbook, error) {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return domain.AuthIdentity{}, domain.Flipbook{}, err
	}
	bookID := chi.URLParam(r, "id")
	var fb domain.Flipbook
	g, gCtx := errgroup.WithContext(r.Context())
	g.Go(func() error {
		return h.requireMutatePermission(gCtx, id.ClerkUserID)
	})
	g.Go(func() error {
		loaded, getErr := h.repo.GetByIDOrSlug(gCtx, bookID)
		if getErr != nil {
			return getErr
		}
		fb = loaded
		return nil
	})
	if err := g.Wait(); err != nil {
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
	h.resolveFlipbookAssetURLs(r.Context(), &fb)
	httpx.WriteJSON(w, http.StatusOK, map[string]any{
		"flipbook":          fb,
		"ebook":             fb,
		"styleConfig":       fb.StyleConfig,
		"pageManifest":      fb.PageManifest,
		"leadFormConfig":    fb.LeadFormConfig,
		"readerInputConfig": fb.ReaderInputConfig,
		"passwordProtected": fb.PasswordProtected,
		"interactions":      []any{},
	})
	return nil
}

func (h *FlipbookHandler) PatchStyle(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	if err := h.requireMutatePermission(r.Context(), id.ClerkUserID); err != nil {
		return err
	}
	style, err := httpx.DecodeJSON[map[string]any](w, r, h.cfg.MaxBodyBytes, false)
	if err != nil {
		return err
	}
	if err := h.verifyStyleAssetRefs(r.Context(), id, strings.TrimSpace(r.Header.Get("x-org-id")), style); err != nil {
		return err
	}
	updated, err := h.repo.Update(r.Context(), chi.URLParam(r, "id"), id.ClerkUserID, func(fb *domain.Flipbook) {
		fb.StyleConfig = style
	})
	if err != nil {
		return err
	}
	h.resolveFlipbookAssetURLs(r.Context(), &updated)
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"styleConfig": updated.StyleConfig, "editorConfig": updated.StyleConfig, "flipbook": updated, "ebook": updated})
	return nil
}

func (h *FlipbookHandler) PatchEditorConfig(w http.ResponseWriter, r *http.Request) error {
	id, fb, err := h.requireOwnedFlipbook(r)
	if err != nil {
		return err
	}
	cfg, err := httpx.DecodeJSON[domain.EditorConfig](w, r, h.cfg.MaxBodyBytes, true)
	if err != nil {
		return err
	}
	if err := cfg.ValidateAndNormalize(len(fb.Pages)); err != nil {
		return err
	}

	// Anti-IDOR: verify any referenced media asset belongs to the caller's workspace
	cfgMap := cfg.ToMap()
	if err := h.verifyStyleAssetRefs(r.Context(), id, strings.TrimSpace(r.Header.Get("x-org-id")), cfgMap); err != nil {
		return err
	}
	updated, err := h.repo.Update(r.Context(), fb.ID, id.ClerkUserID, func(book *domain.Flipbook) {
		book.StyleConfig = cfgMap
		if cfg.TitleCard.Title != "" {
			book.Title = cfg.TitleCard.Title
		}
		book.Subtitle = cfg.TitleCard.Subtitle
	})
	if err != nil {
		return err
	}
	h.resolveFlipbookAssetURLs(r.Context(), &updated)
	httpx.WriteJSON(w, http.StatusOK, map[string]any{
		"editorConfig": updated.StyleConfig,
		"styleConfig":  updated.StyleConfig,
		"flipbook":     updated,
		"ebook":        updated,
	})
	return nil
}

func (h *FlipbookHandler) PatchPublishSettings(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	if err := h.requireMutatePermission(r.Context(), id.ClerkUserID); err != nil {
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
	updated, err := h.repo.UpdatePublishSettings(r.Context(), chi.URLParam(r, "id"), id.ClerkUserID, repository.PublishSettingsPatch{
		Title:               body.Title,
		Subtitle:            body.Subtitle,
		Description:         body.Description,
		Visibility:          body.Visibility,
		PublishStatus:       body.PublishStatus,
		AllowDownload:       body.AllowDownload,
		AllowPrint:          body.AllowPrint,
		AllowAIAssistant:    body.AllowAIAssistant,
		AllowedEmbedOrigins: body.AllowedEmbedOrigins,
	})
	if err != nil {
		return err
	}
	h.invalidatePublicListCache()
	w.Header().Set("ETag", fmt.Sprintf(`"v%d"`, max(1, updated.Version)))
	httpx.WriteJSON(w, http.StatusOK, updated)
	return nil
}

func (h *FlipbookHandler) PatchPages(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	if err := h.requireMutatePermission(r.Context(), id.ClerkUserID); err != nil {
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
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"pageManifest": updated.PageManifest, "flipbook": updated, "ebook": updated})
	return nil
}

func (h *FlipbookHandler) PatchPassword(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	if err := h.requireMutatePermission(r.Context(), id.ClerkUserID); err != nil {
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
	if protected && pw != "" && len(pw) < 6 {
		return apperr.Validation("Passcode must be at least 6 characters.", apperr.FieldError{
			Field: "password", Code: "OUT_OF_RANGE", Message: "minimum length is 6",
		})
	}
	var passHash string
	if protected && pw != "" {
		var hashErr error
		passHash, hashErr = util.HashPasscode(pw)
		if hashErr != nil {
			return apperr.Internal("Failed to hash flipbook passcode.", hashErr)
		}
	}
	updated, err := h.repo.Update(r.Context(), chi.URLParam(r, "id"), id.ClerkUserID, func(fb *domain.Flipbook) {
		fb.PasswordProtected = protected
		if !protected {
			fb.PasswordHash = ""
		} else if passHash != "" {
			fb.PasswordHash = passHash
		}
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
	if err := h.requireMutatePermission(r.Context(), id.ClerkUserID); err != nil {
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
	if err := h.requireMutatePermission(r.Context(), id.ClerkUserID); err != nil {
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
			if fb.PublishStatus == "draft" || fb.Visibility == "private" {
				return apperr.NotFound("Flipbook not found.")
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
	shareToken := chi.URLParam(r, "shareToken")
	key := chi.URLParam(r, "id")
	if key == "" {
		key = shareToken
	}
	if conn := h.txm.Conn(r.Context()); conn != nil {
		if shareToken != "" {
			var ebookID string
			err := conn.QueryRow(r.Context(), `
				SELECT sl.flipbook_id::text
				FROM public.share_links sl
				JOIN public.flipbooks f ON f.id = sl.flipbook_id
				WHERE sl.token = $1 AND sl.revoked_at IS NULL AND f.deleted_at IS NULL
				LIMIT 1`, shareToken).Scan(&ebookID)
			if err != nil || ebookID == "" {
				return apperr.NotFound("Share link not found.")
			}
			key = ebookID
		} else {
			fb, err := h.repo.GetByIDOrSlug(r.Context(), key)
			if err != nil || fb.PublishStatus == "draft" || fb.Visibility == "private" {
				return apperr.NotFound("Flipbook not found.")
			}
			key = fb.ID
		}
	} else if key != "" && shareToken == "" {
		if fb, err := h.repo.GetByIDOrSlug(r.Context(), key); err != nil || fb.PublishStatus == "draft" || fb.Visibility == "private" {
			return apperr.NotFound("Flipbook not found.")
		}
	}
	body, err := httpx.DecodeJSON[map[string]any](w, r, min(h.cfg.MaxBodyBytes, 64<<10), false)
	if err != nil || body == nil {
		return apperr.InvalidJSON("Invalid JSON body.")
	}
	body["id"] = util.NewUUIDv4()
	body["ebookId"] = key
	body["createdAt"] = time.Now().UTC().Format(time.RFC3339Nano)

	h.mu.Lock()
	if len(h.readerInputs) >= 4096 {
		clear(h.readerInputs)
	}
	list := append([]map[string]any{body}, h.readerInputs[key]...)
	if len(list) > 200 {
		list = list[:200]
	}
	h.readerInputs[key] = list
	h.mu.Unlock()
	httpx.WriteJSON(w, http.StatusCreated, body)
	return nil
}

func (h *FlipbookHandler) CreateInteraction(w http.ResponseWriter, r *http.Request) error {
	_, fb, err := h.requireOwnedFlipbook(r)
	if err != nil {
		return err
	}
	body, err := httpx.DecodeJSON[map[string]any](w, r, h.cfg.MaxBodyBytes, false)
	if err != nil || body == nil {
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
	patch, err := httpx.DecodeJSON[map[string]any](w, r, h.cfg.MaxBodyBytes, false)
	if err != nil || patch == nil {
		return apperr.InvalidJSON("Invalid JSON body.")
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	for _, item := range h.interactions[fb.ID] {
		if item["id"] == iid {
			for k, v := range patch {
				if k == "id" || k == "ebookId" || k == "createdAt" {
					continue
				}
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
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	key := id.ClerkUserID + ":" + chi.URLParam(r, "id")
	body, err := httpx.DecodeJSON[map[string]any](w, r, h.cfg.MaxBodyBytes, false)
	if err != nil || body == nil {
		return apperr.BadRequest("Invalid JSON body.")
	}
	h.mu.Lock()
	h.readerStates[key] = body
	h.mu.Unlock()
	httpx.WriteJSON(w, http.StatusOK, body)
	return nil
}

// PostUpload handles legacy direct multipart uploads (/api/upload) with magic-byte and content-type checks.
func (h *FlipbookHandler) PostUpload(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	if err := h.requireMutatePermission(r.Context(), id.ClerkUserID); err != nil {
		return err
	}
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

	tmp, err := os.CreateTemp("", "fv-upload-*")
	if err != nil {
		return apperr.Internal("Failed to allocate upload buffer.", err)
	}
	defer func() {
		_ = tmp.Close()
		_ = os.Remove(tmp.Name())
	}()

	bufPtr := util.CopyBufferPool.Get().(*[]byte)
	written, err := io.CopyBuffer(tmp, file, *bufPtr)
	util.CopyBufferPool.Put(bufPtr)
	if err != nil {
		return apperr.BadRequest("Failed to stream uploaded file.")
	}
	if _, err := tmp.Seek(0, io.SeekStart); err != nil {
		return apperr.Internal("Failed to rewind upload stream.", err)
	}

	var headBuf [512]byte
	headN, _ := io.ReadFull(tmp, headBuf[:])
	head := headBuf[:headN]
	detected := http.DetectContentType(head)
	if strings.HasPrefix(detected, "text/html") || strings.Contains(detected, "xml") {
		return apperr.BadRequest("Rejected: Executable or markup content is not allowed.")
	}
	if ext == ".pdf" && (len(head) < 5 || !bytes.Equal(head[:5], []byte("%PDF-"))) {
		return apperr.BadRequest("Rejected: File does not start with valid PDF magic bytes (%PDF-).")
	}
	if err := validateDetectedImageMIME(ext, detected); err != nil {
		return apperr.BadRequest(err.Error())
	}
	if _, err := tmp.Seek(0, io.SeekStart); err != nil {
		return apperr.Internal("Failed to rewind upload stream.", err)
	}

	mimeType := detected
	if ext == ".pdf" {
		mimeType = "application/pdf"
	}
	key, err := r2.BuildTenantObjectKey(id.ClerkUserID, "uploads", ext)
	if err != nil {
		return err
	}

	if h.r2 == nil || !h.r2.IsConfigured() {
		return apperr.ServiceUnavailable("Cloudflare R2 storage is not configured.", nil)
	}
	if err := h.r2.PutObjectStream(r.Context(), key, mimeType, tmp, written); err != nil {
		return apperr.ServiceUnavailable("Failed to upload file to Cloudflare R2.", err)
	}
	provider := "cloudflare-r2"
	fileURL := "/api/assets/r2/" + url.PathEscape(key)
	if pub := h.r2.PublicURL(key); pub != "" {
		fileURL = pub
	}

	httpx.WriteJSON(w, http.StatusOK, map[string]any{
		"success": true,
		"file": map[string]any{
			"originalName":    header.Filename,
			"filename":        key,
			"size":            written,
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
	if err := h.requireMutatePermission(r.Context(), id.ClerkUserID); err != nil {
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
	owner := id.ClerkUserID
	if reqOrg := strings.TrimSpace(body.OrgID); reqOrg != "" && reqOrg != id.ClerkUserID {
		if !h.isWorkspaceMember(r.Context(), reqOrg, id.ClerkUserID) {
			return apperr.Forbidden(apperr.CodeForbidden, "You are not a member of the requested organization.")
		}
		owner = reqOrg
	}
	bookID := strings.TrimSpace(body.FlipbookID)
	if bookID == "" {
		bookID = "fb-" + util.RandomHex(4)
	}
	ct := strings.TrimSpace(body.ContentType)
	if ct == "" {
		ct = "application/pdf"
	}
	ext := strings.ToLower(filepath.Ext(body.Filename))
	if ext == "" {
		ext = ".pdf"
	}
	switch ext {
	case ".pdf", ".png", ".jpg", ".jpeg", ".webp", ".gif", ".mp3", ".mp4", ".wav":
	default:
		return apperr.Validation("Unsupported file extension.", apperr.FieldError{Field: "filename", Code: "UNSUPPORTED_EXTENSION", Message: "unsupported extension"})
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
	if encodedKey == "" {
		encodedKey = chi.URLParam(r, "*")
	}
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
	id, authed := clerk.IdentityFromContext(r.Context())
	if !sigOK && (!authed || !h.canAccessAssetKey(r.Context(), id.ClerkUserID, key)) {
		return apperr.Forbidden(apperr.CodeForbidden, "Valid signed asset token or owner access required.")
	}

	if h.r2 == nil || !h.r2.IsConfigured() {
		return apperr.ServiceUnavailable("Cloudflare R2 storage is not configured.", nil)
	}
	if rangeHdr := r.Header.Get("Range"); rangeHdr != "" {
		body, ct, cr, cl, err := h.r2.GetObjectRange(r.Context(), key, rangeHdr)
		if err != nil {
			return apperr.NotFound("Asset not found.")
		}
		defer body.Close()
		w.Header().Set("Content-Type", ct)
		w.Header().Set("Accept-Ranges", "bytes")
		w.Header().Set("Cache-Control", "private, max-age=300")
		if cr != "" {
			w.Header().Set("Content-Range", cr)
		}
		if cl >= 0 {
			w.Header().Set("Content-Length", strconv.FormatInt(cl, 10))
		}
		status := http.StatusOK
		if cr != "" {
			status = http.StatusPartialContent
		}
		w.WriteHeader(status)
		bufPtr := util.CopyBufferPool.Get().(*[]byte)
		_, _ = io.CopyBuffer(w, body, *bufPtr)
		util.CopyBufferPool.Put(bufPtr)
		return nil
	}
	signedGet, err := h.r2.PresignGetObject(r.Context(), key, 5*time.Minute)
	if err != nil {
		return apperr.NotFound("Asset not found.")
	}
	w.Header().Set("Cache-Control", "private, max-age=300")
	w.Header().Set("Accept-Ranges", "bytes")
	http.Redirect(w, r, signedGet, http.StatusFound)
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

func validateHTTPOrRelativeURL(raw string) error {
	if strings.HasPrefix(raw, "/") && !strings.HasPrefix(raw, "//") {
		return nil
	}
	u, err := url.Parse(raw)
	if err != nil || u.Host == "" {
		return fmt.Errorf("invalid URL")
	}
	s := strings.ToLower(u.Scheme)
	if s != "http" && s != "https" {
		return fmt.Errorf("URL must use http or https")
	}
	host := strings.ToLower(strings.TrimSpace(u.Hostname()))
	if host == "metadata.google.internal" || host == "169.254.169.254" {
		return fmt.Errorf("disallowed metadata host")
	}
	if ip := net.ParseIP(host); ip != nil {
		if ip.IsLoopback() || ip.IsLinkLocalUnicast() || ip.IsLinkLocalMulticast() || ip.IsPrivate() || ip.IsUnspecified() {
			return fmt.Errorf("disallowed private or loopback IP")
		}
	}
	return nil
}

func validateThumbnailURL(raw string) error {
	lower := strings.ToLower(raw)
	if strings.HasPrefix(lower, "data:") {
		for _, prefix := range []string{
			"data:image/png;base64,",
			"data:image/jpeg;base64,",
			"data:image/jpg;base64,",
			"data:image/webp;base64,",
			"data:image/gif;base64,",
		} {
			if strings.HasPrefix(lower, prefix) {
				return nil
			}
		}
		return fmt.Errorf("unsupported data URL image type")
	}
	return validateHTTPOrRelativeURL(raw)
}

func validateDetectedImageMIME(ext, detected string) error {
	switch ext {
	case ".png":
		if detected != "image/png" {
			return fmt.Errorf("file content does not match .png")
		}
	case ".jpg", ".jpeg":
		if detected != "image/jpeg" {
			return fmt.Errorf("file content does not match .jpg/.jpeg")
		}
	case ".gif":
		if detected != "image/gif" {
			return fmt.Errorf("file content does not match .gif")
		}
	case ".webp":
		if detected != "image/webp" {
			return fmt.Errorf("file content does not match .webp")
		}
	}
	return nil
}

func (h *FlipbookHandler) isWorkspaceMember(ctx context.Context, workspaceID, userID string) bool {
	if h.txm == nil {
		return false
	}
	conn := h.txm.Conn(ctx)
	if conn == nil {
		return false
	}
	var one int
	return conn.QueryRow(ctx, `SELECT 1 FROM workspace_members WHERE workspace_id = $1 AND user_id = $2 AND status = 'active' LIMIT 1`, workspaceID, userID).Scan(&one) == nil
}

func (h *FlipbookHandler) canAccessAssetKey(ctx context.Context, userID, key string) bool {
	if strings.HasPrefix(key, userID+"/") || strings.HasPrefix(key, "tenants/"+userID+"/") {
		return true
	}
	firstSeg, rest, _ := strings.Cut(key, "/")
	if firstSeg == "flipbooks" {
		bookID, _, _ := strings.Cut(rest, "/")
		if bookID != "" {
			if fb, err := h.repo.GetByIDOrSlug(ctx, bookID); err == nil {
				if fb.UserID == userID {
					return true
				}
				if fb.OrgID != nil && *fb.OrgID != "" {
					return h.isWorkspaceMember(ctx, *fb.OrgID, userID)
				}
			}
		}
		return false
	}
	if firstSeg != "" {
		return h.isWorkspaceMember(ctx, firstSeg, userID)
	}
	return false
}

const maxPDFUploadBytes int64 = 100 * 1024 * 1024

func (h *FlipbookHandler) checkFreeUploadQuota(ctx context.Context, userID, orgID string) error {
	if h.txm == nil || orgID != "" {
		return nil
	}
	conn := h.txm.Conn(ctx)
	if conn == nil {
		return nil
	}
	plan := "free"
	var activeCount int
	_ = conn.QueryRow(ctx, `SELECT COALESCE(plan_tier, 'free') FROM public.profiles WHERE id = $1`, userID).Scan(&plan)
	_ = conn.QueryRow(ctx, `SELECT COUNT(*)::int FROM public.flipbooks WHERE user_id = $1 AND deleted_at IS NULL`, userID).Scan(&activeCount)
	if plan == "free" && activeCount >= 3 {
		return apperr.New(http.StatusForbidden, "PLAN_UPGRADE_REQUIRED", "Free plan limit of 3 ebooks reached. Upgrade to Standard or Enterprise.")
	}
	return nil
}

func formatTitleFromFilename(filename string) string {
	base := strings.TrimSuffix(filepath.Base(strings.TrimSpace(filename)), filepath.Ext(filename))
	base = strings.NewReplacer("-", " ", "_", " ").Replace(base)
	base = strings.Join(strings.Fields(base), " ")
	if base == "" {
		return "Untitled Flipbook"
	}
	return base
}

// PostEbookPresign handles POST /api/ebooks/uploads/presign with strict RBAC, Free 3-book cap, and 100MB PDF validation.
func (h *FlipbookHandler) PostEbookPresign(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	if err := h.requireMutatePermission(r.Context(), id.ClerkUserID); err != nil {
		return err
	}
	body, err := httpx.DecodeJSON[struct {
		Filename    string `json:"filename"`
		ContentType string `json:"contentType"`
		SizeBytes   int64  `json:"sizeBytes"`
		OrgID       string `json:"orgId"`
	}](w, r, 32<<10, true)
	if err != nil {
		return err
	}
	orgID := strings.TrimSpace(body.OrgID)
	if orgID != "" && orgID != id.ClerkUserID {
		if err := h.requireScopeMutatePermission(r.Context(), id.ClerkUserID, orgID); err != nil {
			return err
		}
	} else {
		orgID = ""
	}
	if err := h.checkFreeUploadQuota(r.Context(), id.ClerkUserID, orgID); err != nil {
		return err
	}
	if strings.TrimSpace(body.Filename) == "" || strings.ToLower(filepath.Ext(body.Filename)) != ".pdf" {
		return apperr.Validation("Only .pdf files are supported.", apperr.FieldError{
			Field: "filename", Code: "INVALID_FILENAME", Message: "must end with .pdf",
		})
	}
	if strings.TrimSpace(body.ContentType) != "application/pdf" {
		return apperr.Validation("Content-Type must be application/pdf.", apperr.FieldError{
			Field: "contentType", Code: "INVALID_CONTENT_TYPE", Message: "must be application/pdf",
		})
	}
	if body.SizeBytes <= 0 || body.SizeBytes > maxPDFUploadBytes {
		return apperr.Validation("PDF size must be between 1 byte and 100 MB.", apperr.FieldError{
			Field: "sizeBytes", Code: "INVALID_SIZE", Message: "1 byte to 100 MB allowed",
		})
	}

	ebookID := util.NewUUIDv4()
	objectKey := fmt.Sprintf("flipbooks/%s/source/%s.pdf", ebookID, util.NewUUIDv4())
	h.mu.Lock()
	if len(h.pendingUploads) >= 4096 {
		clear(h.pendingUploads)
	}
	h.pendingUploads[objectKey] = id.ClerkUserID
	h.mu.Unlock()
	var uploadURL string
	if h.r2 != nil && h.r2.IsConfigured() {
		u, err := h.r2.PresignPutObject(r.Context(), objectKey, "application/pdf", body.SizeBytes, 15*time.Minute)
		if err != nil {
			return apperr.ServiceUnavailable("Failed to mint R2 upload URL.", err)
		}
		uploadURL = u
	}

	httpx.WriteJSON(w, http.StatusOK, map[string]any{
		"uploadUrl":              uploadURL,
		"objectKey":              objectKey,
		"ebookId":                ebookID,
		"fallbackUploadEndpoint": "/api/upload",
	})
	return nil
}

// PostEbookUploadComplete handles POST /api/ebooks/uploads/complete, verifies R2 object + %PDF- magic bytes, creates draft flipbook, and returns 202 Accepted.
func (h *FlipbookHandler) PostEbookUploadComplete(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	if err := h.requireMutatePermission(r.Context(), id.ClerkUserID); err != nil {
		return err
	}
	body, err := httpx.DecodeJSON[struct {
		EbookID      string  `json:"ebookId"`
		ObjectKey    string  `json:"objectKey"`
		Filename     string  `json:"filename"`
		SizeBytes    int64   `json:"sizeBytes"`
		OrgID        string  `json:"orgId"`
		CollectionID *string `json:"collectionId"`
	}](w, r, 32<<10, true)
	if err != nil {
		return err
	}

	orgID := strings.TrimSpace(body.OrgID)
	if orgID != "" && orgID != id.ClerkUserID {
		if err := h.requireScopeMutatePermission(r.Context(), id.ClerkUserID, orgID); err != nil {
			return err
		}
	} else {
		orgID = ""
	}
	if err := h.checkFreeUploadQuota(r.Context(), id.ClerkUserID, orgID); err != nil {
		return err
	}

	objectKey, err := r2.SanitizeKey(body.ObjectKey)
	if err != nil {
		return apperr.BadRequest("Invalid objectKey.")
	}
	ebookID := strings.TrimSpace(body.EbookID)
	h.mu.Lock()
	expectedOwner, hasPending := h.pendingUploads[objectKey]
	if hasPending {
		delete(h.pendingUploads, objectKey)
	}
	h.mu.Unlock()
	if hasPending {
		if expectedOwner != id.ClerkUserID {
			return apperr.Forbidden(apperr.CodeForbidden, "Upload objectKey does not belong to the caller.")
		}
	} else {
		validTenantPrefix := strings.HasPrefix(objectKey, "tenants/"+id.ClerkUserID+"/") || (orgID != "" && strings.HasPrefix(objectKey, "tenants/"+orgID+"/"))
		validBookPrefix := util.IsUUID(ebookID) && strings.HasPrefix(objectKey, "flipbooks/"+ebookID+"/source/")
		if !validTenantPrefix && !validBookPrefix {
			return apperr.Forbidden(apperr.CodeForbidden, "Upload objectKey does not belong to your workspace.")
		}
		if validBookPrefix {
			if existingBook, gErr := h.repo.GetByIDOrSlug(r.Context(), ebookID); gErr == nil && existingBook.UserID != id.ClerkUserID {
				return apperr.Forbidden(apperr.CodeForbidden, "Flipbook does not belong to the caller.")
			}
		}
	}
	sizeBytes := body.SizeBytes
	if h.r2 != nil && h.r2.IsConfigured() {
		headSize, _, err := h.r2.HeadObject(r.Context(), objectKey)
		if err != nil {
			return apperr.BadRequest("Uploaded PDF was not found in Cloudflare R2.")
		}
		if headSize <= 0 || headSize > maxPDFUploadBytes {
			return apperr.Validation("Uploaded PDF exceeds the 100 MB limit.", apperr.FieldError{
				Field: "sizeBytes", Code: "INVALID_SIZE", Message: "must be <= 100 MB",
			})
		}
		sizeBytes = headSize
		rc, _, _, _, rangeErr := h.r2.GetObjectRange(r.Context(), objectKey, "bytes=0-15")
		if rangeErr == nil && rc != nil {
			var magic [16]byte
			n, _ := io.ReadFull(rc, magic[:])
			_ = rc.Close()
			if n < 5 || !bytes.Equal(magic[:5], []byte("%PDF-")) {
				return apperr.BadRequest("Rejected: Uploaded file does not start with valid PDF magic bytes (%PDF-).")
			}
		}
	}

	if !util.IsUUID(ebookID) {
		ebookID = util.NewUUIDv4()
	}
	var orgPtr *string
	if orgID != "" {
		orgPtr = &orgID
	}
	title := formatTitleFromFilename(body.Filename)
	sp := objectKey
	fb := domain.Flipbook{
		ID:               ebookID,
		UserID:           id.ClerkUserID,
		CreatedBy:        id.ClerkUserID,
		WorkspaceID:      orgID,
		OrgID:            orgPtr,
		CollectionID:     body.CollectionID,
		Title:            title,
		Description:      "",
		StoragePath:      &sp,
		ProcessingStatus: "processing",
		Visibility:       "private",
		PublishStatus:    "draft",
		Status:           "draft",
		SizeBytes:        sizeBytes,
		Pages:            []any{},
	}
	created, err := h.repo.Create(r.Context(), fb)
	if err != nil {
		return err
	}
	h.invalidatePublicListCache()
	h.resolveFlipbookAssetURLs(r.Context(), &created)
	jobID := util.NewUUIDv4()
	httpx.WriteJSON(w, http.StatusAccepted, map[string]any{
		"ebook": created,
		"jobId": jobID,
	})
	return nil
}

// PatchEbookOrganize handles PATCH /api/ebooks/{id}/organize for post-upload title, folder, categories, cover, and draft/published status.
func (h *FlipbookHandler) PatchEbookOrganize(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	if err := h.requireMutatePermission(r.Context(), id.ClerkUserID); err != nil {
		return err
	}
	bookID := chi.URLParam(r, "id")
	existing, err := h.repo.GetByIDOrSlug(r.Context(), bookID)
	if err != nil {
		return err
	}
	orgID := ""
	if existing.OrgID != nil {
		orgID = *existing.OrgID
	}
	if orgID != "" {
		if err := h.requireScopeMutatePermission(r.Context(), id.ClerkUserID, orgID); err != nil {
			return err
		}
	} else if existing.UserID != id.ClerkUserID {
		return apperr.Forbidden(apperr.CodeForbidden, "You do not own this ebook.")
	}

	body, err := httpx.DecodeJSON[struct {
		Title        *string   `json:"title"`
		Description  *string   `json:"description"`
		CollectionID *string   `json:"collectionId"`
		ClearFolder  bool      `json:"clearCollection"`
		CategoryIDs  *[]string `json:"categoryIds"`
		CoverKey     *string   `json:"coverKey"`
		Status       *string   `json:"status"`
	}](w, r, 64<<10, true)
	if err != nil {
		return err
	}

	var hasFieldUpdates bool
	if body.Title != nil {
		t := strings.TrimSpace(*body.Title)
		if t == "" {
			return apperr.Validation("Title cannot be empty.", apperr.FieldError{Field: "title", Code: "REQUIRED", Message: "required"})
		}
		hasFieldUpdates = true
	}
	var resolvedCollectionID *string
	if body.ClearFolder {
		hasFieldUpdates = true
	} else if body.CollectionID != nil {
		cid := strings.TrimSpace(*body.CollectionID)
		if cid == "" {
			hasFieldUpdates = true
		} else {
			if !util.IsUUID(cid) {
				return apperr.BadRequest("Invalid collectionId.")
			}
			if conn := h.txm.Conn(r.Context()); conn != nil {
				var one int
				if err := conn.QueryRow(r.Context(), `
					SELECT 1 FROM public.collections
					WHERE id = $1::uuid AND (
						($3 <> '' AND organization_id = $3::uuid)
						OR ($3 = '' AND user_id = $2 AND organization_id IS NULL)
					) LIMIT 1`, cid, id.ClerkUserID, orgID).Scan(&one); err != nil {
					return apperr.Forbidden(apperr.CodeForbidden, "Target folder does not belong to this workspace.")
				}
			}
			resolvedCollectionID = &cid
			hasFieldUpdates = true
		}
	}
	var sanitizedCoverKey string
	if body.CoverKey != nil && strings.TrimSpace(*body.CoverKey) != "" {
		ck, keyErr := r2.SanitizeKey(*body.CoverKey)
		if keyErr != nil {
			return apperr.BadRequest("Invalid coverKey.")
		}
		if !h.canAccessAssetKey(r.Context(), id.ClerkUserID, ck) {
			return apperr.Forbidden(apperr.CodeForbidden, "Cover key does not belong to your workspace.")
		}
		sanitizedCoverKey = ck
		hasFieldUpdates = true
	}
	var nextStatus string
	if body.Status != nil {
		s := strings.ToLower(strings.TrimSpace(*body.Status))
		if s != "published" && s != "draft" {
			return apperr.Validation("Status must be draft or published.", apperr.FieldError{Field: "status", Code: "INVALID_STATUS", Message: "must be draft or published"})
		}
		nextStatus = s
		hasFieldUpdates = true
	}
	if body.Description != nil {
		hasFieldUpdates = true
	}

	updated := existing
	if hasFieldUpdates {
		updated, err = h.repo.Update(r.Context(), bookID, id.ClerkUserID, func(fb *domain.Flipbook) {
			if body.Title != nil {
				fb.Title = strings.TrimSpace(*body.Title)
			}
			if body.Description != nil {
				fb.Description = strings.TrimSpace(*body.Description)
			}
			if body.ClearFolder || (body.CollectionID != nil && resolvedCollectionID == nil) {
				fb.CollectionID = nil
			} else if resolvedCollectionID != nil {
				fb.CollectionID = resolvedCollectionID
			}
			if sanitizedCoverKey != "" {
				fb.ThumbnailURL = &sanitizedCoverKey
			}
			if nextStatus == "published" {
				fb.Status = "published"
				fb.PublishStatus = "published"
				fb.Visibility = "public"
			} else if nextStatus == "draft" {
				fb.Status = "draft"
				fb.PublishStatus = "draft"
				fb.Visibility = "private"
			}
		})
		if err != nil {
			return err
		}
	}
	if body.CategoryIDs != nil && h.categories != nil {
		cats, catErr := h.categories.SetEbookCategories(r.Context(), id.ClerkUserID, orgID, bookID, *body.CategoryIDs)
		if catErr != nil {
			return catErr
		}
		updated.Categories = cats
	} else if h.categories != nil {
		slice := []domain.Flipbook{updated}
		h.categories.AttachCategoriesToFlipbooks(r.Context(), slice)
		updated = slice[0]
	}
	h.resolveFlipbookAssetURLs(r.Context(), &updated)
	h.invalidatePublicListCache()
	httpx.WriteJSON(w, http.StatusOK, updated)
	return nil
}
