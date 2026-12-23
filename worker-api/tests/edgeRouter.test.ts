import { describe, expect, it, vi } from 'vitest';
import {
  buildProxyRequest,
  handleRequest,
  isWorkerApiPath,
  type Env
} from '../../workers/edge-router';

describe('edge-router direct API_WORKER routing', () => {
  it('matches all API, webhook, upload, and health paths only', () => {
    expect(isWorkerApiPath('/api')).toBe(true);
    expect(isWorkerApiPath('/api/categories')).toBe(true);
    expect(isWorkerApiPath('/api/categories/123')).toBe(true);
    expect(isWorkerApiPath('/api/flipbooks')).toBe(true);
    expect(isWorkerApiPath('/api/ebooks')).toBe(true);
    expect(isWorkerApiPath('/api/billing/plans')).toBe(true);
    expect(isWorkerApiPath('/api/orgs')).toBe(true);
    expect(isWorkerApiPath('/api/privacy/exports')).toBe(true);
    expect(isWorkerApiPath('/v1/media/abc')).toBe(true);
    expect(isWorkerApiPath('/uploads/file.pdf')).toBe(true);
    expect(isWorkerApiPath('/webhooks/clerk')).toBe(true);
    expect(isWorkerApiPath('/api/webhooks/razorpay')).toBe(true);
    expect(isWorkerApiPath('/healthz')).toBe(true);
    expect(isWorkerApiPath('/readyz')).toBe(true);
    expect(isWorkerApiPath('/dashboard')).toBe(false);
    expect(isWorkerApiPath('/some-static-page')).toBe(false);
  });

  it('preserves required headers on proxied requests', () => {
    const req = new Request('https://flipverse.app/api/categories', {
      method: 'GET',
      headers: {
        Authorization: 'Bearer jwt-123',
        Cookie: '__session=abc',
        'X-Request-ID': 'req-456',
        Origin: 'https://flipverse-books.vercel.app',
        'If-Match': '"v3"',
        'X-Org-Id': 'org_9',
        'CF-Connecting-IP': '203.0.113.10'
      }
    });
    const proxied = buildProxyRequest(req, 'https://flipverse.app/api/categories');
    expect(proxied.headers.get('authorization')).toBe('Bearer jwt-123');
    expect(proxied.headers.get('cookie')).toBe('__session=abc');
    expect(proxied.headers.get('x-request-id')).toBe('req-456');
    expect(proxied.headers.get('origin')).toBe('https://flipverse-books.vercel.app');
    expect(proxied.headers.get('if-match')).toBe('"v3"');
    expect(proxied.headers.get('x-org-id')).toBe('org_9');
    expect(proxied.headers.get('cf-connecting-ip')).toBe('203.0.113.10');
  });

  it('dispatches all API traffic directly to API_WORKER and returns 503 when unbound', async () => {
    const workerFetch = vi.fn(async (req: Request | string) => {
      const url = typeof req === 'string' ? req : req.url;
      return new Response(JSON.stringify({ via: 'worker', url }), { status: 200 });
    });

    const env: Env = {
      API_WORKER: { fetch: workerFetch }
    };

    const catRes = await handleRequest(
      new Request('https://flipverse.app/api/categories?x=1', {
        headers: { Authorization: 'Bearer abc', 'X-Request-ID': 'r1' }
      }),
      env
    );
    expect(workerFetch).toHaveBeenCalledTimes(1);
    const catBody = (await catRes.json()) as { via: string; url: string };
    expect(catBody.via).toBe('worker');
    expect(catBody.url).toBe('https://flipverse.app/api/categories?x=1');

    const fbRes = await handleRequest(
      new Request('https://flipverse.app/api/flipbooks', {
        headers: { Authorization: 'Bearer abc' }
      }),
      env
    );
    const fbBody = (await fbRes.json()) as { via: string; url: string };
    expect(fbBody.via).toBe('worker');
    expect(fbBody.url).toBe('https://flipverse.app/api/flipbooks');

    const unboundRes = await handleRequest(
      new Request('https://flipverse.app/api/flipbooks'),
      {}
    );
    expect(unboundRes.status).toBe(503);
  });
});
