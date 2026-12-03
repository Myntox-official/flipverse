import React, { useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { cn } from '../../utils/cn';
import { ICON_SPRING } from './types';

export interface FlipverseLogoProps {
  variant?: 'full' | 'icon' | 'wordmark';
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
  onClick?: () => void;
}

const SIZE_MAP = {
  sm: {
    iconSize: 28,
    iconClass: 'w-7 h-7',
    textClass: 'text-lg',
    gapClass: 'gap-2'
  },
  md: {
    iconSize: 38,
    iconClass: 'w-9 h-9 sm:w-[38px] sm:h-[38px]',
    textClass: 'text-xl sm:text-[22px]',
    gapClass: 'gap-2.5'
  },
  lg: {
    iconSize: 48,
    iconClass: 'w-12 h-12',
    textClass: 'text-[26px]',
    gapClass: 'gap-3'
  },
  xl: {
    iconSize: 68,
    iconClass: 'w-[68px] h-[68px]',
    textClass: 'text-4xl',
    gapClass: 'gap-3.5'
  }
} as const;

export const FlipverseLogo: React.FC<FlipverseLogoProps> = ({
  variant = 'full',
  size = 'md',
  className,
  onClick
}) => {
  const spec = SIZE_MAP[size];
  const reducedMotion = useReducedMotion();
  const [hovered, setHovered] = useState(false);

  return (
    <div
      onClick={onClick}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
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
        <motion.svg
          width={spec.iconSize}
          height={spec.iconSize}
          viewBox="0 0 44 44"
          fill="none"
          aria-hidden="true"
          animate={hovered && !reducedMotion ? { scale: 1.04 } : { scale: 1 }}
          transition={ICON_SPRING}
          className={cn(spec.iconClass, 'shrink-0 drop-shadow-[0_4px_12px_rgba(1,69,242,0.28)]')}
        >
          <defs>
            <linearGradient id="fv-bg" x1="4" y1="2" x2="40" y2="42" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#1B5CFF" />
              <stop offset="100%" stopColor="#0145F2" />
            </linearGradient>
            <linearGradient id="fv-leaf" x1="22" y1="9" x2="34" y2="33" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FFFFFF" />
              <stop offset="100%" stopColor="#D6E2FF" />
            </linearGradient>
          </defs>

          <rect x="2" y="2" width="40" height="40" rx="10" fill="url(#fv-bg)" />
          <rect x="2.75" y="2.75" width="38.5" height="38.5" rx="9.25" stroke="#FFFFFF" strokeOpacity="0.18" strokeWidth="1.5" />

          {/* Back right cover */}
          <path
            d="M22 13.5L33 11.2C34.1 11 35 11.8 35 12.9V30.4C35 31.4 34.3 32.2 33.3 32.4L22 34.6V13.5Z"
            fill="#002CA3"
            fillOpacity="0.55"
          />

          {/* Static left page */}
          <path
            d="M9 12.6C9 11.5 9.9 10.7 11 10.9L21.2 13V34.6L10.7 32.5C9.7 32.3 9 31.4 9 30.4V12.6Z"
            fill="#FFFFFF"
          />
          <path
            d="M12.5 16.5L18.2 17.6M12.5 21.5L17 22.4"
            stroke="#0145F2"
            strokeWidth="2.1"
            strokeLinecap="round"
          />

          {/* Turning inner page leaf */}
          <motion.g
            style={{ transformOrigin: '22px 22px' }}
            animate={
              hovered && !reducedMotion
                ? { rotateY: -28, scaleX: 0.88, x: -0.5 }
                : { rotateY: 0, scaleX: 1, x: 0 }
            }
            transition={ICON_SPRING}
          >
            <path
              d="M22 13C25.9 9.7 30.2 9.4 33.2 11.2L31.4 28.4C28.4 27.3 25.1 28.6 22 31.8V13Z"
              fill="url(#fv-leaf)"
            />
            <path
              d="M28.2 9.9C30.1 10 31.8 10.4 33.2 11.2L30.1 15.6L28.2 9.9Z"
              fill="#0037C8"
            />
          </motion.g>
        </motion.svg>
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
