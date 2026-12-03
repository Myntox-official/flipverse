import { useEffect, useRef } from 'react';

const decodedUrlCache = new Map<string, Promise<void>>();

/**
 * Forces the browser to fetch and decode Cloudflare R2 page images into
 * GPU-ready bitmaps BEFORE a page turn commits, preventing 1-2 frame white
 * flashes when pages appear or swap slots.
 */
export function usePredecodedPages(pageUrls: ReadonlyArray<string | null | undefined>, currentIndex: number, radius = 4): void {
  const retainedImagesRef = useRef<Map<string, HTMLImageElement>>(new Map());

  useEffect(() => {
    if (typeof Image === 'undefined' || pageUrls.length === 0) return;

    const safeIndex = Math.max(0, Math.min(pageUrls.length - 1, currentIndex));
    const start = Math.max(0, safeIndex - radius);
    const end = Math.min(pageUrls.length - 1, safeIndex + radius);
    const activeUrls = new Set<string>();

    for (let i = start; i <= end; i++) {
      const url = pageUrls[i];
      if (!url) continue;
      activeUrls.add(url);

      if (!retainedImagesRef.current.has(url)) {
        const img = new Image();
        img.decoding = 'async';
        img.crossOrigin = 'anonymous';
        img.src = url;
        retainedImagesRef.current.set(url, img);

        if (!decodedUrlCache.has(url)) {
          const decodePromise =
            typeof img.decode === 'function'
              ? img.decode().catch(() => undefined)
              : Promise.resolve();
          decodedUrlCache.set(url, decodePromise);
        }
      }
    }

    // Keep memory bounded while keeping neighboring spreads hot
    if (retainedImagesRef.current.size > radius * 3) {
      for (const [url] of retainedImagesRef.current) {
        if (!activeUrls.has(url)) {
          retainedImagesRef.current.delete(url);
          if (retainedImagesRef.current.size <= radius * 3) break;
        }
      }
    }
  }, [pageUrls, currentIndex, radius]);
}
