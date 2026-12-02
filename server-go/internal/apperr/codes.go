package apperr

// Code represents a canonical machine-readable error code returned to API clients.
type Code string

const (
	// Authentication
	CodeUnauthorized         Code = "AUTH_REQUIRED"
	CodeAuthTokenExpired     Code = "AUTH_TOKEN_EXPIRED"
	CodeAuthSessionRevoked   Code = "AUTH_SESSION_REVOKED"
	CodeAuthInvalidSignature Code = "AUTH_INVALID_SIGNATURE"

	// Authorization & Plans
	CodeForbidden          Code = "FORBIDDEN_ROLE"
	CodePlanUpgrade        Code = "FORBIDDEN_PLAN"
	CodeForbiddenWorkspace Code = "FORBIDDEN_WORKSPACE_ACCESS"
	CodeNotFound           Code = "RESOURCE_NOT_FOUND"

	// Validation & Input
	CodeValidation           Code = "VALIDATION_ERROR"
	CodeInvalidJSON          Code = "INVALID_JSON"
	CodePayloadTooLarge      Code = "PAYLOAD_TOO_LARGE"
	CodeUnsupportedMediaType Code = "UNSUPPORTED_MEDIA_TYPE"
	CodeCSRFMismatch         Code = "CSRF_MISMATCH"

	// Concurrency & State
	CodeStaleVersion        Code = "CONFLICT_STALE_VERSION"
	CodeConflict            Code = "CONFLICT_DUPLICATE"
	CodeIdempotencyConflict Code = "IDEMPOTENCY_CONFLICT"

	// Rate Limits & Quotas
	CodeRateLimited           Code = "RATE_LIMIT_EXCEEDED"
	CodeQuotaExceeded         Code = "QUOTA_FLIPBOOK_LIMIT_REACHED"
	CodeQuotaFlipbookLimit    Code = "QUOTA_FLIPBOOK_LIMIT_REACHED"
	CodeQuotaStorageExceeded  Code = "QUOTA_STORAGE_EXCEEDED"
	CodeQuotaSeatLimitReached Code = "QUOTA_SEAT_LIMIT_REACHED"

	// Workspace & Billing Domain Lifecycle
	CodeOrgBillingFrozen  Code = "ORG_BILLING_FROZEN"
	CodeMemberSuspended   Code = "MEMBER_SUSPENDED"
	CodeAccountSuspended  Code = "ACCOUNT_SUSPENDED"
	CodeOAuthReconnect    Code = "OAUTH_RECONNECT_REQUIRED"
	CodeAdminTransferReq  Code = "ADMIN_TRANSFER_REQUIRED"
	CodeAlreadyMember     Code = "ALREADY_A_MEMBER"
	CodeInvitePending     Code = "INVITE_ALREADY_PENDING"
	CodeEmailMismatch     Code = "EMAIL_MISMATCH"
	CodeInvalidToken      Code = "INVALID_TOKEN"
	CodeSeatLimitBelowUse Code = "SEAT_LIMIT_BELOW_USAGE"
	CodeBillingPastDue    Code = "BILLING_PAST_DUE"

	// Server & Integrations
	CodeInternal                Code = "INTERNAL_ERROR"
	CodeServiceUnavailable      Code = "SERVICE_UNAVAILABLE"
	CodeUpstreamTimeout         Code = "UPSTREAM_TIMEOUT"
	CodeWebhookSignatureInvalid Code = "WEBHOOK_SIGNATURE_INVALID"
)

// IsRetryable reports whether a caller may safely retry the request after backoff.
func IsRetryable(code Code, status int) bool {
	switch code {
	case CodeRateLimited, CodeServiceUnavailable, CodeUpstreamTimeout, CodeStaleVersion:
		return true
	}
	return status == 429 || status == 502 || status == 503 || status == 504
}
