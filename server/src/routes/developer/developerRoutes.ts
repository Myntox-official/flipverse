import { Router, type Request } from 'express';
import { evaluateAccess } from '../../config/rbac.js';
import { ForbiddenError } from '../../errors/AppError.js';
import { attachOrgContextForRequest } from '../../middleware/accessControl.js';
import { asyncHandler } from '../../middleware/asyncHandler.js';
import { validateCreateApiKeyBody, validateRegisterWebhookBody } from '../../schemas/developerSchemas.js';
import {
  createApiKey,
  deleteWebhookEndpoint,
  listApiKeys,
  listWebhookEndpoints,
  registerWebhookEndpoint,
  revokeApiKey
} from '../../services/developer/developerService.js';

async function authorizeDeveloperAccess(req: Request, explicitOrgId?: string) {
  const auth = await attachOrgContextForRequest(req, explicitOrgId);
  if (explicitOrgId) {
    if (!auth.org || auth.org.role !== 'admin') {
      throw new ForbiddenError('Only the active organization admin can manage organization developer keys.', 'ORG_ADMIN_REQUIRED');
    }
    return auth;
  }
  const decision = evaluateAccess(auth.user, 'ebook:edit', null);
  if (!decision.allowed) {
    throw new ForbiddenError(decision.reason || 'Editor or admin privileges required for developer access.', decision.code || 'FORBIDDEN');
  }
  return auth;
}

export function createDeveloperRouter(): Router {
  const router = Router();

  router.get(
    '/api/developer/keys',
    asyncHandler(async (req, res) => {
      const orgId = typeof req.query.orgId === 'string' && req.query.orgId.trim() ? req.query.orgId.trim() : undefined;
      const auth = await authorizeDeveloperAccess(req, orgId);
      const keys = await listApiKeys(orgId || auth.userId!, Boolean(orgId));
      res.json({ keys });
    })
  );

  router.delete(
    '/api/developer/keys/:keyId',
    asyncHandler(async (req, res) => {
      const orgId = typeof req.query.orgId === 'string' && req.query.orgId.trim() ? req.query.orgId.trim() : undefined;
      const auth = await authorizeDeveloperAccess(req, orgId);
      await revokeApiKey(String(req.params.keyId), orgId || auth.userId!, Boolean(orgId));
      res.status(204).send();
    })
  );

  router.post(
    '/api/developer/keys',
    asyncHandler(async (req, res) => {
      const { orgId, name, scopes } = validateCreateApiKeyBody(req.body);
      const auth = await authorizeDeveloperAccess(req, orgId);
      const created = await createApiKey({ orgId, userId: auth.userId!, name, scopes });
      res.status(201).json({
        id: created.record.id,
        name: created.record.name,
        apiKey: created.rawKey,
        prefix: created.record.keyPrefix,
        scopes: created.record.scopes
      });
    })
  );

  router.get(
    '/api/developer/webhooks',
    asyncHandler(async (req, res) => {
      const orgId = typeof req.query.orgId === 'string' && req.query.orgId.trim() ? req.query.orgId.trim() : undefined;
      const auth = await authorizeDeveloperAccess(req, orgId);
      const webhooks = await listWebhookEndpoints(orgId || auth.userId!, Boolean(orgId));
      res.json({ webhooks });
    })
  );

  router.delete(
    '/api/developer/webhooks/:webhookId',
    asyncHandler(async (req, res) => {
      const orgId = typeof req.query.orgId === 'string' && req.query.orgId.trim() ? req.query.orgId.trim() : undefined;
      const auth = await authorizeDeveloperAccess(req, orgId);
      await deleteWebhookEndpoint(String(req.params.webhookId), orgId || auth.userId!, Boolean(orgId));
      res.status(204).send();
    })
  );

  router.post(
    '/api/developer/webhooks',
    asyncHandler(async (req, res) => {
      const { orgId, url, events } = validateRegisterWebhookBody(req.body);
      const auth = await authorizeDeveloperAccess(req, orgId);
      const endpoint = await registerWebhookEndpoint({ orgId, userId: auth.userId!, url, events });
      res.status(201).json({
        webhook: {
          id: endpoint.id,
          url: endpoint.url,
          events: endpoint.events,
          secret: endpoint.secret,
          active: endpoint.active
        }
      });
    })
  );

  return router;
}
