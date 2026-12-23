import type { Context } from 'hono';
import { z } from 'zod';
import { badRequest } from '../../apperr/error';
import type { CollectionListResponse } from '../../domain/flipbook';
import { requireAuthIdentity } from '../../platform/clerk/verifier';
import { withWorkspaceTx } from '../../platform/postgres/tx';
import { CollectionRepo } from '../../repository/collectionRepo';
import { authorizeScope, deleteKvKey, readKvJson, writeKvJson } from '../../service/scopeAuth';
import { isUUID } from '../../util/crypto';
import type { AppEnv } from '../context';
import { decodeJson } from '../httpx/decode';
import { writeJson, writeNoContent } from '../httpx/respond';

const collectionRepo = new CollectionRepo();

const createCollectionSchema = z.object({
  name: z.string().optional().default(''),
  color: z.string().optional().default('blue'),
  parentId: z.string().nullable().optional()
});

const moveEbooksSchema = z.object({
  ebookIds: z.array(z.string()).optional().default([]),
  collectionId: z.string().nullable().optional()
});

function collectionCacheKey(userId: string, orgId: string): string {
  return `cache:collections:${userId}:${orgId || 'personal'}`;
}

export async function handleListCollections(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const orgId = (c.req.header('x-org-id') ?? '').trim();
  const sql = c.get('getSql')();

  const cached = await readKvJson<CollectionListResponse>(
    c.env.CACHE_KV,
    collectionCacheKey(identity.clerkUserId, orgId)
  );
  if (cached) {
    await withWorkspaceTx(sql, { userId: identity.clerkUserId, workspaceId: orgId || undefined }, async (tx) => {
      await authorizeScope(tx, identity.clerkUserId, orgId, false);
    });
    return writeJson(c, 200, cached);
  }

  const t0 = performance.now();
  const result = await withWorkspaceTx(
    sql,
    { userId: identity.clerkUserId, workspaceId: orgId || undefined },
    async (tx) => {
      await authorizeScope(tx, identity.clerkUserId, orgId, false);
      return collectionRepo.list(tx, identity.clerkUserId, orgId);
    }
  );
  c.get('stages').record('collections_db', performance.now() - t0);
  await writeKvJson(c.env.CACHE_KV, collectionCacheKey(identity.clerkUserId, orgId), result, 30);
  return writeJson(c, 200, result);
}

export async function handleCreateCollection(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const orgId = (c.req.header('x-org-id') ?? '').trim();
  const raw = await decodeJson(c.req.raw, 64 * 1024, true);
  const parsed = createCollectionSchema.safeParse(raw);
  const body = parsed.success ? parsed.data : { name: '', color: 'blue', parentId: null };

  const created = await withWorkspaceTx(
    c.get('getSql')(),
    { userId: identity.clerkUserId, workspaceId: orgId || undefined },
    async (tx) => {
      await authorizeScope(tx, identity.clerkUserId, orgId, true);
      return collectionRepo.create(tx, identity.clerkUserId, orgId, body.parentId, body.name, body.color);
    }
  );
  await deleteKvKey(c.env.CACHE_KV, collectionCacheKey(identity.clerkUserId, orgId));
  return writeJson(c, 201, created);
}

export async function handleUpdateCollection(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const orgId = (c.req.header('x-org-id') ?? '').trim();
  const colId = c.req.param('id') ?? '';
  if (!isUUID(colId)) throw badRequest('Invalid folder ID.');

  const raw = await decodeJson<Record<string, unknown>>(c.req.raw, 64 * 1024, false);
  const name = typeof raw.name === 'string' ? raw.name : undefined;
  const color = typeof raw.color === 'string' ? raw.color : undefined;
  const setParent = Object.prototype.hasOwnProperty.call(raw, 'parentId');
  const parentId = typeof raw.parentId === 'string' ? raw.parentId : null;

  const updated = await withWorkspaceTx(
    c.get('getSql')(),
    { userId: identity.clerkUserId, workspaceId: orgId || undefined },
    async (tx) => {
      await authorizeScope(tx, identity.clerkUserId, orgId, true);
      return collectionRepo.update(tx, identity.clerkUserId, orgId, colId, {
        name,
        color,
        parentId,
        setParent
      });
    }
  );
  await deleteKvKey(c.env.CACHE_KV, collectionCacheKey(identity.clerkUserId, orgId));
  return writeJson(c, 200, updated);
}

export async function handleDeleteCollection(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const orgId = (c.req.header('x-org-id') ?? '').trim();
  const colId = c.req.param('id') ?? '';
  if (!isUUID(colId)) throw badRequest('Invalid folder ID.');

  await withWorkspaceTx(
    c.get('getSql')(),
    { userId: identity.clerkUserId, workspaceId: orgId || undefined },
    async (tx) => {
      await authorizeScope(tx, identity.clerkUserId, orgId, true);
      await collectionRepo.delete(tx, identity.clerkUserId, orgId, colId);
    }
  );
  await deleteKvKey(c.env.CACHE_KV, collectionCacheKey(identity.clerkUserId, orgId));
  return writeNoContent(c);
}

export async function handleMoveEbooks(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const orgId = (c.req.header('x-org-id') ?? '').trim();
  const raw = await decodeJson(c.req.raw, 128 * 1024, true);
  const parsed = moveEbooksSchema.safeParse(raw);
  const body = parsed.success ? parsed.data : { ebookIds: [], collectionId: null };

  const movedCount = await withWorkspaceTx(
    c.get('getSql')(),
    { userId: identity.clerkUserId, workspaceId: orgId || undefined },
    async (tx) => {
      await authorizeScope(tx, identity.clerkUserId, orgId, true);
      return collectionRepo.moveFlipbooks(
        tx,
        identity.clerkUserId,
        orgId,
        body.ebookIds,
        body.collectionId
      );
    }
  );
  await deleteKvKey(c.env.CACHE_KV, collectionCacheKey(identity.clerkUserId, orgId));
  return writeJson(c, 200, { movedCount });
}
