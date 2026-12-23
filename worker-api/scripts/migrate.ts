import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';

const MIGRATION_ADVISORY_LOCK_ID = 749201847;

export function sortMigrationFiles(entries: string[]): string[] {
  return entries
    .filter((name) => name.endsWith('.sql'))
    .sort((a, b) => {
      const numA = Number.parseInt(a.split('_')[0] ?? '', 10);
      const numB = Number.parseInt(b.split('_')[0] ?? '', 10);
      if (Number.isFinite(numA) && Number.isFinite(numB) && numA !== numB) {
        return numA - numB;
      }
      return a.localeCompare(b);
    });
}

async function run(): Promise<void> {
  const dbUrl = (process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL || '').trim();
  if (!dbUrl) {
    console.error('DIRECT_DATABASE_URL (or DATABASE_URL) is required to run migrations.');
    process.exit(1);
  }

  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const migrationsDir = path.resolve(scriptDir, '../../server-go/migrations');
  const entries = await fs.readdir(migrationsDir);
  const sqlFiles = sortMigrationFiles(entries);

  const sql = postgres(dbUrl, { max: 1, prepare: false });
  try {
    await sql`SELECT pg_advisory_lock(${MIGRATION_ADVISORY_LOCK_ID})`;
    try {
      await sql`
        CREATE TABLE IF NOT EXISTS public.schema_migrations (
          filename text PRIMARY KEY,
          applied_at timestamptz NOT NULL DEFAULT now()
        )
      `;

      let appliedCount = 0;
      for (const name of sqlFiles) {
        const existing = (await sql`
          SELECT EXISTS (
            SELECT 1 FROM public.schema_migrations WHERE filename = ${name}
          ) AS applied
        `) as unknown as Array<{ applied: boolean }>;
        if (existing[0]?.applied) {
          console.log(JSON.stringify({ level: 'info', msg: 'skipping applied migration', file: name }));
          continue;
        }
        const raw = await fs.readFile(path.join(migrationsDir, name), 'utf8');
        console.log(JSON.stringify({ level: 'info', msg: 'applying migration', file: name }));
        await sql.unsafe(raw);
        await sql`
          INSERT INTO public.schema_migrations (filename)
          VALUES (${name})
          ON CONFLICT (filename) DO NOTHING
        `;
        appliedCount += 1;
      }
      console.log(
        JSON.stringify({
          level: 'info',
          msg: 'all migrations applied successfully',
          total: sqlFiles.length,
          newlyApplied: appliedCount
        })
      );
    } finally {
      await sql`SELECT pg_advisory_unlock(${MIGRATION_ADVISORY_LOCK_ID})`.catch(() => undefined);
    }
  } finally {
    await sql.end({ timeout: 5 });
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  run().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
