import type { Hotspot } from '../types/index.js';

export function isValidTokenFormat(token: string): boolean {
  return Boolean(token) && token.length <= 128 && /^[A-Za-z0-9_-]+$/.test(token);
}

export function isValidIdFormat(id: string): boolean {
  return Boolean(id) && id.length <= 128 && /^[A-Za-z0-9_.:-]+$/.test(id);
}

export function isValidEmailFormat(email: string): boolean {
  return Boolean(email) && email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

export function isValidIsoTimestamp(value: string): boolean {
  return Number.isFinite(Date.parse(value));
}

export function hasPdfMagicBytes(buffer: Buffer): boolean {
  if (!buffer || buffer.length < 5) return false;
  return (
    buffer[0] === 0x25 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x44 &&
    buffer[3] === 0x46 &&
    buffer[4] === 0x2d
  );
}

export function hasAllowedAssetMagicBytes(
  buffer: Buffer,
  category: 'image' | 'audio' | 'video' | 'pdf',
  mimeType: string
): boolean {
  if (!buffer || buffer.length < 4) return false;
  if (category === 'pdf') return hasPdfMagicBytes(buffer);
  if (category === 'image') {
    const isPng = buffer.length >= 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
    const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    const isGif = buffer.subarray(0, 4).toString('ascii') === 'GIF8';
    const isWebp =
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP';
    return isPng || isJpeg || isGif || isWebp;
  }
  if (category === 'audio') {
    const isId3 = buffer.subarray(0, 3).toString('ascii') === 'ID3';
    const isMp3Sync = buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0;
    const isWav =
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WAVE';
    const isOgg = buffer.subarray(0, 4).toString('ascii') === 'OggS';
    const isM4a = buffer.length >= 8 && buffer.subarray(4, 8).toString('ascii') === 'ftyp';
    return (isId3 || isMp3Sync || isWav || isOgg || isM4a) && mimeType.startsWith('audio/');
  }
  const isMp4 = buffer.length >= 8 && buffer.subarray(4, 8).toString('ascii') === 'ftyp';
  const isWebm = buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3;
  return (isMp4 || isWebm) && mimeType.startsWith('video/');
}

export function sanitizeHttpUrl(rawUrl?: string): string | undefined {
  if (!rawUrl || typeof rawUrl !== 'string') return undefined;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return undefined;
  } catch {
    return undefined;
  }
}

export function sanitizeHotspotsMap(
  hotspots?: Record<number, Hotspot[]>
): Record<number, Hotspot[]> {
  if (!hotspots || typeof hotspots !== 'object') return {};
  const clean: Record<number, Hotspot[]> = {};
  for (const [page, list] of Object.entries(hotspots)) {
    clean[Number(page)] = (Array.isArray(list) ? list : []).map((hs) => ({
      ...hs,
      title: typeof hs.title === 'string' ? hs.title.replace(/<[^>]*>?/gm, '').slice(0, 200) : undefined,
      tooltip: typeof hs.tooltip === 'string' ? hs.tooltip.replace(/<[^>]*>?/gm, '').slice(0, 200) : undefined,
      url: hs.url ? sanitizeHttpUrl(hs.url) : undefined
    }));
  }
  return clean;
}

export function sanitizeAllowedOrigins(input: unknown): string[] | undefined {
  if (!Array.isArray(input)) return undefined;
  return input
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter((origin) => /^https?:\/\/[^/\s?#]+$/i.test(origin))
    .slice(0, 25);
}

export function isSafeWebhookUrl(rawUrl: string, allowHttp = false): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:' && !(allowHttp && parsed.protocol === 'http:')) {
    return false;
  }
  const host = parsed.hostname.toLowerCase();
  if (!host || host === 'localhost' || host === '::1' || host.endsWith('.local') || host.endsWith('.internal')) {
    return false;
  }
  if (/^127\./.test(host) || /^10\./.test(host) || /^169\.254\./.test(host) || /^0\./.test(host)) {
    return false;
  }
  if (/^192\.168\./.test(host) || /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)) {
    return false;
  }
  return true;
}

export function buildOrgBookKey(orgId: string | undefined, bookId: string, subPath: string): string {
  const safeOrg = (orgId || 'public').replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeBook = bookId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const cleanSub = subPath.replace(/^\/+/, '');
  return `${safeOrg}/${safeBook}/${cleanSub}`;
}
