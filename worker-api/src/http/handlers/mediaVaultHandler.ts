import type { Context } from 'hono';
import { z } from 'zod';
import { ErrorCodes } from '../../apperr/codes';
import { AppError, badRequest, forbidden, internalError } from '../../apperr/error';
import type { AuthIdentity } from '../../domain/user';
import {
  buildVaultKey,
  MEDIA_VAULT_SPECS,
  sanitizeFilename,
  validateVaultSpec,
  verifyMagicBytes
} from '../../media/vault';
import { requireAuthIdentity } from '../../platform/clerk/verifier';
import { withWorkspaceTx } from '../../platform/postgres/tx';
import type { R2Client } from '../../platform/r2/client';
import { sanitizeKey } from '../../platform/r2/keys';
import { MediaVaultRepo } from '../../repository/mediaVaultRepo';
import { authorizeScope } from '../../service/scopeAuth';
import { isUUID } from '../../util/crypto';
import type { AppEnv } from '../context';
import { decodeJson } from '../httpx/decode';
import { writeJson, writeNoContent } from '../httpx/respond';

const mediaVaultRepo = new MediaVaultRepo();

const presignSchema = z.object({
  assetKind: z.string().optional().default(''),
  filename: z.string().optional().default(''),
  mimeType: z.string().optional().default(''),
  sizeBytes: z.number().finite().optional().default(0)
});

const completeSchema = z.object({
  assetKind: z.string().optional().default(''),
  r2Key: z.string().optional().default(''),
  filename: z.string().optional().default(''),
  mimeType: z.string().optional().default(''),
  sizeBytes: z.number().finite().optional().default(0),
  durationMs: z.number().int().nullable().optional(),
  width: z.number().int().nullable().optional(),
  height: z.number().int().nullable().optional()
});

function resolveEffectiveOrgId(c: Context<AppEnv>, identity: AuthIdentity): string {
  const hdr = (c.req.header('x-org-id') ?? '').trim();
  if (hdr) return hdr;
  if (isUUID(identity.orgId)) return identity.orgId;
  return '';
}

async function resolveMediaUrl(r2: R2Client, r2Key: string, allowPublic = false): Promise<string> {
  if (!r2Key.trim()) return '';
  if (allowPublic) {
    const pub = r2.publicUrl(r2Key);
    if (pub) return pub;
  }
  if (!r2.isPresignConfigured()) return '';
  try {
    return await r2.presignGetObject(r2Key, allowPublic ? 900 : 300);
  } catch {
    return '';
  }
}

export async function handleMediaVaultList(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const orgId = resolveEffectiveOrgId(c, identity);
  const kind = (c.req.query('kind') ?? '').trim().toLowerCase();
  if (kind && !MEDIA_VAULT_SPECS[kind]) {
    throw badRequest('Invalid media asset kind filter.');
  }

  const assets = await withWorkspaceTx(
    c.get('getSql')(),
    { userId: identity.clerkUserId, workspaceId: orgId || undefined },
    async (tx) => {
      await authorizeScope(tx, identity.clerkUserId, orgId, false);
      return mediaVaultRepo.listByScope(tx, identity.clerkUserId, orgId, kind);
    }
  );

  const r2 = c.get('r2');
  const hydrated = await Promise.all(
    assets.map(async (asset) => ({
      ...asset,
      url: await resolveMediaUrl(r2, asset.r2Key, false)
    }))
  );

  c.header('Cache-Control', 'private, no-store');
  return writeJson(c, 200, { assets: hydrated });
}

export async function handleMediaVaultPresign(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const cfg = c.get('config');
  const orgId = resolveEffectiveOrgId(c, identity);

  await withWorkspaceTx(
    c.get('getSql')(),
    { userId: identity.clerkUserId, workspaceId: orgId || undefined },
    async (tx) => {
      await authorizeScope(tx, identity.clerkUserId, orgId, true);
    }
  );

  if (
    identity.orgRole.toLowerCase() === 'org:viewer' ||
    identity.orgRole.toLowerCase() === 'viewer'
  ) {
    throw forbidden(ErrorCodes.Forbidden, 'Viewers have read-only access.');
  }

  const raw = await decodeJson(c.req.raw, cfg.maxBodyBytes, true);
  const parsed = presignSchema.safeParse(raw);
  const req = parsed.success
    ? parsed.data
    : { assetKind: '', filename: '', mimeType: '', sizeBytes: 0 };

  const scopeId = orgId || identity.clerkUserId;
  const spec = validateVaultSpec(req.assetKind, req.mimeType, req.sizeBytes);
  const r2Key = buildVaultKey(scopeId, spec.kind, spec.ext);
  const r2 = c.get('r2');
  const ttlSeconds = 600;
  let uploadUrl = '';
  if (r2.isPresignConfigured()) {
    try {
      uploadUrl = await r2.presignPutObject(r2Key, spec.normalizedMime, req.sizeBytes, ttlSeconds);
    } catch (err) {
      throw internalError('Failed to sign Cloudflare R2 upload URL.', err);
    }
  }

  return writeJson(c, 200, {
    uploadUrl,
    r2Key,
    mimeType: spec.normalizedMime,
    maxBytes: spec.spec.maxBytes,
    expiresIn: ttlSeconds
  });
}

export async function handleMediaVaultComplete(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const cfg = c.get('config');
  const orgId = resolveEffectiveOrgId(c, identity);

  if (
    identity.orgRole.toLowerCase() === 'org:viewer' ||
    identity.orgRole.toLowerCase() === 'viewer'
  ) {
    throw forbidden(ErrorCodes.Forbidden, 'Viewers have read-only access.');
  }

  const raw = await decodeJson(c.req.raw, cfg.maxBodyBytes, true);
  const parsed = completeSchema.safeParse(raw);
  const req = parsed.success
    ? parsed.data
    : { assetKind: '', r2Key: '', filename: '', mimeType: '', sizeBytes: 0 };

  const scopeId = orgId || identity.clerkUserId;
  const spec = validateVaultSpec(req.assetKind, req.mimeType, req.sizeBytes);
  const cleanKey = sanitizeKey(req.r2Key);
  const expectedPrefix = `workspaces/${scopeId}/media/${spec.spec.folder}/`;
  if (!cleanKey.startsWith(expectedPrefix)) {
    throw forbidden(ErrorCodes.Forbidden, 'Media key does not belong to the active workspace.');
  }

  const r2 = c.get('r2');
  let verifiedSize = req.sizeBytes;
  let verifiedMime = spec.normalizedMime;

  const asset = await withWorkspaceTx(
    c.get('getSql')(),
    { userId: identity.clerkUserId, workspaceId: orgId || undefined },
    async (tx) => {
      await authorizeScope(tx, identity.clerkUserId, orgId, true);

      if (r2.hasBucket()) {
        const head = await r2.headObject(cleanKey);
        if (!head) {
          throw badRequest('Uploaded media object was not found in Cloudflare R2.');
        }
        if (head.size <= 0 || head.size > spec.spec.maxBytes) {
          await r2.deleteObject(cleanKey).catch(() => undefined);
          throw new AppError({
            status: 413,
            code: ErrorCodes.PayloadTooLarge,
            message: 'Uploaded media exceeds size limit.'
          });
        }
        verifiedSize = head.size;

        const rangeObj = await r2.getObjectRange(cleanKey, 'bytes=0-511');
        if (!rangeObj) {
          await r2.deleteObject(cleanKey).catch(() => undefined);
          throw badRequest('Unable to inspect uploaded media header.');
        }
        const headerBytes = new Uint8Array(await rangeObj.arrayBuffer());
        const magic = verifyMagicBytes(spec.kind, headerBytes);
        if (!magic.valid) {
          await r2.deleteObject(cleanKey).catch(() => undefined);
          throw badRequest('File contents failed magic-byte security verification.');
        }
        verifiedMime = magic.detectedMime;
      }

      return mediaVaultRepo.create(tx, {
        userId: identity.clerkUserId,
        organizationId: orgId && isUUID(orgId) ? orgId : null,
        assetKind: spec.kind,
        r2Key: cleanKey,
        originalFilename: sanitizeFilename(req.filename),
        mimeType: verifiedMime,
        sizeBytes: verifiedSize,
        durationMs: req.durationMs ?? null,
        width: req.width ?? null,
        height: req.height ?? null
      });
    }
  );

  const url = await resolveMediaUrl(r2, asset.r2Key, false);
  c.header('Cache-Control', 'private, no-store');
  return writeJson(c, 201, {
    asset: { ...asset, url },
    url
  });
}

export async function handleMediaVaultDelete(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const orgId = resolveEffectiveOrgId(c, identity);
  const assetId = (c.req.param('id') ?? '').trim();
  if (!isUUID(assetId)) {
    throw badRequest('Invalid media asset ID.');
  }

  const deleted = await withWorkspaceTx(
    c.get('getSql')(),
    { userId: identity.clerkUserId, workspaceId: orgId || undefined },
    async (tx) => {
      await authorizeScope(tx, identity.clerkUserId, orgId, true);
      return mediaVaultRepo.deleteScoped(tx, assetId, identity.clerkUserId, orgId);
    }
  );

  const r2 = c.get('r2');
  if (r2.hasBucket() && deleted.r2Key) {
    await r2.deleteObject(deleted.r2Key).catch(() => undefined);
  }
  return writeNoContent(c);
}
