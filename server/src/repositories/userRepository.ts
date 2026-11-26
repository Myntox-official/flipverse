import crypto from 'node:crypto';
import { DEFAULT_SIGNUP_PLAN, DEFAULT_SIGNUP_ROLE, PLAN_QUOTAS, VALID_PLANS, VALID_ROLES } from '../config/rbac.js';
import { isSupabaseConfigured, pgDelete, pgRpc, pgSelect, pgUpsert } from '../db/client.js';
import type {
  AccountStatus,
  AppRole,
  AuditLogEntry,
  AuthenticatedUser,
  BillingStatus,
  EbookShareEvent,
  Organization,
  PlanTier,
  PlatformSettings
} from '../types/index.js';
import { orgRepository } from './orgRepository.js';
import { rbacData, saveRbacData } from './rbacJsonStore.js';

interface PgProfileRow {
  id: string;
  email?: string;
  full_name?: string;
  role?: AppRole;
  plan_tier?: PlanTier;
  is_suspended?: boolean;
  ebooks_generated_count?: number;
  storage_used_bytes?: number;
  billing_cycle?: 'monthly' | 'annual';
  billing_status?: BillingStatus;
  razorpay_customer_id?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface QuotaCheckResult {
  allowed: boolean;
  code?: string;
  reason?: string;
  limit: number | null;
  used: number | null;
  remaining: number | null;
}

function utcTodayDate(): string {
  return new Date().toISOString().slice(0, 10);
}

class UserRepository {
  findById(id: string): AuthenticatedUser | undefined {
    return rbacData.users.find((u) => u.id === id);
  }

  findByEmail(email: string): AuthenticatedUser | undefined {
    const normalized = email.trim().toLowerCase();
    return rbacData.users.find((u) => u.email.toLowerCase() === normalized);
  }

  async findProfileInRemoteDbByEmail(email: string): Promise<PgProfileRow | undefined> {
    const rows = await pgSelect<PgProfileRow>(
      'profiles',
      `select=id,email,full_name,role,plan_tier,is_suspended,ebooks_generated_count&email=ilike.${encodeURIComponent(email)}&limit=1`
    );
    return rows?.[0];
  }

  async findProfileInRemoteDbById(userId: string): Promise<PgProfileRow | undefined> {
    const rows = await pgSelect<PgProfileRow>(
      'profiles',
      `select=id,email,full_name,role,plan_tier,is_suspended,ebooks_generated_count,storage_used_bytes,billing_cycle,billing_status,razorpay_customer_id&id=eq.${encodeURIComponent(userId)}&limit=1`
    );
    return rows?.[0];
  }

  async hydrateUser(params: { id: string; email?: string; name?: string }): Promise<AuthenticatedUser> {
    if (isSupabaseConfigured()) {
      const remote = await this.findProfileInRemoteDbById(params.id);
      if (remote) {
        const local = this.upsertClerkUser({
          id: remote.id,
          email: remote.email || params.email,
          name: remote.full_name || params.name
        });
        local.role = remote.role && VALID_ROLES.has(remote.role) ? remote.role : DEFAULT_SIGNUP_ROLE;
        local.plan = remote.plan_tier && VALID_PLANS.has(remote.plan_tier) ? remote.plan_tier : DEFAULT_SIGNUP_PLAN;
        local.isSuspended = Boolean(remote.is_suspended);
        local.ebooksGeneratedCount = Number(remote.ebooks_generated_count ?? local.ebooksGeneratedCount);
        local.storageUsedBytes = Number(remote.storage_used_bytes ?? local.storageUsedBytes);
        local.billingCycle = remote.billing_cycle || local.billingCycle;
        local.billingStatus = remote.billing_status || local.billingStatus || 'free';
        local.razorpayCustomerId = remote.razorpay_customer_id ?? local.razorpayCustomerId ?? null;
        saveRbacData();
        return local;
      }
    }
    return this.upsertClerkUser(params);
  }

  upsertClerkUser(params: { id: string; email?: string; name?: string }): AuthenticatedUser {
    const existing = this.findById(params.id);
    const now = new Date().toISOString();

    if (existing) {
      let changed = false;
      if (!VALID_ROLES.has(existing.role)) {
        existing.role = DEFAULT_SIGNUP_ROLE;
        changed = true;
      }
      if (!VALID_PLANS.has(existing.plan)) {
        existing.plan = DEFAULT_SIGNUP_PLAN;
        changed = true;
      }
      if (params.email && params.email !== existing.email) {
        existing.email = params.email;
        changed = true;
      }
      if (params.name && params.name !== existing.name) {
        existing.name = params.name;
        changed = true;
      }
      if (changed) {
        existing.updatedAt = now;
        saveRbacData();
      }
      return existing;
    }

    const created: AuthenticatedUser = {
      id: params.id,
      email: params.email || '',
      name: params.name || 'Flipverse Member',
      role: DEFAULT_SIGNUP_ROLE,
      plan: DEFAULT_SIGNUP_PLAN,
      isSuspended: false,
      ebooksGeneratedCount: 0,
      storageUsedBytes: 0,
      flipbooksCreated: 0,
      billingCycle: 'monthly',
      createdAt: now,
      updatedAt: now
    };
    rbacData.users.push(created);
    this.appendAuditLog({
      actorId: params.id,
      actorRole: created.role,
      action: 'auth.user_registered',
      targetType: 'user',
      targetId: params.id,
      metadata: { email: created.email, plan: created.plan, role: created.role }
    });
    saveRbacData();
    void pgUpsert(
      'profiles',
      {
        id: created.id,
        email: created.email,
        full_name: created.name,
        role: created.role,
        plan_tier: created.plan,
        is_suspended: false,
        ebooks_generated_count: 0
      },
      'id'
    ).catch(() => {});
    return created;
  }

  removeUserForTest(id: string): void {
    const idx = rbacData.users.findIndex((u) => u.id === id);
    if (idx !== -1) {
      rbacData.users.splice(idx, 1);
      saveRbacData();
    }
  }

  deleteClerkUser(id: string): void {
    const idx = rbacData.users.findIndex((u) => u.id === id);
    if (idx !== -1) {
      rbacData.users.splice(idx, 1);
      saveRbacData();
    }
    void pgDelete('profiles', `id=eq.${encodeURIComponent(id)}`).catch(() => {});
  }

  setUserPlanAndRole(
    userId: string,
    plan: PlanTier,
    role: AppRole,
    billingCycle: 'monthly' | 'annual' = 'annual'
  ): AuthenticatedUser | null {
    const user = this.findById(userId);
    if (!user) return null;
    const cfg = PLAN_QUOTAS[plan];
    const resolvedRole: AppRole = cfg.allowedRoles.includes(role) ? role : cfg.allowedRoles[0];
    user.plan = plan;
    user.role = resolvedRole;
    user.billingCycle = billingCycle;
    user.updatedAt = new Date().toISOString();
    this.appendAuditLog({
      actorId: userId,
      actorRole: resolvedRole,
      action: 'billing.plan_updated',
      targetType: 'user',
      targetId: userId,
      metadata: { plan, role: resolvedRole, billingCycle }
    });
    saveRbacData();
    void pgUpsert(
      'profiles',
      {
        id: user.id,
        plan_tier: plan,
        role: resolvedRole,
        billing_cycle: billingCycle
      },
      'id'
    ).catch(() => {});
    return user;
  }

  setUserSuspended(userId: string, isSuspended: boolean): AuthenticatedUser | null {
    const user = this.findById(userId);
    if (!user) return null;
    user.isSuspended = isSuspended;
    user.updatedAt = new Date().toISOString();
    saveRbacData();
    void pgUpsert('profiles', { id: user.id, is_suspended: isSuspended }, 'id').catch(() => {});
    return user;
  }

  getDailyShareUsageUtc(userId: string): number {
    const today = utcTodayDate();
    return rbacData.shareEvents.filter(
      (evt) => evt.userId === userId && evt.sharedDate === today && !evt.orgId
    ).length;
  }

  async getUserAccessSummary(userId: string): Promise<{
    dailySharesUsedUtc: number;
    organizations: Array<Organization & { role: AppRole; status: AccountStatus }>;
  } | null> {
    if (!isSupabaseConfigured()) return null;
    const summary = await pgRpc<{
      dailySharesUsedUtc?: number;
      organizations?: Array<Organization & { role: AppRole; status: AccountStatus }>;
    }>('get_user_access_summary', { p_user_id: userId });
    if (!summary) return null;
    return {
      dailySharesUsedUtc: Number(summary.dailySharesUsedUtc || 0),
      organizations: Array.isArray(summary.organizations) ? summary.organizations : []
    };
  }

  async rollbackEbookGenerationQuota(userId: string, orgId?: string): Promise<void> {
    if (isSupabaseConfigured()) {
      const res = await pgRpc<{ ok?: boolean; used?: number }>('rollback_ebook_generation_quota', {
        p_user_id: userId,
        p_org_id: orgId || null
      });
      const local = this.findById(userId);
      if (local && typeof res?.used === 'number') {
        local.ebooksGeneratedCount = res.used;
        saveRbacData();
        return;
      }
    }
    const user = this.findById(userId);
    if (user) {
      user.ebooksGeneratedCount = Math.max(0, user.ebooksGeneratedCount - 1);
      user.updatedAt = new Date().toISOString();
      saveRbacData();
    }
  }

  async enforceAndRecordEbookGeneration(userId: string, orgId?: string): Promise<QuotaCheckResult> {
    if (isSupabaseConfigured()) {
      const rpcResult = await pgRpc<QuotaCheckResult>('enforce_and_record_ebook_generation', {
        p_user_id: userId,
        p_org_id: orgId || null
      });
      if (rpcResult) {
        const local = this.findById(userId);
        if (local && rpcResult.allowed && typeof rpcResult.used === 'number') {
          local.ebooksGeneratedCount = rpcResult.used;
          saveRbacData();
        }
        return rpcResult;
      }
    }

    const user = this.findById(userId);
    if (!user) {
      return { allowed: false, code: 'USER_NOT_FOUND', reason: 'User record not found.', limit: null, used: null, remaining: null };
    }
    if (user.isSuspended) {
      return { allowed: false, code: 'ACCOUNT_SUSPENDED', reason: 'Account is suspended.', limit: null, used: null, remaining: null };
    }

    if (orgId) {
      const membership = await orgRepository.getMember(orgId, userId);
      if (!membership || membership.status !== 'active') {
        return {
          allowed: false,
          code: 'ORG_MEMBERSHIP_REQUIRED',
          reason: 'Active organization membership required.',
          limit: null,
          used: null,
          remaining: null
        };
      }
      if (membership.role !== 'admin' && membership.role !== 'editor') {
        return {
          allowed: false,
          code: 'FORBIDDEN_ROLE',
          reason: 'Organization editor or admin role required to generate ebooks.',
          limit: null,
          used: null,
          remaining: null
        };
      }
      user.ebooksGeneratedCount += 1;
      user.updatedAt = new Date().toISOString();
      saveRbacData();
      return { allowed: true, limit: null, used: user.ebooksGeneratedCount, remaining: null };
    }

    if (user.plan === 'enterprise' && user.role === 'viewer') {
      return {
        allowed: false,
        code: 'FORBIDDEN_ROLE',
        reason: 'Enterprise viewers cannot generate ebooks.',
        limit: null,
        used: user.ebooksGeneratedCount,
        remaining: null
      };
    }

    if (user.plan === 'free') {
      const max = PLAN_QUOTAS.free.maxLifetimeEbooks ?? 3;
      if (user.ebooksGeneratedCount >= max) {
        return {
          allowed: false,
          code: 'FREE_GENERATION_LIMIT_REACHED',
          reason: `Free plan allows up to ${max} lifetime ebooks. Upgrade to continue generating.`,
          limit: max,
          used: user.ebooksGeneratedCount,
          remaining: 0
        };
      }
      user.ebooksGeneratedCount += 1;
      user.updatedAt = new Date().toISOString();
      saveRbacData();
      return {
        allowed: true,
        limit: max,
        used: user.ebooksGeneratedCount,
        remaining: Math.max(0, max - user.ebooksGeneratedCount)
      };
    }

    user.ebooksGeneratedCount += 1;
    user.updatedAt = new Date().toISOString();
    saveRbacData();
    return { allowed: true, limit: null, used: user.ebooksGeneratedCount, remaining: null };
  }

  async enforceAndRecordShare(
    userId: string,
    ebookId: string,
    shareToken: string,
    orgId?: string
  ): Promise<QuotaCheckResult> {
    if (isSupabaseConfigured()) {
      const rpcResult = await pgRpc<QuotaCheckResult>('enforce_and_record_share', {
        p_user_id: userId,
        p_ebook_id: ebookId,
        p_share_token: shareToken,
        p_org_id: orgId || null
      });
      if (rpcResult) {
        if (rpcResult.allowed) {
          this.recordLocalShareEvent(userId, ebookId, shareToken, orgId);
        }
        return rpcResult;
      }
    }

    const user = this.findById(userId);
    if (!user) {
      return { allowed: false, code: 'USER_NOT_FOUND', reason: 'User record not found.', limit: null, used: null, remaining: null };
    }
    if (user.isSuspended) {
      return { allowed: false, code: 'ACCOUNT_SUSPENDED', reason: 'Account is suspended.', limit: null, used: null, remaining: null };
    }

    if (orgId) {
      const membership = await orgRepository.getMember(orgId, userId);
      if (!membership || membership.status !== 'active') {
        return {
          allowed: false,
          code: 'ORG_MEMBERSHIP_REQUIRED',
          reason: 'Active organization membership required.',
          limit: null,
          used: null,
          remaining: null
        };
      }
      if (membership.role !== 'admin' && membership.role !== 'editor') {
        return {
          allowed: false,
          code: 'FORBIDDEN_ROLE',
          reason: 'Organization editor or admin role required to share ebooks.',
          limit: null,
          used: null,
          remaining: null
        };
      }
      this.recordLocalShareEvent(userId, ebookId, shareToken, orgId);
      return { allowed: true, limit: null, used: null, remaining: null };
    }

    if (user.plan === 'free') {
      return {
        allowed: false,
        code: 'SHARING_DISABLED_ON_FREE_PLAN',
        reason: 'Link and QR sharing are unavailable on the Free plan.',
        limit: 0,
        used: 0,
        remaining: 0
      };
    }

    if (user.plan === 'enterprise') {
      if (user.role === 'viewer') {
        return {
          allowed: false,
          code: 'FORBIDDEN_ROLE',
          reason: 'Enterprise viewers cannot share ebooks.',
          limit: null,
          used: null,
          remaining: null
        };
      }
      this.recordLocalShareEvent(userId, ebookId, shareToken, null);
      return { allowed: true, limit: null, used: null, remaining: null };
    }

    const dailyLimit = PLAN_QUOTAS.standard.dailyShareLimit ?? 200;
    const used = this.getDailyShareUsageUtc(userId);
    if (used >= dailyLimit) {
      return {
        allowed: false,
        code: 'DAILY_SHARE_LIMIT_REACHED',
        reason: `Daily limit of ${dailyLimit} share links reached. Resets at 00:00 UTC.`,
        limit: dailyLimit,
        used,
        remaining: 0
      };
    }

    this.recordLocalShareEvent(userId, ebookId, shareToken, null);
    const nextUsed = used + 1;
    return {
      allowed: true,
      limit: dailyLimit,
      used: nextUsed,
      remaining: Math.max(0, dailyLimit - nextUsed)
    };
  }

  private recordLocalShareEvent(
    userId: string,
    ebookId: string,
    shareToken: string,
    orgId?: string | null
  ): EbookShareEvent {
    const evt: EbookShareEvent = {
      id: crypto.randomUUID(),
      userId,
      ebookId,
      orgId: orgId || null,
      shareToken,
      sharedDate: utcTodayDate(),
      createdAt: new Date().toISOString()
    };
    rbacData.shareEvents.unshift(evt);
    saveRbacData();
    return evt;
  }

  findShareEventByToken(shareToken: string): EbookShareEvent | undefined {
    return rbacData.shareEvents.find((e) => e.shareToken === shareToken);
  }

  getReaderState(userId: string, flipbookId: string): { bookmarks: number[]; lastPage: number } {
    const state = rbacData.readerStates[`${userId}:${flipbookId}`];
    return state ? { bookmarks: state.bookmarks, lastPage: state.lastPage } : { bookmarks: [], lastPage: 1 };
  }

  saveReaderState(
    userId: string,
    flipbookId: string,
    bookmarks: number[],
    lastPage: number
  ): { bookmarks: number[]; lastPage: number; updatedAt: string } {
    const cleanBookmarks = Array.from(new Set(bookmarks.filter((n) => Number.isInteger(n) && n >= 1))).sort(
      (a, b) => a - b
    );
    const cleanPage = Number.isInteger(lastPage) && lastPage >= 1 ? lastPage : 1;
    const entry = { bookmarks: cleanBookmarks, lastPage: cleanPage, updatedAt: new Date().toISOString() };
    rbacData.readerStates[`${userId}:${flipbookId}`] = entry;
    saveRbacData();
    return entry;
  }

  appendAuditLog(entry: Omit<AuditLogEntry, 'id' | 'createdAt'>): AuditLogEntry {
    const full: AuditLogEntry = {
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      ...entry
    };
    rbacData.auditLogs.unshift(full);
    if (rbacData.auditLogs.length > 500) {
      rbacData.auditLogs.length = 500;
    }
    saveRbacData();
    void pgUpsert('audit_logs', {
      id: full.id,
      org_id: full.orgId || null,
      actor_id: full.actorId || 'system',
      actor_role: full.actorRole || null,
      action: full.action,
      target_type: full.targetType,
      target_id: full.targetId || null,
      metadata: full.metadata || {}
    }).catch(() => {});
    return full;
  }

  listOrgAuditLogs(orgId: string, limit = 50, offset = 0): { logs: AuditLogEntry[]; total: number } {
    const filtered = rbacData.auditLogs.filter(
      (l) => l.orgId === orgId || (l.metadata && l.metadata.orgId === orgId)
    );
    return {
      logs: filtered.slice(offset, offset + limit),
      total: filtered.length
    };
  }

  getPlatformSettings(): PlatformSettings {
    return rbacData.platformSettings;
  }
}

export const userRepository = new UserRepository();
