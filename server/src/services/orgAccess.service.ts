import crypto from 'node:crypto';
import { PLAN_QUOTAS, evaluateAccess } from '../config/rbac.js';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../errors/AppError.js';
import { orgRepository } from '../repositories/orgRepository.js';
import { userRepository } from '../repositories/userRepository.js';
import type {
  AccountStatus,
  AppRole,
  AuthenticatedUser,
  Organization,
  OrganizationMember
} from '../types/index.js';

export interface EnrichedOrganizationMember extends OrganizationMember {
  email: string;
  name: string;
}

async function resolveTargetUser(identifier: string): Promise<{ id: string; email: string; name: string } | null> {
  const trimmed = identifier.trim();
  if (!trimmed) return null;
  if (trimmed.includes('@')) {
    const email = trimmed.toLowerCase();
    const local = userRepository.findByEmail(email);
    if (local) return { id: local.id, email: local.email, name: local.name };
    const remote = await userRepository.findProfileInRemoteDbByEmail(email);
    if (remote?.id) {
      return {
        id: remote.id,
        email: remote.email || email,
        name: remote.full_name || 'Flipverse Member'
      };
    }
    return null;
  }

  const local = userRepository.findById(trimmed);
  if (local) return { id: local.id, email: local.email, name: local.name };
  const remote = await userRepository.findProfileInRemoteDbById(trimmed);
  if (remote?.id) {
    return {
      id: remote.id,
      email: remote.email || '',
      name: remote.full_name || 'Flipverse Member'
    };
  }
  return null;
}

export const orgAccessService = {
  async requireOrgAdmin(orgId: string, actor: AuthenticatedUser): Promise<{ org: Organization; membership: OrganizationMember }> {
    const org = await orgRepository.findOrganization(orgId);
    if (!org) {
      throw new NotFoundError('Organization not found', 'ORG_NOT_FOUND');
    }
    const membership = await orgRepository.getMember(orgId, actor.id);
    if (!membership || membership.status !== 'active' || membership.role !== 'admin' || org.adminUserId !== actor.id) {
      throw new ForbiddenError('Only the organization admin can manage this organization.', 'ORG_ADMIN_REQUIRED');
    }
    if (org.billingStatus === 'frozen') {
      throw new ForbiddenError(
        'Organization subscription is frozen. Upgrade to Enterprise to restore organization management.',
        'ORG_BILLING_FROZEN'
      );
    }
    return { org, membership };
  },

  async createOrganization(params: {
    actor: AuthenticatedUser;
    name: string;
    slug?: string;
  }): Promise<{ organization: Organization; membership: OrganizationMember }> {
    const decision = evaluateAccess(params.actor, 'org:create');
    if (!decision.allowed) {
      throw new ForbiddenError(decision.reason || 'Enterprise admin required to create an organization.', decision.code || 'ENTERPRISE_ADMIN_REQUIRED');
    }

    const result = await orgRepository.createOrganizationAtomic({
      adminUserId: params.actor.id,
      adminEmail: params.actor.email,
      adminName: params.actor.name,
      name: params.name.trim(),
      slug: params.slug
    });

    if (!result.ok) {
      if (result.code === 'VALIDATION_ERROR') throw new ValidationError(result.reason);
      throw new ForbiddenError(result.reason, result.code);
    }

    const { organization, membership } = result;
    userRepository.appendAuditLog({
      orgId: organization.id,
      actorId: params.actor.id,
      actorRole: params.actor.role,
      action: 'org.created',
      targetType: 'organization',
      targetId: organization.id,
      metadata: { name: organization.name, slug: organization.slug }
    });

    return { organization, membership };
  },

  async listUserOrganizations(userId: string) {
    return orgRepository.getUserOrganizations(userId);
  },

  async getOrganizationDetail(orgId: string, actorUserId: string) {
    const org = await orgRepository.findOrganization(orgId);
    if (!org) throw new NotFoundError('Organization not found', 'ORG_NOT_FOUND');
    const membership = await orgRepository.getMember(orgId, actorUserId);
    if (!membership || membership.status !== 'active') {
      throw new ForbiddenError('Active organization membership required.', 'ORG_MEMBERSHIP_REQUIRED');
    }
    return { organization: org, membership };
  },

  async listMembers(orgId: string, actorUserId: string): Promise<EnrichedOrganizationMember[]> {
    const { organization } = await this.getOrganizationDetail(orgId, actorUserId);
    const members = await orgRepository.listMembers(organization.id);
    const enriched: EnrichedOrganizationMember[] = [];
    for (const m of members) {
      const user = userRepository.findById(m.userId);
      const remote = !user ? await userRepository.findProfileInRemoteDbById(m.userId) : undefined;
      enriched.push({
        ...m,
        email: m.email || user?.email || remote?.email || '',
        name: m.name || user?.name || remote?.full_name || 'Flipverse Member'
      });
    }
    return enriched;
  },

  async addMember(params: {
    orgId: string;
    actor: AuthenticatedUser;
    identifier: string;
    role: string;
  }): Promise<OrganizationMember> {
    const { org } = await this.requireOrgAdmin(params.orgId, params.actor);

    if (params.role === 'admin') {
      throw new ConflictError('An organization can only have one admin.', 'SINGLE_ADMIN_VIOLATION');
    }
    if (params.role !== 'viewer' && params.role !== 'editor') {
      throw new ValidationError('Organization member role must be viewer or editor.');
    }

    const target = await resolveTargetUser(params.identifier);
    if (!target) {
      throw new NotFoundError('Target user must sign up first before being added to an organization.', 'USER_NOT_FOUND');
    }

    const currentMembers = await orgRepository.listMembers(org.id);
    if (currentMembers.length >= org.seatLimit && !currentMembers.some((m) => m.userId === target.id)) {
      throw new ForbiddenError('Organization seat limit reached.', 'ORG_SEAT_LIMIT_REACHED');
    }

    const existing = currentMembers.find((m) => m.userId === target.id);
    if (existing?.role === 'admin') {
      throw new ConflictError('Cannot overwrite the organization admin role.', 'SINGLE_ADMIN_VIOLATION');
    }

    const now = new Date().toISOString();
    const member: OrganizationMember = {
      id: existing?.id || crypto.randomUUID(),
      orgId: org.id,
      userId: target.id,
      role: params.role as AppRole,
      status: 'active',
      email: target.email,
      name: target.name,
      createdAt: existing?.createdAt || now,
      updatedAt: now
    };
    await orgRepository.upsertMember(member);

    userRepository.appendAuditLog({
      orgId: org.id,
      actorId: params.actor.id,
      actorRole: 'admin',
      action: 'org.member_added',
      targetType: 'user',
      targetId: target.id,
      metadata: { role: member.role, email: target.email }
    });

    return member;
  },

  async updateMemberRole(params: {
    orgId: string;
    actor: AuthenticatedUser;
    targetUserId: string;
    role: string;
  }): Promise<OrganizationMember> {
    const { org } = await this.requireOrgAdmin(params.orgId, params.actor);

    if (params.role === 'admin') {
      throw new ConflictError('An organization can only have one admin.', 'SINGLE_ADMIN_VIOLATION');
    }
    if (params.role !== 'viewer' && params.role !== 'editor') {
      throw new ValidationError('Member role must be viewer or editor.');
    }

    const target = await orgRepository.getMember(org.id, params.targetUserId);
    if (!target) {
      throw new NotFoundError('Organization member not found', 'MEMBER_NOT_FOUND');
    }
    if (target.role === 'admin' || target.userId === org.adminUserId) {
      throw new ConflictError('Cannot demote the organization single admin.', 'SINGLE_ADMIN_VIOLATION');
    }

    const updated: OrganizationMember = {
      ...target,
      role: params.role as AppRole,
      updatedAt: new Date().toISOString()
    };
    await orgRepository.upsertMember(updated);

    userRepository.appendAuditLog({
      orgId: org.id,
      actorId: params.actor.id,
      actorRole: 'admin',
      action: 'org.member_role_updated',
      targetType: 'user',
      targetId: target.userId,
      metadata: { previousRole: target.role, newRole: updated.role }
    });

    return updated;
  },

  async updateMemberStatus(params: {
    orgId: string;
    actor: AuthenticatedUser;
    targetUserId: string;
    status: AccountStatus;
  }): Promise<OrganizationMember> {
    const { org } = await this.requireOrgAdmin(params.orgId, params.actor);

    const target = await orgRepository.getMember(org.id, params.targetUserId);
    if (!target) {
      throw new NotFoundError('Organization member not found', 'MEMBER_NOT_FOUND');
    }
    if (target.role === 'admin' || target.userId === org.adminUserId) {
      throw new ConflictError('Cannot suspend the organization single admin.', 'SINGLE_ADMIN_VIOLATION');
    }

    const updated: OrganizationMember = {
      ...target,
      status: params.status,
      updatedAt: new Date().toISOString()
    };
    await orgRepository.upsertMember(updated);

    userRepository.appendAuditLog({
      orgId: org.id,
      actorId: params.actor.id,
      actorRole: 'admin',
      action: params.status === 'suspended' ? 'org.member_suspended' : 'org.member_reactivated',
      targetType: 'user',
      targetId: target.userId,
      metadata: { status: params.status }
    });

    return updated;
  },

  async removeMember(params: { orgId: string; actor: AuthenticatedUser; targetUserId: string }): Promise<void> {
    const { org } = await this.requireOrgAdmin(params.orgId, params.actor);
    const target = await orgRepository.getMember(org.id, params.targetUserId);
    if (!target) {
      throw new NotFoundError('Organization member not found', 'MEMBER_NOT_FOUND');
    }
    if (target.role === 'admin' || target.userId === org.adminUserId) {
      throw new ConflictError('Cannot remove the organization single admin.', 'SINGLE_ADMIN_VIOLATION');
    }
    await orgRepository.removeMember(org.id, params.targetUserId);

    userRepository.appendAuditLog({
      orgId: org.id,
      actorId: params.actor.id,
      actorRole: 'admin',
      action: 'org.member_removed',
      targetType: 'user',
      targetId: target.userId
    });
  },

  async listAuditLogs(orgId: string, actor: AuthenticatedUser, limit: number, offset: number) {
    await this.requireOrgAdmin(orgId, actor);
    return userRepository.listOrgAuditLogs(orgId, limit, offset);
  }
};
