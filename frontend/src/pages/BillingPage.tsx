import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  RefreshCw,
  ShieldCheck,
  X
} from 'lucide-react';
import { api } from '../services/api';
import { useAccessControl } from '../hooks/useAccessControl';
import { useRazorpayCheckout } from '../hooks/useRazorpayCheckout';
import type { BillingInterval, BillingOverviewResponse } from '../types/auth.types';
import type { PlanTier } from '../types';
import { Button } from '../components/ui/Button';

export interface BillingPageProps {
  onBackToDashboard: () => void;
  onBillingSuccess: () => void;
  onOpenPricing?: () => void;
}

function formatDate(iso?: string | null): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    });
  } catch {
    return iso;
  }
}

function formatCurrency(amountPaise: number, currency: string): string {
  const major = amountPaise / 100;
  if (currency.toUpperCase() === 'INR') {
    return `₹${major.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  return `${currency.toUpperCase()} ${major.toFixed(2)}`;
}

export const BillingPage: React.FC<BillingPageProps> = ({
  onBackToDashboard,
  onBillingSuccess,
  onOpenPricing
}) => {
  const { refreshAccess, role } = useAccessControl();
  const { startCheckout, isProcessing: checkoutProcessing } = useRazorpayCheckout();
  const [overview, setOverview] = useState<BillingOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [switchModalOpen, setSwitchModalOpen] = useState(false);
  const [targetPlan, setTargetPlan] = useState<Exclude<PlanTier, 'free'>>('standard');
  const [targetInterval, setTargetInterval] = useState<BillingInterval>('year');
  const [switching, setSwitching] = useState(false);

  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getBillingOverview();
      setOverview(data);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load billing overview.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const handleOpenSwitchModal = (defaultPlan: Exclude<PlanTier, 'free'>) => {
    setTargetPlan(defaultPlan);
    setTargetInterval(overview?.billingCycle === 'monthly' ? 'month' : 'year');
    setNotice(null);
    setError(null);
    setSwitchModalOpen(true);
  };

  const handleSwitchPlan = async () => {
    setSwitching(true);
    setError(null);
    try {
      const res = await api.changeBillingPlan(targetPlan, targetInterval);
      if (res.mode === 'checkout_required') {
        setSwitchModalOpen(false);
        await startCheckout({
          plan: targetPlan,
          interval: targetInterval,
          onSuccess: () => {
            void loadOverview();
            onBillingSuccess();
          },
          onError: (msg) => setError(msg)
        });
      } else {
        await refreshAccess();
        await loadOverview();
        setSwitchModalOpen(false);
        setNotice(`Subscription updated to ${targetPlan.toUpperCase()} (${targetInterval === 'year' ? 'Annual' : 'Monthly'}).`);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to change plan.');
    } finally {
      setSwitching(false);
    }
  };

  const handleCancelSubscription = async () => {
    setCancelling(true);
    setError(null);
    try {
      await api.cancelBillingSubscription(true);
      await refreshAccess();
      await loadOverview();
      setCancelModalOpen(false);
      setNotice('Cancellation scheduled at the end of your current billing period.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to cancel subscription.');
    } finally {
      setCancelling(false);
    }
  };

  const ebookPct =
    overview && overview.quotas.maxLifetimeEbooks
      ? Math.min(100, Math.round((overview.quotas.ebooksGeneratedCount / overview.quotas.maxLifetimeEbooks) * 100))
      : 100;
  const sharePct =
    overview && overview.quotas.dailyShareLimit
      ? Math.min(100, Math.round((overview.quotas.dailySharesUsed / overview.quotas.dailyShareLimit) * 100))
      : 0;
  const storagePct =
    overview && overview.quotas.storageLimitBytes > 0
      ? Math.min(100, Math.round((overview.quotas.storageUsedBytes / overview.quotas.storageLimitBytes) * 100))
      : 0;

  return (
    <div className="min-h-screen bg-[#EDF1F5] py-8 px-4 sm:px-6 lg:px-10">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="bg-[#FFFFFF] border border-slate-200/80 rounded-lg p-5 shadow-[0_8px_30px_rgb(15,23,42,0.04)] flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBackToDashboard}
              className="min-h-10 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#EDF1F5] hover:bg-[#EEF3FF] border border-slate-200/80 text-xs font-bold text-[#0F172A] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2]"
            >
              <ArrowLeft className="w-4 h-4 text-[#0145F2]" />
              Dashboard
            </button>
            <div>
              <h1 className="font-display text-xl sm:text-2xl font-extrabold text-[#0F172A]">
                Billing &amp; Subscription
              </h1>
              <p className="text-xs text-[#475569]">
                Manage your Flipverse plan, Razorpay mandate, live quotas, and invoices.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onOpenPricing && (
              <Button variant="outline" size="sm" onClick={onOpenPricing}>
                Compare Plans
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={() => void loadOverview()}
              disabled={loading}
            >
              <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
          </div>
        </div>

        {error && (
          <div className="bg-[#FFFFFF] border border-red-200 rounded-lg p-6 shadow-[0_8px_30px_rgb(15,23,42,0.04)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-lg bg-red-50 text-red-600 flex items-center justify-center shrink-0">
                <AlertCircle className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h2 className="text-sm font-extrabold text-[#0F172A]">Unable to Load Billing Overview</h2>
                <p className="text-xs text-[#475569]">{error}</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {onOpenPricing && (
                <Button variant="outline" size="sm" onClick={onOpenPricing}>
                  View Plans
                </Button>
              )}
              <Button variant="primary" size="sm" onClick={() => void loadOverview()}>
                <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
                Retry
              </Button>
            </div>
          </div>
        )}

        {notice && (
          <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-3 rounded-lg text-xs font-semibold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        {loading && !overview ? (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 h-64 rounded-lg bg-[#FFFFFF] border border-slate-200/80 animate-pulse" />
            <div className="h-64 rounded-lg bg-[#FFFFFF] border border-slate-200/80 animate-pulse" />
          </div>
        ) : overview ? (
          <>
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="lg:col-span-2 bg-[#FFFFFF] rounded-lg border border-slate-200/80 p-6 shadow-[0_8px_30px_rgb(15,23,42,0.04)] space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
                      Current Subscription
                    </span>
                    <div className="flex flex-wrap items-center gap-2.5 mt-1.5">
                      <h2 className="font-display text-2xl font-extrabold text-[#0F172A] capitalize">
                        {overview.plan} Plan
                      </h2>
                      <span className="px-2.5 py-0.5 rounded-lg text-[11px] font-bold uppercase bg-[#EEF3FF] border border-[#D6E2FF] text-[#0145F2]">
                        Role: {overview.role || role || 'viewer'}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-lg text-[11px] font-bold uppercase bg-[#EDF1F5] border border-slate-200/80 text-[#0F172A]">
                        Status: {overview.billingStatus}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() =>
                        handleOpenSwitchModal(overview.plan === 'enterprise' ? 'standard' : 'enterprise')
                      }
                      disabled={checkoutProcessing}
                    >
                      <ArrowUpRight className="w-3.5 h-3.5 mr-1" />
                      {overview.plan === 'free' ? 'Upgrade Plan' : 'Switch Plan'}
                    </Button>

                    {overview.activeSubscription && !overview.cancelAtCycleEnd && overview.plan !== 'free' && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setCancelModalOpen(true)}
                      >
                        Cancel at Period End
                      </Button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 border-t border-slate-200/80">
                  <div className="rounded-lg bg-[#EDF1F5]/70 border border-slate-200/80 p-3.5">
                    <span className="text-[11px] text-[#64748B] font-semibold block">Billing Cycle</span>
                    <span className="text-sm font-bold text-[#0F172A] capitalize mt-0.5 block">
                      {overview.plan === 'free' ? 'Free Forever' : overview.billingCycle}
                    </span>
                  </div>
                  <div className="rounded-lg bg-[#EDF1F5]/70 border border-slate-200/80 p-3.5">
                    <span className="text-[11px] text-[#64748B] font-semibold block">Current Period Ends</span>
                    <span className="text-sm font-bold text-[#0F172A] flex items-center gap-1.5 mt-0.5 tabular-nums">
                      <Calendar className="w-3.5 h-3.5 text-[#0145F2] shrink-0" />
                      {formatDate(overview.currentEnd)}
                    </span>
                  </div>
                  <div className="rounded-lg bg-[#EDF1F5]/70 border border-slate-200/80 p-3.5">
                    <span className="text-[11px] text-[#64748B] font-semibold block">Renewal</span>
                    <span className="text-sm font-bold text-[#0F172A] mt-0.5 block">
                      {overview.cancelAtCycleEnd
                        ? 'Cancels at cycle end'
                        : overview.plan === 'free'
                          ? 'No active charge'
                          : 'Auto-renews'}
                    </span>
                  </div>
                </div>

                {overview.shortUrl && (
                  <div className="pt-3 border-t border-slate-200/80 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-xs text-[#475569]">
                      <ShieldCheck className="w-4 h-4 text-[#0145F2] shrink-0" />
                      <span>Manage UPI AutoPay mandate or card details via Razorpay hosted page.</span>
                    </div>
                    <a
                      href={overview.shortUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#EEF3FF] border border-[#D6E2FF] text-[#0145F2] hover:bg-[#0145F2] hover:text-[#FFFFFF] text-xs font-bold transition"
                    >
                      <CreditCard className="w-3.5 h-3.5" />
                      Update Payment Method
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                )}
              </div>

              <div className="bg-[#FFFFFF] rounded-lg border border-slate-200/80 p-6 shadow-[0_8px_30px_rgb(15,23,42,0.04)] space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-extrabold text-[#0F172A]">Live Quota Usage</h3>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#0145F2] bg-[#EEF3FF] px-2 py-0.5 rounded-lg">
                    Synced
                  </span>
                </div>

                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs tabular-nums">
                    <span className="text-[#475569] font-medium">Ebooks Generated</span>
                    <span className="font-bold text-[#0F172A]">
                      {overview.quotas.maxLifetimeEbooks === null
                        ? `${overview.quotas.ebooksGeneratedCount} / Unlimited`
                        : `${overview.quotas.ebooksGeneratedCount} / ${overview.quotas.maxLifetimeEbooks} Lifetime`}
                    </span>
                  </div>
                  <div className="h-2 rounded-lg bg-[#EDF1F5] overflow-hidden">
                    <div className="h-full bg-[#0145F2] rounded-lg transition-all duration-300" style={{ width: `${ebookPct}%` }} />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs tabular-nums">
                    <span className="text-[#475569] font-medium">Shares Today (UTC)</span>
                    <span className="font-bold text-[#0F172A]">
                      {overview.plan === 'free'
                        ? 'Disabled (Free Plan)'
                        : overview.quotas.dailyShareLimit === null
                          ? `${overview.quotas.dailySharesUsed} / Unlimited`
                          : `${overview.quotas.dailySharesUsed} / ${overview.quotas.dailyShareLimit}`}
                    </span>
                  </div>
                  <div className="h-2 rounded-lg bg-[#EDF1F5] overflow-hidden">
                    <div className="h-full bg-[#0145F2] rounded-lg transition-all duration-300" style={{ width: `${sharePct}%` }} />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs tabular-nums">
                    <span className="text-[#475569] font-medium">Cloud Storage</span>
                    <span className="font-bold text-[#0F172A]">
                      {(overview.quotas.storageUsedBytes / (1024 * 1024)).toFixed(1)} MB /{' '}
                      {Math.round(overview.quotas.storageLimitBytes / (1024 * 1024 * 1024))} GB
                    </span>
                  </div>
                  <div className="h-2 rounded-lg bg-[#EDF1F5] overflow-hidden">
                    <div className="h-full bg-[#0145F2] rounded-lg transition-all duration-300" style={{ width: `${storagePct}%` }} />
                  </div>
                </div>
              </div>
            </div>

            <div className="bg-[#FFFFFF] rounded-lg border border-slate-200/80 p-6 shadow-[0_8px_30px_rgb(15,23,42,0.04)] space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-extrabold text-[#0F172A]">Payment &amp; Invoice History</h3>
                <span className="text-xs font-semibold text-[#64748B] tabular-nums">
                  {overview.payments.length} record{overview.payments.length === 1 ? '' : 's'}
                </span>
              </div>
              {overview.payments.length === 0 ? (
                <div className="rounded-lg bg-[#EDF1F5]/70 border border-dashed border-slate-200/90 py-8 px-4 text-center text-xs text-[#475569]">
                  No subscription charges recorded yet.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200/80 text-[#64748B]">
                        <th className="py-2.5 pr-4 font-bold uppercase tracking-wider text-[11px]">Date</th>
                        <th className="py-2.5 pr-4 font-bold uppercase tracking-wider text-[11px]">Payment ID</th>
                        <th className="py-2.5 pr-4 font-bold uppercase tracking-wider text-[11px]">Method</th>
                        <th className="py-2.5 pr-4 font-bold uppercase tracking-wider text-[11px]">Amount</th>
                        <th className="py-2.5 pr-4 font-bold uppercase tracking-wider text-[11px]">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {overview.payments.map((p) => (
                        <tr key={p.id} className="border-b border-slate-200/60 text-[#0F172A]">
                          <td className="py-3 pr-4 tabular-nums">{formatDate(p.paidAt || p.createdAt)}</td>
                          <td className="py-3 pr-4 font-mono text-[11px]">{p.razorpayPaymentId}</td>
                          <td className="py-3 pr-4 uppercase">{p.method || '—'}</td>
                          <td className="py-3 pr-4 font-bold tabular-nums">
                            {formatCurrency(p.amountPaise, p.currency)}
                          </td>
                          <td className="py-3 pr-4">
                            <span
                              className={`px-2 py-0.5 rounded-lg text-[10px] font-bold uppercase ${
                                p.status === 'captured' || p.status === 'paid'
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-red-50 text-red-700'
                              }`}
                            >
                              {p.status}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        ) : null}
      </div>

      {switchModalOpen && (
        <div className="fixed inset-0 z-50 bg-[#0A1128]/30 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#FFFFFF] rounded-lg border border-[#DCE3EC] max-w-md w-full p-6 shadow-card space-y-5">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-[#0A1128]">Switch Subscription Plan</h3>
              <button
                type="button"
                onClick={() => setSwitchModalOpen(false)}
                aria-label="Close switch modal"
                className="text-[#5A657D] hover:text-[#0A1128]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                {(['standard', 'enterprise'] as const).map((tier) => (
                  <button
                    key={tier}
                    type="button"
                    onClick={() => setTargetPlan(tier)}
                    className={`p-3 rounded-lg border text-left transition ${
                      targetPlan === tier
                        ? 'border-[#0145F2] bg-[#E0E8FF] text-[#0145F2]'
                        : 'border-[#DCE3EC] text-[#0A1128]'
                    }`}
                  >
                    <div className="text-sm font-bold capitalize">{tier}</div>
                    <div className="text-[11px] opacity-80">
                      {tier === 'standard' ? 'Editor + 200 shares/day' : 'Admin + Orgs + Unlimited'}
                    </div>
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-2">
                {(['month', 'year'] as const).map((intv) => (
                  <button
                    key={intv}
                    type="button"
                    onClick={() => setTargetInterval(intv)}
                    className={`py-2 px-3 rounded-lg border text-xs font-semibold transition ${
                      targetInterval === intv
                        ? 'border-[#0145F2] bg-[#0145F2] text-[#FFFFFF]'
                        : 'border-[#DCE3EC] text-[#5A657D]'
                    }`}
                  >
                    {intv === 'month' ? 'Monthly Billing' : 'Annual (Save 20%)'}
                  </button>
                ))}
              </div>

              {overview?.plan === 'enterprise' && targetPlan === 'standard' && (
                <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-3">
                  Downgrading to Standard switches your role to Editor and freezes owned Enterprise organizations into read-only mode.
                </p>
              )}
            </div>

            <div className="flex justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setSwitchModalOpen(false)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                isLoading={switching || checkoutProcessing}
                onClick={() => void handleSwitchPlan()}
              >
                Confirm Plan Change
              </Button>
            </div>
          </div>
        </div>
      )}

      {cancelModalOpen && (
        <div className="fixed inset-0 z-50 bg-[#0A1128]/30 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#FFFFFF] rounded-lg border border-[#DCE3EC] max-w-md w-full p-6 shadow-card space-y-4">
            <h3 className="text-lg font-bold text-[#0A1128]">Cancel at End of Billing Cycle?</h3>
            <p className="text-xs text-[#5A657D] leading-relaxed">
              Your workspace keeps full {overview?.plan} access until{' '}
              <strong>{formatDate(overview?.currentEnd)}</strong>. After cancellation completes, your account transitions to Free (Viewer), editing and sharing return 403, and owned organizations become read-only.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" size="sm" onClick={() => setCancelModalOpen(false)}>
                Keep Subscription
              </Button>
              <Button
                variant="primary"
                size="sm"
                isLoading={cancelling}
                onClick={() => void handleCancelSubscription()}
              >
                Schedule Cancellation
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
