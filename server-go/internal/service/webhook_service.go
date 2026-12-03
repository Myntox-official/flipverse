package service

import (
	"context"
	"log/slog"
	"strings"
	"time"

	"flipbook/server-go/internal/domain"
	"flipbook/server-go/internal/platform/clerk"
	"flipbook/server-go/internal/repository"
)

// AuthCacheInvalidator evicts cached user/org authorization state after out-of-band mutations.
type AuthCacheInvalidator interface {
	InvalidateUser(userID string)
	InvalidateAll()
}

// WebhookService processes verified Clerk Svix events idempotently inside a transaction,
// recording failures into webhook_dead_letters for inspection and replay.
type WebhookService struct {
	txm         TxRunner
	ledger      *repository.WebhookEventRepo
	users       *repository.UserRepo
	workspaces  *repository.WorkspaceRepo
	invalidator AuthCacheInvalidator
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

// WithAuthInvalidator registers an AuthService cache invalidator for Clerk identity/membership webhooks.
func (s *WebhookService) WithAuthInvalidator(inv AuthCacheInvalidator) *WebhookService {
	s.invalidator = inv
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

func extractEmailVerified(data map[string]any) bool {
	if arr, ok := data["email_addresses"].([]any); ok && len(arr) > 0 {
		if first, ok := arr[0].(map[string]any); ok {
			if ver, ok := first["verification"].(map[string]any); ok {
				if status, _ := ver["status"].(string); status == "verified" {
					return true
				}
			}
		}
	}
	return false
}

func mapClerkOrgRole(raw string) domain.Role {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "org:admin", "admin":
		return domain.RoleAdmin
	case "org:editor", "editor", "basic_member", "org:member":
		return domain.RoleEditor
	default:
		return domain.RoleViewer
	}
}

// ProcessClerkEvent applies Clerk user, organization, membership, and session events atomically with svix-id deduplication.
// On processing error, the event is recorded in webhook_dead_letters outside the aborted transaction.
func (s *WebhookService) ProcessClerkEvent(ctx context.Context, evt clerk.WebhookEvent) (bool, error) {
	started := time.Now()
	processed := false
	outcome := "processed"
	entityID, _ := evt.Data["id"].(string)

	err := s.txm.WithTx(ctx, func(txCtx context.Context) error {
		acquired, err := s.ledger.TryAcquire(txCtx, evt.SvixID, evt.Type, evt.Timestamp)
		if err != nil {
			return err
		}
		if !acquired {
			outcome = "duplicate_ignored"
			return nil
		}

		eventTime := time.Now().UTC()
		if evt.Timestamp > 0 {
			eventTime = time.UnixMilli(evt.Timestamp).UTC()
		} else if ms, ok := evt.Data["updated_at"].(float64); ok && ms > 0 {
			eventTime = time.UnixMilli(int64(ms)).UTC()
		}

		switch evt.Type {
		case "user.created", "user.updated":
			if entityID != "" {
				email := extractPrimaryEmail(evt.Data)
				name := extractFullName(evt.Data)
				avatarURL, _ := evt.Data["image_url"].(string)
				emailVerified := extractEmailVerified(evt.Data)
				applied, err := s.users.UpsertClerkIdentity(txCtx, entityID, email, name, avatarURL, emailVerified, eventTime)
				if err != nil {
					return err
				}
				if !applied {
					outcome = "ignored_stale"
				}
				if s.workspaces != nil {
					if _, _, err := s.workspaces.EnsurePersonal(txCtx, entityID, email, name); err != nil {
						return err
					}
				}
			}
		case "user.deleted":
			if entityID != "" {
				if err := s.users.SoftDeleteUser(txCtx, entityID); err != nil {
					return err
				}
			}
		case "organization.created", "organization.updated":
			if s.workspaces != nil && entityID != "" {
				orgName, _ := evt.Data["name"].(string)
				orgSlug, _ := evt.Data["slug"].(string)
				createdBy, _ := evt.Data["created_by"].(string)
				if orgSlug == "" {
					orgSlug = "org-" + strings.ToLower(entityID)
				}
				if orgName == "" {
					orgName = "Enterprise Workspace"
				}
				if createdBy != "" {
					if _, _, err := s.workspaces.EnsureEnterpriseForOrg(txCtx, entityID, orgName, orgSlug, createdBy); err != nil {
						return err
					}
				}
			}
		case "organization.deleted":
			if s.workspaces != nil && entityID != "" {
				if err := s.workspaces.SoftDeleteByClerkOrgID(txCtx, entityID); err != nil {
					return err
				}
			}
		case "organizationMembership.created", "organizationMembership.updated":
			if s.workspaces != nil {
				orgMap, _ := evt.Data["organization"].(map[string]any)
				pubUser, _ := evt.Data["public_user_data"].(map[string]any)
				clerkOrgID, _ := orgMap["id"].(string)
				memberUserID, _ := pubUser["user_id"].(string)
				memberEmail, _ := pubUser["identifier"].(string)
				roleRaw, _ := evt.Data["role"].(string)
				if clerkOrgID != "" && memberUserID != "" {
					if err := s.workspaces.SyncClerkMembership(txCtx, clerkOrgID, memberUserID, memberEmail, mapClerkOrgRole(roleRaw)); err != nil {
						return err
					}
				}
			}
		case "organizationMembership.deleted":
			if s.workspaces != nil {
				orgMap, _ := evt.Data["organization"].(map[string]any)
				pubUser, _ := evt.Data["public_user_data"].(map[string]any)
				clerkOrgID, _ := orgMap["id"].(string)
				memberUserID, _ := pubUser["user_id"].(string)
				if clerkOrgID != "" && memberUserID != "" {
					if err := s.workspaces.RevokeClerkMembership(txCtx, clerkOrgID, memberUserID); err != nil {
						return err
					}
				}
			}
		case "session.revoked", "session.removed":
			// Recorded in structured audit log below
			outcome = "session_revoked_logged"
		}

		ledgerStatus := "processed"
		if outcome == "ignored_stale" {
			ledgerStatus = "ignored_stale"
		}
		_ = s.ledger.MarkStatus(txCtx, evt.SvixID, entityID, evt.PayloadHash, ledgerStatus, "")
		processed = outcome != "duplicate_ignored"
		return nil
	})

	if err != nil {
		_ = s.ledger.RecordDeadLetter(ctx, "clerk", evt.SvixID, evt.Type, evt.Data, err.Error())
		slog.Error("clerk_webhook_sync",
			slog.String("svix_id", evt.SvixID),
			slog.String("event_type", evt.Type),
			slog.String("clerk_entity_id", entityID),
			slog.String("sync_source", "webhook"),
			slog.String("outcome", "failed"),
			slog.Int64("duration_ms", time.Since(started).Milliseconds()),
		)
		return false, err
	}

	if processed && s.invalidator != nil {
		switch evt.Type {
		case "user.created", "user.updated", "user.deleted":
			if entityID != "" {
				s.invalidator.InvalidateUser(entityID)
			}
		case "organization.created", "organization.updated", "organization.deleted":
			s.invalidator.InvalidateAll()
		case "organizationMembership.created", "organizationMembership.updated", "organizationMembership.deleted":
			if pubUser, ok := evt.Data["public_user_data"].(map[string]any); ok {
				if uid, _ := pubUser["user_id"].(string); uid != "" {
					s.invalidator.InvalidateUser(uid)
				}
			}
		}
	}

	slog.Info("clerk_webhook_sync",
		slog.String("svix_id", evt.SvixID),
		slog.String("event_type", evt.Type),
		slog.String("clerk_entity_id", entityID),
		slog.String("sync_source", "webhook"),
		slog.String("outcome", outcome),
		slog.Int64("duration_ms", time.Since(started).Milliseconds()),
	)
	return processed, nil
}

// ListDeadLetters exposes failed webhook deliveries for operational review.
func (s *WebhookService) ListDeadLetters(ctx context.Context, limit int) ([]repository.WebhookDeadLetter, error) {
	return s.ledger.ListDeadLetters(ctx, limit)
}
