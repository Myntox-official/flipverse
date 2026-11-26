import { ValidationError } from '../errors/AppError.js';

export function validateCreateApiKeyBody(rawBody: unknown) {
  const body = (rawBody && typeof rawBody === 'object' ? rawBody : {}) as Record<string, unknown>;
  const cleanOrgId = typeof body.orgId === 'string' && body.orgId.trim() ? body.orgId.trim() : undefined;
  return {
    orgId: cleanOrgId,
    name: String(body.name || 'API Key'),
    scopes: Array.isArray(body.scopes) ? body.scopes.map(String) : undefined
  };
}

export function validateRegisterWebhookBody(rawBody: unknown) {
  const body = (rawBody && typeof rawBody === 'object' ? rawBody : {}) as Record<string, unknown>;
  const cleanOrgId = typeof body.orgId === 'string' && body.orgId.trim() ? body.orgId.trim() : undefined;
  if (!body.url || typeof body.url !== 'string') {
    throw new ValidationError('Valid webhook url is required');
  }
  return {
    orgId: cleanOrgId,
    url: body.url,
    events: Array.isArray(body.events) ? body.events.map(String) : undefined
  };
}

export function validateV1CreateFlipbookBody(rawBody: unknown) {
  const body = (rawBody && typeof rawBody === 'object' ? rawBody : {}) as Record<string, unknown>;
  if (!body.title || typeof body.title !== 'string') {
    throw new ValidationError('title is required');
  }
  return {
    title: body.title,
    filename: typeof body.filename === 'string' ? body.filename : 'source.pdf',
    visibility: typeof body.visibility === 'string' ? body.visibility : 'unlisted'
  };
}
