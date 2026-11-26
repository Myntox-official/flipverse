import { useState, useEffect, useCallback } from 'react';
import { useAuth, useSession, useUser } from '@clerk/react';
import { resolveClerkSupabaseToken, useSupabaseClient } from '../../../lib/supabase';
import type { AppRole, UserProfile } from '../../../types/auth.types';
import type { PlanTier } from '../../../types';
import { sanitizeText } from '../../../utils/security';

const VALID_ROLES = new Set<AppRole>(['viewer', 'editor', 'admin']);
const VALID_PLANS = new Set<PlanTier>(['free', 'standard', 'enterprise']);

function sanitizeRole(raw: unknown): AppRole {
  return typeof raw === 'string' && VALID_ROLES.has(raw as AppRole) ? (raw as AppRole) : 'viewer';
}

function sanitizePlan(raw: unknown): PlanTier {
  return typeof raw === 'string' && VALID_PLANS.has(raw as PlanTier) ? (raw as PlanTier) : 'free';
}

export function useProfile() {
  const { isLoaded, isSignedIn, userId } = useAuth();
  const { session } = useSession();
  const { user } = useUser();
  const supabase = useSupabaseClient();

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

    const fallbackProfile: UserProfile = {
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
    };

    if (!supabase) {
      setProfile(fallbackProfile);
      setIsLoading(false);
      return;
    }

    try {
      await resolveClerkSupabaseToken(session);

      const { data } = await supabase
        .from('profiles')
        .select('id, email, full_name, avatar_url, role, plan_tier, is_suspended, ebooks_generated_count, billing_cycle, storage_used_bytes, created_at')
        .eq('id', userId)
        .maybeSingle();

      if (data) {
        setProfile({
          id: data.id,
          email: data.email || email,
          fullName: sanitizeText(data.full_name || fullName, 100),
          avatarUrl: data.avatar_url || user.imageUrl,
          role: sanitizeRole(data.role),
          planTier: sanitizePlan(data.plan_tier),
          isSuspended: Boolean(data.is_suspended),
          ebooksGeneratedCount: Number(data.ebooks_generated_count || 0),
          billingCycle: data.billing_cycle || 'annual',
          storageUsedBytes: Number(data.storage_used_bytes || 0),
          createdAt: data.created_at
        });
      } else {
        setProfile(fallbackProfile);
      }
    } catch {
      setError('Unable to load account profile.');
      setProfile(fallbackProfile);
    } finally {
      setIsLoading(false);
    }
  }, [isLoaded, isSignedIn, user, userId, session, supabase]);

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
