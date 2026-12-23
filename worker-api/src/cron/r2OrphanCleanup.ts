import type { Sql } from 'postgres';
import { logStructured } from '../platform/logger/logger';
import type { R2Client } from '../platform/r2/client';
import { MediaRepo } from '../repository/mediaRepo';

const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const BATCH_LIMIT = 50;
const CONCURRENCY = 4;

export interface OrphanCleanupSummary {
  scanned: number;
  deleted: number;
  failed: number;
}

export async function runR2OrphanCleanup(
  sql: Sql<Record<string, unknown>>,
  r2: R2Client,
  nowMs = Date.now(),
  limit = BATCH_LIMIT
): Promise<OrphanCleanupSummary> {
  if (!r2.hasBucket()) {
    return { scanned: 0, deleted: 0, failed: 0 };
  }

  const mediaRepo = new MediaRepo();
  const olderThanIso = new Date(nowMs - MAX_AGE_MS).toISOString();
  const stale = await mediaRepo.listStalePendingOrDeleted(sql, olderThanIso, limit);
  if (stale.length === 0) {
    return { scanned: 0, deleted: 0, failed: 0 };
  }

  const deletedIds: string[] = [];
  let failed = 0;
  let cursor = 0;

  async function worker(): Promise<void> {
    while (cursor < stale.length) {
      const idx = cursor++;
      const item = stale[idx];
      if (!item) continue;
      try {
        await r2.deleteObject(item.objectKey);
        deletedIds.push(item.id);
      } catch (err) {
        failed += 1;
        logStructured('warn', 'r2_orphan_delete_failed', {
          key: item.objectKey,
          error: err instanceof Error ? err.message : 'unknown'
        });
      }
    }
  }

  const workers = Array.from({ length: Math.min(CONCURRENCY, stale.length) }, () => worker());
  await Promise.all(workers);

  if (deletedIds.length > 0) {
    await mediaRepo.markDeletedBatch(sql, deletedIds);
  }

  logStructured('info', 'r2_orphan_cleanup_complete', {
    scanned: stale.length,
    deleted: deletedIds.length,
    failed
  });

  return { scanned: stale.length, deleted: deletedIds.length, failed };
}
