import { ErrorCodes } from '../apperr/codes';
import { AppError, forbidden, serviceUnavailable } from '../apperr/error';
import type { AppConfig } from '../config/env';
import { FREE_DAILY_SHARE_LIMIT, Plans, Roles, STANDARD_DAILY_SHARE_LIMIT, type AuthIdentity, type Plan, type Role } from '../domain/user';
import { isWorkspaceFrozen, WorkspaceTypes } from '../domain/workspace';
import { ClerkApiClient, type ClerkOAuthTokenInfo } from '../platform/clerk/client';
import { withTx, type PgExecutor } from '../platform/postgres/tx';
import type { R2Client } from '../platform/r2/client';
import { SharingRepo } from '../repository/sharingRepo';
import { UserRepo } from '../repository/userRepo';
import { WorkspaceRepo } from '../repository/workspaceRepo';
import { invalidateApiKeyCache } from '../http/middleware/apiKeyAuth';
import { deleteEdgeCacheKey, readEdgeCacheJson, writeEdgeCacheJson } from '../platform/cache/edgeCache';
import { logStructured } from '../platform/logger/logger';
import type { Sql } from 'postgres';

const AUTH_SNAPSHOT_TTL_SECONDS = 180;

export interface AccessSnapshot {
  user: Record<string, unknown>;
  planConfig: Record<string, unknown>;
  organization: Record<string, unknown> | null;
  organizations: Array<Record<string, unknown>>;
  sharesUsedToday: number;
  shareQuota: Record<string, unknown>;
  permissions: string[];
  quotas: Record<string, unknown>;
}

export function authSnapshotCacheKey(userId: string, orgId: string): string {
  return `cache:auth:v2:${userId}:${orgId || 'personal'}`;
}

export async function invalidateUserAuthCache(
  _kv: KVNamespace | undefined,
  userId: string,
  orgIds: string[] = []
): Promise<void> {
  if (!userId) return;
  const targets = new Set(['', ...orgIds.map((o) => o.trim()).filter(Boolean)]);
  await Promise.all(
    Array.from(targets).map((orgId) =>
      deleteEdgeCacheKey('auth_snap', authSnapshotCacheKey(userId, orgId))
    )
  );
}

export function effectivePermissionsForPlanAndRole(plan: Plan, role: Role): string[] {
  if (role === Roles.Viewer) {
    return ['ebook:view'];
  }
  if (plan === Plans.Enterprise && role === Roles.Admin) {
    return [
      'ebook:view',
      'ebook:generate',
      'ebook:edit',
      'ebook:delete',
      'ebook:share',
      'org:create',
      'org:manage_members'
    ];
  }
  if (plan === Plans.Standard || plan === Plans.Enterprise) {
    return ['ebook:view', 'ebook:generate', 'ebook:edit', 'ebook:delete', 'ebook:share'];
  }
  return ['ebook:view', 'ebook:generate', 'ebook:edit', 'ebook:delete', 'ebook:share'];
}

export class AuthService {
  private readonly cfg: AppConfig;
  private readonly users = new UserRepo();
  private readonly workspaces = new WorkspaceRepo();
  private readonly sharing = new SharingRepo();
  private readonly clerkApi: ClerkApiClient;

  constructor(cfg: AppConfig) {
    this.cfg = cfg;
    this.clerkApi = new ClerkApiClient(cfg.clerkSecretKey);
  }

  async getAccessSnapshot(
    sql: Sql<Record<string, unknown>>,
    _kv: KVNamespace | undefined,
    identity: AuthIdentity,
    requestedOrgId = ''
  ): Promise<AccessSnapshot> {
    const orgId = requestedOrgId.trim();
    const cacheKey = authSnapshotCacheKey(identity.clerkUserId, orgId);
    const cached = await readEdgeCacheJson<AccessSnapshot>('auth_snap', cacheKey);
    if (cached) {
      return cached;
    }

    const snap = await withTx(
      sql,
      async (tx) => this.buildSnapshot(tx, identity, orgId),
      identity
    );
    await writeEdgeCacheJson('auth_snap', cacheKey, snap, AUTH_SNAPSHOT_TTL_SECONDS, 60);
    return snap;
  }

  private async buildSnapshot(
    db: PgExecutor,
    identity: AuthIdentity,
    requestedOrgId: string
  ): Promise<AccessSnapshot> {
    let user = await this.users.getById(db, identity.clerkUserId).catch(() => null);
    if (!user || !user.email || !user.name) {
      let email = identity.email;
      let name = identity.name;
      let avatarUrl = '';
      if ((!email || !name) && this.cfg.clerkSecretKey) {
        const remote = await this.clerkApi.fetchUserProfile(identity.clerkUserId).catch(() => null);
        if (remote) {
          if (!email) email = remote.email;
          if (!name) name = remote.name;
          avatarUrl = remote.imageUrl;
        }
      }
      await this.users.upsertClerkIdentity(db, {
        userId: identity.clerkUserId,
        email,
        name,
        avatarUrl,
        emailVerified: identity.emailVerified,
        clerkUpdatedAt: new Date()
      });
      user = await this.users.getById(db, identity.clerkUserId);
    }

    if (user.isSuspended) {
      throw forbidden(ErrorCodes.AccountSuspended, 'Account is suspended.');
    }

    const [summaries, usage, sharesUsedToday] = await Promise.all([
      this.workspaces.listForUser(db, identity.clerkUserId),
      this.users.getUsageStats(db, user.id),
      this.sharing.sharesUsedToday(db, user.id)
    ]);

    let personalWs = summaries.find((s) => s.workspace.type === WorkspaceTypes.Personal)?.workspace ?? null;
    if (!personalWs) {
      const created = await this.workspaces.ensurePersonal(db, identity.clerkUserId, user.email, user.name);
      personalWs = created.workspace;
    }

    const organizations: Array<Record<string, unknown>> = [];
    let activeOrg: Record<string, unknown> | null = null;
    let effectiveRole: Role = Roles.Admin;

    for (const summary of summaries) {
      if (summary.workspace.type !== WorkspaceTypes.Enterprise) continue;
      organizations.push({
        id: summary.workspace.id,
        name: summary.workspace.name,
        slug: summary.workspace.slug,
        role: summary.role,
        status: 'active',
        billingStatus: summary.workspace.subscriptionStatus
      });
      if (requestedOrgId && summary.workspace.id === requestedOrgId) {
        activeOrg = {
          orgId: summary.workspace.id,
          orgName: summary.workspace.name,
          orgSlug: summary.workspace.slug,
          role: summary.role,
          status: 'active',
          billingStatus: isWorkspaceFrozen(summary.workspace) ? 'frozen' : 'active',
          adminUserId: summary.workspace.ownerUserId
        };
        effectiveRole = summary.role;
      }
    }

    const plan: Plan = user.plan && user.plan !== Plans.Free ? user.plan : personalWs.plan;
    const permissions = effectivePermissionsForPlanAndRole(plan, effectiveRole);

    let dailyLimit: number | null = FREE_DAILY_SHARE_LIMIT;
    let maxLifetimeEbooks: number | null = 3;
    let storageLimitBytes = 1024 * 1024 * 1024;
    if (plan === Plans.Standard) {
      dailyLimit = STANDARD_DAILY_SHARE_LIMIT;
      maxLifetimeEbooks = null;
      storageLimitBytes = 25 * 1024 * 1024 * 1024;
    } else if (plan === Plans.Enterprise) {
      dailyLimit = null;
      maxLifetimeEbooks = null;
      storageLimitBytes = 250 * 1024 * 1024 * 1024;
    }

    const sharesRemainingToday =
      dailyLimit === null ? null : Math.max(0, dailyLimit - sharesUsedToday);
    const ebooksRemaining =
      maxLifetimeEbooks === null ? null : Math.max(0, maxLifetimeEbooks - usage.count);
    const now = new Date();
    const resetsAtUtc = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0, 0)
    ).toISOString();

    return {
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        plan,
        role: effectiveRole,
        status: 'active',
        isSuspended: user.isSuspended,
        ebooksGeneratedCount: usage.count,
        storageUsedBytes: usage.totalBytes,
        billingStatus: user.billingStatus
      },
      planConfig: {
        slug: plan,
        canShareLinks: true,
        dailyShareLimit: dailyLimit
      },
      organization: activeOrg,
      organizations,
      sharesUsedToday,
      shareQuota: {
        usedToday: sharesUsedToday,
        dailyLimit,
        resetsAtUtc
      },
      permissions,
      quotas: {
        maxLifetimeEbooks,
        ebooksUsed: usage.count,
        ebooksRemaining,
        dailyShareLimit: dailyLimit,
        sharesUsedToday,
        sharesRemainingToday,
        resetsAtUtc,
        allowOrgs: plan === Plans.Enterprise,
        storageUsedBytes: usage.totalBytes,
        storageLimitBytes
      }
    };
  }

  async getProviderOAuthToken(
    clerkUserId: string,
    provider: string,
    requiredScopes: string[] = []
  ): Promise<ClerkOAuthTokenInfo> {
    if (!this.cfg.clerkSecretKey) {
      throw serviceUnavailable('Clerk client is not configured.');
    }
    return this.clerkApi.fetchOAuthAccessToken(clerkUserId, provider, requiredScopes);
  }

  async deleteAccount(
    sql: Sql<Record<string, unknown>>,
    kv: KVNamespace | undefined,
    r2: R2Client,
    clerkUserId: string,
    waitUntil?: (promise: Promise<unknown>) => void
  ): Promise<void> {
    const { r2Keys, revokedKeyHashes } = await withTx(
      sql,
      async (tx) => {
        const keys = await this.users.collectOwnedR2Keys(tx, clerkUserId);
        const keyRows = (await tx`
          UPDATE public.developer_api_keys
          SET revoked_at = now(), revoked_by = ${clerkUserId}
          WHERE (created_by = ${clerkUserId} OR owner_id = ${clerkUserId})
            AND revoked_at IS NULL
          RETURNING key_hash
        `.catch(() => [])) as unknown as Array<{ key_hash: string }>;
        await this.users.deleteAccountCascade(tx, clerkUserId);
        return {
          r2Keys: keys,
          revokedKeyHashes: keyRows.map((r) => r.key_hash).filter(Boolean)
        };
      },
      { clerkUserId }
    );

    const cleanupTask = (async () => {
      await Promise.all([
        invalidateUserAuthCache(kv, clerkUserId),
        ...revokedKeyHashes.map((h) => invalidateApiKeyCache(h)),
        kv ? kv.put(`revoked_uid:${clerkUserId}`, '1', { expirationTtl: 300 }).catch(() => undefined) : Promise.resolve()
      ]);
      if (r2.hasBucket() && r2Keys.length > 0) {
        await r2.deleteObjects(r2Keys).catch(() => undefined);
      }
      if (this.cfg.clerkSecretKey) {
        await this.clerkApi.revokeUserSessions(clerkUserId).catch((err) => {
          logStructured('warn', 'clerk_session_revoke_failed', {
            user_id: clerkUserId,
            error: err instanceof Error ? err.message : 'unknown'
          });
        });
        await fetch(`https://api.clerk.com/v1/users/${encodeURIComponent(clerkUserId)}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${this.cfg.clerkSecretKey}` },
          signal: AbortSignal.timeout(5000)
        }).catch(() => undefined);
      }
    })();

    if (waitUntil) {
      waitUntil(cleanupTask);
    } else {
      await cleanupTask;
    }
  }

  static wrapMissingSecretError(msg: string): AppError {
    return new AppError({ status: 503, code: ErrorCodes.ServiceUnavailable, message: msg });
  }
}
