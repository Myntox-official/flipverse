import { createLocalJWKSet, jwtVerify, type JSONWebKeySet, type JWTPayload } from 'jose';
import { ErrorCodes } from '../../apperr/codes';
import { unauthorized } from '../../apperr/error';
import type { AppConfig } from '../../config/env';
import type { AuthIdentity } from '../../domain/user';
import { readEdgeCacheJson, writeEdgeCacheJson } from '../cache/edgeCache';

interface CachedJwks {
  keySet: JSONWebKeySet;
  etag: string | null;
  fetchedAt: number;
}

const JWKS_TTL_MS = 15 * 60 * 1000;
const JWKS_STALE_MS = 4 * 60 * 1000;
const JWKS_MISS_COOLDOWN_MS = 30 * 1000;

export type VerifyFailureReason = 'missing' | 'expired' | 'invalid' | 'revoked';

export interface VerifyTokenResult {
  ok: boolean;
  identity?: AuthIdentity;
  reason?: VerifyFailureReason;
}

interface ClerkJwtPayload extends JWTPayload {
  sid?: string;
  sts?: string;
  azp?: string;
  org_id?: string;
  org_role?: string;
  email?: string;
  email_verified?: boolean;
  name?: string;
  full_name?: string;
}

function decodeBase64UrlJson(segment: string): Record<string, unknown> | null {
  try {
    const padded = segment.replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (padded.length % 4)) % 4;
    const decoded = atob(padded + '='.repeat(padLen));
    const parsed = JSON.parse(decoded);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function extractBearerOrSessionToken(headers: Headers): string {
  const auth = headers.get('authorization') ?? '';
  if (auth.startsWith('Bearer ')) {
    const tok = auth.slice('Bearer '.length).trim();
    if (tok) return tok;
  }
  const cookieHeader = headers.get('cookie') ?? '';
  if (cookieHeader) {
    const pairs = cookieHeader.split(';');
    for (const pair of pairs) {
      const eq = pair.indexOf('=');
      if (eq === -1) continue;
      const name = pair.slice(0, eq).trim();
      if (name === '__session') {
        const val = pair.slice(eq + 1).trim();
        if (val) return decodeURIComponent(val);
      }
    }
  }
  return '';
}

export function requireAuthIdentity(identity: AuthIdentity | undefined): AuthIdentity {
  if (!identity || !identity.clerkUserId) {
    throw unauthorized();
  }
  return identity;
}

export class ClerkJwtVerifier {
  private readonly issuerUrl: string;
  private readonly jwksUrl: string;
  private readonly authorizedParties: Set<string>;
  private readonly cache = new Map<string, CachedJwks>();
  private readonly inFlight = new Map<string, Promise<JSONWebKeySet>>();
  private readonly lastMissRefreshAt = new Map<string, number>();

  constructor(cfg: Pick<AppConfig, 'clerkIssuerUrl' | 'clerkJwksUrl' | 'clerkAuthorizedParties'>) {
    this.issuerUrl = (cfg.clerkIssuerUrl ?? '').trim().replace(/\/+$/, '');
    this.jwksUrl = (cfg.clerkJwksUrl ?? '').trim();
    this.authorizedParties = new Set(
      (cfg.clerkAuthorizedParties ?? [])
        .map((p) => p.trim().replace(/\/+$/, ''))
        .filter((p) => p.length > 0)
    );
  }

  private peekToken(token: string): { kid: string; iss: string } | null {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const hdr = decodeBase64UrlJson(parts[0]);
    const pld = decodeBase64UrlJson(parts[1]);
    const kid = typeof hdr?.kid === 'string' ? hdr.kid : '';
    const iss = typeof pld?.iss === 'string' ? pld.iss.replace(/\/+$/, '') : '';
    if (!kid) return null;
    return { kid, iss };
  }

  private async refreshJwks(url: string, prevETag: string | null): Promise<JSONWebKeySet> {
    const existing = this.inFlight.get(url);
    if (existing) return existing;

    const promise = (async () => {
      const headers: Record<string, string> = {};
      if (prevETag) headers['If-None-Match'] = prevETag;
      const res = await fetch(url, {
        headers,
        signal: AbortSignal.timeout(5000)
      });
      if (res.status === 304) {
        const cur = this.cache.get(url);
        if (cur) {
          cur.fetchedAt = Date.now();
          this.cache.set(url, cur);
          return cur.keySet;
        }
      }
      if (!res.ok) {
        throw new Error(`jwks endpoint returned status ${res.status}`);
      }
      const keySet = (await res.json()) as JSONWebKeySet;
      this.cache.set(url, {
        keySet,
        etag: res.headers.get('etag'),
        fetchedAt: Date.now()
      });
      await writeEdgeCacheJson('jwks', url, keySet, 900, 300);
      return keySet;
    })();

    this.inFlight.set(url, promise);
    try {
      return await promise;
    } finally {
      this.inFlight.delete(url);
    }
  }

  private async resolveKeySet(url: string, kid: string): Promise<JSONWebKeySet> {
    const entry = this.cache.get(url);
    if (entry) {
      const age = Date.now() - entry.fetchedAt;
      const hasKid = entry.keySet.keys?.some((k) => k.kid === kid);
      if (age < JWKS_TTL_MS && hasKid) {
        if (age >= JWKS_STALE_MS) {
          void this.refreshJwks(url, entry.etag).catch(() => undefined);
        }
        return entry.keySet;
      }
    }
    const edgeCached = await readEdgeCacheJson<JSONWebKeySet>('jwks', url);
    if (edgeCached && edgeCached.keys?.some((k) => k.kid === kid)) {
      this.cache.set(url, {
        keySet: edgeCached,
        etag: null,
        fetchedAt: Date.now()
      });
      return edgeCached;
    }
    if (entry) {
      const hasKid = entry.keySet.keys?.some((k) => k.kid === kid);
      const lastMiss = this.lastMissRefreshAt.get(url) ?? 0;
      if (!hasKid && Date.now() - lastMiss < JWKS_MISS_COOLDOWN_MS) {
        return entry.keySet;
      }
      if (!hasKid) {
        this.lastMissRefreshAt.set(url, Date.now());
      }
    }
    return this.refreshJwks(url, entry?.etag ?? null);
  }

  setCachedKeySetForTest(url: string, keySet: JSONWebKeySet): void {
    this.cache.set(url, { keySet, etag: null, fetchedAt: Date.now() });
  }

  async verifyTokenDetailed(token: string): Promise<VerifyTokenResult> {
    if (!token) return { ok: false, reason: 'missing' };
    const peek = this.peekToken(token);
    if (!peek) return { ok: false, reason: 'invalid' };
    if (this.issuerUrl && peek.iss !== this.issuerUrl) {
      return { ok: false, reason: 'invalid' };
    }
    const targetJwksUrl =
      this.jwksUrl || (this.issuerUrl && peek.iss === this.issuerUrl ? `${peek.iss}/.well-known/jwks.json` : '');
    if (!targetJwksUrl) return { ok: false, reason: 'invalid' };

    let keySet: JSONWebKeySet;
    try {
      keySet = await this.resolveKeySet(targetJwksUrl, peek.kid);
    } catch {
      return { ok: false, reason: 'invalid' };
    }

    try {
      const localJwks = createLocalJWKSet(keySet);
      const { payload } = await jwtVerify<ClerkJwtPayload>(token, localJwks, {
        algorithms: ['RS256'],
        clockTolerance: 30,
        issuer: this.issuerUrl || undefined
      });
      if (typeof payload.sub !== 'string' || !payload.sub.trim()) {
        return { ok: false, reason: 'invalid' };
      }
      if (payload.sts === 'revoked' || payload.sts === 'ended') {
        return { ok: false, reason: 'revoked' };
      }
      if (this.authorizedParties.size > 0) {
        if (typeof payload.azp !== 'string' || !payload.azp.trim()) {
          return { ok: false, reason: 'invalid' };
        }
        const normalizedAzp = payload.azp.trim().replace(/\/+$/, '');
        if (!this.authorizedParties.has(normalizedAzp)) {
          return { ok: false, reason: 'invalid' };
        }
      }
      return {
        ok: true,
        identity: {
          clerkUserId: payload.sub,
          sessionId: typeof payload.sid === 'string' ? payload.sid : '',
          orgId: typeof payload.org_id === 'string' ? payload.org_id : '',
          orgRole: typeof payload.org_role === 'string' ? payload.org_role : '',
          email: typeof payload.email === 'string' ? payload.email : '',
          emailVerified: Boolean(payload.email_verified),
          name:
            typeof payload.name === 'string' && payload.name
              ? payload.name
              : typeof payload.full_name === 'string'
                ? payload.full_name
                : ''
        }
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message.toLowerCase() : '';
      const name = err instanceof Error ? err.name : '';
      if (name === 'JWTExpired' || msg.includes('expired')) {
        return { ok: false, reason: 'expired' };
      }
      return { ok: false, reason: 'invalid' };
    }
  }

  async verifyToken(token: string): Promise<AuthIdentity | null> {
    const res = await this.verifyTokenDetailed(token);
    return res.ok && res.identity ? res.identity : null;
  }

  static failureCode(reason: VerifyFailureReason | undefined): string {
    if (reason === 'expired') return ErrorCodes.AuthTokenExpired;
    if (reason === 'revoked') return ErrorCodes.AuthSessionRevoked;
    return ErrorCodes.AuthInvalidSignature;
  }
}
