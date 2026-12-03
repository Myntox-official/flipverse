import type { Flipbook } from '../types';

function hasRichPages(pages: Flipbook['pages'] | undefined): boolean {
  return Boolean(
    pages?.some(
      (p) => typeof p === 'object' && p !== null && ('imageUrl' in p || 'dataUrl' in p || 'text' in p)
    )
  );
}

/**
 * Merges a lightweight patch response into an existing cached Flipbook without
 * discarding full page content or already-signed asset URLs.
 */
export function mergeFlipbookUpdate(prevItem: Flipbook | undefined, nextItem: Flipbook): Flipbook {
  if (!prevItem) return nextItem;
  const nextThumb =
    nextItem.thumbnailUrl && /^(https?:|data:|blob:|\/)/i.test(nextItem.thumbnailUrl)
      ? nextItem.thumbnailUrl
      : prevItem.thumbnailUrl ?? nextItem.thumbnailUrl;
  return {
    ...prevItem,
    ...nextItem,
    thumbnailUrl: nextThumb,
    pages: hasRichPages(nextItem.pages) ? nextItem.pages : prevItem.pages,
    pageManifest:
      nextItem.pageManifest && nextItem.pageManifest.length > 0
        ? nextItem.pageManifest
        : prevItem.pageManifest
  };
}
