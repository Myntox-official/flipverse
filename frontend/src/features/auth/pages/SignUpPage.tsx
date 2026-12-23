import React, { useMemo } from 'react';
import { SignUp, useAuth } from '@clerk/react';
import { AuthLayout } from '../components/AuthLayout';
import { AuthSkeleton } from '../components/AuthSkeleton';
import { flipverseClerkAppearance } from '../config/clerkAppearance';
import { sanitizeRedirectPath } from '../../../utils/safeUrl';

export interface SignUpPageProps {
  onBackHome: () => void;
  onSwitchToSignIn: () => void;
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

export const SignUpPage: React.FC<SignUpPageProps> = ({
  onBackHome,
  onSwitchToSignIn
}) => {
  const { isLoaded } = useAuth();
  const returnTo = useMemo(() => getSafeReturnTo(), []);

  return (
    <AuthLayout
      title="Create your Flipverse account"
      subtitle="Join Flipverse to read shared books, collaborate in teams, or publish interactive 3D flipbooks."
      onBackHome={onBackHome}
      footerSwitch={
        <p>
          Already have an account?{' '}
          <button
            type="button"
            onClick={onSwitchToSignIn}
            className="text-[#0145F2] hover:text-[#0035C0] font-medium transition-colors"
          >
            Sign in
          </button>
        </p>
      }
    >
      {isLoaded ? (
        <SignUp
          routing="hash"
          appearance={flipverseClerkAppearance}
          fallbackRedirectUrl={returnTo || '/dashboard'}
        />
      ) : (
        <AuthSkeleton mode="signup" />
      )}
    </AuthLayout>
  );
};
