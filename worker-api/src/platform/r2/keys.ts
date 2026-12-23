import { badRequest } from '../../apperr/error';
import { newUUIDv4 } from '../../util/crypto';

const SAFE_SEGMENT_RE = /[^a-zA-Z0-9_-]/g;

export function buildTenantObjectKey(workspaceId: string, category: string, ext: string): string {
  const cleanWs = workspaceId.trim().replace(SAFE_SEGMENT_RE, '_');
  const cleanCat = category.trim().replace(SAFE_SEGMENT_RE, '_');
  if (!cleanWs || !cleanCat) {
    throw badRequest('workspaceId and category are required for object key');
  }
  const normalizedExt = ext && !ext.startsWith('.') ? `.${ext}` : ext;
  return `tenants/${cleanWs}/${cleanCat}/${newUUIDv4()}${normalizedExt.toLowerCase()}`;
}

export function buildFlipbookPrefix(bookId: string): string {
  const cleanBook = bookId.trim().replace(SAFE_SEGMENT_RE, '_');
  if (!cleanBook) {
    throw badRequest('bookId is required for flipbook prefix');
  }
  return `flipbooks/${cleanBook}/`;
}

export function buildFlipbookObjectKey(bookId: string, kind: string, ext: string): string {
  const prefix = buildFlipbookPrefix(bookId);
  const cleanKind = kind.trim().replace(SAFE_SEGMENT_RE, '_');
  if (!cleanKind) {
    throw badRequest('kind is required for flipbook object key');
  }
  const normalizedExt = ext && !ext.startsWith('.') ? `.${ext}` : ext;
  return `${prefix}${cleanKind}/${newUUIDv4()}${normalizedExt.toLowerCase()}`;
}

export function buildLegacyFlipbookPrefix(orgId: string | null | undefined, bookId: string): string {
  const safeOrg = (orgId || 'public').trim().replace(SAFE_SEGMENT_RE, '_');
  const safeBook = bookId.trim().replace(SAFE_SEGMENT_RE, '_');
  return `${safeOrg}/${safeBook}/`;
}

export function sanitizeKey(raw: string): string {
  if (!raw || raw.includes('\0')) {
    throw badRequest('Invalid object key');
  }
  if (raw.includes('..')) {
    throw badRequest('Invalid object key');
  }
  const parts = raw.split('/').filter((segment) => segment.length > 0 && segment !== '.');
  if (parts.length === 0) {
    throw badRequest('Invalid object key');
  }
  const cleaned = parts.join('/');
  if (cleaned.startsWith('..') || cleaned.includes('..')) {
    throw badRequest('Invalid object key');
  }
  return cleaned;
}
