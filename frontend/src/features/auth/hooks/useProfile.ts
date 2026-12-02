import { useState, useEffect, useCallback } from 'react';
import { useAuth, useUser } from '@clerk/react';
import type { UserProfile } from '../../../types/auth.types';
import { sanitizeText } from '../../../utils/security';

export function useProfile() {
  const { isLoaded, isSignedIn, userId } = useAuth();
  const { user } = useUser();

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const fetchProfile = useCallback(async () => {
    if (!isLoaded) return;

    if (!isSignedIn || !user || !userId) {
      setProfile(null);
      setIsLoading(false);
      setError(null);
      return;
    }

    setIsLoading(true);
    setError(null);

    const email = user.primaryEmailAddress?.emailAddress || '';
    const fullName = sanitizeText(
      user.fullName || user.firstName || user.username || 'Flipverse Member',
      100
    );

    setProfile({
      id: userId,
      email,
      fullName,
      avatarUrl: user.imageUrl,
      role: 'viewer',
      planTier: 'free',
      isSuspended: false,
      ebooksGeneratedCount: 0,
      billingCycle: 'annual',
      storageUsedBytes: 0
    });
    setIsLoading(false);
  }, [isLoaded, isSignedIn, user, userId]);

  useEffect(() => {
    void fetchProfile();
  }, [fetchProfile]);

  return {
    profile,
    isLoading,
    error,
    refreshProfile: fetchProfile
  };
}
