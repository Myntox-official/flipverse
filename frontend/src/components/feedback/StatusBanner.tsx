import React from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import { cn } from '../../utils/cn';

export type StatusBannerVariant = 'info' | 'warning' | 'danger' | 'success';

export interface StatusBannerProps {
  variant?: StatusBannerVariant;
  title?: string;
  message: string;
  ctaLabel?: string;
  onCta?: () => void;
  dismissible?: boolean;
  onDismiss?: () => void;
  className?: string;
}

const VARIANT_STYLES: Record<
  StatusBannerVariant,
  { container: string; iconWrap: string; cta: string; Icon: React.FC<{ className?: string }> }
> = {
  info: {
    container: 'bg-[#EEF3FF] border-[#D6E2FF] text-[#0F172A]',
    iconWrap: 'text-[#0145F2]',
    cta: 'bg-[#0145F2] hover:bg-[#0037C8] text-[#FFFFFF]',
    Icon: Info
  },
  warning: {
    container: 'bg-amber-50 border-amber-200 text-amber-950',
    iconWrap: 'text-[#D97706]',
    cta: 'bg-[#D97706] hover:bg-amber-700 text-[#FFFFFF]',
    Icon: AlertTriangle
  },
  danger: {
    container: 'bg-rose-50 border-rose-200 text-rose-950',
    iconWrap: 'text-[#E11D48]',
    cta: 'bg-[#E11D48] hover:bg-rose-700 text-[#FFFFFF]',
    Icon: AlertCircle
  },
  success: {
    container: 'bg-emerald-50 border-emerald-200 text-emerald-950',
    iconWrap: 'text-[#059669]',
    cta: 'bg-[#059669] hover:bg-emerald-700 text-[#FFFFFF]',
    Icon: CheckCircle2
  }
};

export const StatusBanner: React.FC<StatusBannerProps> = ({
  variant = 'info',
  title,
  message,
  ctaLabel,
  onCta,
  dismissible = false,
  onDismiss,
  className
}) => {
  const style = VARIANT_STYLES[variant];
  const Icon = style.Icon;

  return (
    <div
      role="status"
      className={cn(
        'flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-lg border text-xs',
        style.container,
        className
      )}
    >
      <div className="flex items-start sm:items-center gap-2.5 min-w-0 flex-1">
        <Icon className={cn('w-4 h-4 shrink-0', style.iconWrap)} />
        <div className="min-w-0">
          {title && <span className="font-extrabold mr-1.5">{title}</span>}
          <span className="font-medium">{message}</span>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {ctaLabel && onCta && (
          <button
            type="button"
            onClick={onCta}
            className={cn('px-3 py-1.5 rounded-lg text-xs font-bold transition', style.cta)}
          >
            {ctaLabel}
          </button>
        )}
        {dismissible && onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss banner"
            className="p-1 rounded-lg opacity-70 hover:opacity-100 transition"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );
};
