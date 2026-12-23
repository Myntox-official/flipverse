import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { rbacApi, setActiveOrgIdGetter, setAuthTokenGetter } from '../../../services/rbacApi';
import { clearCachedFlipbooks, setCachedFlipbooksScope } from '../../../services/api';
import { setActiveWorkspaceId } from '../../../services/workspaceClient';
import { broadcastCrossTabEvent } from '../../../hooks/useNetworkSync';
import { useStableAuthToken } from '../../../hooks/useStableAuthToken';
import { queryClient, queryKeys } from '../../../lib/query-client';
import { useEditorStore } from '../../../stores/useEditorStore';
import type {
  AccessQuotaSummary,
  AccessSnapshot,
  ActiveOrgContext,
  AppRole,
  Permission,
  UserProfile
} from '../../../types/auth.types';
import type { PlanTier } from '../../../types';
import { useProfile } from './useProfile';

interface RbacContextValue {
  role: AppRole | null;
  userRole: AppRole | null;
  plan: PlanTier;
  isLoaded: boolean;
  accessLoaded: boolean;
  isSignedIn: boolean;
  userId: string | null;
  scopeKey: string;
  isViewer: boolean;
  isEditor: boolean;
  isAdmin: boolean;
  isSuspended: boolean;
  profile: UserProfile | null;
  accessSnapshot: AccessSnapshot | null;
  permissions: Permission[];
  quotas: AccessQuotaSummary | null;
  activeOrgId: string | null;
  activeOrg: ActiveOrgContext | null;
  organizations: AccessSnapshot['organizations'];
  setActiveOrgId: (orgId: string | null) => void;
  hasPermission: (permission: Permission) => boolean;
  hasRole: (allowed: AppRole[]) => boolean;
  refreshRole: () => Promise<void>;
}

const RbacContext = createContext<RbacContextValue | null>(null);

export const RbacProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [activeOrgId, setActiveOrgId] = useState<string | null>(null);
  const { isLoaded: clerkLoaded, isSignedIn, userId, scopeKey, getAuthToken } = useStableAuthToken(activeOrgId);
  const { profile, refreshProfile } = useProfile();

  const activeOrgIdRef = useRef<string | null>(activeOrgId);
  activeOrgIdRef.current = activeOrgId;

  // Bind getters and cache scope synchronously when authenticated so child t=0ms queries never leak across accounts.
  if (clerkLoaded) {
    setCachedFlipbooksScope(isSignedIn ? userId : null);
  }
  if (clerkLoaded && isSignedIn) {
    setAuthTokenGetter((force) => getAuthToken(Boolean(force)));
    setActiveOrgIdGetter(() => activeOrgIdRef.current);
  }

  useEffect(() => {
    if (clerkLoaded && isSignedIn) {
      setAuthTokenGetter((force) => getAuthToken(Boolean(force)));
      setActiveOrgIdGetter(() => activeOrgIdRef.current);
    } else if (clerkLoaded && !isSignedIn) {
      setAuthTokenGetter(null);
      setActiveOrgIdGetter(null);
      setActiveWorkspaceId(null);
      clearCachedFlipbooks();
    }
  }, [clerkLoaded, isSignedIn, getAuthToken]);

  useEffect(() => {
    return () => {
      setAuthTokenGetter(null);
      setActiveOrgIdGetter(null);
    };
  }, []);

  const wasSignedInRef = useRef(false);
  useEffect(() => {
    const prevSignedIn = wasSignedInRef.current;
    wasSignedInRef.current = Boolean(isSignedIn);

    if (clerkLoaded && prevSignedIn && !isSignedIn) {
      broadcastCrossTabEvent({ type: 'AUTH_SIGNED_OUT' });
      if (activeOrgId) setActiveOrgId(null);
      clearCachedFlipbooks();
      queryClient.clear();
      useEditorStore.getState().resetStore();
    }
  }, [clerkLoaded, isSignedIn, activeOrgId]);

  const accessQuery = useQuery<AccessSnapshot | null>({
    queryKey: queryKeys.auth.access(scopeKey),
    enabled: Boolean(clerkLoaded && isSignedIn && userId),
    staleTime: 30 * 1000,
    refetchOnWindowFocus: false,
    queryFn: () => rbacApi.getAccessSnapshot(activeOrgId || undefined)
  });

  useEffect(() => {
    if (accessQuery.isError && activeOrgId) {
      setActiveOrgId(null);
    }
  }, [accessQuery.isError, activeOrgId]);

  const accessSnapshot = clerkLoaded && isSignedIn ? (accessQuery.data ?? null) : null;
  const refetchAccessRef = useRef(accessQuery.refetch);
  refetchAccessRef.current = accessQuery.refetch;

  const userRole: AppRole | null = !isSignedIn
    ? null
    : accessSnapshot?.user.role || profile?.role || 'viewer';
  const plan: PlanTier = accessSnapshot?.user.plan || profile?.planTier || 'free';
  const isSuspended = Boolean(accessSnapshot?.user.isSuspended || profile?.isSuspended);
  const permissions: Permission[] = accessSnapshot?.permissions || [];

  const mergedProfile: UserProfile | null = profile
    ? {
        ...profile,
        role: userRole || 'viewer',
        planTier: plan,
        isSuspended,
        ebooksGeneratedCount: accessSnapshot?.user.ebooksGeneratedCount ?? profile.ebooksGeneratedCount,
        storageUsedBytes:
          accessSnapshot?.user.storageUsedBytes ??
          accessSnapshot?.quotas?.storageUsedBytes ??
          profile.storageUsedBytes
      }
    : null;

  const hasPermission = useCallback(
    (permission: Permission) => !isSuspended && permissions.includes(permission),
    [isSuspended, permissions]
  );

  const hasRole = useCallback(
    (allowed: AppRole[]) => Boolean(userRole && allowed.includes(userRole)),
    [userRole]
  );

  const refreshRole = useCallback(async () => {
    await Promise.all([refetchAccessRef.current(), refreshProfile()]);
  }, [refreshProfile]);

  const isLoaded = Boolean(clerkLoaded && (!isSignedIn || profile));
  const accessLoaded = Boolean(clerkLoaded && (!isSignedIn || accessQuery.isFetched || accessSnapshot));

  const value: RbacContextValue = {
    role: userRole,
    userRole,
    plan,
    isLoaded,
    accessLoaded,
    isSignedIn: Boolean(isSignedIn),
    userId,
    scopeKey,
    isViewer: userRole === 'viewer',
    isEditor: userRole === 'editor',
    isAdmin: userRole === 'admin',
    isSuspended,
    profile: mergedProfile,
    accessSnapshot,
    permissions,
    quotas: accessSnapshot?.quotas || null,
    activeOrgId,
    activeOrg: accessSnapshot?.organization || null,
    organizations: accessSnapshot?.organizations || [],
    setActiveOrgId,
    hasPermission,
    hasRole,
    refreshRole
  };

  return <RbacContext.Provider value={value}>{children}</RbacContext.Provider>;
};

export function useRbacContext(): RbacContextValue {
  const ctx = useContext(RbacContext);
  if (!ctx) {
    throw new Error('useRbacContext must be used inside <RbacProvider>');
  }
  return ctx;
}
