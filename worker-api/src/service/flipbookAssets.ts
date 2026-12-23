import { ErrorCodes } from '../apperr/codes';
import { badRequest, forbidden } from '../apperr/error';
import type { Flipbook } from '../domain/flipbook';
import type { AuthIdentity } from '../domain/user';
import type { PgExecutor } from '../platform/postgres/tx';
import type { R2Client } from '../platform/r2/client';
import { MediaVaultRepo } from '../repository/mediaVaultRepo';
import { constantTimeEqual, hmacSignBase64Url, isDisallowedHost, isUUID } from '../util/crypto';

const mediaVaultRepo = new MediaVaultRepo();

export const MAX_PDF_UPLOAD_BYTES = 100 * 1024 * 1024;
export const PENDING_UPLOAD_TTL_SECONDS = 1800;

export async function resolveR2AssetUrl(
  r2: R2Client,
  bucketName: string,
  raw: string
): Promise<string> {
  const trimmed = raw.trim();
  if (
    !trimmed ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://')
  ) {
    return trimmed;
  }
  let key = trimmed;
  if (key.startsWith('/api/assets/r2/')) {
    key = key.slice('/api/assets/r2/'.length);
  }
  key = key.replace(/^\/+/, '');
  if (bucketName && key.startsWith(`${bucketName}/`)) {
    key = key.slice(bucketName.length + 1);
  }
  if (!key || trimmed.startsWith('/uploads/')) return raw;
  if (r2.isPresignConfigured()) {
    try {
      const signed = await r2.presignGetObject(key, 900);
      if (signed) return signed;
    } catch {
      const pub = r2.publicUrl(key);
      if (pub) return pub;
    }
  }
  const pub = r2.publicUrl(key);
  return pub || raw;
}

export async function resolveFlipbookAssetUrls(
  db: PgExecutor | null,
  r2: R2Client,
  fb: Flipbook,
  allowPublicMedia = false
): Promise<void> {
  const bucket = r2.bucketName;
  if (fb.thumbnailUrl) {
    fb.thumbnailUrl = await resolveR2AssetUrl(r2, bucket, fb.thumbnailUrl);
  }
  if (fb.storagePath) {
    fb.storagePath = await resolveR2AssetUrl(r2, bucket, fb.storagePath);
  }
  if (fb.manifestUrl) {
    fb.manifestUrl = await resolveR2AssetUrl(r2, bucket, fb.manifestUrl);
  }

  const pageFields = ['imageUrl', 'lowResUrl', 'highResUrl'];
  const patchList = async (items?: unknown[]) => {
    if (!Array.isArray(items)) return;
    for (const item of items) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const obj = item as Record<string, unknown>;
      for (const field of pageFields) {
        const val = obj[field];
        if (typeof val === 'string' && val) {
          obj[field] = await resolveR2AssetUrl(r2, bucket, val);
        }
      }
    }
  };

  await patchList(fb.pages);
  await patchList(fb.pageManifest);

  if (db && fb.styleConfig && typeof fb.styleConfig === 'object') {
    await resolveStyleMediaRefs(db, r2, fb.styleConfig, allowPublicMedia);
  }
}

async function resolveStyleMediaRefs(
  db: PgExecutor,
  r2: R2Client,
  style: Record<string, unknown>,
  allowPublic: boolean
): Promise<void> {
  const tasks: Array<{ target: Record<string, unknown>; field: string; assetId: string }> = [];
  const logo = style.logo;
  if (logo && typeof logo === 'object' && !Array.isArray(logo)) {
    const m = logo as Record<string, unknown>;
    if (typeof m.assetId === 'string' && isUUID(m.assetId)) {
      tasks.push({ target: m, field: 'imageUrl', assetId: m.assetId });
    }
  }
  const bg = style.background;
  if (bg && typeof bg === 'object' && !Array.isArray(bg)) {
    const m = bg as Record<string, unknown>;
    if (typeof m.imageAssetId === 'string' && isUUID(m.imageAssetId)) {
      tasks.push({ target: m, field: 'imageUrl', assetId: m.imageAssetId });
    }
  }
  const audio = style.backgroundAudio;
  if (audio && typeof audio === 'object' && !Array.isArray(audio)) {
    const m = audio as Record<string, unknown>;
    if (typeof m.assetId === 'string' && isUUID(m.assetId)) {
      tasks.push({ target: m, field: 'audioUrl', assetId: m.assetId });
    }
  }

  for (const task of tasks) {
    try {
      const asset = await mediaVaultRepo.getById(db, task.assetId);
      if (allowPublic) {
        const pub = r2.publicUrl(asset.r2Key);
        if (pub) {
          task.target[task.field] = pub;
          continue;
        }
      }
      if (r2.isPresignConfigured()) {
        task.target[task.field] = await r2.presignGetObject(asset.r2Key, allowPublic ? 900 : 300);
      }
    } catch {
      continue;
    }
  }
}

export async function verifyStyleAssetRefs(
  db: PgExecutor,
  identity: AuthIdentity,
  orgId: string,
  style?: Record<string, unknown>
): Promise<void> {
  if (!style) return;
  const effectiveOrg = orgId.trim() || (isUUID(identity.orgId) ? identity.orgId : '');
  const assetIds: string[] = [];
  const collect = (section: unknown, key: string) => {
    if (section && typeof section === 'object' && !Array.isArray(section)) {
      const val = (section as Record<string, unknown>)[key];
      if (typeof val === 'string' && val.trim()) assetIds.push(val.trim());
    }
  };
  collect(style.logo, 'assetId');
  collect(style.background, 'imageAssetId');
  collect(style.backgroundAudio, 'assetId');

  for (const aid of assetIds) {
    let asset;
    try {
      asset = await mediaVaultRepo.getById(db, aid);
    } catch {
      throw badRequest('Referenced media asset does not exist.');
    }
    if (effectiveOrg) {
      if (asset.organizationId !== effectiveOrg) {
        throw forbidden(
          ErrorCodes.Forbidden,
          'Media asset does not belong to this organization workspace.'
        );
      }
    } else if (asset.organizationId || asset.userId !== identity.clerkUserId) {
      throw forbidden(ErrorCodes.Forbidden, 'Media asset does not belong to your workspace.');
    }
  }
}

export function validateHttpOrRelativeUrl(raw: string): boolean {
  if (raw.startsWith('/') && !raw.startsWith('//')) return true;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return false;
  }
  if (!parsed.host || (parsed.protocol !== 'http:' && parsed.protocol !== 'https:')) {
    return false;
  }
  return !isDisallowedHost(parsed.hostname);
}

export function validateThumbnailUrl(raw: string): boolean {
  const lower = raw.toLowerCase();
  if (lower.startsWith('data:')) {
    return [
      'data:image/png;base64,',
      'data:image/jpeg;base64,',
      'data:image/jpg;base64,',
      'data:image/webp;base64,',
      'data:image/gif;base64,'
    ].some((prefix) => lower.startsWith(prefix));
  }
  return validateHttpOrRelativeUrl(raw);
}

export function hasPdfMagicBytes(head: Uint8Array): boolean {
  return (
    head.length >= 5 &&
    head[0] === 0x25 &&
    head[1] === 0x50 &&
    head[2] === 0x44 &&
    head[3] === 0x46 &&
    head[4] === 0x2d
  );
}

export function detectUploadMime(ext: string, head: Uint8Array): string | null {
  if (head.length >= 5 && hasPdfMagicBytes(head)) {
    return ext === '.pdf' ? 'application/pdf' : null;
  }
  if (ext === '.pdf') return null;
  const ascii = new TextDecoder().decode(head.subarray(0, 64)).trimStart().toLowerCase();
  if (
    ascii.startsWith('<!doctype') ||
    ascii.startsWith('<html') ||
    ascii.startsWith('<svg') ||
    ascii.startsWith('<?xml') ||
    ascii.startsWith('<script')
  ) {
    return null;
  }
  if (
    ext === '.png' &&
    head.length >= 8 &&
    head[0] === 0x89 &&
    head[1] === 0x50 &&
    head[2] === 0x4e &&
    head[3] === 0x47
  ) {
    return 'image/png';
  }
  if (
    (ext === '.jpg' || ext === '.jpeg') &&
    head.length >= 3 &&
    head[0] === 0xff &&
    head[1] === 0xd8 &&
    head[2] === 0xff
  ) {
    return 'image/jpeg';
  }
  if (
    ext === '.gif' &&
    head.length >= 6 &&
    head[0] === 0x47 &&
    head[1] === 0x49 &&
    head[2] === 0x46 &&
    head[3] === 0x38
  ) {
    return 'image/gif';
  }
  if (
    ext === '.webp' &&
    head.length >= 12 &&
    head[0] === 0x52 &&
    head[1] === 0x49 &&
    head[2] === 0x46 &&
    head[3] === 0x46 &&
    head[8] === 0x57 &&
    head[9] === 0x45 &&
    head[10] === 0x42 &&
    head[11] === 0x50
  ) {
    return 'image/webp';
  }
  if (ext === '.mp3') {
    if (
      (head.length >= 3 && head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33) ||
      (head.length >= 2 && head[0] === 0xff && (head[1] & 0xe0) === 0xe0)
    ) {
      return 'audio/mpeg';
    }
    return null;
  }
  if (
    ext === '.wav' &&
    head.length >= 12 &&
    head[0] === 0x52 &&
    head[1] === 0x49 &&
    head[2] === 0x46 &&
    head[3] === 0x46 &&
    head[8] === 0x57 &&
    head[9] === 0x41 &&
    head[10] === 0x56 &&
    head[11] === 0x45
  ) {
    return 'audio/wav';
  }
  if (
    ext === '.mp4' &&
    head.length >= 12 &&
    head[4] === 0x66 &&
    head[5] === 0x74 &&
    head[6] === 0x79 &&
    head[7] === 0x70
  ) {
    return 'video/mp4';
  }
  return null;
}

export async function verifyAssetSignature(
  assetPath: string,
  fid: string,
  expStr: string,
  sig: string,
  secret: string
): Promise<boolean> {
  if (!fid || !expStr || !sig || !secret) return false;
  const exp = Number.parseInt(expStr, 10);
  if (!Number.isFinite(exp) || Math.floor(Date.now() / 1000) > exp) return false;
  const cleanPath = assetPath.split('?')[0] ?? assetPath;
  const expected = await hmacSignBase64Url(`${fid}:${cleanPath}:${exp}`, secret);
  return constantTimeEqual(sig, expected);
}

export function buildPurgePrefixes(
  bookId: string,
  r2Prefix?: string | null,
  orgId?: string | null
): string[] {
  const prefixes = new Set<string>();
  const cleanBook = bookId.trim();
  if (r2Prefix?.trim()) {
    const p = r2Prefix.trim().replace(/^\/+/, '');
    prefixes.add(p.endsWith('/') ? p : `${p}/`);
  }
  if (cleanBook) {
    prefixes.add(`flipbooks/${cleanBook}/`);
    const safeOrg = (orgId || 'public').replace(/[^a-zA-Z0-9_-]/g, '_');
    const safeBook = cleanBook.replace(/[^a-zA-Z0-9_-]/g, '_');
    prefixes.add(`${safeOrg}/${safeBook}/`);
    if (safeOrg !== 'public') {
      prefixes.add(`public/${safeBook}/`);
    }
  }
  return Array.from(prefixes);
}

export async function purgeFlipbookR2Prefixes(
  r2: R2Client,
  bookId: string,
  r2Prefix?: string | null,
  orgId?: string | null
): Promise<void> {
  if (!r2.hasBucket()) return;
  const prefixes = buildPurgePrefixes(bookId, r2Prefix, orgId);
  for (const prefix of prefixes) {
    await r2.deletePrefix(prefix).catch(() => 0);
  }
}

export function formatTitleFromFilename(filename: string): string {
  const trimmed = filename.trim();
  const base = trimmed.split('/').pop()?.split('\\').pop() ?? trimmed;
  const dot = base.lastIndexOf('.');
  const stem = dot > 0 ? base.slice(0, dot) : base;
  const cleaned = stem.replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
  return cleaned || 'Untitled Flipbook';
}

function escapeCsvCell(raw: unknown): string {
  const str = raw === null || raw === undefined ? '' : typeof raw === 'object' ? JSON.stringify(raw) : String(raw);
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function formatLeadsCsv(leads: Array<Record<string, unknown>>): string {
  const header = ['id', 'flipbookId', 'name', 'email', 'company', 'pageNumber', 'createdAt', 'extra'];
  const lines = [header.join(',')];
  for (const lead of leads) {
    const known = new Set(['id', 'flipbookId', 'name', 'fullName', 'email', 'company', 'pageNumber', 'createdAt']);
    const extra: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(lead)) {
      if (!known.has(k)) extra[k] = v;
    }
    const row = [
      lead.id ?? '',
      lead.flipbookId ?? '',
      lead.name ?? lead.fullName ?? '',
      lead.email ?? '',
      lead.company ?? '',
      lead.pageNumber ?? '',
      lead.createdAt ?? '',
      Object.keys(extra).length > 0 ? extra : ''
    ];
    lines.push(row.map(escapeCsvCell).join(','));
  }
  return lines.join('\r\n');
}

export async function invalidateFlipbookCaches(
  kv: KVNamespace | undefined,
  bookId?: string,
  slug?: string
): Promise<void> {
  if (!kv) return;
  const tasks: Array<Promise<unknown>> = [kv.put('fb_list_ver', String(Date.now()))];
  if (bookId) tasks.push(kv.delete(`fb_pub:v1:${bookId}`));
  if (slug && slug !== bookId) tasks.push(kv.delete(`fb_pub:v1:${slug}`));
  await Promise.all(tasks.map((p) => p.catch(() => undefined)));
}

export async function getFlipbookListVersion(kv: KVNamespace | undefined): Promise<string> {
  if (!kv) return '0';
  try {
    return (await kv.get('fb_list_ver')) ?? '0';
  } catch {
    return '0';
  }
}

export function parseExpectedVersion(ifMatch: string | undefined, bodyVersion?: unknown): number {
  if (ifMatch && ifMatch.trim()) {
    const cleaned = ifMatch
      .trim()
      .replace(/^W\//, '')
      .replace(/^"+|"+$/g, '')
      .replace(/^v/, '');
    const parsed = Number.parseInt(cleaned, 10);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  if (typeof bodyVersion === 'number' && Number.isFinite(bodyVersion) && bodyVersion > 0) {
    return Math.floor(bodyVersion);
  }
  return 0;
}

export function isMatchingEtag(ifNoneMatch: string | undefined, etag: string): boolean {
  if (!ifNoneMatch) return false;
  const candidates = ifNoneMatch.split(',').map((s) => s.trim().replace(/^W\//, ''));
  return candidates.includes('*') || candidates.includes(etag);
}

export function getExtension(filename: string): string {
  const base = filename.split('/').pop()?.split('\\').pop() ?? filename;
  const dot = base.lastIndexOf('.');
  return dot >= 0 ? base.slice(dot).toLowerCase() : '';
}

export async function verifyPasscodeForDetail(
  passcode: string,
  hash: string,
  verifyFn: (pw: string, stored: string) => Promise<boolean>
): Promise<boolean> {
  if (!passcode || !hash) return false;
  return verifyFn(passcode, hash);
}
