import crypto from 'node:crypto';
import { getServerEnv } from '../../config/env.js';
import { evaluateAccess } from '../../config/rbac.js';
import { AuthError, ForbiddenError, ValidationError } from '../../errors/AppError.js';
import { deliverWebhookBatch } from '../../integrations/webhookDelivery.js';
import { sanitizeApiKey, sanitizeWebhookEndpoint } from '../../mappers/developerMapper.js';
import { developerRepository } from '../../repositories/developerRepository.js';
import { orgRepository } from '../../repositories/orgRepository.js';
import { userRepository } from '../../repositories/userRepository.js';
import type { ApiKeyRecord, WebhookEndpointRecord } from '../../types/index.js';
import { sha256 } from '../../utils/crypto.js';
import { isSafeWebhookUrl } from '../../utils/validators.js';

export { isSafeWebhookUrl };

export async function createApiKey(params: {
  orgId?: string;
  userId: string;
  name: string;
  scopes?: string[];
}): Promise<{ rawKey: string; record: ApiKeyRecord }> {
  const rawSecret = crypto.randomBytes(24).toString('hex');
  const rawKey = `fv_live_${rawSecret}`;
  const keyHash = sha256(rawKey);
  const record: ApiKeyRecord = {
    id: crypto.randomUUID(),
    orgId: params.orgId,
    userId: params.userId,
    name: params.name.trim() || 'Default API Key',
    keyPrefix: rawKey.slice(0, 14),
    keyHash,
    scopes: params.scopes || ['flipbooks:read', 'flipbooks:write'],
    createdAt: new Date().toISOString()
  };
  await developerRepository.saveApiKey(record);
  return { rawKey, record };
}

export async function verifyApiKey(rawKey: string): Promise<ApiKeyRecord | null> {
  if (!rawKey.startsWith('fv_live_')) return null;
  return developerRepository.findApiKeyByHash(sha256(rawKey));
}

export async function verifyLiveApiKey(rawKey: string, requiredScope: string): Promise<ApiKeyRecord> {
  const key = await verifyApiKey(rawKey);
  if (!key || !key.scopes.includes(requiredScope)) {
    throw new AuthError(`Invalid API key or missing ${requiredScope} scope`);
  }
  const issuer = await userRepository.hydrateUser({ id: key.userId });
  if (issuer.isSuspended) {
    throw new ForbiddenError('Account is suspended.', 'ACCOUNT_SUSPENDED');
  }
  if (key.orgId) {
    const member = await orgRepository.getMember(key.orgId, key.userId);
    if (!member || member.status !== 'active' || member.role !== 'admin') {
      await developerRepository.revokeApiKey(key.id, key.orgId, true).catch(() => {});
      throw new ForbiddenError('Forbidden: API key issuer no longer holds active organization admin privileges.');
    }
  } else if (!evaluateAccess(issuer, 'ebook:edit', null).allowed) {
    throw new ForbiddenError('Forbidden: API key issuer lacks active editor privileges.');
  }
  return key;
}

export async function listApiKeys(ownerOrOrgId: string, isOrg: boolean) {
  const records = await developerRepository.listApiKeys(ownerOrOrgId, isOrg);
  return records.map(sanitizeApiKey);
}

export async function revokeApiKey(id: string, ownerOrOrgId: string, isOrg: boolean): Promise<boolean> {
  return developerRepository.revokeApiKey(id, ownerOrOrgId, isOrg);
}

export async function registerWebhookEndpoint(params: {
  orgId?: string;
  userId: string;
  url: string;
  events?: string[];
}): Promise<WebhookEndpointRecord> {
  const allowHttp = getServerEnv().nodeEnv !== 'production';
  if (!isSafeWebhookUrl(params.url, allowHttp)) {
    throw new ValidationError('Webhook URL rejected: must be a public HTTPS URL (private/loopback hosts blocked).');
  }
  const rec: WebhookEndpointRecord = {
    id: crypto.randomUUID(),
    orgId: params.orgId,
    userId: params.userId,
    url: params.url,
    secret: `whsec_${crypto.randomBytes(24).toString('hex')}`,
    events: params.events || ['flipbook.ready', 'lead.captured'],
    active: true,
    createdAt: new Date().toISOString()
  };
  await developerRepository.saveWebhookEndpoint(rec);
  return rec;
}

export async function listWebhookEndpoints(ownerOrOrgId: string, isOrg: boolean) {
  const records = await developerRepository.listWebhookEndpoints(ownerOrOrgId, isOrg);
  return records.map(sanitizeWebhookEndpoint);
}

export async function deleteWebhookEndpoint(id: string, ownerOrOrgId: string, isOrg: boolean): Promise<boolean> {
  return developerRepository.deleteWebhookEndpoint(id, ownerOrOrgId, isOrg);
}

export async function dispatchWebhookEvent(
  ownerOrOrgId: string,
  eventType: string,
  data: Record<string, unknown>
): Promise<number> {
  const endpoints = developerRepository.getLocalWebhooksForDispatch(ownerOrOrgId);
  return deliverWebhookBatch(endpoints, eventType, data);
}
