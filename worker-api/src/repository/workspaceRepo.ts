import { ErrorCodes } from '../apperr/codes';
import { AppError, badRequest, conflict, notFound } from '../apperr/error';
import type { Invitation, InviteStatus, MemberStatus, WorkspaceMember } from '../domain/membership';
import { Roles, type Plan, type Role } from '../domain/user';
import { WorkspaceTypes, type SubscriptionStatus, type Workspace, type WorkspaceType } from '../domain/workspace';
import { mapPostgresError } from '../platform/postgres/errorMap';
import type { PgExecutor } from '../platform/postgres/tx';
import { isUUID, newUUIDv4 } from '../util/crypto';
import { slugify } from '../util/slug';

export interface WorkspaceSummary {
  workspace: Workspace;
  role: Role;
  activeSeats: number;
  pendingInvites: number;
}

interface WorkspaceRow {
  id: string;
  name: string;
  slug: string;
  type: string;
  plan: string;
  owner_user_id: string;
  seat_limit: number;
  subscription_status: string;
  billing_customer_id: string;
  billing_subscription_id: string;
  current_period_end: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

interface MemberRow {
  id: string;
  workspace_id: string;
  user_id: string;
  email: string;
  role: string;
  status: string;
  joined_at: Date | string;
  invited_by: string;
}

interface InvitationRow {
  id: string;
  workspace_id: string;
  email: string;
  role: string;
  token_hash: string;
  status: string;
  invited_by: string;
  expires_at: Date | string;
  accepted_at: Date | string | null;
  accepted_by_user_id: string | null;
  created_at: Date | string;
  org_name?: string;
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function mapWorkspace(row: WorkspaceRow): Workspace {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    type: row.type as WorkspaceType,
    plan: row.plan as Plan,
    ownerUserId: row.owner_user_id,
    seatLimit: Number(row.seat_limit ?? 1),
    subscriptionStatus: row.subscription_status as SubscriptionStatus,
    billingCustomerId: row.billing_customer_id || undefined,
    billingSubscriptionId: row.billing_subscription_id || undefined,
    currentPeriodEnd: row.current_period_end ? toIso(row.current_period_end) : null,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at)
  };
}

function mapMember(row: MemberRow): WorkspaceMember {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    userId: row.user_id,
    email: row.email ?? '',
    role: row.role as Role,
    status: row.status as MemberStatus,
    joinedAt: toIso(row.joined_at),
    invitedBy: row.invited_by || undefined
  };
}

function mapInvitation(row: InvitationRow): Invitation {
  const expiresAt = toIso(row.expires_at);
  let status = row.status as InviteStatus;
  if (status === 'pending' && Date.now() > new Date(expiresAt).getTime()) {
    status = 'expired';
  }
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    email: row.email,
    role: row.role as Role,
    status,
    invitedBy: row.invited_by,
    expiresAt,
    acceptedAt: row.accepted_at ? toIso(row.accepted_at) : null,
    acceptedByUserId: row.accepted_by_user_id ?? null,
    createdAt: toIso(row.created_at)
  };
}

export class WorkspaceRepo {
  async ensurePersonal(
    db: PgExecutor,
    userId: string,
    email: string,
    name: string
  ): Promise<{ workspace: Workspace; member: WorkspaceMember }> {
    try {
      const existing = (await db`
        SELECT id::text AS id, name, slug, type, plan, owner_user_id, seat_limit,
               subscription_status, COALESCE(billing_customer_id,'') AS billing_customer_id,
               COALESCE(billing_subscription_id,'') AS billing_subscription_id,
               current_period_end, created_at, updated_at
        FROM public.workspaces
        WHERE owner_user_id = ${userId} AND type = 'personal' AND deleted_at IS NULL
        LIMIT 1
      `) as unknown as WorkspaceRow[];
      if (existing[0]) {
        const ws = mapWorkspace(existing[0]);
        const member = await this.getMember(db, ws.id, userId);
        return { workspace: ws, member };
      }

      const now = new Date().toISOString();
      const wsId = newUUIDv4();
      const wsName = name.trim() || 'Personal Workspace';
      const wsSlug = slugify(`personal-${userId}`, 'personal');
      await db`
        INSERT INTO public.workspaces (
          id, name, slug, type, plan, owner_user_id, seat_limit, subscription_status, created_at, updated_at
        )
        VALUES (${wsId}::uuid, ${wsName}, ${wsSlug}, 'personal', 'free', ${userId}, 1, 'free', ${now}::timestamptz, ${now}::timestamptz)
        ON CONFLICT DO NOTHING
      `;
      const memberId = newUUIDv4();
      const normEmail = email.trim().toLowerCase();
      await db`
        INSERT INTO public.workspace_members (id, workspace_id, user_id, email, role, status, joined_at)
        VALUES (${memberId}::uuid, ${wsId}::uuid, ${userId}, ${normEmail}, 'admin', 'active', ${now}::timestamptz)
        ON CONFLICT (workspace_id, user_id) DO NOTHING
      `;
      return {
        workspace: {
          id: wsId,
          name: wsName,
          slug: wsSlug,
          type: WorkspaceTypes.Personal,
          plan: 'free',
          ownerUserId: userId,
          seatLimit: 1,
          subscriptionStatus: 'free',
          createdAt: now,
          updatedAt: now
        },
        member: {
          id: memberId,
          workspaceId: wsId,
          userId,
          email: normEmail,
          role: Roles.Admin,
          status: 'active',
          joinedAt: now
        }
      };
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async getWorkspaceAndMember(
    db: PgExecutor,
    workspaceId: string,
    userId: string,
    forUpdate = false
  ): Promise<{ workspace: Workspace; member: WorkspaceMember }> {
    if (!isUUID(workspaceId)) {
      throw badRequest('Invalid workspace ID.');
    }
    try {
      const wsRows = forUpdate
        ? ((await db`
            SELECT id::text AS id, name, slug, type, plan, owner_user_id, seat_limit,
                   subscription_status, COALESCE(billing_customer_id,'') AS billing_customer_id,
                   COALESCE(billing_subscription_id,'') AS billing_subscription_id,
                   current_period_end, created_at, updated_at
            FROM public.workspaces
            WHERE id = ${workspaceId}::uuid AND deleted_at IS NULL
            FOR UPDATE
          `) as unknown as WorkspaceRow[])
        : ((await db`
            SELECT id::text AS id, name, slug, type, plan, owner_user_id, seat_limit,
                   subscription_status, COALESCE(billing_customer_id,'') AS billing_customer_id,
                   COALESCE(billing_subscription_id,'') AS billing_subscription_id,
                   current_period_end, created_at, updated_at
            FROM public.workspaces
            WHERE id = ${workspaceId}::uuid AND deleted_at IS NULL
          `) as unknown as WorkspaceRow[]);
      const row = wsRows[0];
      if (!row) throw notFound('Workspace not found.');
      const workspace = mapWorkspace(row);
      const member = await this.getMember(db, workspaceId, userId).catch(() => {
        throw notFound('Workspace not found.');
      });
      return { workspace, member };
    } catch (err) {
      throw mapPostgresError(err, 'Workspace not found.');
    }
  }

  async getWorkspaceById(db: PgExecutor, workspaceId: string): Promise<Workspace> {
    if (!isUUID(workspaceId)) throw badRequest('Invalid workspace ID.');
    try {
      const rows = (await db`
        SELECT id::text AS id, name, slug, type, plan, owner_user_id, seat_limit,
               subscription_status, COALESCE(billing_customer_id,'') AS billing_customer_id,
               COALESCE(billing_subscription_id,'') AS billing_subscription_id,
               current_period_end, created_at, updated_at
        FROM public.workspaces
        WHERE id = ${workspaceId}::uuid AND deleted_at IS NULL
        LIMIT 1
      `) as unknown as WorkspaceRow[];
      if (!rows[0]) throw notFound('Workspace not found.');
      return mapWorkspace(rows[0]);
    } catch (err) {
      throw mapPostgresError(err, 'Workspace not found.');
    }
  }

  async getMember(db: PgExecutor, workspaceId: string, userId: string): Promise<WorkspaceMember> {
    try {
      const rows = (await db`
        SELECT id::text AS id, workspace_id::text AS workspace_id, user_id,
               COALESCE(email,'') AS email, role, status, joined_at,
               COALESCE(invited_by,'') AS invited_by
        FROM public.workspace_members
        WHERE workspace_id = ${workspaceId}::uuid AND user_id = ${userId}
        LIMIT 1
      `) as unknown as MemberRow[];
      if (!rows[0]) throw notFound('Member not found.');
      return mapMember(rows[0]);
    } catch (err) {
      throw mapPostgresError(err, 'Member not found.');
    }
  }

  async listForUser(db: PgExecutor, userId: string): Promise<WorkspaceSummary[]> {
    try {
      const rows = (await db`
        SELECT w.id::text AS id, w.name, w.slug, w.type, w.plan, w.owner_user_id,
               w.seat_limit, w.subscription_status,
               COALESCE(w.billing_customer_id,'') AS billing_customer_id,
               COALESCE(w.billing_subscription_id,'') AS billing_subscription_id,
               w.current_period_end, w.created_at, w.updated_at,
               wm.role AS member_role,
               (SELECT count(*)::int FROM public.workspace_members m2 WHERE m2.workspace_id = w.id AND m2.status = 'active') AS active_seats,
               (SELECT count(*)::int FROM public.organization_invitations oi WHERE oi.workspace_id = w.id AND oi.status = 'pending' AND oi.expires_at > now()) AS pending_invites
        FROM public.workspaces w
        JOIN public.workspace_members wm ON wm.workspace_id = w.id
        WHERE wm.user_id = ${userId} AND wm.status = 'active' AND w.deleted_at IS NULL
        ORDER BY w.created_at ASC
      `) as unknown as Array<WorkspaceRow & { member_role: string; active_seats: number; pending_invites: number }>;
      return rows.map((row) => ({
        workspace: mapWorkspace(row),
        role: row.member_role as Role,
        activeSeats: Number(row.active_seats ?? 0),
        pendingInvites: Number(row.pending_invites ?? 0)
      }));
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async seatUsage(
    db: PgExecutor,
    workspaceId: string
  ): Promise<{ active: number; pending: number }> {
    try {
      const rows = (await db`
        SELECT
          (SELECT count(*)::int FROM public.workspace_members WHERE workspace_id = ${workspaceId}::uuid AND status = 'active') AS active,
          (SELECT count(*)::int FROM public.organization_invitations WHERE workspace_id = ${workspaceId}::uuid AND status = 'pending' AND expires_at > now()) AS pending
      `) as unknown as Array<{ active: number; pending: number }>;
      return {
        active: Number(rows[0]?.active ?? 0),
        pending: Number(rows[0]?.pending ?? 0)
      };
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async saveWorkspace(
    db: PgExecutor,
    ws: Workspace,
    initialAdmin?: WorkspaceMember
  ): Promise<void> {
    try {
      await db`
        INSERT INTO public.workspaces (
          id, name, slug, type, plan, owner_user_id, seat_limit,
          subscription_status, billing_customer_id, billing_subscription_id,
          created_at, updated_at
        )
        VALUES (
          ${ws.id}::uuid, ${ws.name}, ${ws.slug}, ${ws.type}, ${ws.plan},
          ${ws.ownerUserId}, ${ws.seatLimit}, ${ws.subscriptionStatus},
          ${ws.billingCustomerId ?? ''}, ${ws.billingSubscriptionId ?? ''},
          ${ws.createdAt}::timestamptz, ${ws.updatedAt}::timestamptz
        )
        ON CONFLICT (id) DO UPDATE SET
          name = EXCLUDED.name,
          plan = EXCLUDED.plan,
          owner_user_id = EXCLUDED.owner_user_id,
          seat_limit = EXCLUDED.seat_limit,
          subscription_status = EXCLUDED.subscription_status,
          updated_at = EXCLUDED.updated_at
      `;
      if (initialAdmin) {
        await db`
          INSERT INTO public.workspace_members (id, workspace_id, user_id, email, role, status, joined_at)
          VALUES (
            ${initialAdmin.id}::uuid, ${initialAdmin.workspaceId}::uuid,
            ${initialAdmin.userId}, ${initialAdmin.email},
            ${initialAdmin.role}, ${initialAdmin.status}, ${initialAdmin.joinedAt}::timestamptz
          )
          ON CONFLICT (workspace_id, user_id) DO NOTHING
        `;
      }
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async listMembers(db: PgExecutor, workspaceId: string): Promise<WorkspaceMember[]> {
    try {
      const rows = (await db`
        SELECT id::text AS id, workspace_id::text AS workspace_id, user_id,
               COALESCE(email,'') AS email, role, status, joined_at,
               COALESCE(invited_by,'') AS invited_by
        FROM public.workspace_members
        WHERE workspace_id = ${workspaceId}::uuid
        ORDER BY joined_at ASC
      `) as unknown as MemberRow[];
      return rows.map(mapMember);
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async updateMemberRole(
    db: PgExecutor,
    workspaceId: string,
    memberOrUserId: string,
    newRole: Role
  ): Promise<WorkspaceMember> {
    try {
      const rows = (await db`
        SELECT id::text AS id, workspace_id::text AS workspace_id, user_id,
               COALESCE(email,'') AS email, role, status, joined_at,
               COALESCE(invited_by,'') AS invited_by
        FROM public.workspace_members
        WHERE workspace_id = ${workspaceId}::uuid AND (id::text = ${memberOrUserId} OR user_id = ${memberOrUserId})
        LIMIT 1
      `) as unknown as MemberRow[];
      const row = rows[0];
      if (!row) throw notFound('Member not found.');
      if (row.role === Roles.Admin) {
        throw conflict(
          ErrorCodes.AdminTransferReq,
          'Cannot demote the sole organization admin. Use transfer-admin first.'
        );
      }
      await db`
        UPDATE public.workspace_members
        SET role = ${newRole}
        WHERE id = ${row.id}::uuid AND workspace_id = ${workspaceId}::uuid
      `;
      return mapMember({ ...row, role: newRole });
    } catch (err) {
      throw mapPostgresError(err, 'Member not found.');
    }
  }

  async removeMember(
    db: PgExecutor,
    workspaceId: string,
    memberOrUserId: string
  ): Promise<string> {
    try {
      const rows = (await db`
        SELECT id::text AS id, user_id, role
        FROM public.workspace_members
        WHERE workspace_id = ${workspaceId}::uuid AND (id::text = ${memberOrUserId} OR user_id = ${memberOrUserId})
        LIMIT 1
      `) as unknown as Array<{ id: string; user_id: string; role: string }>;
      const row = rows[0];
      if (!row) throw notFound('Member not found.');
      if (row.role === Roles.Admin) {
        throw conflict(
          ErrorCodes.AdminTransferReq,
          'Sole organization admin must transfer ownership before leaving or removal.'
        );
      }
      await db`
        DELETE FROM public.workspace_members
        WHERE id = ${row.id}::uuid AND workspace_id = ${workspaceId}::uuid
      `;
      return row.user_id;
    } catch (err) {
      throw mapPostgresError(err, 'Member not found.');
    }
  }

  async transferAdmin(
    db: PgExecutor,
    workspaceId: string,
    currentAdminId: string,
    targetUserId: string
  ): Promise<Workspace> {
    try {
      await db`
        UPDATE public.workspace_members
        SET role = 'editor'
        WHERE workspace_id = ${workspaceId}::uuid AND user_id = ${currentAdminId} AND role = 'admin'
      `;
      const promoted = await db`
        UPDATE public.workspace_members
        SET role = 'admin'
        WHERE workspace_id = ${workspaceId}::uuid AND user_id = ${targetUserId} AND status = 'active'
      `;
      if ((promoted as unknown as { count: number }).count === 0) {
        throw notFound('Target active member not found in organization.');
      }
      await db`
        UPDATE public.workspaces
        SET owner_user_id = ${targetUserId}, updated_at = now()
        WHERE id = ${workspaceId}::uuid
      `;
      return await this.getWorkspaceById(db, workspaceId);
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async createInvitation(
    db: PgExecutor,
    inv: Invitation & { tokenHash: string }
  ): Promise<Invitation> {
    try {
      const memberCheck = (await db`
        SELECT EXISTS (
          SELECT 1 FROM public.workspace_members
          WHERE workspace_id = ${inv.workspaceId}::uuid AND lower(email) = lower(${inv.email}) AND status = 'active'
        ) AS exists
      `) as unknown as Array<{ exists: boolean }>;
      if (memberCheck[0]?.exists) {
        throw conflict(
          ErrorCodes.AlreadyMember,
          'User is already an active member of this organization.'
        );
      }

      const pendingCheck = (await db`
        SELECT EXISTS (
          SELECT 1 FROM public.organization_invitations
          WHERE workspace_id = ${inv.workspaceId}::uuid AND lower(email) = lower(${inv.email})
            AND status = 'pending' AND expires_at > now()
        ) AS exists
      `) as unknown as Array<{ exists: boolean }>;
      if (pendingCheck[0]?.exists) {
        throw conflict(
          ErrorCodes.InvitePending,
          'A pending invitation already exists for this email.'
        );
      }

      await db`
        INSERT INTO public.organization_invitations (
          id, workspace_id, email, role, token_hash, status, invited_by, expires_at, created_at
        )
        VALUES (
          ${inv.id}::uuid, ${inv.workspaceId}::uuid, ${inv.email}, ${inv.role},
          ${inv.tokenHash}, ${inv.status}, ${inv.invitedBy},
          ${inv.expiresAt}::timestamptz, ${inv.createdAt}::timestamptz
        )
      `;
      return {
        id: inv.id,
        workspaceId: inv.workspaceId,
        email: inv.email,
        role: inv.role,
        status: inv.status,
        invitedBy: inv.invitedBy,
        expiresAt: inv.expiresAt,
        createdAt: inv.createdAt
      };
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async listInvitations(db: PgExecutor, workspaceId: string): Promise<Invitation[]> {
    try {
      const rows = (await db`
        SELECT id::text AS id, workspace_id::text AS workspace_id, email, role,
               token_hash, status, invited_by, expires_at, accepted_at,
               accepted_by_user_id, created_at
        FROM public.organization_invitations
        WHERE workspace_id = ${workspaceId}::uuid
        ORDER BY created_at DESC
      `) as unknown as InvitationRow[];
      return rows.map(mapInvitation);
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async getInvitationById(
    db: PgExecutor,
    workspaceId: string,
    inviteId: string
  ): Promise<Invitation> {
    if (!isUUID(inviteId)) throw badRequest('Invalid invitation ID.');
    try {
      const rows = (await db`
        SELECT id::text AS id, workspace_id::text AS workspace_id, email, role,
               token_hash, status, invited_by, expires_at, accepted_at,
               accepted_by_user_id, created_at
        FROM public.organization_invitations
        WHERE id = ${inviteId}::uuid AND workspace_id = ${workspaceId}::uuid
        LIMIT 1
      `) as unknown as InvitationRow[];
      if (!rows[0]) throw notFound('Invitation not found.');
      return mapInvitation(rows[0]);
    } catch (err) {
      throw mapPostgresError(err, 'Invitation not found.');
    }
  }

  async getInvitationByTokenHash(
    db: PgExecutor,
    tokenHash: string
  ): Promise<{ invitation: Invitation; organizationName: string }> {
    try {
      const rows = (await db`
        SELECT oi.id::text AS id, oi.workspace_id::text AS workspace_id, oi.email, oi.role,
               oi.token_hash, oi.status, oi.invited_by, oi.expires_at, oi.accepted_at,
               oi.accepted_by_user_id, oi.created_at, w.name AS org_name
        FROM public.organization_invitations oi
        JOIN public.workspaces w ON w.id = oi.workspace_id
        WHERE oi.token_hash = ${tokenHash}
        LIMIT 1
      `) as unknown as InvitationRow[];
      if (!rows[0]) {
        throw new AppError({
          status: 404,
          code: ErrorCodes.InvalidToken,
          message: 'Invalid invitation link.'
        });
      }
      return {
        invitation: mapInvitation(rows[0]),
        organizationName: rows[0].org_name || 'Enterprise Organization'
      };
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async rotateInvitationToken(
    db: PgExecutor,
    workspaceId: string,
    inviteId: string,
    newHash: string,
    newExpiresAt: string
  ): Promise<Invitation> {
    const inv = await this.getInvitationById(db, workspaceId, inviteId);
    if (inv.status === 'accepted') {
      throw conflict(ErrorCodes.Conflict, 'Invitation already accepted.');
    }
    try {
      await db`
        UPDATE public.organization_invitations
        SET token_hash = ${newHash}, status = 'pending', expires_at = ${newExpiresAt}::timestamptz
        WHERE id = ${inviteId}::uuid AND workspace_id = ${workspaceId}::uuid
      `;
      return { ...inv, status: 'pending', expiresAt: newExpiresAt };
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async updateInvitationStatus(
    db: PgExecutor,
    inviteId: string,
    status: InviteStatus,
    acceptedByUserId?: string | null
  ): Promise<void> {
    try {
      if (status === 'accepted') {
        await db`
          UPDATE public.organization_invitations
          SET status = 'accepted', accepted_at = now(), accepted_by_user_id = ${acceptedByUserId ?? null}
          WHERE id = ${inviteId}::uuid
        `;
        return;
      }
      await db`
        UPDATE public.organization_invitations
        SET status = ${status}
        WHERE id = ${inviteId}::uuid
      `;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async addMember(db: PgExecutor, member: WorkspaceMember): Promise<void> {
    try {
      await db`
        INSERT INTO public.workspace_members (id, workspace_id, user_id, email, role, status, joined_at, invited_by)
        VALUES (
          ${member.id}::uuid, ${member.workspaceId}::uuid, ${member.userId},
          ${member.email}, ${member.role}, ${member.status},
          ${member.joinedAt}::timestamptz, ${member.invitedBy ?? ''}
        )
      `;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async ensureEnterpriseForOrg(
    db: PgExecutor,
    clerkOrgId: string,
    name: string,
    slug: string,
    ownerUserId: string
  ): Promise<Workspace> {
    try {
      const rows = (await db`
        INSERT INTO public.workspaces (
          id, name, slug, type, plan, owner_user_id, seat_limit, subscription_status, clerk_org_id
        )
        VALUES (
          gen_random_uuid(), ${name}, ${slug}, 'enterprise', 'enterprise', ${ownerUserId}, 25, 'active', ${clerkOrgId}
        )
        ON CONFLICT (clerk_org_id) WHERE clerk_org_id IS NOT NULL AND deleted_at IS NULL
        DO UPDATE SET
          name = EXCLUDED.name,
          slug = EXCLUDED.slug,
          updated_at = now()
        RETURNING id::text AS id
      `) as unknown as Array<{ id: string }>;
      const wsId = rows[0]?.id;
      if (!wsId) throw notFound('Workspace could not be provisioned.');
      return await this.getWorkspaceById(db, wsId);
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async softDeleteByClerkOrgId(db: PgExecutor, clerkOrgId: string): Promise<void> {
    try {
      await db`
        UPDATE public.workspace_members wm
        SET status = 'suspended'
        FROM public.workspaces w
        WHERE wm.workspace_id = w.id AND w.clerk_org_id = ${clerkOrgId}
      `;
      await db`
        UPDATE public.workspaces
        SET deleted_at = now(), updated_at = now()
        WHERE clerk_org_id = ${clerkOrgId} AND deleted_at IS NULL
      `;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async syncClerkMembership(
    db: PgExecutor,
    clerkOrgId: string,
    userId: string,
    email: string,
    role: Role
  ): Promise<void> {
    try {
      await db`
        INSERT INTO public.workspace_members (workspace_id, user_id, email, role, status)
        SELECT w.id, ${userId}, NULLIF(${email}, ''), ${role}, 'active'
        FROM public.workspaces w
        WHERE w.clerk_org_id = ${clerkOrgId} AND w.deleted_at IS NULL
        ON CONFLICT (workspace_id, user_id) DO UPDATE SET
          email = COALESCE(NULLIF(EXCLUDED.email, ''), public.workspace_members.email),
          role = EXCLUDED.role,
          status = 'active'
      `;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async revokeClerkMembership(
    db: PgExecutor,
    clerkOrgId: string,
    userId: string
  ): Promise<void> {
    try {
      await db`
        UPDATE public.workspace_members wm
        SET status = 'suspended'
        FROM public.workspaces w
        WHERE wm.workspace_id = w.id AND w.clerk_org_id = ${clerkOrgId} AND wm.user_id = ${userId}
      `;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
}
