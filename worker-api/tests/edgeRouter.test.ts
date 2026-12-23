import { describe, expect, it, vi } from 'vitest';
import {
  buildProxyRequest,
  handleRequest,
  parseWorkerApiPrefixes,
  shouldRouteToWorkerApi,
  type Env
} from '../../workers/edge-router';

describe('edge-router Strangler routing', () => {
  it('parses prefixes cleanly and avoids false subpath matches', () => {
    const defaults = parseWorkerApiPrefixes(undefined);
    expect(defaults).toContain('/api/categories');
    expect(defaults).toContain('/api/collections');
    expect(defaults).toContain('/api/media');
    expect(defaults).toContain('/api/v1/media');
    expect(defaults).toContain('/api/auth');
    expect(defaults).toContain('/api/workspaces');
    expect(defaults).toContain('/api/shares');
    expect(defaults).toContain('/api/security/verify-turnstile');
    expect(parseWorkerApiPrefixes('')).toEqual([]);
    expect(parseWorkerApiPrefixes(' /api/categories/ , /api/media ')).toEqual([
      '/api/categories',
      '/api/media'
    ]);

    expect(shouldRouteToWorkerApi('/api/categories', defaults)).toBe(true);
    expect(shouldRouteToWorkerApi('/api/categories/123', defaults)).toBe(true);
    expect(shouldRouteToWorkerApi('/api/media/presign', defaults)).toBe(true);
    expect(shouldRouteToWorkerApi('/api/v1/media/abc/confirm', defaults)).toBe(true);
    expect(shouldRouteToWorkerApi('/api/media-extra', defaults)).toBe(false);
    expect(shouldRouteToWorkerApi('/api/flipbooks', defaults)).toBe(true);
    expect(shouldRouteToWorkerApi('/api/ebooks', defaults)).toBe(true);
    expect(shouldRouteToWorkerApi('/api/billing/plans', defaults)).toBe(true);
    expect(shouldRouteToWorkerApi('/api/orgs', defaults)).toBe(true);
    expect(shouldRouteToWorkerApi('/api/privacy/exports', defaults)).toBe(true);
    expect(shouldRouteToWorkerApi('/webhooks/clerk', defaults)).toBe(true);
    expect(shouldRouteToWorkerApi('/api/webhooks/razorpay', defaults)).toBe(true);
    expect(shouldRouteToWorkerApi('/api/webhooks/dead-letters', defaults)).toBe(true);
    expect(shouldRouteToWorkerApi('/some-static-page', defaults)).toBe(false);

    const wildcard = parseWorkerApiPrefixes('*');
    expect(wildcard).toEqual(['*']);
    expect(shouldRouteToWorkerApi('/api/anything', wildcard)).toBe(true);
    expect(shouldRouteToWorkerApi('/webhooks/clerk', wildcard)).toBe(true);
    expect(shouldRouteToWorkerApi('/healthz', wildcard)).toBe(true);
    expect(shouldRouteToWorkerApi('/dashboard', wildcard)).toBe(false);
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
    const proxied = buildProxyRequest(req, 'https://render.example.com/api/categories');
    expect(proxied.headers.get('authorization')).toBe('Bearer jwt-123');
    expect(proxied.headers.get('cookie')).toBe('__session=abc');
    expect(proxied.headers.get('x-request-id')).toBe('req-456');
    expect(proxied.headers.get('origin')).toBe('https://flipverse-books.vercel.app');
    expect(proxied.headers.get('if-match')).toBe('"v3"');
    expect(proxied.headers.get('x-org-id')).toBe('org_9');
    expect(proxied.headers.get('cf-connecting-ip')).toBe('203.0.113.10');
  });

  it('dispatches migrated routes to API_WORKER and unmigrated routes to API_BACKEND_URL', async () => {
    const workerFetch = vi.fn(async (req: Request | string) => {
      const url = typeof req === 'string' ? req : req.url;
      return new Response(JSON.stringify({ via: 'worker', url }), { status: 200 });
    });
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      return new Response(JSON.stringify({ via: 'render', url }), { status: 200 });
    });

    const env: Env = {
      API_WORKER: { fetch: workerFetch },
      API_BACKEND_URL: 'https://flipverse-api.onrender.com',
      WORKER_API_PREFIXES: '/api/categories,/api/collections,/api/media,/api/v1/media'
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
    expect(fbBody.via).toBe('render');
    expect(fbBody.url).toBe('https://flipverse-api.onrender.com/api/flipbooks');

    fetchSpy.mockRestore();
  });
});
