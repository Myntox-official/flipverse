import type { Context } from 'hono';
import { z } from 'zod';
import { ErrorCodes } from '../../apperr/codes';
import { AppError, badRequest, forbidden, notFound, rateLimited, unauthorized } from '../../apperr/error';
import { ShareAccessModes, ShareResourceTypes, type ShareAccessMode, type ShareResolution, type ShareResourceType } from '../../domain/sharing';
import { deleteEdgeCacheKey, readEdgeCacheJson, writeEdgeCacheJson } from '../../platform/cache/edgeCache';
import { requireAuthIdentity } from '../../platform/clerk/verifier';
import { withWorkspaceTx } from '../../platform/postgres/tx';
import { SharingRepo } from '../../repository/sharingRepo';
import { verifyTurnstileToken } from '../../service/turnstileService';
import {
  constantTimeEqual,
  getClientIp,
  hmacSignBase64Url,
  isUUID,
  normalizeOrigin,
  sha256Hex,
  verifyPasscode
} from '../../util/crypto';
import type { AppEnv } from '../context';
import { decodeJson } from '../httpx/decode';
import { checkKvLockout, clearKvLockout, recordKvLockoutFailure } from '../middleware/rateLimit';
import { writeJson, writeNoContent } from '../httpx/respond';

const sharingRepo = new SharingRepo();

const createShareSchema = z.object({
  resourceType: z.string().optional().default('ebook'),
  resourceId: z.string().optional().default(''),
  label: z.string().optional().default(''),
  accessMode: z.string().optional().default('public'),
  passcode: z.string().optional().default(''),
  allowDownload: z.boolean().optional().default(true),
  allowPrint: z.boolean().optional().default(true),
  allowEmbed: z.boolean().optional().default(false),
  allowedEmbedOrigins: z.array(z.string()).optional(),
  includeSubfolders: z.boolean().optional().default(false),
  chapterStartPage: z.number().int().nullable().optional(),
  chapterEndPage: z.number().int().nullable().optional(),
  allowedEmails: z.array(z.string()).optional(),
  expiresInHours: z.number().int().nullable().optional(),
  maxViews: z.number().int().nullable().optional()
});

const updateShareSchema = z.object({
  label: z.string().optional(),
  accessMode: z.string().optional(),
  passcode: z.string().optional(),
  allowDownload: z.boolean().optional(),
  allowPrint: z.boolean().optional(),
  allowEmbed: z.boolean().optional(),
  allowedEmbedOrigins: z.array(z.string()).optional(),
  allowedEmails: z.array(z.string()).optional(),
  includeSubfolders: z.boolean().optional(),
  expiresInHours: z.number().int().nullable().optional(),
  maxViews: z.number().int().nullable().optional()
});

function shareCacheKey(token: string): string {
  return `cache:share:${token}`;
}

function passcodeLockoutKey(c: Context<AppEnv>, target: string): string {
  return `lockout:passcode:${getClientIp(c.req.raw.headers, c.get('config').env === 'production')}:${target}`;
}

export async function computePasscodeFingerprint(passcodeHash?: string): Promise<string> {
  if (!passcodeHash) return 'none';
  const digest = await sha256Hex(passcodeHash);
  return digest.slice(0, 16);
}

export async function signUnlockCookieValue(
  secret: string,
  token: string,
  passcodeHash = '',
  isProduction = false
): Promise<string> {
  if (!secret && isProduction) {
    throw new AppError({
      status: 500,
      code: ErrorCodes.Internal,
      message: 'Share cookie signing secret is not configured.'
    });
  }
  const effectiveSecret = secret || 'dev-ephemeral-share-secret';
  const fingerprint = await computePasscodeFingerprint(passcodeHash);
  return hmacSignBase64Url(`share:${token}:${fingerprint}`, effectiveSecret);
}

function readCookie(headers: Headers, name: string): string {
  const raw = headers.get('cookie') ?? '';
  for (const part of raw.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() === name) {
      return part.slice(eq + 1).trim();
    }
  }
  return '';
}

async function hasValidUnlockCookie(
  c: Context<AppEnv>,
  token: string,
  passcodeHash = ''
): Promise<boolean> {
  const cookieVal = readCookie(c.req.raw.headers, `fv_share_${token}`);
  if (!cookieVal) return false;
  const cfg = c.get('config');
  const expected = await signUnlockCookieValue(
    cfg.shareCookieSecret,
    token,
    passcodeHash,
    cfg.env === 'production'
  );
  return constantTimeEqual(cookieVal, expected);
}

async function setUnlockCookieHeader(
  c: Context<AppEnv>,
  token: string,
  passcodeHash = ''
): Promise<void> {
  const cfg = c.get('config');
  const val = await signUnlockCookieValue(
    cfg.shareCookieSecret,
    token,
    passcodeHash,
    cfg.env === 'production'
  );
  const secure = cfg.env === 'production' ? '; Secure' : '';
  const sameSite = cfg.env === 'production' ? 'None' : 'Lax';
  c.header(
    'Set-Cookie',
    `fv_share_${token}=${val}; Path=/; HttpOnly; SameSite=${sameSite}${secure}; Max-Age=43200`
  );
}

function applyShareSecurityHeaders(c: Context<AppEnv>, res: ShareResolution): ShareResolution {
  const sanitized: ShareResolution = {
    ...res,
    shareLink: {
      ...res.shareLink,
      allowedEmails: undefined
    }
  };
  if (sanitized.shareLink.accessMode !== ShareAccessModes.Public || sanitized.requiresPasscode) {
    c.header('Cache-Control', 'private, no-store, max-age=0');
    c.header('Pragma', 'no-cache');
    c.header('Referrer-Policy', 'no-referrer');
    c.header('X-Robots-Tag', 'noindex, nofollow');
  }
  if (!sanitized.shareLink.allowEmbed) {
    c.header('X-Frame-Options', 'DENY');
    c.header('Content-Security-Policy', "frame-ancestors 'none'");
  } else {
    const safeOrigins: string[] = [];
    for (const raw of sanitized.shareLink.allowedEmbedOrigins ?? []) {
      const norm = normalizeOrigin(raw);
      if (norm) safeOrigins.push(norm);
    }
    const ancestors =
      safeOrigins.length > 0 ? `'self' ${safeOrigins.join(' ')}` : '*';
    c.header('Content-Security-Policy', `frame-ancestors ${ancestors}`);
  }
  return sanitized;
}

export async function handleVerifyTurnstile(c: Context<AppEnv>): Promise<Response> {
  const cfg = c.get('config');
  const body = await decodeJson<{ token?: string }>(c.req.raw, cfg.maxBodyBytes, true);
  const result = await verifyTurnstileToken(
    cfg,
    String(body.token ?? ''),
    getClientIp(c.req.raw.headers, cfg.env === 'production')
  );
  return writeJson(c, 200, result);
}

export async function handleListShares(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const orgId = (c.req.header('x-org-id') ?? '').trim();
  const resourceType = (c.req.query('resourceType') ?? '').trim();
  const resourceId = (c.req.query('resourceId') ?? '').trim();

  const result = await withWorkspaceTx(
    c.get('getSql')(),
    { userId: identity.clerkUserId, workspaceId: orgId || undefined },
    (tx) => sharingRepo.listForResourceWithQuota(tx, identity.clerkUserId, orgId, resourceType, resourceId)
  );
  return writeJson(c, 200, result);
}

export async function handleListFlipbookShareLinks(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const orgId = (c.req.header('x-org-id') ?? '').trim();
  const flipbookId = (c.req.param('id') ?? '').trim();

  const result = await withWorkspaceTx(
    c.get('getSql')(),
    { userId: identity.clerkUserId, workspaceId: orgId || undefined },
    (tx) => sharingRepo.listForResourceWithQuota(tx, identity.clerkUserId, orgId, ShareResourceTypes.Ebook, flipbookId)
  );
  return writeJson(c, 200, { shareLinks: result.shareLinks, shareQuota: result.shareQuota });
}

export async function handleCreateShare(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const orgId = (c.req.header('x-org-id') ?? '').trim();
  const raw = await decodeJson(c.req.raw, c.get('config').maxBodyBytes, true);
  const parsed = createShareSchema.safeParse(raw);
  const body = parsed.success ? parsed.data : createShareSchema.parse({});
  const paramBookId = (c.req.param('id') ?? '').trim();
  const resourceId = body.resourceId.trim() || paramBookId;
  const expiresAt =
    body.expiresInHours && body.expiresInHours > 0
      ? new Date(Date.now() + body.expiresInHours * 3600 * 1000).toISOString()
      : null;

  const shareLink = await withWorkspaceTx(
    c.get('getSql')(),
    { userId: identity.clerkUserId, workspaceId: orgId || undefined },
    (tx) =>
      sharingRepo.create(tx, {
        userId: identity.clerkUserId,
        orgId,
        resourceType: (body.resourceType.trim() || ShareResourceTypes.Ebook) as ShareResourceType,
        resourceId,
        label: body.label,
        accessMode: (body.accessMode.trim() || (body.passcode ? ShareAccessModes.Passcode : ShareAccessModes.Public)) as ShareAccessMode,
        passcode: body.passcode,
        allowDownload: body.allowDownload,
        allowPrint: body.allowPrint,
        allowEmbed: body.allowEmbed,
        allowedEmbedOrigins: body.allowedEmbedOrigins,
        includeSubfolders: body.includeSubfolders,
        chapterStartPage: body.chapterStartPage,
        chapterEndPage: body.chapterEndPage,
        allowedEmails: body.allowedEmails,
        expiresAt,
        maxViews: body.maxViews
      })
  );

  await deleteEdgeCacheKey('share', shareCacheKey(shareLink.token));
  return writeJson(c, 201, {
    shareLink,
    shareToken: shareLink.token,
    shareUrl: `/s/${shareLink.token}`
  });
}

export async function handleUpdateShare(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const orgId = (c.req.header('x-org-id') ?? '').trim();
  const linkId = (c.req.param('linkId') ?? '').trim();
  if (!isUUID(linkId)) throw badRequest('Invalid share link ID.');
  const raw = await decodeJson(c.req.raw, c.get('config').maxBodyBytes, true);
  const parsed = updateShareSchema.safeParse(raw);
  const body = parsed.success ? parsed.data : {};

  let clearExpiresAt = false;
  let expiresAt: string | undefined;
  if (body.expiresInHours !== undefined && body.expiresInHours !== null) {
    if (body.expiresInHours <= 0) clearExpiresAt = true;
    else expiresAt = new Date(Date.now() + body.expiresInHours * 3600 * 1000).toISOString();
  }

  const { shareLink, oldToken } = await withWorkspaceTx(
    c.get('getSql')(),
    { userId: identity.clerkUserId, workspaceId: orgId || undefined },
    (tx) =>
      sharingRepo.update(tx, identity.clerkUserId, orgId, linkId, {
        label: body.label,
        accessMode: body.accessMode ? (body.accessMode.trim() as ShareAccessMode) : undefined,
        passcode: body.passcode,
        allowDownload: body.allowDownload,
        allowPrint: body.allowPrint,
        allowEmbed: body.allowEmbed,
        allowedEmbedOrigins: body.allowedEmbedOrigins,
        hasAllowedEmbedOrigins: body.allowedEmbedOrigins !== undefined,
        allowedEmails: body.allowedEmails,
        hasAllowedEmails: body.allowedEmails !== undefined,
        includeSubfolders: body.includeSubfolders,
        expiresAt,
        clearExpiresAt,
        maxViews: body.maxViews ?? undefined,
        clearMaxViews: body.maxViews !== undefined && body.maxViews !== null && body.maxViews <= 0
      })
  );

  await Promise.all([
    deleteEdgeCacheKey('share', shareCacheKey(oldToken)),
    deleteEdgeCacheKey('share', shareCacheKey(shareLink.token))
  ]);
  return writeJson(c, 200, { shareLink });
}

export async function handleRevokeShare(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const orgId = (c.req.header('x-org-id') ?? '').trim();
  const linkId = (c.req.param('linkId') ?? '').trim();
  if (!isUUID(linkId)) throw badRequest('Invalid share link ID.');

  const revokedToken = await withWorkspaceTx(
    c.get('getSql')(),
    { userId: identity.clerkUserId, workspaceId: orgId || undefined },
    (tx) => sharingRepo.revoke(tx, identity.clerkUserId, orgId, linkId)
  );
  await deleteEdgeCacheKey('share', shareCacheKey(revokedToken));
  return writeJson(c, 200, { revoked: true });
}

export async function handleRotateShare(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const orgId = (c.req.header('x-org-id') ?? '').trim();
  const linkId = (c.req.param('linkId') ?? '').trim();
  if (!isUUID(linkId)) throw badRequest('Invalid share link ID.');

  const { shareLink, oldToken } = await withWorkspaceTx(
    c.get('getSql')(),
    { userId: identity.clerkUserId, workspaceId: orgId || undefined },
    (tx) => sharingRepo.rotate(tx, identity.clerkUserId, orgId, linkId)
  );
  await Promise.all([
    deleteEdgeCacheKey('share', shareCacheKey(oldToken)),
    deleteEdgeCacheKey('share', shareCacheKey(shareLink.token))
  ]);
  return writeJson(c, 200, { shareLink });
}

export async function handleAddShareInvite(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const orgId = (c.req.header('x-org-id') ?? '').trim();
  const linkId = (c.req.param('linkId') ?? '').trim();
  if (!isUUID(linkId)) throw badRequest('Invalid share link ID.');
  const body = await decodeJson<{ email?: string }>(c.req.raw, c.get('config').maxBodyBytes, true);

  const { shareLink, oldToken } = await withWorkspaceTx(
    c.get('getSql')(),
    { userId: identity.clerkUserId, workspaceId: orgId || undefined },
    (tx) => sharingRepo.addInvite(tx, identity.clerkUserId, orgId, linkId, String(body.email ?? ''))
  );
  await deleteEdgeCacheKey('share', shareCacheKey(oldToken));
  return writeJson(c, 200, { shareLink });
}

export async function handleRemoveShareInvite(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const orgId = (c.req.header('x-org-id') ?? '').trim();
  const linkId = (c.req.param('linkId') ?? '').trim();
  const email = (c.req.param('email') ?? '').trim();
  if (!isUUID(linkId)) throw badRequest('Invalid share link ID.');

  const { shareLink, oldToken } = await withWorkspaceTx(
    c.get('getSql')(),
    { userId: identity.clerkUserId, workspaceId: orgId || undefined },
    (tx) => sharingRepo.removeInvite(tx, identity.clerkUserId, orgId, linkId, email)
  );
  await deleteEdgeCacheKey('share', shareCacheKey(oldToken));
  return writeJson(c, 200, { shareLink });
}

export async function handleResolveShare(c: Context<AppEnv>): Promise<Response> {
  const token = (c.req.param('token') ?? c.req.param('shareToken') ?? '').trim();
  const identity = c.get('identity');
  const passcodeVerified = await hasValidUnlockCookie(c, token);

  if (!identity?.clerkUserId && !passcodeVerified) {
    const cached = await readEdgeCacheJson<ShareResolution>('share', shareCacheKey(token));
    if (cached && cached.shareLink.accessMode === ShareAccessModes.Public && !cached.requiresPasscode) {
      return writeJson(c, 200, applyShareSecurityHeaders(c, cached));
    }
  }

  const res = await sharingRepo.resolve(c.get('getSql')(), {
    token,
    callerUserId: identity?.clerkUserId,
    callerEmail: identity?.email,
    passcodeVerified
  });

  const sanitized = applyShareSecurityHeaders(c, res);
  if (sanitized.shareLink.accessMode === ShareAccessModes.Public && !sanitized.requiresPasscode) {
    await writeEdgeCacheJson('share', shareCacheKey(token), sanitized, 30, 60);
  }
  return writeJson(c, 200, sanitized);
}

export async function handleResolveSharePost(c: Context<AppEnv>): Promise<Response> {
  const token = (c.req.param('token') ?? c.req.param('shareToken') ?? '').trim();
  let passcodeVerified = await hasValidUnlockCookie(c, token);

  if (!passcodeVerified) {
    const body = await decodeJson<{ passcode?: string; password?: string }>(
      c.req.raw,
      c.get('config').maxBodyBytes,
      true
    );
    const candidate = body.passcode || body.password || '';
    if (candidate) {
      const lockKey = passcodeLockoutKey(c, token);
      const lock = await checkKvLockout(c.env.CACHE_KV, lockKey, 5);
      if (lock.locked) {
        throw rateLimited(900, 'Too many failed passcode attempts. Please wait 15 minutes and try again.');
      }
      try {
        await sharingRepo.unlock(c.get('getSql')(), token, candidate);
      } catch (err) {
        await recordKvLockoutFailure(c.env.CACHE_KV, lockKey, 900);
        throw err;
      }
      await clearKvLockout(c.env.CACHE_KV, lockKey);
      await setUnlockCookieHeader(c, token);
      passcodeVerified = true;
    }
  }

  const identity = c.get('identity');
  const res = await sharingRepo.resolve(c.get('getSql')(), {
    token,
    callerUserId: identity?.clerkUserId,
    callerEmail: identity?.email,
    passcodeVerified
  });
  if (res.requiresPasscode) {
    throw new AppError({
      status: 401,
      code: ErrorCodes.InvalidPasscode,
      message: 'Passcode required to view this shared publication.'
    });
  }
  return writeJson(c, 200, applyShareSecurityHeaders(c, res));
}

export async function handleUnlockShare(c: Context<AppEnv>): Promise<Response> {
  const token = (c.req.param('token') ?? c.req.param('shareToken') ?? '').trim();
  const body = await decodeJson<{ passcode?: string; password?: string }>(
    c.req.raw,
    c.get('config').maxBodyBytes,
    true
  );
  const candidate = body.passcode || body.password || '';
  const lockKey = passcodeLockoutKey(c, token);
  const lock = await checkKvLockout(c.env.CACHE_KV, lockKey, 5);
  if (lock.locked) {
    throw rateLimited(900, 'Too many failed passcode attempts. Please wait 15 minutes and try again.');
  }

  try {
    await sharingRepo.unlock(c.get('getSql')(), token, candidate);
  } catch (err) {
    await recordKvLockoutFailure(c.env.CACHE_KV, lockKey, 900);
    throw err;
  }

  await clearKvLockout(c.env.CACHE_KV, lockKey);
  await setUnlockCookieHeader(c, token);
  return writeJson(c, 200, { unlocked: true });
}

export async function handleVerifyFlipbookPasscode(c: Context<AppEnv>): Promise<Response> {
  const cfg = c.get('config');
  const flipbookId = (c.req.param('id') ?? '').trim();
  const body = await decodeJson<{
    passcode?: string;
    password?: string;
    turnstileToken?: string;
  }>(c.req.raw, cfg.maxBodyBytes, true);
  const candidate = body.passcode || body.password || '';
  if (!flipbookId || !candidate) {
    throw badRequest('Flipbook ID and passcode are required.');
  }

  const clientIp = getClientIp(c.req.raw.headers, cfg.env === 'production');
  const botCheck = await verifyTurnstileToken(cfg, body.turnstileToken ?? '', clientIp);
  if (!botCheck.success) {
    throw forbidden(ErrorCodes.Forbidden, botCheck.error || 'Bot verification failed.');
  }

  const lockKey = passcodeLockoutKey(c, flipbookId);
  const lock = await checkKvLockout(c.env.CACHE_KV, lockKey, 5);
  if (lock.locked) {
    throw rateLimited(900, 'Too many failed passcode attempts. Please wait 15 minutes and try again.');
  }

  const sql = c.get('getSql')();
  const byId = isUUID(flipbookId);
  const rows = (byId
    ? await sql`
        SELECT id::text AS id, title, COALESCE(description, '') AS description,
               storage_path, COALESCE(pages, '[]'::jsonb) AS pages,
               COALESCE(settings, '{}'::jsonb) AS settings,
               COALESCE(visibility, 'private') AS visibility,
               COALESCE(passcode_hash, '') AS passcode_hash,
               NOT COALESCE(disable_download, false) AS allow_download,
               NOT COALESCE(disable_print, false) AS allow_print
        FROM public.flipbooks
        WHERE id = ${flipbookId}::uuid AND deleted_at IS NULL
        LIMIT 1
      `
    : await sql`
        SELECT id::text AS id, title, COALESCE(description, '') AS description,
               storage_path, COALESCE(pages, '[]'::jsonb) AS pages,
               COALESCE(settings, '{}'::jsonb) AS settings,
               COALESCE(visibility, 'private') AS visibility,
               COALESCE(passcode_hash, '') AS passcode_hash,
               NOT COALESCE(disable_download, false) AS allow_download,
               NOT COALESCE(disable_print, false) AS allow_print
        FROM public.flipbooks
        WHERE slug = ${flipbookId} AND deleted_at IS NULL
        LIMIT 1
      `) as unknown as Array<Record<string, unknown>>;

  const fb = rows[0];
  if (!fb || fb.visibility === 'private') {
    throw notFound('Flipbook unavailable.');
  }

  const storedHash = String(fb.passcode_hash ?? '');
  const valid = storedHash ? await verifyPasscode(candidate, storedHash) : false;
  if (!valid) {
    await recordKvLockoutFailure(c.env.CACHE_KV, lockKey, 900);
    throw unauthorized('Incorrect passcode.');
  }

  await clearKvLockout(c.env.CACHE_KV, lockKey);
  await setUnlockCookieHeader(c, String(fb.id));

  let signedUrl: string | null = null;
  const r2 = c.get('r2');
  const storagePath = typeof fb.storage_path === 'string' ? fb.storage_path.trim() : '';
  if (storagePath && r2.isPresignConfigured() && !storagePath.startsWith('http')) {
    signedUrl = await r2.presignGetObject(storagePath, 300).catch(() => null);
  } else if (storagePath.startsWith('http')) {
    signedUrl = storagePath;
  }

  return writeJson(c, 200, {
    unlocked: true,
    signedUrl,
    expiresInSeconds: 300,
    flipbook: {
      id: fb.id,
      title: fb.title,
      description: fb.description,
      pages: fb.pages,
      settings: fb.settings,
      allowDownload: Boolean(fb.allow_download),
      allowPrint: Boolean(fb.allow_print)
    }
  });
}

export async function handleListGrants(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const flipbookId = (c.req.param('id') ?? '').trim();
  const grants = await withWorkspaceTx(c.get('getSql')(), { userId: identity.clerkUserId }, async (tx) => {
    const owned = (await tx`
      SELECT id::text AS id FROM public.flipbooks
      WHERE id = ${flipbookId}::uuid AND user_id = ${identity.clerkUserId} AND deleted_at IS NULL
      LIMIT 1
    `) as unknown as Array<{ id: string }>;
    if (!owned[0]) throw notFound('Flipbook not found.');
    return sharingRepo.listGrants(tx, flipbookId);
  });
  return writeJson(c, 200, { grants });
}

export async function handleAddGrant(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const flipbookId = (c.req.param('id') ?? '').trim();
  const body = await decodeJson<{ email?: string; granteeEmail?: string; role?: string }>(
    c.req.raw,
    c.get('config').maxBodyBytes,
    true
  );
  const email = body.email || body.granteeEmail || '';
  const grant = await withWorkspaceTx(c.get('getSql')(), { userId: identity.clerkUserId }, async (tx) => {
    const owned = (await tx`
      SELECT id::text AS id FROM public.flipbooks
      WHERE id = ${flipbookId}::uuid AND user_id = ${identity.clerkUserId} AND deleted_at IS NULL
      LIMIT 1
    `) as unknown as Array<{ id: string }>;
    if (!owned[0]) throw notFound('Flipbook not found.');
    return sharingRepo.addGrant(tx, flipbookId, identity.clerkUserId, email, body.role || 'viewer');
  });
  return writeJson(c, 201, { grant });
}

export async function handleDeleteGrant(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const flipbookId = (c.req.param('id') ?? '').trim();
  const grantId = (c.req.param('grantId') ?? '').trim();
  await withWorkspaceTx(c.get('getSql')(), { userId: identity.clerkUserId }, async (tx) => {
    const owned = (await tx`
      SELECT id::text AS id FROM public.flipbooks
      WHERE id = ${flipbookId}::uuid AND user_id = ${identity.clerkUserId} AND deleted_at IS NULL
      LIMIT 1
    `) as unknown as Array<{ id: string }>;
    if (!owned[0]) throw notFound('Flipbook not found.');
    await sharingRepo.deleteGrant(tx, flipbookId, grantId);
  });
  return writeNoContent(c);
}
