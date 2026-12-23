import type { MiddlewareHandler } from 'hono';
import { ErrorCodes } from '../../apperr/codes';
import { AppError, unauthorized } from '../../apperr/error';
import type { AppConfig } from '../../config/env';
import { ClerkJwtVerifier, extractBearerOrSessionToken } from '../../platform/clerk/verifier';
import type { AppEnv } from '../context';
import { writeError } from '../httpx/respond';
import { buildAllowedOrigins } from './corsSecurity';

const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function isCookieOnlyAuth(headers: Headers): boolean {
  const auth = headers.get('authorization') ?? '';
  if (auth.startsWith('Bearer ')) return false;
  const cookieHeader = headers.get('cookie') ?? '';
  return cookieHeader.includes('__session=');
}

export function isCookieCsrfAllowed(headers: Headers, method: string, cfg: AppConfig): boolean {
  if (!STATE_CHANGING_METHODS.has(method.toUpperCase())) return true;
  if (!isCookieOnlyAuth(headers)) return true;
  const secFetchSite = (headers.get('sec-fetch-site') ?? '').trim().toLowerCase();
  if (secFetchSite === 'cross-site') return false;
  const origin = (headers.get('origin') ?? '').trim().replace(/\/+$/, '');
  if (!origin || origin === 'null') return false;
  const allowed = buildAllowedOrigins(cfg);
  return allowed.has(origin);
}

async function isIdentityRevoked(
  kv: KVNamespace | undefined,
  sessionId: string,
  userId: string
): Promise<boolean> {
  if (!kv) return false;
  try {
    const checks: Array<Promise<string | null>> = [];
    if (sessionId) checks.push(kv.get(`revoked_sid:${sessionId}`));
    if (userId) checks.push(kv.get(`revoked_uid:${userId}`));
    if (checks.length === 0) return false;
    const results = await Promise.all(checks);
    return results.some((v) => v !== null);
  } catch {
    return false;
  }
}

export function optionalClerkAuth(verifier: ClerkJwtVerifier): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const token = extractBearerOrSessionToken(c.req.raw.headers);
    if (token) {
      const result = await verifier.verifyTokenDetailed(token);
      if (result.ok && result.identity) {
        const revoked = await isIdentityRevoked(
          c.env.CACHE_KV,
          result.identity.sessionId,
          result.identity.clerkUserId
        );
        if (revoked) {
          c.set('authResult', { ok: false, reason: 'revoked' });
        } else {
          c.set('authResult', result);
          c.set('identity', result.identity);
        }
      } else {
        c.set('authResult', result);
      }
    }
    await next();
  };
}

export function requireClerkAuth(verifier: ClerkJwtVerifier): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    if (c.get('identity')?.clerkUserId) {
      if (!isCookieCsrfAllowed(c.req.raw.headers, c.req.method, c.get('config'))) {
        return writeError(
          c,
          new AppError({
            status: 403,
            code: ErrorCodes.CSRFMismatch,
            message: 'Cross-site cookie mutation rejected.'
          })
        );
      }
      c.header('Cache-Control', 'no-store');
      await next();
      return;
    }
    const token = extractBearerOrSessionToken(c.req.raw.headers);
    if (!token) {
      return writeError(c, unauthorized());
    }
    if (!isCookieCsrfAllowed(c.req.raw.headers, c.req.method, c.get('config'))) {
      return writeError(
        c,
        new AppError({
          status: 403,
          code: ErrorCodes.CSRFMismatch,
          message: 'Cross-site cookie mutation rejected.'
        })
      );
    }
    const result = c.get('authResult') ?? (await verifier.verifyTokenDetailed(token));
    if (result.ok && result.identity) {
      const revoked = await isIdentityRevoked(
        c.env.CACHE_KV,
        result.identity.sessionId,
        result.identity.clerkUserId
      );
      if (revoked) {
        return writeError(
          c,
          new AppError({
            status: 401,
            code: ErrorCodes.AuthSessionRevoked,
            message: 'Your session has been revoked. Please sign in again.'
          })
        );
      }
      c.set('identity', result.identity);
      c.header('Cache-Control', 'no-store');
      await next();
      return;
    }
    if (result.reason === 'revoked') {
      return writeError(
        c,
        new AppError({
          status: 401,
          code: ErrorCodes.AuthSessionRevoked,
          message: 'Your session has been revoked. Please sign in again.'
        })
      );
    }
    if (result.reason === 'expired') {
      return writeError(
        c,
        new AppError({
          status: 401,
          code: ErrorCodes.AuthTokenExpired,
          message: 'Your session expired. Please refresh or sign in again.'
        })
      );
    }
    return writeError(
      c,
      new AppError({
        status: 401,
        code: ErrorCodes.AuthInvalidSignature,
        message: 'Invalid authentication credentials.'
      })
    );
  };
}
