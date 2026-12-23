import { Hono, type MiddlewareHandler } from 'hono';
import { ErrorCodes } from './apperr/codes';
import { AppError, notFound } from './apperr/error';
import { loadConfig, type Env } from './config/env';
import type { AppEnv } from './http/context';
import { handleDeleteAccount, handleGetMeAccess, handleGetOAuthConnection } from './http/handlers/authHandler';
import {
  handleCreateCategory,
  handleDeleteCategory,
  handleListCategories,
  handleUpdateCategory
} from './http/handlers/categoryHandler';
import {
  handleCreateCollection,
  handleDeleteCollection,
  handleListCollections,
  handleMoveEbooks,
  handleUpdateCollection
} from './http/handlers/collectionHandler';
import {
  handleBulkDeleteFlipbooks,
  handleCreateFlipbook,
  handleCreateInteraction,
  handleDeleteFlipbook,
  handleDeleteInteraction,
  handleDirectUpload,
  handleDuplicateFlipbook,
  handleEbookPresign,
  handleEbookUploadComplete,
  handleGetEditor,
  handleGetFlipbook,
  handleGetR2Asset,
  handleGetReaderState,
  handleLegacyPresignUpload,
  handleListFlipbooks,
  handleListLeads,
  handleListReaderInputs,
  handlePatchEbookOrganize,
  handlePatchEditorConfig,
  handlePatchLeadForm,
  handlePatchPages,
  handlePatchPassword,
  handlePatchPublishSettings,
  handlePatchReaderInput,
  handlePatchStyle,
  handlePostLead,
  handlePostReaderInput,
  handlePutReaderState,
  handleReplacePdf,
  handleSyncEbookR2,
  handleUpdateFlipbook,
  handleUpdateInteraction,
  handleUploadEditorAsset
} from './http/handlers/flipbookHandler';
import { runCascadePurge } from './cron/cascadePurge';
import { runR2OrphanCleanup } from './cron/r2OrphanCleanup';
import {
  handleDownloadPrivacyExport,
  handleGetPrivacyExport,
  handleListPrivacyExports,
  handleRequestPrivacyExport
} from './http/handlers/privacyHandler';
import {
  handleClerkWebhook,
  handleListWebhookDeadLetters,
  handleRazorpayWebhook
} from './http/handlers/webhookHandler';
import { handleHealth, handleLiveness, handleReadiness, handleStorageStatus } from './http/handlers/healthHandler';
import {
  handleAddCustomDomain,
  handleAiChat,
  handleAiSummary,
  handleAnalyticsFlush,
  handleAnalyticsIngest,
  handleBillingCancel,
  handleBillingChangePlan,
  handleBillingSubscribe,
  handleBillingVerify,
  handleCreateDeveloperKey,
  handleCreateDeveloperWebhook,
  handleDeleteCustomDomain,
  handleDeleteDeveloperKey,
  handleDeleteDeveloperWebhook,
  handleRotateDeveloperKey,
  handleEnqueueConversion,
  handleGetBillingOverview,
  handleGetBillingPlans,
  handleGetCustomDomainStatus,
  handleGetFlipbookAnalytics,
  handleGetJobStatus,
  handleGetPlans,
  handleListDeveloperKeys,
  handleListDeveloperWebhooks,
  handleListFlipbookCustomDomains,
  handleResolveCustomDomain
} from './http/handlers/platformHandler';
import {
  handleMediaConfirmUpload,
  handleMediaDelete,
  handleMediaPresignDownload,
  handleMediaPresignUpload
} from './http/handlers/mediaHandler';
import {
  handleMediaVaultComplete,
  handleMediaVaultDelete,
  handleMediaVaultList,
  handleMediaVaultPresign
} from './http/handlers/mediaVaultHandler';
import {
  handleAddGrant,
  handleAddShareInvite,
  handleCreateShare,
  handleDeleteGrant,
  handleListFlipbookShareLinks,
  handleListGrants,
  handleListShares,
  handleRemoveShareInvite,
  handleResolveShare,
  handleResolveSharePost,
  handleRevokeShare,
  handleRotateShare,
  handleUnlockShare,
  handleUpdateShare,
  handleVerifyFlipbookPasscode,
  handleVerifyTurnstile
} from './http/handlers/sharingHandler';
import {
  handleAcceptInvitation,
  handleAddOrgMemberAlias,
  handleCreateInvitation,
  handleCreateOrgAlias,
  handleDeclineInvitation,
  handleLeaveWorkspace,
  handleListAuditLogs,
  handleListInvitations,
  handleListMembers,
  handleListOrgMembersAlias,
  handleListOrgsAlias,
  handleListWorkspaces,
  handlePreviewInvitation,
  handleProvisionBilling,
  handleRemoveMember,
  handleRemoveOrgMemberAlias,
  handleResendInvitation,
  handleRevokeInvitation,
  handleTransferAdmin,
  handleUpdateMemberRole,
  handleUpdateOrgMemberRoleAlias,
  handleUpdateOrgMemberStatusAlias
} from './http/handlers/workspaceHandler';
import { writeError, writeJson } from './http/httpx/respond';
import { blockApiKeySessionOnly, optionalApiKeyAuth } from './http/middleware/apiKeyAuth';
import { optionalClerkAuth, requireClerkAuth } from './http/middleware/clerkAuth';
import { corsSecurityMiddleware } from './http/middleware/corsSecurity';
import { accessLoggerMiddleware } from './http/middleware/logger';
import { createRateLimitMiddleware } from './http/middleware/rateLimit';
import { recoverMiddleware } from './http/middleware/recover';
import { requestIdMiddleware } from './http/middleware/requestId';
import { ClerkJwtVerifier } from './platform/clerk/verifier';
import { createStageRecorder, logStructured } from './platform/logger/logger';
import { createPostgresClient, scheduleClientClose, type PgClient } from './platform/postgres/client';
import { R2Client } from './platform/r2/client';

let cachedVerifierKey = '';
let cachedVerifier: ClerkJwtVerifier | null = null;

function getClerkVerifier(cfg: ReturnType<typeof loadConfig>): ClerkJwtVerifier {
  const key = `${cfg.clerkIssuerUrl}|${cfg.clerkJwksUrl}|${cfg.clerkAuthorizedParties.join(',')}`;
  if (!cachedVerifier || cachedVerifierKey !== key) {
    cachedVerifier = new ClerkJwtVerifier(cfg);
    cachedVerifierKey = key;
  }
  return cachedVerifier;
}

export function createApp(): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.use('*', async (c, next) => {
    const cfg = loadConfig(c.env);
    c.set('config', cfg);
    c.set('stages', createStageRecorder());
    c.set('r2', new R2Client(c.env.R2_BUCKET, cfg));

    let sql: PgClient | null = null;
    c.set('getSql', () => {
      if (!sql) {
        sql = createPostgresClient(c.env.HYPERDRIVE.connectionString);
      }
      return sql;
    });

    try {
      await next();
    } finally {
      if (sql) {
        let execCtx: { waitUntil(promise: Promise<unknown>): void } | undefined;
        try {
          execCtx = c.executionCtx;
        } catch {
          execCtx = undefined;
        }
        scheduleClientClose(execCtx, sql);
      }
    }
  });

  app.use('*', requestIdMiddleware);
  app.use('*', recoverMiddleware);
  app.use('*', corsSecurityMiddleware);
  app.use('*', async (c, next) => {
    if (c.req.method === 'OPTIONS') {
      await next();
      return;
    }
    const pathname = new URL(c.req.url).pathname;
    if (
      pathname === '/healthz' ||
      pathname === '/readyz' ||
      pathname === '/api/plans' ||
      pathname.startsWith('/webhooks/')
    ) {
      await next();
      return;
    }
    return optionalApiKeyAuth(c, async () => {
      if (c.get('apiKey')) {
        await next();
        return;
      }
      const verifier = getClerkVerifier(c.get('config'));
      await optionalClerkAuth(verifier)(c, next);
    });
  });
  app.use('*', accessLoggerMiddleware);

  const authRequired: MiddlewareHandler<AppEnv> = async (c, next) => {
    const verifier = getClerkVerifier(c.get('config'));
    return requireClerkAuth(verifier)(c, next);
  };
  const stdRateLimit = createRateLimitMiddleware('std', 120, 60);
  const sensitiveRateLimit = createRateLimitMiddleware('sensitive', 15, 60);

  app.get('/', (c) =>
    writeJson(c, 200, {
      service: 'flipverse-worker-api',
      status: 'ok',
      health: '/healthz',
      ready: '/readyz'
    })
  );
  app.get('/healthz', handleLiveness);
  app.get('/readyz', handleReadiness);
  app.get('/api/health', handleHealth);
  app.get('/api/storage/status', authRequired, handleStorageStatus);
  app.post('/api/security/verify-turnstile', sensitiveRateLimit, handleVerifyTurnstile);

  app.use('/api/auth/*', blockApiKeySessionOnly);
  app.get('/api/auth/me', authRequired, handleGetMeAccess);
  app.get('/api/auth/me/access', authRequired, handleGetMeAccess);
  app.delete('/api/auth/account', authRequired, handleDeleteAccount);
  app.get('/api/v1/auth/me', authRequired, handleGetMeAccess);
  app.get('/api/v1/auth/oauth/:provider', authRequired, handleGetOAuthConnection);

  app.get('/api/invitations/preview', sensitiveRateLimit, handlePreviewInvitation);
  app.post('/api/invitations/decline', sensitiveRateLimit, handleDeclineInvitation);
  app.post('/api/invitations/accept', authRequired, handleAcceptInvitation);

  app.use('/api/workspaces', authRequired, stdRateLimit);
  app.use('/api/workspaces/*', authRequired, stdRateLimit);
  app.use('/api/workspaces/:workspaceId/members', blockApiKeySessionOnly);
  app.use('/api/workspaces/:workspaceId/members/*', blockApiKeySessionOnly);
  app.use('/api/workspaces/:workspaceId/invitations', blockApiKeySessionOnly);
  app.use('/api/workspaces/:workspaceId/invitations/*', blockApiKeySessionOnly);
  app.use('/api/workspaces/:workspaceId/transfer-admin', blockApiKeySessionOnly);
  app.get('/api/workspaces', handleListWorkspaces);
  app.post('/api/workspaces/provision-billing', handleProvisionBilling);
  app.get('/api/workspaces/:workspaceId/members', handleListMembers);
  app.patch('/api/workspaces/:workspaceId/members/:memberId', handleUpdateMemberRole);
  app.delete('/api/workspaces/:workspaceId/members/:memberId', handleRemoveMember);
  app.post('/api/workspaces/:workspaceId/leave', handleLeaveWorkspace);
  app.post('/api/workspaces/:workspaceId/transfer-admin', handleTransferAdmin);
  app.get('/api/workspaces/:workspaceId/invitations', handleListInvitations);
  app.post('/api/workspaces/:workspaceId/invitations', handleCreateInvitation);
  app.post('/api/workspaces/:workspaceId/invitations/:inviteId/resend', handleResendInvitation);
  app.delete('/api/workspaces/:workspaceId/invitations/:inviteId', handleRevokeInvitation);
  app.get('/api/workspaces/:workspaceId/audit-logs', handleListAuditLogs);

  app.use('/api/orgs', blockApiKeySessionOnly, authRequired, stdRateLimit);
  app.use('/api/orgs/*', blockApiKeySessionOnly, authRequired, stdRateLimit);
  app.get('/api/orgs', handleListOrgsAlias);
  app.post('/api/orgs', handleCreateOrgAlias);
  app.get('/api/orgs/:id/members', handleListOrgMembersAlias);
  app.post('/api/orgs/:id/members', handleAddOrgMemberAlias);
  app.patch('/api/orgs/:id/members/:uid', handleUpdateOrgMemberRoleAlias);
  app.patch('/api/orgs/:id/members/:uid/status', handleUpdateOrgMemberStatusAlias);
  app.delete('/api/orgs/:id/members/:uid', handleRemoveOrgMemberAlias);

  app.get('/api/plans', handleGetPlans);
  app.get('/api/billing/plans', handleGetBillingPlans);
  app.get('/api/billing/overview', authRequired, handleGetBillingOverview);
  app.post('/api/billing/subscribe', authRequired, sensitiveRateLimit, handleBillingSubscribe);
  app.post('/api/billing/verify', authRequired, sensitiveRateLimit, handleBillingVerify);
  app.post('/api/billing/change-plan', authRequired, sensitiveRateLimit, handleBillingChangePlan);
  app.post('/api/billing/cancel', authRequired, sensitiveRateLimit, handleBillingCancel);

  app.post('/api/analytics/ingest', sensitiveRateLimit, handleAnalyticsIngest);
  app.post('/api/analytics/flush', authRequired, handleAnalyticsFlush);

  app.get('/api/jobs/:jobId', authRequired, handleGetJobStatus);

  app.use('/api/developer/keys', blockApiKeySessionOnly, authRequired, stdRateLimit);
  app.use('/api/developer/keys/*', blockApiKeySessionOnly, authRequired, stdRateLimit);
  app.use('/api/developer/*', authRequired, stdRateLimit);
  app.get('/api/developer/keys', handleListDeveloperKeys);
  app.post('/api/developer/keys', handleCreateDeveloperKey);
  app.post('/api/developer/keys/:keyId/rotate', handleRotateDeveloperKey);
  app.delete('/api/developer/keys/:keyId', handleDeleteDeveloperKey);
  app.get('/api/developer/webhooks', handleListDeveloperWebhooks);
  app.post('/api/developer/webhooks', handleCreateDeveloperWebhook);
  app.delete('/api/developer/webhooks/:webhookId', handleDeleteDeveloperWebhook);

  app.get('/api/custom-domains/resolve', handleResolveCustomDomain);
  app.post('/api/custom-domains', authRequired, stdRateLimit, handleAddCustomDomain);
  app.get('/api/custom-domains/:domain/status', authRequired, handleGetCustomDomainStatus);
  app.delete('/api/custom-domains/:domain', authRequired, handleDeleteCustomDomain);

  app.post('/api/upload', authRequired, sensitiveRateLimit, handleDirectUpload);
  app.post('/api/uploads/presign', authRequired, stdRateLimit, handleLegacyPresignUpload);
  app.post('/api/ebooks/uploads/presign', authRequired, stdRateLimit, handleEbookPresign);
  app.post('/api/ebooks/uploads/complete', authRequired, stdRateLimit, handleEbookUploadComplete);
  app.get('/api/assets/r2/*', handleGetR2Asset);

  for (const base of ['/api/flipbooks', '/api/ebooks']) {
    app.get(base, handleListFlipbooks);
    app.post(base, authRequired, stdRateLimit, handleCreateFlipbook);
    app.post(`${base}/bulk-delete`, authRequired, stdRateLimit, handleBulkDeleteFlipbooks);
    app.get(`${base}/:id`, handleGetFlipbook);
    app.put(`${base}/:id`, authRequired, stdRateLimit, handleUpdateFlipbook);
    app.patch(`${base}/:id`, authRequired, stdRateLimit, handleUpdateFlipbook);
    app.delete(`${base}/:id`, authRequired, stdRateLimit, handleDeleteFlipbook);
    app.post(`${base}/:id/duplicate`, authRequired, stdRateLimit, handleDuplicateFlipbook);
    app.get(`${base}/:id/editor`, authRequired, handleGetEditor);
    app.patch(`${base}/:id/editor-config`, authRequired, handlePatchEditorConfig);
    app.patch(`${base}/:id/style`, authRequired, handlePatchStyle);
    app.patch(`${base}/:id/publish-settings`, authRequired, handlePatchPublishSettings);
    app.patch(`${base}/:id/pages`, authRequired, handlePatchPages);
    app.patch(`${base}/:id/password`, authRequired, handlePatchPassword);
    app.patch(`${base}/:id/lead-form`, authRequired, handlePatchLeadForm);
    app.patch(`${base}/:id/reader-input`, authRequired, handlePatchReaderInput);
    app.patch(`${base}/:id/organize`, authRequired, handlePatchEbookOrganize);
    app.get(`${base}/:id/leads`, authRequired, handleListLeads);
    app.post(`${base}/:id/lead`, sensitiveRateLimit, handlePostLead);
    app.get(`${base}/:id/reader-inputs`, authRequired, handleListReaderInputs);
    app.post(`${base}/:id/reader-inputs`, sensitiveRateLimit, handlePostReaderInput);
    app.post(`${base}/:id/interactions`, authRequired, handleCreateInteraction);
    app.patch(`${base}/:id/interactions/:interactionId`, authRequired, handleUpdateInteraction);
    app.delete(`${base}/:id/interactions/:interactionId`, authRequired, handleDeleteInteraction);
    app.get(`${base}/:id/reader-state`, handleGetReaderState);
    app.put(`${base}/:id/reader-state`, authRequired, handlePutReaderState);
    app.post(`${base}/:id/enqueue`, authRequired, stdRateLimit, handleEnqueueConversion);
    app.get(`${base}/:id/analytics`, authRequired, handleGetFlipbookAnalytics);
    app.post(`${base}/:id/ai-summary`, sensitiveRateLimit, handleAiSummary);
    app.post(`${base}/:id/ai-chat`, sensitiveRateLimit, handleAiChat);
    app.get(`${base}/:id/custom-domains`, authRequired, handleListFlipbookCustomDomains);
  }

  app.post('/api/ebooks/:id/sync-r2', authRequired, stdRateLimit, handleSyncEbookR2);
  app.post('/api/ebooks/:id/replace-pdf', authRequired, sensitiveRateLimit, handleReplacePdf);
  app.post('/api/ebooks/:id/assets', authRequired, stdRateLimit, handleUploadEditorAsset);
  app.post('/api/shared/:shareToken/leads', sensitiveRateLimit, handlePostLead);
  app.post('/api/shared/:shareToken/reader-inputs', sensitiveRateLimit, handlePostReaderInput);

  app.post('/webhooks/clerk', handleClerkWebhook);
  app.post('/api/webhooks/clerk', handleClerkWebhook);
  app.post('/webhooks/razorpay', handleRazorpayWebhook);
  app.post('/api/webhooks/razorpay', handleRazorpayWebhook);
  app.get('/api/webhooks/dead-letters', authRequired, handleListWebhookDeadLetters);

  app.use('/api/privacy/*', blockApiKeySessionOnly, authRequired, stdRateLimit);
  app.post('/api/privacy/exports', handleRequestPrivacyExport);
  app.get('/api/privacy/exports', handleListPrivacyExports);
  app.get('/api/privacy/exports/:exportId', handleGetPrivacyExport);
  app.get('/api/privacy/exports/:exportId/download', handleDownloadPrivacyExport);

  app.get('/api/categories', authRequired, handleListCategories);
  app.post('/api/categories', authRequired, handleCreateCategory);
  app.patch('/api/categories/:id', authRequired, handleUpdateCategory);
  app.delete('/api/categories/:id', authRequired, handleDeleteCategory);

  app.get('/api/collections', authRequired, handleListCollections);
  app.post('/api/collections', authRequired, handleCreateCollection);
  app.post('/api/collections/move-ebooks', authRequired, handleMoveEbooks);
  app.patch('/api/collections/:id', authRequired, handleUpdateCollection);
  app.delete('/api/collections/:id', authRequired, handleDeleteCollection);

  app.use('/api/v1/media/*', authRequired, stdRateLimit);
  app.post('/api/v1/media/presign-upload', handleMediaPresignUpload);
  app.post('/api/v1/media/:mediaId/confirm', handleMediaConfirmUpload);
  app.get('/api/v1/media/:mediaId/download', handleMediaPresignDownload);
  app.delete('/api/v1/media/:mediaId', handleMediaDelete);

  app.use('/api/media', authRequired, stdRateLimit);
  app.use('/api/media/*', authRequired, stdRateLimit);
  app.get('/api/media', handleMediaVaultList);
  app.post('/api/media/presign', handleMediaVaultPresign);
  app.post('/api/media/complete', handleMediaVaultComplete);
  app.delete('/api/media/:id', handleMediaVaultDelete);

  app.post('/api/public/shares/:token/resolve', sensitiveRateLimit, handleResolveSharePost);
  app.get('/api/shares/resolve/:token', handleResolveShare);
  app.post('/api/shares/resolve/:token/unlock', sensitiveRateLimit, handleUnlockShare);
  app.get('/api/shares', authRequired, handleListShares);
  app.post('/api/shares', authRequired, handleCreateShare);
  app.patch('/api/shares/:linkId', authRequired, handleUpdateShare);
  app.delete('/api/shares/:linkId', authRequired, handleRevokeShare);
  app.post('/api/shares/:linkId/revoke', authRequired, handleRevokeShare);
  app.post('/api/shares/:linkId/rotate', authRequired, handleRotateShare);
  app.post('/api/shares/:linkId/invites', authRequired, handleAddShareInvite);
  app.delete('/api/shares/:linkId/invites/:email', authRequired, handleRemoveShareInvite);

  app.get('/api/shared/:shareToken', handleResolveShare);
  app.post('/api/shared/:shareToken/unlock', sensitiveRateLimit, handleUnlockShare);
  app.get('/api/read/:token', handleResolveShare);
  app.post('/api/read/:token/verify-passcode', sensitiveRateLimit, handleUnlockShare);
  app.post('/api/ebooks/:id/share', authRequired, handleCreateShare);
  app.post('/api/share-links/:linkId/revoke', authRequired, handleRevokeShare);

  app.post('/api/flipbooks/:id/verify-passcode', sensitiveRateLimit, handleVerifyFlipbookPasscode);
  app.post('/api/ebooks/:id/verify-passcode', sensitiveRateLimit, handleVerifyFlipbookPasscode);
  app.get('/api/flipbooks/:id/share-links', authRequired, handleListFlipbookShareLinks);
  app.post('/api/flipbooks/:id/share-links', authRequired, handleCreateShare);
  app.get('/api/flipbooks/:id/grants', authRequired, handleListGrants);
  app.post('/api/flipbooks/:id/grants', authRequired, handleAddGrant);
  app.delete('/api/flipbooks/:id/grants/:grantId', authRequired, handleDeleteGrant);
  app.get('/api/ebooks/:id/share-links', authRequired, handleListFlipbookShareLinks);
  app.post('/api/ebooks/:id/share-links', authRequired, handleCreateShare);
  app.get('/api/ebooks/:id/grants', authRequired, handleListGrants);
  app.post('/api/ebooks/:id/grants', authRequired, handleAddGrant);
  app.delete('/api/ebooks/:id/grants/:grantId', authRequired, handleDeleteGrant);

  app.notFound((c) => writeError(c, notFound('The requested endpoint does not exist.')));
  app.onError((err, c) => {
    if (err instanceof AppError) return writeError(c, err);
    return writeError(
      c,
      new AppError({
        status: 500,
        code: ErrorCodes.Internal,
        message: 'An unexpected internal error occurred.',
        cause: err
      })
    );
  });

  return app;
}

const app = createApp();

export async function runScheduledTask(
  cron: string,
  env: Env,
  ctx?: { waitUntil(promise: Promise<unknown>): void }
): Promise<void> {
  const cfg = loadConfig(env);
  const r2 = new R2Client(env.R2_BUCKET, cfg);
  const sql = createPostgresClient(env.HYPERDRIVE.connectionString);
  try {
    if (cron === '0 * * * *') {
      await runCascadePurge(sql, r2);
    } else if (cron === '*/15 * * * *') {
      await runR2OrphanCleanup(sql, r2);
    } else {
      logStructured('info', 'cron_tick_ignored', { cron });
    }
  } finally {
    scheduleClientClose(ctx, sql);
  }
}

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Response | Promise<Response> {
    return app.fetch(request, env, ctx);
  },
  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    logStructured('info', 'cron_tick', {
      cron: controller.cron,
      scheduled_time: new Date(controller.scheduledTime).toISOString()
    });
    await runScheduledTask(controller.cron, env, ctx);
  }
};
