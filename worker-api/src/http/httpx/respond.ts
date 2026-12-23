import type { Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { asAppError, type FieldError } from '../../apperr/error';
import { formatRequestErrorSummary, logStructured } from '../../platform/logger/logger';
import type { AppEnv } from '../context';

export interface ErrorEnvelope {
  status: number;
  code: string;
  message: string;
  requestId?: string;
  timestamp: string;
  retryable: boolean;
  errors?: FieldError[];
  meta?: Record<string, unknown>;
}

export function writeJson(c: Context<AppEnv>, status: number, payload: unknown): Response {
  return c.json(payload, status as ContentfulStatusCode);
}

export function writeNoContent(c: Context<AppEnv>): Response {
  return c.body(null, 204);
}

export function writeError(c: Context<AppEnv>, err: unknown): Response {
  const appErr = asAppError(err);
  const requestId = c.get('requestId') ?? '';
  const summaryMsg =
    appErr.status >= 500 && appErr.cause instanceof Error ? appErr.cause.message : appErr.message;
  c.set('errorSummary', formatRequestErrorSummary(appErr.code, summaryMsg));

  if (appErr.status >= 500) {
    const causeMsg =
      appErr.cause instanceof Error
        ? appErr.cause.message
        : appErr.cause !== undefined
          ? String(appErr.cause)
          : '<none>';
    logStructured('error', 'request failed', {
      request_id: requestId,
      method: c.req.method,
      path: new URL(c.req.url).pathname,
      code: appErr.code,
      status: appErr.status,
      cause: causeMsg
    });
  }

  if (requestId) {
    c.header('X-Request-ID', requestId);
  }

  const meta: Record<string, unknown> = { ...(appErr.meta ?? {}) };
  if (appErr.retryAfter && appErr.retryAfter > 0) {
    c.header('Retry-After', String(appErr.retryAfter));
    if (meta.retryAfterSeconds === undefined) {
      meta.retryAfterSeconds = appErr.retryAfter;
    }
  }

  const body: ErrorEnvelope = {
    status: appErr.status,
    code: appErr.code,
    message: appErr.message,
    ...(requestId ? { requestId } : {}),
    timestamp: new Date().toISOString(),
    retryable: appErr.isRetryable(),
    ...(appErr.details && appErr.details.length > 0 ? { errors: appErr.details } : {}),
    ...(Object.keys(meta).length > 0 ? { meta } : {})
  };

  return c.json(body, appErr.status as ContentfulStatusCode);
}
