/**
 * Canonical Error Code Registry mirrored with server-go/internal/apperr/codes.go.
 */
export const ERROR_CODES = {
  // Authentication
  AUTH_REQUIRED: 'AUTH_REQUIRED',
  AUTH_TOKEN_EXPIRED: 'AUTH_TOKEN_EXPIRED',
  AUTH_SESSION_REVOKED: 'AUTH_SESSION_REVOKED',
  AUTH_INVALID_SIGNATURE: 'AUTH_INVALID_SIGNATURE',

  // Authorization & Plans
  FORBIDDEN_ROLE: 'FORBIDDEN_ROLE',
  FORBIDDEN_PLAN: 'FORBIDDEN_PLAN',
  FORBIDDEN_WORKSPACE_ACCESS: 'FORBIDDEN_WORKSPACE_ACCESS',
  RESOURCE_NOT_FOUND: 'RESOURCE_NOT_FOUND',

  // Validation & Input
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  INVALID_JSON: 'INVALID_JSON',
  PAYLOAD_TOO_LARGE: 'PAYLOAD_TOO_LARGE',
  UNSUPPORTED_MEDIA_TYPE: 'UNSUPPORTED_MEDIA_TYPE',
  CSRF_MISMATCH: 'CSRF_MISMATCH',

  // Concurrency & State
  CONFLICT_STALE_VERSION: 'CONFLICT_STALE_VERSION',
  CONFLICT_DUPLICATE: 'CONFLICT_DUPLICATE',
  IDEMPOTENCY_CONFLICT: 'IDEMPOTENCY_CONFLICT',

  // Rate Limits & Quotas
  RATE_LIMIT_EXCEEDED: 'RATE_LIMIT_EXCEEDED',
  QUOTA_STORAGE_EXCEEDED: 'QUOTA_STORAGE_EXCEEDED',
  QUOTA_SEAT_LIMIT_REACHED: 'QUOTA_SEAT_LIMIT_REACHED',
  QUOTA_FLIPBOOK_LIMIT_REACHED: 'QUOTA_FLIPBOOK_LIMIT_REACHED',

  // Workspace & Billing Domain Lifecycle
  ORG_BILLING_FROZEN: 'ORG_BILLING_FROZEN',
  MEMBER_SUSPENDED: 'MEMBER_SUSPENDED',
  ACCOUNT_SUSPENDED: 'ACCOUNT_SUSPENDED',
  OAUTH_RECONNECT_REQUIRED: 'OAUTH_RECONNECT_REQUIRED',
  ADMIN_TRANSFER_REQUIRED: 'ADMIN_TRANSFER_REQUIRED',
  ALREADY_A_MEMBER: 'ALREADY_A_MEMBER',
  INVITE_ALREADY_PENDING: 'INVITE_ALREADY_PENDING',
  EMAIL_MISMATCH: 'EMAIL_MISMATCH',
  INVALID_TOKEN: 'INVALID_TOKEN',
  SEAT_LIMIT_BELOW_USAGE: 'SEAT_LIMIT_BELOW_USAGE',
  BILLING_PAST_DUE: 'BILLING_PAST_DUE',

  // Server & Integrations
  INTERNAL_ERROR: 'INTERNAL_ERROR',
  SERVICE_UNAVAILABLE: 'SERVICE_UNAVAILABLE',
  UPSTREAM_TIMEOUT: 'UPSTREAM_TIMEOUT',
  WEBHOOK_SIGNATURE_INVALID: 'WEBHOOK_SIGNATURE_INVALID',

  // Client-only Network/Timeout States
  NETWORK_OFFLINE: 'NETWORK_OFFLINE',
  REQUEST_TIMEOUT: 'REQUEST_TIMEOUT',
  REQUEST_ABORTED: 'REQUEST_ABORTED'
} as const;

export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES] | string;

export interface FieldValidationError {
  field: string;
  code?: string;
  message: string;
}

export interface ApiErrorMeta {
  retryAfterSeconds?: number;
  requiredRole?: string;
  requiredPlan?: string;
  upgradeUrl?: string;
  currentVersion?: number;
  [key: string]: unknown;
}

export interface CanonicalErrorEnvelope {
  status: number;
  code: ErrorCode;
  message: string;
  requestId?: string;
  timestamp?: string;
  retryable?: boolean;
  errors?: FieldValidationError[];
  meta?: ApiErrorMeta;
  /** Legacy compatibility field if returned by older handlers or third parties */
  error?: string;
}

export function isRetryableErrorCode(code: string, status: number): boolean {
  if (
    code === ERROR_CODES.RATE_LIMIT_EXCEEDED ||
    code === ERROR_CODES.SERVICE_UNAVAILABLE ||
    code === ERROR_CODES.UPSTREAM_TIMEOUT ||
    code === ERROR_CODES.CONFLICT_STALE_VERSION ||
    code === ERROR_CODES.REQUEST_TIMEOUT
  ) {
    return true;
  }
  return status === 429 || status === 502 || status === 503 || status === 504;
}
