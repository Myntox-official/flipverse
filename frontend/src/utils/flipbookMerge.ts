import type { Flipbook, FlipbookSettings } from '../types';

export const DEFAULT_FLIPBOOK_SETTINGS: FlipbookSettings = {
  branding: {
    showWatermark: false
  },
  lookAndFeel: {
    flipEffect: 'magazine',
    hardCover: true,
    shadows: true,
    cornerCurl: true,
    sound: true,
    backgroundType: 'color',
    backgroundColor: '#EDF1F5',
    backgroundGradient: ''
  },
  navigation: {
    direction: 'ltr',
    toolbarPosition: 'bottom',
    allowDownload: true,
    allowPrint: true,
    allowShare: true,
    allowFullscreen: true,
    allowZoom: true,
    showThumbnails: true,
    showToc: true,
    showSearch: true,
    autoFlip: false,
    autoFlipDelay: 5
  },
  leadCapture: {
    enabled: false,
    promptPage: 2,
    title: '',
    description: '',
    requireEmail: false,
    requireName: false
  }
};

export function ensureFlipbookSettings(
  raw?: Partial<FlipbookSettings> | null,
  overrides?: { allowDownload?: boolean; allowPrint?: boolean }
): FlipbookSettings {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    branding: {
      ...DEFAULT_FLIPBOOK_SETTINGS.branding,
      ...(src.branding || {})
    },
    lookAndFeel: {
      ...DEFAULT_FLIPBOOK_SETTINGS.lookAndFeel,
      ...(src.lookAndFeel || {})
    },
    navigation: {
      ...DEFAULT_FLIPBOOK_SETTINGS.navigation,
      ...(src.navigation || {}),
      ...(overrides?.allowDownload !== undefined ? { allowDownload: overrides.allowDownload } : {}),
      ...(overrides?.allowPrint !== undefined ? { allowPrint: overrides.allowPrint } : {})
    },
    leadCapture: {
      ...DEFAULT_FLIPBOOK_SETTINGS.leadCapture,
      ...(src.leadCapture || {})
    }
  };
}

export function normalizeFlipbookPayload(book: Flipbook): Flipbook {
  return {
    ...book,
    hotspots: book.hotspots || {},
    settings: ensureFlipbookSettings(book.settings, {
      allowDownload: book.allowDownload,
      allowPrint: book.allowPrint
    })
  };
}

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
  if (!prevItem) return normalizeFlipbookPayload(nextItem);
  const nextThumb =
    nextItem.thumbnailUrl && /^(https?:|data:|blob:|\/)/i.test(nextItem.thumbnailUrl)
      ? nextItem.thumbnailUrl
      : prevItem.thumbnailUrl ?? nextItem.thumbnailUrl;
  const allowDownload = nextItem.allowDownload ?? prevItem.allowDownload;
  const allowPrint = nextItem.allowPrint ?? prevItem.allowPrint;
  return {
    ...prevItem,
    ...nextItem,
    hotspots: nextItem.hotspots || prevItem.hotspots || {},
    settings: ensureFlipbookSettings(
      {
        branding: { ...(prevItem.settings?.branding || {}), ...(nextItem.settings?.branding || {}) },
        lookAndFeel: { ...(prevItem.settings?.lookAndFeel || {}), ...(nextItem.settings?.lookAndFeel || {}) },
        navigation: { ...(prevItem.settings?.navigation || {}), ...(nextItem.settings?.navigation || {}) },
        leadCapture: { ...(prevItem.settings?.leadCapture || {}), ...(nextItem.settings?.leadCapture || {}) }
      },
      { allowDownload, allowPrint }
    ),
    thumbnailUrl: nextThumb,
    pages: hasRichPages(nextItem.pages) ? nextItem.pages : prevItem.pages,
    pageManifest:
      nextItem.pageManifest && nextItem.pageManifest.length > 0
        ? nextItem.pageManifest
        : prevItem.pageManifest
  };
}
