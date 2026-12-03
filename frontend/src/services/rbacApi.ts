import { AppError, normalizeResponseError } from '../lib/errors/appError';
import { createResilientHttpClient, type ResilientFetchOptions, type TokenGetter } from './httpClient';
import type { Flipbook } from '../types';
import type { AccessSnapshot, AppRole } from '../types/auth.types';

export type VisibilityMode = 'private' | 'unlisted' | 'public' | 'restricted';

export { AppError as ApiRequestError };

export interface ShareLinkDTO {
  id: string;
  flipbookId: string;
  flipbookTitle?: string;
  createdBy: string;
  ownerName?: string | null;
  ownerEmail?: string | null;
  token: string;
  label?: string;
  requireLogin: boolean;
  hasPasscode: boolean;
  expiresAt?: string | null;
  maxViews?: number | null;
  viewCount: number;
  revokedAt?: string | null;
  status?: 'active' | 'revoked' | 'expired';
  allowDownload: boolean;
  allowPrint: boolean;
  allowAiAssistant: boolean;
  createdAt: string;
}

export interface AccessGrantDTO {
  id: string;
  flipbookId: string;
  grantedBy: string;
  granteeUserId?: string | null;
  granteeEmail?: string | null;
  granteeGroupId?: string | null;
  expiresAt?: string | null;
  createdAt: string;
}

export interface ReaderPermissions {
  allowDownload: boolean;
  allowPrint: boolean;
  allowAiAssistant: boolean;
}

export interface ResolveShareResponse {
  ok: boolean;
  locked?: boolean;
  code?: 'NOT_FOUND' | 'RESOURCE_NOT_FOUND' | 'REVOKED' | 'EXPIRED' | 'VIEW_LIMIT_REACHED' | 'LOGIN_REQUIRED' | 'PASSCODE_REQUIRED' | 'ACCESS_DENIED' | 'FORBIDDEN' | 'RATE_LIMITED' | 'RATE_LIMIT_EXCEEDED' | 'INVALID_PASSCODE' | 'SERVER_ERROR';
  requireLogin?: boolean;
  requirePasscode?: boolean;
  title?: string;
  description?: string;
  logo?: {
    enabled?: boolean;
    imageUrl?: string;
    linkUrl?: string;
    position?: string;
    widthPx?: number;
  } | null;
  background?: {
    type?: 'solid' | 'gradient' | 'image';
    color?: string;
    gradientFrom?: string;
    gradientTo?: string;
    gradientAngle?: number;
    imageUrl?: string;
    blurPx?: number;
    opacity?: number;
  } | null;
  error?: string;
  message?: string;
  retryAfterSeconds?: number;
  flipbook?: Flipbook & {
    hasPassword?: boolean;
    allowDownload?: boolean;
    allowPrint?: boolean;
    allowAiAssistant?: boolean;
    visibility?: VisibilityMode;
  };
  permissions?: ReaderPermissions;
  shareLink?: ShareLinkDTO;
}

type GlobalEventSubscriber = {
  onSessionExpired?: () => void;
  onServiceUnavailable?: (err: AppError) => void;
  onSlowLoadingChange?: (isSlow: boolean, cancelCurrent?: () => void) => void;
};

let globalSubscriber: GlobalEventSubscriber | null = null;

export function subscribeHttpClientEvents(sub: GlobalEventSubscriber | null): void {
  globalSubscriber = sub;
}

const httpClient = createResilientHttpClient({
  slowThresholdMs: 12_000,
  events: {
    onSessionExpired: () => globalSubscriber?.onSessionExpired?.(),
    onServiceUnavailable: (err) => globalSubscriber?.onServiceUnavailable?.(err),
    onSlowLoadingChange: (isSlow, cancelCurrent) => globalSubscriber?.onSlowLoadingChange?.(isSlow, cancelCurrent)
  }
});

export function setAuthTokenGetter(getter: TokenGetter | null): void {
  httpClient.setAuthTokenGetter(getter);
}

export function setActiveOrgIdGetter(getter: (() => string | null) | null): void {
  httpClient.setActiveOrgIdGetter(getter);
}

export async function authFetch(input: RequestInfo | URL, init: ResilientFetchOptions = {}): Promise<Response> {
  return httpClient.resilientFetch(input, init);
}

export async function parseJsonOrThrow<T>(res: Response, endpoint = res.url || 'API'): Promise<T> {
  if (!res.ok) {
    throw await normalizeResponseError(res, endpoint);
  }
  return res.json() as Promise<T>;
}

export async function ensureOkOrThrow(res: Response, endpoint = res.url || 'API'): Promise<void> {
  if (!res.ok) {
    throw await normalizeResponseError(res, endpoint);
  }
}

export const rbacApi = {
  async syncAuthProfile(): Promise<{
    authenticated: boolean;
    role?: AppRole;
    plan?: string;
    isSuspended?: boolean;
    user?: {
      id: string;
      email: string;
      name: string;
      role: AppRole;
      plan: string;
      isSuspended: boolean;
      ebooksGeneratedCount: number;
      billingCycle?: 'monthly' | 'annual';
      storageUsedBytes?: number;
    } | null;
  }> {
    const res = await authFetch('/api/auth/me', { method: 'GET' });
    if (res.status === 401) {
      return { authenticated: false, user: null };
    }
    return parseJsonOrThrow(res, '/api/auth/me');
  },

  async getAccessSnapshot(orgId?: string): Promise<AccessSnapshot | null> {
    const qs = orgId ? `?orgId=${encodeURIComponent(orgId)}` : '';
    const endpoint = `/api/auth/me/access${qs}`;
    const res = await authFetch(endpoint);
    if (res.status === 401) return null;
    return parseJsonOrThrow<AccessSnapshot>(res, endpoint);
  },

  async resolveShareToken(token: string): Promise<ResolveShareResponse> {
    const res = await authFetch(`/api/shared/${encodeURIComponent(token)}`);
    const data = (await res.json().catch(() => ({}))) as ResolveShareResponse & { requiresPasscode?: boolean };
    if (!res.ok) {
      const code =
        res.status >= 500
          ? 'SERVER_ERROR'
          : res.status === 410
            ? 'REVOKED'
            : res.status === 403
              ? 'ACCESS_DENIED'
              : data.code || 'NOT_FOUND';
      return { ok: false, code, message: data.message || data.error, error: data.message || data.error };
    }
    return { ...data, ok: true, requirePasscode: Boolean(data.requirePasscode ?? data.requiresPasscode) };
  },

  async verifySharePasscode(token: string, passcode: string): Promise<ResolveShareResponse> {
    const res = await authFetch(`/api/shared/${encodeURIComponent(token)}/unlock`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode })
    });
    const data = (await res.json().catch(() => ({}))) as ResolveShareResponse & { unlocked?: boolean };
    if (!res.ok) {
      const code =
        res.status >= 500
          ? 'SERVER_ERROR'
          : res.status === 410
            ? 'REVOKED'
            : res.status === 403
              ? 'ACCESS_DENIED'
              : data.code || 'NOT_FOUND';
      return { ok: false, code, message: data.message || data.error, error: data.message || data.error };
    }
    return { ...data, ok: Boolean(data.ok ?? data.unlocked ?? true) };
  },

  async listShareLinks(flipbookId: string): Promise<ShareLinkDTO[]> {
    const endpoint = `/api/flipbooks/${encodeURIComponent(flipbookId)}/share-links`;
    const res = await authFetch(endpoint);
    const data = await parseJsonOrThrow<{ shareLinks: ShareLinkDTO[] }>(res, endpoint);
    return data.shareLinks;
  },

  async createShareLink(
    flipbookId: string,
    payload: {
      label?: string;
      requireLogin?: boolean;
      passcode?: string;
      expiresAt?: string | null;
      maxViews?: number | null;
      allowDownload?: boolean;
      allowPrint?: boolean;
      allowAiAssistant?: boolean;
    }
  ): Promise<ShareLinkDTO> {
    const endpoint = `/api/ebooks/${encodeURIComponent(flipbookId)}/share`;
    const res = await authFetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await parseJsonOrThrow<{ shareLink: ShareLinkDTO }>(res, endpoint);
    return data.shareLink;
  },

  async revokeShareLink(linkId: string): Promise<ShareLinkDTO | null> {
    const endpoint = `/api/share-links/${encodeURIComponent(linkId)}/revoke`;
    const res = await authFetch(endpoint, {
      method: 'POST'
    });
    const data = await parseJsonOrThrow<{ shareLink: ShareLinkDTO | null }>(res, endpoint);
    return data.shareLink;
  },

  async listAccessGrants(flipbookId: string): Promise<AccessGrantDTO[]> {
    const endpoint = `/api/flipbooks/${encodeURIComponent(flipbookId)}/grants`;
    const res = await authFetch(endpoint);
    const data = await parseJsonOrThrow<{ grants: AccessGrantDTO[] }>(res, endpoint);
    return data.grants;
  },

  async addAccessGrant(
    flipbookId: string,
    payload: { granteeEmail?: string; granteeUserId?: string; granteeGroupId?: string; expiresAt?: string | null }
  ): Promise<AccessGrantDTO> {
    const endpoint = `/api/flipbooks/${encodeURIComponent(flipbookId)}/grants`;
    const res = await authFetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await parseJsonOrThrow<{ grant: AccessGrantDTO }>(res, endpoint);
    return data.grant;
  },

  async removeAccessGrant(flipbookId: string, grantId: string): Promise<void> {
    const endpoint = `/api/flipbooks/${encodeURIComponent(flipbookId)}/grants/${encodeURIComponent(grantId)}`;
    const res = await authFetch(endpoint, { method: 'DELETE' });
    await ensureOkOrThrow(res, endpoint);
  },

  async getReaderState(flipbookId: string): Promise<{ bookmarks: number[]; lastPage: number }> {
    if (!httpClient.getHasTokenGetter()) return { bookmarks: [], lastPage: 1 };
    const res = await authFetch(`/api/flipbooks/${encodeURIComponent(flipbookId)}/reader-state`);
    if (!res.ok) return { bookmarks: [], lastPage: 1 };
    return (await res.json()) as { bookmarks: number[]; lastPage: number };
  },

  async saveReaderState(
    flipbookId: string,
    bookmarks: number[],
    lastPage: number
  ): Promise<{ bookmarks: number[]; lastPage: number }> {
    if (!httpClient.getHasTokenGetter()) return { bookmarks, lastPage };
    const endpoint = `/api/flipbooks/${encodeURIComponent(flipbookId)}/reader-state`;
    const res = await authFetch(endpoint, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bookmarks, lastPage })
    });
    return parseJsonOrThrow<{ bookmarks: number[]; lastPage: number }>(res, endpoint);
  }
};
