import { ErrorCodes } from '../apperr/codes';
import { AppError, badRequest, forbidden, notFound, validationError } from '../apperr/error';
import type { Collection, Flipbook } from '../domain/flipbook';
import {
  isValidShareAccessMode,
  isValidShareResourceType,
  ShareAccessModes,
  ShareResourceTypes,
  type ShareAccessMode,
  type ShareLink,
  type ShareQuotaInfo,
  type ShareResolution,
  type ShareResourceType
} from '../domain/sharing';
import {
  FREE_DAILY_SHARE_LIMIT,
  Plans,
  Roles,
  STANDARD_DAILY_SHARE_LIMIT,
  type Plan,
  type Role
} from '../domain/user';
import { mapPostgresError } from '../platform/postgres/errorMap';
import { toPgTextArray, type PgExecutor } from '../platform/postgres/tx';
import { hashPasscode, isUUID, newUUIDv4, normalizeOrigin, randomHex, verifyPasscode } from '../util/crypto';

export interface CreateShareInput {
  userId: string;
  orgId: string;
  resourceType: ShareResourceType;
  resourceId: string;
  label: string;
  accessMode: ShareAccessMode;
  passcode: string;
  allowDownload: boolean;
  allowPrint: boolean;
  allowEmbed: boolean;
  allowedEmbedOrigins?: string[];
  includeSubfolders: boolean;
  chapterStartPage?: number | null;
  chapterEndPage?: number | null;
  allowedEmails?: string[];
  expiresAt?: string | null;
  maxViews?: number | null;
}

export interface UpdateShareInput {
  label?: string;
  accessMode?: ShareAccessMode;
  passcode?: string;
  allowDownload?: boolean;
  allowPrint?: boolean;
  allowEmbed?: boolean;
  allowedEmbedOrigins?: string[];
  hasAllowedEmbedOrigins?: boolean;
  allowedEmails?: string[];
  hasAllowedEmails?: boolean;
  includeSubfolders?: boolean;
  expiresAt?: string | null;
  clearExpiresAt?: boolean;
  maxViews?: number | null;
  clearMaxViews?: boolean;
}

export interface AccessGrant {
  id: string;
  flipbookId: string;
  grantedBy: string;
  email: string;
  role: string;
  createdAt: string;
}

interface ShareLinkRow {
  id: string;
  token: string;
  resource_type: string;
  resource_id: string;
  created_by?: string;
  organization_id: string | null;
  label: string;
  access_mode: string;
  passcode_hash?: string | null;
  has_passcode?: boolean;
  allow_download: boolean;
  allow_print: boolean;
  allow_embed: boolean;
  allowed_embed_origins: string[] | null;
  include_subfolders: boolean;
  chapter_start_page: number | null;
  chapter_end_page: number | null;
  allowed_emails: string[] | null;
  expires_at: Date | string | null;
  max_views: number | null;
  view_count: number;
  last_accessed_at: Date | string | null;
  revoked_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function mapShareLink(row: ShareLinkRow): ShareLink {
  return {
    id: row.id,
    token: row.token,
    resourceType: row.resource_type as ShareResourceType,
    resourceId: row.resource_id,
    organizationId: row.organization_id,
    label: row.label,
    accessMode: row.access_mode as ShareAccessMode,
    hasPasscode:
      row.has_passcode !== undefined ? Boolean(row.has_passcode) : Boolean(row.passcode_hash),
    allowDownload: Boolean(row.allow_download),
    allowPrint: Boolean(row.allow_print),
    allowEmbed: Boolean(row.allow_embed),
    allowedEmbedOrigins: Array.isArray(row.allowed_embed_origins) ? row.allowed_embed_origins : [],
    includeSubfolders: Boolean(row.include_subfolders),
    chapterStartPage: row.chapter_start_page,
    chapterEndPage: row.chapter_end_page,
    allowedEmails: Array.isArray(row.allowed_emails) ? row.allowed_emails : [],
    expiresAt: row.expires_at ? toIso(row.expires_at) : null,
    maxViews: row.max_views,
    viewCount: Number(row.view_count ?? 0),
    lastAccessedAt: row.last_accessed_at ? toIso(row.last_accessed_at) : null,
    revokedAt: row.revoked_at ? toIso(row.revoked_at) : null,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at)
  };
}

export function normalizeEmailList(emails?: string[]): string[] {
  if (!emails || emails.length === 0) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of emails) {
    const clean = raw.trim().toLowerCase();
    if (!clean || !clean.includes('@') || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

export function normalizeOriginList(origins?: string[]): string[] {
  if (!origins || origins.length === 0) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of origins) {
    const norm = normalizeOrigin(raw);
    if (!norm || seen.has(norm)) continue;
    seen.add(norm);
    out.push(norm);
  }
  return out;
}

export function buildShareQuotaInfo(plan: Plan, usedToday: number): ShareQuotaInfo {
  const now = new Date();
  const nextUtc = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0, 0)
  );
  let dailyLimit: number | null = null;
  if (plan === Plans.Standard) dailyLimit = STANDARD_DAILY_SHARE_LIMIT;
  else if (plan === Plans.Free) dailyLimit = 0;
  return {
    usedToday,
    dailyLimit,
    resetsAtUtc: nextUtc.toISOString()
  };
}

export class SharingRepo {
  async resolvePlanAndRole(
    db: PgExecutor,
    userId: string,
    orgId: string
  ): Promise<{ plan: Plan; role: Role; isSuspended: boolean }> {
    try {
      if (orgId) {
        if (!isUUID(orgId)) throw badRequest('Invalid organization ID.');
        const rows = (await db`
          SELECT COALESCE(p.plan_tier, 'free') AS plan_tier,
                 COALESCE(p.is_suspended, false) AS is_suspended,
                 wm.role AS member_role,
                 wm.status AS member_status
          FROM public.profiles p
          LEFT JOIN public.workspace_members wm
            ON wm.workspace_id = ${orgId}::uuid AND wm.user_id = p.id
          WHERE p.id = ${userId}
          LIMIT 1
        `) as unknown as Array<{
          plan_tier: string;
          is_suspended: boolean;
          member_role: string | null;
          member_status: string | null;
        }>;
        const row = rows[0];
        if (!row || !row.member_role) {
          throw forbidden(
            ErrorCodes.ForbiddenWorkspace,
            'You are not a member of this organization.'
          );
        }
        if (row.member_status !== 'active') {
          throw forbidden(
            ErrorCodes.MemberSuspended,
            'Your organization membership is suspended.'
          );
        }
        return {
          plan: row.plan_tier as Plan,
          role: row.member_role as Role,
          isSuspended: Boolean(row.is_suspended)
        };
      }

      const rows = (await db`
        SELECT COALESCE(plan_tier, 'free') AS plan_tier,
               COALESCE(role, 'viewer') AS role,
               COALESCE(is_suspended, false) AS is_suspended
        FROM public.profiles
        WHERE id = ${userId}
        LIMIT 1
      `) as unknown as Array<{ plan_tier: string; role: string; is_suspended: boolean }>;
      if (!rows[0]) {
        return { plan: Plans.Free, role: Roles.Viewer, isSuspended: false };
      }
      return {
        plan: rows[0].plan_tier as Plan,
        role: rows[0].role as Role,
        isSuspended: Boolean(rows[0].is_suspended)
      };
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async sharesUsedToday(db: PgExecutor, userId: string): Promise<number> {
    try {
      const rows = (await db`
        SELECT COALESCE(share_count, 0)::int AS cnt
        FROM public.share_daily_quotas
        WHERE user_id = ${userId} AND utc_date = (NOW() AT TIME ZONE 'UTC')::DATE
        LIMIT 1
      `) as unknown as Array<{ cnt: number }>;
      return Number(rows[0]?.cnt ?? 0);
    } catch {
      return 0;
    }
  }

  private async verifyResourceOwnership(
    db: PgExecutor,
    userId: string,
    orgId: string,
    resourceType: ShareResourceType,
    resourceId: string
  ): Promise<{ publishStatus?: string; visibility?: string }> {
    if (!isUUID(resourceId)) throw badRequest('Invalid resource ID.');
    if (resourceType === ShareResourceTypes.Collection) {
      const rows = (await db`
        SELECT id::text AS id
        FROM public.collections
        WHERE id = ${resourceId}::uuid AND (
          (${orgId} <> '' AND organization_id = NULLIF(${orgId}, '')::uuid)
          OR (${orgId} = '' AND user_id = ${userId} AND organization_id IS NULL)
        )
        LIMIT 1
      `) as unknown as Array<{ id: string }>;
      if (!rows[0]) throw notFound('Folder not found.');
      return {};
    }

    const rows = (await db`
      SELECT id::text AS id, COALESCE(user_id, '') AS user_id,
             COALESCE(publish_status, 'draft') AS publish_status,
             COALESCE(visibility, 'private') AS visibility
      FROM public.flipbooks
      WHERE id = ${resourceId}::uuid AND deleted_at IS NULL
      LIMIT 1
    `) as unknown as Array<{ id: string; user_id: string; publish_status: string; visibility: string }>;
    const row = rows[0];
    if (!row || (row.user_id !== userId && !orgId)) {
      throw notFound('Flipbook not found.');
    }
    return { publishStatus: row.publish_status, visibility: row.visibility };
  }

  async listForResourceWithQuota(
    db: PgExecutor,
    userId: string,
    orgId: string,
    resourceType: string,
    resourceId: string
  ): Promise<{ shareLinks: ShareLink[]; shareQuota: ShareQuotaInfo }> {
    try {
      const [usedToday, planInfo, rows] = await Promise.all([
        this.sharesUsedToday(db, userId),
        this.resolvePlanAndRole(db, userId, orgId).catch(() => ({
          plan: Plans.Free as Plan,
          role: Roles.Viewer as Role,
          isSuspended: false
        })),
        db`
          SELECT id::text AS id, token, resource_type, resource_id, organization_id::text AS organization_id,
                 label, access_mode, (passcode_hash IS NOT NULL AND passcode_hash <> '') AS has_passcode,
                 allow_download, allow_print, COALESCE(allow_embed, false) AS allow_embed,
                 COALESCE(allowed_embed_origins, '{}'::text[]) AS allowed_embed_origins,
                 include_subfolders, chapter_start_page, chapter_end_page,
                 COALESCE(allowed_emails, '{}'::text[]) AS allowed_emails,
                 expires_at, max_views, view_count, last_accessed_at, revoked_at, created_at, updated_at
          FROM public.share_links
          WHERE revoked_at IS NULL
            AND (${resourceType} = '' OR resource_type = ${resourceType})
            AND (${resourceId} = '' OR resource_id = ${resourceId})
            AND (
              created_by = ${userId}
              OR (${orgId} <> '' AND organization_id = NULLIF(${orgId}, '')::uuid AND EXISTS (
                SELECT 1 FROM public.workspace_members m
                WHERE m.workspace_id = NULLIF(${orgId}, '')::uuid AND m.user_id = ${userId} AND m.status = 'active'
              ))
            )
          ORDER BY created_at DESC
        ` as unknown as Promise<ShareLinkRow[]>
      ]);
      return {
        shareLinks: rows.map(mapShareLink),
        shareQuota: buildShareQuotaInfo(planInfo.plan, usedToday)
      };
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async create(tx: PgExecutor, input: CreateShareInput): Promise<ShareLink> {
    if (!isValidShareResourceType(input.resourceType)) {
      throw validationError('Invalid resourceType.');
    }
    const accessMode = input.accessMode || ShareAccessModes.Public;
    if (!isValidShareAccessMode(accessMode)) {
      throw validationError('Invalid accessMode.');
    }
    if (accessMode === ShareAccessModes.Passcode && input.passcode.length < 6) {
      throw validationError('Passcode must be at least 6 characters.', [
        { field: 'passcode', code: 'OUT_OF_RANGE', message: 'minimum length is 6' }
      ]);
    }
    if (input.passcode && input.passcode.length < 6) {
      throw validationError('Passcode must be at least 6 characters.', [
        { field: 'passcode', code: 'OUT_OF_RANGE', message: 'minimum length is 6' }
      ]);
    }
    if (input.resourceType === ShareResourceTypes.Chapter) {
      if (
        !input.chapterStartPage ||
        !input.chapterEndPage ||
        input.chapterStartPage < 1 ||
        input.chapterEndPage < input.chapterStartPage
      ) {
        throw validationError(
          'Valid chapterStartPage and chapterEndPage are required for chapter shares.'
        );
      }
    }

    const { plan, role, isSuspended } = await this.resolvePlanAndRole(tx, input.userId, input.orgId);
    if (isSuspended) throw forbidden(ErrorCodes.AccountSuspended, 'Account is suspended.');
    if (role === Roles.Viewer) {
      throw forbidden(ErrorCodes.Forbidden, 'Viewers do not have permission to share.');
    }
    if (plan === Plans.Free && accessMode === ShareAccessModes.InviteOnly) {
      throw forbidden(
        ErrorCodes.PlanUpgrade,
        'Invite-only sharing requires Standard or Enterprise plan.'
      );
    }
    if (accessMode === ShareAccessModes.OrgOnly && plan !== Plans.Enterprise) {
      throw forbidden(
        ErrorCodes.PlanUpgrade,
        'Organization-only sharing requires an Enterprise plan.'
      );
    }

    const allowedEmails = normalizeEmailList(input.allowedEmails);
    const allowedEmbedOrigins = normalizeOriginList(input.allowedEmbedOrigins);
    if (plan === Plans.Free && allowedEmbedOrigins.length > 3) {
      throw forbidden(
        ErrorCodes.PlanUpgrade,
        'Free plan allows up to 3 embed origins. Upgrade to Standard or Enterprise for unlimited origins.'
      );
    }

    const ownership = await this.verifyResourceOwnership(
      tx,
      input.userId,
      input.orgId,
      input.resourceType,
      input.resourceId
    );
    if (
      (input.resourceType === ShareResourceTypes.Ebook ||
        input.resourceType === ShareResourceTypes.Chapter) &&
      (ownership.publishStatus === 'draft' || ownership.visibility === 'private')
    ) {
      throw validationError('Publish this ebook before creating an external share link.');
    }

    const dailyLimit =
      plan === Plans.Free
        ? FREE_DAILY_SHARE_LIMIT
        : plan === Plans.Standard
          ? STANDARD_DAILY_SHARE_LIMIT
          : 0;
    const quotaMeta = buildShareQuotaInfo(plan, dailyLimit);
    if (dailyLimit > 0) {
      const qRows = (await tx`
        INSERT INTO public.share_daily_quotas (user_id, utc_date, share_count)
        VALUES (${input.userId}, (NOW() AT TIME ZONE 'UTC')::DATE, 1)
        ON CONFLICT (user_id, utc_date) DO UPDATE
        SET share_count = public.share_daily_quotas.share_count + 1
        WHERE public.share_daily_quotas.share_count < ${dailyLimit}
        RETURNING share_count
      `) as unknown as Array<{ share_count: number }>;
      if (!qRows[0]) {
        throw forbidden(
          ErrorCodes.QuotaExceeded,
          `Daily share limit (${dailyLimit}/day) reached on ${plan} plan.`
        ).withMeta('limit', dailyLimit)
          .withMeta('usedToday', dailyLimit)
          .withMeta('resetsAtUtc', quotaMeta.resetsAtUtc);
      }
    }

    const passHash = input.passcode ? await hashPasscode(input.passcode) : '';
    const token = `shr_${randomHex(12)}`;
    const label = input.label.trim() || 'Shared Link';
    const flipbookId =
      input.resourceType === ShareResourceTypes.Ebook ||
      input.resourceType === ShareResourceTypes.Chapter
        ? input.resourceId
        : null;

    try {
      const inserted = (await tx`
        INSERT INTO public.share_links (
          flipbook_id, resource_type, resource_id, created_by, organization_id, workspace_id,
          token, label, access_mode, passcode_hash, allow_download, allow_print,
          allow_embed, allowed_embed_origins, include_subfolders, chapter_start_page,
          chapter_end_page, allowed_emails, expires_at, max_views
        ) VALUES (
          ${flipbookId}::uuid, ${input.resourceType}, ${input.resourceId}, ${input.userId},
          NULLIF(${input.orgId}, '')::uuid,
          COALESCE(
            NULLIF(${input.orgId}, '')::uuid,
            (SELECT workspace_id FROM public.flipbooks WHERE id = ${flipbookId}::uuid LIMIT 1),
            (SELECT id FROM public.workspaces WHERE owner_user_id = ${input.userId} AND type = 'personal' AND deleted_at IS NULL LIMIT 1)
          ),
          ${token}, ${label}, ${accessMode},
          NULLIF(${passHash}, ''), ${input.allowDownload}, ${input.allowPrint},
          ${input.allowEmbed}, ${toPgTextArray(allowedEmbedOrigins)}::text[], ${input.includeSubfolders},
          ${input.chapterStartPage ?? null}, ${input.chapterEndPage ?? null},
          ${toPgTextArray(allowedEmails)}::text[], ${input.expiresAt ?? null}::timestamptz,
          ${input.maxViews ?? null}
        )
        RETURNING id::text AS id, token, resource_type, resource_id, organization_id::text AS organization_id,
                  label, access_mode, (passcode_hash IS NOT NULL AND passcode_hash <> '') AS has_passcode,
                  allow_download, allow_print, COALESCE(allow_embed, false) AS allow_embed,
                  COALESCE(allowed_embed_origins, '{}'::text[]) AS allowed_embed_origins,
                  include_subfolders, chapter_start_page, chapter_end_page,
                  COALESCE(allowed_emails, '{}'::text[]) AS allowed_emails,
                  expires_at, max_views, view_count, last_accessed_at, revoked_at, created_at, updated_at
      `) as unknown as ShareLinkRow[];
      const created = mapShareLink(inserted[0]);
      if (allowedEmails.length > 0) {
        await tx`
          INSERT INTO public.share_link_invites (share_link_id, email)
          SELECT ${created.id}::uuid, unnest(${toPgTextArray(allowedEmails)}::text[])
          ON CONFLICT (share_link_id, email) DO NOTHING
        `;
      }
      return created;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  private async getOwnedLink(
    db: PgExecutor,
    userId: string,
    orgId: string,
    linkId: string
  ): Promise<ShareLinkRow> {
    if (!isUUID(linkId)) throw badRequest('Invalid share link ID.');
    const rows = (await db`
      SELECT id::text AS id, token, resource_type, resource_id, organization_id::text AS organization_id,
             label, access_mode, COALESCE(passcode_hash, '') AS passcode_hash,
             allow_download, allow_print, COALESCE(allow_embed, false) AS allow_embed,
             COALESCE(allowed_embed_origins, '{}'::text[]) AS allowed_embed_origins,
             include_subfolders, chapter_start_page, chapter_end_page,
             COALESCE(allowed_emails, '{}'::text[]) AS allowed_emails,
             expires_at, max_views, view_count, last_accessed_at, revoked_at, created_at, updated_at
      FROM public.share_links
      WHERE id = ${linkId}::uuid AND revoked_at IS NULL AND (
        created_by = ${userId}
        OR (${orgId} <> '' AND organization_id = NULLIF(${orgId}, '')::uuid AND EXISTS (
          SELECT 1 FROM public.workspace_members m
          WHERE m.workspace_id = NULLIF(${orgId}, '')::uuid AND m.user_id = ${userId} AND m.status = 'active'
        ))
      )
      LIMIT 1
    `) as unknown as ShareLinkRow[];
    if (!rows[0]) throw notFound('Share link not found.');
    return rows[0];
  }

  async update(
    tx: PgExecutor,
    userId: string,
    orgId: string,
    linkId: string,
    patch: UpdateShareInput
  ): Promise<{ shareLink: ShareLink; oldToken: string }> {
    const existing = await this.getOwnedLink(tx, userId, orgId, linkId);
    const { plan, role, isSuspended } = await this.resolvePlanAndRole(tx, userId, orgId);
    if (isSuspended) throw forbidden(ErrorCodes.AccountSuspended, 'Account is suspended.');
    if (role === Roles.Viewer) {
      throw forbidden(ErrorCodes.Forbidden, 'Viewers do not have permission to edit share links.');
    }

    const label = patch.label !== undefined ? patch.label.trim() || existing.label : existing.label;
    const accessMode = patch.accessMode ?? (existing.access_mode as ShareAccessMode);
    if (!isValidShareAccessMode(accessMode)) throw validationError('Invalid accessMode.');
    if (accessMode === ShareAccessModes.OrgOnly && plan !== Plans.Enterprise) {
      throw forbidden(
        ErrorCodes.PlanUpgrade,
        'Organization-only sharing requires an Enterprise plan.'
      );
    }

    let passHash = existing.passcode_hash ?? '';
    if (patch.passcode !== undefined) {
      if (patch.passcode === '') {
        passHash = '';
      } else {
        if (patch.passcode.length < 6) {
          throw validationError('Passcode must be at least 6 characters.');
        }
        passHash = await hashPasscode(patch.passcode);
      }
    }

    const allowedEmails = patch.hasAllowedEmails
      ? normalizeEmailList(patch.allowedEmails)
      : Array.isArray(existing.allowed_emails)
        ? existing.allowed_emails
        : [];
    const allowedEmbedOrigins = patch.hasAllowedEmbedOrigins
      ? normalizeOriginList(patch.allowedEmbedOrigins)
      : Array.isArray(existing.allowed_embed_origins)
        ? existing.allowed_embed_origins
        : [];
    if (patch.hasAllowedEmbedOrigins && allowedEmbedOrigins.length > 0 && plan !== Plans.Enterprise) {
      throw forbidden(
        ErrorCodes.PlanUpgrade,
        'Allowed embed domain locking requires an Enterprise plan.'
      );
    }

    const allowDownload = patch.allowDownload ?? Boolean(existing.allow_download);
    const allowPrint = patch.allowPrint ?? Boolean(existing.allow_print);
    const allowEmbed = patch.allowEmbed ?? Boolean(existing.allow_embed);
    const includeSubfolders = patch.includeSubfolders ?? Boolean(existing.include_subfolders);
    const expiresAt = patch.clearExpiresAt
      ? null
      : patch.expiresAt !== undefined
        ? patch.expiresAt
        : existing.expires_at
          ? toIso(existing.expires_at)
          : null;
    const maxViews = patch.clearMaxViews
      ? null
      : patch.maxViews !== undefined
        ? patch.maxViews
        : existing.max_views;

    try {
      const updatedRows = (await tx`
        UPDATE public.share_links
        SET label = ${label}, access_mode = ${accessMode}, passcode_hash = NULLIF(${passHash}, ''),
            allow_download = ${allowDownload}, allow_print = ${allowPrint}, allow_embed = ${allowEmbed},
            allowed_embed_origins = ${toPgTextArray(allowedEmbedOrigins)}::text[],
            allowed_emails = ${toPgTextArray(allowedEmails)}::text[],
            include_subfolders = ${includeSubfolders},
            expires_at = ${expiresAt}::timestamptz,
            max_views = ${maxViews},
            updated_at = now()
        WHERE id = ${linkId}::uuid
        RETURNING id::text AS id, token, resource_type, resource_id, organization_id::text AS organization_id,
                  label, access_mode, (passcode_hash IS NOT NULL AND passcode_hash <> '') AS has_passcode,
                  allow_download, allow_print, COALESCE(allow_embed, false) AS allow_embed,
                  COALESCE(allowed_embed_origins, '{}'::text[]) AS allowed_embed_origins,
                  include_subfolders, chapter_start_page, chapter_end_page,
                  COALESCE(allowed_emails, '{}'::text[]) AS allowed_emails,
                  expires_at, max_views, view_count, last_accessed_at, revoked_at, created_at, updated_at
      `) as unknown as ShareLinkRow[];
      if (patch.hasAllowedEmails) {
        await tx`DELETE FROM public.share_link_invites WHERE share_link_id = ${linkId}::uuid`;
        if (allowedEmails.length > 0) {
          await tx`
            INSERT INTO public.share_link_invites (share_link_id, email)
            SELECT ${linkId}::uuid, unnest(${toPgTextArray(allowedEmails)}::text[])
            ON CONFLICT (share_link_id, email) DO NOTHING
          `;
        }
      }
      return { shareLink: mapShareLink(updatedRows[0]), oldToken: existing.token };
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async revoke(tx: PgExecutor, userId: string, orgId: string, linkId: string): Promise<string> {
    const existing = await this.getOwnedLink(tx, userId, orgId, linkId);
    try {
      await tx`
        UPDATE public.share_links
        SET revoked_at = now(), updated_at = now()
        WHERE id = ${linkId}::uuid
      `;
      return existing.token;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async rotate(
    tx: PgExecutor,
    userId: string,
    orgId: string,
    linkId: string
  ): Promise<{ shareLink: ShareLink; oldToken: string }> {
    const existing = await this.getOwnedLink(tx, userId, orgId, linkId);
    const newToken = `shr_${randomHex(12)}`;
    try {
      const rows = (await tx`
        UPDATE public.share_links
        SET token = ${newToken}, updated_at = now()
        WHERE id = ${linkId}::uuid
        RETURNING id::text AS id, token, resource_type, resource_id, organization_id::text AS organization_id,
                  label, access_mode, (passcode_hash IS NOT NULL AND passcode_hash <> '') AS has_passcode,
                  allow_download, allow_print, COALESCE(allow_embed, false) AS allow_embed,
                  COALESCE(allowed_embed_origins, '{}'::text[]) AS allowed_embed_origins,
                  include_subfolders, chapter_start_page, chapter_end_page,
                  COALESCE(allowed_emails, '{}'::text[]) AS allowed_emails,
                  expires_at, max_views, view_count, last_accessed_at, revoked_at, created_at, updated_at
      `) as unknown as ShareLinkRow[];
      return { shareLink: mapShareLink(rows[0]), oldToken: existing.token };
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async addInvite(
    tx: PgExecutor,
    userId: string,
    orgId: string,
    linkId: string,
    email: string
  ): Promise<{ shareLink: ShareLink; oldToken: string }> {
    const clean = email.trim().toLowerCase();
    if (!clean || !clean.includes('@')) {
      throw validationError('Valid email address is required.');
    }
    const existing = await this.getOwnedLink(tx, userId, orgId, linkId);
    const next = [...(existing.allowed_emails ?? []), clean];
    return this.update(tx, userId, orgId, linkId, {
      allowedEmails: next,
      hasAllowedEmails: true
    });
  }

  async removeInvite(
    tx: PgExecutor,
    userId: string,
    orgId: string,
    linkId: string,
    email: string
  ): Promise<{ shareLink: ShareLink; oldToken: string }> {
    const clean = email.trim().toLowerCase();
    const existing = await this.getOwnedLink(tx, userId, orgId, linkId);
    const filtered = (existing.allowed_emails ?? []).filter(
      (entry) => entry.trim().toLowerCase() !== clean
    );
    return this.update(tx, userId, orgId, linkId, {
      allowedEmails: filtered,
      hasAllowedEmails: true
    });
  }

  async unlock(db: PgExecutor, token: string, passcode: string): Promise<ShareLink> {
    try {
      const rows = (await db`
        SELECT id::text AS id, token, resource_type, resource_id, organization_id::text AS organization_id,
               label, access_mode, COALESCE(passcode_hash, '') AS passcode_hash,
               allow_download, allow_print, COALESCE(allow_embed, false) AS allow_embed,
               COALESCE(allowed_embed_origins, '{}'::text[]) AS allowed_embed_origins,
               include_subfolders, chapter_start_page, chapter_end_page,
               COALESCE(allowed_emails, '{}'::text[]) AS allowed_emails,
               expires_at, max_views, view_count, last_accessed_at, revoked_at, created_at, updated_at
        FROM public.share_links
        WHERE token = ${token} AND revoked_at IS NULL
        LIMIT 1
      `) as unknown as ShareLinkRow[];
      const row = rows[0];
      if (!row) throw notFound('Share link not found.');
      const hash = row.passcode_hash ?? '';
      if (!hash || !(await verifyPasscode(passcode, hash))) {
        throw new AppError({
          status: 401,
          code: ErrorCodes.InvalidPasscode,
          message: 'Incorrect passcode.'
        });
      }
      return mapShareLink(row);
    } catch (err) {
      throw mapPostgresError(err, 'Share link not found.');
    }
  }

  async resolve(
    db: PgExecutor,
    params: {
      token: string;
      callerUserId?: string;
      callerEmail?: string;
      passcodeVerified: boolean;
      incrementViews?: boolean;
    }
  ): Promise<ShareResolution> {
    try {
      const rows = (await db`
        SELECT id::text AS id, token, resource_type, resource_id, organization_id::text AS organization_id,
               label, access_mode, COALESCE(passcode_hash, '') AS passcode_hash,
               allow_download, allow_print, COALESCE(allow_embed, false) AS allow_embed,
               COALESCE(allowed_embed_origins, '{}'::text[]) AS allowed_embed_origins,
               include_subfolders, chapter_start_page, chapter_end_page,
               COALESCE(allowed_emails, '{}'::text[]) AS allowed_emails,
               expires_at, max_views, view_count, last_accessed_at, revoked_at, created_at, updated_at
        FROM public.share_links
        WHERE token = ${params.token}
        LIMIT 1
      `) as unknown as ShareLinkRow[];
      const row = rows[0];
      if (!row) throw notFound('Share link not found.');
      const link = mapShareLink(row);

      if (link.revokedAt) {
        throw new AppError({
          status: 410,
          code: ErrorCodes.NotFound,
          message: 'Share link has been revoked.'
        });
      }
      if (link.expiresAt && Date.now() > new Date(link.expiresAt).getTime()) {
        throw new AppError({
          status: 410,
          code: ErrorCodes.NotFound,
          message: 'Share link has expired.'
        });
      }
      if (link.maxViews !== null && link.maxViews !== undefined && link.viewCount >= link.maxViews) {
        throw new AppError({
          status: 410,
          code: ErrorCodes.NotFound,
          message: 'Share link view limit reached.'
        });
      }

      if (link.accessMode === ShareAccessModes.OrgOnly) {
        if (!params.callerUserId) {
          throw new AppError({
            status: 401,
            code: ErrorCodes.Unauthorized,
            message: 'Sign in with an organization account to view this link.'
          });
        }
        if (!link.organizationId) {
          throw forbidden(
            ErrorCodes.ForbiddenWorkspace,
            'You are not an active member of this organization.'
          );
        }
        const memberRows = (await db`
          SELECT EXISTS(
            SELECT 1 FROM public.workspace_members
            WHERE workspace_id = ${link.organizationId}::uuid
              AND user_id = ${params.callerUserId}
              AND status = 'active'
          ) AS ok
        `) as unknown as Array<{ ok: boolean }>;
        if (!memberRows[0]?.ok) {
          throw forbidden(
            ErrorCodes.ForbiddenWorkspace,
            'You are not an active member of this organization.'
          );
        }
      }

      if (link.accessMode === ShareAccessModes.InviteOnly) {
        if (!params.callerEmail) {
          throw new AppError({
            status: 401,
            code: ErrorCodes.Unauthorized,
            message: 'Sign in with an invited email to view this link.'
          });
        }
        const callerNorm = params.callerEmail.trim().toLowerCase();
        const allowed = (link.allowedEmails ?? []).some((e) => e.trim().toLowerCase() === callerNorm);
        if (!allowed) {
          throw forbidden(
            ErrorCodes.Forbidden,
            'Your email is not on the invite list for this link.'
          );
        }
      }

      if (link.hasPasscode && !params.passcodeVerified) {
        return {
          resourceType: link.resourceType,
          requiresPasscode: true,
          shareLink: link
        };
      }

      if (params.incrementViews !== false) {
        const viewRows = (await db`
          UPDATE public.share_links
          SET view_count = view_count + 1, last_accessed_at = now()
          WHERE id = ${link.id}::uuid AND (max_views IS NULL OR view_count < max_views)
          RETURNING view_count
        `) as unknown as Array<{ view_count: number }>;
        if (!viewRows[0]) {
          throw new AppError({
            status: 410,
            code: ErrorCodes.NotFound,
            message: 'Share link view limit reached.'
          });
        }
        link.viewCount = Number(viewRows[0].view_count);
      }

      if (link.resourceType === ShareResourceTypes.Collection) {
        const { collection, books } = await this.resolveCollectionBooks(
          db,
          link.resourceId,
          link.includeSubfolders,
          link.allowDownload,
          link.allowPrint
        );
        return {
          resourceType: link.resourceType,
          requiresPasscode: false,
          shareLink: link,
          collection,
          books
        };
      }

      const flipbookRows = (await db`
        SELECT id::text AS id, COALESCE(slug, '') AS slug, title,
               COALESCE(subtitle, '') AS subtitle, COALESCE(description, '') AS description,
               storage_path, thumbnail_url, manifest_url,
               COALESCE(pages, '[]'::jsonb) AS pages,
               COALESCE(settings, '{}'::jsonb) AS settings,
               COALESCE(style_config, '{}'::jsonb) AS style_config,
               COALESCE(visibility, 'private') AS visibility,
               COALESCE(publish_status, 'draft') AS publish_status,
               COALESCE(password_protected, false) AS password_protected,
               COALESCE(views_count, views, 0) AS views_count,
               COALESCE(version, 1) AS version,
               COALESCE(size_bytes, 0) AS size_bytes,
               created_at, updated_at
        FROM public.flipbooks
        WHERE id = ${link.resourceId}::uuid AND deleted_at IS NULL
        LIMIT 1
      `) as unknown as Array<Record<string, unknown>>;
      const fbRow = flipbookRows[0];
      if (
        !fbRow ||
        fbRow.publish_status === 'draft' ||
        fbRow.visibility === 'private'
      ) {
        throw notFound('Shared ebook is unavailable.');
      }

      let pages = Array.isArray(fbRow.pages) ? (fbRow.pages as unknown[]) : [];
      if (
        link.resourceType === ShareResourceTypes.Chapter &&
        link.chapterStartPage &&
        link.chapterEndPage
      ) {
        const startIdx = Math.max(0, link.chapterStartPage - 1);
        const endIdx = Math.min(pages.length, link.chapterEndPage);
        pages = startIdx < endIdx ? pages.slice(startIdx, endIdx) : [];
      }

      const flipbook: Flipbook = {
        id: String(fbRow.id),
        slug: String(fbRow.slug ?? ''),
        title: String(fbRow.title ?? ''),
        subtitle: String(fbRow.subtitle ?? ''),
        description: String(fbRow.description ?? ''),
        storagePath: (fbRow.storage_path as string | null) ?? null,
        thumbnailUrl: (fbRow.thumbnail_url as string | null) ?? null,
        manifestUrl: (fbRow.manifest_url as string | null) ?? null,
        pages,
        settings: (fbRow.settings as Record<string, unknown>) ?? {},
        styleConfig: (fbRow.style_config as Record<string, unknown>) ?? {},
        visibility: String(fbRow.visibility ?? 'public'),
        publishStatus: String(fbRow.publish_status ?? 'published'),
        passwordProtected: Boolean(fbRow.password_protected),
        allowDownload: link.allowDownload,
        allowPrint: link.allowPrint,
        allowAiAssistant: true,
        sizeBytes: Number(fbRow.size_bytes ?? 0),
        views: Number(fbRow.views_count ?? 0),
        viewsCount: Number(fbRow.views_count ?? 0),
        version: Number(fbRow.version ?? 1),
        createdAt: toIso(fbRow.created_at as Date | string),
        updatedAt: toIso(fbRow.updated_at as Date | string)
      };

      return {
        resourceType: link.resourceType,
        requiresPasscode: false,
        shareLink: link,
        flipbook
      };
    } catch (err) {
      throw mapPostgresError(err, 'Share link not found.');
    }
  }

  private async resolveCollectionBooks(
    db: PgExecutor,
    colId: string,
    includeSubfolders: boolean,
    allowDownload: boolean,
    allowPrint: boolean
  ): Promise<{ collection: Collection; books: Flipbook[] }> {
    const colRows = (await db`
      SELECT id::text AS id, name, color
      FROM public.collections
      WHERE id = ${colId}::uuid
      LIMIT 1
    `) as unknown as Array<{ id: string; name: string; color: string }>;
    if (!colRows[0]) throw notFound('Shared folder not found.');

    const bookRows = (await db`
      WITH RECURSIVE folder_scope AS (
        SELECT id, 1 AS depth FROM public.collections WHERE id = ${colId}::uuid
        UNION ALL
        SELECT c.id, fs.depth + 1
        FROM public.collections c
        JOIN folder_scope fs ON c.parent_id = fs.id
        WHERE ${includeSubfolders}::boolean = true AND fs.depth < 3
      )
      SELECT f.id::text AS id, COALESCE(f.slug,'') AS slug, f.title,
             COALESCE(f.subtitle,'') AS subtitle, COALESCE(f.description,'') AS description,
             f.thumbnail_url, f.manifest_url,
             COALESCE(f.visibility,'public') AS visibility,
             COALESCE(f.publish_status,'published') AS publish_status,
             COALESCE(f.views_count, f.views, 0) AS views_count,
             f.created_at, f.updated_at
      FROM public.flipbooks f
      JOIN folder_scope fs ON f.collection_id = fs.id
      WHERE f.deleted_at IS NULL
        AND COALESCE(f.publish_status, 'published') <> 'draft'
        AND COALESCE(f.visibility, 'public') <> 'private'
      ORDER BY f.created_at DESC
    `) as unknown as Array<Record<string, unknown>>;

    const books: Flipbook[] = bookRows.map((row) => ({
      id: String(row.id),
      slug: String(row.slug ?? ''),
      title: String(row.title ?? ''),
      subtitle: String(row.subtitle ?? ''),
      description: String(row.description ?? ''),
      thumbnailUrl: (row.thumbnail_url as string | null) ?? null,
      manifestUrl: (row.manifest_url as string | null) ?? null,
      pages: [],
      settings: {},
      visibility: String(row.visibility ?? 'public'),
      publishStatus: String(row.publish_status ?? 'published'),
      passwordProtected: false,
      allowDownload,
      allowPrint,
      allowAiAssistant: true,
      sizeBytes: 0,
      views: Number(row.views_count ?? 0),
      viewsCount: Number(row.views_count ?? 0),
      version: 1,
      createdAt: toIso(row.created_at as Date | string),
      updatedAt: toIso(row.updated_at as Date | string)
    }));

    return {
      collection: {
        id: colRows[0].id,
        name: colRows[0].name,
        color: colRows[0].color,
        bookCount: books.length,
        depth: 1,
        createdAt: '',
        updatedAt: ''
      },
      books
    };
  }

  async listGrants(db: PgExecutor, flipbookId: string): Promise<AccessGrant[]> {
    if (!isUUID(flipbookId)) throw badRequest('Invalid flipbook ID.');
    try {
      const rows = (await db`
        SELECT id::text AS id, flipbook_id::text AS flipbook_id, granted_by, email, role, created_at
        FROM public.access_grants
        WHERE flipbook_id = ${flipbookId}::uuid
        ORDER BY created_at DESC
      `) as unknown as Array<{
        id: string;
        flipbook_id: string;
        granted_by: string;
        email: string;
        role: string;
        created_at: Date | string;
      }>;
      return rows.map((r) => ({
        id: r.id,
        flipbookId: r.flipbook_id,
        grantedBy: r.granted_by,
        email: r.email,
        role: r.role,
        createdAt: toIso(r.created_at)
      }));
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async addGrant(
    db: PgExecutor,
    flipbookId: string,
    grantedBy: string,
    email: string,
    role = 'viewer'
  ): Promise<AccessGrant> {
    if (!isUUID(flipbookId)) throw badRequest('Invalid flipbook ID.');
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      throw validationError('Valid email address is required.');
    }
    const id = newUUIDv4();
    try {
      const rows = (await db`
        INSERT INTO public.access_grants (id, flipbook_id, workspace_id, granted_by, email, role)
        VALUES (
          ${id}::uuid, ${flipbookId}::uuid,
          (SELECT workspace_id FROM public.flipbooks WHERE id = ${flipbookId}::uuid LIMIT 1),
          ${grantedBy}, ${cleanEmail}, ${role || 'viewer'}
        )
        RETURNING created_at
      `) as unknown as Array<{ created_at: Date | string }>;
      return {
        id,
        flipbookId,
        grantedBy,
        email: cleanEmail,
        role: role || 'viewer',
        createdAt: rows[0] ? toIso(rows[0].created_at) : new Date().toISOString()
      };
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async deleteGrant(db: PgExecutor, flipbookId: string, grantId: string): Promise<void> {
    if (!isUUID(flipbookId) || !isUUID(grantId)) {
      throw badRequest('Invalid identifier format.');
    }
    try {
      await db`
        DELETE FROM public.access_grants
        WHERE id = ${grantId}::uuid AND flipbook_id = ${flipbookId}::uuid
      `;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
}
