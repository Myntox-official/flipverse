import type { ApiKeyRecord, WebhookEndpointRecord } from '../types/index.js';

export function sanitizeApiKey(rec: ApiKeyRecord): Omit<ApiKeyRecord, 'keyHash'> {
  const { keyHash: _hash, ...rest } = rec;
  return rest;
}

export function sanitizeWebhookEndpoint(rec: WebhookEndpointRecord): Omit<WebhookEndpointRecord, 'secret'> {
  const { secret: _secret, ...rest } = rec;
  return rest;
}
