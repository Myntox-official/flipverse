import React from 'react';
import { cn } from '../../utils/cn';

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: 'default' | 'glass' | 'bordered' | 'elevated' | 'subtle';
  interactive?: boolean;
}

export const Card: React.FC<CardProps> = ({
  variant = 'default',
  interactive = false,
  children,
  className,
  ...props
}) => {
  const baseClasses = 'rounded-lg transition-all duration-200';

  const variantClasses = {
    default: 'bg-[#FFFFFF] border border-[#DCE3EC] shadow-card',
    glass: 'bg-[#FFFFFF]/95 backdrop-blur-xl border border-[#DCE3EC] shadow-card',
    bordered: 'bg-[#FFFFFF] border border-[#DCE3EC]',
    elevated: 'bg-[#FFFFFF] border border-[#DCE3EC] shadow-card',
    subtle: 'bg-[#EDF1F5] border border-[#DCE3EC]'
  };

  const interactiveClasses = interactive
    ? 'hover:-translate-y-1 hover:shadow-card-hover hover:border-[#0145F2]/40 cursor-pointer'
    : '';

  return (
    <div className={cn(baseClasses, variantClasses[variant], interactiveClasses, className)} {...props}>
      {children}
    </div>
  );
};
