export interface ShareUnlockClaims {
  flipbookId: string;
  token: string;
  exp: number;
}

const COOKIE_NAME = 'fv_share_unlock';

function getSigningSecret(): string {
  return (
    Deno.env.get('SHARE_SESSION_SECRET') ||
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ||
    'flipverse-dev-share-secret'
  );
}

function toBase64Url(bytes: Uint8Array): string {
  let str = '';
  for (const b of bytes) str += String.fromCharCode(b);
  return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(val: string): Uint8Array {
  const b64 = val.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((val.length + 3) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function signHmac(data: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(getSigningSecret()),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data));
  return toBase64Url(new Uint8Array(sig));
}

export async function createShareUnlockCookieHeader(
  flipbookId: string,
  token: string,
  ttlSeconds: number = 900
): Promise<string> {
  const claims: ShareUnlockClaims = {
    flipbookId,
    token,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds
  };
  const payload = toBase64Url(new TextEncoder().encode(JSON.stringify(claims)));
  const sig = await signHmac(payload);
  return `${COOKIE_NAME}=${payload}.${sig}; Path=/; Max-Age=${ttlSeconds}; HttpOnly; SameSite=Lax; Secure`;
}

export async function verifyShareUnlockCookie(
  req: Request,
  expectedToken: string,
  expectedFlipbookId?: string
): Promise<boolean> {
  const cookieHeader = req.headers.get('cookie') || '';
  const match = cookieHeader
    .split(';')
    .map((p) => p.trim())
    .find((p) => p.startsWith(`${COOKIE_NAME}=`));

  if (!match) return false;
  const raw = match.slice(COOKIE_NAME.length + 1);
  const parts = raw.split('.');
  if (parts.length !== 2) return false;

  const [payload, sig] = parts;
  const expectedSig = await signHmac(payload);
  if (sig.length !== expectedSig.length) return false;

  let diff = 0;
  for (let i = 0; i < sig.length; i++) {
    diff |= sig.charCodeAt(i) ^ expectedSig.charCodeAt(i);
  }
  if (diff !== 0) return false;

  try {
    const decoded = JSON.parse(new TextDecoder().decode(fromBase64Url(payload))) as ShareUnlockClaims;
    if (!decoded.exp || decoded.exp < Math.floor(Date.now() / 1000)) return false;
    if (decoded.token !== expectedToken) return false;
    if (expectedFlipbookId && decoded.flipbookId !== expectedFlipbookId) return false;
    return true;
  } catch {
    return false;
  }
}
