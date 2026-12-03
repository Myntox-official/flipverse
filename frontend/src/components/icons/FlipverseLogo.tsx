import React from 'react';
import { cn } from '../../utils/cn';
import { FlipverseAnimatedLogo, useAnimatedIcon } from './motion-icon-kit';

export interface FlipverseLogoProps {
  variant?: 'full' | 'icon' | 'wordmark';
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
  onClick?: () => void;
}

const SIZE_MAP = {
  sm: { iconSize: 28, textClass: 'text-lg', gapClass: 'gap-2' },
  md: { iconSize: 36, textClass: 'text-xl sm:text-[22px]', gapClass: 'gap-2.5' },
  lg: { iconSize: 48, textClass: 'text-[26px]', gapClass: 'gap-3' },
  xl: { iconSize: 68, textClass: 'text-4xl', gapClass: 'gap-3.5' }
} as const;

export const FlipverseLogo: React.FC<FlipverseLogoProps> = ({
  variant = 'full',
  size = 'md',
  className,
  onClick
}) => {
  const spec = SIZE_MAP[size];
  const { iconRef, bindParent } = useAnimatedIcon();

  return (
    <div
      onClick={onClick}
      {...bindParent}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={
        onClick
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onClick();
              }
            }
          : undefined
      }
      aria-label="Flipverse Home"
      className={cn(
        'inline-flex items-center select-none group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2] rounded-lg',
        spec.gapClass,
        onClick && 'cursor-pointer',
        className
      )}
    >
      {variant !== 'wordmark' && (
        <FlipverseAnimatedLogo ref={iconRef} size={spec.iconSize} />
      )}

      {variant !== 'icon' && (
        <span className={cn('font-display font-extrabold tracking-[-0.03em] leading-none flex items-baseline', spec.textClass)}>
          <span className="text-[#0F172A]">Flip</span>
          <span className="text-[#0145F2]">verse</span>
        </span>
      )}
    </div>
  );
};
