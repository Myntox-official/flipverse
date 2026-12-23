import React, { useMemo } from 'react';
import { SignIn, useAuth } from '@clerk/react';
import { AuthLayout } from '../components/AuthLayout';
import { AuthSkeleton } from '../components/AuthSkeleton';
import { flipverseClerkAppearance } from '../config/clerkAppearance';
import { sanitizeRedirectPath } from '../../../utils/safeUrl';

export interface SignInPageProps {
  onBackHome: () => void;
  onSwitchToSignUp: () => void;
}

function getSafeReturnTo(): string | undefined {
  try {
    const rt = new URLSearchParams(window.location.search).get('returnTo');
    if (!rt) return undefined;
    const safe = sanitizeRedirectPath(rt, '');
    return safe || undefined;
  } catch {
    return undefined;
  }
}

export const SignInPage: React.FC<SignInPageProps> = ({
  onBackHome,
  onSwitchToSignUp
}) => {
  const { isLoaded } = useAuth();
  const returnTo = useMemo(() => getSafeReturnTo(), []);

  return (
    <AuthLayout
      title="Welcome back to Flipverse"
      subtitle={
        returnTo?.startsWith('/read/')
          ? 'Sign in to unlock your assigned publication and resume reading.'
          : 'Sign in to read shared books or manage your interactive 3D flipbooks.'
      }
      onBackHome={onBackHome}
      footerSwitch={
        <p>
          Don&apos;t have an account?{' '}
          <button
            type="button"
            onClick={onSwitchToSignUp}
            className="text-[#0145F2] hover:text-[#0035C0] font-medium transition-colors"
          >
            Sign up
          </button>
        </p>
      }
    >
      {isLoaded ? (
        <SignIn
          routing="hash"
          appearance={flipverseClerkAppearance}
          fallbackRedirectUrl={returnTo || '/'}
        />
      ) : (
        <AuthSkeleton mode="signin" />
      )}
    </AuthLayout>
  );
};
