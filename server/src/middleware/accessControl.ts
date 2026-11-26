import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { evaluateAccess } from '../config/rbac.js';
import { AuthError, ForbiddenError, RateLimitError } from '../errors/AppError.js';
import { verifyClerkJwtHeader } from '../lib/authTokens.js';
import { orgRepository } from '../repositories/orgRepository.js';
import { userRepository } from '../repositories/userRepository.js';
import type { AuthContext, Permission } from '../types/index.js';

declare global {
  namespace Express {
    interface Request {
      authContext?: AuthContext;
      quotaRecorded?: boolean;
    }
  }
}

export async function resolveOptionalAuthContext(req: Request): Promise<AuthContext> {
  if (req.authContext) return req.authContext;

  const claims = await verifyClerkJwtHeader(req.headers.authorization);
  if (!claims) {
    const unauth: AuthContext = {
      authenticated: false,
      userId: null,
      email: null,
      emailVerified: false,
      isSuspended: false,
      user: null,
      org: null
    };
    req.authContext = unauth;
    return unauth;
  }

  const user = await userRepository.hydrateUser({
    id: claims.sub,
    email: claims.email,
    name: claims.name
  });

  if (user.isSuspended) {
    throw new ForbiddenError('Account is suspended.', 'ACCOUNT_SUSPENDED');
  }

  const ctx: AuthContext = {
    authenticated: true,
    userId: user.id,
    email: user.email,
    emailVerified: claims.emailVerified === true,
    role: user.role,
    plan: user.plan,
    isSuspended: user.isSuspended,
    user,
    org: null
  };

  const headerOrg = typeof req.headers['x-org-id'] === 'string' ? req.headers['x-org-id'].trim() : '';
  if (headerOrg) {
    const [org, membership] = await Promise.all([
      orgRepository.findOrganization(headerOrg),
      orgRepository.getMember(headerOrg, user.id)
    ]);
    if (!org || !membership) {
      throw new ForbiddenError('Forbidden: you are not a member of this organization.', 'ORG_MEMBERSHIP_REQUIRED');
    }
    if (membership.status !== 'active') {
      throw new ForbiddenError('Forbidden: your organization membership is suspended.', 'ORG_MEMBER_SUSPENDED');
    }
    ctx.org = {
      orgId: org.id,
      orgName: org.name,
      orgSlug: org.slug,
      role: membership.role,
      status: membership.status,
      billingStatus: org.billingStatus || 'active',
      adminUserId: org.adminUserId
    };
  }

  req.authContext = ctx;
  return ctx;
}

export async function authenticateAndHydrateUser(req: Request): Promise<AuthContext> {
  const ctx = await resolveOptionalAuthContext(req);
  if (!ctx.authenticated || !ctx.user) {
    throw new AuthError('Authentication required. Provide a valid Bearer token.');
  }
  if (ctx.isSuspended) {
    throw new ForbiddenError('Account is suspended.', 'ACCOUNT_SUSPENDED');
  }
  return ctx;
}

export const requireAuthMiddleware: RequestHandler = async (
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    await authenticateAndHydrateUser(req);
    next();
  } catch (err) {
    next(err);
  }
};

export async function attachOrgContextForRequest(req: Request, explicitOrgId?: string): Promise<AuthContext> {
  const auth = await authenticateAndHydrateUser(req);
  const headerOrg = typeof req.headers['x-org-id'] === 'string' ? req.headers['x-org-id'].trim() : '';
  const bodyOrg =
    req.body && typeof req.body === 'object' && typeof (req.body as { orgId?: unknown }).orgId === 'string'
      ? String((req.body as { orgId: string }).orgId).trim()
      : '';
  const queryOrg = typeof req.query.orgId === 'string' ? req.query.orgId.trim() : '';
  const paramOrg = typeof req.params.orgId === 'string' ? req.params.orgId.trim() : '';
  const orgId = explicitOrgId || paramOrg || headerOrg || bodyOrg || queryOrg;

  if (!orgId) {
    auth.org = null;
    return auth;
  }

  const [org, membership] = await Promise.all([
    orgRepository.findOrganization(orgId),
    orgRepository.getMember(orgId, auth.userId!)
  ]);

  if (!org || !membership) {
    throw new ForbiddenError('Forbidden: you are not a member of this organization.', 'ORG_MEMBERSHIP_REQUIRED');
  }
  if (membership.status !== 'active') {
    throw new ForbiddenError('Forbidden: your organization membership is suspended.', 'ORG_MEMBER_SUSPENDED');
  }

  auth.org = {
    orgId: org.id,
    orgName: org.name,
    orgSlug: org.slug,
    role: membership.role,
    status: membership.status,
    billingStatus: org.billingStatus || 'active',
    adminUserId: org.adminUserId
  };
  return auth;
}

export function attachOrgContext(options?: { required?: boolean }): RequestHandler {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const auth = await attachOrgContextForRequest(req);
      if (options?.required && !auth.org) {
        next(new ForbiddenError('Organization context is required.', 'ORG_CONTEXT_REQUIRED'));
        return;
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requirePermission(permission: Permission, options?: { orgScoped?: boolean }): RequestHandler {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const auth = options?.orgScoped ? await attachOrgContextForRequest(req) : await authenticateAndHydrateUser(req);
      const decision = evaluateAccess(auth.user, permission, auth.org);
      if (!decision.allowed) {
        next(new ForbiddenError(decision.reason || 'Forbidden', decision.code || 'FORBIDDEN'));
        return;
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

export const enforceEbookGenerationQuota: RequestHandler = async (
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const auth = await attachOrgContextForRequest(req);
    const decision = evaluateAccess(auth.user, 'ebook:generate', auth.org);
    if (!decision.allowed) {
      next(new ForbiddenError(decision.reason || 'Forbidden', decision.code || 'FORBIDDEN'));
      return;
    }
    const quota = await userRepository.enforceAndRecordEbookGeneration(auth.userId!, auth.org?.orgId);
    if (!quota.allowed) {
      next(
        new ForbiddenError(quota.reason || 'Ebook generation quota exceeded.', quota.code || 'FORBIDDEN', {
          limit: quota.limit,
          used: quota.used,
          remaining: quota.remaining
        })
      );
      return;
    }
    req.quotaRecorded = true;
    next();
  } catch (err) {
    next(err);
  }
};

export const enforceShareAccess: RequestHandler = async (
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const auth = await attachOrgContextForRequest(req);
    const decision = evaluateAccess(auth.user, 'ebook:share', auth.org);
    if (!decision.allowed) {
      next(new ForbiddenError(decision.reason || 'Sharing unavailable.', decision.code || 'FORBIDDEN'));
      return;
    }
    if (!auth.org && auth.user?.plan === 'standard') {
      const used = userRepository.getDailyShareUsageUtc(auth.userId!);
      if (used >= 200) {
        next(new RateLimitError('Daily share limit of 200 reached.', 3600, 'DAILY_SHARE_LIMIT_REACHED'));
        return;
      }
    }
    next();
  } catch (err) {
    next(err);
  }
};

export function extractApiKeyFromHeaders(req: Request): string {
  const authHeader = String(req.headers.authorization || '');
  if (authHeader.startsWith('Bearer ')) return authHeader.slice(7).trim();
  const xApiKey = req.headers['x-api-key'];
  return typeof xApiKey === 'string' ? xApiKey.trim() : '';
}
