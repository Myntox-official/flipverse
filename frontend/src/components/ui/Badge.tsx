import React from 'react';
import { cn } from '../../utils/cn';

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: 'default' | 'primary' | 'success' | 'warning' | 'glass';
  size?: 'sm' | 'md';
  icon?: React.ReactNode;
}

export const Badge: React.FC<BadgeProps> = ({
  variant = 'default',
  size = 'md',
  icon,
  children,
  className,
  ...props
}) => {
  const baseClasses = 'inline-flex items-center font-medium tracking-tight rounded-lg transition-colors';

  const variantClasses = {
    default: 'bg-[#FFFFFF] text-[#5A657D] border border-[#DCE3EC]',
    primary: 'bg-[#E0E8FF] text-[#0145F2] border border-[#0145F2]/15',
    success: 'bg-[#E0E8FF] text-[#0145F2] border border-[#0145F2]/20',
    warning: 'bg-[#E0E8FF] text-[#0035C0] border border-[#0145F2]/25',
    glass: 'bg-[#FFFFFF]/95 text-[#0A1128] border border-[#DCE3EC] backdrop-blur-md'
  };

  const sizeClasses = {
    sm: 'text-[10px] px-2.5 py-0.5 gap-1',
    md: 'text-xs px-3 py-1 gap-1.5'
  };

  return (
    <span className={cn(baseClasses, variantClasses[variant], sizeClasses[size], className)} {...props}>
      {icon && <span className="flex-shrink-0">{icon}</span>}
      <span>{children}</span>
    </span>
  );
};
