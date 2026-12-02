package repository

import (
	"context"
	"encoding/json"
	"sync"
	"time"

	"flipbook/server-go/internal/platform/postgres"
	"flipbook/server-go/internal/util"
)

// AuditEntry represents a governance audit trail event.
type AuditEntry struct {
	ID          string         `json:"id"`
	WorkspaceID string         `json:"workspaceId"`
	ActorUserID string         `json:"actorUserId"`
	Action      string         `json:"action"`
	TargetType  string         `json:"targetType"`
	TargetID    string         `json:"targetId"`
	Metadata    map[string]any `json:"metadata,omitempty"`
	IPAddress   string         `json:"ipAddress,omitempty"`
	RequestID   string         `json:"requestId,omitempty"`
	CreatedAt   time.Time      `json:"createdAt"`
}

// AuditRepo writes and queries append-only audit logs.
type AuditRepo struct {
	txm     *postgres.TxManager
	mu      sync.RWMutex
	entries map[string][]AuditEntry
}

// NewAuditRepo constructs an AuditRepo.
func NewAuditRepo(txm *postgres.TxManager) *AuditRepo {
	return &AuditRepo{
		txm:     txm,
		entries: make(map[string][]AuditEntry),
	}
}

// Append records an audit log entry.
func (r *AuditRepo) Append(ctx context.Context, entry AuditEntry) error {
	if entry.ID == "" {
		entry.ID = util.NewUUIDv4()
	}
	if entry.CreatedAt.IsZero() {
		entry.CreatedAt = time.Now().UTC()
	}

	conn := r.txm.Conn(ctx)
	if conn == nil {
		r.mu.Lock()
		r.entries[entry.WorkspaceID] = append([]AuditEntry{entry}, r.entries[entry.WorkspaceID]...)
		r.mu.Unlock()
		return nil
	}

	rawMeta, _ := json.Marshal(entry.Metadata)
	_, err := conn.Exec(ctx, `
		INSERT INTO public.audit_logs (id, workspace_id, actor_id, actor_user_id, action, target_type, target_id, metadata, ip_address, request_id, created_at)
		VALUES ($1, $2, $3, $3, $4, $5, $6, $7::jsonb, $8, $9, $10)`,
		entry.ID, entry.WorkspaceID, entry.ActorUserID, entry.Action, entry.TargetType, entry.TargetID, string(rawMeta), entry.IPAddress, entry.RequestID, entry.CreatedAt,
	)
	return postgres.MapError(err, "")
}

// ListByWorkspace returns paginated audit logs for a workspace.
func (r *AuditRepo) ListByWorkspace(ctx context.Context, workspaceID string, limit, offset int) ([]AuditEntry, error) {
	if limit <= 0 || limit > 100 {
		limit = 20
	}
	if offset < 0 {
		offset = 0
	}
	conn := r.txm.Conn(ctx)
	if conn == nil {
		r.mu.RLock()
		all := r.entries[workspaceID]
		r.mu.RUnlock()
		if offset >= len(all) {
			return []AuditEntry{}, nil
		}
		end := min(offset+limit, len(all))
		out := make([]AuditEntry, end-offset)
		copy(out, all[offset:end])
		return out, nil
	}

	rows, err := conn.Query(ctx, `
		SELECT id::text, workspace_id::text, COALESCE(actor_user_id, actor_id), action, target_type,
		       COALESCE(target_id, ''), metadata, COALESCE(ip_address, ''), COALESCE(request_id, ''), created_at
		FROM public.audit_logs
		WHERE workspace_id = $1
		ORDER BY created_at DESC
		LIMIT $2 OFFSET $3`,
		workspaceID, limit, offset,
	)
	if err != nil {
		return nil, postgres.MapError(err, "")
	}
	defer rows.Close()

	out := make([]AuditEntry, 0, limit)
	for rows.Next() {
		var e AuditEntry
		var rawMeta []byte
		if err := rows.Scan(&e.ID, &e.WorkspaceID, &e.ActorUserID, &e.Action, &e.TargetType, &e.TargetID, &rawMeta, &e.IPAddress, &e.RequestID, &e.CreatedAt); err != nil {
			return nil, postgres.MapError(err, "")
		}
		_ = json.Unmarshal(rawMeta, &e.Metadata)
		out = append(out, e)
	}
	return out, postgres.MapError(rows.Err(), "")
}
