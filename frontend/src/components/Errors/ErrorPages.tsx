import React, { useEffect, useRef } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Clock,
  Compass,
  CreditCard,
  Lock,
  RefreshCw,
  ServerCrash,
  ShieldAlert,
  WifiOff,
  X
} from 'lucide-react';
import { isAllowedRedirectUrl } from '../../lib/security';

export interface NotFoundPageProps {
  onGoDashboard?: () => void;
  onGoHome: () => void;
  isSignedIn?: boolean;
  path?: string;
}

export const NotFoundPage: React.FC<NotFoundPageProps> = ({
  onGoDashboard,
  onGoHome,
  isSignedIn,
  path
}) => (
  <section
    aria-labelledby="not-found-heading"
    className="min-h-[70vh] flex items-center justify-center px-4 py-12 bg-[#EDF1F5]"
  >
    <div className="max-w-md w-full bg-[#FFFFFF] border border-[#DCE3EC] rounded-xl p-8 text-center space-y-5 shadow-sm">
      <div className="w-14 h-14 rounded-lg bg-[#E0E8FF] border border-[#0145F2]/15 text-[#0145F2] flex items-center justify-center mx-auto">
        <Compass className="w-7 h-7" />
      </div>
      <div className="space-y-2">
        <span className="inline-block px-2.5 py-0.5 rounded bg-[#EDF1F5] text-[#5A657D] text-xs font-mono font-semibold">
          404 • RESOURCE_NOT_FOUND
        </span>
        <h1 id="not-found-heading" className="text-2xl font-extrabold text-[#0A1128]">
          Page not found
        </h1>
        <p className="text-sm text-[#5A657D] leading-relaxed">
          {path ? `We could not find "${path}". ` : ''}
          It may have been moved, deleted, or your account may not have access to this workspace resource.
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
        {isSignedIn && onGoDashboard ? (
          <button
            type="button"
            onClick={onGoDashboard}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#0145F2] hover:bg-[#0035C0] text-white text-xs font-semibold transition focus:outline-none focus:ring-2 focus:ring-[#0145F2]"
          >
            Go to Dashboard
          </button>
        ) : null}
        <button
          type="button"
          onClick={onGoHome}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-[#DCE3EC] bg-[#FFFFFF] hover:bg-[#EDF1F5] text-[#0A1128] text-xs font-semibold transition"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to Home
        </button>
      </div>
    </div>
  </section>
);

export interface ForbiddenPlanPageProps {
  title?: string;
  message?: string;
  requiredRole?: string;
  requiredPlan?: string;
  requestId?: string;
  onUpgrade?: () => void;
  onGoBack: () => void;
}

export const ForbiddenPlanPage: React.FC<ForbiddenPlanPageProps> = ({
  title = 'Access Restricted',
  message = 'Your current workspace role or subscription plan does not include permission for this resource.',
  requiredRole,
  requiredPlan,
  requestId,
  onUpgrade,
  onGoBack
}) => (
  <section
    aria-labelledby="forbidden-heading"
    className="min-h-[65vh] flex items-center justify-center px-4 py-12 bg-[#EDF1F5]"
  >
    <div className="max-w-md w-full bg-[#FFFFFF] border border-[#DCE3EC] rounded-xl p-8 text-center space-y-5 shadow-sm">
      <div className="w-14 h-14 rounded-lg bg-[#E0E8FF] border border-[#0145F2]/15 text-[#0145F2] flex items-center justify-center mx-auto">
        <ShieldAlert className="w-7 h-7" />
      </div>
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-center gap-1.5">
          {requiredRole && (
            <span className="px-2.5 py-0.5 rounded bg-[#E0E8FF] text-[#0145F2] text-[11px] font-bold uppercase tracking-wider">
              Requires role: {requiredRole}
            </span>
          )}
          {requiredPlan && (
            <span className="px-2.5 py-0.5 rounded bg-[#EDF1F5] text-[#0A1128] text-[11px] font-bold uppercase tracking-wider">
              Requires plan: {requiredPlan}
            </span>
          )}
        </div>
        <h1 id="forbidden-heading" className="text-2xl font-extrabold text-[#0A1128]">
          {title}
        </h1>
        <p className="text-sm text-[#5A657D] leading-relaxed">{message}</p>
        {requestId && <p className="text-xs font-mono text-[#5A657D]">Reference ID: {requestId}</p>}
      </div>
      <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
        {onUpgrade && (
          <button
            type="button"
            onClick={onUpgrade}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#0145F2] hover:bg-[#0035C0] text-white text-xs font-semibold transition focus:outline-none focus:ring-2 focus:ring-[#0145F2]"
          >
            <CreditCard className="w-3.5 h-3.5" />
            View Plans &amp; Upgrade
          </button>
        )}
        <button
          type="button"
          onClick={onGoBack}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-[#DCE3EC] bg-[#FFFFFF] hover:bg-[#EDF1F5] text-[#0A1128] text-xs font-semibold transition"
        >
          Return to Workspace
        </button>
      </div>
    </div>
  </section>
);

export function sanitizeSameOriginRedirect(candidate?: string | null): string {
  if (!candidate) return '/';
  const trimmed = candidate.trim();
  if (trimmed.startsWith('/') && !trimmed.startsWith('//') && !trimmed.startsWith('/\\')) {
    return trimmed;
  }
  if (isAllowedRedirectUrl(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      return `${parsed.pathname}${parsed.search}${parsed.hash}`;
    } catch {
      return '/';
    }
  }
  return '/';
}

export interface AuthErrorPageProps {
  message?: string;
  redirectTo?: string;
  onSignIn: (safeRedirectTo: string) => void;
  onGoHome: () => void;
}

export const AuthErrorPage: React.FC<AuthErrorPageProps> = ({
  message = 'Your session expired or OAuth verification could not be completed. Sign in again to continue.',
  redirectTo,
  onSignIn,
  onGoHome
}) => {
  const safeRedirect = sanitizeSameOriginRedirect(redirectTo);
  return (
    <section
      aria-labelledby="auth-error-heading"
      className="min-h-[65vh] flex items-center justify-center px-4 py-12 bg-[#EDF1F5]"
    >
      <div className="max-w-md w-full bg-[#FFFFFF] border border-[#DCE3EC] rounded-xl p-8 text-center space-y-5 shadow-sm">
        <div className="w-14 h-14 rounded-lg bg-[#E0E8FF] border border-[#0145F2]/15 text-[#0145F2] flex items-center justify-center mx-auto">
          <Lock className="w-7 h-7" />
        </div>
        <div className="space-y-2">
          <h1 id="auth-error-heading" className="text-2xl font-extrabold text-[#0A1128]">
            Authentication Required
          </h1>
          <p className="text-sm text-[#5A657D] leading-relaxed">{message}</p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <button
            type="button"
            onClick={() => onSignIn(safeRedirect)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#0145F2] hover:bg-[#0035C0] text-white text-xs font-semibold transition focus:outline-none focus:ring-2 focus:ring-[#0145F2]"
          >
            Sign In Again
          </button>
          <button
            type="button"
            onClick={onGoHome}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-[#DCE3EC] bg-[#FFFFFF] hover:bg-[#EDF1F5] text-[#0A1128] text-xs font-semibold transition"
          >
            Home
          </button>
        </div>
      </div>
    </section>
  );
};

export interface MaintenancePageProps {
  message?: string;
  requestId?: string;
  onRetry: () => void;
}

export const MaintenancePage: React.FC<MaintenancePageProps> = ({
  message = 'Flipverse is temporarily unavailable while reconnecting core services. Please retry in a few moments.',
  requestId,
  onRetry
}) => (
  <section
    aria-labelledby="maintenance-heading"
    className="min-h-[65vh] flex items-center justify-center px-4 py-12 bg-[#EDF1F5]"
  >
    <div className="max-w-md w-full bg-[#FFFFFF] border border-[#DCE3EC] rounded-xl p-8 text-center space-y-5 shadow-sm">
      <div className="w-14 h-14 rounded-lg bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center mx-auto">
        <ServerCrash className="w-7 h-7" />
      </div>
      <div className="space-y-2">
        <span className="inline-block px-2.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-bold uppercase">
          503 • SERVICE_UNAVAILABLE
        </span>
        <h1 id="maintenance-heading" className="text-2xl font-extrabold text-[#0A1128]">
          Service Temporarily Unavailable
        </h1>
        <p className="text-sm text-[#5A657D] leading-relaxed">{message}</p>
        {requestId && <p className="text-xs font-mono text-[#5A657D]">Reference ID: {requestId}</p>}
      </div>
      <div className="flex justify-center pt-2">
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#0145F2] hover:bg-[#0035C0] text-white text-xs font-semibold transition focus:outline-none focus:ring-2 focus:ring-[#0145F2]"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Retry Connection
        </button>
      </div>
    </div>
  </section>
);

export interface ConflictResolutionModalProps {
  isOpen: boolean;
  itemTitle?: string;
  currentVersion?: number;
  onReloadLatest: () => void;
  onOverwriteMine: () => void;
  onClose: () => void;
}

export const ConflictResolutionModal: React.FC<ConflictResolutionModalProps> = ({
  isOpen,
  itemTitle,
  currentVersion,
  onReloadLatest,
  onOverwriteMine,
  onClose
}) => {
  const reloadBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (isOpen) {
      reloadBtnRef.current?.focus();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="conflict-modal-title"
      className="fixed inset-0 z-50 bg-[#0A1128]/50 flex items-center justify-center p-4"
    >
      <div className="max-w-md w-full bg-[#FFFFFF] border border-[#DCE3EC] rounded-xl p-6 space-y-4 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center">
              <AlertTriangle className="w-4 h-4" />
            </div>
            <h2 id="conflict-modal-title" className="text-base font-bold text-[#0A1128]">
              Concurrent Edit Detected
            </h2>
          </div>
          <button
            type="button"
            aria-label="Close conflict dialog"
            onClick={onClose}
            className="p-1 text-[#5A657D] hover:text-[#0A1128] rounded"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <p className="text-sm text-[#5A657D] leading-relaxed">
          {itemTitle ? `"${itemTitle}"` : 'This publication'} was updated in another session
          {currentVersion ? ` (server version v${currentVersion})` : ''}. Reload the latest server copy or explicitly overwrite it with your local edits.
        </p>
        <div className="flex flex-wrap justify-end gap-2.5 pt-2">
          <button
            type="button"
            onClick={onOverwriteMine}
            className="px-3.5 py-2 rounded-lg border border-[#DCE3EC] bg-[#FFFFFF] hover:bg-[#EDF1F5] text-[#0A1128] text-xs font-semibold transition"
          >
            Overwrite With Mine
          </button>
          <button
            ref={reloadBtnRef}
            type="button"
            onClick={onReloadLatest}
            className="px-3.5 py-2 rounded-lg bg-[#0145F2] hover:bg-[#0035C0] text-white text-xs font-semibold transition focus:outline-none focus:ring-2 focus:ring-[#0145F2]"
          >
            Reload Latest Version
          </button>
        </div>
      </div>
    </div>
  );
};

export interface SystemBannersProps {
  isOffline: boolean;
  isSlowLoading: boolean;
  sessionExpired: boolean;
  onCancelSlow?: () => void;
  onReauth?: () => void;
  onDismissSessionBanner?: () => void;
}

export const SystemBanners: React.FC<SystemBannersProps> = ({
  isOffline,
  isSlowLoading,
  sessionExpired,
  onCancelSlow,
  onReauth,
  onDismissSessionBanner
}) => {
  if (!isOffline && !isSlowLoading && !sessionExpired) return null;

  return (
    <div className="w-full space-y-0" aria-live="polite">
      {isOffline && (
        <div
          role="status"
          className="w-full bg-[#0A1128] text-white px-4 py-2 text-xs font-medium flex items-center justify-center gap-2"
        >
          <WifiOff className="w-3.5 h-3.5 text-amber-300 shrink-0" />
          <span>You are currently offline. Changes will pause until your connection is restored.</span>
        </div>
      )}
      {isSlowLoading && (
        <div
          role="status"
          className="w-full bg-[#E0E8FF] border-b border-[#0145F2]/20 text-[#0A1128] px-4 py-2 text-xs font-medium flex items-center justify-center gap-3"
        >
          <Clock className="w-3.5 h-3.5 text-[#0145F2] shrink-0" />
          <span>This request is taking longer than expected.</span>
          {onCancelSlow && (
            <button
              type="button"
              onClick={onCancelSlow}
              className="px-2.5 py-0.5 rounded bg-[#FFFFFF] border border-[#DCE3EC] text-[#0145F2] font-semibold hover:bg-[#EDF1F5]"
            >
              Cancel Request
            </button>
          )}
        </div>
      )}
      {sessionExpired && (
        <div
          role="alert"
          className="w-full bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2 text-xs font-medium flex flex-wrap items-center justify-center gap-3"
        >
          <Lock className="w-3.5 h-3.5 text-amber-700 shrink-0" />
          <span>Your session expired. Sign in again to save recent changes.</span>
          {onReauth && (
            <button
              type="button"
              onClick={onReauth}
              className="px-2.5 py-1 rounded bg-[#0145F2] text-white font-semibold hover:bg-[#0035C0]"
            >
              Sign In
            </button>
          )}
          {onDismissSessionBanner && (
            <button
              type="button"
              aria-label="Dismiss session notification"
              onClick={onDismissSessionBanner}
              className="p-0.5 text-amber-800 hover:text-amber-950"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}
    </div>
  );
};
