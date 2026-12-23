import { ErrorCodes } from '../apperr/codes';
import { badRequest, forbidden, notFound } from '../apperr/error';
import { authorizeWorkspacePermission, type MemberStatus, type WorkspaceMember } from '../domain/membership';
import { Roles, type Plan, type Role } from '../domain/user';
import type { Permission, SubscriptionStatus, Workspace, WorkspaceType } from '../domain/workspace';
import { mapPostgresError } from '../platform/postgres/errorMap';
import type { PgExecutor } from '../platform/postgres/tx';
import { isUUID } from '../util/crypto';

export async function authorizeScope(
  db: PgExecutor,
  userId: string,
  orgId: string,
  requireEdit: boolean
): Promise<void> {
  try {
    const profileRows = (await db`
      SELECT COALESCE(role, 'viewer') AS role, COALESCE(is_suspended, false) AS is_suspended
      FROM public.profiles
      WHERE id = ${userId}
      LIMIT 1
    `) as unknown as Array<{ role: string; is_suspended: boolean }>;
    const profile = profileRows[0];
    if (profile) {
      if (profile.is_suspended) {
        throw forbidden(ErrorCodes.AccountSuspended, 'Account is suspended.');
      }
      if (!orgId && requireEdit && profile.role === Roles.Viewer) {
        throw forbidden(ErrorCodes.Forbidden, 'Viewers have read-only access.');
      }
    }

    if (orgId) {
      if (!isUUID(orgId)) {
        throw badRequest('Invalid organization ID.');
      }
      const memberRows = (await db`
        SELECT role, status
        FROM public.workspace_members
        WHERE workspace_id = ${orgId}::uuid AND user_id = ${userId}
        LIMIT 1
      `) as unknown as Array<{ role: string; status: string }>;
      const member = memberRows[0];
      if (!member) {
        throw forbidden(ErrorCodes.ForbiddenWorkspace, 'You are not a member of this organization.');
      }
      if (member.status !== 'active') {
        throw forbidden(ErrorCodes.MemberSuspended, 'Your organization membership is suspended.');
      }
      if (requireEdit && member.role === Roles.Viewer) {
        throw forbidden(ErrorCodes.Forbidden, 'Viewers have read-only access in this organization.');
      }
    }
  } catch (err) {
    throw mapPostgresError(err);
  }
}

interface WorkspaceMemberRow {
  ws_id: string;
  ws_name: string;
  ws_slug: string;
  ws_type: string;
  ws_plan: string;
  ws_owner_user_id: string;
  ws_seat_limit: number;
  ws_sub_status: string;
  ws_created_at: Date | string;
  ws_updated_at: Date | string;
  m_id: string;
  m_user_id: string;
  m_email: string;
  m_role: string;
  m_status: string;
  m_joined_at: Date | string;
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export async function authorizeWorkspacePermissionDb(
  db: PgExecutor,
  workspaceId: string,
  userId: string,
  perm: Permission
): Promise<{ workspace: Workspace; member: WorkspaceMember }> {
  if (!isUUID(workspaceId)) {
    throw badRequest('Invalid workspace ID.');
  }
  try {
    const rows = (await db`
      SELECT
        w.id::text AS ws_id,
        w.name AS ws_name,
        w.slug AS ws_slug,
        w.type AS ws_type,
        w.plan_tier AS ws_plan,
        w.owner_user_id AS ws_owner_user_id,
        w.seat_limit AS ws_seat_limit,
        w.subscription_status AS ws_sub_status,
        w.created_at AS ws_created_at,
        w.updated_at AS ws_updated_at,
        m.id::text AS m_id,
        m.user_id AS m_user_id,
        COALESCE(m.email, '') AS m_email,
        m.role AS m_role,
        m.status AS m_status,
        m.joined_at AS m_joined_at
      FROM public.workspaces w
      LEFT JOIN public.workspace_members m
        ON m.workspace_id = w.id AND m.user_id = ${userId}
      WHERE w.id = ${workspaceId}::uuid AND w.deleted_at IS NULL
      LIMIT 1
    `) as unknown as WorkspaceMemberRow[];
    const row = rows[0];
    if (!row) {
      throw notFound('Workspace not found.');
    }
    if (!row.m_id) {
      throw forbidden(ErrorCodes.ForbiddenWorkspace, 'You are not a member of this workspace.');
    }
    const workspace: Workspace = {
      id: row.ws_id,
      name: row.ws_name,
      slug: row.ws_slug,
      type: row.ws_type as WorkspaceType,
      plan: row.ws_plan as Plan,
      ownerUserId: row.ws_owner_user_id,
      seatLimit: Number(row.ws_seat_limit ?? 1),
      subscriptionStatus: row.ws_sub_status as SubscriptionStatus,
      createdAt: toIso(row.ws_created_at),
      updatedAt: toIso(row.ws_updated_at)
    };
    const member: WorkspaceMember = {
      id: row.m_id,
      workspaceId: row.ws_id,
      userId: row.m_user_id,
      email: row.m_email,
      role: row.m_role as Role,
      status: row.m_status as MemberStatus,
      joinedAt: toIso(row.m_joined_at)
    };
    authorizeWorkspacePermission(workspace, member, perm);
    return { workspace, member };
  } catch (err) {
    throw mapPostgresError(err);
  }
}

export async function readKvJson<T>(kv: KVNamespace | undefined, key: string): Promise<T | null> {
  if (!kv) return null;
  try {
    const raw = await kv.get(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function writeKvJson(
  kv: KVNamespace | undefined,
  key: string,
  value: unknown,
  ttlSeconds = 30
): Promise<void> {
  if (!kv) return;
  try {
    await kv.put(key, JSON.stringify(value), { expirationTtl: ttlSeconds });
  } catch {
    return;
  }
}

export async function deleteKvKey(kv: KVNamespace | undefined, key: string): Promise<void> {
  if (!kv) return;
  try {
    await kv.delete(key);
  } catch {
    return;
  }
}
