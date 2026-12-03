import { useCallback, useEffect, useRef } from 'react';
import { useAuth } from '@clerk/react';
import { queryClient } from '../lib/query-client';

/**
 * Stabilizes Clerk's getToken inside a ref so background token rotation
 * never re-triggers useEffect hooks or causes spurious page reloads.
 * Also clears the shared React Query cache immediately when primitive
 * userId or activeOrgId changes to prevent cross-tenant data leakage.
 */
export function useStableAuthToken(activeOrgId: string | null = null) {
  const { isLoaded, isSignedIn, userId, getToken } = useAuth();
  const getTokenRef = useRef(getToken);
  getTokenRef.current = getToken;

  const getAuthToken = useCallback(async (forceRefresh = false): Promise<string | null> => {
    try {
      return await getTokenRef.current({ skipCache: forceRefresh });
    } catch {
      return null;
    }
  }, []);

  const prevScopeRef = useRef<string | null>(null);
  const currentScope = `${isSignedIn && userId ? userId : 'anon'}:${activeOrgId || 'personal'}`;

  useEffect(() => {
    if (!isLoaded) return;
    if (prevScopeRef.current !== null && prevScopeRef.current !== currentScope) {
      queryClient.clear();
    }
    prevScopeRef.current = currentScope;
  }, [isLoaded, currentScope]);

  return {
    isLoaded,
    isSignedIn: Boolean(isSignedIn),
    userId: userId || null,
    activeOrgId,
    scopeKey: currentScope,
    getAuthToken
  };
}
