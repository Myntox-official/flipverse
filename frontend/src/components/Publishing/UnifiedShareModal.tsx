import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  Building2,
  Copy,
  Folder,
  Globe,
  KeyRound,
  Lock,
  Mail,
  QrCode,
  X
} from 'lucide-react';
import {
  AnimatedCheckIcon,
  AnimatedDownloadIcon,
  AnimatedLinkIcon,
  AnimatedTrashIcon
} from '../icons/animated';
import { useAccessControl } from '../../hooks/useAccessControl';
import {
  useResourceSharing,
  type ShareAccessMode,
  type ShareResourceType
} from '../../hooks/useResourceSharing';

interface UnifiedShareModalProps {
  isOpen: boolean;
  type: ShareResourceType;
  id: string;
  title: string;
  isDraft?: boolean;
  chapterStartPage?: number;
  chapterEndPage?: number;
  onClose: () => void;
  onOpenPricing?: () => void;
}

export const UnifiedShareModal: React.FC<UnifiedShareModalProps> = ({
  isOpen,
  type,
  id,
  title,
  isDraft = false,
  chapterStartPage,
  chapterEndPage,
  onClose,
  onOpenPricing
}) => {
  const { plan, canShare, shareQuota, quotas } = useAccessControl();
  const { links, loading, error, createLink, revokeLink } = useResourceSharing(type, id, isOpen && canShare);

  const [accessMode, setAccessMode] = useState<ShareAccessMode>('public');
  const [passcode, setPasscode] = useState('');
  const [allowDownload, setAllowDownload] = useState(true);
  const [allowPrint, setAllowPrint] = useState(true);
  const [includeSubfolders, setIncludeSubfolders] = useState(true);
  const [expiresInHours, setExpiresInHours] = useState<number>(0);
  const [maxViews, setMaxViews] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [actionErr, setActionErr] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [qrOpen, setQrOpen] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);

  const primaryLink = links[0] || null;
  const primaryUrl = primaryLink && typeof window !== 'undefined' ? `${window.location.origin}/s/${primaryLink.token}` : '';

  useEffect(() => {
    if (!qrOpen || !primaryUrl) {
      setQrDataUrl(null);
      return;
    }
    void QRCode.toDataURL(primaryUrl, { width: 220, margin: 1 })
      .then((url) => setQrDataUrl(url))
      .catch(() => setQrDataUrl(null));
  }, [qrOpen, primaryUrl]);

  if (!isOpen) return null;

  const usedToday = shareQuota?.usedToday ?? quotas?.sharesUsedToday ?? 0;
  const dailyLimit = shareQuota?.dailyLimit ?? quotas?.dailyShareLimit ?? null;
  const atQuotaLimit = plan === 'standard' && dailyLimit !== null && usedToday >= dailyLimit;

  const handleCopy = async (linkId: string, url: string) => {
    await navigator.clipboard.writeText(url);
    setCopiedId(linkId);
    setTimeout(() => setCopiedId(null), 1800);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setActionErr(null);
    try {
      const mv = Number.parseInt(maxViews, 10);
      await createLink({
        label: title,
        accessMode,
        passcode: accessMode === 'passcode' ? passcode : undefined,
        allowDownload,
        allowPrint,
        includeSubfolders: type === 'collection' ? includeSubfolders : false,
        chapterStartPage,
        chapterEndPage,
        expiresInHours: expiresInHours > 0 ? expiresInHours : undefined,
        maxViews: Number.isFinite(mv) && mv > 0 ? mv : undefined
      });
      setPasscode('');
    } catch (err: unknown) {
      setActionErr(err instanceof Error ? err.message : 'Unable to create share link.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/30 backdrop-blur-[2px] p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-[#E2E8F0] bg-[#F8FAFC] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#EEF3FF] text-[#0145F2] text-[10px] font-bold uppercase tracking-wider">
                {type === 'collection' && <Folder className="w-3 h-3" />}
                {type}
              </span>
              {plan === 'enterprise' ? (
                <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 text-[10px] font-bold">
                  Unlimited
                </span>
              ) : plan === 'standard' && dailyLimit !== null ? (
                <span className="px-2 py-0.5 rounded bg-[#EEF3FF] text-[#0145F2] text-[10px] font-bold tabular-nums">
                  {usedToday}/{dailyLimit} today
                </span>
              ) : null}
            </div>
            <h3 className="text-sm font-bold text-[#0F172A] truncate mt-1">Share "{title}"</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share modal"
            className="p-1.5 rounded-lg text-[#475569] hover:text-[#0F172A] hover:bg-slate-200/60 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[80vh] overflow-y-auto">
          {isDraft && (
            <div className="flex items-center gap-2 px-3 py-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs font-medium text-amber-800">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>This {type} is currently a Draft. Publish it so recipients can view it.</span>
            </div>
          )}

          {!canShare ? (
            <div className="p-5 rounded-lg bg-[#EDF1F5] border border-[#E2E8F0] text-center space-y-3">
              <div className="w-10 h-10 mx-auto rounded-lg bg-[#FFFFFF] border border-[#E2E8F0] flex items-center justify-center text-[#475569]">
                <Lock className="w-5 h-5" />
              </div>
              <p className="text-sm font-bold text-[#0F172A]">External sharing requires Standard or Enterprise</p>
              <p className="text-xs text-[#475569]">
                Upgrade to unlock shareable links, QR codes, passcode protection, and folder sharing.
              </p>
              {onOpenPricing && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenPricing();
                  }}
                  className="px-4 py-2 rounded-lg bg-[#0145F2] hover:bg-[#0037C8] text-[#FFFFFF] text-xs font-bold transition"
                >
                  Upgrade Plan
                </button>
              )}
            </div>
          ) : (
            <>
              {primaryLink && (
                <div className="p-3 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] space-y-3">
                  <div className="flex items-center gap-2">
                    <AnimatedLinkIcon size={16} className="text-[#0145F2] shrink-0" />
                    <input
                      type="text"
                      readOnly
                      value={primaryUrl}
                      className="flex-1 bg-transparent text-xs font-mono text-[#0F172A] focus:outline-none truncate"
                    />
                    <button
                      type="button"
                      onClick={() => void handleCopy(primaryLink.id, primaryUrl)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0145F2] text-[#FFFFFF] text-xs font-bold hover:bg-[#0037C8] transition"
                    >
                      {copiedId === primaryLink.id ? <AnimatedCheckIcon size={14} active /> : <Copy className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />}
                      <span>{copiedId === primaryLink.id ? 'Copied' : 'Copy'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setQrOpen((v) => !v)}
                      aria-label="Toggle QR code"
                      className="p-1.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-[#475569] hover:text-[#0145F2]"
                    >
                      <QrCode className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void revokeLink(primaryLink.id)}
                      aria-label="Revoke link"
                      className="p-1.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-[#475569] hover:text-[#E11D48] hover:bg-rose-50 transition"
                    >
                      <AnimatedTrashIcon size={16} />
                    </button>
                  </div>
                  {qrOpen && qrDataUrl && (
                    <div className="flex items-center justify-between gap-4 pt-2 border-t border-[#E2E8F0]">
                      <img src={qrDataUrl} alt="Share QR Code" className="w-24 h-24 rounded border border-[#E2E8F0]" />
                      <a
                        href={qrDataUrl}
                        download={`flipverse-${type}-qr.png`}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-xs font-bold text-[#0F172A] hover:border-[#0145F2]"
                      >
                        <AnimatedDownloadIcon size={14} />
                        <span>Download QR</span>
                      </a>
                    </div>
                  )}
                </div>
              )}

              <form onSubmit={(e) => void handleCreate(e)} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="flex items-center gap-1.5 text-[11px] font-bold text-[#475569] mb-1">
                      {accessMode === 'passcode' ? (
                        <KeyRound className="w-3.5 h-3.5 text-[#0145F2]" strokeWidth={1.75} aria-hidden="true" />
                      ) : accessMode === 'org_only' ? (
                        <Building2 className="w-3.5 h-3.5 text-[#0145F2]" strokeWidth={1.75} aria-hidden="true" />
                      ) : accessMode === 'invite_only' ? (
                        <Mail className="w-3.5 h-3.5 text-[#0145F2]" strokeWidth={1.75} aria-hidden="true" />
                      ) : (
                        <Globe className="w-3.5 h-3.5 text-[#0145F2]" strokeWidth={1.75} aria-hidden="true" />
                      )}
                      <span>Access Mode</span>
                    </label>
                    <select
                      value={accessMode}
                      onChange={(e) => setAccessMode(e.target.value as ShareAccessMode)}
                      className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-xs text-[#0F172A]"
                    >
                      <option value="public">Anyone with link</option>
                      <option value="passcode">Passcode required</option>
                      {plan === 'enterprise' && <option value="org_only">Organization members</option>}
                      <option value="invite_only">Specific emails</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-[#475569] mb-1">Expires</label>
                    <select
                      value={expiresInHours}
                      onChange={(e) => setExpiresInHours(Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-xs text-[#0F172A]"
                    >
                      <option value={0}>Never</option>
                      <option value={24}>24 hours</option>
                      <option value={168}>7 days</option>
                      <option value={720}>30 days</option>
                    </select>
                  </div>
                </div>

                {accessMode === 'passcode' && (
                  <input
                    type="password"
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                    placeholder="Enter 6+ character passcode"
                    minLength={6}
                    required
                    className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] text-xs text-[#0F172A]"
                  />
                )}

                <div className="flex flex-wrap items-center gap-4 text-xs text-[#0F172A]">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={allowDownload}
                      onChange={(e) => setAllowDownload(e.target.checked)}
                      className="rounded border-[#E2E8F0] text-[#0145F2]"
                    />
                    <span>Allow download</span>
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={allowPrint}
                      onChange={(e) => setAllowPrint(e.target.checked)}
                      className="rounded border-[#E2E8F0] text-[#0145F2]"
                    />
                    <span>Allow print</span>
                  </label>
                  {type === 'collection' && (
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includeSubfolders}
                        onChange={(e) => setIncludeSubfolders(e.target.checked)}
                        className="rounded border-[#E2E8F0] text-[#0145F2]"
                      />
                      <span>Include subfolders</span>
                    </label>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={1}
                    value={maxViews}
                    onChange={(e) => setMaxViews(e.target.value)}
                    placeholder="Optional max views"
                    className="w-40 px-3 py-2 rounded-lg border border-[#E2E8F0] text-xs text-[#0F172A]"
                  />
                  <button
                    type="submit"
                    disabled={submitting || loading || atQuotaLimit}
                    className="flex-1 px-4 py-2 rounded-lg bg-[#0145F2] hover:bg-[#0037C8] text-[#FFFFFF] text-xs font-bold disabled:opacity-50 transition"
                  >
                    {atQuotaLimit
                      ? `Daily limit (${dailyLimit}/${dailyLimit}) reached`
                      : submitting
                        ? 'Creating link...'
                        : primaryLink
                          ? 'Create another link'
                          : 'Create share link'}
                  </button>
                </div>
              </form>

              {(actionErr || error) && (
                <p className="text-xs font-medium text-red-600">{actionErr || error}</p>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
