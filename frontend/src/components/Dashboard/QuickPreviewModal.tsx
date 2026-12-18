import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AnimatePresence, m } from 'motion/react';
import {
  BookOpen,
  ExternalLink,
  File,
  PanelBottom,
  RefreshCw,
  X
} from 'lucide-react';
import {
  AnimatedBookOpenIcon,
  AnimatedChevronLeftIcon,
  AnimatedChevronRightIcon,
  AnimatedPenLineIcon,
  AnimatedShareIcon
} from '../icons/animated';
import type { Flipbook, FlipbookPage } from '../../types';
import { api } from '../../services/api';
import { queryClient, queryKeys } from '../../lib/query-client';
import { predecodeFlipbookImages } from '../../hooks/usePrefetchFlipbook';
import { mergeStyleConfig } from '../../utils/editorDefaults';
import { sound } from '../../services/soundEffects';
import { resolvePageImageUrl } from '../../utils/lazyPageWindow';
import { computeSpreadPair } from '../../utils/spreadLayout';
import {
  NaturalPageTurnCanvas,
  type NaturalPageTurnHandle
} from '../reader/NaturalPageTurnCanvas';
import { getVisibilityMeta } from '../../utils/flipbookVisibility';

export interface QuickPreviewModalProps {
  flipbook: Flipbook | null;
  canEdit: boolean;
  canShare: boolean;
  onClose: () => void;
  onOpenFullReader: (fb: Flipbook) => void;
  onEdit: (fb: Flipbook) => void;
  onShare: (fb: Flipbook) => void;
}

type ZoomMode = 'fit' | 100 | 125 | 150;

const PageFrame: React.FC<{
  page?: FlipbookPage;
  pageNumber: number;
  zoom: ZoomMode;
  retryKey: number;
  onRetry: () => void;
}> = ({ page, pageNumber, zoom, retryKey, onRetry }) => {
  const [loaded, setLoaded] = useState(false);
  const [errored, setErrored] = useState(false);

  const src = page ? resolvePageImageUrl(page, true) : '';

  useEffect(() => {
    setLoaded(false);
    setErrored(false);
  }, [src, pageNumber, retryKey]);

  const widthStyle =
    zoom === 'fit'
      ? undefined
      : { width: `${Math.round(420 * (zoom / 100))}px` };

  return (
    <div
      style={widthStyle}
      className={`relative bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg shadow-popover overflow-hidden flex items-center justify-center aspect-[3/4] ${
        zoom === 'fit' ? 'h-[64vh] max-h-[680px] w-auto' : 'shrink-0'
      }`}
    >
      {!src ? (
        <div className="flex flex-col items-center justify-center gap-2 p-6 text-center text-[#5A657D]">
          <BookOpen className="w-8 h-8 text-[#94A3B8]" />
          <p className="text-xs font-semibold">Page {pageNumber} image is not available yet.</p>
        </div>
      ) : errored ? (
        <div className="flex flex-col items-center justify-center gap-2.5 p-6 text-center">
          <p className="text-xs font-semibold text-[#475569]">Could not load page {pageNumber}.</p>
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#EEF3FF] text-[#0145F2] text-xs font-bold hover:bg-[#E0E8FF] transition"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry</span>
          </button>
        </div>
      ) : (
        <>
          {!loaded && (
            <div
              role="status"
              aria-busy="true"
              className="absolute inset-0 bg-[#FFFFFF] p-4 flex flex-col justify-between"
            >
              <span className="sr-only">Loading page {pageNumber}...</span>
              <div className="h-3 w-20 rounded fv-shimmer" />
              <div className="flex-1 my-3 rounded-lg fv-shimmer" />
              <div className="h-2.5 w-16 mx-auto rounded fv-shimmer" />
            </div>
          )}
          <img
            key={`${src}-${retryKey}`}
            src={src}
            alt={`Page ${pageNumber}`}
            onLoad={() => setLoaded(true)}
            onError={() => setErrored(true)}
            className={`w-full h-full object-contain transition-opacity duration-200 ${loaded ? 'opacity-100' : 'opacity-0'}`}
          />
        </>
      )}
    </div>
  );
};

export const QuickPreviewModal: React.FC<QuickPreviewModalProps> = ({
  flipbook,
  canEdit,
  canShare,
  onClose,
  onOpenFullReader,
  onEdit,
  onShare
}) => {
  const [currentPage, setCurrentPage] = useState(1);
  const [spreadMode, setSpreadMode] = useState<'1p' | '2p'>('2p');
  const [zoom, setZoom] = useState<ZoomMode>('fit');
  const [showThumbnails, setShowThumbnails] = useState(true);
  const [retryKey, setRetryKey] = useState(0);
  const naturalCurlRef = useRef<NaturalPageTurnHandle | null>(null);
  const [isNarrow, setIsNarrow] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );

  useEffect(() => {
    const onResize = () => setIsNarrow(window.innerWidth < 768);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    setCurrentPage(1);
  }, [flipbook?.id]);

  const { data: detailBook, isFetching: loadingPages } = useQuery({
    queryKey: queryKeys.ebooks.detail(flipbook?.id || ''),
    enabled: Boolean(flipbook?.id),
    staleTime: 60 * 1000,
    refetchOnWindowFocus: false,
    placeholderData: () =>
      flipbook?.id
        ? queryClient.getQueryData<Flipbook>(queryKeys.ebooks.detail(flipbook.id)) ?? flipbook
        : undefined,
    queryFn: () => api.getFlipbookById(flipbook!.id)
  });

  const activeBook = detailBook || flipbook;

  useEffect(() => {
    if (activeBook) predecodeFlipbookImages(activeBook);
  }, [activeBook]);
  const pages = useMemo(() => activeBook?.pages || [], [activeBook]);
  const totalPages = Math.max(1, pages.length || 1);
  const effectiveStyle = useMemo(
    () => (activeBook ? mergeStyleConfig(activeBook) : null),
    [activeBook]
  );
  const pageUrls = useMemo(
    () => pages.map((p) => resolvePageImageUrl(p, true)),
    [pages]
  );
  const effectMode = effectiveStyle?.pageEffect.mode ?? 'magazine';
  const usesSinglePage =
    spreadMode === '1p' ||
    effectMode === 'one_page' ||
    effectMode === 'onepage' ||
    isNarrow ||
    totalPages === 1;
  const usesNaturalCurl =
    pages.length > 0 &&
    (effectMode === 'magazine' ||
      effectMode === 'book' ||
      effectMode === 'hardcover_3d' ||
      effectMode === 'realistic_curl' ||
      effectMode === 'album' ||
      effectMode === 'one_page' ||
      effectMode === 'onepage');

  const [leftPage, rightPage] = computeSpreadPair(currentPage, totalPages);

  const goPrev = useCallback(() => {
    if (usesNaturalCurl && naturalCurlRef.current) {
      naturalCurlRef.current.turnPrev('bottom');
      return;
    }
    setCurrentPage((p) => Math.max(1, p - (usesSinglePage ? 1 : 2)));
  }, [usesNaturalCurl, usesSinglePage]);

  const goNext = useCallback(() => {
    if (usesNaturalCurl && naturalCurlRef.current) {
      naturalCurlRef.current.turnNext('bottom');
      return;
    }
    setCurrentPage((p) => Math.min(totalPages, p + (usesSinglePage ? 1 : 2)));
  }, [usesNaturalCurl, usesSinglePage, totalPages]);

  useEffect(() => {
    if (!activeBook) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft') goPrev();
      else if (e.key === 'ArrowRight') goNext();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeBook, goNext, goPrev, onClose]);

  const meta = activeBook ? getVisibilityMeta(activeBook) : null;
  const visiblePageNumbers = usesSinglePage
    ? [currentPage]
    : rightPage
      ? [leftPage ?? 1, rightPage]
      : [leftPage ?? 1];

  return (
    <AnimatePresence>
      {activeBook && meta && (
        <m.div
          key="quick-preview-modal"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18, ease: 'easeOut' }}
          className="fixed inset-0 z-50 flex flex-col bg-[#EDF1F5]/95 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label={`Quick preview of ${activeBook.title}`}
        >
      <header className="h-14 px-4 sm:px-6 bg-[#FFFFFF] border-b border-[#E2E8F0] flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-[#EEF3FF] border border-[#D6E2FF] text-[#0145F2] flex items-center justify-center shrink-0">
            <BookOpen className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-extrabold text-[#0F172A] truncate max-w-[240px] sm:max-w-md">
                {activeBook.title}
              </h2>
              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-lg shrink-0 ${meta.chipClass}`}>
                {meta.label}
              </span>
            </div>
            <p className="text-[11px] text-[#5A657D] tabular-nums">
              Page {visiblePageNumbers.join('–')} of {totalPages}
              {loadingPages ? ' · Syncing pages...' : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenFullReader(activeBook);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0145F2] hover:bg-[#0035C0] active:scale-[0.98] text-[#FFFFFF] text-xs font-bold shadow-cta transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2]"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>Open Full Reader</span>
          </button>

          {canEdit && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onEdit(activeBook);
              }}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#FFFFFF] border border-[#E2E8F0] hover:border-[#0145F2]/40 hover:bg-[#EEF3FF] active:scale-[0.98] text-xs font-bold text-[#0F172A] hover:text-[#0145F2] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2]"
            >
              <AnimatedPenLineIcon size={14} />
              <span>Edit in Studio</span>
            </button>
          )}

          {canShare && (
            <button
              type="button"
              onClick={() => onShare(activeBook)}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#FFFFFF] border border-[#E2E8F0] hover:border-[#0145F2]/40 hover:bg-[#EEF3FF] active:scale-[0.98] text-xs font-bold text-[#0F172A] hover:text-[#0145F2] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2]"
            >
              <AnimatedShareIcon size={14} />
              <span>Share</span>
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            aria-label="Close quick preview"
            className="p-2 rounded-lg text-[#475569] hover:text-[#0F172A] hover:bg-[#EDF1F5] transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </header>

      <div className="flex-1 min-h-0 relative flex items-center justify-center overflow-auto p-4 sm:p-8">
        <button
          type="button"
          onClick={goPrev}
          disabled={currentPage <= 1}
          aria-label="Previous page"
          className="fixed left-4 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-lg bg-[#FFFFFF] border border-[#E2E8F0] shadow-md flex items-center justify-center text-[#0F172A] hover:text-[#0145F2] disabled:opacity-35 transition"
        >
          <AnimatedChevronLeftIcon size={20} />
        </button>

        <div className="flex items-center justify-center gap-3 sm:gap-5">
          {usesNaturalCurl && pageUrls.some(Boolean) ? (
            <div
              style={{
                width: usesSinglePage
                  ? zoom === 'fit'
                    ? 'min(82vw, 480px)'
                    : `${Math.round(420 * (zoom / 100))}px`
                  : zoom === 'fit'
                    ? 'min(88vw, 920px)'
                    : `${Math.round(840 * (zoom / 100))}px`,
                height: usesSinglePage
                  ? zoom === 'fit'
                    ? 'min(66vh, 660px)'
                    : `${Math.round(580 * (zoom / 100))}px`
                  : zoom === 'fit'
                    ? 'min(66vh, 620px)'
                    : `${Math.round(560 * (zoom / 100))}px`
              }}
            >
              <NaturalPageTurnCanvas
                ref={naturalCurlRef}
                pageUrls={pageUrls}
                spreadStartIndex={Math.max(0, (usesSinglePage ? currentPage : leftPage ?? 1) - 1)}
                pageWidth={460}
                pageHeight={620}
                flipSpeedMs={effectiveStyle?.pageEffect.flipSpeedMs ?? 620}
                paperHardness={
                  effectiveStyle?.pageEffect.paperHardness ??
                  (effectMode === 'magazine'
                    ? 'soft'
                    : effectMode === 'album' || effectMode === 'hardcover_3d'
                      ? 'stiff'
                      : 'medium')
                }
                paperFinish={effectiveStyle?.pageEffect.paperFinish ?? 'satin'}
                hardcoverSpine={Boolean(
                  effectiveStyle?.pageEffect.hardCover || effectMode === 'hardcover_3d'
                )}
                isSinglePage={usesSinglePage}
                readingDirection={effectiveStyle?.pageEffect.readingDirection ?? 'ltr'}
                onSpreadChange={(nextIdx) =>
                  setCurrentPage(Math.max(1, Math.min(totalPages, nextIdx + 1)))
                }
                onFlipSound={() => {
                  if (effectiveStyle?.pageEffect.pageSoundEnabled ?? true) {
                    sound.playPageFlip();
                  }
                }}
              />
            </div>
          ) : (
            visiblePageNumbers.map((num) => (
              <PageFrame
                key={num}
                page={pages[num - 1]}
                pageNumber={num}
                zoom={zoom}
                retryKey={retryKey}
                onRetry={() => setRetryKey((k) => k + 1)}
              />
            ))
          )}
        </div>

        <button
          type="button"
          onClick={goNext}
          disabled={currentPage >= totalPages}
          aria-label="Next page"
          className="fixed right-4 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-lg bg-[#FFFFFF] border border-[#E2E8F0] shadow-md flex items-center justify-center text-[#0F172A] hover:text-[#0145F2] disabled:opacity-35 transition"
        >
          <AnimatedChevronRightIcon size={20} />
        </button>
      </div>

      <footer className="bg-[#FFFFFF] border-t border-[#E2E8F0] px-4 py-2.5 shrink-0 space-y-2">
        {showThumbnails && pages.length > 0 && (
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {pages.map((p, idx) => {
              const num = idx + 1;
              const active = visiblePageNumbers.includes(num);
              const thumbSrc = resolvePageImageUrl(p, false);
              return (
                <button
                  key={p.pageNumber || num}
                  type="button"
                  onClick={() => setCurrentPage(num)}
                  className={`shrink-0 w-11 h-14 rounded-lg border overflow-hidden relative transition ${
                    active
                      ? 'border-[#0145F2] ring-2 ring-[#0145F2]/30'
                      : 'border-[#E2E8F0] opacity-75 hover:opacity-100'
                  }`}
                >
                  {thumbSrc ? (
                    <img src={thumbSrc} alt={`Page ${num}`} className="w-full h-full object-cover" />
                  ) : (
                    <div className="w-full h-full bg-[#EDF1F5] flex items-center justify-center text-[10px] font-bold text-[#5A657D]">
                      {num}
                    </div>
                  )}
                  <span className="absolute bottom-0 inset-x-0 bg-slate-900/60 text-[#FFFFFF] text-[9px] font-bold text-center">
                    {num}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-[#EDF1F5] border border-[#E2E8F0]">
            <button
              type="button"
              onClick={() => setSpreadMode('1p')}
              className={`px-2.5 py-1 rounded-lg font-bold inline-flex items-center gap-1 transition ${
                spreadMode === '1p' ? 'bg-[#FFFFFF] text-[#0145F2] shadow-sm' : 'text-[#475569]'
              }`}
            >
              <File className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>1P</span>
            </button>
            <button
              type="button"
              onClick={() => setSpreadMode('2p')}
              className={`px-2.5 py-1 rounded-lg font-bold inline-flex items-center gap-1 transition ${
                spreadMode === '2p' ? 'bg-[#FFFFFF] text-[#0145F2] shadow-sm' : 'text-[#475569]'
              }`}
            >
              <AnimatedBookOpenIcon size={14} />
              <span>2P</span>
            </button>
          </div>

          <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-[#EDF1F5] border border-[#E2E8F0]">
            {(['fit', 100, 125, 150] as ZoomMode[]).map((z) => (
              <button
                key={z}
                type="button"
                onClick={() => setZoom(z)}
                className={`px-2.5 py-1 rounded-lg font-bold transition ${
                  zoom === z ? 'bg-[#FFFFFF] text-[#0145F2] shadow-sm' : 'text-[#475569]'
                }`}
              >
                {z === 'fit' ? 'Fit' : `${z}%`}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setShowThumbnails((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border font-bold transition ${
              showThumbnails
                ? 'bg-[#EEF3FF] border-[#D6E2FF] text-[#0145F2]'
                : 'bg-[#FFFFFF] border-[#E2E8F0] text-[#475569]'
            }`}
          >
            <PanelBottom className="w-3.5 h-3.5" />
            <span>Thumbnails</span>
          </button>
        </div>
      </footer>
        </m.div>
      )}
    </AnimatePresence>
  );
};
