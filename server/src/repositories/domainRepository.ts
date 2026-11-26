import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, pgDelete, pgUpsert } from '../db/client.js';
import { logger } from '../lib/logger.js';

export interface VerificationDnsRecord {
  type: string;
  name: string;
  value: string;
}

export interface CustomDomainRecord {
  id: string;
  domain: string;
  flipbookId: string;
  status: string;
  sslStatus: string;
  verificationDns: VerificationDnsRecord;
  cnameTarget?: string;
  cloudflareCustomHostnameId?: string;
  createdAt: string;
  updatedAt: string;
}

const DOMAINS_FILE = path.join(DATA_DIR, 'custom_domains.json');
const domainsCache = new Map<string, CustomDomainRecord>();

export function normalizeDomain(rawDomain: string): string {
  let domain = (rawDomain || '').trim().toLowerCase();
  domain = domain.replace(/^https?:\/\//i, '');
  domain = domain.replace(/\/.*$/, '');
  domain = domain.replace(/:\d+$/, '');
  return domain;
}

function loadFromDisk(): void {
  try {
    if (fs.existsSync(DOMAINS_FILE)) {
      const records = JSON.parse(fs.readFileSync(DOMAINS_FILE, 'utf-8')) as CustomDomainRecord[];
      domainsCache.clear();
      for (const rec of records) {
        if (rec?.domain) domainsCache.set(normalizeDomain(rec.domain), rec);
      }
    }
  } catch (err: unknown) {
    logger.warn('domainRepository', 'Failed loading custom_domains.json', {
      error: err instanceof Error ? err.message : String(err)
    });
  }
}

function saveToDisk(): void {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(DOMAINS_FILE, JSON.stringify(Array.from(domainsCache.values()), null, 2), 'utf-8');
  } catch (err: unknown) {
    logger.warn('domainRepository', 'Failed saving custom_domains.json', {
      error: err instanceof Error ? err.message : String(err)
    });
  }
}

loadFromDisk();

export const domainRepository = {
  get(domain: string): CustomDomainRecord | undefined {
    return domainsCache.get(normalizeDomain(domain));
  },

  list(flipbookId?: string): CustomDomainRecord[] {
    const all = Array.from(domainsCache.values());
    return flipbookId ? all.filter((rec) => rec.flipbookId === flipbookId) : all;
  },

  findFlipbookIdByDomain(domain: string): string | undefined {
    return domainsCache.get(normalizeDomain(domain))?.flipbookId;
  },

  async save(record: CustomDomainRecord): Promise<void> {
    domainsCache.set(normalizeDomain(record.domain), record);
    saveToDisk();
    await pgUpsert(
      'custom_domains',
      {
        id: record.id,
        domain: record.domain,
        flipbook_id: record.flipbookId,
        status: record.status,
        ssl_status: record.sslStatus,
        verification_dns: record.verificationDns,
        cname_target: record.cnameTarget || null,
        cloudflare_custom_hostname_id: record.cloudflareCustomHostnameId || null,
        updated_at: record.updatedAt
      },
      'domain'
    );
  },

  async remove(domain: string): Promise<boolean> {
    const clean = normalizeDomain(domain);
    const existed = domainsCache.delete(clean);
    if (!existed) return false;
    saveToDisk();
    await pgDelete('custom_domains', `domain=eq.${encodeURIComponent(clean)}`);
    return true;
  },

  resetForTesting(): void {
    domainsCache.clear();
    try {
      if (fs.existsSync(DOMAINS_FILE)) fs.unlinkSync(DOMAINS_FILE);
    } catch {
      void 0;
    }
  }
};
