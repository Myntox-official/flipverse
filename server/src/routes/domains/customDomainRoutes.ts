import { Router } from 'express';
import { NotFoundError, ValidationError } from '../../errors/AppError.js';
import { authenticateAndHydrateUser } from '../../middleware/accessControl.js';
import { asyncHandler } from '../../middleware/asyncHandler.js';
import {
  addCustomDomainAuthorized,
  findFlipbookIdByDomain,
  listDomainsForBookAuthorized,
  removeCustomDomainAuthorized,
  verifyCustomDomainAuthorized
} from '../../services/domains/customDomainService.js';

export function createCustomDomainRouter(): Router {
  const router = Router();

  router.get('/api/custom-domains/resolve', (req, res) => {
    const domain = String(req.query.domain || '').trim();
    if (!domain) throw new ValidationError('domain query parameter is required');
    const flipbookId = findFlipbookIdByDomain(domain);
    if (!flipbookId) throw new NotFoundError('Custom domain not mapped');
    res.json({ domain, flipbookId });
  });

  router.get(
    '/api/flipbooks/:id/custom-domains',
    asyncHandler(async (req, res) => {
      const auth = await authenticateAndHydrateUser(req);
      res.json(await listDomainsForBookAuthorized(auth, String(req.params.id)));
    })
  );

  router.post(
    '/api/custom-domains',
    asyncHandler(async (req, res) => {
      const auth = await authenticateAndHydrateUser(req);
      const { domain, flipbookId } = (req.body || {}) as { domain?: unknown; flipbookId?: unknown };
      const record = await addCustomDomainAuthorized(auth, domain, flipbookId);
      res.status(201).json(record);
    })
  );

  router.get(
    '/api/custom-domains/:domain/status',
    asyncHandler(async (req, res) => {
      const auth = await authenticateAndHydrateUser(req);
      const domain = Array.isArray(req.params.domain) ? req.params.domain[0] : req.params.domain;
      res.json(await verifyCustomDomainAuthorized(auth, domain));
    })
  );

  router.delete(
    '/api/custom-domains/:domain',
    asyncHandler(async (req, res) => {
      const auth = await authenticateAndHydrateUser(req);
      const domain = Array.isArray(req.params.domain) ? req.params.domain[0] : req.params.domain;
      res.json(await removeCustomDomainAuthorized(auth, domain));
    })
  );

  return router;
}
