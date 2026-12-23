import type { Context } from 'hono';
import { z } from 'zod';
import { Permissions } from '../../domain/workspace';
import { requireAuthIdentity } from '../../platform/clerk/verifier';
import { withWorkspaceTx } from '../../platform/postgres/tx';
import { MediaRepo } from '../../repository/mediaRepo';
import { authorizeWorkspacePermissionDb } from '../../service/scopeAuth';
import { StorageService } from '../../service/storageService';
import type { AppEnv } from '../context';
import { decodeAndValidate } from '../httpx/decode';
import { writeJson, writeNoContent } from '../httpx/respond';

const mediaRepo = new MediaRepo();

const presignMediaUploadSchema = z.object({
  workspaceId: z.string().min(1),
  category: z.string().min(1).max(40),
  contentType: z.string().min(1),
  sizeBytes: z.number().finite().min(0)
});

export async function handleMediaPresignUpload(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const cfg = c.get('config');
  const req = await decodeAndValidate(c.req.raw, presignMediaUploadSchema, cfg.maxBodyBytes);
  const storageSvc = new StorageService(c.get('r2'), mediaRepo);

  const result = await withWorkspaceTx(
    c.get('getSql')(),
    { userId: identity.clerkUserId, workspaceId: req.workspaceId },
    async (tx) => {
      await authorizeWorkspacePermissionDb(tx, req.workspaceId, identity.clerkUserId, Permissions.ResourceWrite);
      return storageSvc.initPresignedUpload(tx, {
        workspaceId: req.workspaceId,
        userId: identity.clerkUserId,
        category: req.category,
        contentType: req.contentType,
        sizeBytes: req.sizeBytes
      });
    }
  );
  return writeJson(c, 200, result);
}

export async function handleMediaConfirmUpload(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const wsId = (c.req.query('workspaceId') ?? '').trim();
  const mediaId = (c.req.param('mediaId') ?? '').trim();
  const storageSvc = new StorageService(c.get('r2'), mediaRepo);

  const media = await withWorkspaceTx(
    c.get('getSql')(),
    { userId: identity.clerkUserId, workspaceId: wsId || undefined },
    async (tx) => {
      await authorizeWorkspacePermissionDb(tx, wsId, identity.clerkUserId, Permissions.ResourceWrite);
      return storageSvc.confirmUpload(tx, wsId, mediaId);
    }
  );
  return writeJson(c, 200, { media });
}

export async function handleMediaPresignDownload(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const wsId = (c.req.query('workspaceId') ?? '').trim();
  const mediaId = (c.req.param('mediaId') ?? '').trim();
  const storageSvc = new StorageService(c.get('r2'), mediaRepo);

  const downloadUrl = await withWorkspaceTx(
    c.get('getSql')(),
    { userId: identity.clerkUserId, workspaceId: wsId || undefined },
    async (tx) => {
      await authorizeWorkspacePermissionDb(tx, wsId, identity.clerkUserId, Permissions.ResourceRead);
      return storageSvc.presignDownload(tx, wsId, mediaId);
    }
  );
  return writeJson(c, 200, { downloadUrl });
}

export async function handleMediaDelete(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const wsId = (c.req.query('workspaceId') ?? '').trim();
  const mediaId = (c.req.param('mediaId') ?? '').trim();
  const storageSvc = new StorageService(c.get('r2'), mediaRepo);

  await withWorkspaceTx(
    c.get('getSql')(),
    { userId: identity.clerkUserId, workspaceId: wsId || undefined },
    async (tx) => {
      await authorizeWorkspacePermissionDb(tx, wsId, identity.clerkUserId, Permissions.ResourceWrite);
      await storageSvc.deleteMedia(tx, wsId, mediaId);
    }
  );
  return writeNoContent(c);
}
