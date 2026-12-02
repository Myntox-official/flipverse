package repository

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"flipbook/server-go/internal/apperr"
	"flipbook/server-go/internal/domain"
	"flipbook/server-go/internal/platform/postgres"
	"flipbook/server-go/internal/util"
	"github.com/jackc/pgx/v5"
)

// FlipbookListOptions filters and paginates flipbook queries.
type FlipbookListOptions struct {
	UserID string
	Mine   bool
	Search string
	Status string
	Page   int
	Limit  int
}

type jsonFlipbookStore struct {
	User         map[string]any    `json:"user"`
	Flipbooks    []domain.Flipbook `json:"flipbooks"`
	Analytics    []any             `json:"analytics"`
	Leads        []any             `json:"leads"`
	Interactions []any             `json:"interactions"`
	ReaderInputs []any             `json:"readerInputs"`
}

// FlipbookRepo provides flipbook persistence backed by Neon Postgres (TxManager) or store.json fallback.
type FlipbookRepo struct {
	txm       *postgres.TxManager
	storePath string
	mu        sync.RWMutex
}

// NewFlipbookRepo constructs a FlipbookRepo.
func NewFlipbookRepo(txm *postgres.TxManager, dataDir string) *FlipbookRepo {
	return &FlipbookRepo{
		txm:       txm,
		storePath: filepath.Join(dataDir, "store.json"),
	}
}

func (r *FlipbookRepo) loadStore() (jsonFlipbookStore, error) {
	raw, err := os.ReadFile(r.storePath)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return jsonFlipbookStore{
				User:         map[string]any{},
				Flipbooks:    []domain.Flipbook{},
				Analytics:    []any{},
				Leads:        []any{},
				Interactions: []any{},
				ReaderInputs: []any{},
			}, nil
		}
		return jsonFlipbookStore{}, err
	}
	var st jsonFlipbookStore
	if err := json.Unmarshal(raw, &st); err != nil {
		return jsonFlipbookStore{}, err
	}
	if st.Flipbooks == nil {
		st.Flipbooks = []domain.Flipbook{}
	}
	return st, nil
}

func (r *FlipbookRepo) saveStore(st jsonFlipbookStore) error {
	if err := os.MkdirAll(filepath.Dir(r.storePath), 0o755); err != nil {
		return err
	}
	raw, err := json.MarshalIndent(st, "", "  ")
	if err != nil {
		return err
	}
	return os.WriteFile(r.storePath, raw, 0o644)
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
	if fb.Settings == nil {
		fb.Settings = map[string]any{}
	}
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

	st, err := r.loadStore()
	if err != nil {
		return nil, 0, apperr.Internal("Failed to read flipbook store.", err)
	}

	search := strings.ToLower(strings.TrimSpace(opts.Search))
	status := strings.ToLower(strings.TrimSpace(opts.Status))

	filtered := make([]domain.Flipbook, 0, len(st.Flipbooks))
	for _, fb := range st.Flipbooks {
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

func (r *FlipbookRepo) GetByIDOrSlug(ctx context.Context, idOrSlug string) (domain.Flipbook, error) {
	if r.txm.Conn(ctx) != nil {
		return r.getPg(ctx, idOrSlug)
	}

	r.mu.RLock()
	defer r.mu.RUnlock()

	st, err := r.loadStore()
	if err != nil {
		return domain.Flipbook{}, apperr.Internal("Failed to read flipbook store.", err)
	}
	for _, fb := range st.Flipbooks {
		if fb.DeletedAt == nil && (fb.ID == idOrSlug || fb.Slug == idOrSlug) {
			if fb.Version < 1 {
				fb.Version = 1
			}
			return fb, nil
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

	st, err := r.loadStore()
	if err != nil {
		return domain.Flipbook{}, apperr.Internal("Failed to read flipbook store.", err)
	}
	st.Flipbooks = append([]domain.Flipbook{fb}, st.Flipbooks...)
	if err := r.saveStore(st); err != nil {
		return domain.Flipbook{}, apperr.Internal("Failed to persist flipbook.", err)
	}
	return fb, nil
}

func (r *FlipbookRepo) Update(ctx context.Context, id, userID string, mutate func(*domain.Flipbook)) (domain.Flipbook, error) {
	return r.UpdateVersioned(ctx, id, userID, 0, mutate)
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

	st, err := r.loadStore()
	if err != nil {
		return domain.Flipbook{}, apperr.Internal("Failed to read flipbook store.", err)
	}
	for i := range st.Flipbooks {
		if st.Flipbooks[i].ID == id && st.Flipbooks[i].DeletedAt == nil {
			if st.Flipbooks[i].UserID != userID {
				return domain.Flipbook{}, apperr.NotFound("Flipbook not found.")
			}
			if st.Flipbooks[i].Version < 1 {
				st.Flipbooks[i].Version = 1
			}
			if expectedVersion > 0 && st.Flipbooks[i].Version != expectedVersion {
				return domain.Flipbook{}, apperr.StaleVersion("This flipbook was modified elsewhere. Review latest changes before saving.", st.Flipbooks[i].Version)
			}
			mutate(&st.Flipbooks[i])
			st.Flipbooks[i].Version++
			normalizeFlipbook(&st.Flipbooks[i])
			if err := r.saveStore(st); err != nil {
				return domain.Flipbook{}, apperr.Internal("Failed to persist flipbook.", err)
			}
			return st.Flipbooks[i], nil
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

	st, err := r.loadStore()
	if err != nil {
		return apperr.Internal("Failed to read flipbook store.", err)
	}
	found := false
	now := time.Now().UTC().Format(time.RFC3339Nano)
	for i := range st.Flipbooks {
		if st.Flipbooks[i].ID == id && st.Flipbooks[i].DeletedAt == nil {
			if st.Flipbooks[i].UserID != userID {
				return apperr.NotFound("Flipbook not found.")
			}
			st.Flipbooks[i].DeletedAt = &now
			st.Flipbooks[i].UpdatedAt = now
			found = true
			break
		}
	}
	if !found {
		return apperr.NotFound("Flipbook not found.")
	}
	return r.saveStore(st)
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

	st, err := r.loadStore()
	if err != nil {
		return nil, apperr.Internal("Failed to read flipbook store.", err)
	}
	want := make(map[string]struct{}, len(ids))
	for _, id := range ids {
		want[id] = struct{}{}
	}
	now := time.Now().UTC().Format(time.RFC3339Nano)
	var deleted []string
	for i := range st.Flipbooks {
		fb := &st.Flipbooks[i]
		if _, match := want[fb.ID]; match && fb.DeletedAt == nil && fb.UserID == userID {
			fb.DeletedAt = &now
			fb.UpdatedAt = now
			deleted = append(deleted, fb.ID)
		}
	}
	if len(deleted) > 0 {
		if err := r.saveStore(st); err != nil {
			return nil, apperr.Internal("Failed to persist flipbook store.", err)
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

	st, err := r.loadStore()
	if err != nil {
		return nil, apperr.Internal("Failed to read flipbook store.", err)
	}
	var kept []domain.Flipbook
	var keys []string
	purged := 0
	for _, fb := range st.Flipbooks {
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
		st.Flipbooks = kept
		if err := r.saveStore(st); err != nil {
			return nil, apperr.Internal("Failed to persist purged store.", err)
		}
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
	conn := r.txm.Conn(ctx)
	statusFilter := strings.ToLower(strings.TrimSpace(opts.Status))
	rows, err := conn.Query(ctx, `
		SELECT id::text, COALESCE(user_id,''), COALESCE(workspace_id::text,''), org_id::text, COALESCE(slug,''), title,
		       COALESCE(subtitle,''), COALESCE(description,''), storage_path, thumbnail_url,
		       manifest_url, r2_prefix, COALESCE(processing_status,'ready'),
		       COALESCE(pages,'[]'::jsonb), COALESCE(page_manifest,'[]'::jsonb),
		       COALESCE(settings,'{}'::jsonb), COALESCE(style_config,'{}'::jsonb),
		       COALESCE(lead_form_config,'{}'::jsonb), COALESCE(reader_input_config,'{}'::jsonb),
		       COALESCE(visibility,'private'), COALESCE(publish_status,'draft'),
		       COALESCE(access_mode,'public_link'), COALESCE(allowed_embed_origins,'{}'::text[]),
		       COALESCE(password_protected,false), NOT COALESCE(disable_download,false),
		       NOT COALESCE(disable_print,false), COALESCE(size_bytes,0),
		       COALESCE(views_count,views,0), COALESCE(version,1), created_at, updated_at
		FROM public.flipbooks
		WHERE deleted_at IS NULL AND (
			($1::boolean = true AND $2 <> '' AND (
				user_id = $2
				OR workspace_id IN (SELECT workspace_id FROM public.workspace_members WHERE user_id = $2 AND status = 'active')
			))
			OR ($1::boolean = false AND (
				visibility = 'public'
				OR ($2 <> '' AND (
					user_id = $2
					OR workspace_id IN (SELECT workspace_id FROM public.workspace_members WHERE user_id = $2 AND status = 'active')
				))
			))
		)
		AND ($3 = '' OR lower(visibility) = $3 OR lower(publish_status) = $3)
		ORDER BY created_at DESC`, opts.Mine, opts.UserID, statusFilter)
	if err != nil {
		return nil, 0, postgres.MapError(err, "")
	}
	defer rows.Close()

	all := make([]domain.Flipbook, 0)
	search := strings.ToLower(strings.TrimSpace(opts.Search))
	for rows.Next() {
		var fb domain.Flipbook
		var pagesJSON, manifestJSON, settingsJSON, styleJSON, leadJSON, readerJSON []byte
		var createdAt, updatedAt time.Time
		if err := rows.Scan(
			&fb.ID, &fb.UserID, &fb.WorkspaceID, &fb.OrgID, &fb.Slug, &fb.Title,
			&fb.Subtitle, &fb.Description, &fb.StoragePath, &fb.ThumbnailURL,
			&fb.ManifestURL, &fb.R2Prefix, &fb.ProcessingStatus,
			&pagesJSON, &manifestJSON, &settingsJSON, &styleJSON, &leadJSON, &readerJSON,
			&fb.Visibility, &fb.PublishStatus, &fb.AccessMode, &fb.AllowedEmbedOrigins,
			&fb.PasswordProtected, &fb.AllowDownload, &fb.AllowPrint, &fb.SizeBytes,
			&fb.ViewsCount, &fb.Version, &createdAt, &updatedAt,
		); err != nil {
			return nil, 0, postgres.MapError(err, "")
		}
		_ = json.Unmarshal(pagesJSON, &fb.Pages)
		_ = json.Unmarshal(manifestJSON, &fb.PageManifest)
		_ = json.Unmarshal(settingsJSON, &fb.Settings)
		_ = json.Unmarshal(styleJSON, &fb.StyleConfig)
		_ = json.Unmarshal(leadJSON, &fb.LeadFormConfig)
		_ = json.Unmarshal(readerJSON, &fb.ReaderInputConfig)
		fb.Views = fb.ViewsCount
		fb.AllowAIAssistant = true
		fb.CreatedAt = createdAt.UTC().Format(time.RFC3339Nano)
		fb.UpdatedAt = updatedAt.UTC().Format(time.RFC3339Nano)
		if search != "" &&
			!strings.Contains(strings.ToLower(fb.Title), search) &&
			!strings.Contains(strings.ToLower(fb.Description), search) {
			continue
		}
		all = append(all, fb)
	}
	total := len(all)
	if opts.Limit > 0 {
		page := max(opts.Page, 1)
		start := (page - 1) * opts.Limit
		if start >= total {
			return []domain.Flipbook{}, total, nil
		}
		all = all[start:min(start+opts.Limit, total)]
	}
	return all, total, postgres.MapError(rows.Err(), "")
}

func (r *FlipbookRepo) getPg(ctx context.Context, idOrSlug string) (domain.Flipbook, error) {
	conn := r.txm.Conn(ctx)
	var fb domain.Flipbook
	var pagesJSON, manifestJSON, settingsJSON, styleJSON, leadJSON, readerJSON []byte
	var createdAt, updatedAt time.Time
	whereClause := "slug = $1"
	if util.IsUUID(idOrSlug) {
		whereClause = "id = $1::uuid"
	}
	err := conn.QueryRow(ctx, `
		SELECT id::text, COALESCE(user_id,''), COALESCE(workspace_id::text,''), org_id::text, COALESCE(slug,''), title,
		       COALESCE(subtitle,''), COALESCE(description,''), storage_path, thumbnail_url,
		       manifest_url, r2_prefix, COALESCE(processing_status,'ready'),
		       COALESCE(pages,'[]'::jsonb), COALESCE(page_manifest,'[]'::jsonb),
		       COALESCE(settings,'{}'::jsonb), COALESCE(style_config,'{}'::jsonb),
		       COALESCE(lead_form_config,'{}'::jsonb), COALESCE(reader_input_config,'{}'::jsonb),
		       COALESCE(visibility,'private'), COALESCE(publish_status,'draft'),
		       COALESCE(access_mode,'public_link'), COALESCE(allowed_embed_origins,'{}'::text[]),
		       COALESCE(password_protected,false), NOT COALESCE(disable_download,false),
		       NOT COALESCE(disable_print,false), COALESCE(size_bytes,0),
		       COALESCE(views_count,views,0), COALESCE(version,1), created_at, updated_at
		FROM public.flipbooks
		WHERE deleted_at IS NULL AND `+whereClause+`
		LIMIT 1`, idOrSlug).Scan(
		&fb.ID, &fb.UserID, &fb.WorkspaceID, &fb.OrgID, &fb.Slug, &fb.Title,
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
	_ = json.Unmarshal(pagesJSON, &fb.Pages)
	_ = json.Unmarshal(manifestJSON, &fb.PageManifest)
	_ = json.Unmarshal(settingsJSON, &fb.Settings)
	_ = json.Unmarshal(styleJSON, &fb.StyleConfig)
	_ = json.Unmarshal(leadJSON, &fb.LeadFormConfig)
	_ = json.Unmarshal(readerJSON, &fb.ReaderInputConfig)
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
			id, user_id, workspace_id, org_id, created_by, slug, title, subtitle, description,
			storage_path, thumbnail_url, manifest_url, r2_prefix, processing_status,
			pages, page_manifest, settings, style_config, lead_form_config, reader_input_config,
			visibility, publish_status, access_mode, allowed_embed_origins,
			password_protected, disable_download, disable_print, size_bytes, views, views_count,
			created_at, updated_at
		) VALUES (
			$1, $2,
			COALESCE(NULLIF($3, '')::uuid, (SELECT id FROM public.workspaces WHERE owner_user_id = $2 AND type = 'personal' AND deleted_at IS NULL LIMIT 1)),
			$4, $32, $5, $6, $7, $8,
			$9, $10, $11, $12, $13,
			$14::jsonb, $15::jsonb, $16::jsonb, $17::jsonb, $18::jsonb, $19::jsonb,
			$20, $21, $22, $23,
			$24, $25, $26, $27, $28, $29,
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
			password_protected = EXCLUDED.password_protected,
			disable_download = EXCLUDED.disable_download,
			disable_print = EXCLUDED.disable_print,
			size_bytes = EXCLUDED.size_bytes,
			views = EXCLUDED.views,
			views_count = EXCLUDED.views_count,
			version = public.flipbooks.version + 1,
			updated_at = EXCLUDED.updated_at`,
		fb.ID, fb.UserID, fb.WorkspaceID, fb.OrgID, fb.Slug, fb.Title, fb.Subtitle, fb.Description,
		fb.StoragePath, fb.ThumbnailURL, fb.ManifestURL, fb.R2Prefix, fb.ProcessingStatus,
		string(pagesJSON), string(manifestJSON), string(settingsJSON), string(styleJSON), string(leadJSON), string(readerJSON),
		fb.Visibility, fb.PublishStatus, fb.AccessMode, fb.AllowedEmbedOrigins,
		fb.PasswordProtected, !fb.AllowDownload, !fb.AllowPrint, fb.SizeBytes, fb.Views, fb.ViewsCount,
		fb.CreatedAt, fb.UpdatedAt, createdBy,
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
			password_protected = $21, disable_download = $22, disable_print = $23, size_bytes = $24,
			views = $25, views_count = $26, version = $27, updated_at = $28::timestamptz
		WHERE id = $1::uuid AND deleted_at IS NULL AND version = $29`,
		fb.ID, fb.Slug, fb.Title, fb.Subtitle, fb.Description,
		fb.StoragePath, fb.ThumbnailURL, fb.ManifestURL, fb.R2Prefix, fb.ProcessingStatus,
		string(pagesJSON), string(manifestJSON), string(settingsJSON), string(styleJSON),
		string(leadJSON), string(readerJSON),
		fb.Visibility, fb.PublishStatus, fb.AccessMode, fb.AllowedEmbedOrigins,
		fb.PasswordProtected, !fb.AllowDownload, !fb.AllowPrint, fb.SizeBytes,
		fb.Views, fb.ViewsCount, fb.Version, fb.UpdatedAt, expectedVersion,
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
