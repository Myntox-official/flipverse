import React, { useState } from 'react';
import { Building2, Eye, EyeOff, Globe, KeyRound, Mail, QrCode, RefreshCw, SlidersHorizontal } from 'lucide-react';
import { AnimatedCheckIcon, AnimatedLinkIcon, AnimatedTrashIcon } from '../../icons/animated';
import { useAnimatedIcon } from '../../icons/motion-icon-kit';
import type { ShareAccessMode, ShareLinkDTO, UpdateShareInput } from '../types';
import { ShareAccessPill } from './ShareAccessPill';
import { FlipverseSelect } from '../../ui/FlipverseSelect';
import { Toggle } from '../../ui/Toggle';
import { cn } from '../../../utils/cn';

interface ShareLinkRowProps {
  link: ShareLinkDTO;
  isSelected: boolean;
  isEnterprise: boolean;
  onSelect: () => void;
  onCopy: (link: ShareLinkDTO) => void;
  onOpenQr: (link: ShareLinkDTO) => void;
  onUpdate: (linkId: string, patch: UpdateShareInput) => Promise<unknown>;
  onRotate: (link: ShareLinkDTO) => Promise<void>;
  onRevoke: (link: ShareLinkDTO) => Promise<void>;
}

export const ShareLinkRow: React.FC<ShareLinkRowProps> = ({
  link,
  isSelected,
  isEnterprise,
  onSelect,
  onCopy,
  onOpenQr,
  onUpdate,
  onRotate,
  onRevoke
}) => {
  const [copied, setCopied] = useState(false);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [labelDraft, setLabelDraft] = useState(link.label);
  const [modeDraft, setModeDraft] = useState<ShareAccessMode>(link.accessMode);
  const [passcodeDraft, setPasscodeDraft] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [dlDraft, setDlDraft] = useState(link.allowDownload);
  const [printDraft, setPrintDraft] = useState(link.allowPrint);
  const [embedDraft, setEmbedDraft] = useState(link.allowEmbed);

  const { iconRef: copyRef, bindParent: copyBind } = useAnimatedIcon();
  const { iconRef: trashRef, bindParent: trashBind } = useAnimatedIcon();

  const shortToken =
    link.token.length > 14 ? `${link.token.slice(0, 8)}…${link.token.slice(-4)}` : link.token;
  const isExpired = Boolean(link.expiresAt && new Date(link.expiresAt).getTime() <= Date.now());
  const expiryText = link.expiresAt
    ? new Date(link.expiresAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
    : null;

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onUpdate(link.id, {
        label: labelDraft.trim() || link.label,
        accessMode: modeDraft,
        ...(modeDraft === 'passcode' && passcodeDraft.trim().length >= 6
          ? { passcode: passcodeDraft.trim() }
          : {}),
        allowDownload: dlDraft,
        allowPrint: printDraft,
        allowEmbed: embedDraft
      });
      setEditing(false);
      setPasscodeDraft('');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className={cn(
        'rounded-lg border transition-colors bg-[#FFFFFF]',
        isSelected ? 'border-[#0145F2]/50 ring-1 ring-[#0145F2]/15' : 'border-[#E2E8F0]'
      )}
    >
      <div className="p-3 flex flex-wrap items-center justify-between gap-2.5">
        <button
          type="button"
          onClick={onSelect}
          className="min-w-0 flex-1 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2] rounded"
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-bold text-[#0F172A] truncate max-w-[180px]">
              {link.label || 'Share Link'}
            </span>
            <ShareAccessPill mode={link.accessMode} expired={isExpired} />
            {expiryText && !isExpired && (
              <span className="text-[11px] font-medium text-slate-500">Expires {expiryText}</span>
            )}
            {!link.allowDownload && (
              <span className="px-1.5 py-0.5 rounded bg-slate-100 text-[10px] font-semibold text-slate-600">
                No Download
              </span>
            )}
          </div>
          <div className="mt-1 flex items-center gap-2 text-[11px] text-[#5A657D] tabular-nums">
            <span className="font-mono text-slate-500">/s/{shortToken}</span>
            <span>·</span>
            <span>
              {link.viewCount}
              {link.maxViews ? ` / ${link.maxViews}` : ''} views
            </span>
          </div>
        </button>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            {...copyBind}
            onClick={() => {
              onCopy(link);
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1600);
            }}
            title="Copy /s/ link"
            className="h-8 px-2.5 rounded-lg border border-[#E2E8F0] hover:border-[#0145F2] bg-[#F8FAFC] hover:bg-[#EEF3FF] text-xs font-semibold text-[#0F172A] hover:text-[#0145F2] inline-flex items-center gap-1 transition"
          >
            {copied ? (
              <AnimatedCheckIcon ref={copyRef} size={13} className="text-[#047857]" active />
            ) : (
              <AnimatedLinkIcon ref={copyRef} size={13} />
            )}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenQr(link)}
            title="Open in QR Studio"
            aria-label="Open QR Code"
            className="h-8 w-8 rounded-lg border border-[#E2E8F0] hover:border-[#0145F2] bg-[#FFFFFF] hover:bg-[#EEF3FF] text-[#475569] hover:text-[#0145F2] inline-flex items-center justify-center transition"
          >
            <QrCode className="w-3.5 h-3.5" strokeWidth={1.75} />
          </button>

          <button
            type="button"
            onClick={() => setEditing((v) => !v)}
            title="Edit settings (0 quota used)"
            aria-label="Edit share settings"
            className={cn(
              'h-8 w-8 rounded-lg border inline-flex items-center justify-center transition',
              editing
                ? 'border-[#0145F2] bg-[#EEF3FF] text-[#0145F2]'
                : 'border-[#E2E8F0] hover:border-[#0145F2] bg-[#FFFFFF] hover:bg-[#EEF3FF] text-[#475569] hover:text-[#0145F2]'
            )}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" strokeWidth={1.75} />
          </button>

          <button
            type="button"
            onClick={() => void onRotate(link)}
            title="Rotate token (0 quota used)"
            aria-label="Rotate token"
            className="h-8 w-8 rounded-lg border border-[#E2E8F0] hover:border-amber-300 bg-[#FFFFFF] hover:bg-amber-50 text-[#475569] hover:text-amber-700 inline-flex items-center justify-center transition"
          >
            <RefreshCw className="w-3.5 h-3.5" strokeWidth={1.75} />
          </button>

          <button
            type="button"
            {...trashBind}
            onClick={() => void onRevoke(link)}
            title="Revoke link"
            aria-label="Revoke share link"
            className="h-8 w-8 rounded-lg border border-[#E2E8F0] hover:border-[#FECDD3] bg-[#FFFFFF] hover:bg-[#FFF1F2] text-[#BE123C] inline-flex items-center justify-center transition"
          >
            <AnimatedTrashIcon ref={trashRef} size={13} />
          </button>
        </div>
      </div>

      {editing && (
        <form
          onSubmit={handleSaveEdit}
          className="px-3 pb-3 pt-2.5 border-t border-slate-100 bg-[#F8FAFC] space-y-2.5"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              type="text"
              value={labelDraft}
              onChange={(e) => setLabelDraft(e.target.value)}
              placeholder="Link label"
              maxLength={80}
              className="px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-xs font-medium text-[#0F172A] focus:outline-none focus:border-[#0145F2]"
            />
            <FlipverseSelect<ShareAccessMode>
              size="sm"
              value={modeDraft}
              onChange={setModeDraft}
              ariaLabel="Access mode"
              options={[
                {
                  value: 'public',
                  label: 'Anyone with link',
                  description: 'Direct open without sign-in',
                  icon: <Globe className="h-3.5 w-3.5" />
                },
                {
                  value: 'passcode',
                  label: 'Passcode',
                  description: 'Requires 6+ character passcode',
                  icon: <KeyRound className="h-3.5 w-3.5" />
                },
                {
                  value: 'invite_only',
                  label: 'Invited Emails',
                  description: 'Verified email allowlist only',
                  icon: <Mail className="h-3.5 w-3.5" />
                },
                {
                  value: 'org_only',
                  label: 'Organization Only',
                  description: 'Workspace members only',
                  icon: <Building2 className="h-3.5 w-3.5" />,
                  badge: isEnterprise ? undefined : 'Enterprise',
                  disabled: !isEnterprise,
                  disabledReason: 'Requires Enterprise plan'
                }
              ]}
            />
          </div>

          {modeDraft === 'passcode' && (
            <div className="relative">
              <input
                type={showPass ? 'text' : 'password'}
                value={passcodeDraft}
                onChange={(e) => setPasscodeDraft(e.target.value)}
                placeholder={link.hasPasscode ? 'Enter new passcode (min 6 chars) to replace' : 'Set passcode (min 6 chars)'}
                className="w-full px-2.5 py-1.5 pr-8 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-xs text-[#0F172A] focus:outline-none focus:border-[#0145F2]"
              />
              <button
                type="button"
                onClick={() => setShowPass((v) => !v)}
                aria-label="Toggle passcode visibility"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-[#5A657D] hover:text-[#0F172A]"
              >
                {showPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold text-[#475569]">
              <label className="inline-flex items-center gap-1.5">
                <Toggle size="sm" ariaLabel="Allow Download" checked={dlDraft} onChange={setDlDraft} />
                <span>Download</span>
              </label>
              <label className="inline-flex items-center gap-1.5">
                <Toggle size="sm" ariaLabel="Allow Print" checked={printDraft} onChange={setPrintDraft} />
                <span>Print</span>
              </label>
              <label className="inline-flex items-center gap-1.5">
                <Toggle size="sm" ariaLabel="Allow Embed" checked={embedDraft} onChange={setEmbedDraft} />
                <span>Embed</span>
              </label>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="px-2.5 py-1 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-[11px] font-semibold text-[#475569] hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || (modeDraft === 'passcode' && !link.hasPasscode && passcodeDraft.trim().length < 6)}
                className="px-3 py-1 rounded-lg bg-[#0145F2] hover:bg-[#0035C0] disabled:opacity-50 text-[#FFFFFF] text-[11px] font-bold"
              >
                {saving ? 'Saving…' : 'Save'}
              </button>
            </div>
          </div>
        </form>
      )}
    </div>
  );
};
