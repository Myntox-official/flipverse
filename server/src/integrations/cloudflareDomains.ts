import { getServerEnv } from '../config/env.js';
import { logger } from '../lib/logger.js';

export interface CloudflareCustomHostname {
  id: string;
  hostname: string;
  ssl?: {
    id?: string;
    type?: string;
    method?: string;
    status?: string;
    validation_records?: Array<{
      status?: string;
      txt_name?: string;
      txt_value?: string;
      cname_name?: string;
      cname_target?: string;
    }>;
  };
  ownership_verification?: {
    type?: string;
    name?: string;
    value?: string;
  };
  status?: string;
  created_at?: string;
}

interface CloudflareApiResponse<T> {
  success: boolean;
  errors: Array<{ code: number; message: string }>;
  result: T;
}

export function isCloudflareDomainsConfigured(): boolean {
  const env = getServerEnv();
  return Boolean(env.cloudflareZoneId && env.cloudflareApiToken);
}

export async function createCloudflareCustomHostname(
  domain: string,
  flipbookId: string
): Promise<CloudflareCustomHostname | undefined> {
  const { cloudflareZoneId: zoneId, cloudflareApiToken: token } = getServerEnv();
  const response = await fetch(`https://api.cloudflare.com/client/v4/zones/${zoneId}/custom_hostnames`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      hostname: domain,
      ssl: { method: 'http', type: 'dv', settings: { min_tls_version: '1.2' } },
      custom_metadata: { flipbookId }
    }),
    signal: AbortSignal.timeout(10000)
  });

  const data = (await response.json()) as CloudflareApiResponse<CloudflareCustomHostname>;
  if (data.success) return data.result;

  const alreadyExists = data.errors?.some((e) => e.code === 1406 || e.message?.toLowerCase().includes('already exists'));
  if (alreadyExists) {
    const existing = await findCloudflareCustomHostnameByDomain(domain);
    if (existing) return existing;
  }
  throw new Error(`Cloudflare API error: ${data.errors?.map((e) => e.message).join(', ') || 'Unknown error'}`);
}

export async function getCloudflareCustomHostnameById(id: string): Promise<CloudflareCustomHostname | undefined> {
  const { cloudflareZoneId: zoneId, cloudflareApiToken: token } = getServerEnv();
  const res = await fetch(`https://api.cloudflare.com/client/v4/zones/${zoneId}/custom_hostnames/${id}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(10000)
  });
  const data = (await res.json()) as CloudflareApiResponse<CloudflareCustomHostname>;
  return data.success ? data.result : undefined;
}

export async function findCloudflareCustomHostnameByDomain(
  domain: string
): Promise<CloudflareCustomHostname | undefined> {
  const { cloudflareZoneId: zoneId, cloudflareApiToken: token } = getServerEnv();
  const res = await fetch(
    `https://api.cloudflare.com/client/v4/zones/${zoneId}/custom_hostnames?hostname=${encodeURIComponent(domain)}`,
    {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(10000)
    }
  );
  const data = (await res.json()) as CloudflareApiResponse<CloudflareCustomHostname[]>;
  return data.success && data.result?.length > 0 ? data.result[0] : undefined;
}

export async function deleteCloudflareCustomHostname(id: string): Promise<void> {
  const { cloudflareZoneId: zoneId, cloudflareApiToken: token } = getServerEnv();
  try {
    const res = await fetch(`https://api.cloudflare.com/client/v4/zones/${zoneId}/custom_hostnames/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(10000)
    });
    const data = (await res.json()) as CloudflareApiResponse<{ id: string }>;
    if (!data.success) {
      logger.warn('cloudflareDomains', 'Cloudflare hostname delete warning', { id, errors: data.errors });
    }
  } catch (err: unknown) {
    logger.error('cloudflareDomains', 'Error deleting hostname on Cloudflare', {
      id,
      error: err instanceof Error ? err.message : String(err)
    });
  }
}
