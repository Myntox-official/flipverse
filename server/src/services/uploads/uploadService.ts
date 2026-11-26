import crypto from 'node:crypto';
import fs from 'node:fs';
import { PLAN_QUOTAS, evaluateAccess } from '../../config/rbac.js';
import { ForbiddenError, NotFoundError, ValidationError } from '../../errors/AppError.js';
import { createPresignedGetUrl, createPresignedPutUrl, getFile, uploadFile } from '../../integrations/r2Storage.js';
import { enqueueConversionJob, getJobAsync } from '../../jobs/conversionJob.js';
import { verifyLocalAssetSignature } from '../../lib/authTokens.js';
import { flipbookRepository } from '../../repositories/flipbookRepository.js';
import { orgRepository } from '../../repositories/orgRepository.js';
import type { AuthContext, OrgMembershipContext } from '../../types/index.js';
import { buildOrgBookKey, hasPdfMagicBytes } from '../../utils/validators.js';
import { dispatchWebhookEvent } from '../developer/developerService.js';
import { authorizePrivateR2GatewayAsset, canManageFlipbook } from '../flipbooks/permissionService.js';

async function resolveOrgContext(orgId: string | undefined, userId: string): Promise<OrgMembershipContext | null> {
  if (!orgId) return null;
  const [org, member] = await Promise.all([
    orgRepository.findOrganization(orgId),
    orgRepository.getMember(orgId, userId)
  ]);
  if (!org || !member) return null;
  return {
    orgId: org.id,
    orgName: org.name,
    orgSlug: org.slug,
    role: member.role,
    status: member.status,
    adminUserId: org.adminUserId
  };
}

export const uploadService = {
  async assertCanUpload(auth: AuthContext, orgId?: string): Promise<void> {
    if (!auth.authenticated || !auth.userId || !auth.user) {
      throw new ForbiddenError('Authentication required to upload.');
    }
    if (auth.isSuspended) {
      throw new ForbiddenError('Account is suspended.', 'ACCOUNT_SUSPENDED');
    }

    const orgCtx = await resolveOrgContext(orgId, auth.userId);
    if (orgId && !orgCtx) {
      throw new ForbiddenError('Active organization membership required.', 'ORG_MEMBERSHIP_REQUIRED');
    }

    const decision = evaluateAccess(auth.user, 'ebook:generate', orgCtx);
    if (!decision.allowed) {
      throw new ForbiddenError(decision.reason || 'Forbidden', decision.code || 'FORBIDDEN');
    }

    if (!orgCtx && auth.user.plan === 'free') {
      const limit = PLAN_QUOTAS.free.maxLifetimeEbooks ?? 3;
      if (auth.user.ebooksGeneratedCount >= limit) {
        throw new ForbiddenError(
          `Free plan allows up to ${limit} lifetime ebooks. Upgrade to continue generating.`,
          'FREE_GENERATION_LIMIT_REACHED'
        );
      }
    }
  },

  async uploadDirect(
    auth: AuthContext,
    file: { path: string; originalname: string; mimetype: string },
    orgId?: string
  ) {
    try {
      await this.assertCanUpload(auth, orgId);
    } catch (err) {
      await fs.promises.unlink(file.path).catch(() => {});
      throw err;
    }

    const buffer = await fs.promises.readFile(file.path);
    const isPdf = file.mimetype === 'application/pdf' || file.originalname.toLowerCase().endsWith('.pdf');
    if (isPdf && !hasPdfMagicBytes(buffer)) {
      await fs.promises.unlink(file.path).catch(() => {});
      throw new ValidationError('Rejected: File does not start with valid PDF magic bytes (%PDF-).');
    }

    const result = await uploadFile(buffer, file.originalname, file.mimetype);
    return {
      success: true,
      file: {
        originalName: file.originalname,
        filename: result.key,
        size: result.size,
        mimetype: file.mimetype,
        url: result.url,
        storageProvider: result.storageProvider
      }
    };
  },

  async presignUpload(
    auth: AuthContext,
    params: { filename?: string; contentType?: string; orgId?: string; flipbookId?: string }
  ) {
    await this.assertCanUpload(auth, params.orgId);

    const userId = auth.userId!;
    const targetBookId = String(params.flipbookId || `fb-${crypto.randomUUID().slice(0, 8)}`);
    const safeName = String(params.filename || 'source.pdf').replace(/[^a-zA-Z0-9._-]/g, '_');
    const key = buildOrgBookKey(params.orgId || userId, targetBookId, `source-${safeName}`);
    const presigned = createPresignedPutUrl(key, String(params.contentType || 'application/pdf'));

    return {
      flipbookId: targetBookId,
      r2Key: key,
      presigned: presigned || null,
      fallbackUploadEndpoint: '/api/upload'
    };
  },

  async enqueueConversion(
    auth: AuthContext,
    params: { flipbookId: string; orgId?: string; r2SourceKey?: string }
  ) {
    const userId = auth.userId!;
    const existingBook = flipbookRepository.findById(params.flipbookId);
    if (existingBook && !(await canManageFlipbook(auth, existingBook))) {
      throw new ForbiddenError('Forbidden: you do not have permission to convert this flipbook.');
    }

    await this.assertCanUpload(auth, params.orgId);

    const key = String(
      params.r2SourceKey || buildOrgBookKey(params.orgId || userId, params.flipbookId, 'source.pdf')
    );

    return enqueueConversionJob({
      flipbookId: params.flipbookId,
      userId,
      orgId: params.orgId,
      r2SourceKey: key,
      onCompleted: async (completedJob, manifest) => {
        await dispatchWebhookEvent(String(params.orgId || userId), 'flipbook.ready', {
          flipbookId: params.flipbookId,
          jobId: completedJob.id,
          pageCount: manifest.pageCount,
          manifestUrl: completedJob.manifestUrl
        });
      }
    });
  },

  async getJobStatus(auth: AuthContext, jobId: string) {
    const job = await getJobAsync(jobId);
    if (!job) throw new NotFoundError('Conversion job not found');
    const orgMember = job.orgId ? await orgRepository.getMember(job.orgId, auth.userId!) : undefined;
    if (
      job.userId !== auth.userId &&
      (!orgMember || orgMember.status !== 'active')
    ) {
      throw new ForbiddenError('Forbidden');
    }
    return job;
  },

  async resolvePrivateR2Asset(params: {
    encodedKey: string;
    fid?: string;
    exp?: string;
    sig?: string;
    auth: AuthContext;
  }): Promise<{ redirectUrl?: string; buffer?: Buffer; contentType: string }> {
    const key = decodeURIComponent(params.encodedKey);
    if (!key || key.includes('..')) {
      throw new ValidationError('Invalid asset key');
    }
    if (params.auth.isSuspended) {
      throw new ForbiddenError('Account is suspended.', 'ACCOUNT_SUSPENDED');
    }

    const access = await authorizePrivateR2GatewayAsset(params.fid, params.auth);
    if (!access.allowed && access.isPrivate) {
      throw new ForbiddenError('This publication is private');
    }
    const fullPath = `/api/assets/r2/${params.encodedKey}`;
    if (!verifyLocalAssetSignature(fullPath, params.fid, params.exp, params.sig)) {
      if (!params.auth.authenticated || !access.allowed) {
        throw new ForbiddenError('Valid signed asset token required');
      }
      const fb = params.fid ? flipbookRepository.findById(params.fid) : undefined;
      if (!fb) {
        throw new ForbiddenError('Valid signed asset token required');
      }
    }

    const presignedGet = createPresignedGetUrl(key, 300);
    if (presignedGet) {
      return { redirectUrl: presignedGet, contentType: 'application/octet-stream' };
    }

    const buf = await getFile(key);
    if (!buf) {
      throw new NotFoundError('Asset not found');
    }
    const contentType = key.endsWith('.jpg') || key.endsWith('.jpeg')
      ? 'image/jpeg'
      : key.endsWith('.webp')
        ? 'image/webp'
        : key.endsWith('.png')
          ? 'image/png'
          : key.endsWith('.pdf')
            ? 'application/pdf'
            : 'application/octet-stream';
    return { buffer: buf, contentType };
  },

  createV1PresignedFlipbook(params: { orgId?: string; userId: string; filename: string; visibility: string }) {
    const flipbookId = `fb-${crypto.randomUUID().slice(0, 8)}`;
    const safeName = params.filename.replace(/[^a-zA-Z0-9._-]/g, '_');
    const r2Key = buildOrgBookKey(params.orgId || params.userId, flipbookId, `source-${safeName}`);
    const presigned = createPresignedPutUrl(r2Key, 'application/pdf');
    return {
      flipbookId,
      orgId: params.orgId || null,
      visibility: params.visibility,
      r2Key,
      uploadUrl: presigned?.uploadUrl || null
    };
  }
};
