import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getServerEnv } from '../config/env.js';
import { DATA_DIR, isSupabaseConfigured, pgRpc, pgSelect, pgUpsert } from '../db/client.js';
import { logger } from '../lib/logger.js';
import type {
  AppRole,
  BillingInterval,
  BillingPaymentRecord,
  BillingStatus,
  PlanTier,
  SubscriptionRecord
} from '../types/index.js';
import { orgRepository } from './orgRepository.js';
import { saveRbacData } from './rbacJsonStore.js';
import { userRepository } from './userRepository.js';

const BILLING_STORE_FILE = path.join(DATA_DIR, 'billing-store.json');

interface BillingLocalStore {
  subscriptions: SubscriptionRecord[];
  payments: BillingPaymentRecord[];
  processedEventIds: string[];
}

interface PgSubscriptionRow {
  id: string;
  razorpay_subscription_id: string;
  razorpay_customer_id?: string | null;
  user_id: string;
  razorpay_plan_id: string;
  plan: PlanTier;
  billing_interval: BillingInterval;
  status: Exclude<BillingStatus, 'free'>;
  short_url?: string | null;
  cancel_at_cycle_end: boolean;
  current_start?: string | null;
  current_end?: string | null;
  ended_at?: string | null;
  created_at: string;
  updated_at: string;
}

interface PgBillingPaymentRow {
  id: string;
  razorpay_payment_id: string;
  razorpay_invoice_id?: string | null;
  razorpay_subscription_id?: string | null;
  user_id: string;
  amount_paise: number;
  currency: string;
  method?: string | null;
  status: string;
  invoice_url?: string | null;
  paid_at?: string | null;
  created_at: string;
}

interface SyncEntitlementParams {
  eventId: string | null;
  eventType: string;
  userId: string;
  razorpayCustomerId?: string | null;
  razorpaySubscriptionId: string;
  razorpayPlanId: string;
  plan: PlanTier;
  billingInterval: BillingInterval;
  status: Exclude<BillingStatus, 'free'>;
  shortUrl?: string | null;
  cancelAtCycleEnd?: boolean;
  currentStart?: string | null;
  currentEnd?: string | null;
  endedAt?: string | null;
}

export interface SyncEntitlementResult {
  duplicate: boolean;
  userId?: string;
  plan?: PlanTier;
  role?: AppRole;
  billingStatus?: BillingStatus;
}

const localStore: BillingLocalStore = {
  subscriptions: [],
  payments: [],
  processedEventIds: []
};

function loadLocalStore(): void {
  try {
    if (!fs.existsSync(BILLING_STORE_FILE)) return;
    const parsed = JSON.parse(fs.readFileSync(BILLING_STORE_FILE, 'utf8')) as Partial<BillingLocalStore>;
    if (Array.isArray(parsed.subscriptions)) localStore.subscriptions = parsed.subscriptions;
    if (Array.isArray(parsed.payments)) localStore.payments = parsed.payments;
    if (Array.isArray(parsed.processedEventIds)) localStore.processedEventIds = parsed.processedEventIds;
  } catch (err: unknown) {
    logger.warn('billingRepository', 'Failed loading billing-store.json', {
      error: err instanceof Error ? err.message : String(err)
    });
  }
}

function saveLocalStore(): void {
  if (getServerEnv().nodeEnv === 'test') return;
  try {
    fs.mkdirSync(path.dirname(BILLING_STORE_FILE), { recursive: true });
    fs.writeFileSync(BILLING_STORE_FILE, JSON.stringify(localStore, null, 2), 'utf8');
  } catch (err: unknown) {
    logger.warn('billingRepository', 'Failed saving billing-store.json', {
      error: err instanceof Error ? err.message : String(err)
    });
  }
}

loadLocalStore();

function mapPgSubscription(row: PgSubscriptionRow): SubscriptionRecord {
  return {
    id: row.id,
    razorpaySubscriptionId: row.razorpay_subscription_id,
    razorpayCustomerId: row.razorpay_customer_id ?? null,
    userId: row.user_id,
    razorpayPlanId: row.razorpay_plan_id,
    plan: row.plan,
    billingInterval: row.billing_interval,
    status: row.status,
    shortUrl: row.short_url ?? null,
    cancelAtCycleEnd: Boolean(row.cancel_at_cycle_end),
    currentStart: row.current_start ?? null,
    currentEnd: row.current_end ?? null,
    endedAt: row.ended_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function mapPgPayment(row: PgBillingPaymentRow): BillingPaymentRecord {
  return {
    id: row.id,
    razorpayPaymentId: row.razorpay_payment_id,
    razorpayInvoiceId: row.razorpay_invoice_id ?? null,
    razorpaySubscriptionId: row.razorpay_subscription_id ?? null,
    userId: row.user_id,
    amountPaise: Number(row.amount_paise),
    currency: row.currency || 'INR',
    method: row.method ?? null,
    status: row.status,
    invoiceUrl: row.invoice_url ?? null,
    paidAt: row.paid_at ?? null,
    createdAt: row.created_at
  };
}

function rankSubscription(sub: SubscriptionRecord): number {
  const planScore = sub.plan === 'enterprise' ? 3 : sub.plan === 'standard' ? 2 : 1;
  return planScore;
}

export const billingRepository = {
  resetForTest(): void {
    localStore.subscriptions = [];
    localStore.payments = [];
    localStore.processedEventIds = [];
  },

  async findSubscriptionByRazorpayId(razorpaySubscriptionId: string): Promise<SubscriptionRecord | null> {
    if (isSupabaseConfigured()) {
      const rows = await pgSelect<PgSubscriptionRow>(
        'subscriptions',
        `select=*&razorpay_subscription_id=eq.${encodeURIComponent(razorpaySubscriptionId)}&limit=1`
      );
      if (rows?.[0]) return mapPgSubscription(rows[0]);
    }
    return localStore.subscriptions.find((s) => s.razorpaySubscriptionId === razorpaySubscriptionId) || null;
  },

  async listSubscriptionsForUser(userId: string): Promise<SubscriptionRecord[]> {
    if (isSupabaseConfigured()) {
      const rows = await pgSelect<PgSubscriptionRow>(
        'subscriptions',
        `select=*&user_id=eq.${encodeURIComponent(userId)}&order=updated_at.desc`
      );
      if (rows) return rows.map(mapPgSubscription);
    }
    return localStore.subscriptions
      .filter((s) => s.userId === userId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  },

  async findActiveSubscriptionForUser(userId: string): Promise<SubscriptionRecord | null> {
    const subs = await this.listSubscriptionsForUser(userId);
    const active = subs.filter((s) => ['authenticated', 'active', 'pending'].includes(s.status));
    if (active.length === 0) return null;
    active.sort((a, b) => rankSubscription(b) - rankSubscription(a) || b.updatedAt.localeCompare(a.updatedAt));
    return active[0];
  },

  async upsertInitialSubscription(params: {
    userId: string;
    razorpaySubscriptionId: string;
    razorpayCustomerId?: string | null;
    razorpayPlanId: string;
    plan: PlanTier;
    billingInterval: BillingInterval;
    shortUrl?: string | null;
  }): Promise<SubscriptionRecord> {
    const now = new Date().toISOString();
    const existing = localStore.subscriptions.find(
      (s) => s.razorpaySubscriptionId === params.razorpaySubscriptionId
    );
    const record: SubscriptionRecord = existing
      ? {
          ...existing,
          razorpayCustomerId: params.razorpayCustomerId ?? existing.razorpayCustomerId,
          razorpayPlanId: params.razorpayPlanId,
          plan: params.plan,
          billingInterval: params.billingInterval,
          shortUrl: params.shortUrl ?? existing.shortUrl,
          updatedAt: now
        }
      : {
          id: crypto.randomUUID(),
          razorpaySubscriptionId: params.razorpaySubscriptionId,
          razorpayCustomerId: params.razorpayCustomerId ?? null,
          userId: params.userId,
          razorpayPlanId: params.razorpayPlanId,
          plan: params.plan,
          billingInterval: params.billingInterval,
          status: 'created',
          shortUrl: params.shortUrl ?? null,
          cancelAtCycleEnd: false,
          currentStart: null,
          currentEnd: null,
          endedAt: null,
          createdAt: now,
          updatedAt: now
        };

    if (!existing) {
      localStore.subscriptions.push(record);
    } else {
      Object.assign(existing, record);
    }
    saveLocalStore();

    if (isSupabaseConfigured()) {
      const rows = await pgUpsert<PgSubscriptionRow>(
        'subscriptions',
        {
          razorpay_subscription_id: record.razorpaySubscriptionId,
          razorpay_customer_id: record.razorpayCustomerId,
          user_id: record.userId,
          razorpay_plan_id: record.razorpayPlanId,
          plan: record.plan,
          billing_interval: record.billingInterval,
          status: 'created',
          short_url: record.shortUrl,
          cancel_at_cycle_end: false,
          updated_at: now
        },
        'razorpay_subscription_id'
      );
      if (rows?.[0]) return mapPgSubscription(rows[0]);
    }

    return record;
  },

  async syncEntitlement(params: SyncEntitlementParams): Promise<SyncEntitlementResult> {
    if (isSupabaseConfigured()) {
      const rpcResult = await pgRpc<SyncEntitlementResult>('sync_razorpay_subscription_entitlement', {
        p_event_id: params.eventId,
        p_event_type: params.eventType,
        p_user_id: params.userId,
        p_razorpay_customer_id: params.razorpayCustomerId || null,
        p_razorpay_subscription_id: params.razorpaySubscriptionId,
        p_razorpay_plan_id: params.razorpayPlanId,
        p_plan: params.plan,
        p_billing_interval: params.billingInterval,
        p_status: params.status,
        p_short_url: params.shortUrl || null,
        p_cancel_at_cycle_end: Boolean(params.cancelAtCycleEnd),
        p_current_start: params.currentStart || null,
        p_current_end: params.currentEnd || null,
        p_ended_at: params.endedAt || null
      });
      if (rpcResult) {
        if (rpcResult.duplicate) return rpcResult;
        const user = userRepository.findById(params.userId);
        if (user && rpcResult.plan && rpcResult.role) {
          user.plan = rpcResult.plan;
          user.role = rpcResult.role;
          user.billingStatus = rpcResult.billingStatus || params.status;
          if (params.razorpayCustomerId) user.razorpayCustomerId = params.razorpayCustomerId;
          user.billingCycle = params.billingInterval === 'month' ? 'monthly' : 'annual';
          user.updatedAt = new Date().toISOString();
          saveRbacData();
        }
        await orgRepository.setOrganizationsBillingStatusForAdmin(
          params.userId,
          rpcResult.plan === 'enterprise' ? 'active' : 'frozen'
        );
        return rpcResult;
      }
    }

    if (params.eventId) {
      if (localStore.processedEventIds.includes(params.eventId)) {
        return { duplicate: true };
      }
      localStore.processedEventIds.push(params.eventId);
      if (localStore.processedEventIds.length > 5000) {
        localStore.processedEventIds.splice(0, localStore.processedEventIds.length - 5000);
      }
    }

    const now = new Date().toISOString();
    const existingSub = localStore.subscriptions.find(
      (s) => s.razorpaySubscriptionId === params.razorpaySubscriptionId
    );
    if (existingSub) {
      existingSub.razorpayCustomerId = params.razorpayCustomerId ?? existingSub.razorpayCustomerId;
      existingSub.razorpayPlanId = params.razorpayPlanId;
      existingSub.plan = params.plan;
      existingSub.billingInterval = params.billingInterval;
      existingSub.status = params.status;
      existingSub.shortUrl = params.shortUrl ?? existingSub.shortUrl;
      existingSub.cancelAtCycleEnd = Boolean(params.cancelAtCycleEnd);
      existingSub.currentStart = params.currentStart ?? existingSub.currentStart;
      existingSub.currentEnd = params.currentEnd ?? existingSub.currentEnd;
      existingSub.endedAt = params.endedAt ?? existingSub.endedAt;
      existingSub.updatedAt = now;
    } else {
      localStore.subscriptions.push({
        id: crypto.randomUUID(),
        razorpaySubscriptionId: params.razorpaySubscriptionId,
        razorpayCustomerId: params.razorpayCustomerId ?? null,
        userId: params.userId,
        razorpayPlanId: params.razorpayPlanId,
        plan: params.plan,
        billingInterval: params.billingInterval,
        status: params.status,
        shortUrl: params.shortUrl ?? null,
        cancelAtCycleEnd: Boolean(params.cancelAtCycleEnd),
        currentStart: params.currentStart ?? null,
        currentEnd: params.currentEnd ?? null,
        endedAt: params.endedAt ?? null,
        createdAt: now,
        updatedAt: now
      });
    }

    const activeSubs = localStore.subscriptions
      .filter((s) => s.userId === params.userId && ['authenticated', 'active', 'pending'].includes(s.status))
      .sort((a, b) => rankSubscription(b) - rankSubscription(a) || b.updatedAt.localeCompare(a.updatedAt));

    const best = activeSubs[0] || null;
    let nextPlan: PlanTier = 'free';
    let nextRole: AppRole = 'viewer';
    let nextBillingStatus: BillingStatus = ['halted', 'cancelled', 'completed', 'expired', 'paused'].includes(
      params.status
    )
      ? params.status
      : 'free';

    if (best) {
      nextPlan = best.plan;
      nextBillingStatus = best.status;
      nextRole = best.plan === 'enterprise' ? 'admin' : best.plan === 'standard' ? 'editor' : 'viewer';
    }

    const user = userRepository.findById(params.userId);
    if (user) {
      user.plan = nextPlan;
      user.role = nextRole;
      user.billingStatus = nextBillingStatus;
      if (best) {
        user.billingCycle = best.billingInterval === 'month' ? 'monthly' : 'annual';
      }
      if (params.razorpayCustomerId) {
        user.razorpayCustomerId = params.razorpayCustomerId;
      }
      user.updatedAt = now;
      userRepository.appendAuditLog({
        actorId: params.userId,
        actorRole: nextRole,
        action: `billing.${params.eventType}`,
        targetType: 'subscription',
        targetId: params.razorpaySubscriptionId,
        metadata: { plan: nextPlan, role: nextRole, billingStatus: nextBillingStatus }
      });
      saveRbacData();
    }

    await orgRepository.setOrganizationsBillingStatusForAdmin(
      params.userId,
      nextPlan === 'enterprise' ? 'active' : 'frozen'
    );
    saveLocalStore();

    return {
      duplicate: false,
      userId: params.userId,
      plan: nextPlan,
      role: nextRole,
      billingStatus: nextBillingStatus
    };
  },

  async recordPayment(params: {
    razorpayPaymentId: string;
    razorpayInvoiceId?: string | null;
    razorpaySubscriptionId?: string | null;
    userId: string;
    amountPaise: number;
    currency?: string;
    method?: string | null;
    status: string;
    invoiceUrl?: string | null;
    paidAt?: string | null;
  }): Promise<BillingPaymentRecord> {
    const now = new Date().toISOString();
    const existing = localStore.payments.find((p) => p.razorpayPaymentId === params.razorpayPaymentId);
    const record: BillingPaymentRecord = existing
      ? {
          ...existing,
          razorpayInvoiceId: params.razorpayInvoiceId ?? existing.razorpayInvoiceId,
          razorpaySubscriptionId: params.razorpaySubscriptionId ?? existing.razorpaySubscriptionId,
          amountPaise: params.amountPaise,
          currency: params.currency || existing.currency,
          method: params.method ?? existing.method,
          status: params.status,
          invoiceUrl: params.invoiceUrl ?? existing.invoiceUrl,
          paidAt: params.paidAt ?? existing.paidAt
        }
      : {
          id: crypto.randomUUID(),
          razorpayPaymentId: params.razorpayPaymentId,
          razorpayInvoiceId: params.razorpayInvoiceId ?? null,
          razorpaySubscriptionId: params.razorpaySubscriptionId ?? null,
          userId: params.userId,
          amountPaise: params.amountPaise,
          currency: params.currency || 'INR',
          method: params.method ?? null,
          status: params.status,
          invoiceUrl: params.invoiceUrl ?? null,
          paidAt: params.paidAt ?? now,
          createdAt: now
        };

    if (!existing) {
      localStore.payments.unshift(record);
    } else {
      Object.assign(existing, record);
    }
    saveLocalStore();

    if (isSupabaseConfigured()) {
      const rows = await pgUpsert<PgBillingPaymentRow>(
        'billing_payments',
        {
          razorpay_payment_id: record.razorpayPaymentId,
          razorpay_invoice_id: record.razorpayInvoiceId,
          razorpay_subscription_id: record.razorpaySubscriptionId,
          user_id: record.userId,
          amount_paise: record.amountPaise,
          currency: record.currency,
          method: record.method,
          status: record.status,
          invoice_url: record.invoiceUrl,
          paid_at: record.paidAt
        },
        'razorpay_payment_id'
      );
      if (rows?.[0]) return mapPgPayment(rows[0]);
    }

    return record;
  },

  async listPaymentsForUser(userId: string): Promise<BillingPaymentRecord[]> {
    if (isSupabaseConfigured()) {
      const rows = await pgSelect<PgBillingPaymentRow>(
        'billing_payments',
        `select=*&user_id=eq.${encodeURIComponent(userId)}&order=created_at.desc&limit=50`
      );
      if (rows) return rows.map(mapPgPayment);
    }
    return localStore.payments
      .filter((p) => p.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 50);
  }
};
