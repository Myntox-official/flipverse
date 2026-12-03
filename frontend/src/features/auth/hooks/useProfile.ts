import { useMemo, useCallback } from 'react';
import { useAuth, useUser } from '@clerk/react';
import type { UserProfile } from '../../../types/auth.types';
import { sanitizeText } from '../../../utils/security';

export function useProfile() {
  const { isLoaded, isSignedIn, userId } = useAuth();
  const { user } = useUser();

  const primaryEmail = user?.primaryEmailAddress?.emailAddress || '';
  const rawFullName = user?.fullName || user?.firstName || user?.username || 'Flipverse Member';
  const avatarUrl = user?.imageUrl || '';

  const profile: UserProfile | null = useMemo(() => {
    if (!isLoaded || !isSignedIn || !userId) {
      return null;
    }
    return {
      id: userId,
      email: primaryEmail,
      fullName: sanitizeText(rawFullName, 100),
      avatarUrl,
      role: 'viewer',
      planTier: 'free',
      isSuspended: false,
      ebooksGeneratedCount: 0,
      billingCycle: 'annual',
      storageUsedBytes: 0
    };
  }, [isLoaded, isSignedIn, userId, primaryEmail, rawFullName, avatarUrl]);

  const refreshProfile = useCallback(async () => {
    if (user?.reload) {
      await user.reload().catch(() => {});
    }
  }, [user]);

  return {
    profile,
    isLoading: !isLoaded,
    error: null as string | null,
    refreshProfile
  };
}
