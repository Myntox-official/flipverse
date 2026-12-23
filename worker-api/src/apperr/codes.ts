export const ErrorCodes = {
  Unauthorized: 'AUTH_REQUIRED',
  AuthTokenExpired: 'AUTH_TOKEN_EXPIRED',
  AuthSessionRevoked: 'AUTH_SESSION_REVOKED',
  AuthInvalidSignature: 'AUTH_INVALID_SIGNATURE',

  Forbidden: 'FORBIDDEN_ROLE',
  PlanUpgrade: 'FORBIDDEN_PLAN',
  ForbiddenWorkspace: 'FORBIDDEN_WORKSPACE_ACCESS',
  NotFound: 'RESOURCE_NOT_FOUND',

  Validation: 'VALIDATION_ERROR',
  InvalidJSON: 'INVALID_JSON',
  PayloadTooLarge: 'PAYLOAD_TOO_LARGE',
  UnsupportedMediaType: 'UNSUPPORTED_MEDIA_TYPE',
  CSRFMismatch: 'CSRF_MISMATCH',

  StaleVersion: 'CONFLICT_STALE_VERSION',
  Conflict: 'CONFLICT_DUPLICATE',
  IdempotencyConflict: 'IDEMPOTENCY_CONFLICT',

  RateLimited: 'RATE_LIMIT_EXCEEDED',
  QuotaExceeded: 'QUOTA_FLIPBOOK_LIMIT_REACHED',
  QuotaFlipbookLimit: 'QUOTA_FLIPBOOK_LIMIT_REACHED',
  QuotaStorageExceeded: 'QUOTA_STORAGE_EXCEEDED',
  QuotaSeatLimitReached: 'QUOTA_SEAT_LIMIT_REACHED',

  OrgBillingFrozen: 'ORG_BILLING_FROZEN',
  MemberSuspended: 'MEMBER_SUSPENDED',
  AccountSuspended: 'ACCOUNT_SUSPENDED',
  OAuthReconnect: 'OAUTH_RECONNECT_REQUIRED',
  AdminTransferReq: 'ADMIN_TRANSFER_REQUIRED',
  AlreadyMember: 'ALREADY_A_MEMBER',
  InvitePending: 'INVITE_ALREADY_PENDING',
  EmailMismatch: 'EMAIL_MISMATCH',
  InvalidToken: 'INVALID_TOKEN',
  InvalidPasscode: 'INVALID_PASSCODE',
  SeatLimitBelowUse: 'SEAT_LIMIT_BELOW_USAGE',
  BillingPastDue: 'BILLING_PAST_DUE',

  Internal: 'INTERNAL_ERROR',
  ServiceUnavailable: 'SERVICE_UNAVAILABLE',
  UpstreamTimeout: 'UPSTREAM_TIMEOUT',
  WebhookSignatureInvalid: 'WEBHOOK_SIGNATURE_INVALID',
  WebhookNotConfigured: 'WEBHOOK_NOT_CONFIGURED',
  ClientClosedRequest: 'CLIENT_CLOSED_REQUEST'
} as const;

export type ErrorCode = (typeof ErrorCodes)[keyof typeof ErrorCodes];

export function isRetryableCode(code: ErrorCode, status: number): boolean {
  if (
    code === ErrorCodes.RateLimited ||
    code === ErrorCodes.ServiceUnavailable ||
    code === ErrorCodes.UpstreamTimeout ||
    code === ErrorCodes.StaleVersion
  ) {
    return true;
  }
  return status === 429 || status === 502 || status === 503 || status === 504;
}
