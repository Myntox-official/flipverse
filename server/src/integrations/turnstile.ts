import { getServerEnv } from '../config/env.js';
import { logger } from '../lib/logger.js';

const CLOUDFLARE_TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

export function isTurnstileConfigured(): boolean {
  return getServerEnv().turnstileSecretKey.length > 0;
}

export async function verifyTurnstileToken(
  token: string,
  remoteIp?: string
): Promise<{ success: boolean; error?: string }> {
  const env = getServerEnv();
  const secretKey = env.turnstileSecretKey;

  if (!secretKey) {
    if (env.nodeEnv === 'production') {
      return { success: false, error: 'Turnstile verification is not configured on the server.' };
    }
    return { success: true };
  }

  if (!token || typeof token !== 'string' || token.trim() === '') {
    return { success: false, error: 'Turnstile verification token is missing or empty' };
  }

  try {
    const formData = new URLSearchParams();
    formData.append('secret', secretKey);
    formData.append('response', token);
    if (remoteIp) formData.append('remoteip', remoteIp);

    const response = await fetch(CLOUDFLARE_TURNSTILE_VERIFY_URL, {
      method: 'POST',
      body: formData,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      signal: AbortSignal.timeout(5000)
    });

    if (!response.ok) {
      return { success: false, error: `Cloudflare Turnstile API returned HTTP status ${response.status}` };
    }

    const data = (await response.json()) as {
      success: boolean;
      'error-codes'?: string[];
    };

    if (data.success) return { success: true };

    const errorCodes =
      Array.isArray(data['error-codes']) && data['error-codes'].length > 0
        ? data['error-codes'].join(', ')
        : 'Turnstile verification challenge failed';

    return { success: false, error: errorCodes };
  } catch (err: unknown) {
    logger.error('turnstile', 'Error verifying token with Cloudflare', {
      error: err instanceof Error ? err.message : String(err)
    });
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Network error occurred during Turnstile verification'
    };
  }
}
