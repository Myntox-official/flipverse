import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { motion } from 'motion/react';
import { ChevronLeft, ChevronRight, RotateCcw, Volume2, VolumeX, Sparkles, Layers } from 'lucide-react';

export interface InteractiveBookProps {

  pages?: React.ReactNode[];

  frontCover?: React.ReactNode;

  backCover?: React.ReactNode;

  innerPages?: React.ReactNode[];

  width?: number;

  height?: number;

  perspective?: number;

  shadowColor?: string;

  shadowBlur?: number;

  shadowSpread?: number;

  shadowOffsetX?: number;

  shadowOffsetY?: number;

  stiffness?: number;

  damping?: number;

  mass?: number;

  onPageChange?: (currentSheetIndex: number, totalSheets: number) => void;

  onComplete?: () => void;

  showControls?: boolean;

  keyboardNavigation?: boolean;

  soundEnabled?: boolean;

  className?: string;

  style?: React.CSSProperties;
}

class PaperSoundSynthesizer {
  private ctx: AudioContext | null = null;

  playFlip() {
    try {
      if (!this.ctx) {
        const win = window as Window & { webkitAudioContext?: typeof AudioContext };
        const AudioCtx = window.AudioContext || win.webkitAudioContext;
        if (!AudioCtx) return;
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume();
      }

      const now = this.ctx.currentTime;
      const bufferSize = this.ctx.sampleRate * 0.18;
      const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
      const data = buffer.getChannelData(0);

      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99765 * b0 + white * 0.0990460;
        b1 = 0.96300 * b1 + white * 0.1600000;
        b2 = 0.57000 * b2 + white * 0.4000000;
        data[i] = (b0 + b1 + b2) * 0.12;
      }

      const noise = this.ctx.createBufferSource();
      noise.buffer = buffer;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1400, now);
      filter.frequency.exponentialRampToValueAtTime(350, now + 0.16);

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.01, now);
      gain.gain.linearRampToValueAtTime(0.25, now + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.17);

      noise.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);

      noise.start(now);
      noise.stop(now + 0.18);
    } catch {

    }
  }
}

const paperSound = new PaperSoundSynthesizer();

export const InteractiveBook: React.FC<InteractiveBookProps> = ({
  pages,
  frontCover,
  backCover,
  innerPages,
  width = 320,
  height = 460,
  perspective = 1600,
  shadowColor = 'rgba(1, 69, 242, 0.16)',
  shadowBlur = 35,
  shadowSpread = 4,
  shadowOffsetX = 0,
  shadowOffsetY = 26,
  stiffness = 65,
  damping = 14,
  mass = 0.8,
  onPageChange,
  onComplete,
  showControls = true,
  keyboardNavigation = true,
  soundEnabled = true,
  className = '',
  style = {},
}) => {

  const normalizedPages = useMemo(() => {
    if (pages && pages.length > 0) return pages;

    const list: React.ReactNode[] = [];
    if (frontCover) list.push(frontCover);
    if (innerPages && innerPages.length > 0) {
      list.push(...innerPages);
    }
    if (backCover) list.push(backCover);

    return list.length > 0 ? list : getDefaultPages();
  }, [pages, frontCover, innerPages, backCover]);

  const sheets = useMemo(() => {
    const list = [...normalizedPages];

    if (list.length % 2 !== 0) {
      list.push(
        <div className="w-full h-full bg-[#EDF1F5] flex flex-col items-center justify-center p-6 text-center select-none">
          <Layers className="w-8 h-8 text-[#5A657D] mb-2" />
          <p className="text-xs font-semibold text-[#5A657D]">Notes & Endsheet</p>
        </div>
      );
    }

    const result: { id: number; front: React.ReactNode; back: React.ReactNode }[] = [];
    for (let i = 0; i < list.length; i += 2) {
      result.push({
        id: i / 2,
        front: list[i],
        back: list[i + 1],
      });
    }
    return result;
  }, [normalizedPages]);

  const totalSheets = sheets.length;

  const [flippedCount, setFlippedCount] = useState<number>(0);
  const [isFlipping, setIsFlipping] = useState<boolean>(false);
  const [activeFlippingIndex, setActiveFlippingIndex] = useState<number | null>(null);
  const [soundMuted, setSoundMuted] = useState<boolean>(!soundEnabled);
  const [cardHovered, setCardHovered] = useState<boolean>(false);
  const [stageScale, setStageScale] = useState<number>(1);

  const flipTimerRef = useRef<NodeJS.Timeout | null>(null);
  const stageWrapperRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const updateScale = () => {
      const parentWidth = stageWrapperRef.current?.parentElement?.clientWidth || window.innerWidth;
      const neededWidth = width * 2 + 48;
      if (parentWidth > 0 && parentWidth < neededWidth) {
        setStageScale(Math.max(0.46, (parentWidth - 16) / neededWidth));
      } else {
        setStageScale(1);
      }
    };
    updateScale();
    window.addEventListener('resize', updateScale);
    return () => window.removeEventListener('resize', updateScale);
  }, [width]);

  const playSound = useCallback(() => {
    if (!soundMuted) {
      paperSound.playFlip();
    }
  }, [soundMuted]);

  const flipNext = useCallback(() => {
    if (isFlipping) return;

    if (flippedCount < totalSheets) {
      const sheetToFlip = flippedCount;
      setActiveFlippingIndex(sheetToFlip);
      setIsFlipping(true);
      playSound();
      setFlippedCount(prev => prev + 1);
      onPageChange?.(flippedCount + 1, totalSheets);

      if (flipTimerRef.current) clearTimeout(flipTimerRef.current);
      flipTimerRef.current = setTimeout(() => {
        setIsFlipping(false);
        setActiveFlippingIndex(null);
        if (sheetToFlip === totalSheets - 1) {
          onComplete?.();
        }
      }, 650);
    } else {

      resetBook();
    }
  }, [flippedCount, totalSheets, isFlipping, playSound, onPageChange, onComplete]);

  const flipPrev = useCallback(() => {
    if (isFlipping || flippedCount <= 0) return;

    const sheetToUnflip = flippedCount - 1;
    setActiveFlippingIndex(sheetToUnflip);
    setIsFlipping(true);
    playSound();
    setFlippedCount(prev => prev - 1);
    onPageChange?.(flippedCount - 1, totalSheets);

    if (flipTimerRef.current) clearTimeout(flipTimerRef.current);
    flipTimerRef.current = setTimeout(() => {
      setIsFlipping(false);
      setActiveFlippingIndex(null);
    }, 650);
  }, [flippedCount, totalSheets, isFlipping, playSound, onPageChange]);

  const resetBook = useCallback(() => {
    if (isFlipping) return;
    setIsFlipping(true);
    playSound();
    setFlippedCount(0);
    onPageChange?.(0, totalSheets);

    if (flipTimerRef.current) clearTimeout(flipTimerRef.current);
    flipTimerRef.current = setTimeout(() => {
      setIsFlipping(false);
      setActiveFlippingIndex(null);
    }, 700);
  }, [isFlipping, playSound, totalSheets, onPageChange]);

  const handleBookClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const isLeftSide = clickX < rect.width / 2;

    if (flippedCount >= totalSheets) {
      resetBook();
      return;
    }

    if (flippedCount === 0) {
      flipNext();
      return;
    }

    if (isLeftSide) {
      flipPrev();
    } else {
      flipNext();
    }
  };

  useEffect(() => {
    if (!keyboardNavigation) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'PageDown') {
        e.preventDefault();
        flipNext();
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        flipPrev();
      } else if (e.key === 'r' || e.key === 'R') {
        resetBook();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [keyboardNavigation, flipNext, flipPrev, resetBook]);

  const isBookClosedFront = flippedCount === 0;
  const isBookClosedBack = flippedCount === totalSheets;

  const bookTranslateX = isBookClosedFront
    ? -width / 2
    : isBookClosedBack
    ? width / 2
    : 0;

  const customBoxShadow = `${shadowOffsetX}px ${shadowOffsetY}px ${shadowBlur}px ${shadowSpread}px ${shadowColor}`;

  const getPageLabel = () => {
    if (flippedCount === 0) return 'Front Cover';
    if (flippedCount === totalSheets) return 'Back Cover';
    const leftPageNum = flippedCount * 2;
    const rightPageNum = leftPageNum + 1;
    return `Pages ${leftPageNum} – ${rightPageNum}`;
  };

  return (
    <div
      ref={stageWrapperRef}
      className={`flex flex-col items-center justify-center select-none w-full max-w-full ${className}`}
      style={style}
    >

      <div
        className="relative flex items-center justify-center overflow-visible"
        style={{
          width: Math.round((width * 2 + 80) * stageScale),
          height: Math.round((height + 80) * stageScale)
        }}
      >
        <div
          className="relative flex items-center justify-center p-4 md:p-8 cursor-pointer group shrink-0"
          onClick={handleBookClick}
          onMouseEnter={() => setCardHovered(true)}
          onMouseLeave={() => setCardHovered(false)}
          style={{
            width: width * 2 + 80,
            height: height + 80,
            perspective: `${perspective}px`,
            transform: stageScale < 1 ? `scale(${stageScale})` : undefined,
            transformOrigin: 'center center'
          }}
        >

        <motion.div
          className="absolute pointer-events-none rounded-lg"
          initial={false}
          animate={{
            opacity: isFlipping ? 0.15 : 0.85,
            scale: isFlipping ? 0.94 : 1,
            x: bookTranslateX,
            width: isBookClosedFront || isBookClosedBack ? width : width * 2,
            left: isBookClosedFront ? '50%' : `calc(50% - ${width}px)`
          }}
          transition={{
            opacity: { duration: 0.28, ease: 'easeOut' },
            scale: { duration: 0.35, ease: 'easeOut' },
            x: { type: 'spring', stiffness, damping, mass },
            width: { duration: 0.28, ease: 'easeOut' },
            left: { duration: 0.28, ease: 'easeOut' }
          }}
          style={{
            top: 40 + shadowOffsetY,
            height: height,
            boxShadow: customBoxShadow,
            borderRadius: '6px',
            filter: 'blur(3px)',
          }}
        />

        <motion.div
          className="relative"
          animate={{ x: bookTranslateX }}
          transition={{
            type: 'spring',
            stiffness,
            damping,
            mass,
          }}
          style={{
            width: width * 2,
            height: height,
            transformStyle: 'preserve-3d',
          }}
        >

          <div
            className="absolute top-0 bottom-0 z-30 pointer-events-none transition-opacity duration-300"
            style={{
              left: 'calc(50% - 4px)',
              width: '8px',
              backgroundColor: 'rgba(10, 17, 40, 0.14)',
              boxShadow: 'inset 0 0 4px rgba(10, 17, 40, 0.25)',
              opacity: isBookClosedFront || isBookClosedBack ? 0 : 0.85,
              borderRadius: '2px',
            }}
          />

          {!isBookClosedBack && (
            <div
              className="absolute top-1 bottom-1 z-0 pointer-events-none rounded-lg"
              style={{
                left: '50%',
                width: width - 2,
                background: '#EDF1F5',
                boxShadow: '3px 0 8px -1px rgba(1, 69, 242, 0.10)',
                borderRight: '1px solid #DCE3EC',
              }}
            />
          )}

          {!isBookClosedFront && (
            <div
              className="absolute top-1 bottom-1 z-0 pointer-events-none rounded-lg"
              style={{
                right: '50%',
                width: width - 2,
                background: '#EDF1F5',
                boxShadow: '-3px 0 8px -1px rgba(1, 69, 242, 0.10)',
                borderLeft: '1px solid #DCE3EC',
              }}
            />
          )}

          {sheets.map((sheet, index) => {
            const isFlipped = index < flippedCount;
            const isTurning = activeFlippingIndex === index;

            let zIndex = isFlipped ? (index + 1) * 10 : (totalSheets - index) * 10;
            if (isTurning) {
              zIndex = 100 + index;
            }

            const isCover = index === 0;
            const isBackCover = index === totalSheets - 1;

            return (
              <motion.div
                key={sheet.id}
                className="absolute top-0"
                style={{
                  left: '50%',
                  width: width,
                  height: height,
                  transformOrigin: 'left center',
                  transformStyle: 'preserve-3d',
                  zIndex,
                }}
                animate={{
                  rotateY: isFlipped ? -180 : 0,
                }}
                transition={{
                  type: 'spring',
                  stiffness,
                  damping,
                  mass,
                }}
              >

                <div
                  className="absolute inset-0 w-full h-full overflow-hidden bg-[#FFFFFF] select-none border border-[#DCE3EC]"
                  style={{
                    backfaceVisibility: 'hidden',
                    WebkitBackfaceVisibility: 'hidden',
                    transformStyle: 'preserve-3d',
                    borderRadius: '6px',
                    boxShadow: isCover
                      ? 'inset 4px 0 12px rgba(10, 17, 40, 0.08)'
                      : 'inset 3px 0 8px rgba(10, 17, 40, 0.05)',
                  }}
                >
                  <div className="w-full h-full">{sheet.front}</div>

                  <div
                    className="absolute top-0 left-0 bottom-0 w-6 pointer-events-none"
                    style={{ backgroundColor: 'rgba(10, 17, 40, 0.04)' }}
                  />

                  <motion.div
                    className="absolute inset-0 pointer-events-none"
                    animate={{
                      opacity: isTurning && !isFlipped ? 0.5 : 0,
                    }}
                    transition={{ duration: 0.35 }}
                    style={{
                      backgroundColor: 'rgba(1, 69, 242, 0.06)',
                    }}
                  />

                  {index === flippedCount && (
                    <button
                      type="button"
                      aria-label={isCover ? 'Open flipbook' : 'Turn to next page'}
                      onClick={(e) => {
                        e.stopPropagation();
                        flipNext();
                      }}
                      className="absolute bottom-0 right-0 z-20 w-12 h-12 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2] rounded-tl-lg"
                    />
                  )}
                </div>

                <div
                  className="absolute inset-0 w-full h-full overflow-hidden bg-[#FFFFFF] select-none border border-[#DCE3EC]"
                  style={{
                    backfaceVisibility: 'hidden',
                    WebkitBackfaceVisibility: 'hidden',
                    transform: 'rotateY(180deg)',
                    transformStyle: 'preserve-3d',
                    borderRadius: '6px',
                    boxShadow: isBackCover
                      ? 'inset -4px 0 12px rgba(10, 17, 40, 0.08)'
                      : 'inset -3px 0 8px rgba(10, 17, 40, 0.05)',
                  }}
                >
                  <div className="w-full h-full">{sheet.back}</div>

                  <div
                    className="absolute top-0 right-0 bottom-0 w-6 pointer-events-none"
                    style={{ backgroundColor: 'rgba(10, 17, 40, 0.04)' }}
                  />

                  <motion.div
                    className="absolute inset-0 pointer-events-none"
                    animate={{
                      opacity: isTurning && isFlipped ? 0.5 : 0,
                    }}
                    transition={{ duration: 0.35 }}
                    style={{
                      backgroundColor: 'rgba(1, 69, 242, 0.06)',
                    }}
                  />

                  {index === flippedCount - 1 && (
                    <button
                      type="button"
                      aria-label="Turn to previous page"
                      onClick={(e) => {
                        e.stopPropagation();
                        flipPrev();
                      }}
                      className="absolute bottom-0 left-0 z-20 w-12 h-12 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2] rounded-tr-lg"
                    />
                  )}
                </div>
              </motion.div>
            );
          })}
        </motion.div>
      </div>
      </div>

      {showControls && (
        <div className="mt-4 flex items-center gap-3 bg-[#FFFFFF] text-[#0A1128] px-4 py-2 rounded-lg border border-[#DCE3EC] shadow-card text-xs font-medium">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              flipPrev();
            }}
            disabled={flippedCount <= 0 || isFlipping}
            aria-label="Previous Page"
            title="Previous Page (Left Arrow)"
            className="p-1.5 rounded-lg hover:bg-[#E0E8FF] hover:text-[#0145F2] disabled:opacity-30 disabled:hover:bg-transparent transition active:scale-95"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-2 px-2 border-x border-[#DCE3EC] font-semibold tracking-wide min-w-[120px] justify-center text-center tabular-nums">
            <span className="text-[#0145F2]">{getPageLabel()}</span>
            <span className="text-[#5A657D] text-[10px]">({flippedCount}/{totalSheets})</span>
          </div>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              flipNext();
            }}
            disabled={isFlipping}
            aria-label="Next Page"
            title={flippedCount >= totalSheets ? 'Close Book to Cover' : 'Next Page (Right Arrow / Click)'}
            className="p-1.5 rounded-lg hover:bg-[#E0E8FF] hover:text-[#0145F2] disabled:opacity-30 disabled:hover:bg-transparent transition active:scale-95"
          >
            <ChevronRight className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              resetBook();
            }}
            disabled={isFlipping || flippedCount === 0}
            aria-label="Reset to Front Cover"
            title="Reset to Front Cover (R)"
            className="p-1.5 rounded-lg hover:bg-[#E0E8FF] disabled:opacity-30 disabled:hover:bg-transparent transition active:scale-95 text-[#5A657D] hover:text-[#0145F2]"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setSoundMuted(!soundMuted);
            }}
            aria-label={soundMuted ? 'Unmute Page Flip Sound' : 'Mute Sound'}
            title={soundMuted ? 'Unmute Page Flip Sound' : 'Mute Sound'}
            className="p-1.5 rounded-lg hover:bg-[#E0E8FF] transition active:scale-95 text-[#5A657D] hover:text-[#0145F2]"
          >
            {soundMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5 text-[#0145F2]" />}
          </button>
        </div>
      )}
    </div>
  );
};

function getDefaultPages(): React.ReactNode[] {
  return [
    <div
      key="p0"
      className="w-full h-full relative flex flex-col justify-between p-7 bg-[#0145F2] text-[#FFFFFF] select-none overflow-hidden"
    >
      <div className="relative z-10 flex items-center justify-between">
        <span className="text-[10px] font-mono uppercase tracking-widest px-2.5 py-1 rounded-lg bg-[#FFFFFF]/15 border border-[#FFFFFF]/25">
          Vol. 24 • Flipverse Edition
        </span>
        <Sparkles className="w-4 h-4 text-[#FFFFFF]" />
      </div>
      <div className="relative z-10 my-auto text-left">
        <h1 className="text-3xl font-black tracking-tight leading-tight text-[#FFFFFF]">
          ELECTRIC & FORM
        </h1>
        <p className="text-[#E0E8FF] text-xs font-medium mt-2 leading-relaxed">
          Modernist Visual Systems, Kinetic Interactions & Computational Typography.
        </p>
      </div>
      <div className="relative z-10 pt-4 border-t border-[#FFFFFF]/25 flex items-center justify-between text-[11px] text-[#E0E8FF]">
        <span className="font-semibold">Flipverse Monographs</span>
      </div>
    </div>,

    <div
      key="p1"
      className="w-full h-full p-7 bg-[#EDF1F5] text-[#5A657D] flex flex-col justify-between select-none"
    >
      <div>
        <span className="text-[10px] font-mono uppercase text-[#0145F2] tracking-wider font-bold">Colophon</span>
        <h2 className="text-xl font-bold text-[#0A1128] mt-1">Preface & Mission</h2>
        <div className="w-10 h-0.5 bg-[#0145F2] my-3" />
        <p className="text-xs text-[#5A657D] leading-relaxed">
          This digital publication examines the interplay between physical tactile book design and modern web interactivity.
        </p>
        <p className="text-xs text-[#5A657D] leading-relaxed mt-3">
          Every turn of the sheet honors the physics of bound paper while embracing reactive digital motion.
        </p>
      </div>
      <div className="text-[10px] text-[#5A657D] font-mono border-t border-[#DCE3EC] pt-3 pl-8">
        Designed for Flipverse Modern Web Readers
      </div>
    </div>,

    <div key="p2" className="w-full h-full p-7 bg-[#FFFFFF] text-[#0A1128] flex flex-col justify-between select-none">
      <div>
        <div className="flex items-center justify-between text-[10px] text-[#5A657D] font-mono uppercase">
          <span>01 / Index</span>
          <span>Catalog</span>
        </div>
        <h2 className="text-2xl font-extrabold text-[#0A1128] mt-2 mb-4">Contents</h2>
        <div className="space-y-3">
          {[
            { num: '01', title: 'The Geometry of the Page', page: '03' },
            { num: '02', title: 'Spatial Depth & 3D Optics', page: '05' },
            { num: '03', title: 'Tactile Momentum & Springs', page: '07' },
            { num: '04', title: 'Digital Binding Systems', page: '09' },
          ].map(item => (
            <div key={item.num} className="flex items-center justify-between text-xs py-1.5 border-b border-[#DCE3EC]">
              <span className="font-mono text-[#0145F2] font-bold">{item.num}</span>
              <span className="font-medium text-[#0A1128] flex-1 px-3 truncate">{item.title}</span>
              <span className="font-mono text-[#5A657D] text-[11px]">{item.page}</span>
            </div>
          ))}
        </div>
      </div>
      <div className="text-[10px] text-[#5A657D] font-mono text-right">01</div>
    </div>,

    <div key="p3" className="w-full h-full p-7 bg-[#FFFFFF] text-[#0A1128] flex flex-col justify-between select-none">
      <div>
        <div className="flex items-center justify-between text-[10px] text-[#0145F2] font-mono font-bold uppercase">
          <span>Chapter I</span>
          <span>Kinetic Layout</span>
        </div>
        <h3 className="text-xl font-bold text-[#0A1128] mt-2">The Geometry of the Page</h3>
        <p className="text-xs text-[#5A657D] leading-relaxed mt-3">
          When a reader turns a physical book page, the surface forms a curved developable surface in 3D space.
          By combining CSS 3D perspective with Framer Motion spring physics, we simulate this natural paper inertia.
        </p>
        <div className="mt-4 p-3 bg-[#E0E8FF] rounded-lg border border-[#0145F2]/15">
          <span className="text-[10px] font-bold text-[#0145F2] uppercase">Core Principle</span>
          <p className="text-[11px] text-[#0A1128] mt-1 leading-snug">
            Smooth transitions depend on anchoring the page rotation strictly at the binding spine.
          </p>
        </div>
      </div>
      <div className="text-[10px] text-[#5A657D] font-mono text-right">02</div>
    </div>,

    <div key="p4" className="w-full h-full p-6 bg-[#EDF1F5] flex flex-col justify-between select-none">
      <div>
        <span className="text-[10px] font-mono uppercase text-[#5A657D]">Figure 2.1 • Optical Grid</span>
        <div className="mt-3 aspect-video rounded-lg bg-[#0145F2] p-4 text-[#FFFFFF] flex flex-col justify-end shadow-card">
          <span className="text-[11px] font-bold">Dynamic Surface Optics</span>
          <span className="text-[9px] text-[#E0E8FF]">Reflections & Shadow Integration</span>
        </div>
        <p className="text-xs text-[#5A657D] leading-relaxed mt-3">
          Notice how the ambient drop shadow below the book softly dims during the turn, mimicking the momentary lift of the paper.
        </p>
      </div>
      <div className="text-[10px] text-[#5A657D] font-mono text-right">03</div>
    </div>,

    <div
      key="p5"
      className="w-full h-full p-7 bg-[#0035C0] text-[#FFFFFF] flex flex-col justify-between select-none"
    >
      <div className="text-right">
        <span className="text-[10px] font-mono tracking-widest text-[#E0E8FF] uppercase">Flipverse Publication</span>
      </div>
      <div className="text-center my-auto">
        <div className="w-12 h-12 rounded-lg bg-[#FFFFFF]/15 border border-[#FFFFFF]/25 flex items-center justify-center mx-auto mb-3">
          <RotateCcw className="w-5 h-5 text-[#FFFFFF]" />
        </div>
        <h3 className="text-xl font-black text-[#FFFFFF]">THE END</h3>
        <p className="text-xs text-[#E0E8FF] mt-1">Click anywhere to close & reset to Front Cover.</p>
      </div>
      <div className="pt-4 border-t border-[#FFFFFF]/20 text-center text-[10px] text-[#E0E8FF] font-mono">
        Flipverse 3D Engine • React + Framer Motion
      </div>
    </div>,
  ];
}
