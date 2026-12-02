package repository

import (
	"context"
	"encoding/json"
	"errors"
	"sync"
	"time"

	"flipbook/server-go/internal/apperr"
	"flipbook/server-go/internal/platform/postgres"
	"flipbook/server-go/internal/util"
	"github.com/jackc/pgx/v5"
)

// PrivacyExport represents an async user data export job.
type PrivacyExport struct {
	ID             string     `json:"id"`
	UserID         string     `json:"userId"`
	WorkspaceID    *string    `json:"workspaceId,omitempty"`
	Status         string     `json:"status"`
	ObjectKey      *string    `json:"objectKey,omitempty"`
	FileBytes      int64      `json:"fileBytes"`
	ChecksumSHA256 *string    `json:"checksumSha256,omitempty"`
	Payload        []byte     `json:"-"`
	ErrorMessage   *string    `json:"errorMessage,omitempty"`
	ExpiresAt      *time.Time `json:"expiresAt,omitempty"`
	CreatedAt      time.Time  `json:"createdAt"`
	UpdatedAt      time.Time  `json:"updatedAt"`
	CompletedAt    *time.Time `json:"completedAt,omitempty"`
}

// PrivacyExportRepo manages async privacy_exports records.
// ponytail: in-memory map fallback when DATABASE_URL is unset; data clears on restart unless Postgres is configured.
type PrivacyExportRepo struct {
	txm     *postgres.TxManager
	mu      sync.RWMutex
	records map[string]PrivacyExport
}

// NewPrivacyExportRepo constructs a PrivacyExportRepo.
func NewPrivacyExportRepo(txm *postgres.TxManager) *PrivacyExportRepo {
	return &PrivacyExportRepo{
		txm:     txm,
		records: make(map[string]PrivacyExport),
	}
}

func (r *PrivacyExportRepo) Create(ctx context.Context, userID string, workspaceID *string) (PrivacyExport, error) {
	now := time.Now().UTC()
	rec := PrivacyExport{
		ID:          util.NewUUIDv4(),
		UserID:      userID,
		WorkspaceID: workspaceID,
		Status:      "pending",
		CreatedAt:   now,
		UpdatedAt:   now,
	}
	conn := r.txm.Conn(ctx)
	if conn == nil {
		r.mu.Lock()
		r.records[rec.ID] = rec
		r.mu.Unlock()
		return rec, nil
	}

	_, err := conn.Exec(ctx, `
		INSERT INTO public.privacy_exports (id, user_id, workspace_id, status, created_at, updated_at)
		VALUES ($1, $2, $3, 'pending', $4, $4)`,
		rec.ID, rec.UserID, rec.WorkspaceID, now,
	)
	if err != nil {
		return PrivacyExport{}, postgres.MapError(err, "")
	}
	return rec, nil
}

func (r *PrivacyExportRepo) MarkCompleted(ctx context.Context, id, userID string, objectKey, checksum string, payload []byte, expiresAt time.Time) error {
	now := time.Now().UTC()
	conn := r.txm.Conn(ctx)
	if conn == nil {
		r.mu.Lock()
		defer r.mu.Unlock()
		rec, ok := r.records[id]
		if !ok || rec.UserID != userID {
			return apperr.NotFound("Export job not found.")
		}
		rec.Status = "completed"
		if objectKey != "" {
			rec.ObjectKey = &objectKey
		}
		rec.FileBytes = int64(len(payload))
		if checksum != "" {
			rec.ChecksumSHA256 = &checksum
		}
		rec.Payload = append([]byte(nil), payload...)
		rec.ExpiresAt = &expiresAt
		rec.CompletedAt = &now
		rec.UpdatedAt = now
		r.records[id] = rec
		return nil
	}

	var objPtr, sumPtr *string
	if objectKey != "" {
		objPtr = &objectKey
	}
	if checksum != "" {
		sumPtr = &checksum
	}
	var payloadJSON any
	if len(payload) > 0 && json.Valid(payload) {
		payloadJSON = string(payload)
	}
	_, err := conn.Exec(ctx, `
		UPDATE public.privacy_exports
		SET status = 'completed', object_key = $3, file_bytes = $4, checksum_sha256 = $5,
		    payload_json = COALESCE($6::jsonb, payload_json), expires_at = $7, completed_at = $8, updated_at = $8
		WHERE id = $1 AND user_id = $2`,
		id, userID, objPtr, int64(len(payload)), sumPtr, payloadJSON, expiresAt, now,
	)
	return postgres.MapError(err, "")
}

func (r *PrivacyExportRepo) MarkFailed(ctx context.Context, id, userID, errMsg string) error {
	now := time.Now().UTC()
	conn := r.txm.Conn(ctx)
	if conn == nil {
		r.mu.Lock()
		defer r.mu.Unlock()
		if rec, ok := r.records[id]; ok && rec.UserID == userID {
			rec.Status = "failed"
			rec.ErrorMessage = &errMsg
			rec.UpdatedAt = now
			r.records[id] = rec
		}
		return nil
	}
	_, err := conn.Exec(ctx, `
		UPDATE public.privacy_exports SET status = 'failed', error_message = $3, updated_at = now()
		WHERE id = $1 AND user_id = $2`,
		id, userID, errMsg,
	)
	return postgres.MapError(err, "")
}

// GetOwned fetches an export job including its inline JSON payload only if owned by userID; cross-tenant lookups yield RESOURCE_NOT_FOUND.
func (r *PrivacyExportRepo) GetOwned(ctx context.Context, id, userID string) (PrivacyExport, error) {
	return r.getOwned(ctx, id, userID, true)
}

// GetOwnedMeta fetches export status metadata without loading the inline JSON archive payload.
func (r *PrivacyExportRepo) GetOwnedMeta(ctx context.Context, id, userID string) (PrivacyExport, error) {
	return r.getOwned(ctx, id, userID, false)
}

func (r *PrivacyExportRepo) getOwned(ctx context.Context, id, userID string, includePayload bool) (PrivacyExport, error) {
	conn := r.txm.Conn(ctx)
	if conn == nil {
		r.mu.RLock()
		rec, ok := r.records[id]
		r.mu.RUnlock()
		if !ok || rec.UserID != userID {
			return PrivacyExport{}, apperr.NotFound("Privacy export not found.")
		}
		if !includePayload {
			rec.Payload = nil
		}
		return rec, nil
	}
	if !util.IsUUID(id) {
		return PrivacyExport{}, apperr.NotFound("Privacy export not found.")
	}

	var rec PrivacyExport
	var payloadBytes []byte
	var err error
	if includePayload {
		err = conn.QueryRow(ctx, `
			SELECT id::text, user_id, workspace_id::text, status, object_key, file_bytes, checksum_sha256,
			       payload_json, error_message, expires_at, created_at, updated_at, completed_at
			FROM public.privacy_exports
			WHERE id = $1::uuid AND user_id = $2
			LIMIT 1`, id, userID).Scan(
			&rec.ID, &rec.UserID, &rec.WorkspaceID, &rec.Status, &rec.ObjectKey, &rec.FileBytes, &rec.ChecksumSHA256,
			&payloadBytes, &rec.ErrorMessage, &rec.ExpiresAt, &rec.CreatedAt, &rec.UpdatedAt, &rec.CompletedAt,
		)
	} else {
		err = conn.QueryRow(ctx, `
			SELECT id::text, user_id, workspace_id::text, status, object_key, file_bytes, checksum_sha256,
			       error_message, expires_at, created_at, updated_at, completed_at
			FROM public.privacy_exports
			WHERE id = $1::uuid AND user_id = $2
			LIMIT 1`, id, userID).Scan(
			&rec.ID, &rec.UserID, &rec.WorkspaceID, &rec.Status, &rec.ObjectKey, &rec.FileBytes, &rec.ChecksumSHA256,
			&rec.ErrorMessage, &rec.ExpiresAt, &rec.CreatedAt, &rec.UpdatedAt, &rec.CompletedAt,
		)
	}
	if errors.Is(err, pgx.ErrNoRows) {
		return PrivacyExport{}, apperr.NotFound("Privacy export not found.")
	}
	if err != nil {
		return PrivacyExport{}, postgres.MapError(err, "Privacy export not found.")
	}
	rec.Payload = payloadBytes
	return rec, nil
}

// ListByUser returns recent export jobs for a user.
func (r *PrivacyExportRepo) ListByUser(ctx context.Context, userID string, limit int) ([]PrivacyExport, error) {
	if limit <= 0 || limit > 25 {
		limit = 10
	}
	conn := r.txm.Conn(ctx)
	if conn == nil {
		r.mu.RLock()
		defer r.mu.RUnlock()
		out := make([]PrivacyExport, 0)
		for _, rec := range r.records {
			if rec.UserID == userID {
				out = append(out, rec)
			}
		}
		return out, nil
	}
	rows, err := conn.Query(ctx, `
		SELECT id::text, user_id, workspace_id::text, status, object_key, file_bytes, checksum_sha256,
		       error_message, expires_at, created_at, updated_at, completed_at
		FROM public.privacy_exports
		WHERE user_id = $1
		ORDER BY created_at DESC
		LIMIT $2`, userID, limit)
	if err != nil {
		return nil, postgres.MapError(err, "")
	}
	defer rows.Close()
	out := make([]PrivacyExport, 0)
	for rows.Next() {
		var rec PrivacyExport
		if err := rows.Scan(&rec.ID, &rec.UserID, &rec.WorkspaceID, &rec.Status, &rec.ObjectKey, &rec.FileBytes, &rec.ChecksumSHA256, &rec.ErrorMessage, &rec.ExpiresAt, &rec.CreatedAt, &rec.UpdatedAt, &rec.CompletedAt); err != nil {
			return nil, postgres.MapError(err, "")
		}
		out = append(out, rec)
	}
	return out, postgres.MapError(rows.Err(), "")
}

// PurgeExpired marks expired exports and clears inline payloads.
func (r *PrivacyExportRepo) PurgeExpired(ctx context.Context, now time.Time) ([]PrivacyExport, error) {
	conn := r.txm.Conn(ctx)
	if conn == nil {
		r.mu.Lock()
		defer r.mu.Unlock()
		var purged []PrivacyExport
		for id, rec := range r.records {
			if rec.ExpiresAt != nil && now.After(*rec.ExpiresAt) && rec.Status != "expired" {
				rec.Status = "expired"
				rec.Payload = nil
				rec.UpdatedAt = now
				r.records[id] = rec
				purged = append(purged, rec)
			}
		}
		return purged, nil
	}
	rows, err := conn.Query(ctx, `
		UPDATE public.privacy_exports
		SET status = 'expired', payload_json = NULL, updated_at = now()
		WHERE expires_at IS NOT NULL AND expires_at < $1 AND status <> 'expired'
		RETURNING id::text, user_id, workspace_id::text, status, object_key`, now)
	if err != nil {
		return nil, postgres.MapError(err, "")
	}
	defer rows.Close()
	var out []PrivacyExport
	for rows.Next() {
		var rec PrivacyExport
		if err := rows.Scan(&rec.ID, &rec.UserID, &rec.WorkspaceID, &rec.Status, &rec.ObjectKey); err != nil {
			return nil, postgres.MapError(err, "")
		}
		out = append(out, rec)
	}
	return out, postgres.MapError(rows.Err(), "")
}
