import type { Context } from 'hono';
import { z } from 'zod';
import { ErrorCodes } from '../../apperr/codes';
import { AppError, badRequest, forbidden, notFound, serviceUnavailable, validationError } from '../../apperr/error';
import { FREE_DAILY_SHARE_LIMIT, STANDARD_DAILY_SHARE_LIMIT } from '../../domain/user';
import { deleteEdgeCacheKey, readEdgeCacheJson, writeEdgeCacheJson } from '../../platform/cache/edgeCache';
import { requireAuthIdentity } from '../../platform/clerk/verifier';
import { withWorkspaceTx } from '../../platform/postgres/tx';
import { FlipbookRepo } from '../../repository/flipbookRepo';
import { PlatformRepo } from '../../repository/platformRepo';
import { invalidateUserAuthCache } from '../../service/authService';
import { constantTimeEqual, hmacSignHex, isUUID, validateOutboundUrl } from '../../util/crypto';
import { scheduleBackground, type AppEnv } from '../context';
import { invalidateApiKeyCache } from '../middleware/apiKeyAuth';
import { decodeJson } from '../httpx/decode';
import { writeJson, writeNoContent } from '../httpx/respond';

const platformRepo = new PlatformRepo();
const flipbookRepo = new FlipbookRepo();

const ALLOWED_ANALYTICS_EVENTS = new Set([
  'view',
  'page_turn',
  'download',
  'print',
  'share',
  'lead_submit',
  'ai_chat'
]);

const ALLOWED_WEBHOOK_EVENTS = new Set([
  'flipbook.created',
  'flipbook.published',
  'flipbook.deleted',
  'lead.captured',
  'share.unlocked'
]);

const analyticsSchema = z.object({
  flipbookId: z.string().default(''),
  event: z.string().optional().default('view'),
  pageNumber: z.number().int().optional().default(1),
  device: z.string().optional().default('desktop')
});

const billingVerifySchema = z.object({
  razorpay_payment_id: z.string().min(1),
  razorpay_subscription_id: z.string().min(1),
  razorpay_signature: z.string().min(1)
});

const billingPlanSchema = z.object({
  plan: z.enum(['standard', 'enterprise']),
  interval: z.enum(['monthly', 'annual']).optional().default('monthly')
});

const billingCancelSchema = z.object({
  cancelAtCycleEnd: z.boolean().optional().default(true)
});

const createKeySchema = z.object({
  name: z.string().min(1),
  scopes: z.array(z.string()).optional()
});

const createWebhookSchema = z.object({
  url: z.string().min(1),
  events: z.array(z.string()).optional().default([])
});

const addDomainSchema = z.object({
  domain: z.string().min(1),
  flipbookId: z.string().min(1)
});

function defaultRoleForPlan(plan: string): string {
  if (plan === 'enterprise') return 'admin';
  if (plan === 'standard') return 'editor';
  return 'viewer';
}

function buildRazorpayAuthHeader(keyId: string, keySecret: string): string {
  return `Basic ${btoa(`${keyId}:${keySecret}`)}`;
}

async function runWorkersAi(
  c: Context<AppEnv>,
  messages: Array<{ role: string; content: string }>,
  maxTokens = 512
): Promise<string | null> {
  const cfg = c.get('config');
  const ai = c.env.AI;
  if (ai) {
    try {
      const options = cfg.aiGatewayId ? { gateway: { id: cfg.aiGatewayId } } : undefined;
      const result = (await ai.run(
        '@cf/meta/llama-3-8b-instruct',
        {
          messages,
          max_tokens: maxTokens,
          temperature: 0.2
        },
        options
      )) as { response?: string };
      const text = typeof result?.response === 'string' ? result.response.trim() : '';
      return text || null;
    } catch {
      return null;
    }
  }

  if (!cfg.cloudflareAccountId || !cfg.cloudflareApiToken) return null;
  try {
    const endpoint = `https://api.cloudflare.com/client/v4/accounts/${cfg.cloudflareAccountId}/ai/run/@cf/meta/llama-3-8b-instruct`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.cloudflareApiToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ messages, max_tokens: maxTokens, temperature: 0.2 })
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { result?: { response?: string } };
    const text = typeof data?.result?.response === 'string' ? data.result.response.trim() : '';
    return text || null;
  } catch {
    return null;
  }
}

export function handleGetPlans(c: Context<AppEnv>): Response {
  c.header('Cache-Control', 'public, max-age=300, stale-while-revalidate=600');
  return writeJson(c, 200, {
    free: {
      tier: 'free',
      name: 'Free',
      priceMonthly: 0,
      priceAnnual: 0,
      flipbookLimit: 3,
      dailyShareLimit: FREE_DAILY_SHARE_LIMIT,
      storageLimitMB: 1024,
      maxCollections: 5,
      maxCategories: 10,
      maxMediaAssets: 50,
      maxLeadsPerBook: 50,
      analyticsRetentionDays: 7,
      dailyAiRequests: 5,
      canEmbed: true,
      maxEmbedOrigins: 3,
      removeWatermark: false,
      customLogo: true,
      passwordProtection: true,
      analytics: true,
      leadCapture: true,
      customDomain: false
    },
    standard: {
      tier: 'standard',
      name: 'Standard',
      priceMonthly: 19,
      priceAnnual: 15,
      flipbookLimit: -1,
      dailyShareLimit: STANDARD_DAILY_SHARE_LIMIT,
      storageLimitMB: 25600,
      removeWatermark: true,
      customLogo: true,
      passwordProtection: true,
      analytics: true,
      leadCapture: false,
      customDomain: false
    },
    enterprise: {
      tier: 'enterprise',
      name: 'Enterprise',
      priceMonthly: 49,
      priceAnnual: 39,
      flipbookLimit: -1,
      dailyShareLimit: null,
      storageLimitMB: 256000,
      removeWatermark: true,
      customLogo: true,
      passwordProtection: true,
      analytics: true,
      leadCapture: true,
      customDomain: true
    }
  });
}

export async function handleEnqueueConversion(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const cfg = c.get('config');
  const idOrSlug = (c.req.param('id') ?? '').trim();
  const raw = (await decodeJson(c.req.raw, cfg.maxBodyBytes, true)) as {
    orgId?: string;
    r2SourceKey?: string;
  };
  if (cfg.workerEnqueueUrl) {
    try {
      validateOutboundUrl(cfg.workerEnqueueUrl, cfg.env === 'production');
    } catch {
      throw badRequest('Invalid worker enqueue URL configuration.');
    }
  }

  const job = await withWorkspaceTx(c.get('getSql')(), { userId: identity.clerkUserId }, async (tx) => {
    const bookId = await flipbookRepo.verifyOwnerId(tx, idOrSlug, identity.clerkUserId);
    const r2Prefix = `flipbooks/${bookId}/`;
    const created = await platformRepo.createConversionJob(tx, {
      flipbookId: bookId,
      userId: identity.clerkUserId,
      orgId: (raw.orgId ?? '').trim(),
      r2SourceKey: (raw.r2SourceKey ?? '').trim(),
      r2Prefix
    });
    return created;
  });

  if (cfg.workerEnqueueUrl) {
    const payload = {
      jobId: job.id,
      flipbookId: job.flipbookId,
      userId: job.userId,
      orgId: job.orgId || undefined,
      r2SourceKey: job.r2SourceKey,
      r2_prefix: job.r2Prefix
    };
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (cfg.workerSharedSecret) headers['x-worker-secret'] = cfg.workerSharedSecret;
    let res: Response;
    try {
      res = await fetch(cfg.workerEnqueueUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        redirect: 'error'
      });
    } catch {
      await withWorkspaceTx(c.get('getSql')(), { userId: identity.clerkUserId }, (tx) =>
        platformRepo.markConversionJobFailed(tx, job.id, 'Failed to reach PDF worker.')
      ).catch(() => undefined);
      throw new AppError({
        status: 502,
        code: ErrorCodes.ServiceUnavailable,
        message: 'Failed to enqueue conversion job.'
      });
    }
    if (res.status >= 400) {
      await withWorkspaceTx(c.get('getSql')(), { userId: identity.clerkUserId }, (tx) =>
        platformRepo.markConversionJobFailed(tx, job.id, `Worker returned ${res.status}`)
      ).catch(() => undefined);
      throw new AppError({
        status: 502,
        code: ErrorCodes.ServiceUnavailable,
        message: 'Worker rejected conversion job.'
      });
    }
  }

  return writeJson(c, 202, { job });
}

export async function handleGetJobStatus(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const jobId = (c.req.param('jobId') ?? '').trim();
  const job = await withWorkspaceTx(c.get('getSql')(), { userId: identity.clerkUserId }, (tx) =>
    platformRepo.getConversionJobForUser(tx, jobId, identity.clerkUserId)
  );
  return writeJson(c, 200, { job });
}

export async function handleAnalyticsIngest(c: Context<AppEnv>): Promise<Response> {
  const raw = await decodeJson(c.req.raw, c.get('config').maxBodyBytes, false);
  const parsed = analyticsSchema.safeParse(raw);
  if (!parsed.success || !isUUID(parsed.data.flipbookId)) {
    throw badRequest('valid flipbookId UUID is required.');
  }
  const eventType = parsed.data.event || 'view';
  if (!ALLOWED_ANALYTICS_EVENTS.has(eventType)) {
    throw badRequest('invalid analytics event type.');
  }
  const pageNumber = parsed.data.pageNumber >= 1 ? parsed.data.pageNumber : 1;
  const deviceRaw = parsed.data.device || 'desktop';
  const deviceType =
    deviceRaw === 'mobile' || deviceRaw === 'tablet' ? deviceRaw : 'desktop';
  const identity = c.get('identity');

  await withWorkspaceTx(c.get('getSql')(), { userId: identity?.clerkUserId ?? '' }, async (tx) => {
    if (!identity?.clerkUserId) {
      const fb = await flipbookRepo.getByIdOrSlug(tx, parsed.data.flipbookId);
      if (fb.visibility === 'private' || fb.publishStatus === 'draft') {
        throw notFound('Flipbook not found.');
      }
    }
    await platformRepo.insertAnalyticsEvent(tx, {
      flipbookId: parsed.data.flipbookId,
      eventType,
      pageNumber,
      deviceType
    });
  });

  return writeJson(c, 202, { queued: true, persisted: true });
}

export async function handleAnalyticsFlush(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  if (!c.get('config').adminUserIds.includes(identity.clerkUserId)) {
    throw forbidden(ErrorCodes.Forbidden, 'Admin privileges required to flush analytics batches.');
  }
  return writeJson(c, 200, { flushed: 0, mode: 'direct_persist' });
}

export async function handleGetFlipbookAnalytics(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const idOrSlug = (c.req.param('id') ?? '').trim();
  const data = await withWorkspaceTx(c.get('getSql')(), { userId: identity.clerkUserId }, async (tx) => {
    const bookId = await flipbookRepo.verifyOwnerId(tx, idOrSlug, identity.clerkUserId);
    return platformRepo.getFlipbookAnalytics(tx, bookId);
  });
  return writeJson(c, 200, data);
}

export async function handleAiSummary(c: Context<AppEnv>): Promise<Response> {
  const idOrSlug = (c.req.param('id') ?? '').trim();
  const identity = c.get('identity');
  const fb = await withWorkspaceTx(c.get('getSql')(), { userId: identity?.clerkUserId ?? '' }, async (tx) => {
    const book = await flipbookRepo.getByIdOrSlug(tx, idOrSlug);
    if (book.visibility !== 'public' && book.userId !== identity?.clerkUserId) {
      throw notFound('Flipbook not found.');
    }
    if (!book.allowAiAssistant && book.userId !== identity?.clerkUserId) {
      throw forbidden(ErrorCodes.Forbidden, 'AI assistant is disabled for this publication.');
    }
    return book;
  });

  const cacheKey = `${fb.id}:v${Math.max(1, fb.version)}`;
  const cachedSummary = await readEdgeCacheJson<Record<string, unknown>>('ai_summary', cacheKey);
  if (cachedSummary) {
    c.header('Cache-Control', 'public, max-age=3600, stale-while-revalidate=7200');
    return writeJson(c, 200, cachedSummary);
  }

  const raw = await runWorkersAi(
    c,
    [
      {
        role: 'system',
        content: 'Respond ONLY with valid JSON: {"summary":"...","keyTakeaways":["..."],"readingTimeMinutes":2}'
      },
      { role: 'user', content: `${fb.title}\n${fb.description ?? ''}` }
    ],
    512
  );
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (parsed && parsed.summary) {
        scheduleBackground(c, writeEdgeCacheJson('ai_summary', cacheKey, parsed, 3600, 7200));
        c.header('Cache-Control', 'public, max-age=3600, stale-while-revalidate=7200');
        return writeJson(c, 200, parsed);
      }
    } catch {
      const fallback = {
        summary: raw,
        keyTakeaways: ['Interactive digital flipbook', `${fb.pages.length} pages`],
        readingTimeMinutes: 1
      };
      scheduleBackground(c, writeEdgeCacheJson('ai_summary', cacheKey, fallback, 3600, 7200));
      c.header('Cache-Control', 'public, max-age=3600, stale-while-revalidate=7200');
      return writeJson(c, 200, fallback);
    }
  }

  return writeJson(c, 200, {
    summary: `${fb.title} — ${fb.pages.length} page interactive flipbook.`,
    keyTakeaways: ['Interactive digital flipbook', `${fb.pages.length} pages`],
    readingTimeMinutes: 1
  });
}

export async function handleAiChat(c: Context<AppEnv>): Promise<Response> {
  const idOrSlug = (c.req.param('id') ?? '').trim();
  const identity = c.get('identity');
  const body = (await decodeJson(c.req.raw, c.get('config').maxBodyBytes, false)) as {
    question?: string;
  };
  const question = typeof body.question === 'string' ? body.question.trim() : '';
  if (!question) throw badRequest('question is required.');
  if (question.length > 1000) {
    throw validationError('Question must not exceed 1000 characters.', [
      { field: 'question', code: 'OUT_OF_RANGE', message: 'maximum 1000 characters' }
    ]);
  }

  const fb = await withWorkspaceTx(c.get('getSql')(), { userId: identity?.clerkUserId ?? '' }, async (tx) => {
    const book = await flipbookRepo.getByIdOrSlug(tx, idOrSlug);
    if (book.visibility !== 'public' && book.userId !== identity?.clerkUserId) {
      throw notFound('Flipbook not found.');
    }
    if (!book.allowAiAssistant && book.userId !== identity?.clerkUserId) {
      throw forbidden(ErrorCodes.Forbidden, 'AI assistant is disabled for this publication.');
    }
    return book;
  });

  const answer = await runWorkersAi(
    c,
    [
      { role: 'system', content: 'Answer concisely based on the publication.' },
      { role: 'user', content: `${fb.title}: ${question}` }
    ],
    600
  );
  if (answer) {
    return writeJson(c, 200, { answer, citations: [] });
  }
  return writeJson(c, 200, {
    answer: `AI assistant is currently unavailable for "${fb.title}".`,
    citations: []
  });
}

export async function handleListDeveloperKeys(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const keys = await withWorkspaceTx(c.get('getSql')(), { userId: identity.clerkUserId }, (tx) =>
    platformRepo.listDeveloperKeys(tx, identity.clerkUserId)
  );
  return writeJson(c, 200, { keys });
}

export async function handleCreateDeveloperKey(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const raw = await decodeJson(c.req.raw, c.get('config').maxBodyBytes, false);
  const parsed = createKeySchema.safeParse(raw);
  if (!parsed.success || !parsed.data.name.trim()) {
    throw badRequest('name is required.');
  }
  const scopes =
    parsed.data.scopes && parsed.data.scopes.length > 0
      ? parsed.data.scopes
      : ['flipbooks:read', 'flipbooks:write'];
  const workspaceId = (c.req.header('x-org-id') ?? '').trim();

  const created = await withWorkspaceTx(c.get('getSql')(), { userId: identity.clerkUserId }, (tx) =>
    platformRepo.createDeveloperKey(
      tx,
      identity.clerkUserId,
      workspaceId,
      parsed.data.name.trim(),
      scopes
    )
  );
  return writeJson(c, 201, created);
}

export async function handleDeleteDeveloperKey(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const keyId = (c.req.param('keyId') ?? '').trim();
  const revokedHash = await withWorkspaceTx(c.get('getSql')(), { userId: identity.clerkUserId }, (tx) =>
    platformRepo.deleteDeveloperKey(tx, identity.clerkUserId, keyId)
  );
  if (revokedHash) {
    await invalidateApiKeyCache(revokedHash);
  }
  return writeNoContent(c);
}

export async function handleRotateDeveloperKey(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const keyId = (c.req.param('keyId') ?? '').trim();
  const workspaceId = (c.req.header('x-workspace-id') ?? c.req.header('x-org-id') ?? '').trim();
  const { oldKeyHash, created } = await withWorkspaceTx(
    c.get('getSql')(),
    { userId: identity.clerkUserId, workspaceId: workspaceId || undefined },
    (tx) => platformRepo.rotateDeveloperKey(tx, identity.clerkUserId, workspaceId, keyId)
  );
  await invalidateApiKeyCache(oldKeyHash);
  return writeJson(c, 201, created);
}

export async function handleListDeveloperWebhooks(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const webhooks = await withWorkspaceTx(c.get('getSql')(), { userId: identity.clerkUserId }, (tx) =>
    platformRepo.listDeveloperWebhooks(tx, identity.clerkUserId)
  );
  return writeJson(c, 200, { webhooks });
}

export async function handleCreateDeveloperWebhook(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const cfg = c.get('config');
  const raw = await decodeJson(c.req.raw, cfg.maxBodyBytes, false);
  const parsed = createWebhookSchema.safeParse(raw);
  if (!parsed.success) throw badRequest('Invalid webhook payload.');
  try {
    validateOutboundUrl(parsed.data.url, cfg.env === 'production');
  } catch (err) {
    throw validationError('Invalid webhook URL.', [
      { field: 'url', code: 'INVALID_URL', message: err instanceof Error ? err.message : 'invalid URL' }
    ]);
  }
  for (const ev of parsed.data.events) {
    if (!ALLOWED_WEBHOOK_EVENTS.has(ev)) {
      throw validationError('Unsupported webhook event.', [
        { field: 'events', code: 'INVALID_OPTION', message: ev }
      ]);
    }
  }
  const workspaceId = (c.req.header('x-org-id') ?? '').trim();
  const created = await withWorkspaceTx(c.get('getSql')(), { userId: identity.clerkUserId }, (tx) =>
    platformRepo.createDeveloperWebhook(
      tx,
      identity.clerkUserId,
      workspaceId,
      parsed.data.url.trim(),
      parsed.data.events
    )
  );
  return writeJson(c, 201, created);
}

export async function handleDeleteDeveloperWebhook(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const webhookId = (c.req.param('webhookId') ?? '').trim();
  await withWorkspaceTx(c.get('getSql')(), { userId: identity.clerkUserId }, (tx) =>
    platformRepo.deleteDeveloperWebhook(tx, identity.clerkUserId, webhookId)
  );
  return writeNoContent(c);
}

export async function handleResolveCustomDomain(c: Context<AppEnv>): Promise<Response> {
  const domain = (c.req.query('domain') ?? '').trim().toLowerCase();
  if (!domain) throw badRequest('domain query parameter is required.');
  const cached = await readEdgeCacheJson<{ domain: string; flipbookId: string }>('cdom', domain);
  if (cached) {
    c.header('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
    return writeJson(c, 200, cached);
  }
  const flipbookId = await platformRepo.resolveCustomDomain(c.get('getSql')(), domain);
  if (!flipbookId) throw notFound('Custom domain not mapped.');
  const payload = { domain, flipbookId };
  scheduleBackground(c, writeEdgeCacheJson('cdom', domain, payload, 60, 300));
  c.header('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
  return writeJson(c, 200, payload);
}

export async function handleAddCustomDomain(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const raw = await decodeJson(c.req.raw, c.get('config').maxBodyBytes, false);
  const parsed = addDomainSchema.safeParse(raw);
  if (!parsed.success) throw badRequest('domain and flipbookId are required.');
  const dom = parsed.data.domain.trim().toLowerCase();

  const rec = await withWorkspaceTx(c.get('getSql')(), { userId: identity.clerkUserId }, async (tx) => {
    const bookId = await flipbookRepo.verifyOwnerId(tx, parsed.data.flipbookId, identity.clerkUserId);
    return platformRepo.addCustomDomain(tx, identity.clerkUserId, bookId, dom);
  });

  scheduleBackground(c, deleteEdgeCacheKey('cdom', dom));
  return writeJson(c, 201, rec);
}

export async function handleListFlipbookCustomDomains(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const idOrSlug = (c.req.param('id') ?? '').trim();
  const domains = await withWorkspaceTx(c.get('getSql')(), { userId: identity.clerkUserId }, async (tx) => {
    const bookId = await flipbookRepo.verifyOwnerId(tx, idOrSlug, identity.clerkUserId);
    return platformRepo.listFlipbookCustomDomains(tx, identity.clerkUserId, bookId);
  });
  return writeJson(c, 200, { domains });
}

export async function handleGetCustomDomainStatus(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const domain = (c.req.param('domain') ?? '').trim().toLowerCase();
  const rec = await withWorkspaceTx(c.get('getSql')(), { userId: identity.clerkUserId }, (tx) =>
    platformRepo.getCustomDomainStatus(tx, identity.clerkUserId, domain)
  );
  return writeJson(c, 200, rec);
}

export async function handleDeleteCustomDomain(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const domain = (c.req.param('domain') ?? '').trim().toLowerCase();
  await withWorkspaceTx(c.get('getSql')(), { userId: identity.clerkUserId }, (tx) =>
    platformRepo.deleteCustomDomain(tx, identity.clerkUserId, domain)
  );
  scheduleBackground(c, deleteEdgeCacheKey('cdom', domain));
  return writeNoContent(c);
}

export function handleGetBillingPlans(c: Context<AppEnv>): Response {
  c.header('Cache-Control', 'public, max-age=300, stale-while-revalidate=600');
  return writeJson(c, 200, {
    plans: [
      {
        slug: 'free',
        plan: 'free',
        name: 'Free',
        tagline: 'Try interactive 3D flipbooks',
        badgeText: null,
        isPopular: false,
        isActive: true,
        sortOrder: 1,
        currency: 'INR',
        monthlyPricePaise: 0,
        annualPricePaise: 0,
        annualDiscountPct: 0,
        priceMonthly: 0,
        priceAnnual: 0,
        priceInrMonthly: 0,
        priceInrAnnual: 0,
        defaultPaidRole: 'viewer',
        allowedRoles: ['viewer'],
        maxEbooksLifetime: 3,
        maxEbooksTotal: 3,
        canShareLinks: false,
        dailyShareLimit: 0,
        storageLimitMb: 1024,
        storageGb: 1,
        canCreateOrgs: false,
        removeWatermark: false,
        customBranding: false,
        passwordProtect: false,
        readerTelemetry: false,
        features: [
          { key: 'ebooks', category: 'Creation & Storage', label: '3 lifetime flipbooks', detail: 'Organize publications in up to 3-level folders and color categories', included: true },
          { key: 'storage', category: 'Creation & Storage', label: '1 GB Cloudflare R2 storage', detail: 'Encrypted cloud hosting for PDFs, covers, and page renders', included: true },
          { key: 'reader', category: 'Creation & Storage', label: 'Interactive 3D page-flip reader', detail: 'Single/double spread layout, thumbnail rail, zoom & fullscreen', included: true },
          { key: 'sharing', category: 'Sharing & Security', label: 'External share links & QR codes', detail: 'Requires Standard or Enterprise plan', included: false },
          { key: 'watermark', category: 'Branding & Analytics', label: 'Flipverse branding badge shown', detail: 'White-label watermark removal unlocks on Standard', included: false },
          { key: 'analytics', category: 'Branding & Analytics', label: 'Reader analytics & telemetry', detail: 'Track views, page turns, downloads & devices on Standard+', included: false },
          { key: 'orgs', category: 'Teams & Platform', label: 'Organizations, RBAC & embed domain locks', detail: 'Multi-member teams, roles & CSP locks on Enterprise', included: false }
        ]
      },
      {
        slug: 'standard',
        plan: 'standard',
        name: 'Standard',
        tagline: 'For creators, educators & growing publishers',
        badgeText: 'Most Popular',
        isPopular: true,
        popular: true,
        isActive: true,
        sortOrder: 2,
        currency: 'INR',
        monthlyPricePaise: 99900,
        annualPricePaise: 959000,
        annualDiscountPct: 20,
        priceMonthly: 19,
        priceAnnual: 15,
        priceInrMonthly: 999,
        priceInrAnnual: 9590,
        defaultPaidRole: 'editor',
        allowedRoles: ['editor', 'viewer'],
        maxEbooksLifetime: null,
        maxEbooksTotal: null,
        canShareLinks: true,
        dailyShareLimit: STANDARD_DAILY_SHARE_LIMIT,
        storageLimitMb: 25600,
        storageGb: 25,
        canCreateOrgs: false,
        removeWatermark: true,
        customBranding: true,
        passwordProtect: true,
        readerTelemetry: true,
        features: [
          { key: 'ebooks', category: 'Creation & Storage', label: 'Unlimited flipbooks & folders', detail: 'No lifetime creation limit across nested folders & categories', included: true },
          { key: 'storage', category: 'Creation & Storage', label: '25 GB Cloudflare R2 storage', detail: 'High-speed global R2 storage for PDFs, audio & custom assets', included: true },
          { key: 'studio', category: 'Creation & Storage', label: 'Full Editor Studio & hotspots', detail: 'Page spreads, video/audio/link hotspots, backgrounds & TOC', included: true },
          { key: 'sharing', category: 'Sharing & Security', label: '200 share link creations / UTC day', detail: 'Quota-free edits, token rotation, invite updates & revocations', included: true },
          { key: 'security', category: 'Sharing & Security', label: 'Passcode lock, invite-only & expiry', detail: '6+ char passcodes, email allowlists, max views, download & print gates', included: true },
          { key: 'qr_embed', category: 'Sharing & Security', label: 'Branded QR codes, chapters & embeds', detail: 'Export PNG/SVG QR codes, share chapter page ranges & responsive iframes', included: true },
          { key: 'branding', category: 'Branding & Analytics', label: 'Remove watermark & custom branding', detail: 'Custom logo, clickable link URL, backdrop gradients & background audio', included: true },
          { key: 'analytics', category: 'Branding & Analytics', label: 'Full reader telemetry & analytics', detail: 'Track views, page turns, downloads, prints & desktop/mobile breakdown', included: true },
          { key: 'ai_assist', category: 'Branding & Analytics', label: 'Workers AI summary & reader Q&A', detail: 'Optional AI reader assistant with instant publish-level toggle', included: true },
          { key: 'api', category: 'Teams & Platform', label: 'Personal API keys & webhooks', detail: 'Automate flipbook reads, writes & event webhooks', included: true },
          { key: 'orgs', category: 'Teams & Platform', label: 'Organization workspaces & domain locking', detail: 'Requires Enterprise plan for teams, org-only links & CSP allowlists', included: false }
        ]
      },
      {
        slug: 'enterprise',
        plan: 'enterprise',
        name: 'Enterprise',
        tagline: 'Scale with multi-member organizations, domain locking & governance',
        badgeText: null,
        isPopular: false,
        isActive: true,
        sortOrder: 3,
        currency: 'INR',
        monthlyPricePaise: 299900,
        annualPricePaise: 2879000,
        annualDiscountPct: 20,
        priceMonthly: 49,
        priceAnnual: 39,
        priceInrMonthly: 2999,
        priceInrAnnual: 28790,
        defaultPaidRole: 'admin',
        allowedRoles: ['admin', 'editor', 'viewer'],
        maxEbooksLifetime: null,
        maxEbooksTotal: null,
        canShareLinks: true,
        dailyShareLimit: null,
        storageLimitMb: 256000,
        storageGb: 250,
        canCreateOrgs: true,
        removeWatermark: true,
        customBranding: true,
        passwordProtect: true,
        readerTelemetry: true,
        features: [
          { key: 'ebooks', category: 'Creation & Storage', label: 'Unlimited flipbooks, chapters & media', detail: 'Everything in Standard across personal & organization workspaces', included: true },
          { key: 'storage', category: 'Creation & Storage', label: '250 GB Cloudflare R2 storage', detail: '10x expanded storage capacity for large multi-team catalogs', included: true },
          { key: 'sharing', category: 'Sharing & Security', label: 'Unlimited share links & QR actions', detail: 'Zero daily creation limits for books, chapters & folders', included: true },
          { key: 'org_only', category: 'Sharing & Security', label: 'Org-only links & embed domain lock', detail: 'Gate access to Clerk org members & lock iframes via CSP frame-ancestors', included: true },
          { key: 'domains', category: 'Branding & Analytics', label: 'Custom reader domains (CNAME)', detail: 'Host branded flipbooks directly under your organization domain', included: true },
          { key: 'leads', category: 'Branding & Analytics', label: 'Interactive lead capture & telemetry', detail: 'Collect reader leads, view full analytics & trigger GDPR data exports', included: true },
          { key: 'teams', category: 'Teams & Platform', label: 'Organizations & Admin/Editor/Viewer RBAC', detail: 'Invite members, assign roles, enforce seat caps & transfer admin ownership', included: true },
          { key: 'audit', category: 'Teams & Platform', label: 'Organization audit logs & API webhooks', detail: 'Track member invitations, role changes & developer automation', included: true }
        ]
      }
    ]
  });
}

export async function handleGetBillingOverview(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const overview = await withWorkspaceTx(c.get('getSql')(), { userId: identity.clerkUserId }, (tx) =>
    platformRepo.getBillingOverview(tx, identity.clerkUserId)
  );
  return writeJson(c, 200, {
    plan: overview.plan,
    billingStatus: overview.billingStatus,
    billingCycle: overview.billingCycle,
    subscription: overview.subscription,
    payments: [],
    razorpayKeyId: c.get('config').razorpayKeyId,
    quotas: {
      ebooksGeneratedCount: overview.ebooksCount,
      maxLifetimeEbooks: overview.maxLifetimeEbooks,
      dailySharesUsed: overview.dailySharesUsed,
      dailyShareLimit: overview.dailyShareLimit,
      storageUsedBytes: overview.storageBytes,
      storageLimitBytes: overview.storageLimitBytes
    }
  });
}

async function createRazorpaySubscription(
  c: Context<AppEnv>,
  plan: 'standard' | 'enterprise',
  interval: 'monthly' | 'annual',
  userId: string,
  email: string,
  name: string
): Promise<{
  subscriptionId: string;
  keyId: string;
  shortUrl: string | null;
  plan: 'standard' | 'enterprise';
  interval: 'monthly' | 'annual';
  userEmail: string;
  userName: string;
}> {
  const cfg = c.get('config');
  if (!cfg.razorpayKeyId || !cfg.razorpayKeySecret) {
    throw serviceUnavailable('Razorpay billing is not configured.');
  }
  const razorpayPlanId = await withWorkspaceTx(c.get('getSql')(), { userId }, (tx) =>
    platformRepo.getRazorpayPlanId(tx, plan, interval)
  );
  if (!razorpayPlanId) {
    throw serviceUnavailable(`Razorpay plan ID is not configured for ${plan} (${interval}).`);
  }
  const res = await fetch('https://api.razorpay.com/v1/subscriptions', {
    method: 'POST',
    headers: {
      Authorization: buildRazorpayAuthHeader(cfg.razorpayKeyId, cfg.razorpayKeySecret),
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      plan_id: razorpayPlanId,
      total_count: interval === 'annual' ? 10 : 120,
      customer_notify: 1,
      notes: { userId, plan, interval }
    })
  });
  if (!res.ok) {
    throw new AppError({
      status: 502,
      code: ErrorCodes.ServiceUnavailable,
      message: 'Failed to create Razorpay subscription.'
    });
  }
  const created = (await res.json()) as { id: string; short_url?: string };
  await withWorkspaceTx(c.get('getSql')(), { userId }, (tx) =>
    platformRepo.recordSubscription(tx, {
      userId,
      planTier: plan,
      interval: interval === 'annual' ? 'year' : 'month',
      status: 'created',
      razorpaySubscriptionId: created.id
    })
  );
  return {
    subscriptionId: created.id,
    keyId: cfg.razorpayKeyId,
    shortUrl: created.short_url ?? null,
    plan,
    interval,
    userEmail: email,
    userName: name
  };
}

export async function handleBillingSubscribe(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const raw = await decodeJson(c.req.raw, c.get('config').maxBodyBytes, false);
  const parsed = billingPlanSchema.safeParse(raw);
  if (!parsed.success) throw badRequest('Invalid subscription plan or interval.');
  const result = await createRazorpaySubscription(
    c,
    parsed.data.plan,
    parsed.data.interval,
    identity.clerkUserId,
    identity.email,
    identity.name
  );
  return writeJson(c, 201, result);
}

export async function handleBillingVerify(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const cfg = c.get('config');
  const raw = await decodeJson(c.req.raw, cfg.maxBodyBytes, false);
  const parsed = billingVerifySchema.safeParse(raw);
  if (!parsed.success) throw badRequest('Missing Razorpay verification fields.');
  if (!cfg.razorpayKeySecret) {
    throw serviceUnavailable('Razorpay secret is not configured.');
  }
  const expected = await hmacSignHex(
    `${parsed.data.razorpay_payment_id}|${parsed.data.razorpay_subscription_id}`,
    cfg.razorpayKeySecret
  );
  if (!constantTimeEqual(expected, parsed.data.razorpay_signature)) {
    throw badRequest('Invalid Razorpay payment signature.');
  }

  let plan = 'standard';
  let role = defaultRoleForPlan(plan);
  await withWorkspaceTx(c.get('getSql')(), { userId: identity.clerkUserId }, async (tx) => {
    const active = await platformRepo.getActiveSubscription(tx, identity.clerkUserId);
    if (active && active.razorpaySubscriptionId === parsed.data.razorpay_subscription_id) {
      plan = active.planTier;
    }
    role = defaultRoleForPlan(plan);
    await platformRepo.updatePlanFromSubscription(
      tx,
      identity.clerkUserId,
      parsed.data.razorpay_subscription_id,
      plan,
      role,
      'active'
    );
  });
  scheduleBackground(c, invalidateUserAuthCache(c.env.CACHE_KV, identity.clerkUserId));

  return writeJson(c, 200, {
    verified: true,
    plan,
    role,
    billingStatus: 'active',
    subscriptionId: parsed.data.razorpay_subscription_id
  });
}

export async function handleBillingChangePlan(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const cfg = c.get('config');
  const raw = await decodeJson(c.req.raw, cfg.maxBodyBytes, false);
  const parsed = billingPlanSchema.safeParse(raw);
  if (!parsed.success) throw badRequest('Invalid plan or interval.');

  const active = await withWorkspaceTx(c.get('getSql')(), { userId: identity.clerkUserId }, (tx) =>
    platformRepo.getActiveSubscription(tx, identity.clerkUserId)
  );
  if (!active || !active.razorpaySubscriptionId || !cfg.razorpayKeyId || !cfg.razorpayKeySecret) {
    const checkout = await createRazorpaySubscription(
      c,
      parsed.data.plan,
      parsed.data.interval,
      identity.clerkUserId,
      identity.email,
      identity.name
    );
    return writeJson(c, 200, {
      mode: 'checkout_required',
      reason: 'no_active_subscription',
      checkout
    });
  }

  const nextRazorpayPlanId = await withWorkspaceTx(c.get('getSql')(), { userId: identity.clerkUserId }, (tx) =>
    platformRepo.getRazorpayPlanId(tx, parsed.data.plan, parsed.data.interval)
  );
  if (!nextRazorpayPlanId) {
    throw serviceUnavailable(`Razorpay plan ID is not configured for ${parsed.data.plan}.`);
  }
  const res = await fetch(`https://api.razorpay.com/v1/subscriptions/${encodeURIComponent(active.razorpaySubscriptionId)}`, {
    method: 'PATCH',
    headers: {
      Authorization: buildRazorpayAuthHeader(cfg.razorpayKeyId, cfg.razorpayKeySecret),
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ plan_id: nextRazorpayPlanId, schedule_change_at: 'now' })
  });
  if (!res.ok) {
    const checkout = await createRazorpaySubscription(
      c,
      parsed.data.plan,
      parsed.data.interval,
      identity.clerkUserId,
      identity.email,
      identity.name
    );
    return writeJson(c, 200, {
      mode: 'checkout_required',
      reason: 'razorpay_update_failed',
      checkout
    });
  }

  const role = defaultRoleForPlan(parsed.data.plan);
  await withWorkspaceTx(c.get('getSql')(), { userId: identity.clerkUserId }, (tx) =>
    platformRepo.updatePlanFromSubscription(
      tx,
      identity.clerkUserId,
      active.razorpaySubscriptionId!,
      parsed.data.plan,
      role,
      'active'
    )
  );
  scheduleBackground(c, invalidateUserAuthCache(c.env.CACHE_KV, identity.clerkUserId));

  return writeJson(c, 200, {
    mode: 'updated',
    plan: parsed.data.plan,
    role,
    subscriptionId: active.razorpaySubscriptionId
  });
}

export async function handleBillingCancel(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const cfg = c.get('config');
  const raw = await decodeJson(c.req.raw, cfg.maxBodyBytes, true);
  const parsed = billingCancelSchema.safeParse(raw);
  const cancelAtCycleEnd = parsed.success ? parsed.data.cancelAtCycleEnd : true;

  const active = await withWorkspaceTx(c.get('getSql')(), { userId: identity.clerkUserId }, (tx) =>
    platformRepo.getActiveSubscription(tx, identity.clerkUserId)
  );
  if (active?.razorpaySubscriptionId && cfg.razorpayKeyId && cfg.razorpayKeySecret) {
    const res = await fetch(
      `https://api.razorpay.com/v1/subscriptions/${encodeURIComponent(active.razorpaySubscriptionId)}/cancel`,
      {
        method: 'POST',
        headers: {
          Authorization: buildRazorpayAuthHeader(cfg.razorpayKeyId, cfg.razorpayKeySecret),
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ cancel_at_cycle_end: cancelAtCycleEnd ? 1 : 0 })
      }
    );
    if (!res.ok) {
      throw new AppError({
        status: 502,
        code: ErrorCodes.ServiceUnavailable,
        message: 'Failed to cancel Razorpay subscription.'
      });
    }
  }

  await withWorkspaceTx(c.get('getSql')(), { userId: identity.clerkUserId }, (tx) =>
    platformRepo.markSubscriptionCancelled(
      tx,
      identity.clerkUserId,
      active?.razorpaySubscriptionId ?? null,
      !cancelAtCycleEnd
    )
  );
  scheduleBackground(c, invalidateUserAuthCache(c.env.CACHE_KV, identity.clerkUserId));

  const nextPlan = cancelAtCycleEnd && active ? active.planTier : 'free';
  return writeJson(c, 200, {
    cancelled: true,
    cancelAtCycleEnd,
    plan: nextPlan,
    role: defaultRoleForPlan(nextPlan),
    billingStatus: 'cancelled'
  });
}
