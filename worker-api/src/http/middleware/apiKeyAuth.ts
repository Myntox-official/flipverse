import type { MiddlewareHandler } from 'hono';
import { ErrorCodes } from '../../apperr/codes';
import { AppError } from '../../apperr/error';
import {
  deleteEdgeCacheKey,
  readEdgeCacheJson,
  writeEdgeCacheJson
} from '../../platform/cache/edgeCache';
import type { PgExecutor } from '../../platform/postgres/tx';
import type { ApiKeyScope } from '../../service/rbacPolicy';
import { sha256Hex } from '../../util/crypto';
import { scheduleBackground, type AppEnv } from '../context';

export interface VerifiedApiKeyContext {
  keyId: string;
  workspaceId: string;
  createdBy: string;
  scopes: ApiKeyScope[];
  subscriptionStatus: string;
  plan: string;
  lastUsedAt: string | null;
}

const API_KEY_PREFIX = 'fv_live_';
const CACHE_NAMESPACE = 'apikey';
const CACHE_TTL_SEC = 60;
const TOUCH_INTERVAL_MS = 5 * 60 * 1000;

export function extractRawApiKey(req: Request): string | null {
  const xKey = req.headers.get('X-API-Key')?.trim();
  if (xKey && xKey.startsWith(API_KEY_PREFIX)) {
    return xKey;
  }
  const auth = req.headers.get('Authorization')?.trim();
  if (auth && auth.toLowerCase().startsWith('bearer ')) {
    const token = auth.slice(7).trim();
    if (token.startsWith(API_KEY_PREFIX)) {
      return token;
    }
  }
  return null;
}

export async function invalidateApiKeyCache(keyHash: string): Promise<void> {
  await deleteEdgeCacheKey(CACHE_NAMESPACE, keyHash);
}

export function generateApiKeyToken(): { plaintext: string; prefix: string } {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  const alphabet = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
  let body = '';
  for (let i = 0; i < bytes.length; i += 1) {
    body += alphabet[bytes[i] % alphabet.length];
  }
  const plaintext = `${API_KEY_PREFIX}${body}`;
  return { plaintext, prefix: plaintext.slice(0, 12) };
}

export async function revokeCreatorKeysInWorkspace(
  tx: PgExecutor,
  workspaceId: string,
  targetUserId: string,
  revokedBy: string
): Promise<string[]> {
  const rows = (await tx`
    UPDATE public.developer_api_keys
    SET revoked_at = now(), revoked_by = ${revokedBy}
    WHERE workspace_id = ${workspaceId}::uuid
      AND created_by = ${targetUserId}
      AND revoked_at IS NULL
    RETURNING key_hash
  `) as unknown as Array<{ key_hash: string }>;
  return rows.map((r) => r.key_hash);
}

export const optionalApiKeyAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  const rawKey = extractRawApiKey(c.req.raw);
  if (!rawKey) {
    await next();
    return;
  }

  const keyHash = await sha256Hex(rawKey);
  let ctx = await readEdgeCacheJson<VerifiedApiKeyContext>(CACHE_NAMESPACE, keyHash);

  if (!ctx) {
    const sql = c.get('getSql')();
    const rows = (await sql`
      SELECT
        k.id::text AS id,
        k.workspace_id::text AS workspace_id,
        k.created_by,
        k.scopes,
        k.revoked_at,
        k.expires_at,
        k.last_used_at,
        w.deleted_at AS ws_deleted_at,
        w.plan AS ws_plan,
        w.subscription_status AS ws_status,
        wm.status AS creator_status,
        wm.role AS creator_role
      FROM public.developer_api_keys k
      JOIN public.workspaces w ON w.id = k.workspace_id
      LEFT JOIN public.workspace_members wm
        ON wm.workspace_id = k.workspace_id AND wm.user_id = k.created_by
      WHERE k.key_hash = ${keyHash}
      LIMIT 1
    `) as unknown as Array<{
      id: string;
      workspace_id: string;
      created_by: string;
      scopes: string[];
      revoked_at: Date | string | null;
      expires_at: Date | string | null;
      last_used_at: Date | string | null;
      ws_deleted_at: Date | string | null;
      ws_plan: string;
      ws_status: string;
      creator_status: string | null;
      creator_role: string | null;
    }>;

    const row = rows[0];
    if (!row || row.revoked_at || row.ws_deleted_at) {
      throw new AppError({
        status: 401,
        code: ErrorCodes.AuthSessionRevoked,
        message: 'Invalid or revoked API key.'
      });
    }
    if (row.expires_at && new Date(row.expires_at).getTime() <= Date.now()) {
      throw new AppError({
        status: 401,
        code: ErrorCodes.AuthTokenExpired,
        message: 'API key expired.'
      });
    }
    if (row.creator_status !== 'active' || row.creator_role !== 'admin') {
      throw new AppError({
        status: 401,
        code: ErrorCodes.AuthSessionRevoked,
        message: 'API key creator is no longer an active workspace admin.'
      });
    }

    ctx = {
      keyId: row.id,
      workspaceId: row.workspace_id,
      createdBy: row.created_by,
      scopes: Array.isArray(row.scopes) ? (row.scopes as ApiKeyScope[]) : [],
      subscriptionStatus: row.ws_status,
      plan: row.ws_plan,
      lastUsedAt: row.last_used_at ? new Date(row.last_used_at).toISOString() : null
    };

    scheduleBackground(c, writeEdgeCacheJson(CACHE_NAMESPACE, keyHash, ctx, CACHE_TTL_SEC, 60), 'apikey_cache_put');
  }

  const headerWs = (c.req.header('X-Workspace-Id') ?? c.req.header('X-Org-Id') ?? '').trim();
  if (headerWs && headerWs !== ctx.workspaceId) {
    throw new AppError({
      status: 403,
      code: ErrorCodes.ForbiddenWorkspace,
      message: 'API key cannot access another workspace.'
    });
  }

  if (c.env.RATE_LIMITER_STD) {
    const rl = await c.env.RATE_LIMITER_STD.limit({ key: `apikey:${ctx.keyId}` });
    if (!rl.success) {
      throw new AppError({
        status: 429,
        code: ErrorCodes.RateLimited,
        message: 'API key rate limit exceeded.'
      });
    }
  }

  const lastMs = ctx.lastUsedAt ? new Date(ctx.lastUsedAt).getTime() : 0;
  if (Date.now() - lastMs > TOUCH_INTERVAL_MS) {
    const sql = c.get('getSql')();
    const ip = c.req.header('CF-Connecting-IP') ?? '';
    scheduleBackground(
      c,
      sql`
        UPDATE public.developer_api_keys
        SET last_used_at = now(), last_used_ip = ${ip}
        WHERE id = ${ctx.keyId}::uuid
          AND (last_used_at IS NULL OR last_used_at < now() - interval '5 minutes')
      `,
      'apikey_touch'
    );
  }

  c.set('apiKey', ctx);
  c.set('activeWorkspaceId', ctx.workspaceId);
  await next();
};

export function requireApiScopeOrSession(scope: ApiKeyScope): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const apiKey = c.get('apiKey');
    if (apiKey) {
      if (!apiKey.scopes.includes(scope)) {
        throw new AppError({
          status: 403,
          code: ErrorCodes.Forbidden,
          message: `API key missing required scope: ${scope}`
        });
      }
      const isWrite = scope.endsWith(':write') || scope.endsWith(':manage');
      if (isWrite && (apiKey.subscriptionStatus === 'canceled' || apiKey.subscriptionStatus === 'unpaid')) {
        throw new AppError({
          status: 403,
          code: ErrorCodes.OrgBillingFrozen,
          message: 'Workspace billing is frozen.'
        });
      }
    }
    await next();
  };
}

export const blockApiKeySessionOnly: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (c.get('apiKey')) {
    throw new AppError({
      status: 403,
      code: ErrorCodes.Forbidden,
      message: 'This endpoint requires an authenticated user session.'
    });
  }
  await next();
};
