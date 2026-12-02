import {
  ERROR_CODES,
  isRetryableErrorCode,
  type ApiErrorMeta,
  type CanonicalErrorEnvelope,
  type ErrorCode,
  type FieldValidationError
} from './errorCodes';

export interface AppErrorOptions {
  status: number;
  code: ErrorCode;
  message: string;
  requestId?: string;
  timestamp?: string;
  retryable?: boolean;
  errors?: FieldValidationError[];
  meta?: ApiErrorMeta;
  endpoint?: string;
  cause?: unknown;
}

export class AppError extends Error {
  public readonly status: number;
  public readonly code: ErrorCode;
  public readonly requestId?: string;
  public readonly timestamp: string;
  public readonly retryable: boolean;
  public readonly errors: FieldValidationError[];
  public readonly meta: ApiErrorMeta;
  public readonly endpoint: string;

  constructor(opts: AppErrorOptions) {
    super(opts.message);
    this.name = 'AppError';
    this.status = opts.status;
    this.code = opts.code;
    this.requestId = opts.requestId;
    this.timestamp = opts.timestamp || new Date().toISOString();
    this.retryable =
      typeof opts.retryable === 'boolean'
        ? opts.retryable
        : isRetryableErrorCode(opts.code, opts.status);
    this.errors = opts.errors || [];
    this.meta = opts.meta || {};
    this.endpoint = opts.endpoint || '';
  }
}

export function defaultCodeForStatus(status: number): ErrorCode {
  switch (status) {
    case 401:
      return ERROR_CODES.AUTH_REQUIRED;
    case 403:
      return ERROR_CODES.FORBIDDEN_ROLE;
    case 404:
      return ERROR_CODES.RESOURCE_NOT_FOUND;
    case 409:
      return ERROR_CODES.CONFLICT_DUPLICATE;
    case 413:
      return ERROR_CODES.PAYLOAD_TOO_LARGE;
    case 415:
      return ERROR_CODES.UNSUPPORTED_MEDIA_TYPE;
    case 422:
      return ERROR_CODES.VALIDATION_ERROR;
    case 429:
      return ERROR_CODES.RATE_LIMIT_EXCEEDED;
    case 503:
      return ERROR_CODES.SERVICE_UNAVAILABLE;
    case 504:
      return ERROR_CODES.UPSTREAM_TIMEOUT;
    default:
      return status >= 500 ? ERROR_CODES.INTERNAL_ERROR : ERROR_CODES.VALIDATION_ERROR;
  }
}

export function defaultMessageForStatus(status: number, endpoint?: string): string {
  switch (status) {
    case 401:
      return 'Your session expired or requires sign-in. Please authenticate to continue.';
    case 403:
      return 'You do not have permission to perform this action.';
    case 404:
      return 'The requested resource could not be found.';
    case 409:
      return 'This record was modified elsewhere. Review your changes before saving again.';
    case 413:
      return 'The uploaded file or payload exceeds the allowed size limit.';
    case 422:
      return 'Please review the highlighted fields and try again.';
    case 429:
      return 'Too many requests. Please wait a moment before trying again.';
    case 503:
      return 'Flipverse is briefly unavailable while performing maintenance or reconnecting.';
    case 504:
      return 'The request took too long to complete. Please try again.';
    default:
      return status >= 500
        ? `An unexpected server error occurred${endpoint ? ` while contacting ${endpoint}` : ''}.`
        : `Request failed with status ${status}.`;
  }
}

export async function normalizeResponseError(res: Response, endpoint = res.url || 'API'): Promise<AppError> {
  let body: Partial<CanonicalErrorEnvelope> | null = null;
  try {
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      body = (await res.json()) as Partial<CanonicalErrorEnvelope>;
    }
  } catch {
    body = null;
  }

  const headerRequestId = res.headers.get('x-request-id') || undefined;
  const retryAfterRaw = res.headers.get('retry-after');
  const retryAfterSeconds = retryAfterRaw ? Number.parseInt(retryAfterRaw, 10) : undefined;

  const code = body?.code || defaultCodeForStatus(res.status);
  const message =
    (typeof body?.message === 'string' && body.message.trim()) ||
    (typeof body?.error === 'string' && body.error.trim()) ||
    defaultMessageForStatus(res.status, endpoint);

  const meta: ApiErrorMeta = { ...(body?.meta || {}) };
  if (
    typeof retryAfterSeconds === 'number' &&
    Number.isFinite(retryAfterSeconds) &&
    retryAfterSeconds > 0 &&
    typeof meta.retryAfterSeconds !== 'number'
  ) {
    meta.retryAfterSeconds = retryAfterSeconds;
  }

  return new AppError({
    status: body?.status || res.status,
    code,
    message,
    requestId: body?.requestId || headerRequestId,
    timestamp: body?.timestamp,
    retryable: body?.retryable,
    errors: Array.isArray(body?.errors) ? body.errors : undefined,
    meta,
    endpoint
  });
}

export function normalizeUnknownError(err: unknown, fallback = 'An unexpected error occurred.'): AppError {
  if (err instanceof AppError) {
    return err;
  }
  if (err instanceof DOMException && err.name === 'AbortError') {
    return new AppError({
      status: 0,
      code: ERROR_CODES.REQUEST_ABORTED,
      message: 'The request timed out or was cancelled.',
      retryable: true,
      cause: err
    });
  }
  if (err instanceof TypeError && /fetch|network/i.test(err.message)) {
    return new AppError({
      status: 0,
      code: ERROR_CODES.NETWORK_OFFLINE,
      message: 'Unable to reach the server. Check your internet connection and try again.',
      retryable: true,
      cause: err
    });
  }
  if (err instanceof Error) {
    const raw = err as unknown as Record<string, unknown>;
    const status = typeof raw.status === 'number' ? raw.status : 500;
    const code = typeof raw.code === 'string' ? raw.code : defaultCodeForStatus(status);
    return new AppError({
      status,
      code,
      message: err.message || fallback,
      requestId: typeof raw.requestId === 'string' ? raw.requestId : undefined,
      cause: err
    });
  }
  return new AppError({
    status: 500,
    code: ERROR_CODES.INTERNAL_ERROR,
    message: typeof err === 'string' && err.trim() ? err : fallback
  });
}
