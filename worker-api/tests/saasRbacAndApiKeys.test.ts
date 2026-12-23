import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import {
  blockApiKeySessionOnly,
  extractRawApiKey,
  generateApiKeyToken,
  requireApiScopeOrSession,
  revokeCreatorKeysInWorkspace
} from '../src/http/middleware/apiKeyAuth';
import { CategoryRepo } from '../src/repository/categoryRepo';
import { CollectionRepo } from '../src/repository/collectionRepo';
import { MediaVaultRepo } from '../src/repository/mediaVaultRepo';
import { applySecurityHeaders, generateOpenGraphHtml } from '../../workers/edge-router';
import { PlatformRepo } from '../src/repository/platformRepo';
import {
  canPerform,
  PLAN_ENTITLEMENTS,
  resolveEffectivePermissions
} from '../src/service/rbacPolicy';
import { effectivePermissionsForPlanAndRole } from '../src/service/authService';
import { authorizeScope } from '../src/service/scopeAuth';

describe('Phase B: SaaS RBAC, workspace_id writes & API keys', () => {
  it('enforces the revised 3-plan x 3-role policy matrix including generous Free tier', () => {
    expect(PLAN_ENTITLEMENTS.free.dailyShareLimit).toBe(10);
    expect(PLAN_ENTITLEMENTS.free.maxCollections).toBe(5);
    expect(PLAN_ENTITLEMENTS.free.maxCategories).toBe(10);
    expect(PLAN_ENTITLEMENTS.free.maxMediaAssets).toBe(50);
    expect(PLAN_ENTITLEMENTS.free.maxLeadsPerBook).toBe(50);
    expect(PLAN_ENTITLEMENTS.free.dailyAiRequests).toBe(5);
    expect(PLAN_ENTITLEMENTS.free.maxEmbedOrigins).toBe(3);

    const freeAdmin = resolveEffectivePermissions({
      plan: 'free',
      role: 'admin',
      memberStatus: 'active',
      subscriptionStatus: 'free'
    });
    expect(canPerform(freeAdmin, 'shares:write')).toBe(true);
    expect(canPerform(freeAdmin, 'embeds:manage')).toBe(true);
    expect(canPerform(freeAdmin, 'passcode:manage')).toBe(true);
    expect(canPerform(freeAdmin, 'ai:use')).toBe(true);
    expect(canPerform(freeAdmin, 'shares:invite_only')).toBe(false);
    expect(canPerform(freeAdmin, 'leads:export')).toBe(false);
    expect(canPerform(freeAdmin, 'developer_keys:manage')).toBe(false);
    expect(effectivePermissionsForPlanAndRole('free', 'admin')).toContain('ebook:share');
    expect(effectivePermissionsForPlanAndRole('free', 'admin')).toContain('ebook:generate');

    const frozenAdmin = resolveEffectivePermissions({
      plan: 'enterprise',
      role: 'admin',
      memberStatus: 'active',
      subscriptionStatus: 'canceled'
    });
    expect(canPerform(frozenAdmin, 'flipbooks:read')).toBe(true);
    expect(canPerform(frozenAdmin, 'analytics:read')).toBe(true);
    expect(canPerform(frozenAdmin, 'flipbooks:write')).toBe(false);
    expect(canPerform(frozenAdmin, 'developer_keys:manage')).toBe(false);

    const suspended = resolveEffectivePermissions({
      plan: 'enterprise',
      role: 'admin',
      memberStatus: 'suspended',
      subscriptionStatus: 'active'
    });
    expect(suspended).toEqual([]);
  });

  it('populates workspace_id (and created_by on developer_api_keys) on every repository INSERT', async () => {
    const queries: string[] = [];
    const fakeDb = (async (strings: TemplateStringsArray) => {
      const q = strings.join('?').replace(/\s+/g, ' ').trim();
      queries.push(q);
      if (q.includes('INSERT INTO public.categories')) {
        return [
          {
            id: '11111111-1111-4111-8111-111111111111',
            user_id: 'u1',
            organization_id: null,
            name: 'Docs',
            slug: 'docs',
            color: 'blue',
            created_at: new Date().toISOString()
          }
        ];
      }
      if (q.includes('INSERT INTO public.collections')) {
        return [
          {
            id: '22222222-2222-4222-8222-222222222222',
            user_id: 'u1',
            organization_id: null,
            parent_id: null,
            name: 'Folder',
            color: 'blue',
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString()
          }
        ];
      }
      if (q.includes('INSERT INTO public.media_assets')) {
        return [{ created_at: new Date().toISOString() }];
      }
      return [];
    }) as never;

    await new CategoryRepo().create(fakeDb, 'u1', '', 'Docs', 'blue');
    await new CollectionRepo().create(fakeDb, 'u1', '', null, 'Folder', 'blue');
    await new MediaVaultRepo().create(fakeDb, {
      userId: 'u1',
      assetKind: 'logo',
      r2Key: 'vault/logo.png',
      originalFilename: 'logo.png',
      mimeType: 'image/png',
      sizeBytes: 128
    });
    const key = await new PlatformRepo().createDeveloperKey(
      fakeDb,
      'u1',
      '33333333-3333-4333-8333-333333333333',
      'CI Key',
      ['flipbooks:read']
    );

    expect(key.apiKey.startsWith('fv_live_')).toBe(true);
    expect(queries.find((q) => q.includes('INSERT INTO public.categories'))).toContain('workspace_id');
    expect(queries.find((q) => q.includes('INSERT INTO public.collections'))).toContain('workspace_id');
    expect(queries.find((q) => q.includes('INSERT INTO public.media_assets'))).toContain('workspace_id');
    const apiKeyInsert = queries.find((q) => q.includes('INSERT INTO public.developer_api_keys'));
    expect(apiKeyInsert).toContain('workspace_id');
    expect(apiKeyInsert).toContain('created_by');
  });

  it('extracts fv_live_ tokens, enforces scopes, blocks session-only routes, and revokes creator keys per workspace', async () => {
    const generated = generateApiKeyToken();
    expect(generated.plaintext.startsWith('fv_live_')).toBe(true);
    expect(generated.prefix).toHaveLength(12);

    const reqBearer = new Request('https://api.example.com/x', {
      headers: { Authorization: `Bearer ${generated.plaintext}` }
    });
    expect(extractRawApiKey(reqBearer)).toBe(generated.plaintext);

    const reqHeader = new Request('https://api.example.com/x', {
      headers: { 'X-API-Key': generated.plaintext }
    });
    expect(extractRawApiKey(reqHeader)).toBe(generated.plaintext);

    const app = new Hono();
    app.use('*', async (c, next) => {
      c.set('apiKey' as never, {
        keyId: 'k1',
        workspaceId: 'ws_a',
        createdBy: 'u1',
        scopes: ['flipbooks:read'],
        subscriptionStatus: 'active',
        plan: 'enterprise',
        lastUsedAt: null
      } as never);
      await next();
    });
    app.get('/read', requireApiScopeOrSession('flipbooks:read') as never, (c) => c.json({ ok: true }));
    app.post('/write', requireApiScopeOrSession('flipbooks:write') as never, (c) => c.json({ ok: true }));
    app.get('/session-only', blockApiKeySessionOnly as never, (c) => c.json({ ok: true }));
    app.onError((err, c) => c.json({ message: err.message }, (err as { status?: number }).status as 403 ?? 500));

    expect((await app.request('/read')).status).toBe(200);
    expect((await app.request('/write', { method: 'POST' })).status).toBe(403);
    expect((await app.request('/session-only')).status).toBe(403);

    const revokedHashes = await revokeCreatorKeysInWorkspace(
      (async (strings: TemplateStringsArray) => {
        const q = strings.join('?').replace(/\s+/g, ' ').trim();
        expect(q).toContain('workspace_id =');
        expect(q).toContain('created_by =');
        return [{ key_hash: 'hash_a' }];
      }) as never,
      '33333333-3333-4333-8333-333333333333',
      'u_departed',
      'u_admin'
    );
    expect(revokedHashes).toEqual(['hash_a']);
  });

  it('rotates developer API keys atomically and prevents CSP injection / OG XSS in edge-router', async () => {
    const repo = new PlatformRepo();
    const fakeDb = (async (strings: TemplateStringsArray) => {
      const q = strings.join('?').replace(/\s+/g, ' ').trim();
      if (q.includes('UPDATE public.developer_api_keys')) {
        return [
          {
            key_hash: 'old_hash_123',
            name: 'CI Key',
            scopes: ['flipbooks:read'],
            workspace_id: '33333333-3333-4333-8333-333333333333'
          }
        ];
      }
      return [];
    }) as never;

    const rotated = await repo.rotateDeveloperKey(
      fakeDb,
      'u1',
      '33333333-3333-4333-8333-333333333333',
      '44444444-4444-4444-8444-444444444444'
    );
    expect(rotated.oldKeyHash).toBe('old_hash_123');
    expect(rotated.created.apiKey.startsWith('fv_live_')).toBe(true);
    expect(rotated.created.name).toBe('CI Key');
    expect(rotated.created.scopes).toEqual(['flipbooks:read']);

    const secRes = applySecurityHeaders(
      new Response('ok'),
      '/embed/abc',
      ['https://good.example.com', 'https://evil.com; script-src *', 'javascript:alert(1)']
    );
    const csp = secRes.headers.get('Content-Security-Policy') ?? '';
    expect(csp).toContain("frame-ancestors 'self' https://good.example.com;");
    expect(csp).not.toContain('evil.com');
    expect(csp).not.toContain('javascript:');

    const og = generateOpenGraphHtml({
      id: 'abc',
      title: '<script>alert(1)</script>',
      description: 'a"b',
      coverUrl: 'https://cdn.example.com/c.png',
      canonicalUrl: 'https://flipverse.app/view/abc',
      siteName: 'Flipverse'
    });
    expect(og).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(og).not.toContain('<script>alert(1)</script>');
  });

  it('allows Free Personal Workspace owners with legacy profiles.role=viewer to edit while blocking Enterprise viewers', async () => {
    const personalDb = (async (strings: TemplateStringsArray) => {
      const q = strings.join('?');
      if (q.includes('FROM public.profiles')) {
        return [{ role: 'viewer', is_suspended: false }];
      }
      return [];
    }) as never;

    await expect(authorizeScope(personalDb, 'u_free', '', true)).resolves.toBeUndefined();

    const orgViewerDb = (async (strings: TemplateStringsArray) => {
      const q = strings.join('?');
      if (q.includes('FROM public.profiles')) {
        return [{ role: 'viewer', is_suspended: false }];
      }
      if (q.includes('FROM public.workspace_members')) {
        return [{ role: 'viewer', status: 'active' }];
      }
      return [];
    }) as never;

    await expect(
      authorizeScope(orgViewerDb, 'u_viewer', '33333333-3333-4333-8333-333333333333', true)
    ).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN_ROLE' });
  });
});
