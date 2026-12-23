import { validationError } from '../apperr/error';

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export const VALID_PAGE_EFFECT_MODES = new Set([
  'magazine',
  'book',
  'hardcover_3d',
  'realistic_curl',
  'album',
  'slider',
  'coverflow',
  'cards',
  'one_page',
  'onepage',
  'vertical_flip',
  'scroll',
  'editorial_fade'
]);

export interface EditorTitleConfig {
  showFloatingTitleCard: boolean;
  visible?: boolean;
  title: string;
  subtitle: string;
  alignment: 'left' | 'center';
  cardBackdrop: boolean;
}

export interface EditorPageEffectConfig {
  mode: string;
  flipSpeedMs: number;
  pageTurnSound: boolean;
  hardcoverSpine: boolean;
  readingDirection: 'ltr' | 'rtl';
  paperHardness: 'soft' | 'medium' | 'stiff';
  paperFinish: 'matte' | 'satin' | 'glossy';
}

export interface EditorBackgroundConfig {
  type: 'solid' | 'gradient' | 'image';
  color: string;
  gradientPreset?: string;
  gradientFrom?: string;
  gradientTo?: string;
  gradientAngle?: number;
  imageAssetId?: string | null;
  imageUrl?: string;
  imageFit?: 'cover' | 'contain';
  blurPx: number;
  overlayOpacity: number;
}

export interface EditorLogoConfig {
  enabled: boolean;
  assetId?: string | null;
  imageUrl?: string;
  position: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
  size: 'sm' | 'md' | 'lg';
  widthPx?: number;
  linkUrl?: string;
}

export interface EditorControlsConfig {
  showZoom: boolean;
  showThumbnails: boolean;
  showFullscreen: boolean;
  showToc: boolean;
  showPageNumbers: boolean;
  showDownload: boolean;
  showPrint: boolean;
  showShare: boolean;
  showAudioToggle: boolean;
  autoHideToolbar: boolean;
}

export interface EditorTocItem {
  id: string;
  title: string;
  pageNumber: number;
  level: number;
}

export interface EditorBackgroundAudioConfig {
  enabled: boolean;
  assetId?: string | null;
  audioUrl?: string;
  filename?: string;
  durationMs?: number | null;
  volume: number;
  loop: boolean;
  autoplayOnInteraction: boolean;
}

export interface EditorConfig {
  version: number;
  titleCard: EditorTitleConfig;
  pageEffect: EditorPageEffectConfig;
  background: EditorBackgroundConfig;
  logo: EditorLogoConfig;
  controls: EditorControlsConfig;
  toc: EditorTocItem[];
  backgroundAudio: EditorBackgroundAudioConfig;
}

export function validateAndNormalizeEditorConfig(config: EditorConfig, pageCount: number): EditorConfig {
  const version = config.version > 0 ? config.version : 2;
  const title = (config.titleCard.title ?? '').trim();
  const subtitle = (config.titleCard.subtitle ?? '').trim();
  if (title.length > 140) {
    throw validationError('Title must be 140 characters or fewer.');
  }
  if (subtitle.length > 180) {
    throw validationError('Subtitle must be 180 characters or fewer.');
  }
  const showFloatingTitleCard =
    config.titleCard.visible !== undefined
      ? Boolean(config.titleCard.visible)
      : Boolean(config.titleCard.showFloatingTitleCard);
  const alignment = config.titleCard.alignment === 'center' ? 'center' : 'left';

  const mode = config.pageEffect.mode || 'magazine';
  if (!VALID_PAGE_EFFECT_MODES.has(mode)) {
    throw validationError(`Invalid page effect mode "${mode}".`);
  }
  const flipSpeedMs = config.pageEffect.flipSpeedMs === 0 ? 620 : config.pageEffect.flipSpeedMs;
  if (flipSpeedMs < 250 || flipSpeedMs > 1400) {
    throw validationError('flipSpeedMs must be between 250 and 1400.');
  }
  const readingDirection = config.pageEffect.readingDirection === 'rtl' ? 'rtl' : 'ltr';
  const paperHardness =
    config.pageEffect.paperHardness === 'soft' || config.pageEffect.paperHardness === 'stiff'
      ? config.pageEffect.paperHardness
      : 'medium';
  const paperFinish =
    config.pageEffect.paperFinish === 'matte' || config.pageEffect.paperFinish === 'glossy'
      ? config.pageEffect.paperFinish
      : 'satin';

  const bgType =
    config.background.type === 'gradient' || config.background.type === 'image'
      ? config.background.type
      : 'solid';
  const bgColor = config.background.color || '#EDF1F5';
  if (!HEX_COLOR_RE.test(bgColor)) {
    throw validationError('background.color must be a 6-digit hex color.');
  }
  const imageFit = config.background.imageFit === 'contain' ? 'contain' : 'cover';
  if (config.background.blurPx < 0 || config.background.blurPx > 20) {
    throw validationError('background.blurPx must be between 0 and 20.');
  }
  if (config.background.overlayOpacity < 0 || config.background.overlayOpacity > 0.6) {
    throw validationError('background.overlayOpacity must be between 0 and 0.6.');
  }

  const logoPos =
    config.logo.position === 'top-right' ||
    config.logo.position === 'bottom-left' ||
    config.logo.position === 'bottom-right'
      ? config.logo.position
      : 'top-left';
  const logoSize =
    config.logo.size === 'sm' || config.logo.size === 'lg' ? config.logo.size : 'md';
  const defaultWidth = logoSize === 'sm' ? 84 : logoSize === 'lg' ? 148 : 112;
  const widthPx = !config.logo.widthPx ? defaultWidth : config.logo.widthPx;
  if (widthPx < 48 || widthPx > 260) {
    throw validationError('logo.widthPx must be between 48 and 260.');
  }
  const linkUrl = (config.logo.linkUrl ?? '').trim();
  if (linkUrl) {
    const lower = linkUrl.toLowerCase();
    if (lower.startsWith('javascript:') || lower.startsWith('data:') || lower.startsWith('vbscript:')) {
      throw validationError('logo.linkUrl must use http:// or https://.');
    }
    let parsed: URL;
    try {
      parsed = new URL(linkUrl);
    } catch {
      throw validationError('logo.linkUrl must be a valid http:// or https:// URL.');
    }
    if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || !parsed.host) {
      throw validationError('logo.linkUrl must be a valid http:// or https:// URL.');
    }
  }

  const maxPage = pageCount >= 1 ? pageCount : 10000;
  const toc = (config.toc ?? []).map((item) => {
    const itemTitle = (item.title ?? '').trim();
    if (!itemTitle || itemTitle.length > 100) {
      throw validationError('Each TOC item title must be 1 to 100 characters.');
    }
    if (item.pageNumber < 1 || item.pageNumber > maxPage) {
      throw validationError(`TOC pageNumber must be between 1 and ${maxPage}.`);
    }
    return {
      ...item,
      title: itemTitle,
      level: item.level === 1 ? 1 : 0
    };
  });

  if (config.backgroundAudio.volume < 0 || config.backgroundAudio.volume > 1) {
    throw validationError('backgroundAudio.volume must be between 0 and 1.');
  }

  return {
    ...config,
    version,
    titleCard: { ...config.titleCard, title, subtitle, showFloatingTitleCard, alignment },
    pageEffect: { ...config.pageEffect, mode, flipSpeedMs, readingDirection, paperHardness, paperFinish },
    background: { ...config.background, type: bgType, color: bgColor, imageFit },
    logo: { ...config.logo, position: logoPos, size: logoSize, widthPx, linkUrl },
    toc
  };
}
