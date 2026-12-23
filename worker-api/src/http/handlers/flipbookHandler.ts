import type { Context } from 'hono';
import { z } from 'zod';
import { ErrorCodes } from '../../apperr/codes';
import { AppError, badRequest, forbidden, internalError, notFound, serviceUnavailable, validationError } from '../../apperr/error';
import { validateAndNormalizeEditorConfig, type EditorConfig } from '../../domain/editorConfig';
import type { Flipbook } from '../../domain/flipbook';
import { validateVaultSpec, verifyMagicBytes } from '../../media/vault';
import { readEdgeCacheJson, writeEdgeCacheJson } from '../../platform/cache/edgeCache';
import { requireAuthIdentity } from '../../platform/clerk/verifier';
import { withWorkspaceTx, type PgExecutor } from '../../platform/postgres/tx';
import { buildTenantObjectKey, sanitizeKey } from '../../platform/r2/keys';
import { CategoryRepo } from '../../repository/categoryRepo';
import { FlipbookRepo, sanitizePublicFlipbook } from '../../repository/flipbookRepo';
import {
  detectUploadMime,
  formatLeadsCsv,
  formatTitleFromFilename,
  getExtension,
  hasPdfMagicBytes,
  invalidateFlipbookCaches,
  isMatchingEtag,
  MAX_PDF_UPLOAD_BYTES,
  parseExpectedVersion,
  PENDING_UPLOAD_TTL_SECONDS,
  purgeFlipbookR2Prefixes,
  resolveFlipbookAssetUrls,
  resolveFlipbookListAssetUrls,
  validateHttpOrRelativeUrl,
  validateThumbnailUrl,
  verifyAssetSignature,
  verifyStyleAssetRefs
} from '../../service/flipbookAssets';
import { authorizeScope, deleteKvKey, readKvJson, writeKvJson } from '../../service/scopeAuth';
import { isUUID, newUUIDv4, randomHex, verifyPasscode, hashPasscode } from '../../util/crypto';
import { scheduleBackground, type AppEnv } from '../context';
import { decodeJson } from '../httpx/decode';
import { writeJson, writeNoContent } from '../httpx/respond';

const flipbookRepo = new FlipbookRepo();
const categoryRepo = new CategoryRepo();

const ALLOWED_UPLOAD_EXTENSIONS = new Set([
  '.pdf',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.mp3',
  '.mp4',
  '.wav'
]);

const bulkDeleteSchema = z.object({
  ids: z.array(z.string()).optional(),
  ebookIds: z.array(z.string()).optional()
});

const publishSettingsSchema = z.object({
  title: z.string().optional(),
  subtitle: z.string().optional(),
  description: z.string().optional(),
  visibility: z.string().optional(),
  publishStatus: z.string().optional(),
  allowDownload: z.boolean().optional(),
  allowPrint: z.boolean().optional(),
  allowAiAssistant: z.boolean().optional(),
  allowedEmbedOrigins: z.array(z.string()).optional()
});

const presignLegacySchema = z.object({
  filename: z.string().optional().default(''),
  contentType: z.string().optional().default('application/pdf'),
  orgId: z.string().optional().default(''),
  flipbookId: z.string().optional().default('')
});

const ebookPresignSchema = z.object({
  filename: z.string().optional().default(''),
  contentType: z.string().optional().default(''),
  sizeBytes: z.number().finite().optional().default(0),
  orgId: z.string().optional().default('')
});

const ebookCompleteSchema = z.object({
  ebookId: z.string().optional().default(''),
  objectKey: z.string().optional().default(''),
  filename: z.string().optional().default(''),
  sizeBytes: z.number().finite().optional().default(0),
  orgId: z.string().optional().default(''),
  collectionId: z.string().nullable().optional()
});

const organizeSchema = z.object({
  title: z.string().optional(),
  description: z.string().optional(),
  collectionId: z.string().nullable().optional(),
  clearCollection: z.boolean().optional().default(false),
  categoryIds: z.array(z.string()).optional(),
  coverKey: z.string().optional(),
  status: z.string().optional()
});

interface UploadedFile {
  name: string;
  size: number;
  type: string;
  stream(): ReadableStream;
  slice(start?: number, end?: number): { arrayBuffer(): Promise<ArrayBuffer> };
}

function isUploadedFile(entry: unknown): entry is UploadedFile {
  return (
    typeof entry === 'object' &&
    entry !== null &&
    'arrayBuffer' in entry &&
    'slice' in entry &&
    'name' in entry &&
    'size' in entry
  );
}

async function isWorkspaceMemberDb(
  db: PgExecutor,
  workspaceId: string,
  userId: string
): Promise<boolean> {
  if (!isUUID(workspaceId) || !userId) return false;
  try {
    const rows = (await db`
      SELECT 1 AS ok
      FROM public.workspace_members
      WHERE workspace_id = ${workspaceId}::uuid AND user_id = ${userId} AND status = 'active'
      LIMIT 1
    `) as unknown as Array<{ ok: number }>;
    return Boolean(rows[0]);
  } catch {
    return false;
  }
}

async function canAccessAssetKeyDb(
  db: PgExecutor,
  userId: string,
  key: string
): Promise<boolean> {
  if (key.startsWith(`${userId}/`) || key.startsWith(`tenants/${userId}/`)) return true;
  const slash = key.indexOf('/');
  const firstSeg = slash >= 0 ? key.slice(0, slash) : key;
  const rest = slash >= 0 ? key.slice(slash + 1) : '';
  if (firstSeg === 'flipbooks') {
    const nextSlash = rest.indexOf('/');
    const bookId = nextSlash >= 0 ? rest.slice(0, nextSlash) : rest;
    if (bookId) {
      try {
        const fb = await flipbookRepo.getByIdOrSlug(db, bookId);
        if (fb.userId === userId) return true;
        if (fb.orgId) return isWorkspaceMemberDb(db, fb.orgId, userId);
      } catch {
        return false;
      }
    }
    return false;
  }
  if (firstSeg) return isWorkspaceMemberDb(db, firstSeg, userId);
  return false;
}

export async function handleListFlipbooks(c: Context<AppEnv>): Promise<Response> {
  const identity = c.get('identity');
  const userId = identity?.clerkUserId ?? '';
  const mine = c.req.query('mine') === 'true';
  if (mine && !userId) {
    return writeJson(c, 200, []);
  }
  const page = Number.parseInt(c.req.query('page') ?? '0', 10) || 0;
  const limit = Number.parseInt(c.req.query('limit') ?? '0', 10) || 0;
  const status = (c.req.query('status') || c.req.query('filter') || '').trim();
  const search = (c.req.query('search') || c.req.query('q') || '').trim();
  const collectionId = (c.req.query('collectionId') || '').trim();
  const categoryId = (c.req.query('categoryId') || '').trim();
  const paginated = c.req.query('paginated') === 'true';
  const isGuest = !userId;

  let cacheKey = '';
  if (isGuest) {
    cacheKey = `${status}:${search}:${collectionId}:${categoryId}:${page}:${limit}`;
    const cached = await readEdgeCacheJson<{ items: Flipbook[]; total: number }>('fb_list', cacheKey);
    if (cached) {
      c.header('Cache-Control', 'public, max-age=30, stale-while-revalidate=60');
      c.header('X-Total-Count', String(cached.total));
      if (paginated) {
        return writeJson(c, 200, {
          items: cached.items,
          total: cached.total,
          page: Math.max(1, page),
          limit: limit > 0 ? limit : cached.items.length
        });
      }
      return writeJson(c, 200, cached.items);
    }
  }

  const r2 = c.get('r2');
  const sql = c.get('getSql')();
  const loadList = async (db: PgExecutor) => {
    const res = await flipbookRepo.list(db, {
      userId,
      mine,
      search,
      status,
      collectionId,
      categoryId,
      page,
      limit
    });
    await resolveFlipbookListAssetUrls(
      db,
      r2,
      res.items,
      (item) => item.visibility === 'public' || item.publishStatus === 'published'
    );
    return res;
  };
  const result = isGuest
    ? await loadList(sql)
    : await withWorkspaceTx(sql, { userId }, loadList);

  if (isGuest) {
    if (cacheKey) {
      scheduleBackground(c, writeEdgeCacheJson('fb_list', cacheKey, result, 30, 60));
    }
    c.header('Cache-Control', 'public, max-age=30, stale-while-revalidate=60');
  }
  c.header('X-Total-Count', String(result.total));
  if (paginated) {
    return writeJson(c, 200, {
      items: result.items,
      total: result.total,
      page: Math.max(1, page),
      limit: limit > 0 ? limit : result.items.length
    });
  }
  return writeJson(c, 200, result.items);
}

export async function handleGetFlipbook(c: Context<AppEnv>): Promise<Response> {
  const idOrSlug = (c.req.param('id') ?? '').trim();
  const identity = c.get('identity');
  const userId = identity?.clerkUserId ?? '';
  const r2 = c.get('r2');
  const kv = c.env.CACHE_KV;
  const passcode = c.req.header('x-flipbook-passcode') ?? '';
  const ifNoneMatch = c.req.header('if-none-match');

  if (!userId && !passcode) {
    const cached = await readEdgeCacheJson<Flipbook>('fb_pub', idOrSlug);
    if (cached && cached.visibility === 'public') {
      const etag = `"v${Math.max(1, cached.version)}"`;
      c.header('ETag', etag);
      c.header('Cache-Control', 'public, max-age=30, stale-while-revalidate=60');
      if (isMatchingEtag(ifNoneMatch, etag)) {
        return new Response(null, { status: 304, headers: { ETag: etag } });
      }
      return writeJson(c, 200, cached);
    }
  }

  const sql = c.get('getSql')();
  const loadFlipbook = async (db: PgExecutor) => {
    const loaded = await flipbookRepo.getByIdOrSlugWithSecret(db, idOrSlug);
    const book = loaded.flipbook;
    if (book.visibility !== 'public' && book.userId !== userId) {
      throw notFound('Flipbook not found.');
    }
    if (book.userId !== userId) {
      const pub = sanitizePublicFlipbook(book);
      if (pub.passwordProtected) {
        const unlocked =
          loaded.passwordHash && passcode
            ? await verifyPasscode(passcode, loaded.passwordHash)
            : false;
        if (!unlocked) {
          pub.pages = [];
          pub.pageManifest = [];
          pub.storagePath = null;
          pub.manifestUrl = null;
          pub.hotspots = undefined;
          return pub;
        }
      }
      await resolveFlipbookAssetUrls(db, r2, pub, true);
      return pub;
    }
    await resolveFlipbookAssetUrls(db, r2, book, false);
    return book;
  };
  const fb = userId
    ? await withWorkspaceTx(sql, { userId }, loadFlipbook)
    : await loadFlipbook(sql);

  const etag = `"v${Math.max(1, fb.version)}"`;
  c.header('ETag', etag);
  if (!userId && fb.visibility === 'public' && !fb.passwordProtected) {
    scheduleBackground(c, writeEdgeCacheJson('fb_pub', idOrSlug, fb, 30, 60));
    if (fb.id !== idOrSlug) {
      scheduleBackground(c, writeEdgeCacheJson('fb_pub', fb.id, fb, 30, 60));
    }
    c.header('Cache-Control', 'public, max-age=30, stale-while-revalidate=60');
  }
  if (isMatchingEtag(ifNoneMatch, etag)) {
    return new Response(null, { status: 304, headers: { ETag: etag } });
  }
  return writeJson(c, 200, fb);
}

export async function handleCreateFlipbook(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const raw = (await decodeJson(c.req.raw, 4 * 1024 * 1024, false)) as Record<string, unknown>;
  const title = typeof raw.title === 'string' ? raw.title.trim() : '';
  if (!title) {
    throw validationError('Title is required.', [
      { field: 'title', code: 'REQUIRED', message: 'required' }
    ]);
  }
  const storagePath = typeof raw.storagePath === 'string' ? raw.storagePath.trim() : '';
  const thumbnailUrl = typeof raw.thumbnailUrl === 'string' ? raw.thumbnailUrl.trim() : '';
  const manifestUrl = typeof raw.manifestUrl === 'string' ? raw.manifestUrl.trim() : '';

  if (thumbnailUrl && !validateThumbnailUrl(thumbnailUrl)) {
    throw validationError('Invalid URL field.', [
      { field: 'thumbnailUrl', code: 'INVALID_URL', message: 'invalid thumbnail URL' }
    ]);
  }
  if (manifestUrl && !validateHttpOrRelativeUrl(manifestUrl)) {
    throw validationError('Invalid URL field.', [
      { field: 'manifestUrl', code: 'INVALID_URL', message: 'invalid manifest URL' }
    ]);
  }

  const wsId =
    (typeof raw.workspaceId === 'string' ? raw.workspaceId.trim() : '') ||
    (c.req.header('x-org-id') ?? '').trim();
  const orgId = typeof raw.orgId === 'string' && raw.orgId.trim() ? raw.orgId.trim() : wsId && isUUID(wsId) ? wsId : null;
  const styleConfig =
    raw.styleConfig && typeof raw.styleConfig === 'object' && !Array.isArray(raw.styleConfig)
      ? (raw.styleConfig as Record<string, unknown>)
      : {};

  const created = await withWorkspaceTx(
    c.get('getSql')(),
    { userId: identity.clerkUserId, workspaceId: wsId || undefined },
    async (tx) => {
      if (storagePath && !validateHttpOrRelativeUrl(storagePath)) {
        const cleanKey = sanitizeKey(storagePath);
        if (storagePath.includes(':')) {
          throw validationError('Invalid URL field.', [
            { field: 'storagePath', code: 'INVALID_URL', message: 'invalid storage path' }
          ]);
        }
        const ok = await canAccessAssetKeyDb(tx, identity.clerkUserId, cleanKey);
        if (!ok) {
          throw forbidden(ErrorCodes.Forbidden, 'Storage key does not belong to your workspace.');
        }
      }
      await authorizeScope(tx, identity.clerkUserId, wsId, true);
      await verifyStyleAssetRefs(tx, identity, wsId, styleConfig);
      await flipbookRepo.enforceFreeQuota(tx, identity.clerkUserId, wsId);

      const bookId = newUUIDv4();
      const input: Flipbook = {
        id: bookId,
        userId: identity.clerkUserId,
        createdBy: identity.clerkUserId,
        workspaceId: wsId,
        orgId,
        collectionId: typeof raw.collectionId === 'string' ? raw.collectionId : null,
        title,
        subtitle: typeof raw.subtitle === 'string' ? raw.subtitle : '',
        slug: typeof raw.slug === 'string' ? raw.slug.trim() : '',
        description: typeof raw.description === 'string' ? raw.description : '',
        storagePath: storagePath || null,
        thumbnailUrl: thumbnailUrl || null,
        manifestUrl: manifestUrl || null,
        r2Prefix: typeof raw.r2Prefix === 'string' ? raw.r2Prefix : `flipbooks/${bookId}/`,
        visibility: typeof raw.visibility === 'string' ? raw.visibility : 'private',
        publishStatus: typeof raw.publishStatus === 'string' ? raw.publishStatus : '',
        accessMode: typeof raw.accessMode === 'string' ? raw.accessMode : 'public_link',
        allowedEmbedOrigins: Array.isArray(raw.allowedEmbedOrigins)
          ? raw.allowedEmbedOrigins.filter((v): v is string => typeof v === 'string')
          : [],
        status: typeof raw.status === 'string' ? raw.status : undefined,
        pages: Array.isArray(raw.pages) ? raw.pages : [],
        pageManifest: Array.isArray(raw.pageManifest) ? raw.pageManifest : [],
        settings:
          raw.settings && typeof raw.settings === 'object' && !Array.isArray(raw.settings)
            ? (raw.settings as Record<string, unknown>)
            : {},
        styleConfig,
        leadFormConfig:
          raw.leadFormConfig && typeof raw.leadFormConfig === 'object' && !Array.isArray(raw.leadFormConfig)
            ? (raw.leadFormConfig as Record<string, unknown>)
            : {},
        readerInputConfig:
          raw.readerInputConfig && typeof raw.readerInputConfig === 'object' && !Array.isArray(raw.readerInputConfig)
            ? (raw.readerInputConfig as Record<string, unknown>)
            : {},
        passwordProtected: false,
        allowDownload: Boolean(raw.allowDownload),
        allowPrint: Boolean(raw.allowPrint),
        allowAiAssistant: raw.allowAiAssistant !== undefined ? Boolean(raw.allowAiAssistant) : true,
        sizeBytes: typeof raw.sizeBytes === 'number' ? Math.max(0, Math.floor(raw.sizeBytes)) : 0,
        views: 0,
        viewsCount: 0,
        version: 1,
        createdAt: '',
        updatedAt: ''
      };
      return flipbookRepo.create(tx, input, '');
    }
  );

  scheduleBackground(c, invalidateFlipbookCaches(c.env.CACHE_KV, created.id, created.slug));
  c.header('ETag', `"v${Math.max(1, created.version)}"`);
  return writeJson(c, 201, created);
}

export async function handleUpdateFlipbook(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const idOrSlug = (c.req.param('id') ?? '').trim();
  const patch = (await decodeJson(c.req.raw, 16 * 1024 * 1024, false)) as Record<string, unknown>;
  const expectedVer = parseExpectedVersion(c.req.header('if-match'), patch.version);
  const orgHdr = (c.req.header('x-org-id') ?? '').trim();

  const updated = await withWorkspaceTx(c.get('getSql')(), { userId: identity.clerkUserId }, async (tx) => {
    await authorizeScope(tx, identity.clerkUserId, '', true);
    if (patch.styleConfig && typeof patch.styleConfig === 'object' && !Array.isArray(patch.styleConfig)) {
      await verifyStyleAssetRefs(tx, identity, orgHdr, patch.styleConfig as Record<string, unknown>);
    }
    return flipbookRepo.updateVersioned(tx, idOrSlug, identity.clerkUserId, expectedVer, (fb) => {
      if (typeof patch.title === 'string' && patch.title.trim()) fb.title = patch.title.trim();
      if (typeof patch.subtitle === 'string') fb.subtitle = patch.subtitle;
      if (typeof patch.description === 'string') fb.description = patch.description;
      if ('collectionId' in patch) {
        if (patch.collectionId === null || patch.collectionId === '') {
          fb.collectionId = null;
        } else if (typeof patch.collectionId === 'string' && isUUID(patch.collectionId)) {
          fb.collectionId = patch.collectionId;
        }
      }
      if (typeof patch.thumbnailUrl === 'string' && patch.thumbnailUrl.trim()) {
        const cleanThumb = patch.thumbnailUrl.trim();
        if (validateThumbnailUrl(cleanThumb)) fb.thumbnailUrl = cleanThumb;
      }
      if (typeof patch.visibility === 'string' && patch.visibility) fb.visibility = patch.visibility;
      if (typeof patch.publishStatus === 'string' && patch.publishStatus) fb.publishStatus = patch.publishStatus;
      if (typeof patch.allowDownload === 'boolean') fb.allowDownload = patch.allowDownload;
      if (typeof patch.allowPrint === 'boolean') fb.allowPrint = patch.allowPrint;
      if (typeof patch.allowAiAssistant === 'boolean') fb.allowAiAssistant = patch.allowAiAssistant;
      if (Array.isArray(patch.pages)) fb.pages = patch.pages;
      if (Array.isArray(patch.pageManifest)) fb.pageManifest = patch.pageManifest;
      if (patch.settings && typeof patch.settings === 'object' && !Array.isArray(patch.settings)) {
        fb.settings = patch.settings as Record<string, unknown>;
      }
      if (patch.styleConfig && typeof patch.styleConfig === 'object' && !Array.isArray(patch.styleConfig)) {
        fb.styleConfig = patch.styleConfig as Record<string, unknown>;
      }
      if (patch.leadFormConfig && typeof patch.leadFormConfig === 'object' && !Array.isArray(patch.leadFormConfig)) {
        fb.leadFormConfig = patch.leadFormConfig as Record<string, unknown>;
      }
      if (
        patch.readerInputConfig &&
        typeof patch.readerInputConfig === 'object' &&
        !Array.isArray(patch.readerInputConfig)
      ) {
        fb.readerInputConfig = patch.readerInputConfig as Record<string, unknown>;
      }
    });
  });

  scheduleBackground(c, invalidateFlipbookCaches(c.env.CACHE_KV, updated.id, updated.slug));
  c.header('ETag', `"v${Math.max(1, updated.version)}"`);
  return writeJson(c, 200, updated);
}

export async function handleDeleteFlipbook(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const idOrSlug = (c.req.param('id') ?? '').trim();

  const deleted = await withWorkspaceTx(c.get('getSql')(), { userId: identity.clerkUserId }, async (tx) => {
    await authorizeScope(tx, identity.clerkUserId, '', true);
    return flipbookRepo.softDelete(tx, idOrSlug, identity.clerkUserId);
  });

  scheduleBackground(c, invalidateFlipbookCaches(c.env.CACHE_KV, deleted.id, idOrSlug));
  scheduleBackground(
    c,
    purgeFlipbookR2Prefixes(c.get('r2'), deleted.id, deleted.r2Prefix, deleted.orgId)
  );
  return writeNoContent(c);
}

export async function handleBulkDeleteFlipbooks(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const raw = await decodeJson(c.req.raw, c.get('config').maxBodyBytes, false);
  const parsed = bulkDeleteSchema.safeParse(raw);
  const ids = parsed.success ? parsed.data.ids ?? parsed.data.ebookIds ?? [] : [];
  if (ids.length === 0) {
    throw badRequest('ids array is required.');
  }

  const deleted = await withWorkspaceTx(c.get('getSql')(), { userId: identity.clerkUserId }, async (tx) => {
    await authorizeScope(tx, identity.clerkUserId, '', true);
    return flipbookRepo.bulkSoftDelete(tx, ids, identity.clerkUserId);
  });

  const r2 = c.get('r2');
  scheduleBackground(c, invalidateFlipbookCaches(c.env.CACHE_KV));
  for (const ref of deleted) {
    scheduleBackground(c, invalidateFlipbookCaches(c.env.CACHE_KV, ref.id));
    scheduleBackground(c, purgeFlipbookR2Prefixes(r2, ref.id, ref.r2Prefix, ref.orgId));
  }
  return writeJson(c, 200, {
    deletedCount: deleted.length,
    deletedIds: deleted.map((d) => d.id)
  });
}

export async function handleDuplicateFlipbook(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const idOrSlug = (c.req.param('id') ?? '').trim();

  const copy = await withWorkspaceTx(c.get('getSql')(), { userId: identity.clerkUserId }, async (tx) => {
    await authorizeScope(tx, identity.clerkUserId, '', true);
    return flipbookRepo.duplicate(tx, idOrSlug, identity.clerkUserId);
  });

  scheduleBackground(c, invalidateFlipbookCaches(c.env.CACHE_KV, copy.id, copy.slug));
  c.header('ETag', `"v${Math.max(1, copy.version)}"`);
  return writeJson(c, 201, copy);
}

export async function handleGetEditor(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const idOrSlug = (c.req.param('id') ?? '').trim();
  const r2 = c.get('r2');

  const payload = await withWorkspaceTx(c.get('getSql')(), { userId: identity.clerkUserId }, async (tx) => {
    await authorizeScope(tx, identity.clerkUserId, '', true);
    const fb = await flipbookRepo.getByIdOrSlug(tx, idOrSlug);
    if (fb.userId !== identity.clerkUserId) throw notFound('Flipbook not found.');
    await resolveFlipbookAssetUrls(tx, r2, fb, false);
    const interactions = await flipbookRepo.listInteractions(tx, fb.id);
    return {
      flipbook: fb,
      ebook: fb,
      styleConfig: fb.styleConfig ?? {},
      pageManifest: fb.pageManifest ?? [],
      leadFormConfig: fb.leadFormConfig ?? {},
      readerInputConfig: fb.readerInputConfig ?? {},
      passwordProtected: fb.passwordProtected,
      interactions
    };
  });

  return writeJson(c, 200, payload);
}

export async function handlePatchStyle(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const idOrSlug = (c.req.param('id') ?? '').trim();
  const style = (await decodeJson(c.req.raw, c.get('config').maxBodyBytes, false)) as Record<string, unknown>;
  const r2 = c.get('r2');

  const updated = await withWorkspaceTx(c.get('getSql')(), { userId: identity.clerkUserId }, async (tx) => {
    await authorizeScope(tx, identity.clerkUserId, '', true);
    await verifyStyleAssetRefs(tx, identity, (c.req.header('x-org-id') ?? '').trim(), style);
    const book = await flipbookRepo.updateVersioned(tx, idOrSlug, identity.clerkUserId, 0, (fb) => {
      fb.styleConfig = style;
    });
    await resolveFlipbookAssetUrls(tx, r2, book, false);
    return book;
  });

  scheduleBackground(c, invalidateFlipbookCaches(c.env.CACHE_KV, updated.id, updated.slug));
  return writeJson(c, 200, {
    styleConfig: updated.styleConfig ?? {},
    editorConfig: updated.styleConfig ?? {},
    flipbook: updated,
    ebook: updated
  });
}

export async function handlePatchEditorConfig(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const idOrSlug = (c.req.param('id') ?? '').trim();
  const raw = (await decodeJson(c.req.raw, c.get('config').maxBodyBytes, true)) as EditorConfig;
  const r2 = c.get('r2');

  const updated = await withWorkspaceTx(c.get('getSql')(), { userId: identity.clerkUserId }, async (tx) => {
    await authorizeScope(tx, identity.clerkUserId, '', true);
    const existing = await flipbookRepo.getByIdOrSlug(tx, idOrSlug);
    if (existing.userId !== identity.clerkUserId) throw notFound('Flipbook not found.');
    const normalized = validateAndNormalizeEditorConfig(
      {
        version: raw.version ?? 2,
        titleCard: raw.titleCard ?? {
          showFloatingTitleCard: true,
          title: '',
          subtitle: '',
          alignment: 'left',
          cardBackdrop: true
        },
        pageEffect: raw.pageEffect ?? {
          mode: 'magazine',
          flipSpeedMs: 620,
          pageTurnSound: true,
          hardcoverSpine: true,
          readingDirection: 'ltr',
          paperHardness: 'medium',
          paperFinish: 'satin'
        },
        background: raw.background ?? {
          type: 'solid',
          color: '#EDF1F5',
          blurPx: 0,
          overlayOpacity: 0
        },
        logo: raw.logo ?? {
          enabled: false,
          position: 'top-left',
          size: 'md'
        },
        controls: raw.controls ?? {
          showZoom: true,
          showThumbnails: true,
          showFullscreen: true,
          showToc: true,
          showPageNumbers: true,
          showDownload: true,
          showPrint: true,
          showShare: true,
          showAudioToggle: false,
          autoHideToolbar: false
        },
        toc: Array.isArray(raw.toc) ? raw.toc : [],
        backgroundAudio: raw.backgroundAudio ?? {
          enabled: false,
          volume: 0.4,
          loop: true,
          autoplayOnInteraction: true
        }
      },
      existing.pages.length
    );
    const cfgMap = normalized as unknown as Record<string, unknown>;
    await verifyStyleAssetRefs(tx, identity, (c.req.header('x-org-id') ?? '').trim(), cfgMap);
    const book = await flipbookRepo.updateVersioned(tx, existing.id, identity.clerkUserId, 0, (fb) => {
      fb.styleConfig = cfgMap;
      if (normalized.titleCard.title) fb.title = normalized.titleCard.title;
      fb.subtitle = normalized.titleCard.subtitle;
    });
    await resolveFlipbookAssetUrls(tx, r2, book, false);
    return book;
  });

  scheduleBackground(c, invalidateFlipbookCaches(c.env.CACHE_KV, updated.id, updated.slug));
  return writeJson(c, 200, {
    editorConfig: updated.styleConfig ?? {},
    styleConfig: updated.styleConfig ?? {},
    flipbook: updated,
    ebook: updated
  });
}

export async function handlePatchPublishSettings(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const idOrSlug = (c.req.param('id') ?? '').trim();
  const raw = await decodeJson(c.req.raw, c.get('config').maxBodyBytes, false);
  const parsed = publishSettingsSchema.safeParse(raw);
  if (!parsed.success) throw badRequest('Invalid publish settings payload.');

  const updated = await withWorkspaceTx(c.get('getSql')(), { userId: identity.clerkUserId }, async (tx) => {
    await authorizeScope(tx, identity.clerkUserId, '', true);
    return flipbookRepo.updatePublishSettings(tx, idOrSlug, identity.clerkUserId, parsed.data);
  });

  scheduleBackground(c, invalidateFlipbookCaches(c.env.CACHE_KV, updated.id, updated.slug));
  c.header('ETag', `"v${Math.max(1, updated.version)}"`);
  return writeJson(c, 200, updated);
}

export async function handlePatchPages(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const idOrSlug = (c.req.param('id') ?? '').trim();
  const raw = (await decodeJson(c.req.raw, 16 * 1024 * 1024, false)) as {
    pages?: unknown[];
    pageManifest?: unknown[];
  };

  const updated = await withWorkspaceTx(c.get('getSql')(), { userId: identity.clerkUserId }, async (tx) => {
    await authorizeScope(tx, identity.clerkUserId, '', true);
    return flipbookRepo.updateVersioned(tx, idOrSlug, identity.clerkUserId, 0, (fb) => {
      if (Array.isArray(raw.pages)) fb.pages = raw.pages;
      if (Array.isArray(raw.pageManifest)) fb.pageManifest = raw.pageManifest;
    });
  });

  scheduleBackground(c, invalidateFlipbookCaches(c.env.CACHE_KV, updated.id, updated.slug));
  return writeJson(c, 200, {
    pageManifest: updated.pageManifest ?? [],
    flipbook: updated,
    ebook: updated
  });
}

export async function handlePatchPassword(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const idOrSlug = (c.req.param('id') ?? '').trim();
  const raw = (await decodeJson(c.req.raw, c.get('config').maxBodyBytes, false)) as {
    password?: string;
    passcode?: string;
    enabled?: boolean;
  };
  const pw = (raw.password || raw.passcode || '').trim();
  const enabled = raw.enabled !== undefined ? Boolean(raw.enabled) : Boolean(pw);
  if (enabled && pw && pw.length < 6) {
    throw validationError('Passcode must be at least 6 characters.', [
      { field: 'password', code: 'OUT_OF_RANGE', message: 'minimum length is 6' }
    ]);
  }
  const nextHash = enabled && pw ? await hashPasscode(pw) : undefined;

  const updated = await withWorkspaceTx(c.get('getSql')(), { userId: identity.clerkUserId }, async (tx) => {
    await authorizeScope(tx, identity.clerkUserId, '', true);
    return flipbookRepo.updateVersioned(tx, idOrSlug, identity.clerkUserId, 0, (fb) => {
      fb.passwordProtected = enabled;
      if (!enabled) return { passwordHash: '' };
      if (nextHash) return { passwordHash: nextHash };
      return undefined;
    });
  });

  scheduleBackground(c, invalidateFlipbookCaches(c.env.CACHE_KV, updated.id, updated.slug));
  return writeJson(c, 200, { passwordProtected: updated.passwordProtected, ebook: updated });
}

export async function handlePatchLeadForm(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const idOrSlug = (c.req.param('id') ?? '').trim();
  const cfg = (await decodeJson(c.req.raw, c.get('config').maxBodyBytes, false)) as Record<string, unknown>;

  const updated = await withWorkspaceTx(c.get('getSql')(), { userId: identity.clerkUserId }, async (tx) => {
    await authorizeScope(tx, identity.clerkUserId, '', true);
    return flipbookRepo.updateVersioned(tx, idOrSlug, identity.clerkUserId, 0, (fb) => {
      fb.leadFormConfig = cfg;
    });
  });

  return writeJson(c, 200, { leadFormConfig: updated.leadFormConfig ?? {}, ebook: updated });
}

export async function handlePatchReaderInput(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const idOrSlug = (c.req.param('id') ?? '').trim();
  const cfg = (await decodeJson(c.req.raw, c.get('config').maxBodyBytes, false)) as Record<string, unknown>;

  const updated = await withWorkspaceTx(c.get('getSql')(), { userId: identity.clerkUserId }, async (tx) => {
    await authorizeScope(tx, identity.clerkUserId, '', true);
    return flipbookRepo.updateVersioned(tx, idOrSlug, identity.clerkUserId, 0, (fb) => {
      fb.readerInputConfig = cfg;
    });
  });

  return writeJson(c, 200, { readerInputConfig: updated.readerInputConfig ?? {}, ebook: updated });
}

export async function handlePatchEbookOrganize(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const bookId = (c.req.param('id') ?? '').trim();
  const raw = await decodeJson(c.req.raw, 64 * 1024, true);
  const parsed = organizeSchema.safeParse(raw);
  if (!parsed.success) throw badRequest('Invalid organize payload.');
  const body = parsed.data;
  const r2 = c.get('r2');

  const updated = await withWorkspaceTx(c.get('getSql')(), { userId: identity.clerkUserId }, async (tx) => {
    await authorizeScope(tx, identity.clerkUserId, '', true);
    const existing = await flipbookRepo.getByIdOrSlug(tx, bookId);
    const orgId = existing.orgId ?? '';
    if (orgId) {
      await authorizeScope(tx, identity.clerkUserId, orgId, true);
    } else if (existing.userId !== identity.clerkUserId) {
      throw forbidden(ErrorCodes.Forbidden, 'You do not own this ebook.');
    }

    if (body.title !== undefined && !body.title.trim()) {
      throw validationError('Title cannot be empty.', [
        { field: 'title', code: 'REQUIRED', message: 'required' }
      ]);
    }

    let resolvedCollectionId: string | null | undefined = undefined;
    if (body.clearCollection || body.collectionId === null || body.collectionId === '') {
      resolvedCollectionId = null;
    } else if (body.collectionId !== undefined) {
      const cid = body.collectionId.trim();
      if (!isUUID(cid)) throw badRequest('Invalid collectionId.');
      const colRows = (await tx`
        SELECT 1 AS ok
        FROM public.collections
        WHERE id = ${cid}::uuid AND (
          (${orgId} <> '' AND organization_id = NULLIF(${orgId}, '')::uuid)
          OR (${orgId} = '' AND user_id = ${identity.clerkUserId} AND organization_id IS NULL)
        )
        LIMIT 1
      `) as unknown as Array<{ ok: number }>;
      if (!colRows[0]) {
        throw forbidden(ErrorCodes.Forbidden, 'Target folder does not belong to this workspace.');
      }
      resolvedCollectionId = cid;
    }

    let cleanCoverKey = '';
    if (body.coverKey && body.coverKey.trim()) {
      cleanCoverKey = sanitizeKey(body.coverKey.trim());
      const ok = await canAccessAssetKeyDb(tx, identity.clerkUserId, cleanCoverKey);
      if (!ok) {
        throw forbidden(ErrorCodes.Forbidden, 'Cover key does not belong to your workspace.');
      }
    }

    let nextStatus = '';
    if (body.status !== undefined) {
      nextStatus = body.status.trim().toLowerCase();
      if (nextStatus !== 'published' && nextStatus !== 'draft') {
        throw validationError('Status must be draft or published.', [
          { field: 'status', code: 'INVALID_STATUS', message: 'must be draft or published' }
        ]);
      }
    }

    const hasFieldUpdates =
      body.title !== undefined ||
      body.description !== undefined ||
      resolvedCollectionId !== undefined ||
      Boolean(cleanCoverKey) ||
      Boolean(nextStatus);

    let book = existing;
    if (hasFieldUpdates) {
      book = await flipbookRepo.updateVersioned(tx, existing.id, existing.userId ?? identity.clerkUserId, 0, (fb) => {
        if (body.title !== undefined) fb.title = body.title.trim();
        if (body.description !== undefined) fb.description = body.description.trim();
        if (resolvedCollectionId !== undefined) fb.collectionId = resolvedCollectionId;
        if (cleanCoverKey) fb.thumbnailUrl = cleanCoverKey;
        if (nextStatus === 'published') {
          fb.status = 'published';
          fb.publishStatus = 'published';
          fb.visibility = 'public';
        } else if (nextStatus === 'draft') {
          fb.status = 'draft';
          fb.publishStatus = 'draft';
          fb.visibility = 'private';
        }
      });
    }

    if (body.categoryIds !== undefined) {
      book.categories = await categoryRepo.setEbookCategories(
        tx,
        identity.clerkUserId,
        orgId,
        book.id,
        body.categoryIds
      );
    } else {
      await categoryRepo.attachCategoriesToFlipbooks(tx, [book]);
    }

    await resolveFlipbookAssetUrls(tx, r2, book, false);
    return book;
  });

  scheduleBackground(c, invalidateFlipbookCaches(c.env.CACHE_KV, updated.id, updated.slug));
  return writeJson(c, 200, updated);
}

export async function handleListLeads(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const idOrSlug = (c.req.param('id') ?? '').trim();
  const format = (c.req.query('format') ?? '').trim().toLowerCase();

  const leads = await withWorkspaceTx(c.get('getSql')(), { userId: identity.clerkUserId }, async (tx) => {
    const bookId = await flipbookRepo.verifyOwnerId(tx, idOrSlug, identity.clerkUserId);
    return flipbookRepo.listLeads(tx, bookId);
  });

  if (format === 'csv') {
    const csv = formatLeadsCsv(leads);
    return new Response(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="leads.csv"',
        'X-Content-Type-Options': 'nosniff'
      }
    });
  }
  return writeJson(c, 200, leads);
}

export async function handlePostLead(c: Context<AppEnv>): Promise<Response> {
  const shareToken = (c.req.param('shareToken') ?? '').trim();
  const bookOrSlug = (c.req.param('id') ?? '').trim();
  const body = (await decodeJson(c.req.raw, c.get('config').maxBodyBytes, false)) as Record<string, unknown>;

  const lead = await withWorkspaceTx(c.get('getSql')(), { userId: '' }, async (tx) => {
    let ebookId = '';
    if (shareToken) {
      ebookId = await flipbookRepo.resolveShareFlipbookId(tx, shareToken);
    } else {
      const fb = await flipbookRepo.getByIdOrSlug(tx, bookOrSlug);
      if (fb.publishStatus === 'draft' || fb.visibility === 'private') {
        throw notFound('Flipbook not found.');
      }
      ebookId = fb.id;
    }
    return flipbookRepo.insertLead(tx, ebookId, body);
  });

  return writeJson(c, 201, { success: true, lead });
}

export async function handleListReaderInputs(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const idOrSlug = (c.req.param('id') ?? '').trim();

  const inputs = await withWorkspaceTx(c.get('getSql')(), { userId: identity.clerkUserId }, async (tx) => {
    const bookId = await flipbookRepo.verifyOwnerId(tx, idOrSlug, identity.clerkUserId);
    return flipbookRepo.listReaderInputs(tx, bookId);
  });

  return writeJson(c, 200, inputs);
}

export async function handlePostReaderInput(c: Context<AppEnv>): Promise<Response> {
  const shareToken = (c.req.param('shareToken') ?? '').trim();
  const bookOrSlug = (c.req.param('id') ?? '').trim();
  const body = (await decodeJson(c.req.raw, 64 * 1024, false)) as Record<string, unknown>;

  const input = await withWorkspaceTx(c.get('getSql')(), { userId: '' }, async (tx) => {
    let ebookId = '';
    if (shareToken) {
      ebookId = await flipbookRepo.resolveShareFlipbookId(tx, shareToken);
    } else {
      const fb = await flipbookRepo.getByIdOrSlug(tx, bookOrSlug);
      if (fb.publishStatus === 'draft' || fb.visibility === 'private') {
        throw notFound('Flipbook not found.');
      }
      ebookId = fb.id;
    }
    return flipbookRepo.insertReaderInput(tx, ebookId, body);
  });

  return writeJson(c, 201, shareToken ? { success: true, input } : input);
}

export async function handleCreateInteraction(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const idOrSlug = (c.req.param('id') ?? '').trim();
  const body = (await decodeJson(c.req.raw, c.get('config').maxBodyBytes, false)) as Record<string, unknown>;

  const interaction = await withWorkspaceTx(c.get('getSql')(), { userId: identity.clerkUserId }, async (tx) => {
    await authorizeScope(tx, identity.clerkUserId, '', true);
    const bookId = await flipbookRepo.verifyOwnerId(tx, idOrSlug, identity.clerkUserId);
    return flipbookRepo.createInteraction(tx, bookId, body);
  });

  return writeJson(c, 201, interaction);
}

export async function handleUpdateInteraction(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const idOrSlug = (c.req.param('id') ?? '').trim();
  const interactionId = (c.req.param('interactionId') ?? '').trim();
  const patch = (await decodeJson(c.req.raw, c.get('config').maxBodyBytes, false)) as Record<string, unknown>;

  const interaction = await withWorkspaceTx(c.get('getSql')(), { userId: identity.clerkUserId }, async (tx) => {
    await authorizeScope(tx, identity.clerkUserId, '', true);
    const bookId = await flipbookRepo.verifyOwnerId(tx, idOrSlug, identity.clerkUserId);
    return flipbookRepo.updateInteraction(tx, bookId, interactionId, patch);
  });

  return writeJson(c, 200, interaction);
}

export async function handleDeleteInteraction(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const idOrSlug = (c.req.param('id') ?? '').trim();
  const interactionId = (c.req.param('interactionId') ?? '').trim();

  await withWorkspaceTx(c.get('getSql')(), { userId: identity.clerkUserId }, async (tx) => {
    await authorizeScope(tx, identity.clerkUserId, '', true);
    const bookId = await flipbookRepo.verifyOwnerId(tx, idOrSlug, identity.clerkUserId);
    await flipbookRepo.deleteInteraction(tx, bookId, interactionId);
  });

  return writeNoContent(c);
}

export async function handleGetReaderState(c: Context<AppEnv>): Promise<Response> {
  const identity = c.get('identity');
  const bookId = (c.req.param('id') ?? '').trim();
  if (!identity?.clerkUserId || !isUUID(bookId)) {
    return writeJson(c, 200, { currentPage: 1, bookmarks: [] });
  }

  const state = await withWorkspaceTx(c.get('getSql')(), { userId: identity.clerkUserId }, async (tx) => {
    return flipbookRepo.getReaderState(tx, identity.clerkUserId, bookId);
  });

  return writeJson(c, 200, state);
}

export async function handlePutReaderState(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const bookId = (c.req.param('id') ?? '').trim();
  const body = (await decodeJson(c.req.raw, c.get('config').maxBodyBytes, false)) as {
    currentPage?: number;
    bookmarks?: number[];
  };
  const currentPage = typeof body.currentPage === 'number' ? body.currentPage : 1;
  const bookmarks = Array.isArray(body.bookmarks) ? body.bookmarks : [];

  const saved = await withWorkspaceTx(c.get('getSql')(), { userId: identity.clerkUserId }, async (tx) => {
    return flipbookRepo.upsertReaderState(tx, identity.clerkUserId, bookId, currentPage, bookmarks);
  });

  return writeJson(c, 200, saved);
}

export async function handleDirectUpload(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const r2 = c.get('r2');
  if (!r2.hasBucket()) {
    throw serviceUnavailable('Cloudflare R2 storage is not configured.');
  }

  await withWorkspaceTx(c.get('getSql')(), { userId: identity.clerkUserId }, async (tx) => {
    await authorizeScope(tx, identity.clerkUserId, '', true);
  });

  const form = await c.req.formData().catch(() => null);
  const entry: unknown = form?.get('file');
  if (!isUploadedFile(entry)) {
    throw badRequest('No file was uploaded.');
  }
  const ext = getExtension(entry.name);
  if (!ALLOWED_UPLOAD_EXTENSIONS.has(ext)) {
    throw validationError('Unsupported file extension.', [
      { field: 'file', code: 'UNSUPPORTED_EXTENSION', message: 'unsupported extension' }
    ]);
  }
  if (entry.size <= 0 || entry.size > MAX_PDF_UPLOAD_BYTES) {
    throw new AppError({
      status: 413,
      code: ErrorCodes.PayloadTooLarge,
      message: 'File exceeds the 100MB limit.'
    });
  }

  const headBytes = new Uint8Array(await entry.slice(0, 512).arrayBuffer());
  const detectedMime = detectUploadMime(ext, headBytes);
  if (!detectedMime) {
    throw badRequest('Rejected: File content failed MIME and magic-byte verification.');
  }

  const key = buildTenantObjectKey(identity.clerkUserId, 'uploads', ext);
  await r2.putObject(key, entry.stream(), detectedMime);

  const pub = r2.publicUrl(key);
  const fileUrl = pub || `/api/assets/r2/${encodeURIComponent(key)}`;
  return writeJson(c, 200, {
    success: true,
    file: {
      originalName: entry.name,
      filename: key,
      size: entry.size,
      mimetype: detectedMime,
      url: fileUrl,
      storageProvider: 'cloudflare-r2'
    }
  });
}

export async function handleLegacyPresignUpload(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const raw = await decodeJson(c.req.raw, c.get('config').maxBodyBytes, true);
  const parsed = presignLegacySchema.safeParse(raw);
  const body = parsed.success
    ? parsed.data
    : { filename: '', contentType: 'application/pdf', orgId: '', flipbookId: '' };

  let owner = identity.clerkUserId;
  const reqOrg = body.orgId.trim();
  await withWorkspaceTx(c.get('getSql')(), { userId: identity.clerkUserId }, async (tx) => {
    await authorizeScope(tx, identity.clerkUserId, '', true);
    if (reqOrg && reqOrg !== identity.clerkUserId) {
      const ok = await isWorkspaceMemberDb(tx, reqOrg, identity.clerkUserId);
      if (!ok) {
        throw forbidden(ErrorCodes.Forbidden, 'You are not a member of the requested organization.');
      }
      owner = reqOrg;
    }
  });

  const bookId = body.flipbookId.trim() || `fb-${randomHex(4)}`;
  const ext = getExtension(body.filename) || '.pdf';
  if (!ALLOWED_UPLOAD_EXTENSIONS.has(ext)) {
    throw validationError('Unsupported file extension.', [
      { field: 'filename', code: 'UNSUPPORTED_EXTENSION', message: 'unsupported extension' }
    ]);
  }
  const key = buildTenantObjectKey(owner, `flipbooks-${bookId}`, ext);
  const r2 = c.get('r2');
  let presigned: { uploadUrl: string; key: string; expiresIn: number } | null = null;
  if (r2.isPresignConfigured()) {
    const uploadUrl = await r2.presignPutObject(key, body.contentType || 'application/pdf', 0, 900);
    presigned = { uploadUrl, key, expiresIn: 900 };
  }

  return writeJson(c, 200, {
    flipbookId: bookId,
    r2Key: key,
    presigned,
    fallbackUploadEndpoint: '/api/upload'
  });
}

export async function handleEbookPresign(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const raw = await decodeJson(c.req.raw, 32 * 1024, true);
  const parsed = ebookPresignSchema.safeParse(raw);
  const body = parsed.success
    ? parsed.data
    : { filename: '', contentType: '', sizeBytes: 0, orgId: '' };
  const orgId = body.orgId.trim() && body.orgId.trim() !== identity.clerkUserId ? body.orgId.trim() : '';

  await withWorkspaceTx(
    c.get('getSql')(),
    { userId: identity.clerkUserId, workspaceId: orgId || undefined },
    async (tx) => {
      await authorizeScope(tx, identity.clerkUserId, orgId, true);
      await flipbookRepo.enforceFreeQuota(tx, identity.clerkUserId, orgId);
    }
  );

  if (!body.filename.trim() || getExtension(body.filename) !== '.pdf') {
    throw validationError('Only .pdf files are supported.', [
      { field: 'filename', code: 'INVALID_FILENAME', message: 'must end with .pdf' }
    ]);
  }
  if (body.contentType.trim() !== 'application/pdf') {
    throw validationError('Content-Type must be application/pdf.', [
      { field: 'contentType', code: 'INVALID_CONTENT_TYPE', message: 'must be application/pdf' }
    ]);
  }
  if (body.sizeBytes <= 0 || body.sizeBytes > MAX_PDF_UPLOAD_BYTES) {
    throw validationError('PDF size must be between 1 byte and 100 MB.', [
      { field: 'sizeBytes', code: 'INVALID_SIZE', message: '1 byte to 100 MB allowed' }
    ]);
  }

  const ebookId = newUUIDv4();
  const objectKey = `flipbooks/${ebookId}/source/${newUUIDv4()}.pdf`;
  await writeKvJson(
    c.env.CACHE_KV,
    `pending_upload:${objectKey}`,
    { userId: identity.clerkUserId, orgId, ebookId },
    PENDING_UPLOAD_TTL_SECONDS
  );

  const r2 = c.get('r2');
  let uploadUrl = '';
  if (r2.isPresignConfigured()) {
    try {
      uploadUrl = await r2.presignPutObject(objectKey, 'application/pdf', body.sizeBytes, 900);
    } catch (err) {
      throw serviceUnavailable('Failed to mint R2 upload URL.', err);
    }
  }

  return writeJson(c, 200, {
    uploadUrl,
    objectKey,
    ebookId,
    fallbackUploadEndpoint: '/api/upload'
  });
}

export async function handleEbookUploadComplete(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const raw = await decodeJson(c.req.raw, 32 * 1024, true);
  const parsed = ebookCompleteSchema.safeParse(raw);
  const body = parsed.success
    ? parsed.data
    : { ebookId: '', objectKey: '', filename: '', sizeBytes: 0, orgId: '', collectionId: null };
  const orgId = body.orgId.trim() && body.orgId.trim() !== identity.clerkUserId ? body.orgId.trim() : '';
  const objectKey = sanitizeKey(body.objectKey);
  const kv = c.env.CACHE_KV;
  const pendingKey = `pending_upload:${objectKey}`;
  const pending = await readKvJson<{ userId: string; orgId?: string; ebookId?: string }>(kv, pendingKey);
  if (pending) {
    scheduleBackground(c, deleteKvKey(kv, pendingKey));
    if (pending.userId !== identity.clerkUserId) {
      throw forbidden(ErrorCodes.Forbidden, 'Upload objectKey does not belong to the caller.');
    }
  }

  const r2 = c.get('r2');
  let verifiedSize = Math.max(0, Math.floor(body.sizeBytes));
  if (r2.hasBucket()) {
    const head = await r2.headObject(objectKey);
    if (!head) {
      throw badRequest('Uploaded PDF was not found in Cloudflare R2.');
    }
    if (head.size <= 0 || head.size > MAX_PDF_UPLOAD_BYTES) {
      throw validationError('Uploaded PDF exceeds the 100 MB limit.', [
        { field: 'sizeBytes', code: 'INVALID_SIZE', message: 'must be <= 100 MB' }
      ]);
    }
    verifiedSize = head.size;
    const rangeObj = await r2.getObjectRange(objectKey, 'bytes=0-15');
    if (rangeObj) {
      const magic = new Uint8Array(await rangeObj.arrayBuffer());
      if (!hasPdfMagicBytes(magic)) {
        throw badRequest('Rejected: Uploaded file does not start with valid PDF magic bytes (%PDF-).');
      }
    }
  }

  const ebookId = isUUID(body.ebookId.trim()) ? body.ebookId.trim() : newUUIDv4();
  const created = await withWorkspaceTx(
    c.get('getSql')(),
    { userId: identity.clerkUserId, workspaceId: orgId || undefined },
    async (tx) => {
      await authorizeScope(tx, identity.clerkUserId, orgId, true);
      await flipbookRepo.enforceFreeQuota(tx, identity.clerkUserId, orgId);
      if (!pending) {
        const validTenant =
          objectKey.startsWith(`tenants/${identity.clerkUserId}/`) ||
          (orgId && objectKey.startsWith(`tenants/${orgId}/`));
        const validBook = isUUID(ebookId) && objectKey.startsWith(`flipbooks/${ebookId}/source/`);
        if (!validTenant && !validBook) {
          throw forbidden(ErrorCodes.Forbidden, 'Upload objectKey does not belong to your workspace.');
        }
        if (validBook) {
          try {
            const existing = await flipbookRepo.getByIdOrSlug(tx, ebookId);
            if (existing.userId !== identity.clerkUserId) {
              throw forbidden(ErrorCodes.Forbidden, 'Flipbook does not belong to the caller.');
            }
          } catch (err) {
            if (err instanceof AppError && err.status === 403) throw err;
          }
        }
      }

      const book: Flipbook = {
        id: ebookId,
        userId: identity.clerkUserId,
        createdBy: identity.clerkUserId,
        workspaceId: orgId,
        orgId: orgId || null,
        collectionId: body.collectionId ?? null,
        slug: '',
        title: formatTitleFromFilename(body.filename),
        description: '',
        storagePath: objectKey,
        r2Prefix: `flipbooks/${ebookId}/`,
        processingStatus: 'processing',
        visibility: 'private',
        publishStatus: 'draft',
        status: 'draft',
        sizeBytes: verifiedSize,
        pages: [],
        settings: {},
        passwordProtected: false,
        allowDownload: true,
        allowPrint: true,
        allowAiAssistant: true,
        views: 0,
        viewsCount: 0,
        version: 1,
        createdAt: '',
        updatedAt: ''
      };
      const saved = await flipbookRepo.create(tx, book, '');
      await resolveFlipbookAssetUrls(tx, r2, saved, false);
      return saved;
    }
  );

  scheduleBackground(c, invalidateFlipbookCaches(kv, created.id, created.slug));
  return writeJson(c, 202, { ebook: created, jobId: newUUIDv4() });
}

export async function handleGetR2Asset(c: Context<AppEnv>): Promise<Response> {
  const fullPath = new URL(c.req.url).pathname;
  const prefix = '/api/assets/r2/';
  const encodedKey = fullPath.startsWith(prefix) ? fullPath.slice(prefix.length) : '';
  let rawKey = '';
  try {
    rawKey = decodeURIComponent(encodedKey);
  } catch {
    throw badRequest('Invalid asset key.');
  }
  const key = sanitizeKey(rawKey);
  const cfg = c.get('config');
  const secret = cfg.assetSigningSecret || cfg.shareCookieSecret;
  const sigOk = await verifyAssetSignature(
    `/api/assets/r2/${encodedKey}`,
    c.req.query('fid') ?? '',
    c.req.query('exp') ?? '',
    c.req.query('sig') ?? '',
    secret
  );

  const identity = c.get('identity');
  if (!sigOk) {
    if (!identity?.clerkUserId) {
      throw forbidden(ErrorCodes.Forbidden, 'Valid signed asset token or owner access required.');
    }
    const allowed = await withWorkspaceTx(c.get('getSql')(), { userId: identity.clerkUserId }, (tx) =>
      canAccessAssetKeyDb(tx, identity.clerkUserId, key)
    );
    if (!allowed) {
      throw forbidden(ErrorCodes.Forbidden, 'Valid signed asset token or owner access required.');
    }
  }

  const r2 = c.get('r2');
  if (!r2.hasBucket()) {
    throw serviceUnavailable('Cloudflare R2 storage is not configured.');
  }

  const rangeHdr = c.req.header('range') ?? '';
  if (rangeHdr) {
    const obj = await r2.getObjectRange(key, rangeHdr);
    if (!obj) throw notFound('Asset not found.');
    const headers = new Headers();
    headers.set('Content-Type', obj.httpMetadata?.contentType || 'application/octet-stream');
    headers.set('Accept-Ranges', 'bytes');
    headers.set('Cache-Control', 'private, max-age=300');
    const r = obj.range as { offset?: number; length?: number; suffix?: number } | undefined;
    if (r && obj.size > 0) {
      const start = r.offset ?? Math.max(0, obj.size - (r.suffix ?? 0));
      const len = r.length ?? Math.max(0, obj.size - start);
      const end = Math.max(start, start + len - 1);
      headers.set('Content-Range', `bytes ${start}-${end}/${obj.size}`);
      headers.set('Content-Length', String(len));
      return new Response(obj.body, { status: 206, headers });
    }
    headers.set('Content-Length', String(obj.size));
    return new Response(obj.body, { status: 200, headers });
  }

  if (r2.isPresignConfigured()) {
    const signedUrl = await r2.presignGetObject(key, 300);
    return new Response(null, {
      status: 302,
      headers: {
        Location: signedUrl,
        'Cache-Control': 'private, max-age=300',
        'Accept-Ranges': 'bytes'
      }
    });
  }

  const obj = await r2.getObject(key);
  if (!obj) throw notFound('Asset not found.');
  return new Response(obj.body, {
    status: 200,
    headers: {
      'Content-Type': obj.httpMetadata?.contentType || 'application/octet-stream',
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'private, max-age=300',
      'Content-Length': String(obj.size)
    }
  });
}

export async function handleSyncEbookR2(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const idOrSlug = (c.req.param('id') ?? '').trim();
  const r2 = c.get('r2');
  if (!r2.hasBucket()) {
    throw serviceUnavailable('Cloudflare R2 storage is not configured.');
  }

  const synced = await withWorkspaceTx(c.get('getSql')(), { userId: identity.clerkUserId }, async (tx) => {
    await authorizeScope(tx, identity.clerkUserId, '', true);
    const fb = await flipbookRepo.getByIdOrSlug(tx, idOrSlug);
    if (fb.userId !== identity.clerkUserId) throw notFound('Flipbook not found.');

    const prefix = `flipbooks/${fb.id}/`;
    const manifestKey = `${prefix}manifest.json`;
    const manifestBody = JSON.stringify({
      flipbookId: fb.id,
      title: fb.title,
      pageCount: fb.pages.length,
      pages: fb.pageManifest && fb.pageManifest.length > 0 ? fb.pageManifest : fb.pages,
      syncedAt: new Date().toISOString()
    });
    await r2.putObject(manifestKey, manifestBody, 'application/json');

    const manifestUrl = r2.publicUrl(manifestKey) || `/api/assets/r2/${encodeURIComponent(manifestKey)}`;
    const updated = await flipbookRepo.updateVersioned(tx, fb.id, identity.clerkUserId, 0, (book) => {
      book.r2Prefix = prefix;
      book.manifestUrl = manifestUrl;
      book.processingStatus = 'ready';
    });
    await resolveFlipbookAssetUrls(tx, r2, updated, false);
    return updated;
  });

  scheduleBackground(c, invalidateFlipbookCaches(c.env.CACHE_KV, synced.id, synced.slug));
  return writeJson(c, 200, {
    message: 'Flipbook manifest synced to Cloudflare R2.',
    flipbook: synced
  });
}

export async function handleReplacePdf(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const idOrSlug = (c.req.param('id') ?? '').trim();
  const r2 = c.get('r2');

  const form = await c.req.formData().catch(() => null);
  if (!form) throw badRequest('Multipart form data is required.');

  const fileEntry: unknown = form.get('file');
  const pagesRaw = typeof form.get('pages') === 'string' ? String(form.get('pages')) : '[]';
  const thumbnailRaw = typeof form.get('thumbnailUrl') === 'string' ? String(form.get('thumbnailUrl')).trim() : '';
  const sizeField = Number.parseInt(String(form.get('sizeBytes') ?? '0'), 10) || 0;

  let pages: unknown[] = [];
  try {
    const parsed = JSON.parse(pagesRaw);
    if (!Array.isArray(parsed)) throw new Error('pages must be an array');
    pages = parsed;
  } catch {
    throw badRequest('pages must be valid JSON array.');
  }

  if (thumbnailRaw && !validateThumbnailUrl(thumbnailRaw)) {
    throw validationError('Invalid thumbnailUrl.', [
      { field: 'thumbnailUrl', code: 'INVALID_URL', message: 'invalid URL' }
    ]);
  }

  let newObjectKey = '';
  let newSize = Math.max(0, sizeField);
  let oldRef: { id: string; r2Prefix: string | null; orgId: string | null } | null = null;

  const updated = await withWorkspaceTx(c.get('getSql')(), { userId: identity.clerkUserId }, async (tx) => {
    await authorizeScope(tx, identity.clerkUserId, '', true);
    const existing = await flipbookRepo.getByIdOrSlug(tx, idOrSlug);
    if (existing.userId !== identity.clerkUserId) throw notFound('Flipbook not found.');
    oldRef = { id: existing.id, r2Prefix: existing.r2Prefix ?? null, orgId: existing.orgId ?? null };

    if (isUploadedFile(fileEntry)) {
      if (!r2.hasBucket()) throw serviceUnavailable('Cloudflare R2 storage is not configured.');
      if (getExtension(fileEntry.name) !== '.pdf') {
        throw validationError('Only .pdf files are supported.', [
          { field: 'file', code: 'INVALID_FILENAME', message: 'must end with .pdf' }
        ]);
      }
      if (fileEntry.size <= 0 || fileEntry.size > MAX_PDF_UPLOAD_BYTES) {
        throw new AppError({
          status: 413,
          code: ErrorCodes.PayloadTooLarge,
          message: 'PDF exceeds the 100 MB limit.'
        });
      }
      const head = new Uint8Array(await fileEntry.slice(0, 16).arrayBuffer());
      if (!hasPdfMagicBytes(head)) {
        throw badRequest('Rejected: File does not start with valid PDF magic bytes (%PDF-).');
      }
      newObjectKey = `flipbooks/${existing.id}/source/${newUUIDv4()}.pdf`;
      await r2.putObject(newObjectKey, fileEntry.stream(), 'application/pdf');
      newSize = fileEntry.size;
    }

    const saved = await flipbookRepo.updateVersioned(tx, existing.id, identity.clerkUserId, 0, (fb) => {
      fb.pages = pages;
      fb.pageManifest = [];
      if (newObjectKey) {
        fb.storagePath = newObjectKey;
        fb.r2Prefix = `flipbooks/${existing.id}/`;
        fb.sizeBytes = newSize;
      } else if (sizeField > 0) {
        fb.sizeBytes = sizeField;
      }
      if (thumbnailRaw) fb.thumbnailUrl = thumbnailRaw;
      fb.processingStatus = 'ready';
    });
    await resolveFlipbookAssetUrls(tx, r2, saved, false);
    return saved;
  });

  scheduleBackground(c, invalidateFlipbookCaches(c.env.CACHE_KV, updated.id, updated.slug));
  if (newObjectKey && oldRef) {
    const ref = oldRef as { id: string; r2Prefix: string | null; orgId: string | null };
    const safeOrg = (ref.orgId || 'public').replace(/[^a-zA-Z0-9_-]/g, '_');
    const safeBook = ref.id.replace(/[^a-zA-Z0-9_-]/g, '_');
    const legacyPrefix = `${safeOrg}/${safeBook}/`;
    if (legacyPrefix !== `flipbooks/${ref.id}/`) {
      scheduleBackground(c, r2.deletePrefix(legacyPrefix).catch(() => 0));
    }
  }
  return writeJson(c, 200, updated);
}

export async function handleUploadEditorAsset(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const idOrSlug = (c.req.param('id') ?? '').trim();
  const r2 = c.get('r2');
  if (!r2.hasBucket()) throw serviceUnavailable('Cloudflare R2 storage is not configured.');

  const form = await c.req.formData().catch(() => null);
  if (!form) throw badRequest('Multipart form data is required.');
  const rawKind = typeof form.get('kind') === 'string' ? String(form.get('kind')).trim().toLowerCase() : 'interaction';
  const fileEntry: unknown = form.get('file');
  if (!isUploadedFile(fileEntry)) throw badRequest('file is required.');

  const mappedKind =
    rawKind === 'logo'
      ? 'logo'
      : rawKind === 'background'
        ? 'background_image'
        : rawKind === 'audio'
          ? 'background_audio'
          : '';

  let verifiedMime = '';
  let ext = getExtension(fileEntry.name);
  const head = new Uint8Array(await fileEntry.slice(0, 512).arrayBuffer());

  if (mappedKind) {
    const spec = validateVaultSpec(mappedKind, fileEntry.type || 'application/octet-stream', fileEntry.size);
    const magic = verifyMagicBytes(spec.kind, head);
    if (!magic.valid) {
      throw badRequest('File contents failed magic-byte security verification.');
    }
    verifiedMime = magic.detectedMime;
    ext = spec.ext;
  } else {
    if (!ALLOWED_UPLOAD_EXTENSIONS.has(ext)) {
      throw validationError('Unsupported file extension.', [
        { field: 'file', code: 'UNSUPPORTED_EXTENSION', message: 'unsupported extension' }
      ]);
    }
    if (fileEntry.size <= 0 || fileEntry.size > MAX_PDF_UPLOAD_BYTES) {
      throw new AppError({
        status: 413,
        code: ErrorCodes.PayloadTooLarge,
        message: 'File exceeds size limit.'
      });
    }
    const detected = detectUploadMime(ext, head);
    if (!detected) {
      throw badRequest('File contents failed MIME and magic-byte verification.');
    }
    verifiedMime = detected;
  }

  const bookId = await withWorkspaceTx(c.get('getSql')(), { userId: identity.clerkUserId }, async (tx) => {
    await authorizeScope(tx, identity.clerkUserId, '', true);
    return flipbookRepo.verifyOwnerId(tx, idOrSlug, identity.clerkUserId);
  });

  const safeExt = ext.startsWith('.') ? ext : `.${ext}`;
  const key = `flipbooks/${bookId}/assets/${rawKind}/${newUUIDv4()}${safeExt}`;
  await r2.putObject(key, fileEntry.stream(), verifiedMime);

  const pub = r2.publicUrl(key);
  const url = pub || (r2.isPresignConfigured() ? await r2.presignGetObject(key, 900) : `/api/assets/r2/${encodeURIComponent(key)}`);

  return writeJson(c, 201, {
    url,
    path: key,
    size: fileEntry.size,
    contentType: verifiedMime
  });
}

export function internalUploadError(err: unknown): AppError {
  return internalError('Failed to process flipbook operation.', err);
}
