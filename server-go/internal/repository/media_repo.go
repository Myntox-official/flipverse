package repository

import (
	"context"
	"sync"
	"time"

	"flipbook/server-go/internal/apperr"
	"flipbook/server-go/internal/domain"
	"flipbook/server-go/internal/platform/postgres"
	"flipbook/server-go/internal/util"
)

// MediaRepo manages pending/active/deleted R2 object metadata in Neon Postgres.
type MediaRepo struct {
	txm   *postgres.TxManager
	mu    sync.RWMutex
	items map[string]domain.MediaObject
}

// NewMediaRepo constructs a MediaRepo.
func NewMediaRepo(txm *postgres.TxManager) *MediaRepo {
	return &MediaRepo{
		txm:   txm,
		items: make(map[string]domain.MediaObject),
	}
}

func (r *MediaRepo) CreatePending(ctx context.Context, obj domain.MediaObject) (domain.MediaObject, error) {
	now := time.Now().UTC()
	if obj.ID == "" {
		obj.ID = util.NewUUIDv4()
	}
	obj.Status = domain.MediaPending
	obj.CreatedAt = now
	obj.UpdatedAt = now

	conn := r.txm.Conn(ctx)
	if conn == nil {
		r.mu.Lock()
		r.items[obj.ID] = obj
		r.mu.Unlock()
		return obj, nil
	}

	_, err := conn.Exec(ctx, `
		INSERT INTO public.media_objects (id, workspace_id, uploaded_by, object_key, content_type, size_bytes, status, created_at, updated_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
		obj.ID, obj.WorkspaceID, obj.UploadedBy, obj.ObjectKey, obj.ContentType, obj.SizeBytes, string(obj.Status), obj.CreatedAt, obj.UpdatedAt,
	)
	if err != nil {
		return domain.MediaObject{}, postgres.MapError(err, "")
	}
	return obj, nil
}

func (r *MediaRepo) GetByID(ctx context.Context, workspaceID, mediaID string) (domain.MediaObject, error) {
	conn := r.txm.Conn(ctx)
	if conn == nil {
		r.mu.RLock()
		obj, ok := r.items[mediaID]
		r.mu.RUnlock()
		if !ok || obj.WorkspaceID != workspaceID || obj.Status == domain.MediaDeleted {
			return domain.MediaObject{}, apperr.NotFound("Media object not found.")
		}
		return obj, nil
	}

	var obj domain.MediaObject
	var statusStr string
	err := conn.QueryRow(ctx, `
		SELECT id::text, workspace_id::text, uploaded_by, object_key, content_type, size_bytes, status, created_at, updated_at
		FROM public.media_objects
		WHERE id = $1 AND workspace_id = $2 AND status <> 'deleted'`,
		mediaID, workspaceID,
	).Scan(&obj.ID, &obj.WorkspaceID, &obj.UploadedBy, &obj.ObjectKey, &obj.ContentType, &obj.SizeBytes, &statusStr, &obj.CreatedAt, &obj.UpdatedAt)
	if err != nil {
		return domain.MediaObject{}, postgres.MapError(err, "Media object not found.")
	}
	obj.Status = domain.MediaStatus(statusStr)
	return obj, nil
}

func (r *MediaRepo) MarkActive(ctx context.Context, mediaID string, verifiedSize int64) error {
	now := time.Now().UTC()
	conn := r.txm.Conn(ctx)
	if conn == nil {
		r.mu.Lock()
		if obj, ok := r.items[mediaID]; ok {
			obj.Status = domain.MediaActive
			if verifiedSize > 0 {
				obj.SizeBytes = verifiedSize
			}
			obj.UpdatedAt = now
			r.items[mediaID] = obj
		}
		r.mu.Unlock()
		return nil
	}
	_, err := conn.Exec(ctx, `
		UPDATE public.media_objects
		SET status = 'active', size_bytes = CASE WHEN $2 > 0 THEN $2 ELSE size_bytes END, updated_at = $3
		WHERE id = $1`,
		mediaID, verifiedSize, now,
	)
	return postgres.MapError(err, "")
}

func (r *MediaRepo) MarkDeleted(ctx context.Context, workspaceID, mediaID string) error {
	now := time.Now().UTC()
	conn := r.txm.Conn(ctx)
	if conn == nil {
		r.mu.Lock()
		if obj, ok := r.items[mediaID]; ok && obj.WorkspaceID == workspaceID {
			obj.Status = domain.MediaDeleted
			obj.UpdatedAt = now
			r.items[mediaID] = obj
		}
		r.mu.Unlock()
		return nil
	}
	_, err := conn.Exec(ctx, `
		UPDATE public.media_objects SET status = 'deleted', updated_at = $3
		WHERE id = $1 AND workspace_id = $2`,
		mediaID, workspaceID, now,
	)
	return postgres.MapError(err, "")
}

// ListStalePendingOrDeleted returns keys ready for background R2 orphan cleanup.
func (r *MediaRepo) ListStalePendingOrDeleted(ctx context.Context, olderThan time.Time, limit int) ([]domain.MediaObject, error) {
	if limit <= 0 {
		limit = 50
	}
	conn := r.txm.Conn(ctx)
	if conn == nil {
		r.mu.RLock()
		defer r.mu.RUnlock()
		out := make([]domain.MediaObject, 0)
		for _, obj := range r.items {
			if (obj.Status == domain.MediaDeleted || obj.Status == domain.MediaPending) && obj.UpdatedAt.Before(olderThan) {
				out = append(out, obj)
				if len(out) >= limit {
					break
				}
			}
		}
		return out, nil
	}

	rows, err := conn.Query(ctx, `
		SELECT id::text, workspace_id::text, uploaded_by, object_key, content_type, size_bytes, status, created_at, updated_at
		FROM public.media_objects
		WHERE status IN ('pending', 'deleted') AND updated_at < $1
		ORDER BY updated_at ASC
		LIMIT $2`,
		olderThan, limit,
	)
	if err != nil {
		return nil, postgres.MapError(err, "")
	}
	defer rows.Close()

	out := make([]domain.MediaObject, 0, limit)
	for rows.Next() {
		var obj domain.MediaObject
		var statusStr string
		if err := rows.Scan(&obj.ID, &obj.WorkspaceID, &obj.UploadedBy, &obj.ObjectKey, &obj.ContentType, &obj.SizeBytes, &statusStr, &obj.CreatedAt, &obj.UpdatedAt); err != nil {
			return nil, postgres.MapError(err, "")
		}
		obj.Status = domain.MediaStatus(statusStr)
		out = append(out, obj)
	}
	return out, postgres.MapError(rows.Err(), "")
}
