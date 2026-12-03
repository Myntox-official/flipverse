import React from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { BookOpen, Check, HardDrive, Share2, Sparkles, X } from 'lucide-react';
import type { PlanFeatureDisplay } from '../../features/home/data/pricing.data';
import { cn } from '../../utils/cn';

export interface PlanCardProps {
  plan: PlanFeatureDisplay;
  billingCycle: 'monthly' | 'annual';
  isCurrent: boolean;
  currentRole?: string | null;
  actionLabel: string;
  actionDisabled?: boolean;
  actionLoading?: boolean;
  onAction: () => void;
  secondaryAction?: React.ReactNode;
}

export const PlanCard: React.FC<PlanCardProps> = ({
  plan,
  billingCycle,
  isCurrent,
  currentRole,
  actionLabel,
  actionDisabled = false,
  actionLoading = false,
  onAction,
  secondaryAction
}) => {
  const prefersReducedMotion = useReducedMotion();
  const isPopular = Boolean(plan.popular);
  const isAnnual = billingCycle === 'annual';
  const effectiveMonthly =
    plan.priceInrMonthly === 0
      ? 0
      : isAnnual
        ? Math.round(plan.priceInrAnnual / 12)
        : plan.priceInrMonthly;
  const annualSavingsInr =
    plan.priceInrMonthly > 0 && plan.priceInrAnnual > 0
      ? Math.max(0, plan.priceInrMonthly * 12 - plan.priceInrAnnual)
      : 0;

  const ebooksStat = plan.flipbookLimit === null ? 'Unlimited' : `${plan.flipbookLimit} max`;
  const sharesStat = !plan.canShareLinks
    ? 'Disabled'
    : plan.dailyShareLimit === null
      ? 'Unlimited'
      : `${plan.dailyShareLimit}/day`;
  const storageStat = `${plan.storageGb} GB`;

  const roleSummary =
    plan.tier === 'enterprise'
      ? 'Admin · Editor · Viewer'
      : plan.tier === 'standard'
        ? 'Editor · Viewer'
        : 'Personal Starter';

  return (
    <motion.article
      layout={prefersReducedMotion ? false : 'position'}
      transition={
        prefersReducedMotion
          ? { duration: 0.1 }
          : { type: 'spring', stiffness: 340, damping: 28, mass: 0.8 }
      }
      className={cn(
        'bg-[#FFFFFF] rounded-lg p-5 sm:p-6 flex flex-col justify-between transition-colors',
        isPopular
          ? 'border-2 border-[#0145F2] shadow-[0_14px_34px_-12px_rgba(1,69,242,0.18)]'
          : isCurrent
            ? 'border-2 border-[#0145F2]/55 shadow-card'
            : 'border border-[#DCE3EC] hover:border-[#0145F2]/40 shadow-card'
      )}
    >
      <div>
        {/* Non-overlapping inline badge strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 min-h-[26px] mb-3">
          {isPopular ? (
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#0145F2] text-[#FFFFFF] text-[10px] font-bold uppercase tracking-wider">
              <Sparkles className="w-3 h-3" strokeWidth={1.75} />
              {plan.badgeText || 'Most Popular'}
            </span>
          ) : (
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#F8FAFC] border border-[#DCE3EC] text-[#475569] text-[10px] font-semibold uppercase tracking-wider">
              {roleSummary}
            </span>
          )}

          {isCurrent ? (
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#EEF3FF] border border-[#D6E2FF] text-[#0145F2] text-[10px] font-bold uppercase tracking-wider">
              Current{currentRole ? ` · ${currentRole}` : ''}
            </span>
          ) : isPopular ? (
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#F8FAFC] border border-[#DCE3EC] text-[#475569] text-[10px] font-semibold uppercase tracking-wider">
              {roleSummary}
            </span>
          ) : null}
        </div>

        <h3 className="text-lg font-extrabold text-[#0A1128] tracking-tight">{plan.name}</h3>
        <p className="text-xs text-[#5A657D] mt-1 min-h-[34px] leading-relaxed">{plan.tagline}</p>

        {/* Pricing */}
        <div className="mt-4 flex flex-wrap items-baseline gap-x-1.5 gap-y-1">
          <motion.span
            key={`${plan.tier}-${billingCycle}`}
            initial={prefersReducedMotion ? { opacity: 0.7 } : { opacity: 0, y: 4 }}
            animate={prefersReducedMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
            transition={{ duration: 0.16 }}
            className="text-3xl font-extrabold text-[#0A1128] tabular-nums tracking-tight"
          >
            ₹{effectiveMonthly.toLocaleString('en-IN')}
          </motion.span>
          <span className="text-xs text-[#5A657D] font-medium">/ month</span>
          {isAnnual && annualSavingsInr > 0 && (
            <span className="ml-1 inline-flex items-center px-2 py-0.5 rounded-full bg-[#ECFDF5] border border-[#A7F3D0] text-[#059669] text-[10px] font-bold tabular-nums">
              Save ₹{annualSavingsInr.toLocaleString('en-IN')}/yr
            </span>
          )}
        </div>
        <p className="text-[11px] text-[#5A657D] mt-1 tabular-nums">
          {plan.priceInrMonthly === 0
            ? 'Free forever · no card required'
            : isAnnual
              ? `Billed annually (₹${plan.priceInrAnnual.toLocaleString('en-IN')}/year)`
              : 'Billed month-to-month · cancel anytime'}
        </p>

        {/* Compact Quota Snapshot Bar */}
        <div className="mt-4 grid grid-cols-3 gap-1.5 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] p-2.5">
          <div className="min-w-0">
            <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-[#5A657D]">
              <BookOpen className="w-3 h-3 text-[#0145F2] shrink-0" strokeWidth={1.75} />
              <span className="truncate">Ebooks</span>
            </div>
            <p className="text-xs font-bold text-[#0A1128] mt-0.5 tabular-nums truncate">{ebooksStat}</p>
          </div>
          <div className="min-w-0 border-l border-[#E2E8F0] pl-2">
            <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-[#5A657D]">
              <Share2 className="w-3 h-3 text-[#0145F2] shrink-0" strokeWidth={1.75} />
              <span className="truncate">Shares</span>
            </div>
            <p className="text-xs font-bold text-[#0A1128] mt-0.5 tabular-nums truncate">{sharesStat}</p>
          </div>
          <div className="min-w-0 border-l border-[#E2E8F0] pl-2">
            <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-[#5A657D]">
              <HardDrive className="w-3 h-3 text-[#0145F2] shrink-0" strokeWidth={1.75} />
              <span className="truncate">Cloud</span>
            </div>
            <p className="text-xs font-bold text-[#0A1128] mt-0.5 tabular-nums truncate">{storageStat}</p>
          </div>
        </div>

        <hr className="my-4 border-[#E2E8F0]" />

        {/* Detailed Feature List */}
        <ul className="space-y-2.5">
          {plan.featureItems.map((feat) => (
            <li key={feat.key} className="flex items-start gap-2.5">
              {feat.included ? (
                <span className="mt-0.5 w-4 h-4 rounded-full bg-[#EEF3FF] text-[#0145F2] flex items-center justify-center shrink-0">
                  <Check className="w-3 h-3" strokeWidth={2.25} />
                </span>
              ) : (
                <span className="mt-0.5 w-4 h-4 rounded-full bg-[#F8FAFC] border border-[#E2E8F0] text-[#94A3B8] flex items-center justify-center shrink-0">
                  <X className="w-2.5 h-2.5" strokeWidth={2} />
                </span>
              )}
              <div className="min-w-0">
                <p
                  className={cn(
                    'text-xs leading-snug',
                    feat.included ? 'font-semibold text-[#0F172A]' : 'font-medium text-[#5A657D]'
                  )}
                >
                  {feat.label}
                </p>
                {feat.detail && (
                  <p className="text-[11px] text-[#5A657D] leading-snug mt-0.5">{feat.detail}</p>
                )}
              </div>
            </li>
          ))}
        </ul>
      </div>

      <div className="mt-6 pt-3 border-t border-[#E2E8F0] space-y-2">
        <button
          type="button"
          disabled={actionDisabled || actionLoading}
          onClick={onAction}
          className={cn(
            'w-full py-2.5 px-4 rounded-lg font-bold text-xs transition active:scale-[0.99] disabled:opacity-65 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2]',
            isCurrent
              ? 'bg-[#EEF3FF] text-[#0145F2] border border-[#D6E2FF] cursor-default'
              : isPopular
                ? 'bg-[#0145F2] hover:bg-[#0035C0] text-[#FFFFFF] shadow-card'
                : 'bg-[#FFFFFF] hover:bg-[#EEF3FF] text-[#0A1128] border border-[#DCE3EC]'
          )}
        >
          {actionLabel}
        </button>
        {secondaryAction}
      </div>
    </motion.article>
  );
};
