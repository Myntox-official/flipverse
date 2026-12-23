import { notFound } from '../apperr/error';
import type { Plan, Role, User } from '../domain/user';
import { mapPostgresError } from '../platform/postgres/errorMap';
import type { PgExecutor } from '../platform/postgres/tx';

interface UserRow {
  id: string;
  email: string;
  full_name: string;
  role: string;
  plan_tier: string;
  is_suspended: boolean;
  ebooks_generated_count: number;
  billing_status: string;
  created_at: Date | string;
  updated_at: Date | string;
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function mapUserRow(row: UserRow): User {
  return {
    id: row.id,
    email: row.email ?? '',
    name: row.full_name ?? '',
    role: row.role as Role,
    plan: row.plan_tier as Plan,
    isSuspended: Boolean(row.is_suspended),
    ebooksGeneratedCount: Number(row.ebooks_generated_count ?? 0),
    billingStatus: row.billing_status ?? 'free',
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at)
  };
}

export class UserRepo {
  async getById(db: PgExecutor, userId: string): Promise<User> {
    try {
      const rows = (await db`
        SELECT id, COALESCE(email, '') AS email, COALESCE(full_name, '') AS full_name,
               role, plan_tier, is_suspended, ebooks_generated_count, billing_status,
               created_at, updated_at
        FROM public.profiles
        WHERE id = ${userId} AND deleted_at IS NULL
        LIMIT 1
      `) as unknown as UserRow[];
      const row = rows[0];
      if (!row) throw notFound('User not found.');
      return mapUserRow(row);
    } catch (err) {
      throw mapPostgresError(err, 'User not found.');
    }
  }

  async upsertClerkIdentity(
    db: PgExecutor,
    params: {
      userId: string;
      email: string;
      name: string;
      avatarUrl?: string;
      emailVerified?: boolean;
      clerkUpdatedAt: Date;
    }
  ): Promise<boolean> {
    const normEmail = params.email.trim().toLowerCase();
    const normName = params.name.trim();
    const normAvatar = (params.avatarUrl ?? '').trim();
    const emailVerified = Boolean(params.emailVerified);
    const updatedIso = params.clerkUpdatedAt.toISOString();
    try {
      const res = await db`
        INSERT INTO public.profiles (id, email, full_name, avatar_url, email_verified, clerk_updated_at, last_synced_at, updated_at)
        VALUES (${params.userId}, NULLIF(${normEmail}, ''), NULLIF(${normName}, ''), NULLIF(${normAvatar}, ''), ${emailVerified}, ${updatedIso}::timestamptz, now(), ${updatedIso}::timestamptz)
        ON CONFLICT (id) DO UPDATE SET
          email = COALESCE(NULLIF(EXCLUDED.email, ''), public.profiles.email),
          full_name = COALESCE(NULLIF(EXCLUDED.full_name, ''), public.profiles.full_name),
          avatar_url = COALESCE(NULLIF(EXCLUDED.avatar_url, ''), public.profiles.avatar_url),
          email_verified = public.profiles.email_verified OR EXCLUDED.email_verified,
          clerk_updated_at = EXCLUDED.clerk_updated_at,
          last_synced_at = now(),
          updated_at = EXCLUDED.updated_at
        WHERE public.profiles.deleted_at IS NULL
          AND (public.profiles.clerk_updated_at IS NULL OR public.profiles.clerk_updated_at <= EXCLUDED.clerk_updated_at)
      `;
      return (res as unknown as { count: number }).count > 0;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async softDeleteUser(db: PgExecutor, userId: string): Promise<void> {
    try {
      await db`
        UPDATE public.profiles
        SET deleted_at = now(), is_suspended = true, last_synced_at = now(), updated_at = now()
        WHERE id = ${userId} AND deleted_at IS NULL
      `;
      await db`
        UPDATE public.workspace_members
        SET status = 'suspended'
        WHERE user_id = ${userId} AND status = 'active'
      `;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async suspendUser(db: PgExecutor, userId: string): Promise<void> {
    try {
      await db`
        UPDATE public.profiles
        SET is_suspended = true, updated_at = now()
        WHERE id = ${userId} AND deleted_at IS NULL
      `;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async getUsageStats(db: PgExecutor, userId: string): Promise<{ count: number; totalBytes: number }> {
    try {
      const rows = (await db`
        SELECT COUNT(*)::int AS cnt, COALESCE(SUM(size_bytes), 0)::bigint AS total_bytes
        FROM public.flipbooks
        WHERE user_id = ${userId} AND deleted_at IS NULL
      `) as unknown as Array<{ cnt: number; total_bytes: string | number }>;
      return {
        count: Number(rows[0]?.cnt ?? 0),
        totalBytes: Number(rows[0]?.total_bytes ?? 0)
      };
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async collectOwnedR2Keys(db: PgExecutor, userId: string): Promise<string[]> {
    try {
      const rows = (await db`
        SELECT DISTINCT key FROM (
          SELECT r2_pdf_key AS key FROM public.flipbooks WHERE user_id = ${userId} AND r2_pdf_key IS NOT NULL AND r2_pdf_key <> ''
          UNION ALL
          SELECT r2_cover_key AS key FROM public.flipbooks WHERE user_id = ${userId} AND r2_cover_key IS NOT NULL AND r2_cover_key <> ''
          UNION ALL
          SELECT m.r2_key AS key FROM public.media_objects m
          JOIN public.workspaces w ON w.id = m.workspace_id
          WHERE w.owner_user_id = ${userId} AND w.type = 'personal' AND m.r2_key IS NOT NULL AND m.r2_key <> ''
        ) keys
      `) as unknown as Array<{ key: string }>;
      return rows.map((r) => r.key).filter((k) => Boolean(k));
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async deleteAccountCascade(db: PgExecutor, userId: string): Promise<void> {
    try {
      await db`UPDATE public.audit_logs SET actor_user_id = '[deleted]' WHERE actor_user_id = ${userId}`;
      await db`DELETE FROM public.privacy_exports WHERE user_id = ${userId}`;
      await db`DELETE FROM public.flipbooks WHERE user_id = ${userId}`;
      await db`DELETE FROM public.media_objects WHERE workspace_id IN (SELECT id FROM public.workspaces WHERE owner_user_id = ${userId} AND type = 'personal')`;
      await db`DELETE FROM public.workspace_members WHERE user_id = ${userId}`;
      await db`DELETE FROM public.workspaces WHERE owner_user_id = ${userId} AND type = 'personal'`;
      await db`DELETE FROM public.organizations WHERE admin_user_id = ${userId}`;
      await db`DELETE FROM public.profiles WHERE id = ${userId}`;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
}
