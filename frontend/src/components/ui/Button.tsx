import React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { Loader2 } from 'lucide-react';
import { cn } from '@/utils/cn';

const buttonVariants = cva(
  'relative inline-flex items-center justify-center gap-2 font-semibold rounded-lg select-none cursor-pointer transition-[background-color,border-color,color,box-shadow,transform,opacity] duration-150 ease-out active:scale-[0.98] disabled:opacity-50 disabled:pointer-events-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2] focus-visible:ring-offset-2',
  {
    variants: {
      variant: {
        primary:
          'bg-[#0145F2] text-[#FFFFFF] hover:bg-[#0035C0] shadow-[0_1px_2px_rgba(1,69,242,0.28),inset_0_1px_0_rgba(255,255,255,0.16)] hover:shadow-[0_6px_18px_-4px_rgba(1,69,242,0.38),inset_0_1px_0_rgba(255,255,255,0.2)]',
        default:
          'bg-[#0145F2] text-[#FFFFFF] hover:bg-[#0035C0] shadow-[0_1px_2px_rgba(1,69,242,0.28),inset_0_1px_0_rgba(255,255,255,0.16)] hover:shadow-[0_6px_18px_-4px_rgba(1,69,242,0.38),inset_0_1px_0_rgba(255,255,255,0.2)]',
        secondary:
          'bg-[#FFFFFF] text-[#0A1128] border border-[#DCE3EC] shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:bg-[#EEF3FF] hover:border-[#0145F2]/35 hover:text-[#0145F2]',
        outline:
          'bg-[#FFFFFF] text-[#0A1128] border border-[#DCE3EC] shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:bg-[#F8FAFC] hover:border-[#94A3B8]',
        ghost:
          'bg-transparent text-[#475569] hover:bg-[#EDF1F5] hover:text-[#0A1128]',
        danger:
          'bg-[#E11D48] text-[#FFFFFF] hover:bg-[#BE123C] shadow-[0_1px_2px_rgba(225,29,72,0.25),inset_0_1px_0_rgba(255,255,255,0.14)] hover:shadow-[0_6px_16px_-4px_rgba(225,29,72,0.35)]',
        destructive:
          'bg-[#E11D48] text-[#FFFFFF] hover:bg-[#BE123C] shadow-[0_1px_2px_rgba(225,29,72,0.25),inset_0_1px_0_rgba(255,255,255,0.14)] hover:shadow-[0_6px_16px_-4px_rgba(225,29,72,0.35)]',
        link: 'text-[#0145F2] underline-offset-4 hover:underline active:scale-100'
      },
      size: {
        xs: 'px-2.5 py-1 text-xs min-h-7',
        sm: 'px-3 py-1.5 text-xs min-h-8',
        md: 'px-4 py-2 text-sm min-h-10',
        default: 'px-4 py-2 text-sm min-h-10',
        lg: 'px-6 py-3 text-base min-h-12',
        icon: 'h-9 w-9 p-0'
      }
    },
    defaultVariants: {
      variant: 'primary',
      size: 'md'
    }
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  isLoading?: boolean;
  loadingText?: string;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      className,
      variant = 'primary',
      size = 'md',
      type = 'button',
      isLoading = false,
      loadingText,
      leftIcon,
      rightIcon,
      children,
      disabled,
      ...props
    },
    ref
  ) => {
    return (
      <button
        ref={ref}
        type={type}
        disabled={disabled || isLoading}
        aria-busy={isLoading || undefined}
        className={cn(buttonVariants({ variant, size }), className)}
        {...props}
      >
        {isLoading ? (
          <Loader2 className="w-4 h-4 shrink-0 animate-spin" strokeWidth={1.75} aria-hidden="true" />
        ) : leftIcon ? (
          <span className="shrink-0 inline-flex items-center" aria-hidden="true">
            {leftIcon}
          </span>
        ) : null}
        <span>{isLoading && loadingText ? loadingText : children}</span>
        {!isLoading && rightIcon ? (
          <span className="shrink-0 inline-flex items-center" aria-hidden="true">
            {rightIcon}
          </span>
        ) : null}
      </button>
    );
  }
);

Button.displayName = 'Button';