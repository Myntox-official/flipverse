import { ValidationError } from '../errors/AppError.js';
import type { BillingInterval, PlanLimits, PlanTier } from '../types/index.js';
import { getServerEnv } from './env.js';
import { PLAN_QUOTAS } from './rbac.js';

export const PLANS: Record<PlanTier, PlanLimits> = {
  free: {
    tier: 'free',
    name: PLAN_QUOTAS.free.name,
    priceMonthly: PLAN_QUOTAS.free.priceMonthly,
    priceAnnual: PLAN_QUOTAS.free.priceAnnual,
    flipbookLimit: PLAN_QUOTAS.free.maxLifetimeEbooks ?? 3,
    dailyShareLimit: PLAN_QUOTAS.free.dailyShareLimit,
    storageLimitMB: PLAN_QUOTAS.free.storageLimitMB,
    removeWatermark: false,
    customLogo: false,
    passwordProtection: false,
    analytics: false,
    leadCapture: false,
    customDomain: false
  },
  standard: {
    tier: 'standard',
    name: PLAN_QUOTAS.standard.name,
    priceMonthly: PLAN_QUOTAS.standard.priceMonthly,
    priceAnnual: PLAN_QUOTAS.standard.priceAnnual,
    flipbookLimit: -1,
    dailyShareLimit: PLAN_QUOTAS.standard.dailyShareLimit,
    storageLimitMB: PLAN_QUOTAS.standard.storageLimitMB,
    removeWatermark: true,
    customLogo: true,
    passwordProtection: true,
    analytics: true,
    leadCapture: false,
    customDomain: false
  },
  enterprise: {
    tier: 'enterprise',
    name: PLAN_QUOTAS.enterprise.name,
    priceMonthly: PLAN_QUOTAS.enterprise.priceMonthly,
    priceAnnual: PLAN_QUOTAS.enterprise.priceAnnual,
    flipbookLimit: -1,
    dailyShareLimit: PLAN_QUOTAS.enterprise.dailyShareLimit,
    storageLimitMB: PLAN_QUOTAS.enterprise.storageLimitMB,
    removeWatermark: true,
    customLogo: true,
    passwordProtection: true,
    analytics: true,
    leadCapture: true,
    customDomain: true
  }
};

export interface BillingPlanCatalogItem {
  plan: PlanTier;
  name: string;
  priceMonthly: number;
  priceAnnual: number;
  priceInrMonthly: number;
  priceInrAnnual: number;
  maxEbooksTotal: number | null;
  canShareLinks: boolean;
  dailyShareLimit: number | null;
  storageGb: number;
  allowedRoles: string[];
  popular?: boolean;
}

export function getBillingPlansCatalog(): BillingPlanCatalogItem[] {
  return [
    {
      plan: 'free',
      name: 'Free',
      priceMonthly: 0,
      priceAnnual: 0,
      priceInrMonthly: 0,
      priceInrAnnual: 0,
      maxEbooksTotal: 3,
      canShareLinks: false,
      dailyShareLimit: 0,
      storageGb: 1,
      allowedRoles: ['viewer']
    },
    {
      plan: 'standard',
      name: 'Standard',
      priceMonthly: PLAN_QUOTAS.standard.priceMonthly,
      priceAnnual: PLAN_QUOTAS.standard.priceAnnual,
      priceInrMonthly: 999,
      priceInrAnnual: 9590,
      maxEbooksTotal: null,
      canShareLinks: true,
      dailyShareLimit: 200,
      storageGb: 10,
      allowedRoles: ['viewer', 'editor'],
      popular: true
    },
    {
      plan: 'enterprise',
      name: 'Enterprise',
      priceMonthly: PLAN_QUOTAS.enterprise.priceMonthly,
      priceAnnual: PLAN_QUOTAS.enterprise.priceAnnual,
      priceInrMonthly: 3999,
      priceInrAnnual: 38390,
      maxEbooksTotal: null,
      canShareLinks: true,
      dailyShareLimit: null,
      storageGb: 100,
      allowedRoles: ['viewer', 'editor', 'admin']
    }
  ];
}

export function resolveRazorpayPlanId(plan: PlanTier, interval: BillingInterval): string {
  if (plan === 'free') {
    throw new ValidationError('Free plan does not have a Razorpay subscription ID', 'INVALID_PLAN_SELECTION');
  }
  const env = getServerEnv();
  const map: Record<'standard' | 'enterprise', Record<BillingInterval, string>> = {
    standard: {
      month: env.razorpayPlanStandardMonthly,
      year: env.razorpayPlanStandardAnnual
    },
    enterprise: {
      month: env.razorpayPlanEnterpriseMonthly,
      year: env.razorpayPlanEnterpriseAnnual
    }
  };
  const resolved = map[plan][interval];
  if (!resolved) {
    throw new ValidationError(
      `Razorpay plan ID is not configured for ${plan} (${interval})`,
      'INVALID_PLAN_SELECTION'
    );
  }
  return resolved;
}

export function resolveTierFromRazorpayPlanId(
  razorpayPlanId: string
): { plan: Exclude<PlanTier, 'free'>; interval: BillingInterval } {
  const env = getServerEnv();
  const trimmed = (razorpayPlanId || '').trim();
  if (!trimmed) {
    throw new ValidationError('Missing Razorpay plan ID', 'INVALID_PLAN_SELECTION');
  }
  if (env.razorpayPlanStandardMonthly && trimmed === env.razorpayPlanStandardMonthly) {
    return { plan: 'standard', interval: 'month' };
  }
  if (env.razorpayPlanStandardAnnual && trimmed === env.razorpayPlanStandardAnnual) {
    return { plan: 'standard', interval: 'year' };
  }
  if (env.razorpayPlanEnterpriseMonthly && trimmed === env.razorpayPlanEnterpriseMonthly) {
    return { plan: 'enterprise', interval: 'month' };
  }
  if (env.razorpayPlanEnterpriseAnnual && trimmed === env.razorpayPlanEnterpriseAnnual) {
    return { plan: 'enterprise', interval: 'year' };
  }
  throw new ValidationError(`Unknown Razorpay plan ID: ${trimmed}`, 'INVALID_PLAN_SELECTION');
}
