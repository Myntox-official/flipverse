import { ErrorCodes } from '../apperr/codes';
import { forbidden } from '../apperr/error';
import { Plans, Roles, type Role } from './user';
import { isWorkspaceFrozen, Permissions, WorkspaceTypes, type Permission, type Workspace } from './workspace';

export const MemberStatuses = {
  Active: 'active',
  Suspended: 'suspended'
} as const;

export type MemberStatus = (typeof MemberStatuses)[keyof typeof MemberStatuses];

export interface WorkspaceMember {
  id: string;
  workspaceId: string;
  userId: string;
  email: string;
  role: Role;
  status: MemberStatus;
  joinedAt: string;
  invitedBy?: string;
}

export const InviteStatuses = {
  Pending: 'pending',
  Accepted: 'accepted',
  Revoked: 'revoked',
  Expired: 'expired'
} as const;

export type InviteStatus = (typeof InviteStatuses)[keyof typeof InviteStatuses];

export interface Invitation {
  id: string;
  workspaceId: string;
  email: string;
  role: Role;
  tokenHash?: string;
  status: InviteStatus;
  invitedBy: string;
  expiresAt: string;
  acceptedAt?: string | null;
  acceptedByUserId?: string | null;
  createdAt: string;
}

export function authorizeWorkspacePermission(
  ws: Workspace,
  member: WorkspaceMember,
  perm: Permission
): void {
  if (member.status !== MemberStatuses.Active) {
    throw forbidden(ErrorCodes.MemberSuspended, 'Your workspace membership is suspended.');
  }

  if (
    perm === Permissions.MembersInvite ||
    perm === Permissions.MembersManage ||
    perm === Permissions.AdminTransfer ||
    perm === Permissions.AuditRead
  ) {
    if (ws.type !== WorkspaceTypes.Enterprise || ws.plan !== Plans.Enterprise) {
      throw forbidden(
        ErrorCodes.PlanUpgrade,
        'Team invitations and organization governance require an Enterprise plan.'
      );
    }
  }

  if (isWorkspaceFrozen(ws)) {
    if (
      perm === Permissions.ResourceWrite ||
      perm === Permissions.ResourceShare ||
      perm === Permissions.MembersInvite ||
      perm === Permissions.MembersManage
    ) {
      throw forbidden(
        ErrorCodes.OrgBillingFrozen,
        'Organization subscription is canceled or unpaid. Renew to restore edits and invitations.'
      );
    }
  }

  if (perm === Permissions.ResourceShare && ws.plan === Plans.Free) {
    throw forbidden(ErrorCodes.PlanUpgrade, 'External sharing requires Standard or Enterprise plan.');
  }

  if (member.role === Roles.Admin) {
    return;
  }
  if (member.role === Roles.Editor) {
    if (
      perm === Permissions.ResourceRead ||
      perm === Permissions.ResourceWrite ||
      perm === Permissions.ResourceShare
    ) {
      return;
    }
    throw forbidden(ErrorCodes.Forbidden, 'Only the organization admin can perform this action.');
  }
  if (member.role === Roles.Viewer) {
    if (perm === Permissions.ResourceRead) {
      return;
    }
    throw forbidden(ErrorCodes.Forbidden, 'Viewers have read-only access in this organization.');
  }
  throw forbidden(ErrorCodes.Forbidden, 'Invalid workspace role.');
}
