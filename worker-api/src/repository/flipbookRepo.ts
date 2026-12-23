import { ErrorCodes } from '../apperr/codes';
import { AppError, badRequest, forbidden, notFound, staleVersion } from '../apperr/error';
import type { Category, Flipbook } from '../domain/flipbook';
import { mapPostgresError } from '../platform/postgres/errorMap';
import { toPgIntArray, toPgTextArray, toPgUuidArray, type PgExecutor } from '../platform/postgres/tx';
import { isUUID, newUUIDv4 } from '../util/crypto';
import { slugify } from '../util/slug';

export interface FlipbookListOptions {
  userId: string;
  mine: boolean;
  search: string;
  status: string;
  collectionId: string;
  categoryId: string;
  page: number;
  limit: number;
}

export interface PublishSettingsPatch {
  title?: string;
  subtitle?: string;
  description?: string;
  visibility?: string;
  publishStatus?: string;
  allowDownload?: boolean;
  allowPrint?: boolean;
  allowAiAssistant?: boolean;
  allowedEmbedOrigins?: string[];
}

export interface DeletedFlipbookRef {
  id: string;
  r2Prefix: string | null;
  orgId: string | null;
}

interface FlipbookRow {
  id: string;
  user_id: string;
  workspace_id: string;
  org_id: string | null;
  collection_id: string | null;
  slug: string;
  title: string;
  subtitle: string;
  description: string;
  storage_path: string | null;
  thumbnail_url: string | null;
  manifest_url: string | null;
  r2_prefix: string | null;
  processing_status: string;
  pages?: unknown;
  page_manifest?: unknown;
  page_count?: number;
  settings: unknown;
  style_config: unknown;
  lead_form_config?: unknown;
  reader_input_config?: unknown;
  visibility: string;
  publish_status: string;
  access_mode: string;
  allowed_embed_origins: string[] | null;
  passcode_hash?: string | null;
  password_protected: boolean;
  allow_download: boolean;
  allow_print: boolean;
  size_bytes: string | number;
  views_count: number;
  version: number;
  created_at: Date | string;
  updated_at: Date | string;
  total_count?: number;
  categories_json?: unknown;
}

export interface FlipbookWithSecret {
  flipbook: Flipbook;
  passwordHash: string;
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function parseObject(value: unknown): Record<string, unknown> {
  if (!value) return {};
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }
  return typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function parseArray(value: unknown): unknown[] {
  if (!value) return [];
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return Array.isArray(value) ? value : [];
}

function getOrInitMap(parent: Record<string, unknown>, key: string): Record<string, unknown> {
  const existing = parent[key];
  if (existing && typeof existing === 'object' && !Array.isArray(existing)) {
    return existing as Record<string, unknown>;
  }
  const created: Record<string, unknown> = {};
  parent[key] = created;
  return created;
}

function setDefaultKey(map: Record<string, unknown>, key: string, value: unknown): void {
  if (map[key] === undefined || map[key] === null) {
    map[key] = value;
  }
}

export function ensureFlipbookSettingsDefaults(fb: Flipbook): void {
  if (!fb.settings || typeof fb.settings !== 'object') {
    fb.settings = {};
  }
  const branding = getOrInitMap(fb.settings, 'branding');
  setDefaultKey(branding, 'showWatermark', false);

  const look = getOrInitMap(fb.settings, 'lookAndFeel');
  setDefaultKey(look, 'flipEffect', 'magazine');
  setDefaultKey(look, 'hardCover', true);
  setDefaultKey(look, 'shadows', true);
  setDefaultKey(look, 'cornerCurl', true);
  setDefaultKey(look, 'sound', true);
  setDefaultKey(look, 'backgroundType', 'color');
  setDefaultKey(look, 'backgroundColor', '#EDF1F5');
  setDefaultKey(look, 'backgroundGradient', '');

  const nav = getOrInitMap(fb.settings, 'navigation');
  setDefaultKey(nav, 'direction', 'ltr');
  setDefaultKey(nav, 'toolbarPosition', 'bottom');
  setDefaultKey(nav, 'allowDownload', fb.allowDownload);
  setDefaultKey(nav, 'allowPrint', fb.allowPrint);
  setDefaultKey(nav, 'allowShare', true);
  setDefaultKey(nav, 'allowFullscreen', true);
  setDefaultKey(nav, 'allowZoom', true);
  setDefaultKey(nav, 'showThumbnails', true);
  setDefaultKey(nav, 'showToc', true);
  setDefaultKey(nav, 'showSearch', true);
  setDefaultKey(nav, 'autoFlip', false);
  setDefaultKey(nav, 'autoFlipDelay', 5);

  const lead = getOrInitMap(fb.settings, 'leadCapture');
  setDefaultKey(lead, 'enabled', false);
  setDefaultKey(lead, 'promptPage', 2);
}

export function normalizeFlipbook(fb: Flipbook): Flipbook {
  const now = new Date().toISOString();
  fb.id = fb.id || newUUIDv4();
  fb.title = fb.title?.trim() || 'Untitled Flipbook';
  fb.slug = fb.slug?.trim() || slugify(fb.title, 'flipbook');
  fb.visibility = fb.visibility || 'private';
  if (!fb.publishStatus) {
    fb.publishStatus = fb.visibility === 'public' ? 'published' : 'draft';
  }
  fb.processingStatus = fb.processingStatus || 'ready';
  fb.accessMode = fb.accessMode || 'public_link';
  fb.allowedEmbedOrigins = Array.isArray(fb.allowedEmbedOrigins) ? fb.allowedEmbedOrigins : [];
  fb.pages = Array.isArray(fb.pages) ? fb.pages : [];
  fb.pageManifest = Array.isArray(fb.pageManifest) ? fb.pageManifest : [];
  fb.styleConfig = fb.styleConfig ?? {};
  fb.leadFormConfig = fb.leadFormConfig ?? {};
  fb.readerInputConfig = fb.readerInputConfig ?? {};
  ensureFlipbookSettingsDefaults(fb);
  fb.createdAt = fb.createdAt || now;
  fb.updatedAt = now;
  fb.version = fb.version >= 1 ? fb.version : 1;
  fb.viewsCount = Math.max(fb.viewsCount ?? 0, fb.views ?? 0);
  fb.views = fb.viewsCount;
  return fb;
}

export function sanitizePublicFlipbook(fb: Flipbook): Flipbook {
  return {
    ...fb,
    userId: '',
    createdBy: '',
    workspaceId: '',
    orgId: null,
    r2Prefix: null
  };
}

function mapFlipbookRow(row: FlipbookRow, usePageCountStub = false): Flipbook {
  const pageCount = Number(row.page_count ?? 0);
  const pages = usePageCountStub
    ? Array.from({ length: Math.max(0, pageCount) }, (_, i) => ({ pageNumber: i + 1 }))
    : parseArray(row.pages);
  const fb: Flipbook = {
    id: row.id,
    userId: row.user_id || '',
    workspaceId: row.workspace_id || '',
    orgId: row.org_id,
    collectionId: row.collection_id,
    slug: row.slug || '',
    title: row.title || 'Untitled Flipbook',
    subtitle: row.subtitle || '',
    description: row.description || '',
    storagePath: row.storage_path,
    thumbnailUrl: row.thumbnail_url,
    manifestUrl: row.manifest_url,
    r2Prefix: row.r2_prefix,
    processingStatus: row.processing_status || 'ready',
    pages,
    pageManifest: usePageCountStub ? [] : parseArray(row.page_manifest),
    settings: parseObject(row.settings),
    styleConfig: parseObject(row.style_config),
    leadFormConfig: parseObject(row.lead_form_config),
    readerInputConfig: parseObject(row.reader_input_config),
    visibility: row.visibility || 'private',
    publishStatus: row.publish_status || 'draft',
    accessMode: row.access_mode || 'public_link',
    allowedEmbedOrigins: Array.isArray(row.allowed_embed_origins) ? row.allowed_embed_origins : [],
    passwordProtected: Boolean(row.password_protected),
    allowDownload: Boolean(row.allow_download),
    allowPrint: Boolean(row.allow_print),
    allowAiAssistant: true,
    sizeBytes: Number(row.size_bytes ?? 0),
    views: Number(row.views_count ?? 0),
    viewsCount: Number(row.views_count ?? 0),
    version: Math.max(1, Number(row.version ?? 1)),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at)
  };
  if (row.categories_json !== undefined) {
    fb.categories = parseArray(row.categories_json) as Category[];
  }
  ensureFlipbookSettingsDefaults(fb);
  return fb;
}

export class FlipbookRepo {
  async list(
    db: PgExecutor,
    opts: FlipbookListOptions
  ): Promise<{ items: Flipbook[]; total: number }> {
    const statusFilter = opts.status.trim().toLowerCase();
    const search = opts.search.trim().toLowerCase();
    const rawCol = opts.collectionId.trim();
    const colFilter = rawCol.toLowerCase() === 'all' ? '' : rawCol;
    const catFilter = isUUID(opts.categoryId.trim()) ? opts.categoryId.trim() : '';
    const maxRows = opts.limit > 0 ? Math.min(opts.limit, 200) : 200;
    const page = Math.max(opts.page, 1);
    const offsetRows = opts.limit > 0 ? (page - 1) * maxRows : 0;

    const params: Array<string | number | boolean | null> = [];
    const addParam = (val: string | number | boolean | null, cast: string): string => {
      params.push(val);
      return `$${params.length}::${cast}`;
    };

    const conds = ['deleted_at IS NULL'];
    if (opts.mine && opts.userId) {
      const u = addParam(opts.userId, 'text');
      conds.push(
        `(user_id = ${u} OR workspace_id IN (SELECT workspace_id FROM public.workspace_members WHERE user_id = ${u} AND status = 'active'))`
      );
    } else if (opts.userId) {
      const u = addParam(opts.userId, 'text');
      conds.push(
        `(visibility = 'public' OR user_id = ${u} OR workspace_id IN (SELECT workspace_id FROM public.workspace_members WHERE user_id = ${u} AND status = 'active'))`
      );
    } else {
      conds.push("visibility = 'public'");
    }

    if (statusFilter && statusFilter !== 'all') {
      const s = addParam(statusFilter, 'text');
      conds.push(`(lower(visibility) = ${s} OR lower(publish_status) = ${s})`);
    }
    if (search) {
      const q = addParam(search, 'text');
      conds.push(
        `(COALESCE(title,'') ILIKE '%' || ${q} || '%' OR COALESCE(description,'') ILIKE '%' || ${q} || '%')`
      );
    }
    if (colFilter === 'unfiled') {
      conds.push('collection_id IS NULL');
    } else if (colFilter && isUUID(colFilter)) {
      const c = addParam(colFilter, 'uuid');
      conds.push(`collection_id = ${c}`);
    }
    if (catFilter) {
      const cat = addParam(catFilter, 'uuid');
      conds.push(
        `EXISTS (SELECT 1 FROM public.ebook_categories ec WHERE ec.ebook_id = flipbooks.id AND ec.category_id = ${cat})`
      );
    }

    const limitParam = addParam(maxRows, 'int');
    const offsetParam = addParam(offsetRows, 'int');

    const query = `
      SELECT id::text AS id, COALESCE(user_id,'') AS user_id, COALESCE(workspace_id::text,'') AS workspace_id,
             org_id::text AS org_id, collection_id::text AS collection_id, COALESCE(slug,'') AS slug,
             COALESCE(title,'Untitled Flipbook') AS title, COALESCE(subtitle,'') AS subtitle,
             COALESCE(description,'') AS description, storage_path, thumbnail_url,
             manifest_url, r2_prefix, COALESCE(processing_status,'ready') AS processing_status,
             CASE
               WHEN jsonb_typeof(page_manifest) = 'array' AND jsonb_array_length(page_manifest) > 0 THEN jsonb_array_length(page_manifest)
               WHEN pg_column_size(pages) < 65536 AND jsonb_typeof(pages) = 'array' THEN jsonb_array_length(pages)
               ELSE 0
             END AS page_count,
             COALESCE(settings,'{}'::jsonb) AS settings, COALESCE(style_config,'{}'::jsonb) AS style_config,
             COALESCE(visibility,'private') AS visibility, COALESCE(publish_status,'draft') AS publish_status,
             COALESCE(access_mode,'public_link') AS access_mode,
             COALESCE(allowed_embed_origins,'{}'::text[]) AS allowed_embed_origins,
             COALESCE(password_protected,false) AS password_protected,
             NOT COALESCE(disable_download,false) AS allow_download,
             NOT COALESCE(disable_print,false) AS allow_print,
             COALESCE(size_bytes,0) AS size_bytes,
             COALESCE(views_count,views,0) AS views_count,
             COALESCE(version,1) AS version,
             COALESCE(created_at, now()) AS created_at,
             COALESCE(updated_at, now()) AS updated_at,
             COUNT(*) OVER()::int AS total_count,
             COALESCE((
               SELECT jsonb_agg(jsonb_build_object('id', c.id::text, 'name', c.name, 'slug', c.slug, 'color', c.color) ORDER BY lower(c.name) ASC)
               FROM public.ebook_categories ec
               JOIN public.categories c ON c.id = ec.category_id
               WHERE ec.ebook_id = flipbooks.id
             ), '[]'::jsonb) AS categories_json
      FROM public.flipbooks
      WHERE ${conds.join(' AND ')}
      ORDER BY created_at DESC
      LIMIT ${limitParam} OFFSET ${offsetParam}
    `;

    try {
      const rows = (await db.unsafe(query, params)) as unknown as FlipbookRow[];
      const items = rows.map((row) => mapFlipbookRow(row, true));
      const total = rows[0] ? Number(rows[0].total_count ?? items.length) : 0;
      return { items, total };
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async verifyOwnerId(db: PgExecutor, idOrSlug: string, userId: string): Promise<string> {
    const clean = idOrSlug.trim();
    if (!clean) throw notFound('Flipbook not found.');
    try {
      const rows = isUUID(clean)
        ? ((await db`
            SELECT id::text AS id, COALESCE(user_id,'') AS user_id
            FROM public.flipbooks
            WHERE deleted_at IS NULL AND id = ${clean}::uuid
            LIMIT 1
          `) as unknown as Array<{ id: string; user_id: string }>)
        : ((await db`
            SELECT id::text AS id, COALESCE(user_id,'') AS user_id
            FROM public.flipbooks
            WHERE deleted_at IS NULL AND slug = ${clean}
            LIMIT 1
          `) as unknown as Array<{ id: string; user_id: string }>);
      const row = rows[0];
      if (!row || row.user_id !== userId) {
        throw notFound('Flipbook not found.');
      }
      return row.id;
    } catch (err) {
      throw mapPostgresError(err, 'Flipbook not found.');
    }
  }

  async getByIdOrSlugWithSecret(
    db: PgExecutor,
    idOrSlug: string
  ): Promise<FlipbookWithSecret> {
    const clean = idOrSlug.trim();
    if (!clean) throw notFound('Flipbook not found.');
    try {
      const rows = isUUID(clean)
        ? ((await db`
            SELECT id::text AS id, COALESCE(user_id,'') AS user_id, COALESCE(workspace_id::text,'') AS workspace_id,
                   org_id::text AS org_id, collection_id::text AS collection_id, COALESCE(slug,'') AS slug,
                   title, COALESCE(subtitle,'') AS subtitle, COALESCE(description,'') AS description,
                   storage_path, thumbnail_url, manifest_url, r2_prefix,
                   COALESCE(processing_status,'ready') AS processing_status,
                   COALESCE(pages,'[]'::jsonb) AS pages, COALESCE(page_manifest,'[]'::jsonb) AS page_manifest,
                   COALESCE(settings,'{}'::jsonb) AS settings, COALESCE(style_config,'{}'::jsonb) AS style_config,
                   COALESCE(lead_form_config,'{}'::jsonb) AS lead_form_config,
                   COALESCE(reader_input_config,'{}'::jsonb) AS reader_input_config,
                   COALESCE(visibility,'private') AS visibility, COALESCE(publish_status,'draft') AS publish_status,
                   COALESCE(access_mode,'public_link') AS access_mode,
                   COALESCE(allowed_embed_origins,'{}'::text[]) AS allowed_embed_origins,
                   COALESCE(passcode_hash,'') AS passcode_hash,
                   COALESCE(password_protected,false) AS password_protected,
                   NOT COALESCE(disable_download,false) AS allow_download,
                   NOT COALESCE(disable_print,false) AS allow_print,
                   COALESCE(size_bytes,0) AS size_bytes,
                   COALESCE(views_count,views,0) AS views_count,
                   COALESCE(version,1) AS version,
                   created_at, updated_at
            FROM public.flipbooks
            WHERE deleted_at IS NULL AND id = ${clean}::uuid
            LIMIT 1
          `) as unknown as FlipbookRow[])
        : ((await db`
            SELECT id::text AS id, COALESCE(user_id,'') AS user_id, COALESCE(workspace_id::text,'') AS workspace_id,
                   org_id::text AS org_id, collection_id::text AS collection_id, COALESCE(slug,'') AS slug,
                   title, COALESCE(subtitle,'') AS subtitle, COALESCE(description,'') AS description,
                   storage_path, thumbnail_url, manifest_url, r2_prefix,
                   COALESCE(processing_status,'ready') AS processing_status,
                   COALESCE(pages,'[]'::jsonb) AS pages, COALESCE(page_manifest,'[]'::jsonb) AS page_manifest,
                   COALESCE(settings,'{}'::jsonb) AS settings, COALESCE(style_config,'{}'::jsonb) AS style_config,
                   COALESCE(lead_form_config,'{}'::jsonb) AS lead_form_config,
                   COALESCE(reader_input_config,'{}'::jsonb) AS reader_input_config,
                   COALESCE(visibility,'private') AS visibility, COALESCE(publish_status,'draft') AS publish_status,
                   COALESCE(access_mode,'public_link') AS access_mode,
                   COALESCE(allowed_embed_origins,'{}'::text[]) AS allowed_embed_origins,
                   COALESCE(passcode_hash,'') AS passcode_hash,
                   COALESCE(password_protected,false) AS password_protected,
                   NOT COALESCE(disable_download,false) AS allow_download,
                   NOT COALESCE(disable_print,false) AS allow_print,
                   COALESCE(size_bytes,0) AS size_bytes,
                   COALESCE(views_count,views,0) AS views_count,
                   COALESCE(version,1) AS version,
                   created_at, updated_at
            FROM public.flipbooks
            WHERE deleted_at IS NULL AND slug = ${clean}
            LIMIT 1
          `) as unknown as FlipbookRow[]);
      const row = rows[0];
      if (!row) throw notFound('Flipbook not found.');
      return {
        flipbook: mapFlipbookRow(row, false),
        passwordHash: row.passcode_hash || ''
      };
    } catch (err) {
      throw mapPostgresError(err, 'Flipbook not found.');
    }
  }

  async getByIdOrSlug(db: PgExecutor, idOrSlug: string): Promise<Flipbook> {
    const res = await this.getByIdOrSlugWithSecret(db, idOrSlug);
    return res.flipbook;
  }

  async enforceFreeQuota(tx: PgExecutor, userId: string, orgId: string): Promise<void> {
    if (orgId) return;
    await tx`SELECT pg_advisory_xact_lock(hashtext(${userId}))`;
    const planRows = (await tx`
      SELECT COALESCE(plan_tier, 'free') AS plan_tier
      FROM public.profiles
      WHERE id = ${userId}
      LIMIT 1
    `) as unknown as Array<{ plan_tier: string }>;
    const countRows = (await tx`
      SELECT COUNT(*)::int AS active_count
      FROM public.flipbooks
      WHERE user_id = ${userId} AND deleted_at IS NULL
    `) as unknown as Array<{ active_count: number }>;
    const plan = planRows[0]?.plan_tier ?? 'free';
    const activeCount = Number(countRows[0]?.active_count ?? 0);
    if (plan === 'free' && activeCount >= 3) {
      throw forbidden(
        ErrorCodes.PlanUpgrade,
        'Free plan limit of 3 books reached. Please upgrade to Standard or Enterprise.'
      );
    }
  }

  async create(
    db: PgExecutor,
    input: Flipbook,
    passwordHash = ''
  ): Promise<Flipbook> {
    const fb = normalizeFlipbook({ ...input });
    const createdBy = fb.createdBy || fb.userId || '';
    const wsId = fb.workspaceId || '';
    const orgId = fb.orgId ?? null;
    const collectionId = fb.collectionId && isUUID(fb.collectionId) ? fb.collectionId : null;
    try {
      await db`
        INSERT INTO public.flipbooks (
          id, user_id, workspace_id, org_id, collection_id, created_by, slug, title, subtitle, description,
          storage_path, thumbnail_url, manifest_url, r2_prefix, processing_status,
          pages, page_manifest, settings, style_config, lead_form_config, reader_input_config,
          visibility, publish_status, access_mode, allowed_embed_origins,
          passcode_hash, password_protected, disable_download, disable_print, size_bytes, views, views_count,
          created_at, updated_at
        ) VALUES (
          ${fb.id}::uuid,
          ${fb.userId || ''},
          COALESCE(NULLIF(${wsId}, '')::uuid, (SELECT id FROM public.workspaces WHERE owner_user_id = ${fb.userId || ''} AND type = 'personal' AND deleted_at IS NULL LIMIT 1)),
          ${orgId},
          ${collectionId}::uuid,
          ${createdBy},
          ${fb.slug},
          ${fb.title},
          ${fb.subtitle ?? ''},
          ${fb.description ?? ''},
          ${fb.storagePath ?? null},
          ${fb.thumbnailUrl ?? null},
          ${fb.manifestUrl ?? null},
          ${fb.r2Prefix ?? null},
          ${fb.processingStatus ?? 'ready'},
          ${JSON.stringify(fb.pages)}::jsonb,
          ${JSON.stringify(fb.pageManifest ?? [])}::jsonb,
          ${JSON.stringify(fb.settings)}::jsonb,
          ${JSON.stringify(fb.styleConfig ?? {})}::jsonb,
          ${JSON.stringify(fb.leadFormConfig ?? {})}::jsonb,
          ${JSON.stringify(fb.readerInputConfig ?? {})}::jsonb,
          ${fb.visibility},
          ${fb.publishStatus ?? 'draft'},
          ${fb.accessMode ?? 'public_link'},
          ${toPgTextArray(fb.allowedEmbedOrigins)}::text[],
          NULLIF(${passwordHash}, ''),
          ${fb.passwordProtected},
          ${!fb.allowDownload},
          ${!fb.allowPrint},
          ${Math.max(0, fb.sizeBytes)},
          ${fb.views},
          ${fb.viewsCount},
          ${fb.createdAt}::timestamptz,
          ${fb.updatedAt}::timestamptz
        )
        ON CONFLICT (id) DO UPDATE SET
          slug = EXCLUDED.slug,
          title = EXCLUDED.title,
          subtitle = EXCLUDED.subtitle,
          description = EXCLUDED.description,
          storage_path = EXCLUDED.storage_path,
          thumbnail_url = EXCLUDED.thumbnail_url,
          manifest_url = EXCLUDED.manifest_url,
          r2_prefix = EXCLUDED.r2_prefix,
          processing_status = EXCLUDED.processing_status,
          pages = EXCLUDED.pages,
          page_manifest = EXCLUDED.page_manifest,
          settings = EXCLUDED.settings,
          style_config = EXCLUDED.style_config,
          lead_form_config = EXCLUDED.lead_form_config,
          reader_input_config = EXCLUDED.reader_input_config,
          visibility = EXCLUDED.visibility,
          publish_status = EXCLUDED.publish_status,
          access_mode = EXCLUDED.access_mode,
          allowed_embed_origins = EXCLUDED.allowed_embed_origins,
          passcode_hash = EXCLUDED.passcode_hash,
          password_protected = EXCLUDED.password_protected,
          disable_download = EXCLUDED.disable_download,
          disable_print = EXCLUDED.disable_print,
          size_bytes = EXCLUDED.size_bytes,
          views = EXCLUDED.views,
          views_count = EXCLUDED.views_count,
          collection_id = COALESCE(EXCLUDED.collection_id, public.flipbooks.collection_id),
          version = public.flipbooks.version + 1,
          updated_at = EXCLUDED.updated_at
      `;
      return fb;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async updateVersioned(
    db: PgExecutor,
    idOrSlug: string,
    userId: string,
    expectedVersion: number,
    mutate: (fb: Flipbook, currentPasswordHash: string) => { passwordHash?: string } | void
  ): Promise<Flipbook> {
    const current = await this.getByIdOrSlugWithSecret(db, idOrSlug);
    if (current.flipbook.userId !== userId) {
      throw notFound('Flipbook not found.');
    }
    const prevVer = Math.max(1, current.flipbook.version);
    if (expectedVersion > 0 && prevVer !== expectedVersion) {
      throw staleVersion(
        'This flipbook was modified elsewhere. Review latest changes before saving.',
        prevVer
      );
    }
    const draft = structuredClone(current.flipbook);
    const mutation = mutate(draft, current.passwordHash);
    const nextPasswordHash =
      mutation && mutation.passwordHash !== undefined ? mutation.passwordHash : current.passwordHash;
    draft.version = prevVer + 1;
    normalizeFlipbook(draft);

    try {
      const res = await db`
        UPDATE public.flipbooks SET
          slug = ${draft.slug},
          title = ${draft.title},
          subtitle = ${draft.subtitle ?? ''},
          description = ${draft.description ?? ''},
          storage_path = ${draft.storagePath ?? null},
          thumbnail_url = ${draft.thumbnailUrl ?? null},
          manifest_url = ${draft.manifestUrl ?? null},
          r2_prefix = ${draft.r2Prefix ?? null},
          processing_status = ${draft.processingStatus ?? 'ready'},
          pages = ${JSON.stringify(draft.pages)}::jsonb,
          page_manifest = ${JSON.stringify(draft.pageManifest ?? [])}::jsonb,
          settings = ${JSON.stringify(draft.settings)}::jsonb,
          style_config = ${JSON.stringify(draft.styleConfig ?? {})}::jsonb,
          lead_form_config = ${JSON.stringify(draft.leadFormConfig ?? {})}::jsonb,
          reader_input_config = ${JSON.stringify(draft.readerInputConfig ?? {})}::jsonb,
          visibility = ${draft.visibility},
          publish_status = ${draft.publishStatus ?? 'draft'},
          access_mode = ${draft.accessMode ?? 'public_link'},
          allowed_embed_origins = ${toPgTextArray(draft.allowedEmbedOrigins)}::text[],
          passcode_hash = NULLIF(${nextPasswordHash}, ''),
          password_protected = ${draft.passwordProtected},
          disable_download = ${!draft.allowDownload},
          disable_print = ${!draft.allowPrint},
          size_bytes = ${Math.max(0, draft.sizeBytes)},
          views = ${draft.views},
          views_count = ${draft.viewsCount},
          version = ${draft.version},
          updated_at = ${draft.updatedAt}::timestamptz,
          collection_id = ${draft.collectionId && isUUID(draft.collectionId) ? draft.collectionId : null}::uuid
        WHERE id = ${draft.id}::uuid AND deleted_at IS NULL AND version = ${prevVer}
      `;
      if ((res as unknown as { count: number }).count === 0) {
        const verRows = (await db`
          SELECT COALESCE(version, 1) AS version
          FROM public.flipbooks
          WHERE id = ${draft.id}::uuid AND deleted_at IS NULL
          LIMIT 1
        `) as unknown as Array<{ version: number }>;
        if (!verRows[0]) throw notFound('Flipbook not found.');
        throw staleVersion(
          'This flipbook was modified elsewhere. Review latest changes before saving.',
          Number(verRows[0].version)
        );
      }
      return draft;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async updatePublishSettings(
    db: PgExecutor,
    idOrSlug: string,
    userId: string,
    patch: PublishSettingsPatch
  ): Promise<Flipbook> {
    const clean = idOrSlug.trim();
    if (!clean) throw notFound('Flipbook not found.');
    const titleVal = patch.title !== undefined && patch.title.trim() ? patch.title.trim() : null;
    try {
      const rows = isUUID(clean)
        ? ((await db`
            UPDATE public.flipbooks SET
              title = COALESCE(${titleVal}, title),
              subtitle = COALESCE(${patch.subtitle ?? null}, subtitle),
              description = COALESCE(${patch.description ?? null}, description),
              visibility = COALESCE(${patch.visibility ?? null}, visibility),
              publish_status = COALESCE(${patch.publishStatus ?? null}, publish_status),
              disable_download = CASE WHEN ${patch.allowDownload ?? null}::boolean IS NULL THEN disable_download ELSE NOT ${patch.allowDownload ?? null}::boolean END,
              disable_print = CASE WHEN ${patch.allowPrint ?? null}::boolean IS NULL THEN disable_print ELSE NOT ${patch.allowPrint ?? null}::boolean END,
              allowed_embed_origins = COALESCE(${patch.allowedEmbedOrigins !== undefined ? toPgTextArray(patch.allowedEmbedOrigins) : null}::text[], allowed_embed_origins),
              version = COALESCE(version, 1) + 1,
              updated_at = now()
            WHERE deleted_at IS NULL AND user_id = ${userId} AND id = ${clean}::uuid
            RETURNING id::text AS id, COALESCE(user_id,'') AS user_id, COALESCE(workspace_id::text,'') AS workspace_id,
                      org_id::text AS org_id, collection_id::text AS collection_id, COALESCE(slug,'') AS slug,
                      COALESCE(title,'Untitled Flipbook') AS title, COALESCE(subtitle,'') AS subtitle,
                      COALESCE(description,'') AS description, storage_path, thumbnail_url,
                      manifest_url, r2_prefix, COALESCE(processing_status,'ready') AS processing_status,
                      COALESCE((SELECT jsonb_agg(jsonb_build_object('pageNumber', COALESCE((p->>'pageNumber')::int, 1))) FROM jsonb_array_elements(COALESCE(pages,'[]'::jsonb)) AS p),'[]'::jsonb) AS pages,
                      '[]'::jsonb AS page_manifest,
                      COALESCE(settings,'{}'::jsonb) AS settings, COALESCE(style_config,'{}'::jsonb) AS style_config,
                      COALESCE(lead_form_config,'{}'::jsonb) AS lead_form_config,
                      COALESCE(reader_input_config,'{}'::jsonb) AS reader_input_config,
                      COALESCE(visibility,'private') AS visibility, COALESCE(publish_status,'draft') AS publish_status,
                      COALESCE(access_mode,'public_link') AS access_mode,
                      COALESCE(allowed_embed_origins,'{}'::text[]) AS allowed_embed_origins,
                      COALESCE(password_protected,false) AS password_protected,
                      NOT COALESCE(disable_download,false) AS allow_download,
                      NOT COALESCE(disable_print,false) AS allow_print,
                      COALESCE(size_bytes,0) AS size_bytes,
                      COALESCE(views_count,views,0) AS views_count,
                      COALESCE(version,1) AS version,
                      COALESCE(created_at, now()) AS created_at,
                      COALESCE(updated_at, now()) AS updated_at
          `) as unknown as FlipbookRow[])
        : ((await db`
            UPDATE public.flipbooks SET
              title = COALESCE(${titleVal}, title),
              subtitle = COALESCE(${patch.subtitle ?? null}, subtitle),
              description = COALESCE(${patch.description ?? null}, description),
              visibility = COALESCE(${patch.visibility ?? null}, visibility),
              publish_status = COALESCE(${patch.publishStatus ?? null}, publish_status),
              disable_download = CASE WHEN ${patch.allowDownload ?? null}::boolean IS NULL THEN disable_download ELSE NOT ${patch.allowDownload ?? null}::boolean END,
              disable_print = CASE WHEN ${patch.allowPrint ?? null}::boolean IS NULL THEN disable_print ELSE NOT ${patch.allowPrint ?? null}::boolean END,
              allowed_embed_origins = COALESCE(${patch.allowedEmbedOrigins !== undefined ? toPgTextArray(patch.allowedEmbedOrigins) : null}::text[], allowed_embed_origins),
              version = COALESCE(version, 1) + 1,
              updated_at = now()
            WHERE deleted_at IS NULL AND user_id = ${userId} AND slug = ${clean}
            RETURNING id::text AS id, COALESCE(user_id,'') AS user_id, COALESCE(workspace_id::text,'') AS workspace_id,
                      org_id::text AS org_id, collection_id::text AS collection_id, COALESCE(slug,'') AS slug,
                      COALESCE(title,'Untitled Flipbook') AS title, COALESCE(subtitle,'') AS subtitle,
                      COALESCE(description,'') AS description, storage_path, thumbnail_url,
                      manifest_url, r2_prefix, COALESCE(processing_status,'ready') AS processing_status,
                      COALESCE((SELECT jsonb_agg(jsonb_build_object('pageNumber', COALESCE((p->>'pageNumber')::int, 1))) FROM jsonb_array_elements(COALESCE(pages,'[]'::jsonb)) AS p),'[]'::jsonb) AS pages,
                      '[]'::jsonb AS page_manifest,
                      COALESCE(settings,'{}'::jsonb) AS settings, COALESCE(style_config,'{}'::jsonb) AS style_config,
                      COALESCE(lead_form_config,'{}'::jsonb) AS lead_form_config,
                      COALESCE(reader_input_config,'{}'::jsonb) AS reader_input_config,
                      COALESCE(visibility,'private') AS visibility, COALESCE(publish_status,'draft') AS publish_status,
                      COALESCE(access_mode,'public_link') AS access_mode,
                      COALESCE(allowed_embed_origins,'{}'::text[]) AS allowed_embed_origins,
                      COALESCE(password_protected,false) AS password_protected,
                      NOT COALESCE(disable_download,false) AS allow_download,
                      NOT COALESCE(disable_print,false) AS allow_print,
                      COALESCE(size_bytes,0) AS size_bytes,
                      COALESCE(views_count,views,0) AS views_count,
                      COALESCE(version,1) AS version,
                      COALESCE(created_at, now()) AS created_at,
                      COALESCE(updated_at, now()) AS updated_at
          `) as unknown as FlipbookRow[]);
      const row = rows[0];
      if (!row) throw notFound('Flipbook not found.');
      const fb = mapFlipbookRow(row, false);
      const nav = getOrInitMap(fb.settings, 'navigation');
      if (patch.allowDownload !== undefined) nav.allowDownload = fb.allowDownload;
      if (patch.allowPrint !== undefined) nav.allowPrint = fb.allowPrint;
      if (patch.allowAiAssistant !== undefined) fb.allowAiAssistant = patch.allowAiAssistant;
      return fb;
    } catch (err) {
      throw mapPostgresError(err, 'Flipbook not found.');
    }
  }

  async softDelete(db: PgExecutor, idOrSlug: string, userId: string): Promise<DeletedFlipbookRef> {
    const existing = await this.getByIdOrSlug(db, idOrSlug);
    if (existing.userId !== userId) {
      throw notFound('Flipbook not found.');
    }
    try {
      await db`
        UPDATE public.flipbooks
        SET deleted_at = now(), updated_at = now()
        WHERE id = ${existing.id}::uuid AND deleted_at IS NULL
      `;
      return { id: existing.id, r2Prefix: existing.r2Prefix ?? null, orgId: existing.orgId ?? null };
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async bulkSoftDelete(
    db: PgExecutor,
    ids: string[],
    userId: string
  ): Promise<DeletedFlipbookRef[]> {
    const validIds = ids.filter((id) => isUUID(id));
    if (validIds.length === 0) return [];
    try {
      const rows = (await db`
        UPDATE public.flipbooks
        SET deleted_at = now(), updated_at = now()
        WHERE id = ANY(${toPgUuidArray(validIds)}::uuid[]) AND user_id = ${userId} AND deleted_at IS NULL
        RETURNING id::text AS id, r2_prefix, org_id::text AS org_id
      `) as unknown as Array<{ id: string; r2_prefix: string | null; org_id: string | null }>;
      return rows.map((r) => ({ id: r.id, r2Prefix: r.r2_prefix, orgId: r.org_id }));
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async duplicate(tx: PgExecutor, idOrSlug: string, userId: string): Promise<Flipbook> {
    const orig = await this.getByIdOrSlug(tx, idOrSlug);
    if (orig.userId !== userId) {
      throw notFound('Flipbook not found.');
    }
    await this.enforceFreeQuota(tx, userId, orig.workspaceId || '');
    const copy: Flipbook = {
      ...structuredClone(orig),
      id: newUUIDv4(),
      title: `${orig.title} (Copy)`,
      slug: slugify(`${orig.title} (Copy)`, 'flipbook'),
      views: 0,
      viewsCount: 0,
      passwordProtected: false,
      version: 1,
      deletedAt: null,
      createdAt: '',
      updatedAt: ''
    };
    return this.create(tx, copy, '');
  }

  async listLeads(db: PgExecutor, ebookId: string): Promise<Array<Record<string, unknown>>> {
    try {
      const rows = (await db`
        SELECT id::text AS id, ebook_id::text AS ebook_id, name, email, company, payload, created_at
        FROM public.flipbook_leads
        WHERE ebook_id = ${ebookId}::uuid
        ORDER BY created_at DESC
        LIMIT 500
      `) as unknown as Array<{
        id: string;
        ebook_id: string;
        name: string | null;
        email: string | null;
        company: string | null;
        payload: unknown;
        created_at: Date | string;
      }>;
      return rows.map((r) => ({
        ...parseObject(r.payload),
        id: r.id,
        flipbookId: r.ebook_id,
        ...(r.name ? { name: r.name } : {}),
        ...(r.email ? { email: r.email } : {}),
        ...(r.company ? { company: r.company } : {}),
        createdAt: toIso(r.created_at)
      }));
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async resolveShareFlipbookId(db: PgExecutor, shareToken: string): Promise<string> {
    try {
      const rows = (await db`
        SELECT sl.flipbook_id::text AS flipbook_id
        FROM public.share_links sl
        JOIN public.flipbooks f ON f.id = sl.flipbook_id
        WHERE sl.token = ${shareToken} AND sl.revoked_at IS NULL AND f.deleted_at IS NULL
        LIMIT 1
      `) as unknown as Array<{ flipbook_id: string }>;
      const id = rows[0]?.flipbook_id;
      if (!id) throw notFound('Share link not found.');
      return id;
    } catch (err) {
      throw mapPostgresError(err, 'Share link not found.');
    }
  }

  async insertLead(
    db: PgExecutor,
    ebookId: string,
    body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const id = newUUIDv4();
    const createdAt = new Date().toISOString();
    const record: Record<string, unknown> = {
      ...body,
      id,
      flipbookId: ebookId,
      createdAt
    };
    const name = typeof body.name === 'string' ? body.name.trim() : typeof body.fullName === 'string' ? body.fullName.trim() : '';
    const email = typeof body.email === 'string' ? body.email.trim() : '';
    const company = typeof body.company === 'string' ? body.company.trim() : '';
    try {
      await db`
        INSERT INTO public.flipbook_leads (id, ebook_id, workspace_id, name, email, company, payload, created_at)
        VALUES (
          ${id}::uuid, ${ebookId}::uuid,
          (SELECT workspace_id FROM public.flipbooks WHERE id = ${ebookId}::uuid LIMIT 1),
          NULLIF(${name}, ''), NULLIF(${email}, ''), NULLIF(${company}, ''),
          ${JSON.stringify(record)}::jsonb, ${createdAt}::timestamptz
        )
        ON CONFLICT (id) DO NOTHING
      `;
      return record;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async listReaderInputs(db: PgExecutor, ebookId: string): Promise<Array<Record<string, unknown>>> {
    try {
      const rows = (await db`
        SELECT id::text AS id, ebook_id::text AS ebook_id, page_number, payload, created_at
        FROM public.flipbook_reader_inputs
        WHERE ebook_id = ${ebookId}::uuid
        ORDER BY created_at DESC
        LIMIT 200
      `) as unknown as Array<{
        id: string;
        ebook_id: string;
        page_number: number;
        payload: unknown;
        created_at: Date | string;
      }>;
      return rows.map((r) => ({
        ...parseObject(r.payload),
        id: r.id,
        ebookId: r.ebook_id,
        pageNumber: r.page_number,
        createdAt: toIso(r.created_at)
      }));
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async insertReaderInput(
    db: PgExecutor,
    ebookId: string,
    body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const id = newUUIDv4();
    const createdAt = new Date().toISOString();
    const rawPage = Number(body.pageNumber ?? 1);
    const pageNumber = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
    const record: Record<string, unknown> = {
      ...body,
      id,
      ebookId,
      pageNumber,
      createdAt
    };
    try {
      await db`
        INSERT INTO public.flipbook_reader_inputs (id, ebook_id, workspace_id, page_number, payload, created_at)
        VALUES (
          ${id}::uuid, ${ebookId}::uuid,
          (SELECT workspace_id FROM public.flipbooks WHERE id = ${ebookId}::uuid LIMIT 1),
          ${pageNumber}, ${JSON.stringify(record)}::jsonb, ${createdAt}::timestamptz
        )
      `;
      return record;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async listInteractions(db: PgExecutor, ebookId: string): Promise<Array<Record<string, unknown>>> {
    try {
      const rows = (await db`
        SELECT id::text AS id, ebook_id::text AS ebook_id, page_number, type, payload, created_at, updated_at
        FROM public.flipbook_interactions
        WHERE ebook_id = ${ebookId}::uuid
        ORDER BY page_number ASC, created_at ASC
      `) as unknown as Array<{
        id: string;
        ebook_id: string;
        page_number: number;
        type: string;
        payload: unknown;
        created_at: Date | string;
        updated_at: Date | string;
      }>;
      return rows.map((r) => ({
        ...parseObject(r.payload),
        id: r.id,
        ebookId: r.ebook_id,
        pageNumber: r.page_number,
        type: r.type,
        createdAt: toIso(r.created_at),
        updatedAt: toIso(r.updated_at)
      }));
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async createInteraction(
    db: PgExecutor,
    ebookId: string,
    body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const id = newUUIDv4();
    const now = new Date().toISOString();
    const rawPage = Number(body.pageNumber ?? 1);
    const pageNumber = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
    const type = typeof body.type === 'string' && body.type.trim() ? body.type.trim() : 'hotspot';
    const record: Record<string, unknown> = {
      ...body,
      id,
      ebookId,
      pageNumber,
      type,
      createdAt: now,
      updatedAt: now
    };
    try {
      await db`
        INSERT INTO public.flipbook_interactions (id, ebook_id, workspace_id, page_number, type, payload, created_at, updated_at)
        VALUES (
          ${id}::uuid, ${ebookId}::uuid,
          (SELECT workspace_id FROM public.flipbooks WHERE id = ${ebookId}::uuid LIMIT 1),
          ${pageNumber}, ${type},
          ${JSON.stringify(record)}::jsonb, ${now}::timestamptz, ${now}::timestamptz
        )
      `;
      return record;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async updateInteraction(
    db: PgExecutor,
    ebookId: string,
    interactionId: string,
    patch: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    if (!isUUID(interactionId)) throw badRequest('Invalid interaction ID.');
    try {
      const existingRows = (await db`
        SELECT id::text AS id, page_number, type, payload, created_at
        FROM public.flipbook_interactions
        WHERE id = ${interactionId}::uuid AND ebook_id = ${ebookId}::uuid
        LIMIT 1
      `) as unknown as Array<{
        id: string;
        page_number: number;
        type: string;
        payload: unknown;
        created_at: Date | string;
      }>;
      const existing = existingRows[0];
      if (!existing) throw notFound('Interaction not found.');
      const merged: Record<string, unknown> = { ...parseObject(existing.payload) };
      for (const [k, v] of Object.entries(patch)) {
        if (k === 'id' || k === 'ebookId' || k === 'createdAt') continue;
        merged[k] = v;
      }
      const nextPage =
        typeof merged.pageNumber === 'number' && merged.pageNumber >= 1
          ? Math.floor(merged.pageNumber)
          : existing.page_number;
      const nextType =
        typeof merged.type === 'string' && merged.type.trim() ? merged.type.trim() : existing.type;
      const now = new Date().toISOString();
      merged.id = existing.id;
      merged.ebookId = ebookId;
      merged.pageNumber = nextPage;
      merged.type = nextType;
      merged.createdAt = toIso(existing.created_at);
      merged.updatedAt = now;
      await db`
        UPDATE public.flipbook_interactions
        SET page_number = ${nextPage},
            type = ${nextType},
            payload = ${JSON.stringify(merged)}::jsonb,
            updated_at = ${now}::timestamptz
        WHERE id = ${interactionId}::uuid AND ebook_id = ${ebookId}::uuid
      `;
      return merged;
    } catch (err) {
      throw mapPostgresError(err, 'Interaction not found.');
    }
  }

  async deleteInteraction(db: PgExecutor, ebookId: string, interactionId: string): Promise<void> {
    if (!isUUID(interactionId)) throw badRequest('Invalid interaction ID.');
    try {
      await db`
        DELETE FROM public.flipbook_interactions
        WHERE id = ${interactionId}::uuid AND ebook_id = ${ebookId}::uuid
      `;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async getReaderState(
    db: PgExecutor,
    userId: string,
    flipbookId: string
  ): Promise<{ currentPage: number; bookmarks: number[] }> {
    if (!userId || !isUUID(flipbookId)) {
      return { currentPage: 1, bookmarks: [] };
    }
    try {
      const rows = (await db`
        SELECT bookmarks, last_page
        FROM public.reader_states
        WHERE user_id = ${userId} AND flipbook_id = ${flipbookId}::uuid
        LIMIT 1
      `) as unknown as Array<{ bookmarks: number[] | null; last_page: number }>;
      const row = rows[0];
      if (!row) return { currentPage: 1, bookmarks: [] };
      return {
        currentPage: Math.max(1, Number(row.last_page ?? 1)),
        bookmarks: Array.isArray(row.bookmarks) ? row.bookmarks.map(Number) : []
      };
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async upsertReaderState(
    db: PgExecutor,
    userId: string,
    flipbookId: string,
    currentPage: number,
    bookmarks: number[]
  ): Promise<{ currentPage: number; bookmarks: number[] }> {
    if (!isUUID(flipbookId)) throw badRequest('Invalid flipbook ID.');
    const safePage = Math.max(1, Math.floor(currentPage));
    const safeBookmarks = bookmarks
      .map((b) => Math.floor(Number(b)))
      .filter((b) => Number.isFinite(b) && b >= 1)
      .slice(0, 500);
    try {
      await db`
        INSERT INTO public.reader_states (user_id, flipbook_id, bookmarks, last_page, updated_at)
        VALUES (${userId}, ${flipbookId}::uuid, ${toPgIntArray(safeBookmarks)}::int[], ${safePage}, now())
        ON CONFLICT (user_id, flipbook_id) DO UPDATE SET
          bookmarks = EXCLUDED.bookmarks,
          last_page = EXCLUDED.last_page,
          updated_at = now()
      `;
      return { currentPage: safePage, bookmarks: safeBookmarks };
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw mapPostgresError(err);
    }
  }
}
