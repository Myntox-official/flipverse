import path from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import { verifyLocalAssetSignature } from '../lib/authTokens.js';
import { authorizeLocalUploadAsset } from '../services/flipbooks/permissionService.js';
import { resolveOptionalAuthContext } from './accessControl.js';

export function createUploadsGuardMiddleware(uploadsDir: string) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const fullReqPath = `/uploads${req.path}`;
    const fid = typeof req.query.fid === 'string' ? req.query.fid : undefined;
    const exp = typeof req.query.exp === 'string' ? req.query.exp : undefined;
    const sig = typeof req.query.sig === 'string' ? req.query.sig : undefined;

    if (verifyLocalAssetSignature(fullReqPath, fid, exp, sig)) {
      next();
      return;
    }

    const resolved = path.resolve(uploadsDir, req.path.replace(/^\/+/, ''));
    if (!resolved.startsWith(path.resolve(uploadsDir))) {
      res.status(400).json({ error: 'Invalid path' });
      return;
    }

    const auth = await resolveOptionalAuthContext(req);
    if (await authorizeLocalUploadAsset(fullReqPath, req.headers.cookie, auth)) {
      next();
      return;
    }

    res.status(403).json({ error: 'Signed share token required to access this asset' });
  };
}
