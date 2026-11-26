import React from 'react';
import { cn } from '../../utils/cn';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  helperText?: string;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ label, error, helperText, leftIcon, rightIcon, className, id, ...props }, ref) => {
    const inputId = id || React.useId();

    return (
      <div className="w-full space-y-1.5">
        {label && (
          <label htmlFor={inputId} className="block text-xs font-semibold text-[#0A1128]">
            {label}
          </label>
        )}

        <div className="relative rounded-lg">
          {leftIcon && (
            <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-[#5A657D]">
              {leftIcon}
            </div>
          )}

          <input
            ref={ref}
            id={inputId}
            className={cn(
              'block w-full min-h-[44px] rounded-lg border bg-[#FFFFFF] px-4 py-2.5 text-xs sm:text-sm text-[#0A1128] placeholder:text-[#5A657D] transition-all focus:outline-none focus:border-[#0145F2] focus:ring-4 focus:ring-[#E0E8FF]',
              leftIcon && 'pl-10',
              rightIcon && 'pr-10',
              error
                ? 'border-red-400 text-red-900 focus:ring-red-100 focus:border-red-600'
                : 'border-[#DCE3EC] hover:border-[#0145F2]/50',
              className
            )}
            {...props}
          />

          {rightIcon && (
            <div className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-[#5A657D]">
              {rightIcon}
            </div>
          )}
        </div>

        {error ? (
          <p className="text-xs text-red-700 font-medium">{error}</p>
        ) : helperText ? (
          <p className="text-xs text-[#5A657D]">{helperText}</p>
        ) : null}
      </div>
    );
  }
);

Input.displayName = 'Input';
