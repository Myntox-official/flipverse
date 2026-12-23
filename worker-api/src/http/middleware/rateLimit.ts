import type { MiddlewareHandler } from 'hono';
import { rateLimited } from '../../apperr/error';
import type { RateLimiterBinding } from '../../config/env';
import { getClientIp } from '../../util/crypto';
import type { AppEnv } from '../context';
import { writeError } from '../httpx/respond';

function resolveClientKey(c: Parameters<MiddlewareHandler<AppEnv>>[0]): string {
  const identity = c.get('identity');
  if (identity?.clerkUserId) return `u:${identity.clerkUserId}`;
  return `ip:${getClientIp(c.req.raw.headers, c.get('config').env === 'production')}`;
}

export function createRateLimitMiddleware(
  kind: 'std' | 'sensitive',
  fallbackLimit: number,
  windowSeconds: number
): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const binding: RateLimiterBinding | undefined =
      kind === 'std' ? c.env.RATE_LIMITER_STD : c.env.RATE_LIMITER_SENSITIVE;
    if (binding) {
      const key = `${kind}:${resolveClientKey(c)}`;
      const res = await binding.limit({ key });
      c.header('X-RateLimit-Limit', String(fallbackLimit));
      if (!res.success) {
        return writeError(c, rateLimited(windowSeconds, 'Too many requests. Please slow down.'));
      }
    }
    await next();
  };
}

export async function checkKvLockout(
  kv: KVNamespace | undefined,
  key: string,
  maxAttempts = 5
): Promise<{ locked: boolean; attempts: number }> {
  if (!kv) return { locked: false, attempts: 0 };
  const raw = await kv.get(key);
  const attempts = raw ? Number.parseInt(raw, 10) : 0;
  const safeAttempts = Number.isFinite(attempts) ? attempts : 0;
  return { locked: safeAttempts >= maxAttempts, attempts: safeAttempts };
}

export async function recordKvLockoutFailure(
  kv: KVNamespace | undefined,
  key: string,
  windowSeconds = 900
): Promise<number> {
  if (!kv) return 0;
  const raw = await kv.get(key);
  const current = raw ? Number.parseInt(raw, 10) : 0;
  const next = (Number.isFinite(current) ? current : 0) + 1;
  await kv.put(key, String(next), { expirationTtl: windowSeconds });
  return next;
}

export async function clearKvLockout(kv: KVNamespace | undefined, key: string): Promise<void> {
  if (!kv) return;
  await kv.delete(key);
}
