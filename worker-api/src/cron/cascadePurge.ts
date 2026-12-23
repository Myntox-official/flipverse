import type { Sql } from 'postgres';
import { logStructured } from '../platform/logger/logger';
import { toPgUuidArray } from '../platform/postgres/tx';
import type { R2Client } from '../platform/r2/client';
import { PrivacyExportRepo } from '../repository/privacyExportRepo';
import { buildPurgePrefixes } from '../service/flipbookAssets';

const RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const BATCH_LIMIT = 50;
const CONCURRENCY = 4;

export interface CascadePurgeSummary {
  purgedFlipbooks: number;
  purgedExports: number;
  deletedR2Prefixes: number;
  deletedR2Keys: number;
}

interface PurgedFlipbookRow {
  id: string;
  org_id: string | null;
  storage_path: string | null;
  r2_prefix: string | null;
}

export async function runCascadePurge(
  sql: Sql<Record<string, unknown>>,
  r2: R2Client,
  nowMs = Date.now(),
  limit = BATCH_LIMIT
): Promise<CascadePurgeSummary> {
  const cutoffIso = new Date(nowMs - RETENTION_MS).toISOString();
  const nowIso = new Date(nowMs).toISOString();
  const exportRepo = new PrivacyExportRepo();

  let purgedFlipbooks = 0;
  let purgedExports = 0;
  let deletedR2Prefixes = 0;
  let deletedR2Keys = 0;

  try {
    const rows = (await sql`
      SELECT id::text AS id, org_id::text AS org_id, storage_path, r2_prefix
      FROM public.flipbooks
      WHERE deleted_at IS NOT NULL AND deleted_at < ${cutoffIso}::timestamptz
      ORDER BY deleted_at ASC
      LIMIT ${limit}
    `) as unknown as PurgedFlipbookRow[];

    const purgedIds: string[] = [];
    if (rows.length > 0) {
      if (!r2.hasBucket()) {
        logStructured('warn', 'cascade_purge_skipped_no_r2', { pending_flipbooks: rows.length });
      } else {
        let cursor = 0;
        async function worker(): Promise<void> {
          while (cursor < rows.length) {
            const idx = cursor++;
            const row = rows[idx];
            if (!row) continue;
            try {
              if (row.storage_path && !row.storage_path.includes('://')) {
                await r2.deleteObjects([row.storage_path]);
                deletedR2Keys += 1;
              }
              const prefixes = buildPurgePrefixes(row.id, row.r2_prefix, row.org_id);
              for (const prefix of prefixes) {
                const count = await r2.deletePrefix(prefix);
                if (count > 0) deletedR2Prefixes += 1;
                deletedR2Keys += count;
              }
              purgedIds.push(row.id);
            } catch (err) {
              logStructured('warn', 'cascade_purge_r2_failed', {
                flipbook_id: row.id,
                error: err instanceof Error ? err.message : 'unknown'
              });
            }
          }
        }
        const workers = Array.from({ length: Math.min(CONCURRENCY, rows.length) }, () => worker());
        await Promise.all(workers);

        if (purgedIds.length > 0) {
          await sql`
            DELETE FROM public.flipbooks
            WHERE id = ANY(${toPgUuidArray(purgedIds)}::uuid[])
          `;
          purgedFlipbooks = purgedIds.length;
        }
      }
    }
  } catch (err) {
    logStructured('warn', 'cascade_purge_flipbooks_failed', {
      error: err instanceof Error ? err.message : 'unknown'
    });
  }

  try {
    const expired = await exportRepo.listExpired(sql, nowIso, limit);
    if (expired.length > 0) {
      const readyIds: string[] = [];
      for (const item of expired) {
        if (!item.objectKey || !item.objectKey.trim()) {
          readyIds.push(item.id);
          continue;
        }
        if (!r2.hasBucket()) continue;
        try {
          await r2.deleteObjects([item.objectKey]);
          deletedR2Keys += 1;
          readyIds.push(item.id);
        } catch (err) {
          logStructured('warn', 'cascade_purge_export_r2_failed', {
            export_id: item.id,
            error: err instanceof Error ? err.message : 'unknown'
          });
        }
      }
      if (readyIds.length > 0) {
        purgedExports = await exportRepo.markExpiredByIds(sql, readyIds);
      }
    }
  } catch (err) {
    logStructured('warn', 'cascade_purge_exports_failed', {
      error: err instanceof Error ? err.message : 'unknown'
    });
  }

  logStructured('info', 'cascade_purge_complete', {
    purged_flipbooks: purgedFlipbooks,
    purged_exports: purgedExports,
    deleted_r2_prefixes: deletedR2Prefixes,
    deleted_r2_keys: deletedR2Keys
  });

  return { purgedFlipbooks, purgedExports, deletedR2Prefixes, deletedR2Keys };
}
