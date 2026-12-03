import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { BookOpen, MousePointerClick } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useEditorStore } from '../../stores/useEditorStore';
import { api } from '../../services/api';
import { resolveApiUrl } from '../../services/httpClient';
import { sound } from '../../services/soundEffects';
import type { FlipbookInteraction, InteractionType, PageManifestItem } from '../../types';
import { getErrorMessage } from '../../utils/errors';
import { computeSinglePageDimensions, computeSpreadDimensions, computeSpreadPair } from '../../utils/spreadLayout';
import { BookPageTurnStage, type PageTurnAnimationState } from '../FlipbookViewer/BookPageTurnStage';
import {
  NaturalPageTurnCanvas,
  type NaturalPageTurnHandle,
  type PageSlotMeta
} from '../reader/NaturalPageTurnCanvas';
import { usePredecodedPages } from '../../hooks/usePredecodedPages';

interface DragState {
  id: string;
  pageId: string;
  startX: number;
  startY: number;
  origXPct: number;
  origYPct: number;
  mode: 'move' | 'resize';
}

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

const INTERACTION_COLORS: Record<InteractionType, string> = {
  link: 'border-[#0145F2] bg-[#0145F2]/15 text-[#0145F2]',
  image: 'border-emerald-500 bg-emerald-500/15 text-emerald-700',
  text: 'border-violet-500 bg-violet-500/15 text-violet-700',
  video: 'border-rose-500 bg-rose-500/15 text-rose-700',
  audio: 'border-amber-500 bg-amber-500/15 text-amber-700',
  web: 'border-indigo-500 bg-indigo-500/15 text-indigo-700'
};

const INTERACTION_LABELS: Record<InteractionType, string> = {
  link: 'LNK',
  image: 'IMG',
  text: 'TXT',
  video: 'VID',
  audio: 'AUD',
  web: 'WEB'
};

interface EditorPageCanvasProps {
  pageLabel: string;
  spreadMode?: 'spread' | 'single';
  canStepPrev?: boolean;
  canStepNext?: boolean;
  onStepPrev?: () => void;
  onStepNext?: () => void;
  onNotify?: (msg: string, kind?: 'success' | 'error') => void;
}

function getInitialHotspotPayload(type: InteractionType): Record<string, unknown> {
  switch (type) {
    case 'link':
      return { label: 'Open Link', openInNewTab: true };
    case 'image':
      return { alt: 'Interactive image', caption: '' };
    case 'text':
      return { text: 'Interactive note', label: 'Note' };
    case 'video':
      return { label: 'Watch video', title: 'Watch video' };
    case 'audio':
      return { label: 'Listen', title: 'Listen' };
    case 'web':
      return { label: 'Open site', title: 'Open site' };
  }
}

export const EditorPageCanvas: React.FC<EditorPageCanvasProps> = ({
  pageLabel,
  spreadMode = 'spread',
  canStepPrev = false,
  canStepNext = false,
  onStepPrev,
  onStepNext,
  onNotify
}) => {
  const {
    ebookId,
    activeTool,
    setActiveTool,
    selectedInteractionId,
    setSelectedInteractionId,
    interactions,
    pageManifest,
    currentPageIndex,
    setCurrentPageIndex,
    zoomLevel,
    styleConfig,
    addInteractionLocal,
    updateInteractionLocal
  } = useEditorStore(
    useShallow((s) => ({
      ebookId: s.ebookId,
      activeTool: s.activeTool,
      setActiveTool: s.setActiveTool,
      selectedInteractionId: s.selectedInteractionId,
      setSelectedInteractionId: s.setSelectedInteractionId,
      interactions: s.interactions,
      pageManifest: s.pageManifest,
      currentPageIndex: s.currentPageIndex,
      setCurrentPageIndex: s.setCurrentPageIndex,
      zoomLevel: s.zoomLevel,
      styleConfig: s.styleConfig,
      addInteractionLocal: s.addInteractionLocal,
      updateInteractionLocal: s.updateInteractionLocal
    }))
  );

  const canvasWrapRef = useRef<HTMLDivElement | null>(null);
  const pageElsRef = useRef<Record<string, HTMLDivElement | null>>({});
  const dragRef = useRef<DragState | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const totalPages = Math.max(1, pageManifest.length);
  const currentPageNum = Math.max(1, Math.min(totalPages, currentPageIndex + 1));
  const effectMode = styleConfig.pageEffect.mode || 'magazine';
  const isSinglePage = spreadMode === 'single' || effectMode === 'onepage' || effectMode === 'one_page' || totalPages === 1;
  const flipSpeedMs = Math.max(150, Math.min(2000, styleConfig.pageEffect.flipSpeedMs || 620));

  const firstManifestPage = pageManifest[0];
  const pageRatio =
    firstManifestPage?.width && firstManifestPage?.height && firstManifestPage.height > 0
      ? firstManifestPage.width / firstManifestPage.height
      : 1 / 1.414;

  const [stageSize, setStageSize] = useState<{ width: number; height: number }>(() =>
    isSinglePage
      ? computeSinglePageDimensions(480, 640, pageRatio)
      : computeSpreadDimensions(860, 620, pageRatio)
  );

  useEffect(() => {
    const el = canvasWrapRef.current;
    if (!el) return;

    const recalc = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const availW = Math.max(240, rect.width - 40);
      const availH = Math.max(200, rect.height - 96);
      setStageSize(
        isSinglePage
          ? computeSinglePageDimensions(availW, availH, pageRatio)
          : computeSpreadDimensions(availW, availH, pageRatio)
      );
    };

    recalc();
    const ro = new ResizeObserver(recalc);
    ro.observe(el);
    return () => ro.disconnect();
  }, [isSinglePage, pageRatio]);

  const [displayPage, setDisplayPage] = useState<number>(currentPageNum);
  const [flipAnim, setFlipAnim] = useState<PageTurnAnimationState | null>(null);
  const [slideDirection, setSlideDirection] = useState<'next' | 'prev'>('next');
  const animIdRef = useRef(0);
  const completedAnimIdRef = useRef(0);
  const prevPageRef = useRef(currentPageNum);
  const naturalCurlRef = useRef<NaturalPageTurnHandle | null>(null);
  const suppressTurnEffectRef = useRef(false);
  const [isCanvasCurling, setIsCanvasCurling] = useState(false);

  const usesNaturalCurlCanvas =
    effectMode === 'magazine' ||
    effectMode === 'book' ||
    effectMode === 'hardcover_3d' ||
    effectMode === 'realistic_curl' ||
    effectMode === 'album' ||
    effectMode === 'one_page' ||
    effectMode === 'onepage';

  const pageImageUrls = useMemo(
    () =>
      pageManifest.map((p) => {
        const raw = p.imageUrl ?? p.highResUrl ?? p.lowResUrl ?? '';
        return raw ? String(resolveApiUrl(raw)) : '';
      }),
    [pageManifest]
  );
  usePredecodedPages(pageImageUrls, currentPageIndex, 4);

  const completeFlip = useCallback((id: number, targetPage: number) => {
    if (completedAnimIdRef.current >= id) return;
    completedAnimIdRef.current = id;
    flushSync(() => {
      setDisplayPage(targetPage);
      setFlipAnim(null);
    });
  }, []);

  useEffect(() => {
    const prevPage = prevPageRef.current;
    if (prevPage === currentPageNum) return;
    prevPageRef.current = currentPageNum;

    if (suppressTurnEffectRef.current) {
      suppressTurnEffectRef.current = false;
      setDisplayPage(currentPageNum);
      setFlipAnim(null);
      return;
    }

    const [fromLeft, fromRight] = computeSpreadPair(prevPage, totalPages);
    const [toLeft, toRight] = computeSpreadPair(currentPageNum, totalPages);
    const sameSpread = !isSinglePage && fromLeft === toLeft && fromRight === toRight;

    if (sameSpread) {
      setDisplayPage(currentPageNum);
      setFlipAnim(null);
      return;
    }

    const direction: 'next' | 'prev' = currentPageNum > prevPage ? 'next' : 'prev';
    setSlideDirection(direction);

    if (usesNaturalCurlCanvas && naturalCurlRef.current) {
      const stepDelta = isSinglePage
        ? currentPageNum - prevPage
        : (toLeft ?? 1) - (fromLeft ?? 1);
      const expectedStep = isSinglePage ? 1 : 2;
      if (Math.abs(stepDelta) === expectedStep) {
        if (stepDelta > 0) naturalCurlRef.current.turnNext('bottom');
        else naturalCurlRef.current.turnPrev('bottom');
        return;
      }
      setDisplayPage(currentPageNum);
      return;
    }

    const uses3DLeafTurn =
      !isSinglePage &&
      (effectMode === 'magazine' ||
        effectMode === 'book' ||
        effectMode === 'hardcover_3d' ||
        effectMode === 'realistic_curl' ||
        effectMode === 'album');

    if (styleConfig.pageEffect.pageSoundEnabled) {
      sound.playPageFlip();
    }

    if (uses3DLeafTurn) {
      const id = ++animIdRef.current;
      setFlipAnim({
        id,
        direction,
        targetPage: currentPageNum,
        fromLeft,
        fromRight,
        toLeft,
        toRight,
        turningFront: direction === 'next' ? fromRight : fromLeft,
        turningBack: direction === 'next' ? toLeft : toRight
      });
    } else {
      setFlipAnim(null);
      setDisplayPage(currentPageNum);
    }
  }, [
    currentPageNum,
    totalPages,
    isSinglePage,
    effectMode,
    usesNaturalCurlCanvas,
    styleConfig.pageEffect.pageSoundEnabled
  ]);

  useEffect(() => {
    if (!flipAnim) return;
    const safetyTimer = setTimeout(() => {
      completeFlip(flipAnim.id, flipAnim.targetPage);
    }, flipSpeedMs + 280);
    return () => clearTimeout(safetyTimer);
  }, [flipAnim, flipSpeedMs, completeFlip]);

  const handlePageCanvasClick = useCallback(
    async (e: React.MouseEvent, page: PageManifestItem, pageIdx: number) => {
      if (isDragging) return;
      if (pageIdx !== currentPageIndex) {
        setCurrentPageIndex(pageIdx);
      }
      if (!activeTool || !ebookId) return;
      const el = pageElsRef.current[page.pageId];
      const rect = el?.getBoundingClientRect();
      if (!rect || rect.width <= 0 || rect.height <= 0) return;

      const xPct = clamp(((e.clientX - rect.left) / rect.width) * 100, 0, 100);
      const yPct = clamp(((e.clientY - rect.top) / rect.height) * 100, 0, 100);
      const pageInteractionsCount = interactions.filter((i) => i.pageId === page.pageId).length;

      setActiveTool(null);
      try {
        const created = await api.createInteraction(ebookId, {
          pageId: page.pageId,
          type: activeTool,
          xPct: clamp(xPct - 7, 0, 86),
          yPct: clamp(yPct - 4, 0, 92),
          wPct: 14,
          hPct: 8,
          zIndex: pageInteractionsCount + 1,
          payload: getInitialHotspotPayload(activeTool)
        });
        addInteractionLocal(created);
        setSelectedInteractionId(created.id);
        onNotify?.(`Added ${activeTool} hotspot on page ${pageIdx + 1}.`);
      } catch (err: unknown) {
        onNotify?.(getErrorMessage(err, 'Failed to create hotspot'), 'error');
      }
    },
    [
      isDragging,
      currentPageIndex,
      setCurrentPageIndex,
      activeTool,
      ebookId,
      interactions,
      setActiveTool,
      addInteractionLocal,
      setSelectedInteractionId,
      onNotify
    ]
  );

  const handleHotspotMouseDown = useCallback(
    (e: React.MouseEvent, interaction: FlipbookInteraction, pageIdx: number) => {
      e.stopPropagation();
      if (pageIdx !== currentPageIndex) {
        setCurrentPageIndex(pageIdx);
      }
      setSelectedInteractionId(interaction.id);
      const rect = pageElsRef.current[interaction.pageId]?.getBoundingClientRect();
      if (!rect) return;
      dragRef.current = {
        id: interaction.id,
        pageId: interaction.pageId,
        startX: e.clientX,
        startY: e.clientY,
        origXPct: interaction.xPct,
        origYPct: interaction.yPct,
        mode: 'move'
      };
      setIsDragging(false);
    },
    [currentPageIndex, setCurrentPageIndex, setSelectedInteractionId]
  );

  const handleResizeMouseDown = useCallback(
    (e: React.MouseEvent, interaction: FlipbookInteraction) => {
      e.stopPropagation();
      const rect = pageElsRef.current[interaction.pageId]?.getBoundingClientRect();
      if (!rect) return;
      dragRef.current = {
        id: interaction.id,
        pageId: interaction.pageId,
        startX: e.clientX,
        startY: e.clientY,
        origXPct: interaction.wPct,
        origYPct: interaction.hPct,
        mode: 'resize'
      };
      setIsDragging(true);
    },
    []
  );

  const handleMouseMove = useCallback(
    (e: React.MouseEvent) => {
      if (!dragRef.current) return;
      const rect = pageElsRef.current[dragRef.current.pageId]?.getBoundingClientRect();
      if (!rect || rect.width <= 0 || rect.height <= 0) return;

      const dxPct = ((e.clientX - dragRef.current.startX) / rect.width) * 100;
      const dyPct = ((e.clientY - dragRef.current.startY) / rect.height) * 100;

      if (Math.abs(dxPct) > 0.5 || Math.abs(dyPct) > 0.5) setIsDragging(true);

      const interaction = interactions.find((i) => i.id === dragRef.current?.id);
      if (!interaction) return;

      if (dragRef.current.mode === 'move') {
        updateInteractionLocal(dragRef.current.id, {
          xPct: clamp(dragRef.current.origXPct + dxPct, 0, 100 - interaction.wPct),
          yPct: clamp(dragRef.current.origYPct + dyPct, 0, 100 - interaction.hPct)
        });
      } else {
        updateInteractionLocal(dragRef.current.id, {
          wPct: clamp(dragRef.current.origXPct + dxPct, 4, 60),
          hPct: clamp(dragRef.current.origYPct + dyPct, 3, 40)
        });
      }
    },
    [interactions, updateInteractionLocal]
  );

  const handleMouseUp = useCallback(() => {
    if (dragRef.current && isDragging) {
      updateInteractionLocal(dragRef.current.id, {}, true);
    }
    dragRef.current = null;
    setTimeout(() => setIsDragging(false), 10);
  }, [isDragging, updateInteractionLocal]);

  const canvasBackgroundStyle: React.CSSProperties =
    styleConfig.background.type === 'gradient'
      ? {
          background: `linear-gradient(${styleConfig.background.gradientAngle ?? 135}deg, ${styleConfig.background.gradientFrom || '#EDF1F5'}, ${styleConfig.background.gradientTo || '#E0E8FF'})`
        }
      : styleConfig.background.type === 'solid' && styleConfig.background.color
        ? { backgroundColor: styleConfig.background.color }
        : { backgroundColor: '#EDF1F5' };

  const bothTopLeft =
    styleConfig.titleCard.visible &&
    styleConfig.titleCard.position === 'top-left' &&
    styleConfig.logo.enabled &&
    Boolean(styleConfig.logo.imageUrl) &&
    styleConfig.logo.position === 'top-left';

  const logoPositionClass =
    styleConfig.logo.position === 'top-right'
      ? 'top-3 right-3'
      : styleConfig.logo.position === 'bottom-left'
        ? 'bottom-3 left-3'
        : styleConfig.logo.position === 'bottom-right'
          ? 'bottom-3 right-3'
          : bothTopLeft
            ? 'top-16 left-3'
            : 'top-3 left-3';

  const [displayLeft, displayRight] = computeSpreadPair(displayPage, totalPages);

  const renderEditorPage = (
    pageNum: number | null,
    side: 'left' | 'right' | 'single',
    isTurningSheet = false
  ) => {
    if (!pageNum) {
      return (
        <div
          className={`w-full h-full bg-[#EDF1F5] flex flex-col items-center justify-center p-6 text-center select-none ${
            side === 'left' ? 'rounded-l-lg border-r border-[#DCE3EC]' : 'rounded-r-lg border-l border-[#DCE3EC]'
          }`}
        >
          <div className="w-9 h-9 rounded-lg bg-[#E0E8FF] flex items-center justify-center text-[#0145F2] mb-2">
            <BookOpen className="w-4 h-4" />
          </div>
          <span className="text-[11px] font-bold text-[#64748B] uppercase tracking-wider truncate max-w-[150px]">
            {styleConfig.titleCard.title || 'End Cover'}
          </span>
        </div>
      );
    }

    const pageIdx = pageNum - 1;
    const page = pageManifest[pageIdx];
    if (!page) return null;

    const rawImgUrl = page.imageUrl ?? page.highResUrl ?? page.lowResUrl ?? null;
    const imgUrl = rawImgUrl ? String(resolveApiUrl(rawImgUrl)) : null;
    const rotation = page.rotation ?? 0;
    const pageInteractions = interactions.filter((i) => i.pageId === page.pageId);
    const isActivePage = pageIdx === currentPageIndex && !isTurningSheet;
    const cursorClass = activeTool
      ? 'cursor-crosshair'
      : isDragging
        ? 'cursor-grabbing'
        : 'cursor-default';

    return (
      <div
        ref={
          isTurningSheet
            ? undefined
            : (el) => {
                pageElsRef.current[page.pageId] = el;
              }
        }
        onClick={isTurningSheet ? undefined : (e) => void handlePageCanvasClick(e, page, pageIdx)}
        className={`relative w-full h-full bg-white select-none overflow-hidden ${cursorClass} ${
          side === 'left'
            ? 'rounded-l-lg border-r border-slate-200/80'
            : side === 'right'
              ? 'rounded-r-lg border-l border-slate-200/80'
              : 'rounded-lg border border-slate-200/90'
        } ${isActivePage && !isSinglePage ? 'ring-2 ring-inset ring-[#0145F2]/35' : ''} ${
          activeTool ? 'ring-2 ring-inset ring-[#0145F2]/40' : ''
        }`}
      >
        {page.isBlank ? (
          <div className="w-full h-full flex items-center justify-center bg-white text-[#64748B]">
            <span className="text-xs font-semibold">{page.label || `Blank Page ${pageNum}`}</span>
          </div>
        ) : imgUrl ? (
          <img
            key={pageNum}
            src={imgUrl}
            alt={`Page ${pageNum}`}
            decoding="async"
            style={rotation ? { transform: `rotate(${rotation}deg)` } : undefined}
            className="w-full h-full object-contain pointer-events-none"
            draggable={false}
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-[#94A3B8]">
            <span className="text-xs font-medium">No preview</span>
          </div>
        )}

        {!isTurningSheet &&
          pageInteractions.map((interaction) => {
            const isSelected = interaction.id === selectedInteractionId;
            const colorClass =
              INTERACTION_COLORS[interaction.type] ?? 'border-slate-400 bg-slate-400/20 text-slate-700';

            return (
              <div
                key={interaction.id}
                onMouseDown={(e) => handleHotspotMouseDown(e, interaction, pageIdx)}
                onClick={(e) => e.stopPropagation()}
                style={{
                  position: 'absolute',
                  left: `${interaction.xPct}%`,
                  top: `${interaction.yPct}%`,
                  width: `${interaction.wPct}%`,
                  height: `${interaction.hPct}%`,
                  zIndex: 20 + interaction.zIndex
                }}
                className={`border-2 rounded-md cursor-grab flex items-start justify-start p-0.5 backdrop-blur-[1px] transition-shadow duration-150 ${colorClass} ${
                  isSelected
                    ? 'ring-2 ring-offset-2 ring-[#0145F2] shadow-[0_8px_20px_rgba(1,69,242,0.22)]'
                    : 'hover:shadow-md'
                }`}
              >
                <span className="text-[9px] font-extrabold leading-none px-1 py-0.5 rounded bg-white/90 shadow-xs select-none truncate max-w-full">
                  {INTERACTION_LABELS[interaction.type]}
                  {String(interaction.payload?.label ?? interaction.payload?.title ?? '').trim()
                    ? ` · ${String(interaction.payload?.label ?? interaction.payload?.title)}`
                    : ''}
                </span>

                {isSelected && (
                  <div
                    onMouseDown={(e) => handleResizeMouseDown(e, interaction)}
                    style={{ position: 'absolute', bottom: -5, right: -5 }}
                    title="Drag to resize hotspot"
                    className="w-3.5 h-3.5 bg-[#0145F2] hover:scale-125 transition-transform rounded-full cursor-se-resize border-2 border-white shadow-sm"
                  />
                )}
              </div>
            );
          })}
      </div>
    );
  };

  const renderHotspotOverlay = (pageNum: number | null, side: 'left' | 'right' | 'single') => {
    if (!pageNum) return null;
    const pageIdx = pageNum - 1;
    const page = pageManifest[pageIdx];
    if (!page) return null;
    const pageInteractions = interactions.filter((i) => i.pageId === page.pageId);
    const isActivePage = pageIdx === currentPageIndex;

    return (
      <div
        ref={(el) => {
          pageElsRef.current[page.pageId] = el;
        }}
        onClick={activeTool ? (e) => void handlePageCanvasClick(e, page, pageIdx) : undefined}
        className={`relative w-full h-full ${
          activeTool ? 'pointer-events-auto cursor-crosshair ring-2 ring-inset ring-[#0145F2]/40' : 'pointer-events-none'
        } ${isActivePage && !isSinglePage ? 'ring-2 ring-inset ring-[#0145F2]/30' : ''} ${
          side === 'left' ? 'rounded-l-lg' : side === 'right' ? 'rounded-r-lg' : 'rounded-lg'
        }`}
      >
        {pageInteractions.map((interaction) => {
          const isSelected = interaction.id === selectedInteractionId;
          const colorClass =
            INTERACTION_COLORS[interaction.type] ?? 'border-slate-400 bg-slate-400/20 text-slate-700';

          return (
            <div
              key={interaction.id}
              onMouseDown={(e) => handleHotspotMouseDown(e, interaction, pageIdx)}
              onClick={(e) => e.stopPropagation()}
              style={{
                position: 'absolute',
                left: `${interaction.xPct}%`,
                top: `${interaction.yPct}%`,
                width: `${interaction.wPct}%`,
                height: `${interaction.hPct}%`,
                zIndex: 20 + interaction.zIndex
              }}
              className={`pointer-events-auto border-2 rounded-md cursor-grab flex items-start justify-start p-0.5 backdrop-blur-[1px] transition-shadow duration-150 ${colorClass} ${
                isSelected
                  ? 'ring-2 ring-offset-2 ring-[#0145F2] shadow-[0_8px_20px_rgba(1,69,242,0.22)]'
                  : 'hover:shadow-md'
              }`}
            >
              <span className="text-[9px] font-extrabold leading-none px-1 py-0.5 rounded bg-white/90 shadow-xs select-none truncate max-w-full">
                {INTERACTION_LABELS[interaction.type]}
                {String(interaction.payload?.label ?? interaction.payload?.title ?? '').trim()
                  ? ` · ${String(interaction.payload?.label ?? interaction.payload?.title)}`
                  : ''}
              </span>

              {isSelected && (
                <div
                  onMouseDown={(e) => handleResizeMouseDown(e, interaction)}
                  style={{ position: 'absolute', bottom: -5, right: -5 }}
                  title="Drag to resize hotspot"
                  className="w-3.5 h-3.5 bg-[#0145F2] hover:scale-125 transition-transform rounded-full cursor-se-resize border-2 border-white shadow-sm"
                />
              )}
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div
      ref={canvasWrapRef}
      style={canvasBackgroundStyle}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseUp}
      className="relative flex flex-col items-center w-full h-full select-none overflow-auto p-4 rounded-lg border border-slate-200/70 transition-colors duration-200"
    >
      {styleConfig.background.type === 'image' && styleConfig.background.imageUrl && (
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            backgroundImage: `url(${styleConfig.background.imageUrl})`,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
            filter: styleConfig.background.blurPx > 0 ? `blur(${styleConfig.background.blurPx}px)` : undefined,
            opacity: styleConfig.background.opacity ?? 1
          }}
        />
      )}

      {styleConfig.titleCard.visible && (
        <div
          className={`pointer-events-none relative z-10 w-full mb-3 flex ${
            styleConfig.titleCard.position === 'top-center' ? 'justify-center' : 'justify-start'
          }`}
        >
          <div
            className={`px-3.5 py-2 rounded-lg max-w-sm ${
              styleConfig.titleCard.showCardBackground
                ? 'bg-white/95 backdrop-blur-md border border-slate-200/90 shadow-xs'
                : ''
            }`}
          >
            <div className="text-xs font-extrabold text-[#0F172A] truncate">
              {styleConfig.titleCard.title || 'Untitled Publication'}
            </div>
            {styleConfig.titleCard.subtitle && (
              <div className="text-[10px] text-[#475569] truncate mt-0.5">
                {styleConfig.titleCard.subtitle}
              </div>
            )}
          </div>
        </div>
      )}

      {styleConfig.logo.enabled && styleConfig.logo.imageUrl && (
        <div className={`pointer-events-none absolute z-20 ${logoPositionClass}`}>
          <div className="rounded-lg bg-white/90 p-1.5 border border-slate-200/90 shadow-xs">
            <img
              src={styleConfig.logo.imageUrl}
              alt="Brand logo preview"
              style={{ width: `${Math.min(180, styleConfig.logo.widthPx || 112)}px` }}
              className="h-auto object-contain"
            />
          </div>
        </div>
      )}

      <AnimatePresence>
        {activeTool && (
          <motion.div
            initial={{ opacity: 0, y: -8, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.96 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            className="mb-3 inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#0145F2] text-[#FFFFFF] text-xs font-bold shadow-[0_6px_18px_rgba(1,69,242,0.28)] z-20"
          >
            <MousePointerClick className="w-3.5 h-3.5" />
            <span>Click anywhere on a page to place a {activeTool} hotspot</span>
          </motion.div>
        )}
      </AnimatePresence>

      <div
        className="relative z-10 my-auto mx-auto transition-transform duration-200 ease-out shrink-0"
        style={{
          width: `${stageSize.width}px`,
          height: `${stageSize.height}px`,
          transform: `scale(${zoomLevel / 100})`,
          transformOrigin: 'center center'
        }}
        role="region"
        aria-label={pageLabel}
      >
        {usesNaturalCurlCanvas ? (
          <div className="relative w-full h-full">
            <NaturalPageTurnCanvas
              ref={naturalCurlRef}
              pageUrls={pageImageUrls}
              pageMeta={pageManifest.map((p): PageSlotMeta => ({
                rotation: p.rotation ?? 0,
                isBlank: p.isBlank ?? false,
                label: p.label
              }))}
              spreadStartIndex={Math.max(0, (isSinglePage ? displayPage : displayLeft ?? displayPage) - 1)}
              pageWidth={isSinglePage ? stageSize.width : Math.round(stageSize.width / 2)}
              pageHeight={stageSize.height}
              flipSpeedMs={flipSpeedMs}
              paperHardness={
                styleConfig.pageEffect.paperHardness ??
                (effectMode === 'magazine'
                  ? 'soft'
                  : effectMode === 'album' || effectMode === 'hardcover_3d'
                    ? 'stiff'
                    : 'medium')
              }
              paperFinish={styleConfig.pageEffect.paperFinish ?? 'satin'}
              hardcoverSpine={styleConfig.pageEffect.hardCover || effectMode === 'hardcover_3d'}
              isSinglePage={isSinglePage}
              readingDirection={styleConfig.pageEffect.readingDirection ?? 'ltr'}
              onSpreadChange={(nextIdx) => {
                const boundedIdx = Math.max(0, Math.min(totalPages - 1, nextIdx));
                suppressTurnEffectRef.current = true;
                flushSync(() => {
                  setDisplayPage(boundedIdx + 1);
                  setCurrentPageIndex(boundedIdx);
                });
              }}
              onFlipSound={() => {
                if (styleConfig.pageEffect.pageSoundEnabled) {
                  sound.playPageFlip();
                }
              }}
              onCurlingChange={setIsCanvasCurling}
            />
            {!isCanvasCurling && (
              <div className="absolute inset-0 pointer-events-none flex">
                {isSinglePage ? (
                  renderHotspotOverlay(displayPage, 'single')
                ) : (
                  <>
                    <div className="w-1/2 h-full relative">
                      {renderHotspotOverlay(displayLeft, 'left')}
                    </div>
                    <div className="w-1/2 h-full relative">
                      {renderHotspotOverlay(displayRight, 'right')}
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        ) : (
          <BookPageTurnStage
            effectMode={effectMode}
            flipSpeedMs={flipSpeedMs}
            hardCover={styleConfig.pageEffect.hardCover}
            shadows={true}
            readingDirection={styleConfig.pageEffect.readingDirection}
            paperHardness={styleConfig.pageEffect.paperHardness}
            paperFinish={styleConfig.pageEffect.paperFinish}
            isSinglePage={isSinglePage}
            currentPage={displayPage}
            currentLeft={displayLeft}
            currentRight={displayRight}
            flipAnim={flipAnim}
            slideDirection={slideDirection}
            transitionKey={isSinglePage ? `single-${displayPage}` : `spread-${displayLeft}-${displayRight}`}
            canGoPrev={canStepPrev}
            canGoNext={canStepNext}
            onPrevSpread={onStepPrev}
            onNextSpread={onStepNext}
            onFlipComplete={completeFlip}
            renderPage={renderEditorPage}
          />
        )}
      </div>

      <div className="relative z-10 mt-3 px-2.5 py-0.5 rounded-lg bg-white/85 border border-slate-200/80 text-[11px] font-semibold text-[#475569] tabular-nums shadow-xs">
        {isSinglePage
          ? pageLabel
          : `Pages ${displayLeft}${displayRight ? `–${displayRight}` : ''} of ${pageManifest.length} (Editing Page ${currentPageIndex + 1})`}
      </div>
    </div>
  );
};
