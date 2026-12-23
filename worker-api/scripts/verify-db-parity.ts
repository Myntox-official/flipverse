import postgres from 'postgres';

export interface TableParityInfo {
  name: string;
  rowCount: number;
  indexCount: number;
  triggerCount: number;
  rlsEnabled: boolean;
  checksum: string | null;
}

export interface DatabaseSnapshot {
  tables: Record<string, TableParityInfo>;
}

export interface ParityMismatch {
  table: string;
  field: 'missing' | 'rowCount' | 'indexCount' | 'triggerCount' | 'rlsEnabled' | 'checksum';
  source: unknown;
  target: unknown;
}

export const CHECKSUM_TABLES = [
  'profiles',
  'workspaces',
  'flipbooks',
  'collections',
  'categories',
  'share_links',
  'media_assets'
] as const;

export function diffDatabaseSnapshots(
  source: DatabaseSnapshot,
  target: DatabaseSnapshot,
  options: { checkRlsOnTarget?: boolean } = {}
): ParityMismatch[] {
  const mismatches: ParityMismatch[] = [];
  const allTables = new Set([...Object.keys(source.tables), ...Object.keys(target.tables)]);

  for (const table of Array.from(allTables).sort()) {
    const s = source.tables[table];
    const t = target.tables[table];
    if (!s || !t) {
      mismatches.push({
        table,
        field: 'missing',
        source: Boolean(s),
        target: Boolean(t)
      });
      continue;
    }
    if (s.rowCount !== t.rowCount) {
      mismatches.push({
        table,
        field: 'rowCount',
        source: s.rowCount,
        target: t.rowCount
      });
    }
    if (s.indexCount !== t.indexCount) {
      mismatches.push({
        table,
        field: 'indexCount',
        source: s.indexCount,
        target: t.indexCount
      });
    }
    if (s.triggerCount !== t.triggerCount) {
      mismatches.push({
        table,
        field: 'triggerCount',
        source: s.triggerCount,
        target: t.triggerCount
      });
    }
    if (options.checkRlsOnTarget && !t.rlsEnabled) {
      mismatches.push({
        table,
        field: 'rlsEnabled',
        source: s.rlsEnabled,
        target: t.rlsEnabled
      });
    } else if (!options.checkRlsOnTarget && s.rlsEnabled !== t.rlsEnabled) {
      mismatches.push({
        table,
        field: 'rlsEnabled',
        source: s.rlsEnabled,
        target: t.rlsEnabled
      });
    }
    if (s.checksum !== null && t.checksum !== null && s.checksum !== t.checksum) {
      mismatches.push({
        table,
        field: 'checksum',
        source: s.checksum,
        target: t.checksum
      });
    }
  }
  return mismatches;
}

const CHECKSUM_SET = new Set<string>(CHECKSUM_TABLES);

async function captureSnapshot(url: string): Promise<DatabaseSnapshot> {
  const sql = postgres(url, { max: 2, prepare: false, idle_timeout: 5 });
  try {
    const tableRows = (await sql`
      SELECT
        t.tablename AS name,
        c.relrowsecurity AS rls_enabled,
        (SELECT count(*)::int FROM pg_indexes i WHERE i.schemaname = 'public' AND i.tablename = t.tablename) AS index_count,
        (SELECT count(*)::int FROM pg_trigger tr WHERE tr.tgrelid = c.oid AND NOT tr.tgisinternal) AS trigger_count
      FROM pg_tables t
      JOIN pg_class c ON c.relname = t.tablename
      JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
      WHERE t.schemaname = 'public'
      ORDER BY t.tablename ASC
    `) as unknown as Array<{
      name: string;
      rls_enabled: boolean;
      index_count: number;
      trigger_count: number;
    }>;

    const tables: Record<string, TableParityInfo> = {};
    for (const row of tableRows) {
      if (!/^[a-z_][a-z0-9_]*$/.test(row.name)) continue;
      const countRes = (await sql.unsafe(
        `SELECT count(*)::bigint AS cnt FROM public."${row.name}"`
      )) as Array<{ cnt: string | number }>;
      const rowCount = Number(countRes[0]?.cnt ?? 0);

      let checksum: string | null = null;
      if (CHECKSUM_SET.has(row.name)) {
        const sumRes = (await sql.unsafe(
          `SELECT md5(COALESCE(string_agg(id::text, ',' ORDER BY id::text), '')) AS h FROM public."${row.name}"`
        )) as Array<{ h: string }>;
        checksum = sumRes[0]?.h ?? null;
      }

      tables[row.name] = {
        name: row.name,
        rowCount,
        indexCount: Number(row.index_count ?? 0),
        triggerCount: Number(row.trigger_count ?? 0),
        rlsEnabled: Boolean(row.rls_enabled),
        checksum
      };
    }

    return { tables };
  } finally {
    await sql.end({ timeout: 5 });
  }
}

async function runCli(): Promise<void> {
  const neonUrl = process.env.NEON_DIRECT_URL ?? '';
  const supabaseUrl = process.env.SUPABASE_DIRECT_URL ?? process.env.SUPABASE_SESSION_URL ?? '';
  if (!neonUrl || !supabaseUrl) {
    console.error('NEON_DIRECT_URL and SUPABASE_DIRECT_URL are required.');
    process.exit(1);
  }
  const [source, target] = await Promise.all([
    captureSnapshot(neonUrl),
    captureSnapshot(supabaseUrl)
  ]);
  const mismatches = diffDatabaseSnapshots(source, target, { checkRlsOnTarget: true });
  const checkedTables = Object.keys(source.tables).length;
  if (mismatches.length > 0) {
    console.error(JSON.stringify({ ok: false, checkedTables, mismatches }, null, 2));
    process.exit(1);
  }
  console.log(JSON.stringify({ ok: true, checkedTables, mismatches: [] }, null, 2));
}

const isEntrypoint =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1]?.endsWith('verify-db-parity.ts');

if (isEntrypoint) {
  runCli().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
