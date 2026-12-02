import React, { useState } from 'react';
import { useClerk, useUser } from '@clerk/react';
import {
  ShieldCheck,
  LogOut,
  Trash2,
  AlertTriangle,
  HardDrive,
  KeyRound,
  Settings,
  Copy,
  Check,
  Fingerprint,
  BookOpen,
  Share2,
  ArrowLeft,
  RefreshCw,
  Download,
  Lock,
  Building2,
  CreditCard,
  CheckCircle2,
  Sparkles
} from 'lucide-react';
import { Button } from '../../../components/ui/Button';
import { api } from '../../../services/api';
import { authFetch, ensureOkOrThrow } from '../../../services/rbacApi';
import type { PrivacyExportJob } from '../../../types/api';
import { formatBytes } from '../../../utils/formatters';
import type { Permission } from '../../../types/auth.types';
import { useRbacContext } from '../hooks/useRbacContext';

export interface AccountPrivacyPanelProps {
  onBack?: () => void;
  onOpenBilling?: () => void;
  onOpenPricing?: () => void;
}

const CAPABILITY_LABELS: Array<{ key: Permission; label: string; description: string }> = [
  { key: 'ebook:generate', label: 'Generate Ebooks', description: 'Convert PDFs into interactive 3D flipbooks' },
  { key: 'ebook:view', label: 'View Publications', description: 'Read workspace and shared publications' },
  { key: 'ebook:edit', label: 'Edit & Customize', description: 'Add hotspots, themes, and media overlays' },
  { key: 'ebook:delete', label: 'Delete Ebooks', description: 'Remove flipbooks from personal or org storage' },
  { key: 'ebook:share', label: 'External Share & QR', description: 'Issue public `/s/:token` links and QR codes' },
  { key: 'org:create', label: 'Create Organizations', description: 'Spin up multi-member Enterprise workspaces' },
  { key: 'org:manage_members', label: 'Manage Team Roles', description: 'Invite members and enforce workspace roles' }
];

export const AccountPrivacyPanel: React.FC<AccountPrivacyPanelProps> = ({
  onBack,
  onOpenBilling,
  onOpenPricing
}) => {
  const { user } = useUser();
  const { signOut, openUserProfile } = useClerk();
  const {
    profile,
    userRole,
    plan,
    quotas,
    activeOrg,
    organizations,
    isSuspended,
    hasPermission,
    refreshRole
  } = useRbacContext();

  const [confirmDeleteText, setConfirmDeleteText] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<'signout' | 'delete' | 'refresh' | 'export' | null>(null);
  const [copiedId, setCopiedId] = useState(false);
  const [exportJob, setExportJob] = useState<PrivacyExportJob | null>(null);

  const resolvedUserId = user?.id || profile?.id || '';
  const effectiveRole = activeOrg?.role || userRole || profile?.role || 'viewer';
  const displayName = profile?.fullName || user?.fullName || 'Flipverse Member';
  const primaryEmail = profile?.email || user?.primaryEmailAddress?.emailAddress || '';
  const confirmReady = confirmDeleteText.trim().toUpperCase() === 'DELETE MY ACCOUNT';

  const handleCopyUserId = async () => {
    if (!resolvedUserId) return;
    try {
      await navigator.clipboard.writeText(resolvedUserId);
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 2000);
    } catch {
      setErrorMessage('Failed to copy User ID to clipboard.');
    }
  };

  const handleRefreshAccess = async () => {
    setErrorMessage(null);
    setNoticeMessage(null);
    setBusyAction('refresh');
    try {
      await refreshRole();
      setNoticeMessage('Synchronized live plan, quotas, and RBAC entitlements from server.');
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to refresh access state.');
    } finally {
      setBusyAction(null);
    }
  };

  const triggerBlobDownload = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
  };

  const handleDownloadCompletedExport = async (job: PrivacyExportJob) => {
    const filename = `flipverse-export-${job.id.slice(0, 8)}.json`;
    if (job.downloadUrl && job.downloadUrl.startsWith('http')) {
      const a = document.createElement('a');
      a.href = job.downloadUrl;
      a.download = filename;
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      return;
    }
    const blob = await api.downloadPrivacyExportBlob(job.id);
    triggerBlobDownload(blob, filename);
  };

  const handleExportAccountSnapshot = async () => {
    setErrorMessage(null);
    setNoticeMessage(null);
    setBusyAction('export');
    try {
      let job = await api.requestPrivacyExport();
      setExportJob(job);

      for (let attempt = 0; attempt < 15; attempt++) {
        if (job.status === 'completed' || job.status === 'failed') break;
        await new Promise((r) => setTimeout(r, 400));
        job = await api.getPrivacyExport(job.id);
        setExportJob(job);
      }

      if (job.status === 'failed') {
        throw new Error(job.errorMessage || 'Privacy export job failed.');
      }

      if (job.status === 'completed') {
        await handleDownloadCompletedExport(job);
        setNoticeMessage('Privacy export archive generated and downloaded.');
      } else {
        setNoticeMessage('Export queued in background. Click download once complete.');
      }
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to generate privacy archive.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSignOut = async () => {
    setErrorMessage(null);
    setBusyAction('signout');
    try {
      await signOut({ redirectUrl: '/' });
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to sign out.');
      setBusyAction(null);
    }
  };

  const handleDeleteAccount = async () => {
    if (!confirmReady) {
      setErrorMessage('Type DELETE MY ACCOUNT exactly to confirm permanent erasure.');
      return;
    }

    setErrorMessage(null);
    setBusyAction('delete');

    try {
      const res = await authFetch('/api/auth/account', {
        method: 'DELETE'
      });
      await ensureOkOrThrow(res, '/api/auth/account');

      if (user) {
        await user.delete();
      }
      await signOut({ redirectUrl: '/' });
      onBack?.();
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to delete account and storage objects.');
      setBusyAction(null);
    }
  };

  return (
    <div className="min-h-screen bg-[#EDF1F5] py-8 lg:py-10 px-4 sm:px-6 lg:px-10 xl:px-12">
      <div className="max-w-[1440px] mx-auto space-y-6">
        <div className="bg-[#FFFFFF] border border-slate-200/80 rounded-lg p-5 sm:p-6 shadow-[0_8px_30px_rgb(15,23,42,0.04)] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-3.5 min-w-0">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="min-h-10 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#EDF1F5] hover:bg-[#EEF3FF] border border-slate-200/80 text-xs font-bold text-[#0F172A] transition shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2]"
              >
                <ArrowLeft className="w-4 h-4 text-[#0145F2]" />
                <span>Dashboard</span>
              </button>
            )}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="font-display text-xl sm:text-2xl font-extrabold text-[#0F172A] flex items-center gap-2">
                  <ShieldCheck className="w-6 h-6 text-[#0145F2] shrink-0" />
                  <span>Account &amp; Privacy Controls</span>
                </h1>
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-lg bg-[#EEF3FF] border border-[#D6E2FF] text-[10px] font-extrabold uppercase tracking-wider text-[#0145F2]">
                  {plan} · {effectiveRole}
                </span>
              </div>
              <p className="text-xs sm:text-sm text-[#475569] mt-1">
                Manage Clerk authentication sessions, server-enforced quotas, RBAC capabilities, and GDPR data erasure.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              variant="outline"
              size="sm"
              isLoading={busyAction === 'refresh'}
              onClick={() => void handleRefreshAccess()}
              leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
            >
              Sync Access
            </Button>
            {onOpenBilling && (
              <Button
                variant="outline"
                size="sm"
                onClick={onOpenBilling}
                leftIcon={<CreditCard className="w-3.5 h-3.5" />}
              >
                Billing
              </Button>
            )}
            {onOpenPricing && (
              <Button
                variant="primary"
                size="sm"
                onClick={onOpenPricing}
                leftIcon={<Sparkles className="w-3.5 h-3.5" />}
              >
                {plan === 'free' ? 'Upgrade Plan' : 'Compare Plans'}
              </Button>
            )}
          </div>
        </div>

        {errorMessage && (
          <div className="p-4 rounded-lg bg-red-50 border border-red-200 text-xs sm:text-sm text-red-700 font-semibold flex items-center gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        {noticeMessage && (
          <div className="p-4 rounded-lg bg-emerald-50 border border-emerald-200 text-xs sm:text-sm text-emerald-800 font-semibold flex items-center gap-2.5">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{noticeMessage}</span>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-8 space-y-6">
            <section className="bg-[#FFFFFF] rounded-lg border border-slate-200/80 p-6 sm:p-8 shadow-[0_8px_30px_rgb(15,23,42,0.04)] space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200/80 pb-5">
                <div className="flex items-center gap-3.5 min-w-0">
                  {user?.imageUrl ? (
                    <img
                      src={user.imageUrl}
                      alt={displayName}
                      className="w-12 h-12 rounded-lg object-cover border border-slate-200/80 shrink-0"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded-lg bg-[#0145F2] text-[#FFFFFF] font-extrabold text-base flex items-center justify-center shrink-0 uppercase">
                      {displayName.slice(0, 1)}
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base sm:text-lg font-extrabold text-[#0F172A] truncate">
                        {displayName}
                      </h2>
                      <span
                        className={`px-2 py-0.5 rounded-lg text-[10px] font-bold uppercase ${
                          isSuspended
                            ? 'bg-red-50 text-red-700 border border-red-200'
                            : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        }`}
                      >
                        {isSuspended ? 'Suspended' : 'Active'}
                      </span>
                    </div>
                    <div className="text-xs text-[#475569] truncate mt-0.5">{primaryEmail}</div>
                  </div>
                </div>

                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => openUserProfile()}
                  leftIcon={<Settings className="w-3.5 h-3.5" />}
                >
                  Edit Profile
                </Button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 text-xs">
                <div className="p-4 rounded-lg bg-[#EDF1F5] border border-slate-200/80 space-y-1.5">
                  <span className="text-[#475569] flex items-center gap-1.5 font-semibold">
                    <KeyRound className="w-3.5 h-3.5 text-[#0145F2]" /> Account Role
                  </span>
                  <span className="text-lg font-extrabold text-[#0F172A] block uppercase">
                    {effectiveRole}
                  </span>
                  <span className="text-[11px] text-[#64748B] block">
                    {activeOrg ? 'Scoped to active org' : 'Personal entitlement'}
                  </span>
                </div>

                <div className="p-4 rounded-lg bg-[#EDF1F5] border border-slate-200/80 space-y-1.5">
                  <span className="text-[#475569] flex items-center gap-1.5 font-semibold">
                    <BookOpen className="w-3.5 h-3.5 text-[#0145F2]" /> Lifetime Ebooks
                  </span>
                  <span className="text-lg font-extrabold text-[#0F172A] block tabular-nums">
                    {quotas?.maxLifetimeEbooks !== null && quotas?.maxLifetimeEbooks !== undefined
                      ? `${quotas.ebooksUsed} / ${quotas.maxLifetimeEbooks}`
                      : `${quotas?.ebooksUsed ?? profile?.ebooksGeneratedCount ?? 0} / Unlimited`}
                  </span>
                  <span className="text-[11px] text-[#64748B] block">
                    Server-enforced generation quota
                  </span>
                </div>

                <div className="p-4 rounded-lg bg-[#EDF1F5] border border-slate-200/80 space-y-1.5">
                  <span className="text-[#475569] flex items-center gap-1.5 font-semibold">
                    <Share2 className="w-3.5 h-3.5 text-[#0145F2]" /> Daily Shares (UTC)
                  </span>
                  <span className="text-lg font-extrabold text-[#0F172A] block tabular-nums">
                    {quotas?.dailyShareLimit === 0
                      ? 'Locked (Free)'
                      : quotas?.dailyShareLimit !== null && quotas?.dailyShareLimit !== undefined
                        ? `${quotas.sharesUsedToday} / ${quotas.dailyShareLimit}`
                        : 'Unlimited'}
                  </span>
                  <span className="text-[11px] text-[#64748B] block">
                    Public &amp; QR link issuance
                  </span>
                </div>

                <div className="p-4 rounded-lg bg-[#EDF1F5] border border-slate-200/80 space-y-1.5">
                  <span className="text-[#475569] flex items-center gap-1.5 font-semibold">
                    <HardDrive className="w-3.5 h-3.5 text-[#0145F2]" /> Verified Storage
                  </span>
                  <span className="text-lg font-extrabold text-[#0F172A] block tabular-nums">
                    {formatBytes(profile?.storageUsedBytes || 0)}
                  </span>
                  <span className="text-[11px] text-[#64748B] block">
                    Private cloud asset objects
                  </span>
                </div>
              </div>

              {resolvedUserId && (
                <div className="p-4 rounded-lg bg-[#EDF1F5] border border-slate-200/80 flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <span className="text-xs text-[#475569] flex items-center gap-1.5 font-semibold">
                      <Fingerprint className="w-3.5 h-3.5 text-[#0145F2]" /> Verified Clerk User ID
                    </span>
                    <span className="font-mono text-xs font-bold text-[#0F172A] break-all block">
                      {resolvedUserId}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopyUserId()}
                    className="min-h-9 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#FFFFFF] hover:bg-[#EEF3FF] border border-slate-200/80 hover:border-[#D6E2FF] text-xs font-bold text-[#0145F2] transition shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2]"
                  >
                    {copiedId ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedId ? 'Copied' : 'Copy ID'}</span>
                  </button>
                </div>
              )}

              {organizations.length > 0 && (
                <div className="pt-2 space-y-2.5">
                  <div className="text-xs font-bold uppercase tracking-wider text-[#64748B] flex items-center gap-1.5">
                    <Building2 className="w-3.5 h-3.5 text-[#0145F2]" />
                    <span>Organization Memberships ({organizations.length})</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {organizations.map((org) => (
                      <div
                        key={org.id}
                        className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#EEF3FF] border border-[#D6E2FF] text-xs font-semibold text-[#0F172A]"
                      >
                        <span>{org.name}</span>
                        <span className="px-2 py-0.5 rounded-lg bg-[#FFFFFF] text-[10px] font-extrabold uppercase text-[#0145F2]">
                          {org.role}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>

            <section className="bg-[#FFFFFF] rounded-lg border border-slate-200/80 p-6 sm:p-8 shadow-[0_8px_30px_rgb(15,23,42,0.04)] space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-extrabold text-[#0F172A]">
                    Server-Verified Permissions Matrix
                  </h2>
                  <p className="text-xs text-[#475569] mt-0.5">
                    Effective privileges evaluated live from your current plan and workspace role.
                  </p>
                </div>
                <span className="px-2.5 py-1 rounded-lg bg-[#EDF1F5] border border-slate-200/80 text-[11px] font-bold text-[#475569] tabular-nums">
                  {CAPABILITY_LABELS.filter((c) => hasPermission(c.key)).length} / {CAPABILITY_LABELS.length} enabled
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {CAPABILITY_LABELS.map((item) => {
                  const granted = hasPermission(item.key);
                  return (
                    <div
                      key={item.key}
                      className={`p-3.5 rounded-lg border flex items-start justify-between gap-3 ${
                        granted
                          ? 'bg-[#EEF3FF]/60 border-[#D6E2FF]'
                          : 'bg-[#EDF1F5]/70 border-slate-200/80'
                      }`}
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="text-xs font-extrabold text-[#0F172A]">{item.label}</div>
                        <div className="text-[11px] text-[#475569]">{item.description}</div>
                      </div>
                      <span
                        className={`shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-extrabold uppercase ${
                          granted
                            ? 'bg-[#0145F2] text-[#FFFFFF]'
                            : 'bg-[#FFFFFF] border border-slate-200/80 text-[#64748B]'
                        }`}
                      >
                        {granted ? <Check className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
                        <span>{granted ? 'Granted' : 'Locked'}</span>
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>

          <div className="lg:col-span-4 space-y-6">
            <section className="bg-[#FFFFFF] rounded-lg border border-slate-200/80 p-6 shadow-[0_8px_30px_rgb(15,23,42,0.04)] space-y-4">
              <div className="space-y-1">
                <h2 className="text-base font-extrabold text-[#0F172A]">Active Devices &amp; Sessions</h2>
                <p className="text-xs text-[#475569] leading-relaxed">
                  Review signed-in browsers, OAuth connections, multi-factor settings, or end your session immediately.
                </p>
              </div>
              <div className="space-y-2.5 pt-1">
                <Button
                  variant="outline"
                  size="md"
                  className="w-full min-h-11 justify-center"
                  onClick={() => openUserProfile()}
                  leftIcon={<Settings className="w-4 h-4" />}
                >
                  Manage Devices &amp; MFA
                </Button>
                <Button
                  variant="secondary"
                  size="md"
                  className="w-full min-h-11 justify-center"
                  isLoading={busyAction === 'signout'}
                  onClick={handleSignOut}
                  leftIcon={<LogOut className="w-4 h-4" />}
                >
                  Sign Out Current Session
                </Button>
              </div>
            </section>

            <section className="bg-[#FFFFFF] rounded-lg border border-slate-200/80 p-6 shadow-[0_8px_30px_rgb(15,23,42,0.04)] space-y-4">
              <div className="space-y-1">
                <h2 className="text-base font-extrabold text-[#0F172A]">Data Portability (GDPR)</h2>
                <p className="text-xs text-[#475569] leading-relaxed">
                  Download a portable JSON archive containing your verified profile, RBAC permissions, quotas, and organization memberships.
                </p>
              </div>
              <Button
                variant="outline"
                size="md"
                className="w-full min-h-11 justify-center"
                isLoading={busyAction === 'export'}
                onClick={() => void handleExportAccountSnapshot()}
                leftIcon={<Download className="w-4 h-4" />}
              >
                Export Account Archive (JSON)
              </Button>
              {exportJob && (
                <div className="p-3 rounded-lg bg-[#EDF1F5] border border-[#DCE3EC] text-[11px] space-y-1">
                  <div className="flex items-center justify-between font-semibold text-[#0F172A]">
                    <span>Latest Export: {exportJob.status.toUpperCase()}</span>
                    {exportJob.fileBytes > 0 && <span>{formatBytes(exportJob.fileBytes)}</span>}
                  </div>
                  {exportJob.checksumSha256 && (
                    <div className="font-mono text-[10px] text-[#475569] truncate">
                      SHA-256: {exportJob.checksumSha256}
                    </div>
                  )}
                  {exportJob.status === 'completed' && (
                    <button
                      type="button"
                      onClick={() => void handleDownloadCompletedExport(exportJob)}
                      className="text-[#0145F2] font-semibold hover:underline pt-0.5"
                    >
                      Download Archive Again
                    </button>
                  )}
                </div>
              )}
            </section>

            <section className="bg-[#FFFFFF] rounded-lg border border-red-200 shadow-[0_8px_30px_rgb(15,23,42,0.04)] overflow-hidden">
              <div className="bg-red-50 px-6 py-4 border-b border-red-200 flex items-center gap-2">
                <Trash2 className="w-4 h-4 text-red-700 shrink-0" />
                <h2 className="text-sm font-extrabold text-red-900">Permanent Account Erasure</h2>
              </div>
              <div className="p-6 space-y-4">
                <p className="text-xs text-[#475569] leading-relaxed">
                  Permanently deletes your Clerk identity, Neon profile, flipbooks, hotspots, analytics events, and private Cloudflare R2 assets. This action cannot be undone.
                </p>

                <div className="space-y-2">
                  <label htmlFor="confirm-delete-account" className="text-[11px] font-bold text-[#0F172A] block">
                    Type <span className="font-mono text-red-700">DELETE MY ACCOUNT</span> to confirm
                  </label>
                  <input
                    id="confirm-delete-account"
                    type="text"
                    value={confirmDeleteText}
                    onChange={(e) => setConfirmDeleteText(e.target.value)}
                    placeholder="DELETE MY ACCOUNT"
                    className="w-full min-h-11 px-3.5 py-2.5 rounded-lg border border-red-300 bg-[#FFFFFF] text-xs font-mono text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-red-600"
                  />
                </div>

                <Button
                  variant="secondary"
                  size="md"
                  isLoading={busyAction === 'delete'}
                  disabled={!confirmReady}
                  onClick={handleDeleteAccount}
                  className="w-full min-h-11 justify-center bg-red-700 hover:bg-red-800 disabled:bg-red-300 text-[#FFFFFF] border-0"
                >
                  Delete Account Forever
                </Button>
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
};
