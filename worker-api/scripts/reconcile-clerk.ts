import postgres from 'postgres';
import { UserRepo } from '../src/repository/userRepo';
import { WorkspaceRepo } from '../src/repository/workspaceRepo';

interface ClerkApiUser {
  id: string;
  first_name?: string;
  last_name?: string;
  image_url?: string;
  updated_at?: number;
  email_addresses?: Array<{
    email_address?: string;
    verification?: { status?: string };
  }>;
}

async function main(): Promise<void> {
  const execute = process.argv.includes('--execute');
  const clerkSecretKey = (process.env.CLERK_SECRET_KEY || '').trim();
  const dbUrl = (process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL || '').trim();
  if (!clerkSecretKey || !dbUrl) {
    console.error('CLERK_SECRET_KEY and DIRECT_DATABASE_URL (or DATABASE_URL) are required.');
    process.exit(1);
  }

  const sql = postgres(dbUrl, { max: 2, prepare: false });
  const users = new UserRepo();
  const workspaces = new WorkspaceRepo();
  const seenIds = new Set<string>();

  let scanned = 0;
  let drifted = 0;
  let created = 0;
  let updated = 0;
  let errors = 0;

  try {
    for (let offset = 0; ; offset += 100) {
      const res = await fetch(`https://api.clerk.com/v1/users?limit=100&offset=${offset}`, {
        headers: { Authorization: `Bearer ${clerkSecretKey}` }
      });
      if (!res.ok) {
        errors += 1;
        console.error(JSON.stringify({ level: 'error', msg: 'clerk_fetch_failed', status: res.status, offset }));
        break;
      }
      const page = (await res.json()) as ClerkApiUser[];
      if (!Array.isArray(page) || page.length === 0) break;

      for (const cu of page) {
        scanned += 1;
        seenIds.add(cu.id);
        const firstEmail = cu.email_addresses?.[0];
        const email = (firstEmail?.email_address ?? '').trim().toLowerCase();
        const emailVerified = firstEmail?.verification?.status === 'verified';
        const name = `${(cu.first_name ?? '').trim()} ${(cu.last_name ?? '').trim()}`.trim();
        const clerkUpdatedAt = cu.updated_at ? new Date(cu.updated_at) : new Date();

        try {
          const existing = await users.getById(sql, cu.id);
          if (existing.email.toLowerCase() !== email || existing.name !== name) {
            drifted += 1;
            if (execute) {
              const applied = await users.upsertClerkIdentity(sql, {
                userId: cu.id,
                email,
                name,
                avatarUrl: cu.image_url,
                emailVerified,
                clerkUpdatedAt
              });
              if (applied) updated += 1;
            }
          }
        } catch {
          drifted += 1;
          if (execute) {
            await users.upsertClerkIdentity(sql, {
              userId: cu.id,
              email,
              name,
              avatarUrl: cu.image_url,
              emailVerified,
              clerkUpdatedAt
            });
            await workspaces.ensurePersonal(sql, cu.id, email, name);
            created += 1;
          }
        }
      }

      if (page.length < 100) break;
    }

    const dbRows = (await sql`
      SELECT id FROM public.profiles WHERE deleted_at IS NULL
    `) as unknown as Array<{ id: string }>;
    let orphanedInDb = 0;
    for (const row of dbRows) {
      if (!seenIds.has(row.id)) orphanedInDb += 1;
    }

    console.log(
      JSON.stringify({
        level: 'info',
        msg: 'reconcile_clerk_summary',
        execute,
        scanned,
        drifted,
        created,
        updated,
        orphaned_in_db: orphanedInDb,
        errors
      })
    );
  } finally {
    await sql.end({ timeout: 5 });
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
