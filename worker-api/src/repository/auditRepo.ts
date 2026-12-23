import { mapPostgresError } from '../platform/postgres/errorMap';
import type { PgExecutor } from '../platform/postgres/tx';
import { newUUIDv4 } from '../util/crypto';

export interface AuditEntry {
  id: string;
  workspaceId: string;
  actorUserId: string;
  action: string;
  targetType: string;
  targetId: string;
  metadata?: Record<string, unknown>;
  ipAddress?: string;
  requestId?: string;
  createdAt: string;
}

interface AuditRow {
  id: string;
  workspace_id: string;
  actor_user_id: string;
  action: string;
  target_type: string;
  target_id: string;
  metadata: Record<string, unknown> | string | null;
  ip_address: string;
  request_id: string;
  created_at: Date | string;
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export class AuditRepo {
  async append(
    db: PgExecutor,
    entry: Omit<AuditEntry, 'id' | 'createdAt'> & { id?: string; createdAt?: string }
  ): Promise<void> {
    const id = entry.id || newUUIDv4();
    const createdAt = entry.createdAt || new Date().toISOString();
    const metaJson = JSON.stringify(entry.metadata ?? {});
    try {
      await db`
        INSERT INTO public.audit_logs (
          id, workspace_id, actor_id, actor_user_id, action, target_type,
          target_id, metadata, ip_address, request_id, created_at
        )
        VALUES (
          ${id}::uuid, ${entry.workspaceId}::uuid, ${entry.actorUserId}, ${entry.actorUserId},
          ${entry.action}, ${entry.targetType}, ${entry.targetId}, ${metaJson}::jsonb,
          ${entry.ipAddress ?? ''}, ${entry.requestId ?? ''}, ${createdAt}::timestamptz
        )
      `;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async listByWorkspace(
    db: PgExecutor,
    workspaceId: string,
    limit = 20,
    offset = 0
  ): Promise<AuditEntry[]> {
    const safeLimit = limit <= 0 || limit > 100 ? 20 : limit;
    const safeOffset = offset < 0 ? 0 : offset;
    try {
      const rows = (await db`
        SELECT id::text AS id, workspace_id::text AS workspace_id,
               COALESCE(actor_user_id, actor_id) AS actor_user_id,
               action, target_type, COALESCE(target_id, '') AS target_id,
               metadata, COALESCE(ip_address, '') AS ip_address,
               COALESCE(request_id, '') AS request_id, created_at
        FROM public.audit_logs
        WHERE workspace_id = ${workspaceId}::uuid
        ORDER BY created_at DESC
        LIMIT ${safeLimit} OFFSET ${safeOffset}
      `) as unknown as AuditRow[];
      return rows.map((r) => {
        let meta: Record<string, unknown> | undefined;
        if (typeof r.metadata === 'string') {
          try {
            meta = JSON.parse(r.metadata) as Record<string, unknown>;
          } catch {
            meta = undefined;
          }
        } else if (r.metadata && typeof r.metadata === 'object') {
          meta = r.metadata;
        }
        return {
          id: r.id,
          workspaceId: r.workspace_id,
          actorUserId: r.actor_user_id,
          action: r.action,
          targetType: r.target_type,
          targetId: r.target_id,
          metadata: meta,
          ipAddress: r.ip_address || undefined,
          requestId: r.request_id || undefined,
          createdAt: toIso(r.created_at)
        };
      });
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
}
