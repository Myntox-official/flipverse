import React from 'react';
import { Building2, Clock, Globe, KeyRound, Mail } from 'lucide-react';
import type { ShareAccessMode } from '../types';
import { cn } from '../../../utils/cn';

interface ShareAccessPillProps {
  mode: ShareAccessMode;
  expired?: boolean;
  className?: string;
}

export const ShareAccessPill: React.FC<ShareAccessPillProps> = ({
  mode,
  expired = false,
  className
}) => {
  if (expired) {
    return (
      <span
        className={cn(
          'inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold bg-[#FFF1F2] text-[#BE123C] border-[#FECDD3]',
          className
        )}
      >
        <Clock className="w-3 h-3" strokeWidth={1.75} aria-hidden="true" />
        <span>Expired</span>
      </span>
    );
  }

  switch (mode) {
    case 'passcode':
      return (
        <span
          className={cn(
            'inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold bg-amber-50 text-amber-800 border-amber-200',
            className
          )}
        >
          <KeyRound className="w-3 h-3" strokeWidth={1.75} aria-hidden="true" />
          <span>Passcode</span>
        </span>
      );
    case 'invite_only':
      return (
        <span
          className={cn(
            'inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold bg-[#EEF3FF] text-[#0145F2] border-[#D6E2FF]',
            className
          )}
        >
          <Mail className="w-3 h-3" strokeWidth={1.75} aria-hidden="true" />
          <span>Invite-Only</span>
        </span>
      );
    case 'org_only':
      return (
        <span
          className={cn(
            'inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold bg-slate-100 text-[#0F172A] border-slate-200',
            className
          )}
        >
          <Building2 className="w-3 h-3 text-[#0145F2]" strokeWidth={1.75} aria-hidden="true" />
          <span>Org Only</span>
        </span>
      );
    default:
      return (
        <span
          className={cn(
            'inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold bg-emerald-50 text-emerald-700 border-emerald-200',
            className
          )}
        >
          <Globe className="w-3 h-3" strokeWidth={1.75} aria-hidden="true" />
          <span>Anyone with link</span>
        </span>
      );
  }
};
