import type { MiddlewareHandler } from 'hono';
import { ErrorCodes } from '../../apperr/codes';
import { AppError, unauthorized } from '../../apperr/error';
import { ClerkJwtVerifier, extractBearerOrSessionToken } from '../../platform/clerk/verifier';
import type { AppEnv } from '../context';
import { writeError } from '../httpx/respond';

export function optionalClerkAuth(verifier: ClerkJwtVerifier): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const token = extractBearerOrSessionToken(c.req.raw.headers);
    if (token) {
      const identity = await verifier.verifyToken(token);
      if (identity) {
        c.set('identity', identity);
      }
    }
    await next();
  };
}

export function requireClerkAuth(verifier: ClerkJwtVerifier): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    if (c.get('identity')?.clerkUserId) {
      c.header('Cache-Control', 'no-store');
      await next();
      return;
    }
    const token = extractBearerOrSessionToken(c.req.raw.headers);
    if (!token) {
      return writeError(c, unauthorized());
    }
    const result = await verifier.verifyTokenDetailed(token);
    if (result.ok && result.identity) {
      c.set('identity', result.identity);
      c.header('Cache-Control', 'no-store');
      await next();
      return;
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
