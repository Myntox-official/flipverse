import { notFound } from '../apperr/error';
import { mapPostgresError } from '../platform/postgres/errorMap';
import { toPgUuidArray, type PgExecutor } from '../platform/postgres/tx';
import { isUUID, newUUIDv4 } from '../util/crypto';

export interface PrivacyExport {
  id: string;
  userId: string;
  workspaceId?: string | null;
  status: string;
  objectKey?: string | null;
  fileBytes: number;
  checksumSha256?: string | null;
  errorMessage?: string | null;
  expiresAt?: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt?: string | null;
}

interface PrivacyExportRow {
  id: string;
  user_id: string;
  workspace_id: string | null;
  status: string;
  object_key: string | null;
  file_bytes: string | number;
  checksum_sha256: string | null;
  error_message: string | null;
  expires_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
  completed_at: Date | string | null;
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function mapExportRow(row: PrivacyExportRow): PrivacyExport {
  return {
    id: row.id,
    userId: row.user_id,
    workspaceId: row.workspace_id,
    status: row.status,
    objectKey: row.object_key,
    fileBytes: Number(row.file_bytes ?? 0),
    checksumSha256: row.checksum_sha256,
    errorMessage: row.error_message,
    expiresAt: row.expires_at ? toIso(row.expires_at) : null,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
    completedAt: row.completed_at ? toIso(row.completed_at) : null
  };
}

export class PrivacyExportRepo {
  async create(
    db: PgExecutor,
    userId: string,
    workspaceId: string | null = null
  ): Promise<PrivacyExport> {
    const id = newUUIDv4();
    const now = new Date().toISOString();
    try {
      await db`
        INSERT INTO public.privacy_exports (id, user_id, workspace_id, status, created_at, updated_at)
        VALUES (${id}::uuid, ${userId}, ${workspaceId}, 'pending', ${now}::timestamptz, ${now}::timestamptz)
      `;
      return {
        id,
        userId,
        workspaceId,
        status: 'pending',
        fileBytes: 0,
        createdAt: now,
        updatedAt: now
      };
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async markCompleted(
    db: PgExecutor,
    id: string,
    userId: string,
    objectKey: string,
    fileBytes: number,
    checksumSha256: string,
    expiresAtIso: string
  ): Promise<void> {
    const now = new Date().toISOString();
    try {
      await db`
        UPDATE public.privacy_exports
        SET status = 'completed',
            object_key = NULLIF(${objectKey}, ''),
            file_bytes = ${Math.max(0, Math.floor(fileBytes))},
            checksum_sha256 = NULLIF(${checksumSha256}, ''),
            expires_at = ${expiresAtIso}::timestamptz,
            completed_at = ${now}::timestamptz,
            updated_at = ${now}::timestamptz
        WHERE id = ${id}::uuid AND user_id = ${userId}
      `;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async markFailed(
    db: PgExecutor,
    id: string,
    userId: string,
    errorMessage: string
  ): Promise<void> {
    try {
      await db`
        UPDATE public.privacy_exports
        SET status = 'failed', error_message = ${errorMessage}, updated_at = now()
        WHERE id = ${id}::uuid AND user_id = ${userId}
      `;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async getOwnedMeta(db: PgExecutor, id: string, userId: string): Promise<PrivacyExport> {
    if (!isUUID(id)) throw notFound('Privacy export not found.');
    try {
      const rows = (await db`
        SELECT id::text AS id, user_id, workspace_id::text AS workspace_id, status,
               object_key, file_bytes, checksum_sha256, error_message,
               expires_at, created_at, updated_at, completed_at
        FROM public.privacy_exports
        WHERE id = ${id}::uuid AND user_id = ${userId}
        LIMIT 1
      `) as unknown as PrivacyExportRow[];
      const row = rows[0];
      if (!row) throw notFound('Privacy export not found.');
      return mapExportRow(row);
    } catch (err) {
      throw mapPostgresError(err, 'Privacy export not found.');
    }
  }

  async listByUser(db: PgExecutor, userId: string, limit = 10): Promise<PrivacyExport[]> {
    const safeLimit = limit > 0 && limit <= 25 ? limit : 10;
    try {
      const rows = (await db`
        SELECT id::text AS id, user_id, workspace_id::text AS workspace_id, status,
               object_key, file_bytes, checksum_sha256, error_message,
               expires_at, created_at, updated_at, completed_at
        FROM public.privacy_exports
        WHERE user_id = ${userId}
        ORDER BY created_at DESC
        LIMIT ${safeLimit}
      `) as unknown as PrivacyExportRow[];
      return rows.map(mapExportRow);
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async listExpired(
    db: PgExecutor,
    nowIso: string,
    limit = 50
  ): Promise<Array<{ id: string; objectKey: string | null }>> {
    const safeLimit = limit > 0 ? Math.min(limit, 200) : 50;
    try {
      const rows = (await db`
        SELECT id::text AS id, object_key
        FROM public.privacy_exports
        WHERE expires_at IS NOT NULL AND expires_at < ${nowIso}::timestamptz AND status <> 'expired'
        LIMIT ${safeLimit}
      `) as unknown as Array<{ id: string; object_key: string | null }>;
      return rows.map((r) => ({ id: r.id, objectKey: r.object_key }));
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async markExpiredByIds(db: PgExecutor, ids: string[]): Promise<number> {
    const valid = ids.filter((id) => isUUID(id));
    if (valid.length === 0) return 0;
    try {
      const res = await db`
        UPDATE public.privacy_exports
        SET status = 'expired', payload_json = NULL, updated_at = now()
        WHERE id = ANY(${toPgUuidArray(valid)}::uuid[])
      `;
      return (res as unknown as { count: number }).count ?? valid.length;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async purgeExpired(
    db: PgExecutor,
    nowIso: string
  ): Promise<Array<{ id: string; objectKey: string | null }>> {
    try {
      const rows = (await db`
        UPDATE public.privacy_exports
        SET status = 'expired', payload_json = NULL, updated_at = now()
        WHERE expires_at IS NOT NULL AND expires_at < ${nowIso}::timestamptz AND status <> 'expired'
        RETURNING id::text AS id, object_key
      `) as unknown as Array<{ id: string; object_key: string | null }>;
      return rows.map((r) => ({ id: r.id, objectKey: r.object_key }));
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
}
