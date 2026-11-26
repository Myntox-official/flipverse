import React from 'react';
import { cn } from '../../utils/cn';
import { ScrollReveal } from '../motion/ScrollReveal';

export interface SectionContainerProps extends Omit<React.HTMLAttributes<HTMLElement>, 'title'> {
  as?: 'section' | 'div';
  id?: string;
  badge?: React.ReactNode;
  title?: React.ReactNode;
  description?: React.ReactNode;
  align?: 'center' | 'left';
  containerClassName?: string;
}

export const SectionContainer: React.FC<SectionContainerProps> = ({
  as: Component = 'section',
  id,
  badge,
  title,
  description,
  align = 'center',
  className,
  containerClassName,
  children,
  ...props
}) => {
  const hasHeader = Boolean(badge || title || description);

  return (
    <Component id={id} className={cn('scroll-mt-24 py-16 sm:py-20 lg:py-24 relative', className)} {...props}>
      <div className={cn('max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 xl:px-12', containerClassName)}>
        {hasHeader && (
          <ScrollReveal
            direction="up"
            durationMs={580}
            className={cn(
              'mb-12 sm:mb-14 space-y-3',
              align === 'center' ? 'text-center max-w-3xl mx-auto' : 'text-left max-w-2xl'
            )}
          >
            {badge && <div>{badge}</div>}
            {title && (
              <h2 className="text-3xl sm:text-4xl lg:text-[42px] font-extrabold text-[#0F172A] tracking-tight leading-[1.15]">
                {title}
              </h2>
            )}
            {description && (
              <p className="text-sm sm:text-base text-[#475569] leading-relaxed max-w-2xl mx-auto">
                {description}
              </p>
            )}
          </ScrollReveal>
        )}
        {children}
      </div>
    </Component>
  );
};
