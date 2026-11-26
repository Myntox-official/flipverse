import { useMemo, useRef } from 'react';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { useSession } from '@clerk/react';
import { clientEnv } from './env';

const supabaseUrl = clientEnv.supabaseUrl;
const supabaseAnonKey = clientEnv.supabaseAnonKey;

function assertNotServiceRoleKey(key: string): void {
  if (!key) return;
  if (key.includes('service_role')) {
    throw new Error('SECURITY VIOLATION: service_role key must never be used in frontend code.');
  }
  const parts = key.split('.');
  if (parts.length === 3) {
    try {
      const payload = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/')));
      if (payload?.role === 'service_role') {
        throw new Error('SECURITY VIOLATION: service_role JWT detected in browser bundle.');
      }
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('SECURITY VIOLATION')) {
        throw err;
      }
    }
  }
}

assertNotServiceRoleKey(supabaseAnonKey);

export const isSupabaseConfigured = Boolean(
  supabaseUrl &&
    supabaseAnonKey &&
    supabaseUrl.startsWith('https://') &&
    !supabaseUrl.includes('your-project')
);

export function parseJwtClaims(token: string | null | undefined): Record<string, unknown> | null {
  if (!token) return null;
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(base64)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

type ClerkSessionLike = ReturnType<typeof useSession>['session'];

let templateMissing = false;
let forceRefreshedOnce = false;

export async function resolveClerkSupabaseToken(
  session: ClerkSessionLike,
  options?: { forceRefresh?: boolean }
): Promise<string | null> {
  if (!session) return null;

  try {
    const baseToken = await session.getToken(
      options?.forceRefresh ? { skipCache: true } : undefined
    );
    const baseClaims = parseJwtClaims(baseToken);
    if (baseClaims?.role === 'authenticated') {
      return baseToken;
    }

    if (!forceRefreshedOnce || options?.forceRefresh) {
      forceRefreshedOnce = true;
      const freshToken = await session.getToken({ skipCache: true });
      const freshClaims = parseJwtClaims(freshToken);
      if (freshClaims?.role === 'authenticated') {
        return freshToken;
      }
    }

    if (!templateMissing) {
      try {
        const templated = await session.getToken({
          template: 'supabase',
          ...(options?.forceRefresh ? { skipCache: true } : {})
        });
        const tplClaims = parseJwtClaims(templated);
        if (tplClaims?.role === 'authenticated' && templated) {
          return templated;
        }
      } catch {
        templateMissing = true;
      }
    }

    return baseToken ?? null;
  } catch {
    return null;
  }
}

export const publicSupabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      global: {
        headers: {
          'X-Client-Info': 'flipverse-flipbook-clerk-public'
        }
      }
    })
  : null;

export function useSupabaseClient(): SupabaseClient | null {
  const { session } = useSession();
  const sessionRef = useRef<ClerkSessionLike>(session);
  sessionRef.current = session;

  return useMemo(() => {
    if (!isSupabaseConfigured || !session) return null;

    return createClient(supabaseUrl, supabaseAnonKey, {
      accessToken: async () => resolveClerkSupabaseToken(sessionRef.current),
      global: {
        headers: {
          'X-Client-Info': 'flipverse-flipbook-clerk-web'
        }
      }
    });
  }, [session?.id]);
}
