import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SERVER_ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(SERVER_ROOT, 'data');

process.env.NODE_ENV = 'test';
process.env.FLIPBOOK_NO_LISTEN = '1';

const STATE_FILES = [
  path.join(DATA_DIR, 'store.json'),
  path.join(DATA_DIR, 'rbac-store.json'),
  path.join(DATA_DIR, 'orgs-store.json'),
  path.join(DATA_DIR, 'custom_domains.json')
];
const snapshots = new Map<string, string | null>();
for (const file of STATE_FILES) {
  snapshots.set(file, fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null);
}

const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const publicJwk = {
  ...publicKey.export({ format: 'jwk' }),
  kid: 'rbac-suite-kid',
  use: 'sig',
  alg: 'RS256'
};
const jwksServer = http.createServer((_req, res) => {
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ keys: [publicJwk] }));
});

function signTestJwt(payload: Record<string, unknown>, algOverride?: string): string {
  const header = Buffer.from(
    JSON.stringify({ alg: algOverride || 'RS256', typ: 'JWT', kid: 'rbac-suite-kid' }),
    'utf8'
  ).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const body = Buffer.from(
    JSON.stringify({
      iss: 'https://test-issuer.clerk.accounts.dev',
      iat: now,
      nbf: now - 5,
      exp: now + 600,
      email_verified: true,
      ...payload
    }),
    'utf8'
  ).toString('base64url');
  if (algOverride === 'none') {
    return `${header}.${body}.`;
  }
  const sig = crypto.sign('RSA-SHA256', Buffer.from(`${header}.${body}`, 'utf8'), privateKey).toString('base64url');
  return `${header}.${body}.${sig}`;
}

async function reqJson(
  baseUrl: string,
  method: string,
  urlPath: string,
  opts: { token?: string; body?: unknown } = {}
) {
  const headers: Record<string, string> = {};
  if (opts.token) headers['Authorization'] = `Bearer ${opts.token}`;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined
  });
  const text = await res.text();
  let json: Record<string, unknown> | null = null;
  try {
    json = text ? (JSON.parse(text) as Record<string, unknown>) : null;
  } catch {
    json = null;
  }
  return { status: res.status, json };
}

async function run() {
  await new Promise<void>((resolve) => jwksServer.listen(0, '127.0.0.1', () => resolve()));
  const jwksAddr = jwksServer.address() as { port: number };
  process.env.CLERK_ISSUER = 'https://test-issuer.clerk.accounts.dev';
  process.env.CLERK_JWKS_URL = `http://127.0.0.1:${jwksAddr.port}/.well-known/jwks.json`;

  const { userRepository } = await import('../src/repositories/userRepository.js');
  const { app } = await import('../src/server.js');
  const apiServer = http.createServer(app);
  await new Promise<void>((resolve) => apiServer.listen(0, '127.0.0.1', () => resolve()));
  const apiAddr = apiServer.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${apiAddr.port}`;

  try {
    console.log('Running Complete RBAC & Plan Entitlement Integration Suite...');

    assert.equal((await reqJson(baseUrl, 'GET', '/api/auth/me/access')).status, 401);
    assert.equal((await reqJson(baseUrl, 'GET', '/api/admin/overview')).status, 404);
    assert.equal((await reqJson(baseUrl, 'GET', '/api/admin/users')).status, 404);

    const forgedToken = signTestJwt({ sub: 'usr_forged', role: 'admin', plan: 'enterprise' }, 'none');
    assert.equal((await reqJson(baseUrl, 'GET', '/api/auth/me/access', { token: forgedToken })).status, 401);

    const webhookRes = await reqJson(baseUrl, 'POST', '/api/webhooks/clerk', {
      body: {
        type: 'user.created',
        data: {
          id: 'usr_webhook_new',
          first_name: 'Alice',
          last_name: 'Reader',
          primary_email_address_id: 'em1',
          email_addresses: [{ id: 'em1', email_address: 'alice.reader@example.com' }]
        }
      }
    });
    assert.equal(webhookRes.status, 200);
    const provisioned = userRepository.findById('usr_webhook_new');
    assert.ok(provisioned);
    assert.equal(provisioned!.plan, 'free');
    assert.equal(provisioned!.role, 'viewer');
    assert.equal(provisioned!.ebooksGeneratedCount, 0);

    const freeToken = signTestJwt({
      sub: 'usr_free_1',
      email: 'free@example.com',
      name: 'Free User',
      role: 'admin',
      plan: 'enterprise'
    });
    const freeAccess = await reqJson(baseUrl, 'GET', '/api/auth/me/access', { token: freeToken });
    assert.equal(freeAccess.status, 200);
    assert.equal((freeAccess.json?.user as { plan: string }).plan, 'free');
    assert.equal((freeAccess.json?.user as { role: string }).role, 'viewer');

    const failedCreate = await reqJson(baseUrl, 'POST', '/api/ebooks', {
      token: freeToken,
      body: { title: '' }
    });
    assert.equal(failedCreate.status, 400);
    const afterFailedAccess = await reqJson(baseUrl, 'GET', '/api/auth/me/access', { token: freeToken });
    assert.equal((afterFailedAccess.json?.user as { ebooksGeneratedCount: number }).ebooksGeneratedCount, 0);

    let firstFreeBookId = '';
    for (let i = 1; i <= 3; i++) {
      const created = await reqJson(baseUrl, 'POST', '/api/ebooks', {
        token: freeToken,
        body: { title: `Free Book ${i}`, visibility: 'private' }
      });
      assert.equal(created.status, 201);
      assert.equal(created.json?.defaultShareToken, undefined);
      if (i === 1) firstFreeBookId = String(created.json?.id);
    }

    const fourthFree = await reqJson(baseUrl, 'POST', '/api/ebooks', {
      token: freeToken,
      body: { title: 'Free Book 4' }
    });
    assert.equal(fourthFree.status, 403);
    assert.equal(fourthFree.json?.code, 'FREE_GENERATION_LIMIT_REACHED');

    assert.equal(
      (await reqJson(baseUrl, 'PUT', `/api/ebooks/${firstFreeBookId}`, { token: freeToken, body: { title: 'Edit Deny' } })).status,
      403
    );
    assert.equal(
      (await reqJson(baseUrl, 'DELETE', `/api/ebooks/${firstFreeBookId}`, { token: freeToken })).status,
      403
    );
    const freeShare = await reqJson(baseUrl, 'POST', `/api/ebooks/${firstFreeBookId}/share`, {
      token: freeToken,
      body: { requireLogin: false }
    });
    assert.equal(freeShare.status, 403);
    assert.equal(freeShare.json?.code, 'SHARING_DISABLED_ON_FREE_PLAN');

    const freeOrgAttempt = await reqJson(baseUrl, 'POST', '/api/orgs', {
      token: freeToken,
      body: { name: 'Free Org' }
    });
    assert.equal(freeOrgAttempt.status, 403);

    const stdViewerToken = signTestJwt({ sub: 'usr_std_viewer', email: 'stdv@example.com', name: 'Std Viewer' });
    await reqJson(baseUrl, 'GET', '/api/auth/me/access', { token: stdViewerToken });
    const stdViewerUpgrade = await reqJson(baseUrl, 'POST', '/api/subscription/upgrade', {
      token: stdViewerToken,
      body: { tier: 'standard', billingCycle: 'monthly', role: 'viewer' }
    });
    assert.equal(stdViewerUpgrade.status, 200);

    const stdBadUpgrade = await reqJson(baseUrl, 'POST', '/api/subscription/upgrade', {
      token: stdViewerToken,
      body: { tier: 'standard', billingCycle: 'monthly', role: 'admin' }
    });
    assert.equal(stdBadUpgrade.status, 400);

    const stdViewerBook = await reqJson(baseUrl, 'POST', '/api/ebooks', {
      token: stdViewerToken,
      body: { title: 'Standard Viewer Book', visibility: 'unlisted' }
    });
    assert.equal(stdViewerBook.status, 201);
    const stdBookId = String(stdViewerBook.json?.id);

    assert.equal(
      (await reqJson(baseUrl, 'PUT', `/api/ebooks/${stdBookId}`, { token: stdViewerToken, body: { title: 'No Edit' } })).status,
      403
    );
    assert.equal((await reqJson(baseUrl, 'DELETE', `/api/ebooks/${stdBookId}`, { token: stdViewerToken })).status, 403);

    const { rbacData } = await import('../src/repositories/rbacJsonStore.js');
    for (let s = 0; s < 199; s++) {
      rbacData.shareEvents.push({
        id: `she-seed-${s}`,
        userId: 'usr_std_viewer',
        ebookId: stdBookId,
        orgId: null,
        shareToken: `tok_seed_${s}`,
        sharedDate: new Date().toISOString().slice(0, 10),
        createdAt: new Date().toISOString()
      });
    }

    const share200 = await reqJson(baseUrl, 'POST', `/api/ebooks/${stdBookId}/share`, {
      token: stdViewerToken,
      body: { requireLogin: false, label: 'Share 200' }
    });
    assert.equal(share200.status, 201);
    const shareToken = String(share200.json?.shareToken || '');
    assert.ok(shareToken.length > 5);

    const share201 = await reqJson(baseUrl, 'POST', `/api/ebooks/${stdBookId}/share`, {
      token: stdViewerToken,
      body: { requireLogin: false, label: 'Share 201' }
    });
    assert.equal(share201.status, 429);
    assert.equal(share201.json?.code, 'DAILY_SHARE_LIMIT_REACHED');

    const anonShared = await reqJson(baseUrl, 'GET', `/api/shared/${shareToken}`);
    assert.equal(anonShared.status, 200);
    assert.equal((anonShared.json?.flipbook as { id: string }).id, stdBookId);

    userRepository.setUserSuspended('usr_std_viewer', true);
    const suspendedOwnerShare = await reqJson(baseUrl, 'GET', `/api/shared/${shareToken}`);
    assert.equal(suspendedOwnerShare.status, 403);
    assert.equal(suspendedOwnerShare.json?.code, 'ACCOUNT_SUSPENDED');
    userRepository.setUserSuspended('usr_std_viewer', false);

    const shareId = String((share200.json?.shareLink as { id: string }).id);
    const revokeRes = await reqJson(baseUrl, 'POST', `/api/share-links/${shareId}/revoke`, { token: stdViewerToken });
    assert.equal(revokeRes.status, 200);
    const revokedShared = await reqJson(baseUrl, 'GET', `/api/shared/${shareToken}`);
    assert.equal(revokedShared.status, 404);
    assert.equal(revokedShared.json?.code, 'REVOKED');

    const stdEditorToken = signTestJwt({ sub: 'usr_std_editor', email: 'stde@example.com', name: 'Std Editor' });
    await reqJson(baseUrl, 'GET', '/api/auth/me/access', { token: stdEditorToken });
    await reqJson(baseUrl, 'POST', '/api/subscription/upgrade', {
      token: stdEditorToken,
      body: { tier: 'standard', role: 'editor' }
    });
    const edBook = await reqJson(baseUrl, 'POST', '/api/ebooks', {
      token: stdEditorToken,
      body: { title: 'Editor Editable' }
    });
    assert.equal(edBook.status, 201);
    const edId = String(edBook.json?.id);
    assert.equal(
      (await reqJson(baseUrl, 'PUT', `/api/ebooks/${edId}`, { token: stdEditorToken, body: { title: 'Updated' } })).status,
      200
    );
    assert.equal((await reqJson(baseUrl, 'DELETE', `/api/ebooks/${edId}`, { token: stdEditorToken })).status, 204);

    const entViewerToken = signTestJwt({ sub: 'usr_ent_viewer', email: 'entv@example.com', name: 'Ent Viewer' });
    await reqJson(baseUrl, 'GET', '/api/auth/me/access', { token: entViewerToken });
    userRepository.setUserPlanAndRole('usr_ent_viewer', 'enterprise', 'viewer', 'annual');
    assert.equal(
      (await reqJson(baseUrl, 'POST', '/api/ebooks', { token: entViewerToken, body: { title: 'Deny' } })).status,
      403
    );

    const entAdminToken = signTestJwt({ sub: 'usr_ent_admin_suite', email: 'enta@example.com', name: 'Ent Admin' });
    await reqJson(baseUrl, 'GET', '/api/auth/me/access', { token: entAdminToken });
    userRepository.setUserPlanAndRole('usr_ent_admin_suite', 'enterprise', 'admin', 'annual');
    assert.equal((await reqJson(baseUrl, 'GET', `/api/ebooks/${stdBookId}`, { token: entAdminToken })).status, 403);
    assert.equal((await reqJson(baseUrl, 'DELETE', `/api/ebooks/${stdBookId}`, { token: entAdminToken })).status, 403);

    console.log('ALL RBAC & MATRIX SECURITY SUITE CHECKS PASSED!');
  } finally {
    await new Promise<void>((resolve) => apiServer.close(() => resolve()));
    await new Promise<void>((resolve) => jwksServer.close(() => resolve()));
    for (const file of STATE_FILES) {
      const snap = snapshots.get(file);
      if (snap !== null && snap !== undefined) {
        fs.writeFileSync(file, snap, 'utf8');
      } else if (fs.existsSync(file)) {
        fs.unlinkSync(file);
      }
    }
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
