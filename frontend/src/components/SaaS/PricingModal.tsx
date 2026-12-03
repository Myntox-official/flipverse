import React, { useEffect, useRef, useState } from 'react';
import confetti from 'canvas-confetti';
import { motion, useReducedMotion } from 'motion/react';
import { AlertCircle, ChevronDown, RefreshCw, ShieldCheck, X } from 'lucide-react';
import type { PlanTier, User } from '../../types';
import type { BillingInterval, DynamicPlanRecord } from '../../types/auth.types';
import { api } from '../../services/api';
import { useRazorpayCheckout } from '../../hooks/useRazorpayCheckout';
import { PLAN_COMPARISON_SECTIONS, resolvePlansFromCatalog } from '../../features/home/data/pricing.data';
import { Toggle } from '../ui/Toggle';
import { PlanCard } from './PlanCard';
import { PlanComparisonMatrix } from './PlanComparisonMatrix';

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
  const prefersReducedMotion = useReducedMotion();
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'annual'>(
    currentUser.billingCycle === 'monthly' ? 'monthly' : 'annual'
  );
  const [catalog, setCatalog] = useState<DynamicPlanRecord[] | null>(null);
  const [loadingPlans, setLoadingPlans] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const comparisonRef = useRef<HTMLDivElement | null>(null);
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
    if (!isOpen) return;
    clearError();
    setActionError(null);
    void loadPlans();
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const displayPlans = resolvePlansFromCatalog(catalog);
  const totalComparisonFeatures = PLAN_COMPARISON_SECTIONS.reduce((sum, s) => sum + s.rows.length, 0);
  const interval: BillingInterval = billingCycle === 'annual' ? 'year' : 'month';
  const combinedError = actionError || checkoutError;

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

  const scrollToMatrix = () => {
    comparisonRef.current?.scrollIntoView({
      behavior: prefersReducedMotion ? 'auto' : 'smooth',
      block: 'start'
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="pricing-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0A1128]/25 backdrop-blur-sm p-3 sm:p-5"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <motion.div
        initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.98, y: 8 }}
        animate={prefersReducedMotion ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
        transition={
          prefersReducedMotion
            ? { duration: 0.14 }
            : { type: 'spring', stiffness: 360, damping: 28, mass: 0.8 }
        }
        className="bg-[#FFFFFF] rounded-lg max-w-6xl w-full max-h-[92vh] flex flex-col shadow-[0_24px_60px_-15px_rgba(15,23,42,0.22)] border border-[#DCE3EC] overflow-hidden"
      >
        {/* Clean fixed modal header */}
        <header className="px-5 sm:px-8 pt-6 pb-5 border-b border-[#E2E8F0] bg-[#FFFFFF] shrink-0">
          <div className="flex items-start justify-between gap-4">
            <div className="text-left space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#EEF3FF] border border-[#D6E2FF] text-[#0145F2] text-[10px] font-bold uppercase tracking-wider">
                  Razorpay Verified Subscriptions
                </span>
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#F8FAFC] border border-[#E2E8F0] text-[#475569] text-[10px] font-bold uppercase tracking-wider">
                  Active: {currentUser.plan} · {currentUser.role}
                </span>
              </div>
              <h2 id="pricing-modal-title" className="text-xl sm:text-2xl font-extrabold text-[#0A1128] tracking-tight">
                Plans &amp; Complete Feature Comparison
              </h2>
              <p className="text-xs sm:text-sm text-[#5A657D] max-w-2xl">
                Pay with UPI AutoPay, domestic cards, netbanking, or international cards. Entitlements unlock immediately upon verification.
              </p>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close pricing modal"
              className="text-[#5A657D] hover:text-[#0A1128] p-2 rounded-lg hover:bg-[#EEF3FF] transition shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2]"
            >
              <X className="w-5 h-5" strokeWidth={1.75} />
            </button>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <Toggle
              checked={billingCycle === 'annual'}
              onChange={(annual) => setBillingCycle(annual ? 'annual' : 'monthly')}
              ariaLabel="Toggle annual billing"
              labelLeft="Monthly"
              labelRight="Annual"
              badge={
                <span className="bg-[#EEF3FF] border border-[#D6E2FF] text-[#0145F2] text-[10px] font-bold px-2 py-0.5 rounded-md tabular-nums">
                  SAVE {displayPlans.find((p) => p.annualDiscountPct > 0)?.annualDiscountPct || 20}%
                </span>
              }
            />

            {!loadingPlans && !loadError && displayPlans.length > 0 && (
              <button
                type="button"
                onClick={scrollToMatrix}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F8FAFC] hover:bg-[#EEF3FF] border border-[#DCE3EC] text-xs font-bold text-[#0F172A] hover:text-[#0145F2] transition"
              >
                <span>Compare all {totalComparisonFeatures} features</span>
                <ChevronDown className="w-3.5 h-3.5" strokeWidth={1.75} />
              </button>
            )}
          </div>
        </header>

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-7 bg-[#EDF1F5] space-y-6">
          {combinedError && (
            <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-xs font-medium flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{combinedError}</span>
            </div>
          )}

          {loadingPlans ? (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-[480px] rounded-lg bg-[#FFFFFF] border border-[#DCE3EC] animate-pulse" />
              ))}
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
            <>
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-stretch">
                {displayPlans.map((plan) => {
                  const isCurrent = currentUser.plan === plan.tier;
                  const actionLabel = isCurrent
                    ? 'Active Plan'
                    : isProcessing
                      ? 'Opening Razorpay...'
                      : plan.tier === 'free'
                        ? 'Included on Sign-Up'
                        : currentUser.plan === 'enterprise' && plan.tier === 'standard'
                          ? `Switch to ${plan.name}`
                          : plan.ctaText;

                  return (
                    <PlanCard
                      key={plan.tier}
                      plan={plan}
                      billingCycle={billingCycle}
                      isCurrent={isCurrent}
                      currentRole={isCurrent ? currentUser.role : null}
                      actionLabel={actionLabel}
                      actionDisabled={isCurrent || plan.tier === 'free'}
                      actionLoading={isProcessing}
                      onAction={() => void handleSelectPlan(plan.tier)}
                    />
                  );
                })}
              </div>

              <div ref={comparisonRef}>
                <PlanComparisonMatrix id="pricing-modal-comparison" currentPlan={currentUser.plan} />
              </div>
            </>
          )}
        </div>

        {/* Clean footer */}
        <footer className="px-5 sm:px-8 py-3 bg-[#FFFFFF] border-t border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#5A657D] shrink-0">
          <div className="flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-[#0145F2]" strokeWidth={1.75} />
            <span>Secured by Razorpay Subscriptions · HMAC-SHA256 Verified</span>
          </div>
          <span>All prices in INR · Instant entitlement sync</span>
        </footer>
      </motion.div>
    </div>
  );
};
