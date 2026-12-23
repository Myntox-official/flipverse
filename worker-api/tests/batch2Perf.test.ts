import { afterEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';
import { createApp } from '../src/index';
import { optionalClerkAuth, requireClerkAuth } from '../src/http/middleware/clerkAuth';
import { ClerkJwtVerifier } from '../src/platform/clerk/verifier';
import {
  deleteEdgeCacheKey,
  readEdgeCacheJson,
  writeEdgeCacheJson
} from '../src/platform/cache/edgeCache';
import {
  fetchFlipbookMetadata,
  resolveCustomDomainFlipbookId
} from '../../workers/edge-router';

function installMockCaches() {
  const store = new Map<string, Response>();
  const mockCache = {
    match: vi.fn(async (req: Request | string) => {
      const key = typeof req === 'string' ? req : req.url;
      const res = store.get(key);
      return res ? res.clone() : undefined;
    }),
    put: vi.fn(async (req: Request | string, res: Response) => {
      const key = typeof req === 'string' ? req : req.url;
      store.set(key, res.clone());
    }),
    delete: vi.fn(async (req: Request | string) => {
      const key = typeof req === 'string' ? req : req.url;
      return store.delete(key);
    })
  };
  (globalThis as unknown as { caches?: { default?: typeof mockCache } }).caches = {
    default: mockCache
  };
  return { store, mockCache };
}

afterEach(() => {
  delete (globalThis as unknown as { caches?: unknown }).caches;
});

describe('Batch 2 edge cache, CORS, and Razorpay-optional boot', () => {
  it('stores, reads, and deletes JSON via caches.default with Cache-Control', async () => {
    const { mockCache } = installMockCaches();
    await writeEdgeCacheJson('ai_summary', 'book1:v2', { summary: 'cached' }, 3600, 7200);
    expect(mockCache.put).toHaveBeenCalledTimes(1);
    const putReq = mockCache.put.mock.calls[0][0] as Request;
    const putRes = mockCache.put.mock.calls[0][1] as Response;
    expect(putReq.url).toBe('https://cache.flipverse.internal/ai_summary/book1%3Av2');
    expect(putRes.headers.get('Cache-Control')).toContain('max-age=3600');

    const hit = await readEdgeCacheJson<{ summary: string }>('ai_summary', 'book1:v2');
    expect(hit).toEqual({ summary: 'cached' });

    await deleteEdgeCacheKey('ai_summary', 'book1:v2');
    const miss = await readEdgeCacheJson<{ summary: string }>('ai_summary', 'book1:v2');
    expect(miss).toBeNull();
  });

  it('caches edge-router metadata and custom domain lookups in caches.default without CACHE_KV', async () => {
    const { mockCache } = installMockCaches();
    const apiFetch = vi.fn(async (req: Request | string) => {
      const url = typeof req === 'string' ? req : req.url;
      if (url.includes('/api/flipbooks/')) {
        return new Response(JSON.stringify({ id: 'fb1', title: 'Hello' }), { status: 200 });
      }
      return new Response(JSON.stringify({ flipbookId: 'fb1' }), { status: 200 });
    });

    const waitUntil = vi.fn((p: Promise<unknown>) => {
      void p;
    });
    const ctx = { waitUntil, passThroughOnException: () => undefined };
    const env = { API_WORKER: { fetch: apiFetch } };

    const meta1 = await fetchFlipbookMetadata('fb1', env, 'https://flipverse.app', ctx);
    await Promise.all(waitUntil.mock.calls.map((c) => c[0]));
    const meta2 = await fetchFlipbookMetadata('fb1', env, 'https://flipverse.app', ctx);
    expect(meta1?.title).toBe('Hello');
    expect(meta2?.title).toBe('Hello');
    expect(apiFetch).toHaveBeenCalledTimes(1);
    expect(mockCache.put).toHaveBeenCalledTimes(1);

    const dom1 = await resolveCustomDomainFlipbookId('read.example.com', env, 'https://flipverse.app', ctx);
    await Promise.all(waitUntil.mock.calls.map((c) => c[0]));
    const dom2 = await resolveCustomDomainFlipbookId('read.example.com', env, 'https://flipverse.app', ctx);
    expect(dom1).toBe('fb1');
    expect(dom2).toBe('fb1');
    expect(apiFetch).toHaveBeenCalledTimes(2);
  });

  it('returns Access-Control-Max-Age: 86400 on OPTIONS preflight and boots without Razorpay secrets', async () => {
    const app = createApp();
    const env = {
      NODE_ENV: 'production',
      APP_ORIGIN: 'https://flipverse-books.vercel.app',
      CORS_ALLOWED_ORIGINS: 'https://flipverse-books.vercel.app',
      CLERK_SECRET_KEY: 'sk_test_dummy',
      CLERK_ISSUER_URL: 'https://example.clerk.accounts.dev',
      CLERK_WEBHOOK_SIGNING_SECRET: 'whsec_test',
      R2_ACCOUNT_ID: 'acct',
      R2_ACCESS_KEY_ID: 'key',
      R2_SECRET_ACCESS_KEY: 'secret',
      R2_BUCKET_NAME: 'flipverse',
      SHARE_COOKIE_SECRET: 'share_secret',
      ASSET_SIGNING_SECRET: 'asset_secret',
      HYPERDRIVE: { connectionString: 'postgresql://user:pass@localhost:5432/db' },
      R2_BUCKET: {},
      CACHE_KV: {}
    } as never;

    const preflight = await app.request(
      'https://flipverse-worker-api.example.com/api/categories',
      {
        method: 'OPTIONS',
        headers: {
          Origin: 'https://flipverse-books.vercel.app',
          'Access-Control-Request-Method': 'GET'
        }
      },
      env
    );
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('Access-Control-Max-Age')).toBe('86400');

    const health = await app.request('https://flipverse-worker-api.example.com/healthz', {}, env);
    expect(health.status).toBe(200);

    const plans = await app.request('https://flipverse-worker-api.example.com/api/plans', {}, env);
    expect(plans.status).toBe(200);
  });

  it('verifies an invalid JWT exactly once across optionalClerkAuth and requireClerkAuth', async () => {
    const spy = vi
      .spyOn(ClerkJwtVerifier.prototype, 'verifyTokenDetailed')
      .mockResolvedValue({ ok: false, reason: 'expired' });
    const verifier = new ClerkJwtVerifier({
      clerkIssuerUrl: 'https://example.clerk.accounts.dev',
      clerkJwksUrl: '',
      clerkAuthorizedParties: []
    });
    const app = new Hono();
    app.use('*', optionalClerkAuth(verifier) as never);
    app.get('/secret', requireClerkAuth(verifier) as never, (c) => c.json({ ok: true }));

    const res = await app.request('https://api.example.com/secret', {
      headers: { Authorization: 'Bearer fake.jwt.token' }
    });
    expect(res.status).toBe(401);
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });

  it('reads JWKS from caches.default in a cold isolate without outbound fetch', async () => {
    installMockCaches();
    const keySet = {
      keys: [{ kty: 'RSA', kid: 'kid_cached', use: 'sig', n: 'abc', e: 'AQAB' }]
    };
    await writeEdgeCacheJson(
      'jwks',
      'https://example.clerk.accounts.dev/.well-known/jwks.json',
      keySet,
      900,
      300
    );

    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const verifier = new ClerkJwtVerifier({
      clerkIssuerUrl: 'https://example.clerk.accounts.dev',
      clerkJwksUrl: 'https://example.clerk.accounts.dev/.well-known/jwks.json',
      clerkAuthorizedParties: []
    });

    const header = btoa(JSON.stringify({ alg: 'RS256', kid: 'kid_cached' }))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
    const payload = btoa(JSON.stringify({ iss: 'https://example.clerk.accounts.dev' }))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');

    await verifier.verifyTokenDetailed(`${header}.${payload}.sig`);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});
