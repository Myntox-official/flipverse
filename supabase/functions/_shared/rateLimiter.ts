import { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

export interface RateLimitConfig {
  bucketKey: string;
  maxAttempts: number;
  windowSeconds: number;
  exponentialBackoff?: boolean;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export function extractClientIp(req: Request): string {
  return (
    req.headers.get('cf-connecting-ip') ||
    req.headers.get('x-real-ip') ||
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    'unknown'
  );
}

export async function hashIp(ip: string): Promise<string> {
  const dayBucket = new Date().toISOString().slice(0, 10);
  const serverSalt = Deno.env.get('ANALYTICS_IP_SALT') || 'heyzine-zero-trust-salt';
  const payload = new TextEncoder().encode(`${ip}:${dayBucket}:${serverSalt}`);
  const digest = await crypto.subtle.digest('SHA-256', payload);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 32);
}

export async function checkRateLimit(
  supabaseAdmin: SupabaseClient,
  config: RateLimitConfig
): Promise<RateLimitResult> {
  const upstashUrl = Deno.env.get('UPSTASH_REDIS_REST_URL');
  const upstashToken = Deno.env.get('UPSTASH_REDIS_REST_TOKEN');

  if (upstashUrl && upstashToken) {
    return checkUpstashRateLimit(upstashUrl, upstashToken, config);
  }

  return checkPostgresRateLimit(supabaseAdmin, config);
}

async function checkUpstashRateLimit(
  url: string,
  token: string,
  config: RateLimitConfig
): Promise<RateLimitResult> {
  const key = `rl:${config.bucketKey}`;
  const res = await fetch(`${url}/pipeline`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify([
      ['INCR', key],
      ['EXPIRE', key, config.windowSeconds, 'NX'],
      ['TTL', key]
    ])
  });

  if (!res.ok) {
    return { allowed: true, remaining: config.maxAttempts, retryAfterSeconds: 0 };
  }

  const data = (await res.json()) as Array<{ result: number }>;
  const attempts = Number(data?.[0]?.result || 1);
  const ttl = Math.max(1, Number(data?.[2]?.result || config.windowSeconds));

  if (attempts > config.maxAttempts) {
    const overage = attempts - config.maxAttempts;
    const backoff = config.exponentialBackoff
      ? Math.min(config.windowSeconds, 30 * Math.pow(2, overage - 1))
      : ttl;
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.round(backoff)
    };
  }

  return {
    allowed: true,
    remaining: Math.max(0, config.maxAttempts - attempts),
    retryAfterSeconds: 0
  };
}

async function checkPostgresRateLimit(
  supabaseAdmin: SupabaseClient,
  config: RateLimitConfig
): Promise<RateLimitResult> {
  const now = new Date();
  const { data: existing } = await supabaseAdmin
    .from('rate_limits')
    .select('attempts, window_start, locked_until')
    .eq('bucket_key', config.bucketKey)
    .maybeSingle();

  if (existing?.locked_until) {
    const lockedUntil = new Date(existing.locked_until);
    if (lockedUntil > now) {
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.ceil((lockedUntil.getTime() - now.getTime()) / 1000)
      };
    }
  }

  const windowStart = existing?.window_start ? new Date(existing.window_start) : now;
  const elapsedSeconds = (now.getTime() - windowStart.getTime()) / 1000;

  let nextAttempts = 1;
  let nextWindowStart = now.toISOString();

  if (existing && elapsedSeconds < config.windowSeconds) {
    nextAttempts = (existing.attempts || 0) + 1;
    nextWindowStart = existing.window_start;
  }

  let lockedUntil: string | null = null;
  let retryAfterSeconds = 0;

  if (nextAttempts > config.maxAttempts) {
    const overage = nextAttempts - config.maxAttempts;
    retryAfterSeconds = config.exponentialBackoff
      ? Math.min(config.windowSeconds, 30 * Math.pow(2, overage - 1))
      : Math.max(1, Math.ceil(config.windowSeconds - elapsedSeconds));
    lockedUntil = new Date(now.getTime() + retryAfterSeconds * 1000).toISOString();
  }

  await supabaseAdmin.from('rate_limits').upsert({
    bucket_key: config.bucketKey,
    attempts: nextAttempts,
    window_start: nextWindowStart,
    locked_until: lockedUntil
  });

  return {
    allowed: nextAttempts <= config.maxAttempts,
    remaining: Math.max(0, config.maxAttempts - nextAttempts),
    retryAfterSeconds
  };
}

export async function writeAuditLog(
  supabaseAdmin: SupabaseClient,
  entry: {
    userId?: string | null;
    ipHash: string;
    eventType: string;
    resourceId?: string | null;
    metadata?: Record<string, unknown>;
  }
): Promise<void> {
  await supabaseAdmin.from('security_audit_logs').insert({
    user_id: entry.userId || null,
    ip_hash: entry.ipHash,
    event_type: entry.eventType,
    resource_id: entry.resourceId || null,
    metadata: entry.metadata || {}
  });
}
