import { ErrorCodes } from '../apperr/codes';
import { badRequest, forbidden, notFound } from '../apperr/error';
import { mapPostgresError } from '../platform/postgres/errorMap';
import { toPgUuidArray, type PgExecutor } from '../platform/postgres/tx';
import { isUUID, newUUIDv4 } from '../util/crypto';

export interface MediaAsset {
  id: string;
  userId: string;
  organizationId?: string | null;
  assetKind: string;
  r2Key: string;
  originalFilename: string;
  mimeType: string;
  sizeBytes: number;
  durationMs?: number | null;
  width?: number | null;
  height?: number | null;
  url?: string;
  createdAt: string;
}

interface MediaAssetRow {
  id: string;
  user_id: string;
  organization_id: string | null;
  asset_kind: string;
  r2_key: string;
  original_filename: string;
  mime_type: string;
  size_bytes: string | number;
  duration_ms: number | null;
  width: number | null;
  height: number | null;
  created_at: Date | string;
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function mapAssetRow(row: MediaAssetRow): MediaAsset {
  return {
    id: row.id,
    userId: row.user_id,
    organizationId: row.organization_id,
    assetKind: row.asset_kind,
    r2Key: row.r2_key,
    originalFilename: row.original_filename,
    mimeType: row.mime_type,
    sizeBytes: Number(row.size_bytes ?? 0),
    durationMs: row.duration_ms,
    width: row.width,
    height: row.height,
    createdAt: toIso(row.created_at)
  };
}

function matchesScope(asset: MediaAsset, userId: string, orgId: string): boolean {
  if (orgId) {
    return asset.organizationId === orgId;
  }
  return !asset.organizationId && asset.userId === userId;
}

export class MediaVaultRepo {
  async create(
    db: PgExecutor,
    input: Omit<MediaAsset, 'id' | 'createdAt' | 'url'> & { id?: string }
  ): Promise<MediaAsset> {
    const id = input.id || newUUIDv4();
    const orgId = input.organizationId ?? '';
    try {
      const rows = (await db`
        INSERT INTO public.media_assets (
          id, user_id, organization_id, workspace_id, asset_kind, r2_key, original_filename,
          mime_type, size_bytes, duration_ms, width, height
        )
        VALUES (
          ${id}::uuid,
          ${input.userId},
          NULLIF(${orgId}, '')::uuid,
          COALESCE(
            NULLIF(${orgId}, '')::uuid,
            (SELECT id FROM public.workspaces WHERE owner_user_id = ${input.userId} AND type = 'personal' AND deleted_at IS NULL LIMIT 1)
          ),
          ${input.assetKind},
          ${input.r2Key}, ${input.originalFilename}, ${input.mimeType}, ${input.sizeBytes},
          ${input.durationMs ?? null}, ${input.width ?? null}, ${input.height ?? null}
        )
        RETURNING created_at
      `) as unknown as Array<{ created_at: Date | string }>;
      return {
        ...input,
        id,
        createdAt: rows[0] ? toIso(rows[0].created_at) : new Date().toISOString()
      };
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async getById(db: PgExecutor, id: string): Promise<MediaAsset> {
    if (!isUUID(id)) {
      throw badRequest('Invalid media asset ID.');
    }
    try {
      const rows = (await db`
        SELECT id::text AS id, user_id, organization_id::text AS organization_id,
               asset_kind, r2_key, original_filename, mime_type, size_bytes,
               duration_ms, width, height, created_at
        FROM public.media_assets
        WHERE id = ${id}::uuid
        LIMIT 1
      `) as unknown as MediaAssetRow[];
      const row = rows[0];
      if (!row) throw notFound('Media asset not found.');
      return mapAssetRow(row);
    } catch (err) {
      throw mapPostgresError(err, 'Media asset not found.');
    }
  }

  async getByIds(db: PgExecutor, ids: string[]): Promise<Map<string, MediaAsset>> {
    const uniqueIds: string[] = [];
    const seen = new Set<string>();
    for (const raw of ids) {
      const id = raw.trim();
      if (!isUUID(id) || seen.has(id)) continue;
      seen.add(id);
      uniqueIds.push(id);
    }
    const result = new Map<string, MediaAsset>();
    if (uniqueIds.length === 0) return result;
    try {
      const rows = (await db`
        SELECT id::text AS id, user_id, organization_id::text AS organization_id,
               asset_kind, r2_key, original_filename, mime_type, size_bytes,
               duration_ms, width, height, created_at
        FROM public.media_assets
        WHERE id = ANY(${toPgUuidArray(uniqueIds)}::uuid[])
      `) as unknown as MediaAssetRow[];
      for (const row of rows) {
        result.set(row.id, mapAssetRow(row));
      }
      return result;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async listByScope(
    db: PgExecutor,
    userId: string,
    orgId: string,
    kind: string
  ): Promise<MediaAsset[]> {
    try {
      const rows = (await db`
        SELECT id::text AS id, user_id, organization_id::text AS organization_id,
               asset_kind, r2_key, original_filename, mime_type, size_bytes,
               duration_ms, width, height, created_at
        FROM public.media_assets
        WHERE (
          (${orgId} <> '' AND organization_id::text = ${orgId})
          OR (${orgId} = '' AND organization_id IS NULL AND user_id = ${userId})
        )
        AND (${kind} = '' OR asset_kind = ${kind})
        ORDER BY created_at DESC
        LIMIT 100
      `) as unknown as MediaAssetRow[];
      return rows.map(mapAssetRow);
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async deleteScoped(
    tx: PgExecutor,
    id: string,
    userId: string,
    orgId: string
  ): Promise<MediaAsset> {
    const asset = await this.getById(tx, id);
    if (!matchesScope(asset, userId, orgId)) {
      throw forbidden(
        ErrorCodes.Forbidden,
        'You do not have permission to delete this media asset.'
      );
    }
    try {
      await tx`DELETE FROM public.media_assets WHERE id = ${id}::uuid`;
      await tx`
        UPDATE public.flipbooks
        SET editor_config = jsonb_set(editor_config, '{logo,assetId}', 'null'::jsonb)
        WHERE editor_config->'logo'->>'assetId' = ${id}
      `;
      await tx`
        UPDATE public.flipbooks
        SET editor_config = jsonb_set(editor_config, '{background,imageAssetId}', 'null'::jsonb)
        WHERE editor_config->'background'->>'imageAssetId' = ${id}
      `;
      await tx`
        UPDATE public.flipbooks
        SET editor_config = jsonb_set(editor_config, '{backgroundAudio,assetId}', 'null'::jsonb)
        WHERE editor_config->'backgroundAudio'->>'assetId' = ${id}
      `;
      return asset;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
}
