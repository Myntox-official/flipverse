import React from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import type { PageEffectMode, PaperFinish, PaperHardness, ReadingDirection } from '../../types';
import { PageCurlCanvas } from './PageCurlCanvas';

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
  readingDirection?: ReadingDirection;
  paperHardness?: PaperHardness;
  paperFinish?: PaperFinish;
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

const GPU_LAYER_STYLE: React.CSSProperties = {
  transform: 'translate3d(0, 0, 0)',
  backfaceVisibility: 'hidden',
  WebkitBackfaceVisibility: 'hidden'
};

function getTransitionVariants(
  mode: PageEffectMode | 'fade' | 'webgl',
  isSinglePage: boolean,
  reducedMotion: boolean
) {
  if (reducedMotion) {
    return {
      initial: { opacity: 0 },
      animate: { opacity: 1 },
      exit: { opacity: 0 }
    };
  }

  if (mode === 'vertical_flip') {
    return {
      initial: (dir: 'next' | 'prev') => ({
        opacity: 0,
        rotateX: dir === 'next' ? 78 : -78,
        y: dir === 'next' ? 18 : -18,
        transformOrigin: dir === 'next' ? 'top center' : 'bottom center'
      }),
      animate: { opacity: 1, rotateX: 0, y: 0, transformOrigin: 'center center' },
      exit: (dir: 'next' | 'prev') => ({
        opacity: 0,
        rotateX: dir === 'next' ? -78 : 78,
        y: dir === 'next' ? -18 : 18,
        transformOrigin: dir === 'next' ? 'bottom center' : 'top center'
      })
    };
  }

  if (mode === 'scroll') {
    return {
      initial: (dir: 'next' | 'prev') => ({
        opacity: 0.4,
        y: dir === 'next' ? '26%' : '-26%'
      }),
      animate: { opacity: 1, y: '0%' },
      exit: (dir: 'next' | 'prev') => ({
        opacity: 0.2,
        y: dir === 'next' ? '-26%' : '26%'
      })
    };
  }

  if (mode === 'editorial_fade' || mode === 'fade') {
    return {
      initial: { opacity: 0, zIndex: 20 },
      animate: { opacity: 1, zIndex: 20 },
      exit: { opacity: 0, zIndex: 10 }
    };
  }

  if (isSinglePage || mode === 'onepage' || mode === 'one_page') {
    return {
      initial: (dir: 'next' | 'prev') =>
        dir === 'next'
          ? { opacity: 1, rotateY: 0, x: 0, zIndex: 10 }
          : { opacity: 0, rotateY: -95, skewY: -2, transformOrigin: 'left center', x: -8, zIndex: 30 },
      animate: {
        opacity: 1,
        rotateY: 0,
        skewY: 0,
        x: 0,
        zIndex: 20,
        transformOrigin: 'left center'
      },
      exit: (dir: 'next' | 'prev') =>
        dir === 'next'
          ? { opacity: 0, rotateY: -105, skewY: 2.5, transformOrigin: 'left center', x: -12, zIndex: 30 }
          : { opacity: 0, rotateY: 0, x: 14, zIndex: 10 }
    };
  }

  if (mode === 'slider') {
    return {
      initial: (dir: 'next' | 'prev') => ({
        opacity: 0.35,
        x: dir === 'next' ? '34%' : '-34%'
      }),
      animate: { opacity: 1, x: '0%' },
      exit: (dir: 'next' | 'prev') => ({
        opacity: 0.15,
        x: dir === 'next' ? '-34%' : '34%'
      })
    };
  }

  if (mode === 'coverflow') {
    return {
      initial: (dir: 'next' | 'prev') => ({
        opacity: 0,
        x: dir === 'next' ? '42%' : '-42%',
        rotateY: dir === 'next' ? -32 : 32,
        scale: 0.86
      }),
      animate: { opacity: 1, x: '0%', rotateY: 0, scale: 1 },
      exit: (dir: 'next' | 'prev') => ({
        opacity: 0,
        x: dir === 'next' ? '-42%' : '42%',
        rotateY: dir === 'next' ? 32 : -32,
        scale: 0.86
      })
    };
  }

  if (mode === 'cards') {
    return {
      initial: (dir: 'next' | 'prev') => ({
        opacity: 0.5,
        y: 18,
        x: dir === 'next' ? 24 : -24,
        scale: 0.94,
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
    initial: { opacity: 0 },
    animate: { opacity: 1 },
    exit: { opacity: 0 }
  };
}

export const BookPageTurnStage: React.FC<BookPageTurnStageProps> = ({
  effectMode,
  flipSpeedMs,
  hardCover,
  shadows = true,
  readingDirection = 'ltr',
  paperHardness = 'medium',
  paperFinish = 'satin',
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
  const prefersReduced = Boolean(useReducedMotion());
  const safeSpeedMs = Math.max(150, Math.min(2000, flipSpeedMs || 620));
  const durationSec = prefersReduced ? 0.1 : safeSpeedMs / 1000;

  const isCurlSpreadMode =
    effectMode === 'magazine' ||
    effectMode === 'book' ||
    effectMode === 'hardcover_3d' ||
    effectMode === 'realistic_curl' ||
    effectMode === 'album' ||
    effectMode === 'webgl';

  const isPersistent2PSandwich = !prefersReduced && !isSinglePage && isCurlSpreadMode;

  const isHardcoverFrame = hardCover || effectMode === 'hardcover_3d';
  const frameStyleClass =
    isHardcoverFrame && (effectMode === 'book' || effectMode === 'album' || effectMode === 'hardcover_3d')
      ? 'book-hardcover-frame rounded-lg ring-1 ring-slate-900/10'
      : shadows
        ? effectMode === 'album'
          ? 'shadow-[0_24px_60px_rgba(10,17,40,0.18)] rounded-xl'
          : 'book-paper-stack rounded-lg'
        : 'rounded-lg border border-[#DCE3EC]';

  const sheenOverlay =
    paperFinish === 'glossy'
      ? 'bg-gradient-to-tr from-transparent via-white/10 to-white/25'
      : paperFinish === 'matte'
        ? ''
        : 'bg-gradient-to-tr from-transparent via-white/5 to-white/12';

  // Persistent 4-Layer Book Sandwich for all 2-page 3D curl modes.
  // Never switches component trees between turning and resting states, preventing post-flip DOM remount flicker.
  if (isPersistent2PSandwich) {
    const isNext = flipAnim ? flipAnim.direction === 'next' : true;
    const isSoftPaper =
      paperHardness === 'soft' || effectMode === 'magazine' || effectMode === 'realistic_curl';
    const turnEase =
      effectMode === 'book' || effectMode === 'hardcover_3d'
        ? ([0.26, 0.86, 0.3, 1] as const)
        : effectMode === 'album'
          ? ([0.22, 0.9, 0.32, 1] as const)
          : ([0.25, 0.92, 0.32, 1] as const);
    const flexApex =
      paperHardness === 'stiff'
        ? isNext
          ? -0.6
          : 0.6
        : isSoftPaper
          ? isNext
            ? -2.8
            : 2.8
          : isNext
            ? -1.4
            : 1.4;

    const displayedLeftPage = flipAnim ? (isNext ? flipAnim.fromLeft : flipAnim.toLeft) : currentLeft;
    const displayedRightPage = flipAnim ? (isNext ? flipAnim.toRight : flipAnim.fromRight) : currentRight;

    return (
      <div
        className={`relative w-full h-full flex ${frameStyleClass}`}
        style={{
          ...GPU_LAYER_STYLE,
          transformStyle: 'preserve-3d',
          perspective: '2400px',
          willChange: 'transform'
        }}
        dir={readingDirection}
      >
        {/* Layer 1: Persistent Under-Left Base Slot */}
        <div
          key="base-left"
          className="w-1/2 h-full relative"
          style={{ ...GPU_LAYER_STYLE, transformStyle: 'preserve-3d' }}
        >
          {renderPage(displayedLeftPage, 'left')}
          {sheenOverlay && <div className={`absolute inset-0 pointer-events-none rounded-l-lg ${sheenOverlay}`} />}
          {flipAnim && (
            <>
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
            </>
          )}
        </div>

        {/* Layer 2: Persistent Under-Right Base Slot */}
        <div
          key="base-right"
          className="w-1/2 h-full relative"
          style={{ ...GPU_LAYER_STYLE, transformStyle: 'preserve-3d' }}
        >
          {renderPage(displayedRightPage, 'right')}
          {sheenOverlay && <div className={`absolute inset-0 pointer-events-none rounded-r-lg ${sheenOverlay}`} />}
          {flipAnim && (
            <>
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
            </>
          )}
        </div>

        {/* Layer 3: Permanent Center Spine Crease */}
        <div
          className={`absolute top-0 bottom-0 left-1/2 -translate-x-1/2 z-20 pointer-events-none ${
            effectMode === 'book' || effectMode === 'hardcover_3d'
              ? 'w-5 bg-gradient-to-r from-black/20 via-black/5 to-black/20'
              : 'w-2 bg-gradient-to-r from-black/10 via-transparent to-black/10'
          }`}
        />

        {/* Layer 4: Active Turning Leaf (mounted strictly during turn) */}
        {flipAnim && (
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
            transition={{ duration: durationSec, ease: turnEase }}
            onAnimationComplete={() => onFlipComplete?.(flipAnim.id, flipAnim.targetPage)}
          >
            <div
              className="absolute inset-0 overflow-hidden rounded-r-lg"
              style={GPU_LAYER_STYLE}
            >
              {renderPage(flipAnim.turningFront, isNext ? 'right' : 'left', true)}
              {sheenOverlay && <div className={`absolute inset-0 pointer-events-none ${sheenOverlay}`} />}
              <motion.div
                className="absolute inset-0 pointer-events-none"
                initial={{ opacity: 0 }}
                animate={{ opacity: [0, 0.3, 0.14] }}
                transition={{ duration: durationSec, ease: 'easeInOut' }}
                style={{
                  background: isNext
                    ? 'linear-gradient(to left, rgba(10,17,40,0.22) 0%, rgba(255,255,255,0.26) 45%, rgba(10,17,40,0.08) 100%)'
                    : 'linear-gradient(to right, rgba(10,17,40,0.22) 0%, rgba(255,255,255,0.26) 45%, rgba(10,17,40,0.08) 100%)'
                }}
              />
            </div>
            <div
              className="absolute inset-0 overflow-hidden rounded-l-lg"
              style={{
                ...GPU_LAYER_STYLE,
                transform: 'translate3d(0, 0, 0) rotateY(180deg)'
              }}
            >
              {renderPage(flipAnim.turningBack, isNext ? 'left' : 'right', true)}
              {sheenOverlay && <div className={`absolute inset-0 pointer-events-none ${sheenOverlay}`} />}
              <motion.div
                className="absolute inset-0 pointer-events-none"
                initial={{ opacity: 0.34 }}
                animate={{ opacity: [0.34, 0.16, 0] }}
                transition={{ duration: durationSec, ease: 'easeInOut' }}
                style={{
                  background: isNext
                    ? 'linear-gradient(to right, rgba(10,17,40,0.24) 0%, rgba(255,255,255,0.22) 48%, rgba(10,17,40,0.06) 100%)'
                    : 'linear-gradient(to left, rgba(10,17,40,0.24) 0%, rgba(255,255,255,0.22) 48%, rgba(10,17,40,0.06) 100%)'
                }}
              />
            </div>
          </motion.div>
        )}

        {/* Interactive corner-peek & drag curl */}
        <PageCurlCanvas
          enabled={!flipAnim}
          canGoPrev={canGoPrev}
          canGoNext={canGoNext}
          readingDirection={readingDirection}
          paperHardness={paperHardness}
          paperFinish={paperFinish}
          onPrevSpread={onPrevSpread}
          onNextSpread={onNextSpread}
        />

        {!flipAnim && (
          <>
            <button
              type="button"
              disabled={!canGoPrev}
              onClick={onPrevSpread}
              aria-label="Previous spread"
              className="hidden sm:block absolute left-0 top-0 bottom-0 w-10 z-20 cursor-pointer disabled:cursor-default focus:outline-none"
            />
            <button
              type="button"
              disabled={!canGoNext}
              onClick={onNextSpread}
              aria-label="Next spread"
              className="hidden sm:block absolute right-0 top-0 bottom-0 w-10 z-20 cursor-pointer disabled:cursor-default focus:outline-none"
            />
          </>
        )}
      </div>
    );
  }

  // Presentation / Single-Page / Reduced-Motion Stage (uses mode="sync" + absolute layers to prevent popLayout snap)
  const variants = getTransitionVariants(effectMode, isSinglePage, prefersReduced);
  const effectiveDirection =
    readingDirection === 'rtl' ? (slideDirection === 'next' ? 'prev' : 'next') : slideDirection;

  return (
    <div
      className={`relative w-full h-full overflow-hidden ${frameStyleClass}`}
      style={{ ...GPU_LAYER_STYLE, perspective: '2200px', transformStyle: 'preserve-3d' }}
      dir={readingDirection}
    >
      <AnimatePresence mode="sync" initial={false} custom={effectiveDirection}>
        <motion.div
          key={`${effectMode}-${isSinglePage ? '1p' : '2p'}-${transitionKey}`}
          custom={effectiveDirection}
          variants={variants}
          initial="initial"
          animate="animate"
          exit="exit"
          transition={{ duration: durationSec, ease: [0.22, 1, 0.36, 1] }}
          className="absolute inset-0 w-full h-full flex"
          style={{ ...GPU_LAYER_STYLE, transformStyle: 'preserve-3d', willChange: 'transform, opacity' }}
        >
          {isSinglePage ? (
            <div className="w-full h-full relative" style={GPU_LAYER_STYLE}>
              {renderPage(currentPage, 'single')}
              {sheenOverlay && <div className={`absolute inset-0 pointer-events-none ${sheenOverlay}`} />}
            </div>
          ) : (
            <>
              <div className="w-1/2 h-full relative" style={GPU_LAYER_STYLE}>
                {renderPage(currentLeft, 'left')}
                {sheenOverlay && <div className={`absolute inset-0 pointer-events-none ${sheenOverlay}`} />}
              </div>
              <div className="w-1/2 h-full relative" style={GPU_LAYER_STYLE}>
                {renderPage(currentRight, 'right')}
                {sheenOverlay && <div className={`absolute inset-0 pointer-events-none ${sheenOverlay}`} />}
              </div>
              <div
                className={`absolute top-0 bottom-0 left-1/2 -translate-x-1/2 z-20 pointer-events-none ${
                  effectMode === 'book' || effectMode === 'hardcover_3d'
                    ? 'w-5 bg-gradient-to-r from-black/18 via-black/4 to-black/18'
                    : 'w-2 bg-gradient-to-r from-black/10 via-transparent to-black/10'
                }`}
              />
            </>
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
};
