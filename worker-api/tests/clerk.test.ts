import { describe, expect, it } from 'vitest';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { createHmac } from 'node:crypto';
import { ClerkJwtVerifier, extractBearerOrSessionToken } from '../src/platform/clerk/verifier';
import { verifyClerkWebhook } from '../src/platform/clerk/webhook';

async function buildSignedToken(
  privateKey: CryptoKey,
  claims: Record<string, unknown>,
  expiresIn: string | number = '5m'
): Promise<string> {
  return new SignJWT(claims)
    .setProtectedHeader({ alg: 'RS256', kid: 'test-kid-1' })
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(privateKey);
}

describe('Clerk JWT verifier & Svix webhook', () => {
  it('verifies a valid Clerk JWT and extracts claims', async () => {
    const { publicKey, privateKey } = await generateKeyPair('RS256');
    const jwk = await exportJWK(publicKey);
    jwk.kid = 'test-kid-1';
    jwk.alg = 'RS256';

    const issuer = 'https://clerk.example.test';
    const verifier = new ClerkJwtVerifier({
      clerkIssuerUrl: issuer,
      clerkJwksUrl: '',
      clerkAuthorizedParties: ['https://flipverse-books.vercel.app']
    });
    verifier.setCachedKeySetForTest(`${issuer}/.well-known/jwks.json`, { keys: [jwk] });

    const token = await buildSignedToken(privateKey, {
      iss: issuer,
      sub: 'user_abc123',
      sid: 'sess_xyz',
      azp: 'https://flipverse-books.vercel.app',
      org_id: 'org_1',
      org_role: 'admin',
      email: 'alice@example.com',
      email_verified: true,
      name: 'Alice'
    });

    const result = await verifier.verifyTokenDetailed(token);
    expect(result.ok).toBe(true);
    expect(result.identity).toEqual({
      clerkUserId: 'user_abc123',
      sessionId: 'sess_xyz',
      orgId: 'org_1',
      orgRole: 'admin',
      email: 'alice@example.com',
      emailVerified: true,
      name: 'Alice'
    });
  });

  it('rejects unauthorized azp and classifies expired tokens', async () => {
    const { publicKey, privateKey } = await generateKeyPair('RS256');
    const jwk = await exportJWK(publicKey);
    jwk.kid = 'test-kid-1';
    jwk.alg = 'RS256';

    const issuer = 'https://clerk.example.test';
    const verifier = new ClerkJwtVerifier({
      clerkIssuerUrl: issuer,
      clerkJwksUrl: '',
      clerkAuthorizedParties: ['https://allowed.example.com']
    });
    verifier.setCachedKeySetForTest(`${issuer}/.well-known/jwks.json`, { keys: [jwk] });

    const badAzp = await buildSignedToken(privateKey, {
      iss: issuer,
      sub: 'user_1',
      azp: 'https://evil.example.com'
    });
    expect(await verifier.verifyTokenDetailed(badAzp)).toEqual({ ok: false, reason: 'invalid' });

    const expired = await buildSignedToken(
      privateKey,
      { iss: issuer, sub: 'user_1', azp: 'https://allowed.example.com' },
      Math.floor(Date.now() / 1000) - 120
    );
    expect(await verifier.verifyTokenDetailed(expired)).toEqual({ ok: false, reason: 'expired' });
  });

  it('extracts token from Authorization header or __session cookie', () => {
    expect(
      extractBearerOrSessionToken(new Headers({ authorization: 'Bearer tok_header' }))
    ).toBe('tok_header');
    expect(
      extractBearerOrSessionToken(new Headers({ cookie: 'other=1; __session=tok_cookie; a=2' }))
    ).toBe('tok_cookie');
    expect(extractBearerOrSessionToken(new Headers())).toBe('');
  });

  it('verifies valid Svix webhook signature and rejects tampered payload', async () => {
    const secretRaw = Buffer.from('super-secret-svix-key-1234567890');
    const signingSecret = `whsec_${secretRaw.toString('base64')}`;
    const svixId = 'msg_12345';
    const ts = 1700000000;
    const body = JSON.stringify({ type: 'user.created', data: { id: 'user_1' } });
    const sig = createHmac('sha256', secretRaw).update(`${svixId}.${ts}.${body}`).digest('base64');

    const headers = new Headers({
      'svix-id': svixId,
      'svix-timestamp': String(ts),
      'svix-signature': `v1,${sig}`
    });

    const evt = await verifyClerkWebhook(body, headers, signingSecret, ts + 10);
    expect(evt.type).toBe('user.created');
    expect(evt.svixId).toBe(svixId);
    expect(evt.payloadHash).toHaveLength(64);

    await expect(
      verifyClerkWebhook(body.replace('user_1', 'user_2'), headers, signingSecret, ts + 10)
    ).rejects.toMatchObject({ status: 401, code: 'WEBHOOK_SIGNATURE_INVALID' });

    await expect(
      verifyClerkWebhook(body, headers, signingSecret, ts + 999)
    ).rejects.toMatchObject({ status: 401, code: 'WEBHOOK_SIGNATURE_INVALID' });
  });
});
