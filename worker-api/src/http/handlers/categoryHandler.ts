import type { Context } from 'hono';
import { z } from 'zod';
import { requireAuthIdentity } from '../../platform/clerk/verifier';
import { withWorkspaceTx } from '../../platform/postgres/tx';
import { CategoryRepo } from '../../repository/categoryRepo';
import { authorizeScope, deleteKvKey, readKvJson, writeKvJson } from '../../service/scopeAuth';
import type { AppEnv } from '../context';
import { decodeJson } from '../httpx/decode';
import { writeJson } from '../httpx/respond';

const categoryRepo = new CategoryRepo();

const createCategorySchema = z.object({
  name: z.string().optional().default(''),
  color: z.string().optional().default('blue')
});

const updateCategorySchema = z.object({
  name: z.string().optional(),
  color: z.string().optional()
});

function categoryCacheKey(userId: string, orgId: string): string {
  return `cache:categories:${userId}:${orgId || 'personal'}`;
}

export async function handleListCategories(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const orgId = (c.req.header('x-org-id') ?? '').trim();
  const sql = c.get('getSql')();

  const cached = await readKvJson<unknown[]>(c.env.CACHE_KV, categoryCacheKey(identity.clerkUserId, orgId));
  if (cached) {
    await withWorkspaceTx(sql, { userId: identity.clerkUserId, workspaceId: orgId || undefined }, async (tx) => {
      await authorizeScope(tx, identity.clerkUserId, orgId, false);
    });
    return writeJson(c, 200, { categories: cached });
  }

  const t0 = performance.now();
  const categories = await withWorkspaceTx(
    sql,
    { userId: identity.clerkUserId, workspaceId: orgId || undefined },
    async (tx) => {
      await authorizeScope(tx, identity.clerkUserId, orgId, false);
      return categoryRepo.list(tx, identity.clerkUserId, orgId);
    }
  );
  c.get('stages').record('categories_db', performance.now() - t0);
  await writeKvJson(c.env.CACHE_KV, categoryCacheKey(identity.clerkUserId, orgId), categories, 30);
  return writeJson(c, 200, { categories });
}

export async function handleCreateCategory(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const orgId = (c.req.header('x-org-id') ?? '').trim();
  const raw = await decodeJson(c.req.raw, 32 * 1024, true);
  const parsed = createCategorySchema.safeParse(raw);
  const name = parsed.success ? parsed.data.name : '';
  const color = parsed.success ? parsed.data.color : 'blue';

  const created = await withWorkspaceTx(
    c.get('getSql')(),
    { userId: identity.clerkUserId, workspaceId: orgId || undefined },
    async (tx) => {
      await authorizeScope(tx, identity.clerkUserId, orgId, true);
      return categoryRepo.create(tx, identity.clerkUserId, orgId, name, color);
    }
  );
  await deleteKvKey(c.env.CACHE_KV, categoryCacheKey(identity.clerkUserId, orgId));
  return writeJson(c, 201, created);
}

export async function handleUpdateCategory(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const orgId = (c.req.header('x-org-id') ?? '').trim();
  const catId = c.req.param('id') ?? '';
  const raw = await decodeJson(c.req.raw, 32 * 1024, true);
  const parsed = updateCategorySchema.safeParse(raw);
  const patch = parsed.success ? parsed.data : {};

  const updated = await withWorkspaceTx(
    c.get('getSql')(),
    { userId: identity.clerkUserId, workspaceId: orgId || undefined },
    async (tx) => {
      await authorizeScope(tx, identity.clerkUserId, orgId, true);
      return categoryRepo.update(tx, identity.clerkUserId, orgId, catId, patch);
    }
  );
  await deleteKvKey(c.env.CACHE_KV, categoryCacheKey(identity.clerkUserId, orgId));
  return writeJson(c, 200, updated);
}

export async function handleDeleteCategory(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const orgId = (c.req.header('x-org-id') ?? '').trim();
  const catId = c.req.param('id') ?? '';

  await withWorkspaceTx(
    c.get('getSql')(),
    { userId: identity.clerkUserId, workspaceId: orgId || undefined },
    async (tx) => {
      await authorizeScope(tx, identity.clerkUserId, orgId, true);
      await categoryRepo.delete(tx, identity.clerkUserId, orgId, catId);
    }
  );
  await deleteKvKey(c.env.CACHE_KV, categoryCacheKey(identity.clerkUserId, orgId));
  return writeJson(c, 200, { deleted: true });
}
