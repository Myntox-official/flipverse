import React from 'react';
import { Toaster } from 'sonner';
import { AlertCircle, AlertTriangle, CheckCircle2, Info } from 'lucide-react';

export const FlipverseToaster: React.FC = () => (
  <Toaster
    theme="light"
    position="bottom-right"
    closeButton
    expand={false}
    gap={8}
    toastOptions={{
      classNames: {
        toast:
          'bg-[#FFFFFF] text-[#0F172A] border border-[#E2E8F0] rounded-lg shadow-[0_12px_32px_rgba(15,23,42,0.10)] font-sans text-xs',
        title: 'font-bold text-[#0F172A] text-xs',
        description: 'text-[#475569] text-[11px]',
        actionButton:
          'bg-[#0145F2] text-[#FFFFFF] hover:bg-[#0037C8] font-bold text-[11px] px-2.5 py-1 rounded-md',
        cancelButton:
          'bg-[#EDF1F5] text-[#475569] hover:text-[#0F172A] font-semibold text-[11px] px-2.5 py-1 rounded-md',
        closeButton: 'bg-[#FFFFFF] border-[#E2E8F0] text-[#64748B] hover:text-[#0F172A]'
      }
    }}
    icons={{
      success: <CheckCircle2 className="w-4 h-4 text-[#059669]" strokeWidth={1.75} />,
      error: <AlertCircle className="w-4 h-4 text-[#E11D48]" strokeWidth={1.75} />,
      warning: <AlertTriangle className="w-4 h-4 text-[#D97706]" strokeWidth={1.75} />,
      info: <Info className="w-4 h-4 text-[#0145F2]" strokeWidth={1.75} />
    }}
  />
);
