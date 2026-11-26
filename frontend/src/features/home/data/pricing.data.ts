import type { PlanLimits, PlanTier } from '../../../types';
import type { DynamicPlanFeature, DynamicPlanRecord } from '../../../types/auth.types';

export interface PlanFeatureDisplay {
  tier: PlanTier;
  name: string;
  tagline: string;
  badgeText: string | null;
  currency: string;
  monthlyPricePaise: number;
  annualPricePaise: number;
  annualDiscountPct: number;
  priceMonthly: number;
  priceAnnual: number;
  priceInrMonthly: number;
  priceInrAnnual: number;
  flipbookLimit: number | null;
  canShareLinks: boolean;
  dailyShareLimit: number | null;
  storageGb: number;
  features: string[];
  featureItems: DynamicPlanFeature[];
  popular?: boolean;
  ctaText: string;
}

export function formatEbookQuota(maxEbooksLifetime: number | null): string {
  return maxEbooksLifetime === null || maxEbooksLifetime < 0
    ? 'Unlimited Ebooks'
    : `${maxEbooksLifetime} Lifetime Ebooks`;
}

export function formatShareQuota(canShareLinks: boolean, dailyShareLimit: number | null): string {
  if (!canShareLinks) return 'No Link or QR Sharing';
  if (dailyShareLimit === null || dailyShareLimit === undefined) return 'Unlimited Share Actions';
  return `${dailyShareLimit} Share Actions / UTC Day`;
}

export function formatStorageQuota(storageLimitMb: number): string {
  return storageLimitMb >= 1024
    ? `${Math.round(storageLimitMb / 1024)} GB Cloud Storage`
    : `${storageLimitMb} MB Cloud Storage`;
}

export function resolvePlansFromCatalog(catalog?: DynamicPlanRecord[] | null): PlanFeatureDisplay[] {
  if (!catalog || catalog.length === 0) return [];
  return [...catalog]
    .filter((item) => item.isActive !== false)
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((item) => {
      const featureLabels =
        item.features && item.features.length > 0
          ? item.features.map((f) => f.label)
          : [
              formatEbookQuota(item.maxEbooksLifetime),
              formatShareQuota(item.canShareLinks, item.dailyShareLimit),
              formatStorageQuota(item.storageLimitMb)
            ];

      const priceInrMonthly = Math.round((item.monthlyPricePaise || 0) / 100);
      const priceInrAnnual = Math.round((item.annualPricePaise || 0) / 100);

      return {
        tier: item.slug,
        name: item.name,
        tagline: item.tagline,
        badgeText: item.badgeText,
        currency: item.currency || 'INR',
        monthlyPricePaise: item.monthlyPricePaise,
        annualPricePaise: item.annualPricePaise,
        annualDiscountPct: item.annualDiscountPct,
        priceMonthly: priceInrMonthly,
        priceAnnual: priceInrAnnual,
        priceInrMonthly,
        priceInrAnnual,
        flipbookLimit: item.maxEbooksLifetime,
        canShareLinks: item.canShareLinks,
        dailyShareLimit: item.dailyShareLimit,
        storageGb: Math.max(1, Math.round(item.storageLimitMb / 1024)),
        features: featureLabels,
        featureItems: item.features || [],
        popular: item.isPopular,
        ctaText: item.slug === 'free' ? 'Start Free' : `Upgrade to ${item.name}`
      };
    });
}

export function resolvePlans(backendPlans?: Record<PlanTier, PlanLimits> | null): PlanFeatureDisplay[] {
  if (!backendPlans) return [];

  const orderedTiers: PlanTier[] = ['free', 'standard', 'enterprise'];
  return orderedTiers
    .filter((tier) => Boolean(backendPlans[tier]))
    .map((tier) => {
      const plan = backendPlans[tier];
      const maxEbooks = plan.flipbookLimit < 0 ? null : plan.flipbookLimit;
      const canShare = plan.dailyShareLimit !== 0;
      const dailyShareLimit = plan.dailyShareLimit === undefined ? null : plan.dailyShareLimit;
      const storageMb = plan.storageLimitMB || 1024;
      const features = [
        formatEbookQuota(maxEbooks),
        formatShareQuota(canShare, dailyShareLimit),
        formatStorageQuota(storageMb),
        plan.removeWatermark ? 'Remove Flipverse Watermark' : 'Includes Flipverse Badge',
        ...(plan.customLogo ? ['Custom Brand Logo & URL'] : []),
        ...(plan.passwordProtection ? ['Passcode Privacy Protection'] : []),
        ...(plan.analytics ? ['Full Reader Telemetry & Analytics'] : []),
        ...(tier === 'enterprise' ? ['Single-Admin Organization Management'] : [])
      ];

      return {
        tier,
        name: plan.name,
        tagline: '',
        badgeText: tier === 'standard' ? 'MOST POPULAR' : null,
        currency: 'INR',
        monthlyPricePaise: (plan.priceMonthly || 0) * 100,
        annualPricePaise: (plan.priceAnnual || 0) * 100,
        annualDiscountPct: 20,
        priceMonthly: plan.priceMonthly ?? 0,
        priceAnnual: plan.priceAnnual ?? 0,
        priceInrMonthly: plan.priceMonthly ?? 0,
        priceInrAnnual: plan.priceAnnual ?? 0,
        flipbookLimit: maxEbooks,
        canShareLinks: canShare,
        dailyShareLimit,
        storageGb: Math.max(1, Math.round(storageMb / 1024)),
        features,
        featureItems: features.map((label, i) => ({ key: `f-${i}`, label, included: true })),
        popular: tier === 'standard',
        ctaText: tier === 'free' ? 'Start Free' : `Upgrade to ${plan.name}`
      };
    });
}
