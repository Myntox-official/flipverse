import type {
  Flipbook,
  FlipbookPage,
  LeadFormConfig,
  PageManifestItem,
  ReaderInputConfig,
  StyleConfig
} from '../types';

export const DEFAULT_EDITOR_ZOOM = 100;
export const MIN_EDITOR_ZOOM = 50;
export const MAX_EDITOR_ZOOM = 200;

export function clampEditorZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return DEFAULT_EDITOR_ZOOM;
  return Math.max(MIN_EDITOR_ZOOM, Math.min(MAX_EDITOR_ZOOM, Math.round(zoom)));
}

export function createDefaultStyleConfig(title = 'Untitled Publication', subtitle = ''): StyleConfig {
  return {
    titleCard: {
      visible: true,
      title,
      subtitle,
      position: 'top-left',
      showCardBackground: true
    },
    pageEffect: {
      mode: 'magazine',
      flipSpeedMs: 620,
      pageSoundEnabled: true,
      hardCover: true,
      readingDirection: 'ltr',
      paperHardness: 'medium',
      paperFinish: 'satin'
    },
    background: {
      type: 'solid',
      color: '#EDF1F5',
      gradientFrom: '#EDF1F5',
      gradientTo: '#E0E8FF',
      gradientAngle: 135,
      imageFit: 'cover',
      blurPx: 0,
      opacity: 1,
      overlayOpacity: 0
    },
    logo: {
      enabled: false,
      position: 'top-left',
      size: 'md',
      widthPx: 112
    },
    controls: {
      showThumbnails: true,
      showZoom: true,
      showFullscreen: true,
      showSound: true,
      showShare: true,
      showDownload: true,
      showPrint: true,
      showSearch: true,
      showPageCounter: true,
      showPageNumbers: true,
      showScrubber: true,
      showPrevNext: true,
      showToc: true,
      showAudioToggle: true,
      autoHideToolbar: false
    },
    toc: [],
    backgroundAudio: {
      enabled: false,
      volume: 0.4,
      loop: true,
      autoplay: false
    }
  };
}

export function createDefaultLeadFormConfig(): LeadFormConfig {
  return {
    enabled: false,
    triggerPage: 2,
    title: 'Continue Reading',
    description: 'Enter your contact details to unlock the rest of this publication.',
    fields: [
      { id: 'email', label: 'Work Email', type: 'email', required: true },
      { id: 'full_name', label: 'Full Name', type: 'text', required: false }
    ],
    allowSkip: false,
    submitButtonLabel: 'Unlock Publication'
  };
}

export function createDefaultReaderInputConfig(): ReaderInputConfig {
  return {
    enabled: false,
    allowNotes: true,
    allowHighlights: true,
    allowFeedback: true,
    requireEmail: false
  };
}

export function buildDefaultPageManifest(pages: FlipbookPage[]): PageManifestItem[] {
  return (pages || []).map((p, idx) => ({
    pageId: `page-${p.pageNumber || idx + 1}`,
    sourcePageIndex: idx,
    rotation: 0,
    isHidden: false,
    isBlank: false,
    label: p.pageNumber === 1 ? 'Cover' : `Page ${p.pageNumber || idx + 1}`,
    assetPath: p.imageUrl,
    imageUrl: p.imageUrl,
    lowResUrl: p.lowResUrl,
    highResUrl: p.highResUrl,
    width: p.width,
    height: p.height,
    text: p.text
  }));
}

export function mergeStyleConfig(fb: Partial<Flipbook>): StyleConfig {
  const base = createDefaultStyleConfig(fb.title || 'Untitled Publication', fb.subtitle || '');
  const s = fb.settings;
  const sc = fb.styleConfig as (Partial<StyleConfig> & Record<string, any>) | undefined;
  const legacyBgType =
    s?.lookAndFeel?.backgroundType === 'color'
      ? 'solid'
      : s?.lookAndFeel?.backgroundType || base.background.type;

  const rawTitle = sc?.titleCard as Record<string, any> | undefined;
  const rawEffect = sc?.pageEffect as Record<string, any> | undefined;
  const rawBg = sc?.background as Record<string, any> | undefined;
  const rawLogo = sc?.logo as Record<string, any> | undefined;
  const rawAudio = sc?.backgroundAudio as Record<string, any> | undefined;

  return {
    titleCard: {
      ...base.titleCard,
      ...(s?.branding?.customTitle ? { title: s.branding.customTitle } : {}),
      ...(rawTitle || {}),
      visible: rawTitle?.visible ?? rawTitle?.showFloatingTitleCard ?? base.titleCard.visible,
      position:
        rawTitle?.position ??
        (rawTitle?.alignment === 'center' ? 'top-center' : rawTitle?.alignment === 'left' ? 'top-left' : base.titleCard.position),
      showCardBackground: rawTitle?.showCardBackground ?? rawTitle?.cardBackdrop ?? base.titleCard.showCardBackground
    },
    pageEffect: {
      ...base.pageEffect,
      ...(s?.lookAndFeel?.flipEffect && s.lookAndFeel.flipEffect !== 'fade' && s.lookAndFeel.flipEffect !== 'webgl'
        ? { mode: s.lookAndFeel.flipEffect }
        : {}),
      ...(typeof s?.lookAndFeel?.sound === 'boolean' ? { pageSoundEnabled: s.lookAndFeel.sound } : {}),
      ...(typeof s?.lookAndFeel?.hardCover === 'boolean' ? { hardCover: s.lookAndFeel.hardCover } : {}),
      ...(rawEffect || {}),
      pageSoundEnabled: rawEffect?.pageSoundEnabled ?? rawEffect?.pageTurnSound ?? base.pageEffect.pageSoundEnabled,
      hardCover: rawEffect?.hardCover ?? rawEffect?.hardcoverSpine ?? base.pageEffect.hardCover
    },
    background: {
      ...base.background,
      type: rawBg?.type || legacyBgType,
      color: rawBg?.color || s?.lookAndFeel?.backgroundColor || base.background.color,
      gradientFrom: rawBg?.gradientFrom || base.background.gradientFrom,
      gradientTo: rawBg?.gradientTo || base.background.gradientTo,
      gradientAngle: rawBg?.gradientAngle ?? base.background.gradientAngle,
      imageAssetId: rawBg?.imageAssetId ?? null,
      imageUrl: rawBg?.imageUrl ?? s?.lookAndFeel?.backgroundImage,
      imagePath: rawBg?.imagePath,
      imageFit: rawBg?.imageFit ?? base.background.imageFit,
      blurPx: rawBg?.blurPx ?? base.background.blurPx,
      opacity: rawBg?.opacity ?? base.background.opacity,
      overlayOpacity: rawBg?.overlayOpacity ?? base.background.overlayOpacity
    },
    logo: {
      ...base.logo,
      enabled: rawLogo?.enabled ?? Boolean(s?.branding?.logoUrl),
      assetId: rawLogo?.assetId ?? null,
      imageUrl: rawLogo?.imageUrl ?? s?.branding?.logoUrl,
      imagePath: rawLogo?.imagePath,
      linkUrl: rawLogo?.linkUrl ?? s?.branding?.logoLink,
      position: rawLogo?.position || base.logo.position,
      size: rawLogo?.size || base.logo.size,
      widthPx: rawLogo?.widthPx ?? (rawLogo?.size === 'sm' ? 84 : rawLogo?.size === 'lg' ? 148 : base.logo.widthPx)
    },
    controls: {
      ...base.controls,
      ...(typeof s?.navigation?.showThumbnails === 'boolean' ? { showThumbnails: s.navigation.showThumbnails } : {}),
      ...(typeof s?.navigation?.allowZoom === 'boolean' ? { showZoom: s.navigation.allowZoom } : {}),
      ...(typeof s?.navigation?.allowFullscreen === 'boolean' ? { showFullscreen: s.navigation.allowFullscreen } : {}),
      ...(typeof s?.lookAndFeel?.sound === 'boolean' ? { showSound: s.lookAndFeel.sound } : {}),
      ...(typeof s?.navigation?.allowShare === 'boolean' ? { showShare: s.navigation.allowShare } : {}),
      ...(typeof s?.navigation?.allowDownload === 'boolean' ? { showDownload: s.navigation.allowDownload } : {}),
      ...(typeof s?.navigation?.allowPrint === 'boolean' ? { showPrint: s.navigation.allowPrint } : {}),
      ...(typeof s?.navigation?.showSearch === 'boolean' ? { showSearch: s.navigation.showSearch } : {}),
      ...(typeof s?.navigation?.showToc === 'boolean' ? { showToc: s.navigation.showToc } : {}),
      ...(sc?.controls || {})
    },
    toc: Array.isArray(sc?.toc) ? sc.toc : [],
    backgroundAudio: {
      ...base.backgroundAudio,
      ...(rawAudio || {}),
      assetId: rawAudio?.assetId ?? null,
      autoplay: rawAudio?.autoplay ?? rawAudio?.autoplayOnInteraction ?? base.backgroundAudio.autoplay
    }
  };
}
