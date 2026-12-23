import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createApp } from '../src/index';
import type { Env } from '../src/config/env';
import { decodeAndValidate, sanitizeJsonValue } from '../src/http/httpx/decode';
import { parseOffsetPage } from '../src/http/httpx/pagination';

function mockEnv(overrides: Partial<Env> = {}): Env {
  return {
    NODE_ENV: 'development',
    HYPERDRIVE: { connectionString: '' } as Hyperdrive,
    R2_BUCKET: {} as R2Bucket,
    CACHE_KV: {} as KVNamespace,
    APP_ORIGIN: 'https://flipverse-books.vercel.app',
    R2_BUCKET_NAME: 'flipverse',
    ...overrides
  };
}

describe('httpx helpers & app shell', () => {
  it('strips prototype-pollution keys recursively', () => {
    const dirty = JSON.parse('{"ok":1,"__proto__":{"polluted":true},"nested":{"constructor":"bad","keep":2}}');
    const clean = sanitizeJsonValue(dirty) as Record<string, unknown>;
    expect(clean.ok).toBe(1);
    expect(Object.prototype.hasOwnProperty.call(clean, '__proto__')).toBe(false);
    expect(clean.nested).toEqual({ keep: 2 });
  });

  it('decodes and validates JSON with Zod and enforces maxBytes', async () => {
    const schema = z.object({ title: z.string().min(1) });
    const goodReq = new Request('http://localhost/test', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'Book' })
    });
    expect(await decodeAndValidate(goodReq, schema, 1024)).toEqual({ title: 'Book' });

    const badReq = new Request('http://localhost/test', {
      method: 'POST',
      body: JSON.stringify({ title: '' })
    });
    await expect(decodeAndValidate(badReq, schema, 1024)).rejects.toMatchObject({
      status: 422,
      code: 'VALIDATION_ERROR'
    });

    const bigReq = new Request('http://localhost/test', {
      method: 'POST',
      body: JSON.stringify({ title: 'x'.repeat(200) })
    });
    await expect(decodeAndValidate(bigReq, schema, 50)).rejects.toMatchObject({
      status: 413,
      code: 'PAYLOAD_TOO_LARGE'
    });
  });

  it('parses bounded offset pagination', () => {
    expect(parseOffsetPage(new URL('http://localhost/?page=3&limit=10'))).toEqual({
      limit: 10,
      offset: 20
    });
    expect(parseOffsetPage(new URL('http://localhost/?limit=999&offset=-5'), 20, 100)).toEqual({
      limit: 100,
      offset: 0
    });
  });

  it('serves /healthz, /readyz, security headers, auth gate, and canonical 404', async () => {
    const app = createApp();
    const env = mockEnv();

    const healthRes = await app.request('/healthz', {}, env);
    expect(healthRes.status).toBe(200);
    expect(healthRes.headers.get('x-content-type-options')).toBe('nosniff');
    expect(healthRes.headers.get('x-request-id')).toBeTruthy();

    const readyRes = await app.request('/readyz', {}, env);
    expect(readyRes.status).toBe(200);
    const readyBody = (await readyRes.json()) as { checks: { db: string; r2: string } };
    expect(readyBody.checks.r2).toBe('ok');

    const unauthRes = await app.request('/api/storage/status', {}, env);
    expect(unauthRes.status).toBe(401);
    const unauthBody = (await unauthRes.json()) as { code: string; retryable: boolean };
    expect(unauthBody.code).toBe('AUTH_REQUIRED');
    expect(unauthBody.retryable).toBe(false);

    const notFoundRes = await app.request('/does-not-exist', {}, env);
    expect(notFoundRes.status).toBe(404);
    expect(((await notFoundRes.json()) as { code: string }).code).toBe('RESOURCE_NOT_FOUND');

    const optionsRes = await app.request(
      '/healthz',
      { method: 'OPTIONS', headers: { origin: 'https://flipverse-books.vercel.app' } },
      env
    );
    expect(optionsRes.status).toBe(204);
    expect(optionsRes.headers.get('access-control-allow-origin')).toBe(
      'https://flipverse-books.vercel.app'
    );
  });
});
