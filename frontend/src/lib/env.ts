export interface ClientEnv {
  clerkPublishableKey: string;
  supabaseUrl: string;
  supabaseAnonKey: string;
  appOrigin: string;
  apiBaseUrl: string;
  turnstileSiteKey: string;
  razorpayKeyId: string;
}

function readPublicEnv(value: string | undefined, key: string): string {
  const val = (value || '').trim();
  if (/service_role|sk_live_|sk_test_|whsec_/i.test(val)) {
    throw new Error(`Security violation: Secret credential detected in public env var ${key}.`);
  }
  return val;
}

const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};

export const clientEnv: ClientEnv = {
  clerkPublishableKey: readPublicEnv(metaEnv.VITE_CLERK_PUBLISHABLE_KEY, 'VITE_CLERK_PUBLISHABLE_KEY'),
  supabaseUrl: readPublicEnv(metaEnv.VITE_SUPABASE_URL, 'VITE_SUPABASE_URL'),
  supabaseAnonKey: readPublicEnv(metaEnv.VITE_SUPABASE_ANON_KEY, 'VITE_SUPABASE_ANON_KEY'),
  appOrigin: readPublicEnv(metaEnv.VITE_APP_ORIGIN, 'VITE_APP_ORIGIN'),
  apiBaseUrl: readPublicEnv(metaEnv.VITE_API_BASE_URL, 'VITE_API_BASE_URL').replace(/\/+$/, ''),
  turnstileSiteKey: readPublicEnv(metaEnv.VITE_TURNSTILE_SITE_KEY, 'VITE_TURNSTILE_SITE_KEY'),
  razorpayKeyId: readPublicEnv(metaEnv.VITE_RAZORPAY_KEY_ID, 'VITE_RAZORPAY_KEY_ID')
};
