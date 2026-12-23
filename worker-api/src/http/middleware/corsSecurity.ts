import type { MiddlewareHandler } from 'hono';
import type { AppConfig } from '../../config/env';
import type { AppEnv } from '../context';

export function buildAllowedOrigins(cfg: AppConfig): Set<string> {
  const allowed = new Set<string>();
  if (cfg.env !== 'production') {
    allowed.add('http://localhost:5173');
    allowed.add('http://127.0.0.1:5173');
  }
  if (cfg.appOrigin) {
    allowed.add(cfg.appOrigin.replace(/\/+$/, ''));
  }
  for (const origin of cfg.corsAllowedOrigins) {
    const trimmed = origin.trim().replace(/\/+$/, '');
    if (trimmed) allowed.add(trimmed);
  }
  return allowed;
}

export const corsSecurityMiddleware: MiddlewareHandler<AppEnv> = async (c, next) => {
  const cfg = c.get('config');
  const allowed = buildAllowedOrigins(cfg);
  const path = new URL(c.req.url).pathname;

  c.header('X-Content-Type-Options', 'nosniff');
  c.header('X-Frame-Options', 'SAMEORIGIN');
  c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  c.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (cfg.env === 'production') {
    c.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  if (
    c.req.header('authorization') ||
    path.startsWith('/api/auth') ||
    path.startsWith('/api/v1/auth') ||
    path.startsWith('/api/workspaces') ||
    path.startsWith('/api/orgs') ||
    path.startsWith('/api/billing') ||
    path.startsWith('/api/developer') ||
    path.startsWith('/api/privacy')
  ) {
    c.header('Cache-Control', 'private, no-store, max-age=0');
    c.header('Pragma', 'no-cache');
  }

  c.header('Vary', 'Origin');
  const rawOrigin = (c.req.header('origin') ?? '').trim().replace(/\/+$/, '');
  const origin = rawOrigin && rawOrigin !== 'null' && rawOrigin !== '*' ? rawOrigin : '';
  if (origin && allowed.has(origin)) {
    c.header('Access-Control-Allow-Origin', origin);
    c.header('Access-Control-Allow-Credentials', 'true');
    c.header(
      'Access-Control-Allow-Headers',
      'Authorization, Content-Type, X-Org-Id, X-Workspace-Id, X-API-Key, X-Request-ID, If-Match, Idempotency-Key'
    );
    c.header(
      'Access-Control-Expose-Headers',
      'ETag, X-Request-ID, Retry-After, X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset'
    );
    c.header('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  }

  if (c.req.method === 'OPTIONS') {
    c.header('Access-Control-Max-Age', '86400');
    return c.body(null, 204);
  }

  await next();
};
