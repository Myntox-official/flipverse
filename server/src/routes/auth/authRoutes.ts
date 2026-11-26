import crypto from 'node:crypto';
import express, { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { getServerEnv } from '../../config/env.js';
import { AuthError, ForbiddenError, ValidationError } from '../../errors/AppError.js';
import {
  attachOrgContextForRequest,
  authenticateAndHydrateUser,
  resolveOptionalAuthContext
} from '../../middleware/accessControl.js';
import { asyncHandler } from '../../middleware/asyncHandler.js';
import { authService } from '../../services/auth/authService.js';

function verifySvixSignature(rawPayload: string, svixId: string, svixTimestamp: string, svixSignature: string, secret: string): boolean {
  const cleanSecret = secret.startsWith('whsec_') ? secret.slice(6) : secret;
  const secretBytes = Buffer.from(cleanSecret, 'base64');
  const signedContent = `${svixId}.${svixTimestamp}.${rawPayload}`;
  const expected = crypto.createHmac('sha256', secretBytes).update(signedContent).digest('base64');
  const signatures = svixSignature.split(' ').map((part) => part.split(',')[1] || part);
  return signatures.some((sig) => {
    try {
      const a = Buffer.from(sig);
      const b = Buffer.from(expected);
      return a.length === b.length && crypto.timingSafeEqual(a, b);
    } catch {
      return false;
    }
  });
}

export function createClerkWebhookRouter(): Router {
  const router = Router();

  router.post(
    '/api/webhooks/clerk',
    express.raw({ type: 'application/json', limit: '2mb' }),
    asyncHandler((req, res) => {
      const webhookSecret = (process.env.CLERK_WEBHOOK_SIGNING_SECRET || process.env.CLERK_WEBHOOK_SECRET || '').trim();
      const svixId = String(req.headers['svix-id'] || '');
      const svixTimestamp = String(req.headers['svix-timestamp'] || '');
      const svixSignature = String(req.headers['svix-signature'] || '');
      const rawBody = Buffer.isBuffer(req.body)
        ? req.body.toString('utf8')
        : typeof req.body === 'string'
          ? req.body
          : JSON.stringify(req.body || {});

      if (webhookSecret) {
        if (!svixId || !svixTimestamp || !svixSignature) {
          throw new AuthError('Missing Svix webhook signature headers');
        }
        if (!verifySvixSignature(rawBody, svixId, svixTimestamp, svixSignature, webhookSecret)) {
          throw new AuthError('Invalid Clerk webhook signature');
        }
      }

      const payload = (rawBody ? JSON.parse(rawBody) : {}) as {
        type?: string;
        data?: Record<string, unknown>;
      };
      if (!payload.type || !payload.data) {
        throw new ValidationError('Invalid Clerk webhook payload');
      }
      const result = authService.handleClerkWebhook(payload.type, payload.data);
      res.json(result);
    })
  );

  return router;
}

const authReadLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false
});

export function createAuthRouter(): Router {
  const router = Router();

  router.get(
    '/api/auth/me/access',
    authReadLimiter,
    asyncHandler(async (req, res) => {
      const auth = await attachOrgContextForRequest(req);
      const snapshot = await authService.getAccessSnapshot(auth, auth.org);
      res.json(snapshot);
    })
  );

  router.all(
    '/api/auth/me',
    authReadLimiter,
    asyncHandler(async (req, res) => {
      const auth = await resolveOptionalAuthContext(req);
      if (!auth.authenticated || !auth.user) {
        res.json({ authenticated: false, user: null });
        return;
      }
      const result = await authService.hydrateAuthProfile(auth);
      res.json(result);
    })
  );

  router.post(
    '/api/subscription/upgrade',
    asyncHandler(async (req, res) => {
      if (getServerEnv().nodeEnv !== 'test') {
        throw new ForbiddenError(
          'Direct subscription upgrades are disabled. Complete checkout via /api/billing/subscribe.',
          'BILLING_VERIFICATION_REQUIRED'
        );
      }
      const auth = await authenticateAndHydrateUser(req);
      const result = authService.upgradeSubscription(
        auth,
        String(req.body?.tier || ''),
        req.body?.billingCycle,
        req.body?.role
      );
      res.json(result);
    })
  );

  return router;
}
