package repository

import (
	"context"
	"encoding/json"
	"errors"
	"sync"
	"time"

	"flipbook/server-go/internal/platform/postgres"
	"flipbook/server-go/internal/util"
	"github.com/jackc/pgx/v5"
)

// WebhookDeadLetter records a failed webhook delivery for inspection or replay.
type WebhookDeadLetter struct {
	ID           string         `json:"id"`
	Provider     string         `json:"provider"`
	EventID      string         `json:"eventId"`
	EventType    string         `json:"eventType"`
	Payload      map[string]any `json:"payload"`
	ErrorMessage string         `json:"errorMessage"`
	Attempts     int            `json:"attempts"`
	Status       string         `json:"status"`
	NextRetryAt  *time.Time     `json:"nextRetryAt,omitempty"`
	CreatedAt    time.Time      `json:"createdAt"`
	UpdatedAt    time.Time      `json:"updatedAt"`
}

// WebhookEventRepo enforces webhook idempotency and manages webhook_dead_letters.
// ponytail: in-memory seen/dlq fallback when DATABASE_URL is unset, single-process only.
type WebhookEventRepo struct {
	txm  *postgres.TxManager
	mu   sync.Mutex
	seen map[string]struct{}
	dlq  map[string]WebhookDeadLetter
}

// NewWebhookEventRepo constructs a WebhookEventRepo.
func NewWebhookEventRepo(txm *postgres.TxManager) *WebhookEventRepo {
	return &WebhookEventRepo{
		txm:  txm,
		seen: make(map[string]struct{}),
		dlq:  make(map[string]WebhookDeadLetter),
	}
}

// TryAcquire inserts svixID into processed_webhook_events; returns (true, nil) only on first processing.
func (r *WebhookEventRepo) TryAcquire(ctx context.Context, svixID, eventType string, eventTS int64) (bool, error) {
	if svixID == "" {
		return true, nil
	}
	conn := r.txm.Conn(ctx)
	if conn == nil {
		r.mu.Lock()
		defer r.mu.Unlock()
		if _, exists := r.seen[svixID]; exists {
			return false, nil
		}
		r.seen[svixID] = struct{}{}
		return true, nil
	}

	var inserted string
	err := conn.QueryRow(ctx, `
		INSERT INTO public.processed_webhook_events (svix_id, event_type, event_timestamp)
		VALUES ($1, $2, $3)
		ON CONFLICT (svix_id) DO NOTHING
		RETURNING svix_id`,
		svixID, eventType, eventTS,
	).Scan(&inserted)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, postgres.MapError(err, "")
	}
	return true, nil
}

// MarkStatus records the final processing status, payload hash, and entity ID for a webhook event.
func (r *WebhookEventRepo) MarkStatus(ctx context.Context, svixID, entityID, payloadHash, status, errMsg string) error {
	if svixID == "" {
		return nil
	}
	conn := r.txm.Conn(ctx)
	if conn == nil {
		return nil
	}
	_, err := conn.Exec(ctx, `
		UPDATE public.processed_webhook_events
		SET clerk_entity_id = NULLIF($2, ''),
		    payload_hash    = NULLIF($3, ''),
		    status          = $4,
		    error_message   = NULLIF($5, '')
		WHERE svix_id = $1`,
		svixID, entityID, payloadHash, status, errMsg,
	)
	return postgres.MapError(err, "")
}

// RecordDeadLetter upserts a failed webhook event into webhook_dead_letters with exponential backoff schedule.
func (r *WebhookEventRepo) RecordDeadLetter(ctx context.Context, provider, eventID, eventType string, payload map[string]any, errMsg string) error {
	if eventID == "" {
		eventID = util.NewUUIDv4()
	}
	now := time.Now().UTC()
	nextRetry := now.Add(30 * time.Second)
	conn := r.txm.Conn(ctx)
	if conn == nil {
		r.mu.Lock()
		defer r.mu.Unlock()
		key := provider + ":" + eventID
		rec, exists := r.dlq[key]
		if !exists {
			rec = WebhookDeadLetter{
				ID:        util.NewUUIDv4(),
				Provider:  provider,
				EventID:   eventID,
				EventType: eventType,
				Payload:   payload,
				Attempts:  1,
				Status:    "pending",
				CreatedAt: now,
			}
		} else {
			rec.Attempts++
			if rec.Attempts >= 5 {
				rec.Status = "exhausted"
			}
		}
		rec.ErrorMessage = errMsg
		backoff := time.Duration(30*(1<<min(rec.Attempts-1, 6))) * time.Second
		t := now.Add(backoff)
		rec.NextRetryAt = &t
		rec.UpdatedAt = now
		r.dlq[key] = rec
		return nil
	}

	raw, _ := json.Marshal(payload)
	_, err := conn.Exec(ctx, `
		INSERT INTO public.webhook_dead_letters (provider, event_id, event_type, payload, error_message, attempts, status, next_retry_at, last_error_at, updated_at)
		VALUES ($1, $2, $3, $4::jsonb, $5, 1, 'pending', $6, now(), now())
		ON CONFLICT (provider, event_id) DO UPDATE SET
			attempts = public.webhook_dead_letters.attempts + 1,
			error_message = EXCLUDED.error_message,
			status = CASE WHEN public.webhook_dead_letters.attempts + 1 >= 5 THEN 'exhausted' ELSE 'pending' END,
			next_retry_at = now() + (interval '30 seconds' * power(2, least(public.webhook_dead_letters.attempts, 6))),
			last_error_at = now(),
			updated_at = now()`,
		provider, eventID, eventType, string(raw), errMsg, nextRetry,
	)
	return postgres.MapError(err, "")
}

// ListDeadLetters returns dead-letter entries ordered newest first.
func (r *WebhookEventRepo) ListDeadLetters(ctx context.Context, limit int) ([]WebhookDeadLetter, error) {
	if limit <= 0 || limit > 100 {
		limit = 50
	}
	conn := r.txm.Conn(ctx)
	if conn == nil {
		r.mu.Lock()
		defer r.mu.Unlock()
		out := make([]WebhookDeadLetter, 0, len(r.dlq))
		for _, v := range r.dlq {
			out = append(out, v)
		}
		if len(out) > limit {
			out = out[:limit]
		}
		return out, nil
	}
	rows, err := conn.Query(ctx, `
		SELECT id::text, provider, event_id, event_type, payload, error_message, attempts, status, next_retry_at, created_at, updated_at
		FROM public.webhook_dead_letters
		ORDER BY created_at DESC
		LIMIT $1`, limit)
	if err != nil {
		return nil, postgres.MapError(err, "")
	}
	defer rows.Close()
	out := make([]WebhookDeadLetter, 0)
	for rows.Next() {
		var rec WebhookDeadLetter
		var raw []byte
		if err := rows.Scan(&rec.ID, &rec.Provider, &rec.EventID, &rec.EventType, &raw, &rec.ErrorMessage, &rec.Attempts, &rec.Status, &rec.NextRetryAt, &rec.CreatedAt, &rec.UpdatedAt); err != nil {
			return nil, postgres.MapError(err, "")
		}
		_ = json.Unmarshal(raw, &rec.Payload)
		out = append(out, rec)
	}
	return out, postgres.MapError(rows.Err(), "")
}
