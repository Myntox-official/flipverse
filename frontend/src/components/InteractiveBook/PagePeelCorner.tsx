import React, { useId, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, BookOpen } from 'lucide-react';
import { cn } from '../../utils/cn';

export interface PagePeelCornerProps {

  side?: 'right' | 'left';

  isCover?: boolean;

  ariaLabel: string;

  onActivate: () => void;

  cardHovered?: boolean;

  cornerRadiusPx?: number;
  className?: string;
}

export const PagePeelCorner: React.FC<PagePeelCornerProps> = ({
  side = 'right',
  isCover = false,
  ariaLabel,
  onActivate,
  cardHovered = false,
  cornerRadiusPx = 8,
  className
}) => {
  const [cornerHovered, setCornerHovered] = useState(false);
  const [isPressed, setIsPressed] = useState(false);
  const [proximityBoost, setProximityBoost] = useState(0);
  const gradId = useId();

  const isRight = side === 'right';
  const basePeel = isCover ? 38 : 28;
  const targetPeel = isPressed
    ? basePeel + 24
    : cornerHovered
      ? basePeel + 20
      : cardHovered
        ? basePeel + 10 + proximityBoost
        : basePeel;

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const dx = isRight ? rect.right - e.clientX : e.clientX - rect.left;
    const dy = rect.bottom - e.clientY;
    const dist = Math.hypot(dx, dy);
    const normalized = Math.max(0, Math.min(1, 1 - dist / 88));
    setProximityBoost(Math.round(normalized * 6));
  };

  return (
    <div
      className={cn(
        'absolute bottom-0 z-20 pointer-events-none select-none',
        isRight ? 'right-0' : 'left-0',
        className
      )}
      style={{
        borderBottomRightRadius: isRight ? cornerRadiusPx : 0,
        borderBottomLeftRadius: !isRight ? cornerRadiusPx : 0
      }}
    >

      <motion.button
        type="button"
        aria-label={ariaLabel}
        onClick={(e) => {
          e.stopPropagation();
          onActivate();
        }}
        onPointerEnter={() => setCornerHovered(true)}
        onPointerLeave={() => {
          setCornerHovered(false);
          setIsPressed(false);
          setProximityBoost(0);
        }}
        onPointerMove={handlePointerMove}
        onPointerDown={() => setIsPressed(true)}
        onPointerUp={() => setIsPressed(false)}
        initial={false}
        animate={{
          width: targetPeel,
          height: targetPeel
        }}
        transition={{
          duration: 0.36,
          ease: [0.22, 1, 0.36, 1]
        }}
        className="pointer-events-auto relative block overflow-hidden focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2] focus-visible:shadow-[0_0_0_5px_#E0E8FF]"
        style={{
          borderBottomRightRadius: isRight ? cornerRadiusPx : 0,
          borderBottomLeftRadius: !isRight ? cornerRadiusPx : 0
        }}
      >

        <motion.div
          animate={
            cornerHovered || cardHovered || isPressed
              ? { scale: 1 }
              : { scale: [1, 1.06, 1] }
          }
          transition={
            cornerHovered || cardHovered || isPressed
              ? { duration: 0.2 }
              : { duration: 3.2, repeat: Infinity, ease: 'easeInOut' }
          }
          className="w-full h-full relative"
          style={{
            transformOrigin: isRight ? 'bottom right' : 'bottom left'
          }}
        >

          <div
            aria-hidden="true"
            className="absolute inset-0"
            style={{
              clipPath: isRight
                ? 'polygon(100% 0, 100% 100%, 0 100%)'
                : 'polygon(0 0, 0 100%, 100% 100%)',
              background: isRight
                ? 'linear-gradient(135deg, #DCE3EC 0%, #EDF1F5 52%, #FFFFFF 100%)'
                : 'linear-gradient(225deg, #DCE3EC 0%, #EDF1F5 52%, #FFFFFF 100%)',
              boxShadow: isRight
                ? 'inset 4px 4px 10px rgba(10, 17, 40, 0.22)'
                : 'inset -4px 4px 10px rgba(10, 17, 40, 0.22)'
            }}
          />

          <svg
            viewBox="0 0 100 100"
            aria-hidden="true"
            className="absolute inset-0 w-full h-full overflow-visible pointer-events-none"
            style={{
              transform: isRight ? undefined : 'scaleX(-1)'
            }}
          >
            <defs>
              <linearGradient id={`peel-under-${gradId}`} x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#FFFFFF" />
                <stop offset="58%" stopColor="#F3F7FF" />
                <stop offset="100%" stopColor="#E0E8FF" />
              </linearGradient>
              <linearGradient id={`peel-sheen-${gradId}`} x1="0%" y1="100%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="rgba(10, 17, 40, 0.22)" />
                <stop offset="35%" stopColor="rgba(10, 17, 40, 0.06)" />
                <stop offset="100%" stopColor="rgba(255, 255, 255, 0.9)" />
              </linearGradient>
              <filter id={`peel-shadow-${gradId}`} x="-25%" y="-25%" width="150%" height="150%">
                <feDropShadow dx="2" dy="3" stdDeviation="4" floodColor="#0A1128" floodOpacity="0.22" />
              </filter>
            </defs>

            <path
              d="M 100 0 C 78 6, 36 10, 18 18 C 10 36, 6 78, 0 100 L 100 0 Z"
              fill="rgba(10, 17, 40, 0.22)"
              transform="translate(2, 2)"
            />

            <path
              d="M 100 0 C 78 6, 34 10, 17 17 C 10 34, 6 78, 0 100 C 32 70, 70 32, 100 0 Z"
              fill={`url(#peel-under-${gradId})`}
              filter={`url(#peel-shadow-${gradId})`}
            />

            <path
              d="M 100 0 C 78 6, 34 10, 17 17 C 10 34, 6 78, 0 100"
              fill="none"
              stroke={`url(#peel-sheen-${gradId})`}
              strokeWidth="1.5"
            />
          </svg>
        </motion.div>
      </motion.button>

      {isCover && isRight && (
        <motion.button
          type="button"
          aria-label={ariaLabel}
          onClick={(e) => {
            e.stopPropagation();
            onActivate();
          }}
          onPointerEnter={() => setCornerHovered(true)}
          onPointerLeave={() => setCornerHovered(false)}
          animate={{
            right: targetPeel + 12
          }}
          transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
          className="pointer-events-auto absolute bottom-3.5 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#FFFFFF]/95 hover:bg-[#FFFFFF] text-[#0145F2] border border-[#FFFFFF] shadow-[0_6px_18px_rgba(10,17,40,0.22)] text-[10px] font-mono font-extrabold tracking-wider uppercase whitespace-nowrap transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2] focus-visible:shadow-[0_0_0_5px_#E0E8FF]"
        >
          <BookOpen className="w-3 h-3 shrink-0" />
          <span>OPEN</span>
          <motion.span
            animate={{ x: cornerHovered || cardHovered ? 2.5 : 0 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            className="inline-flex"
          >
            <ArrowRight className="w-3 h-3 shrink-0" />
          </motion.span>
        </motion.button>
      )}
    </div>
  );
};
