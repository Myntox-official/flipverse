import type { Sql } from 'postgres';
import { ErrorCodes } from '../apperr/codes';
import { badRequest, conflict, forbidden, internalError, validationError } from '../apperr/error';
import { authorizeWorkspacePermission, InviteStatuses, MemberStatuses, type Invitation, type WorkspaceMember } from '../domain/membership';
import { Plans, Roles, type AuthIdentity, type Plan, type Role } from '../domain/user';
import { isWorkspaceFrozen, SubscriptionStatuses, WorkspaceTypes, type Permission, type SubscriptionStatus, type Workspace } from '../domain/workspace';
import { withWorkspaceTx, type PgExecutor } from '../platform/postgres/tx';
import { AuditRepo, type AuditEntry } from '../repository/auditRepo';
import { WorkspaceRepo, type WorkspaceSummary } from '../repository/workspaceRepo';
import { generateTokenPair, maskEmail, newUUIDv4, sha256Hex } from '../util/crypto';
import { slugify } from '../util/slug';
import { invalidateApiKeyCache, revokeCreatorKeysInWorkspace } from '../http/middleware/apiKeyAuth';
import { invalidateUserAuthCache } from './authService';

const EMAIL_SIMPLE_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export class WorkspaceService {
  private readonly workspaces = new WorkspaceRepo();
  private readonly audits = new AuditRepo();

  async authorize(
    db: PgExecutor,
    workspaceId: string,
    userId: string,
    perm: Permission,
    forUpdate: boolean
  ): Promise<{ workspace: Workspace; member: WorkspaceMember }> {
    const { workspace, member } = await this.workspaces.getWorkspaceAndMember(
      db,
      workspaceId,
      userId,
      forUpdate
    );
    authorizeWorkspacePermission(workspace, member, perm);
    return { workspace, member };
  }

  async listForUser(
    sql: Sql<Record<string, unknown>>,
    identity: AuthIdentity
  ): Promise<WorkspaceSummary[]> {
    return withWorkspaceTx(sql, { userId: identity.clerkUserId }, async (tx) => {
      await this.workspaces.ensurePersonal(tx, identity.clerkUserId, identity.email, identity.name);
      return this.workspaces.listForUser(tx, identity.clerkUserId);
    });
  }

  async provisionBilling(
    sql: Sql<Record<string, unknown>>,
    kv: KVNamespace | undefined,
    identity: AuthIdentity,
    input: {
      plan: Plan;
      organizationName?: string;
      seatLimit?: number;
      subscriptionStatus?: SubscriptionStatus;
      workspaceId?: string;
      requestId?: string;
    }
  ): Promise<{ workspace: Workspace; created: boolean }> {
    const subStatus = input.subscriptionStatus || SubscriptionStatuses.Active;
    let created = false;

    const workspace = await withWorkspaceTx(
      sql,
      { userId: identity.clerkUserId, workspaceId: input.workspaceId || undefined },
      async (tx) => {
        if (input.plan === Plans.Standard) {
          const { workspace: personal } = await this.workspaces.ensurePersonal(
            tx,
            identity.clerkUserId,
            identity.email,
            identity.name
          );
          const updated: Workspace = {
            ...personal,
            plan: Plans.Standard,
            seatLimit: 1,
            subscriptionStatus: subStatus,
            updatedAt: new Date().toISOString()
          };
          await this.workspaces.saveWorkspace(tx, updated);
          await this.audits.append(tx, {
            workspaceId: updated.id,
            actorUserId: identity.clerkUserId,
            action: 'plan.upgraded',
            targetType: 'workspace',
            targetId: updated.id,
            metadata: { plan: 'standard' },
            requestId: input.requestId
          });
          return updated;
        }

        if (input.plan === Plans.Enterprise) {
          if (input.workspaceId) {
            const { workspace: existing } = await this.authorize(
              tx,
              input.workspaceId,
              identity.clerkUserId,
              'billing:manage',
              true
            );
            let nextSeats = existing.seatLimit;
            if (input.seatLimit && input.seatLimit > 0) {
              const usage = await this.workspaces.seatUsage(tx, existing.id);
              if (input.seatLimit < usage.active + usage.pending) {
                throw conflict(
                  ErrorCodes.SeatLimitBelowUse,
                  'Cannot reduce seat_limit below active members plus pending invitations.'
                ).withMeta('activeSeats', usage.active)
                  .withMeta('pendingSeats', usage.pending);
              }
              nextSeats = input.seatLimit;
            }
            const updated: Workspace = {
              ...existing,
              seatLimit: nextSeats,
              subscriptionStatus: subStatus,
              updatedAt: new Date().toISOString()
            };
            await this.workspaces.saveWorkspace(tx, updated);
            await this.audits.append(tx, {
              workspaceId: updated.id,
              actorUserId: identity.clerkUserId,
              action: 'plan.updated',
              targetType: 'workspace',
              targetId: updated.id,
              metadata: { seatLimit: nextSeats, status: subStatus },
              requestId: input.requestId
            });
            return updated;
          }

          const name = (input.organizationName ?? '').trim() || 'Enterprise Organization';
          const seats = input.seatLimit && input.seatLimit >= 2 ? input.seatLimit : 5;
          const now = new Date().toISOString();
          const ws: Workspace = {
            id: newUUIDv4(),
            name,
            slug: slugify(name, 'org'),
            type: WorkspaceTypes.Enterprise,
            plan: Plans.Enterprise,
            ownerUserId: identity.clerkUserId,
            seatLimit: seats,
            subscriptionStatus: subStatus,
            createdAt: now,
            updatedAt: now
          };
          const adminMember: WorkspaceMember = {
            id: newUUIDv4(),
            workspaceId: ws.id,
            userId: identity.clerkUserId,
            email: identity.email.trim().toLowerCase(),
            role: Roles.Admin,
            status: MemberStatuses.Active,
            joinedAt: now
          };
          await this.workspaces.saveWorkspace(tx, ws, adminMember);
          created = true;
          await this.audits.append(tx, {
            workspaceId: ws.id,
            actorUserId: identity.clerkUserId,
            action: 'org.created',
            targetType: 'workspace',
            targetId: ws.id,
            metadata: { seatLimit: seats },
            requestId: input.requestId
          });
          return ws;
        }

        throw validationError('Plan must be standard or enterprise.', [
          { field: 'plan', message: 'must be standard or enterprise' }
        ]);
      }
    );

    await invalidateUserAuthCache(kv, identity.clerkUserId, [workspace.id]);
    return { workspace, created };
  }

  async createInvitation(
    sql: Sql<Record<string, unknown>>,
    workspaceId: string,
    actor: AuthIdentity,
    email: string,
    role: Role,
    requestId?: string
  ): Promise<{ invitation: Invitation; acceptUrl: string }> {
    const normEmail = email.trim().toLowerCase();
    if (!EMAIL_SIMPLE_RE.test(normEmail)) {
      throw validationError('Valid email address is required.', [
        { field: 'email', message: 'invalid email address' }
      ]);
    }
    if (role !== Roles.Editor && role !== Roles.Viewer) {
      throw validationError('Invitation role must be editor or viewer.', [
        { field: 'role', message: 'must be editor or viewer' }
      ]);
    }

    const { raw, hash } = await generateTokenPair();
    const invitation = await withWorkspaceTx(
      sql,
      { userId: actor.clerkUserId, workspaceId },
      async (tx) => {
        const { workspace } = await this.authorize(
          tx,
          workspaceId,
          actor.clerkUserId,
          'members:invite',
          true
        );
        const usage = await this.workspaces.seatUsage(tx, workspaceId);
        if (usage.active + usage.pending >= workspace.seatLimit) {
          throw forbidden(
            ErrorCodes.QuotaExceeded,
            'Organization seat limit reached. Upgrade seats or revoke pending invitations.'
          ).withMeta('seatLimit', workspace.seatLimit)
            .withMeta('activeSeats', usage.active)
            .withMeta('pendingInvites', usage.pending);
        }
        const now = Date.now();
        const created = await this.workspaces.createInvitation(tx, {
          id: newUUIDv4(),
          workspaceId,
          email: normEmail,
          role,
          tokenHash: hash,
          status: InviteStatuses.Pending,
          invitedBy: actor.clerkUserId,
          expiresAt: new Date(now + 7 * 24 * 60 * 60 * 1000).toISOString(),
          createdAt: new Date(now).toISOString()
        });
        await this.audits.append(tx, {
          workspaceId,
          actorUserId: actor.clerkUserId,
          action: 'member.invited',
          targetType: 'invitation',
          targetId: created.id,
          metadata: { role },
          requestId
        });
        return created;
      }
    );

    return { invitation, acceptUrl: `/invite/accept?token=${raw}` };
  }

  async listInvitations(
    sql: Sql<Record<string, unknown>>,
    workspaceId: string,
    actorId: string
  ): Promise<{ workspace: Workspace; invitations: Invitation[]; activeSeats: number; pendingInvites: number }> {
    return withWorkspaceTx(sql, { userId: actorId, workspaceId }, async (tx) => {
      const { workspace } = await this.authorize(tx, workspaceId, actorId, 'members:invite', false);
      const [invitations, usage] = await Promise.all([
        this.workspaces.listInvitations(tx, workspaceId),
        this.workspaces.seatUsage(tx, workspaceId)
      ]);
      return {
        workspace,
        invitations,
        activeSeats: usage.active,
        pendingInvites: usage.pending
      };
    });
  }

  async resendInvitation(
    sql: Sql<Record<string, unknown>>,
    workspaceId: string,
    inviteId: string,
    actorId: string,
    requestId?: string
  ): Promise<{ invitation: Invitation; acceptUrl: string }> {
    const { raw, hash } = await generateTokenPair();
    const invitation = await withWorkspaceTx(sql, { userId: actorId, workspaceId }, async (tx) => {
      await this.authorize(tx, workspaceId, actorId, 'members:invite', false);
      const nextExp = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
      const updated = await this.workspaces.rotateInvitationToken(
        tx,
        workspaceId,
        inviteId,
        hash,
        nextExp
      );
      await this.audits.append(tx, {
        workspaceId,
        actorUserId: actorId,
        action: 'invite.resent',
        targetType: 'invitation',
        targetId: inviteId,
        requestId
      });
      return updated;
    });
    return { invitation, acceptUrl: `/invite/accept?token=${raw}` };
  }

  async revokeInvitation(
    sql: Sql<Record<string, unknown>>,
    workspaceId: string,
    inviteId: string,
    actorId: string,
    requestId?: string
  ): Promise<Invitation> {
    return withWorkspaceTx(sql, { userId: actorId, workspaceId }, async (tx) => {
      await this.authorize(tx, workspaceId, actorId, 'members:invite', false);
      const inv = await this.workspaces.getInvitationById(tx, workspaceId, inviteId);
      await this.workspaces.updateInvitationStatus(tx, inviteId, InviteStatuses.Revoked, null);
      await this.audits.append(tx, {
        workspaceId,
        actorUserId: actorId,
        action: 'invite.revoked',
        targetType: 'invitation',
        targetId: inviteId,
        requestId
      });
      return { ...inv, status: InviteStatuses.Revoked };
    });
  }

  async previewInvitation(
    sql: Sql<Record<string, unknown>>,
    rawToken: string
  ): Promise<Record<string, unknown>> {
    const hash = await sha256Hex(rawToken.trim());
    const { invitation, organizationName } = await this.workspaces.getInvitationByTokenHash(sql, hash);
    return {
      organizationName,
      role: invitation.role,
      maskedEmail: maskEmail(invitation.email),
      status: invitation.status,
      expiresAt: invitation.expiresAt
    };
  }

  async acceptInvitation(
    sql: Sql<Record<string, unknown>>,
    kv: KVNamespace | undefined,
    rawToken: string,
    actor: AuthIdentity,
    requestId?: string
  ): Promise<{ workspace: Workspace; role: Role }> {
    const hash = await sha256Hex(rawToken.trim());
    const result = await withWorkspaceTx(sql, { userId: actor.clerkUserId }, async (tx) => {
      const { invitation } = await this.workspaces.getInvitationByTokenHash(tx, hash);
      if (invitation.status !== InviteStatuses.Pending) {
        throw conflict(ErrorCodes.Conflict, `Invitation is ${invitation.status}.`);
      }
      if (
        !actor.emailVerified ||
        !actor.email ||
        actor.email.trim().toLowerCase() !== invitation.email.toLowerCase()
      ) {
        throw conflict(
          ErrorCodes.EmailMismatch,
          'Signed in email does not match the invited email address.'
        ).withMeta('signedInAs', maskEmail(actor.email))
          .withMeta('invitedEmail', maskEmail(invitation.email));
      }

      const workspace = await this.workspaces.getWorkspaceById(tx, invitation.workspaceId);
      if (isWorkspaceFrozen(workspace)) {
        throw forbidden(ErrorCodes.OrgBillingFrozen, 'Organization subscription is inactive.');
      }

      const usage = await this.workspaces.seatUsage(tx, workspace.id);
      if (usage.active >= workspace.seatLimit) {
        throw forbidden(ErrorCodes.QuotaExceeded, 'Organization seat limit reached.');
      }

      await this.workspaces.addMember(tx, {
        id: newUUIDv4(),
        workspaceId: workspace.id,
        userId: actor.clerkUserId,
        email: actor.email.trim().toLowerCase(),
        role: invitation.role,
        status: MemberStatuses.Active,
        joinedAt: new Date().toISOString(),
        invitedBy: invitation.invitedBy
      });
      await this.workspaces.updateInvitationStatus(
        tx,
        invitation.id,
        InviteStatuses.Accepted,
        actor.clerkUserId
      );
      await this.audits.append(tx, {
        workspaceId: workspace.id,
        actorUserId: actor.clerkUserId,
        action: 'member.joined',
        targetType: 'member',
        targetId: actor.clerkUserId,
        metadata: { role: invitation.role },
        requestId
      });
      return { workspace, role: invitation.role };
    });

    await invalidateUserAuthCache(kv, actor.clerkUserId, [result.workspace.id]);
    return result;
  }

  async declineInvitation(
    sql: Sql<Record<string, unknown>>,
    rawToken: string
  ): Promise<void> {
    const hash = await sha256Hex(rawToken.trim());
    const { invitation } = await this.workspaces.getInvitationByTokenHash(sql, hash);
    if (invitation.status === InviteStatuses.Pending) {
      await this.workspaces.updateInvitationStatus(sql, invitation.id, InviteStatuses.Revoked, null);
    }
  }

  async listMembers(
    sql: Sql<Record<string, unknown>>,
    workspaceId: string,
    actorId: string
  ): Promise<WorkspaceMember[]> {
    return withWorkspaceTx(sql, { userId: actorId, workspaceId }, async (tx) => {
      await this.authorize(tx, workspaceId, actorId, 'resource:read', false);
      return this.workspaces.listMembers(tx, workspaceId);
    });
  }

  async updateMemberRole(
    sql: Sql<Record<string, unknown>>,
    kv: KVNamespace | undefined,
    workspaceId: string,
    memberId: string,
    actorId: string,
    role: Role,
    requestId?: string
  ): Promise<WorkspaceMember> {
    if (role !== Roles.Editor && role !== Roles.Viewer) {
      throw validationError('role must be editor or viewer', [
        { field: 'role', message: 'must be editor or viewer' }
      ]);
    }
    const updated = await withWorkspaceTx(sql, { userId: actorId, workspaceId }, async (tx) => {
      await this.authorize(tx, workspaceId, actorId, 'members:manage', false);
      const member = await this.workspaces.updateMemberRole(tx, workspaceId, memberId, role);
      await this.audits.append(tx, {
        workspaceId,
        actorUserId: actorId,
        action: 'member.role_changed',
        targetType: 'member',
        targetId: member.userId,
        metadata: { role },
        requestId
      });
      return member;
    });
    await invalidateUserAuthCache(kv, updated.userId, [workspaceId]);
    return updated;
  }

  async removeMember(
    sql: Sql<Record<string, unknown>>,
    kv: KVNamespace | undefined,
    workspaceId: string,
    memberId: string,
    actorId: string,
    requestId?: string
  ): Promise<void> {
    const { removedUserId, revokedKeyHashes } = await withWorkspaceTx(
      sql,
      { userId: actorId, workspaceId },
      async (tx) => {
        await this.authorize(tx, workspaceId, actorId, 'members:manage', false);
        const uid = await this.workspaces.removeMember(tx, workspaceId, memberId);
        const hashes = await revokeCreatorKeysInWorkspace(tx, workspaceId, uid, actorId);
        await this.audits.append(tx, {
          workspaceId,
          actorUserId: actorId,
          action: 'member.removed',
          targetType: 'member',
          targetId: uid,
          metadata: { revokedApiKeys: hashes.length },
          requestId
        });
        return { removedUserId: uid, revokedKeyHashes: hashes };
      }
    );
    await Promise.all([
      invalidateUserAuthCache(kv, removedUserId, [workspaceId]),
      ...revokedKeyHashes.map((h) => invalidateApiKeyCache(h))
    ]);
  }

  async leaveWorkspace(
    sql: Sql<Record<string, unknown>>,
    kv: KVNamespace | undefined,
    workspaceId: string,
    actorId: string,
    requestId?: string
  ): Promise<void> {
    await withWorkspaceTx(sql, { userId: actorId, workspaceId }, async (tx) => {
      await this.authorize(tx, workspaceId, actorId, 'resource:read', false);
      await this.workspaces.removeMember(tx, workspaceId, actorId);
      await this.audits.append(tx, {
        workspaceId,
        actorUserId: actorId,
        action: 'member.left',
        targetType: 'member',
        targetId: actorId,
        requestId
      });
    });
    await invalidateUserAuthCache(kv, actorId, [workspaceId]);
  }

  async transferAdmin(
    sql: Sql<Record<string, unknown>>,
    kv: KVNamespace | undefined,
    workspaceId: string,
    actorId: string,
    targetUserId: string,
    confirmSlug = '',
    requestId?: string
  ): Promise<Workspace> {
    const updated = await withWorkspaceTx(sql, { userId: actorId, workspaceId }, async (tx) => {
      const { workspace } = await this.authorize(tx, workspaceId, actorId, 'admin:transfer', true);
      if (confirmSlug && confirmSlug !== workspace.slug) {
        throw badRequest('Confirmation slug does not match organization slug.');
      }
      if (targetUserId === actorId) {
        throw badRequest('Target user is already the organization admin.');
      }
      const ws = await this.workspaces.transferAdmin(tx, workspaceId, actorId, targetUserId);
      await this.audits.append(tx, {
        workspaceId,
        actorUserId: actorId,
        action: 'admin.transferred',
        targetType: 'workspace',
        targetId: workspaceId,
        metadata: { newAdminUserId: targetUserId },
        requestId
      });
      return ws;
    });
    await Promise.all([
      invalidateUserAuthCache(kv, actorId, [workspaceId]),
      invalidateUserAuthCache(kv, targetUserId, [workspaceId])
    ]);
    return updated;
  }

  async listAuditLogs(
    sql: Sql<Record<string, unknown>>,
    workspaceId: string,
    actorId: string,
    limit: number,
    offset: number
  ): Promise<AuditEntry[]> {
    return withWorkspaceTx(sql, { userId: actorId, workspaceId }, async (tx) => {
      await this.authorize(tx, workspaceId, actorId, 'audit:read', false);
      return this.audits.listByWorkspace(tx, workspaceId, limit, offset);
    });
  }

  static safeUnexpectedError(err: unknown) {
    return internalError('Workspace operation failed.', err);
  }
}
