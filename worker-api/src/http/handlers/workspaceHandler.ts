import type { Context } from 'hono';
import { z } from 'zod';
import { ErrorCodes } from '../../apperr/codes';
import { badRequest, forbidden } from '../../apperr/error';
import { requireAuthIdentity } from '../../platform/clerk/verifier';
import { withWorkspaceTx } from '../../platform/postgres/tx';
import { invalidateUserAuthCache } from '../../service/authService';
import { WorkspaceService } from '../../service/workspaceService';
import type { AppEnv } from '../context';
import { invalidateApiKeyCache, revokeCreatorKeysInWorkspace } from '../middleware/apiKeyAuth';
import { decodeAndValidate } from '../httpx/decode';
import { parseOffsetPage } from '../httpx/pagination';
import { writeJson, writeNoContent } from '../httpx/respond';

const workspaceSvc = new WorkspaceService();

const provisionBillingSchema = z.object({
  plan: z.enum(['standard', 'enterprise']),
  organizationName: z.string().optional().default(''),
  seatLimit: z.number().int().optional().default(0),
  subscriptionStatus: z
    .enum(['free', 'active', 'trialing', 'past_due', 'canceled', 'unpaid'])
    .optional(),
  workspaceId: z.string().optional().default('')
});

const createInvitationSchema = z.object({
  email: z.string().email(),
  role: z.enum(['editor', 'viewer'])
});

const tokenBodySchema = z.object({
  token: z.string().min(8)
});

const updateMemberRoleSchema = z.object({
  role: z.enum(['editor', 'viewer'])
});

const transferAdminSchema = z.object({
  targetUserId: z.string().min(1),
  confirmSlug: z.string().optional().default('')
});

export async function handleListWorkspaces(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const summaries = await workspaceSvc.listForUser(c.get('getSql')(), identity);
  const workspaces = summaries.map((s) => ({
    id: s.workspace.id,
    name: s.workspace.name,
    slug: s.workspace.slug,
    type: s.workspace.type,
    plan: s.workspace.plan,
    ownerUserId: s.workspace.ownerUserId,
    seatLimit: s.workspace.seatLimit,
    activeSeats: s.activeSeats,
    pendingInvites: s.pendingInvites,
    subscriptionStatus: s.workspace.subscriptionStatus,
    role: s.role
  }));
  return writeJson(c, 200, { workspaces });
}

export async function handleProvisionBilling(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const cfg = c.get('config');
  const req = await decodeAndValidate(c.req.raw, provisionBillingSchema, cfg.maxBodyBytes);
  if (!cfg.adminUserIds.includes(identity.clerkUserId)) {
    throw forbidden(
      ErrorCodes.Forbidden,
      'Direct plan provisioning requires admin privileges or verified payment settlement.'
    );
  }
  const { workspace, created } = await workspaceSvc.provisionBilling(
    c.get('getSql')(),
    c.env.CACHE_KV,
    identity,
    { ...req, requestId: c.get('requestId') }
  );
  return writeJson(c, created ? 201 : 200, { workspace });
}

export async function handleCreateInvitation(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const req = await decodeAndValidate(
    c.req.raw,
    createInvitationSchema,
    c.get('config').maxBodyBytes
  );
  const workspaceId = c.req.param('workspaceId') ?? '';
  const { invitation, acceptUrl } = await workspaceSvc.createInvitation(
    c.get('getSql')(),
    workspaceId,
    identity,
    req.email,
    req.role,
    c.get('requestId')
  );
  return writeJson(c, 201, { invitation, acceptUrl });
}

export async function handleListInvitations(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const workspaceId = c.req.param('workspaceId') ?? '';
  const res = await workspaceSvc.listInvitations(
    c.get('getSql')(),
    workspaceId,
    identity.clerkUserId
  );
  return writeJson(c, 200, {
    invitations: res.invitations,
    seatLimit: res.workspace.seatLimit,
    activeSeats: res.activeSeats,
    pendingInvites: res.pendingInvites
  });
}

export async function handleResendInvitation(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const workspaceId = c.req.param('workspaceId') ?? '';
  const inviteId = c.req.param('inviteId') ?? '';
  const { invitation, acceptUrl } = await workspaceSvc.resendInvitation(
    c.get('getSql')(),
    workspaceId,
    inviteId,
    identity.clerkUserId,
    c.get('requestId')
  );
  return writeJson(c, 200, { invitation, acceptUrl });
}

export async function handleRevokeInvitation(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const workspaceId = c.req.param('workspaceId') ?? '';
  const inviteId = c.req.param('inviteId') ?? '';
  const invitation = await workspaceSvc.revokeInvitation(
    c.get('getSql')(),
    workspaceId,
    inviteId,
    identity.clerkUserId,
    c.get('requestId')
  );
  return writeJson(c, 200, { invitation });
}

export async function handlePreviewInvitation(c: Context<AppEnv>): Promise<Response> {
  const token = (c.req.query('token') ?? '').trim();
  if (!token) throw badRequest('token query parameter is required.');
  const preview = await workspaceSvc.previewInvitation(c.get('getSql')(), token);
  return writeJson(c, 200, preview);
}

export async function handleAcceptInvitation(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const req = await decodeAndValidate(c.req.raw, tokenBodySchema, c.get('config').maxBodyBytes);
  const { workspace, role } = await workspaceSvc.acceptInvitation(
    c.get('getSql')(),
    c.env.CACHE_KV,
    req.token,
    identity,
    c.get('requestId')
  );
  return writeJson(c, 200, { joined: true, workspace, role });
}

export async function handleDeclineInvitation(c: Context<AppEnv>): Promise<Response> {
  const req = await decodeAndValidate(c.req.raw, tokenBodySchema, c.get('config').maxBodyBytes);
  await workspaceSvc.declineInvitation(c.get('getSql')(), req.token);
  return writeJson(c, 200, { declined: true });
}

export async function handleListMembers(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const workspaceId = c.req.param('workspaceId') ?? '';
  const members = await workspaceSvc.listMembers(
    c.get('getSql')(),
    workspaceId,
    identity.clerkUserId
  );
  return writeJson(c, 200, { members });
}

export async function handleUpdateMemberRole(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const workspaceId = c.req.param('workspaceId') ?? '';
  const memberId = c.req.param('memberId') ?? '';
  const req = await decodeAndValidate(
    c.req.raw,
    updateMemberRoleSchema,
    c.get('config').maxBodyBytes
  );
  const member = await workspaceSvc.updateMemberRole(
    c.get('getSql')(),
    c.env.CACHE_KV,
    workspaceId,
    memberId,
    identity.clerkUserId,
    req.role,
    c.get('requestId')
  );
  return writeJson(c, 200, { member });
}

export async function handleRemoveMember(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const workspaceId = c.req.param('workspaceId') ?? '';
  const memberId = c.req.param('memberId') ?? '';
  await workspaceSvc.removeMember(
    c.get('getSql')(),
    c.env.CACHE_KV,
    workspaceId,
    memberId,
    identity.clerkUserId,
    c.get('requestId')
  );
  return writeNoContent(c);
}

export async function handleLeaveWorkspace(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const workspaceId = c.req.param('workspaceId') ?? '';
  await workspaceSvc.leaveWorkspace(
    c.get('getSql')(),
    c.env.CACHE_KV,
    workspaceId,
    identity.clerkUserId,
    c.get('requestId')
  );
  return writeJson(c, 200, { left: true });
}

export async function handleTransferAdmin(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const workspaceId = c.req.param('workspaceId') ?? '';
  const req = await decodeAndValidate(
    c.req.raw,
    transferAdminSchema,
    c.get('config').maxBodyBytes
  );
  const workspace = await workspaceSvc.transferAdmin(
    c.get('getSql')(),
    c.env.CACHE_KV,
    workspaceId,
    identity.clerkUserId,
    req.targetUserId,
    req.confirmSlug,
    c.get('requestId')
  );
  return writeJson(c, 200, { transferred: true, workspace });
}

export async function handleListAuditLogs(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const workspaceId = c.req.param('workspaceId') ?? '';
  const { limit, offset } = parseOffsetPage(new URL(c.req.url), 20, 100);
  const logs = await workspaceSvc.listAuditLogs(
    c.get('getSql')(),
    workspaceId,
    identity.clerkUserId,
    limit,
    offset
  );
  return writeJson(c, 200, { logs, total: logs.length, limit, offset });
}

const createOrgAliasSchema = z.object({
  name: z.string().min(1),
  slug: z.string().optional().default('')
});

const addOrgMemberAliasSchema = z.object({
  identifier: z.string().min(1),
  role: z.enum(['editor', 'viewer']).optional().default('editor')
});

const updateOrgMemberStatusSchema = z.object({
  status: z.enum(['active', 'suspended'])
});

export async function handleListOrgsAlias(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const summaries = await workspaceSvc.listForUser(c.get('getSql')(), identity);
  const organizations = summaries
    .filter((s) => s.workspace.type === 'enterprise')
    .map((s) => ({
      id: s.workspace.id,
      name: s.workspace.name,
      slug: s.workspace.slug,
      adminUserId: s.workspace.ownerUserId,
      billingStatus: s.workspace.subscriptionStatus,
      role: s.role,
      status: 'active',
      createdAt: s.workspace.createdAt,
      updatedAt: s.workspace.updatedAt
    }));
  return writeJson(c, 200, { organizations });
}

export async function handleCreateOrgAlias(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const cfg = c.get('config');
  const req = await decodeAndValidate(
    c.req.raw,
    createOrgAliasSchema,
    cfg.maxBodyBytes
  );
  const sql = c.get('getSql')();
  if (!cfg.adminUserIds.includes(identity.clerkUserId)) {
    const profileRows = await withWorkspaceTx(sql, { userId: identity.clerkUserId }, async (tx) => {
      return (await tx`
        SELECT COALESCE(plan_tier, 'free') AS plan_tier
        FROM public.profiles
        WHERE id = ${identity.clerkUserId}
        LIMIT 1
      `) as unknown as Array<{ plan_tier: string }>;
    });
    if ((profileRows[0]?.plan_tier ?? 'free') !== 'enterprise') {
      throw forbidden(
        ErrorCodes.PlanUpgrade,
        'Creating an organization requires an Enterprise plan.'
      );
    }
  }
  const { workspace } = await workspaceSvc.provisionBilling(
    sql,
    c.env.CACHE_KV,
    identity,
    {
      plan: 'enterprise',
      organizationName: req.name.trim(),
      seatLimit: 5,
      requestId: c.get('requestId')
    }
  );
  return writeJson(c, 201, {
    organization: {
      id: workspace.id,
      name: workspace.name,
      slug: workspace.slug,
      adminUserId: workspace.ownerUserId,
      billingStatus: workspace.subscriptionStatus,
      role: 'admin',
      status: 'active',
      createdAt: workspace.createdAt,
      updatedAt: workspace.updatedAt
    }
  });
}

export async function handleListOrgMembersAlias(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const orgId = c.req.param('id') ?? '';
  const members = await workspaceSvc.listMembers(
    c.get('getSql')(),
    orgId,
    identity.clerkUserId
  );
  return writeJson(c, 200, { members });
}

export async function handleAddOrgMemberAlias(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const orgId = c.req.param('id') ?? '';
  const req = await decodeAndValidate(
    c.req.raw,
    addOrgMemberAliasSchema,
    c.get('config').maxBodyBytes
  );
  const { invitation } = await workspaceSvc.createInvitation(
    c.get('getSql')(),
    orgId,
    identity,
    req.identifier,
    req.role ?? 'editor',
    c.get('requestId')
  );
  return writeJson(c, 201, {
    member: {
      id: invitation.id,
      orgId,
      userId: invitation.email,
      email: invitation.email,
      role: invitation.role,
      status: 'pending'
    }
  });
}

export async function handleUpdateOrgMemberRoleAlias(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const orgId = c.req.param('id') ?? '';
  const memberId = c.req.param('uid') ?? '';
  const req = await decodeAndValidate(
    c.req.raw,
    updateMemberRoleSchema,
    c.get('config').maxBodyBytes
  );
  const member = await workspaceSvc.updateMemberRole(
    c.get('getSql')(),
    c.env.CACHE_KV,
    orgId,
    memberId,
    identity.clerkUserId,
    req.role,
    c.get('requestId')
  );
  return writeJson(c, 200, { member });
}

export async function handleUpdateOrgMemberStatusAlias(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const orgId = c.req.param('id') ?? '';
  const memberId = c.req.param('uid') ?? '';
  const req = await decodeAndValidate(
    c.req.raw,
    updateOrgMemberStatusSchema,
    c.get('config').maxBodyBytes
  );
  const { updated, revokedKeyHashes } = await withWorkspaceTx(
    c.get('getSql')(),
    { userId: identity.clerkUserId, workspaceId: orgId },
    async (tx) => {
      const { workspace } = await workspaceSvc.authorize(
        tx,
        orgId,
        identity.clerkUserId,
        'members:manage',
        true
      );
      if (memberId === workspace.ownerUserId) {
        throw badRequest('Cannot suspend the organization owner.');
      }
      const rows = (await tx`
        UPDATE public.workspace_members
        SET status = ${req.status}
        WHERE workspace_id = ${orgId}::uuid
          AND (id::text = ${memberId} OR user_id = ${memberId})
          AND user_id <> ${workspace.ownerUserId}
        RETURNING id::text AS id, user_id, role, status
      `) as unknown as Array<{ id: string; user_id: string; role: string; status: string }>;
      const row = rows[0];
      if (!row) throw badRequest('Organization member not found.');
      const hashes =
        req.status === 'suspended'
          ? await revokeCreatorKeysInWorkspace(tx, orgId, row.user_id, identity.clerkUserId)
          : [];
      return { updated: row, revokedKeyHashes: hashes };
    }
  );
  await Promise.all([
    invalidateUserAuthCache(c.env.CACHE_KV, updated.user_id, [orgId]),
    ...revokedKeyHashes.map((h) => invalidateApiKeyCache(h))
  ]);
  return writeJson(c, 200, { member: updated });
}

export async function handleRemoveOrgMemberAlias(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const orgId = c.req.param('id') ?? '';
  const memberId = c.req.param('uid') ?? '';
  await workspaceSvc.removeMember(
    c.get('getSql')(),
    c.env.CACHE_KV,
    orgId,
    memberId,
    identity.clerkUserId,
    c.get('requestId')
  );
  return writeNoContent(c);
}
