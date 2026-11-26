import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { getServerEnv } from '../config/env.js';
import { DATA_DIR, isSupabaseConfigured, pgDelete, pgRpc, pgSelect, pgUpsert } from '../db/client.js';
import { PLAN_QUOTAS } from '../config/rbac.js';
import { logger } from '../lib/logger.js';
import type { AccountStatus, AppRole, OrgBillingStatus, Organization, OrganizationMember, PlanTier } from '../types/index.js';

const ORGS_STORE_FILE = path.join(DATA_DIR, 'orgs-store.json');

interface PgOrgRow {
  id: string;
  name: string;
  slug: string;
  admin_user_id: string;
  plan_tier: PlanTier;
  seat_limit: number;
  storage_limit_bytes: number;
  billing_status?: OrgBillingStatus;
  branding_json?: Organization['branding'];
  created_at: string;
  updated_at: string;
}

interface PgMemberRow {
  id: string;
  org_id: string;
  user_id: string;
  role: AppRole;
  status: AccountStatus;
  created_at: string;
  updated_at?: string;
  organizations?: PgOrgRow | null;
}

const orgs = new Map<string, Organization>();
const membersByOrg = new Map<string, OrganizationMember[]>();

function loadLocalOrgs(): void {
  try {
    if (!fs.existsSync(ORGS_STORE_FILE)) return;
    const raw = JSON.parse(fs.readFileSync(ORGS_STORE_FILE, 'utf8')) as {
      organizations?: Organization[];
      memberships?: Record<string, OrganizationMember[]>;
    };
    if (Array.isArray(raw.organizations)) {
      for (const o of raw.organizations) orgs.set(o.id, o);
    }
    if (raw.memberships && typeof raw.memberships === 'object') {
      for (const [orgId, list] of Object.entries(raw.memberships)) {
        if (Array.isArray(list)) {
          membersByOrg.set(
            orgId,
            list.map((m) => ({
              ...m,
              status: m.status || 'active'
            }))
          );
        }
      }
    }
  } catch (err: unknown) {
    logger.warn('orgRepository', 'Failed loading orgs-store.json', {
      error: err instanceof Error ? err.message : String(err)
    });
  }
}

function saveLocalOrgs(): void {
  if (getServerEnv().nodeEnv === 'test') return;
  try {
    fs.mkdirSync(path.dirname(ORGS_STORE_FILE), { recursive: true });
    fs.writeFileSync(
      ORGS_STORE_FILE,
      JSON.stringify(
        {
          organizations: Array.from(orgs.values()),
          memberships: Object.fromEntries(membersByOrg.entries())
        },
        null,
        2
      ),
      'utf8'
    );
  } catch (err: unknown) {
    logger.warn('orgRepository', 'Failed saving orgs-store.json', {
      error: err instanceof Error ? err.message : String(err)
    });
  }
}

loadLocalOrgs();

export const orgRepository = {
  listAllOrgs(): Organization[] {
    return Array.from(orgs.values());
  },

  async findOrganization(orgId: string): Promise<Organization | undefined> {
    const cached = orgs.get(orgId);
    if (cached) return cached;
    const rows = await pgSelect<PgOrgRow>(
      'organizations',
      `select=id,name,slug,admin_user_id,plan_tier,seat_limit,storage_limit_bytes,billing_status,branding_json,created_at,updated_at&id=eq.${encodeURIComponent(orgId)}`
    );
    if (rows?.[0]) {
      const r = rows[0];
      const loaded: Organization = {
        id: r.id,
        name: r.name,
        slug: r.slug,
        adminUserId: r.admin_user_id,
        planTier: r.plan_tier,
        seatLimit: r.seat_limit,
        storageLimitBytes: r.storage_limit_bytes,
        billingStatus: r.billing_status || 'active',
        branding: r.branding_json,
        createdAt: r.created_at,
        updatedAt: r.updated_at
      };
      orgs.set(loaded.id, loaded);
      return loaded;
    }
    return undefined;
  },

  async setOrganizationsBillingStatusForAdmin(
    adminUserId: string,
    billingStatus: OrgBillingStatus
  ): Promise<void> {
    const now = new Date().toISOString();
    let changed = false;
    for (const org of orgs.values()) {
      if (org.adminUserId === adminUserId) {
        org.billingStatus = billingStatus;
        org.updatedAt = now;
        changed = true;
      }
    }
    if (changed) {
      saveLocalOrgs();
    }
    if (isSupabaseConfigured()) {
      const owned = await pgSelect<{ id: string }>(
        'organizations',
        `select=id&admin_user_id=eq.${encodeURIComponent(adminUserId)}`
      );
      if (owned && owned.length > 0) {
        await pgUpsert(
          'organizations',
          owned.map((row) => ({ id: row.id, billing_status: billingStatus, updated_at: now })),
          'id'
        );
      }
    }
  },

  async saveOrganization(org: Organization): Promise<void> {
    orgs.set(org.id, org);
    saveLocalOrgs();
    await pgUpsert(
      'organizations',
      {
        id: org.id,
        name: org.name,
        slug: org.slug,
        admin_user_id: org.adminUserId,
        plan_tier: org.planTier,
        seat_limit: org.seatLimit,
        storage_limit_bytes: org.storageLimitBytes
      },
      'id'
    );
  },

  async createOrganizationAtomic(params: {
    adminUserId: string;
    adminEmail: string;
    adminName: string;
    name: string;
    slug?: string;
  }): Promise<
    | { ok: true; organization: Organization; membership: OrganizationMember }
    | { ok: false; code: string; reason: string }
  > {
    if (isSupabaseConfigured()) {
      const rpcRes = await pgRpc<{
        ok?: boolean;
        code?: string;
        reason?: string;
        organization?: Organization;
        membership?: OrganizationMember;
      }>('create_enterprise_organization', {
        p_admin_user_id: params.adminUserId,
        p_name: params.name,
        p_slug: params.slug || null
      });
      if (rpcRes) {
        if (!rpcRes.ok || !rpcRes.organization || !rpcRes.membership) {
          return {
            ok: false,
            code: rpcRes.code || 'ORG_CREATE_FAILED',
            reason: rpcRes.reason || 'Failed to create organization.'
          };
        }
        const enrichedMember: OrganizationMember = {
          ...rpcRes.membership,
          email: params.adminEmail,
          name: params.adminName
        };
        orgs.set(rpcRes.organization.id, rpcRes.organization);
        membersByOrg.set(rpcRes.organization.id, [enrichedMember]);
        saveLocalOrgs();
        return { ok: true, organization: rpcRes.organization, membership: enrichedMember };
      }
    }

    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    const baseSlug =
      (params.slug || params.name)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '') || `org-${id.slice(0, 6)}`;
    const slugConflict = Array.from(orgs.values()).some((o) => o.slug === baseSlug);
    const finalSlug = slugConflict ? `${baseSlug}-${id.slice(0, 4)}` : baseSlug;

    const organization: Organization = {
      id,
      name: params.name.trim(),
      slug: finalSlug,
      adminUserId: params.adminUserId,
      planTier: 'enterprise',
      seatLimit: 100,
      storageLimitBytes: PLAN_QUOTAS.enterprise.storageLimitMB * 1024 * 1024,
      createdAt: now,
      updatedAt: now
    };
    const membership: OrganizationMember = {
      id: crypto.randomUUID(),
      orgId: id,
      userId: params.adminUserId,
      role: 'admin',
      status: 'active',
      email: params.adminEmail,
      name: params.adminName,
      createdAt: now,
      updatedAt: now
    };
    orgs.set(organization.id, organization);
    membersByOrg.set(organization.id, [membership]);
    saveLocalOrgs();
    return { ok: true, organization, membership };
  },

  async deleteOrganization(orgId: string): Promise<void> {
    orgs.delete(orgId);
    membersByOrg.delete(orgId);
    saveLocalOrgs();
    await pgDelete('organizations', `id=eq.${encodeURIComponent(orgId)}`);
  },

  async listMembers(orgId: string): Promise<OrganizationMember[]> {
    let current = membersByOrg.get(orgId) || [];
    if (current.length === 0) {
      const pgMembers = await pgSelect<PgMemberRow>(
        'organization_members',
        `select=id,org_id,user_id,role,status,created_at,updated_at&org_id=eq.${encodeURIComponent(orgId)}`
      );
      if (pgMembers && pgMembers.length > 0) {
        current = pgMembers.map((r) => ({
          id: r.id,
          orgId: r.org_id,
          userId: r.user_id,
          role: r.role,
          status: r.status || 'active',
          createdAt: r.created_at,
          updatedAt: r.updated_at
        }));
        membersByOrg.set(orgId, current);
      }
    }
    return current;
  },

  async getMember(orgId: string, userId: string): Promise<OrganizationMember | undefined> {
    const local = (membersByOrg.get(orgId) || []).find((m) => m.userId === userId);
    if (local) return local;
    const rows = await pgSelect<PgMemberRow>(
      'organization_members',
      `select=id,org_id,user_id,role,status,created_at,updated_at&org_id=eq.${encodeURIComponent(orgId)}&user_id=eq.${encodeURIComponent(userId)}&limit=1`
    );
    if (rows?.[0]) {
      const r = rows[0];
      return {
        id: r.id,
        orgId: r.org_id,
        userId: r.user_id,
        role: r.role,
        status: r.status || 'active',
        createdAt: r.created_at,
        updatedAt: r.updated_at
      };
    }
    return undefined;
  },

  async getUserOrganizations(userId: string): Promise<Array<Organization & { role: AppRole; status: AccountStatus }>> {
    const result: Array<Organization & { role: AppRole; status: AccountStatus }> = [];
    const rows = await pgSelect<PgMemberRow>(
      'organization_members',
      `user_id=eq.${encodeURIComponent(userId)}&select=role,status,organizations(id,name,slug,admin_user_id,plan_tier,seat_limit,storage_limit_bytes,branding_json,created_at,updated_at)`
    );
    if (rows && rows.length > 0) {
      for (const r of rows) {
        if (r.organizations) {
          const orgObj: Organization = {
            id: r.organizations.id,
            name: r.organizations.name,
            slug: r.organizations.slug,
            adminUserId: r.organizations.admin_user_id,
            planTier: r.organizations.plan_tier,
            seatLimit: r.organizations.seat_limit,
            storageLimitBytes: r.organizations.storage_limit_bytes,
            branding: r.organizations.branding_json,
            createdAt: r.organizations.created_at,
            updatedAt: r.organizations.updated_at
          };
          orgs.set(orgObj.id, orgObj);
          result.push({ ...orgObj, role: r.role, status: r.status || 'active' });
        }
      }
      return result;
    }

    for (const [orgId, members] of membersByOrg.entries()) {
      const m = members.find((item) => item.userId === userId);
      const org = orgs.get(orgId);
      if (m && org) {
        result.push({ ...org, role: m.role, status: m.status || 'active' });
      }
    }
    return result;
  },

  async upsertMember(member: OrganizationMember): Promise<OrganizationMember> {
    const current = [...(await this.listMembers(member.orgId))];
    const idx = current.findIndex((m) => m.userId === member.userId);
    if (idx === -1) {
      current.push(member);
    } else {
      current[idx] = member;
    }
    membersByOrg.set(member.orgId, current);
    saveLocalOrgs();
    await pgUpsert(
      'organization_members',
      {
        id: member.id,
        org_id: member.orgId,
        user_id: member.userId,
        role: member.role,
        status: member.status
      },
      'org_id,user_id'
    );
    return member;
  },

  async removeMember(orgId: string, userId: string): Promise<boolean> {
    const current = await this.listMembers(orgId);
    const next = current.filter((m) => m.userId !== userId);
    const removed = next.length !== current.length;
    membersByOrg.set(orgId, next);
    saveLocalOrgs();
    await pgDelete(
      'organization_members',
      `org_id=eq.${encodeURIComponent(orgId)}&user_id=eq.${encodeURIComponent(userId)}`
    );
    return removed;
  }
};
