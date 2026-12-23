import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/index';
import type { Env } from '../src/config/env';
import { hmacSignHex, sha256Hex } from '../src/util/crypto';

function createMockKv() {
  const store = new Map<string, string>();
  return {
    store,
    kv: {
      get: vi.fn(async (key: string) => store.get(key) ?? null),
      put: vi.fn(async (key: string, val: string) => {
        store.set(key, val);
      }),
      delete: vi.fn(async (key: string) => {
        store.delete(key);
      })
    } as unknown as KVNamespace
  };
}

function makeEnv(overrides: Partial<Env> = {}): Env {
  const { kv } = createMockKv();
  return {
    HYPERDRIVE: { connectionString: 'postgres://localhost:5432/test' } as Hyperdrive,
    R2_BUCKET: {
      head: vi.fn(async () => null),
      get: vi.fn(async () => null),
      put: vi.fn(async () => undefined),
      delete: vi.fn(async () => undefined),
      list: vi.fn(async () => ({ objects: [], truncated: false }))
    } as unknown as R2Bucket,
    CACHE_KV: kv,
    NODE_ENV: 'test',
    CLERK_ISSUER_URL: 'https://clerk.example.com',
    RAZORPAY_KEY_ID: 'rzp_test_123',
    RAZORPAY_KEY_SECRET: 'rzp_secret_xyz',
    ...overrides
  };
}

describe('platform routes and Phase 3B wiring', () => {
  it('serves cached public /api/plans and /api/billing/plans', async () => {
    const app = createApp();
    const env = makeEnv();

    const plansRes = await app.fetch(new Request('https://api.example.com/api/plans'), env);
    expect(plansRes.status).toBe(200);
    expect(plansRes.headers.get('cache-control')).toContain('max-age=300');
    const plansBody = (await plansRes.json()) as { standard: { dailyShareLimit: number } };
    expect(plansBody.standard.dailyShareLimit).toBe(200);

    const billingRes = await app.fetch(
      new Request('https://api.example.com/api/billing/plans'),
      env
    );
    expect(billingRes.status).toBe(200);
    const billingBody = (await billingRes.json()) as { plans: Array<{ slug: string }> };
    expect(billingBody.plans.map((p) => p.slug)).toEqual(['free', 'standard', 'enterprise']);
  });

  it('requires auth for protected Phase 3B routes', async () => {
    const app = createApp();
    const env = makeEnv();
    const paths: Array<[string, string]> = [
      ['POST', '/api/flipbooks'],
      ['POST', '/api/ebooks/uploads/presign'],
      ['POST', '/api/ebooks/123e4567-e89b-12d3-a456-426614174000/sync-r2'],
      ['POST', '/api/ebooks/123e4567-e89b-12d3-a456-426614174000/replace-pdf'],
      ['POST', '/api/ebooks/123e4567-e89b-12d3-a456-426614174000/assets'],
      ['GET', '/api/developer/keys'],
      ['POST', '/api/developer/webhooks'],
      ['POST', '/api/billing/subscribe'],
      ['POST', '/api/billing/change-plan'],
      ['POST', '/api/billing/cancel'],
      ['GET', '/api/orgs']
    ];
    for (const [method, path] of paths) {
      const res = await app.fetch(new Request(`https://api.example.com${path}`, { method }), env);
      expect(res.status, `${method} ${path}`).toBe(401);
    }
  });

  it('computes Razorpay HMAC-SHA256 signatures and SHA-256 key hashes cleanly', async () => {
    const sig = await hmacSignHex('pay_1|sub_1', 'rzp_secret_xyz');
    expect(sig).toMatch(/^[0-9a-f]{64}$/);
    const keyHash = await sha256Hex('fb_live_abcdef123456');
    expect(keyHash).toMatch(/^[0-9a-f]{64}$/);
    expect(keyHash).not.toContain('fb_live_');
  });

  it('serves custom domain resolution from caches.default without hitting Postgres or CACHE_KV', async () => {
    const app = createApp();
    const store = new Map<string, Response>();
    (globalThis as unknown as { caches?: { default?: Cache } }).caches = {
      default: {
        match: async (req: Request | string) => {
          const hit = store.get(typeof req === 'string' ? req : req.url);
          return hit ? hit.clone() : undefined;
        },
        put: async (req: Request | string, res: Response) => {
          store.set(typeof req === 'string' ? req : req.url, res.clone());
        },
        delete: async (req: Request | string) => store.delete(typeof req === 'string' ? req : req.url)
      } as Cache
    };
    const { writeEdgeCacheJson } = await import('../src/platform/cache/edgeCache');
    await writeEdgeCacheJson('cdom', 'books.acme.com', {
      domain: 'books.acme.com',
      flipbookId: '123e4567-e89b-12d3-a456-426614174000'
    });
    const { kv } = createMockKv();
    const env = makeEnv({ CACHE_KV: kv });

    try {
      const res = await app.fetch(
        new Request('https://api.example.com/api/custom-domains/resolve?domain=books.acme.com'),
        env
      );
      expect(res.status).toBe(200);
      const body = (await res.json()) as { domain: string; flipbookId: string };
      expect(body.domain).toBe('books.acme.com');
      expect(body.flipbookId).toBe('123e4567-e89b-12d3-a456-426614174000');
    } finally {
      delete (globalThis as unknown as { caches?: unknown }).caches;
    }
  });

  it('serves public flipbook metadata from caches.default with ETag 304 support', async () => {
    const app = createApp();
    const store = new Map<string, Response>();
    (globalThis as unknown as { caches?: { default?: Cache } }).caches = {
      default: {
        match: async (req: Request | string) => {
          const hit = store.get(typeof req === 'string' ? req : req.url);
          return hit ? hit.clone() : undefined;
        },
        put: async (req: Request | string, res: Response) => {
          store.set(typeof req === 'string' ? req : req.url, res.clone());
        },
        delete: async (req: Request | string) => store.delete(typeof req === 'string' ? req : req.url)
      } as Cache
    };
    const { writeEdgeCacheJson } = await import('../src/platform/cache/edgeCache');
    await writeEdgeCacheJson('fb_pub', 'demo-book', {
      id: '123e4567-e89b-12d3-a456-426614174000',
      slug: 'demo-book',
      title: 'Demo',
      visibility: 'public',
      passwordProtected: false,
      version: 5,
      pages: [],
      settings: {}
    });
    const { kv } = createMockKv();
    const env = makeEnv({ CACHE_KV: kv });

    try {
      const res = await app.fetch(
        new Request('https://api.example.com/api/flipbooks/demo-book'),
        env
      );
      expect(res.status).toBe(200);
      expect(res.headers.get('etag')).toBe('"v5"');

      const res304 = await app.fetch(
        new Request('https://api.example.com/api/flipbooks/demo-book', {
          headers: { 'If-None-Match': '"v5"' }
        }),
        env
      );
      expect(res304.status).toBe(304);
    } finally {
      delete (globalThis as unknown as { caches?: unknown }).caches;
    }
  });

  it('handles native R2 range streaming on GET /api/assets/r2/* with 206 Partial Content', async () => {
    const app = createApp();
    const rangeBody = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]);
    const secret = 'asset-signing-secret';
    const path = '/api/assets/r2/flipbooks%2F1%2Fsample.pdf';
    const exp = String(Math.floor(Date.now() / 1000) + 300);
    const { hmacSignBase64Url } = await import('../src/util/crypto');
    const sig = await hmacSignBase64Url(`fid1:${path}:${exp}`, secret);

    const env = makeEnv({
      ASSET_SIGNING_SECRET: secret,
      R2_BUCKET: {
        get: vi.fn(async () => ({
          body: new ReadableStream({
            start(controller) {
              controller.enqueue(rangeBody);
              controller.close();
            }
          }),
          size: 100,
          range: { offset: 0, length: 5 },
          httpMetadata: { contentType: 'application/pdf' }
        })),
        head: vi.fn(async () => null),
        put: vi.fn(async () => undefined),
        delete: vi.fn(async () => undefined),
        list: vi.fn(async () => ({ objects: [], truncated: false }))
      } as unknown as R2Bucket
    });

    const res = await app.fetch(
      new Request(`https://api.example.com${path}?fid=fid1&exp=${exp}&sig=${sig}`, {
        headers: { Range: 'bytes=0-4' }
      }),
      env
    );
    expect(res.status).toBe(206);
    expect(res.headers.get('content-range')).toBe('bytes 0-4/100');
    expect(res.headers.get('content-type')).toBe('application/pdf');
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(rangeBody);
  });

  it('rejects private/loopback webhook URLs during SSRF validation in production', async () => {
    const { validateOutboundUrl } = await import('../src/util/crypto');
    expect(() => validateOutboundUrl('http://127.0.0.1/hook', true)).toThrow();
    expect(() => validateOutboundUrl('https://169.254.169.254/latest/meta-data', true)).toThrow();
    expect(() => validateOutboundUrl('https://10.0.0.5/internal', true)).toThrow();
    expect(() => validateOutboundUrl('http://example.com/hook', true)).toThrow();
    expect(() => validateOutboundUrl('https://hooks.example.com/flipverse', true)).not.toThrow();
  });
});
