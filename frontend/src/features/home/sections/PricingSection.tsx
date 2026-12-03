import React, { useEffect, useState } from 'react';
import type { PlanLimits, PlanTier } from '../../../types';
import type { DynamicPlanRecord } from '../../../types/auth.types';
import { SectionContainer } from '../../../components/layout/SectionContainer';
import { Badge } from '../../../components/ui/Badge';
import { Toggle } from '../../../components/ui/Toggle';
import { Button } from '../../../components/ui/Button';
import { StaggerReveal } from '../../../components/motion/StaggerReveal';
import { PlanCard } from '../../../components/SaaS/PlanCard';
import { PlanComparisonMatrix } from '../../../components/SaaS/PlanComparisonMatrix';
import { useAccessControl } from '../../../hooks/useAccessControl';
import { api } from '../../../services/api';
import { useBillingToggle } from '../hooks/useBillingToggle';
import { resolvePlans, resolvePlansFromCatalog } from '../data/pricing.data';

export interface PricingSectionProps {
  plans?: Record<PlanTier, PlanLimits> | null;
  isLoading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  onOpenPricing: () => void;
}

export const PricingSection: React.FC<PricingSectionProps> = ({
  plans: backendPlans,
  isLoading = false,
  error = null,
  onRetry,
  onOpenPricing
}) => {
  const { isSignedIn, plan: currentPlan } = useAccessControl();
  const { toggleBilling, isAnnual } = useBillingToggle('annual');
  const [catalog, setCatalog] = useState<DynamicPlanRecord[] | null>(null);
  const [catalogLoading, setCatalogLoading] = useState<boolean>(true);

  useEffect(() => {
    let cancelled = false;
    api
      .getBillingPlans()
      .then((data) => {
        if (!cancelled) setCatalog(data);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setCatalogLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const plans =
    catalog && catalog.length > 0
      ? resolvePlansFromCatalog(catalog)
      : resolvePlans(backendPlans);

  const showSkeleton = (isLoading || catalogLoading) && plans.length === 0;

  return (
    <SectionContainer
      id="pricing"
      className="bg-[#FFFFFF] border-b border-[#DCE3EC] py-20 lg:py-28"
      badge={
        <Badge variant="primary" size="sm">
          Transparent SaaS Plans
        </Badge>
      }
      title="Plans Built to Grow With You"
      description="Start Free with up to 3 lifetime ebooks, upgrade to Standard for unlimited generation and 200 daily shares, or run Enterprise organizations."
    >
      <div className="space-y-12">
        <div className="flex justify-center">
          <Toggle
            checked={isAnnual}
            onChange={toggleBilling}
            labelLeft="Monthly"
            labelRight="Annual Billing"
            badge={
              <span className="bg-[#E0E8FF] text-[#0145F2] text-[10px] font-bold px-2.5 py-0.5 rounded-lg uppercase tracking-wider">
                SAVE {plans.find((p) => p.annualDiscountPct > 0)?.annualDiscountPct || 20}%
              </span>
            }
          />
        </div>

        {showSkeleton ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 lg:gap-8">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-80 rounded-lg bg-[#EDF1F5] border border-[#DCE3EC] animate-pulse" />
            ))}
          </div>
        ) : error && plans.length === 0 ? (
          <div className="rounded-lg bg-[#EDF1F5] border border-[#DCE3EC] p-8 text-center space-y-3">
            <p className="text-sm font-bold text-[#0A1128]">Unable to load live pricing plans</p>
            <p className="text-xs text-[#5A657D]">{error}</p>
            {onRetry && (
              <Button variant="primary" size="sm" onClick={onRetry}>
                Retry
              </Button>
            )}
          </div>
        ) : plans.length === 0 ? (
          <div className="rounded-lg bg-[#EDF1F5] border border-[#DCE3EC] p-8 text-center text-xs text-[#5A657D]">
            No subscription plans configured yet.
          </div>
        ) : (
          <StaggerReveal
            className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-stretch"
            itemClassName="h-full flex"
          >
            {plans.map((plan) => {
              const isCurrent = isSignedIn && currentPlan === plan.tier;
              return (
                <div key={plan.tier} className="w-full flex [&>*]:w-full">
                  <PlanCard
                    plan={plan}
                    billingCycle={isAnnual ? 'annual' : 'monthly'}
                    isCurrent={Boolean(isCurrent)}
                    actionLabel={isCurrent ? 'Manage Plan' : plan.ctaText}
                    onAction={onOpenPricing}
                  />
                </div>
              );
            })}
          </StaggerReveal>
        )}

        {plans.length > 0 && (
          <PlanComparisonMatrix id="home-pricing-comparison" currentPlan={isSignedIn ? currentPlan : null} />
        )}
      </div>
    </SectionContainer>
  );
};
