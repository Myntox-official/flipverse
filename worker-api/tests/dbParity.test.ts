import { describe, expect, it } from 'vitest';
import { diffDatabaseSnapshots, type DatabaseSnapshot } from '../scripts/verify-db-parity';

function makeSnapshot(overrides: Partial<DatabaseSnapshot['tables']> = {}): DatabaseSnapshot {
  return {
    tables: {
      profiles: {
        name: 'profiles',
        rowCount: 10,
        indexCount: 2,
        triggerCount: 1,
        rlsEnabled: true,
        checksum: 'abc123'
      },
      flipbooks: {
        name: 'flipbooks',
        rowCount: 42,
        indexCount: 5,
        triggerCount: 2,
        rlsEnabled: true,
        checksum: 'def456'
      },
      ...overrides
    }
  };
}

describe('Neon to Supabase DB parity diff', () => {
  it('returns no mismatches when snapshots match', () => {
    const source = makeSnapshot();
    const target = makeSnapshot();
    expect(diffDatabaseSnapshots(source, target, { checkRlsOnTarget: true })).toEqual([]);
  });

  it('detects missing tables, row count drift, index/trigger drift, RLS off, and checksum mismatch', () => {
    const source = makeSnapshot({
      share_links: {
        name: 'share_links',
        rowCount: 7,
        indexCount: 3,
        triggerCount: 0,
        rlsEnabled: false,
        checksum: 'ghi789'
      }
    });
    const target = makeSnapshot({
      profiles: {
        name: 'profiles',
        rowCount: 9,
        indexCount: 1,
        triggerCount: 0,
        rlsEnabled: false,
        checksum: 'zzz000'
      }
    });

    const mismatches = diffDatabaseSnapshots(source, target, { checkRlsOnTarget: true });
    expect(mismatches).toEqual(
      expect.arrayContaining([
        { table: 'share_links', field: 'missing', source: true, target: false },
        { table: 'profiles', field: 'rowCount', source: 10, target: 9 },
        { table: 'profiles', field: 'indexCount', source: 2, target: 1 },
        { table: 'profiles', field: 'triggerCount', source: 1, target: 0 },
        { table: 'profiles', field: 'rlsEnabled', source: true, target: false },
        { table: 'profiles', field: 'checksum', source: 'abc123', target: 'zzz000' }
      ])
    );
  });

  it('passes when target enforces RLS even if source did not', () => {
    const source = makeSnapshot({
      profiles: {
        name: 'profiles',
        rowCount: 10,
        indexCount: 2,
        triggerCount: 1,
        rlsEnabled: false,
        checksum: 'abc123'
      }
    });
    const target = makeSnapshot({
      profiles: {
        name: 'profiles',
        rowCount: 10,
        indexCount: 2,
        triggerCount: 1,
        rlsEnabled: true,
        checksum: 'abc123'
      }
    });

    expect(diffDatabaseSnapshots(source, target, { checkRlsOnTarget: true })).toEqual([]);
  });
});
