import React from 'react';
import { motion, useReducedMotion } from 'motion/react';
import type { CollectionColor } from '../../types';
import { ICON_SPRING } from '../icons/types';

export interface TactileColorSpec {
  id: CollectionColor;
  label: string;
  back: string;
  frontTop: string;
  frontBottom: string;
  swatch: string;
}

export const TACTILE_FOLDER_PALETTE: TactileColorSpec[] = [
  { id: 'blue', label: 'Electric Blue', back: '#0034BD', frontTop: '#2563EB', frontBottom: '#0145F2', swatch: '#0145F2' },
  { id: 'coral', label: 'Coral Red', back: '#991B1B', frontTop: '#EF4444', frontBottom: '#DC2626', swatch: '#DC2626' },
  { id: 'tangerine', label: 'Tangerine', back: '#9A3412', frontTop: '#FB923C', frontBottom: '#EA580C', swatch: '#EA580C' },
  { id: 'rose', label: 'Rose Pink', back: '#9F1239', frontTop: '#F43F5E', frontBottom: '#E11D48', swatch: '#E11D48' },
  { id: 'amber', label: 'Marigold', back: '#92400E', frontTop: '#FBBF24', frontBottom: '#D97706', swatch: '#D97706' },
  { id: 'blush', label: 'Blush', back: '#9D174D', frontTop: '#F472B6', frontBottom: '#EC4899', swatch: '#EC4899' },
  { id: 'sand', label: 'Warm Sand', back: '#8F734D', frontTop: '#DEC7A3', frontBottom: '#C2A67D', swatch: '#C2A67D' },
  { id: 'emerald', label: 'Emerald', back: '#065F46', frontTop: '#34D399', frontBottom: '#059669', swatch: '#059669' },
  { id: 'teal', label: 'Ocean Teal', back: '#115E59', frontTop: '#2DD4BF', frontBottom: '#0D9488', swatch: '#0D9488' },
  { id: 'slate', label: 'Slate', back: '#334155', frontTop: '#94A3B8', frontBottom: '#64748B', swatch: '#64748B' }
];

const PALETTE_MAP = new Map<string, TactileColorSpec>(TACTILE_FOLDER_PALETTE.map((c) => [c.id, c]));

export function getTactileColorSpec(color?: CollectionColor | string | null): TactileColorSpec {
  return PALETTE_MAP.get(color || 'blue') || TACTILE_FOLDER_PALETTE[0];
}

export interface TactileFolderIconProps {
  color?: CollectionColor | string | null;
  variant?: 'mini' | 'card';
  size?: number;
  hovered?: boolean;
  dragOver?: boolean;
  className?: string;
}

export const TactileFolderIcon: React.FC<TactileFolderIconProps> = ({
  color = 'blue',
  variant = 'mini',
  size,
  hovered = false,
  dragOver = false,
  className
}) => {
  const spec = getTactileColorSpec(color);
  const reducedMotion = useReducedMotion();
  const uid = React.useId().replace(/:/g, '');
  const px = size ?? (variant === 'mini' ? 20 : 68);
  const peek = (hovered || dragOver) && !reducedMotion;

  if (variant === 'mini') {
    return (
      <svg
        width={px}
        height={px}
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className={className}
      >
        <defs>
          <linearGradient id={`mf-${uid}`} x1="12" y1="7" x2="12" y2="20" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={spec.frontTop} />
            <stop offset="100%" stopColor={spec.frontBottom} />
          </linearGradient>
        </defs>
        {/* Back tab plate */}
        <path
          d="M2.5 6.2C2.5 5.1 3.4 4.2 4.5 4.2H9.3C9.9 4.2 10.4 4.5 10.8 4.9L12.1 6.3H19.5C20.6 6.3 21.5 7.2 21.5 8.3V17.8C21.5 18.9 20.6 19.8 19.5 19.8H4.5C3.4 19.8 2.5 18.9 2.5 17.8V6.2Z"
          fill={spec.back}
        />
        {/* Inner paper strip */}
        <rect x="4.5" y="7.1" width="15" height="2.4" rx="1" fill="#FFFFFF" fillOpacity="0.88" />
        {/* Front tactile pocket */}
        <rect x="2.5" y="8.2" width="19" height="11.6" rx="2.3" fill={`url(#mf-${uid})`} />
        {/* Top inner highlight */}
        <path
          d="M4.5 8.8H19.5"
          stroke="#FFFFFF"
          strokeOpacity="0.32"
          strokeWidth="1"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  return (
    <svg
      width={px}
      height={Math.round(px * 0.85)}
      viewBox="0 0 80 68"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id={`cf-${uid}`} x1="40" y1="20" x2="40" y2="64" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={spec.frontTop} />
          <stop offset="100%" stopColor={spec.frontBottom} />
        </linearGradient>
      </defs>

      {/* Back tab plate */}
      <path
        d="M4 12C4 7.58 7.58 4 12 4H28.5C30.8 4 33 4.98 34.5 6.7L37.8 10.5H68C72.42 10.5 76 14.08 76 18.5V56C76 60.42 72.42 64 68 64H12C7.58 64 4 60.42 4 56V12Z"
        fill={spec.back}
      />

      {/* Peeking mini book-cover sheets */}
      <motion.g
        animate={peek ? { y: -5, rotate: -2 } : { y: 0, rotate: 0 }}
        transition={ICON_SPRING}
        style={{ transformOrigin: '28px 26px' }}
      >
        <rect x="13" y="13" width="26" height="20" rx="2.5" fill="#F8FAFC" stroke="#E2E8F0" strokeWidth="1" />
        <line x1="17" y1="18" x2="29" y2="18" stroke="#CBD5E1" strokeWidth="1.5" strokeLinecap="round" />
      </motion.g>
      <motion.g
        animate={peek ? { y: -7, rotate: 2 } : { y: 0, rotate: 0 }}
        transition={ICON_SPRING}
        style={{ transformOrigin: '52px 26px' }}
      >
        <rect x="38" y="11" width="29" height="22" rx="2.5" fill="#FFFFFF" stroke="#E2E8F0" strokeWidth="1" />
        <line x1="43" y1="16" x2="58" y2="16" stroke={spec.frontBottom} strokeOpacity="0.45" strokeWidth="1.6" strokeLinecap="round" />
      </motion.g>

      {/* Front tactile pocket */}
      <motion.g
        animate={peek ? { scaleY: 0.96, y: 1.5 } : { scaleY: 1, y: 0 }}
        transition={ICON_SPRING}
        style={{ transformOrigin: '40px 64px' }}
      >
        <rect x="4" y="20" width="72" height="44" rx="7.5" fill={`url(#cf-${uid})`} />
        <path
          d="M11 21.2H69"
          stroke="#FFFFFF"
          strokeOpacity="0.35"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </motion.g>
    </svg>
  );
};
