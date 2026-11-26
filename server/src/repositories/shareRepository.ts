import crypto from 'node:crypto';
import { isSupabaseConfigured, pgDelete, pgUpsert } from '../db/client.js';
import type { AccessGrant, AppRole, ShareLink } from '../types/index.js';
import { generateShareToken, hashPasscode } from '../utils/crypto.js';
import { rbacData, saveRbacData } from './rbacJsonStore.js';
import { userRepository } from './userRepository.js';

class ShareRepository {
  removeFlipbookRelations(flipbookId: string): void {
    rbacData.shareLinks = rbacData.shareLinks.filter((l) => l.flipbookId !== flipbookId);
    rbacData.shareEvents = rbacData.shareEvents.filter((e) => e.ebookId !== flipbookId);
    rbacData.accessGrants = rbacData.accessGrants.filter((g) => g.flipbookId !== flipbookId);
    saveRbacData();
    if (isSupabaseConfigured()) {
      void pgDelete('share_links', `flipbook_id=eq.${encodeURIComponent(flipbookId)}`).catch(() => {});
      void pgDelete('access_grants', `flipbook_id=eq.${encodeURIComponent(flipbookId)}`).catch(() => {});
    }
  }

  listShareLinksForFlipbook(flipbookId: string): ShareLink[] {
    return rbacData.shareLinks.filter((l) => l.flipbookId === flipbookId);
  }

  listAllShareLinks(): ShareLink[] {
    return [...rbacData.shareLinks];
  }

  findShareLinkByToken(token: string): ShareLink | undefined {
    return rbacData.shareLinks.find((l) => l.token === token);
  }

  findShareLinkById(id: string): ShareLink | undefined {
    return rbacData.shareLinks.find((l) => l.id === id);
  }

  createShareLink(params: {
    flipbookId: string;
    createdBy: string;
    token?: string;
    label?: string;
    requireLogin?: boolean;
    passcode?: string;
    expiresAt?: string | null;
    maxViews?: number | null;
    allowDownload?: boolean;
    allowPrint?: boolean;
    allowAiAssistant?: boolean;
  }): ShareLink {
    const link: ShareLink = {
      id: crypto.randomUUID(),
      flipbookId: params.flipbookId,
      createdBy: params.createdBy,
      token: params.token || generateShareToken(),
      label: params.label?.trim() || 'Shared Link',
      requireLogin: Boolean(params.requireLogin),
      passcodeHash: params.passcode?.trim() ? hashPasscode(params.passcode.trim()) : undefined,
      expiresAt: params.expiresAt || null,
      maxViews: typeof params.maxViews === 'number' && params.maxViews > 0 ? params.maxViews : null,
      viewCount: 0,
      revokedAt: null,
      allowDownload: params.allowDownload ?? true,
      allowPrint: params.allowPrint ?? true,
      allowAiAssistant: params.allowAiAssistant ?? true,
      createdAt: new Date().toISOString()
    };
    rbacData.shareLinks.unshift(link);
    saveRbacData();
    if (isSupabaseConfigured()) {
      void pgUpsert(
        'share_links',
        {
          id: link.id,
          flipbook_id: link.flipbookId,
          created_by: link.createdBy,
          token: link.token,
          label: link.label,
          require_login: link.requireLogin,
          passcode_hash: link.passcodeHash || null,
          expires_at: link.expiresAt,
          max_views: link.maxViews,
          view_count: link.viewCount,
          revoked_at: link.revokedAt,
          allow_download: link.allowDownload,
          allow_print: link.allowPrint,
          allow_ai_assistant: link.allowAiAssistant,
          created_at: link.createdAt
        },
        'id'
      ).catch(() => {});
    }
    return link;
  }

  incrementShareLinkViews(id: string): void {
    const link = this.findShareLinkById(id);
    if (!link) return;
    link.viewCount += 1;
    saveRbacData();
    if (isSupabaseConfigured()) {
      void pgUpsert('share_links', { id: link.id, view_count: link.viewCount }, 'id').catch(() => {});
    }
  }

  revokeShareLink(id: string, actorId: string, actorRole: AppRole): ShareLink | null {
    const link = this.findShareLinkById(id);
    if (!link) return null;
    link.revokedAt = new Date().toISOString();
    userRepository.appendAuditLog({
      actorId,
      actorRole,
      action: 'share_link.revoked',
      targetType: 'share_link',
      targetId: link.id,
      metadata: { flipbookId: link.flipbookId }
    });
    saveRbacData();
    if (isSupabaseConfigured()) {
      void pgUpsert('share_links', { id: link.id, revoked_at: link.revokedAt }, 'id').catch(() => {});
      void pgUpsert('ebook_share_events', { share_token: link.token, revoked_at: link.revokedAt }, 'share_token').catch(() => {});
    }
    return link;
  }

  listGrantsForFlipbook(flipbookId: string): AccessGrant[] {
    return rbacData.accessGrants.filter((g) => g.flipbookId === flipbookId);
  }

  addGrant(params: {
    flipbookId: string;
    grantedBy: string;
    actorRole?: AppRole;
    granteeUserId?: string | null;
    granteeEmail?: string | null;
    granteeGroupId?: string | null;
    expiresAt?: string | null;
  }): AccessGrant {
    const grant: AccessGrant = {
      id: crypto.randomUUID(),
      flipbookId: params.flipbookId,
      grantedBy: params.grantedBy,
      granteeUserId: params.granteeUserId || null,
      granteeEmail: params.granteeEmail?.trim().toLowerCase() || null,
      granteeGroupId: params.granteeGroupId || null,
      expiresAt: params.expiresAt || null,
      createdAt: new Date().toISOString()
    };
    rbacData.accessGrants.unshift(grant);
    userRepository.appendAuditLog({
      actorId: params.grantedBy,
      actorRole: params.actorRole || 'editor',
      action: 'access_grant.created',
      targetType: 'access_grant',
      targetId: grant.id,
      metadata: {
        flipbookId: params.flipbookId,
        granteeEmail: grant.granteeEmail,
        granteeUserId: grant.granteeUserId
      }
    });
    saveRbacData();
    if (isSupabaseConfigured()) {
      void pgUpsert(
        'access_grants',
        {
          id: grant.id,
          flipbook_id: grant.flipbookId,
          granted_by: grant.grantedBy,
          grantee_user_id: grant.granteeUserId,
          grantee_email: grant.granteeEmail,
          grantee_group_id: grant.granteeGroupId,
          expires_at: grant.expiresAt,
          created_at: grant.createdAt
        },
        'id'
      ).catch(() => {});
    }
    return grant;
  }

  removeGrant(grantId: string, flipbookId: string, actorId: string, actorRole: AppRole = 'editor'): boolean {
    const idx = rbacData.accessGrants.findIndex((g) => g.id === grantId && g.flipbookId === flipbookId);
    if (idx === -1) return false;
    rbacData.accessGrants.splice(idx, 1);
    userRepository.appendAuditLog({
      actorId,
      actorRole,
      action: 'access_grant.removed',
      targetType: 'access_grant',
      targetId: grantId,
      metadata: { flipbookId }
    });
    saveRbacData();
    if (isSupabaseConfigured()) {
      void pgDelete(
        'access_grants',
        `id=eq.${encodeURIComponent(grantId)}&flipbook_id=eq.${encodeURIComponent(flipbookId)}`
      ).catch(() => {});
    }
    return true;
  }

  userHasGrant(flipbookId: string, userId?: string | null, email?: string | null): boolean {
    const now = Date.now();
    const normEmail = email?.trim().toLowerCase();
    return rbacData.accessGrants.some((g) => {
      if (g.flipbookId !== flipbookId) return false;
      if (g.expiresAt && new Date(g.expiresAt).getTime() <= now) return false;
      if (userId && g.granteeUserId && g.granteeUserId === userId) return true;
      if (normEmail && g.granteeEmail && g.granteeEmail.toLowerCase() === normEmail) return true;
      return false;
    });
  }
}

export const shareRepository = new ShareRepository();
