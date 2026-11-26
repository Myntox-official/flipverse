import crypto from 'node:crypto';
import { getServerEnv } from '../../config/env.js';
import { AuthError, ForbiddenError, NotFoundError, ValidationError } from '../../errors/AppError.js';
import {
  createCloudflareCustomHostname,
  deleteCloudflareCustomHostname,
  findCloudflareCustomHostnameByDomain,
  getCloudflareCustomHostnameById,
  isCloudflareDomainsConfigured,
  type CloudflareCustomHostname
} from '../../integrations/cloudflareDomains.js';
import {
  domainRepository,
  normalizeDomain,
  type CustomDomainRecord,
  type VerificationDnsRecord
} from '../../repositories/domainRepository.js';
import { flipbookRepository } from '../../repositories/flipbookRepository.js';
import type { AuthContext } from '../../types/index.js';
import { canManageFlipbook } from '../flipbooks/permissionService.js';

export { normalizeDomain, type CustomDomainRecord, type VerificationDnsRecord };
export { isCloudflareDomainsConfigured as isCloudflareConfigured };

const DOMAIN_REGEX = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/i;

export function isValidDomain(domain: string): boolean {
  return DOMAIN_REGEX.test(domain);
}

function extractCloudflareVerificationDns(
  cleanDomain: string,
  cfResult?: CloudflareCustomHostname
): VerificationDnsRecord {
  const fallbackCname = getServerEnv().cloudflareCnameTarget;

  if (cfResult?.ownership_verification?.name && cfResult?.ownership_verification?.value) {
    return {
      type: (cfResult.ownership_verification.type || 'TXT').toUpperCase(),
      name: cfResult.ownership_verification.name,
      value: cfResult.ownership_verification.value
    };
  }

  if (cfResult?.ssl?.validation_records && cfResult.ssl.validation_records.length > 0) {
    const vRec = cfResult.ssl.validation_records[0];
    if (vRec.txt_name && vRec.txt_value) {
      return { type: 'TXT', name: vRec.txt_name, value: vRec.txt_value };
    }
    if (vRec.cname_name && vRec.cname_target) {
      return { type: 'CNAME', name: vRec.cname_name, value: vRec.cname_target };
    }
  }

  return { type: 'CNAME', name: cleanDomain, value: fallbackCname };
}

export async function addCustomDomain(domain: string, flipbookId: string): Promise<CustomDomainRecord> {
  if (!domain || typeof domain !== 'string') throw new Error('Custom domain is required.');
  if (!flipbookId || typeof flipbookId !== 'string') throw new Error('flipbookId is required.');

  const cleanDomain = normalizeDomain(domain);
  if (!isValidDomain(cleanDomain)) {
    throw new Error(`Invalid domain format: "${domain}". Must be a valid FQDN like "catalog.mybrand.com".`);
  }

  const existing = domainRepository.get(cleanDomain);
  if (existing) {
    if (existing.flipbookId !== flipbookId) {
      existing.flipbookId = flipbookId;
      existing.updatedAt = new Date().toISOString();
      await domainRepository.save(existing);
    }
    return existing;
  }

  if (!isCloudflareDomainsConfigured()) {
    throw new Error(
      'Cloudflare Custom Domains API credentials (CLOUDFLARE_ZONE_ID, CLOUDFLARE_API_TOKEN) are not configured on the server.'
    );
  }

  const cfResult = await createCloudflareCustomHostname(cleanDomain, flipbookId);
  const now = new Date().toISOString();
  const record: CustomDomainRecord = {
    id: crypto.randomUUID(),
    domain: cleanDomain,
    flipbookId,
    status: cfResult?.status || 'pending',
    sslStatus: cfResult?.ssl?.status || 'pending_validation',
    verificationDns: extractCloudflareVerificationDns(cleanDomain, cfResult),
    cnameTarget: getServerEnv().cloudflareCnameTarget,
    cloudflareCustomHostnameId: cfResult?.id,
    createdAt: now,
    updatedAt: now
  };
  await domainRepository.save(record);
  return record;
}

export async function verifyCustomDomain(
  domain: string
): Promise<{ sslStatus: string; verificationDns: VerificationDnsRecord }> {
  const cleanDomain = normalizeDomain(domain);
  const record = domainRepository.get(cleanDomain);
  if (!record) throw new Error(`Custom domain "${domain}" not found.`);

  if (!isCloudflareDomainsConfigured()) {
    throw new Error(
      'Cloudflare Custom Domains API credentials (CLOUDFLARE_ZONE_ID, CLOUDFLARE_API_TOKEN) are not configured on the server.'
    );
  }

  const cfResult = record.cloudflareCustomHostnameId
    ? await getCloudflareCustomHostnameById(record.cloudflareCustomHostnameId)
    : await findCloudflareCustomHostnameByDomain(cleanDomain);

  if (cfResult) {
    if (!record.cloudflareCustomHostnameId) record.cloudflareCustomHostnameId = cfResult.id;
    record.sslStatus = cfResult.ssl?.status || cfResult.status || 'pending_validation';
    if (cfResult.status === 'active' && (record.sslStatus === 'active' || record.sslStatus === 'pending_deployment')) {
      record.status = 'active';
    }
    record.verificationDns = extractCloudflareVerificationDns(cleanDomain, cfResult);
    record.updatedAt = new Date().toISOString();
    await domainRepository.save(record);
  }

  return { sslStatus: record.sslStatus, verificationDns: record.verificationDns };
}

export async function removeCustomDomain(domain: string): Promise<boolean> {
  const cleanDomain = normalizeDomain(domain);
  const record = domainRepository.get(cleanDomain);
  if (!record) return false;

  if (isCloudflareDomainsConfigured() && record.cloudflareCustomHostnameId) {
    await deleteCloudflareCustomHostname(record.cloudflareCustomHostnameId);
  }
  return domainRepository.remove(cleanDomain);
}

export function listCustomDomains(flipbookId?: string): CustomDomainRecord[] {
  return domainRepository.list(flipbookId);
}

export function getCustomDomain(domain: string): CustomDomainRecord | undefined {
  return domainRepository.get(domain);
}

export function findFlipbookIdByDomain(domain: string): string | undefined {
  return domainRepository.findFlipbookIdByDomain(domain);
}

export function _resetStoreForTesting(): void {
  domainRepository.resetForTesting();
}

export async function listDomainsForBookAuthorized(auth: AuthContext, flipbookId: string) {
  if (!auth.authenticated) throw new AuthError('Authentication required.');
  const fb = flipbookRepository.findById(flipbookId);
  if (!fb) throw new NotFoundError('Flipbook not found.');
  if (!(await canManageFlipbook(auth, fb))) throw new ForbiddenError('Forbidden');
  return listCustomDomains(flipbookId);
}

export async function addCustomDomainAuthorized(auth: AuthContext, domain: unknown, flipbookId: unknown) {
  if (!auth.authenticated) throw new AuthError('Authentication required.');
  if (!domain || !flipbookId || typeof domain !== 'string' || typeof flipbookId !== 'string') {
    throw new ValidationError('Domain and flipbookId are required.');
  }
  const fb = flipbookRepository.findById(flipbookId);
  if (!fb) throw new NotFoundError('Flipbook not found.');
  if (!(await canManageFlipbook(auth, fb))) throw new ForbiddenError('Forbidden');
  try {
    return await addCustomDomain(domain, flipbookId);
  } catch (err: unknown) {
    throw new ValidationError(err instanceof Error ? err.message : 'Failed to add custom domain.');
  }
}

export async function verifyCustomDomainAuthorized(auth: AuthContext, domain: string) {
  if (!auth.authenticated) throw new AuthError('Authentication required.');
  const flipbookId = findFlipbookIdByDomain(domain);
  const fb = flipbookId ? flipbookRepository.findById(flipbookId) : undefined;
  if (!fb || !(await canManageFlipbook(auth, fb))) throw new ForbiddenError('Forbidden');
  try {
    return await verifyCustomDomain(domain);
  } catch (err: unknown) {
    throw new NotFoundError(err instanceof Error ? err.message : 'Custom domain not found.');
  }
}

export async function removeCustomDomainAuthorized(auth: AuthContext, domain: string) {
  if (!auth.authenticated) throw new AuthError('Authentication required.');
  const flipbookId = findFlipbookIdByDomain(domain);
  const fb = flipbookId ? flipbookRepository.findById(flipbookId) : undefined;
  if (!fb || !(await canManageFlipbook(auth, fb))) throw new ForbiddenError('Forbidden');
  const success = await removeCustomDomain(domain);
  return { success };
}
