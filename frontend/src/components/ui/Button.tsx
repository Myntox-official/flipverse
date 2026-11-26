import React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/utils/cn';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 font-semibold rounded-lg transition-all duration-200 cursor-pointer disabled:opacity-50 disabled:pointer-events-none active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2] focus-visible:ring-offset-2',
  {
    variants: {
      variant: {
        primary: 'bg-[#0145F2] text-[#FFFFFF] hover:bg-[#0035C0] shadow-card',
        default: 'bg-[#0145F2] text-[#FFFFFF] hover:bg-[#0035C0] shadow-card',
        secondary: 'bg-[#FFFFFF] text-[#0A1128] border border-[#DCE3EC] hover:bg-[#E0E8FF] hover:border-[#0145F2]/30',
        outline: 'bg-[#FFFFFF] text-[#0A1128] border border-[#DCE3EC] hover:bg-[#EDF1F5]',
        ghost: 'bg-transparent text-[#5A657D] hover:bg-[#EDF1F5] hover:text-[#0A1128]',
        danger: 'bg-red-600 text-[#FFFFFF] hover:bg-red-700',
        destructive: 'bg-red-600 text-[#FFFFFF] hover:bg-red-700',
        link: 'text-[#0145F2] underline-offset-4 hover:underline'
      },
      size: {
        xs: 'px-2.5 py-1 text-xs',
        sm: 'px-3 py-1.5 text-xs',
        md: 'px-4 py-2 text-sm',
        default: 'px-4 py-2 text-sm',
        lg: 'px-6 py-3 text-base',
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
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = 'primary', size = 'md', isLoading = false, leftIcon, rightIcon, children, disabled, ...props }, ref) => {
    return (
      <button
        ref={ref}
        disabled={disabled || isLoading}
        className={cn(buttonVariants({ variant, size }), className)}
        {...props}
      >
        {isLoading ? (
          <span className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
        ) : leftIcon ? (
          <span className="shrink-0">{leftIcon}</span>
        ) : null}
        {children}
        {!isLoading && rightIcon ? <span className="shrink-0">{rightIcon}</span> : null}
      </button>
    );
  }
);

Button.displayName = 'Button';

export { buttonVariants };
