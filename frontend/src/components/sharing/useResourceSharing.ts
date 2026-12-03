import { useCallback, useEffect, useRef, useState } from 'react';
import { authFetch, parseJsonOrThrow } from '../../services/rbacApi';
import { useAccessControl } from '../../hooks/useAccessControl';
import type {
  CreateShareInput,
  ShareLinkDTO,
  ShareQuotaInfo,
  ShareResourceType,
  UpdateShareInput
} from './types';

export function useResourceSharing(type: ShareResourceType, id: string, enabled: boolean) {
  const { refreshAccess } = useAccessControl();
  const [links, setLinks] = useState<ShareLinkDTO[]>([]);
  const [shareQuota, setShareQuota] = useState<ShareQuotaInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const reload = useCallback(async () => {
    if (!enabled || !id) return;
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ resourceType: type, resourceId: id }).toString();
      const res = await authFetch(`/api/shares?${qs}`, { signal: ctrl.signal });
      const data = await parseJsonOrThrow<{
        shareLinks?: ShareLinkDTO[];
        shareQuota?: ShareQuotaInfo;
      }>(res, '/api/shares');
      if (!ctrl.signal.aborted) {
        setLinks(data.shareLinks || []);
        if (data.shareQuota) setShareQuota(data.shareQuota);
      }
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setError(err instanceof Error ? err.message : 'Unable to load share links.');
    } finally {
      if (!ctrl.signal.aborted) {
        setLoading(false);
      }
    }
  }, [type, id, enabled]);

  useEffect(() => {
    void reload();
    return () => {
      abortRef.current?.abort();
    };
  }, [reload]);

  const createLink = useCallback(
    async (input: CreateShareInput): Promise<ShareLinkDTO> => {
      const res = await authFetch('/api/shares', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          resourceType: type,
          resourceId: id,
          ...input
        })
      });
      const data = await parseJsonOrThrow<{ shareLink: ShareLinkDTO }>(res, '/api/shares');
      setLinks((prev) => [data.shareLink, ...prev]);
      await refreshAccess();
      return data.shareLink;
    },
    [id, refreshAccess, type]
  );

  const updateLink = useCallback(
    async (linkId: string, patch: UpdateShareInput): Promise<ShareLinkDTO> => {
      const snapshot = links;
      setLinks((prev) =>
        prev.map((item) =>
          item.id === linkId
            ? {
                ...item,
                ...(patch.label !== undefined ? { label: patch.label } : {}),
                ...(patch.accessMode !== undefined ? { accessMode: patch.accessMode } : {}),
                ...(patch.allowDownload !== undefined ? { allowDownload: patch.allowDownload } : {}),
                ...(patch.allowPrint !== undefined ? { allowPrint: patch.allowPrint } : {}),
                ...(patch.allowEmbed !== undefined ? { allowEmbed: patch.allowEmbed } : {}),
                ...(patch.allowedEmbedOrigins !== undefined
                  ? { allowedEmbedOrigins: patch.allowedEmbedOrigins }
                  : {}),
                ...(patch.includeSubfolders !== undefined
                  ? { includeSubfolders: patch.includeSubfolders }
                  : {}),
                ...(patch.allowedEmails !== undefined ? { allowedEmails: patch.allowedEmails } : {})
              }
            : item
        )
      );
      try {
        const res = await authFetch(`/api/shares/${encodeURIComponent(linkId)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch)
        });
        const data = await parseJsonOrThrow<{ shareLink: ShareLinkDTO }>(
          res,
          `/api/shares/${linkId}`
        );
        setLinks((prev) => prev.map((item) => (item.id === linkId ? data.shareLink : item)));
        return data.shareLink;
      } catch (err) {
        setLinks(snapshot);
        throw err;
      }
    },
    [links]
  );

  const rotateLink = useCallback(async (linkId: string): Promise<ShareLinkDTO> => {
    const res = await authFetch(`/api/shares/${encodeURIComponent(linkId)}/rotate`, {
      method: 'POST'
    });
    const data = await parseJsonOrThrow<{ shareLink: ShareLinkDTO }>(
      res,
      `/api/shares/${linkId}/rotate`
    );
    setLinks((prev) => prev.map((item) => (item.id === linkId ? data.shareLink : item)));
    return data.shareLink;
  }, []);

  const revokeLink = useCallback(async (linkId: string): Promise<void> => {
    const snapshot = links;
    setLinks((prev) => prev.filter((item) => item.id !== linkId));
    try {
      const res = await authFetch(`/api/shares/${encodeURIComponent(linkId)}`, {
        method: 'DELETE'
      });
      await parseJsonOrThrow(res, `/api/shares/${linkId}`);
    } catch (err) {
      setLinks(snapshot);
      throw err;
    }
  }, [links]);

  const addInvite = useCallback(async (linkId: string, email: string): Promise<ShareLinkDTO> => {
    const res = await authFetch(`/api/shares/${encodeURIComponent(linkId)}/invites`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email })
    });
    const data = await parseJsonOrThrow<{ shareLink: ShareLinkDTO }>(
      res,
      `/api/shares/${linkId}/invites`
    );
    setLinks((prev) => prev.map((item) => (item.id === linkId ? data.shareLink : item)));
    return data.shareLink;
  }, []);

  const removeInvite = useCallback(async (linkId: string, email: string): Promise<ShareLinkDTO> => {
    const res = await authFetch(
      `/api/shares/${encodeURIComponent(linkId)}/invites/${encodeURIComponent(email)}`,
      { method: 'DELETE' }
    );
    const data = await parseJsonOrThrow<{ shareLink: ShareLinkDTO }>(
      res,
      `/api/shares/${linkId}/invites/${email}`
    );
    setLinks((prev) => prev.map((item) => (item.id === linkId ? data.shareLink : item)));
    return data.shareLink;
  }, []);

  return {
    links,
    shareQuota,
    loading,
    error,
    reload,
    createLink,
    updateLink,
    rotateLink,
    revokeLink,
    addInvite,
    removeInvite
  };
}
