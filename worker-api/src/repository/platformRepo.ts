import { badRequest, notFound } from '../apperr/error';
import { STANDARD_DAILY_SHARE_LIMIT } from '../domain/user';
import { mapPostgresError } from '../platform/postgres/errorMap';
import { toPgTextArray, type PgExecutor } from '../platform/postgres/tx';
import { isUUID, newUUIDv4, randomHex, sha256Hex } from '../util/crypto';

export interface ConversionJob {
  id: string;
  flipbookId: string;
  userId: string;
  orgId: string;
  r2SourceKey: string;
  r2Prefix: string;
  status: string;
  progress: number;
  manifestUrl?: string | null;
  error?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DeveloperApiKey {
  id: string;
  name: string;
  keyPrefix: string;
  scopes: string[];
  createdAt: string;
}

export interface DeveloperWebhook {
  id: string;
  url: string;
  events: string[];
  active: boolean;
  createdAt: string;
}

export interface CustomDomainRecord {
  id: string;
  domain: string;
  flipbookId: string;
  ownerId: string;
  status: string;
  cnameTarget: string;
  createdAt: string;
}

export interface SubscriptionRecord {
  id: string;
  planTier: string;
  interval: string;
  status: string;
  razorpaySubscriptionId: string | null;
  currentPeriodEnd: string | null;
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export class PlatformRepo {
  async createConversionJob(
    db: PgExecutor,
    input: {
      flipbookId: string;
      userId: string;
      orgId?: string;
      r2SourceKey: string;
      r2Prefix: string;
    }
  ): Promise<ConversionJob> {
    const id = newUUIDv4();
    const now = new Date().toISOString();
    const orgId = input.orgId && isUUID(input.orgId) ? input.orgId : null;
    try {
      await db`
        INSERT INTO public.conversion_jobs (
          id, flipbook_id, user_id, org_id, workspace_id, r2_source_key, status, progress, created_at, updated_at
        ) VALUES (
          ${id}::uuid, ${input.flipbookId}::uuid, ${input.userId}, ${orgId}::uuid,
          COALESCE(
            ${orgId}::uuid,
            (SELECT workspace_id FROM public.flipbooks WHERE id = ${input.flipbookId}::uuid LIMIT 1)
          ),
          ${input.r2SourceKey}, 'queued', 5, ${now}::timestamptz, ${now}::timestamptz
        )
      `;
      return {
        id,
        flipbookId: input.flipbookId,
        userId: input.userId,
        orgId: input.orgId ?? '',
        r2SourceKey: input.r2SourceKey,
        r2Prefix: input.r2Prefix,
        status: 'queued',
        progress: 5,
        createdAt: now,
        updatedAt: now
      };
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async getConversionJobForUser(
    db: PgExecutor,
    jobId: string,
    userId: string
  ): Promise<ConversionJob> {
    if (!isUUID(jobId)) throw notFound('Conversion job not found.');
    try {
      const rows = (await db`
        SELECT id::text AS id, flipbook_id::text AS flipbook_id, user_id,
               COALESCE(org_id::text, '') AS org_id, r2_source_key, status, progress,
               manifest_url, error, created_at, updated_at
        FROM public.conversion_jobs
        WHERE id = ${jobId}::uuid AND user_id = ${userId}
        LIMIT 1
      `) as unknown as Array<{
        id: string;
        flipbook_id: string;
        user_id: string;
        org_id: string;
        r2_source_key: string;
        status: string;
        progress: number;
        manifest_url: string | null;
        error: string | null;
        created_at: Date | string;
        updated_at: Date | string;
      }>;
      const row = rows[0];
      if (!row) throw notFound('Conversion job not found.');
      return {
        id: row.id,
        flipbookId: row.flipbook_id,
        userId: row.user_id,
        orgId: row.org_id,
        r2SourceKey: row.r2_source_key,
        r2Prefix: `flipbooks/${row.flipbook_id}/`,
        status: row.status,
        progress: Number(row.progress ?? 0),
        manifestUrl: row.manifest_url,
        error: row.error,
        createdAt: toIso(row.created_at),
        updatedAt: toIso(row.updated_at)
      };
    } catch (err) {
      throw mapPostgresError(err, 'Conversion job not found.');
    }
  }

  async markConversionJobFailed(db: PgExecutor, jobId: string, message: string): Promise<void> {
    try {
      await db`
        UPDATE public.conversion_jobs
        SET status = 'failed', error = ${message}, updated_at = now()
        WHERE id = ${jobId}::uuid
      `;
    } catch {
      return;
    }
  }

  async insertAnalyticsEvent(
    db: PgExecutor,
    input: {
      flipbookId: string;
      eventType: string;
      pageNumber: number;
      deviceType: string;
    }
  ): Promise<string> {
    const id = newUUIDv4();
    try {
      await db`
        INSERT INTO public.analytics_events (id, flipbook_id, event_type, page_number, device_type)
        VALUES (${id}::uuid, ${input.flipbookId}::uuid, ${input.eventType}, ${input.pageNumber}, ${input.deviceType})
        ON CONFLICT (id) DO NOTHING
      `;
      return id;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async getFlipbookAnalytics(
    db: PgExecutor,
    flipbookId: string
  ): Promise<{
    flipbookId: string;
    totalViews: number;
    totalEvents: number;
    deviceCounts: { desktop: number; mobile: number; tablet: number };
  }> {
    try {
      const viewRows = (await db`
        SELECT COALESCE(views_count, views, 0)::int AS views_count
        FROM public.flipbooks
        WHERE id = ${flipbookId}::uuid AND deleted_at IS NULL
        LIMIT 1
      `) as unknown as Array<{ views_count: number }>;
      const totalViews = Number(viewRows[0]?.views_count ?? 0);

      const devRows = (await db`
        SELECT COALESCE(device_type, 'desktop') AS device_type, COUNT(*)::int AS cnt
        FROM public.analytics_events
        WHERE flipbook_id = ${flipbookId}::uuid
        GROUP BY device_type
      `) as unknown as Array<{ device_type: string; cnt: number }>;

      const deviceCounts = { desktop: 0, mobile: 0, tablet: 0 };
      let totalEvents = 0;
      for (const row of devRows) {
        const count = Number(row.cnt ?? 0);
        totalEvents += count;
        if (row.device_type === 'mobile') deviceCounts.mobile += count;
        else if (row.device_type === 'tablet') deviceCounts.tablet += count;
        else deviceCounts.desktop += count;
      }
      if (totalEvents === 0 && totalViews > 0) {
        deviceCounts.desktop = totalViews;
        totalEvents = totalViews;
      }

      return { flipbookId, totalViews, totalEvents, deviceCounts };
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async listDeveloperKeys(db: PgExecutor, ownerId: string): Promise<DeveloperApiKey[]> {
    try {
      const rows = (await db`
        SELECT id::text AS id, name, key_prefix, scopes, created_at
        FROM public.developer_api_keys
        WHERE owner_id = ${ownerId} AND revoked_at IS NULL
        ORDER BY created_at DESC
      `) as unknown as Array<{
        id: string;
        name: string;
        key_prefix: string;
        scopes: string[] | null;
        created_at: Date | string;
      }>;
      return rows.map((r) => ({
        id: r.id,
        name: r.name,
        keyPrefix: r.key_prefix,
        scopes: Array.isArray(r.scopes) ? r.scopes : [],
        createdAt: toIso(r.created_at)
      }));
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async createDeveloperKey(
    db: PgExecutor,
    ownerId: string,
    workspaceId: string,
    name: string,
    scopes: string[]
  ): Promise<{ id: string; name: string; apiKey: string; prefix: string; scopes: string[]; createdAt: string }> {
    const id = newUUIDv4();
    const rawKey = `fv_live_${randomHex(20)}`;
    const prefix = rawKey.slice(0, 12);
    const keyHash = await sha256Hex(rawKey);
    const wsId = workspaceId && isUUID(workspaceId) ? workspaceId : null;
    const now = new Date().toISOString();
    try {
      await db`
        INSERT INTO public.developer_api_keys (
          id, workspace_id, owner_id, created_by, name, key_prefix, key_hash, scopes, created_at
        ) VALUES (
          ${id}::uuid,
          COALESCE(
            ${wsId}::uuid,
            (SELECT id FROM public.workspaces WHERE owner_user_id = ${ownerId} AND type = 'personal' AND deleted_at IS NULL LIMIT 1)
          ),
          ${ownerId}, ${ownerId}, ${name}, ${prefix}, ${keyHash}, ${toPgTextArray(scopes)}::text[], ${now}::timestamptz
        )
      `;
      return { id, name, apiKey: rawKey, prefix, scopes, createdAt: now };
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async deleteDeveloperKey(db: PgExecutor, ownerId: string, keyId: string): Promise<string | null> {
    if (!isUUID(keyId)) return null;
    try {
      const rows = (await db`
        UPDATE public.developer_api_keys
        SET revoked_at = now(), revoked_by = ${ownerId}
        WHERE id = ${keyId}::uuid AND owner_id = ${ownerId} AND revoked_at IS NULL
        RETURNING key_hash
      `) as unknown as Array<{ key_hash: string }>;
      return rows[0]?.key_hash ?? null;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async rotateDeveloperKey(
    db: PgExecutor,
    ownerId: string,
    workspaceId: string,
    keyId: string
  ): Promise<{
    oldKeyHash: string;
    created: { id: string; name: string; apiKey: string; prefix: string; scopes: string[]; createdAt: string };
  }> {
    if (!isUUID(keyId)) throw notFound('API key not found.');
    try {
      const revoked = (await db`
        UPDATE public.developer_api_keys
        SET revoked_at = now(), revoked_by = ${ownerId}
        WHERE id = ${keyId}::uuid AND owner_id = ${ownerId} AND revoked_at IS NULL
        RETURNING key_hash, name, scopes, workspace_id::text AS workspace_id
      `) as unknown as Array<{
        key_hash: string;
        name: string;
        scopes: string[] | null;
        workspace_id: string | null;
      }>;
      const old = revoked[0];
      if (!old) throw notFound('API key not found.');
      const nextScopes = Array.isArray(old.scopes) && old.scopes.length > 0 ? old.scopes : ['flipbooks:read'];
      const targetWs = old.workspace_id || workspaceId;
      const created = await this.createDeveloperKey(db, ownerId, targetWs, old.name, nextScopes);
      return { oldKeyHash: old.key_hash, created };
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async listDeveloperWebhooks(db: PgExecutor, ownerId: string): Promise<DeveloperWebhook[]> {
    try {
      const rows = (await db`
        SELECT id::text AS id, url, events, active, created_at
        FROM public.developer_webhooks
        WHERE owner_id = ${ownerId} AND active = true
        ORDER BY created_at DESC
      `) as unknown as Array<{
        id: string;
        url: string;
        events: string[] | null;
        active: boolean;
        created_at: Date | string;
      }>;
      return rows.map((r) => ({
        id: r.id,
        url: r.url,
        events: Array.isArray(r.events) ? r.events : [],
        active: Boolean(r.active),
        createdAt: toIso(r.created_at)
      }));
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async createDeveloperWebhook(
    db: PgExecutor,
    ownerId: string,
    workspaceId: string,
    url: string,
    events: string[]
  ): Promise<{ webhook: DeveloperWebhook & { secret: string } }> {
    const id = newUUIDv4();
    const rawSecret = `whsec_${randomHex(16)}`;
    const secretHash = await sha256Hex(rawSecret);
    const wsId = workspaceId && isUUID(workspaceId) ? workspaceId : null;
    const now = new Date().toISOString();
    try {
      await db`
        INSERT INTO public.developer_webhooks (
          id, workspace_id, owner_id, url, events, secret_hash, active, created_at
        ) VALUES (
          ${id}::uuid,
          COALESCE(
            ${wsId}::uuid,
            (SELECT id FROM public.workspaces WHERE owner_user_id = ${ownerId} AND type = 'personal' AND deleted_at IS NULL LIMIT 1)
          ),
          ${ownerId}, ${url}, ${toPgTextArray(events)}::text[], ${secretHash}, true, ${now}::timestamptz
        )
      `;
      return {
        webhook: { id, url, events, active: true, secret: rawSecret, createdAt: now }
      };
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async deleteDeveloperWebhook(db: PgExecutor, ownerId: string, webhookId: string): Promise<void> {
    if (!isUUID(webhookId)) return;
    try {
      await db`
        DELETE FROM public.developer_webhooks
        WHERE id = ${webhookId}::uuid AND owner_id = ${ownerId}
      `;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async resolveCustomDomain(db: PgExecutor, domain: string): Promise<string | null> {
    try {
      const rows = (await db`
        SELECT flipbook_id::text AS flipbook_id
        FROM public.custom_domains
        WHERE lower(domain) = lower(${domain})
        LIMIT 1
      `) as unknown as Array<{ flipbook_id: string }>;
      return rows[0]?.flipbook_id ?? null;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async addCustomDomain(
    db: PgExecutor,
    ownerId: string,
    flipbookId: string,
    domain: string
  ): Promise<CustomDomainRecord> {
    const id = newUUIDv4();
    const cleanDomain = domain.trim().toLowerCase();
    const now = new Date().toISOString();
    try {
      const rows = (await db`
        INSERT INTO public.custom_domains (id, domain, flipbook_id, workspace_id, owner_id, status, cname_target, created_at)
        VALUES (
          ${id}::uuid, ${cleanDomain}, ${flipbookId}::uuid,
          (SELECT workspace_id FROM public.flipbooks WHERE id = ${flipbookId}::uuid LIMIT 1),
          ${ownerId}, 'pending', 'domains.flipverse.app', ${now}::timestamptz
        )
        ON CONFLICT (domain) DO UPDATE SET
          flipbook_id = EXCLUDED.flipbook_id
        WHERE public.custom_domains.owner_id = ${ownerId}
        RETURNING id::text AS id, domain, flipbook_id::text AS flipbook_id, owner_id, status, cname_target, created_at
      `) as unknown as Array<{
        id: string;
        domain: string;
        flipbook_id: string;
        owner_id: string;
        status: string;
        cname_target: string;
        created_at: Date | string;
      }>;
      const row = rows[0];
      if (!row) throw badRequest('Custom domain is already registered by another account.');
      return {
        id: row.id,
        domain: row.domain,
        flipbookId: row.flipbook_id,
        ownerId: row.owner_id,
        status: row.status,
        cnameTarget: row.cname_target,
        createdAt: toIso(row.created_at)
      };
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async listFlipbookCustomDomains(
    db: PgExecutor,
    ownerId: string,
    flipbookId: string
  ): Promise<CustomDomainRecord[]> {
    try {
      const rows = (await db`
        SELECT id::text AS id, domain, flipbook_id::text AS flipbook_id, owner_id, status, cname_target, created_at
        FROM public.custom_domains
        WHERE flipbook_id = ${flipbookId}::uuid AND owner_id = ${ownerId}
        ORDER BY created_at DESC
      `) as unknown as Array<{
        id: string;
        domain: string;
        flipbook_id: string;
        owner_id: string;
        status: string;
        cname_target: string;
        created_at: Date | string;
      }>;
      return rows.map((r) => ({
        id: r.id,
        domain: r.domain,
        flipbookId: r.flipbook_id,
        ownerId: r.owner_id,
        status: r.status,
        cnameTarget: r.cname_target,
        createdAt: toIso(r.created_at)
      }));
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async getCustomDomainStatus(
    db: PgExecutor,
    ownerId: string,
    domain: string
  ): Promise<CustomDomainRecord> {
    try {
      const rows = (await db`
        SELECT id::text AS id, domain, flipbook_id::text AS flipbook_id, owner_id, status, cname_target, created_at
        FROM public.custom_domains
        WHERE lower(domain) = lower(${domain}) AND owner_id = ${ownerId}
        LIMIT 1
      `) as unknown as Array<{
        id: string;
        domain: string;
        flipbook_id: string;
        owner_id: string;
        status: string;
        cname_target: string;
        created_at: Date | string;
      }>;
      const row = rows[0];
      if (!row) throw notFound('Custom domain not found.');
      return {
        id: row.id,
        domain: row.domain,
        flipbookId: row.flipbook_id,
        ownerId: row.owner_id,
        status: row.status,
        cnameTarget: row.cname_target,
        createdAt: toIso(row.created_at)
      };
    } catch (err) {
      throw mapPostgresError(err, 'Custom domain not found.');
    }
  }

  async deleteCustomDomain(db: PgExecutor, ownerId: string, domain: string): Promise<void> {
    try {
      await db`
        DELETE FROM public.custom_domains
        WHERE lower(domain) = lower(${domain}) AND owner_id = ${ownerId}
      `;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async getBillingOverview(
    db: PgExecutor,
    userId: string
  ): Promise<{
    plan: string;
    billingStatus: string;
    billingCycle: string;
    subscription: SubscriptionRecord | null;
    ebooksCount: number;
    storageBytes: number;
    dailySharesUsed: number;
    dailyShareLimit: number | null;
    maxLifetimeEbooks: number | null;
    storageLimitBytes: number;
  }> {
    try {
      const profileRows = (await db`
        SELECT
          COALESCE(p.plan_tier, 'free') AS plan_tier,
          COALESCE(p.billing_status, 'free') AS billing_status,
          COALESCE((SELECT COUNT(*)::int FROM public.flipbooks f WHERE f.user_id = ${userId} AND f.deleted_at IS NULL), 0) AS ebooks_count,
          COALESCE((SELECT SUM(f.size_bytes)::bigint FROM public.flipbooks f WHERE f.user_id = ${userId} AND f.deleted_at IS NULL), 0) AS storage_bytes
        FROM public.profiles p
        WHERE p.id = ${userId}
        LIMIT 1
      `) as unknown as Array<{
        plan_tier: string;
        billing_status: string;
        ebooks_count: number;
        storage_bytes: string | number;
      }>;
      const shareRows = (await db`
        SELECT COUNT(*)::int AS cnt
        FROM public.share_links
        WHERE created_by = ${userId}
          AND created_at >= date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
      `) as unknown as Array<{ cnt: number }>;
      const subRows = (await db`
        SELECT id::text AS id, plan_tier, interval, status, razorpay_subscription_id, current_period_end
        FROM public.subscriptions
        WHERE user_id = ${userId}
        ORDER BY updated_at DESC
        LIMIT 1
      `) as unknown as Array<{
        id: string;
        plan_tier: string;
        interval: string;
        status: string;
        razorpay_subscription_id: string | null;
        current_period_end: Date | string | null;
      }>;

      const plan = profileRows[0]?.plan_tier ?? 'free';
      const billingStatus = profileRows[0]?.billing_status ?? 'free';
      const sub = subRows[0]
        ? {
            id: subRows[0].id,
            planTier: subRows[0].plan_tier,
            interval: subRows[0].interval,
            status: subRows[0].status,
            razorpaySubscriptionId: subRows[0].razorpay_subscription_id,
            currentPeriodEnd: subRows[0].current_period_end
              ? toIso(subRows[0].current_period_end)
              : null
          }
        : null;

      let maxLifetimeEbooks: number | null = 3;
      let dailyShareLimit: number | null = 0;
      let storageLimitBytes = 1024 * 1024 * 1024;
      if (plan === 'standard') {
        maxLifetimeEbooks = null;
        dailyShareLimit = STANDARD_DAILY_SHARE_LIMIT;
        storageLimitBytes = 25 * 1024 * 1024 * 1024;
      } else if (plan === 'enterprise') {
        maxLifetimeEbooks = null;
        dailyShareLimit = null;
        storageLimitBytes = 250 * 1024 * 1024 * 1024;
      }

      return {
        plan,
        billingStatus,
        billingCycle: sub?.interval === 'month' ? 'monthly' : 'annual',
        subscription: sub,
        ebooksCount: Number(profileRows[0]?.ebooks_count ?? 0),
        storageBytes: Number(profileRows[0]?.storage_bytes ?? 0),
        dailySharesUsed: Number(shareRows[0]?.cnt ?? 0),
        dailyShareLimit,
        maxLifetimeEbooks,
        storageLimitBytes
      };
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async recordSubscription(
    db: PgExecutor,
    input: {
      userId: string;
      planTier: string;
      interval: string;
      status: string;
      razorpaySubscriptionId: string;
    }
  ): Promise<void> {
    try {
      await db`
        INSERT INTO public.subscriptions (
          id, user_id, plan_tier, interval, status, razorpay_subscription_id, updated_at
        ) VALUES (
          ${newUUIDv4()}::uuid, ${input.userId}, ${input.planTier}, ${input.interval},
          ${input.status}, ${input.razorpaySubscriptionId}, now()
        )
        ON CONFLICT (razorpay_subscription_id) DO UPDATE SET
          plan_tier = EXCLUDED.plan_tier,
          interval = EXCLUDED.interval,
          status = EXCLUDED.status,
          updated_at = now()
      `;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async getActiveSubscription(db: PgExecutor, userId: string): Promise<SubscriptionRecord | null> {
    try {
      const rows = (await db`
        SELECT id::text AS id, plan_tier, interval, status, razorpay_subscription_id, current_period_end
        FROM public.subscriptions
        WHERE user_id = ${userId} AND status IN ('active', 'authenticated', 'created')
        ORDER BY updated_at DESC
        LIMIT 1
      `) as unknown as Array<{
        id: string;
        plan_tier: string;
        interval: string;
        status: string;
        razorpay_subscription_id: string | null;
        current_period_end: Date | string | null;
      }>;
      const row = rows[0];
      if (!row) return null;
      return {
        id: row.id,
        planTier: row.plan_tier,
        interval: row.interval,
        status: row.status,
        razorpaySubscriptionId: row.razorpay_subscription_id,
        currentPeriodEnd: row.current_period_end ? toIso(row.current_period_end) : null
      };
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async updatePlanFromSubscription(
    db: PgExecutor,
    userId: string,
    subscriptionId: string,
    planTier: string,
    role: string,
    billingStatus: string
  ): Promise<void> {
    try {
      await db`
        UPDATE public.subscriptions
        SET status = ${billingStatus}, plan_tier = ${planTier}, updated_at = now()
        WHERE user_id = ${userId} AND razorpay_subscription_id = ${subscriptionId}
      `;
      await db`
        UPDATE public.profiles
        SET plan_tier = ${planTier}, role = ${role}, billing_status = ${billingStatus}, updated_at = now()
        WHERE id = ${userId}
      `;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async getRazorpayPlanId(
    db: PgExecutor,
    planSlug: string,
    interval: string
  ): Promise<string | null> {
    try {
      const rows = (await db`
        SELECT razorpay_plan_monthly, razorpay_plan_annual
        FROM public.plans
        WHERE slug = ${planSlug}
        LIMIT 1
      `) as unknown as Array<{
        razorpay_plan_monthly: string | null;
        razorpay_plan_annual: string | null;
      }>;
      const row = rows[0];
      if (!row) return null;
      return interval === 'annual' ? row.razorpay_plan_annual : row.razorpay_plan_monthly;
    } catch {
      return null;
    }
  }

  async markSubscriptionCancelled(
    db: PgExecutor,
    userId: string,
    razorpaySubscriptionId: string | null,
    immediate: boolean
  ): Promise<void> {
    try {
      if (razorpaySubscriptionId) {
        await db`
          UPDATE public.subscriptions
          SET status = ${immediate ? 'cancelled' : 'active'}, updated_at = now()
          WHERE user_id = ${userId} AND razorpay_subscription_id = ${razorpaySubscriptionId}
        `;
      }
      if (immediate) {
        await db`
          UPDATE public.profiles
          SET plan_tier = 'free', role = 'viewer', billing_status = 'cancelled', updated_at = now()
          WHERE id = ${userId}
        `;
      } else {
        await db`
          UPDATE public.profiles
          SET billing_status = 'cancelled', updated_at = now()
          WHERE id = ${userId}
        `;
      }
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
}
