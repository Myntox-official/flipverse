import { Router } from 'express';
import { resolveOptionalAuthContext } from '../../middleware/accessControl.js';
import { asyncHandler } from '../../middleware/asyncHandler.js';
import { uploadService } from '../../services/uploads/uploadService.js';

export function createAssetRouter(): Router {
  const router = Router();

  router.get(
    '/api/assets/r2/:encodedKey',
    asyncHandler(async (req, res) => {
      const auth = await resolveOptionalAuthContext(req);
      const asset = await uploadService.resolvePrivateR2Asset({
        encodedKey: String(req.params.encodedKey || ''),
        fid: typeof req.query.fid === 'string' ? req.query.fid : undefined,
        exp: typeof req.query.exp === 'string' ? req.query.exp : undefined,
        sig: typeof req.query.sig === 'string' ? req.query.sig : undefined,
        auth
      });
      if (asset.redirectUrl) {
        res.redirect(302, asset.redirectUrl);
        return;
      }
      res.type(asset.contentType).send(asset.buffer);
    })
  );

  return router;
}
