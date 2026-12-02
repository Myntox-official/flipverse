import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import type { PageEffectMode } from '../../types';

export interface PageTurnAnimationState {
  id: number;
  direction: 'next' | 'prev';
  targetPage: number;
  fromLeft: number | null;
  fromRight: number | null;
  toLeft: number | null;
  toRight: number | null;
  turningFront: number | null;
  turningBack: number | null;
}

export interface BookPageTurnStageProps {
  effectMode: PageEffectMode | 'fade' | 'webgl';
  flipSpeedMs: number;
  hardCover: boolean;
  shadows?: boolean;
  isSinglePage: boolean;
  currentPage: number;
  currentLeft: number | null;
  currentRight: number | null;
  flipAnim: PageTurnAnimationState | null;
  slideDirection: 'next' | 'prev';
  transitionKey: string | number;
  canGoPrev?: boolean;
  canGoNext?: boolean;
  onPrevSpread?: () => void;
  onNextSpread?: () => void;
  onFlipComplete?: (id: number, targetPage: number) => void;
  renderPage: (
    pageNum: number | null,
    side: 'left' | 'right' | 'single',
    isTurningSheet?: boolean
  ) => React.ReactNode;
}

function getTransitionVariants(mode: PageEffectMode | 'fade' | 'webgl', isSinglePage: boolean) {
  if (isSinglePage || mode === 'onepage') {
    return {
      initial: (dir: 'next' | 'prev') =>
        dir === 'next'
          ? { opacity: 0.85, scale: 0.985, rotateY: 0, x: 10, zIndex: 10 }
          : { opacity: 0, rotateY: -95, skewY: -2, transformOrigin: 'left center', x: -8, zIndex: 30 },
      animate: {
        opacity: 1,
        scale: 1,
        rotateY: 0,
        skewY: 0,
        x: 0,
        zIndex: 20,
        transformOrigin: 'left center'
      },
      exit: (dir: 'next' | 'prev') =>
        dir === 'next'
          ? { opacity: 0, rotateY: -105, skewY: 2.5, transformOrigin: 'left center', x: -12, zIndex: 30 }
          : { opacity: 0, scale: 0.97, rotateY: 0, x: 14, zIndex: 10 }
    };
  }

  if (mode === 'slider') {
    return {
      initial: (dir: 'next' | 'prev') => ({
        opacity: 0.25,
        x: dir === 'next' ? '34%' : '-34%',
        scale: 0.98
      }),
      animate: { opacity: 1, x: '0%', scale: 1 },
      exit: (dir: 'next' | 'prev') => ({
        opacity: 0.15,
        x: dir === 'next' ? '-34%' : '34%',
        scale: 0.98
      })
    };
  }

  if (mode === 'coverflow') {
    return {
      initial: (dir: 'next' | 'prev') => ({
        opacity: 0,
        x: dir === 'next' ? '42%' : '-42%',
        rotateY: dir === 'next' ? -32 : 32,
        scale: 0.84
      }),
      animate: { opacity: 1, x: '0%', rotateY: 0, scale: 1 },
      exit: (dir: 'next' | 'prev') => ({
        opacity: 0,
        x: dir === 'next' ? '-42%' : '42%',
        rotateY: dir === 'next' ? 32 : -32,
        scale: 0.84
      })
    };
  }

  if (mode === 'cards') {
    return {
      initial: (dir: 'next' | 'prev') => ({
        opacity: 0.5,
        y: 18,
        x: dir === 'next' ? 24 : -24,
        scale: 0.93,
        rotateZ: dir === 'next' ? 2.5 : -2.5
      }),
      animate: { opacity: 1, y: 0, x: 0, scale: 1, rotateZ: 0 },
      exit: (dir: 'next' | 'prev') => ({
        opacity: 0,
        x: dir === 'next' ? '-28%' : '28%',
        y: -12,
        rotateZ: dir === 'next' ? -5.5 : 5.5,
        scale: 0.9
      })
    };
  }

  return {
    initial: { opacity: 0, scale: 0.985 },
    animate: { opacity: 1, scale: 1 },
    exit: { opacity: 0, scale: 0.985 }
  };
}

export const BookPageTurnStage: React.FC<BookPageTurnStageProps> = ({
  effectMode,
  flipSpeedMs,
  hardCover,
  shadows = true,
  isSinglePage,
  currentPage,
  currentLeft,
  currentRight,
  flipAnim,
  slideDirection,
  transitionKey,
  canGoPrev = false,
  canGoNext = false,
  onPrevSpread,
  onNextSpread,
  onFlipComplete,
  renderPage
}) => {
  const safeSpeedMs = Math.max(150, Math.min(2000, flipSpeedMs || 620));
  const durationSec = safeSpeedMs / 1000;
  const uses3DLeafTurn =
    !isSinglePage &&
    (effectMode === 'magazine' ||
      effectMode === 'book' ||
      effectMode === 'album' ||
      effectMode === 'webgl');

  const frameStyleClass =
    hardCover && (effectMode === 'book' || effectMode === 'album')
      ? 'book-hardcover-frame rounded-lg'
      : shadows
        ? effectMode === 'album'
          ? 'shadow-[0_24px_60px_rgba(10,17,40,0.18)] rounded-xl'
          : 'book-paper-stack rounded-lg'
        : 'rounded-lg border border-[#DCE3EC]';

  if (uses3DLeafTurn && flipAnim) {
    const isNext = flipAnim.direction === 'next';
    const isSoftPaper = effectMode === 'magazine' || effectMode === 'album';
    const turnEase =
      effectMode === 'book'
        ? ([0.26, 0.86, 0.3, 1] as const)
        : effectMode === 'album'
          ? ([0.22, 0.9, 0.32, 1] as const)
          : ([0.25, 0.92, 0.32, 1] as const);
    const flexApex = isSoftPaper ? (isNext ? -2.4 : 2.4) : isNext ? -0.9 : 0.9;

    return (
      <div
        className={`relative w-full h-full flex ${frameStyleClass}`}
        style={{ transformStyle: 'preserve-3d', perspective: '2400px' }}
      >
        <div className="w-1/2 h-full relative" style={{ transformStyle: 'preserve-3d' }}>
          {renderPage(isNext ? flipAnim.fromLeft : flipAnim.toLeft, 'left')}
          <motion.div
            className="absolute inset-0 pointer-events-none rounded-l-lg"
            initial={{ opacity: isNext ? 0 : 0.65 }}
            animate={{ opacity: isNext ? 0.35 : 0 }}
            transition={{ duration: durationSec, ease: turnEase }}
            style={{
              background:
                'linear-gradient(to left, rgba(10,17,40,0.38) 0%, rgba(10,17,40,0.14) 32%, transparent 82%)'
            }}
          />
          {!isNext && (
            <motion.div
              className="absolute top-0 bottom-0 right-0 pointer-events-none rounded-l-lg"
              initial={{ width: '78%', opacity: 0.7 }}
              animate={{ width: '0%', opacity: 0 }}
              transition={{ duration: durationSec, ease: turnEase }}
              style={{
                background:
                  'linear-gradient(to left, rgba(10,17,40,0.28) 0%, rgba(10,17,40,0.08) 55%, transparent 100%)'
              }}
            />
          )}
        </div>

        <div className="w-1/2 h-full relative" style={{ transformStyle: 'preserve-3d' }}>
          {renderPage(isNext ? flipAnim.toRight : flipAnim.fromRight, 'right')}
          <motion.div
            className="absolute inset-0 pointer-events-none rounded-r-lg"
            initial={{ opacity: isNext ? 0.65 : 0 }}
            animate={{ opacity: isNext ? 0 : 0.35 }}
            transition={{ duration: durationSec, ease: turnEase }}
            style={{
              background:
                'linear-gradient(to right, rgba(10,17,40,0.38) 0%, rgba(10,17,40,0.14) 32%, transparent 82%)'
            }}
          />
          {isNext && (
            <motion.div
              className="absolute top-0 bottom-0 left-0 pointer-events-none rounded-r-lg"
              initial={{ width: '78%', opacity: 0.7 }}
              animate={{ width: '0%', opacity: 0 }}
              transition={{ duration: durationSec, ease: turnEase }}
              style={{
                background:
                  'linear-gradient(to right, rgba(10,17,40,0.28) 0%, rgba(10,17,40,0.08) 55%, transparent 100%)'
              }}
            />
          )}
        </div>

        <div
          className={`absolute top-0 bottom-0 left-1/2 -translate-x-1/2 z-20 pointer-events-none ${
            effectMode === 'book'
              ? 'w-5 bg-gradient-to-r from-black/15 via-black/5 to-black/15'
              : 'w-2 bg-gradient-to-r from-black/10 via-transparent to-black/10'
          }`}
        />

        <motion.div
          key={flipAnim.id}
          className="absolute top-0 bottom-0 w-1/2 z-40"
          style={{
            left: isNext ? '50%' : '0%',
            transformOrigin: isNext ? 'left center' : 'right center',
            transformStyle: 'preserve-3d',
            willChange: 'transform'
          }}
          initial={{ rotateY: 0, scale: 1, skewY: 0 }}
          animate={{
            rotateY: isNext ? -180 : 180,
            scale: [1, 1.032, 1],
            skewY: [0, flexApex, 0]
          }}
          transition={{ duration: durationSec, ease: turnEase, times: [0, 0.48, 1] }}
          onAnimationComplete={() => onFlipComplete?.(flipAnim.id, flipAnim.targetPage)}
        >
          <div
            className="absolute inset-0 w-full h-full overflow-hidden rounded-lg bg-white"
            style={{
              backfaceVisibility: 'hidden',
              WebkitBackfaceVisibility: 'hidden',
              boxShadow: '0 16px 40px rgba(10, 17, 40, 0.24)'
            }}
          >
            {renderPage(flipAnim.turningFront, isNext ? 'right' : 'left', true)}
            <motion.div
              className="absolute inset-0 pointer-events-none"
              initial={{ opacity: 0.05 }}
              animate={{ opacity: [0.05, 0.62, 0.3] }}
              transition={{ duration: durationSec * 0.65, ease: 'easeInOut' }}
              style={{
                background: isNext
                  ? 'linear-gradient(to left, rgba(255,255,255,0.52) 0%, rgba(10,17,40,0.06) 44%, rgba(10,17,40,0.34) 100%)'
                  : 'linear-gradient(to right, rgba(255,255,255,0.52) 0%, rgba(10,17,40,0.06) 44%, rgba(10,17,40,0.34) 100%)'
              }}
            />
          </div>

          <div
            className="absolute inset-0 w-full h-full overflow-hidden rounded-lg bg-white"
            style={{
              backfaceVisibility: 'hidden',
              WebkitBackfaceVisibility: 'hidden',
              transform: 'rotateY(180deg)',
              boxShadow: '0 16px 40px rgba(10, 17, 40, 0.24)'
            }}
          >
            {renderPage(flipAnim.turningBack, isNext ? 'left' : 'right', true)}
            <motion.div
              className="absolute inset-0 pointer-events-none"
              initial={{ opacity: 0.58 }}
              animate={{ opacity: 0.03 }}
              transition={{ duration: durationSec, ease: turnEase }}
              style={{
                background: isNext
                  ? 'linear-gradient(to right, rgba(255,255,255,0.44) 0%, rgba(10,17,40,0.05) 48%, rgba(10,17,40,0.28) 100%)'
                  : 'linear-gradient(to left, rgba(255,255,255,0.44) 0%, rgba(10,17,40,0.05) 48%, rgba(10,17,40,0.28) 100%)'
              }}
            />
          </div>
        </motion.div>
      </div>
    );
  }

  if (uses3DLeafTurn) {
    return (
      <div
        className={`relative w-full h-full flex ${frameStyleClass}`}
        style={{ transformStyle: 'preserve-3d', perspective: '2400px' }}
      >
        <div
          onClick={onPrevSpread ? () => canGoPrev && onPrevSpread() : undefined}
          className={`w-1/2 h-full relative ${onPrevSpread && canGoPrev ? 'cursor-pointer' : ''}`}
          title={onPrevSpread && canGoPrev ? 'Click left page to flip back' : ''}
        >
          {renderPage(currentLeft, 'left')}
          <div className="absolute top-0 right-0 bottom-0 w-9 bg-gradient-to-l from-[#0A1128]/[0.11] via-[#0A1128]/[0.03] to-transparent pointer-events-none" />
        </div>

        <div
          className={`absolute top-0 bottom-0 left-1/2 -translate-x-1/2 z-20 pointer-events-none ${
            effectMode === 'book'
              ? 'w-4 bg-gradient-to-r from-black/12 via-black/4 to-black/12'
              : 'w-[2px] bg-[#CBD5E1]/80'
          }`}
        />

        <div
          onClick={onNextSpread ? () => canGoNext && onNextSpread() : undefined}
          className={`w-1/2 h-full relative ${onNextSpread && canGoNext ? 'cursor-pointer' : ''}`}
          title={onNextSpread && canGoNext ? 'Click right page to flip next' : ''}
        >
          {renderPage(currentRight, 'right')}
          <div className="absolute top-0 left-0 bottom-0 w-9 bg-gradient-to-r from-[#0A1128]/[0.11] via-[#0A1128]/[0.03] to-transparent pointer-events-none" />
        </div>
      </div>
    );
  }

  const variants = getTransitionVariants(effectMode, isSinglePage);
  const transitionDuration = Math.max(0.18, Math.min(1.6, durationSec * 0.72));

  return (
    <div className="relative w-full h-full overflow-visible" style={{ perspective: '2000px' }}>
      <AnimatePresence mode="popLayout" custom={slideDirection} initial={false}>
        <motion.div
          key={transitionKey}
          custom={slideDirection}
          variants={variants}
          initial="initial"
          animate="animate"
          exit="exit"
          transition={{ duration: transitionDuration, ease: [0.22, 1, 0.36, 1] }}
          style={{ transformStyle: 'preserve-3d', willChange: 'transform, opacity' }}
          className={`w-full h-full flex ${frameStyleClass}`}
        >
          {isSinglePage ? (
            <div
              onClick={onNextSpread ? () => canGoNext && onNextSpread() : undefined}
              className={`w-full h-full relative ${onNextSpread && canGoNext ? 'cursor-pointer' : ''}`}
            >
              {renderPage(currentPage, 'single')}
              <div className="absolute top-0 left-0 bottom-0 w-6 bg-gradient-to-r from-[#0A1128]/[0.09] to-transparent pointer-events-none rounded-l-lg" />
            </div>
          ) : (
            <>
              <div
                onClick={onPrevSpread ? () => canGoPrev && onPrevSpread() : undefined}
                className={`w-1/2 h-full relative ${onPrevSpread && canGoPrev ? 'cursor-pointer' : ''}`}
              >
                {renderPage(currentLeft, 'left')}
                <div className="absolute top-0 right-0 bottom-0 w-7 bg-gradient-to-l from-[#0A1128]/[0.09] to-transparent pointer-events-none" />
              </div>

              <div className="absolute top-0 bottom-0 left-1/2 -translate-x-1/2 w-[2px] bg-[#CBD5E1]/80 z-20 pointer-events-none" />

              <div
                onClick={onNextSpread ? () => canGoNext && onNextSpread() : undefined}
                className={`w-1/2 h-full relative ${onNextSpread && canGoNext ? 'cursor-pointer' : ''}`}
              >
                {renderPage(currentRight, 'right')}
                <div className="absolute top-0 left-0 bottom-0 w-7 bg-gradient-to-r from-[#0A1128]/[0.09] to-transparent pointer-events-none" />
              </div>
            </>
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
};
