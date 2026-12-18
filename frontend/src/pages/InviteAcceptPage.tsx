import React, { useEffect, useState } from 'react';
import { useAuth, useClerk, useUser } from '@clerk/react';
import { AnimatePresence, m } from 'motion/react';
import { Building2, CheckCircle2, AlertTriangle, LogOut, ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { BrandLogo } from '@/components/ui/BrandLogo';
import { InviteSkeleton } from '@/components/ui/Skeletons';
import { authFetch } from '@/services/rbacApi';
import { normalizeResponseError } from '@/lib/errors/appError';

interface InvitePreview {
  organizationName: string;
  role: 'editor' | 'viewer';
  maskedEmail: string;
  status: 'pending' | 'accepted' | 'revoked' | 'expired';
  expiresAt: string;
}

export interface InviteAcceptPageProps {
  onGoHome: () => void;
  onRequireAuth: (mode: 'signin' | 'signup', returnTo: string) => void;
}

export const InviteAcceptPage: React.FC<InviteAcceptPageProps> = ({ onGoHome, onRequireAuth }) => {
  const { isSignedIn } = useAuth();
  const { user } = useUser();
  const { signOut } = useClerk();

  const token = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('token') || '' : '';
  const returnTo = `/invite/accept?token=${encodeURIComponent(token)}`;

  const [preview, setPreview] = useState<InvitePreview | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [mismatchInfo, setMismatchInfo] = useState<{ signedInAs: string; invitedEmail: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [joinedOrg, setJoinedOrg] = useState<string | null>(null);

  useEffect(() => {
    if (!token) {
      setErrorMsg('Missing invitation token.');
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    (async () => {
      try {
        const res = await authFetch(`/api/invitations/preview?token=${encodeURIComponent(token)}`, {
          signal: controller.signal
        });
        if (!res.ok) {
          throw await normalizeResponseError(res, '/api/invitations/preview');
        }
        const data = (await res.json()) as InvitePreview;
        if (!controller.signal.aborted) setPreview(data);
      } catch (err: unknown) {
        if (!controller.signal.aborted) {
          setErrorMsg(err instanceof Error ? err.message : 'Unable to load invitation.');
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => {
      controller.abort();
    };
  }, [token]);

  const handleAccept = async () => {
    setErrorMsg(null);
    setMismatchInfo(null);
    setBusy(true);
    try {
      const res = await authFetch('/api/invitations/accept', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token })
      });
      if (!res.ok) {
        const err = await normalizeResponseError(res, '/api/invitations/accept');
        if (err.status === 409 && err.code === 'EMAIL_MISMATCH') {
          setMismatchInfo({
            signedInAs: String(err.meta?.signedInAs || ''),
            invitedEmail: String(err.meta?.invitedEmail || '')
          });
          return;
        }
        throw err;
      }
      const data = (await res.json()) as { workspace?: { name?: string } };
      setJoinedOrg(data.workspace?.name || preview?.organizationName || 'Organization');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to accept invitation.');
    } finally {
      setBusy(false);
    }
  };

  const handleDecline = async () => {
    setBusy(true);
    try {
      await authFetch('/api/invitations/decline', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token })
      });
      onGoHome();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to decline invitation.');
    } finally {
      setBusy(false);
    }
  };

  const handleSwitchAccount = async () => {
    await signOut();
    onRequireAuth('signin', returnTo);
  };

  return (
    <div className="min-h-screen bg-[#EDF1F5] flex flex-col items-center justify-center p-6">
      <div className="mb-8">
        <BrandLogo size="lg" />
      </div>
      <m.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
        className="w-full max-w-md bg-white rounded-lg border border-[#DCE3EC] shadow-card p-8 space-y-6"
      >
        <AnimatePresence mode="wait" initial={false}>
          {loading ? (
            <m.div
              key="invite-loading"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.15 }}
            >
              <InviteSkeleton />
            </m.div>
          ) : joinedOrg ? (
            <m.div
              key="invite-joined"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2 }}
              className="text-center space-y-4"
            >
              <CheckCircle2 className="w-12 h-12 text-[#047857] mx-auto" />
              <h1 className="text-xl font-bold text-[#0A1128]">Welcome to {joinedOrg}</h1>
              <p className="text-sm text-[#475569]">Your membership is active. Open your workspace to collaborate.</p>
              <Button variant="primary" className="w-full" rightIcon={<ArrowRight className="w-4 h-4" />} onClick={onGoHome}>
                Go to Workspace
              </Button>
            </m.div>
          ) : errorMsg || !preview ? (
            <m.div
              key="invite-error"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2 }}
              className="text-center space-y-4"
            >
              <AlertTriangle className="w-10 h-10 text-[#B45309] mx-auto" />
              <h1 className="text-lg font-bold text-[#0A1128]">Invitation Unavailable</h1>
              <p className="text-sm text-[#475569]">{errorMsg || 'This invitation link is invalid.'}</p>
              <Button variant="secondary" className="w-full" onClick={onGoHome}>
                Return Home
              </Button>
            </m.div>
          ) : preview.status !== 'pending' ? (
            <m.div
              key="invite-status"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2 }}
              className="text-center space-y-4"
            >
              <AlertTriangle className="w-10 h-10 text-[#B45309] mx-auto" />
              <h1 className="text-lg font-bold text-[#0A1128]">Invitation {preview.status}</h1>
              <p className="text-sm text-[#475569]">
                This invitation to <strong>{preview.organizationName}</strong> is {preview.status}. Ask your organization admin to resend it.
              </p>
              <Button variant="secondary" className="w-full" onClick={onGoHome}>
                Return Home
              </Button>
            </m.div>
          ) : (
            <m.div
              key="invite-preview"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2 }}
              className="space-y-5"
            >
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-lg bg-[#E0E8FF] flex items-center justify-center text-[#0145F2]">
                  <Building2 className="w-5 h-5" />
                </div>
                <div>
                  <h1 className="text-lg font-bold text-[#0A1128]">Join {preview.organizationName}</h1>
                  <p className="text-xs text-[#475569]">
                    Invited as <span className="font-semibold uppercase">{preview.role}</span> ({preview.maskedEmail})
                  </p>
                </div>
              </div>

              {mismatchInfo && (
                <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-2">
                  <p>
                    Signed in as <strong>{mismatchInfo.signedInAs}</strong>, but this invite is for{' '}
                    <strong>{mismatchInfo.invitedEmail}</strong>.
                  </p>
                  <Button variant="secondary" size="sm" leftIcon={<LogOut className="w-3.5 h-3.5" />} onClick={handleSwitchAccount}>
                    Switch Account
                  </Button>
                </div>
              )}

              {!isSignedIn ? (
                <div className="space-y-2.5">
                  <p className="text-xs text-[#475569]">Sign in or create an account with {preview.maskedEmail} to accept.</p>
                  <Button variant="primary" className="w-full" onClick={() => onRequireAuth('signin', returnTo)}>
                    Sign In to Accept
                  </Button>
                  <Button variant="secondary" className="w-full" onClick={() => onRequireAuth('signup', returnTo)}>
                    Create Account
                  </Button>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <p className="text-xs text-[#475569]">
                    Signed in as <strong>{user?.primaryEmailAddress?.emailAddress}</strong>
                  </p>
                  <Button variant="primary" className="w-full" isLoading={busy} loadingText="Joining workspace..." onClick={handleAccept}>
                    Accept Invitation
                  </Button>
                  <Button variant="secondary" className="w-full" disabled={busy} onClick={handleDecline}>
                    Decline
                  </Button>
                </div>
              )}
            </m.div>
          )}
        </AnimatePresence>
      </m.div>
    </div>
  );
};
