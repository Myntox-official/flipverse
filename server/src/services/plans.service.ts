import { getServerEnv } from '../config/env.js';
import { isSupabaseConfigured, pgSelect, pgUpsert } from '../db/client.js';
import { ValidationError } from '../errors/AppError.js';
import { logger } from '../lib/logger.js';
import type { AppRole, BillingInterval, PlanTier } from '../types/index.js';

export interface DynamicPlanFeature {
  key: string;
  label: string;
  included: boolean;
}

export interface DynamicPlanRecord {
  slug: PlanTier;
  name: string;
  tagline: string;
  badgeText: string | null;
  isPopular: boolean;
  isActive: boolean;
  sortOrder: number;
  currency: string;
  monthlyPricePaise: number;
  annualPricePaise: number;
  annualDiscountPct: number;
  razorpayMonthlyPlanId: string | null;
  razorpayAnnualPlanId: string | null;
  defaultPaidRole: AppRole;
  allowedRoles: AppRole[];
  maxEbooksLifetime: number | null;
  canShareLinks: boolean;
  dailyShareLimit: number | null;
  storageLimitMb: number;
  canCreateOrgs: boolean;
  removeWatermark: boolean;
  customBranding: boolean;
  passwordProtect: boolean;
  readerTelemetry: boolean;
  features: DynamicPlanFeature[];
}

interface PgPlanRow {
  slug: PlanTier;
  name: string;
  tagline: string;
  badge_text?: string | null;
  is_popular: boolean;
  is_active: boolean;
  sort_order: number;
  currency: string;
  monthly_price_paise: number;
  annual_price_paise: number;
  annual_discount_pct: number;
  razorpay_monthly_plan_id?: string | null;
  razorpay_annual_plan_id?: string | null;
  default_paid_role: AppRole;
  allowed_roles: AppRole[];
  max_ebooks_lifetime?: number | null;
  can_share_links: boolean;
  daily_share_limit?: number | null;
  storage_limit_mb: number;
  can_create_orgs: boolean;
  remove_watermark: boolean;
  custom_branding: boolean;
  password_protect: boolean;
  reader_telemetry: boolean;
  features?: DynamicPlanFeature[];
}

const CACHE_TTL_MS = 60_000;
let cachedPlans: DynamicPlanRecord[] | null = null;
let cacheTimestamp = 0;

function fallbackCatalog(): DynamicPlanRecord[] {
  const env = getServerEnv();
  return [
    {
      slug: 'free',
      name: 'Free',
      tagline: 'Try 3D interactive ebook generation with up to 3 lifetime ebooks.',
      badgeText: null,
      isPopular: false,
      isActive: true,
      sortOrder: 1,
      currency: env.razorpayCurrency || 'INR',
      monthlyPricePaise: 0,
      annualPricePaise: 0,
      annualDiscountPct: 0,
      razorpayMonthlyPlanId: null,
      razorpayAnnualPlanId: null,
      defaultPaidRole: 'viewer',
      allowedRoles: ['viewer'],
      maxEbooksLifetime: 3,
      canShareLinks: false,
      dailyShareLimit: 0,
      storageLimitMb: 1024,
      canCreateOrgs: false,
      removeWatermark: false,
      customBranding: false,
      passwordProtect: false,
      readerTelemetry: false,
      features: [
        { key: 'ebooks', label: '3 Lifetime Ebooks', included: true },
        { key: 'sharing', label: 'No Link or QR Sharing', included: false },
        { key: 'role', label: 'Viewer Role (Generate & View Only)', included: true },
        { key: 'storage', label: '1 GB Cloud Storage', included: true },
        { key: 'watermark', label: 'Includes Flipverse Badge', included: true }
      ]
    },
    {
      slug: 'standard',
      name: 'Standard',
      tagline: 'Unlimited ebooks, Viewer or Editor workflows, and 200 share actions per day.',
      badgeText: 'MOST POPULAR',
      isPopular: true,
      isActive: true,
      sortOrder: 2,
      currency: env.razorpayCurrency || 'INR',
      monthlyPricePaise: 99900,
      annualPricePaise: 959000,
      annualDiscountPct: 20,
      razorpayMonthlyPlanId: env.razorpayPlanStandardMonthly || null,
      razorpayAnnualPlanId: env.razorpayPlanStandardAnnual || null,
      defaultPaidRole: 'editor',
      allowedRoles: ['viewer', 'editor'],
      maxEbooksLifetime: null,
      canShareLinks: true,
      dailyShareLimit: 200,
      storageLimitMb: 10240,
      canCreateOrgs: false,
      removeWatermark: true,
      customBranding: true,
      passwordProtect: true,
      readerTelemetry: true,
      features: [
        { key: 'ebooks', label: 'Unlimited Ebooks', included: true },
        { key: 'sharing', label: '200 Share Actions / UTC Day', included: true },
        { key: 'role', label: 'Viewer & Editor Roles (Full Editor Studio)', included: true },
        { key: 'storage', label: '10 GB Cloud Storage', included: true },
        { key: 'watermark', label: 'Remove Flipverse Watermark', included: true },
        { key: 'branding', label: 'Custom Brand Logo & URL', included: true },
        { key: 'passcode', label: 'Passcode Privacy Protection', included: true },
        { key: 'telemetry', label: 'Full Reader Telemetry & Analytics', included: true }
      ]
    },
    {
      slug: 'enterprise',
      name: 'Enterprise',
      tagline: 'Unlimited ebooks and shares with single-admin organization governance.',
      badgeText: null,
      isPopular: false,
      isActive: true,
      sortOrder: 3,
      currency: env.razorpayCurrency || 'INR',
      monthlyPricePaise: 399900,
      annualPricePaise: 3839000,
      annualDiscountPct: 20,
      razorpayMonthlyPlanId: env.razorpayPlanEnterpriseMonthly || null,
      razorpayAnnualPlanId: env.razorpayPlanEnterpriseAnnual || null,
      defaultPaidRole: 'admin',
      allowedRoles: ['viewer', 'editor', 'admin'],
      maxEbooksLifetime: null,
      canShareLinks: true,
      dailyShareLimit: null,
      storageLimitMb: 102400,
      canCreateOrgs: true,
      removeWatermark: true,
      customBranding: true,
      passwordProtect: true,
      readerTelemetry: true,
      features: [
        { key: 'ebooks', label: 'Unlimited Ebooks', included: true },
        { key: 'sharing', label: 'Unlimited Share Actions', included: true },
        { key: 'storage', label: '100 GB Cloud Storage', included: true },
        { key: 'watermark', label: 'Remove Flipverse Watermark', included: true },
        { key: 'branding', label: 'Custom Brand Logo & URL', included: true },
        { key: 'passcode', label: 'Passcode Privacy Protection', included: true },
        { key: 'telemetry', label: 'Full Reader Telemetry & Analytics', included: true },
        { key: 'orgs', label: 'Single-Admin Organization Management (Editor & Viewer Control)', included: true }
      ]
    }
  ];
}

function mapPgPlan(row: PgPlanRow): DynamicPlanRecord {
  const env = getServerEnv();
  const monthlyFallback =
    row.slug === 'standard'
      ? env.razorpayPlanStandardMonthly
      : row.slug === 'enterprise'
        ? env.razorpayPlanEnterpriseMonthly
        : '';
  const annualFallback =
    row.slug === 'standard'
      ? env.razorpayPlanStandardAnnual
      : row.slug === 'enterprise'
        ? env.razorpayPlanEnterpriseAnnual
        : '';

  return {
    slug: row.slug,
    name: row.name,
    tagline: row.tagline,
    badgeText: row.badge_text ?? null,
    isPopular: Boolean(row.is_popular),
    isActive: Boolean(row.is_active),
    sortOrder: Number(row.sort_order ?? 0),
    currency: row.currency || 'INR',
    monthlyPricePaise: Number(row.monthly_price_paise ?? 0),
    annualPricePaise: Number(row.annual_price_paise ?? 0),
    annualDiscountPct: Number(row.annual_discount_pct ?? 0),
    razorpayMonthlyPlanId: row.razorpay_monthly_plan_id || monthlyFallback || null,
    razorpayAnnualPlanId: row.razorpay_annual_plan_id || annualFallback || null,
    defaultPaidRole: row.default_paid_role,
    allowedRoles: Array.isArray(row.allowed_roles) ? row.allowed_roles : ['viewer'],
    maxEbooksLifetime: row.max_ebooks_lifetime === undefined ? null : row.max_ebooks_lifetime,
    canShareLinks: Boolean(row.can_share_links),
    dailyShareLimit: row.daily_share_limit === undefined ? null : row.daily_share_limit,
    storageLimitMb: Number(row.storage_limit_mb ?? 1024),
    canCreateOrgs: Boolean(row.can_create_orgs),
    removeWatermark: Boolean(row.remove_watermark),
    customBranding: Boolean(row.custom_branding),
    passwordProtect: Boolean(row.password_protect),
    readerTelemetry: Boolean(row.reader_telemetry),
    features: Array.isArray(row.features) ? row.features : []
  };
}

export const plansService = {
  invalidateCache(): void {
    cachedPlans = null;
    cacheTimestamp = 0;
  },

  async getAllPlans(): Promise<DynamicPlanRecord[]> {
    const now = Date.now();
    if (cachedPlans && now - cacheTimestamp < CACHE_TTL_MS && getServerEnv().nodeEnv !== 'test') {
      return cachedPlans;
    }

    if (isSupabaseConfigured()) {
      const rows = await pgSelect<PgPlanRow>('plans', 'select=*&is_active=eq.true&order=sort_order.asc');
      if (rows && rows.length > 0) {
        cachedPlans = rows.map(mapPgPlan);
        cacheTimestamp = now;
        return cachedPlans;
      }
    }

    const fallback = fallbackCatalog();
    cachedPlans = fallback;
    cacheTimestamp = now;
    return fallback;
  },

  async getPlanBySlug(slug: PlanTier): Promise<DynamicPlanRecord> {
    const plans = await this.getAllPlans();
    const found = plans.find((p) => p.slug === slug);
    if (!found) {
      throw new ValidationError(`Plan '${slug}' is not active or does not exist.`, 'INVALID_PLAN_SELECTION');
    }
    return found;
  },

  async resolveRazorpayPlanId(slug: PlanTier, interval: BillingInterval): Promise<string> {
    if (slug === 'free') {
      throw new ValidationError('Free plan does not have a Razorpay subscription ID', 'INVALID_PLAN_SELECTION');
    }
    const plan = await this.getPlanBySlug(slug);
    const id = interval === 'month' ? plan.razorpayMonthlyPlanId : plan.razorpayAnnualPlanId;
    if (!id) {
      throw new ValidationError(`Razorpay plan ID not configured for ${slug} (${interval})`, 'INVALID_PLAN_SELECTION');
    }
    return id;
  },

  async resolveTierFromRazorpayPlanId(
    razorpayPlanId: string
  ): Promise<{ plan: Exclude<PlanTier, 'free'>; interval: BillingInterval }> {
    const trimmed = (razorpayPlanId || '').trim();
    if (!trimmed) {
      throw new ValidationError('Missing Razorpay plan ID', 'INVALID_PLAN_SELECTION');
    }
    const plans = await this.getAllPlans();
    for (const p of plans) {
      if (p.slug === 'free') continue;
      if (p.razorpayMonthlyPlanId && p.razorpayMonthlyPlanId === trimmed) {
        return { plan: p.slug, interval: 'month' };
      }
      if (p.razorpayAnnualPlanId && p.razorpayAnnualPlanId === trimmed) {
        return { plan: p.slug, interval: 'year' };
      }
    }
    throw new ValidationError(`Unknown Razorpay plan ID: ${trimmed}`, 'INVALID_PLAN_SELECTION');
  },

  async bootstrapSyncPlanIds(): Promise<void> {
    if (!isSupabaseConfigured()) return;
    const env = getServerEnv();
    const updates: Array<Record<string, unknown>> = [];
    if (env.razorpayPlanStandardMonthly || env.razorpayPlanStandardAnnual) {
      updates.push({
        slug: 'standard',
        ...(env.razorpayPlanStandardMonthly ? { razorpay_monthly_plan_id: env.razorpayPlanStandardMonthly } : {}),
        ...(env.razorpayPlanStandardAnnual ? { razorpay_annual_plan_id: env.razorpayPlanStandardAnnual } : {}),
        updated_at: new Date().toISOString()
      });
    }
    if (env.razorpayPlanEnterpriseMonthly || env.razorpayPlanEnterpriseAnnual) {
      updates.push({
        slug: 'enterprise',
        ...(env.razorpayPlanEnterpriseMonthly ? { razorpay_monthly_plan_id: env.razorpayPlanEnterpriseMonthly } : {}),
        ...(env.razorpayPlanEnterpriseAnnual ? { razorpay_annual_plan_id: env.razorpayPlanEnterpriseAnnual } : {}),
        updated_at: new Date().toISOString()
      });
    }
    if (updates.length > 0) {
      try {
        await pgUpsert('plans', updates, 'slug');
        this.invalidateCache();
      } catch (err: unknown) {
        logger.warn('plansService', 'Failed syncing Razorpay plan IDs to public.plans', {
          error: err instanceof Error ? err.message : String(err)
        });
      }
    }
  }
};
