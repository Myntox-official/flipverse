import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useAuth, useUser } from '@clerk/react';
import { rbacApi, setActiveOrgIdGetter, setAuthTokenGetter } from '../../../services/rbacApi';
import { clearCachedFlipbooks } from '../../../services/api';
import { broadcastCrossTabEvent } from '../../../hooks/useNetworkSync';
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
  isSignedIn: boolean;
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
  const { isLoaded, isSignedIn, getToken } = useAuth();
  const { user } = useUser();
  const { profile, isLoading: profileLoading, refreshProfile } = useProfile();
  const [accessSnapshot, setAccessSnapshot] = useState<AccessSnapshot | null>(null);
  const [activeOrgId, setActiveOrgId] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);

  const getTokenRef = useRef(getToken);
  getTokenRef.current = getToken;
  const activeOrgIdRef = useRef<string | null>(activeOrgId);
  activeOrgIdRef.current = activeOrgId;

  if (isLoaded && isSignedIn) {
    setAuthTokenGetter((force) => getTokenRef.current({ skipCache: Boolean(force) }));
    setActiveOrgIdGetter(() => activeOrgIdRef.current);
  } else if (isLoaded && !isSignedIn) {
    setAuthTokenGetter(null);
    setActiveOrgIdGetter(null);
  }

  useEffect(() => {
    return () => {
      setAuthTokenGetter(null);
      setActiveOrgIdGetter(null);
    };
  }, []);

  const wasSignedInRef = useRef(false);
  useEffect(() => {
    if (isLoaded && wasSignedInRef.current && !isSignedIn) {
      broadcastCrossTabEvent({ type: 'AUTH_SIGNED_OUT' });
    }
    wasSignedInRef.current = Boolean(isSignedIn);

    if (isLoaded && !isSignedIn) {
      setAccessSnapshot(null);
      if (activeOrgId) setActiveOrgId(null);
      clearCachedFlipbooks();
      useEditorStore.getState().resetStore();
    }
  }, [isLoaded, isSignedIn, activeOrgId]);

  const userId = user?.id || null;
  const syncRole = useCallback(async () => {
    if (!isLoaded || !isSignedIn || !userId) {
      setAccessSnapshot(null);
      return;
    }

    setSyncing(true);
    try {
      const snapshot = await rbacApi.getAccessSnapshot(activeOrgId || undefined);
      setAccessSnapshot(snapshot);
    } catch {
      if (activeOrgId) {
        setActiveOrgId(null);
      } else {
        setAccessSnapshot(null);
      }
    } finally {
      setSyncing(false);
    }
  }, [isLoaded, isSignedIn, userId, activeOrgId]);

  useEffect(() => {
    void syncRole();
  }, [syncRole]);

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
    await Promise.all([syncRole(), refreshProfile()]);
  }, [syncRole, refreshProfile]);

  const value: RbacContextValue = {
    role: userRole,
    userRole,
    plan,
    isLoaded: isLoaded && !syncing && !profileLoading,
    isSignedIn: Boolean(isSignedIn),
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
    throw new Error('useRbacContext must be used inside <RbacProvider>.');
  }
  return ctx;
}
