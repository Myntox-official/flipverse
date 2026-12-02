package service

import (
	"context"
	"time"

	"flipbook/server-go/internal/platform/clerk"
	"flipbook/server-go/internal/repository"
)

// WebhookService processes verified Clerk Svix events idempotently inside a transaction,
// recording failures into webhook_dead_letters for inspection and replay.
type WebhookService struct {
	txm        TxRunner
	ledger     *repository.WebhookEventRepo
	users      *repository.UserRepo
	workspaces *repository.WorkspaceRepo
}

// NewWebhookService constructs a WebhookService.
func NewWebhookService(txm TxRunner, ledger *repository.WebhookEventRepo, users *repository.UserRepo) *WebhookService {
	return &WebhookService{
		txm:    txm,
		ledger: ledger,
		users:  users,
	}
}

// WithWorkspaces enables automatic personal workspace provisioning on Clerk user.created webhooks.
func (s *WebhookService) WithWorkspaces(ws *repository.WorkspaceRepo) *WebhookService {
	s.workspaces = ws
	return s
}

func extractPrimaryEmail(data map[string]any) string {
	if arr, ok := data["email_addresses"].([]any); ok && len(arr) > 0 {
		if first, ok := arr[0].(map[string]any); ok {
			if addr, ok := first["email_address"].(string); ok {
				return addr
			}
		}
	}
	return ""
}

func extractFullName(data map[string]any) string {
	first, _ := data["first_name"].(string)
	last, _ := data["last_name"].(string)
	if first != "" && last != "" {
		return first + " " + last
	}
	if first != "" {
		return first
	}
	return last
}

// ProcessClerkEvent applies user.created / user.updated / user.deleted atomically with svix-id deduplication.
// On processing error, the event is recorded in webhook_dead_letters outside the aborted transaction.
func (s *WebhookService) ProcessClerkEvent(ctx context.Context, evt clerk.WebhookEvent) (bool, error) {
	processed := false
	err := s.txm.WithTx(ctx, func(txCtx context.Context) error {
		acquired, err := s.ledger.TryAcquire(txCtx, evt.SvixID, evt.Type, evt.Timestamp)
		if err != nil {
			return err
		}
		if !acquired {
			return nil
		}

		userID, _ := evt.Data["id"].(string)
		eventTime := time.Now().UTC()
		if evt.Timestamp > 0 {
			eventTime = time.UnixMilli(evt.Timestamp).UTC()
		} else if ms, ok := evt.Data["updated_at"].(float64); ok && ms > 0 {
			eventTime = time.UnixMilli(int64(ms)).UTC()
		}

		switch evt.Type {
		case "user.created", "user.updated":
			if userID != "" {
				email := extractPrimaryEmail(evt.Data)
				name := extractFullName(evt.Data)
				if err := s.users.UpsertFromWebhook(txCtx, userID, email, name, eventTime); err != nil {
					return err
				}
				if s.workspaces != nil {
					if _, _, err := s.workspaces.EnsurePersonal(txCtx, userID, email, name); err != nil {
						return err
					}
				}
			}
		case "user.deleted":
			if userID != "" {
				if err := s.users.SuspendUser(txCtx, userID); err != nil {
					return err
				}
			}
		}
		processed = true
		return nil
	})
	if err != nil {
		_ = s.ledger.RecordDeadLetter(ctx, "clerk", evt.SvixID, evt.Type, evt.Data, err.Error())
		return false, err
	}
	return processed, nil
}

// ListDeadLetters exposes failed webhook deliveries for operational review.
func (s *WebhookService) ListDeadLetters(ctx context.Context, limit int) ([]repository.WebhookDeadLetter, error) {
	return s.ledger.ListDeadLetters(ctx, limit)
}
