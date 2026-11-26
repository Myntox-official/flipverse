import { Router } from 'express';
import { extractApiKeyFromHeaders } from '../../middleware/accessControl.js';
import { asyncHandler } from '../../middleware/asyncHandler.js';
import { validateV1CreateFlipbookBody } from '../../schemas/developerSchemas.js';
import { verifyLiveApiKey } from '../../services/developer/developerService.js';
import { flipbookService } from '../../services/flipbooks/flipbookService.js';
import { uploadService } from '../../services/uploads/uploadService.js';

export function createV1Router(): Router {
  const router = Router();

  router.get(
    '/v1/flipbooks',
    asyncHandler(async (req, res) => {
      const key = await verifyLiveApiKey(extractApiKeyFromHeaders(req), 'flipbooks:read');
      const flipbooks = flipbookService.listForApiKey(key.orgId, key.userId);
      res.json({ flipbooks });
    })
  );

  router.post(
    '/v1/flipbooks',
    asyncHandler(async (req, res) => {
      const key = await verifyLiveApiKey(extractApiKeyFromHeaders(req), 'flipbooks:write');
      const { filename, visibility } = validateV1CreateFlipbookBody(req.body);
      const result = uploadService.createV1PresignedFlipbook({
        orgId: key.orgId,
        userId: key.userId,
        filename,
        visibility
      });
      res.status(201).json(result);
    })
  );

  return router;
}
