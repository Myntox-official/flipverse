import { Hono } from 'hono';
import { describe, expect, it, vi } from 'vitest';
import { applySecurityHeaders } from '../../workers/edge-router';
import { sanitizeExternalUrl, sanitizeRedirectPath } from '../../frontend/src/utils/safeUrl';
import { loadConfig } from '../src/config/env';
import { signUnlockCookieValue } from '../src/http/handlers/sharingHandler';
import { isCookieCsrfAllowed, requireClerkAuth } from '../src/http/middleware/clerkAuth';
import { corsSecurityMiddleware } from '../src/http/middleware/corsSecurity';
import { ClerkJwtVerifier } from '../src/platform/clerk/verifier';
import { getClientIp } from '../src/util/crypto';

function b64u(obj: unknown): string {
  return btoa(JSON.stringify(obj))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

describe('Auth Security Batch 1: JWT, session revocation & client IP', () => {
  it('rejects non-RS256 JWTs (alg: none and HS256 confusion)', async () => {
    const verifier = new ClerkJwtVerifier({
      clerkIssuerUrl: 'https://example.clerk.accounts.dev',
      clerkJwksUrl: 'https://example.clerk.accounts.dev/.well-known/jwks.json',
      clerkAuthorizedParties: ['https://flipverse-books.vercel.app']
    });
    verifier.setCachedKeySetForTest(
      'https://example.clerk.accounts.dev/.well-known/jwks.json',
      { keys: [{ kty: 'RSA', kid: 'k1', use: 'sig', n: 'abc', e: 'AQAB' }] }
    );

    const noneTok = `${b64u({ alg: 'none', kid: 'k1' })}.${b64u({
      iss: 'https://example.clerk.accounts.dev',
      sub: 'u1',
      azp: 'https://flipverse-books.vercel.app'
    })}.`;
    expect(await verifier.verifyTokenDetailed(noneTok)).toEqual({ ok: false, reason: 'invalid' });

    const hsTok = `${b64u({ alg: 'HS256', kid: 'k1' })}.${b64u({
      iss: 'https://example.clerk.accounts.dev',
      sub: 'u1',
      azp: 'https://flipverse-books.vercel.app'
    })}.sig`;
    expect(await verifier.verifyTokenDetailed(hsTok)).toEqual({ ok: false, reason: 'invalid' });
  });

  it('rejects tokens missing azp when authorizedParties is configured and rejects revoked sts', async () => {
    const pair = (await crypto.subtle.generateKey(
      {
        name: 'RSASSA-PKCS1-v1_5',
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: 'SHA-256'
      },
      true,
      ['sign', 'verify']
    )) as CryptoKeyPair;
    const pubJwk = (await crypto.subtle.exportKey('jwk', pair.publicKey)) as unknown as Record<string, unknown>;
    pubJwk.kid = 'k_rs';
    pubJwk.use = 'sig';
    pubJwk.alg = 'RS256';

    const verifier = new ClerkJwtVerifier({
      clerkIssuerUrl: 'https://example.clerk.accounts.dev',
      clerkJwksUrl: 'https://example.clerk.accounts.dev/.well-known/jwks.json',
      clerkAuthorizedParties: ['https://flipverse-books.vercel.app']
    });
    verifier.setCachedKeySetForTest(
      'https://example.clerk.accounts.dev/.well-known/jwks.json',
      { keys: [pubJwk as never] }
    );

    const signJwt = async (payload: Record<string, unknown>) => {
      const data = `${b64u({ alg: 'RS256', typ: 'JWT', kid: 'k_rs' })}.${b64u(payload)}`;
      const sig = await crypto.subtle.sign(
        'RSASSA-PKCS1-v1_5',
        pair.privateKey,
        new TextEncoder().encode(data)
      );
      const sigB64 = btoa(String.fromCharCode(...new Uint8Array(sig)))
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');
      return `${data}.${sigB64}`;
    };

    const now = Math.floor(Date.now() / 1000);
    const noAzp = await signJwt({
      iss: 'https://example.clerk.accounts.dev',
      sub: 'user_1',
      sid: 'sess_1',
      exp: now + 300
    });
    expect(await verifier.verifyTokenDetailed(noAzp)).toEqual({ ok: false, reason: 'invalid' });

    const revokedSts = await signJwt({
      iss: 'https://example.clerk.accounts.dev',
      sub: 'user_1',
      sid: 'sess_1',
      sts: 'revoked',
      azp: 'https://flipverse-books.vercel.app',
      exp: now + 300
    });
    expect(await verifier.verifyTokenDetailed(revokedSts)).toEqual({ ok: false, reason: 'revoked' });

    const validTok = await signJwt({
      iss: 'https://example.clerk.accounts.dev',
      sub: 'user_1',
      sid: 'sess_valid',
      azp: 'https://flipverse-books.vercel.app',
      exp: now + 300
    });
    const okRes = await verifier.verifyTokenDetailed(validTok);
    expect(okRes.ok).toBe(true);
  });

  it('throttles JWKS kid-miss refreshes within the 30s cooldown window', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({ keys: [{ kty: 'RSA', kid: 'known', use: 'sig', n: 'abc', e: 'AQAB' }] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    const verifier = new ClerkJwtVerifier({
      clerkIssuerUrl: 'https://example.clerk.accounts.dev',
      clerkJwksUrl: 'https://example.clerk.accounts.dev/.well-known/jwks.json',
      clerkAuthorizedParties: []
    });
    verifier.setCachedKeySetForTest(
      'https://example.clerk.accounts.dev/.well-known/jwks.json',
      { keys: [{ kty: 'RSA', kid: 'known', use: 'sig', n: 'abc', e: 'AQAB' }] }
    );

    const unknown1 = `${b64u({ alg: 'RS256', kid: 'rand_1' })}.${b64u({
      iss: 'https://example.clerk.accounts.dev'
    })}.sig`;
    const unknown2 = `${b64u({ alg: 'RS256', kid: 'rand_2' })}.${b64u({
      iss: 'https://example.clerk.accounts.dev'
    })}.sig`;

    await verifier.verifyTokenDetailed(unknown1);
    await verifier.verifyTokenDetailed(unknown2);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    fetchSpy.mockRestore();
  });

  it('rejects valid JWTs whose session ID is marked revoked in CACHE_KV', async () => {
    const kvStore = new Map<string, string>([['revoked_sid:sess_bad', '1']]);
    const verifier = {
      verifyTokenDetailed: vi.fn(async () => ({
        ok: true,
        identity: {
          clerkUserId: 'user_1',
          sessionId: 'sess_bad',
          orgId: '',
          orgRole: '',
          email: 'a@b.com',
          emailVerified: true,
          name: 'A'
        }
      }))
    } as unknown as ClerkJwtVerifier;

    const app = new Hono();
    app.get('/protected', requireClerkAuth(verifier) as never, (c) => c.json({ ok: true }));

    const res = await app.request(
      'https://api.example.com/protected',
      { headers: { Authorization: 'Bearer valid.jwt.tok' } },
      {
        CACHE_KV: {
          get: async (k: string) => kvStore.get(k) ?? null
        }
      } as never
    );
    expect(res.status).toBe(401);
    const body = (await res.json()) as { code?: string; error?: { code?: string } };
    expect(body.code ?? body.error?.code).toBe('AUTH_SESSION_REVOKED');
  });

  it('ignores spoofed x-forwarded-for in production getClientIp', () => {
    const headers = new Headers({ 'x-forwarded-for': '1.2.3.4' });
    expect(getClientIp(headers, true)).toBe('unknown');
    expect(getClientIp(headers, false)).toBe('1.2.3.4');

    const cfHeaders = new Headers({
      'cf-connecting-ip': '203.0.113.5',
      'x-forwarded-for': '1.2.3.4'
    });
    expect(getClientIp(cfHeaders, true)).toBe('203.0.113.5');
  });

  it('enforces CSRF protection on cookie-authenticated mutations while allowing Bearer requests', () => {
    const cfg = loadConfig({
      NODE_ENV: 'production',
      APP_ORIGIN: 'https://flipverse-books.vercel.app',
      CORS_ALLOWED_ORIGINS: 'https://flipverse-books.vercel.app',
      HYPERDRIVE: { connectionString: '' } as Hyperdrive,
      R2_BUCKET: {} as R2Bucket,
      CACHE_KV: {} as KVNamespace
    });

    const cookieMissingOrigin = new Headers({ cookie: '__session=jwt' });
    expect(isCookieCsrfAllowed(cookieMissingOrigin, 'POST', cfg)).toBe(false);

    const cookieNullOrigin = new Headers({ cookie: '__session=jwt', origin: 'null' });
    expect(isCookieCsrfAllowed(cookieNullOrigin, 'PATCH', cfg)).toBe(false);

    const cookieCrossSite = new Headers({
      cookie: '__session=jwt',
      origin: 'https://flipverse-books.vercel.app',
      'sec-fetch-site': 'cross-site'
    });
    expect(isCookieCsrfAllowed(cookieCrossSite, 'DELETE', cfg)).toBe(false);

    const cookieEvilOrigin = new Headers({
      cookie: '__session=jwt',
      origin: 'https://evil.example.com'
    });
    expect(isCookieCsrfAllowed(cookieEvilOrigin, 'POST', cfg)).toBe(false);

    const cookieValidOrigin = new Headers({
      cookie: '__session=jwt',
      origin: 'https://flipverse-books.vercel.app',
      'sec-fetch-site': 'same-site'
    });
    expect(isCookieCsrfAllowed(cookieValidOrigin, 'POST', cfg)).toBe(true);

    const bearerNoOrigin = new Headers({ authorization: 'Bearer jwt' });
    expect(isCookieCsrfAllowed(bearerNoOrigin, 'POST', cfg)).toBe(true);
  });

  it('binds unlock cookie HMAC to passcode_hash fingerprint and fails closed in prod without secret', async () => {
    await expect(signUnlockCookieValue('', 'tok1', 'hashA', true)).rejects.toMatchObject({
      status: 500
    });

    const c1 = await signUnlockCookieValue('secret', 'tok1', 'hashA', true);
    const c2 = await signUnlockCookieValue('secret', 'tok1', 'hashB', true);
    expect(c1).not.toBe(c2);
  });

  it('hardens CORS Vary/Origin/no-store and edge-router HSTS/COOP/X-Frame-Options', async () => {
    const cfg = loadConfig({
      NODE_ENV: 'production',
      APP_ORIGIN: 'https://flipverse-books.vercel.app',
      CORS_ALLOWED_ORIGINS: 'https://flipverse-books.vercel.app',
      HYPERDRIVE: { connectionString: '' } as Hyperdrive,
      R2_BUCKET: {} as R2Bucket,
      CACHE_KV: {} as KVNamespace
    });

    const app = new Hono();
    app.use('*', async (c, next) => {
      c.set('config' as never, cfg as never);
      await next();
    });
    app.use('*', corsSecurityMiddleware as never);
    app.get('/api/v1/auth/me', (c) => c.json({ ok: true }));
    app.get('/api/orgs', (c) => c.json({ ok: true }));

    const nullOriginRes = await app.request('https://api.example.com/api/v1/auth/me', {
      headers: { Origin: 'null' }
    });
    expect(nullOriginRes.headers.get('Access-Control-Allow-Origin')).toBeNull();
    expect(nullOriginRes.headers.get('Vary')).toBe('Origin');
    expect(nullOriginRes.headers.get('Cache-Control')).toContain('private, no-store');
    expect(nullOriginRes.headers.get('Pragma')).toBe('no-cache');

    const orgsRes = await app.request('https://api.example.com/api/orgs', {
      headers: { Origin: 'https://evil.example.com' }
    });
    expect(orgsRes.headers.get('Vary')).toBe('Origin');
    expect(orgsRes.headers.get('Cache-Control')).toContain('private, no-store');

    const pageRes = applySecurityHeaders(new Response('ok'), '/dashboard', undefined, true);
    expect(pageRes.headers.get('Strict-Transport-Security')).toContain('max-age=31536000');
    expect(pageRes.headers.get('Cross-Origin-Opener-Policy')).toBe('same-origin-allow-popups');
    expect(pageRes.headers.get('X-Frame-Options')).toBe('SAMEORIGIN');

    const embedRes = applySecurityHeaders(
      new Response('ok'),
      '/embed/abc',
      ['https://partner.example.com'],
      true
    );
    expect(embedRes.headers.get('X-Frame-Options')).toBeNull();
    expect(embedRes.headers.get('Content-Security-Policy')).toContain(
      "frame-ancestors 'self' https://partner.example.com;"
    );
  });

  it('sanitizes open redirects and user-authored hotspot URL schemes', () => {
    expect(sanitizeRedirectPath('/dashboard')).toBe('/dashboard');
    expect(sanitizeRedirectPath('/invite/abc?x=1')).toBe('/invite/abc?x=1');
    expect(sanitizeRedirectPath('//evil.com')).toBe('/dashboard');
    expect(sanitizeRedirectPath('/\\evil.com')).toBe('/dashboard');
    expect(sanitizeRedirectPath('https://evil.com')).toBe('/dashboard');
    expect(sanitizeRedirectPath('javascript:alert(1)')).toBe('/dashboard');

    expect(sanitizeExternalUrl('https://example.com/page')).toBe('https://example.com/page');
    expect(sanitizeExternalUrl('http://example.com')).toBe('http://example.com/');
    expect(sanitizeExternalUrl('mailto:team@example.com')).toBe('mailto:team@example.com');
    expect(sanitizeExternalUrl('javascript:alert(1)')).toBeNull();
    expect(sanitizeExternalUrl('data:text/html,<script>alert(1)</script>')).toBeNull();
  });
});
