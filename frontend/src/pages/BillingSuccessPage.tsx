import React from 'react';
import { ArrowRight, CheckCircle2, CreditCard, Sparkles } from 'lucide-react';
import { useAccessControl } from '../hooks/useAccessControl';
import { Button } from '../components/ui/Button';

export interface BillingSuccessPageProps {
  onGoToDashboard: () => void;
  onGoToBilling: () => void;
}

export const BillingSuccessPage: React.FC<BillingSuccessPageProps> = ({
  onGoToDashboard,
  onGoToBilling
}) => {
  const { plan, role } = useAccessControl();

  return (
    <div className="min-h-[80vh] bg-[#EDF1F5] flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-[#FFFFFF] rounded-lg border border-[#DCE3EC] shadow-card p-8 text-center space-y-5">
        <div className="w-14 h-14 rounded-lg bg-[#E0E8FF] text-[#0145F2] flex items-center justify-center mx-auto">
          <CheckCircle2 className="w-8 h-8" />
        </div>
        <div className="space-y-2">
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-[#E0E8FF] text-[#0145F2] text-[10px] font-bold uppercase tracking-wider">
            <Sparkles className="w-3 h-3" />
            Subscription Activated
          </span>
          <h1 className="text-2xl font-extrabold text-[#0A1128]">Payment Verified</h1>
          <p className="text-xs sm:text-sm text-[#5A657D] leading-relaxed">
            Your workspace is now active on the{' '}
            <strong className="text-[#0A1128] capitalize">{plan}</strong> plan with the{' '}
            <strong className="text-[#0A1128] capitalize">{role || 'editor'}</strong> role.
          </p>
        </div>
        <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
          <Button variant="primary" size="md" className="flex-1" onClick={onGoToDashboard}>
            Go to Dashboard
            <ArrowRight className="w-4 h-4 ml-1.5" />
          </Button>
          <Button variant="outline" size="md" className="flex-1" onClick={onGoToBilling}>
            <CreditCard className="w-4 h-4 mr-1.5" />
            View Billing
          </Button>
        </div>
      </div>
    </div>
  );
};
