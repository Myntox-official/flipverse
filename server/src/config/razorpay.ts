import crypto from 'node:crypto';
import Razorpay from 'razorpay';
import { AppError } from '../errors/AppError.js';
import { logger } from '../lib/logger.js';
import { getServerEnv } from './env.js';

const REQUIRED_RAZORPAY_ENV_KEYS = [
  'RAZORPAY_KEY_ID',
  'RAZORPAY_KEY_SECRET',
  'RAZORPAY_WEBHOOK_SECRET',
  'RAZORPAY_PLAN_STANDARD_MONTHLY',
  'RAZORPAY_PLAN_STANDARD_ANNUAL',
  'RAZORPAY_PLAN_ENTERPRISE_MONTHLY',
  'RAZORPAY_PLAN_ENTERPRISE_ANNUAL'
] as const;

let razorpayClient: Razorpay | null = null;
let cachedKeyId = '';
let cachedKeySecret = '';

export function getMissingRazorpayEnvKeys(): string[] {
  return REQUIRED_RAZORPAY_ENV_KEYS.filter((key) => !(process.env[key] || '').trim());
}

export function validateRazorpayEnvOrWarn(): void {
  const missing = getMissingRazorpayEnvKeys();
  if (missing.length > 0 && getServerEnv().nodeEnv !== 'test') {
    logger.warn('razorpay', 'Missing Razorpay environment variables', { missing });
  }
}

export function getRazorpayClient(): Razorpay {
  const env = getServerEnv();
  if (!env.razorpayKeyId || !env.razorpayKeySecret) {
    throw new AppError(
      503,
      'Razorpay credentials are not configured on the server.',
      'RAZORPAY_NOT_CONFIGURED'
    );
  }
  if (!razorpayClient || cachedKeyId !== env.razorpayKeyId || cachedKeySecret !== env.razorpayKeySecret) {
    razorpayClient = new Razorpay({
      key_id: env.razorpayKeyId,
      key_secret: env.razorpayKeySecret
    });
    cachedKeyId = env.razorpayKeyId;
    cachedKeySecret = env.razorpayKeySecret;
  }
  return razorpayClient;
}

export function verifyRazorpayCheckoutSignature(params: {
  razorpayPaymentId: string;
  razorpaySubscriptionId: string;
  razorpaySignature: string;
  keySecret?: string;
}): boolean {
  const secret = params.keySecret ?? getServerEnv().razorpayKeySecret;
  if (!secret || !params.razorpayPaymentId || !params.razorpaySubscriptionId || !params.razorpaySignature) {
    return false;
  }
  const payload = `${params.razorpayPaymentId}|${params.razorpaySubscriptionId}`;
  const expected = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  try {
    const a = Buffer.from(params.razorpaySignature.trim(), 'utf8');
    const b = Buffer.from(expected, 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export function verifyRazorpayWebhookSignature(params: {
  rawBody: string | Buffer;
  signature: string;
  webhookSecret?: string;
}): boolean {
  const secret = params.webhookSecret ?? getServerEnv().razorpayWebhookSecret;
  if (!secret || !params.signature) {
    return false;
  }
  const expected = crypto.createHmac('sha256', secret).update(params.rawBody).digest('hex');
  try {
    const a = Buffer.from(params.signature.trim(), 'utf8');
    const b = Buffer.from(expected, 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}
