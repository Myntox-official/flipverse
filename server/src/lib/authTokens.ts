import crypto from 'node:crypto';
import { getServerEnv } from '../config/env.js';
import { hmacSignBase64Url } from '../utils/crypto.js';

const PROCESS_EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');

function getShareCookieSecret(): string {
  const env = getServerEnv();
  return env.shareCookieSecret || env.clerkSecretKey || PROCESS_EPHEMERAL_SECRET;
}

function getAssetSigningSecret(): string {
  const env = getServerEnv();
  return env.assetSigningSecret || env.shareCookieSecret || PROCESS_EPHEMERAL_SECRET;
}

export function parseCookies(cookieHeader?: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    try {
      result[key] = decodeURIComponent(rawVal);
    } catch {
      result[key] = rawVal;
    }
  }
  return result;
}

interface ShareCookiePayload {
  fid: string;
  tok: string;
  exp: number;
}

export function signShareCookie(flipbookId: string, token: string, ttlSeconds = 14400): string {
  const payload: ShareCookiePayload = {
    fid: flipbookId,
    tok: token,
    exp: Date.now() + ttlSeconds * 1000
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = hmacSignBase64Url(encoded, getShareCookieSecret());
  return `${encoded}.${sig}`;
}

export function verifyShareCookie(
  cookieValue: string | undefined,
  expectedFlipbookId: string,
  expectedToken: string
): boolean {
  if (!cookieValue) return false;
  const dotIdx = cookieValue.indexOf('.');
  if (dotIdx <= 0) return false;
  const encoded = cookieValue.slice(0, dotIdx);
  const sig = cookieValue.slice(dotIdx + 1);
  if (!encoded || !sig) return false;

  const expectedSig = hmacSignBase64Url(encoded, getShareCookieSecret());
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return false;
  }

  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as ShareCookiePayload;
    return (
      payload.fid === expectedFlipbookId &&
      payload.tok === expectedToken &&
      typeof payload.exp === 'number' &&
      Date.now() < payload.exp
    );
  } catch {
    return false;
  }
}

export function signLocalAssetUrl(assetPath: string, flipbookId: string, ttlSeconds = 600): string {
  if (!assetPath.startsWith('/uploads/') && !assetPath.startsWith('/api/assets/r2/')) return assetPath;
  const cleanPath = assetPath.split('?')[0];
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const sig = hmacSignBase64Url(`${flipbookId}:${cleanPath}:${exp}`, getAssetSigningSecret());
  return `${cleanPath}?fid=${encodeURIComponent(flipbookId)}&exp=${exp}&sig=${encodeURIComponent(sig)}`;
}

export function verifyLocalAssetSignature(
  assetPath: string,
  flipbookId: string | undefined,
  expStr: string | undefined,
  sig: string | undefined
): boolean {
  if (!flipbookId || !expStr || !sig) return false;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || Math.floor(Date.now() / 1000) > exp) return false;
  const cleanPath = assetPath.split('?')[0];
  const expected = hmacSignBase64Url(`${flipbookId}:${cleanPath}:${exp}`, getAssetSigningSecret());
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

interface JwkEntry extends crypto.JsonWebKey {
  kid?: string;
  kty: string;
  n?: string;
  e?: string;
  alg?: string;
  use?: string;
}

const jwksCache = new Map<string, { keys: JwkEntry[]; fetchedAt: number }>();
const JWKS_CACHE_TTL_MS = 5 * 60 * 1000;

function isTrustedClerkIssuer(iss: unknown): iss is string {
  if (typeof iss !== 'string') return false;
  const configuredIssuer = getServerEnv().clerkIssuerUrl;
  if (configuredIssuer && iss === configuredIssuer.replace(/\/+$/, '')) {
    return true;
  }
  return /^https:\/\/[a-zA-Z0-9.-]+\.clerk\.accounts\.dev$/.test(iss);
}

async function getJwkForKid(jwksUrl: string, kid: string): Promise<JwkEntry | null> {
  const cached = jwksCache.get(jwksUrl);
  if (cached && Date.now() - cached.fetchedAt < JWKS_CACHE_TTL_MS) {
    const match = cached.keys.find((k) => k.kid === kid);
    if (match) return match;
  }

  const res = await fetch(jwksUrl, { signal: AbortSignal.timeout(4000) });
  if (!res.ok) return null;
  const data = (await res.json()) as { keys?: JwkEntry[] };
  const keys = Array.isArray(data.keys) ? data.keys : [];
  jwksCache.set(jwksUrl, { keys, fetchedAt: Date.now() });
  return keys.find((k) => k.kid === kid) || null;
}

export interface VerifiedClerkClaims {
  sub: string;
  email?: string;
  emailVerified?: boolean;
  name?: string;
}

export async function verifyClerkJwtHeader(authHeader?: string): Promise<VerifiedClerkClaims | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  const segments = token.split('.');
  if (segments.length !== 3) return null;

  const [headerB64, payloadB64, sigB64] = segments;
  if (!headerB64 || !payloadB64 || !sigB64) return null;

  let header: { alg?: string; kid?: string };
  let payload: {
    sub?: string;
    iss?: string;
    exp?: number;
    nbf?: number;
    email?: string;
    email_verified?: boolean;
    name?: string;
    full_name?: string;
  };
  try {
    header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8')) as { alg?: string; kid?: string };
    payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as typeof payload;
  } catch {
    return null;
  }

  if (header.alg !== 'RS256' || !header.kid || !payload.sub) return null;

  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== 'number' || nowSec - 30 >= payload.exp) return null;
  if (typeof payload.nbf === 'number' && nowSec + 30 < payload.nbf) return null;

  const configuredJwks = getServerEnv().clerkJwksUrl;
  const jwksUrl =
    configuredJwks ||
    (isTrustedClerkIssuer(payload.iss) ? `${payload.iss}/.well-known/jwks.json` : null);
  if (!jwksUrl) return null;

  try {
    const jwk = await getJwkForKid(jwksUrl, header.kid);
    if (!jwk) return null;
    const publicKey = crypto.createPublicKey({ key: jwk, format: 'jwk' });
    const signingInput = Buffer.from(`${headerB64}.${payloadB64}`, 'utf8');
    const signature = Buffer.from(sigB64, 'base64url');
    const valid = crypto.verify('RSA-SHA256', signingInput, publicKey, signature);
    if (!valid) return null;

    return {
      sub: payload.sub,
      email: typeof payload.email === 'string' ? payload.email : undefined,
      emailVerified: payload.email_verified === true,
      name:
        typeof payload.name === 'string'
          ? payload.name
          : typeof payload.full_name === 'string'
            ? payload.full_name
            : undefined
    };
  } catch {
    return null;
  }
}
