import type { Context } from 'hono';
import { requireAuthIdentity } from '../../platform/clerk/verifier';
import { PrivacyService } from '../../service/privacyService';
import type { AppEnv } from '../context';
import { writeJson } from '../httpx/respond';

const privacySvc = new PrivacyService();

function scheduleBackground(c: Context<AppEnv>, promise: Promise<unknown>): void {
  try {
    c.executionCtx.waitUntil(promise);
  } catch {
    void promise;
  }
}

export async function handleRequestPrivacyExport(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const { view, backgroundTask } = await privacySvc.requestExport(
    c.get('getSql')(),
    c.get('r2'),
    identity
  );
  scheduleBackground(c, backgroundTask);
  return writeJson(c, 202, { export: view });
}

export async function handleListPrivacyExports(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const exports = await privacySvc.listExports(
    c.get('getSql')(),
    c.get('r2'),
    identity.clerkUserId
  );
  return writeJson(c, 200, { exports });
}

export async function handleGetPrivacyExport(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const exportId = (c.req.param('exportId') ?? '').trim();
  const view = await privacySvc.getExport(
    c.get('getSql')(),
    c.get('r2'),
    exportId,
    identity.clerkUserId
  );
  return writeJson(c, 200, { export: view });
}

export async function handleDownloadPrivacyExport(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const exportId = (c.req.param('exportId') ?? '').trim();
  const { body, filename, size } = await privacySvc.streamExportDownload(
    c.get('getSql')(),
    c.get('r2'),
    exportId,
    identity.clerkUserId
  );
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Disposition': `attachment; filename="${filename}"`,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store'
  });
  if (size !== undefined && size >= 0) {
    headers.set('Content-Length', String(size));
  }
  return new Response(body, { status: 200, headers });
}
