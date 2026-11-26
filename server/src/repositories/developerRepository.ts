import { pgDelete, pgSelect, pgUpsert } from '../db/client.js';
import type { ApiKeyRecord, WebhookEndpointRecord } from '../types/index.js';
import { sha256 } from '../utils/crypto.js';

interface PgApiKeyRow {
  id: string;
  org_id: string | null;
  user_id: string;
  name: string;
  key_prefix: string;
  key_hash: string;
  scopes: string[];
  created_at: string;
}

interface PgWebhookRow {
  id: string;
  org_id: string | null;
  user_id: string;
  url: string;
  events: string[];
  active: boolean;
  created_at: string;
}

const apiKeysByHash = new Map<string, ApiKeyRecord>();
const webhooksByOrg = new Map<string, WebhookEndpointRecord[]>();

export const developerRepository = {
  async saveApiKey(record: ApiKeyRecord): Promise<void> {
    apiKeysByHash.set(record.keyHash, record);
    await pgUpsert(
      'api_keys',
      {
        id: record.id,
        org_id: record.orgId || null,
        user_id: record.userId,
        name: record.name,
        key_prefix: record.keyPrefix,
        key_hash: record.keyHash,
        scopes: record.scopes
      },
      'id'
    );
  },

  async findApiKeyByHash(keyHash: string): Promise<ApiKeyRecord | null> {
    const local = apiKeysByHash.get(keyHash);
    if (local && !local.revokedAt) return local;

    const rows = await pgSelect<PgApiKeyRow>(
      'api_keys',
      `select=id,org_id,user_id,name,key_prefix,key_hash,scopes,created_at&key_hash=eq.${encodeURIComponent(keyHash)}&revoked_at=is.null`
    );
    if (!rows || !rows[0]) return null;
    const r = rows[0];
    return {
      id: r.id,
      orgId: r.org_id ?? undefined,
      userId: r.user_id,
      name: r.name,
      keyPrefix: r.key_prefix,
      keyHash: r.key_hash,
      scopes: r.scopes || [],
      createdAt: r.created_at
    };
  },

  async listApiKeys(ownerOrOrgId: string, isOrg: boolean): Promise<ApiKeyRecord[]> {
    const local = Array.from(apiKeysByHash.values()).filter(
      (k) => !k.revokedAt && (isOrg ? k.orgId === ownerOrOrgId : !k.orgId && k.userId === ownerOrOrgId)
    );
    const filter = isOrg
      ? `select=id,org_id,user_id,name,key_prefix,key_hash,scopes,created_at&org_id=eq.${encodeURIComponent(ownerOrOrgId)}&revoked_at=is.null`
      : `select=id,org_id,user_id,name,key_prefix,key_hash,scopes,created_at&org_id=is.null&user_id=eq.${encodeURIComponent(ownerOrOrgId)}&revoked_at=is.null`;
    const pgRows = await pgSelect<PgApiKeyRow>('api_keys', filter);
    if (!pgRows) return local;

    const merged = new Map<string, ApiKeyRecord>();
    for (const r of pgRows) {
      merged.set(r.id, {
        id: r.id,
        orgId: r.org_id ?? undefined,
        userId: r.user_id,
        name: r.name,
        keyPrefix: r.key_prefix,
        keyHash: r.key_hash,
        scopes: r.scopes || [],
        createdAt: r.created_at
      });
    }
    for (const l of local) {
      if (!merged.has(l.id)) merged.set(l.id, l);
    }
    return Array.from(merged.values());
  },

  async revokeApiKey(id: string, ownerOrOrgId: string, isOrg: boolean): Promise<boolean> {
    const now = new Date().toISOString();
    let removedLocal = false;
    for (const [hash, rec] of apiKeysByHash.entries()) {
      const matchesOwner = isOrg ? rec.orgId === ownerOrOrgId : !rec.orgId && rec.userId === ownerOrOrgId;
      if (rec.id === id && matchesOwner) {
        rec.revokedAt = now;
        apiKeysByHash.delete(hash);
        removedLocal = true;
      }
    }
    const filter = isOrg
      ? `id=eq.${encodeURIComponent(id)}&org_id=eq.${encodeURIComponent(ownerOrOrgId)}`
      : `id=eq.${encodeURIComponent(id)}&user_id=eq.${encodeURIComponent(ownerOrOrgId)}`;
    const deletedPg = await pgDelete('api_keys', filter);
    return removedLocal || deletedPg;
  },

  async saveWebhookEndpoint(rec: WebhookEndpointRecord): Promise<void> {
    const bucketKey = rec.orgId || rec.userId;
    const list = webhooksByOrg.get(bucketKey) || [];
    list.push(rec);
    webhooksByOrg.set(bucketKey, list);

    await pgUpsert(
      'webhook_endpoints',
      {
        id: rec.id,
        org_id: rec.orgId || null,
        user_id: rec.userId,
        url: rec.url,
        secret_hash: sha256(rec.secret),
        events: rec.events,
        active: true
      },
      'id'
    );
  },

  getLocalWebhooksForDispatch(ownerOrOrgId: string): WebhookEndpointRecord[] {
    return webhooksByOrg.get(ownerOrOrgId) || [];
  },

  async listWebhookEndpoints(ownerOrOrgId: string, isOrg: boolean): Promise<WebhookEndpointRecord[]> {
    const local = (webhooksByOrg.get(ownerOrOrgId) || []).filter((w) => w.active);
    const filter = isOrg
      ? `select=id,org_id,user_id,url,events,active,created_at&org_id=eq.${encodeURIComponent(ownerOrOrgId)}&active=eq.true`
      : `select=id,org_id,user_id,url,events,active,created_at&org_id=is.null&user_id=eq.${encodeURIComponent(ownerOrOrgId)}&active=eq.true`;
    const pgRows = await pgSelect<PgWebhookRow>('webhook_endpoints', filter);
    if (!pgRows) return local;

    const merged = new Map<string, WebhookEndpointRecord>();
    for (const r of pgRows) {
      merged.set(r.id, {
        id: r.id,
        orgId: r.org_id ?? undefined,
        userId: r.user_id,
        url: r.url,
        secret: '',
        events: r.events || [],
        active: r.active,
        createdAt: r.created_at
      });
    }
    for (const l of local) {
      if (!merged.has(l.id)) merged.set(l.id, l);
    }
    return Array.from(merged.values());
  },

  async deleteWebhookEndpoint(id: string, ownerOrOrgId: string, isOrg: boolean): Promise<boolean> {
    const bucket = webhooksByOrg.get(ownerOrOrgId) || [];
    const next = bucket.filter((w) => w.id !== id);
    const removedLocal = next.length !== bucket.length;
    if (removedLocal) {
      webhooksByOrg.set(ownerOrOrgId, next);
    }
    const filter = isOrg
      ? `id=eq.${encodeURIComponent(id)}&org_id=eq.${encodeURIComponent(ownerOrOrgId)}`
      : `id=eq.${encodeURIComponent(id)}&user_id=eq.${encodeURIComponent(ownerOrOrgId)}`;
    const deletedPg = await pgDelete('webhook_endpoints', filter);
    return removedLocal || deletedPg;
  }
};
