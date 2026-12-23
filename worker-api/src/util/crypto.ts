import { scryptSync } from 'node:crypto';

const textEncoder = new TextEncoder();
const PASSCODE_PBKDF2_ITERATIONS = 100000;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function hexToBytes(hex: string): Uint8Array | null {
  if (hex.length === 0 || hex.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(hex)) {
    return null;
  }
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function newUUIDv4(): string {
  return crypto.randomUUID();
}

export function randomHex(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

export async function sha256Hex(input: string | Uint8Array): Promise<string> {
  const data = typeof input === 'string' ? textEncoder.encode(input) : input;
  const buf = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return bytesToHex(buf);
}

export async function generateTokenPair(): Promise<{ raw: string; hash: string }> {
  const raw = randomHex(32);
  const hash = await sha256Hex(raw);
  return { raw, hash };
}

export function constantTimeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export function constantTimeEqual(a: string, b: string): boolean {
  return constantTimeEqualBytes(textEncoder.encode(a), textEncoder.encode(b));
}

export async function hmacSignBase64Url(message: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    textEncoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, textEncoder.encode(message)));
  return bytesToBase64Url(sig);
}

export async function hmacSignHex(message: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    textEncoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, textEncoder.encode(message)));
  return bytesToHex(sig);
}

export function maskEmail(email: string): string {
  const trimmed = email.trim();
  const at = trimmed.indexOf('@');
  if (at <= 0) return '***';
  const local = trimmed.slice(0, at);
  const domain = trimmed.slice(at + 1);
  if (local.length <= 2) return `${local[0]}***@${domain}`;
  return `${local.slice(0, 2)}***${local[local.length - 1]}@${domain}`;
}

export function isUUID(value: string): boolean {
  return UUID_REGEX.test(value);
}

async function derivePBKDF2SHA256(
  passcode: string,
  salt: Uint8Array,
  iterations: number,
  byteLength: number
): Promise<Uint8Array> {
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    textEncoder.encode(passcode),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const derived = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    keyMaterial,
    byteLength * 8
  );
  return new Uint8Array(derived);
}

export async function hashPasscode(passcode: string): Promise<string> {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const dk = await derivePBKDF2SHA256(passcode, salt, PASSCODE_PBKDF2_ITERATIONS, 32);
  return `pbkdf2$${PASSCODE_PBKDF2_ITERATIONS}$${bytesToHex(salt)}$${bytesToHex(dk)}`;
}

function verifyScryptLegacy(passcode: string, stored: string): boolean {
  const parts = stored.split('$');
  if (parts.length !== 3) return false;
  const [, salt, hexHash] = parts;
  if (!salt || !hexHash) return false;
  const expected = hexToBytes(hexHash);
  if (!expected || expected.length === 0) return false;
  try {
    const actual = new Uint8Array(scryptSync(passcode, salt, expected.length));
    return constantTimeEqualBytes(actual, expected);
  } catch {
    return false;
  }
}

export async function verifyPasscode(passcode: string, stored: string): Promise<boolean> {
  if (!stored) return false;
  if (stored.startsWith('pbkdf2$')) {
    const parts = stored.split('$');
    if (parts.length !== 4) return false;
    const iter = Number.parseInt(parts[1], 10);
    if (!Number.isFinite(iter) || iter < 1000 || iter > 1000000) return false;
    const salt = hexToBytes(parts[2]);
    const expected = hexToBytes(parts[3]);
    if (!salt || salt.length < 8 || !expected || expected.length === 0) return false;
    const actual = await derivePBKDF2SHA256(passcode, salt, iter, expected.length);
    return constantTimeEqualBytes(actual, expected);
  }
  if (stored.startsWith('scrypt$')) {
    return verifyScryptLegacy(passcode, stored);
  }
  const digest = await sha256Hex(passcode);
  return constantTimeEqual(digest, stored);
}

function isDisallowedIPv4(parts: number[]): boolean {
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

export function isDisallowedHost(rawHost: string): boolean {
  const host = rawHost.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
    const octets = host.split('.').map((n) => Number.parseInt(n, 10));
    if (octets.some((n) => n < 0 || n > 255)) return true;
    return isDisallowedIPv4(octets);
  }
  if (host === '::' || host === '::1') return true;
  if (host.startsWith('fe80:') || host.startsWith('fc') || host.startsWith('fd') || host.startsWith('ff')) {
    return true;
  }
  if (host.startsWith('::ffff:')) {
    const mapped = host.slice('::ffff:'.length);
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(mapped)) {
      const octets = mapped.split('.').map((n) => Number.parseInt(n, 10));
      if (octets.some((n) => n < 0 || n > 255)) return true;
      return isDisallowedIPv4(octets);
    }
  }
  return false;
}

export function normalizeOrigin(raw: string): string | null {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed || /[;\s]/.test(trimmed)) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (
    (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
    !parsed.host ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash ||
    (parsed.pathname && parsed.pathname !== '/')
  ) {
    return null;
  }
  return `${parsed.protocol}//${parsed.host}`.toLowerCase();
}

export function validateOutboundUrl(rawUrl: string, requireHttps: boolean): void {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('invalid URL');
  }
  if (!parsed.host) throw new Error('invalid URL');
  if (requireHttps && parsed.protocol !== 'https:') {
    throw new Error('URL must use https');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('URL must use http or https');
  }
  if (parsed.username || parsed.password) {
    throw new Error('URL must not contain credentials');
  }
  if (isDisallowedHost(parsed.hostname)) {
    throw new Error('private or loopback host is not allowed');
  }
}

export function getClientIp(headers: Headers, isProduction = false): string {
  const cfIp = headers.get('cf-connecting-ip')?.trim();
  if (cfIp) return cfIp;
  if (isProduction) return 'unknown';
  const xff = headers.get('x-forwarded-for');
  if (xff) {
    const first = xff.split(',')[0]?.trim();
    if (first) return first;
  }
  return 'unknown';
}
