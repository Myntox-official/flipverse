import { useCallback, useEffect, useState } from 'react';
import { authFetch, parseJsonOrThrow } from '../services/rbacApi';
import { useAccessControl } from './useAccessControl';

export type ShareResourceType = 'ebook' | 'chapter' | 'collection';
export type ShareAccessMode = 'public' | 'passcode' | 'org_only' | 'invite_only';

export interface UnifiedShareLink {
  id: string;
  token: string;
  resourceType: ShareResourceType;
  resourceId: string;
  label: string;
  accessMode: ShareAccessMode;
  hasPasscode: boolean;
  allowDownload: boolean;
  allowPrint: boolean;
  includeSubfolders: boolean;
  chapterStartPage?: number | null;
  chapterEndPage?: number | null;
  expiresAt?: string | null;
  maxViews?: number | null;
  viewCount: number;
  createdAt: string;
}

export function useResourceSharing(type: ShareResourceType, id: string, enabled: boolean) {
  const { refreshAccess } = useAccessControl();
  const [links, setLinks] = useState<UnifiedShareLink[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    if (!enabled || !id) return;
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ resourceType: type, resourceId: id }).toString();
      const res = await authFetch(`/api/shares?${qs}`);
      const data = await parseJsonOrThrow<{ shareLinks?: UnifiedShareLink[] }>(res, '/api/shares');
      setLinks(data.shareLinks || []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load share links.');
    } finally {
      setLoading(false);
    }
  }, [type, id, enabled]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const createLink = async (payload: {
    label?: string;
    accessMode: ShareAccessMode;
    passcode?: string;
    allowDownload?: boolean;
    allowPrint?: boolean;
    includeSubfolders?: boolean;
    chapterStartPage?: number;
    chapterEndPage?: number;
    allowedEmails?: string[];
    expiresInHours?: number;
    maxViews?: number;
  }) => {
    const res = await authFetch('/api/shares', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        resourceType: type,
        resourceId: id,
        ...payload
      })
    });
    const data = await parseJsonOrThrow<{ shareLink: UnifiedShareLink }>(res, '/api/shares');
    setLinks((prev) => [data.shareLink, ...prev]);
    await refreshAccess();
    return data.shareLink;
  };

  const revokeLink = async (linkId: string) => {
    const res = await authFetch(`/api/shares/${encodeURIComponent(linkId)}/revoke`, {
      method: 'POST'
    });
    await parseJsonOrThrow(res, `/api/shares/${linkId}/revoke`);
    setLinks((prev) => prev.filter((l) => l.id !== linkId));
  };

  return { links, loading, error, reload, createLink, revokeLink };
}
