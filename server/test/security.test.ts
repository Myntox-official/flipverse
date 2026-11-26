import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkServerRateLimit, hashClientIp } from '../src/lib/rateLimiter.js';
import { constantTimeEquals, hashPasscode, verifyPasscodeHash } from '../src/utils/crypto.js';
import { hasPdfMagicBytes, sanitizeHttpUrl, sanitizeHotspotsMap } from '../src/utils/validators.js';
import { signShareCookie, verifyShareCookie, signLocalAssetUrl, verifyLocalAssetSignature } from '../src/lib/authTokens.js';
import { sanitizeFlipbookStrict } from '../src/mappers/flipbookMapper.js';
import { evaluateAccess, isRoleValidForPlan } from '../src/config/rbac.js';
import { userRepository as rbacStore } from '../src/repositories/userRepository.js';
import type { Flipbook } from '../src/types/index.js';

console.log('Running Server Security & RBAC Matrix Unit Tests...');

assert.strictEqual(constantTimeEquals('SecretPass!99', 'SecretPass!99'), true);
assert.strictEqual(constantTimeEquals('SecretPass!99', 'WrongPass!99'), false);

const testKey = `passcode:test-${Date.now()}:iphash`;
for (let i = 1; i <= 5; i++) {
  assert.strictEqual(checkServerRateLimit(testKey, 5, 900, true).allowed, true);
}
const lockedRes = checkServerRateLimit(testKey, 5, 900, true);
assert.strictEqual(lockedRes.allowed, false);
assert.ok(lockedRes.retryAfterSeconds >= 30);

assert.strictEqual(hasPdfMagicBytes(Buffer.from('%PDF-1.7\n')), true);
assert.strictEqual(hasPdfMagicBytes(Buffer.from('MZ\x90\x00exe')), false);

assert.strictEqual(sanitizeHttpUrl('javascript:alert(1)'), undefined);
assert.strictEqual(sanitizeHttpUrl('https://example.com/ok'), 'https://example.com/ok');

const cleanHotspots = sanitizeHotspotsMap({
  1: [{ id: '1', type: 'link', x: 10, y: 10, width: 20, height: 10, url: 'javascript:evil()', title: '<img onerror=1>Buy' }]
});
assert.strictEqual(cleanHotspots[1][0].url, undefined);
assert.strictEqual(cleanHotspots[1][0].title, 'Buy');

const ipHash1 = hashClientIp('203.0.113.42');
assert.strictEqual(ipHash1.length, 32);
assert.notStrictEqual(ipHash1, '203.0.113.42');

const hashed = hashPasscode('Class2026!');
assert.ok(hashed.startsWith('scrypt$'));
assert.strictEqual(verifyPasscodeHash('Class2026!', hashed), true);
assert.strictEqual(verifyPasscodeHash('WrongPass', hashed), false);

const shareCookie = signShareCookie('book-1', 'tok-abc', 60);
assert.strictEqual(verifyShareCookie(shareCookie, 'book-1', 'tok-abc'), true);
assert.strictEqual(verifyShareCookie(shareCookie, 'book-2', 'tok-abc'), false);
assert.strictEqual(verifyShareCookie(shareCookie, 'book-1', 'tok-xyz'), false);

const signedPdf = signLocalAssetUrl('/uploads/pdfs/secret.pdf', 'book-1', 120);
const parsedUrl = new URL(`http://localhost${signedPdf}`);
assert.strictEqual(
  verifyLocalAssetSignature(
    '/uploads/pdfs/secret.pdf',
    parsedUrl.searchParams.get('fid') || undefined,
    parsedUrl.searchParams.get('exp') || undefined,
    parsedUrl.searchParams.get('sig') || undefined
  ),
  true
);
assert.strictEqual(
  verifyLocalAssetSignature(
    '/uploads/pdfs/other.pdf',
    parsedUrl.searchParams.get('fid') || undefined,
    parsedUrl.searchParams.get('exp') || undefined,
    parsedUrl.searchParams.get('sig') || undefined
  ),
  false
);

const lockedSample = {
  id: 'fb-sec-check',
  slug: 'sec-check',
  title: 'Security Check Book',
  pdfUrl: '/uploads/secret.pdf',
  pages: [{ pageNumber: 1, imageUrl: '/uploads/p1.jpg', width: 600, height: 800 }],
  settings: {} as never,
  hotspots: { 1: [] },
  status: 'password',
  password: 'plain-secret-never-leak',
  passcodeHash: hashed,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  views: 0,
  sizeBytes: 100
} as Flipbook;
const stripped = sanitizeFlipbookStrict(lockedSample, { stripAssetUrls: true }) as unknown as Record<string, unknown>;
assert.strictEqual('password' in stripped, false);
assert.strictEqual('passcodeHash' in stripped, false);
assert.strictEqual(stripped.pdfUrl, undefined);
assert.deepStrictEqual(stripped.pages, []);

assert.strictEqual(isRoleValidForPlan('free', 'viewer'), true);
assert.strictEqual(isRoleValidForPlan('free', 'editor'), false);
assert.strictEqual(isRoleValidForPlan('free', 'admin'), false);
assert.strictEqual(isRoleValidForPlan('standard', 'viewer'), true);
assert.strictEqual(isRoleValidForPlan('standard', 'editor'), true);
assert.strictEqual(isRoleValidForPlan('standard', 'admin'), false);
assert.strictEqual(isRoleValidForPlan('enterprise', 'admin'), true);

assert.strictEqual(evaluateAccess({ plan: 'free', role: 'viewer', isSuspended: false }, 'ebook:generate').allowed, true);
assert.strictEqual(evaluateAccess({ plan: 'free', role: 'viewer', isSuspended: false }, 'ebook:edit').allowed, false);
assert.strictEqual(evaluateAccess({ plan: 'free', role: 'viewer', isSuspended: false }, 'ebook:share').allowed, false);
assert.strictEqual(evaluateAccess({ plan: 'standard', role: 'viewer', isSuspended: false }, 'ebook:share').allowed, true);
assert.strictEqual(evaluateAccess({ plan: 'standard', role: 'viewer', isSuspended: false }, 'ebook:edit').allowed, false);
assert.strictEqual(evaluateAccess({ plan: 'standard', role: 'editor', isSuspended: false }, 'ebook:edit').allowed, true);
assert.strictEqual(evaluateAccess({ plan: 'standard', role: 'editor', isSuspended: false }, 'org:create').allowed, false);
assert.strictEqual(evaluateAccess({ plan: 'enterprise', role: 'viewer', isSuspended: false }, 'ebook:generate').allowed, false);
assert.strictEqual(evaluateAccess({ plan: 'enterprise', role: 'admin', isSuspended: false }, 'org:create').allowed, true);

const rbacFilePath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'rbac-store.json');
const rbacSnapshot = fs.existsSync(rbacFilePath) ? fs.readFileSync(rbacFilePath, 'utf8') : null;
try {
  const testUserId = `test-user-${Date.now()}`;
  const registered = rbacStore.upsertClerkUser({
    id: testUserId,
    email: 'new-user@example.com',
    name: 'New Signup'
  });
  assert.strictEqual(registered.plan, 'free');
  assert.strictEqual(registered.role, 'viewer');
  assert.strictEqual(registered.ebooksGeneratedCount, 0);
  assert.strictEqual(registered.isSuspended, false);

  rbacStore.setUserPlanAndRole(testUserId, 'standard', 'admin', 'annual');
  const upgraded = rbacStore.findById(testUserId)!;
  assert.strictEqual(upgraded.plan, 'standard');
  assert.strictEqual(upgraded.role, 'viewer');

  rbacStore.removeUserForTest(testUserId);
} finally {
  if (rbacSnapshot !== null) fs.writeFileSync(rbacFilePath, rbacSnapshot, 'utf8');
}

console.log('ALL SERVER SECURITY & MATRIX UNIT TESTS PASSED!');
