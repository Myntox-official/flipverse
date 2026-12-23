import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/index';
import type { Env } from '../src/config/env';
import { runCascadePurge } from '../src/cron/cascadePurge';
import { runR2OrphanCleanup } from '../src/cron/r2OrphanCleanup';
import { mapClerkOrgRole } from '../src/service/webhookService';
import { R2Client } from '../src/platform/r2/client';
import { loadConfig } from '../src/config/env';
import { hmacSignHex, isDisallowedHost, validateOutboundUrl } from '../src/util/crypto';
import { sortMigrationFiles } from '../scripts/migrate';
import type { Sql } from 'postgres';

function makeEnv(overrides: Partial<Env> = {}): Env {
  return {
    HYPERDRIVE: { connectionString: 'postgres://localhost:5432/test' } as Hyperdrive,
    R2_BUCKET: {
      head: vi.fn(async () => null),
      get: vi.fn(async () => null),
      put: vi.fn(async () => undefined),
      delete: vi.fn(async () => undefined),
      list: vi.fn(async () => ({ objects: [], truncated: false }))
    } as unknown as R2Bucket,
    CACHE_KV: {
      get: vi.fn(async () => null),
      put: vi.fn(async () => undefined),
      delete: vi.fn(async () => undefined)
    } as unknown as KVNamespace,
    NODE_ENV: 'test',
    CLERK_ISSUER_URL: 'https://clerk.example.com',
    CLERK_WEBHOOK_SIGNING_SECRET: 'whsec_dGVzdHNlY3JldGtleTEyMzQ1Njc4OTA=',
    RAZORPAY_WEBHOOK_SECRET: 'rzp_wh_secret_test',
    ...overrides
  };
}

describe('Phase 4 webhooks, privacy, cron, and ops scripts', () => {
  it('requires auth for privacy exports and webhook dead letters', async () => {
    const app = createApp();
    const env = makeEnv();
    const protectedRoutes: Array<[string, string]> = [
      ['GET', '/api/privacy/exports'],
      ['POST', '/api/privacy/exports'],
      ['GET', '/api/privacy/exports/123e4567-e89b-12d3-a456-426614174000'],
      ['GET', '/api/privacy/exports/123e4567-e89b-12d3-a456-426614174000/download'],
      ['GET', '/api/webhooks/dead-letters']
    ];
    for (const [method, path] of protectedRoutes) {
      const res = await app.fetch(new Request(`https://api.example.com${path}`, { method }), env);
      expect(res.status, `${method} ${path}`).toBe(401);
    }
  });

  it('rejects Clerk webhooks with missing or invalid Svix headers', async () => {
    const app = createApp();
    const env = makeEnv();
    const res = await app.fetch(
      new Request('https://api.example.com/webhooks/clerk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'user.created', data: { id: 'user_1' } })
      }),
      env
    );
    expect(res.status).toBe(401);
  });

  it('rejects Razorpay webhooks when secret is missing or signature is invalid', async () => {
    const app = createApp();
    const body = JSON.stringify({ event: 'subscription.activated', payload: {} });

    const missingRes = await app.fetch(
      new Request('https://api.example.com/webhooks/razorpay', {
        method: 'POST',
        body
      }),
      makeEnv({ RAZORPAY_WEBHOOK_SECRET: '' })
    );
    expect(missingRes.status).toBe(503);

    const badSigRes = await app.fetch(
      new Request('https://api.example.com/webhooks/razorpay', {
        method: 'POST',
        headers: { 'x-razorpay-signature': 'deadbeef' },
        body
      }),
      makeEnv()
    );
    expect(badSigRes.status).toBe(401);

    const validSig = await hmacSignHex(body, 'rzp_wh_secret_test');
    expect(validSig).toMatch(/^[0-9a-f]{64}$/);
  });

  it('maps Clerk org roles accurately', () => {
    expect(mapClerkOrgRole('org:admin')).toBe('admin');
    expect(mapClerkOrgRole('admin')).toBe('admin');
    expect(mapClerkOrgRole('org:editor')).toBe('editor');
    expect(mapClerkOrgRole('org:member')).toBe('editor');
    expect(mapClerkOrgRole('org:viewer')).toBe('viewer');
    expect(mapClerkOrgRole('unknown')).toBe('viewer');
  });

  it('enforces strict SSRF protection matching privacy_ssrf_test.go', () => {
    const blockedHosts = [
      'localhost',
      '127.0.0.1',
      '10.0.0.1',
      '172.16.5.10',
      '192.168.1.1',
      '169.254.169.254',
      '100.64.0.1',
      '::1',
      '[::1]',
      'fe80::1',
      'fc00::1',
      'fd00::1',
      '::ffff:127.0.0.1',
      'service.internal',
      'app.local'
    ];
    for (const host of blockedHosts) {
      expect(isDisallowedHost(host), `expected blocked: ${host}`).toBe(true);
    }

    expect(() => validateOutboundUrl('file:///etc/passwd', true)).toThrow();
    expect(() => validateOutboundUrl('https://user:pass@example.com/hook', true)).toThrow();
    expect(() => validateOutboundUrl('http://example.com/hook', true)).toThrow();
    expect(() => validateOutboundUrl('https://169.254.169.254/latest/meta-data', true)).toThrow();
    expect(() => validateOutboundUrl('https://hooks.flipverse.app/webhook', true)).not.toThrow();
  });

  it('runs cascadePurge across canonical, stored, and legacy R2 prefixes', async () => {
    const deleteObjects = vi.fn(async () => undefined);
    const deletePrefix = vi.fn(async () => 2);
    const r2 = new R2Client(
      {
        delete: deleteObjects,
        list: vi.fn(async () => ({ objects: [{ key: 'k1' }, { key: 'k2' }], truncated: false })),
        get: vi.fn(async () => null),
        put: vi.fn(async () => undefined),
        head: vi.fn(async () => null)
      } as unknown as R2Bucket,
      loadConfig(makeEnv())
    );
    r2.deletePrefix = deletePrefix;

    const mockSql = vi.fn(async (strings: TemplateStringsArray) => {
      const q = strings.join('?').replace(/\s+/g, ' ').trim();
      if (q.includes('SELECT id::text AS id, org_id::text')) {
        return [
          {
            id: 'book-123',
            org_id: 'org_9',
            storage_path: 'flipbooks/book-123/source/a.pdf',
            r2_prefix: 'flipbooks/book-123/'
          }
        ];
      }
      if (q.includes('DELETE FROM public.flipbooks')) {
        return [];
      }
      if (q.includes('SELECT id::text AS id, object_key')) {
        return [
          {
            id: '33333333-3333-4333-8333-333333333333',
            object_key: 'exports/user_1/exp-1.json'
          }
        ];
      }
      if (q.includes('UPDATE public.privacy_exports')) {
        return { count: 1 };
      }
      return [];
    }) as unknown as Sql<Record<string, unknown>>;

    const summary = await runCascadePurge(mockSql, r2);
    expect(summary.purgedFlipbooks).toBe(1);
    expect(summary.purgedExports).toBe(1);
    expect(deleteObjects).toHaveBeenCalledTimes(2);
    expect(deletePrefix).toHaveBeenCalledWith('flipbooks/book-123/');
    expect(deletePrefix).toHaveBeenCalledWith('org_9/book-123/');
    expect(deletePrefix).toHaveBeenCalledWith('public/book-123/');
  });

  it('runs r2OrphanCleanup with bounded concurrency and marks deleted rows', async () => {
    const deleteObj = vi.fn(async () => undefined);
    const r2 = new R2Client(
      {
        delete: deleteObj,
        list: vi.fn(async () => ({ objects: [], truncated: false })),
        get: vi.fn(async () => null),
        put: vi.fn(async () => undefined),
        head: vi.fn(async () => null)
      } as unknown as R2Bucket,
      loadConfig(makeEnv())
    );

    const mockSql = vi.fn(async (strings: TemplateStringsArray) => {
      const q = strings.join(' ');
      if (q.includes('SELECT')) {
        return [
          {
            id: '123e4567-e89b-12d3-a456-426614174001',
            workspace_id: '123e4567-e89b-12d3-a456-426614174010',
            uploaded_by: 'u1',
            object_key: 'workspaces/ws/media/a.png',
            content_type: 'image/png',
            size_bytes: 100,
            status: 'pending',
            created_at: '2026-01-01T00:00:00Z',
            updated_at: '2026-01-01T00:00:00Z'
          }
        ];
      }
      return [];
    }) as unknown as Sql<Record<string, unknown>>;

    const summary = await runR2OrphanCleanup(mockSql, r2);
    expect(summary).toEqual({ scanned: 1, deleted: 1, failed: 0 });
    expect(deleteObj).toHaveBeenCalledWith('workspaces/ws/media/a.png');
  });

  it('sorts SQL migration files in strict numeric order', () => {
    const sorted = sortMigrationFiles([
      '018_supabase_hardening.sql',
      'README.md',
      '010_sharing.sql',
      '002_indexes.sql',
      '001_neon_schema.sql',
      '2_early.sql'
    ]);
    expect(sorted).toEqual([
      '001_neon_schema.sql',
      '002_indexes.sql',
      '2_early.sql',
      '010_sharing.sql',
      '018_supabase_hardening.sql'
    ]);
  });
});
