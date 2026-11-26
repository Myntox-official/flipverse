import { Router, type RequestHandler } from 'express';
import { getServerEnv } from '../../config/env.js';
import { SHARE_COOKIE_NAME } from '../../config/rbac.js';
import { getClientIp, hashClientIp } from '../../lib/rateLimiter.js';
import { authenticateAndHydrateUser, resolveOptionalAuthContext } from '../../middleware/accessControl.js';
import { asyncHandler } from '../../middleware/asyncHandler.js';
import {
  assertValidFlipbookId,
  assertValidShareToken,
  validateCreateGrantBody,
  validateCreateShareLinkBody,
  validatePublicLeadBody,
  validatePublicReaderInputBody
} from '../../schemas/flipbookSchemas.js';
import { shareService } from '../../services/flipbooks/shareService.js';

export function createShareRouter(): Router {
  const router = Router();

  const handleResolveShare: RequestHandler = asyncHandler(async (req, res) => {
    const token = assertValidShareToken(req.params.shareToken || req.params.token);
    const ipHash = hashClientIp(getClientIp(req));
    const auth = await resolveOptionalAuthContext(req);
    const payload = await shareService.resolveShareLink({
      token,
      ipHash,
      cookieHeader: req.headers.cookie,
      auth,
      incrementView: true
    });
    res.json(payload);
  });

  const handleCreateShareLink: RequestHandler = asyncHandler(async (req, res) => {
    const auth = await authenticateAndHydrateUser(req);
    const input = validateCreateShareLinkBody(req.body);
    const shareLink = await shareService.createShareLink(auth, String(req.params.id), input);
    res.status(201).json({
      shareLink,
      shareToken: shareLink.token,
      shareUrl: `/s/${shareLink.token}`
    });
  });

  const handleUnlockShare: RequestHandler = asyncHandler(async (req, res) => {
    const token = assertValidShareToken(req.params.shareToken || req.params.token);
    const ipHash = hashClientIp(getClientIp(req));
    const auth = await resolveOptionalAuthContext(req);
    const candidate =
      typeof req.body?.passcode === 'string'
        ? req.body.passcode
        : typeof req.body?.password === 'string'
          ? req.body.password
          : '';
    const result = await shareService.verifySharePasscode({ token, ipHash, candidate, auth });
    res.cookie(SHARE_COOKIE_NAME, result.unlockCookieValue, {
      httpOnly: true,
      sameSite: 'lax',
      secure: getServerEnv().nodeEnv === 'production',
      path: '/',
      maxAge: 14400 * 1000
    });
    res.json(result.body);
  });

  router.get('/api/shared/:shareToken', handleResolveShare);
  router.get('/api/read/:token', handleResolveShare);

  router.post('/api/shared/:shareToken/unlock', handleUnlockShare);
  router.post('/api/read/:token/verify-passcode', handleUnlockShare);

  router.post(
    '/api/shared/:shareToken/leads',
    asyncHandler(async (req, res) => {
      const token = assertValidShareToken(req.params.shareToken);
      const ipHash = hashClientIp(getClientIp(req));
      const input = validatePublicLeadBody(req.body);
      const result = await shareService.submitPublicLead(token, ipHash, input);
      res.status(201).json(result);
    })
  );

  router.post(
    '/api/shared/:shareToken/reader-inputs',
    asyncHandler(async (req, res) => {
      const token = assertValidShareToken(req.params.shareToken);
      const ipHash = hashClientIp(getClientIp(req));
      const input = validatePublicReaderInputBody(req.body);
      const result = await shareService.submitPublicReaderInput(token, ipHash, input);
      res.status(201).json(result);
    })
  );

  router.post(
    '/api/flipbooks/:id/verify-passcode',
    asyncHandler((req, res) => {
      const id = assertValidFlipbookId(req.params.id);
      const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode : '';
      const ipHash = hashClientIp(getClientIp(req));
      const result = shareService.verifyDirectPasscode(id, ipHash, passcode);
      res.json(result);
    })
  );

  router.get(
    '/api/flipbooks/:id/share-links',
    asyncHandler(async (req, res) => {
      const auth = await resolveOptionalAuthContext(req);
      const shareLinks = await shareService.listShareLinks(auth, String(req.params.id));
      res.json({ shareLinks });
    })
  );

  router.post('/api/ebooks/:id/share', handleCreateShareLink);
  router.post('/api/flipbooks/:id/share-links', handleCreateShareLink);

  router.post(
    '/api/share-links/:linkId/revoke',
    asyncHandler(async (req, res) => {
      const auth = await authenticateAndHydrateUser(req);
      const shareLink = await shareService.revokeShareLink(auth, String(req.params.linkId));
      res.json({ shareLink });
    })
  );

  router.get(
    '/api/flipbooks/:id/grants',
    asyncHandler(async (req, res) => {
      const auth = await resolveOptionalAuthContext(req);
      const grants = await shareService.listGrants(auth, String(req.params.id));
      res.json({ grants });
    })
  );

  router.post(
    '/api/flipbooks/:id/grants',
    asyncHandler(async (req, res) => {
      const auth = await authenticateAndHydrateUser(req);
      const input = validateCreateGrantBody(req.body);
      const grant = await shareService.addGrant(auth, String(req.params.id), input);
      res.status(201).json({ grant });
    })
  );

  router.delete(
    '/api/flipbooks/:id/grants/:grantId',
    asyncHandler(async (req, res) => {
      const auth = await authenticateAndHydrateUser(req);
      await shareService.removeGrant(auth, String(req.params.id), String(req.params.grantId));
      res.status(204).send();
    })
  );

  return router;
}
