import type { Context } from 'hono';
import { requireAuthIdentity } from '../../platform/clerk/verifier';
import { AuthService } from '../../service/authService';
import type { AppEnv } from '../context';
import { writeJson } from '../httpx/respond';

export async function handleGetMeAccess(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const orgId =
    (c.req.header('x-org-id') ?? '').trim() || (c.req.query('orgId') ?? '').trim();
  const authSvc = new AuthService(c.get('config'));
  const snap = await authSvc.getAccessSnapshot(c.get('getSql')(), c.env.CACHE_KV, identity, orgId);
  return writeJson(c, 200, snap);
}

export async function handleGetOAuthConnection(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const provider = (c.req.param('provider') ?? '').trim();
  const authSvc = new AuthService(c.get('config'));
  const info = await authSvc.getProviderOAuthToken(identity.clerkUserId, provider);
  return writeJson(c, 200, {
    connected: true,
    provider: info.provider,
    scopes: info.scopes
  });
}

export async function handleDeleteAccount(c: Context<AppEnv>): Promise<Response> {
  const identity = requireAuthIdentity(c.get('identity'));
  const authSvc = new AuthService(c.get('config'));
  let waitUntil: ((p: Promise<unknown>) => void) | undefined;
  try {
    const execCtx = c.executionCtx;
    waitUntil = (p) => execCtx.waitUntil(p);
  } catch {
    waitUntil = undefined;
  }
  await authSvc.deleteAccount(
    c.get('getSql')(),
    c.env.CACHE_KV,
    c.get('r2'),
    identity.clerkUserId,
    waitUntil
  );
  return writeJson(c, 200, { deleted: true, userId: identity.clerkUserId });
}
