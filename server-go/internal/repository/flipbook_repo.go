package repository

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"sync"
	"time"

	"flipbook/server-go/internal/apperr"
	"flipbook/server-go/internal/domain"
	"flipbook/server-go/internal/platform/logger"
	"flipbook/server-go/internal/platform/postgres"
	"flipbook/server-go/internal/util"

	"github.com/jackc/pgx/v5"
)

// FlipbookListOptions filters and paginates flipbook queries.
type FlipbookListOptions struct {
	UserID       string
	Mine         bool
	Search       string
	Status       string
	CollectionID string
	CategoryID   string
	Page         int
	Limit        int
}

// FlipbookRepo provides flipbook persistence backed by Neon Postgres (TxManager) or an in-memory map for unit tests.
type FlipbookRepo struct {
	txm      *postgres.TxManager
	memBooks []domain.Flipbook
	mu       sync.RWMutex
}

// NewFlipbookRepo constructs a FlipbookRepo.
func NewFlipbookRepo(txm *postgres.TxManager) *FlipbookRepo {
	return &FlipbookRepo{
		txm: txm,
	}
}

func cloneMapShallow(src map[string]any) map[string]any {
	if src == nil {
		return nil
	}
	dst := make(map[string]any, len(src))
	for k, v := range src {
		if nested, ok := v.(map[string]any); ok {
			dst[k] = cloneMapShallow(nested)
		} else {
			dst[k] = v
		}
	}
	return dst
}

func cloneFlipbookMaps(fb domain.Flipbook) domain.Flipbook {
	fb.Settings = cloneMapShallow(fb.Settings)
	fb.StyleConfig = cloneMapShallow(fb.StyleConfig)
	fb.LeadFormConfig = cloneMapShallow(fb.LeadFormConfig)
	fb.ReaderInputConfig = cloneMapShallow(fb.ReaderInputConfig)
	return fb
}

func getOrInitMap(parent map[string]any, key string) map[string]any {
	if existing, ok := parent[key].(map[string]any); ok && existing != nil {
		return existing
	}
	created := map[string]any{}
	parent[key] = created
	return created
}

func setDefaultKey(m map[string]any, key string, val any) {
	if _, ok := m[key]; !ok || m[key] == nil {
		m[key] = val
	}
}

// EnsureFlipbookSettingsDefaults guarantees settings and settings.navigation are
// populated on every serialized Flipbook so frontend readers and share controls
// never encounter undefined nested settings.
func EnsureFlipbookSettingsDefaults(fb *domain.Flipbook) {
	if fb.Settings == nil {
		fb.Settings = map[string]any{}
	}
	branding := getOrInitMap(fb.Settings, "branding")
	setDefaultKey(branding, "showWatermark", false)

	look := getOrInitMap(fb.Settings, "lookAndFeel")
	setDefaultKey(look, "flipEffect", "magazine")
	setDefaultKey(look, "hardCover", true)
	setDefaultKey(look, "shadows", true)
	setDefaultKey(look, "cornerCurl", true)
	setDefaultKey(look, "sound", true)
	setDefaultKey(look, "backgroundType", "color")
	setDefaultKey(look, "backgroundColor", "#EDF1F5")
	setDefaultKey(look, "backgroundGradient", "")

	nav := getOrInitMap(fb.Settings, "navigation")
	setDefaultKey(nav, "direction", "ltr")
	setDefaultKey(nav, "toolbarPosition", "bottom")
	setDefaultKey(nav, "allowDownload", fb.AllowDownload)
	setDefaultKey(nav, "allowPrint", fb.AllowPrint)
	setDefaultKey(nav, "allowShare", true)
	setDefaultKey(nav, "allowFullscreen", true)
	setDefaultKey(nav, "allowZoom", true)
	setDefaultKey(nav, "showThumbnails", true)
	setDefaultKey(nav, "showToc", true)
	setDefaultKey(nav, "showSearch", true)
	setDefaultKey(nav, "autoFlip", false)
	setDefaultKey(nav, "autoFlipDelay", 5)

	lead := getOrInitMap(fb.Settings, "leadCapture")
	setDefaultKey(lead, "enabled", false)
	setDefaultKey(lead, "promptPage", 2)
}

func normalizeFlipbook(fb *domain.Flipbook) {
	now := time.Now().UTC().Format(time.RFC3339Nano)
	if fb.ID == "" {
		fb.ID = util.NewUUIDv4()
	}
	if fb.Title == "" {
		fb.Title = "Untitled Flipbook"
	}
	if fb.Slug == "" {
		fb.Slug = util.Slugify(fb.Title, "flipbook")
	}
	if fb.Visibility == "" {
		fb.Visibility = "private"
	}
	if fb.PublishStatus == "" {
		if fb.Visibility == "public" {
			fb.PublishStatus = "published"
		} else {
			fb.PublishStatus = "draft"
		}
	}
	if fb.ProcessingStatus == "" {
		fb.ProcessingStatus = "ready"
	}
	if fb.AccessMode == "" {
		fb.AccessMode = "public_link"
	}
	if fb.AllowedEmbedOrigins == nil {
		fb.AllowedEmbedOrigins = []string{}
	}
	if fb.Pages == nil {
		fb.Pages = []any{}
	}
	if fb.PageManifest == nil {
		fb.PageManifest = []any{}
	}
	EnsureFlipbookSettingsDefaults(fb)
	if fb.StyleConfig == nil {
		fb.StyleConfig = map[string]any{}
	}
	if fb.LeadFormConfig == nil {
		fb.LeadFormConfig = map[string]any{}
	}
	if fb.ReaderInputConfig == nil {
		fb.ReaderInputConfig = map[string]any{}
	}
	if fb.CreatedAt == "" {
		fb.CreatedAt = now
	}
	fb.UpdatedAt = now
	if fb.Version < 1 {
		fb.Version = 1
	}
	if fb.ViewsCount < fb.Views {
		fb.ViewsCount = fb.Views
	}
	fb.Views = fb.ViewsCount
}

func (r *FlipbookRepo) List(ctx context.Context, opts FlipbookListOptions) ([]domain.Flipbook, int, error) {
	if r.txm.Conn(ctx) != nil {
		return r.listPg(ctx, opts)
	}

	r.mu.RLock()
	defer r.mu.RUnlock()

	search := strings.ToLower(strings.TrimSpace(opts.Search))
	status := strings.ToLower(strings.TrimSpace(opts.Status))

	filtered := make([]domain.Flipbook, 0, len(r.memBooks))
	for _, fb := range r.memBooks {
		if fb.DeletedAt != nil {
			continue
		}
		if opts.Mine {
			if opts.UserID == "" || fb.UserID != opts.UserID {
				continue
			}
		} else if fb.Visibility != "public" && fb.UserID != opts.UserID {
			continue
		}
		if search != "" &&
			!strings.Contains(strings.ToLower(fb.Title), search) &&
			!strings.Contains(strings.ToLower(fb.Description), search) {
			continue
		}
		if status != "" && status != "all" {
			if strings.ToLower(fb.Visibility) != status && strings.ToLower(fb.PublishStatus) != status {
				continue
			}
		}
		filtered = append(filtered, fb)
	}

	total := len(filtered)
	if opts.Limit > 0 {
		page := max(opts.Page, 1)
		start := (page - 1) * opts.Limit
		if start >= total {
			return []domain.Flipbook{}, total, nil
		}
		filtered = filtered[start:min(start+opts.Limit, total)]
	}
	return filtered, total, nil
}

func (r *FlipbookRepo) VerifyOwnerID(ctx context.Context, idOrSlug, userID string) (string, error) {
	if conn := r.txm.Conn(ctx); conn != nil {
		qCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
		defer cancel()
		whereClause := "slug = $1"
		if util.IsUUID(idOrSlug) {
			whereClause = "id = $1::uuid"
		}
		var bookID, ownerID string
		err := conn.QueryRow(qCtx, `
			SELECT id::text, COALESCE(user_id,'')
			FROM public.flipbooks
			WHERE deleted_at IS NULL AND `+whereClause+`
			LIMIT 1`, idOrSlug,
		).Scan(&bookID, &ownerID)
		if err != nil {
			return "", postgres.MapError(err, "Flipbook not found.")
		}
		if ownerID != userID {
			return "", apperr.NotFound("Flipbook not found.")
		}
		return bookID, nil
	}

	r.mu.RLock()
	defer r.mu.RUnlock()
	for _, fb := range r.memBooks {
		if fb.DeletedAt == nil && (fb.ID == idOrSlug || fb.Slug == idOrSlug) {
			if fb.UserID != userID {
				return "", apperr.NotFound("Flipbook not found.")
			}
			return fb.ID, nil
		}
	}
	return "", apperr.NotFound("Flipbook not found.")
}

func (r *FlipbookRepo) GetByIDOrSlug(ctx context.Context, idOrSlug string) (domain.Flipbook, error) {
	if r.txm.Conn(ctx) != nil {
		return r.getPg(ctx, idOrSlug)
	}

	r.mu.RLock()
	defer r.mu.RUnlock()

	for _, fb := range r.memBooks {
		if fb.DeletedAt == nil && (fb.ID == idOrSlug || fb.Slug == idOrSlug) {
			if fb.Version < 1 {
				fb.Version = 1
			}
			return cloneFlipbookMaps(fb), nil
		}
	}
	return domain.Flipbook{}, apperr.NotFound("Flipbook not found.")
}

func (r *FlipbookRepo) Create(ctx context.Context, fb domain.Flipbook) (domain.Flipbook, error) {
	normalizeFlipbook(&fb)
	if r.txm.Conn(ctx) != nil {
		return fb, r.upsertPg(ctx, fb)
	}

	r.mu.Lock()
	defer r.mu.Unlock()

	r.memBooks = append([]domain.Flipbook{fb}, r.memBooks...)
	return fb, nil
}

// PublishSettingsPatch updates lightweight publication metadata and access flags
// without fetching or rewriting heavy pages/page_manifest JSONB payloads.
type PublishSettingsPatch struct {
	Title               *string
	Subtitle            *string
	Description         *string
	Visibility          *string
	PublishStatus       *string
	AllowDownload       *bool
	AllowPrint          *bool
	AllowAIAssistant    *bool
	AllowedEmbedOrigins []string
}

func populateFlipbookFields(fb *domain.Flipbook, pagesJSON, manifestJSON, settingsJSON, styleJSON, leadJSON, readerJSON []byte, createdAt, updatedAt time.Time) {
	_ = json.Unmarshal(pagesJSON, &fb.Pages)
	_ = json.Unmarshal(manifestJSON, &fb.PageManifest)
	_ = json.Unmarshal(settingsJSON, &fb.Settings)
	_ = json.Unmarshal(styleJSON, &fb.StyleConfig)
	_ = json.Unmarshal(leadJSON, &fb.LeadFormConfig)
	_ = json.Unmarshal(readerJSON, &fb.ReaderInputConfig)
	EnsureFlipbookSettingsDefaults(fb)
	fb.Views = fb.ViewsCount
	fb.AllowAIAssistant = true
	fb.CreatedAt = createdAt.UTC().Format(time.RFC3339Nano)
	fb.UpdatedAt = updatedAt.UTC().Format(time.RFC3339Nano)
}

func (r *FlipbookRepo) Update(ctx context.Context, id, userID string, mutate func(*domain.Flipbook)) (domain.Flipbook, error) {
	return r.UpdateVersioned(ctx, id, userID, 0, mutate)
}

// UpdatePublishSettings atomically updates publication metadata/flags in a single
// SQL round-trip without transferring or rewriting full pages/page_manifest JSONB.
func (r *FlipbookRepo) UpdatePublishSettings(ctx context.Context, idOrSlug, userID string, patch PublishSettingsPatch) (domain.Flipbook, error) {
	if strings.TrimSpace(idOrSlug) == "" {
		return domain.Flipbook{}, apperr.NotFound("Flipbook not found.")
	}
	if r.txm.Conn(ctx) != nil {
		return r.updatePublishSettingsPg(ctx, idOrSlug, userID, patch)
	}

	r.mu.Lock()
	defer r.mu.Unlock()

	for i := range r.memBooks {
		if (r.memBooks[i].ID == idOrSlug || r.memBooks[i].Slug == idOrSlug) && r.memBooks[i].DeletedAt == nil {
			if r.memBooks[i].UserID != userID {
				return domain.Flipbook{}, apperr.NotFound("Flipbook not found.")
			}
			fb := &r.memBooks[i]
			if patch.Title != nil && strings.TrimSpace(*patch.Title) != "" {
				fb.Title = *patch.Title
			}
			if patch.Subtitle != nil {
				fb.Subtitle = *patch.Subtitle
			}
			if patch.Description != nil {
				fb.Description = *patch.Description
			}
			if patch.Visibility != nil {
				fb.Visibility = *patch.Visibility
			}
			if patch.PublishStatus != nil {
				fb.PublishStatus = *patch.PublishStatus
			}
			if patch.AllowDownload != nil {
				fb.AllowDownload = *patch.AllowDownload
			}
			if patch.AllowPrint != nil {
				fb.AllowPrint = *patch.AllowPrint
			}
			if patch.AllowAIAssistant != nil {
				fb.AllowAIAssistant = *patch.AllowAIAssistant
			}
			if patch.AllowedEmbedOrigins != nil {
				fb.AllowedEmbedOrigins = patch.AllowedEmbedOrigins
			}
			fb.Version = max(1, fb.Version) + 1
			normalizeFlipbook(fb)
			nav := getOrInitMap(fb.Settings, "navigation")
			if patch.AllowDownload != nil {
				nav["allowDownload"] = fb.AllowDownload
			}
			if patch.AllowPrint != nil {
				nav["allowPrint"] = fb.AllowPrint
			}
			return cloneFlipbookMaps(*fb), nil
		}
	}
	return domain.Flipbook{}, apperr.NotFound("Flipbook not found.")
}

// UpdateVersioned updates a flipbook atomically, enforcing expectedVersion when > 0 and returning CONFLICT_STALE_VERSION on mismatch.
func (r *FlipbookRepo) UpdateVersioned(ctx context.Context, id, userID string, expectedVersion int, mutate func(*domain.Flipbook)) (domain.Flipbook, error) {
	if r.txm.Conn(ctx) != nil {
		fb, err := r.getPg(ctx, id)
		if err != nil {
			return domain.Flipbook{}, err
		}
		if fb.UserID != userID {
			return domain.Flipbook{}, apperr.NotFound("Flipbook not found.")
		}
		if expectedVersion > 0 && fb.Version != expectedVersion {
			return domain.Flipbook{}, apperr.StaleVersion("This flipbook was modified elsewhere. Review latest changes before saving.", fb.Version)
		}
		prevVer := max(1, fb.Version)
		mutate(&fb)
		fb.Version = prevVer + 1
		normalizeFlipbook(&fb)
		return fb, r.updatePgVersioned(ctx, fb, prevVer)
	}

	r.mu.Lock()
	defer r.mu.Unlock()

	for i := range r.memBooks {
		if r.memBooks[i].ID == id && r.memBooks[i].DeletedAt == nil {
			if r.memBooks[i].UserID != userID {
				return domain.Flipbook{}, apperr.NotFound("Flipbook not found.")
			}
			if r.memBooks[i].Version < 1 {
				r.memBooks[i].Version = 1
			}
			if expectedVersion > 0 && r.memBooks[i].Version != expectedVersion {
				return domain.Flipbook{}, apperr.StaleVersion("This flipbook was modified elsewhere. Review latest changes before saving.", r.memBooks[i].Version)
			}
			mutate(&r.memBooks[i])
			r.memBooks[i].Version++
			normalizeFlipbook(&r.memBooks[i])
			return cloneFlipbookMaps(r.memBooks[i]), nil
		}
	}
	return domain.Flipbook{}, apperr.NotFound("Flipbook not found.")
}

func (r *FlipbookRepo) Delete(ctx context.Context, id, userID string) error {
	if conn := r.txm.Conn(ctx); conn != nil {
		fb, err := r.getPg(ctx, id)
		if err != nil {
			return err
		}
		if fb.UserID != userID {
			return apperr.NotFound("Flipbook not found.")
		}
		_, err = conn.Exec(ctx, `UPDATE public.flipbooks SET deleted_at = now(), updated_at = now() WHERE id = $1 AND deleted_at IS NULL`, id)
		return postgres.MapError(err, "")
	}

	r.mu.Lock()
	defer r.mu.Unlock()

	found := false
	now := time.Now().UTC().Format(time.RFC3339Nano)
	for i := range r.memBooks {
		if r.memBooks[i].ID == id && r.memBooks[i].DeletedAt == nil {
			if r.memBooks[i].UserID != userID {
				return apperr.NotFound("Flipbook not found.")
			}
			r.memBooks[i].DeletedAt = &now
			r.memBooks[i].UpdatedAt = now
			found = true
			break
		}
	}
	if !found {
		return apperr.NotFound("Flipbook not found.")
	}
	return nil
}

// BulkDelete soft-deletes multiple flipbooks owned by userID in a single statement/lock instead of looping N+1 queries.
func (r *FlipbookRepo) BulkDelete(ctx context.Context, ids []string, userID string) ([]string, error) {
	if len(ids) == 0 {
		return []string{}, nil
	}
	if conn := r.txm.Conn(ctx); conn != nil {
		validIDs := make([]string, 0, len(ids))
		for _, id := range ids {
			if util.IsUUID(id) {
				validIDs = append(validIDs, id)
			}
		}
		if len(validIDs) == 0 {
			return []string{}, nil
		}
		rows, err := conn.Query(ctx, `
			UPDATE public.flipbooks
			SET deleted_at = now(), updated_at = now()
			WHERE id = ANY($1::uuid[]) AND user_id = $2 AND deleted_at IS NULL
			RETURNING id::text`, validIDs, userID)
		if err != nil {
			return nil, postgres.MapError(err, "")
		}
		defer rows.Close()
		var deleted []string
		for rows.Next() {
			var id string
			if err := rows.Scan(&id); err != nil {
				return nil, postgres.MapError(err, "")
			}
			deleted = append(deleted, id)
		}
		return deleted, postgres.MapError(rows.Err(), "")
	}

	r.mu.Lock()
	defer r.mu.Unlock()

	want := make(map[string]struct{}, len(ids))
	for _, id := range ids {
		want[id] = struct{}{}
	}
	now := time.Now().UTC().Format(time.RFC3339Nano)
	var deleted []string
	for i := range r.memBooks {
		fb := &r.memBooks[i]
		if _, match := want[fb.ID]; match && fb.DeletedAt == nil && fb.UserID == userID {
			fb.DeletedAt = &now
			fb.UpdatedAt = now
			deleted = append(deleted, fb.ID)
		}
	}
	return deleted, nil
}

// PurgeSoftDeletedBefore permanently removes soft-deleted flipbooks older than cutoff and returns R2 object keys to delete.
func (r *FlipbookRepo) PurgeSoftDeletedBefore(ctx context.Context, cutoff time.Time, limit int) ([]string, error) {
	if limit <= 0 {
		limit = 50
	}
	if conn := r.txm.Conn(ctx); conn != nil {
		rows, err := conn.Query(ctx, `
			DELETE FROM public.flipbooks
			WHERE id IN (
				SELECT id FROM public.flipbooks
				WHERE deleted_at IS NOT NULL AND deleted_at < $1
				LIMIT $2
			)
			RETURNING COALESCE(storage_path, ''), COALESCE(r2_prefix, '')`, cutoff, limit)
		if err != nil {
			return nil, postgres.MapError(err, "")
		}
		defer rows.Close()
		var keys []string
		for rows.Next() {
			var sp, pref string
			if err := rows.Scan(&sp, &pref); err != nil {
				return nil, postgres.MapError(err, "")
			}
			if sp != "" {
				keys = append(keys, sp)
			}
		}
		return keys, postgres.MapError(rows.Err(), "")
	}

	r.mu.Lock()
	defer r.mu.Unlock()

	var kept []domain.Flipbook
	var keys []string
	purged := 0
	for _, fb := range r.memBooks {
		if purged < limit && fb.DeletedAt != nil {
			if ts, err := time.Parse(time.RFC3339Nano, *fb.DeletedAt); err == nil && ts.Before(cutoff) {
				if fb.StoragePath != nil && *fb.StoragePath != "" {
					keys = append(keys, *fb.StoragePath)
				}
				purged++
				continue
			}
		}
		kept = append(kept, fb)
	}
	if purged > 0 {
		r.memBooks = kept
	}
	return keys, nil
}

func (r *FlipbookRepo) Duplicate(ctx context.Context, id, userID string) (domain.Flipbook, error) {
	orig, err := r.GetByIDOrSlug(ctx, id)
	if err != nil {
		return domain.Flipbook{}, err
	}
	if orig.UserID != userID {
		return domain.Flipbook{}, apperr.NotFound("Flipbook not found.")
	}

	raw, _ := json.Marshal(orig)
	var copyFB domain.Flipbook
	_ = json.Unmarshal(raw, &copyFB)
	copyFB.ID = util.NewUUIDv4()
	copyFB.Title = orig.Title + " (Copy)"
	copyFB.Slug = util.Slugify(copyFB.Title, "flipbook")
	copyFB.Views = 0
	copyFB.ViewsCount = 0
	copyFB.PasswordProtected = false
	copyFB.Version = 1
	copyFB.DeletedAt = nil
	copyFB.CreatedAt = ""
	copyFB.UpdatedAt = ""
	return r.Create(ctx, copyFB)
}

func (r *FlipbookRepo) listPg(ctx context.Context, opts FlipbookListOptions) ([]domain.Flipbook, int, error) {
	t0 := time.Now()
	defer func() { logger.RecordStage(ctx, "flipbooks_list_db", time.Since(t0)) }()
	qCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	conn := r.txm.Conn(qCtx)
	statusFilter := strings.ToLower(strings.TrimSpace(opts.Status))
	search := strings.ToLower(strings.TrimSpace(opts.Search))
	colFilter := strings.TrimSpace(opts.CollectionID)
	if strings.EqualFold(colFilter, "all") {
		colFilter = ""
	}
	catFilter := strings.TrimSpace(opts.CategoryID)
	if !util.IsUUID(catFilter) {
		catFilter = ""
	}
	maxRows := 200
	offsetRows := 0
	if opts.Limit > 0 {
		maxRows = min(opts.Limit, 200)
		page := max(opts.Page, 1)
		offsetRows = (page - 1) * maxRows
	}
	args := make([]any, 0, 8)
	addArg := func(v any) string {
		args = append(args, v)
		return fmt.Sprintf("$%d", len(args))
	}

	conds := []string{"deleted_at IS NULL"}
	switch {
	case opts.Mine && opts.UserID != "":
		u := addArg(opts.UserID) + "::text"
		conds = append(conds, fmt.Sprintf("(user_id = %s OR workspace_id IN (SELECT workspace_id FROM public.workspace_members WHERE user_id = %s AND status = 'active'))", u, u))
	case opts.UserID != "":
		u := addArg(opts.UserID) + "::text"
		conds = append(conds, fmt.Sprintf("(visibility = 'public' OR user_id = %s OR workspace_id IN (SELECT workspace_id FROM public.workspace_members WHERE user_id = %s AND status = 'active'))", u, u))
	default:
		conds = append(conds, "visibility = 'public'")
	}

	if statusFilter != "" {
		s := addArg(statusFilter) + "::text"
		conds = append(conds, fmt.Sprintf("(lower(visibility) = %s OR lower(publish_status) = %s)", s, s))
	}
	if search != "" {
		q := addArg(search) + "::text"
		conds = append(conds, fmt.Sprintf("(COALESCE(title,'') ILIKE '%%' || %s || '%%' OR COALESCE(description,'') ILIKE '%%' || %s || '%%')", q, q))
	}
	if colFilter == "unfiled" {
		conds = append(conds, "collection_id IS NULL")
	} else if colFilter != "" && util.IsUUID(colFilter) {
		c := addArg(colFilter) + "::uuid"
		conds = append(conds, fmt.Sprintf("collection_id = %s", c))
	}
	if catFilter != "" {
		cat := addArg(catFilter) + "::uuid"
		conds = append(conds, fmt.Sprintf("EXISTS (SELECT 1 FROM public.ebook_categories ec WHERE ec.ebook_id = flipbooks.id AND ec.category_id = %s)", cat))
	}

	limitParam := addArg(maxRows) + "::int"
	offsetParam := addArg(offsetRows) + "::int"

	rows, err := conn.Query(qCtx, `
		SELECT id::text, COALESCE(user_id,''), COALESCE(workspace_id::text,''), org_id::text, collection_id::text, COALESCE(slug,''), COALESCE(title,'Untitled Flipbook'),
		       COALESCE(subtitle,''), COALESCE(description,''), storage_path, thumbnail_url,
		       manifest_url, r2_prefix, COALESCE(processing_status,'ready'),
		       CASE
		           WHEN jsonb_typeof(page_manifest) = 'array' AND jsonb_array_length(page_manifest) > 0 THEN jsonb_array_length(page_manifest)
		           WHEN pg_column_size(pages) < 65536 AND jsonb_typeof(pages) = 'array' THEN jsonb_array_length(pages)
		           ELSE 0
		       END,
		       COALESCE(settings,'{}'::jsonb), COALESCE(style_config,'{}'::jsonb),
		       COALESCE(visibility,'private'), COALESCE(publish_status,'draft'),
		       COALESCE(access_mode,'public_link'), COALESCE(allowed_embed_origins,'{}'::text[]),
		       COALESCE(password_protected,false), NOT COALESCE(disable_download,false),
		       NOT COALESCE(disable_print,false), COALESCE(size_bytes,0),
		       COALESCE(views_count,views,0), COALESCE(version,1), COALESCE(created_at, now()), COALESCE(updated_at, now()),
		       COUNT(*) OVER()::int AS total_count,
		       COALESCE((
		           SELECT jsonb_agg(jsonb_build_object('id', c.id::text, 'name', c.name, 'slug', c.slug, 'color', c.color) ORDER BY lower(c.name) ASC)
		           FROM public.ebook_categories ec
		           JOIN public.categories c ON c.id = ec.category_id
		           WHERE ec.ebook_id = flipbooks.id
		       ), '[]'::jsonb) AS categories_json
		FROM public.flipbooks
		WHERE `+strings.Join(conds, " AND ")+`
		ORDER BY created_at DESC
		LIMIT `+limitParam+` OFFSET `+offsetParam, args...)
	if err != nil {
		return nil, 0, postgres.MapError(err, "")
	}
	defer rows.Close()

	all := make([]domain.Flipbook, 0)
	total := 0
	for rows.Next() {
		var fb domain.Flipbook
		var pageCount int
		var settingsJSON, styleJSON, categoriesJSON []byte
		var createdAt, updatedAt time.Time
		if err := rows.Scan(
			&fb.ID, &fb.UserID, &fb.WorkspaceID, &fb.OrgID, &fb.CollectionID, &fb.Slug, &fb.Title,
			&fb.Subtitle, &fb.Description, &fb.StoragePath, &fb.ThumbnailURL,
			&fb.ManifestURL, &fb.R2Prefix, &fb.ProcessingStatus,
			&pageCount, &settingsJSON, &styleJSON,
			&fb.Visibility, &fb.PublishStatus, &fb.AccessMode, &fb.AllowedEmbedOrigins,
			&fb.PasswordProtected, &fb.AllowDownload, &fb.AllowPrint, &fb.SizeBytes,
			&fb.ViewsCount, &fb.Version, &createdAt, &updatedAt, &total, &categoriesJSON,
		); err != nil {
			return nil, 0, postgres.MapError(err, "")
		}
		fb.Pages = make([]any, pageCount)
		for i := range pageCount {
			fb.Pages[i] = map[string]any{"pageNumber": i + 1}
		}
		fb.PageManifest = []any{}
		_ = json.Unmarshal(settingsJSON, &fb.Settings)
		_ = json.Unmarshal(styleJSON, &fb.StyleConfig)
		_ = json.Unmarshal(categoriesJSON, &fb.Categories)
		fb.LeadFormConfig = map[string]any{}
		fb.ReaderInputConfig = map[string]any{}
		EnsureFlipbookSettingsDefaults(&fb)
		fb.Views = fb.ViewsCount
		fb.AllowAIAssistant = true
		fb.CreatedAt = createdAt.UTC().Format(time.RFC3339Nano)
		fb.UpdatedAt = updatedAt.UTC().Format(time.RFC3339Nano)
		all = append(all, fb)
	}
	return all, total, postgres.MapError(rows.Err(), "")
}

func (r *FlipbookRepo) updatePublishSettingsPg(ctx context.Context, idOrSlug, userID string, patch PublishSettingsPatch) (domain.Flipbook, error) {
	t0 := time.Now()
	defer func() { logger.RecordStage(ctx, "publish_settings_db", time.Since(t0)) }()
	qCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	conn := r.txm.Conn(qCtx)
	whereClause := "slug = $1"
	if util.IsUUID(idOrSlug) {
		whereClause = "id = $1::uuid"
	}
	var titlePtr *string
	if patch.Title != nil && strings.TrimSpace(*patch.Title) != "" {
		t := *patch.Title
		titlePtr = &t
	}
	var fb domain.Flipbook
	var pagesJSON, manifestJSON, settingsJSON, styleJSON, leadJSON, readerJSON []byte
	var createdAt, updatedAt time.Time
	err := conn.QueryRow(qCtx, `
		UPDATE public.flipbooks SET
			title = COALESCE($3, title),
			subtitle = COALESCE($4, subtitle),
			description = COALESCE($5, description),
			visibility = COALESCE($6, visibility),
			publish_status = COALESCE($7, publish_status),
			disable_download = CASE WHEN $8::boolean IS NULL THEN disable_download ELSE NOT $8::boolean END,
			disable_print = CASE WHEN $9::boolean IS NULL THEN disable_print ELSE NOT $9::boolean END,
			allowed_embed_origins = COALESCE($10::text[], allowed_embed_origins),
			version = COALESCE(version, 1) + 1,
			updated_at = now()
		WHERE deleted_at IS NULL AND user_id = $2 AND `+whereClause+`
		RETURNING id::text, COALESCE(user_id,''), COALESCE(workspace_id::text,''), org_id::text, collection_id::text, COALESCE(slug,''), COALESCE(title,'Untitled Flipbook'),
		          COALESCE(subtitle,''), COALESCE(description,''), storage_path, thumbnail_url,
		          manifest_url, r2_prefix, COALESCE(processing_status,'ready'),
		          COALESCE((SELECT jsonb_agg(jsonb_build_object('pageNumber', COALESCE((p->>'pageNumber')::int, 1))) FROM jsonb_array_elements(COALESCE(pages,'[]'::jsonb)) AS p),'[]'::jsonb), '[]'::jsonb,
		          COALESCE(settings,'{}'::jsonb), COALESCE(style_config,'{}'::jsonb),
		          COALESCE(lead_form_config,'{}'::jsonb), COALESCE(reader_input_config,'{}'::jsonb),
		          COALESCE(visibility,'private'), COALESCE(publish_status,'draft'),
		          COALESCE(access_mode,'public_link'), COALESCE(allowed_embed_origins,'{}'::text[]),
		          COALESCE(password_protected,false), NOT COALESCE(disable_download,false),
		          NOT COALESCE(disable_print,false), COALESCE(size_bytes,0),
		          COALESCE(views_count,views,0), COALESCE(version,1), COALESCE(created_at, now()), COALESCE(updated_at, now())`,
		idOrSlug, userID, titlePtr, patch.Subtitle, patch.Description,
		patch.Visibility, patch.PublishStatus, patch.AllowDownload, patch.AllowPrint, patch.AllowedEmbedOrigins,
	).Scan(
		&fb.ID, &fb.UserID, &fb.WorkspaceID, &fb.OrgID, &fb.CollectionID, &fb.Slug, &fb.Title,
		&fb.Subtitle, &fb.Description, &fb.StoragePath, &fb.ThumbnailURL,
		&fb.ManifestURL, &fb.R2Prefix, &fb.ProcessingStatus,
		&pagesJSON, &manifestJSON, &settingsJSON, &styleJSON, &leadJSON, &readerJSON,
		&fb.Visibility, &fb.PublishStatus, &fb.AccessMode, &fb.AllowedEmbedOrigins,
		&fb.PasswordProtected, &fb.AllowDownload, &fb.AllowPrint, &fb.SizeBytes,
		&fb.ViewsCount, &fb.Version, &createdAt, &updatedAt,
	)
	if err != nil {
		return domain.Flipbook{}, postgres.MapError(err, "Flipbook not found.")
	}
	populateFlipbookFields(&fb, pagesJSON, manifestJSON, settingsJSON, styleJSON, leadJSON, readerJSON, createdAt, updatedAt)
	nav := getOrInitMap(fb.Settings, "navigation")
	if patch.AllowDownload != nil {
		nav["allowDownload"] = fb.AllowDownload
	}
	if patch.AllowPrint != nil {
		nav["allowPrint"] = fb.AllowPrint
	}
	if patch.AllowAIAssistant != nil {
		fb.AllowAIAssistant = *patch.AllowAIAssistant
	}
	return fb, nil
}

func (r *FlipbookRepo) getPg(ctx context.Context, idOrSlug string) (domain.Flipbook, error) {
	qCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	conn := r.txm.Conn(qCtx)
	var fb domain.Flipbook
	var pagesJSON, manifestJSON, settingsJSON, styleJSON, leadJSON, readerJSON []byte
	var createdAt, updatedAt time.Time
	whereClause := "slug = $1"
	if util.IsUUID(idOrSlug) {
		whereClause = "id = $1::uuid"
	}
	err := conn.QueryRow(qCtx, `
		SELECT id::text, COALESCE(user_id,''), COALESCE(workspace_id::text,''), org_id::text, collection_id::text, COALESCE(slug,''), title,
		       COALESCE(subtitle,''), COALESCE(description,''), storage_path, thumbnail_url,
		       manifest_url, r2_prefix, COALESCE(processing_status,'ready'),
		       COALESCE(pages,'[]'::jsonb), COALESCE(page_manifest,'[]'::jsonb),
		       COALESCE(settings,'{}'::jsonb), COALESCE(style_config,'{}'::jsonb),
		       COALESCE(lead_form_config,'{}'::jsonb), COALESCE(reader_input_config,'{}'::jsonb),
		       COALESCE(visibility,'private'), COALESCE(publish_status,'draft'),
		       COALESCE(access_mode,'public_link'), COALESCE(allowed_embed_origins,'{}'::text[]),
		       COALESCE(passcode_hash,''), COALESCE(password_protected,false), NOT COALESCE(disable_download,false),
		       NOT COALESCE(disable_print,false), COALESCE(size_bytes,0),
		       COALESCE(views_count,views,0), COALESCE(version,1), created_at, updated_at
		FROM public.flipbooks
		WHERE deleted_at IS NULL AND `+whereClause+`
		LIMIT 1`, idOrSlug).Scan(
		&fb.ID, &fb.UserID, &fb.WorkspaceID, &fb.OrgID, &fb.CollectionID, &fb.Slug, &fb.Title,
		&fb.Subtitle, &fb.Description, &fb.StoragePath, &fb.ThumbnailURL,
		&fb.ManifestURL, &fb.R2Prefix, &fb.ProcessingStatus,
		&pagesJSON, &manifestJSON, &settingsJSON, &styleJSON, &leadJSON, &readerJSON,
		&fb.Visibility, &fb.PublishStatus, &fb.AccessMode, &fb.AllowedEmbedOrigins,
		&fb.PasswordHash, &fb.PasswordProtected, &fb.AllowDownload, &fb.AllowPrint, &fb.SizeBytes,
		&fb.ViewsCount, &fb.Version, &createdAt, &updatedAt,
	)
	if err != nil {
		return domain.Flipbook{}, postgres.MapError(err, "Flipbook not found.")
	}
	_ = json.Unmarshal(pagesJSON, &fb.Pages)
	_ = json.Unmarshal(manifestJSON, &fb.PageManifest)
	_ = json.Unmarshal(settingsJSON, &fb.Settings)
	_ = json.Unmarshal(styleJSON, &fb.StyleConfig)
	_ = json.Unmarshal(leadJSON, &fb.LeadFormConfig)
	_ = json.Unmarshal(readerJSON, &fb.ReaderInputConfig)
	EnsureFlipbookSettingsDefaults(&fb)
	fb.Views = fb.ViewsCount
	fb.AllowAIAssistant = true
	fb.CreatedAt = createdAt.UTC().Format(time.RFC3339Nano)
	fb.UpdatedAt = updatedAt.UTC().Format(time.RFC3339Nano)
	return fb, nil
}

func (r *FlipbookRepo) upsertPg(ctx context.Context, fb domain.Flipbook) error {
	conn := r.txm.Conn(ctx)
	pagesJSON, _ := json.Marshal(fb.Pages)
	manifestJSON, _ := json.Marshal(fb.PageManifest)
	settingsJSON, _ := json.Marshal(fb.Settings)
	styleJSON, _ := json.Marshal(fb.StyleConfig)
	leadJSON, _ := json.Marshal(fb.LeadFormConfig)
	readerJSON, _ := json.Marshal(fb.ReaderInputConfig)

	createdBy := fb.CreatedBy
	if createdBy == "" {
		createdBy = fb.UserID
	}

	_, err := conn.Exec(ctx, `
		INSERT INTO public.flipbooks (
			id, user_id, workspace_id, org_id, collection_id, created_by, slug, title, subtitle, description,
			storage_path, thumbnail_url, manifest_url, r2_prefix, processing_status,
			pages, page_manifest, settings, style_config, lead_form_config, reader_input_config,
			visibility, publish_status, access_mode, allowed_embed_origins,
			passcode_hash, password_protected, disable_download, disable_print, size_bytes, views, views_count,
			created_at, updated_at
		) VALUES (
			$1, $2,
			COALESCE(NULLIF($3, '')::uuid, (SELECT id FROM public.workspaces WHERE owner_user_id = $2 AND type = 'personal' AND deleted_at IS NULL LIMIT 1)),
			$4, $33::uuid, $32, $5, $6, $7, $8,
			$9, $10, $11, $12, $13,
			$14::jsonb, $15::jsonb, $16::jsonb, $17::jsonb, $18::jsonb, $19::jsonb,
			$20, $21, $22, $23,
			NULLIF($34, ''), $24, $25, $26, $27, $28, $29,
			$30::timestamptz, $31::timestamptz
		)
		ON CONFLICT (id) DO UPDATE SET
			slug = EXCLUDED.slug,
			title = EXCLUDED.title,
			subtitle = EXCLUDED.subtitle,
			description = EXCLUDED.description,
			storage_path = EXCLUDED.storage_path,
			thumbnail_url = EXCLUDED.thumbnail_url,
			manifest_url = EXCLUDED.manifest_url,
			r2_prefix = EXCLUDED.r2_prefix,
			processing_status = EXCLUDED.processing_status,
			pages = EXCLUDED.pages,
			page_manifest = EXCLUDED.page_manifest,
			settings = EXCLUDED.settings,
			style_config = EXCLUDED.style_config,
			lead_form_config = EXCLUDED.lead_form_config,
			reader_input_config = EXCLUDED.reader_input_config,
			visibility = EXCLUDED.visibility,
			publish_status = EXCLUDED.publish_status,
			access_mode = EXCLUDED.access_mode,
			allowed_embed_origins = EXCLUDED.allowed_embed_origins,
			passcode_hash = EXCLUDED.passcode_hash,
			password_protected = EXCLUDED.password_protected,
			disable_download = EXCLUDED.disable_download,
			disable_print = EXCLUDED.disable_print,
			size_bytes = EXCLUDED.size_bytes,
			views = EXCLUDED.views,
			views_count = EXCLUDED.views_count,
			collection_id = COALESCE(EXCLUDED.collection_id, public.flipbooks.collection_id),
			version = public.flipbooks.version + 1,
			updated_at = EXCLUDED.updated_at`,
		fb.ID, fb.UserID, fb.WorkspaceID, fb.OrgID, fb.Slug, fb.Title, fb.Subtitle, fb.Description,
		fb.StoragePath, fb.ThumbnailURL, fb.ManifestURL, fb.R2Prefix, fb.ProcessingStatus,
		string(pagesJSON), string(manifestJSON), string(settingsJSON), string(styleJSON), string(leadJSON), string(readerJSON),
		fb.Visibility, fb.PublishStatus, fb.AccessMode, fb.AllowedEmbedOrigins,
		fb.PasswordProtected, !fb.AllowDownload, !fb.AllowPrint, fb.SizeBytes, fb.Views, fb.ViewsCount,
		fb.CreatedAt, fb.UpdatedAt, createdBy, fb.CollectionID, fb.PasswordHash,
	)
	return postgres.MapError(err, "")
}

func (r *FlipbookRepo) updatePgVersioned(ctx context.Context, fb domain.Flipbook, expectedVersion int) error {
	conn := r.txm.Conn(ctx)
	pagesJSON, _ := json.Marshal(fb.Pages)
	manifestJSON, _ := json.Marshal(fb.PageManifest)
	settingsJSON, _ := json.Marshal(fb.Settings)
	styleJSON, _ := json.Marshal(fb.StyleConfig)
	leadJSON, _ := json.Marshal(fb.LeadFormConfig)
	readerJSON, _ := json.Marshal(fb.ReaderInputConfig)

	tag, err := conn.Exec(ctx, `
		UPDATE public.flipbooks SET
			slug = $2, title = $3, subtitle = $4, description = $5,
			storage_path = $6, thumbnail_url = $7, manifest_url = $8, r2_prefix = $9, processing_status = $10,
			pages = $11::jsonb, page_manifest = $12::jsonb, settings = $13::jsonb, style_config = $14::jsonb,
			lead_form_config = $15::jsonb, reader_input_config = $16::jsonb,
			visibility = $17, publish_status = $18, access_mode = $19, allowed_embed_origins = $20,
			passcode_hash = NULLIF($31, ''), password_protected = $21, disable_download = $22, disable_print = $23, size_bytes = $24,
			views = $25, views_count = $26, version = $27, updated_at = $28::timestamptz, collection_id = $30::uuid
		WHERE id = $1::uuid AND deleted_at IS NULL AND version = $29`,
		fb.ID, fb.Slug, fb.Title, fb.Subtitle, fb.Description,
		fb.StoragePath, fb.ThumbnailURL, fb.ManifestURL, fb.R2Prefix, fb.ProcessingStatus,
		string(pagesJSON), string(manifestJSON), string(settingsJSON), string(styleJSON),
		string(leadJSON), string(readerJSON),
		fb.Visibility, fb.PublishStatus, fb.AccessMode, fb.AllowedEmbedOrigins,
		fb.PasswordProtected, !fb.AllowDownload, !fb.AllowPrint, fb.SizeBytes,
		fb.Views, fb.ViewsCount, fb.Version, fb.UpdatedAt, expectedVersion, fb.CollectionID, fb.PasswordHash,
	)
	if err != nil {
		return postgres.MapError(err, "")
	}
	if tag.RowsAffected() == 0 {
		var currentVersion int
		checkErr := conn.QueryRow(ctx, `SELECT COALESCE(version, 1) FROM public.flipbooks WHERE id = $1::uuid AND deleted_at IS NULL`, fb.ID).Scan(&currentVersion)
		if errors.Is(checkErr, pgx.ErrNoRows) {
			return apperr.NotFound("Flipbook not found.")
		}
		if checkErr != nil {
			return postgres.MapError(checkErr, "")
		}
		return apperr.StaleVersion("This flipbook was modified elsewhere. Review latest changes before saving.", currentVersion)
	}
	return nil
}
