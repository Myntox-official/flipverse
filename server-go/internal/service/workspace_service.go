package service

import (
	"context"
	"net/mail"
	"strings"
	"time"

	"flipbook/server-go/internal/apperr"
	"flipbook/server-go/internal/domain"
	"flipbook/server-go/internal/platform/logger"
	"flipbook/server-go/internal/repository"
	"flipbook/server-go/internal/util"
)

// WorkspaceService enforces multi-tenant RBAC, seat limits, invitations, and admin ownership transfers.
type WorkspaceService struct {
	txm         TxRunner
	workspaces  *repository.WorkspaceRepo
	audits      *repository.AuditRepo
	invalidator AuthCacheInvalidator
}

// NewWorkspaceService constructs a WorkspaceService.
func NewWorkspaceService(txm TxRunner, workspaces *repository.WorkspaceRepo, audits *repository.AuditRepo) *WorkspaceService {
	return &WorkspaceService{
		txm:        txm,
		workspaces: workspaces,
		audits:     audits,
	}
}

// WithAuthInvalidator registers an AuthService cache invalidator for membership/role/billing changes.
func (s *WorkspaceService) WithAuthInvalidator(inv AuthCacheInvalidator) *WorkspaceService {
	s.invalidator = inv
	return s
}

func (s *WorkspaceService) ListForUser(ctx context.Context, id domain.AuthIdentity) ([]repository.WorkspaceSummary, error) {
	if _, _, err := s.workspaces.EnsurePersonal(ctx, id.ClerkUserID, id.Email, id.Name); err != nil {
		return nil, err
	}
	return s.workspaces.ListForUser(ctx, id.ClerkUserID)
}

func (s *WorkspaceService) Authorize(ctx context.Context, workspaceID, userID string, perm domain.Permission, forUpdate bool) (domain.Workspace, domain.WorkspaceMember, error) {
	ws, m, err := s.workspaces.GetWorkspaceAndMember(ctx, workspaceID, userID, forUpdate)
	if err != nil {
		return domain.Workspace{}, domain.WorkspaceMember{}, err
	}
	if err := domain.AuthorizeWorkspacePermission(ws, m, perm); err != nil {
		return domain.Workspace{}, domain.WorkspaceMember{}, err
	}
	return ws, m, nil
}

// ProvisionBilling atomically provisions or updates a Standard personal workspace or Enterprise organization.
func (s *WorkspaceService) ProvisionBilling(ctx context.Context, id domain.AuthIdentity, plan domain.Plan, orgName string, seatLimit int, subStatus domain.SubscriptionStatus, workspaceID string) (domain.Workspace, bool, error) {
	if subStatus == "" {
		subStatus = domain.SubActive
	}
	var out domain.Workspace
	var created bool

	err := s.txm.WithTx(ctx, func(txCtx context.Context) error {
		switch plan {
		case domain.PlanStandard:
			ws, _, err := s.workspaces.EnsurePersonal(txCtx, id.ClerkUserID, id.Email, id.Name)
			if err != nil {
				return err
			}
			ws.Plan = domain.PlanStandard
			ws.SeatLimit = 1
			ws.SubscriptionStatus = subStatus
			ws.UpdatedAt = time.Now().UTC()
			if err := s.workspaces.SaveWorkspace(txCtx, ws, nil); err != nil {
				return err
			}
			out = ws
			return s.audits.Append(txCtx, repository.AuditEntry{
				WorkspaceID: ws.ID,
				ActorUserID: id.ClerkUserID,
				Action:      "plan.upgraded",
				TargetType:  "workspace",
				TargetID:    ws.ID,
				Metadata:    map[string]any{"plan": "standard"},
				RequestID:   logger.RequestIDFromContext(txCtx),
			})

		case domain.PlanEnterprise:
			if workspaceID != "" {
				ws, _, err := s.Authorize(txCtx, workspaceID, id.ClerkUserID, domain.PermBillingManage, true)
				if err != nil {
					return err
				}
				if seatLimit > 0 {
					active, pending, err := s.workspaces.SeatUsage(txCtx, ws.ID)
					if err != nil {
						return err
					}
					if seatLimit < active+pending {
						errObj := apperr.Conflict(apperr.CodeSeatLimitBelowUse, "Cannot reduce seat_limit below active members plus pending invitations.")
						errObj.Meta = map[string]any{"activeSeats": active, "pendingSeats": pending}
						return errObj
					}
					ws.SeatLimit = seatLimit
				}
				ws.SubscriptionStatus = subStatus
				ws.UpdatedAt = time.Now().UTC()
				if err := s.workspaces.SaveWorkspace(txCtx, ws, nil); err != nil {
					return err
				}
				out = ws
				return s.audits.Append(txCtx, repository.AuditEntry{
					WorkspaceID: ws.ID,
					ActorUserID: id.ClerkUserID,
					Action:      "plan.updated",
					TargetType:  "workspace",
					TargetID:    ws.ID,
					Metadata:    map[string]any{"seatLimit": ws.SeatLimit, "status": string(subStatus)},
					RequestID:   logger.RequestIDFromContext(txCtx),
				})
			}

			name := strings.TrimSpace(orgName)
			if name == "" {
				name = "Enterprise Organization"
			}
			seats := seatLimit
			if seats < 2 {
				seats = 5
			}
			now := time.Now().UTC()
			ws := domain.Workspace{
				ID:                 util.NewUUIDv4(),
				Name:               name,
				Slug:               util.Slugify(name, "org"),
				Type:               domain.WorkspaceEnterprise,
				Plan:               domain.PlanEnterprise,
				OwnerUserID:        id.ClerkUserID,
				SeatLimit:          seats,
				SubscriptionStatus: subStatus,
				CreatedAt:          now,
				UpdatedAt:          now,
			}
			adminMember := domain.WorkspaceMember{
				ID:          util.NewUUIDv4(),
				WorkspaceID: ws.ID,
				UserID:      id.ClerkUserID,
				Email:       strings.ToLower(strings.TrimSpace(id.Email)),
				Role:        domain.RoleAdmin,
				Status:      domain.MemberActive,
				JoinedAt:    now,
			}
			if err := s.workspaces.SaveWorkspace(txCtx, ws, &adminMember); err != nil {
				return err
			}
			out = ws
			created = true
			return s.audits.Append(txCtx, repository.AuditEntry{
				WorkspaceID: ws.ID,
				ActorUserID: id.ClerkUserID,
				Action:      "org.created",
				TargetType:  "workspace",
				TargetID:    ws.ID,
				Metadata:    map[string]any{"seatLimit": seats},
				RequestID:   logger.RequestIDFromContext(txCtx),
			})

		default:
			return apperr.Validation("Plan must be standard or enterprise.", apperr.FieldError{Field: "plan", Message: "must be standard or enterprise"})
		}
	})
	if err == nil && s.invalidator != nil {
		s.invalidator.InvalidateAll()
	}
	return out, created, err
}

func (s *WorkspaceService) CreateInvitation(ctx context.Context, workspaceID string, actor domain.AuthIdentity, email string, role domain.Role) (domain.Invitation, string, error) {
	normEmail := strings.ToLower(strings.TrimSpace(email))
	if _, err := mail.ParseAddress(normEmail); err != nil {
		return domain.Invitation{}, "", apperr.Validation("Valid email address is required.", apperr.FieldError{Field: "email", Message: "invalid email address"})
	}
	if role != domain.RoleEditor && role != domain.RoleViewer {
		return domain.Invitation{}, "", apperr.Validation("Invitation role must be editor or viewer.", apperr.FieldError{Field: "role", Message: "must be editor or viewer"})
	}

	var created domain.Invitation
	var rawToken string

	err := s.txm.WithTx(ctx, func(txCtx context.Context) error {
		ws, _, err := s.Authorize(txCtx, workspaceID, actor.ClerkUserID, domain.PermMembersInvite, true)
		if err != nil {
			return err
		}
		active, pending, err := s.workspaces.SeatUsage(txCtx, workspaceID)
		if err != nil {
			return err
		}
		if active+pending >= ws.SeatLimit {
			errObj := apperr.Forbidden(apperr.CodeQuotaExceeded, "Organization seat limit reached. Upgrade seats or revoke pending invitations.")
			errObj.Meta = map[string]any{"seatLimit": ws.SeatLimit, "activeSeats": active, "pendingInvites": pending}
			return errObj
		}

		var tokenHash string
		rawToken, tokenHash, err = util.GenerateTokenPair()
		if err != nil {
			return apperr.Internal("Failed to generate invite token.", err)
		}

		now := time.Now().UTC()
		inv := domain.Invitation{
			ID:          util.NewUUIDv4(),
			WorkspaceID: workspaceID,
			Email:       normEmail,
			Role:        role,
			TokenHash:   tokenHash,
			Status:      domain.InvitePending,
			InvitedBy:   actor.ClerkUserID,
			ExpiresAt:   now.Add(7 * 24 * time.Hour),
			CreatedAt:   now,
		}
		created, err = s.workspaces.CreateInvitation(txCtx, inv)
		if err != nil {
			return err
		}
		return s.audits.Append(txCtx, repository.AuditEntry{
			WorkspaceID: workspaceID,
			ActorUserID: actor.ClerkUserID,
			Action:      "member.invited",
			TargetType:  "invitation",
			TargetID:    created.ID,
			Metadata:    map[string]any{"role": string(role)},
			RequestID:   logger.RequestIDFromContext(txCtx),
		})
	})
	return created, "/invite/accept?token=" + rawToken, err
}

func (s *WorkspaceService) ListInvitations(ctx context.Context, workspaceID, actorID string) (domain.Workspace, []domain.Invitation, int, int, error) {
	ws, _, err := s.Authorize(ctx, workspaceID, actorID, domain.PermMembersInvite, false)
	if err != nil {
		return domain.Workspace{}, nil, 0, 0, err
	}
	list, err := s.workspaces.ListInvitations(ctx, workspaceID)
	if err != nil {
		return domain.Workspace{}, nil, 0, 0, err
	}
	active, pending, err := s.workspaces.SeatUsage(ctx, workspaceID)
	return ws, list, active, pending, err
}

func (s *WorkspaceService) ResendInvitation(ctx context.Context, workspaceID, inviteID, actorID string) (domain.Invitation, string, error) {
	var updated domain.Invitation
	var rawToken string
	err := s.txm.WithTx(ctx, func(txCtx context.Context) error {
		if _, _, err := s.Authorize(txCtx, workspaceID, actorID, domain.PermMembersInvite, false); err != nil {
			return err
		}
		var newHash string
		var err error
		rawToken, newHash, err = util.GenerateTokenPair()
		if err != nil {
			return apperr.Internal("Failed to rotate invitation token.", err)
		}
		updated, err = s.workspaces.RotateInvitationToken(txCtx, workspaceID, inviteID, newHash, time.Now().UTC().Add(7*24*time.Hour))
		if err != nil {
			return err
		}
		return s.audits.Append(txCtx, repository.AuditEntry{
			WorkspaceID: workspaceID,
			ActorUserID: actorID,
			Action:      "invite.resent",
			TargetType:  "invitation",
			TargetID:    inviteID,
			RequestID:   logger.RequestIDFromContext(txCtx),
		})
	})
	return updated, "/invite/accept?token=" + rawToken, err
}

func (s *WorkspaceService) RevokeInvitation(ctx context.Context, workspaceID, inviteID, actorID string) (domain.Invitation, error) {
	var inv domain.Invitation
	err := s.txm.WithTx(ctx, func(txCtx context.Context) error {
		if _, _, err := s.Authorize(txCtx, workspaceID, actorID, domain.PermMembersInvite, false); err != nil {
			return err
		}
		var err error
		inv, err = s.workspaces.GetInvitationByID(txCtx, workspaceID, inviteID)
		if err != nil {
			return err
		}
		if err := s.workspaces.UpdateInvitationStatus(txCtx, inviteID, domain.InviteRevoked, nil); err != nil {
			return err
		}
		inv.Status = domain.InviteRevoked
		return s.audits.Append(txCtx, repository.AuditEntry{
			WorkspaceID: workspaceID,
			ActorUserID: actorID,
			Action:      "invite.revoked",
			TargetType:  "invitation",
			TargetID:    inviteID,
			RequestID:   logger.RequestIDFromContext(txCtx),
		})
	})
	return inv, err
}

func (s *WorkspaceService) PreviewInvitation(ctx context.Context, rawToken string) (map[string]any, error) {
	inv, orgName, err := s.workspaces.GetInvitationByTokenHash(ctx, util.SHA256Hex(strings.TrimSpace(rawToken)))
	if err != nil {
		return nil, err
	}
	return map[string]any{
		"organizationName": orgName,
		"role":             inv.Role,
		"maskedEmail":      util.MaskEmail(inv.Email),
		"status":           inv.Status,
		"expiresAt":        inv.ExpiresAt,
	}, nil
}

func (s *WorkspaceService) AcceptInvitation(ctx context.Context, rawToken string, actor domain.AuthIdentity) (domain.Workspace, domain.Role, error) {
	var ws domain.Workspace
	var role domain.Role

	err := s.txm.WithTx(ctx, func(txCtx context.Context) error {
		inv, _, err := s.workspaces.GetInvitationByTokenHash(txCtx, util.SHA256Hex(strings.TrimSpace(rawToken)))
		if err != nil {
			return err
		}
		if inv.Status != domain.InvitePending {
			return apperr.Conflict(apperr.CodeConflict, "Invitation is "+string(inv.Status)+".")
		}
		if !actor.EmailVerified || actor.Email == "" || !strings.EqualFold(strings.TrimSpace(actor.Email), inv.Email) {
			errObj := apperr.Conflict(apperr.CodeEmailMismatch, "Signed in email does not match the invited email address.")
			errObj.Meta = map[string]any{
				"signedInAs":   util.MaskEmail(actor.Email),
				"invitedEmail": util.MaskEmail(inv.Email),
			}
			return errObj
		}

		ws, err = s.workspaces.GetWorkspaceByID(txCtx, inv.WorkspaceID)
		if err != nil {
			return err
		}
		if ws.IsFrozen() {
			return apperr.Forbidden(apperr.CodeOrgBillingFrozen, "Organization subscription is inactive.")
		}

		active, _, err := s.workspaces.SeatUsage(txCtx, ws.ID)
		if err != nil {
			return err
		}
		if active >= ws.SeatLimit {
			return apperr.Forbidden(apperr.CodeQuotaExceeded, "Organization seat limit reached.")
		}

		now := time.Now().UTC()
		if err := s.workspaces.AddMember(txCtx, domain.WorkspaceMember{
			ID:          util.NewUUIDv4(),
			WorkspaceID: ws.ID,
			UserID:      actor.ClerkUserID,
			Email:       strings.ToLower(strings.TrimSpace(actor.Email)),
			Role:        inv.Role,
			Status:      domain.MemberActive,
			JoinedAt:    now,
			InvitedBy:   inv.InvitedBy,
		}); err != nil {
			return err
		}
		uid := actor.ClerkUserID
		if err := s.workspaces.UpdateInvitationStatus(txCtx, inv.ID, domain.InviteAccepted, &uid); err != nil {
			return err
		}
		role = inv.Role
		return s.audits.Append(txCtx, repository.AuditEntry{
			WorkspaceID: ws.ID,
			ActorUserID: actor.ClerkUserID,
			Action:      "member.joined",
			TargetType:  "member",
			TargetID:    actor.ClerkUserID,
			Metadata:    map[string]any{"role": string(role)},
			RequestID:   logger.RequestIDFromContext(txCtx),
		})
	})
	if err == nil && s.invalidator != nil {
		s.invalidator.InvalidateUser(actor.ClerkUserID)
	}
	return ws, role, err
}

func (s *WorkspaceService) DeclineInvitation(ctx context.Context, rawToken string) error {
	inv, _, err := s.workspaces.GetInvitationByTokenHash(ctx, util.SHA256Hex(strings.TrimSpace(rawToken)))
	if err != nil {
		return err
	}
	if inv.Status == domain.InvitePending {
		return s.workspaces.UpdateInvitationStatus(ctx, inv.ID, domain.InviteRevoked, nil)
	}
	return nil
}

func (s *WorkspaceService) ListMembers(ctx context.Context, workspaceID, actorID string) ([]domain.WorkspaceMember, error) {
	if _, _, err := s.Authorize(ctx, workspaceID, actorID, domain.PermResourceRead, false); err != nil {
		return nil, err
	}
	return s.workspaces.ListMembers(ctx, workspaceID)
}

func (s *WorkspaceService) UpdateMemberRole(ctx context.Context, workspaceID, memberID, actorID string, role domain.Role) (domain.WorkspaceMember, error) {
	if role != domain.RoleEditor && role != domain.RoleViewer {
		return domain.WorkspaceMember{}, apperr.Validation("role must be editor or viewer", apperr.FieldError{Field: "role", Message: "must be editor or viewer"})
	}
	var updated domain.WorkspaceMember
	err := s.txm.WithTx(ctx, func(txCtx context.Context) error {
		if _, _, err := s.Authorize(txCtx, workspaceID, actorID, domain.PermMembersManage, false); err != nil {
			return err
		}
		var err error
		updated, err = s.workspaces.UpdateMemberRole(txCtx, workspaceID, memberID, role)
		if err != nil {
			return err
		}
		return s.audits.Append(txCtx, repository.AuditEntry{
			WorkspaceID: workspaceID,
			ActorUserID: actorID,
			Action:      "member.role_changed",
			TargetType:  "member",
			TargetID:    updated.UserID,
			Metadata:    map[string]any{"role": string(role)},
			RequestID:   logger.RequestIDFromContext(txCtx),
		})
	})
	if err == nil && s.invalidator != nil {
		s.invalidator.InvalidateUser(updated.UserID)
	}
	return updated, err
}

func (s *WorkspaceService) RemoveMember(ctx context.Context, workspaceID, memberID, actorID string) error {
	var targetUID string
	err := s.txm.WithTx(ctx, func(txCtx context.Context) error {
		if _, _, err := s.Authorize(txCtx, workspaceID, actorID, domain.PermMembersManage, false); err != nil {
			return err
		}
		removedUID, err := s.workspaces.RemoveMember(txCtx, workspaceID, memberID, false)
		if err != nil {
			return err
		}
		targetUID = removedUID
		return s.audits.Append(txCtx, repository.AuditEntry{
			WorkspaceID: workspaceID,
			ActorUserID: actorID,
			Action:      "member.removed",
			TargetType:  "member",
			TargetID:    removedUID,
			RequestID:   logger.RequestIDFromContext(txCtx),
		})
	})
	if err == nil && s.invalidator != nil && targetUID != "" {
		s.invalidator.InvalidateUser(targetUID)
	}
	return err
}

func (s *WorkspaceService) LeaveWorkspace(ctx context.Context, workspaceID, actorID string) error {
	err := s.txm.WithTx(ctx, func(txCtx context.Context) error {
		if _, _, err := s.Authorize(txCtx, workspaceID, actorID, domain.PermResourceRead, false); err != nil {
			return err
		}
		if _, err := s.workspaces.RemoveMember(txCtx, workspaceID, actorID, true); err != nil {
			return err
		}
		return s.audits.Append(txCtx, repository.AuditEntry{
			WorkspaceID: workspaceID,
			ActorUserID: actorID,
			Action:      "member.left",
			TargetType:  "member",
			TargetID:    actorID,
			RequestID:   logger.RequestIDFromContext(txCtx),
		})
	})
	if err == nil && s.invalidator != nil {
		s.invalidator.InvalidateUser(actorID)
	}
	return err
}

func (s *WorkspaceService) TransferAdmin(ctx context.Context, workspaceID, actorID, targetUserID, confirmSlug string) (domain.Workspace, error) {
	var updated domain.Workspace
	err := s.txm.WithTx(ctx, func(txCtx context.Context) error {
		ws, _, err := s.Authorize(txCtx, workspaceID, actorID, domain.PermAdminTransfer, true)
		if err != nil {
			return err
		}
		if confirmSlug != "" && confirmSlug != ws.Slug {
			return apperr.BadRequest("Confirmation slug does not match organization slug.")
		}
		if targetUserID == actorID {
			return apperr.BadRequest("Target user is already the organization admin.")
		}
		updated, err = s.workspaces.TransferAdmin(txCtx, workspaceID, actorID, targetUserID)
		if err != nil {
			return err
		}
		return s.audits.Append(txCtx, repository.AuditEntry{
			WorkspaceID: workspaceID,
			ActorUserID: actorID,
			Action:      "admin.transferred",
			TargetType:  "workspace",
			TargetID:    workspaceID,
			Metadata:    map[string]any{"newAdminUserId": targetUserID},
			RequestID:   logger.RequestIDFromContext(txCtx),
		})
	})
	if err == nil && s.invalidator != nil {
		s.invalidator.InvalidateUser(actorID)
		s.invalidator.InvalidateUser(targetUserID)
	}
	return updated, err
}

func (s *WorkspaceService) ListAuditLogs(ctx context.Context, workspaceID, actorID string, limit, offset int) ([]repository.AuditEntry, error) {
	if _, _, err := s.Authorize(ctx, workspaceID, actorID, domain.PermAuditRead, false); err != nil {
		return nil, err
	}
	return s.audits.ListByWorkspace(ctx, workspaceID, limit, offset)
}
