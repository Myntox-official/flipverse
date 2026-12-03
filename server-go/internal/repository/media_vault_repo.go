package repository

import (
	"context"
	"sort"
	"sync"
	"time"

	"flipbook/server-go/internal/apperr"
	"flipbook/server-go/internal/platform/postgres"
	"github.com/google/uuid"
)

// MediaAsset represents a workspace-scoped custom editor media file stored in Cloudflare R2.
type MediaAsset struct {
	ID               string  `json:"id"`
	UserID           string  `json:"userId"`
	OrganizationID   *string `json:"organizationId,omitempty"`
	AssetKind        string  `json:"assetKind"`
	R2Key            string  `json:"r2Key"`
	OriginalFilename string  `json:"originalFilename"`
	MimeType         string  `json:"mimeType"`
	SizeBytes        int64   `json:"sizeBytes"`
	DurationMs       *int    `json:"durationMs,omitempty"`
	Width            *int    `json:"width,omitempty"`
	Height           *int    `json:"height,omitempty"`
	URL              string  `json:"url,omitempty"`
	CreatedAt        string  `json:"createdAt"`
}

// MediaVaultRepo persists workspace-scoped media_assets metadata in Neon PostgreSQL or local memory.
type MediaVaultRepo struct {
	txm *postgres.TxManager
	mu  sync.RWMutex
	mem map[string]MediaAsset
}

func NewMediaVaultRepo(txm *postgres.TxManager) *MediaVaultRepo {
	return &MediaVaultRepo{
		txm: txm,
		mem: make(map[string]MediaAsset),
	}
}

func (r *MediaVaultRepo) Create(ctx context.Context, asset MediaAsset) (MediaAsset, error) {
	if asset.ID == "" {
		asset.ID = uuid.NewString()
	}
	if asset.CreatedAt == "" {
		asset.CreatedAt = time.Now().UTC().Format(time.RFC3339Nano)
	}
	if r.txm.Conn(ctx) == nil {
		r.mu.Lock()
		r.mem[asset.ID] = asset
		r.mu.Unlock()
		return asset, nil
	}

	qCtx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	conn := r.txm.Conn(qCtx)
	var createdAt time.Time
	err := conn.QueryRow(qCtx, `
		INSERT INTO public.media_assets (
			id, user_id, organization_id, asset_kind, r2_key, original_filename, mime_type, size_bytes, duration_ms, width, height
		)
		VALUES ($1::uuid, $2, NULLIF($3,'')::uuid, $4, $5, $6, $7, $8, $9, $10, $11)
		RETURNING created_at`,
		asset.ID, asset.UserID, derefStrPtr(asset.OrganizationID), asset.AssetKind, asset.R2Key,
		asset.OriginalFilename, asset.MimeType, asset.SizeBytes, asset.DurationMs, asset.Width, asset.Height,
	).Scan(&createdAt)
	if err != nil {
		return MediaAsset{}, postgres.MapError(err, "")
	}
	asset.CreatedAt = createdAt.UTC().Format(time.RFC3339Nano)
	return asset, nil
}

func (r *MediaVaultRepo) GetByID(ctx context.Context, id string) (MediaAsset, error) {
	if r.txm.Conn(ctx) == nil {
		r.mu.RLock()
		asset, ok := r.mem[id]
		r.mu.RUnlock()
		if !ok {
			return MediaAsset{}, apperr.NotFound("Media asset not found.")
		}
		return asset, nil
	}

	qCtx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	conn := r.txm.Conn(qCtx)
	var asset MediaAsset
	var createdAt time.Time
	err := conn.QueryRow(qCtx, `
		SELECT id::text, user_id, organization_id::text, asset_kind, r2_key,
		       original_filename, mime_type, size_bytes, duration_ms, width, height, created_at
		FROM public.media_assets
		WHERE id = $1::uuid`, id).Scan(
		&asset.ID, &asset.UserID, &asset.OrganizationID, &asset.AssetKind, &asset.R2Key,
		&asset.OriginalFilename, &asset.MimeType, &asset.SizeBytes, &asset.DurationMs, &asset.Width, &asset.Height, &createdAt,
	)
	if err != nil {
		return MediaAsset{}, postgres.MapError(err, "Media asset not found.")
	}
	asset.CreatedAt = createdAt.UTC().Format(time.RFC3339Nano)
	return asset, nil
}

func (r *MediaVaultRepo) ListByScope(ctx context.Context, userID, orgID, kind string) ([]MediaAsset, error) {
	if r.txm.Conn(ctx) == nil {
		r.mu.RLock()
		out := make([]MediaAsset, 0)
		for _, a := range r.mem {
			if !matchesScope(a, userID, orgID) {
				continue
			}
			if kind != "" && a.AssetKind != kind {
				continue
			}
			out = append(out, a)
		}
		r.mu.RUnlock()
		sort.Slice(out, func(i, j int) bool { return out[i].CreatedAt > out[j].CreatedAt })
		return out, nil
	}

	qCtx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	conn := r.txm.Conn(qCtx)
	rows, err := conn.Query(qCtx, `
		SELECT id::text, user_id, organization_id::text, asset_kind, r2_key,
		       original_filename, mime_type, size_bytes, duration_ms, width, height, created_at
		FROM public.media_assets
		WHERE (
			($2 <> '' AND organization_id::text = $2)
			OR ($2 = '' AND organization_id IS NULL AND user_id = $1)
		)
		AND ($3 = '' OR asset_kind = $3)
		ORDER BY created_at DESC
		LIMIT 100`, userID, orgID, kind)
	if err != nil {
		return nil, postgres.MapError(err, "")
	}
	defer rows.Close()

	out := make([]MediaAsset, 0)
	for rows.Next() {
		var a MediaAsset
		var createdAt time.Time
		if err := rows.Scan(
			&a.ID, &a.UserID, &a.OrganizationID, &a.AssetKind, &a.R2Key,
			&a.OriginalFilename, &a.MimeType, &a.SizeBytes, &a.DurationMs, &a.Width, &a.Height, &createdAt,
		); err != nil {
			return nil, postgres.MapError(err, "")
		}
		a.CreatedAt = createdAt.UTC().Format(time.RFC3339Nano)
		out = append(out, a)
	}
	return out, postgres.MapError(rows.Err(), "")
}

func (r *MediaVaultRepo) DeleteScoped(ctx context.Context, id, userID, orgID string) (MediaAsset, error) {
	asset, err := r.GetByID(ctx, id)
	if err != nil {
		return MediaAsset{}, err
	}
	if !matchesScope(asset, userID, orgID) {
		return MediaAsset{}, apperr.Forbidden(apperr.CodeForbidden, "You do not have permission to delete this media asset.")
	}

	if r.txm.Conn(ctx) == nil {
		r.mu.Lock()
		delete(r.mem, id)
		r.mu.Unlock()
		return asset, nil
	}

	qCtx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	conn := r.txm.Conn(qCtx)
	if _, err := conn.Exec(qCtx, `DELETE FROM public.media_assets WHERE id = $1::uuid`, id); err != nil {
		return MediaAsset{}, postgres.MapError(err, "")
	}
	// Safely detach any editor_config references pointing to this asset
	_, _ = conn.Exec(qCtx, `
		UPDATE public.flipbooks
		SET editor_config = CASE
			WHEN editor_config->'logo'->>'assetId' = $1 THEN jsonb_set(editor_config, '{logo,assetId}', 'null'::jsonb)
			ELSE editor_config
		END
		WHERE editor_config->'logo'->>'assetId' = $1
		   OR editor_config->'background'->>'imageAssetId' = $1
		   OR editor_config->'backgroundAudio'->>'assetId' = $1`, id)
	_, _ = conn.Exec(qCtx, `
		UPDATE public.flipbooks
		SET editor_config = jsonb_set(editor_config, '{background,imageAssetId}', 'null'::jsonb)
		WHERE editor_config->'background'->>'imageAssetId' = $1`, id)
	_, _ = conn.Exec(qCtx, `
		UPDATE public.flipbooks
		SET editor_config = jsonb_set(editor_config, '{backgroundAudio,assetId}', 'null'::jsonb)
		WHERE editor_config->'backgroundAudio'->>'assetId' = $1`, id)

	return asset, nil
}

func matchesScope(a MediaAsset, userID, orgID string) bool {
	if orgID != "" {
		return a.OrganizationID != nil && *a.OrganizationID == orgID
	}
	return a.OrganizationID == nil && a.UserID == userID
}

func derefStrPtr(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}
