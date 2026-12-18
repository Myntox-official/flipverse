import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { flushSync } from 'react-dom';
import { AnimatePresence, m } from 'motion/react';
import {
  ChevronLeft, ChevronRight, ZoomIn, ZoomOut, Maximize2, Minimize2,
  Volume2, VolumeX, Grid, List, Search, Printer,
  Play, Pause, Lock, ExternalLink, X, BookOpen, Bookmark,
  BookmarkCheck, Eye, Sparkles, Image as ImageIcon, Type, Globe,
  MessageSquare, Music, Send
} from 'lucide-react';
import {
  AnimatedChevronLeftIcon,
  AnimatedChevronRightIcon,
  AnimatedDownloadIcon,
  AnimatedShareIcon,
  AnimatedVolumeIcon
} from '../icons/animated';
import {
  Flipbook,
  FlipbookInteraction,
  FlipbookPage,
  Hotspot,
  PageManifestItem,
  ReaderInputType
} from '../../types';
import { ensureFlipbookSettings } from '../../utils/flipbookMerge';
import { mergeStyleConfig } from '../../utils/editorDefaults';
import { sound } from '../../services/soundEffects';
import { AiDrawer } from './AiDrawer';
import { TurnstileWidget } from '../Common/TurnstileWidget';
import { computeSpreadPair, computeSpreadDimensions, computeSinglePageDimensions } from '../../utils/spreadLayout';
import { BookPageTurnStage, type PageTurnAnimationState } from './BookPageTurnStage';
import {
  NaturalPageTurnCanvas,
  type NaturalPageTurnHandle,
  type PageSlotMeta
} from '../reader/NaturalPageTurnCanvas';
import { usePredecodedPages } from '../../hooks/usePredecodedPages';
import {
  computeVisiblePageWindow,
  hydratePagesFromManifest,
  resolvePageImageUrl,
  type FlipbookManifestPayload
} from '../../utils/lazyPageWindow';
import { sanitizeUrl } from '../../utils/security';
import { publicSupabase } from '../../lib/supabase';
import { api } from '../../services/api';
import { authFetch, rbacApi } from '../../services/rbacApi';
import { normalizeResponseError } from '../../lib/errors/appError';
import { WebGLBookRenderer } from './WebGLBookRenderer';
import { RangeSlider } from '../ui/RangeSlider';

function toEmbedVideoUrl(rawUrl: string): string | null {
  try {
    const u = new URL(rawUrl);
    if (/youtube\.com$/i.test(u.hostname) || /^www\.youtube\.com$/i.test(u.hostname)) {
      const vid = u.searchParams.get('v');
      if (vid) return `https://www.youtube.com/embed/${encodeURIComponent(vid)}?autoplay=1`;
      const parts = u.pathname.split('/').filter(Boolean);
      if (parts[0] === 'embed' && parts[1]) return rawUrl;
      if (parts[0] === 'shorts' && parts[1]) return `https://www.youtube.com/embed/${encodeURIComponent(parts[1])}?autoplay=1`;
    }
    if (/^youtu\.be$/i.test(u.hostname)) {
      const id = u.pathname.replace(/^\/+/, '').split('/')[0];
      if (id) return `https://www.youtube.com/embed/${encodeURIComponent(id)}?autoplay=1`;
    }
    if (/vimeo\.com$/i.test(u.hostname)) {
      const id = u.pathname.replace(/^\/+/, '').split('/')[0];
      if (id && /^\d+$/.test(id)) return `https://player.vimeo.com/video/${id}?autoplay=1`;
    }
  } catch {
    return null;
  }
  return null;
}

interface FlipbookViewerProps {
  flipbook: Flipbook;
  isEditorPreview?: boolean;
  readerMode?: 'owner' | 'shared';
  shareToken?: string;
  allowAiAssistant?: boolean;
  onPageChange?: (page: number) => void;
  onHotspotClick?: (hotspot: Hotspot) => void;
  onShare?: () => void;
}

export const FlipbookViewer: React.FC<FlipbookViewerProps> = ({
  flipbook: rawFlipbook,
  isEditorPreview = false,
  readerMode = 'owner',
  shareToken,
  allowAiAssistant,
  onPageChange,
  onHotspotClick,
  onShare
}) => {
  const [manifestPages, setManifestPages] = useState<FlipbookPage[] | null>(null);
  const [unlockedFlipbook, setUnlockedFlipbook] = useState<Flipbook | null>(null);
  const sourceFlipbook = unlockedFlipbook ?? rawFlipbook;

  useEffect(() => {
    setUnlockedFlipbook(null);
  }, [rawFlipbook.id]);

  useEffect(() => {
    const pages = sourceFlipbook.pages || [];
    const needsFullHydration =
      !sourceFlipbook.manifestUrl &&
      pages.length > 0 &&
      pages.every((p) => !p.imageUrl && !p.highResUrl && !p.lowResUrl);
    if (!needsFullHydration) return;

    const controller = new AbortController();
    void api
      .getFlipbookById(sourceFlipbook.id)
      .then((full) => {
        if (controller.signal.aborted || !full) return;
        setUnlockedFlipbook(full);
      })
      .catch(() => undefined);
    return () => {
      controller.abort();
    };
  }, [sourceFlipbook.id, sourceFlipbook.manifestUrl, sourceFlipbook.pages]);

  useEffect(() => {
    if ((sourceFlipbook.pages && sourceFlipbook.pages.length > 0) || !sourceFlipbook.manifestUrl) {
      setManifestPages(null);
      return;
    }
    const controller = new AbortController();
    const manifestUrl = sourceFlipbook.manifestUrl;
    void fetch(manifestUrl, { signal: controller.signal })
      .then((res) => (res.ok ? (res.json() as Promise<FlipbookManifestPayload>) : null))
      .then((payload) => {
        if (controller.signal.aborted || !payload) return;
        const hydrated = hydratePagesFromManifest(payload, manifestUrl);
        if (hydrated.length > 0) {
          setManifestPages(hydrated);
        }
      })
      .catch(() => undefined);
    return () => {
      controller.abort();
    };
  }, [sourceFlipbook.id, sourceFlipbook.manifestUrl, sourceFlipbook.pages]);

  const effectiveStyle = useMemo(() => mergeStyleConfig(sourceFlipbook), [sourceFlipbook]);

  const { effectivePages, pageMetaByNumber } = useMemo(() => {
    const basePages = sourceFlipbook.pages && sourceFlipbook.pages.length > 0 ? sourceFlipbook.pages : manifestPages || [];
    const metaMap = new Map<number, PageManifestItem>();
    const manifest = sourceFlipbook.pageManifest;
    if (!manifest || manifest.length === 0) {
      basePages.forEach((p, idx) => {
        const pageNum = p.pageNumber || idx + 1;
        metaMap.set(pageNum, {
          pageId: `page-${pageNum}`,
          sourcePageIndex: idx,
          rotation: 0,
          isHidden: false,
          isBlank: false,
          label: pageNum === 1 ? 'Cover' : `Page ${pageNum}`,
          imageUrl: p.imageUrl,
          lowResUrl: p.lowResUrl,
          highResUrl: p.highResUrl,
          width: p.width,
          height: p.height,
          text: p.text
        });
      });
      return { effectivePages: basePages, pageMetaByNumber: metaMap };
    }
    const visible = manifest.filter((m) => !m.isHidden);
    const mapped: FlipbookPage[] = visible.map((m, idx) => {
      const pageNum = idx + 1;
      const source = basePages[m.sourcePageIndex];
      metaMap.set(pageNum, m);
      return {
        pageNumber: pageNum,
        imageUrl: m.imageUrl || source?.imageUrl || '',
        lowResUrl: m.lowResUrl ?? source?.lowResUrl,
        highResUrl: m.highResUrl ?? source?.highResUrl,
        width: m.width ?? source?.width ?? 600,
        height: m.height ?? source?.height ?? 850,
        text: m.text ?? source?.text
      };
    });
    return { effectivePages: mapped, pageMetaByNumber: metaMap };
  }, [sourceFlipbook.pages, sourceFlipbook.pageManifest, manifestPages]);

  const flipbook = useMemo<Flipbook>(() => {
    const baseSettings = ensureFlipbookSettings(sourceFlipbook.settings);
    return {
      ...sourceFlipbook,
      pages: effectivePages,
      hotspots: sourceFlipbook.hotspots || {},
      settings: {
        ...baseSettings,
        lookAndFeel: {
          ...baseSettings.lookAndFeel,
          hardCover: effectiveStyle.pageEffect.hardCover,
          sound: effectiveStyle.pageEffect.pageSoundEnabled
        }
      }
    };
  }, [sourceFlipbook, effectivePages, effectiveStyle]);
  const effectiveAllowDownload = flipbook.allowDownload ?? flipbook.settings.navigation.allowDownload;
  const effectiveAllowPrint = flipbook.allowPrint ?? flipbook.settings.navigation.allowPrint;
  const effectiveAllowAi = allowAiAssistant ?? flipbook.allowAiAssistant ?? true;
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [isUnlocked, setIsUnlocked] = useState<boolean>(
    isEditorPreview || flipbook.status !== 'password' || readerMode === 'shared'
  );
  const [passwordInput, setPasswordInput] = useState<string>('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [isVerifyingPasscode, setIsVerifyingPasscode] = useState<boolean>(false);
  const [signedPdfUrl, setSignedPdfUrl] = useState<string | null>(null);

  const [flipAnim, setFlipAnim] = useState<PageTurnAnimationState | null>(null);
  const [transitionDirection, setTransitionDirection] = useState<'next' | 'prev'>('next');
  const flipIdRef = useRef<number>(0);
  const completedFlipIdRef = useRef<number>(0);
  const queuedStepsRef = useRef<number>(0);
  const naturalCurlRef = useRef<NaturalPageTurnHandle | null>(null);
  const [isCanvasCurling, setIsCanvasCurling] = useState(false);

  const [pageViewOverride, setPageViewOverride] = useState<'single' | 'double' | null>(null);
  useEffect(() => {
    setPageViewOverride(null);
  }, [sourceFlipbook.id]);

  const rawMode = sourceFlipbook.styleConfig?.pageEffect?.mode;
  const legacyEffect = flipbook.settings.lookAndFeel.flipEffect;
  const flipEffect =
    rawMode ||
    (legacyEffect === 'webgl' || legacyEffect === 'fade' ? legacyEffect : undefined) ||
    legacyEffect ||
    'magazine';
  const defaultSinglePageMode = flipEffect === 'onepage' || flipEffect === 'one_page';
  const isSinglePageMode =
    pageViewOverride !== null ? pageViewOverride === 'single' : defaultSinglePageMode;
  const flipSpeedMs = Math.max(150, Math.min(2000, effectiveStyle.pageEffect.flipSpeedMs || 620));

  const firstPage = flipbook.pages[0];
  const [detectedPageRatio, setDetectedPageRatio] = useState<number | null>(null);
  const pageRatio = (firstPage?.width && firstPage?.height && firstPage.height > 0)
    ? (firstPage.width / firstPage.height)
    : (detectedPageRatio ?? (1 / 1.414));

  const viewportRef = useRef<HTMLDivElement>(null);
  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280
  );
  const usesNaturalCurlCanvas =
    flipEffect !== 'webgl' &&
    (flipEffect === 'magazine' ||
      flipEffect === 'book' ||
      flipEffect === 'hardcover_3d' ||
      flipEffect === 'realistic_curl' ||
      flipEffect === 'album' ||
      flipEffect === 'one_page' ||
      flipEffect === 'onepage');
  const effectiveSinglePage =
    pageViewOverride !== null
      ? pageViewOverride === 'single'
      : defaultSinglePageMode || (usesNaturalCurlCanvas && viewportWidth < 768);

  const [bookSize, setBookSize] = useState<{ width: number; height: number }>({
    width: 800,
    height: Math.round(800 / (2 / 1.414))
  });

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      setViewportWidth(rect.width);

      const horizontalPad = rect.width < 640 ? 28 : 96;
      const verticalPad = rect.height < 500 ? 24 : 48;
      const availW = Math.max(240, rect.width - horizontalPad);
      const availH = Math.max(160, rect.height - verticalPad);

      const use1P =
        pageViewOverride !== null
          ? pageViewOverride === 'single'
          : defaultSinglePageMode || (usesNaturalCurlCanvas && rect.width < 768);
      if (use1P) {
        setBookSize(computeSinglePageDimensions(availW, availH, pageRatio));
      } else {
        setBookSize(computeSpreadDimensions(availW, availH, pageRatio));
      }
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, [pageRatio, defaultSinglePageMode, pageViewOverride, usesNaturalCurlCanvas]);

  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [dragStart, setDragStart] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(flipbook.settings.lookAndFeel.sound ?? true);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [showThumbnails, setShowThumbnails] = useState<boolean>(false);
  const [showToc, setShowToc] = useState<boolean>(false);
  const [showSearch, setShowSearch] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [searchResults, setSearchResults] = useState<number[]>([]);
  const [bookmarks, setBookmarks] = useState<number[]>([]);

  const [activeMediaHotspot, setActiveMediaHotspot] = useState<Hotspot | null>(null);
  const [activeInteraction, setActiveInteraction] = useState<FlipbookInteraction | null>(null);
  const [bgAudioPlaying, setBgAudioPlaying] = useState<boolean>(false);
  const bgAudioRef = useRef<HTMLAudioElement | null>(null);

  const [showReaderInputDrawer, setShowReaderInputDrawer] = useState<boolean>(false);
  const [readerInputType, setReaderInputType] = useState<ReaderInputType>('note');
  const [readerInputText, setReaderInputText] = useState<string>('');
  const [readerInputEmail, setReaderInputEmail] = useState<string>('');
  const [readerInputSubmitting, setReaderInputSubmitting] = useState<boolean>(false);
  const [readerInputNotice, setReaderInputNotice] = useState<string | null>(null);

  const [leadCaptured, setLeadCaptured] = useState<boolean>(false);
  const [leadEmail, setLeadEmail] = useState<string>('');
  const [leadName, setLeadName] = useState<string>('');
  const [leadFieldValues, setLeadFieldValues] = useState<Record<string, string>>({});
  const [leadSubmitError, setLeadSubmitError] = useState<string | null>(null);
  const [showLeadModal, setShowLeadModal] = useState<boolean>(false);

  const [showAiDrawer, setShowAiDrawer] = useState<boolean>(false);
  const [turnstileToken, setTurnstileToken] = useState<string>('');

  const touchStartX = useRef<number | null>(null);
  const touchStartY = useRef<number | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const totalPages = flipbook.pages.length || 1;
  const pageImageUrls = useMemo(
    () => flipbook.pages.map((p) => resolvePageImageUrl(p, true)),
    [flipbook.pages]
  );
  usePredecodedPages(pageImageUrls, currentPage - 1, 4);
  const visiblePageWindow = useMemo(
    () => new Set(computeVisiblePageWindow(currentPage, totalPages, 2)),
    [currentPage, totalPages]
  );
  const [useWebGL, setUseWebGL] = useState<boolean>(flipEffect === 'webgl');

  useEffect(() => {
    setUseWebGL(flipEffect === 'webgl');
  }, [flipEffect]);

  useEffect(() => {
    if (flipbook.readerInputConfig && !flipbook.readerInputConfig.allowNotes && flipbook.readerInputConfig.allowFeedback) {
      setReaderInputType('feedback');
    }
  }, [flipbook.readerInputConfig]);

  useEffect(() => {
    setSoundEnabled(effectiveStyle.pageEffect.pageSoundEnabled ?? true);
  }, [effectiveStyle.pageEffect.pageSoundEnabled]);

  useEffect(() => {
    const audio = bgAudioRef.current;
    if (!audio) return;
    audio.volume = Math.max(0, Math.min(1, effectiveStyle.backgroundAudio.volume ?? 0.4));
    if (!effectiveStyle.backgroundAudio.enabled) {
      audio.pause();
      setBgAudioPlaying(false);
      return;
    }
    if (
      effectiveStyle.backgroundAudio.enabled &&
      effectiveStyle.backgroundAudio.autoplay &&
      isUnlocked
    ) {
      audio.play().then(() => setBgAudioPlaying(true)).catch(() => setBgAudioPlaying(false));
    }
  }, [
    effectiveStyle.backgroundAudio.enabled,
    effectiveStyle.backgroundAudio.audioUrl,
    effectiveStyle.backgroundAudio.volume,
    effectiveStyle.backgroundAudio.autoplay,
    isUnlocked
  ]);

  const effectiveLeadConfig = useMemo(() => {
    if (flipbook.leadFormConfig?.enabled) {
      return flipbook.leadFormConfig;
    }
    if (flipbook.settings.leadCapture.enabled) {
      return {
        enabled: true,
        triggerPage: flipbook.settings.leadCapture.promptPage || 2,
        title: flipbook.settings.leadCapture.title || 'Continue Reading',
        description: flipbook.settings.leadCapture.description || '',
        fields: [
          ...(flipbook.settings.leadCapture.requireName
            ? [{ id: 'full_name', label: 'Full Name', type: 'text' as const, required: true }]
            : []),
          { id: 'email', label: 'Work Email', type: 'email' as const, required: true }
        ],
        allowSkip: false,
        submitButtonLabel: 'Access Publication'
      };
    }
    return null;
  }, [flipbook.leadFormConfig, flipbook.settings.leadCapture]);

  useEffect(() => {
    if (
      readerMode !== 'shared' &&
      effectiveLeadConfig?.enabled &&
      !leadCaptured &&
      currentPage >= (effectiveLeadConfig.triggerPage || 1)
    ) {
      setShowLeadModal(true);
    }
  }, [readerMode, currentPage, effectiveLeadConfig, leadCaptured]);

  const computeSpread = useCallback((page: number): [number | null, number | null] => {
    if (effectiveSinglePage) {
      const bounded = Math.max(1, Math.min(totalPages, page));
      return [bounded, null];
    }
    return computeSpreadPair(page, totalPages);
  }, [totalPages, effectiveSinglePage]);

  useEffect(() => {
    if (!isUnlocked || isEditorPreview) return;
    let cancelled = false;
    rbacApi.getReaderState(flipbook.id).then((state) => {
      if (cancelled) return;
      if (Array.isArray(state.bookmarks) && state.bookmarks.length > 0) {
        setBookmarks(state.bookmarks);
      }
      if (typeof state.lastPage === 'number' && state.lastPage > 1 && state.lastPage <= totalPages) {
        setCurrentPage(state.lastPage);
      }
    }).catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [flipbook.id, isUnlocked, isEditorPreview, totalPages]);

  const dwellStartRef = useRef<number>(Date.now());
  const currentPageRef = useRef<number>(1);
  currentPageRef.current = currentPage;

  const consumeDwellSeconds = useCallback((): number => {
    const now = Date.now();
    const elapsed = Math.round((now - dwellStartRef.current) / 1000);
    dwellStartRef.current = now;
    return elapsed > 0 && elapsed <= 3600 ? elapsed : 0;
  }, []);

  useEffect(() => {
    if (isEditorPreview || !isUnlocked) return;
    dwellStartRef.current = Date.now();

    const flushDwell = () => {
      const secs = consumeDwellSeconds();
      if (secs >= 2) {
        api.recordAnalytics({
          flipbookId: flipbook.id,
          orgId: flipbook.orgId,
          event: 'page_turn',
          pageNumber: currentPageRef.current,
          durationSeconds: secs
        }).catch(() => {});
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushDwell();
      } else {
        dwellStartRef.current = Date.now();
      }
    };

    window.addEventListener('pagehide', flushDwell);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', flushDwell);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      flushDwell();
    };
  }, [flipbook.id, flipbook.orgId, isEditorPreview, isUnlocked, consumeDwellSeconds]);

  const completeFlip = useCallback((id: number, targetPage: number) => {
    if (completedFlipIdRef.current >= id) return;
    completedFlipIdRef.current = id;
    flushSync(() => {
      setCurrentPage(targetPage);
      setFlipAnim(null);
    });
    onPageChange?.(targetPage);
    if (!isEditorPreview) {
      const durationSeconds = consumeDwellSeconds();
      api.recordAnalytics({
        flipbookId: flipbook.id,
        orgId: flipbook.orgId,
        event: 'page_turn',
        pageNumber: targetPage,
        ...(durationSeconds > 0 ? { durationSeconds } : {})
      }).catch(() => {});
      rbacApi.saveReaderState(flipbook.id, bookmarks, targetPage).catch(() => {});
    }
    if (zoom === 1) {
      setPan({ x: 0, y: 0 });
    }
  }, [onPageChange, zoom, isEditorPreview, flipbook.id, flipbook.orgId, bookmarks, consumeDwellSeconds]);

  useEffect(() => {
    if (!flipAnim) return;
    const safetyTimer = setTimeout(() => {
      completeFlip(flipAnim.id, flipAnim.targetPage);
    }, flipSpeedMs + 280);
    return () => clearTimeout(safetyTimer);
  }, [flipAnim, flipSpeedMs, completeFlip]);

  const goToPage = useCallback((target: number) => {
    if (flipAnim) return;
    const bounded = Math.max(1, Math.min(totalPages, target));
    const [fromLeft, fromRight] = computeSpread(currentPage);
    const [toLeft, toRight] = computeSpread(bounded);

    if (fromLeft === toLeft && fromRight === toRight) return;

    if (soundEnabled) {
      sound.playPageFlip();
    }

    const targetSpreadPage = toLeft ?? bounded;
    const direction: 'next' | 'prev' = targetSpreadPage > (fromLeft ?? currentPage) ? 'next' : 'prev';

    if (
      flipEffect === 'slider' ||
      flipEffect === 'fade' ||
      flipEffect === 'editorial_fade' ||
      flipEffect === 'coverflow' ||
      flipEffect === 'cards' ||
      flipEffect === 'vertical_flip' ||
      flipEffect === 'scroll' ||
      isSinglePageMode
    ) {
      setTransitionDirection(direction);
      setCurrentPage(targetSpreadPage);
      onPageChange?.(targetSpreadPage);
      if (!isEditorPreview) {
        const durationSeconds = consumeDwellSeconds();
        api.recordAnalytics({
          flipbookId: flipbook.id,
          orgId: flipbook.orgId,
          event: 'page_turn',
          pageNumber: targetSpreadPage,
          ...(durationSeconds > 0 ? { durationSeconds } : {})
        }).catch(() => {});
        rbacApi.saveReaderState(flipbook.id, bookmarks, targetSpreadPage).catch(() => {});
      }
      if (zoom === 1) {
        setPan({ x: 0, y: 0 });
      }
      return;
    }

    const id = ++flipIdRef.current;
    setFlipAnim({
      id,
      direction,
      targetPage: targetSpreadPage,
      fromLeft,
      fromRight,
      toLeft,
      toRight,
      turningFront: direction === 'next' ? fromRight : fromLeft,
      turningBack: direction === 'next' ? toLeft : toRight
    });
  }, [
    flipAnim,
    totalPages,
    currentPage,
    soundEnabled,
    computeSpread,
    flipEffect,
    isSinglePageMode,
    zoom,
    onPageChange,
    isEditorPreview,
    flipbook.id,
    flipbook.orgId,
    bookmarks,
    consumeDwellSeconds
  ]);

  const nextPage = useCallback(() => {
    if (usesNaturalCurlCanvas && naturalCurlRef.current) {
      naturalCurlRef.current.turnNext('bottom');
      return;
    }
    if (flipAnim) {
      queuedStepsRef.current = Math.min(4, queuedStepsRef.current + 1);
      return;
    }
    if (effectiveSinglePage) {
      if (currentPage < totalPages) goToPage(currentPage + 1);
      return;
    }
    const [currentLeft] = computeSpread(currentPage);
    const nextLeft = (currentLeft ?? 1) + 2;
    if (nextLeft <= totalPages) {
      goToPage(nextLeft);
    }
  }, [computeSpread, currentPage, totalPages, goToPage, flipAnim, effectiveSinglePage, usesNaturalCurlCanvas]);

  const prevPage = useCallback(() => {
    if (usesNaturalCurlCanvas && naturalCurlRef.current) {
      naturalCurlRef.current.turnPrev('bottom');
      return;
    }
    if (flipAnim) {
      queuedStepsRef.current = Math.max(-4, queuedStepsRef.current - 1);
      return;
    }
    if (effectiveSinglePage) {
      if (currentPage > 1) goToPage(currentPage - 1);
      return;
    }
    const [currentLeft] = computeSpread(currentPage);
    if ((currentLeft ?? 1) > 1) {
      goToPage(Math.max(1, (currentLeft ?? 1) - 2));
    }
  }, [computeSpread, currentPage, goToPage, flipAnim, effectiveSinglePage, usesNaturalCurlCanvas]);

  useEffect(() => {
    if (flipAnim || queuedStepsRef.current === 0) return;
    const step = queuedStepsRef.current > 0 ? 1 : -1;
    queuedStepsRef.current -= step;
    const timer = window.setTimeout(() => {
      if (step > 0) nextPage();
      else prevPage();
    }, 16);
    return () => window.clearTimeout(timer);
  }, [flipAnim, nextPage, prevPage]);

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0].clientX;
    touchStartY.current = e.touches[0].clientY;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current === null || touchStartY.current === null) return;
    const deltaX = e.changedTouches[0].clientX - touchStartX.current;
    const deltaY = e.changedTouches[0].clientY - touchStartY.current;

    if (Math.abs(deltaX) > Math.abs(deltaY) && Math.abs(deltaX) > 40) {
      if (deltaX < 0) {
        if (flipbook.settings.navigation.direction === 'rtl') prevPage();
        else nextPage();
      } else {
        if (flipbook.settings.navigation.direction === 'rtl') nextPage();
        else prevPage();
      }
    }
    touchStartX.current = null;
    touchStartY.current = null;
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (showSearch || showLeadModal || !isUnlocked) return;
      if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') {
        if (flipbook.settings.navigation.direction === 'rtl') prevPage();
        else nextPage();
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        if (flipbook.settings.navigation.direction === 'rtl') nextPage();
        else prevPage();
      } else if (e.key === 'f' || e.key === 'F') {
        toggleFullscreen();
      } else if (e.key === 'Escape') {
        setShowThumbnails(false);
        setShowToc(false);
        setShowSearch(false);
        setActiveMediaHotspot(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [nextPage, prevPage, showSearch, showLeadModal, isUnlocked, flipAnim, flipbook.settings.navigation.direction]);

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined;
    if (isPlaying && isUnlocked && !flipAnim) {
      const delay = (flipbook.settings.navigation.autoFlipDelay || 5) * 1000;
      timer = setInterval(() => {
        const [left] = computeSpread(currentPage);
        if ((left ?? 1) + 2 > totalPages) {
          setIsPlaying(false);
        } else {
          nextPage();
        }
      }, delay);
    }
    return () => clearInterval(timer);
  }, [isPlaying, isUnlocked, currentPage, totalPages, flipbook.settings.navigation.autoFlipDelay, nextPage, flipAnim, computeSpread]);

  const toggleFullscreen = () => {
    if (!containerRef.current) return;
    if (!document.fullscreenElement) {
      containerRef.current.requestFullscreen().then(() => setIsFullscreen(true)).catch(() => {});
    } else {
      document.exitFullscreen().then(() => setIsFullscreen(false)).catch(() => {});
    }
  };

  const handleZoomIn = () => setZoom(z => Math.min(2.5, z + 0.25));
  const handleZoomOut = () => {
    setZoom(z => {
      const next = Math.max(1, z - 0.25);
      if (next === 1) setPan({ x: 0, y: 0 });
      return next;
    });
  };

  const handleDoubleClick = () => {
    if (!flipbook.settings.navigation.allowZoom) return;
    if (zoom === 1) {
      setZoom(1.8);
    } else {
      setZoom(1);
      setPan({ x: 0, y: 0 });
    }
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    if (zoom > 1) {
      setIsDragging(true);
      setDragStart({ x: e.clientX - pan.x, y: e.clientY - pan.y });
    }
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (isDragging && zoom > 1) {
      setPan({ x: e.clientX - dragStart.x, y: e.clientY - dragStart.y });
    }
  };

  const handleMouseUp = () => setIsDragging(false);

  const handleSearch = (q: string) => {
    setSearchQuery(q);
    if (!q.trim()) {
      setSearchResults([]);
      return;
    }
    const matches: number[] = [];
    flipbook.pages.forEach(p => {
      if (p.text && p.text.toLowerCase().includes(q.toLowerCase())) {
        matches.push(p.pageNumber);
      }
    });
    setSearchResults(matches);
  };

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passwordInput.trim() || isVerifyingPasscode) return;

    setIsVerifyingPasscode(true);
    setPasswordError(null);

    try {

      if (publicSupabase) {
        const { data, error } = await publicSupabase.functions.invoke('verify-passcode', {
          body: {
            flipbookId: flipbook.id,
            passcode: passwordInput,
            turnstileToken
          }
        });
        if (!error && data?.unlocked) {
          if (data.signedUrl) setSignedPdfUrl(data.signedUrl);
          setIsUnlocked(true);
          return;
        }
        if (error || data?.error) {
          throw new Error(data?.error || error?.message || 'Incorrect passcode.');
        }
      }

      const endpoint = `/api/flipbooks/${encodeURIComponent(flipbook.id)}/verify-passcode`;
      const res = await authFetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          passcode: passwordInput,
          turnstileToken
        })
      });

      if (!res.ok) {
        throw await normalizeResponseError(res, endpoint);
      }
      const body = (await res.json()) as { unlocked?: boolean; flipbook?: Flipbook; signedUrl?: string; message?: string; error?: string };
      if (!body.unlocked) {
        throw new Error(body.message || body.error || 'Incorrect password. Please try again.');
      }

      if (body.flipbook) {
        setUnlockedFlipbook(body.flipbook as Flipbook);
      }
      if (body.signedUrl) setSignedPdfUrl(body.signedUrl);
      setIsUnlocked(true);
      setPasswordError(null);
    } catch (err: unknown) {
      setPasswordError(err instanceof Error ? err.message : 'Incorrect password. Please try again.');
    } finally {
      setIsVerifyingPasscode(false);
    }
  };

  const handleHotspotAction = (hotspot: Hotspot) => {
    if (onHotspotClick) {
      onHotspotClick(hotspot);
    }

    if (hotspot.type === 'link' && hotspot.url) {
      const safeUrl = sanitizeUrl(hotspot.url);
      if (safeUrl) {
        window.open(safeUrl, '_blank', 'noopener,noreferrer');
      }
    } else if (hotspot.type === 'page' && hotspot.targetPage) {
      goToPage(hotspot.targetPage);
    } else if (hotspot.type === 'video' || hotspot.type === 'audio') {
      setActiveMediaHotspot(hotspot);
    }
  };

  const handleLeadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLeadSubmitError(null);
    const fields = effectiveLeadConfig?.fields || [];
    const emailField = fields.find((f) => f.type === 'email');
    const nameField = fields.find((f) => f.id === 'full_name' || f.label.toLowerCase().includes('name'));
    const resolvedEmail = (emailField ? leadFieldValues[emailField.id] : leadEmail || '').trim();
    const resolvedName = (nameField ? leadFieldValues[nameField.id] : leadName || '').trim();

    if (isEditorPreview) {
      setLeadCaptured(true);
      setShowLeadModal(false);
      return;
    }

    const customFields: Record<string, string> = {};
    for (const f of fields) {
      const val = (leadFieldValues[f.id] ?? '').trim();
      if (val && f.id !== emailField?.id && f.id !== nameField?.id) {
        customFields[f.label || f.id] = val;
      }
    }

    try {
      await api.recordLead(
        flipbook.id,
        resolvedEmail,
        resolvedName || undefined,
        currentPage,
        Object.keys(customFields).length > 0 ? customFields : undefined
      );
      setLeadCaptured(true);
      setShowLeadModal(false);
    } catch (err: unknown) {
      setLeadSubmitError(err instanceof Error ? err.message : 'Unable to submit details.');
    }
  };

  const handlePrint = () => {
    if (!effectiveAllowPrint) return;
    window.print();
  };

  const handleDownload = () => {
    if (!effectiveAllowDownload) return;
    const pdfTarget = signedPdfUrl || flipbook.pdfUrl;
    const fallbackImg = flipbook.pages[0]?.highResUrl || flipbook.pages[0]?.imageUrl || '';
    const downloadTarget = pdfTarget || fallbackImg;
    if (downloadTarget) {
      if (!isEditorPreview) {
        api.recordAnalytics({ flipbookId: flipbook.id, orgId: flipbook.orgId, event: 'download', pageNumber: currentPage }).catch(() => {});
      }
      const a = document.createElement('a');
      a.href = downloadTarget;
      a.download = pdfTarget
        ? `${flipbook.title.replace(/\s+/g, '_')}.pdf`
        : `${flipbook.title.replace(/\s+/g, '_')}-cover.jpg`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    }
  };

  const toggleBookmark = (page: number) => {
    setBookmarks(prev => {
      const next = prev.includes(page) ? prev.filter(p => p !== page) : [...prev, page];
      if (!isEditorPreview) {
        rbacApi.saveReaderState(flipbook.id, next, currentPage).catch(() => {});
      }
      return next;
    });
  };

  const toggleBgAudio = () => {
    const audio = bgAudioRef.current;
    if (!audio) return;
    if (bgAudioPlaying) {
      audio.pause();
      setBgAudioPlaying(false);
    } else {
      audio.play().then(() => setBgAudioPlaying(true)).catch(() => setBgAudioPlaying(false));
    }
  };

  const handleInteractionClick = (interaction: FlipbookInteraction) => {
    if (!isEditorPreview) {
      api.recordAnalytics({
        flipbookId: flipbook.id,
        orgId: flipbook.orgId,
        event: 'hotspot_click',
        hotspotId: interaction.id,
        pageNumber: currentPage
      }).catch(() => {});
    }
    if (interaction.type === 'link') {
      const targetPage = Number(interaction.payload?.pageNumber);
      const rawUrl = String(interaction.payload?.url ?? '').trim();
      if (targetPage && Number.isInteger(targetPage) && targetPage >= 1 && !rawUrl) {
        goToPage(targetPage);
        return;
      }
      const safe = sanitizeUrl(rawUrl);
      if (safe) {
        if (interaction.payload?.openInNewTab === false) {
          window.location.href = safe;
        } else {
          window.open(safe, '_blank', 'noopener,noreferrer');
        }
        return;
      }
    }
    setActiveInteraction(interaction);
  };

  const handleReaderInputSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!readerInputText.trim() || readerInputSubmitting) return;
    const pageMeta = pageMetaByNumber.get(currentPage);
    const pageId = pageMeta?.pageId ?? `page-${currentPage}`;
    setReaderInputSubmitting(true);
    setReaderInputNotice(null);
    try {
      if (readerMode === 'shared' && shareToken) {
        await api.submitSharedReaderInput(shareToken, {
          pageId,
          inputType: readerInputType,
          readerIdentifier: readerInputEmail.trim() || undefined,
          content: {
            text: readerInputText.trim(),
            pageNumber: currentPage
          }
        });
        setReaderInputNotice('Submitted for this page.');
      } else if (!isEditorPreview) {
        await api.submitReaderInput(flipbook.id, {
          pageId,
          inputType: readerInputType,
          readerIdentifier: readerInputEmail.trim() || undefined,
          content: {
            text: readerInputText.trim(),
            pageNumber: currentPage
          }
        });
        setReaderInputNotice('Submitted for this page.');
      } else {
        setReaderInputNotice('Preview note captured locally.');
      }
      setReaderInputText('');
    } catch (err: unknown) {
      setReaderInputNotice(err instanceof Error ? err.message : 'Unable to submit feedback.');
    } finally {
      setReaderInputSubmitting(false);
    }
  };

  const getBackgroundStyle = (): React.CSSProperties => {
    const bg = effectiveStyle.background;
    const defaultCanvas: React.CSSProperties = {
      backgroundColor: '#EDF1F5'
    };
    if (bg.type === 'solid') {
      return { backgroundColor: bg.color || '#EDF1F5' };
    }
    if (bg.type === 'gradient') {
      return {
        background: `linear-gradient(${bg.gradientAngle ?? 135}deg, ${bg.gradientFrom || '#EDF1F5'}, ${bg.gradientTo || '#E0E8FF'})`
      };
    }
    return defaultCanvas;
  };

  const [currentLeft, currentRight] = computeSpread(currentPage);
  const canGoPrev = effectiveSinglePage ? currentPage > 1 : (currentLeft ?? 1) > 1;
  const canGoNext = effectiveSinglePage ? currentPage < totalPages : (currentLeft ?? 1) + 2 <= totalPages;

  const renderPage = (
    pageNum: number | null,
    side: 'left' | 'right' | 'single',
    isTurningSheet: boolean = false
  ) => {
    const isLeft = side === 'left';
    const isRight = side === 'right';
    const radiusClass =
      side === 'left'
        ? 'rounded-l-lg rounded-r-[2px] border-r border-[#DCE3EC]'
        : side === 'right'
          ? 'rounded-r-lg rounded-l-[2px] border-l border-[#DCE3EC]'
          : 'rounded-lg border border-[#DCE3EC]';

    if (!pageNum) {
      return (
        <div
          className={`w-full h-full bg-[#EDF1F5] flex flex-col items-center justify-center p-6 text-center select-none ${radiusClass}`}
        >
          <div className="w-10 h-10 rounded-lg bg-[#E0E8FF] flex items-center justify-center text-[#0145F2] mb-2">
            <BookOpen className="w-5 h-5" />
          </div>
          <span className="text-xs font-semibold text-[#5A657D] tracking-wider uppercase truncate max-w-[160px]">
            {effectiveStyle.titleCard.title || flipbook.title}
          </span>
          <span className="text-[10px] text-[#5A657D] mt-0.5">End of Publication</span>
        </div>
      );
    }
    const pageData = flipbook.pages.find(p => p.pageNumber === pageNum);
    if (!pageData) return null;

    const pageMeta = pageMetaByNumber.get(pageNum);
    const pageId = pageMeta?.pageId ?? `page-${pageNum}`;
    const rotation = pageMeta?.rotation ?? 0;
    const isBlank = pageMeta?.isBlank ?? false;
    const pageInteractions = (flipbook.interactions || []).filter(i => i.pageId === pageId);

    const isBookmarked = bookmarks.includes(pageNum);
    const isNearVisible = visiblePageWindow.has(pageNum);
    const resolvedSrc = resolvePageImageUrl(pageData, true);

    return (
      <div
        className={`relative w-full h-full bg-[#FFFFFF] select-none overflow-hidden ${radiusClass}`}
      >
        {isBlank ? (
          <div className="w-full h-full flex items-center justify-center bg-[#FFFFFF] text-xs text-[#5A657D]">
            {pageMeta?.label || `Page ${pageNum}`}
          </div>
        ) : useWebGL ? (
          <WebGLBookRenderer
            imageUrl={resolvedSrc}
            flipProgress={isTurningSheet ? 0.55 : 0}
            direction={isLeft ? 'prev' : 'next'}
            width={Math.round(pageData.width || 600)}
            height={Math.round(pageData.height || 850)}
            className="w-full h-full object-contain pointer-events-none"
          />
        ) : (
          <img
            key={pageNum}
            src={resolvedSrc}
            alt={`Page ${pageNum}`}
            decoding="async"
            loading={isNearVisible ? 'eager' : 'lazy'}
            style={rotation ? { transform: `rotate(${rotation}deg)` } : undefined}
            onLoad={(e) => {
              if (pageNum === 1 && (!firstPage?.width || !firstPage?.height) && !detectedPageRatio) {
                const img = e.currentTarget;
                if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                  setDetectedPageRatio(img.naturalWidth / img.naturalHeight);
                }
              }
            }}
            className="w-full h-full object-contain pointer-events-none"
            draggable={false}
          />
        )}

        {isLeft && (
          <div
            className="absolute top-0 right-0 bottom-0 w-9 pointer-events-none"
            style={{ background: 'linear-gradient(270deg, rgba(10,17,40,0.09) 0%, rgba(10,17,40,0.025) 45%, rgba(10,17,40,0) 100%)' }}
          />
        )}
        {isRight && (
          <div
            className="absolute top-0 left-0 bottom-0 w-9 pointer-events-none"
            style={{ background: 'linear-gradient(90deg, rgba(10,17,40,0.09) 0%, rgba(10,17,40,0.025) 45%, rgba(10,17,40,0) 100%)' }}
          />
        )}

        {flipbook.settings.lookAndFeel.hardCover && (
          <div className={`absolute inset-0 border-2 border-[#DCE3EC] pointer-events-none ${radiusClass}`} />
        )}

        {!isTurningSheet && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              toggleBookmark(pageNum);
            }}
            title={isBookmarked ? 'Remove Bookmark' : 'Bookmark this page'}
            className={`absolute top-0 ${isLeft ? 'left-0 rounded-br-lg border-t-0 border-l-0' : 'right-0 rounded-bl-lg border-t-0 border-r-0'} z-20 p-1.5 bg-[#FFFFFF]/95 hover:bg-[#E0E8FF] border border-[#DCE3EC] text-[#0A1128] transition shadow-card`}
          >
            {isBookmarked ? (
              <BookmarkCheck className="w-4 h-4 text-[#0145F2] fill-[#0145F2]" />
            ) : (
              <Bookmark className="w-4 h-4 text-[#5A657D] hover:text-[#0145F2]" />
            )}
          </button>
        )}

        {!isTurningSheet && pageInteractions.map(interaction => {
          const label = String(interaction.payload?.label ?? interaction.payload?.caption ?? '');
          return (
            <button
              key={interaction.id}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleInteractionClick(interaction);
              }}
              aria-label={label || `${interaction.type} hotspot`}
              title={label || interaction.type}
              className="absolute rounded-lg border-2 border-[#0145F2] bg-[#E0E8FF]/65 hover:bg-[#E0E8FF]/90 flex items-center justify-center transition-all hover:scale-[1.03] shadow-card group"
              style={{
                left: `${interaction.xPct}%`,
                top: `${interaction.yPct}%`,
                width: `${interaction.wPct}%`,
                height: `${interaction.hPct}%`,
                zIndex: 20 + (interaction.zIndex || 1),
              }}
            >
              <span className="w-6 h-6 rounded-lg bg-[#0145F2] text-[#FFFFFF] flex items-center justify-center shadow-card">
                {interaction.type === 'link' && <ExternalLink className="w-3.5 h-3.5" />}
                {interaction.type === 'image' && <ImageIcon className="w-3.5 h-3.5" />}
                {interaction.type === 'text' && <Type className="w-3.5 h-3.5" />}
                {interaction.type === 'video' && <Play className="w-3.5 h-3.5 ml-0.5 fill-current" />}
                {interaction.type === 'audio' && <Volume2 className="w-3.5 h-3.5" />}
                {interaction.type === 'web' && <Globe className="w-3.5 h-3.5" />}
              </span>
              {label && (
                <span className="absolute -bottom-8 left-1/2 -translate-x-1/2 whitespace-nowrap bg-[#FFFFFF] text-[#0A1128] border border-[#DCE3EC] text-[11px] font-medium px-2 py-1 rounded-lg shadow-card opacity-0 group-hover:opacity-100 transition pointer-events-none z-30">
                  {label}
                </span>
              )}
            </button>
          );
        })}

        {!isTurningSheet && flipbook.hotspots[pageNum]?.map(hs => (
          <div
            key={hs.id}
            onClick={(e) => {
              e.stopPropagation();
              handleHotspotAction(hs);
            }}
            title={hs.tooltip || hs.title}
            className="absolute z-20 cursor-pointer group transition-all duration-200"
            style={{
              left: `${hs.x}%`,
              top: `${hs.y}%`,
              width: `${hs.width}%`,
              height: `${hs.height}%`,
            }}
          >
            <div className="w-full h-full rounded-lg border-2 border-[#0145F2] bg-[#E0E8FF]/60 hover:bg-[#E0E8FF]/85 flex items-center justify-center transition-all group-hover:scale-[1.02] shadow-card">
              {hs.type === 'video' && (
                <div className="w-8 h-8 rounded-lg bg-[#0145F2] text-[#FFFFFF] flex items-center justify-center shadow-card animate-pulse">
                  <Play className="w-4 h-4 ml-0.5 fill-current" />
                </div>
              )}
              {hs.type === 'link' && (
                <div className="w-7 h-7 rounded-lg bg-[#0145F2] text-[#FFFFFF] flex items-center justify-center shadow-card">
                  <ExternalLink className="w-3.5 h-3.5" />
                </div>
              )}
              {hs.type === 'audio' && (
                <div className="w-7 h-7 rounded-lg bg-[#0035C0] text-[#FFFFFF] flex items-center justify-center shadow-card">
                  <Volume2 className="w-3.5 h-3.5" />
                </div>
              )}
            </div>

            {hs.title && (
              <div className="absolute -bottom-8 left-1/2 -translate-x-1/2 whitespace-nowrap bg-[#FFFFFF] text-[#0A1128] border border-[#DCE3EC] text-[11px] font-medium px-2 py-1 rounded-lg shadow-card opacity-0 group-hover:opacity-100 transition pointer-events-none z-30">
                {hs.title}
              </div>
            )}
          </div>
        ))}
      </div>
    );
  };

  const renderInteractiveOverlay = (pageNum: number | null, side: 'left' | 'right' | 'single' = 'single') => {
    if (!pageNum) return null;
    const pageMeta = pageMetaByNumber.get(pageNum);
    const pageId = pageMeta?.pageId ?? `page-${pageNum}`;
    const pageInteractions = (flipbook.interactions || []).filter((i) => i.pageId === pageId);
    const isBookmarked = bookmarks.includes(pageNum);
    const cornerPosClass =
      side === 'left'
        ? '-top-2 -left-2 md:top-0 md:-left-10'
        : '-top-2 -right-2 md:top-0 md:-right-10';

    return (
      <>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            toggleBookmark(pageNum);
          }}
          title={isBookmarked ? 'Remove Bookmark' : 'Bookmark this page'}
          className={`pointer-events-auto absolute ${cornerPosClass} z-20 p-1.5 rounded-lg bg-[#FFFFFF]/95 hover:bg-[#E0E8FF] border border-[#DCE3EC] text-[#0A1128] transition shadow-card`}
        >
          {isBookmarked ? (
            <BookmarkCheck className="w-4 h-4 text-[#0145F2] fill-[#0145F2]" />
          ) : (
            <Bookmark className="w-4 h-4 text-[#5A657D] hover:text-[#0145F2]" />
          )}
        </button>

        {pageInteractions.map((interaction) => {
          const label = String(interaction.payload?.label ?? interaction.payload?.caption ?? '');
          return (
            <button
              key={interaction.id}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleInteractionClick(interaction);
              }}
              aria-label={label || `${interaction.type} hotspot`}
              title={label || interaction.type}
              className="pointer-events-auto absolute rounded-lg border-2 border-[#0145F2] bg-[#E0E8FF]/65 hover:bg-[#E0E8FF]/90 flex items-center justify-center transition-all hover:scale-[1.03] shadow-card group"
              style={{
                left: `${interaction.xPct}%`,
                top: `${interaction.yPct}%`,
                width: `${interaction.wPct}%`,
                height: `${interaction.hPct}%`,
                zIndex: 20 + (interaction.zIndex || 1)
              }}
            >
              <span className="w-6 h-6 rounded-lg bg-[#0145F2] text-[#FFFFFF] flex items-center justify-center shadow-card">
                {interaction.type === 'link' && <ExternalLink className="w-3.5 h-3.5" />}
                {interaction.type === 'image' && <ImageIcon className="w-3.5 h-3.5" />}
                {interaction.type === 'text' && <Type className="w-3.5 h-3.5" />}
                {interaction.type === 'video' && <Play className="w-3.5 h-3.5 ml-0.5 fill-current" />}
                {interaction.type === 'audio' && <Volume2 className="w-3.5 h-3.5" />}
                {interaction.type === 'web' && <Globe className="w-3.5 h-3.5" />}
              </span>
              {label && (
                <span className="absolute -bottom-8 left-1/2 -translate-x-1/2 whitespace-nowrap bg-[#FFFFFF] text-[#0A1128] border border-[#DCE3EC] text-[11px] font-medium px-2 py-1 rounded-lg shadow-card opacity-0 group-hover:opacity-100 transition pointer-events-none z-30">
                  {label}
                </span>
              )}
            </button>
          );
        })}

        {flipbook.hotspots[pageNum]?.map((hs) => (
          <div
            key={hs.id}
            onClick={(e) => {
              e.stopPropagation();
              handleHotspotAction(hs);
            }}
            title={hs.tooltip || hs.title}
            className="pointer-events-auto absolute z-20 cursor-pointer group transition-all duration-200"
            style={{
              left: `${hs.x}%`,
              top: `${hs.y}%`,
              width: `${hs.width}%`,
              height: `${hs.height}%`
            }}
          >
            <div className="w-full h-full rounded-lg border-2 border-[#0145F2] bg-[#E0E8FF]/60 hover:bg-[#E0E8FF]/85 flex items-center justify-center transition-all group-hover:scale-[1.02] shadow-card">
              {hs.type === 'video' && (
                <div className="w-8 h-8 rounded-lg bg-[#0145F2] text-[#FFFFFF] flex items-center justify-center shadow-card animate-pulse">
                  <Play className="w-4 h-4 ml-0.5 fill-current" />
                </div>
              )}
              {hs.type === 'link' && (
                <div className="w-7 h-7 rounded-lg bg-[#0145F2] text-[#FFFFFF] flex items-center justify-center shadow-card">
                  <ExternalLink className="w-3.5 h-3.5" />
                </div>
              )}
              {hs.type === 'audio' && (
                <div className="w-7 h-7 rounded-lg bg-[#0035C0] text-[#FFFFFF] flex items-center justify-center shadow-card">
                  <Volume2 className="w-3.5 h-3.5" />
                </div>
              )}
            </div>
            {hs.title && (
              <div className="absolute -bottom-8 left-1/2 -translate-x-1/2 whitespace-nowrap bg-[#FFFFFF] text-[#0A1128] border border-[#DCE3EC] text-[11px] font-medium px-2 py-1 rounded-lg shadow-card opacity-0 group-hover:opacity-100 transition pointer-events-none z-30">
                {hs.title}
              </div>
            )}
          </div>
        ))}
      </>
    );
  };

  return (
    <div
      ref={containerRef}
      className={`relative w-full h-full flex flex-col select-none overflow-hidden transition-colors ${
        isFullscreen ? 'fixed inset-0 z-50' : 'relative'
      }`}
      style={getBackgroundStyle()}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      onContextMenu={(e) => {
        if (!effectiveAllowDownload || readerMode === 'shared') {
          e.preventDefault();
        }
      }}
    >
      {!effectiveAllowPrint && (
        <style>{`@media print { body, * { display: none !important; } }`}</style>
      )}

      {effectiveStyle.background.type === 'image' && effectiveStyle.background.imageUrl && (
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            backgroundImage: `url(${effectiveStyle.background.imageUrl})`,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
            filter: effectiveStyle.background.blurPx > 0 ? `blur(${effectiveStyle.background.blurPx}px)` : undefined,
            opacity: effectiveStyle.background.opacity ?? 1
          }}
        />
      )}

      {effectiveStyle.backgroundAudio.enabled && effectiveStyle.backgroundAudio.audioUrl && (
        <audio
          ref={bgAudioRef}
          src={effectiveStyle.backgroundAudio.audioUrl}
          loop={effectiveStyle.backgroundAudio.loop}
          onEnded={() => setBgAudioPlaying(false)}
        />
      )}

      {!isUnlocked && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-[#EDF1F5]/90 backdrop-blur-md p-4">
          <div className="max-w-md w-full bg-[#FFFFFF] border border-[#DCE3EC] rounded-lg shadow-card p-8 text-center">
            <div className="w-14 h-14 bg-[#E0E8FF] text-[#0145F2] rounded-lg flex items-center justify-center mx-auto mb-4">
              <Lock className="w-7 h-7" />
            </div>
            <h2 className="text-2xl font-bold text-[#0A1128] mb-2">Protected Publication</h2>
            <p className="text-[#5A657D] text-sm mb-6">
              This publication requires a password to access. Please enter the passcode provided by the publisher.
            </p>
            <form onSubmit={handleUnlock} className="space-y-4">
              <input
                type="password"
                placeholder="Enter password..."
                value={passwordInput}
                onChange={e => setPasswordInput(e.target.value)}
                className={`w-full px-4 py-3 rounded-lg border bg-[#FFFFFF] text-[#0A1128] text-center font-medium focus:outline-none ${
                  passwordError ? 'border-[#FDA4AF] focus:ring-2 focus:ring-[#FECDD3] bg-[#FFF1F2]' : 'border-[#DCE3EC] focus:border-[#0145F2] focus:ring-4 focus:ring-[#E0E8FF]'
                }`}
                autoFocus
              />
              {passwordError && (
                <p className="text-[#BE123C] text-xs font-medium">{passwordError}</p>
              )}
              <TurnstileWidget
                onVerify={token => setTurnstileToken(token)}
                theme="light"
                className="my-2 flex justify-center"
              />
              <button
                type="submit"
                disabled={isVerifyingPasscode}
                className="w-full bg-[#0145F2] hover:bg-[#0035C0] disabled:opacity-60 text-[#FFFFFF] font-semibold py-3 px-4 rounded-lg transition shadow-card active:scale-[0.98]"
              >
                {isVerifyingPasscode ? 'Verifying...' : 'Unlock Flipbook'}
              </button>
            </form>
          </div>
        </div>
      )}

      {effectiveStyle.titleCard.visible && (
        <div
          className={`absolute top-4 left-4 right-4 z-30 flex items-center pointer-events-none no-print ${
            effectiveStyle.titleCard.position === 'top-center' ? 'justify-center' : 'justify-between'
          }`}
        >
          <div
            className={`pointer-events-auto flex items-center gap-3 px-4 py-2 rounded-lg text-[#0A1128] ${
              effectiveStyle.titleCard.showCardBackground
                ? 'bg-[#FFFFFF]/95 backdrop-blur-md border border-[#DCE3EC] shadow-card'
                : ''
            }`}
          >
            <BookOpen className="w-4 h-4 text-[#0145F2] shrink-0" />
            <div className="min-w-0">
              <div className="text-sm font-semibold tracking-wide truncate">
                {effectiveStyle.titleCard.title || flipbook.title}
              </div>
              {effectiveStyle.titleCard.subtitle && (
                <div className="text-[11px] text-[#5A657D] truncate">
                  {effectiveStyle.titleCard.subtitle}
                </div>
              )}
            </div>
          </div>

          {effectiveStyle.titleCard.position !== 'top-center' && flipbook.settings.branding.showWatermark && (
            <a
              href="https://flipverse.app"
              target="_blank"
              rel="noreferrer"
              className="pointer-events-auto flex items-center gap-2 bg-[#FFFFFF]/95 hover:bg-[#E0E8FF] backdrop-blur-md px-3.5 py-1.5 rounded-lg border border-[#DCE3EC] text-[#5A657D] text-xs font-medium transition shadow-card"
            >
              <span className="w-2 h-2 rounded-lg bg-[#0145F2]"></span>
              <span>Powered by <strong className="text-[#0145F2]">Flipverse</strong></span>
            </a>
          )}
        </div>
      )}

      {effectiveStyle.logo.enabled && effectiveStyle.logo.imageUrl && (
        <div
          className={`absolute z-30 pointer-events-auto no-print ${
            effectiveStyle.logo.position === 'top-right'
              ? 'top-4 right-4'
              : effectiveStyle.logo.position === 'bottom-left'
                ? 'bottom-20 left-4'
                : effectiveStyle.logo.position === 'bottom-right'
                  ? 'bottom-20 right-4'
                  : effectiveStyle.titleCard.visible && effectiveStyle.titleCard.position === 'top-left'
                    ? 'top-20 left-4'
                    : 'top-4 left-4'
          }`}
        >
          {(() => {
            const safeLogoHref = sanitizeUrl(effectiveStyle.logo.linkUrl || '');
            return safeLogoHref ? (
              <a
                href={safeLogoHref}
                target="_blank"
                rel="noreferrer"
                className="block rounded-lg bg-[#FFFFFF]/90 p-1.5 border border-[#DCE3EC] shadow-card hover:opacity-90 transition"
              >
                <img
                  src={effectiveStyle.logo.imageUrl}
                  alt="Brand logo"
                  style={{ width: `${effectiveStyle.logo.widthPx || 112}px` }}
                  className="h-auto object-contain"
                />
              </a>
            ) : (
              <div className="rounded-lg bg-[#FFFFFF]/90 p-1.5 border border-[#DCE3EC] shadow-card">
                <img
                  src={effectiveStyle.logo.imageUrl}
                  alt="Brand logo"
                  style={{ width: `${effectiveStyle.logo.widthPx || 112}px` }}
                  className="h-auto object-contain"
                />
              </div>
            );
          })()}
        </div>
      )}

      <div
        ref={viewportRef}
        className="flex-1 w-full h-full relative flex items-center justify-center p-4 md:p-8 cursor-default overflow-hidden no-print"
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onDoubleClick={handleDoubleClick}
      >

        <button
          type="button"
          onClick={prevPage}
          disabled={!canGoPrev}
          aria-label="Previous Spread"
          className={`absolute left-3 md:left-6 z-30 w-11 h-11 md:w-[52px] md:h-[52px] rounded-lg bg-[#FFFFFF] hover:bg-[#E0E8FF] text-[#0A1128] border border-[#DCE3EC] flex items-center justify-center shadow-card transition-all duration-200 active:scale-90 ${
            !canGoPrev ? 'opacity-30 cursor-not-allowed' : 'opacity-95 hover:opacity-100 hover:scale-105'
          }`}
        >
          <ChevronLeft className="w-6 h-6 md:w-7 md:h-7" />
        </button>

        <div
          className="relative transition-transform duration-200 ease-out flex items-center justify-center"
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            transformOrigin: 'center center',
            perspective: '2400px',
          }}
        >
          <div
            className="relative flex items-center justify-center"
            style={{
              width: `${bookSize.width}px`,
              height: `${bookSize.height}px`,
              transformStyle: 'preserve-3d',
            }}
          >
            {usesNaturalCurlCanvas ? (
              <div className="relative w-full h-full">
                <NaturalPageTurnCanvas
                  ref={naturalCurlRef}
                  pageUrls={pageImageUrls}
                  pageMeta={flipbook.pages.map((p): PageSlotMeta => {
                    const meta = pageMetaByNumber.get(p.pageNumber);
                    return {
                      rotation: meta?.rotation ?? 0,
                      isBlank: meta?.isBlank ?? false,
                      label: meta?.label
                    };
                  })}
                  spreadStartIndex={Math.max(0, (effectiveSinglePage ? currentPage : currentLeft ?? currentPage) - 1)}
                  pageWidth={effectiveSinglePage ? bookSize.width : Math.round(bookSize.width / 2)}
                  pageHeight={bookSize.height}
                  flipSpeedMs={flipSpeedMs}
                  paperHardness={
                    effectiveStyle.pageEffect.paperHardness ??
                    (flipEffect === 'magazine'
                      ? 'soft'
                      : flipEffect === 'album' || flipEffect === 'hardcover_3d'
                        ? 'stiff'
                        : 'medium')
                  }
                  paperFinish={effectiveStyle.pageEffect.paperFinish ?? 'satin'}
                  hardcoverSpine={effectiveStyle.pageEffect.hardCover || flipEffect === 'hardcover_3d'}
                  isSinglePage={effectiveSinglePage}
                  readingDirection={effectiveStyle.pageEffect.readingDirection ?? 'ltr'}
                  onSpreadChange={(nextIdx) => {
                    const nextPageNum = Math.max(1, Math.min(totalPages, nextIdx + 1));
                    completeFlip(++flipIdRef.current, nextPageNum);
                  }}
                  onFlipSound={() => {
                    if (soundEnabled) sound.playPageFlip();
                  }}
                  onCurlingChange={setIsCanvasCurling}
                />
                {!isCanvasCurling && (
                  <div className="absolute inset-0 pointer-events-none flex">
                    {effectiveSinglePage ? (
                      <div className="relative w-full h-full">
                        {renderInteractiveOverlay(currentPage, 'single')}
                      </div>
                    ) : (
                      <>
                        <div className="relative w-1/2 h-full">
                          {renderInteractiveOverlay(currentLeft, 'left')}
                        </div>
                        <div className="relative w-1/2 h-full">
                          {renderInteractiveOverlay(currentRight, 'right')}
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <BookPageTurnStage
                effectMode={flipEffect}
                flipSpeedMs={flipSpeedMs}
                hardCover={effectiveStyle.pageEffect.hardCover}
                shadows={flipbook.settings.lookAndFeel.shadows}
                readingDirection={effectiveStyle.pageEffect.readingDirection}
                paperHardness={effectiveStyle.pageEffect.paperHardness}
                paperFinish={effectiveStyle.pageEffect.paperFinish}
                isSinglePage={effectiveSinglePage}
                currentPage={currentPage}
                currentLeft={currentLeft}
                currentRight={currentRight}
                flipAnim={flipAnim}
                slideDirection={transitionDirection}
                transitionKey={effectiveSinglePage ? `single-${currentPage}` : `spread-${currentLeft ?? 1}-${currentRight ?? 'end'}`}
                canGoPrev={canGoPrev}
                canGoNext={canGoNext}
                onPrevSpread={prevPage}
                onNextSpread={nextPage}
                onFlipComplete={completeFlip}
                renderPage={(pageNum, side, isTurningSheet) =>
                  renderPage(pageNum, side, isTurningSheet)
                }
              />
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={nextPage}
          disabled={!canGoNext}
          aria-label="Next Spread"
          className={`absolute right-3 md:right-6 z-30 w-11 h-11 md:w-[52px] md:h-[52px] rounded-lg bg-[#FFFFFF] hover:bg-[#E0E8FF] text-[#0A1128] border border-[#DCE3EC] flex items-center justify-center shadow-card transition-all duration-200 active:scale-90 ${
            !canGoNext ? 'opacity-30 cursor-not-allowed' : 'opacity-95 hover:opacity-100 hover:scale-105'
          }`}
        >
          <ChevronRight className="w-6 h-6 md:w-7 md:h-7" />
        </button>
      </div>

      <AnimatePresence>
        {showThumbnails && (
          <m.div
            key="viewer-thumbnails"
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            className="absolute bottom-20 left-4 right-4 z-40 bg-[#FFFFFF] border border-[#DCE3EC] rounded-lg p-4 shadow-card no-print"
          >
          <div className="flex items-center justify-between mb-3 text-[#0A1128]">
            <span className="text-sm font-semibold flex items-center gap-2">
              <Grid className="w-4 h-4 text-[#0145F2]" />
              Page Previews ({totalPages} pages)
            </span>
            <button
              type="button"
              aria-label="Close page previews"
              onClick={() => setShowThumbnails(false)}
              className="text-[#5A657D] hover:text-[#0A1128] p-1 rounded-lg hover:bg-[#E0E8FF] transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex gap-4 overflow-x-auto pb-2">
            {flipbook.pages.map(p => (
              <div
                key={p.pageNumber}
                onClick={() => {
                  goToPage(p.pageNumber);
                  setShowThumbnails(false);
                }}
                className={`flex-shrink-0 cursor-pointer rounded-lg overflow-hidden border-2 transition-all duration-150 ${
                  p.pageNumber === currentPage
                    ? 'border-[#0145F2] scale-105 shadow-card'
                    : 'border-[#DCE3EC] hover:border-[#0145F2]/50 opacity-90 hover:opacity-100'
                }`}
                style={{ width: '90px', aspectRatio: '1 / 1.414' }}
              >
                <img
                  src={resolvePageImageUrl(p, false)}
                  alt={`Page ${p.pageNumber}`}
                  loading="lazy"
                  className="w-full h-full object-cover"
                />
                <div className="bg-[#EDF1F5] border-t border-[#DCE3EC] text-[#0A1128] text-[10px] font-bold text-center py-0.5 tabular-nums">
                  {p.pageNumber}
                </div>
              </div>
            ))}
          </div>
          </m.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showToc && (
          <m.div
            key="viewer-toc"
            initial={{ opacity: 0, x: -20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -16 }}
            transition={{ type: 'spring', stiffness: 400, damping: 32 }}
            className="absolute top-16 left-4 bottom-20 w-80 z-40 bg-[#FFFFFF] border border-[#DCE3EC] rounded-lg p-5 shadow-card flex flex-col no-print"
          >
          <div className="flex items-center justify-between pb-3 border-b border-[#DCE3EC] text-[#0A1128]">
            <span className="text-sm font-semibold flex items-center gap-2">
              <List className="w-4 h-4 text-[#0145F2]" />
              Table of Contents
            </span>
            <button
              type="button"
              aria-label="Close table of contents"
              onClick={() => setShowToc(false)}
              className="text-[#5A657D] hover:text-[#0A1128]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto py-3 space-y-1">
            {effectiveStyle.toc.length > 0 ? (
              effectiveStyle.toc.map(entry => (
                <button
                  type="button"
                  key={entry.id}
                  onClick={() => {
                    goToPage(entry.pageNumber);
                    setShowToc(false);
                  }}
                  style={{ paddingLeft: `${12 + Math.max(0, entry.level ?? 0) * 14}px` }}
                  className={`w-full text-left pr-3 py-2.5 rounded-lg text-sm flex items-center justify-between transition ${
                    entry.pageNumber === currentPage
                      ? 'bg-[#0145F2] text-[#FFFFFF] font-medium'
                      : 'text-[#5A657D] hover:bg-[#E0E8FF] hover:text-[#0A1128]'
                  }`}
                >
                  <span className="truncate">{entry.title}</span>
                  <span className="text-xs opacity-75 ml-2 shrink-0 tabular-nums">Page {entry.pageNumber}</span>
                </button>
              ))
            ) : (
              flipbook.pages.map(p => (
                <button
                  type="button"
                  key={p.pageNumber}
                  onClick={() => {
                    goToPage(p.pageNumber);
                    setShowToc(false);
                  }}
                  className={`w-full text-left px-3 py-2.5 rounded-lg text-sm flex items-center justify-between transition ${
                    p.pageNumber === currentPage
                      ? 'bg-[#0145F2] text-[#FFFFFF] font-medium'
                      : 'text-[#5A657D] hover:bg-[#E0E8FF] hover:text-[#0A1128]'
                  }`}
                >
                  <span className="truncate">{p.pageNumber === 1 ? 'Cover' : `Page ${p.pageNumber}`}</span>
                  <span className="text-xs opacity-75 ml-2 tabular-nums">Page {p.pageNumber}</span>
                </button>
              ))
            )}
          </div>
          </m.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showSearch && (
          <m.div
            key="viewer-search"
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 16 }}
            transition={{ type: 'spring', stiffness: 400, damping: 32 }}
            className="absolute top-16 right-4 w-80 z-40 bg-[#FFFFFF] border border-[#DCE3EC] rounded-lg p-4 shadow-card no-print"
          >
          <div className="flex items-center justify-between pb-2 mb-3 border-b border-[#DCE3EC] text-[#0A1128]">
            <span className="text-sm font-semibold flex items-center gap-2">
              <Search className="w-4 h-4 text-[#0145F2]" />
              Search Publication
            </span>
            <button
              type="button"
              aria-label="Close search"
              onClick={() => setShowSearch(false)}
              className="text-[#5A657D] hover:text-[#0A1128]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <input
            type="text"
            placeholder="Search keywords..."
            value={searchQuery}
            onChange={e => handleSearch(e.target.value)}
            className="w-full px-3 py-2 bg-[#FFFFFF] border border-[#DCE3EC] rounded-lg text-[#0A1128] placeholder:text-[#5A657D] text-sm focus:outline-none focus:border-[#0145F2] focus:ring-4 focus:ring-[#E0E8FF] mb-3"
            autoFocus
          />
          {searchResults.length > 0 ? (
            <div className="max-h-60 overflow-y-auto space-y-1">
              <p className="text-xs text-[#0145F2] font-medium mb-1">Found on {searchResults.length} page(s):</p>
              {searchResults.map(p => (
                <button
                  type="button"
                  key={p}
                  onClick={() => {
                    goToPage(p);
                    setShowSearch(false);
                  }}
                  className="w-full text-left px-3 py-1.5 rounded-lg text-xs text-[#0A1128] bg-[#EDF1F5] hover:bg-[#0145F2] hover:text-[#FFFFFF] border border-[#DCE3EC] transition flex items-center justify-between"
                >
                  <span>Result matching "{searchQuery}"</span>
                  <span className="font-bold">Page {p} →</span>
                </button>
              ))}
            </div>
          ) : searchQuery.trim() ? (
            <p className="text-xs text-[#5A657D] text-center py-4">No matching text found.</p>
          ) : null}
          </m.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {activeMediaHotspot && (
          <m.div
            key="viewer-media-modal"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="absolute inset-0 z-50 flex items-center justify-center bg-[#0A1128]/20 backdrop-blur-md p-4 no-print"
          >
            <m.div
              initial={{ opacity: 0, scale: 0.96, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97, y: 4 }}
              transition={{ type: 'spring', stiffness: 420, damping: 30 }}
              className="bg-[#FFFFFF] border border-[#DCE3EC] rounded-lg overflow-hidden shadow-card max-w-2xl w-full"
            >
            <div className="flex items-center justify-between p-4 border-b border-[#DCE3EC] text-[#0A1128]">
              <h3 className="font-bold text-sm flex items-center gap-2">
                {activeMediaHotspot.type === 'video' ? <Play className="w-4 h-4 text-[#0145F2]" /> : <Volume2 className="w-4 h-4 text-[#0145F2]" />}
                {activeMediaHotspot.title || 'Interactive Media Hotspot'}
              </h3>
              <button
                type="button"
                aria-label="Close media hotspot"
                onClick={() => setActiveMediaHotspot(null)}
                className="text-[#5A657D] hover:text-[#0A1128]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 flex items-center justify-center bg-[#EDF1F5] aspect-video">
              {activeMediaHotspot.type === 'video' ? (
                (() => {
                  const rawVid = sanitizeUrl(activeMediaHotspot.mediaUrl || activeMediaHotspot.url || '');
                  const embedVid = rawVid ? toEmbedVideoUrl(rawVid) : null;
                  if (embedVid) {
                    return (
                      <iframe
                        src={embedVid}
                        title={activeMediaHotspot.title || 'Video Player'}
                        className="w-full h-full border-0 rounded-lg"
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                        allowFullScreen
                      />
                    );
                  }
                  return rawVid ? (
                    <video controls autoPlay muted src={rawVid} className="w-full h-full rounded-lg bg-black" />
                  ) : (
                    <p className="text-xs text-[#5A657D] text-center py-6">No video URL configured for this hotspot.</p>
                  );
                })()
              ) : (
                (() => {
                  const audSrc = sanitizeUrl(activeMediaHotspot.mediaUrl || activeMediaHotspot.url || '');
                  return (
                    <div className="text-center p-6 text-[#0A1128] space-y-4 w-full max-w-md">
                      <div className="w-14 h-14 rounded-lg bg-[#E0E8FF] text-[#0145F2] flex items-center justify-center mx-auto">
                        <Volume2 className="w-7 h-7" />
                      </div>
                      <h4 className="font-bold text-base">{activeMediaHotspot.title || 'Audio Narration'}</h4>
                      {audSrc ? (
                        <audio controls autoPlay muted src={audSrc} className="w-full" />
                      ) : (
                        <p className="text-[#5A657D] text-xs">No audio track URL configured for this hotspot.</p>
                      )}
                      <button
                        type="button"
                        onClick={() => setActiveMediaHotspot(null)}
                        className="bg-[#0145F2] hover:bg-[#0035C0] text-[#FFFFFF] font-semibold text-xs px-4 py-2 rounded-lg transition"
                      >
                        Close
                      </button>
                    </div>
                  );
                })()
              )}
            </div>
            </m.div>
          </m.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {activeInteraction && (
          <m.div
            key="viewer-interaction-modal"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="absolute inset-0 z-50 flex items-center justify-center bg-[#0A1128]/30 backdrop-blur-sm p-4 no-print"
          >
            <m.div
              initial={{ opacity: 0, scale: 0.96, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97, y: 4 }}
              transition={{ type: 'spring', stiffness: 420, damping: 30 }}
              className="bg-[#FFFFFF] border border-[#DCE3EC] rounded-lg overflow-hidden shadow-card max-w-xl w-full"
            >
            <div className="flex items-center justify-between p-4 border-b border-[#DCE3EC] text-[#0A1128]">
              <h3 className="font-bold text-sm capitalize">
                {String(activeInteraction.payload?.label ?? activeInteraction.payload?.caption ?? `${activeInteraction.type} Hotspot`)}
              </h3>
              <button
                type="button"
                onClick={() => setActiveInteraction(null)}
                aria-label="Close hotspot"
                className="text-[#5A657D] hover:text-[#0A1128] p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 bg-[#EDF1F5]">
              {activeInteraction.type === 'image' && (
                (() => {
                  const imgSrc = sanitizeUrl(String(activeInteraction.payload?.url ?? activeInteraction.payload?.imageUrl ?? ''));
                  return imgSrc ? (
                    <div className="space-y-2">
                      <img
                        src={imgSrc}
                        alt={String(activeInteraction.payload?.alt ?? 'Hotspot preview')}
                        className="w-full max-h-[60vh] object-contain rounded-lg bg-[#FFFFFF]"
                      />
                      {Boolean(activeInteraction.payload?.caption) && (
                        <p className="text-xs text-[#5A657D] text-center">{String(activeInteraction.payload.caption)}</p>
                      )}
                    </div>
                  ) : (
                    <p className="text-xs text-[#5A657D] text-center py-6">No image configured for this hotspot.</p>
                  );
                })()
              )}
              {activeInteraction.type === 'text' && (
                <div className="bg-[#FFFFFF] border border-[#DCE3EC] rounded-lg p-4 text-sm text-[#0A1128] whitespace-pre-wrap leading-relaxed">
                  {String(activeInteraction.payload?.text ?? 'No text content provided.')}
                </div>
              )}
              {activeInteraction.type === 'video' && (
                (() => {
                  const rawVid = sanitizeUrl(String(activeInteraction.payload?.url ?? activeInteraction.payload?.videoUrl ?? ''));
                  const embedVid = rawVid ? toEmbedVideoUrl(rawVid) : null;
                  if (embedVid) {
                    return (
                      <div className="aspect-video w-full overflow-hidden rounded-lg bg-black">
                        <iframe
                          src={embedVid}
                          title={String(activeInteraction.payload?.label ?? activeInteraction.payload?.title ?? 'Video')}
                          className="w-full h-full border-0"
                          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                          allowFullScreen
                        />
                      </div>
                    );
                  }
                  return rawVid ? (
                    <video controls autoPlay src={rawVid} className="w-full rounded-lg bg-black max-h-[60vh]" />
                  ) : (
                    <p className="text-xs text-[#5A657D] text-center py-6">No video URL configured for this hotspot.</p>
                  );
                })()
              )}
              {activeInteraction.type === 'audio' && (
                (() => {
                  const audSrc = sanitizeUrl(String(activeInteraction.payload?.url ?? activeInteraction.payload?.audioUrl ?? ''));
                  return audSrc ? (
                    <div className="bg-[#FFFFFF] border border-[#DCE3EC] rounded-lg p-6 text-center space-y-3">
                      <Volume2 className="w-8 h-8 text-[#0145F2] mx-auto" />
                      <audio controls autoPlay loop={Boolean(activeInteraction.payload?.loop)} src={audSrc} className="w-full" />
                    </div>
                  ) : (
                    <p className="text-xs text-[#5A657D] text-center py-6">No audio track configured for this hotspot.</p>
                  );
                })()
              )}
              {activeInteraction.type === 'web' && (
                (() => {
                  const webSrc = sanitizeUrl(String(activeInteraction.payload?.url ?? ''));
                  return webSrc ? (
                    <div className="space-y-3">
                      <iframe
                        src={webSrc}
                        title={String(activeInteraction.payload?.label ?? activeInteraction.payload?.title ?? 'Embedded Web Content')}
                        sandbox="allow-scripts allow-popups"
                        className="w-full h-80 rounded-lg border border-[#DCE3EC] bg-[#FFFFFF]"
                      />
                      <div className="flex justify-end">
                        <a
                          href={webSrc}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0145F2] hover:underline"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          Open in new tab
                        </a>
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-[#5A657D] text-center py-6">No HTTPS embed URL configured for this hotspot.</p>
                  );
                })()
              )}
            </div>
            </m.div>
          </m.div>
        )}
      </AnimatePresence>

      {showReaderInputDrawer && flipbook.readerInputConfig?.enabled && (
        <div className="absolute bottom-20 right-4 w-80 z-40 bg-[#FFFFFF] border border-[#DCE3EC] rounded-lg p-4 shadow-card no-print space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-[#DCE3EC]">
            <span className="text-sm font-semibold text-[#0A1128] flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-[#0145F2]" />
              Page {currentPage} Feedback &amp; Notes
            </span>
            <button
              type="button"
              onClick={() => setShowReaderInputDrawer(false)}
              aria-label="Close notes drawer"
              className="text-[#5A657D] hover:text-[#0A1128]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <form onSubmit={e => void handleReaderInputSubmit(e)} className="space-y-2.5">
            <div className="flex gap-1.5">
              {flipbook.readerInputConfig.allowNotes && (
                <button
                  type="button"
                  onClick={() => setReaderInputType('note')}
                  className={`flex-1 py-1.5 rounded-lg text-xs font-semibold border transition ${
                    readerInputType === 'note'
                      ? 'border-[#0145F2] bg-[#E0E8FF] text-[#0145F2]'
                      : 'border-[#DCE3EC] text-[#5A657D]'
                  }`}
                >
                  Note
                </button>
              )}
              {flipbook.readerInputConfig.allowFeedback && (
                <button
                  type="button"
                  onClick={() => setReaderInputType('feedback')}
                  className={`flex-1 py-1.5 rounded-lg text-xs font-semibold border transition ${
                    readerInputType === 'feedback'
                      ? 'border-[#0145F2] bg-[#E0E8FF] text-[#0145F2]'
                      : 'border-[#DCE3EC] text-[#5A657D]'
                  }`}
                >
                  Feedback
                </button>
              )}
            </div>
            {flipbook.readerInputConfig.requireEmail && (
              <input
                type="email"
                required
                placeholder="Your email"
                value={readerInputEmail}
                onChange={e => setReaderInputEmail(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-[#DCE3EC] text-[#0A1128] focus:outline-none focus:border-[#0145F2]"
              />
            )}
            <textarea
              rows={3}
              required
              placeholder={`Add a ${readerInputType} for page ${currentPage}...`}
              value={readerInputText}
              onChange={e => setReaderInputText(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-lg border border-[#DCE3EC] text-[#0A1128] focus:outline-none focus:border-[#0145F2] resize-none"
            />
            {readerInputNotice && (
              <p className="text-xs text-[#0145F2] font-medium">{readerInputNotice}</p>
            )}
            <button
              type="submit"
              disabled={readerInputSubmitting || !readerInputText.trim()}
              className="w-full py-2 bg-[#0145F2] hover:bg-[#0035C0] disabled:opacity-50 text-[#FFFFFF] text-xs font-semibold rounded-lg flex items-center justify-center gap-1.5 transition"
            >
              <Send className="w-3.5 h-3.5" />
              {readerInputSubmitting ? 'Sending...' : 'Submit'}
            </button>
          </form>
        </div>
      )}

      {showLeadModal && effectiveLeadConfig && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-[#0A1128]/25 backdrop-blur-md p-4 no-print">
          <div className="max-w-md w-full bg-[#FFFFFF] border border-[#DCE3EC] rounded-lg shadow-card p-7 text-center relative">
            {(effectiveLeadConfig.allowSkip || isEditorPreview) && (
              <button
                type="button"
                onClick={() => {
                  setLeadCaptured(true);
                  setShowLeadModal(false);
                }}
                aria-label="Skip lead capture"
                className="absolute top-3.5 right-3.5 p-1 rounded-lg text-[#5A657D] hover:text-[#0A1128] hover:bg-[#EDF1F5]"
              >
                <X className="w-4 h-4" />
              </button>
            )}
            <div className="w-12 h-12 bg-[#E0E8FF] text-[#0145F2] rounded-lg flex items-center justify-center mx-auto mb-4">
              <Eye className="w-6 h-6" />
            </div>
            <h3 className="text-xl font-bold text-[#0A1128] mb-2">
              {effectiveLeadConfig.title || 'Continue Reading'}
            </h3>
            <p className="text-[#5A657D] text-xs mb-6">
              {effectiveLeadConfig.description || 'Enter your details below to unlock the complete publication.'}
            </p>
            <form onSubmit={(e) => void handleLeadSubmit(e)} className="space-y-3 text-left">
              {effectiveLeadConfig.fields.map((field) => (
                <div key={field.id}>
                  <label className="block text-xs font-semibold text-[#475569] mb-1">
                    {field.label}
                    {field.required && <span className="text-[#BE123C] ml-0.5">*</span>}
                  </label>
                  <input
                    type={field.type}
                    required={field.required && !isEditorPreview}
                    placeholder={field.label}
                    value={leadFieldValues[field.id] ?? ''}
                    onChange={(e) =>
                      setLeadFieldValues((prev) => ({ ...prev, [field.id]: e.target.value }))
                    }
                    className="w-full px-3.5 py-2.5 rounded-lg border border-[#DCE3EC] bg-[#FFFFFF] text-[#0A1128] text-sm focus:outline-none focus:border-[#0145F2] focus:ring-4 focus:ring-[#E0E8FF]"
                  />
                </div>
              ))}
              {!isEditorPreview && (
                <TurnstileWidget
                  onVerify={token => setTurnstileToken(token)}
                  theme="light"
                  className="my-2 flex justify-center"
                />
              )}
              {leadSubmitError && <p className="text-xs font-medium text-[#BE123C]">{leadSubmitError}</p>}
              <button
                type="submit"
                className="w-full bg-[#0145F2] hover:bg-[#0035C0] text-[#FFFFFF] font-semibold py-2.5 px-4 rounded-lg text-sm transition shadow-card"
              >
                {effectiveLeadConfig.submitButtonLabel || 'Access Publication'}
              </button>
              {(effectiveLeadConfig.allowSkip || isEditorPreview) && (
                <button
                  type="button"
                  onClick={() => {
                    setLeadCaptured(true);
                    setShowLeadModal(false);
                  }}
                  className="w-full text-xs text-[#5A657D] hover:text-[#0A1128] py-1 text-center"
                >
                  {isEditorPreview ? 'Dismiss preview gate' : 'Skip for now'}
                </button>
              )}
            </form>
          </div>
        </div>
      )}

      {effectiveStyle.controls.showScrubber && totalPages > 1 && (
        <div className="relative z-30 px-6 pb-2 flex items-center justify-center no-print">
          <div className="w-full max-w-md bg-[#FFFFFF]/90 backdrop-blur-md border border-[#DCE3EC] rounded-lg px-3.5 py-1.5 shadow-sm flex items-center gap-3">
            <span className="text-[11px] font-bold text-[#475569] tabular-nums shrink-0">
              {currentPage}/{totalPages}
            </span>
            <RangeSlider
              ariaLabel="Jump to page"
              min={1}
              max={totalPages}
              step={1}
              value={currentPage}
              onChange={(val) => goToPage(val)}
            />
          </div>
        </div>
      )}

      <div className="relative z-30 pb-4 px-4 flex items-center justify-center no-print" role="toolbar">
        <div className="bg-[#FFFFFF] border border-[#DCE3EC] px-4 py-2 rounded-lg shadow-card flex items-center gap-2 md:gap-3 text-[#0A1128] transition-all">
          {effectiveStyle.controls.showThumbnails && (
            <button
              type="button"
              aria-label="Page Thumbnails"
              onClick={() => setShowThumbnails(!showThumbnails)}
              title="Page Thumbnails"
              className={`p-2 rounded-lg transition ${showThumbnails ? 'bg-[#0145F2] text-[#FFFFFF]' : 'hover:bg-[#E0E8FF] text-[#5A657D] hover:text-[#0145F2]'}`}
            >
              <Grid className="w-4 h-4" />
            </button>
          )}

          {(effectiveStyle.controls.showToc ?? (flipbook.settings.navigation.showToc || effectiveStyle.toc.length > 0)) && (
            <button
              type="button"
              aria-label="Table of Contents"
              onClick={() => setShowToc(!showToc)}
              title="Table of Contents"
              className={`p-2 rounded-lg transition ${showToc ? 'bg-[#0145F2] text-[#FFFFFF]' : 'hover:bg-[#E0E8FF] text-[#5A657D] hover:text-[#0145F2]'}`}
            >
              <List className="w-4 h-4" />
            </button>
          )}

          {effectiveStyle.controls.showSearch && (
            <button
              type="button"
              aria-label="Search Document"
              onClick={() => setShowSearch(!showSearch)}
              title="Search Document"
              className={`p-2 rounded-lg transition ${showSearch ? 'bg-[#0145F2] text-[#FFFFFF]' : 'hover:bg-[#E0E8FF] text-[#5A657D] hover:text-[#0145F2]'}`}
            >
              <Search className="w-4 h-4" />
            </button>
          )}

          {effectiveAllowAi && (
            <button
              type="button"
              onClick={() => setShowAiDrawer(!showAiDrawer)}
              title="AI Assistant (Document Summary & Ask Publication)"
              className={`px-2.5 py-1.5 rounded-lg transition flex items-center gap-1.5 text-xs font-semibold ${
                showAiDrawer ? 'bg-[#0145F2] text-[#FFFFFF]' : 'bg-[#E0E8FF] hover:bg-[#0145F2] hover:text-[#FFFFFF] text-[#0145F2]'
              }`}
            >
              <Sparkles className="w-4 h-4" />
              <span className="hidden md:inline">AI Assistant</span>
            </button>
          )}

          {flipbook.readerInputConfig?.enabled && (
            <button
              type="button"
              onClick={() => setShowReaderInputDrawer(v => !v)}
              title="Page Notes & Feedback"
              className={`p-2 rounded-lg transition ${showReaderInputDrawer ? 'bg-[#0145F2] text-[#FFFFFF]' : 'hover:bg-[#E0E8FF] text-[#5A657D] hover:text-[#0145F2]'}`}
            >
              <MessageSquare className="w-4 h-4" />
            </button>
          )}

          {effectiveStyle.controls.showPrevNext && (
            <>
              <div className="h-4 w-px bg-[#DCE3EC] mx-1 hidden sm:block" />

              <button
                type="button"
                onClick={prevPage}
                disabled={!canGoPrev}
                aria-label="Previous Spread"
                title="Previous Spread"
                className="p-1.5 rounded-lg hover:bg-[#E0E8FF] text-[#0A1128] disabled:opacity-30 disabled:hover:bg-transparent transition"
              >
                <AnimatedChevronLeftIcon size={16} />
              </button>
            </>
          )}

          {effectiveStyle.controls.showPageCounter && (
            <div className="flex items-center gap-1.5 text-xs font-semibold px-2">
              <span className="text-[#5A657D]">Pages</span>
              <input
                type="number"
                min={1}
                max={totalPages}
                value={currentPage}
                onChange={e => {
                  const val = parseInt(e.target.value);
                  if (!isNaN(val)) goToPage(val);
                }}
                className="w-10 px-1 py-0.5 text-center bg-[#EDF1F5] border border-[#DCE3EC] rounded-lg font-bold text-[#0A1128] focus:outline-none focus:border-[#0145F2]"
              />
              <span className="text-[#5A657D] tabular-nums">
                {currentRight ? `–${currentRight} of ${totalPages}` : `of ${totalPages}`}
              </span>
            </div>
          )}

          {effectiveStyle.controls.showPrevNext && (
            <button
              type="button"
              onClick={nextPage}
              disabled={!canGoNext}
              aria-label="Next Spread"
              title="Next Spread"
              className="p-1.5 rounded-lg hover:bg-[#E0E8FF] text-[#0A1128] disabled:opacity-30 disabled:hover:bg-transparent transition"
            >
              <AnimatedChevronRightIcon size={16} />
            </button>
          )}

          <div className="h-4 w-px bg-[#DCE3EC] mx-1 hidden sm:block" />

          {effectiveStyle.controls.showZoom && (
            <>
              <button
                type="button"
                aria-label="Zoom Out"
                onClick={handleZoomOut}
                disabled={zoom <= 1}
                title="Zoom Out"
                className="p-1.5 rounded-lg hover:bg-[#E0E8FF] text-[#5A657D] hover:text-[#0145F2] disabled:opacity-30 transition hidden sm:flex"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <button
                type="button"
                aria-label="Zoom In"
                onClick={handleZoomIn}
                disabled={zoom >= 2.5}
                title="Zoom In"
                className="p-1.5 rounded-lg hover:bg-[#E0E8FF] text-[#5A657D] hover:text-[#0145F2] disabled:opacity-30 transition hidden sm:flex"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
            </>
          )}

          <div
            className="inline-flex items-center rounded-lg bg-[#EDF1F5] p-0.5 border border-[#DCE3EC]"
            role="group"
            aria-label="Page layout mode"
          >
            <button
              type="button"
              onClick={() => setPageViewOverride('single')}
              aria-pressed={effectiveSinglePage}
              title="Single page view"
              className={`px-2 py-1 rounded-md text-[11px] font-bold transition ${
                effectiveSinglePage
                  ? 'bg-[#0145F2] text-[#FFFFFF] shadow-xs'
                  : 'text-[#5A657D] hover:text-[#0A1128]'
              }`}
            >
              1 Page
            </button>
            <button
              type="button"
              onClick={() => setPageViewOverride('double')}
              aria-pressed={!effectiveSinglePage}
              title="Two-page spread view"
              className={`px-2 py-1 rounded-md text-[11px] font-bold transition ${
                !effectiveSinglePage
                  ? 'bg-[#0145F2] text-[#FFFFFF] shadow-xs'
                  : 'text-[#5A657D] hover:text-[#0A1128]'
              }`}
            >
              2 Pages
            </button>
          </div>

          <button
            type="button"
            onClick={() => setUseWebGL((v) => !v)}
            title={useWebGL ? 'Switch to Standard Renderer' : 'Enable 3D WebGL Physics'}
            className={`px-2 py-1 rounded-lg text-[11px] font-bold transition hidden sm:inline-flex ${
              useWebGL ? 'bg-[#0145F2] text-[#FFFFFF]' : 'bg-[#EDF1F5] text-[#5A657D] hover:bg-[#E0E8FF] hover:text-[#0145F2]'
            }`}
          >
            3D WebGL
          </button>

          {effectiveStyle.controls.showSound && (
            <button
              type="button"
              onClick={() => setSoundEnabled(!soundEnabled)}
              aria-label={soundEnabled ? 'Mute Page Flip' : 'Enable Page Sound'}
              title={soundEnabled ? 'Mute Page Flip' : 'Enable Page Sound'}
              className="p-2 rounded-lg hover:bg-[#E0E8FF] transition text-[#5A657D]"
            >
              {soundEnabled ? <AnimatedVolumeIcon size={16} className="text-[#0145F2]" active /> : <VolumeX className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />}
            </button>
          )}

          {effectiveStyle.backgroundAudio.enabled && effectiveStyle.backgroundAudio.audioUrl && (
            <button
              type="button"
              onClick={toggleBgAudio}
              title={bgAudioPlaying ? 'Pause Background Audio' : 'Play Background Audio'}
              className={`p-2 rounded-lg transition ${bgAudioPlaying ? 'bg-[#0145F2] text-[#FFFFFF]' : 'hover:bg-[#E0E8FF] text-[#5A657D] hover:text-[#0145F2]'}`}
            >
              <Music className="w-4 h-4" />
            </button>
          )}

          <button
            type="button"
            aria-label={isPlaying ? 'Pause Presentation' : 'Auto-Play Slideshow'}
            onClick={() => setIsPlaying(!isPlaying)}
            title={isPlaying ? 'Pause Presentation' : 'Auto-Play Slideshow'}
            className={`p-2 rounded-lg transition ${isPlaying ? 'bg-[#0145F2] text-[#FFFFFF] animate-pulse' : 'hover:bg-[#E0E8FF] text-[#5A657D] hover:text-[#0145F2]'}`}
          >
            {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
          </button>

          {effectiveAllowDownload && effectiveStyle.controls.showDownload && (
            <button
              type="button"
              onClick={handleDownload}
              aria-label="Download Publication"
              title="Download Publication"
              className="p-2 rounded-lg hover:bg-[#E0E8FF] transition text-[#5A657D] hover:text-[#0145F2] hidden sm:flex"
            >
              <AnimatedDownloadIcon size={16} />
            </button>
          )}

          {effectiveAllowPrint && effectiveStyle.controls.showPrint && (
            <button
              type="button"
              onClick={handlePrint}
              aria-label="Print Document"
              title="Print Document"
              className="p-2 rounded-lg hover:bg-[#E0E8FF] transition text-[#5A657D] hover:text-[#0145F2] hidden sm:flex"
            >
              <Printer className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
            </button>
          )}

          {onShare && effectiveStyle.controls.showShare && (
            <button
              type="button"
              onClick={onShare}
              aria-label="Share Publication"
              title="Share Publication"
              className="p-2 rounded-lg hover:bg-[#E0E8FF] transition text-[#5A657D] hover:text-[#0145F2] hidden sm:flex"
            >
              <AnimatedShareIcon size={16} />
            </button>
          )}

          {effectiveStyle.controls.showFullscreen && (
            <button
              type="button"
              onClick={toggleFullscreen}
              aria-label="Toggle Fullscreen"
              title="Toggle Fullscreen"
              className="p-2 rounded-lg hover:bg-[#E0E8FF] transition text-[#5A657D] hover:text-[#0145F2]"
            >
              {isFullscreen ? <Minimize2 className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" /> : <Maximize2 className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />}
            </button>
          )}
        </div>
      </div>

      {effectiveAllowPrint && (
        <div className="hidden print:block">
          {flipbook.pages.map(p => (
            <div key={p.pageNumber} className="print-page w-full h-auto p-4 mb-4">
              <img src={p.imageUrl} alt={`Page ${p.pageNumber}`} className="w-full h-auto" />
            </div>
          ))}
        </div>
      )}

      {effectiveAllowAi && (
        <AiDrawer
          isOpen={showAiDrawer}
          onClose={() => setShowAiDrawer(false)}
          flipbook={flipbook}
          currentPage={currentPage}
          onNavigateToPage={goToPage}
        />
      )}
    </div>
  );
};
