import { ErrorCodes } from '../../apperr/codes';
import { AppError, badRequest, webhookSignatureInvalid } from '../../apperr/error';
import { constantTimeEqual, sha256Hex } from '../../util/crypto';

export interface ClerkWebhookEvent {
  type: string;
  timestamp?: number;
  data: Record<string, unknown>;
  svixId: string;
  payloadHash: string;
}

const textEncoder = new TextEncoder();
const MAX_TIMESTAMP_SKEW_SECONDS = 300;

function decodeBase64(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function parseSvixSecret(secret: string): Uint8Array {
  const trimmed = secret.trim();
  const raw = trimmed.startsWith('whsec_') ? trimmed.slice('whsec_'.length) : trimmed;
  return decodeBase64(raw);
}

export async function verifyClerkWebhook(
  rawBody: string,
  headers: Headers,
  signingSecret: string,
  nowEpochSeconds = Math.floor(Date.now() / 1000)
): Promise<ClerkWebhookEvent> {
  if (!signingSecret.trim()) {
    throw new AppError({
      status: 503,
      code: ErrorCodes.WebhookNotConfigured,
      message: 'Clerk webhook signing secret is not configured.'
    });
  }

  const svixId = headers.get('svix-id')?.trim() ?? '';
  const svixTimestamp = headers.get('svix-timestamp')?.trim() ?? '';
  const svixSignature = headers.get('svix-signature')?.trim() ?? '';

  if (!svixId || !svixTimestamp || !svixSignature) {
    throw webhookSignatureInvalid('Missing Svix webhook signature headers.');
  }

  const tsNum = Number.parseInt(svixTimestamp, 10);
  if (!Number.isFinite(tsNum) || Math.abs(nowEpochSeconds - tsNum) > MAX_TIMESTAMP_SKEW_SECONDS) {
    throw webhookSignatureInvalid('Webhook timestamp outside allowed window.');
  }

  let secretBytes: Uint8Array;
  try {
    secretBytes = parseSvixSecret(signingSecret);
  } catch {
    throw new AppError({
      status: 500,
      code: ErrorCodes.Internal,
      message: 'Invalid Clerk webhook signing secret configuration.'
    });
  }

  const key = await crypto.subtle.importKey(
    'raw',
    secretBytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signedPayload = `${svixId}.${svixTimestamp}.${rawBody}`;
  const expectedBytes = new Uint8Array(
    await crypto.subtle.sign('HMAC', key, textEncoder.encode(signedPayload))
  );
  const expectedB64 = bytesToBase64(expectedBytes);

  const candidates = svixSignature.split(' ').map((part) => part.trim()).filter(Boolean);
  let matched = false;
  for (const part of candidates) {
    const comma = part.indexOf(',');
    if (comma === -1) continue;
    const version = part.slice(0, comma);
    const sig = part.slice(comma + 1);
    if (version === 'v1' && constantTimeEqual(sig, expectedB64)) {
      matched = true;
      break;
    }
  }
  if (!matched) {
    throw webhookSignatureInvalid('Invalid Clerk webhook signature.');
  }

  let parsed: { type?: unknown; timestamp?: unknown; data?: unknown };
  try {
    parsed = JSON.parse(rawBody) as { type?: unknown; timestamp?: unknown; data?: unknown };
  } catch {
    throw badRequest('Invalid Clerk webhook payload.');
  }
  if (typeof parsed.type !== 'string' || !parsed.type || !parsed.data || typeof parsed.data !== 'object') {
    throw badRequest('Invalid Clerk webhook payload.');
  }

  return {
    type: parsed.type,
    timestamp: typeof parsed.timestamp === 'number' ? parsed.timestamp : undefined,
    data: parsed.data as Record<string, unknown>,
    svixId,
    payloadHash: await sha256Hex(rawBody)
  };
}
