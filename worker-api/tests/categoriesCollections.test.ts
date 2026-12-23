import { describe, expect, it } from 'vitest';
import { CategoryRepo } from '../src/repository/categoryRepo';
import { CollectionRepo } from '../src/repository/collectionRepo';
import { UserRepo } from '../src/repository/userRepo';
import { createApp } from '../src/index';
import type { Env } from '../src/config/env';

type RecordedQuery = { sql: string; values: unknown[] };

function createFakeDb(responder: (sql: string, values: unknown[]) => unknown) {
  const queries: RecordedQuery[] = [];
  const fn = async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const sql = strings.join('$');
    queries.push({ sql, values });
    return responder(sql, values);
  };
  return { db: fn as never, queries };
}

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

describe('User, Category & Collection repositories', () => {
  it('loads and upserts users cleanly', async () => {
    const repo = new UserRepo();
    const { db, queries } = createFakeDb((sql) => {
      if (sql.includes('FROM public.profiles')) {
        return [
          {
            id: 'user_1',
            email: 'a@b.com',
            full_name: 'Alice',
            role: 'editor',
            plan_tier: 'standard',
            is_suspended: false,
            ebooks_generated_count: 2,
            billing_status: 'active',
            created_at: new Date('2026-01-01T00:00:00Z'),
            updated_at: new Date('2026-01-02T00:00:00Z')
          }
        ];
      }
      return Object.assign([], { count: 1 });
    });

    const user = await repo.getById(db, 'user_1');
    expect(user.email).toBe('a@b.com');
    expect(user.plan).toBe('standard');

    const applied = await repo.upsertClerkIdentity(db, {
      userId: 'user_1',
      email: 'ALICE@B.COM',
      name: 'Alice Updated',
      clerkUpdatedAt: new Date('2026-01-03T00:00:00Z')
    });
    expect(applied).toBe(true);
    expect(queries[1].values).toContain('alice@b.com');
  });

  it('validates categories and casts UUID arrays properly', async () => {
    const repo = new CategoryRepo();
    const validCatId = '11111111-1111-4111-8111-111111111111';
    const validBookId = '22222222-2222-4222-8222-222222222222';
    const { db, queries } = createFakeDb((sql) => {
      if (sql.includes('INSERT INTO public.categories')) {
        return [
          {
            id: validCatId,
            user_id: 'user_1',
            organization_id: null,
            name: 'Design Systems',
            slug: 'design-systems',
            color: 'teal',
            created_at: '2026-01-01T00:00:00Z'
          }
        ];
      }
      if (sql.includes('FROM public.categories') && sql.includes('ANY(')) {
        return [
          {
            id: validCatId,
            user_id: 'user_1',
            organization_id: null,
            name: 'Design Systems',
            slug: 'design-systems',
            color: 'teal',
            created_at: '2026-01-01T00:00:00Z'
          }
        ];
      }
      return [];
    });

    const created = await repo.create(db, 'user_1', '', 'Design Systems', 'teal');
    expect(created.slug).toBe('design-systems');

    await expect(repo.create(db, 'user_1', '', '', 'blue')).rejects.toMatchObject({
      status: 422,
      code: 'VALIDATION_ERROR'
    });
    await expect(repo.create(db, 'user_1', '', 'BadColor', 'neon')).rejects.toMatchObject({
      status: 422,
      code: 'VALIDATION_ERROR'
    });
    await expect(repo.update(db, 'user_1', '', 'not-a-uuid', { name: 'X' })).rejects.toMatchObject({
      status: 400
    });

    const assigned = await repo.setEbookCategories(db, 'user_1', '', validBookId, [validCatId, validCatId]);
    expect(assigned).toHaveLength(1);
    const anyQuery = queries.find((q) => q.sql.includes('ANY('));
    expect(anyQuery?.sql).toContain('::uuid[]');

    const tooMany = Array.from({ length: 11 }, (_, i) => `11111111-1111-4111-8111-1111111111${String(i).padStart(2, '0')}`);
    await expect(repo.setEbookCategories(db, 'user_1', '', validBookId, tooMany)).rejects.toMatchObject({
      status: 422
    });
  });

  it('enforces collection depth limit, cycle check, and UUID array casts on move-ebooks', async () => {
    const repo = new CollectionRepo();
    const colA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const colB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const book1 = '11111111-1111-4111-8111-111111111111';

    const { db: depthDb } = createFakeDb((sql) => {
      if (sql.includes('max_depth')) return [{ max_depth: 3 }];
      return [];
    });
    await expect(repo.create(depthDb, 'user_1', '', colA, 'Level 4', 'blue')).rejects.toMatchObject({
      status: 422,
      code: 'VALIDATION_ERROR'
    });

    const { db: cycleDb } = createFakeDb((sql) => {
      if (sql.includes('SELECT name, color, parent_id')) {
        return [{ name: 'Folder A', color: 'blue', parent_id: null }];
      }
      if (sql.includes('is_cycle')) {
        return [{ is_cycle: true, max_depth: 2 }];
      }
      return [];
    });
    await expect(
      repo.update(cycleDb, 'user_1', '', colA, { parentId: colB, setParent: true })
    ).rejects.toMatchObject({ status: 422 });

    await expect(
      repo.update(cycleDb, 'user_1', '', colA, { parentId: colA, setParent: true })
    ).rejects.toMatchObject({ status: 422 });

    const { db: moveDb, queries } = createFakeDb((sql) => {
      if (sql.includes('SELECT EXISTS(')) return [{ exists: true }];
      if (sql.includes('UPDATE public.flipbooks')) return Object.assign([], { count: 1 });
      return [];
    });
    const moved = await repo.moveFlipbooks(moveDb, 'user_1', '', [book1], colA);
    expect(moved).toBe(1);
    const updateQuery = queries.find((q) => q.sql.includes('UPDATE public.flipbooks'));
    expect(updateQuery?.sql).toContain('::uuid[]');

    await expect(repo.moveFlipbooks(moveDb, 'user_1', '', [], colA)).rejects.toMatchObject({ status: 422 });
    await expect(repo.moveFlipbooks(moveDb, 'user_1', '', ['bad-id'], colA)).rejects.toMatchObject({ status: 400 });
  });

  it('guards /api/categories and /api/collections with auth middleware', async () => {
    const app = createApp();
    const { kv } = createFakeKv();
    const env: Env = {
      NODE_ENV: 'development',
      HYPERDRIVE: { connectionString: '' } as Hyperdrive,
      R2_BUCKET: {} as R2Bucket,
      CACHE_KV: kv
    };

    expect((await app.request('/api/categories', {}, env)).status).toBe(401);
    expect((await app.request('/api/collections', {}, env)).status).toBe(401);
    expect((await app.request('/api/collections/move-ebooks', { method: 'POST' }, env)).status).toBe(401);
  });
});
