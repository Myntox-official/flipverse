import type { MiddlewareHandler } from 'hono';
import { logStructured } from '../../platform/logger/logger';
import type { AppEnv } from '../context';

export const accessLoggerMiddleware: MiddlewareHandler<AppEnv> = async (c, next) => {
  const start = performance.now();
  await next();
  const latencyMs = Math.round((performance.now() - start) * 10) / 10;
  const status = c.res.status;
  const identity = c.get('identity');
  const stages = c.get('stages');
  const errorSummary = c.get('errorSummary');
  const isSlow = latencyMs >= 300 && status !== 499;

  const attrs: Record<string, unknown> = {
    request_id: c.get('requestId') ?? '',
    method: c.req.method,
    path: new URL(c.req.url).pathname,
    status,
    latency_ms: latencyMs,
    ...(identity?.clerkUserId ? { user_id: identity.clerkUserId } : {}),
    ...(status >= 400 && errorSummary ? { err: errorSummary } : {}),
    ...(isSlow ? { slow: true } : {}),
    ...(stages ? stages.toAttrs() : {})
  };

  if (status >= 500) {
    logStructured('error', 'http_request', attrs);
  } else if (status === 401 || status === 404 || status === 499) {
    logStructured('debug', 'http_request', attrs);
  } else if (isSlow || status >= 400) {
    logStructured('warn', 'http_request', attrs);
  } else {
    logStructured('info', 'http_request', attrs);
  }
};
