import crypto from 'node:crypto';
import fs from 'node:fs';
import {
  buildDefaultPageManifest,
  createDefaultLeadFormConfig,
  createDefaultReaderInputConfig,
  mergeStyleConfig,
  resolvePublishStatus,
  syncLegacySettingsFromStyle
} from '../../config/flipbookDefaults.js';
import { evaluateAccess } from '../../config/rbac.js';
import { AuthError, ForbiddenError, NotFoundError, ValidationError } from '../../errors/AppError.js';
import { deleteFile, uploadBase64Image, uploadFile } from '../../integrations/r2Storage.js';
import { enqueueAnalyticsEvent, flushAnalyticsBuffer } from '../../jobs/analyticsBuffer.js';
import {
  extractBookWritePermissions,
  getEffectiveFlipbookVisibility,
  sanitizeFlipbookStrict,
  signFlipbookAssets
} from '../../mappers/flipbookMapper.js';
import { flipbookRepository } from '../../repositories/flipbookRepository.js';
import { orgRepository } from '../../repositories/orgRepository.js';
import { shareRepository } from '../../repositories/shareRepository.js';
import { userRepository } from '../../repositories/userRepository.js';
import {
  validateBulkDeleteBody,
  validateCreateInteractionBody,
  validateLeadFormPatch,
  validatePagesManifestPatch,
  validatePasswordConfigPatch,
  validatePublishSettingsPatch,
  validateReaderInputPatch,
  validateStyleConfigPatch,
  validateUpdateInteractionBody
} from '../../schemas/flipbookSchemas.js';
import type {
  AccessMode,
  AuthContext,
  Flipbook,
  FlipbookPage,
  OrgMembershipContext,
  PageManifestItem
} from '../../types/index.js';
import { hashPasscode } from '../../utils/crypto.js';
import { buildOrgBookKey, hasAllowedAssetMagicBytes, hasPdfMagicBytes, sanitizeAllowedOrigins, sanitizeHotspotsMap } from '../../utils/validators.js';
import {
  canDeleteFlipbook,
  canManageFlipbook,
  canShareFlipbook,
  canViewFlipbook,
  hasOrgReadAccess,
  hasUnlockedBookReadAccess
} from './permissionService.js';

async function resolveOrgContextForBook(orgId: string | undefined, userId: string): Promise<OrgMembershipContext | null> {
  if (!orgId) return null;
  const [org, member] = await Promise.all([
    orgRepository.findOrganization(orgId),
    orgRepository.getMember(orgId, userId)
  ]);
  if (!org || !member) return null;
  return {
    orgId: org.id,
    orgName: org.name,
    orgSlug: org.slug,
    role: member.role,
    status: member.status,
    adminUserId: org.adminUserId
  };
}

function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

function deriveVisiblePagesFromManifest(manifest: PageManifestItem[]): FlipbookPage[] {
  const visible = manifest.filter((item) => !item.isHidden);
  return visible.map((item, idx) => ({
    pageNumber: idx + 1,
    imageUrl: item.imageUrl || item.assetPath || '',
    lowResUrl: item.lowResUrl,
    highResUrl: item.highResUrl,
    width: item.width || 600,
    height: item.height || 850,
    text: item.text || ''
  }));
}

function extractStorageKeyFromUrl(rawUrl?: string): string | null {
  if (!rawUrl) return null;
  if (rawUrl.startsWith('/uploads/')) {
    return rawUrl.slice('/uploads/'.length).split('?')[0];
  }
  if (rawUrl.startsWith('/api/assets/r2/')) {
    return decodeURIComponent(rawUrl.slice('/api/assets/r2/'.length).split('?')[0]);
  }
  return null;
}

export const flipbookService = {
  async listVisible(
    auth: AuthContext,
    mineOnly: boolean,
    filters?: { search?: string; sort?: string; status?: string; page?: number; limit?: number }
  ) {
    if (auth.isSuspended) throw new ForbiddenError('Account is suspended.', 'ACCOUNT_SUSPENDED');
    const rawBooks = flipbookRepository.listFlipbooks(filters?.status, filters?.search, filters?.sort);
    const all = auth.org ? rawBooks.filter((fb) => fb.orgId === auth.org!.orgId) : rawBooks;

    let visible: Flipbook[];
    if (auth.authenticated && auth.userId) {
      const checks = await Promise.all(
        all.map(async (fb) => {
          const isViewer = await canViewFlipbook(auth, fb);
          const isManager = await canManageFlipbook(auth, fb);
          const isOrgMember = await hasOrgReadAccess(auth, fb);
          const vis = getEffectiveFlipbookVisibility(fb);
          const hasGrant =
            (vis === 'restricted' || fb.accessMode === 'grant_only') &&
            shareRepository.userHasGrant(fb.id, auth.userId, auth.email);
          const allowed = mineOnly
            ? isViewer || isManager || hasGrant
            : isViewer ||
              isManager ||
              vis === 'public' ||
              hasGrant ||
              (fb.accessMode !== 'grant_only' && isOrgMember && vis !== 'private');
          return { fb, allowed };
        })
      );
      visible = checks.filter((c) => c.allowed).map((c) => c.fb);
    } else {
      visible = mineOnly ? [] : all.filter((fb) => getEffectiveFlipbookVisibility(fb) === 'public');
    }

    const total = visible.length;
    const paged =
      typeof filters?.page === 'number' && typeof filters?.limit === 'number' && filters.limit > 0
        ? visible.slice((Math.max(1, filters.page) - 1) * filters.limit, Math.max(1, filters.page) * filters.limit)
        : visible;

    const items = await Promise.all(
      paged.map(async (fb) => {
        const isManager = await canManageFlipbook(auth, fb);
        const isOwner = Boolean(auth.userId && fb.userId === auth.userId);
        const locked = Boolean(fb.passcodeHash || fb.password || fb.status === 'password') && !isManager && !isOwner;
        const sanitized = sanitizeFlipbookStrict(fb, { stripAssetUrls: locked, omitOwnerMetadata: !isManager && !isOwner });
        const vis = getEffectiveFlipbookVisibility(fb);
        const canShare = await canShareFlipbook(auth, fb);
        const activeLinks =
          vis === 'public' || canShare
            ? shareRepository.listShareLinksForFlipbook(fb.id).filter((l) => !l.revokedAt)
            : [];
        if (activeLinks[0]) sanitized.defaultShareToken = activeLinks[0].token;
        if (isManager || isOwner) sanitized.activeShareLinksCount = activeLinks.length;
        return sanitized;
      })
    );
    return { items, total };
  },

  async getDetail(auth: AuthContext, param: string) {
    if (auth.isSuspended) throw new ForbiddenError('Account is suspended.', 'ACCOUNT_SUSPENDED');
    const fb = flipbookRepository.findBySlugOrId(param);
    if (!fb) throw new NotFoundError('Flipbook not found');

    const isOwner = Boolean(auth.authenticated && auth.userId && fb.userId === auth.userId);
    if (auth.org && fb.orgId !== auth.org.orgId && !isOwner) {
      throw new ForbiddenError('Publication does not belong to the active organization.', 'ORG_SCOPE_MISMATCH');
    }
    const isManager = await canManageFlipbook(auth, fb);
    const isOrgMember = await hasOrgReadAccess(auth, fb);
    const vis = getEffectiveFlipbookVisibility(fb);

    if (!isOwner && !isManager) {
      if (vis === 'private') {
        if (!auth.authenticated) throw new AuthError('Private publication');
        throw new ForbiddenError('Private publication');
      }
      if (fb.accessMode === 'grant_only') {
        if (!auth.authenticated) throw new AuthError('Sign in required');
        if (!shareRepository.userHasGrant(fb.id, auth.userId, auth.email)) {
          throw new ForbiddenError('Explicit access grant required');
        }
      } else if (fb.accessMode === 'org_sso' && !isOrgMember) {
        if (!auth.authenticated) throw new AuthError('Organization membership required');
        throw new ForbiddenError('Organization membership required');
      } else if (vis === 'restricted') {
        if (!auth.authenticated) throw new AuthError('Sign in required');
        if (!isOrgMember && !shareRepository.userHasGrant(fb.id, auth.userId, auth.email)) {
          throw new ForbiddenError('Access denied');
        }
      }
      if (vis === 'unlisted' && !isOrgMember && fb.accessMode !== 'grant_only') {
        throw new ForbiddenError('Direct ID lookup disabled for unlisted publications; use your share token link.');
      }
    }

    const locked = Boolean(fb.passcodeHash || fb.password || fb.status === 'password') && !isManager && !isOwner;
    const prepared = locked ? fb : signFlipbookAssets(fb);
    return sanitizeFlipbookStrict(prepared, { stripAssetUrls: locked, omitOwnerMetadata: !isManager && !isOwner });
  },

  async getEditorPayload(auth: AuthContext, ebookId: string) {
    if (!auth.authenticated || !auth.userId || !auth.user) throw new AuthError('Authentication required');
    const fb = flipbookRepository.findById(ebookId);
    if (!fb) throw new NotFoundError('Flipbook not found');
    if (!(await canManageFlipbook(auth, fb))) {
      throw new ForbiddenError('Editor role or higher required to open Studio.', 'FORBIDDEN');
    }
    const signed = signFlipbookAssets(fb);
    const sanitized = sanitizeFlipbookStrict(signed);
    const activeLinks = shareRepository.listShareLinksForFlipbook(fb.id).filter((l) => !l.revokedAt);
    if (activeLinks[0]) sanitized.defaultShareToken = activeLinks[0].token;
    sanitized.activeShareLinksCount = activeLinks.length;
    return {
      flipbook: sanitized,
      styleConfig: signed.styleConfig || mergeStyleConfig(signed),
      pageManifest: signed.pageManifest || buildDefaultPageManifest(signed.pages),
      leadFormConfig: signed.leadFormConfig || createDefaultLeadFormConfig(),
      readerInputConfig: signed.readerInputConfig || createDefaultReaderInputConfig(),
      passwordProtected: Boolean(fb.passcodeHash || fb.password || fb.status === 'password'),
      interactions: signed.interactions || []
    };
  },

  async updateStyleConfig(auth: AuthContext, ebookId: string, rawBody: unknown) {
    if (!auth.authenticated || !auth.userId || !auth.user) throw new AuthError('Authentication required');
    const fb = flipbookRepository.findById(ebookId);
    if (!fb) throw new NotFoundError('Flipbook not found');
    if (!(await canManageFlipbook(auth, fb))) {
      throw new ForbiddenError('Edit permission required for this ebook.', 'FORBIDDEN');
    }
    const currentStyle = fb.styleConfig || mergeStyleConfig(fb);
    const nextStyle = validateStyleConfigPatch(rawBody, currentStyle);
    const nextSettings = syncLegacySettingsFromStyle(fb.settings, nextStyle, fb.leadFormConfig);
    const updated = flipbookRepository.update(fb.id, {
      styleConfig: nextStyle,
      settings: nextSettings,
      subtitle: nextStyle.titleCard.subtitle,
      allowDownload: nextStyle.controls.showDownload,
      allowPrint: nextStyle.controls.showPrint
    });
    if (!updated) throw new NotFoundError('Flipbook not found');
    return {
      flipbook: sanitizeFlipbookStrict(signFlipbookAssets(updated)),
      styleConfig: nextStyle
    };
  },

  async updatePublishSettings(auth: AuthContext, ebookId: string, rawBody: unknown) {
    if (!auth.authenticated || !auth.userId || !auth.user) throw new AuthError('Authentication required');
    const fb = flipbookRepository.findById(ebookId);
    if (!fb) throw new NotFoundError('Flipbook not found');
    if (!(await canManageFlipbook(auth, fb))) {
      throw new ForbiddenError('Edit permission required for this ebook.', 'FORBIDDEN');
    }
    const input = validatePublishSettingsPatch(rawBody);
    const nextPublishStatus = input.publishStatus || resolvePublishStatus(fb);
    const nextVisibility =
      input.visibility ||
      (nextPublishStatus === 'draft' ? 'private' : nextPublishStatus === 'unlisted' ? 'unlisted' : 'public');
    const hasPasscode = Boolean(fb.passcodeHash || fb.password || fb.status === 'password');
    const nextStatus: Flipbook['status'] = hasPasscode
      ? 'password'
      : nextPublishStatus === 'draft'
        ? 'draft'
        : 'published';

    if (input.slug) {
      const conflict = flipbookRepository.findBySlugOrId(input.slug);
      if (conflict && conflict.id !== fb.id) {
        throw new ValidationError('This custom URL slug is already in use by another flipbook');
      }
    }

    const currentStyle = fb.styleConfig || mergeStyleConfig(fb);
    const nextStyle = {
      ...currentStyle,
      titleCard: {
        ...currentStyle.titleCard,
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.subtitle !== undefined ? { subtitle: input.subtitle } : {})
      },
      controls: {
        ...currentStyle.controls,
        ...(input.allowDownload !== undefined ? { showDownload: input.allowDownload } : {}),
        ...(input.allowPrint !== undefined ? { showPrint: input.allowPrint } : {})
      }
    };

    const updated = flipbookRepository.update(fb.id, {
      title: input.title ?? fb.title,
      subtitle: input.subtitle ?? fb.subtitle,
      description: input.description ?? fb.description,
      slug: input.slug ?? fb.slug,
      publishStatus: nextPublishStatus,
      visibility: nextVisibility,
      status: nextStatus,
      allowDownload: input.allowDownload ?? fb.allowDownload,
      allowPrint: input.allowPrint ?? fb.allowPrint,
      allowAiAssistant: input.allowAiAssistant ?? fb.allowAiAssistant,
      styleConfig: nextStyle,
      settings: syncLegacySettingsFromStyle(fb.settings, nextStyle, fb.leadFormConfig)
    });
    if (!updated) throw new NotFoundError('Flipbook not found');
    return sanitizeFlipbookStrict(signFlipbookAssets(updated));
  },

  async updatePageManifest(auth: AuthContext, ebookId: string, rawBody: unknown) {
    if (!auth.authenticated || !auth.userId || !auth.user) throw new AuthError('Authentication required');
    const fb = flipbookRepository.findById(ebookId);
    if (!fb) throw new NotFoundError('Flipbook not found');
    if (!(await canManageFlipbook(auth, fb))) {
      throw new ForbiddenError('Edit permission required for this ebook.', 'FORBIDDEN');
    }
    const nextManifest = validatePagesManifestPatch(rawBody);
    const derivedPages = deriveVisiblePagesFromManifest(nextManifest);
    const updated = flipbookRepository.update(fb.id, {
      pageManifest: nextManifest,
      pages: derivedPages,
      thumbnailUrl: derivedPages[0]?.imageUrl || fb.thumbnailUrl
    });
    if (!updated) throw new NotFoundError('Flipbook not found');
    return {
      flipbook: sanitizeFlipbookStrict(signFlipbookAssets(updated)),
      pageManifest: updated.pageManifest
    };
  },

  async replacePdf(
    auth: AuthContext,
    ebookId: string,
    input: {
      file?: { path: string; originalname: string; mimetype: string; size: number };
      pages?: FlipbookPage[];
      sizeBytes?: number;
      thumbnailUrl?: string;
    }
  ) {
    if (!auth.authenticated || !auth.userId || !auth.user) throw new AuthError('Authentication required');
    const fb = flipbookRepository.findById(ebookId);
    if (!fb) {
      if (input.file?.path) await fs.promises.unlink(input.file.path).catch(() => {});
      throw new NotFoundError('Flipbook not found');
    }
    if (!(await canManageFlipbook(auth, fb))) {
      if (input.file?.path) await fs.promises.unlink(input.file.path).catch(() => {});
      throw new ForbiddenError('Edit permission required to replace PDF.', 'FORBIDDEN');
    }

    let nextPdfUrl = fb.pdfUrl;
    let nextStoragePath = fb.storagePath;
    let nextSize = input.sizeBytes ?? fb.sizeBytes;
    const oldPdfKey = fb.storagePath || extractStorageKeyFromUrl(fb.pdfUrl);

    if (input.file) {
      const buffer = await fs.promises.readFile(input.file.path);
      await fs.promises.unlink(input.file.path).catch(() => {});
      if (!hasPdfMagicBytes(buffer)) {
        throw new ValidationError('Rejected: Replacement file does not start with valid PDF magic bytes (%PDF-).');
      }
      const keyFolder = `${fb.orgId || fb.userId || auth.userId}/${fb.id}/pdf`;
      const uploaded = await uploadFile(buffer, input.file.originalname, 'application/pdf', keyFolder);
      nextPdfUrl = uploaded.url;
      nextStoragePath = uploaded.key;
      nextSize = uploaded.size;
    }

    const nextPages = Array.isArray(input.pages) && input.pages.length > 0 ? input.pages : fb.pages;
    const nextManifest = buildDefaultPageManifest(nextPages);
    const updated = flipbookRepository.update(fb.id, {
      pdfUrl: nextPdfUrl,
      storagePath: nextStoragePath,
      pages: nextPages,
      pageManifest: nextManifest,
      thumbnailUrl: input.thumbnailUrl || nextPages[0]?.imageUrl || fb.thumbnailUrl,
      sizeBytes: nextSize
    });

    if (oldPdfKey && oldPdfKey !== nextStoragePath) {
      await deleteFile(oldPdfKey).catch(() => {});
    }

    userRepository.appendAuditLog({
      orgId: fb.orgId,
      actorId: auth.userId,
      actorRole: auth.user.role,
      action: 'flipbook.pdf_replaced',
      targetType: 'flipbook',
      targetId: fb.id
    });

    if (!updated) throw new NotFoundError('Flipbook not found');
    return sanitizeFlipbookStrict(signFlipbookAssets(updated));
  },

  async updatePassword(auth: AuthContext, ebookId: string, rawBody: unknown) {
    if (!auth.authenticated || !auth.userId || !auth.user) throw new AuthError('Authentication required');
    const fb = flipbookRepository.findById(ebookId);
    if (!fb) throw new NotFoundError('Flipbook not found');
    if (!(await canManageFlipbook(auth, fb))) {
      throw new ForbiddenError('Edit permission required for this ebook.', 'FORBIDDEN');
    }
    const { enabled, password } = validatePasswordConfigPatch(rawBody);
    const pub = resolvePublishStatus(fb);
    const updates: Partial<Flipbook> = enabled && password
      ? {
          passcodeHash: hashPasscode(password),
          password: undefined,
          passwordProtected: true,
          status: 'password',
          accessMode: 'passcode'
        }
      : {
          passcodeHash: undefined,
          password: undefined,
          passwordProtected: false,
          status: pub === 'draft' ? 'draft' : 'published',
          accessMode: fb.accessMode === 'passcode' ? 'public_link' : fb.accessMode
        };

    const updated = flipbookRepository.update(fb.id, updates);
    if (!updated) throw new NotFoundError('Flipbook not found');
    return {
      passwordProtected: Boolean(updated.passwordProtected),
      flipbook: sanitizeFlipbookStrict(signFlipbookAssets(updated))
    };
  },

  async updateLeadForm(auth: AuthContext, ebookId: string, rawBody: unknown) {
    if (!auth.authenticated || !auth.userId || !auth.user) throw new AuthError('Authentication required');
    const fb = flipbookRepository.findById(ebookId);
    if (!fb) throw new NotFoundError('Flipbook not found');
    if (!(await canManageFlipbook(auth, fb))) {
      throw new ForbiddenError('Edit permission required for this ebook.', 'FORBIDDEN');
    }
    const nextLeadForm = validateLeadFormPatch(rawBody);
    const currentStyle = fb.styleConfig || mergeStyleConfig(fb);
    const updated = flipbookRepository.update(fb.id, {
      leadFormConfig: nextLeadForm,
      settings: syncLegacySettingsFromStyle(fb.settings, currentStyle, nextLeadForm)
    });
    if (!updated) throw new NotFoundError('Flipbook not found');
    return {
      leadFormConfig: nextLeadForm,
      flipbook: sanitizeFlipbookStrict(signFlipbookAssets(updated))
    };
  },

  async updateReaderInputConfig(auth: AuthContext, ebookId: string, rawBody: unknown) {
    if (!auth.authenticated || !auth.userId || !auth.user) throw new AuthError('Authentication required');
    const fb = flipbookRepository.findById(ebookId);
    if (!fb) throw new NotFoundError('Flipbook not found');
    if (!(await canManageFlipbook(auth, fb))) {
      throw new ForbiddenError('Edit permission required for this ebook.', 'FORBIDDEN');
    }
    const nextCfg = validateReaderInputPatch(rawBody);
    const updated = flipbookRepository.update(fb.id, { readerInputConfig: nextCfg });
    if (!updated) throw new NotFoundError('Flipbook not found');
    return {
      readerInputConfig: nextCfg,
      flipbook: sanitizeFlipbookStrict(signFlipbookAssets(updated))
    };
  },

  async listReaderInputs(auth: AuthContext, ebookId: string) {
    if (!auth.authenticated || !auth.userId) throw new AuthError('Authentication required');
    const fb = flipbookRepository.findById(ebookId);
    if (!fb) throw new NotFoundError('Flipbook not found');
    if (!(await canManageFlipbook(auth, fb))) {
      throw new ForbiddenError('Editor role or higher required to view reader inputs.', 'FORBIDDEN');
    }
    return flipbookRepository.listReaderInputsByFlipbook(fb.id);
  },

  async createInteraction(auth: AuthContext, ebookId: string, rawBody: unknown) {
    if (!auth.authenticated || !auth.userId) throw new AuthError('Authentication required');
    const fb = flipbookRepository.findById(ebookId);
    if (!fb) throw new NotFoundError('Flipbook not found');
    if (!(await canManageFlipbook(auth, fb))) {
      throw new ForbiddenError('Edit permission required to add interactions.', 'FORBIDDEN');
    }
    const input = validateCreateInteractionBody(rawBody);
    const created = flipbookRepository.createInteraction({
      ebookId: fb.id,
      pageId: input.pageId,
      type: input.type,
      xPct: input.xPct,
      yPct: input.yPct,
      wPct: input.wPct,
      hPct: input.hPct,
      zIndex: input.zIndex,
      payload: input.payload
    });
    return created;
  },

  async updateInteraction(auth: AuthContext, ebookId: string, interactionId: string, rawBody: unknown) {
    if (!auth.authenticated || !auth.userId) throw new AuthError('Authentication required');
    const fb = flipbookRepository.findById(ebookId);
    if (!fb) throw new NotFoundError('Flipbook not found');
    if (!(await canManageFlipbook(auth, fb))) {
      throw new ForbiddenError('Edit permission required to update interactions.', 'FORBIDDEN');
    }
    const existing = flipbookRepository.findInteraction(fb.id, interactionId);
    if (!existing) throw new NotFoundError('Interaction not found');
    const input = validateUpdateInteractionBody(rawBody, existing.type);
    const updated = flipbookRepository.updateInteraction(fb.id, interactionId, input);
    if (!updated) throw new NotFoundError('Interaction not found');
    return updated;
  },

  async deleteInteraction(auth: AuthContext, ebookId: string, interactionId: string) {
    if (!auth.authenticated || !auth.userId) throw new AuthError('Authentication required');
    const fb = flipbookRepository.findById(ebookId);
    if (!fb) throw new NotFoundError('Flipbook not found');
    if (!(await canManageFlipbook(auth, fb))) {
      throw new ForbiddenError('Edit permission required to delete interactions.', 'FORBIDDEN');
    }
    const removed = flipbookRepository.deleteInteraction(fb.id, interactionId);
    if (!removed) throw new NotFoundError('Interaction not found');
    const pathCandidate =
      (typeof removed.payload.imagePath === 'string' && removed.payload.imagePath) ||
      (typeof removed.payload.audioPath === 'string' && removed.payload.audioPath) ||
      (typeof removed.payload.videoPath === 'string' && removed.payload.videoPath) ||
      null;
    if (pathCandidate) {
      await deleteFile(pathCandidate).catch(() => {});
    }
  },

  async uploadEditorAsset(
    auth: AuthContext,
    ebookId: string,
    file: { path: string; originalname: string; mimetype: string; size: number } | undefined,
    kindRaw: unknown
  ) {
    if (!auth.authenticated || !auth.userId) {
      if (file?.path) await fs.promises.unlink(file.path).catch(() => {});
      throw new AuthError('Authentication required');
    }
    const fb = flipbookRepository.findById(ebookId);
    if (!fb) {
      if (file?.path) await fs.promises.unlink(file.path).catch(() => {});
      throw new NotFoundError('Flipbook not found');
    }
    if (!(await canManageFlipbook(auth, fb))) {
      if (file?.path) await fs.promises.unlink(file.path).catch(() => {});
      throw new ForbiddenError('Edit permission required to upload studio assets.', 'FORBIDDEN');
    }
    if (!file) {
      throw new ValidationError('No asset file uploaded');
    }

    const kind = String(kindRaw || 'interactions');
    const folderMap: Record<string, 'backgrounds' | 'logos' | 'audio' | 'interactions'> = {
      background: 'backgrounds',
      backgrounds: 'backgrounds',
      logo: 'logos',
      logos: 'logos',
      audio: 'audio',
      interaction: 'interactions',
      interactions: 'interactions'
    };
    const folder = folderMap[kind] || 'interactions';
    const category: 'image' | 'audio' | 'video' =
      file.mimetype.startsWith('audio/')
        ? 'audio'
        : file.mimetype.startsWith('video/')
          ? 'video'
          : 'image';

    const buffer = await fs.promises.readFile(file.path);
    await fs.promises.unlink(file.path).catch(() => {});
    if (!hasAllowedAssetMagicBytes(buffer, category, file.mimetype)) {
      throw new ValidationError(`Unsupported or invalid ${category} asset file`);
    }

    const prefix = `${fb.orgId || fb.userId || auth.userId}/${fb.id}/${folder}`;
    const uploaded = await uploadFile(buffer, file.originalname, file.mimetype, prefix);
    return {
      url: uploaded.url,
      path: uploaded.key,
      size: uploaded.size,
      contentType: file.mimetype
    };
  },

  async bulkDelete(auth: AuthContext, rawBody: unknown) {
    if (!auth.authenticated || !auth.userId || !auth.user) throw new AuthError('Authentication required');
    const ebookIds = validateBulkDeleteBody(rawBody);
    const deletedIds: string[] = [];

    for (const id of ebookIds) {
      const fb = flipbookRepository.findById(id);
      if (!fb) continue;
      if (!(await canDeleteFlipbook(auth, fb))) {
        throw new ForbiddenError(`Delete permission denied for ebook ${fb.title}`, 'FORBIDDEN');
      }
    }

    for (const id of ebookIds) {
      const fb = flipbookRepository.findById(id);
      if (!fb) continue;
      flipbookRepository.delete(fb.id);
      shareRepository.removeFlipbookRelations(fb.id);
      deletedIds.push(fb.id);
    }

    userRepository.appendAuditLog({
      orgId: auth.org?.orgId,
      actorId: auth.userId,
      actorRole: auth.user.role,
      action: 'flipbook.bulk_deleted',
      targetType: 'flipbook',
      targetId: deletedIds[0],
      metadata: { deletedIds, count: deletedIds.length }
    });

    return { deletedIds, deletedCount: deletedIds.length };
  },

  async create(auth: AuthContext, body: Record<string, unknown>, options?: { quotaAlreadyRecorded?: boolean }) {
    if (!auth.authenticated || !auth.userId || !auth.user) throw new AuthError('Authentication required');
    if (auth.isSuspended) throw new ForbiddenError('Account is suspended.', 'ACCOUNT_SUSPENDED');

    const bodyOrgId = typeof body.orgId === 'string' && body.orgId.trim() ? body.orgId.trim() : undefined;
    const reqOrgId = bodyOrgId || auth.org?.orgId;
    const orgCtx = await resolveOrgContextForBook(reqOrgId, auth.userId);
    if (reqOrgId && !orgCtx) {
      throw new ForbiddenError('Active membership in target organization is required.', 'ORG_MEMBERSHIP_REQUIRED');
    }

    const genDecision = evaluateAccess(auth.user, 'ebook:generate', orgCtx);
    if (!genDecision.allowed) {
      throw new ForbiddenError(genDecision.reason || 'Forbidden', genDecision.code || 'FORBIDDEN');
    }

    let quotaConsumed = Boolean(options?.quotaAlreadyRecorded);
    if (!options?.quotaAlreadyRecorded) {
      const quota = await userRepository.enforceAndRecordEbookGeneration(auth.userId, reqOrgId);
      if (!quota.allowed) {
        throw new ForbiddenError(quota.reason || 'Ebook generation quota exceeded.', quota.code || 'FREE_GENERATION_LIMIT_REACHED', {
          limit: quota.limit,
          used: quota.used,
          remaining: quota.remaining
        });
      }
      quotaConsumed = true;
    }

    const perms = extractBookWritePermissions(body);
    const plainPassword = typeof body.password === 'string' && body.password.trim() ? body.password.trim() : undefined;
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    const pages = Array.isArray(body.pages) ? (body.pages as Flipbook['pages']) : [];

    let created: Flipbook;
    try {
      created = flipbookRepository.create({
        ...(body as Partial<Flipbook>),
        id,
        orgId: reqOrgId,
        accessMode: typeof body.accessMode === 'string' ? (body.accessMode as AccessMode) : undefined,
        allowedEmbedOrigins: sanitizeAllowedOrigins(body.allowedEmbedOrigins),
        slug: typeof body.slug === 'string' && body.slug ? body.slug : id,
        title: typeof body.title === 'string' && body.title.trim() ? body.title.trim() : 'Untitled Publication',
        pages,
        pageManifest: buildDefaultPageManifest(pages),
        settings: (body.settings as Flipbook['settings']) || ({} as Flipbook['settings']),
        status: (body.status as Flipbook['status']) || 'published',
        publishStatus: perms.visibility === 'private' ? 'draft' : perms.visibility === 'unlisted' ? 'unlisted' : 'published',
        createdAt: (body.createdAt as string) || now,
        updatedAt: now,
        views: typeof body.views === 'number' ? body.views : 0,
        sizeBytes: typeof body.sizeBytes === 'number' ? body.sizeBytes : 0,
        userId: auth.userId,
        visibility: perms.visibility,
        allowDownload: perms.allowDownload,
        allowPrint: perms.allowPrint,
        allowAiAssistant: perms.allowAiAssistant,
        hotspots: body.hotspots ? sanitizeHotspotsMap(body.hotspots as Flipbook['hotspots']) : {},
        password: undefined,
        passcodeHash: plainPassword ? hashPasscode(plainPassword) : undefined,
        passwordProtected: Boolean(plainPassword)
      });
    } catch (err) {
      if (quotaConsumed) {
        await userRepository.rollbackEbookGenerationQuota(auth.userId, reqOrgId).catch(() => {});
      }
      throw err;
    }

    const canShareDefault = evaluateAccess(auth.user, 'ebook:share', orgCtx).allowed;
    let defaultShareToken: string | undefined;
    if (canShareDefault) {
      const defaultLink = shareRepository.createShareLink({
        flipbookId: created.id,
        createdBy: auth.userId,
        label: 'Primary Share Link',
        requireLogin: perms.visibility === 'restricted',
        passcode: plainPassword,
        allowDownload: perms.allowDownload,
        allowPrint: perms.allowPrint,
        allowAiAssistant: perms.allowAiAssistant
      });
      defaultShareToken = defaultLink.token;
    }

    userRepository.appendAuditLog({
      orgId: created.orgId,
      actorId: auth.userId,
      actorRole: auth.user.role,
      action: 'flipbook.created',
      targetType: 'flipbook',
      targetId: created.id,
      metadata: { orgId: created.orgId, visibility: created.visibility }
    });

    const refreshedUser = userRepository.findById(auth.userId);
    return {
      ...sanitizeFlipbookStrict(created),
      ...(defaultShareToken ? { defaultShareToken } : {}),
      ebooksGeneratedCount: refreshedUser?.ebooksGeneratedCount ?? auth.user.ebooksGeneratedCount
    };
  },

  async update(auth: AuthContext, id: string, body: Record<string, unknown>) {
    if (!auth.authenticated || !auth.userId || !auth.user) throw new AuthError('Authentication required');
    const fb = flipbookRepository.findById(id);
    if (!fb) throw new NotFoundError('Flipbook not found');
    if (!(await canManageFlipbook(auth, fb))) {
      throw new ForbiddenError('Edit permission required for this ebook.', 'FORBIDDEN');
    }

    const nextOrgId = typeof body.orgId === 'string' && body.orgId.trim() ? body.orgId.trim() : fb.orgId;
    if (typeof body.orgId === 'string' && body.orgId.trim() && body.orgId.trim() !== fb.orgId) {
      const targetOrgCtx = await resolveOrgContextForBook(body.orgId.trim(), auth.userId);
      if (!targetOrgCtx || !evaluateAccess(auth.user, 'ebook:edit', targetOrgCtx).allowed) {
        throw new ForbiddenError('Forbidden: editor role or higher required in target organization.');
      }
    }

    const perms = extractBookWritePermissions(body, fb);
    const updates: Partial<Flipbook> = {
      ...(body as Partial<Flipbook>),
      title: typeof body.title === 'string' ? body.title.trim() : fb.title,
      userId: fb.userId || auth.userId,
      orgId: nextOrgId,
      accessMode: typeof body.accessMode === 'string' ? (body.accessMode as AccessMode) : fb.accessMode,
      allowedEmbedOrigins:
        body.allowedEmbedOrigins !== undefined
          ? sanitizeAllowedOrigins(body.allowedEmbedOrigins)
          : fb.allowedEmbedOrigins,
      visibility: perms.visibility,
      allowDownload: perms.allowDownload,
      allowPrint: perms.allowPrint,
      allowAiAssistant: perms.allowAiAssistant
    };
    if (body.hotspots && typeof body.hotspots === 'object') {
      updates.hotspots = sanitizeHotspotsMap(body.hotspots as Flipbook['hotspots']);
    }
    if (body.clearPasscode === true || (typeof body.password === 'string' && !body.password.trim())) {
      updates.passcodeHash = undefined;
      updates.password = undefined;
      updates.passwordProtected = false;
      if (fb.status === 'password' && body.status === undefined) {
        updates.status = perms.visibility === 'private' ? 'draft' : 'published';
      }
    } else if (typeof body.password === 'string' && body.password.trim()) {
      updates.passcodeHash = hashPasscode(body.password.trim());
      updates.password = undefined;
      updates.passwordProtected = true;
      if (body.status === undefined) updates.status = 'password';
    }

    const updated = flipbookRepository.update(fb.id, updates);
    if (!updated) throw new NotFoundError('Flipbook not found');

    if (fb.orgId && updated.visibility !== fb.visibility) {
      userRepository.appendAuditLog({
        orgId: fb.orgId,
        actorId: auth.userId,
        actorRole: auth.user.role,
        action: 'flipbook.visibility_changed',
        targetType: 'flipbook',
        targetId: fb.id,
        metadata: { orgId: fb.orgId, previousVisibility: fb.visibility, newVisibility: updated.visibility }
      });
    }

    const sanitized = sanitizeFlipbookStrict(updated);
    const activeLinks = shareRepository.listShareLinksForFlipbook(updated.id).filter((l) => !l.revokedAt);
    if (activeLinks[0]) sanitized.defaultShareToken = activeLinks[0].token;
    sanitized.activeShareLinksCount = activeLinks.length;
    return sanitized;
  },

  async remove(auth: AuthContext, id: string): Promise<void> {
    if (!auth.authenticated || !auth.user) throw new AuthError('Authentication required');
    const fb = flipbookRepository.findById(id);
    if (!fb) throw new NotFoundError('Flipbook not found');
    if (!(await canDeleteFlipbook(auth, fb))) {
      throw new ForbiddenError('Delete permission required for this ebook.', 'FORBIDDEN');
    }
    flipbookRepository.delete(fb.id);
    shareRepository.removeFlipbookRelations(fb.id);
    userRepository.appendAuditLog({
      orgId: fb.orgId,
      actorId: auth.userId,
      actorRole: auth.user.role,
      action: 'flipbook.deleted',
      targetType: 'flipbook',
      targetId: fb.id,
      metadata: { orgId: fb.orgId, title: fb.title }
    });
  },

  async duplicate(auth: AuthContext, id: string) {
    if (!auth.authenticated || !auth.userId || !auth.user) throw new AuthError('Authentication required');
    const fb = flipbookRepository.findById(id);
    if (!fb) throw new NotFoundError('Flipbook not found');

    if (!(await canManageFlipbook(auth, fb))) {
      throw new ForbiddenError('Editor role or higher required to duplicate flipbooks.', 'FORBIDDEN');
    }

    const orgCtx = await resolveOrgContextForBook(fb.orgId, auth.userId);
    const genDecision = evaluateAccess(auth.user, 'ebook:generate', orgCtx);
    if (!genDecision.allowed) {
      throw new ForbiddenError(genDecision.reason || 'Generation permission required.', genDecision.code || 'FORBIDDEN');
    }
    const quota = await userRepository.enforceAndRecordEbookGeneration(auth.userId, fb.orgId);
    if (!quota.allowed) {
      throw new ForbiddenError(quota.reason || 'Ebook generation quota exceeded.', quota.code || 'FREE_GENERATION_LIMIT_REACHED');
    }

    let copy: Flipbook | null = null;
    try {
      copy = flipbookRepository.duplicate(fb.id, auth.userId, fb.orgId || null);
      if (!copy) throw new NotFoundError('Failed to duplicate');
    } catch (err) {
      await userRepository.rollbackEbookGenerationQuota(auth.userId, fb.orgId).catch(() => {});
      throw err;
    }

    userRepository.appendAuditLog({
      orgId: fb.orgId,
      actorId: auth.userId,
      actorRole: auth.user.role,
      action: 'flipbook.duplicated',
      targetType: 'flipbook',
      targetId: copy.id,
      metadata: { sourceFlipbookId: fb.id, orgId: fb.orgId }
    });

    return sanitizeFlipbookStrict(signFlipbookAssets(copy));
  },

  async syncR2(auth: AuthContext, id: string) {
    if (!auth.authenticated) throw new AuthError('Authentication required');
    const flipbook = flipbookRepository.findById(id);
    if (!flipbook) throw new NotFoundError('Flipbook not found');
    if (!(await canManageFlipbook(auth, flipbook))) throw new ForbiddenError('Forbidden');

    let convertedCount = 0;
    const updatedPages = [];
    for (const page of flipbook.pages) {
      if (page.imageUrl && page.imageUrl.startsWith('data:')) {
        const uploadRes = await uploadBase64Image(page.imageUrl, `page-${page.pageNumber}.jpg`, `flipbooks/${flipbook.id}`);
        updatedPages.push({ ...page, imageUrl: uploadRes.url });
        convertedCount++;
      } else {
        updatedPages.push(page);
      }
    }

    const updatedThumbnail = updatedPages[0]?.imageUrl || flipbook.thumbnailUrl;
    const updated = flipbookRepository.update(id, {
      pages: updatedPages,
      thumbnailUrl: updatedThumbnail
    });
    return {
      success: true,
      message: `Synced ${convertedCount} pages to Cloudflare R2`,
      convertedCount,
      flipbook: updated
    };
  },

  async getReaderState(auth: AuthContext, cookieHeader: string | undefined, id: string) {
    if (!auth.authenticated || !auth.userId) throw new AuthError('Authentication required');
    const fb = flipbookRepository.findById(id);
    if (!fb) throw new NotFoundError('Flipbook not found');
    if (!(await hasUnlockedBookReadAccess(cookieHeader, fb, auth))) {
      throw new ForbiddenError('Access denied');
    }
    return userRepository.getReaderState(auth.userId, fb.id);
  },

  async saveReaderState(
    auth: AuthContext,
    cookieHeader: string | undefined,
    id: string,
    bookmarks: number[],
    lastPage: number
  ) {
    if (!auth.authenticated || !auth.userId) throw new AuthError('Authentication required');
    const fb = flipbookRepository.findById(id);
    if (!fb) throw new NotFoundError('Flipbook not found');
    if (!(await hasUnlockedBookReadAccess(cookieHeader, fb, auth))) {
      throw new ForbiddenError('Access denied');
    }
    return userRepository.saveReaderState(auth.userId, fb.id, bookmarks, lastPage);
  },

  async getAnalytics(auth: AuthContext, id: string) {
    if (!auth.authenticated) throw new AuthError('Authentication required.');
    const fb = flipbookRepository.findById(id);
    if (!fb) throw new NotFoundError('Flipbook not found');
    if (!(await canViewFlipbook(auth, fb))) throw new ForbiddenError('Forbidden');

    const events = flipbookRepository.listAnalyticsByFlipbook(id);
    const dailyViews: Record<string, number> = {};
    for (let i = 13; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86400000).toISOString().split('T')[0];
      dailyViews[d] = 0;
    }

    let totalDuration = 0;
    let durationCount = 0;
    const devices = { desktop: 0, mobile: 0, tablet: 0 };
    const pageViews: Record<number, number> = {};

    for (const e of events) {
      const day = typeof e.timestamp === 'string' ? e.timestamp.split('T')[0] : '';
      if (day && e.event === 'view' && dailyViews[day] !== undefined) dailyViews[day] += 1;
      if (typeof e.durationSeconds === 'number' && e.durationSeconds > 0) {
        totalDuration += e.durationSeconds;
        durationCount++;
      }
      if (e.device && devices[e.device] !== undefined) devices[e.device] += 1;
      if (e.pageNumber !== undefined) pageViews[e.pageNumber] = (pageViews[e.pageNumber] || 0) + 1;
    }

    const viewEventsCount = events.filter((e) => e.event === 'view').length;
    const totalViews = Math.max(fb.views || 0, viewEventsCount);
    const totalDeviceCount = devices.desktop + devices.mobile + devices.tablet;
    const pct = (count: number) => (totalDeviceCount > 0 ? Math.round((count / totalDeviceCount) * 100) : 0);
    const lastPageNumber = fb.pages?.length || 0;
    const completedReads = lastPageNumber > 0 ? pageViews[lastPageNumber] || 0 : 0;
    const completionRate =
      totalViews > 0 && lastPageNumber > 0
        ? Math.min(100, Number(((completedReads / totalViews) * 100).toFixed(1)))
        : 0;

    return {
      flipbookId: id,
      title: fb.title || 'Flipbook',
      totalViews,
      uniqueVisitors: viewEventsCount > 0 ? viewEventsCount : totalViews,
      avgDurationSeconds: durationCount > 0 ? Math.round(totalDuration / durationCount) : 0,
      completionRate,
      dailyViews: Object.entries(dailyViews).map(([date, count]) => ({ date, count })),
      devices: [
        { name: 'Desktop', count: devices.desktop, percentage: pct(devices.desktop) },
        { name: 'Mobile', count: devices.mobile, percentage: pct(devices.mobile) },
        { name: 'Tablet', count: devices.tablet, percentage: pct(devices.tablet) }
      ],
      pageDropoff: (fb.pages || []).map((p) => ({
        pageNumber: p.pageNumber,
        views: pageViews[p.pageNumber] || 0
      }))
    };
  },

  recordPublicAnalytics(id: string, body: Record<string, unknown>) {
    const fb = flipbookRepository.findById(id);
    if (!fb || fb.visibility === 'private' || fb.status === 'draft') {
      return { accepted: true, dropped: true as const };
    }
    const logged = flipbookRepository.recordAnalytics({
      flipbookId: id,
      event: (body.event as 'view' | 'page_turn' | 'hotspot_click' | 'download') || 'view',
      pageNumber: body.pageNumber !== undefined ? Number(body.pageNumber) : undefined,
      hotspotId: typeof body.hotspotId === 'string' ? body.hotspotId : undefined,
      durationSeconds: body.durationSeconds !== undefined ? Number(body.durationSeconds) : undefined,
      device: (body.device as 'desktop' | 'mobile' | 'tablet') || 'desktop',
      referrer: typeof body.referrer === 'string' ? body.referrer : undefined,
      timestamp: new Date().toISOString()
    });
    return { accepted: false, event: logged };
  },

  ingestBufferedAnalytics(payload: {
    orgId?: string;
    flipbookId: string;
    event?: 'view' | 'page_turn' | 'hotspot_click' | 'download';
    pageNumber?: number;
    hotspotId?: string;
    durationSeconds?: number;
    device?: 'desktop' | 'mobile' | 'tablet';
    referrer?: string;
  }) {
    const targetFb = flipbookRepository.findById(payload.flipbookId);
    if (targetFb && targetFb.visibility !== 'private' && targetFb.status !== 'draft') {
      enqueueAnalyticsEvent({
        orgId: payload.orgId,
        flipbookId: payload.flipbookId,
        event: payload.event || 'view',
        pageNumber: payload.pageNumber,
        hotspotId: payload.hotspotId,
        durationSeconds: payload.durationSeconds,
        device: payload.device || 'desktop',
        referrer: payload.referrer
      });
    }
  },

  recordPublicLead(id: string, input: { email: string; name: string; pageNumber: number }) {
    const fb = flipbookRepository.findById(id);
    if (!fb || fb.visibility === 'private' || fb.status === 'draft') {
      return { dropped: true as const };
    }
    const lead = flipbookRepository.recordLead({
      flipbookId: id,
      email: input.email,
      name: input.name,
      pageNumber: input.pageNumber
    });
    return { dropped: false as const, lead };
  },

  async listLeads(auth: AuthContext, id: string, format?: string) {
    if (!auth.authenticated) throw new AuthError('Authentication required.');
    const fb = flipbookRepository.findById(id);
    if (!fb) throw new NotFoundError('Flipbook not found');
    if (!(await canManageFlipbook(auth, fb))) throw new ForbiddenError('Forbidden');
    const leads = flipbookRepository.listLeadsByFlipbook(id);
    if (format === 'csv') {
      const headers = ['id', 'email', 'name', 'pageNumber', 'shareToken', 'customFields', 'submittedAt'];
      const lines = [headers.join(',')];
      for (const lead of leads) {
        lines.push(
          [
            escapeCsvCell(lead.id),
            escapeCsvCell(lead.email),
            escapeCsvCell(lead.name || ''),
            escapeCsvCell(lead.pageNumber),
            escapeCsvCell(lead.shareToken || ''),
            escapeCsvCell(JSON.stringify(lead.customFields || {})),
            escapeCsvCell(lead.submittedAt)
          ].join(',')
        );
      }
      return { csv: lines.join('\n') };
    }
    return leads;
  },

  async flushAnalytics(auth: AuthContext) {
    if (!auth.authenticated || !auth.user) throw new AuthError('Authentication required.');
    if (auth.user.plan !== 'enterprise' || auth.user.role !== 'admin') {
      throw new ForbiddenError('Forbidden: Enterprise admin privileges required.');
    }
    return flushAnalyticsBuffer();
  },

  listForApiKey(orgId: string | undefined, userId: string) {
    const all = flipbookRepository.listFlipbooks();
    const filtered = orgId ? all.filter((b) => b.orgId === orgId) : all.filter((b) => b.userId === userId);
    return filtered.map((b) => ({
      id: b.id,
      title: b.title,
      slug: b.slug,
      pageCount: b.pages.length,
      manifestUrl: b.manifestUrl
    }));
  }
};
