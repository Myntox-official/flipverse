import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, ArrowLeft, Check, RefreshCw, ShieldCheck, Sparkles, X } from 'lucide-react';
import { api } from '../services/api';
import { useAccessControl } from '../hooks/useAccessControl';
import { useRazorpayCheckout } from '../hooks/useRazorpayCheckout';
import { resolvePlansFromCatalog } from '../features/home/data/pricing.data';
import type { BillingInterval, DynamicPlanRecord } from '../types/auth.types';
import type { PlanTier } from '../types';
import { Button } from '../components/ui/Button';
import { Toggle } from '../components/ui/Toggle';

export interface PricingPageProps {
  onBack: () => void;
  onRequireAuth: (plan: Exclude<PlanTier, 'free'>, interval: BillingInterval) => void;
  onBillingSuccess: () => void;
  onOpenBilling?: () => void;
}

export const PricingPage: React.FC<PricingPageProps> = ({
  onBack,
  onRequireAuth,
  onBillingSuccess,
  onOpenBilling
}) => {
  const { isSignedIn, isLoaded, plan: currentPlan, role, refreshAccess } = useAccessControl();
  const { startCheckout, isProcessing, error: checkoutError } = useRazorpayCheckout();
  const [isAnnual, setIsAnnual] = useState(true);
  const [catalog, setCatalog] = useState<DynamicPlanRecord[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [downgradeTarget, setDowngradeTarget] = useState<{
    plan: Exclude<PlanTier, 'free'>;
    interval: BillingInterval;
  } | null>(null);
  const [changingPlan, setChangingPlan] = useState(false);
  const intentHandledRef = useRef(false);

  const loadPlans = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getBillingPlans();
      setCatalog(data);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load pricing plans.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadPlans();
  }, []);

  useEffect(() => {
    if (!isLoaded || !isSignedIn || intentHandledRef.current || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const intent = params.get('intent');
    const targetPlan = params.get('plan');
    const targetInterval = params.get('interval') === 'month' ? 'month' : 'year';
    if (intent === 'checkout' && (targetPlan === 'standard' || targetPlan === 'enterprise')) {
      intentHandledRef.current = true;
      setIsAnnual(targetInterval === 'year');
      window.history.replaceState(null, '', '/pricing');
      if (targetPlan !== currentPlan) {
        void startCheckout({
          plan: targetPlan,
          interval: targetInterval,
          onSuccess: onBillingSuccess,
          onError: (msg) => setError(msg)
        });
      }
    }
  }, [isLoaded, isSignedIn, currentPlan, startCheckout, onBillingSuccess]);

  const plans = resolvePlansFromCatalog(catalog);
  const interval: BillingInterval = isAnnual ? 'year' : 'month';

  const handleSubscribe = async (tier: PlanTier) => {
    if (tier === 'free') {
      if (!isSignedIn) onRequireAuth('standard', interval);
      return;
    }
    if (!isSignedIn) {
      onRequireAuth(tier, interval);
      return;
    }
    if (tier === currentPlan) return;

    if (currentPlan === 'enterprise' && tier === 'standard') {
      setDowngradeTarget({ plan: tier, interval });
      return;
    }

    if (currentPlan === 'standard' && tier === 'enterprise') {
      setChangingPlan(true);
      setError(null);
      try {
        const res = await api.changeBillingPlan(tier, interval);
        if (res.mode === 'checkout_required') {
          await startCheckout({
            plan: tier,
            interval,
            onSuccess: onBillingSuccess,
            onError: (msg) => setError(msg)
          });
        } else {
          await refreshAccess();
          onBillingSuccess();
        }
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Unable to switch plan.');
      } finally {
        setChangingPlan(false);
      }
      return;
    }

    await startCheckout({
      plan: tier,
      interval,
      onSuccess: () => {
        onBillingSuccess();
      },
      onError: (msg) => setError(msg)
    });
  };

  const confirmDowngrade = async () => {
    if (!downgradeTarget) return;
    setChangingPlan(true);
    setError(null);
    try {
      const res = await api.changeBillingPlan(downgradeTarget.plan, downgradeTarget.interval);
      setDowngradeTarget(null);
      if (res.mode === 'checkout_required') {
        await startCheckout({
          plan: downgradeTarget.plan,
          interval: downgradeTarget.interval,
          onSuccess: onBillingSuccess,
          onError: (msg) => setError(msg)
        });
      } else {
        await refreshAccess();
        onBillingSuccess();
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to switch plan.');
      setDowngradeTarget(null);
    } finally {
      setChangingPlan(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#EDF1F5] py-10 px-4 sm:px-6 lg:px-10">
      <div className="max-w-6xl mx-auto space-y-8">
        <div className="bg-[#FFFFFF] border border-slate-200/80 rounded-lg px-4 py-3 shadow-[0_6px_24px_rgb(15,23,42,0.04)] flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={onBack}
            className="min-h-10 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#EDF1F5] hover:bg-[#EEF3FF] border border-slate-200/80 text-xs font-bold text-[#0F172A] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2]"
          >
            <ArrowLeft className="w-4 h-4 text-[#0145F2]" />
            Back
          </button>
          <div className="flex flex-wrap items-center gap-2">
            {isSignedIn && onOpenBilling && (
              <button
                type="button"
                onClick={onOpenBilling}
                className="min-h-10 px-3.5 py-2 rounded-lg bg-[#FFFFFF] hover:bg-[#EDF1F5] border border-slate-200/80 text-xs font-bold text-[#0F172A] transition"
              >
                Billing &amp; Invoices
              </button>
            )}
            {isSignedIn && (
              <span className="px-3 py-1.5 rounded-lg bg-[#EEF3FF] border border-[#D6E2FF] text-[#0145F2] text-xs font-extrabold uppercase tracking-wider">
                Current: {currentPlan} · {role || 'viewer'}
              </span>
            )}
          </div>
        </div>

        <div className="text-center space-y-3">
          <span className="inline-block px-3.5 py-1 rounded-lg bg-[#EEF3FF] border border-[#D6E2FF] text-[#0145F2] text-xs font-bold uppercase tracking-wider">
            Transparent SaaS Plans
          </span>
          <h1 className="font-display text-3xl sm:text-4xl lg:text-[42px] font-extrabold text-[#0F172A] tracking-tight">
            Plans Built to Grow With You
          </h1>
          <p className="text-sm sm:text-base text-[#475569] max-w-2xl mx-auto">
            Live plans, dynamic quotas, and verified Razorpay subscriptions synchronized directly with Flipverse RBAC.
          </p>
          <div className="pt-3 flex justify-center">
            <div className="bg-[#FFFFFF] border border-slate-200/80 rounded-lg px-5 py-2.5 shadow-[0_6px_24px_rgb(15,23,42,0.04)]">
              <Toggle
                checked={isAnnual}
                onChange={() => setIsAnnual((v) => !v)}
                labelLeft="Monthly"
                labelRight="Annual Billing"
                badge={
                  <span className="bg-[#EEF3FF] border border-[#D6E2FF] text-[#0145F2] text-[10px] font-bold px-2.5 py-0.5 rounded-lg uppercase tracking-wider">
                    SAVE {plans.find((p) => p.annualDiscountPct > 0)?.annualDiscountPct || 20}%
                  </span>
                }
              />
            </div>
          </div>
        </div>

        {(error || checkoutError) && (
          <div className="bg-[#FFFFFF] border border-red-200 rounded-lg p-6 shadow-[0_8px_30px_rgb(15,23,42,0.04)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-lg bg-red-50 text-red-600 flex items-center justify-center shrink-0">
                <AlertCircle className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h2 className="text-sm font-extrabold text-[#0F172A]">Unable to Load Plan Catalog</h2>
                <p className="text-xs text-[#475569]">{error || checkoutError}</p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Button variant="outline" size="sm" onClick={onBack}>
                Go Back
              </Button>
              <Button variant="primary" size="sm" onClick={() => void loadPlans()}>
                <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
                Retry Loading Plans
              </Button>
            </div>
          </div>
        )}

        {loading && plans.length === 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 lg:gap-8">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-[460px] rounded-lg bg-[#FFFFFF] border border-slate-200/80 animate-pulse" />
            ))}
          </div>
        ) : plans.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 lg:gap-8 items-stretch pt-2">
            {plans.map((plan) => {
              const isPopular = Boolean(plan.popular);
              const isCurrent = isSignedIn && currentPlan === plan.tier;
              const isDowngrade = isSignedIn && currentPlan === 'enterprise' && plan.tier === 'standard';
              const monthlyInr =
                plan.priceInrMonthly === 0
                  ? 0
                  : isAnnual
                    ? Math.round(plan.priceInrAnnual / 12)
                    : plan.priceInrMonthly;
              const roleBadge =
                plan.tier === 'free'
                  ? 'Viewer Role'
                  : plan.tier === 'standard'
                    ? 'Editor + Viewer Roles'
                    : 'Admin + Organizations';

              return (
                <div
                  key={plan.tier}
                  className={`rounded-lg p-7 sm:p-8 flex flex-col justify-between bg-[#FFFFFF] relative transition-all duration-300 ${
                    isPopular
                      ? 'border-2 border-[#0145F2] shadow-[0_16px_40px_rgba(1,69,242,0.12)]'
                      : 'border border-slate-200/80 shadow-[0_8px_30px_rgb(15,23,42,0.04)] hover:border-[#0145F2]/35'
                  }`}
                >
                  {(isPopular || plan.badgeText) && (
                    <div className="absolute -top-3.5 left-1/2 -translate-x-1/2 bg-[#0145F2] text-[#FFFFFF] text-[10px] font-bold uppercase tracking-wider py-1 px-4 rounded-lg shadow-[0_6px_16px_rgba(1,69,242,0.28)] flex items-center gap-1 whitespace-nowrap">
                      <Sparkles className="w-3 h-3" />
                      <span>{plan.badgeText || 'Most Popular'}</span>
                    </div>
                  )}

                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="font-display text-xl font-extrabold text-[#0F172A]">{plan.name}</h2>
                      <span className="px-2.5 py-0.5 rounded-lg bg-[#EEF3FF] border border-[#D6E2FF] text-[10px] font-bold text-[#0145F2] whitespace-nowrap">
                        {roleBadge}
                      </span>
                    </div>
                    <p className="text-xs text-[#475569] mt-1.5 min-h-[34px] leading-relaxed">
                      {plan.tagline}
                    </p>
                    <div className="mt-5 flex items-baseline gap-1.5">
                      <span className="font-display text-4xl font-extrabold text-[#0F172A] tabular-nums">
                        ₹{monthlyInr.toLocaleString('en-IN')}
                      </span>
                      <span className="text-xs text-[#64748B] font-medium">/ month</span>
                    </div>
                    <span className="text-[11px] text-[#64748B] block mt-1 tabular-nums">
                      {plan.priceMonthly === 0
                        ? 'Free forever'
                        : isAnnual
                          ? `Billed annually (₹${plan.priceInrAnnual.toLocaleString('en-IN')}/year)`
                          : 'Billed month-to-month'}
                    </span>

                    <hr className="my-6 border-slate-200/80" />

                    <ul className="space-y-3 text-xs text-[#0F172A]">
                      {plan.featureItems.map((feat) => (
                        <li key={feat.key} className="flex items-start gap-2.5">
                          {feat.included ? (
                            <Check className="w-4 h-4 text-[#0145F2] flex-shrink-0 mt-0.5" />
                          ) : (
                            <X className="w-4 h-4 text-slate-300 flex-shrink-0 mt-0.5" />
                          )}
                          <span className={feat.included ? 'text-[#0F172A] font-medium' : 'text-[#64748B]'}>
                            {feat.label}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="mt-8 pt-4 space-y-2.5">
                    <Button
                      variant={isPopular ? 'primary' : 'secondary'}
                      size="md"
                      className="w-full min-h-11 text-xs font-bold"
                      disabled={isProcessing || changingPlan || isCurrent || (isSignedIn && plan.tier === 'free')}
                      onClick={() => void handleSubscribe(plan.tier)}
                    >
                      {isCurrent
                        ? 'Current Plan'
                        : isProcessing || changingPlan
                          ? 'Processing...'
                          : isDowngrade
                            ? `Switch to ${plan.name}`
                            : plan.ctaText}
                    </Button>
                    {isCurrent && onOpenBilling && (
                      <button
                        type="button"
                        onClick={onOpenBilling}
                        className="w-full text-center text-xs font-bold text-[#0145F2] hover:underline"
                      >
                        Manage Billing &amp; Invoices
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : null}

        <div className="flex items-center justify-center gap-2 text-xs text-[#475569] pt-2">
          <ShieldCheck className="w-4 h-4 text-[#0145F2]" />
          <span>UPI AutoPay, Domestic &amp; International Cards supported via Razorpay</span>
        </div>
      </div>

      {downgradeTarget && (
        <div className="fixed inset-0 z-50 bg-[#0A1128]/30 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#FFFFFF] rounded-lg border border-[#DCE3EC] max-w-md w-full p-6 shadow-card space-y-4">
            <h3 className="text-lg font-bold text-[#0A1128]">Switch to Standard Plan?</h3>
            <p className="text-xs text-[#5A657D] leading-relaxed">
              Switching from Enterprise to Standard updates your role to Editor (200 shares/UTC day) and freezes owned organizations into read-only mode until Enterprise is restored.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" size="sm" onClick={() => setDowngradeTarget(null)}>
                Keep Enterprise
              </Button>
              <Button
                variant="primary"
                size="sm"
                isLoading={changingPlan || isProcessing}
                onClick={() => void confirmDowngrade()}
              >
                Confirm Switch
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
