import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Building2,
  Calendar,
  Clock,
  Eye,
  EyeOff,
  Globe,
  Infinity as InfinityIcon,
  KeyRound,
  Lock,
  Mail,
  Plus,
  QrCode,
  Sparkles,
  X
} from 'lucide-react';
import { AnimatedCheckIcon, AnimatedLinkIcon } from '../../icons/animated';
import { useAnimatedIcon } from '../../icons/motion-icon-kit';
import { notify } from '../../feedback/notify';
import { StatusBanner } from '../../feedback/StatusBanner';
import { FlipverseSelect } from '../../ui/FlipverseSelect';
import { Toggle } from '../../ui/Toggle';
import type {
  CreateShareInput,
  ShareAccessMode,
  ShareLinkDTO,
  ShareTarget,
  UpdateShareInput
} from '../types';
import { ShareLinkRow } from '../components/ShareLinkRow';

interface LinksAccessTabProps {
  target: ShareTarget;
  links: ShareLinkDTO[];
  selectedLink: ShareLinkDTO | null;
  loading: boolean;
  isEnterprise: boolean;
  isFreePlan: boolean;
  atQuotaLimit: boolean;
  resetsAtUtc?: string;
  publishingDraft: boolean;
  onPublishAndCreate?: () => Promise<void>;
  onPublishOnly?: () => Promise<void>;
  onSelectLink: (link: ShareLinkDTO) => void;
  onOpenQr: (link: ShareLinkDTO) => void;
  onCreateLink: (input: CreateShareInput) => Promise<void>;
  onUpdateLink: (linkId: string, patch: UpdateShareInput) => Promise<unknown>;
  onRotateLink: (link: ShareLinkDTO) => Promise<void>;
  onRevokeLink: (link: ShareLinkDTO) => Promise<void>;
  onCopyUrl: (url: string, label?: string) => void;
  onOpenPricing?: () => void;
}

function expiryPresetFromDate(expiresAt?: string | null): string {
  if (!expiresAt) return '0';
  const diffHours = (new Date(expiresAt).getTime() - Date.now()) / 3600000;
  if (diffHours <= 0) return '0';
  if (diffHours <= 36) return '24';
  if (diffHours <= 200) return '168';
  return '720';
}

export const LinksAccessTab: React.FC<LinksAccessTabProps> = ({
  target,
  links,
  selectedLink,
  loading,
  isEnterprise,
  isFreePlan,
  atQuotaLimit,
  resetsAtUtc,
  publishingDraft,
  onPublishAndCreate,
  onPublishOnly,
  onSelectLink,
  onOpenQr,
  onCreateLink,
  onUpdateLink,
  onRotateLink,
  onRevokeLink,
  onCopyUrl,
  onOpenPricing
}) => {
  const prefersReduced = Boolean(useReducedMotion());
  const { iconRef: heroCopyRef, bindParent: heroCopyBind } = useAnimatedIcon();

  const [heroCopied, setHeroCopied] = useState(false);
  const [creatorOpen, setCreatorOpen] = useState(false);
  const [quickPasscode, setQuickPasscode] = useState('');
  const [showQuickPass, setShowQuickPass] = useState(false);
  const [editingPasscode, setEditingPasscode] = useState(false);
  const [quickEmailInput, setQuickEmailInput] = useState('');
  const [savingQuick, setSavingQuick] = useState(false);

  // New custom link form state
  const [label, setLabel] = useState(`${target.title} Share Link`);
  const [accessMode, setAccessMode] = useState<ShareAccessMode>('public');
  const [passcode, setPasscode] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [inviteInput, setInviteInput] = useState('');
  const [allowedEmails, setAllowedEmails] = useState<string[]>([]);
  const [expiresInHours, setExpiresInHours] = useState<number>(0);
  const [maxViews, setMaxViews] = useState<string>('');
  const [allowDownload, setAllowDownload] = useState(true);
  const [allowPrint, setAllowPrint] = useState(true);
  const [allowEmbed, setAllowEmbed] = useState(false);
  const [includeSubfolders, setIncludeSubfolders] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    setQuickPasscode('');
    setEditingPasscode(false);
    setQuickEmailInput('');
  }, [selectedLink?.id]);

  const primaryUrl =
    selectedLink && typeof window !== 'undefined'
      ? `${window.location.origin}/s/${selectedLink.token}`
      : '';

  const handleQuickCreate = async () => {
    if (atQuotaLimit) return;
    setSubmitting(true);
    try {
      await onCreateLink({
        label: `${target.title} Share Link`,
        accessMode: 'public',
        allowDownload: true,
        allowPrint: true,
        allowEmbed: false,
        includeSubfolders: target.type === 'collection',
        chapterStartPage: target.chapterStartPage,
        chapterEndPage: target.chapterEndPage
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickAccessChange = async (nextMode: ShareAccessMode) => {
    if (!selectedLink) return;
    if (nextMode === 'org_only' && !isEnterprise) {
      onOpenPricing?.();
      return;
    }
    if (nextMode === 'passcode' && !selectedLink.hasPasscode) {
      setEditingPasscode(true);
      return;
    }
    setSavingQuick(true);
    try {
      await onUpdateLink(selectedLink.id, { accessMode: nextMode });
      notify.success('Access setting updated.');
    } catch (err: unknown) {
      notify.error(err instanceof Error ? err.message : 'Unable to update access setting.');
    } finally {
      setSavingQuick(false);
    }
  };

  const handleSaveQuickPasscode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedLink) return;
    if (quickPasscode.trim().length < 6) {
      notify.error('Passcode must be at least 6 characters.');
      return;
    }
    setSavingQuick(true);
    try {
      await onUpdateLink(selectedLink.id, {
        accessMode: 'passcode',
        passcode: quickPasscode.trim()
      });
      setQuickPasscode('');
      setEditingPasscode(false);
      notify.success('Passcode saved.');
    } catch (err: unknown) {
      notify.error(err instanceof Error ? err.message : 'Unable to save passcode.');
    } finally {
      setSavingQuick(false);
    }
  };

  const handleQuickAddEmail = async () => {
    if (!selectedLink) return;
    const clean = quickEmailInput.trim().toLowerCase();
    if (!clean || !clean.includes('@')) return;
    const current = selectedLink.allowedEmails || [];
    if (current.includes(clean)) {
      setQuickEmailInput('');
      return;
    }
    setSavingQuick(true);
    try {
      await onUpdateLink(selectedLink.id, {
        accessMode: 'invite_only',
        allowedEmails: [...current, clean]
      });
      setQuickEmailInput('');
      notify.success(`Added ${clean}.`);
    } catch (err: unknown) {
      notify.error(err instanceof Error ? err.message : 'Unable to add email.');
    } finally {
      setSavingQuick(false);
    }
  };

  const handleQuickRemoveEmail = async (email: string) => {
    if (!selectedLink) return;
    const next = (selectedLink.allowedEmails || []).filter((e) => e !== email);
    setSavingQuick(true);
    try {
      await onUpdateLink(selectedLink.id, { allowedEmails: next });
    } catch (err: unknown) {
      notify.error(err instanceof Error ? err.message : 'Unable to remove email.');
    } finally {
      setSavingQuick(false);
    }
  };

  const handleQuickExpiryChange = async (hoursStr: string) => {
    if (!selectedLink) return;
    setSavingQuick(true);
    try {
      await onUpdateLink(selectedLink.id, { expiresInHours: Number(hoursStr) });
      notify.success(hoursStr === '0' ? 'Expiration removed.' : 'Expiration updated.');
    } catch (err: unknown) {
      notify.error(err instanceof Error ? err.message : 'Unable to update expiration.');
    } finally {
      setSavingQuick(false);
    }
  };

  const handleQuickToggle = async (
    patch: Pick<UpdateShareInput, 'allowDownload' | 'allowPrint' | 'allowEmbed' | 'includeSubfolders'>
  ) => {
    if (!selectedLink) return;
    try {
      await onUpdateLink(selectedLink.id, patch);
    } catch (err: unknown) {
      notify.error(err instanceof Error ? err.message : 'Unable to update permission.');
    }
  };

  const addCreatorEmail = () => {
    const clean = inviteInput.trim().toLowerCase();
    if (!clean || !clean.includes('@')) return;
    if (!allowedEmails.includes(clean)) {
      setAllowedEmails((prev) => [...prev, clean]);
    }
    setInviteInput('');
  };

  const handleSubmitNewLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (accessMode === 'passcode' && passcode.trim().length < 6) {
      setFormError('Passcode must be at least 6 characters.');
      return;
    }
    if (accessMode === 'invite_only' && allowedEmails.length === 0) {
      setFormError('Add at least one invited email address.');
      return;
    }
    const parsedViews = maxViews.trim() ? Number.parseInt(maxViews.trim(), 10) : undefined;
    if (parsedViews !== undefined && (!Number.isFinite(parsedViews) || parsedViews < 1)) {
      setFormError('Max views must be at least 1.');
      return;
    }

    setSubmitting(true);
    try {
      await onCreateLink({
        label: label.trim() || `${target.title} Share Link`,
        accessMode,
        passcode: accessMode === 'passcode' ? passcode.trim() : undefined,
        allowDownload,
        allowPrint,
        allowEmbed,
        includeSubfolders: target.type === 'collection' ? includeSubfolders : undefined,
        chapterStartPage: target.chapterStartPage,
        chapterEndPage: target.chapterEndPage,
        allowedEmails: accessMode === 'invite_only' ? allowedEmails : undefined,
        expiresInHours: expiresInHours > 0 ? expiresInHours : undefined,
        maxViews: parsedViews
      });
      setPasscode('');
      setAllowedEmails([]);
      setMaxViews('');
      setCreatorOpen(false);
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Unable to create share link.');
    } finally {
      setSubmitting(false);
    }
  };

  if (isFreePlan) {
    return (
      <div className="p-6 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] text-center space-y-3">
        <div className="w-10 h-10 mx-auto rounded-lg bg-[#EEF3FF] text-[#0145F2] flex items-center justify-center">
          <Lock className="w-5 h-5" />
        </div>
        <div className="space-y-1">
          <p className="text-sm font-bold text-[#0F172A]">Upgrade to share externally</p>
          <p className="text-xs text-[#475569] max-w-sm mx-auto">
            Standard unlocks 200 share links and QR codes per day, passcode protection, and email invites. Enterprise adds unlimited sharing and organization-only links.
          </p>
        </div>
        {onOpenPricing && (
          <button
            type="button"
            onClick={onOpenPricing}
            className="px-4 py-2 rounded-lg bg-[#0145F2] hover:bg-[#0035C0] text-[#FFFFFF] text-xs font-bold shadow-sm transition inline-flex items-center gap-1.5"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>View Plans</span>
          </button>
        )}
      </div>
    );
  }

  // State A: Draft Publish Gate (Zero disabled dead-ends)
  if (target.status === 'draft') {
    return (
      <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-6 text-center space-y-4">
        <div className="w-11 h-11 mx-auto rounded-lg bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center">
          <Lock className="w-5 h-5" strokeWidth={1.75} />
        </div>
        <div className="space-y-1.5 max-w-sm mx-auto">
          <h3 className="text-sm font-bold text-[#0F172A]">
            This publication is currently a private draft
          </h3>
          <p className="text-xs text-[#475569] leading-relaxed">
            Publish it to generate shareable links, QR codes, and embeds. Readers only open it when you share your link.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
          {onPublishAndCreate && (
            <button
              type="button"
              disabled={publishingDraft}
              onClick={() => void onPublishAndCreate()}
              className="px-4 py-2.5 rounded-lg bg-[#0145F2] hover:bg-[#0035C0] disabled:opacity-50 text-[#FFFFFF] text-xs font-bold shadow-sm transition inline-flex items-center gap-1.5"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{publishingDraft ? 'Publishing…' : 'Publish & Create Share Link'}</span>
            </button>
          )}
          {onPublishOnly && (
            <button
              type="button"
              disabled={publishingDraft}
              onClick={() => void onPublishOnly()}
              className="px-3.5 py-2.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] hover:bg-slate-50 disabled:opacity-50 text-xs font-semibold text-[#475569] transition"
            >
              Publish only
            </button>
          )}
        </div>
      </div>
    );
  }

  const effectiveQuickMode: ShareAccessMode = editingPasscode
    ? 'passcode'
    : selectedLink?.accessMode ?? 'public';

  return (
    <div className="space-y-5">
      {atQuotaLimit && (
        <StatusBanner
          variant="danger"
          title="Daily 200 share limit reached"
          message={`Resets at 00:00 UTC${resetsAtUtc ? ` (${new Date(resetsAtUtc).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})` : ''}. Editing or copying existing links uses zero quota.`}
          ctaLabel={onOpenPricing ? 'Upgrade to Enterprise' : undefined}
          onCta={onOpenPricing}
        />
      )}

      {/* Primary Active Link Card OR Clean Empty State */}
      {selectedLink ? (
        <div className="p-4 rounded-lg border border-[#D6E2FF] bg-[#EEF3FF]/45 space-y-3.5">
          <div className="flex items-center gap-2">
            <input
              type="text"
              readOnly
              value={primaryUrl}
              onFocus={(e) => e.currentTarget.select()}
              aria-label="Share link URL"
              className="flex-1 min-w-0 px-3 py-2 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-xs font-mono text-[#0F172A] focus:outline-none focus:border-[#0145F2]"
            />
            <button
              type="button"
              {...heroCopyBind}
              onClick={() => {
                onCopyUrl(primaryUrl, selectedLink.label);
                setHeroCopied(true);
                window.setTimeout(() => setHeroCopied(false), 1600);
              }}
              className="px-3.5 py-2 rounded-lg bg-[#0145F2] hover:bg-[#0035C0] text-[#FFFFFF] text-xs font-bold inline-flex items-center gap-1.5 shrink-0 transition"
            >
              {heroCopied ? (
                <AnimatedCheckIcon ref={heroCopyRef} size={14} active />
              ) : (
                <AnimatedLinkIcon ref={heroCopyRef} size={14} />
              )}
              <span>{heroCopied ? 'Copied' : 'Copy Link'}</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenQr(selectedLink)}
              title="Customize QR Code"
              aria-label="Customize QR Code"
              className="md:hidden p-2 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] hover:border-[#0145F2] text-[#0F172A] hover:text-[#0145F2] transition shrink-0"
            >
              <QrCode className="w-4 h-4" />
            </button>
          </div>

          {/* Inline Quick-Access Bar (Zero Quota Burn) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <FlipverseSelect<ShareAccessMode>
              size="sm"
              disabled={savingQuick}
              value={effectiveQuickMode}
              onChange={(val) => void handleQuickAccessChange(val)}
              ariaLabel="Who can open this link"
              options={[
                {
                  value: 'public',
                  label: 'Anyone with link',
                  description: 'Direct open without sign-in',
                  icon: <Globe className="h-3.5 w-3.5" />
                },
                {
                  value: 'passcode',
                  label: 'Passcode required',
                  description: 'Protected with 6+ char passcode',
                  icon: <KeyRound className="h-3.5 w-3.5" />
                },
                {
                  value: 'invite_only',
                  label: 'Invited emails only',
                  description: 'Only approved email addresses',
                  icon: <Mail className="h-3.5 w-3.5" />
                },
                {
                  value: 'org_only',
                  label: 'Organization only',
                  description: 'Workspace members only',
                  icon: <Building2 className="h-3.5 w-3.5" />,
                  badge: isEnterprise ? undefined : 'Enterprise',
                  disabled: !isEnterprise,
                  disabledReason: 'Requires Enterprise plan'
                }
              ]}
            />

            <FlipverseSelect
              prefix="Expires:"
              size="sm"
              disabled={savingQuick}
              value={expiryPresetFromDate(selectedLink.expiresAt)}
              onChange={(val) => void handleQuickExpiryChange(val)}
              ariaLabel="Link expiration"
              options={[
                {
                  value: '0',
                  label: 'Never',
                  description: 'Active until manually revoked',
                  icon: <InfinityIcon className="h-3.5 w-3.5" />
                },
                {
                  value: '24',
                  label: '24 hours',
                  description: 'Auto-expires tomorrow',
                  icon: <Clock className="h-3.5 w-3.5" />
                },
                {
                  value: '168',
                  label: '7 days',
                  description: 'Ideal for client reviews',
                  icon: <Calendar className="h-3.5 w-3.5" />
                },
                {
                  value: '720',
                  label: '30 days',
                  description: 'Monthly campaign link',
                  icon: <Calendar className="h-3.5 w-3.5" />
                }
              ]}
            />
          </div>

          {/* Contextual Inline Reveal for Passcode / Invited Emails */}
          <AnimatePresence initial={false}>
            {(editingPasscode || effectiveQuickMode === 'passcode') && (
              <motion.form
                onSubmit={handleSaveQuickPasscode}
                initial={prefersReduced ? { opacity: 0 } : { opacity: 0, height: 0 }}
                animate={prefersReduced ? { opacity: 1 } : { opacity: 1, height: 'auto' }}
                exit={prefersReduced ? { opacity: 0 } : { opacity: 0, height: 0 }}
                transition={{ duration: 0.16 }}
                className="overflow-hidden"
              >
                <div className="pt-1 flex items-center gap-2">
                  <div className="relative flex-1">
                    <input
                      type={showQuickPass ? 'text' : 'password'}
                      value={quickPasscode}
                      onChange={(e) => setQuickPasscode(e.target.value)}
                      placeholder={
                        selectedLink.hasPasscode
                          ? 'Enter new passcode (min 6 chars) to replace'
                          : 'Set passcode (min 6 characters)'
                      }
                      className="w-full px-3 py-1.5 pr-8 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-xs text-[#0F172A] focus:outline-none focus:border-[#0145F2]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowQuickPass((v) => !v)}
                      aria-label={showQuickPass ? 'Hide passcode' : 'Show passcode'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-[#5A657D] hover:text-[#0F172A]"
                    >
                      {showQuickPass ? (
                        <EyeOff className="w-3.5 h-3.5" />
                      ) : (
                        <Eye className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                  <button
                    type="submit"
                    disabled={savingQuick || quickPasscode.trim().length < 6}
                    className="px-3 py-1.5 rounded-lg bg-[#0145F2] hover:bg-[#0035C0] disabled:opacity-50 text-[#FFFFFF] text-xs font-bold transition shrink-0"
                  >
                    Save Passcode
                  </button>
                </div>
              </motion.form>
            )}

            {effectiveQuickMode === 'invite_only' && (
              <motion.div
                initial={prefersReduced ? { opacity: 0 } : { opacity: 0, height: 0 }}
                animate={prefersReduced ? { opacity: 1 } : { opacity: 1, height: 'auto' }}
                exit={prefersReduced ? { opacity: 0 } : { opacity: 0, height: 0 }}
                transition={{ duration: 0.16 }}
                className="overflow-hidden space-y-2 pt-1"
              >
                <div className="flex gap-1.5">
                  <input
                    type="email"
                    value={quickEmailInput}
                    onChange={(e) => setQuickEmailInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleQuickAddEmail();
                      }
                    }}
                    placeholder="reader@company.com"
                    className="flex-1 px-3 py-1.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-xs text-[#0F172A] focus:outline-none focus:border-[#0145F2]"
                  />
                  <button
                    type="button"
                    disabled={savingQuick}
                    onClick={() => void handleQuickAddEmail()}
                    className="px-3 py-1.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] hover:border-[#0145F2] text-xs font-bold text-[#0145F2] transition shrink-0"
                  >
                    Add Email
                  </button>
                </div>
                {(selectedLink.allowedEmails || []).length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {(selectedLink.allowedEmails || []).map((email) => (
                      <span
                        key={email}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#FFFFFF] border border-[#D6E2FF] text-[11px] font-medium text-[#0F172A]"
                      >
                        {email}
                        <button
                          type="button"
                          onClick={() => void handleQuickRemoveEmail(email)}
                          aria-label={`Remove ${email}`}
                          className="text-[#5A657D] hover:text-[#BE123C]"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>

          {/* Compact Permissions Row */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-1 border-t border-[#D6E2FF]/70">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-[#475569] cursor-pointer">
              <Toggle
                checked={selectedLink.allowDownload}
                onChange={(v) => void handleQuickToggle({ allowDownload: v })}
              />
              <span>Allow download</span>
            </label>
            <label className="inline-flex items-center gap-2 text-xs font-medium text-[#475569] cursor-pointer">
              <Toggle
                checked={selectedLink.allowPrint}
                onChange={(v) => void handleQuickToggle({ allowPrint: v })}
              />
              <span>Allow print</span>
            </label>
            <label className="inline-flex items-center gap-2 text-xs font-medium text-[#475569] cursor-pointer">
              <Toggle
                checked={selectedLink.allowEmbed}
                onChange={(v) => void handleQuickToggle({ allowEmbed: v })}
              />
              <span>Allow embed</span>
            </label>
            {target.type === 'collection' && (
              <label className="inline-flex items-center gap-2 text-xs font-medium text-[#475569] cursor-pointer">
                <Toggle
                  checked={selectedLink.includeSubfolders}
                  onChange={(v) => void handleQuickToggle({ includeSubfolders: v })}
                />
                <span>Include subfolders</span>
              </label>
            )}
          </div>
        </div>
      ) : (
        <div className="p-5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <p className="text-sm font-bold text-[#0F172A]">Ready to share</p>
            <p className="text-xs text-[#475569]">
              Create a shareable link and QR code with one click.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={submitting || atQuotaLimit}
              onClick={() => void handleQuickCreate()}
              className="px-3.5 py-2 rounded-lg bg-[#0145F2] hover:bg-[#0035C0] disabled:opacity-50 text-[#FFFFFF] text-xs font-bold inline-flex items-center gap-1.5 transition"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{submitting ? 'Creating…' : 'Create Share Link'}</span>
            </button>
            <button
              type="button"
              onClick={() => setCreatorOpen((v) => !v)}
              className="px-3 py-2 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] hover:bg-slate-50 text-xs font-semibold text-[#475569] transition"
            >
              With custom security
            </button>
          </div>
        </div>
      )}

      {/* Compact Share Links List + Single "+ New Link" Drawer Trigger */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 tabular-nums">
            Share Links ({links.length})
          </span>
          {selectedLink && (
            <button
              type="button"
              disabled={atQuotaLimit}
              onClick={() => setCreatorOpen((v) => !v)}
              className="inline-flex items-center gap-1 text-xs font-bold text-[#0145F2] hover:text-[#0035C0] disabled:opacity-50 transition"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{creatorOpen ? 'Close' : 'New Link'}</span>
            </button>
          )}
        </div>

        <AnimatePresence initial={false}>
          {creatorOpen && (
            <motion.form
              onSubmit={handleSubmitNewLink}
              initial={prefersReduced ? { opacity: 0 } : { opacity: 0, height: 0 }}
              animate={prefersReduced ? { opacity: 1 } : { opacity: 1, height: 'auto' }}
              exit={prefersReduced ? { opacity: 0 } : { opacity: 0, height: 0 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              className="overflow-hidden rounded-lg border border-[#E2E8F0] bg-[#F8FAFC]"
            >
              <div className="p-3.5 space-y-3">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  {(
                    [
                      { id: 'public', label: 'Anyone with link', icon: Globe },
                      { id: 'passcode', label: 'Passcode', icon: KeyRound },
                      { id: 'invite_only', label: 'Invited emails', icon: Mail },
                      { id: 'org_only', label: 'Org only', icon: Building2 }
                    ] as const
                  ).map((m) => {
                    const Icon = m.icon;
                    const locked = m.id === 'org_only' && !isEnterprise;
                    const active = accessMode === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          if (locked) {
                            onOpenPricing?.();
                            return;
                          }
                          setAccessMode(m.id);
                        }}
                        className={`p-2 rounded-lg border text-left transition flex flex-col gap-1 ${
                          active
                            ? 'border-[#0145F2] bg-[#EEF3FF] text-[#0145F2]'
                            : 'border-[#E2E8F0] bg-[#FFFFFF] text-[#475569] hover:border-slate-300'
                        } ${locked ? 'opacity-70' : ''}`}
                      >
                        <div className="flex items-center justify-between">
                          <Icon className="w-3.5 h-3.5" strokeWidth={1.75} />
                          {locked && (
                            <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                              Enterprise
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] font-bold leading-tight">{m.label}</span>
                      </button>
                    );
                  })}
                </div>

                {accessMode === 'passcode' && (
                  <div className="relative">
                    <input
                      type={showPass ? 'text' : 'password'}
                      value={passcode}
                      onChange={(e) => setPasscode(e.target.value)}
                      placeholder="Set passcode (minimum 6 characters)"
                      className="w-full px-3 py-2 pr-9 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-xs text-[#0F172A] focus:outline-none focus:border-[#0145F2]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPass((v) => !v)}
                      aria-label={showPass ? 'Hide passcode' : 'Show passcode'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#5A657D] hover:text-[#0F172A]"
                    >
                      {showPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                )}

                {accessMode === 'invite_only' && (
                  <div className="space-y-2">
                    <div className="flex gap-1.5">
                      <input
                        type="email"
                        value={inviteInput}
                        onChange={(e) => setInviteInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            addCreatorEmail();
                          }
                        }}
                        placeholder="Add invited email (reader@company.com)"
                        className="flex-1 px-3 py-1.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-xs text-[#0F172A] focus:outline-none focus:border-[#0145F2]"
                      />
                      <button
                        type="button"
                        onClick={addCreatorEmail}
                        className="px-3 py-1.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] hover:border-[#0145F2] text-xs font-bold text-[#0145F2]"
                      >
                        Add
                      </button>
                    </div>
                    {allowedEmails.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {allowedEmails.map((email) => (
                          <span
                            key={email}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#EEF3FF] text-[#0145F2] text-[11px] font-semibold"
                          >
                            {email}
                            <button
                              type="button"
                              onClick={() =>
                                setAllowedEmails((prev) => prev.filter((item) => item !== email))
                              }
                              aria-label={`Remove ${email}`}
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="text"
                    value={label}
                    onChange={(e) => setLabel(e.target.value)}
                    placeholder="Label (e.g., Client Deck)"
                    maxLength={80}
                    className="px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-xs text-[#0F172A] focus:outline-none focus:border-[#0145F2]"
                  />
                  <FlipverseSelect
                    prefix="Expires:"
                    size="sm"
                    value={String(expiresInHours)}
                    onChange={(val) => setExpiresInHours(Number(val))}
                    ariaLabel="New link expiration"
                    options={[
                      {
                        value: '0',
                        label: 'Never',
                        icon: <InfinityIcon className="h-3.5 w-3.5" />
                      },
                      {
                        value: '24',
                        label: '24 hours',
                        icon: <Clock className="h-3.5 w-3.5" />
                      },
                      {
                        value: '168',
                        label: '7 days',
                        icon: <Calendar className="h-3.5 w-3.5" />
                      },
                      {
                        value: '720',
                        label: '30 days',
                        icon: <Calendar className="h-3.5 w-3.5" />
                      }
                    ]}
                  />
                  <input
                    type="number"
                    min={1}
                    value={maxViews}
                    onChange={(e) => setMaxViews(e.target.value)}
                    placeholder="Max views (optional)"
                    className="px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-xs text-[#0F172A] focus:outline-none focus:border-[#0145F2]"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-0.5">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-[#475569] cursor-pointer">
                    <Toggle checked={allowDownload} onChange={setAllowDownload} />
                    <span>Allow Download</span>
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-[#475569] cursor-pointer">
                    <Toggle checked={allowPrint} onChange={setAllowPrint} />
                    <span>Allow Print</span>
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-[#475569] cursor-pointer">
                    <Toggle checked={allowEmbed} onChange={setAllowEmbed} />
                    <span>Allow Embed</span>
                  </label>
                  {target.type === 'collection' && (
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-[#475569] cursor-pointer">
                      <Toggle checked={includeSubfolders} onChange={setIncludeSubfolders} />
                      <span>Include Subfolders</span>
                    </label>
                  )}
                </div>

                {formError && <p className="text-xs font-medium text-[#BE123C]">{formError}</p>}

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setCreatorOpen(false)}
                    className="px-3 py-2 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-xs font-semibold text-[#475569] hover:bg-slate-50 transition"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submitting || atQuotaLimit}
                    className="px-4 py-2 rounded-lg bg-[#0145F2] hover:bg-[#0035C0] disabled:opacity-50 text-[#FFFFFF] text-xs font-bold transition"
                  >
                    {submitting ? 'Creating…' : 'Create Link'}
                  </button>
                </div>
              </div>
            </motion.form>
          )}
        </AnimatePresence>

        {loading && links.length === 0 ? (
          <div role="status" aria-busy="true" className="space-y-2">
            <span className="sr-only">Loading share links...</span>
            <div className="h-14 rounded-lg fv-shimmer" />
            <div className="h-14 rounded-lg fv-shimmer" />
          </div>
        ) : links.length > 0 ? (
          <div className="space-y-2">
            {links.map((link) => (
              <ShareLinkRow
                key={link.id}
                link={link}
                isSelected={selectedLink?.id === link.id}
                isEnterprise={isEnterprise}
                onSelect={() => onSelectLink(link)}
                onCopy={(l) =>
                  onCopyUrl(
                    typeof window !== 'undefined' ? `${window.location.origin}/s/${l.token}` : '',
                    l.label
                  )
                }
                onOpenQr={onOpenQr}
                onUpdate={onUpdateLink}
                onRotate={onRotateLink}
                onRevoke={onRevokeLink}
              />
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
};
