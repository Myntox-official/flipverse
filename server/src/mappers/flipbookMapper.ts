import { VALID_VISIBILITIES } from '../config/rbac.js';
import { signLocalAssetUrl } from '../lib/authTokens.js';
import type { Flipbook, VisibilityMode } from '../types/index.js';

export interface SanitizedFlipbook extends Omit<Flipbook, 'password' | 'passcodeHash'> {
  hasPassword: boolean;
  passwordProtected: boolean;
  allowDownload: boolean;
  allowPrint: boolean;
  allowAiAssistant: boolean;
  defaultShareToken?: string;
  activeShareLinksCount?: number;
}

export function getEffectiveFlipbookVisibility(fb: Flipbook): VisibilityMode {
  if (fb.visibility && VALID_VISIBILITIES.has(fb.visibility)) return fb.visibility;
  if (fb.status === 'draft' || fb.publishStatus === 'draft') return 'private';
  if (fb.status === 'password' || fb.publishStatus === 'unlisted') return 'unlisted';
  return 'unlisted';
}

export function extractBookWritePermissions(body: Record<string, unknown>, existing?: Flipbook) {
  const settingsObj = (body.settings && typeof body.settings === 'object' ? body.settings : {}) as {
    navigation?: Partial<Flipbook['settings']['navigation']>;
  };
  const nav = settingsObj.navigation || existing?.settings?.navigation || {};
  const allowDownload =
    typeof body.allowDownload === 'boolean'
      ? body.allowDownload
      : typeof nav.allowDownload === 'boolean'
        ? nav.allowDownload
        : existing?.allowDownload ?? true;
  const allowPrint =
    typeof body.allowPrint === 'boolean'
      ? body.allowPrint
      : typeof nav.allowPrint === 'boolean'
        ? nav.allowPrint
        : existing?.allowPrint ?? true;
  const allowAiAssistant =
    typeof body.allowAiAssistant === 'boolean'
      ? body.allowAiAssistant
      : existing?.allowAiAssistant ?? true;
  const visibility: VisibilityMode =
    typeof body.visibility === 'string' && VALID_VISIBILITIES.has(body.visibility as VisibilityMode)
      ? (body.visibility as VisibilityMode)
      : existing?.visibility || (body.status === 'draft' ? 'private' : 'unlisted');

  return { allowDownload, allowPrint, allowAiAssistant, visibility };
}

function signAssetIfLocal(url: string | undefined, bookId: string): string | undefined {
  if (!url) return url;
  return signLocalAssetUrl(url, bookId);
}

export function signFlipbookAssets(fb: Flipbook): Flipbook {
  const cloned: Flipbook = {
    ...fb,
    pages: fb.pages.map((p) => ({
      ...p,
      imageUrl: p.imageUrl ? signLocalAssetUrl(p.imageUrl, fb.id) : p.imageUrl,
      lowResUrl: p.lowResUrl ? signLocalAssetUrl(p.lowResUrl, fb.id) : p.lowResUrl,
      highResUrl: p.highResUrl ? signLocalAssetUrl(p.highResUrl, fb.id) : p.highResUrl
    })),
    pageManifest: fb.pageManifest?.map((item) => ({
      ...item,
      imageUrl: signAssetIfLocal(item.imageUrl, fb.id),
      lowResUrl: signAssetIfLocal(item.lowResUrl, fb.id),
      highResUrl: signAssetIfLocal(item.highResUrl, fb.id)
    })),
    styleConfig: fb.styleConfig
      ? {
          ...fb.styleConfig,
          background: {
            ...fb.styleConfig.background,
            imageUrl: signAssetIfLocal(fb.styleConfig.background.imageUrl, fb.id)
          },
          logo: {
            ...fb.styleConfig.logo,
            imageUrl: signAssetIfLocal(fb.styleConfig.logo.imageUrl, fb.id)
          },
          backgroundAudio: {
            ...fb.styleConfig.backgroundAudio,
            audioUrl: signAssetIfLocal(fb.styleConfig.backgroundAudio.audioUrl, fb.id)
          }
        }
      : undefined,
    interactions: fb.interactions?.map((hs) => ({
      ...hs,
      payload: {
        ...hs.payload,
        ...(typeof hs.payload.imageUrl === 'string'
          ? { imageUrl: signAssetIfLocal(hs.payload.imageUrl, fb.id) }
          : {}),
        ...(typeof hs.payload.videoUrl === 'string'
          ? { videoUrl: signAssetIfLocal(hs.payload.videoUrl, fb.id) }
          : {}),
        ...(typeof hs.payload.audioUrl === 'string'
          ? { audioUrl: signAssetIfLocal(hs.payload.audioUrl, fb.id) }
          : {})
      }
    }))
  };
  if (cloned.pdfUrl) cloned.pdfUrl = signLocalAssetUrl(cloned.pdfUrl, fb.id);
  if (cloned.thumbnailUrl) cloned.thumbnailUrl = signLocalAssetUrl(cloned.thumbnailUrl, fb.id);
  return cloned;
}

export function sanitizeFlipbookStrict(
  fb: Flipbook,
  options?: { stripAssetUrls?: boolean; omitOwnerMetadata?: boolean }
): SanitizedFlipbook {
  const { password, passcodeHash, ...safe } = fb;
  if (options?.omitOwnerMetadata) {
    delete safe.userId;
  }
  const allowDownload = fb.allowDownload ?? fb.settings?.navigation?.allowDownload ?? true;
  const allowPrint = fb.allowPrint ?? fb.settings?.navigation?.allowPrint ?? true;
  const allowAiAssistant = fb.allowAiAssistant ?? true;
  const hasPassword = Boolean(password || passcodeHash || fb.status === 'password' || fb.passwordProtected);

  if (options?.stripAssetUrls) {
    return {
      ...safe,
      pdfUrl: undefined,
      pages: [],
      pageManifest: [],
      hotspots: {},
      interactions: [],
      hasPassword,
      passwordProtected: hasPassword,
      allowDownload: false,
      allowPrint: false,
      allowAiAssistant: false
    };
  }

  return {
    ...safe,
    hasPassword,
    passwordProtected: hasPassword,
    allowDownload,
    allowPrint,
    allowAiAssistant
  };
}

export function sanitizeFlipbookForClient(fb: Flipbook): Flipbook {
  const { password, ...safe } = fb;
  return {
    ...safe,
    password: password ? '__PROTECTED__' : undefined
  };
}
