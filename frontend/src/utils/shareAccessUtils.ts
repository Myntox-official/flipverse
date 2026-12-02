import type { AccessMode, Flipbook, VisibilityMode } from '../types';
import type { ShareLinkDTO } from '../services/rbacApi';

export type ShareLinkComputedStatus = 'active' | 'revoked' | 'expired' | 'limit_reached';

export function computeShareLinkStatus(link: ShareLinkDTO, nowMs = Date.now()): ShareLinkComputedStatus {
  if (link.revokedAt) return 'revoked';
  if (link.expiresAt && Date.parse(link.expiresAt) <= nowMs) return 'expired';
  if (typeof link.maxViews === 'number' && link.maxViews > 0 && link.viewCount >= link.maxViews) {
    return 'limit_reached';
  }
  return 'active';
}

export function syncPolicyFromVisibility(
  nextVisibility: VisibilityMode,
  currentAccessMode: AccessMode,
  hasPasscode: boolean
): { visibility: VisibilityMode; accessMode: AccessMode; requireLogin: boolean } {
  if (nextVisibility === 'restricted') {
    const nextMode: AccessMode =
      currentAccessMode === 'org_sso' || currentAccessMode === 'grant_only'
        ? currentAccessMode
        : 'grant_only';
    return { visibility: 'restricted', accessMode: nextMode, requireLogin: true };
  }
  if (nextVisibility === 'private') {
    return { visibility: 'private', accessMode: hasPasscode ? 'passcode' : 'public_link', requireLogin: true };
  }
  const nextMode: AccessMode =
    currentAccessMode === 'grant_only' || currentAccessMode === 'org_sso'
      ? hasPasscode
        ? 'passcode'
        : 'public_link'
      : currentAccessMode;
  return { visibility: nextVisibility, accessMode: nextMode, requireLogin: false };
}

export function syncPolicyFromAccessMode(
  nextAccessMode: AccessMode,
  currentVisibility: VisibilityMode
): { visibility: VisibilityMode; accessMode: AccessMode; requireLogin: boolean } {
  if (nextAccessMode === 'grant_only' || nextAccessMode === 'org_sso') {
    return { visibility: 'restricted', accessMode: nextAccessMode, requireLogin: true };
  }
  const nextVisibility: VisibilityMode =
    currentVisibility === 'restricted' || currentVisibility === 'private' ? 'unlisted' : currentVisibility;
  return { visibility: nextVisibility, accessMode: nextAccessMode, requireLogin: false };
}

export function resolveShareTargetUrl(params: {
  origin: string;
  flipbook: Pick<Flipbook, 'id' | 'slug'>;
  activeShareToken?: string;
  visibility: VisibilityMode;
}): {
  url: string;
  usesShareToken: boolean;
  needsShareToken: boolean;
} {
  const token = params.activeShareToken?.trim();
  if (token) {
    return {
      url: `${params.origin}/s/${encodeURIComponent(token)}`,
      usesShareToken: true,
      needsShareToken: false
    };
  }
  const idOrSlug = params.flipbook.slug || params.flipbook.id;
  return {
    url: `${params.origin}/view/${encodeURIComponent(idOrSlug)}`,
    usesShareToken: false,
    needsShareToken: params.visibility !== 'public'
  };
}

export function resolveEmbedTargetUrl(params: {
  origin: string;
  flipbook: Pick<Flipbook, 'id' | 'slug'>;
  activeShareToken?: string;
  visibility: VisibilityMode;
}): {
  url: string;
  embeddable: boolean;
  reason?: string;
} {
  if (params.visibility === 'private') {
    return {
      url: `${params.origin}/embed/${encodeURIComponent(params.flipbook.slug || params.flipbook.id)}`,
      embeddable: false,
      reason: 'Private drafts cannot be embedded. Switch availability to Unlisted or Public Showcase first.'
    };
  }
  if (params.visibility === 'public' && !params.activeShareToken) {
    return {
      url: `${params.origin}/embed/${encodeURIComponent(params.flipbook.slug || params.flipbook.id)}`,
      embeddable: true
    };
  }
  if (params.activeShareToken) {
    return {
      url: `${params.origin}/embed/${encodeURIComponent(params.flipbook.id)}?token=${encodeURIComponent(params.activeShareToken)}`,
      embeddable: true
    };
  }
  return {
    url: `${params.origin}/embed/${encodeURIComponent(params.flipbook.id)}`,
    embeddable: false,
    reason: 'Generate an active share link first to embed an unlisted or restricted publication.'
  };
}
