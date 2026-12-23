import { describe, expect, it, vi } from 'vitest';
import { runCascadePurge } from '../src/cron/cascadePurge';
import { runR2OrphanCleanup } from '../src/cron/r2OrphanCleanup';
import { scheduleBackground } from '../src/http/context';
import type { R2Client } from '../src/platform/r2/client';

describe('Batch 3 & 4 cron safety, streaming, and background helpers', () => {
  it('cascadePurge deletes DB rows only after R2 purge succeeds and retains failed rows for retry', async () => {
    const bookOk = '11111111-1111-4111-8111-111111111111';
    const bookFail = '22222222-2222-4222-8222-222222222222';
    const deletedSqlParams: unknown[] = [];

    const fakeSql = (async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const q = strings.join('?').replace(/\s+/g, ' ').trim();
      if (q.includes('SELECT id::text AS id, org_id::text')) {
        return [
          { id: bookOk, org_id: null, storage_path: null, r2_prefix: `flipbooks/${bookOk}/` },
          { id: bookFail, org_id: null, storage_path: null, r2_prefix: `flipbooks/${bookFail}/` }
        ];
      }
      if (q.includes('DELETE FROM public.flipbooks')) {
        deletedSqlParams.push(values[0]);
        return [];
      }
      if (q.includes('FROM public.privacy_exports')) {
        return [];
      }
      return [];
    }) as never;

    const fakeR2 = {
      hasBucket: () => true,
      deleteObjects: vi.fn(async () => undefined),
      deletePrefix: vi.fn(async (prefix: string) => {
        if (prefix.includes(bookFail)) {
          throw new Error('transient R2 error');
        }
        return 3;
      })
    } as unknown as R2Client;

    const summary = await runCascadePurge(fakeSql, fakeR2);
    expect(summary.purgedFlipbooks).toBe(1);
    expect(deletedSqlParams).toHaveLength(1);
    expect(String(deletedSqlParams[0])).toContain(bookOk);
    expect(String(deletedSqlParams[0])).not.toContain(bookFail);
  });

  it('r2OrphanCleanup marks deleted media objects in a single batched UPDATE', async () => {
    const id1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const id2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const wsId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    const updateQueries: string[] = [];

    const fakeSql = (async (strings: TemplateStringsArray) => {
      const q = strings.join('?').replace(/\s+/g, ' ').trim();
      if (q.includes('FROM public.media_objects')) {
        return [
          {
            id: id1,
            workspace_id: wsId,
            uploaded_by: 'u1',
            object_key: 'k1',
            content_type: 'image/png',
            size_bytes: 100,
            status: 'pending',
            created_at: new Date(0).toISOString(),
            updated_at: new Date(0).toISOString()
          },
          {
            id: id2,
            workspace_id: wsId,
            uploaded_by: 'u1',
            object_key: 'k2',
            content_type: 'image/png',
            size_bytes: 200,
            status: 'pending',
            created_at: new Date(0).toISOString(),
            updated_at: new Date(0).toISOString()
          }
        ];
      }
      if (q.includes('UPDATE public.media_objects')) {
        updateQueries.push(q);
        return { count: 2 };
      }
      return [];
    }) as never;

    const fakeR2 = {
      hasBucket: () => true,
      deleteObject: vi.fn(async () => undefined)
    } as unknown as R2Client;

    const summary = await runR2OrphanCleanup(fakeSql, fakeR2);
    expect(summary.deleted).toBe(2);
    expect(updateQueries).toHaveLength(1);
    expect(updateQueries[0]).toContain('ANY(');
  });

  it('scheduleBackground catches and logs rejected promises cleanly', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const pending: Promise<unknown>[] = [];
    const fakeCtx = {
      executionCtx: {
        waitUntil: (p: Promise<unknown>) => {
          pending.push(p);
        }
      }
    } as never;

    scheduleBackground(fakeCtx, Promise.reject(new Error('boom')), 'test_task');
    await Promise.all(pending);
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(String(warnSpy.mock.calls[0][0])).toContain('background_task_failed');
    expect(String(warnSpy.mock.calls[0][0])).toContain('test_task');
    warnSpy.mockRestore();
  });
});
