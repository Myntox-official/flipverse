import { badRequest, notFound } from '../apperr/error';
import { MediaStatuses, type MediaObject, type MediaStatus } from '../domain/media';
import { mapPostgresError } from '../platform/postgres/errorMap';
import { toPgUuidArray, type PgExecutor } from '../platform/postgres/tx';
import { isUUID, newUUIDv4 } from '../util/crypto';

interface MediaObjectRow {
  id: string;
  workspace_id: string;
  uploaded_by: string;
  object_key: string;
  content_type: string;
  size_bytes: string | number;
  status: string;
  created_at: Date | string;
  updated_at: Date | string;
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function mapRow(row: MediaObjectRow): MediaObject {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    uploadedBy: row.uploaded_by,
    objectKey: row.object_key,
    contentType: row.content_type,
    sizeBytes: Number(row.size_bytes ?? 0),
    status: row.status as MediaStatus,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at)
  };
}

export class MediaRepo {
  async createPending(
    db: PgExecutor,
    input: Omit<MediaObject, 'id' | 'status' | 'createdAt' | 'updatedAt'> & { id?: string }
  ): Promise<MediaObject> {
    const id = input.id || newUUIDv4();
    const now = new Date().toISOString();
    try {
      await db`
        INSERT INTO public.media_objects (
          id, workspace_id, uploaded_by, object_key, content_type, size_bytes, status, created_at, updated_at
        )
        VALUES (
          ${id}::uuid, ${input.workspaceId}::uuid, ${input.uploadedBy}, ${input.objectKey},
          ${input.contentType}, ${input.sizeBytes}, ${MediaStatuses.Pending}, ${now}::timestamptz, ${now}::timestamptz
        )
      `;
      return {
        id,
        workspaceId: input.workspaceId,
        uploadedBy: input.uploadedBy,
        objectKey: input.objectKey,
        contentType: input.contentType,
        sizeBytes: input.sizeBytes,
        status: MediaStatuses.Pending,
        createdAt: now,
        updatedAt: now
      };
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async getById(db: PgExecutor, workspaceId: string, mediaId: string): Promise<MediaObject> {
    if (!isUUID(mediaId) || !isUUID(workspaceId)) {
      throw badRequest('Invalid identifier format.');
    }
    try {
      const rows = (await db`
        SELECT id::text AS id, workspace_id::text AS workspace_id, uploaded_by, object_key,
               content_type, size_bytes, status, created_at, updated_at
        FROM public.media_objects
        WHERE id = ${mediaId}::uuid AND workspace_id = ${workspaceId}::uuid AND status <> 'deleted'
        LIMIT 1
      `) as unknown as MediaObjectRow[];
      const row = rows[0];
      if (!row) throw notFound('Media object not found.');
      return mapRow(row);
    } catch (err) {
      throw mapPostgresError(err, 'Media object not found.');
    }
  }

  async markActive(db: PgExecutor, mediaId: string, verifiedSize: number): Promise<void> {
    if (!isUUID(mediaId)) throw badRequest('Invalid media ID.');
    try {
      await db`
        UPDATE public.media_objects
        SET status = 'active',
            size_bytes = CASE WHEN ${verifiedSize} > 0 THEN ${verifiedSize} ELSE size_bytes END,
            updated_at = now()
        WHERE id = ${mediaId}::uuid
      `;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async markDeleted(db: PgExecutor, workspaceId: string, mediaId: string): Promise<void> {
    if (!isUUID(mediaId) || !isUUID(workspaceId)) {
      throw badRequest('Invalid identifier format.');
    }
    try {
      await db`
        UPDATE public.media_objects
        SET status = 'deleted', updated_at = now()
        WHERE id = ${mediaId}::uuid AND workspace_id = ${workspaceId}::uuid
      `;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async markDeletedBatch(db: PgExecutor, ids: string[]): Promise<number> {
    const valid = ids.filter((id) => isUUID(id));
    if (valid.length === 0) return 0;
    try {
      const res = await db`
        UPDATE public.media_objects
        SET status = 'deleted', updated_at = now()
        WHERE id = ANY(${toPgUuidArray(valid)}::uuid[])
      `;
      return (res as unknown as { count: number }).count ?? valid.length;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async listStalePendingOrDeleted(
    db: PgExecutor,
    olderThanIso: string,
    limit = 50
  ): Promise<MediaObject[]> {
    const safeLimit = limit > 0 ? Math.min(limit, 200) : 50;
    try {
      const rows = (await db`
        SELECT id::text AS id, workspace_id::text AS workspace_id, uploaded_by, object_key,
               content_type, size_bytes, status, created_at, updated_at
        FROM public.media_objects
        WHERE status IN ('pending', 'deleted') AND updated_at < ${olderThanIso}::timestamptz
        ORDER BY updated_at ASC
        LIMIT ${safeLimit}
      `) as unknown as MediaObjectRow[];
      return rows.map(mapRow);
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
}
