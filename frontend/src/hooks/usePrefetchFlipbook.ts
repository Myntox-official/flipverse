import { useCallback, useEffect, useRef } from 'react';
import { queryClient, queryKeys } from '../lib/query-client';
import { api } from '../services/api';
import type { Flipbook } from '../types';
import { resolvePageImageUrl } from '../utils/lazyPageWindow';

export type PrefetchIntent = 'preview' | 'editor' | 'reader' | 'all';

const preloadedChunks = new Set<string>();
const decodedUrls = new Set<string>();

export function preloadStudioChunks(intent: PrefetchIntent = 'all'): void {
  if (typeof window === 'undefined') return;
  if ((intent === 'editor' || intent === 'all') && !preloadedChunks.has('editor')) {
    preloadedChunks.add('editor');
    void import('../components/Editor/EditorStudio');
  }
  if ((intent === 'reader' || intent === 'all') && !preloadedChunks.has('viewer')) {
    preloadedChunks.add('viewer');
    void import('../components/FlipbookViewer/FlipbookViewer');
  }
  if ((intent === 'preview' || intent === 'all') && !preloadedChunks.has('preview')) {
    preloadedChunks.add('preview');
    void import('../components/Dashboard/QuickPreviewModal');
  }
}

export function predecodeFlipbookImages(fb: Pick<Flipbook, 'thumbnailUrl' | 'pages'> | null | undefined): void {
  if (!fb || typeof window === 'undefined') return;
  const candidates: string[] = [];
  if (fb.thumbnailUrl) candidates.push(fb.thumbnailUrl);
  const pages = Array.isArray(fb.pages) ? fb.pages.slice(0, 2) : [];
  for (const p of pages) {
    const url = resolvePageImageUrl(p, true);
    if (url) candidates.push(url);
  }
  for (const url of candidates) {
    if (!url || decodedUrls.has(url)) continue;
    decodedUrls.add(url);
    if (decodedUrls.size > 120) {
      decodedUrls.clear();
      decodedUrls.add(url);
    }
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    if (typeof img.decode === 'function') {
      void img.decode().catch(() => {});
    }
  }
}

export async function prefetchFlipbook(
  fb: Flipbook,
  intent: PrefetchIntent = 'all'
): Promise<void> {
  if (!fb?.id) return;
  preloadStudioChunks(intent);
  predecodeFlipbookImages(fb);

  const tasks: Promise<unknown>[] = [
    queryClient.prefetchQuery({
      queryKey: queryKeys.ebooks.detail(fb.id),
      staleTime: 60 * 1000,
      queryFn: () => api.getFlipbookById(fb.id)
    })
  ];

  if (intent === 'editor' || intent === 'all') {
    tasks.push(
      queryClient.prefetchQuery({
        queryKey: queryKeys.ebooks.editor(fb.id),
        staleTime: 60 * 1000,
        queryFn: () => api.getEditorPayload(fb.id)
      })
    );
  }

  await Promise.allSettled(tasks);
  const full = queryClient.getQueryData<Flipbook>(queryKeys.ebooks.detail(fb.id));
  if (full) {
    predecodeFlipbookImages(full);
  }
}

export function usePrefetchFlipbook() {
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const t of timers.values()) clearTimeout(t);
      timers.clear();
    };
  }, []);

  const cancelHover = useCallback((id: string) => {
    const existing = timersRef.current.get(id);
    if (existing) {
      clearTimeout(existing);
      timersRef.current.delete(id);
    }
  }, []);

  const scheduleHover = useCallback((fb: Flipbook, intent: PrefetchIntent = 'all', delayMs = 75) => {
    if (!fb?.id) return;
    if (timersRef.current.has(fb.id)) return;
    const t = setTimeout(() => {
      timersRef.current.delete(fb.id);
      void prefetchFlipbook(fb, intent);
    }, delayMs);
    timersRef.current.set(fb.id, t);
  }, []);

  const bindPrefetch = useCallback(
    (fb: Flipbook, intent: PrefetchIntent = 'all') => ({
      onMouseEnter: () => scheduleHover(fb, intent, 75),
      onMouseLeave: () => cancelHover(fb.id),
      onFocus: () => scheduleHover(fb, intent, 75),
      onBlur: () => cancelHover(fb.id)
    }),
    [scheduleHover, cancelHover]
  );

  return { prefetchFlipbook, bindPrefetch };
}

/**
 * After Dashboard renders and settles, silently pre-warms the top 2–3 most recently
 * updated flipbooks unless the browser indicates Save-Data mode.
 */
export function useIdlePrefetchFlipbooks(flipbooks: Flipbook[]) {
  const warmedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (typeof window === 'undefined' || flipbooks.length === 0) return;
    const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    if (conn?.saveData) return;

    const topCandidates = [...flipbooks]
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
      .slice(0, 3)
      .filter((fb) => !warmedRef.current.has(fb.id));

    if (topCandidates.length === 0) return;

    let cancelled = false;
    const runWarm = () => {
      if (cancelled) return;
      for (const fb of topCandidates) {
        warmedRef.current.add(fb.id);
        void prefetchFlipbook(fb, 'all');
      }
    };

    const ric = (window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback;
    const cancelRic = (window as Window & { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback;

    if (typeof ric === 'function') {
      const idleId = ric(runWarm, { timeout: 1500 });
      return () => {
        cancelled = true;
        cancelRic?.(idleId);
      };
    }

    const timer = window.setTimeout(runWarm, 800);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [flipbooks]);
}
