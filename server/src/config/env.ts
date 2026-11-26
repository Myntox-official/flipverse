export interface ServerEnvConfig {
  nodeEnv: string;
  port: number;
  noListen: boolean;
  corsAllowedOrigins: string;
  appOrigin: string;
  supabaseUrl: string;
  supabaseServiceRoleKey: string;
  r2AccountId: string;
  r2AccessKeyId: string;
  r2SecretAccessKey: string;
  r2BucketName: string;
  r2PublicUrl: string;
  r2Region: string;
  cloudflareAccountId: string;
  cloudflareApiToken: string;
  cloudflareZoneId: string;
  cloudflareCnameTarget: string;
  turnstileSecretKey: string;
  workerEnqueueUrl: string;
  workerSharedSecret: string;
  shareCookieSecret: string;
  clerkSecretKey: string;
  clerkIssuerUrl: string;
  clerkJwksUrl: string;
  assetSigningSecret: string;
  analyticsIpSalt: string;
  razorpayKeyId: string;
  razorpayKeySecret: string;
  razorpayWebhookSecret: string;
  razorpayPlanStandardMonthly: string;
  razorpayPlanStandardAnnual: string;
  razorpayPlanEnterpriseMonthly: string;
  razorpayPlanEnterpriseAnnual: string;
  razorpayCurrency: string;
}

function readEnv(key: string): string {
  return (process.env[key] || '').trim();
}

export function getServerEnv(): ServerEnvConfig {
  return {
    nodeEnv: readEnv('NODE_ENV') || 'development',
    port: Number(readEnv('PORT') || 3001),
    noListen: readEnv('FLIPBOOK_NO_LISTEN') === '1',
    corsAllowedOrigins: readEnv('CORS_ALLOWED_ORIGINS'),
    appOrigin: readEnv('VITE_APP_ORIGIN'),
    supabaseUrl: readEnv('SUPABASE_URL'),
    supabaseServiceRoleKey: readEnv('SUPABASE_SERVICE_ROLE_KEY'),
    r2AccountId: readEnv('R2_ACCOUNT_ID'),
    r2AccessKeyId: readEnv('R2_ACCESS_KEY_ID'),
    r2SecretAccessKey: readEnv('R2_SECRET_ACCESS_KEY'),
    r2BucketName: readEnv('R2_BUCKET_NAME'),
    r2PublicUrl: readEnv('R2_PUBLIC_URL').replace(/\/$/, ''),
    r2Region: readEnv('R2_REGION') || 'auto',
    cloudflareAccountId: readEnv('CLOUDFLARE_ACCOUNT_ID') || readEnv('CF_ACCOUNT_ID'),
    cloudflareApiToken: readEnv('CLOUDFLARE_API_TOKEN') || readEnv('CF_API_TOKEN'),
    cloudflareZoneId: readEnv('CLOUDFLARE_ZONE_ID'),
    cloudflareCnameTarget:
      readEnv('CLOUDFLARE_CNAME_TARGET') || readEnv('CLOUDFLARE_FALLBACK_ORIGIN') || 'cname.flipbook.app',
    turnstileSecretKey: readEnv('TURNSTILE_SECRET_KEY'),
    workerEnqueueUrl: readEnv('WORKER_ENQUEUE_URL'),
    workerSharedSecret: readEnv('WORKER_SHARED_SECRET'),
    shareCookieSecret: readEnv('SHARE_COOKIE_SECRET'),
    clerkSecretKey: readEnv('CLERK_SECRET_KEY'),
    clerkIssuerUrl: readEnv('CLERK_ISSUER_URL'),
    clerkJwksUrl: readEnv('CLERK_JWKS_URL'),
    assetSigningSecret: readEnv('ASSET_SIGNING_SECRET'),
    analyticsIpSalt: readEnv('ANALYTICS_IP_SALT') || 'heyzine-local-rotating-salt',
    razorpayKeyId: readEnv('RAZORPAY_KEY_ID'),
    razorpayKeySecret: readEnv('RAZORPAY_KEY_SECRET'),
    razorpayWebhookSecret: readEnv('RAZORPAY_WEBHOOK_SECRET'),
    razorpayPlanStandardMonthly: readEnv('RAZORPAY_PLAN_STANDARD_MONTHLY'),
    razorpayPlanStandardAnnual: readEnv('RAZORPAY_PLAN_STANDARD_ANNUAL'),
    razorpayPlanEnterpriseMonthly: readEnv('RAZORPAY_PLAN_ENTERPRISE_MONTHLY'),
    razorpayPlanEnterpriseAnnual: readEnv('RAZORPAY_PLAN_ENTERPRISE_ANNUAL'),
    razorpayCurrency: readEnv('RAZORPAY_CURRENCY') || 'INR'
  };
}
