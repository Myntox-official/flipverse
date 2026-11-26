import React from 'react';
import { motion } from 'framer-motion';
import { cn } from '../../utils/cn';

export interface ToggleProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  labelLeft?: React.ReactNode;
  labelRight?: React.ReactNode;
  badge?: React.ReactNode;
  className?: string;
  disabled?: boolean;
}

export const Toggle: React.FC<ToggleProps> = ({
  checked,
  onChange,
  labelLeft,
  labelRight,
  badge,
  className,
  disabled = false
}) => {
  return (
    <div className={cn('inline-flex items-center gap-3 select-none', className)}>
      {labelLeft && (
        <span
          onClick={() => !disabled && onChange(false)}
          className={cn(
            'text-xs font-bold cursor-pointer transition-colors',
            !checked ? 'text-[#0A1128]' : 'text-[#5A657D] hover:text-[#0A1128]'
          )}
        >
          {labelLeft}
        </span>
      )}

      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn(
          'relative inline-flex h-7 w-14 shrink-0 cursor-pointer rounded-lg p-1 transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-[#0145F2] focus:ring-offset-2 focus:ring-offset-[#EDF1F5]',
          checked ? 'bg-[#0145F2]' : 'bg-[#DCE3EC] hover:bg-[#5A657D]/40',
          disabled && 'opacity-50 cursor-not-allowed'
        )}
      >
        <motion.span
          layout
          transition={{ type: 'spring', stiffness: 500, damping: 30 }}
          className={cn(
            'pointer-events-none inline-block h-5 w-5 rounded-lg bg-[#FFFFFF] shadow-card',
            checked ? 'translate-x-7' : 'translate-x-0'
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
                checked ? 'text-[#0A1128]' : 'text-[#5A657D] hover:text-[#0A1128]'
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
