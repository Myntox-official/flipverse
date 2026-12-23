import type { Context } from 'hono';
import { pingPostgres } from '../../platform/postgres/client';
import type { AppEnv } from '../context';
import { writeJson } from '../httpx/respond';

export function handleLiveness(c: Context<AppEnv>): Response {
  return writeJson(c, 200, {
    status: 'ok',
    service: 'flipverse-worker-api',
    timestamp: new Date().toISOString()
  });
}

export async function handleReadiness(c: Context<AppEnv>): Promise<Response> {
  let db = 'unconfigured';
  if (c.env.HYPERDRIVE?.connectionString) {
    try {
      await pingPostgres(c.get('getSql')());
      db = 'ok';
    } catch {
      db = 'error';
    }
  }
  const r2 = c.get('r2').hasBucket() ? 'ok' : 'unconfigured';
  const healthy = db !== 'error';
  return writeJson(c, healthy ? 200 : 503, {
    status: healthy ? 'ready' : 'degraded',
    service: 'flipverse-worker-api',
    checks: { db, r2 },
    timestamp: new Date().toISOString()
  });
}

export async function handleHealth(c: Context<AppEnv>): Promise<Response> {
  return handleReadiness(c);
}

export function handleStorageStatus(c: Context<AppEnv>): Response {
  const cfg = c.get('config');
  const r2 = c.get('r2');
  return writeJson(c, 200, {
    configured: r2.hasBucket(),
    presignConfigured: r2.isPresignConfigured(),
    bucket: cfg.r2BucketName || 'flipverse',
    publicBaseUrl: cfg.r2PublicBaseUrl || null
  });
}
