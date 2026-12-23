import type { AppConfig } from '../config/env';

export interface TurnstileVerifyResult {
  success: boolean;
  error?: string;
}

export async function verifyTurnstileToken(
  cfg: Pick<AppConfig, 'turnstileSecretKey' | 'env'>,
  token: string,
  remoteIp?: string
): Promise<TurnstileVerifyResult> {
  if (!cfg.turnstileSecretKey) {
    if (cfg.env === 'production') {
      return { success: false, error: 'Turnstile verification is not configured.' };
    }
    return { success: true };
  }

  const trimmed = token.trim();
  if (!trimmed) {
    return { success: false, error: 'Bot verification token is required.' };
  }

  const body = new URLSearchParams();
  body.set('secret', cfg.turnstileSecretKey);
  body.set('response', trimmed);
  if (remoteIp && remoteIp !== 'unknown') {
    body.set('remoteip', remoteIp);
  }

  try {
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      signal: AbortSignal.timeout(5000)
    });
    if (!res.ok) {
      return { success: false, error: 'Verification service error.' };
    }
    const data = (await res.json()) as { success?: boolean; 'error-codes'?: string[] };
    if (data.success) {
      return { success: true };
    }
    const codes = Array.isArray(data['error-codes']) ? data['error-codes'].join(', ') : '';
    return { success: false, error: codes || 'Bot verification failed.' };
  } catch {
    return { success: false, error: 'Verification service error.' };
  }
}
