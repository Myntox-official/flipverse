package dto

import "flipbook/server-go/internal/domain"

type ProvisionBillingRequest struct {
	Plan               domain.Plan               `json:"plan" validate:"required,oneof=standard enterprise"`
	OrganizationName   string                    `json:"organizationName"`
	SeatLimit          int                       `json:"seatLimit"`
	SubscriptionStatus domain.SubscriptionStatus `json:"subscriptionStatus"`
	WorkspaceID        string                    `json:"workspaceId"`
}

type CreateInvitationRequest struct {
	Email string      `json:"email" validate:"required,email"`
	Role  domain.Role `json:"role" validate:"required,oneof=editor viewer"`
}

type AcceptInvitationRequest struct {
	Token string `json:"token" validate:"required,min=8"`
}

type DeclineInvitationRequest struct {
	Token string `json:"token" validate:"required,min=8"`
}

type UpdateMemberRoleRequest struct {
	Role domain.Role `json:"role" validate:"required,oneof=editor viewer"`
}

type TransferAdminRequest struct {
	TargetUserID string `json:"targetUserId" validate:"required"`
	ConfirmSlug  string `json:"confirmSlug"`
}

type PresignMediaUploadRequest struct {
	WorkspaceID string `json:"workspaceId" validate:"required"`
	Category    string `json:"category" validate:"required,min=1,max=40"`
	ContentType string `json:"contentType" validate:"required"`
	SizeBytes   int64  `json:"sizeBytes" validate:"gte=0"`
}
