import React from 'react';
import { AlertTriangle, CreditCard, Lock } from 'lucide-react';
import type { BillingStatus, OrgBillingStatus } from '../../types/auth.types';

export interface BillingDunningBannerProps {
  billingStatus?: BillingStatus | null;
  orgBillingStatus?: OrgBillingStatus | null;
  orgName?: string | null;
  shortUrl?: string | null;
  onOpenBilling: () => void;
}

export const BillingDunningBanner: React.FC<BillingDunningBannerProps> = ({
  billingStatus,
  orgBillingStatus,
  orgName,
  shortUrl,
  onOpenBilling
}) => {
  const isPending = billingStatus === 'pending';
  const isOrgFrozen = orgBillingStatus === 'frozen';

  if (!isPending && !isOrgFrozen) return null;

  return (
    <div className="w-full bg-amber-50 border-b border-amber-200 px-4 sm:px-6 py-2.5">
      <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 text-amber-900 text-xs sm:text-sm font-medium">
          {isPending ? (
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
          ) : (
            <Lock className="w-4 h-4 text-amber-600 shrink-0" />
          )}
          <span>
            {isPending
              ? 'Your recent subscription payment failed and is retrying. Update your payment method to avoid service interruption.'
              : `Organization "${orgName || 'Workspace'}" is in read-only mode (billing frozen). Upgrade to Enterprise to restore editing, sharing, and member management.`}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isPending && shortUrl && (
            <a
              href={shortUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0145F2] hover:bg-[#0035C0] text-[#FFFFFF] text-xs font-semibold transition"
            >
              <CreditCard className="w-3.5 h-3.5" />
              Update Payment Method
            </a>
          )}
          <button
            type="button"
            onClick={onOpenBilling}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#FFFFFF] hover:bg-[#E0E8FF] border border-amber-300 text-amber-900 text-xs font-semibold transition"
          >
            Manage Billing
          </button>
        </div>
      </div>
    </div>
  );
};
