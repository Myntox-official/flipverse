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
  path.join(DATA_DIR, 'orgs-store.json')
];
const snapshots = new Map<string, string | null>();
for (const file of STATE_FILES) {
  snapshots.set(file, fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null);
}

const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const publicJwk = {
  ...publicKey.export({ format: 'jwk' }),
  kid: 'org-suite-kid',
  use: 'sig',
  alg: 'RS256'
};
const jwksServer = http.createServer((_req, res) => {
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ keys: [publicJwk] }));
});

function signTestJwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(
    JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: 'org-suite-kid' }),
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
  const signingInput = `${header}.${body}`;
  const sig = crypto.sign('RSA-SHA256', Buffer.from(signingInput, 'utf8'), privateKey).toString('base64url');
  return `${signingInput}.${sig}`;
}

async function reqJson(
  baseUrl: string,
  method: string,
  urlPath: string,
  opts: { token?: string; body?: unknown; headers?: Record<string, string> } = {}
) {
  const headers: Record<string, string> = { ...(opts.headers || {}) };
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
    console.log('Running Enterprise Organization Governance & Single-Admin Tests...');

    const adminToken = signTestJwt({ sub: 'usr_ent_admin_org', email: 'entadmin@acme.test', name: 'Enterprise Admin' });
    const editorToken = signTestJwt({ sub: 'usr_org_ed', email: 'editor@acme.test', name: 'Org Editor' });
    const viewerToken = signTestJwt({ sub: 'usr_org_vw', email: 'viewer@acme.test', name: 'Org Viewer' });
    const outsiderToken = signTestJwt({ sub: 'usr_org_out', email: 'outsider@other.test', name: 'Outsider Admin' });

    await Promise.all([
      reqJson(baseUrl, 'GET', '/api/auth/me/access', { token: adminToken }),
      reqJson(baseUrl, 'GET', '/api/auth/me/access', { token: editorToken }),
      reqJson(baseUrl, 'GET', '/api/auth/me/access', { token: viewerToken }),
      reqJson(baseUrl, 'GET', '/api/auth/me/access', { token: outsiderToken })
    ]);

    assert.equal(
      (await reqJson(baseUrl, 'POST', '/api/orgs', { token: editorToken, body: { name: 'Denied Org' } })).status,
      403
    );

    userRepository.setUserPlanAndRole('usr_ent_admin_org', 'enterprise', 'admin', 'annual');
    userRepository.setUserPlanAndRole('usr_org_out', 'enterprise', 'admin', 'annual');

    const orgRes = await reqJson(baseUrl, 'POST', '/api/orgs', {
      token: adminToken,
      body: { name: 'Acme Enterprise' }
    });
    assert.equal(orgRes.status, 201);
    const orgId = String((orgRes.json?.organization as { id: string }).id);

    const orgOutRes = await reqJson(baseUrl, 'POST', '/api/orgs', {
      token: outsiderToken,
      body: { name: 'Other Enterprise' }
    });
    assert.equal(orgOutRes.status, 201);

    const secondAdminAttempt = await reqJson(baseUrl, 'POST', `/api/orgs/${orgId}/members`, {
      token: adminToken,
      body: { email: 'editor@acme.test', role: 'admin' }
    });
    assert.equal(secondAdminAttempt.status, 409);
    assert.equal(secondAdminAttempt.json?.code, 'SINGLE_ADMIN_VIOLATION');

    const addEd = await reqJson(baseUrl, 'POST', `/api/orgs/${orgId}/members`, {
      token: adminToken,
      body: { email: 'editor@acme.test', role: 'editor' }
    });
    assert.equal(addEd.status, 201);

    const addVw = await reqJson(baseUrl, 'POST', `/api/orgs/${orgId}/members`, {
      token: adminToken,
      body: { email: 'viewer@acme.test', role: 'viewer' }
    });
    assert.equal(addVw.status, 201);

    const promoteAdmin = await reqJson(baseUrl, 'PATCH', `/api/orgs/${orgId}/members/usr_org_ed`, {
      token: adminToken,
      body: { role: 'admin' }
    });
    assert.equal(promoteAdmin.status, 409);
    assert.equal(promoteAdmin.json?.code, 'SINGLE_ADMIN_VIOLATION');

    const demoteSelf = await reqJson(baseUrl, 'PATCH', `/api/orgs/${orgId}/members/usr_ent_admin_org`, {
      token: adminToken,
      body: { role: 'editor' }
    });
    assert.equal(demoteSelf.status, 409);
    assert.equal(demoteSelf.json?.code, 'SINGLE_ADMIN_VIOLATION');

    const orgBookRes = await reqJson(baseUrl, 'POST', '/api/ebooks', {
      token: editorToken,
      body: { title: 'Acme Quarterly', orgId, visibility: 'restricted' }
    });
    assert.equal(orgBookRes.status, 201);
    const orgBookId = String(orgBookRes.json?.id);

    const secondOrgRes = await reqJson(baseUrl, 'POST', '/api/orgs', {
      token: adminToken,
      body: { name: 'Acme Division B' }
    });
    assert.equal(secondOrgRes.status, 201);
    const secondOrgId = String((secondOrgRes.json?.organization as { id: string }).id);
    assert.notEqual(secondOrgId, orgId);

    const headerScopedBook = await reqJson(baseUrl, 'POST', '/api/ebooks', {
      token: adminToken,
      headers: { 'x-org-id': secondOrgId },
      body: { title: 'Division B Book', visibility: 'restricted' }
    });
    assert.equal(headerScopedBook.status, 201);
    assert.equal(headerScopedBook.json?.orgId, secondOrgId);

    const divBList = await reqJson(baseUrl, 'GET', '/api/ebooks?mine=true', {
      token: adminToken,
      headers: { 'x-org-id': secondOrgId }
    });
    assert.equal(divBList.status, 200);
    const divBIds = (Array.isArray(divBList.json) ? divBList.json : []).map((b: { id: string }) => b.id);
    assert.ok(divBIds.includes(String(headerScopedBook.json?.id)));
    assert.ok(!divBIds.includes(orgBookId));

    assert.equal(
      (await reqJson(baseUrl, 'PUT', `/api/ebooks/${orgBookId}`, { token: viewerToken, body: { title: 'Viewer Cannot Edit' } })).status,
      403
    );
    assert.equal(
      (await reqJson(baseUrl, 'GET', `/api/ebooks/${orgBookId}`, { token: viewerToken })).status,
      200
    );

    assert.equal(
      (await reqJson(baseUrl, 'GET', `/api/ebooks/${orgBookId}`, { token: outsiderToken })).status,
      403
    );
    assert.equal(
      (await reqJson(baseUrl, 'GET', `/api/orgs/${orgId}/members`, { token: outsiderToken })).status,
      403
    );

    const suspendRes = await reqJson(baseUrl, 'PATCH', `/api/orgs/${orgId}/members/usr_org_ed/status`, {
      token: adminToken,
      body: { status: 'suspended' }
    });
    assert.equal(suspendRes.status, 200);

    const suspendedAccess = await reqJson(baseUrl, 'GET', `/api/auth/me/access?orgId=${orgId}`, { token: editorToken });
    assert.equal(suspendedAccess.status, 403);
    assert.equal(suspendedAccess.json?.code, 'ORG_MEMBER_SUSPENDED');

    assert.equal(
      (await reqJson(baseUrl, 'POST', '/api/ebooks', { token: editorToken, body: { title: 'Blocked', orgId } })).status,
      403
    );

    const reactivateRes = await reqJson(baseUrl, 'PATCH', `/api/orgs/${orgId}/members/usr_org_ed/status`, {
      token: adminToken,
      body: { status: 'active' }
    });
    assert.equal(reactivateRes.status, 200);
    assert.equal(
      (await reqJson(baseUrl, 'PUT', `/api/ebooks/${orgBookId}`, { token: editorToken, body: { title: 'Acme Updated' } })).status,
      200
    );

    assert.equal((await reqJson(baseUrl, 'DELETE', `/api/orgs/${orgId}/members/usr_org_vw`, { token: adminToken })).status, 204);
    assert.equal((await reqJson(baseUrl, 'GET', `/api/ebooks/${orgBookId}`, { token: viewerToken })).status, 403);

    console.log('ALL ENTERPRISE ORGANIZATION GOVERNANCE TESTS PASSED!');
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
