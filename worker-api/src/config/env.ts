export interface RateLimiterBinding {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface Env {
  HYPERDRIVE: Hyperdrive;
  R2_BUCKET: R2Bucket;
  CACHE_KV: KVNamespace;
  RATE_LIMITER_STD?: RateLimiterBinding;
  RATE_LIMITER_SENSITIVE?: RateLimiterBinding;
  AI?: Ai;

  NODE_ENV?: string;
  APP_ORIGIN?: string;
  CORS_ALLOWED_ORIGINS?: string;

  CLERK_SECRET_KEY?: string;
  CLERK_PUBLISHABLE_KEY?: string;
  CLERK_ISSUER_URL?: string;
  CLERK_JWKS_URL?: string;
  CLERK_WEBHOOK_SIGNING_SECRET?: string;
  CLERK_AUTHORIZED_PARTIES?: string;
  ADMIN_USER_IDS?: string;

  R2_ACCOUNT_ID?: string;
  R2_ACCESS_KEY_ID?: string;
  R2_SECRET_ACCESS_KEY?: string;
  R2_BUCKET_NAME?: string;
  R2_PUBLIC_BASE_URL?: string;
  R2_REGION?: string;

  CLOUDFLARE_ACCOUNT_ID?: string;
  CLOUDFLARE_API_TOKEN?: string;
  CLOUDFLARE_ZONE_ID?: string;
  TURNSTILE_SECRET_KEY?: string;

  RAZORPAY_KEY_ID?: string;
  RAZORPAY_KEY_SECRET?: string;
  RAZORPAY_WEBHOOK_SECRET?: string;

  ASSET_SIGNING_SECRET?: string;
  SHARE_COOKIE_SECRET?: string;
  WORKER_ENQUEUE_URL?: string;
  WORKER_SHARED_SECRET?: string;
}

export interface AppConfig {
  env: string;
  appOrigin: string;
  corsAllowedOrigins: string[];
  clerkSecretKey: string;
  clerkIssuerUrl: string;
  clerkJwksUrl: string;
  clerkWebhookSigningSecret: string;
  clerkAuthorizedParties: string[];
  adminUserIds: string[];
  r2AccountId: string;
  r2AccessKeyId: string;
  r2SecretAccessKey: string;
  r2BucketName: string;
  r2PublicBaseUrl: string;
  r2Region: string;
  cloudflareAccountId: string;
  cloudflareApiToken: string;
  cloudflareZoneId: string;
  turnstileSecretKey: string;
  razorpayKeyId: string;
  razorpayKeySecret: string;
  razorpayWebhookSecret: string;
  assetSigningSecret: string;
  shareCookieSecret: string;
  workerEnqueueUrl: string;
  workerSharedSecret: string;
  maxBodyBytes: number;
}

function splitCsv(raw?: string): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((entry) => entry.trim().replace(/\/+$/, ''))
    .filter((entry) => entry.length > 0);
}

function stripTrailingSlash(raw?: string): string {
  return (raw ?? '').trim().replace(/\/+$/, '');
}

export function deriveClerkIssuerFromPublishableKey(pk?: string): string {
  const trimmed = (pk ?? '').trim();
  let encoded = '';
  if (trimmed.startsWith('pk_test_')) {
    encoded = trimmed.slice('pk_test_'.length);
  } else if (trimmed.startsWith('pk_live_')) {
    encoded = trimmed.slice('pk_live_'.length);
  } else {
    return '';
  }
  if (!encoded) return '';
  try {
    const padded = encoded.replace(/-/g, '+').replace(/_/g, '/');
    const decoded = atob(padded).trim().replace(/\$$/, '');
    if (!decoded || !decoded.includes('.')) return '';
    return `https://${decoded}`;
  } catch {
    return '';
  }
}

export function isR2PresignConfigured(cfg: AppConfig): boolean {
  return Boolean(
    cfg.r2AccountId && cfg.r2AccessKeyId && cfg.r2SecretAccessKey && cfg.r2BucketName
  );
}

export function loadConfig(env: Env): AppConfig {
  const appOrigin = stripTrailingSlash(env.APP_ORIGIN);
  const authorizedParties = splitCsv(env.CLERK_AUTHORIZED_PARTIES);
  if (authorizedParties.length === 0 && appOrigin) {
    authorizedParties.push(appOrigin);
  }
  let clerkIssuerUrl = stripTrailingSlash(env.CLERK_ISSUER_URL);
  const clerkJwksUrl = (env.CLERK_JWKS_URL ?? '').trim();
  if (!clerkIssuerUrl && !clerkJwksUrl) {
    clerkIssuerUrl = deriveClerkIssuerFromPublishableKey(env.CLERK_PUBLISHABLE_KEY);
  }

  return {
    env: (env.NODE_ENV ?? 'development').trim() || 'development',
    appOrigin,
    corsAllowedOrigins: splitCsv(env.CORS_ALLOWED_ORIGINS),
    clerkSecretKey: (env.CLERK_SECRET_KEY ?? '').trim(),
    clerkIssuerUrl,
    clerkJwksUrl,
    clerkWebhookSigningSecret: (env.CLERK_WEBHOOK_SIGNING_SECRET ?? '').trim(),
    clerkAuthorizedParties: authorizedParties,
    adminUserIds: splitCsv(env.ADMIN_USER_IDS),
    r2AccountId: (env.R2_ACCOUNT_ID ?? '').trim(),
    r2AccessKeyId: (env.R2_ACCESS_KEY_ID ?? '').trim(),
    r2SecretAccessKey: (env.R2_SECRET_ACCESS_KEY ?? '').trim(),
    r2BucketName: (env.R2_BUCKET_NAME ?? '').trim(),
    r2PublicBaseUrl: stripTrailingSlash(env.R2_PUBLIC_BASE_URL),
    r2Region: (env.R2_REGION ?? 'auto').trim() || 'auto',
    cloudflareAccountId: (env.CLOUDFLARE_ACCOUNT_ID ?? '').trim(),
    cloudflareApiToken: (env.CLOUDFLARE_API_TOKEN ?? '').trim(),
    cloudflareZoneId: (env.CLOUDFLARE_ZONE_ID ?? '').trim(),
    turnstileSecretKey: (env.TURNSTILE_SECRET_KEY ?? '').trim(),
    razorpayKeyId: (env.RAZORPAY_KEY_ID ?? '').trim(),
    razorpayKeySecret: (env.RAZORPAY_KEY_SECRET ?? '').trim(),
    razorpayWebhookSecret: (env.RAZORPAY_WEBHOOK_SECRET ?? '').trim(),
    assetSigningSecret: (env.ASSET_SIGNING_SECRET ?? '').trim(),
    shareCookieSecret: (env.SHARE_COOKIE_SECRET ?? '').trim(),
    workerEnqueueUrl: (env.WORKER_ENQUEUE_URL ?? '').trim(),
    workerSharedSecret: (env.WORKER_SHARED_SECRET ?? '').trim(),
    maxBodyBytes: 2 * 1024 * 1024
  };
}

export function validateConfig(cfg: AppConfig): void {
  const hasAnyR2 = Boolean(
    cfg.r2AccountId || cfg.r2AccessKeyId || cfg.r2SecretAccessKey || cfg.r2BucketName
  );
  const hasAllR2 = isR2PresignConfigured(cfg);
  if (hasAnyR2 && !hasAllR2) {
    throw new Error(
      'config: partial R2 credentials provided; set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, and R2_BUCKET_NAME together'
    );
  }
  if (cfg.env === 'production') {
    if (!cfg.clerkSecretKey) throw new Error('config: CLERK_SECRET_KEY is required in production');
    if (!cfg.clerkIssuerUrl && !cfg.clerkJwksUrl) {
      throw new Error('config: CLERK_ISSUER_URL or CLERK_JWKS_URL is required in production');
    }
    if (!cfg.clerkWebhookSigningSecret) {
      throw new Error('config: CLERK_WEBHOOK_SIGNING_SECRET is required in production');
    }
    if (!cfg.shareCookieSecret) {
      throw new Error('config: SHARE_COOKIE_SECRET is required in production');
    }
    if (!cfg.assetSigningSecret) {
      throw new Error('config: ASSET_SIGNING_SECRET is required in production');
    }
    if (!hasAllR2) {
      throw new Error(
        'config: R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, and R2_BUCKET_NAME are required in production'
      );
    }
  }
}
