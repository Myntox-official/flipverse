import React from 'react';
import { Lock, ShieldAlert, ShieldCheck } from 'lucide-react';
import { Button } from '../../../components/ui/Button';
import type { AppRole, AuthModalMode, Permission } from '../../../types/auth.types';
import { useRbacContext } from '../hooks/useRbacContext';

export interface ProtectedRouteProps {
  children: React.ReactNode;
  onOpenAuth: (mode: AuthModalMode) => void;
  allowedRoles?: AppRole[];
  requiredPermission?: Permission;
  authorized?: boolean;
  onGoToLibrary?: () => void;
  fallbackTitle?: string;
  fallbackDescription?: string;
}

export const ProtectedRoute: React.FC<ProtectedRouteProps> = ({
  children,
  onOpenAuth,
  allowedRoles,
  requiredPermission,
  authorized = true,
  onGoToLibrary,
  fallbackTitle = 'Authentication Required',
  fallbackDescription = 'Sign in with your Flipverse account to access this workspace.'
}) => {
  const { isLoaded, accessLoaded, isSignedIn, role, isSuspended, hasRole, hasPermission } = useRbacContext();
  const needsAccessGate = Boolean(requiredPermission || (allowedRoles && allowedRoles.length > 0));

  if (!isLoaded || (isSignedIn && needsAccessGate && !accessLoaded)) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <div className="w-10 h-10 border-4 border-[#0145F2] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!isSignedIn) {
    return (
      <div className="min-h-[65vh] flex items-center justify-center px-4">
        <div className="max-w-md w-full bg-[#FFFFFF] rounded-lg border border-[#DCE3EC] shadow-card p-8 text-center space-y-5">
          <div className="w-14 h-14 rounded-lg bg-[#E0E8FF] border border-[#0145F2]/15 text-[#0145F2] flex items-center justify-center mx-auto">
            <Lock className="w-7 h-7" />
          </div>
          <div className="space-y-2">
            <h2 className="text-2xl font-extrabold text-[#0A1128]">{fallbackTitle}</h2>
            <p className="text-xs sm:text-sm text-[#5A657D] leading-relaxed">{fallbackDescription}</p>
          </div>
          <div className="flex flex-col sm:flex-row gap-3 pt-2 justify-center">
            <Button variant="primary" size="md" onClick={() => onOpenAuth('signin')}>
              Sign In
            </Button>
            <Button variant="outline" size="md" onClick={() => onOpenAuth('signup')}>
              Create Free Account
            </Button>
          </div>
          <div className="flex items-center justify-center gap-1.5 text-[11px] text-[#5A657D]">
            <ShieldCheck className="w-3.5 h-3.5 text-[#0145F2]" />
            <span>Protected by Clerk JWT + Server-Enforced Access Control</span>
          </div>
        </div>
      </div>
    );
  }

  if (isSuspended) {
    return (
      <div className="min-h-[65vh] flex items-center justify-center px-4">
        <div className="max-w-md w-full bg-[#FFFFFF] rounded-lg border border-[#DCE3EC] shadow-card p-8 text-center space-y-4">
          <div className="w-14 h-14 rounded-lg bg-[#EDF1F5] border border-[#DCE3EC] text-[#0A1128] flex items-center justify-center mx-auto">
            <ShieldAlert className="w-7 h-7" />
          </div>
          <h2 className="text-xl font-extrabold text-[#0A1128]">Account Suspended</h2>
          <p className="text-sm text-[#5A657D]">
            Your account access has been suspended.
          </p>
        </div>
      </div>
    );
  }

  if (!authorized || (requiredPermission && !hasPermission(requiredPermission)) || (allowedRoles && !hasRole(allowedRoles))) {
    return (
      <div className="min-h-[65vh] flex items-center justify-center px-4">
        <div className="max-w-md w-full bg-[#FFFFFF] rounded-lg border border-[#DCE3EC] shadow-card p-8 text-center space-y-5">
          <div className="w-14 h-14 rounded-lg bg-[#E0E8FF] border border-[#0145F2]/15 text-[#0145F2] flex items-center justify-center mx-auto">
            <ShieldAlert className="w-7 h-7" />
          </div>
          <div className="space-y-2">
            <span className="inline-flex items-center px-2.5 py-1 rounded-lg text-[11px] font-bold uppercase tracking-wider bg-[#E0E8FF] text-[#0145F2]">
              Role: {role || 'viewer'}
            </span>
            <h2 className="text-2xl font-extrabold text-[#0A1128]">Permission Required</h2>
            <p className="text-xs sm:text-sm text-[#5A657D] leading-relaxed">
              {allowedRoles && allowedRoles.length > 0
                ? `This section requires ${allowedRoles.join(' or ')} privileges.`
                : 'Your active plan or organization role does not permit this action.'}
            </p>
          </div>
          {onGoToLibrary && (
            <div className="pt-1 flex justify-center">
              <Button variant="primary" size="md" onClick={onGoToLibrary}>
                Go to Library
              </Button>
            </div>
          )}
        </div>
      </div>
    );
  }

  return <>{children}</>;
};
