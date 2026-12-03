import { useCallback } from 'react';
import { useQuery } from '@tanstack/react-query';
import { authFetch, parseJsonOrThrow } from '../../services/rbacApi';
import { useAccessControl } from '../../hooks/useAccessControl';
import { queryClient, queryKeys } from '../../lib/query-client';
import type {
  CreateShareInput,
  ShareLinkDTO,
  ShareQuotaInfo,
  ShareResourceType,
  UpdateShareInput
} from './types';

interface SharesQueryData {
  shareLinks: ShareLinkDTO[];
  shareQuota: ShareQuotaInfo | null;
}

export function useResourceSharing(type: ShareResourceType, id: string, enabled: boolean) {
  const { refreshAccess } = useAccessControl();
  const key = queryKeys.shares.list(type, id);

  const query = useQuery<SharesQueryData>({
    queryKey: key,
    enabled: Boolean(enabled && id),
    staleTime: 30 * 1000,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      const qs = new URLSearchParams({ resourceType: type, resourceId: id }).toString();
      const res = await authFetch(`/api/shares?${qs}`);
      const data = await parseJsonOrThrow<{
        shareLinks?: ShareLinkDTO[];
        shareQuota?: ShareQuotaInfo;
      }>(res, '/api/shares');
      return {
        shareLinks: data.shareLinks || [],
        shareQuota: data.shareQuota ?? null
      };
    }
  });

  const links = query.data?.shareLinks ?? [];
  const shareQuota = query.data?.shareQuota ?? null;

  const setCachedData = useCallback(
    (updater: (prev: SharesQueryData) => SharesQueryData) => {
      queryClient.setQueryData<SharesQueryData>(key, (prev) =>
        updater(prev ?? { shareLinks: [], shareQuota: null })
      );
    },
    [key]
  );

  const reload = useCallback(async () => {
    await query.refetch();
  }, [query]);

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
      setCachedData((prev) => ({
        shareLinks: [data.shareLink, ...prev.shareLinks],
        shareQuota: prev.shareQuota
          ? { ...prev.shareQuota, usedToday: prev.shareQuota.usedToday + 1 }
          : null
      }));
      void refreshAccess();
      return data.shareLink;
    },
    [id, refreshAccess, setCachedData, type]
  );

  const updateLink = useCallback(
    async (linkId: string, patch: UpdateShareInput): Promise<ShareLinkDTO> => {
      const snapshot = queryClient.getQueryData<SharesQueryData>(key);
      setCachedData((prev) => ({
        ...prev,
        shareLinks: prev.shareLinks.map((item) =>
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
      }));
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
        setCachedData((prev) => ({
          ...prev,
          shareLinks: prev.shareLinks.map((item) => (item.id === linkId ? data.shareLink : item))
        }));
        return data.shareLink;
      } catch (err) {
        if (snapshot) queryClient.setQueryData(key, snapshot);
        throw err;
      }
    },
    [key, setCachedData]
  );

  const rotateLink = useCallback(
    async (linkId: string): Promise<ShareLinkDTO> => {
      const res = await authFetch(`/api/shares/${encodeURIComponent(linkId)}/rotate`, {
        method: 'POST'
      });
      const data = await parseJsonOrThrow<{ shareLink: ShareLinkDTO }>(
        res,
        `/api/shares/${linkId}/rotate`
      );
      setCachedData((prev) => ({
        ...prev,
        shareLinks: prev.shareLinks.map((item) => (item.id === linkId ? data.shareLink : item))
      }));
      return data.shareLink;
    },
    [setCachedData]
  );

  const revokeLink = useCallback(
    async (linkId: string): Promise<void> => {
      const snapshot = queryClient.getQueryData<SharesQueryData>(key);
      setCachedData((prev) => ({
        ...prev,
        shareLinks: prev.shareLinks.filter((item) => item.id !== linkId)
      }));
      try {
        const res = await authFetch(`/api/shares/${encodeURIComponent(linkId)}`, {
          method: 'DELETE'
        });
        await parseJsonOrThrow<{ revoked: boolean }>(res, `/api/shares/${linkId}`);
      } catch (err) {
        if (snapshot) queryClient.setQueryData(key, snapshot);
        throw err;
      }
    },
    [key, setCachedData]
  );

  const addInvite = useCallback(
    async (linkId: string, email: string): Promise<ShareLinkDTO> => {
      const res = await authFetch(`/api/shares/${encodeURIComponent(linkId)}/invites`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email })
      });
      const data = await parseJsonOrThrow<{ shareLink: ShareLinkDTO }>(
        res,
        `/api/shares/${linkId}/invites`
      );
      setCachedData((prev) => ({
        ...prev,
        shareLinks: prev.shareLinks.map((item) => (item.id === linkId ? data.shareLink : item))
      }));
      return data.shareLink;
    },
    [setCachedData]
  );

  const removeInvite = useCallback(
    async (linkId: string, email: string): Promise<ShareLinkDTO> => {
      const res = await authFetch(
        `/api/shares/${encodeURIComponent(linkId)}/invites/${encodeURIComponent(email)}`,
        { method: 'DELETE' }
      );
      const data = await parseJsonOrThrow<{ shareLink: ShareLinkDTO }>(
        res,
        `/api/shares/${linkId}/invites/${email}`
      );
      setCachedData((prev) => ({
        ...prev,
        shareLinks: prev.shareLinks.map((item) => (item.id === linkId ? data.shareLink : item))
      }));
      return data.shareLink;
    },
    [setCachedData]
  );

  return {
    links,
    shareQuota,
    loading: query.isPending && !query.data,
    error: query.isError
      ? (query.error instanceof Error ? query.error.message : 'Unable to load share links.')
      : null,
    reload,
    createLink,
    updateLink,
    rotateLink,
    revokeLink,
    addInvite,
    removeInvite
  };
}
