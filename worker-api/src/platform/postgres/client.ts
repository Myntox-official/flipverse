import postgres, { type Sql } from 'postgres';

export type PgClient = Sql<Record<string, unknown>>;

export function createPostgresClient(connectionString: string): PgClient {
  return postgres(connectionString, {
    max: 2,
    prepare: false,
    fetch_types: false,
    idle_timeout: 5,
    connect_timeout: 10
  });
}

export interface WaitUntilContext {
  waitUntil(promise: Promise<unknown>): void;
}

export function scheduleClientClose(ctx: WaitUntilContext | undefined, sql: PgClient): void {
  const closePromise = sql.end({ timeout: 5 }).catch(() => undefined);
  if (ctx) {
    ctx.waitUntil(closePromise);
  }
}

export async function pingPostgres(sql: PgClient): Promise<boolean> {
  await sql`SELECT 1`;
  return true;
}
