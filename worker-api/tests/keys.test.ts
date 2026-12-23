import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config/env';
import {
  buildFlipbookObjectKey,
  buildFlipbookPrefix,
  buildLegacyFlipbookPrefix,
  buildTenantObjectKey,
  sanitizeKey
} from '../src/platform/r2/keys';
import { R2Presigner, validateUploadSpec } from '../src/platform/r2/presign';

describe('R2 keys, validation & presigner', () => {
  it('builds tenant and flipbook keys deterministically', () => {
    const tenantKey = buildTenantObjectKey('ws/123', 'logos', 'PNG');
    expect(tenantKey).toMatch(/^tenants\/ws_123\/logos\/[0-9a-f-]{36}\.png$/);

    expect(buildFlipbookPrefix('book-1')).toBe('flipbooks/book-1/');
    expect(buildFlipbookObjectKey('book-1', 'source', '.pdf')).toMatch(
      /^flipbooks\/book-1\/source\/[0-9a-f-]{36}\.pdf$/
    );
    expect(buildLegacyFlipbookPrefix(null, 'book-1')).toBe('public/book-1/');
    expect(buildLegacyFlipbookPrefix('org_9', 'book-1')).toBe('org_9/book-1/');
  });

  it('sanitizes valid keys and rejects path traversal or null bytes', () => {
    expect(sanitizeKey('/flipbooks/abc/cover.webp')).toBe('flipbooks/abc/cover.webp');
    expect(() => sanitizeKey('../secret')).toThrow();
    expect(() => sanitizeKey('flipbooks/../../etc/passwd')).toThrow();
    expect(() => sanitizeKey('a\0b')).toThrow();
    expect(() => sanitizeKey('')).toThrow();
  });

  it('validates upload MIME types and byte bounds', () => {
    expect(validateUploadSpec('application/pdf', 1024)).toBe('.pdf');
    expect(validateUploadSpec('image/webp', 500)).toBe('.webp');
    expect(() => validateUploadSpec('application/x-msdownload', 100)).toThrow();
    expect(() => validateUploadSpec('application/pdf', -1)).toThrow();
    expect(() => validateUploadSpec('application/pdf', 101 * 1024 * 1024)).toThrow();
  });

  it('mints S3v4 presigned PUT and GET URLs via aws4fetch', async () => {
    const cfg = loadConfig({
      HYPERDRIVE: { connectionString: '' } as Hyperdrive,
      R2_BUCKET: {} as R2Bucket,
      CACHE_KV: {} as KVNamespace,
      R2_ACCOUNT_ID: '7e2533667b44a2d8ce0467fff5030b51',
      R2_ACCESS_KEY_ID: 'test-access-key',
      R2_SECRET_ACCESS_KEY: 'test-secret-key',
      R2_BUCKET_NAME: 'flipverse',
      R2_REGION: 'auto'
    });
    const presigner = new R2Presigner(cfg);
    expect(presigner.isConfigured()).toBe(true);

    const putUrl = await presigner.presignPutObject('flipbooks/b1/source/file.pdf', 'application/pdf', 2048, 600);
    expect(putUrl).toContain('7e2533667b44a2d8ce0467fff5030b51.r2.cloudflarestorage.com/flipverse/flipbooks/b1/source/file.pdf');
    expect(putUrl).toContain('X-Amz-Signature=');
    expect(putUrl).toContain('X-Amz-Expires=600');

    const getUrl = await presigner.presignGetObject('flipbooks/b1/cover.webp', 300);
    expect(getUrl).toContain('X-Amz-Signature=');
    expect(getUrl).toContain('X-Amz-Expires=300');
  });
});
