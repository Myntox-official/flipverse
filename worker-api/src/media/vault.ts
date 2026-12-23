import { ErrorCodes } from '../apperr/codes';
import { AppError, badRequest } from '../apperr/error';
import { newUUIDv4 } from '../util/crypto';

export const MediaKinds = {
  Logo: 'logo',
  Background: 'background',
  Audio: 'audio',
  HotspotImage: 'hotspot_image',
  HotspotVideo: 'hotspot_video'
} as const;

export type MediaKind = (typeof MediaKinds)[keyof typeof MediaKinds];

export interface KindSpec {
  maxBytes: number;
  folder: string;
  mimeToExt: Record<string, string>;
}

export const MEDIA_VAULT_SPECS: Record<string, KindSpec> = {
  [MediaKinds.Logo]: {
    maxBytes: 2 * 1024 * 1024,
    folder: 'logos',
    mimeToExt: {
      'image/png': 'png',
      'image/jpeg': 'jpg',
      'image/jpg': 'jpg',
      'image/webp': 'webp'
    }
  },
  [MediaKinds.Background]: {
    maxBytes: 10 * 1024 * 1024,
    folder: 'backgrounds',
    mimeToExt: {
      'image/png': 'png',
      'image/jpeg': 'jpg',
      'image/jpg': 'jpg',
      'image/webp': 'webp'
    }
  },
  [MediaKinds.Audio]: {
    maxBytes: 15 * 1024 * 1024,
    folder: 'audio',
    mimeToExt: {
      'audio/mpeg': 'mp3',
      'audio/mp3': 'mp3',
      'audio/ogg': 'ogg',
      'audio/mp4': 'm4a',
      'audio/x-m4a': 'm4a',
      'audio/aac': 'aac',
      'audio/wav': 'wav',
      'audio/x-wav': 'wav'
    }
  },
  [MediaKinds.HotspotImage]: {
    maxBytes: 10 * 1024 * 1024,
    folder: 'hotspots',
    mimeToExt: {
      'image/png': 'png',
      'image/jpeg': 'jpg',
      'image/jpg': 'jpg',
      'image/webp': 'webp',
      'image/gif': 'gif'
    }
  },
  [MediaKinds.HotspotVideo]: {
    maxBytes: 50 * 1024 * 1024,
    folder: 'hotspots',
    mimeToExt: {
      'video/mp4': 'mp4',
      'video/webm': 'webm'
    }
  }
};

export function validateVaultSpec(
  kind: string,
  mimeType: string,
  sizeBytes: number
): { kind: string; ext: string; normalizedMime: string; spec: KindSpec } {
  const k = kind.trim().toLowerCase();
  const spec = MEDIA_VAULT_SPECS[k];
  if (!spec) {
    throw badRequest('Unsupported media asset kind.');
  }
  const rawMt = (mimeType.split(';')[0] ?? '').trim().toLowerCase();
  if (
    rawMt === 'image/svg+xml' ||
    rawMt.includes('svg') ||
    rawMt.includes('html') ||
    rawMt.includes('javascript')
  ) {
    throw badRequest('SVG and scriptable files are not permitted in the Media Vault.');
  }
  const ext = spec.mimeToExt[rawMt];
  if (!ext) {
    throw badRequest(`Unsupported MIME type "${rawMt}" for ${k}.`);
  }
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0 || sizeBytes > spec.maxBytes) {
    throw new AppError({
      status: 413,
      code: ErrorCodes.PayloadTooLarge,
      message: `File size exceeds ${spec.maxBytes / (1024 * 1024)} MB limit for ${k}.`
    });
  }
  let normalizedMime = rawMt;
  if (rawMt === 'image/jpg') normalizedMime = 'image/jpeg';
  else if (rawMt === 'audio/mp3') normalizedMime = 'audio/mpeg';
  else if (rawMt === 'audio/x-m4a') normalizedMime = 'audio/mp4';
  else if (rawMt === 'audio/x-wav') normalizedMime = 'audio/wav';
  return { kind: k, ext, normalizedMime, spec };
}

export function buildVaultKey(scopeId: string, kind: string, ext: string): string {
  const spec = MEDIA_VAULT_SPECS[kind.trim().toLowerCase()];
  if (!spec) {
    throw badRequest('Unsupported media asset kind.');
  }
  const cleanScope = scopeId.trim();
  if (!cleanScope || cleanScope.includes('..') || cleanScope.includes('/') || cleanScope.includes('\\')) {
    throw badRequest('Invalid workspace scope.');
  }
  const cleanExt = ext.trim().toLowerCase().replace(/^\.+/, '');
  return `workspaces/${cleanScope}/media/${spec.folder}/${newUUIDv4()}.${cleanExt}`;
}

export function sanitizeFilename(name: string): string {
  const normalized = name.trim().replace(/\\/g, '/');
  const base = normalized.split('/').pop() ?? '';
  if (!base || base === '.') return 'asset';
  return base.length > 200 ? base.slice(0, 200) : base;
}

function asciiMatch(header: Uint8Array, offset: number, pattern: string): boolean {
  if (header.length < offset + pattern.length) return false;
  for (let i = 0; i < pattern.length; i++) {
    if (header[offset + i] !== pattern.charCodeAt(i)) return false;
  }
  return true;
}

function bytesMatch(header: Uint8Array, offset: number, expected: number[]): boolean {
  if (header.length < offset + expected.length) return false;
  for (let i = 0; i < expected.length; i++) {
    if (header[offset + i] !== expected[i]) return false;
  }
  return true;
}

export function verifyMagicBytes(kind: string, header: Uint8Array): { detectedMime: string; valid: boolean } {
  if (header.length < 4) return { detectedMime: '', valid: false };
  const sampleText = new TextDecoder('latin1').decode(header).toLowerCase();
  if (
    sampleText.includes('<script') ||
    sampleText.includes('<svg') ||
    sampleText.includes('onload=') ||
    bytesMatch(header, 0, [0x4d, 0x5a]) ||
    bytesMatch(header, 0, [0x7f, 0x45, 0x4c, 0x46])
  ) {
    return { detectedMime: '', valid: false };
  }

  const k = kind.trim().toLowerCase();
  if (k === MediaKinds.Logo || k === MediaKinds.Background || k === MediaKinds.HotspotImage) {
    if (bytesMatch(header, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
      return { detectedMime: 'image/png', valid: true };
    }
    if (bytesMatch(header, 0, [0xff, 0xd8, 0xff])) {
      return { detectedMime: 'image/jpeg', valid: true };
    }
    if (asciiMatch(header, 0, 'RIFF') && asciiMatch(header, 8, 'WEBP')) {
      return { detectedMime: 'image/webp', valid: true };
    }
    if (k === MediaKinds.HotspotImage && (asciiMatch(header, 0, 'GIF87a') || asciiMatch(header, 0, 'GIF89a'))) {
      return { detectedMime: 'image/gif', valid: true };
    }
    return { detectedMime: '', valid: false };
  }

  if (k === MediaKinds.Audio) {
    if (asciiMatch(header, 0, 'ID3') || (header[0] === 0xff && (header[1] & 0xe0) === 0xe0)) {
      return { detectedMime: 'audio/mpeg', valid: true };
    }
    if (asciiMatch(header, 0, 'OggS')) {
      return { detectedMime: 'audio/ogg', valid: true };
    }
    if (asciiMatch(header, 0, 'RIFF') && asciiMatch(header, 8, 'WAVE')) {
      return { detectedMime: 'audio/wav', valid: true };
    }
    if (asciiMatch(header, 4, 'ftyp')) {
      return { detectedMime: 'audio/mp4', valid: true };
    }
    return { detectedMime: '', valid: false };
  }

  if (k === MediaKinds.HotspotVideo) {
    if (asciiMatch(header, 4, 'ftyp')) {
      return { detectedMime: 'video/mp4', valid: true };
    }
    if (bytesMatch(header, 0, [0x1a, 0x45, 0xdf, 0xa3])) {
      return { detectedMime: 'video/webm', valid: true };
    }
    return { detectedMime: '', valid: false };
  }

  return { detectedMime: '', valid: false };
}
