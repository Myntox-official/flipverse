const TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

export async function verifyTurnstileServerToken(
  token: string,
  remoteIp?: string
): Promise<{ success: boolean; error?: string }> {
  const secret = Deno.env.get('TURNSTILE_SECRET_KEY');
  const isProd = Deno.env.get('ENVIRONMENT') === 'production';

  if (!secret) {
    if (isProd) {
      return { success: false, error: 'Bot verification secret is not configured.' };
    }
    return { success: true };
  }

  if (!isProd && (token === 'dummy-dev-turnstile-token' || token === 'dev-bypass-token')) {
    return { success: true };
  }

  if (!token || typeof token !== 'string' || token.trim().length < 5) {
    return { success: false, error: 'Missing CAPTCHA verification token.' };
  }

  const form = new URLSearchParams();
  form.append('secret', secret);
  form.append('response', token);
  if (remoteIp && remoteIp !== 'unknown') {
    form.append('remoteip', remoteIp);
  }

  const response = await fetch(TURNSTILE_VERIFY_URL, {
    method: 'POST',
    body: form,
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
  });

  if (!response.ok) {
    return { success: false, error: 'Turnstile upstream verification failed.' };
  }

  const data = (await response.json()) as { success: boolean; 'error-codes'?: string[] };
  if (!data.success) {
    return {
      success: false,
      error: data['error-codes']?.join(', ') || 'Bot verification rejected.'
    };
  }

  return { success: true };
}
