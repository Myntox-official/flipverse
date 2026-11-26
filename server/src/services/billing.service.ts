import crypto from 'node:crypto';
import { getServerEnv } from '../config/env.js';
import { getRazorpayClient, verifyRazorpayCheckoutSignature } from '../config/razorpay.js';
import { AppError, ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../errors/AppError.js';
import { logger } from '../lib/logger.js';
import { authAuditRepository } from '../repositories/authAuditRepository.js';
import { billingRepository } from '../repositories/billingRepository.js';
import { userRepository } from '../repositories/userRepository.js';
import type {
  AppRole,
  AuthenticatedUser,
  BillingInterval,
  BillingOverviewResponse,
  BillingStatus,
  PlanTier
} from '../types/index.js';
import { plansService, type DynamicPlanRecord } from './plans.service.js';

interface RazorpaySubscriptionEntity {
  id: string;
  plan_id: string;
  customer_id?: string | null;
  status: string;
  short_url?: string | null;
  current_start?: number | null;
  current_end?: number | null;
  ended_at?: number | null;
  notes?: Record<string, unknown> | Array<unknown> | null;
  payment_method?: string | null;
}

interface RazorpayPaymentEntity {
  id: string;
  invoice_id?: string | null;
  subscription_id?: string | null;
  amount?: number;
  currency?: string;
  method?: string | null;
  status?: string;
  created_at?: number;
  notes?: Record<string, unknown> | Array<unknown> | null;
}

const VALID_SUBSCRIPTION_STATUSES = new Set<Exclude<BillingStatus, 'free'>>([
  'created',
  'authenticated',
  'active',
  'pending',
  'halted',
  'cancelled',
  'completed',
  'expired',
  'paused'
]);

function unixToIso(sec?: number | null): string | null {
  if (!sec || typeof sec !== 'number' || sec <= 0) return null;
  return new Date(sec * 1000).toISOString();
}

function normalizeSubscriptionStatus(status: string): Exclude<BillingStatus, 'free'> {
  const s = (status || '').trim().toLowerCase() as Exclude<BillingStatus, 'free'>;
  if (VALID_SUBSCRIPTION_STATUSES.has(s)) return s;
  return 'created';
}

function extractNoteString(notes: RazorpaySubscriptionEntity['notes'], key: string): string | null {
  if (!notes || Array.isArray(notes) || typeof notes !== 'object') return null;
  const val = (notes as Record<string, unknown>)[key];
  return typeof val === 'string' && val.trim() ? val.trim() : null;
}

async function mirrorClerkPublicMetadata(userId: string, role: AppRole, plan: PlanTier): Promise<void> {
  const clerkSecret = getServerEnv().clerkSecretKey;
  if (!clerkSecret || getServerEnv().nodeEnv === 'test') return;
  try {
    await fetch(`https://api.clerk.com/v1/users/${encodeURIComponent(userId)}/metadata`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${clerkSecret}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        public_metadata: { role, plan }
      }),
      signal: AbortSignal.timeout(5000)
    });
  } catch (err: unknown) {
    logger.warn('billing', 'Failed mirroring Clerk publicMetadata', {
      userId,
      error: err instanceof Error ? err.message : String(err)
    });
  }
}

export const billingService = {
  async getPlansCatalog(): Promise<DynamicPlanRecord[]> {
    return plansService.getAllPlans();
  },

  async getOverview(user: AuthenticatedUser): Promise<BillingOverviewResponse> {
    const [activeSubscription, allSubs, payments, planCfg] = await Promise.all([
      billingRepository.findActiveSubscriptionForUser(user.id),
      billingRepository.listSubscriptionsForUser(user.id),
      billingRepository.listPaymentsForUser(user.id),
      plansService.getPlanBySlug(user.plan)
    ]);

    const latestSub = activeSubscription || allSubs[0] || null;
    const dailySharesUsed = userRepository.getDailyShareUsageUtc(user.id);

    return {
      plan: user.plan,
      role: user.role,
      billingStatus: user.billingStatus || (latestSub?.status ?? 'free'),
      billingCycle: user.billingCycle,
      activeSubscription: latestSub,
      shortUrl: latestSub?.shortUrl ?? null,
      cancelAtCycleEnd: latestSub?.cancelAtCycleEnd ?? false,
      currentEnd: latestSub?.currentEnd ?? null,
      quotas: {
        ebooksGeneratedCount: user.ebooksGeneratedCount,
        maxLifetimeEbooks: planCfg.maxEbooksLifetime,
        dailySharesUsed,
        dailyShareLimit: planCfg.dailyShareLimit,
        storageUsedBytes: user.storageUsedBytes,
        storageLimitBytes: planCfg.storageLimitMb * 1024 * 1024
      },
      payments
    };
  },

  async createSubscription(
    user: AuthenticatedUser,
    input: { plan: PlanTier; interval: BillingInterval }
  ) {
    if (user.isSuspended) {
      throw new ForbiddenError('Suspended accounts cannot start subscriptions.', 'ACCOUNT_SUSPENDED');
    }
    if (input.plan === 'free') {
      throw new ValidationError('Cannot create a Razorpay subscription for the Free plan.', 'INVALID_PLAN_SELECTION');
    }

    const planId = await plansService.resolveRazorpayPlanId(input.plan, input.interval);
    const activeSub = await billingRepository.findActiveSubscriptionForUser(user.id);
    if (activeSub && activeSub.razorpayPlanId === planId && !activeSub.cancelAtCycleEnd) {
      throw new ConflictError('You already hold an active subscription on this plan and interval.', 'ALREADY_SUBSCRIBED');
    }

    const totalCount = input.interval === 'month' ? 120 : 10;
    const client = getRazorpayClient();

    const created = (await client.subscriptions.create({
      plan_id: planId,
      total_count: totalCount,
      customer_notify: 1,
      notes: {
        userId: user.id,
        clerkId: user.id,
        targetPlan: input.plan,
        interval: input.interval
      }
    })) as unknown as RazorpaySubscriptionEntity;

    await billingRepository.upsertInitialSubscription({
      userId: user.id,
      razorpaySubscriptionId: created.id,
      razorpayCustomerId: created.customer_id ?? null,
      razorpayPlanId: planId,
      plan: input.plan,
      billingInterval: input.interval,
      shortUrl: created.short_url ?? null
    });

    return {
      subscriptionId: created.id,
      keyId: getServerEnv().razorpayKeyId,
      shortUrl: created.short_url ?? null,
      plan: input.plan,
      interval: input.interval,
      userEmail: user.email,
      userName: user.name
    };
  },

  async reconcileFromSubscriptionEntity(
    subEntity: RazorpaySubscriptionEntity,
    options: {
      eventId: string | null;
      eventType: string;
      fallbackUserId?: string;
      cancelAtCycleEnd?: boolean;
    }
  ) {
    const existingRecord = await billingRepository.findSubscriptionByRazorpayId(subEntity.id);
    const noteUserId = extractNoteString(subEntity.notes, 'userId') || extractNoteString(subEntity.notes, 'clerkId');
    const userId = existingRecord?.userId || noteUserId || options.fallbackUserId;

    if (!userId) {
      throw new NotFoundError(`Unable to resolve Flipverse user for subscription ${subEntity.id}`);
    }

    const resolvedTier = await plansService.resolveTierFromRazorpayPlanId(subEntity.plan_id);
    const status = normalizeSubscriptionStatus(subEntity.status);
    const result = await billingRepository.syncEntitlement({
      eventId: options.eventId,
      eventType: options.eventType,
      userId,
      razorpayCustomerId: subEntity.customer_id ?? null,
      razorpaySubscriptionId: subEntity.id,
      razorpayPlanId: subEntity.plan_id,
      plan: resolvedTier.plan,
      billingInterval: resolvedTier.interval,
      status,
      shortUrl: subEntity.short_url ?? null,
      cancelAtCycleEnd: options.cancelAtCycleEnd ?? existingRecord?.cancelAtCycleEnd ?? false,
      currentStart: unixToIso(subEntity.current_start),
      currentEnd: unixToIso(subEntity.current_end),
      endedAt: unixToIso(subEntity.ended_at)
    });

    if (!result.duplicate && result.plan && result.role) {
      await mirrorClerkPublicMetadata(userId, result.role, result.plan);
    }

    return result;
  },

  async verifySubscriptionPayment(
    user: AuthenticatedUser,
    input: {
      razorpay_payment_id: string;
      razorpay_subscription_id: string;
      razorpay_signature: string;
    }
  ) {
    const valid = verifyRazorpayCheckoutSignature({
      razorpayPaymentId: input.razorpay_payment_id,
      razorpaySubscriptionId: input.razorpay_subscription_id,
      razorpaySignature: input.razorpay_signature
    });
    if (!valid) {
      throw new ValidationError('Invalid Razorpay payment signature.', 'INVALID_RAZORPAY_SIGNATURE');
    }

    const existingSub = await billingRepository.findSubscriptionByRazorpayId(input.razorpay_subscription_id);
    if (existingSub && existingSub.userId !== user.id) {
      throw new ForbiddenError('Subscription does not belong to the authenticated user.', 'SUBSCRIPTION_OWNERSHIP_MISMATCH');
    }

    const client = getRazorpayClient();
    const liveSub = (await client.subscriptions.fetch(
      input.razorpay_subscription_id
    )) as unknown as RazorpaySubscriptionEntity;

    const noteUserId = extractNoteString(liveSub.notes, 'userId') || extractNoteString(liveSub.notes, 'clerkId');
    if (noteUserId && noteUserId !== user.id) {
      throw new ForbiddenError('Subscription ownership mismatch.', 'SUBSCRIPTION_OWNERSHIP_MISMATCH');
    }

    const synced = await this.reconcileFromSubscriptionEntity(liveSub, {
      eventId: null,
      eventType: 'checkout.verified',
      fallbackUserId: user.id
    });

    await authAuditRepository.record({
      userId: user.id,
      action: 'SUBSCRIPTION_VERIFIED',
      metadata: { subscriptionId: liveSub.id, plan: synced.plan, role: synced.role }
    });

    const refreshedUser = userRepository.findById(user.id) || user;
    return {
      verified: true,
      plan: synced.plan || refreshedUser.plan,
      role: synced.role || refreshedUser.role,
      billingStatus: synced.billingStatus || refreshedUser.billingStatus || 'active',
      subscriptionId: liveSub.id
    };
  },

  async changeSubscriptionPlan(
    user: AuthenticatedUser,
    input: { plan: Exclude<PlanTier, 'free'>; interval: BillingInterval }
  ) {
    const activeSub = await billingRepository.findActiveSubscriptionForUser(user.id);
    if (!activeSub) {
      return {
        mode: 'checkout_required' as const,
        checkout: await this.createSubscription(user, input)
      };
    }

    const targetPlanId = await plansService.resolveRazorpayPlanId(input.plan, input.interval);
    if (activeSub.razorpayPlanId === targetPlanId) {
      throw new ValidationError('You are already subscribed to this plan and billing interval.', 'ALREADY_ON_PLAN');
    }

    const client = getRazorpayClient();
    try {
      const updated = (await client.subscriptions.update(activeSub.razorpaySubscriptionId, {
        plan_id: targetPlanId,
        schedule_change_at: 'now'
      })) as unknown as RazorpaySubscriptionEntity;

      const synced = await this.reconcileFromSubscriptionEntity(updated, {
        eventId: null,
        eventType: 'subscription.plan_changed',
        fallbackUserId: user.id
      });

      return {
        mode: 'updated' as const,
        plan: synced.plan || input.plan,
        role: synced.role || (input.plan === 'enterprise' ? 'admin' : 'editor'),
        subscriptionId: updated.id
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/upi|mandate|cannot be updated/i.test(msg)) {
        const checkout = await this.createSubscription(user, input);
        return {
          mode: 'checkout_required' as const,
          reason: 'UPI AutoPay mandates require a fresh authorization for amount changes.',
          checkout
        };
      }
      throw new AppError(502, `Failed to update Razorpay subscription: ${msg}`, 'RAZORPAY_UPDATE_FAILED');
    }
  },

  async cancelSubscription(user: AuthenticatedUser, cancelAtCycleEnd: boolean = true) {
    const activeSub = await billingRepository.findActiveSubscriptionForUser(user.id);
    if (!activeSub) {
      throw new NotFoundError('No active subscription found to cancel.');
    }

    const client = getRazorpayClient();
    const cancelled = (await client.subscriptions.cancel(
      activeSub.razorpaySubscriptionId,
      cancelAtCycleEnd
    )) as unknown as RazorpaySubscriptionEntity;

    const synced = await this.reconcileFromSubscriptionEntity(cancelled, {
      eventId: null,
      eventType: 'subscription.cancel_requested',
      fallbackUserId: user.id,
      cancelAtCycleEnd
    });

    await authAuditRepository.record({
      userId: user.id,
      action: 'SUBSCRIPTION_CANCEL_SCHEDULED',
      metadata: { subscriptionId: activeSub.razorpaySubscriptionId, cancelAtCycleEnd }
    });

    return {
      cancelled: true,
      cancelAtCycleEnd,
      plan: synced.plan || user.plan,
      role: synced.role || user.role,
      billingStatus: synced.billingStatus || cancelled.status
    };
  },

  async handleWebhookEvent(params: {
    eventId: string;
    eventType: string;
    payload: Record<string, unknown>;
    fetchLiveSubscription?: (subId: string) => Promise<RazorpaySubscriptionEntity>;
  }) {
    const payloadObj = (params.payload.payload || {}) as Record<string, { entity?: Record<string, unknown> }>;
    const subEntity = payloadObj.subscription?.entity as RazorpaySubscriptionEntity | undefined;
    const payEntity = payloadObj.payment?.entity as RazorpayPaymentEntity | undefined;

    if (params.eventType === 'payment.failed' && payEntity) {
      const subId = payEntity.subscription_id || subEntity?.id || null;
      const existingSub = subId ? await billingRepository.findSubscriptionByRazorpayId(subId) : null;
      const userId =
        existingSub?.userId ||
        extractNoteString(payEntity.notes as RazorpaySubscriptionEntity['notes'], 'userId') ||
        extractNoteString(subEntity?.notes, 'userId');
      if (userId) {
        await billingRepository.recordPayment({
          razorpayPaymentId: payEntity.id,
          razorpayInvoiceId: payEntity.invoice_id ?? null,
          razorpaySubscriptionId: subId,
          userId,
          amountPaise: Number(payEntity.amount || 0),
          currency: payEntity.currency || 'INR',
          method: payEntity.method ?? null,
          status: payEntity.status || 'failed',
          paidAt: unixToIso(payEntity.created_at)
        });
      }
      return { handled: true, eventType: params.eventType };
    }

    if (!subEntity?.id) {
      return { handled: false, reason: 'No subscription entity in webhook payload' };
    }

    const fetcher =
      params.fetchLiveSubscription ||
      (async (subId: string) =>
        (await getRazorpayClient().subscriptions.fetch(subId)) as unknown as RazorpaySubscriptionEntity);

    let liveSub = subEntity;
    try {
      liveSub = await fetcher(subEntity.id);
    } catch {
      liveSub = subEntity;
    }

    if (params.eventType === 'subscription.charged' && payEntity) {
      const existingSub = await billingRepository.findSubscriptionByRazorpayId(liveSub.id);
      const userId =
        existingSub?.userId ||
        extractNoteString(liveSub.notes, 'userId') ||
        extractNoteString(liveSub.notes, 'clerkId');
      if (userId) {
        await billingRepository.recordPayment({
          razorpayPaymentId: payEntity.id,
          razorpayInvoiceId: payEntity.invoice_id ?? null,
          razorpaySubscriptionId: liveSub.id,
          userId,
          amountPaise: Number(payEntity.amount || 0),
          currency: payEntity.currency || 'INR',
          method: payEntity.method ?? null,
          status: payEntity.status || 'captured',
          paidAt: unixToIso(payEntity.created_at)
        });
      }
    }

    const synced = await this.reconcileFromSubscriptionEntity(liveSub, {
      eventId: params.eventId,
      eventType: params.eventType
    });

    if (
      !synced.duplicate &&
      ['subscription.authenticated', 'subscription.activated'].includes(params.eventType) &&
      synced.userId
    ) {
      const otherActive = (await billingRepository.listSubscriptionsForUser(synced.userId)).filter(
        (s) => s.razorpaySubscriptionId !== liveSub.id && ['authenticated', 'active', 'pending'].includes(s.status)
      );
      for (const oldSub of otherActive) {
        try {
          await getRazorpayClient().subscriptions.cancel(oldSub.razorpaySubscriptionId, false);
        } catch {
          logger.warn('billing', 'Failed cancelling superseded subscription', {
            subId: oldSub.razorpaySubscriptionId
          });
        }
      }
    }

    return { handled: true, ...synced };
  },

  computeWebhookEventId(rawBody: string | Buffer, headerEventId?: string): string {
    if (headerEventId && headerEventId.trim()) return headerEventId.trim();
    return crypto.createHash('sha256').update(rawBody).digest('hex');
  },

  async cancelActiveSubscriptionsForDeletedUser(userId: string): Promise<void> {
    const subs = await billingRepository.listSubscriptionsForUser(userId);
    const active = subs.filter((s) => ['created', 'authenticated', 'active', 'pending'].includes(s.status));
    if (active.length === 0) return;
    const client = getRazorpayClient();
    for (const sub of active) {
      try {
        await client.subscriptions.cancel(sub.razorpaySubscriptionId, false);
      } catch (err: unknown) {
        logger.warn('billing', 'Failed cancelling subscription during user deletion', {
          userId,
          subscriptionId: sub.razorpaySubscriptionId,
          error: err instanceof Error ? err.message : String(err)
        });
      }
    }
  }
};
