import type { Sql } from 'postgres';
import { logStructured } from '../platform/logger/logger';
import type { R2Client } from '../platform/r2/client';
import { PrivacyExportRepo } from '../repository/privacyExportRepo';
import { buildPurgePrefixes } from '../service/flipbookAssets';

const RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const BATCH_LIMIT = 50;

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
      DELETE FROM public.flipbooks
      WHERE id IN (
        SELECT id FROM public.flipbooks
        WHERE deleted_at IS NOT NULL AND deleted_at < ${cutoffIso}::timestamptz
        LIMIT ${limit}
      )
      RETURNING id::text AS id, org_id::text AS org_id, storage_path, r2_prefix
    `) as unknown as PurgedFlipbookRow[];
    purgedFlipbooks = rows.length;

    if (r2.hasBucket() && rows.length > 0) {
      const directKeys: string[] = [];
      const prefixes = new Set<string>();
      for (const row of rows) {
        if (row.storage_path && !row.storage_path.includes('://')) {
          directKeys.push(row.storage_path);
        }
        for (const prefix of buildPurgePrefixes(row.id, row.r2_prefix, row.org_id)) {
          prefixes.add(prefix);
        }
      }
      if (directKeys.length > 0) {
        await r2.deleteObjects(directKeys).catch(() => undefined);
        deletedR2Keys += directKeys.length;
      }
      for (const prefix of prefixes) {
        const count = await r2.deletePrefix(prefix).catch(() => 0);
        if (count > 0) deletedR2Prefixes += 1;
        deletedR2Keys += count;
      }
    }
  } catch (err) {
    logStructured('warn', 'cascade_purge_flipbooks_failed', {
      error: err instanceof Error ? err.message : 'unknown'
    });
  }

  try {
    const expired = await exportRepo.purgeExpired(sql, nowIso);
    purgedExports = expired.length;
    if (r2.hasBucket() && expired.length > 0) {
      const exportKeys = expired
        .map((e) => e.objectKey)
        .filter((k): k is string => Boolean(k && k.trim()));
      if (exportKeys.length > 0) {
        await r2.deleteObjects(exportKeys).catch(() => undefined);
        deletedR2Keys += exportKeys.length;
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
