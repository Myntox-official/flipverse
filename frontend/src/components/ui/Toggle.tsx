import React from 'react';
import { motion } from 'framer-motion';
import { cn } from '../../utils/cn';

export interface ToggleProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  labelLeft?: React.ReactNode;
  labelRight?: React.ReactNode;
  badge?: React.ReactNode;
  ariaLabel?: string;
  size?: 'sm' | 'md';
  className?: string;
  disabled?: boolean;
}

export const Toggle: React.FC<ToggleProps> = ({
  checked,
  onChange,
  labelLeft,
  labelRight,
  badge,
  ariaLabel,
  size = 'md',
  className,
  disabled = false
}) => {
  const isSmall = size === 'sm';
  const travelX = isSmall ? 16 : 24;

  return (
    <div className={cn('inline-flex items-center gap-3 select-none', className)}>
      {labelLeft && (
        <button
          type="button"
          disabled={disabled}
          onClick={() => !disabled && onChange(false)}
          className={cn(
            'text-xs font-bold cursor-pointer transition-colors bg-transparent border-0 p-0 focus-visible:outline-none focus-visible:text-[#0145F2]',
            !checked ? 'text-[#0F172A]' : 'text-[#64748B] hover:text-[#0F172A]'
          )}
        >
          {labelLeft}
        </button>
      )}

      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn(
          'relative inline-flex shrink-0 cursor-pointer items-center rounded-full border transition-colors duration-200 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2] focus-visible:ring-offset-2 focus-visible:ring-offset-[#EDF1F5]',
          isSmall ? 'h-5 w-9 p-0.5' : 'h-7 w-[52px] p-1',
          checked
            ? 'bg-[#0145F2] border-[#0145F2] shadow-[inset_0_1px_2px_rgba(0,0,0,0.12)]'
            : 'bg-[#DCE3EC] border-slate-300/70 hover:bg-[#CBD5E1]',
          disabled && 'opacity-50 cursor-not-allowed'
        )}
      >
        <motion.span
          initial={false}
          animate={{ x: checked ? travelX : 0 }}
          whileTap={disabled ? undefined : { scale: 0.92 }}
          transition={{ type: 'spring', stiffness: 460, damping: 32, mass: 0.7 }}
          className={cn(
            'pointer-events-none block rounded-full bg-[#FFFFFF] shadow-[0_2px_6px_rgba(15,23,42,0.22)]',
            isSmall ? 'h-4 w-4' : 'h-5 w-5'
          )}
        />
      </button>

      {(labelRight || badge) && (
        <div
          onClick={() => !disabled && onChange(true)}
          className="flex items-center gap-2 cursor-pointer"
        >
          {labelRight && (
            <span
              className={cn(
                'text-xs font-bold transition-colors',
                checked ? 'text-[#0F172A]' : 'text-[#64748B] hover:text-[#0F172A]'
              )}
            >
              {labelRight}
            </span>
          )}
          {badge}
        </div>
      )}
    </div>
  );
};
