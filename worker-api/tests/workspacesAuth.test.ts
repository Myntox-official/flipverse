import { describe, expect, it } from 'vitest';
import { authorizeWorkspacePermission } from '../src/domain/membership';
import type { Workspace } from '../src/domain/workspace';
import type { WorkspaceMember } from '../src/domain/membership';
import { effectivePermissionsForPlanAndRole, authSnapshotCacheKey, invalidateUserAuthCache } from '../src/service/authService';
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

function makeWorkspace(overrides: Partial<Workspace> = {}): Workspace {
  return {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    name: 'Acme Org',
    slug: 'acme-org',
    type: 'enterprise',
    plan: 'enterprise',
    ownerUserId: 'user_admin',
    seatLimit: 5,
    subscriptionStatus: 'active',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    ...overrides
  };
}

function makeMember(overrides: Partial<WorkspaceMember> = {}): WorkspaceMember {
  return {
    id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    workspaceId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    userId: 'user_1',
    email: 'u@acme.com',
    role: 'editor',
    status: 'active',
    joinedAt: '2026-01-01T00:00:00Z',
    ...overrides
  };
}

describe('Workspaces RBAC & Auth snapshot cache', () => {
  it('enforces the 3-plan x 3-role authorization matrix', () => {
    const entWs = makeWorkspace();
    const frozenWs = makeWorkspace({ subscriptionStatus: 'canceled' });
    const freeWs = makeWorkspace({ type: 'personal', plan: 'free', subscriptionStatus: 'free' });

    expect(() => authorizeWorkspacePermission(entWs, makeMember({ role: 'admin' }), 'admin:transfer')).not.toThrow();
    expect(() => authorizeWorkspacePermission(entWs, makeMember({ role: 'editor' }), 'resource:share')).not.toThrow();

    let editorErr: unknown;
    try {
      authorizeWorkspacePermission(entWs, makeMember({ role: 'editor' }), 'members:invite');
    } catch (err) {
      editorErr = err;
    }
    expect(editorErr).toMatchObject({ status: 403, code: 'FORBIDDEN_ROLE' });

    let viewerErr: unknown;
    try {
      authorizeWorkspacePermission(entWs, makeMember({ role: 'viewer' }), 'resource:write');
    } catch (err) {
      viewerErr = err;
    }
    expect(viewerErr).toMatchObject({ status: 403, code: 'FORBIDDEN_ROLE' });

    let suspendedErr: unknown;
    try {
      authorizeWorkspacePermission(entWs, makeMember({ status: 'suspended' }), 'resource:read');
    } catch (err) {
      suspendedErr = err;
    }
    expect(suspendedErr).toMatchObject({ status: 403, code: 'MEMBER_SUSPENDED' });

    let frozenErr: unknown;
    try {
      authorizeWorkspacePermission(frozenWs, makeMember({ role: 'admin' }), 'resource:write');
    } catch (err) {
      frozenErr = err;
    }
    expect(frozenErr).toMatchObject({ status: 403, code: 'ORG_BILLING_FROZEN' });

    let freeShareErr: unknown;
    try {
      authorizeWorkspacePermission(freeWs, makeMember({ role: 'admin' }), 'resource:share');
    } catch (err) {
      freeShareErr = err;
    }
    expect(freeShareErr).toMatchObject({ status: 403, code: 'FORBIDDEN_PLAN' });
  });

  it('computes canonical permission sets and invalidates edge auth snapshots', async () => {
    expect(effectivePermissionsForPlanAndRole('free', 'viewer')).toEqual(['ebook:view']);
    expect(effectivePermissionsForPlanAndRole('standard', 'editor')).toContain('ebook:share');
    expect(effectivePermissionsForPlanAndRole('standard', 'editor')).not.toContain('org:create');
    expect(effectivePermissionsForPlanAndRole('enterprise', 'admin')).toContain('org:manage_members');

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
    await writeEdgeCacheJson('auth_snap', authSnapshotCacheKey('u1', ''), { cached: true });
    await writeEdgeCacheJson('auth_snap', authSnapshotCacheKey('u1', 'org_1'), { cached: true });
    const { kv } = createFakeKv();
    try {
      await invalidateUserAuthCache(kv, 'u1', ['org_1']);
      expect(store.size).toBe(0);
    } finally {
      delete (globalThis as unknown as { caches?: unknown }).caches;
    }
  });

  it('enforces auth gates across /api/auth and /api/workspaces routes', async () => {
    const app = createApp();
    const { kv } = createFakeKv();
    const env: Env = {
      NODE_ENV: 'development',
      HYPERDRIVE: { connectionString: '' } as Hyperdrive,
      R2_BUCKET: {} as R2Bucket,
      CACHE_KV: kv
    };

    expect((await app.request('/api/auth/me', {}, env)).status).toBe(401);
    expect((await app.request('/api/auth/me/access', {}, env)).status).toBe(401);
    expect((await app.request('/api/auth/account', { method: 'DELETE' }, env)).status).toBe(401);
    expect((await app.request('/api/v1/auth/oauth/google', {}, env)).status).toBe(401);
    expect((await app.request('/api/workspaces', {}, env)).status).toBe(401);
    expect((await app.request('/api/invitations/accept', { method: 'POST' }, env)).status).toBe(401);
  });
});
