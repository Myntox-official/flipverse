import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { ValidationError } from '../errors/AppError.js';
import { authenticateAndHydrateUser } from '../middleware/accessControl.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { billingService } from '../services/billing.service.js';

const subscribeSchema = z
  .object({
    plan: z.enum(['standard', 'enterprise']),
    interval: z.enum(['month', 'year']).default('month')
  })
  .strict();

const verifySchema = z
  .object({
    razorpay_payment_id: z.string().min(1),
    razorpay_subscription_id: z.string().min(1),
    razorpay_signature: z.string().min(1)
  })
  .strict();

const cancelSchema = z
  .object({
    cancelAtCycleEnd: z.boolean().optional().default(true)
  })
  .strict();

const billingMutationLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many billing requests. Please wait a moment.', code: 'RATE_LIMITED' }
});

function parseBody<T>(schema: z.ZodType<T>, raw: unknown): T {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message || 'Invalid request payload');
  }
  return parsed.data;
}

export function createBillingRouter(): Router {
  const router = Router();

  const handleGetPlans = asyncHandler(async (_req, res) => {
    const plans = await billingService.getPlansCatalog();
    res.setHeader('Cache-Control', 'public, max-age=60');
    res.json({ plans });
  });

  router.get('/api/billing/plans', handleGetPlans);

  router.get(
    '/api/billing/overview',
    asyncHandler(async (req, res) => {
      const auth = await authenticateAndHydrateUser(req);
      const overview = await billingService.getOverview(auth.user!);
      res.json(overview);
    })
  );

  router.post(
    '/api/billing/subscribe',
    billingMutationLimiter,
    asyncHandler(async (req, res) => {
      const auth = await authenticateAndHydrateUser(req);
      const input = parseBody(subscribeSchema, req.body);
      const result = await billingService.createSubscription(auth.user!, input);
      res.status(201).json(result);
    })
  );

  router.post(
    '/api/billing/verify',
    billingMutationLimiter,
    asyncHandler(async (req, res) => {
      const auth = await authenticateAndHydrateUser(req);
      const input = parseBody(verifySchema, req.body);
      const result = await billingService.verifySubscriptionPayment(auth.user!, input);
      res.json(result);
    })
  );

  router.post(
    '/api/billing/change-plan',
    billingMutationLimiter,
    asyncHandler(async (req, res) => {
      const auth = await authenticateAndHydrateUser(req);
      const input = parseBody(subscribeSchema, req.body);
      const result = await billingService.changeSubscriptionPlan(auth.user!, input);
      res.json(result);
    })
  );

  router.post(
    '/api/billing/cancel',
    billingMutationLimiter,
    asyncHandler(async (req, res) => {
      const auth = await authenticateAndHydrateUser(req);
      const input = parseBody(cancelSchema, req.body || {});
      const result = await billingService.cancelSubscription(auth.user!, input.cancelAtCycleEnd);
      res.json(result);
    })
  );

  return router;
}
