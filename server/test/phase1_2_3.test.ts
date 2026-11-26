import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPresignedPutUrl } from '../src/integrations/r2Storage.js';
import { buildOrgBookKey, isSafeWebhookUrl } from '../src/utils/validators.js';
import { orgAccessService } from '../src/services/orgAccess.service.js';
import { enqueueAnalyticsEvent, flushAnalyticsBuffer } from '../src/jobs/analyticsBuffer.js';
import { createApiKey, verifyApiKey, registerWebhookEndpoint } from '../src/services/developer/developerService.js';
import { userRepository } from '../src/repositories/userRepository.js';
import { signWebhookPayload } from '../src/utils/crypto.js';
import { applySecurityHeaders } from '../../workers/edge-router.js';

process.env.FLIPBOOK_NO_LISTEN = '1';
process.env.NODE_ENV = 'test';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.resolve(__dirname, '..', 'data');
const rbacSnapshot = fs.existsSync(path.join(DATA_DIR, 'rbac-store.json'))
  ? fs.readFileSync(path.join(DATA_DIR, 'rbac-store.json'), 'utf8')
  : null;
const orgsSnapshot = fs.existsSync(path.join(DATA_DIR, 'orgs-store.json'))
  ? fs.readFileSync(path.join(DATA_DIR, 'orgs-store.json'), 'utf8')
  : null;

async function run() {
  console.log('Running Phase 1-3 Architecture & Security Tests...');

  assert.equal(buildOrgBookKey('org_123', 'book_abc', 'pages/low/001.webp'), 'org_123/book_abc/pages/low/001.webp');
  assert.equal(buildOrgBookKey(undefined, 'book_abc', '/cover.webp'), 'public/book_abc/cover.webp');

  process.env.R2_ACCOUNT_ID = 'acc123';
  process.env.R2_ACCESS_KEY_ID = 'key123';
  process.env.R2_SECRET_ACCESS_KEY = 'secret123';
  process.env.R2_BUCKET_NAME = 'flipbook-test';
  const presigned = createPresignedPutUrl('org_123/book_abc/source.pdf', 'application/pdf', 900);
  assert.ok(presigned);
  assert.ok(presigned!.uploadUrl.includes('X-Amz-Algorithm=AWS4-HMAC-SHA256'));
  assert.ok(presigned!.uploadUrl.includes('X-Amz-Signature='));
  delete process.env.R2_ACCOUNT_ID;
  delete process.env.R2_ACCESS_KEY_ID;
  delete process.env.R2_SECRET_ACCESS_KEY;
  delete process.env.R2_BUCKET_NAME;

  const adminA = userRepository.upsertClerkUser({ id: 'usr_ent_admin_a', email: 'admina@acme.test', name: 'Admin A' });
  userRepository.setUserPlanAndRole(adminA.id, 'enterprise', 'admin', 'annual');

  const adminB = userRepository.upsertClerkUser({ id: 'usr_ent_admin_b', email: 'adminb@globex.test', name: 'Admin B' });
  userRepository.setUserPlanAndRole(adminB.id, 'enterprise', 'admin', 'annual');

  const editorA = userRepository.upsertClerkUser({ id: 'usr_editor_a', email: 'editora@acme.test', name: 'Editor A' });

  const { organization: orgA, membership: adminMem } = await orgAccessService.createOrganization({
    actor: adminA,
    name: 'Acme Robotics'
  });
  assert.equal(adminMem.role, 'admin');
  assert.equal(orgA.adminUserId, adminA.id);

  const { organization: orgB } = await orgAccessService.createOrganization({
    actor: adminB,
    name: 'Globex Retail'
  });
  await assert.rejects(() => orgAccessService.getOrganizationDetail(orgB.id, adminA.id), /membership/i);

  const member = await orgAccessService.addMember({
    orgId: orgA.id,
    actor: adminA,
    identifier: editorA.id,
    role: 'editor'
  });
  assert.equal(member.role, 'editor');

  await assert.rejects(
    () =>
      orgAccessService.addMember({
        orgId: orgA.id,
        actor: adminA,
        identifier: adminB.id,
        role: 'admin'
      }),
    /one admin/i
  );

  enqueueAnalyticsEvent({
    orgId: orgA.id,
    flipbookId: 'fb-demo-1',
    event: 'page_turn',
    pageNumber: 2,
    durationSeconds: 12,
    device: 'desktop'
  });
  assert.equal(await flushAnalyticsBuffer(), 1);

  const { rawKey, record } = await createApiKey({
    orgId: orgA.id,
    userId: adminA.id,
    name: 'CI Pipeline'
  });
  assert.ok(rawKey.startsWith('fv_live_'));
  const verified = await verifyApiKey(rawKey);
  assert.equal(verified?.id, record.id);
  assert.equal(await verifyApiKey('fv_live_invalid'), null);

  assert.equal(isSafeWebhookUrl('https://hooks.acme.com/flipverse'), true);
  assert.equal(isSafeWebhookUrl('http://127.0.0.1:3001/steal'), false);
  assert.equal(isSafeWebhookUrl('http://169.254.169.254/latest/meta-data'), false);
  await assert.rejects(
    () => registerWebhookEndpoint({ orgId: orgA.id, userId: adminA.id, url: 'http://127.0.0.1:8080/hook' }),
    /SSRF|rejected|private/i
  );

  const sig = signWebhookPayload('{"event":"flipbook.ready"}', 'whsec_test', 1700000000);
  assert.equal(sig.length, 64);

  const lockedRes = applySecurityHeaders(new Response('ok'), '/embed/fb-1', ['https://portal.acme.com']);
  assert.ok(lockedRes.headers.get('Content-Security-Policy')?.includes("frame-ancestors 'self' https://portal.acme.com;"));
  const openRes = applySecurityHeaders(new Response('ok'), '/embed/fb-1');
  assert.ok(openRes.headers.get('Content-Security-Policy')?.includes('frame-ancestors *;'));

  const { app } = await import('../src/server.js');
  const srv = http.createServer(app);
  await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()));
  const addr = srv.address() as { port: number };
  const base = `http://127.0.0.1:${addr.port}`;
  try {
    assert.equal((await fetch(`${base}/api/orgs`)).status, 401);
    assert.equal((await fetch(`${base}/api/auth/me/access`)).status, 401);
    assert.equal((await fetch(`${base}/api/uploads/presign`, { method: 'POST' })).status, 401);
    assert.equal((await fetch(`${base}/v1/flipbooks`)).status, 401);
    assert.equal((await fetch(`${base}/v1/flipbooks`, { headers: { Authorization: `Bearer ${rawKey}` } })).status, 200);
    assert.equal((await fetch(`${base}/api/custom-domains/resolve?domain=docs.example.com`)).status, 404);
  } finally {
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }

  console.log('All Phase 1-3 tests passed!');
}

run()
  .finally(() => {
    if (rbacSnapshot !== null) fs.writeFileSync(path.join(DATA_DIR, 'rbac-store.json'), rbacSnapshot, 'utf8');
    if (orgsSnapshot !== null) fs.writeFileSync(path.join(DATA_DIR, 'orgs-store.json'), orgsSnapshot, 'utf8');
  })
  .catch((err) => {
    console.error('Phase 1-3 test failed:', err);
    process.exit(1);
  });
