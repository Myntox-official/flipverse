import type { Flipbook } from '../types';
import type { AccessSnapshot, AppRole } from '../types/auth.types';

export type VisibilityMode = 'private' | 'unlisted' | 'public' | 'restricted';

export class ApiRequestError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly endpoint: string;

  constructor(message: string, status: number, code: string, endpoint: string) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
    this.code = code;
    this.endpoint = endpoint;
  }
}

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
  code?: 'NOT_FOUND' | 'REVOKED' | 'EXPIRED' | 'VIEW_LIMIT_REACHED' | 'LOGIN_REQUIRED' | 'PASSCODE_REQUIRED' | 'ACCESS_DENIED' | 'FORBIDDEN' | 'RATE_LIMITED' | 'INVALID_PASSCODE';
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

let tokenGetter: (() => Promise<string | null>) | null = null;
let activeOrgIdGetter: (() => string | null) | null = null;

export function setAuthTokenGetter(getter: (() => Promise<string | null>) | null): void {
  tokenGetter = getter;
}

export function setActiveOrgIdGetter(getter: (() => string | null) | null): void {
  activeOrgIdGetter = getter;
}

export async function authFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (tokenGetter && !headers.has('Authorization')) {
    try {
      const token = await tokenGetter();
      if (token) {
        headers.set('Authorization', `Bearer ${token}`);
      }
    } catch {
      headers.delete('Authorization');
    }
  }
  const activeOrgId = activeOrgIdGetter?.() || null;
  if (activeOrgId && !headers.has('x-org-id')) {
    headers.set('x-org-id', activeOrgId);
  }
  return fetch(input, {
    ...init,
    headers,
    credentials: 'include'
  });
}

async function parseJsonOrThrow<T>(res: Response, endpoint = res.url || 'API'): Promise<T> {
  if (!res.ok) {
    let bodyErr: { error?: string; code?: string } | null = null;
    try {
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        bodyErr = await res.json();
      }
    } catch {
      bodyErr = null;
    }

    const code =
      bodyErr?.code ||
      (res.status === 401
        ? 'UNAUTHORIZED'
        : res.status === 403
          ? 'FORBIDDEN'
          : res.status === 404
            ? 'NOT_FOUND'
            : res.status === 409
              ? 'CONFLICT'
              : res.status === 429
                ? 'RATE_LIMITED'
                : res.status >= 500
                  ? 'SERVER_ERROR'
                  : 'REQUEST_FAILED');

    const fallbackMsg =
      res.status === 401
        ? 'Authentication required (401). Please sign in again.'
        : res.status === 403
          ? 'Permission denied (403).'
          : res.status === 404
            ? `API endpoint or resource not found (404): ${endpoint}`
            : res.status === 429
              ? 'Rate or quota limit exceeded (429).'
              : res.status >= 500
                ? `Server error (${res.status}) while requesting ${endpoint}.`
                : `${res.statusText || 'Request failed'} (${res.status})`;

    const message = bodyErr?.error || fallbackMsg;
    throw new ApiRequestError(message, res.status, code, endpoint);
  }
  return res.json() as Promise<T>;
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
    return parseJsonOrThrow(res);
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
    return (await res.json()) as ResolveShareResponse;
  },

  async verifySharePasscode(token: string, passcode: string): Promise<ResolveShareResponse> {
    const res = await authFetch(`/api/shared/${encodeURIComponent(token)}/unlock`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode })
    });
    return (await res.json()) as ResolveShareResponse;
  },

  async listShareLinks(flipbookId: string): Promise<ShareLinkDTO[]> {
    const res = await authFetch(`/api/flipbooks/${encodeURIComponent(flipbookId)}/share-links`);
    const data = await parseJsonOrThrow<{ shareLinks: ShareLinkDTO[] }>(res);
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
    const res = await authFetch(`/api/share-links/${encodeURIComponent(linkId)}/revoke`, {
      method: 'POST'
    });
    const data = await parseJsonOrThrow<{ shareLink: ShareLinkDTO | null }>(res);
    return data.shareLink;
  },

  async listAccessGrants(flipbookId: string): Promise<AccessGrantDTO[]> {
    const res = await authFetch(`/api/flipbooks/${encodeURIComponent(flipbookId)}/grants`);
    const data = await parseJsonOrThrow<{ grants: AccessGrantDTO[] }>(res);
    return data.grants;
  },

  async addAccessGrant(
    flipbookId: string,
    payload: { granteeEmail?: string; granteeUserId?: string; granteeGroupId?: string; expiresAt?: string | null }
  ): Promise<AccessGrantDTO> {
    const res = await authFetch(`/api/flipbooks/${encodeURIComponent(flipbookId)}/grants`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await parseJsonOrThrow<{ grant: AccessGrantDTO }>(res);
    return data.grant;
  },

  async removeAccessGrant(flipbookId: string, grantId: string): Promise<void> {
    const endpoint = `/api/flipbooks/${encodeURIComponent(flipbookId)}/grants/${encodeURIComponent(grantId)}`;
    const res = await authFetch(endpoint, { method: 'DELETE' });
    if (!res.ok) {
      await parseJsonOrThrow<never>(res, endpoint);
    }
  },

  async getReaderState(flipbookId: string): Promise<{ bookmarks: number[]; lastPage: number }> {
    if (!tokenGetter) return { bookmarks: [], lastPage: 1 };
    const res = await authFetch(`/api/flipbooks/${encodeURIComponent(flipbookId)}/reader-state`);
    if (!res.ok) return { bookmarks: [], lastPage: 1 };
    return (await res.json()) as { bookmarks: number[]; lastPage: number };
  },

  async saveReaderState(
    flipbookId: string,
    bookmarks: number[],
    lastPage: number
  ): Promise<{ bookmarks: number[]; lastPage: number }> {
    if (!tokenGetter) return { bookmarks, lastPage };
    const endpoint = `/api/flipbooks/${encodeURIComponent(flipbookId)}/reader-state`;
    const res = await authFetch(endpoint, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bookmarks, lastPage })
    });
    return parseJsonOrThrow<{ bookmarks: number[]; lastPage: number }>(res, endpoint);
  }
};
