import { describe, expect, it } from 'vitest';
import {
  buildPurgePrefixes,
  detectUploadMime,
  formatLeadsCsv,
  hasPdfMagicBytes,
  isMatchingEtag,
  parseExpectedVersion,
  validateHttpOrRelativeUrl,
  validateThumbnailUrl,
  verifyAssetSignature
} from '../src/service/flipbookAssets';
import { ensureFlipbookSettingsDefaults, sanitizePublicFlipbook } from '../src/repository/flipbookRepo';
import { hmacSignBase64Url } from '../src/util/crypto';
import type { Flipbook } from '../src/domain/flipbook';

describe('flipbookAssets helpers', () => {
  it('detects PDF and image magic bytes and rejects SVG/HTML spoofing', () => {
    const pdf = new TextEncoder().encode('%PDF-1.7\n1 0 obj');
    expect(hasPdfMagicBytes(pdf)).toBe(true);
    expect(detectUploadMime('.pdf', pdf)).toBe('application/pdf');
    expect(detectUploadMime('.png', pdf)).toBeNull();

    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(detectUploadMime('.png', png)).toBe('image/png');
    expect(detectUploadMime('.pdf', png)).toBeNull();

    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>');
    expect(detectUploadMime('.png', svg)).toBeNull();
    expect(detectUploadMime('.jpg', svg)).toBeNull();
  });

  it('builds deduplicated purge prefixes for both canonical and legacy layouts', () => {
    const prefixes = buildPurgePrefixes('book-1', 'flipbooks/book-1/', 'org_42');
    expect(prefixes).toContain('flipbooks/book-1/');
    expect(prefixes).toContain('org_42/book-1/');
    expect(prefixes).toContain('public/book-1/');
    expect(new Set(prefixes).size).toBe(prefixes.length);
  });

  it('neutralizes CSV formula injection in exported leads', () => {
    const csv = formatLeadsCsv([
      {
        id: 'l1',
        flipbookId: 'fb1',
        name: '=HYPERLINK("https://evil.example")',
        email: '+cmd@example.com',
        company: 'Acme, "Inc."',
        pageNumber: 3,
        createdAt: '2026-12-01T00:00:00.000Z'
      }
    ]);
    const lines = csv.split('\r\n');
    expect(lines[0]).toBe('id,flipbookId,name,email,company,pageNumber,createdAt,extra');
    expect(lines[1]).toContain('"\'=HYPERLINK(""https://evil.example"")"');
    expect(lines[1]).toContain("'+cmd@example.com");
    expect(lines[1]).toContain('"Acme, ""Inc."""');
  });

  it('parses ETag and If-Match headers accurately', () => {
    expect(parseExpectedVersion('"v4"', undefined)).toBe(4);
    expect(parseExpectedVersion('W/"v7"', undefined)).toBe(7);
    expect(parseExpectedVersion(undefined, 9)).toBe(9);
    expect(isMatchingEtag('"v4"', '"v4"')).toBe(true);
    expect(isMatchingEtag('W/"v4"', '"v4"')).toBe(true);
    expect(isMatchingEtag('"v3"', '"v4"')).toBe(false);
    expect(isMatchingEtag('*', '"v4"')).toBe(true);
  });

  it('validates outbound/thumbnail URLs and blocks private/metadata hosts', () => {
    expect(validateHttpOrRelativeUrl('/assets/cover.png')).toBe(true);
    expect(validateHttpOrRelativeUrl('https://cdn.example.com/file.pdf')).toBe(true);
    expect(validateHttpOrRelativeUrl('http://169.254.169.254/latest/meta-data')).toBe(false);
    expect(validateHttpOrRelativeUrl('http://127.0.0.1:8080/internal')).toBe(false);
    expect(validateThumbnailUrl('data:image/png;base64,iVBOR')).toBe(true);
    expect(validateThumbnailUrl('data:text/html;base64,PHNjcmlwdD4=')).toBe(false);
  });

  it('verifies HMAC asset signatures and rejects expired or tampered tokens', async () => {
    const path = '/api/assets/r2/flipbooks%2F1%2Fpage.webp';
    const exp = String(Math.floor(Date.now() / 1000) + 300);
    const sig = await hmacSignBase64Url(`fid1:${path}:${exp}`, 'secret-key');
    expect(await verifyAssetSignature(path, 'fid1', exp, sig, 'secret-key')).toBe(true);
    expect(await verifyAssetSignature(path, 'fid2', exp, sig, 'secret-key')).toBe(false);
    expect(await verifyAssetSignature(path, 'fid1', '1000', sig, 'secret-key')).toBe(false);
  });

  it('sanitizes owner identifiers on public flipbooks and populates settings defaults', () => {
    const fb: Flipbook = {
      id: 'b1',
      userId: 'user_secret',
      createdBy: 'user_secret',
      workspaceId: 'ws_secret',
      orgId: 'org_secret',
      r2Prefix: 'flipbooks/b1/',
      slug: 'demo',
      title: 'Demo',
      pages: [],
      settings: {},
      visibility: 'public',
      passwordProtected: false,
      allowDownload: true,
      allowPrint: false,
      allowAiAssistant: true,
      sizeBytes: 100,
      views: 0,
      viewsCount: 0,
      version: 1,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z'
    };
    ensureFlipbookSettingsDefaults(fb);
    const pub = sanitizePublicFlipbook(fb);
    expect(pub.userId).toBe('');
    expect(pub.workspaceId).toBe('');
    expect(pub.orgId).toBeNull();
    expect(pub.r2Prefix).toBeNull();
    expect((pub.settings.navigation as Record<string, unknown>).allowPrint).toBe(false);
    expect((pub.settings.branding as Record<string, unknown>).showWatermark).toBe(false);
  });
});
