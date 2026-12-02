package domain

import "time"

// WorkspaceType distinguishes single-user personal workspaces from multi-seat enterprise orgs.
type WorkspaceType string

const (
	WorkspacePersonal   WorkspaceType = "personal"
	WorkspaceEnterprise WorkspaceType = "enterprise"
)

// SubscriptionStatus tracks billing lifecycle state.
type SubscriptionStatus string

const (
	SubFree     SubscriptionStatus = "free"
	SubActive   SubscriptionStatus = "active"
	SubTrialing SubscriptionStatus = "trialing"
	SubPastDue  SubscriptionStatus = "past_due"
	SubCanceled SubscriptionStatus = "canceled"
	SubUnpaid   SubscriptionStatus = "unpaid"
)

// Permission defines an RBAC capability inside a workspace.
type Permission string

const (
	PermResourceRead  Permission = "resource:read"
	PermResourceWrite Permission = "resource:write"
	PermResourceShare Permission = "resource:share"
	PermBillingManage Permission = "billing:manage"
	PermMembersInvite Permission = "members:invite"
	PermMembersManage Permission = "members:manage"
	PermAdminTransfer Permission = "admin:transfer"
	PermAuditRead     Permission = "audit:read"
)

// Workspace represents a tenant boundary.
type Workspace struct {
	ID                    string             `json:"id"`
	Name                  string             `json:"name"`
	Slug                  string             `json:"slug"`
	Type                  WorkspaceType      `json:"type"`
	Plan                  Plan               `json:"plan"`
	OwnerUserID           string             `json:"ownerUserId"`
	SeatLimit             int                `json:"seatLimit"`
	SubscriptionStatus    SubscriptionStatus `json:"subscriptionStatus"`
	BillingCustomerID     string             `json:"billingCustomerId,omitempty"`
	BillingSubscriptionID string             `json:"billingSubscriptionId,omitempty"`
	CurrentPeriodEnd      *time.Time         `json:"currentPeriodEnd,omitempty"`
	CreatedAt             time.Time          `json:"createdAt"`
	UpdatedAt             time.Time          `json:"updatedAt"`
	DeletedAt             *time.Time         `json:"deletedAt,omitempty"`
}

// IsFrozen reports whether an enterprise workspace is in read-only billing freeze.
func (w Workspace) IsFrozen() bool {
	return w.Type == WorkspaceEnterprise && (w.SubscriptionStatus == SubCanceled || w.SubscriptionStatus == SubUnpaid)
}
