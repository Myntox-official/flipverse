import React, { useEffect, useState } from 'react';
import { Check, Sparkles, X } from 'lucide-react';
import type { PlanLimits, PlanTier } from '../../../types';
import type { DynamicPlanRecord } from '../../../types/auth.types';
import { SectionContainer } from '../../../components/layout/SectionContainer';
import { Badge } from '../../../components/ui/Badge';
import { Toggle } from '../../../components/ui/Toggle';
import { Button } from '../../../components/ui/Button';
import { StaggerReveal } from '../../../components/motion/StaggerReveal';
import { useAccessControl } from '../../../hooks/useAccessControl';
import { api } from '../../../services/api';
import { useBillingToggle } from '../hooks/useBillingToggle';
import { resolvePlans, resolvePlansFromCatalog } from '../data/pricing.data';
import { cn } from '../../../utils/cn';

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
  const { toggleBilling, isAnnual, calculateEffectiveMonthlyPrice } = useBillingToggle('annual');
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
            className="grid grid-cols-1 lg:grid-cols-3 gap-6 lg:gap-8 items-stretch"
            itemClassName="h-full flex"
          >
            {plans.map((plan) => {
              const isPopular = Boolean(plan.popular);
              const isCurrent = isSignedIn && currentPlan === plan.tier;
              const effectiveMonthly = calculateEffectiveMonthlyPrice(plan.priceInrMonthly, plan.priceInrAnnual);

              return (
                <div
                  key={plan.tier}
                  className={cn(
                    'w-full rounded-lg p-6 sm:p-7 flex flex-col justify-between transition-all duration-300 relative bg-[#FFFFFF] hover:-translate-y-1 hover:shadow-lg',
                    isPopular
                      ? 'border-2 border-[#0145F2] shadow-card lg:-translate-y-2 z-10'
                      : 'border border-[#DCE3EC] hover:border-[#0145F2]/40 shadow-card'
                  )}
                >
                  {(isPopular || plan.badgeText) && (
                    <div className="absolute -top-3.5 left-1/2 -translate-x-1/2 bg-[#0145F2] text-[#FFFFFF] text-[10px] font-bold uppercase tracking-wider py-1 px-4 rounded-lg shadow-card flex items-center gap-1 whitespace-nowrap">
                      <Sparkles className="w-3 h-3" />
                      <span>{plan.badgeText || 'Most Popular'}</span>
                    </div>
                  )}

                  <div>
                    <h3 className="text-xl font-extrabold text-[#0A1128]">{plan.name}</h3>
                    <p className="text-xs text-[#5A657D] mt-1 min-h-[32px] leading-relaxed">
                      {plan.tagline || 'Scale your interactive 3D publishing workflow.'}
                    </p>

                    <div className="mt-4 flex items-baseline gap-1">
                      <span className="text-4xl font-extrabold text-[#0A1128] tracking-tight tabular-nums">
                        ₹{effectiveMonthly.toLocaleString('en-IN')}
                      </span>
                      <span className="text-xs text-[#5A657D] font-medium">/ month</span>
                    </div>

                    {isAnnual && plan.priceInrAnnual > 0 ? (
                      <span className="text-[11px] text-[#5A657D] block mt-0.5">
                        Billed annually (₹{plan.priceInrAnnual.toLocaleString('en-IN')}/year)
                      </span>
                    ) : (
                      <span className="text-[11px] text-[#5A657D] block mt-0.5">
                        {plan.priceMonthly === 0 ? 'Forever free' : 'Billed month-to-month'}
                      </span>
                    )}

                    <hr className="my-6 border-[#DCE3EC]" />

                    <ul className="space-y-3 text-xs text-[#5A657D]">
                      {plan.featureItems.map((feat) => (
                        <li key={feat.key} className="flex items-start gap-2.5">
                          {feat.included ? (
                            <Check className="w-4 h-4 text-[#0145F2] flex-shrink-0 mt-0.5" />
                          ) : (
                            <X className="w-4 h-4 text-[#DCE3EC] flex-shrink-0 mt-0.5" />
                          )}
                          <span className={cn('leading-tight', feat.included ? 'text-[#0A1128]' : 'text-[#5A657D]')}>
                            {feat.label}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="mt-8 pt-4">
                    <Button
                      variant={isPopular ? 'primary' : 'secondary'}
                      size="md"
                      onClick={onOpenPricing}
                      className="w-full text-xs font-bold"
                    >
                      {isCurrent ? 'Manage Plan' : plan.ctaText}
                    </Button>
                  </div>
                </div>
              );
            })}
          </StaggerReveal>
        )}
      </div>
    </SectionContainer>
  );
};
