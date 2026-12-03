import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import type { PaperFinish, PaperHardness, ReadingDirection } from '../../types';

export interface PageCurlCanvasProps {
  enabled: boolean;
  canGoPrev: boolean;
  canGoNext: boolean;
  readingDirection?: ReadingDirection;
  paperHardness?: PaperHardness;
  paperFinish?: PaperFinish;
  onPrevSpread?: () => void;
  onNextSpread?: () => void;
}

/**
 * Interactive corner-peek & pointer-drag cylindrical curl overlay.
 * Follows pointer drag progress t in [0, 1] from any corner and renders
 * dynamic cast shadow, fold crease highlight, and paper-finish specular sheen.
 */
export const PageCurlCanvas: React.FC<PageCurlCanvasProps> = ({
  enabled,
  canGoPrev,
  canGoNext,
  readingDirection = 'ltr',
  paperHardness = 'medium',
  paperFinish = 'satin',
  onPrevSpread,
  onNextSpread
}) => {
  const prefersReduced = Boolean(useReducedMotion());
  const containerRef = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const [hoverSide, setHoverSide] = useState<'left' | 'right' | null>(null);
  const [dragState, setDragState] = useState<{
    side: 'left' | 'right';
    progress: number;
    startX: number;
    startTime: number;
  } | null>(null);

  const handlePointerDown = useCallback(
    (side: 'left' | 'right', e: React.PointerEvent) => {
      if (!enabled || prefersReduced) return;
      const canTrigger =
        readingDirection === 'rtl'
          ? side === 'left'
            ? canGoNext
            : canGoPrev
          : side === 'right'
            ? canGoNext
            : canGoPrev;
      if (!canTrigger) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      setDragState({
        side,
        progress: 0.04,
        startX: e.clientX,
        startTime: performance.now()
      });
    },
    [canGoNext, canGoPrev, enabled, prefersReduced, readingDirection]
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent) => {
      if (!dragState || !containerRef.current) return;
      const clientX = e.clientX;
      const width = Math.max(240, containerRef.current.clientWidth);
      const deltaX =
        dragState.side === 'right' ? dragState.startX - clientX : clientX - dragState.startX;
      const raw = Math.max(0, Math.min(1, deltaX / (width * 0.65)));
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        setDragState((prev) => (prev ? { ...prev, progress: raw } : null));
      });
    },
    [dragState]
  );

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const handlePointerUp = useCallback(
    (e: React.PointerEvent) => {
      if (!dragState) return;
      const elapsed = Math.max(16, performance.now() - dragState.startTime);
      const velocity = dragState.progress / (elapsed / 1000);
      const shouldTurn = dragState.progress > 0.24 || velocity > 0.85;
      const side = dragState.side;
      setDragState(null);
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      if (shouldTurn) {
        if (readingDirection === 'rtl') {
          if (side === 'left') onNextSpread?.();
          else onPrevSpread?.();
        } else {
          if (side === 'right') onNextSpread?.();
          else onPrevSpread?.();
        }
      }
    },
    [dragState, onNextSpread, onPrevSpread, readingDirection]
  );

  useEffect(() => {
    if (!enabled) {
      setDragState(null);
      setHoverSide(null);
    }
  }, [enabled]);

  if (!enabled || prefersReduced) return null;

  const bendScale = paperHardness === 'soft' ? 1.15 : paperHardness === 'stiff' ? 0.65 : 0.9;
  const sheenOpacity = paperFinish === 'glossy' ? 0.42 : paperFinish === 'matte' ? 0.08 : 0.22;

  const rightActive = readingDirection === 'rtl' ? canGoPrev : canGoNext;
  const leftActive = readingDirection === 'rtl' ? canGoNext : canGoPrev;

  const renderCornerCurl = (side: 'left' | 'right') => {
    const isDraggingThis = dragState?.side === side;
    const isHoveredThis = hoverSide === side && !dragState;
    const t = isDraggingThis ? dragState.progress : isHoveredThis ? 0.08 : 0;
    if (t <= 0) return null;

    const curlWidthPct = Math.min(48, (8 + t * 44) * bendScale);
    const shadowAlpha = Math.min(0.45, 0.12 + t * 0.36);

    return (
      <div
        className="absolute inset-0 pointer-events-none overflow-hidden rounded-lg z-30"
        aria-hidden="true"
      >
        {/* Dynamic cast shadow across underlying sheet */}
        <motion.div
          initial={false}
          animate={{ opacity: shadowAlpha }}
          transition={{ duration: 0.08 }}
          className="absolute top-0 bottom-0"
          style={{
            [side]: 0,
            width: `${curlWidthPct * 1.45}%`,
            background:
              side === 'right'
                ? 'linear-gradient(to left, rgba(15,23,42,0.34) 0%, rgba(15,23,42,0.12) 48%, transparent 100%)'
                : 'linear-gradient(to right, rgba(15,23,42,0.34) 0%, rgba(15,23,42,0.12) 48%, transparent 100%)'
          }}
        />
        {/* Cylindrical fold highlight + specular sheen */}
        <motion.div
          initial={false}
          animate={{
            width: `${curlWidthPct}%`,
            skewY: side === 'right' ? -2.2 * bendScale : 2.2 * bendScale
          }}
          transition={{ type: 'spring', stiffness: 420, damping: 32 }}
          className="absolute bottom-0 h-full border-slate-200/80"
          style={{
            [side]: 0,
            background:
              side === 'right'
                ? `linear-gradient(115deg, rgba(255,255,255,${0.9 + sheenOpacity * 0.1}) 0%, rgba(241,245,249,0.92) 60%, rgba(203,213,225,0.85) 100%)`
                : `linear-gradient(245deg, rgba(255,255,255,${0.9 + sheenOpacity * 0.1}) 0%, rgba(241,245,249,0.92) 60%, rgba(203,213,225,0.85) 100%)`,
            boxShadow:
              side === 'right'
                ? `-8px 0 22px rgba(15,23,42,${0.18 + t * 0.15})`
                : `8px 0 22px rgba(15,23,42,${0.18 + t * 0.15})`
          }}
        />
      </div>
    );
  };

  return (
    <div ref={containerRef} className="absolute inset-0 pointer-events-none z-30">
      {renderCornerCurl('left')}
      {renderCornerCurl('right')}

      {/* Left corner grab zone */}
      {leftActive && (
        <div
          className="absolute top-0 bottom-0 left-0 w-10 sm:w-14 pointer-events-auto cursor-grab active:cursor-grabbing"
          onMouseEnter={() => setHoverSide('left')}
          onMouseLeave={() => setHoverSide((prev) => (prev === 'left' ? null : prev))}
          onPointerDown={(e) => handlePointerDown('left', e)}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          aria-hidden="true"
        />
      )}

      {/* Right corner grab zone */}
      {rightActive && (
        <div
          className="absolute top-0 bottom-0 right-0 w-10 sm:w-14 pointer-events-auto cursor-grab active:cursor-grabbing"
          onMouseEnter={() => setHoverSide('right')}
          onMouseLeave={() => setHoverSide((prev) => (prev === 'right' ? null : prev))}
          onPointerDown={(e) => handlePointerDown('right', e)}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          aria-hidden="true"
        />
      )}
    </div>
  );
};
