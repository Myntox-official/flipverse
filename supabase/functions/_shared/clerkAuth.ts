import { createRemoteJWKSet, jwtVerify } from 'https://esm.sh/jose@5.9.6';
import { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

export type AppRole = 'viewer' | 'editor' | 'admin';
export type PlanTier = 'free' | 'standard' | 'enterprise';

export interface VerifiedClerkIdentity {
  userId: string;
  email: string | null;
  role: AppRole;
  plan: PlanTier;
  isSuspended: boolean;
}

let cachedJwksUrl = '';
let cachedJwks: ReturnType<typeof createRemoteJWKSet> | null = null;

async function verifyJwtPayload(req: Request): Promise<{ sub: string; email?: string } | null> {
  const authHeader = req.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    return null;
  }

  const token = authHeader.slice(7).trim();
  if (!token) return null;

  const clerkIssuer = Deno.env.get('CLERK_ISSUER_URL')?.replace(/\/$/, '');
  const jwksUrl =
    Deno.env.get('CLERK_JWKS_URL') ||
    (clerkIssuer ? `${clerkIssuer}/.well-known/jwks.json` : '');

  if (!jwksUrl) {
    throw new Error('CLERK_ISSUER_URL or CLERK_JWKS_URL secret is not configured.');
  }

  if (!cachedJwks || cachedJwksUrl !== jwksUrl) {
    cachedJwksUrl = jwksUrl;
    cachedJwks = createRemoteJWKSet(new URL(jwksUrl));
  }

  try {
    const { payload } = await jwtVerify(token, cachedJwks, {
      issuer: clerkIssuer || undefined
    });
    if (typeof payload.sub !== 'string' || !payload.sub) return null;
    const email = typeof payload.email === 'string' ? payload.email : undefined;
    return { sub: payload.sub, email };
  } catch {
    return null;
  }
}

export async function verifyClerkBearerToken(req: Request): Promise<string | null> {
  const verified = await verifyJwtPayload(req);
  return verified?.sub || null;
}

export async function verifyClerkSessionContext(
  req: Request,
  supabaseAdmin: SupabaseClient
): Promise<VerifiedClerkIdentity | null> {
  const verified = await verifyJwtPayload(req);
  if (!verified) return null;

  const { data: profile } = await supabaseAdmin
    .from('profiles')
    .select('email, role, plan_tier, is_suspended')
    .eq('id', verified.sub)
    .maybeSingle();

  const role: AppRole =
    profile?.role === 'admin' || profile?.role === 'editor' || profile?.role === 'viewer'
      ? profile.role
      : 'viewer';
  const plan: PlanTier =
    profile?.plan_tier === 'enterprise' || profile?.plan_tier === 'standard' || profile?.plan_tier === 'free'
      ? profile.plan_tier
      : 'free';

  return {
    userId: verified.sub,
    email: profile?.email || verified.email || null,
    role,
    plan,
    isSuspended: Boolean(profile?.is_suspended)
  };
}
