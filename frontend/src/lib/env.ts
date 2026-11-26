export interface ClientEnv {
  clerkPublishableKey: string;
  supabaseUrl: string;
  supabaseAnonKey: string;
  appOrigin: string;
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

export const clientEnv: ClientEnv = {
  clerkPublishableKey: readPublicEnv(import.meta.env.VITE_CLERK_PUBLISHABLE_KEY, 'VITE_CLERK_PUBLISHABLE_KEY'),
  supabaseUrl: readPublicEnv(import.meta.env.VITE_SUPABASE_URL, 'VITE_SUPABASE_URL'),
  supabaseAnonKey: readPublicEnv(import.meta.env.VITE_SUPABASE_ANON_KEY, 'VITE_SUPABASE_ANON_KEY'),
  appOrigin: readPublicEnv(import.meta.env.VITE_APP_ORIGIN, 'VITE_APP_ORIGIN'),
  turnstileSiteKey: readPublicEnv(import.meta.env.VITE_TURNSTILE_SITE_KEY, 'VITE_TURNSTILE_SITE_KEY'),
  razorpayKeyId: readPublicEnv(import.meta.env.VITE_RAZORPAY_KEY_ID, 'VITE_RAZORPAY_KEY_ID')
};
