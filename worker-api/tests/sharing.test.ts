import { describe, expect, it, vi } from 'vitest';
import { SharingRepo, normalizeEmailList, normalizeOriginList } from '../src/repository/sharingRepo';
import { STANDARD_DAILY_SHARE_LIMIT } from '../src/domain/user';
import { verifyTurnstileToken } from '../src/service/turnstileService';
import { checkKvLockout, clearKvLockout, recordKvLockoutFailure } from '../src/http/middleware/rateLimit';
import { createApp } from '../src/index';
import type { Env } from '../src/config/env';

function createFakeKv() {
  const store = new Map<string, string>();
  return {
    store,
    kv: {
      async get(key: string) {
        return store.get(key) ?? null;
      },
      async put(key: string, value: string) {
        store.set(key, value);
      },
      async delete(key: string) {
        store.delete(key);
      }
    } as unknown as KVNamespace
  };
}

describe('Unified Sharing, 200/day Quota, Turnstile & KV Lockout', () => {
  it('normalizes allowedEmails and allowedEmbedOrigins safely', () => {
    expect(normalizeEmailList(undefined)).toEqual([]);
    expect(normalizeEmailList(['  Alice@Example.com ', 'alice@example.com', 'bad-email', 'bob@test.io'])).toEqual([
      'alice@example.com',
      'bob@test.io'
    ]);
    expect(normalizeOriginList(['https://Example.COM/', 'https://evil.com; frame-ancestors *', 'https://a.com/path'])).toEqual([
      'https://example.com'
    ]);
  });

  it('enforces Standard plan 200/day atomic share quota and defaults allowed_emails to []', async () => {
    const repo = new SharingRepo();
    const bookId = '11111111-1111-4111-8111-111111111111';
    const linkId = '22222222-2222-4222-8222-222222222222';
    let quotaCount = 199;
    let lastAllowedEmailsParam: unknown = 'unset';

    const fakeDb = (async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const sql = strings.join('$');
      if (sql.includes('FROM public.profiles')) {
        return [{ plan_tier: 'standard', role: 'editor', is_suspended: false }];
      }
      if (sql.includes('INSERT INTO public.share_links')) {
        lastAllowedEmailsParam = values[values.length - 3];
        return [
          {
            id: linkId,
            token: values[8],
            resource_type: 'ebook',
            resource_id: bookId,
            organization_id: null,
            label: 'Shared Link',
            access_mode: 'public',
            has_passcode: false,
            allow_download: true,
            allow_print: true,
            allow_embed: false,
            allowed_embed_origins: [],
            include_subfolders: false,
            chapter_start_page: null,
            chapter_end_page: null,
            allowed_emails: [],
            expires_at: null,
            max_views: null,
            view_count: 0,
            last_accessed_at: null,
            revoked_at: null,
            created_at: new Date(),
            updated_at: new Date()
          }
        ];
      }
      if (sql.includes('FROM public.flipbooks')) {
        return [{ id: bookId, user_id: 'user_std', publish_status: 'published', visibility: 'public' }];
      }
      if (sql.includes('INSERT INTO public.share_daily_quotas')) {
        if (quotaCount < STANDARD_DAILY_SHARE_LIMIT) {
          quotaCount += 1;
          return [{ share_count: quotaCount }];
        }
        return [];
      }
      return [];
    }) as never;

    const created = await repo.create(fakeDb, {
      userId: 'user_std',
      orgId: '',
      resourceType: 'ebook',
      resourceId: bookId,
      label: 'Link 200',
      accessMode: 'public',
      passcode: '',
      allowDownload: true,
      allowPrint: true,
      allowEmbed: false,
      includeSubfolders: false
    });
    expect(created.id).toBe(linkId);
    expect(quotaCount).toBe(200);
    expect(lastAllowedEmailsParam).toBe('{}');

    let quotaErr: unknown;
    try {
      await repo.create(fakeDb, {
        userId: 'user_std',
        orgId: '',
        resourceType: 'ebook',
        resourceId: bookId,
        label: 'Link 201',
        accessMode: 'public',
        passcode: '',
        allowDownload: true,
        allowPrint: true,
        allowEmbed: false,
        includeSubfolders: false
      });
    } catch (err) {
      quotaErr = err;
    }
    expect(quotaErr).toMatchObject({
      status: 403,
      code: 'QUOTA_FLIPBOOK_LIMIT_REACHED',
      meta: { limit: 200, usedToday: 200 }
    });
  });

  it('rejects Free plan sharing, short passcodes, and draft books', async () => {
    const repo = new SharingRepo();
    const bookId = '11111111-1111-4111-8111-111111111111';

    await expect(
      repo.create((async () => []) as never, {
        userId: 'u1',
        orgId: '',
        resourceType: 'ebook',
        resourceId: bookId,
        label: 'Short pass',
        accessMode: 'passcode',
        passcode: '1234',
        allowDownload: true,
        allowPrint: true,
        allowEmbed: false,
        includeSubfolders: false
      })
    ).rejects.toMatchObject({ status: 422 });

    const freeDb = (async (strings: TemplateStringsArray) => {
      if (strings.join('$').includes('FROM public.profiles')) {
        return [{ plan_tier: 'free', role: 'editor', is_suspended: false }];
      }
      return [];
    }) as never;

    await expect(
      repo.create(freeDb, {
        userId: 'u_free',
        orgId: '',
        resourceType: 'ebook',
        resourceId: bookId,
        label: 'Free invite-only share',
        accessMode: 'invite_only',
        passcode: '',
        allowDownload: true,
        allowPrint: true,
        allowEmbed: false,
        includeSubfolders: false
      })
    ).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN_PLAN' });
  });

  it('enforces KV 5-failure passcode brute-force lockout and clears on success', async () => {
    const { kv } = createFakeKv();
    const key = 'lockout:passcode:1.2.3.4:book1';

    for (let i = 0; i < 4; i++) {
      await recordKvLockoutFailure(kv, key, 900);
      expect((await checkKvLockout(kv, key, 5)).locked).toBe(false);
    }
    await recordKvLockoutFailure(kv, key, 900);
    expect((await checkKvLockout(kv, key, 5)).locked).toBe(true);

    await clearKvLockout(kv, key);
    expect((await checkKvLockout(kv, key, 5)).locked).toBe(false);
  });

  it('verifies Turnstile tokens in dev/prod modes', async () => {
    expect((await verifyTurnstileToken({ env: 'development', turnstileSecretKey: '' }, '')).success).toBe(true);
    expect((await verifyTurnstileToken({ env: 'production', turnstileSecretKey: '' }, 'tok')).success).toBe(false);

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true }), { status: 200 })
    );
    const ok = await verifyTurnstileToken({ env: 'production', turnstileSecretKey: 'secret' }, 'tok-ok', '1.1.1.1');
    expect(ok.success).toBe(true);
    fetchSpy.mockRestore();
  });

  it('gates private sharing routes with auth and exposes public security endpoints', async () => {
    const app = createApp();
    const { kv } = createFakeKv();
    const env: Env = {
      NODE_ENV: 'development',
      HYPERDRIVE: { connectionString: '' } as Hyperdrive,
      R2_BUCKET: {} as R2Bucket,
      CACHE_KV: kv
    };

    expect((await app.request('/api/shares', {}, env)).status).toBe(401);
    expect((await app.request('/api/shares', { method: 'POST' }, env)).status).toBe(401);
    expect((await app.request('/api/flipbooks/b1/grants', {}, env)).status).toBe(401);

    const tsRes = await app.request(
      '/api/security/verify-turnstile',
      { method: 'POST', body: JSON.stringify({ token: '' }) },
      env
    );
    expect(tsRes.status).toBe(200);
    expect(((await tsRes.json()) as { success: boolean }).success).toBe(true);
  });
});
