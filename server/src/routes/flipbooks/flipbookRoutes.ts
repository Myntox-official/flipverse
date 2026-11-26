import express, { Router, type RequestHandler } from 'express';
import type multer from 'multer';
import { RATE_LIMITS } from '../../config/rbac.js';
import { RateLimitError, ValidationError } from '../../errors/AppError.js';
import { checkServerRateLimit, getClientIp, hashClientIp } from '../../lib/rateLimiter.js';
import {
  authenticateAndHydrateUser,
  enforceEbookGenerationQuota,
  resolveOptionalAuthContext
} from '../../middleware/accessControl.js';
import { asyncHandler } from '../../middleware/asyncHandler.js';
import { assertValidFlipbookId, validateFlipbookWriteBody, validateLeadBody } from '../../schemas/flipbookSchemas.js';
import { userRepository } from '../../repositories/userRepository.js';
import { chatFlipbookForRequest, summarizeFlipbookForRequest } from '../../services/ai/aiService.js';
import { flipbookService } from '../../services/flipbooks/flipbookService.js';

export function createFlipbookRouter(upload?: multer.Multer): Router {
  const router = Router();
  const singleFile = upload ? upload.single('file') : (_req: express.Request, _res: express.Response, next: express.NextFunction) => next();

  const handleList: RequestHandler = asyncHandler(async (req, res) => {
    const auth = await resolveOptionalAuthContext(req);
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    const sort = typeof req.query.sort === 'string' ? req.query.sort : undefined;
    const status = typeof req.query.status === 'string' ? req.query.status : typeof req.query.filter === 'string' ? req.query.filter : undefined;
    const page = req.query.page !== undefined ? Number(req.query.page) : undefined;
    const limit = req.query.limit !== undefined ? Number(req.query.limit) : undefined;
    const result = await flipbookService.listVisible(auth, req.query.mine === 'true', {
      search,
      sort,
      status,
      page: Number.isFinite(page) ? page : undefined,
      limit: Number.isFinite(limit) ? limit : undefined
    });
    res.setHeader('X-Total-Count', String(result.total));
    if (req.query.paginated === 'true') {
      res.json({
        items: result.items,
        total: result.total,
        page: page || 1,
        limit: limit || result.items.length
      });
      return;
    }
    res.json(result.items);
  });

  const handleDetail: RequestHandler = asyncHandler(async (req, res) => {
    const auth = await resolveOptionalAuthContext(req);
    const book = await flipbookService.getDetail(auth, String(req.params.id));
    res.json(book);
  });

  const handleCreate: RequestHandler = asyncHandler(async (req, res) => {
    const auth = await authenticateAndHydrateUser(req);
    let body: Record<string, unknown>;
    try {
      body = validateFlipbookWriteBody(req.body, false);
    } catch (err) {
      if (req.quotaRecorded && auth.userId) {
        await userRepository.rollbackEbookGenerationQuota(auth.userId, auth.org?.orgId).catch(() => {});
      }
      throw err;
    }
    const created = await flipbookService.create(auth, body, { quotaAlreadyRecorded: Boolean(req.quotaRecorded) });
    res.status(201).json(created);
  });

  const handleUpdate: RequestHandler = asyncHandler(async (req, res) => {
    const auth = await authenticateAndHydrateUser(req);
    const id = String(req.params.id);
    const body = validateFlipbookWriteBody(req.body, true);
    const updated = await flipbookService.update(auth, id, body);
    res.json(updated);
  });

  const handleDelete: RequestHandler = asyncHandler(async (req, res) => {
    const auth = await authenticateAndHydrateUser(req);
    await flipbookService.remove(auth, String(req.params.id));
    res.status(204).send();
  });

  const handleBulkDelete: RequestHandler = asyncHandler(async (req, res) => {
    const auth = await authenticateAndHydrateUser(req);
    const result = await flipbookService.bulkDelete(auth, req.body);
    res.json(result);
  });

  const handleGetEditor: RequestHandler = asyncHandler(async (req, res) => {
    const auth = await authenticateAndHydrateUser(req);
    const payload = await flipbookService.getEditorPayload(auth, assertValidFlipbookId(req.params.ebookId));
    res.json(payload);
  });

  const handlePatchStyle: RequestHandler = asyncHandler(async (req, res) => {
    const auth = await authenticateAndHydrateUser(req);
    const result = await flipbookService.updateStyleConfig(auth, assertValidFlipbookId(req.params.ebookId), req.body);
    res.json(result);
  });

  const handlePatchPublishSettings: RequestHandler = asyncHandler(async (req, res) => {
    const auth = await authenticateAndHydrateUser(req);
    const updated = await flipbookService.updatePublishSettings(auth, assertValidFlipbookId(req.params.ebookId), req.body);
    res.json(updated);
  });

  const handlePatchPages: RequestHandler = asyncHandler(async (req, res) => {
    const auth = await authenticateAndHydrateUser(req);
    const result = await flipbookService.updatePageManifest(auth, assertValidFlipbookId(req.params.ebookId), req.body);
    res.json(result);
  });

  const handleReplacePdf: RequestHandler = asyncHandler(async (req, res) => {
    const auth = await authenticateAndHydrateUser(req);
    const ebookId = assertValidFlipbookId(req.params.ebookId);
    let parsedPages: unknown = req.body?.pages;
    if (typeof parsedPages === 'string') {
      try {
        parsedPages = JSON.parse(parsedPages);
      } catch {
        parsedPages = undefined;
      }
    }
    const updated = await flipbookService.replacePdf(auth, ebookId, {
      file: req.file,
      pages: Array.isArray(parsedPages) ? parsedPages : undefined,
      sizeBytes: req.body?.sizeBytes !== undefined ? Number(req.body.sizeBytes) : req.file?.size,
      thumbnailUrl: typeof req.body?.thumbnailUrl === 'string' ? req.body.thumbnailUrl : undefined
    });
    res.json(updated);
  });

  const handleDuplicate: RequestHandler = asyncHandler(async (req, res) => {
    const auth = await authenticateAndHydrateUser(req);
    const id = assertValidFlipbookId(req.params.ebookId || req.params.id);
    const copy = await flipbookService.duplicate(auth, id);
    res.status(201).json(copy);
  });

  const handlePatchPassword: RequestHandler = asyncHandler(async (req, res) => {
    const auth = await authenticateAndHydrateUser(req);
    const result = await flipbookService.updatePassword(auth, assertValidFlipbookId(req.params.ebookId), req.body);
    res.json(result);
  });

  const handlePatchLeadForm: RequestHandler = asyncHandler(async (req, res) => {
    const auth = await authenticateAndHydrateUser(req);
    const result = await flipbookService.updateLeadForm(auth, assertValidFlipbookId(req.params.ebookId), req.body);
    res.json(result);
  });

  const handleGetLeads: RequestHandler = asyncHandler(async (req, res) => {
    const auth = await authenticateAndHydrateUser(req);
    const ebookId = assertValidFlipbookId(req.params.ebookId || req.params.id);
    const format = typeof req.query.format === 'string' ? req.query.format.toLowerCase() : undefined;
    const result = await flipbookService.listLeads(auth, ebookId, format);
    if (format === 'csv' && result && typeof result === 'object' && 'csv' in result) {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="leads-${ebookId}.csv"`);
      res.send((result as { csv: string }).csv);
      return;
    }
    res.json(result);
  });

  const handlePatchReaderInput: RequestHandler = asyncHandler(async (req, res) => {
    const auth = await authenticateAndHydrateUser(req);
    const result = await flipbookService.updateReaderInputConfig(auth, assertValidFlipbookId(req.params.ebookId), req.body);
    res.json(result);
  });

  const handleGetReaderInputs: RequestHandler = asyncHandler(async (req, res) => {
    const auth = await authenticateAndHydrateUser(req);
    const inputs = await flipbookService.listReaderInputs(auth, assertValidFlipbookId(req.params.ebookId));
    res.json(inputs);
  });

  const handleCreateInteraction: RequestHandler = asyncHandler(async (req, res) => {
    const auth = await authenticateAndHydrateUser(req);
    const created = await flipbookService.createInteraction(auth, assertValidFlipbookId(req.params.ebookId), req.body);
    res.status(201).json(created);
  });

  const handleUpdateInteraction: RequestHandler = asyncHandler(async (req, res) => {
    const auth = await authenticateAndHydrateUser(req);
    const updated = await flipbookService.updateInteraction(
      auth,
      assertValidFlipbookId(req.params.ebookId),
      assertValidFlipbookId(req.params.interactionId),
      req.body
    );
    res.json(updated);
  });

  const handleDeleteInteraction: RequestHandler = asyncHandler(async (req, res) => {
    const auth = await authenticateAndHydrateUser(req);
    await flipbookService.deleteInteraction(
      auth,
      assertValidFlipbookId(req.params.ebookId),
      assertValidFlipbookId(req.params.interactionId)
    );
    res.status(204).send();
  });

  const handleUploadEditorAsset: RequestHandler = asyncHandler(async (req, res) => {
    const auth = await authenticateAndHydrateUser(req);
    const result = await flipbookService.uploadEditorAsset(
      auth,
      assertValidFlipbookId(req.params.ebookId),
      req.file,
      req.body?.kind || req.query.kind
    );
    res.status(201).json(result);
  });

  router.get('/api/flipbooks', handleList);
  router.get('/api/ebooks', handleList);

  router.post('/api/flipbooks/bulk-delete', handleBulkDelete);
  router.post('/api/ebooks/bulk-delete', handleBulkDelete);

  router.get('/api/flipbooks/:id', handleDetail);
  router.get('/api/ebooks/:id', handleDetail);

  router.post('/api/flipbooks', enforceEbookGenerationQuota, handleCreate);
  router.post('/api/ebooks', enforceEbookGenerationQuota, handleCreate);

  router.put('/api/flipbooks/:id', handleUpdate);
  router.patch('/api/flipbooks/:id', handleUpdate);
  router.put('/api/ebooks/:id', handleUpdate);
  router.patch('/api/ebooks/:id', handleUpdate);

  router.delete('/api/flipbooks/:id', handleDelete);
  router.delete('/api/ebooks/:id', handleDelete);

  router.post('/api/flipbooks/:id/duplicate', handleDuplicate);
  router.post('/api/ebooks/:ebookId/duplicate', handleDuplicate);

  router.get('/api/ebooks/:ebookId/editor', handleGetEditor);
  router.get('/api/flipbooks/:ebookId/editor', handleGetEditor);

  router.patch('/api/ebooks/:ebookId/style', handlePatchStyle);
  router.patch('/api/flipbooks/:ebookId/style', handlePatchStyle);

  router.patch('/api/ebooks/:ebookId/publish-settings', handlePatchPublishSettings);
  router.patch('/api/flipbooks/:ebookId/publish-settings', handlePatchPublishSettings);

  router.patch('/api/ebooks/:ebookId/pages', handlePatchPages);
  router.patch('/api/flipbooks/:ebookId/pages', handlePatchPages);

  router.post('/api/ebooks/:ebookId/replace-pdf', singleFile, handleReplacePdf);
  router.post('/api/flipbooks/:ebookId/replace-pdf', singleFile, handleReplacePdf);

  router.patch('/api/ebooks/:ebookId/password', handlePatchPassword);
  router.patch('/api/flipbooks/:ebookId/password', handlePatchPassword);

  router.patch('/api/ebooks/:ebookId/lead-form', handlePatchLeadForm);
  router.patch('/api/flipbooks/:ebookId/lead-form', handlePatchLeadForm);

  router.get('/api/ebooks/:ebookId/leads', handleGetLeads);
  router.get('/api/flipbooks/:id/leads', handleGetLeads);

  router.patch('/api/ebooks/:ebookId/reader-input', handlePatchReaderInput);
  router.patch('/api/flipbooks/:ebookId/reader-input', handlePatchReaderInput);

  router.get('/api/ebooks/:ebookId/reader-inputs', handleGetReaderInputs);
  router.get('/api/flipbooks/:ebookId/reader-inputs', handleGetReaderInputs);

  router.post('/api/ebooks/:ebookId/interactions', handleCreateInteraction);
  router.post('/api/flipbooks/:ebookId/interactions', handleCreateInteraction);

  router.patch('/api/ebooks/:ebookId/interactions/:interactionId', handleUpdateInteraction);
  router.patch('/api/flipbooks/:ebookId/interactions/:interactionId', handleUpdateInteraction);

  router.delete('/api/ebooks/:ebookId/interactions/:interactionId', handleDeleteInteraction);
  router.delete('/api/flipbooks/:ebookId/interactions/:interactionId', handleDeleteInteraction);

  router.post('/api/ebooks/:ebookId/assets', singleFile, handleUploadEditorAsset);
  router.post('/api/flipbooks/:ebookId/assets', singleFile, handleUploadEditorAsset);

  router.post(
    '/api/flipbooks/:id/sync-r2',
    asyncHandler(async (req, res) => {
      const auth = await authenticateAndHydrateUser(req);
      const result = await flipbookService.syncR2(auth, String(req.params.id));
      res.json(result);
    })
  );

  router.get(
    '/api/flipbooks/:id/reader-state',
    asyncHandler(async (req, res) => {
      const auth = await authenticateAndHydrateUser(req);
      const state = await flipbookService.getReaderState(auth, req.headers.cookie, String(req.params.id));
      res.json(state);
    })
  );

  router.put(
    '/api/flipbooks/:id/reader-state',
    asyncHandler(async (req, res) => {
      const auth = await authenticateAndHydrateUser(req);
      const bookmarks = Array.isArray(req.body?.bookmarks) ? req.body.bookmarks.map(Number) : [];
      const lastPage = typeof req.body?.lastPage === 'number' ? req.body.lastPage : 1;
      const saved = await flipbookService.saveReaderState(auth, req.headers.cookie, String(req.params.id), bookmarks, lastPage);
      res.json(saved);
    })
  );

  router.post(
    '/api/flipbooks/:id/ai-summary',
    asyncHandler(async (req, res) => {
      const id = assertValidFlipbookId(req.params.id);
      const ipHash = hashClientIp(getClientIp(req));
      const auth = await resolveOptionalAuthContext(req);
      const summary = await summarizeFlipbookForRequest(id, ipHash, req.headers.cookie, auth);
      res.json(summary);
    })
  );

  router.post(
    '/api/flipbooks/:id/ai-chat',
    asyncHandler(async (req, res) => {
      const id = assertValidFlipbookId(req.params.id);
      const ipHash = hashClientIp(getClientIp(req));
      const auth = await resolveOptionalAuthContext(req);
      const answer = await chatFlipbookForRequest(id, req.body?.question, ipHash, req.headers.cookie, auth);
      res.json(answer);
    })
  );

  router.get(
    '/api/flipbooks/:id/analytics',
    asyncHandler(async (req, res) => {
      const auth = await authenticateAndHydrateUser(req);
      const analytics = await flipbookService.getAnalytics(auth, String(req.params.id));
      res.json(analytics);
    })
  );

  router.post(
    '/api/flipbooks/:id/analytics',
    asyncHandler((req, res) => {
      const ipHash = hashClientIp(getClientIp(req));
      const rl = checkServerRateLimit(`analytics:${ipHash}`, RATE_LIMITS.analyticsPerIp.max, RATE_LIMITS.analyticsPerIp.windowSeconds);
      if (!rl.allowed) throw new RateLimitError('Analytics rate limit exceeded.', rl.retryAfterSeconds);
      const result = flipbookService.recordPublicAnalytics(String(req.params.id), (req.body || {}) as Record<string, unknown>);
      if (result.dropped) {
        res.status(202).json({ success: true, queued: true });
        return;
      }
      res.json({ success: true, event: result.event });
    })
  );

  router.post(
    '/api/analytics/ingest',
    express.text({ type: '*/*' }),
    asyncHandler((req, res) => {
      const ipHash = hashClientIp(getClientIp(req));
      const rl = checkServerRateLimit(`ingest:${ipHash}`, RATE_LIMITS.ingestPerIp.max, RATE_LIMITS.ingestPerIp.windowSeconds);
      if (!rl.allowed) throw new RateLimitError('Analytics rate limit exceeded.', rl.retryAfterSeconds);
      let rawPayload: unknown = req.body;
      if (typeof rawPayload === 'string') {
        try {
          rawPayload = JSON.parse(rawPayload);
        } catch {
          rawPayload = {};
        }
      }
      const payload = (rawPayload && typeof rawPayload === 'object' ? rawPayload : {}) as Record<string, unknown>;
      if (!payload.flipbookId) throw new ValidationError('flipbookId is required');
      flipbookService.ingestBufferedAnalytics({
        orgId: typeof payload.orgId === 'string' ? payload.orgId : undefined,
        flipbookId: String(payload.flipbookId),
        event: payload.event as 'view' | 'page_turn' | 'hotspot_click' | 'download' | undefined,
        pageNumber: payload.pageNumber !== undefined ? Number(payload.pageNumber) : undefined,
        hotspotId: typeof payload.hotspotId === 'string' ? payload.hotspotId : undefined,
        durationSeconds: payload.durationSeconds !== undefined ? Number(payload.durationSeconds) : undefined,
        device: payload.device as 'desktop' | 'mobile' | 'tablet' | undefined,
        referrer: typeof payload.referrer === 'string' ? payload.referrer : undefined
      });
      res.status(202).json({ queued: true });
    })
  );

  router.post(
    '/api/analytics/flush',
    asyncHandler(async (req, res) => {
      const auth = await authenticateAndHydrateUser(req);
      const flushed = await flipbookService.flushAnalytics(auth);
      res.json({ flushed });
    })
  );

  router.post(
    '/api/flipbooks/:id/lead',
    asyncHandler((req, res) => {
      const id = String(req.params.id);
      const ipHash = hashClientIp(getClientIp(req));
      const rl = checkServerRateLimit(`lead:${id}:${ipHash}`, RATE_LIMITS.leadPerIpBook.max, RATE_LIMITS.leadPerIpBook.windowSeconds);
      if (!rl.allowed) throw new RateLimitError('Too many submissions. Please try again shortly.', rl.retryAfterSeconds);
      const input = validateLeadBody(req.body);
      const result = flipbookService.recordPublicLead(id, input);
      if (result.dropped) {
        res.status(202).json({ success: true, queued: true });
        return;
      }
      res.status(201).json({ success: true, lead: result.lead });
    })
  );

  return router;
}
