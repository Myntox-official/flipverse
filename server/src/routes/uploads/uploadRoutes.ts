import fs from 'node:fs';
import type multer from 'multer';
import { Router } from 'express';
import { RATE_LIMITS } from '../../config/rbac.js';
import { RateLimitError, ValidationError } from '../../errors/AppError.js';
import { checkServerRateLimit, getClientIp, hashClientIp } from '../../lib/rateLimiter.js';
import { authenticateAndHydrateUser } from '../../middleware/accessControl.js';
import { asyncHandler } from '../../middleware/asyncHandler.js';
import { uploadService } from '../../services/uploads/uploadService.js';

export function createUploadRouter(upload: multer.Multer): Router {
  const router = Router();

  router.post(
    '/api/upload',
    upload.single('file'),
    asyncHandler(async (req, res) => {
      let auth;
      try {
        auth = await authenticateAndHydrateUser(req);
      } catch (err) {
        if (req.file?.path) await fs.promises.unlink(req.file.path).catch(() => {});
        throw err;
      }

      const orgId = typeof req.body?.orgId === 'string' && req.body.orgId.trim() ? req.body.orgId.trim() : undefined;

      try {
        await uploadService.assertCanUpload(auth, orgId);
      } catch (err) {
        if (req.file?.path) await fs.promises.unlink(req.file.path).catch(() => {});
        throw err;
      }

      const ipHash = hashClientIp(getClientIp(req));
      const rl = checkServerRateLimit(`upload:${ipHash}`, RATE_LIMITS.uploadPerIp.max, RATE_LIMITS.uploadPerIp.windowSeconds);
      if (!rl.allowed) {
        if (req.file?.path) await fs.promises.unlink(req.file.path).catch(() => {});
        throw new RateLimitError(`Upload rate limit exceeded. Try again in ${rl.retryAfterSeconds}s.`, rl.retryAfterSeconds);
      }

      if (!req.file) {
        throw new ValidationError('No file was uploaded');
      }

      const result = await uploadService.uploadDirect(auth, req.file, orgId);
      res.json(result);
    })
  );

  router.post(
    '/api/uploads/presign',
    asyncHandler(async (req, res) => {
      const auth = await authenticateAndHydrateUser(req);
      const { filename, contentType, orgId, flipbookId } = (req.body || {}) as Record<string, unknown>;
      const result = await uploadService.presignUpload(auth, {
        filename: typeof filename === 'string' ? filename : undefined,
        contentType: typeof contentType === 'string' ? contentType : undefined,
        orgId: typeof orgId === 'string' && orgId.trim() ? orgId.trim() : undefined,
        flipbookId: typeof flipbookId === 'string' ? flipbookId : undefined
      });
      res.json(result);
    })
  );

  router.post(
    '/api/flipbooks/:id/enqueue',
    asyncHandler(async (req, res) => {
      const auth = await authenticateAndHydrateUser(req);
      const { orgId, r2SourceKey } = (req.body || {}) as Record<string, unknown>;
      const job = await uploadService.enqueueConversion(auth, {
        flipbookId: String(req.params.id),
        orgId: typeof orgId === 'string' && orgId.trim() ? orgId.trim() : undefined,
        r2SourceKey: typeof r2SourceKey === 'string' ? r2SourceKey : undefined
      });
      res.status(202).json({ job });
    })
  );

  router.get(
    '/api/jobs/:jobId',
    asyncHandler(async (req, res) => {
      const auth = await authenticateAndHydrateUser(req);
      const job = await uploadService.getJobStatus(auth, String(req.params.jobId));
      res.json({ job });
    })
  );

  return router;
}
