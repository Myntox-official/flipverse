import React, { useState, useEffect } from 'react';
import confetti from 'canvas-confetti';
import { Check, X, RefreshCw, AlertCircle, ShieldCheck } from 'lucide-react';
import type { PlanTier, User } from '../../types';
import type { BillingInterval, DynamicPlanRecord } from '../../types/auth.types';
import { api } from '../../services/api';
import { useRazorpayCheckout } from '../../hooks/useRazorpayCheckout';
import { resolvePlansFromCatalog } from '../../features/home/data/pricing.data';

interface PricingModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: User;
  onPlanUpdated: (user: User) => void;
  onBillingSuccess?: () => void;
}

export const PricingModal: React.FC<PricingModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  onPlanUpdated,
  onBillingSuccess
}) => {
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'annual'>('annual');
  const [catalog, setCatalog] = useState<DynamicPlanRecord[] | null>(null);
  const [loadingPlans, setLoadingPlans] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const { startCheckout, isProcessing, error: checkoutError, clearError } = useRazorpayCheckout();

  const loadPlans = async () => {
    setLoadingPlans(true);
    setLoadError(null);
    try {
      const plans = await api.getBillingPlans();
      setCatalog(plans);
    } catch (err: unknown) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load subscription plans from the server.');
    } finally {
      setLoadingPlans(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      clearError();
      setActionError(null);
      void loadPlans();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const displayPlans = resolvePlansFromCatalog(catalog);
  const interval: BillingInterval = billingCycle === 'annual' ? 'year' : 'month';

  const handleSelectPlan = async (tier: PlanTier) => {
    setActionError(null);
    if (tier === 'free' || tier === currentUser.plan) {
      onClose();
      return;
    }

    await startCheckout({
      plan: tier,
      interval,
      userName: currentUser.name,
      userEmail: currentUser.email,
      onSuccess: (verified) => {
        confetti({
          particleCount: 90,
          spread: 70,
          origin: { y: 0.6 }
        });
        onPlanUpdated({
          ...currentUser,
          plan: verified.plan,
          role: verified.role as User['role'],
          billingCycle
        });
        onClose();
        onBillingSuccess?.();
      },
      onError: (msg) => {
        setActionError(msg);
      }
    });
  };

  const combinedError = actionError || checkoutError;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0A1128]/20 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="bg-[#FFFFFF] rounded-lg max-w-5xl w-full shadow-card overflow-hidden border border-[#DCE3EC] my-8 animate-in zoom-in-95 duration-150">
        <div className="px-6 sm:px-8 pt-8 pb-6 text-center relative border-b border-[#DCE3EC]">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close pricing modal"
            className="absolute top-6 right-6 text-[#5A657D] hover:text-[#0A1128] p-2 rounded-lg hover:bg-[#E0E8FF] transition"
          >
            <X className="w-5 h-5" />
          </button>

          <span className="text-xs font-medium text-[#0145F2] bg-[#E0E8FF] px-3 py-1 rounded-lg uppercase tracking-wider">
            Razorpay Verified Subscriptions
          </span>
          <h2 className="text-2xl sm:text-3xl font-extrabold text-[#0A1128] mt-2">
            Upgrade Your Flipverse Workspace
          </h2>
          <p className="text-sm text-[#5A657D] max-w-xl mx-auto mt-1">
            Pay with UPI AutoPay, domestic cards, netbanking, or international cards. Entitlements unlock immediately upon verification.
          </p>

          <div className="flex items-center justify-center gap-3 mt-6">
            <span className={`text-xs font-bold ${billingCycle === 'monthly' ? 'text-[#0A1128]' : 'text-[#5A657D]'}`}>
              Monthly
            </span>
            <button
              type="button"
              aria-label="Toggle annual billing"
              onClick={() => setBillingCycle((b) => (b === 'monthly' ? 'annual' : 'monthly'))}
              className="relative w-14 h-7 bg-[#0145F2] rounded-lg p-1 transition"
            >
              <div
                className={`w-5 h-5 bg-[#FFFFFF] rounded-lg transition-transform ${
                  billingCycle === 'annual' ? 'translate-x-7' : 'translate-x-0'
                }`}
              />
            </button>
            <span className={`text-xs font-bold flex items-center gap-1.5 ${billingCycle === 'annual' ? 'text-[#0A1128]' : 'text-[#5A657D]'}`}>
              <span>Annual</span>
              <span className="bg-[#E0E8FF] text-[#0145F2] text-[10px] font-bold px-2 py-0.5 rounded-lg">
                SAVE 20%
              </span>
            </span>
          </div>
        </div>

        <div className="p-6 sm:p-8 bg-[#EDF1F5] space-y-4">
          {combinedError && (
            <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-xs font-medium flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{combinedError}</span>
            </div>
          )}

          {loadingPlans ? (
            <div className="py-16 flex flex-col items-center justify-center gap-3">
              <div className="w-9 h-9 border-4 border-[#0145F2] border-t-transparent rounded-full animate-spin" />
              <p className="text-xs font-medium text-[#5A657D]">Loading live subscription tiers...</p>
            </div>
          ) : loadError || displayPlans.length === 0 ? (
            <div className="bg-[#FFFFFF] rounded-lg border border-[#DCE3EC] p-8 text-center space-y-3">
              <AlertCircle className="w-7 h-7 text-red-700 mx-auto" />
              <p className="text-sm font-bold text-[#0A1128]">Could not load plans</p>
              <p className="text-xs text-[#5A657D]">{loadError || 'No plans returned by server.'}</p>
              <button
                type="button"
                onClick={() => void loadPlans()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0145F2] text-[#FFFFFF] text-xs font-bold hover:bg-[#0035C0]"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Retry
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {displayPlans.map((plan) => {
                const isCurrent = currentUser.plan === plan.tier;
                const isPopular = Boolean(plan.popular);
                const monthlyUsd =
                  plan.priceMonthly === 0
                    ? 0
                    : billingCycle === 'annual'
                      ? Math.round(plan.priceAnnual / 12)
                      : plan.priceMonthly;
                const monthlyInr =
                  plan.priceInrMonthly === 0
                    ? 0
                    : billingCycle === 'annual'
                      ? Math.round(plan.priceInrAnnual / 12)
                      : plan.priceInrMonthly;

                return (
                  <div
                    key={plan.tier}
                    className={`bg-[#FFFFFF] rounded-lg p-6 flex flex-col justify-between transition-all relative ${
                      isPopular
                        ? 'border-2 border-[#0145F2] shadow-card lg:scale-[1.02] z-10'
                        : isCurrent
                          ? 'border-2 border-[#0145F2]/60 shadow-card'
                          : 'border border-[#DCE3EC] hover:border-[#0145F2]/40 shadow-card'
                    }`}
                  >
                    {isPopular && (
                      <div className="absolute -top-3 left-1/2 -translate-x-1/2 bg-[#0145F2] text-[#FFFFFF] text-[10px] font-bold uppercase tracking-wider py-1 px-3 rounded-lg shadow-card">
                        Most Popular
                      </div>
                    )}
                    {isCurrent && (
                      <div className="absolute -top-3 right-4 bg-[#E0E8FF] text-[#0145F2] border border-[#0145F2]/20 text-[10px] font-bold uppercase tracking-wider py-1 px-3 rounded-lg">
                        Current: {currentUser.role}
                      </div>
                    )}

                    <div>
                      <h3 className="font-bold text-lg text-[#0A1128] capitalize">{plan.name}</h3>
                      <div className="mt-3 flex items-baseline gap-1.5">
                        <span className="text-3xl font-extrabold text-[#0A1128]">
                          ₹{monthlyInr.toLocaleString('en-IN')}
                        </span>
                        <span className="text-xs text-[#5A657D] font-medium">/ month</span>
                        {monthlyUsd > 0 && (
                          <span className="text-xs text-[#5A657D]">(${monthlyUsd}/mo)</span>
                        )}
                      </div>
                      {billingCycle === 'annual' && plan.priceInrAnnual > 0 ? (
                        <span className="text-[11px] text-[#5A657D] block mt-0.5">
                          Billed annually (₹{plan.priceInrAnnual.toLocaleString('en-IN')}/yr)
                        </span>
                      ) : (
                        <span className="text-[11px] text-[#5A657D] block mt-0.5">
                          {plan.priceMonthly === 0 ? 'Forever free' : 'Billed monthly'}
                        </span>
                      )}

                      <hr className="my-5 border-[#DCE3EC]" />

                      <ul className="space-y-2.5 text-xs text-[#0A1128]">
                        {plan.features.map((feat, idx) => (
                          <li key={idx} className="flex items-start gap-2">
                            <Check className="w-4 h-4 text-[#0145F2] flex-shrink-0 mt-0.5" />
                            <span>{feat}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="mt-8">
                      <button
                        type="button"
                        disabled={isProcessing || isCurrent || plan.tier === 'free'}
                        onClick={() => void handleSelectPlan(plan.tier)}
                        className={`w-full py-3 rounded-lg font-bold text-xs transition active:scale-95 disabled:opacity-60 ${
                          isCurrent
                            ? 'bg-[#E0E8FF] text-[#0145F2] cursor-default'
                            : isPopular
                              ? 'bg-[#0145F2] hover:bg-[#0035C0] text-[#FFFFFF] shadow-card'
                              : 'bg-[#FFFFFF] hover:bg-[#E0E8FF] text-[#0A1128] border border-[#DCE3EC]'
                        }`}
                      >
                        {isCurrent
                          ? 'Active Plan'
                          : isProcessing
                            ? 'Opening Razorpay...'
                            : plan.tier === 'free'
                              ? 'Included on Sign-Up'
                              : plan.ctaText}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <div className="flex items-center justify-center gap-2 text-[11px] text-[#5A657D] pt-2">
            <ShieldCheck className="w-4 h-4 text-[#0145F2]" />
            <span>Secured by Razorpay Subscriptions · HMAC-SHA256 Verified</span>
          </div>
        </div>
      </div>
    </div>
  );
};
