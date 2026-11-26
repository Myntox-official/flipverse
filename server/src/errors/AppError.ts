export class AppError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly extra?: Record<string, unknown>;

  constructor(status: number, message: string, code?: string, extra?: Record<string, unknown>) {
    super(message);
    this.name = new.target.name;
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

export class AuthError extends AppError {
  constructor(message = 'Authentication required', code = 'UNAUTHORIZED', extra?: Record<string, unknown>) {
    super(401, message, code, extra);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = 'Forbidden', code = 'FORBIDDEN', extra?: Record<string, unknown>) {
    super(403, message, code, extra);
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Resource not found', code = 'NOT_FOUND', extra?: Record<string, unknown>) {
    super(404, message, code, extra);
  }
}

export class ValidationError extends AppError {
  constructor(message = 'Invalid input', code = 'INVALID_INPUT', extra?: Record<string, unknown>) {
    super(400, message, code, extra);
  }
}

export class ConflictError extends AppError {
  constructor(message = 'Conflict', code = 'CONFLICT', extra?: Record<string, unknown>) {
    super(409, message, code, extra);
  }
}

export class GoneError extends AppError {
  constructor(message = 'Resource expired or revoked', code = 'GONE', extra?: Record<string, unknown>) {
    super(410, message, code, extra);
  }
}

export class RateLimitError extends AppError {
  constructor(message = 'Too many requests', retryAfterSeconds = 60, code = 'RATE_LIMITED') {
    super(429, message, code, { retryAfterSeconds });
  }
}

export class OrgServiceError extends AppError {
  constructor(status: number, message: string, code?: string) {
    super(status, message, code);
  }
}
