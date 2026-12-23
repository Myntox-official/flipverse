import { describe, expect, it } from 'vitest';
import {
  buildVaultKey,
  sanitizeFilename,
  validateVaultSpec,
  verifyMagicBytes
} from '../src/media/vault';
import { createApp } from '../src/index';
import type { Env } from '../src/config/env';
import { R2Client } from '../src/platform/r2/client';
import { loadConfig } from '../src/config/env';
import { MediaRepo } from '../src/repository/mediaRepo';
import { StorageService } from '../src/service/storageService';

describe('Media Vault & Media v1 storage', () => {
  it('validates asset kind specs and rejects SVG/scriptable MIME types', () => {
    expect(validateVaultSpec('logo', 'image/png', 1024)).toMatchObject({
      kind: 'logo',
      ext: 'png',
      normalizedMime: 'image/png'
    });
    expect(validateVaultSpec('audio', 'audio/mp3', 2048).normalizedMime).toBe('audio/mpeg');
    expect(() => validateVaultSpec('logo', 'image/svg+xml', 500)).toThrow();
    expect(() => validateVaultSpec('logo', 'text/html', 500)).toThrow();
    let sizeErr: unknown;
    try {
      validateVaultSpec('logo', 'image/png', 3 * 1024 * 1024);
    } catch (err) {
      sizeErr = err;
    }
    expect(sizeErr).toMatchObject({
      status: 413,
      code: 'PAYLOAD_TOO_LARGE'
    });
    expect(() => validateVaultSpec('unknown', 'image/png', 100)).toThrow();
  });

  it('builds isolated vault keys and sanitizes filenames', () => {
    expect(buildVaultKey('user_123', 'logo', 'png')).toMatch(
      /^workspaces\/user_123\/media\/logos\/[0-9a-f-]{36}\.png$/
    );
    expect(() => buildVaultKey('../evil', 'logo', 'png')).toThrow();
    expect(sanitizeFilename('../../dir/my logo.png')).toBe('my logo.png');
    expect(sanitizeFilename('..')).toBe('..');
    expect(sanitizeFilename('.')).toBe('asset');
  });

  it('verifies magic bytes and rejects spoofed XSS/executable payloads', () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
    expect(verifyMagicBytes('logo', png)).toEqual({ detectedMime: 'image/png', valid: true });

    const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00]);
    expect(verifyMagicBytes('background', jpg)).toEqual({ detectedMime: 'image/jpeg', valid: true });

    const webp = new TextEncoder().encode('RIFF1234WEBPxxxx');
    expect(verifyMagicBytes('hotspot_image', webp)).toEqual({ detectedMime: 'image/webp', valid: true });

    const mp3 = new TextEncoder().encode('ID3\x04\x00\x00\x00');
    expect(verifyMagicBytes('audio', mp3)).toEqual({ detectedMime: 'audio/mpeg', valid: true });

    const webm = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x01]);
    expect(verifyMagicBytes('hotspot_video', webm)).toEqual({ detectedMime: 'video/webm', valid: true });

    const fakeSvg = new TextEncoder().encode('<svg onload=alert(1)>');
    expect(verifyMagicBytes('logo', fakeSvg).valid).toBe(false);

    const exe = new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03]);
    expect(verifyMagicBytes('logo', exe).valid).toBe(false);
  });

  it('verifies R2 head existence and rejects missing objects on confirmUpload', async () => {
    const wsId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const mediaId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const objectKey = `tenants/${wsId}/pdfs/file.pdf`;

    const existingObjects = new Map<string, { size: number }>();
    const fakeBucket = {
      async head(key: string) {
        return existingObjects.get(key) ?? null;
      },
      async delete(key: string) {
        existingObjects.delete(key);
      }
    } as unknown as R2Bucket;

    const cfg = loadConfig({
      HYPERDRIVE: { connectionString: '' } as Hyperdrive,
      R2_BUCKET: fakeBucket,
      CACHE_KV: {} as KVNamespace,
      R2_BUCKET_NAME: 'flipverse'
    });
    const r2 = new R2Client(fakeBucket, cfg);
    const repo = new MediaRepo();
    const svc = new StorageService(r2, repo);

    const fakeDb = (async (strings: TemplateStringsArray) => {
      const sql = strings.join('$');
      if (sql.includes('FROM public.media_objects')) {
        return [
          {
            id: mediaId,
            workspace_id: wsId,
            uploaded_by: 'user_1',
            object_key: objectKey,
            content_type: 'application/pdf',
            size_bytes: 1024,
            status: 'pending',
            created_at: new Date(),
            updated_at: new Date()
          }
        ];
      }
      return [];
    }) as never;

    await expect(svc.confirmUpload(fakeDb, wsId, mediaId)).rejects.toMatchObject({ status: 400 });

    existingObjects.set(objectKey, { size: 4096 });
    const confirmed = await svc.confirmUpload(fakeDb, wsId, mediaId);
    expect(confirmed.status).toBe('active');
    expect(confirmed.sizeBytes).toBe(4096);
  });

  it('requires auth on /api/media and /api/v1/media routes', async () => {
    const app = createApp();
    const env: Env = {
      NODE_ENV: 'development',
      HYPERDRIVE: { connectionString: '' } as Hyperdrive,
      R2_BUCKET: {} as R2Bucket,
      CACHE_KV: {} as KVNamespace
    };
    expect((await app.request('/api/media', {}, env)).status).toBe(401);
    expect((await app.request('/api/media/presign', { method: 'POST' }, env)).status).toBe(401);
    expect((await app.request('/api/v1/media/presign-upload', { method: 'POST' }, env)).status).toBe(401);
  });
});
