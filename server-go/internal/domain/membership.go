package domain

import (
	"time"

	"flipbook/server-go/internal/apperr"
)

// MemberStatus represents whether a member is active or suspended.
type MemberStatus string

const (
	MemberActive    MemberStatus = "active"
	MemberSuspended MemberStatus = "suspended"
)

// WorkspaceMember represents a user's membership in a workspace.
type WorkspaceMember struct {
	ID          string       `json:"id"`
	WorkspaceID string       `json:"workspaceId"`
	UserID      string       `json:"userId"`
	Email       string       `json:"email"`
	Role        Role         `json:"role"`
	Status      MemberStatus `json:"status"`
	JoinedAt    time.Time    `json:"joinedAt"`
	InvitedBy   string       `json:"invitedBy,omitempty"`
}

// InviteStatus tracks invitation lifecycle state.
type InviteStatus string

const (
	InvitePending  InviteStatus = "pending"
	InviteAccepted InviteStatus = "accepted"
	InviteRevoked  InviteStatus = "revoked"
	InviteExpired  InviteStatus = "expired"
)

// Invitation represents a workspace team invitation (storing only TokenHash).
type Invitation struct {
	ID               string       `json:"id"`
	WorkspaceID      string       `json:"workspaceId"`
	Email            string       `json:"email"`
	Role             Role         `json:"role"`
	TokenHash        string       `json:"-"`
	Status           InviteStatus `json:"status"`
	InvitedBy        string       `json:"invitedBy"`
	ExpiresAt        time.Time    `json:"expiresAt"`
	AcceptedAt       *time.Time   `json:"acceptedAt,omitempty"`
	AcceptedByUserID *string      `json:"acceptedByUserId,omitempty"`
	CreatedAt        time.Time    `json:"createdAt"`
}

// AuthorizeWorkspacePermission enforces the strict 3-plan x 3-role matrix in pure domain logic.
func AuthorizeWorkspacePermission(ws Workspace, m WorkspaceMember, perm Permission) error {
	if m.Status != MemberActive {
		return apperr.Forbidden(apperr.CodeMemberSuspended, "Your workspace membership is suspended.")
	}

	if perm == PermMembersInvite || perm == PermMembersManage || perm == PermAdminTransfer || perm == PermAuditRead {
		if ws.Type != WorkspaceEnterprise || ws.Plan != PlanEnterprise {
			return apperr.Forbidden(apperr.CodePlanUpgrade, "Team invitations and organization governance require an Enterprise plan.")
		}
	}

	if ws.IsFrozen() {
		if perm == PermResourceWrite || perm == PermResourceShare || perm == PermMembersInvite || perm == PermMembersManage {
			return apperr.Forbidden(apperr.CodeOrgBillingFrozen, "Organization subscription is canceled or unpaid. Renew to restore edits and invitations.")
		}
	}

	if perm == PermResourceShare && ws.Plan == PlanFree {
		return apperr.Forbidden(apperr.CodePlanUpgrade, "External sharing requires Standard or Enterprise plan.")
	}

	switch m.Role {
	case RoleAdmin:
		return nil
	case RoleEditor:
		switch perm {
		case PermResourceRead, PermResourceWrite, PermResourceShare:
			return nil
		default:
			return apperr.Forbidden(apperr.CodeForbidden, "Only the organization admin can perform this action.")
		}
	case RoleViewer:
		if perm == PermResourceRead {
			return nil
		}
		return apperr.Forbidden(apperr.CodeForbidden, "Viewers have read-only access in this organization.")
	default:
		return apperr.Forbidden(apperr.CodeForbidden, "Invalid workspace role.")
	}
}
