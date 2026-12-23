import { ErrorCodes, type ErrorCode, isRetryableCode } from './codes';

export interface FieldError {
  field: string;
  code?: string;
  message: string;
}

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly details?: FieldError[];
  meta?: Record<string, unknown>;
  readonly retryAfter?: number;
  readonly retryableOverride?: boolean;
  override readonly cause?: unknown;

  constructor(options: {
    status: number;
    code: ErrorCode;
    message: string;
    details?: FieldError[];
    meta?: Record<string, unknown>;
    cause?: unknown;
    retryAfter?: number;
    retryable?: boolean;
  }) {
    super(options.message);
    this.name = 'AppError';
    this.status = options.status;
    this.code = options.code;
    this.details = options.details;
    this.meta = options.meta;
    this.cause = options.cause;
    this.retryAfter = options.retryAfter;
    this.retryableOverride = options.retryable;
  }

  withMeta(key: string, value: unknown): this {
    if (!this.meta) this.meta = {};
    this.meta[key] = value;
    return this;
  }

  isRetryable(): boolean {
    if (this.retryableOverride !== undefined) return this.retryableOverride;
    return isRetryableCode(this.code, this.status);
  }
}

export function validationError(message: string, fields: FieldError[] = []): AppError {
  const normalized = fields.map((f) => ({
    ...f,
    code: f.code || 'INVALID_VALUE'
  }));
  return new AppError({
    status: 422,
    code: ErrorCodes.Validation,
    message,
    details: normalized.length > 0 ? normalized : undefined
  });
}

export function badRequest(message: string): AppError {
  return new AppError({ status: 400, code: ErrorCodes.Validation, message });
}

export function invalidJson(message = 'Malformed JSON request payload.'): AppError {
  return new AppError({ status: 400, code: ErrorCodes.InvalidJSON, message });
}

export function payloadTooLarge(message = 'Request body exceeds maximum allowed size.'): AppError {
  return new AppError({ status: 413, code: ErrorCodes.PayloadTooLarge, message });
}

export function unauthorized(message = 'Authentication required. Provide a valid Bearer token.'): AppError {
  return new AppError({ status: 401, code: ErrorCodes.Unauthorized, message });
}

export function forbidden(code: ErrorCode = ErrorCodes.Forbidden, message = 'Forbidden.'): AppError {
  return new AppError({ status: 403, code, message });
}

export function notFound(message = 'Resource not found.'): AppError {
  return new AppError({ status: 404, code: ErrorCodes.NotFound, message });
}

export function conflict(code: ErrorCode = ErrorCodes.Conflict, message = 'Conflict.'): AppError {
  return new AppError({ status: 409, code, message });
}

export function staleVersion(
  message = 'This item was updated elsewhere. Review changes and retry.',
  currentVersion = 0
): AppError {
  return new AppError({
    status: 409,
    code: ErrorCodes.StaleVersion,
    message
  }).withMeta('currentVersion', currentVersion);
}

export function rateLimited(retryAfterSeconds: number, message = 'Too many requests. Please slow down.'): AppError {
  const safeRetry = Math.max(1, Math.floor(retryAfterSeconds));
  return new AppError({
    status: 429,
    code: ErrorCodes.RateLimited,
    message,
    retryAfter: safeRetry
  }).withMeta('retryAfterSeconds', safeRetry);
}

export function webhookSignatureInvalid(message = 'Invalid webhook signature.'): AppError {
  return new AppError({ status: 401, code: ErrorCodes.WebhookSignatureInvalid, message });
}

export function serviceUnavailable(message = 'Service temporarily unavailable.', cause?: unknown): AppError {
  return new AppError({ status: 503, code: ErrorCodes.ServiceUnavailable, message, cause });
}

export function internalError(message = 'An unexpected internal error occurred.', cause?: unknown): AppError {
  return new AppError({ status: 500, code: ErrorCodes.Internal, message, cause });
}

export function asAppError(err: unknown): AppError {
  if (err instanceof AppError) return err;
  return internalError('An unexpected internal error occurred.', err);
}
