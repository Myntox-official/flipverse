import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  BookOpen,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Folder,
  Layers,
  Lock,
  QrCode,
  ShieldCheck
} from 'lucide-react';
import { notify } from '../../feedback/notify';
import type { ShareLinkDTO, ShareTarget } from '../types';

interface ShareContextRailProps {
  target: ShareTarget;
  selectedLink: ShareLinkDTO | null;
  onOpenQrTab: () => void;
  onOpenReader?: () => void;
}

export const ShareContextRail: React.FC<ShareContextRailProps> = ({
  target,
  selectedLink,
  onOpenQrTab,
  onOpenReader
}) => {
  const [miniQrUrl, setMiniQrUrl] = useState<string>('');
  const token = selectedLink?.token ?? '';

  const shareUrl =
    token && typeof window !== 'undefined' ? `${window.location.origin}/s/${token}` : '';

  useEffect(() => {
    let active = true;
    if (!shareUrl) {
      setMiniQrUrl('');
      return;
    }
    void QRCode.toDataURL(shareUrl, {
      errorCorrectionLevel: 'M',
      width: 240,
      margin: 2,
      color: { dark: '#0F172A', light: '#FFFFFF' }
    })
      .then((url) => {
        if (active) setMiniQrUrl(url);
      })
      .catch(() => {
        if (active) setMiniQrUrl('');
      });
    return () => {
      active = false;
    };
  }, [shareUrl]);

  const handleQuickDownloadPng = async () => {
    if (!shareUrl || !selectedLink) return;
    try {
      const hiResUrl = await QRCode.toDataURL(shareUrl, {
        errorCorrectionLevel: 'H',
        width: 1024,
        margin: 2,
        color: { dark: '#0F172A', light: '#FFFFFF' }
      });
      const a = document.createElement('a');
      a.href = hiResUrl;
      a.download = `${target.title.replace(/[^a-z0-9-_]+/gi, '-').toLowerCase()}-qr.png`;
      a.click();
      notify.success('QR code PNG downloaded.');
    } catch {
      notify.error('Unable to export QR code PNG.');
    }
  };

  const accessSummary = !selectedLink
    ? 'Private — only visible to you'
    : selectedLink.accessMode === 'passcode'
      ? 'Passcode required to open'
      : selectedLink.accessMode === 'invite_only'
        ? `Invited emails only (${selectedLink.allowedEmails?.length ?? 0})`
        : selectedLink.accessMode === 'org_only'
          ? 'Organization members only'
          : 'Anyone with link can open';

  const permissionSummary = !selectedLink
    ? 'Publish to enable external access'
    : selectedLink.allowDownload && selectedLink.allowPrint
      ? 'Downloads & print allowed'
      : selectedLink.allowDownload
        ? 'Downloads allowed · Print off'
        : selectedLink.allowPrint
          ? 'Print allowed · Downloads off'
          : 'View-only (downloads & print off)';

  const expirySummary = !selectedLink
    ? 'No active share link yet'
    : selectedLink.expiresAt
      ? `Expires ${new Date(selectedLink.expiresAt).toLocaleDateString()}`
      : 'Never expires';

  const viewsSummary = selectedLink
    ? selectedLink.maxViews
      ? `${selectedLink.viewCount} / ${selectedLink.maxViews} views`
      : `${selectedLink.viewCount} ${selectedLink.viewCount === 1 ? 'view' : 'views'}`
    : null;

  const TargetIcon =
    target.type === 'collection' ? Folder : target.type === 'chapter' ? Layers : BookOpen;

  const readerHref = shareUrl || undefined;

  return (
    <aside className="hidden md:flex flex-col justify-between bg-[#F8FAFC] border-l border-[#E2E8F0] p-5 gap-4">
      <div className="space-y-4">
        {selectedLink && target.status !== 'draft' ? (
          <div className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-3.5 text-center space-y-2.5 shadow-2xs">
            <div className="flex items-center justify-between text-[11px] font-bold text-[#475569]">
              <span className="inline-flex items-center gap-1.5 text-[#0F172A]">
                <QrCode className="w-3.5 h-3.5 text-[#0145F2]" />
                Instant QR
              </span>
              <span className="truncate max-w-[110px] text-slate-400 font-medium">
                {selectedLink.label}
              </span>
            </div>

            <div className="mx-auto w-36 h-36 rounded-lg border border-slate-100 bg-[#FFFFFF] p-1.5 flex items-center justify-center">
              {miniQrUrl ? (
                <img
                  src={miniQrUrl}
                  alt={`QR code for ${target.title}`}
                  className="w-full h-full object-contain"
                />
              ) : (
                <div className="w-full h-full rounded bg-slate-100 animate-pulse" />
              )}
            </div>

            <div className="grid grid-cols-2 gap-1.5 pt-0.5">
              <button
                type="button"
                onClick={() => void handleQuickDownloadPng()}
                className="px-2.5 py-1.5 rounded-md border border-[#E2E8F0] bg-[#FFFFFF] hover:border-[#0145F2] text-[11px] font-bold text-[#0F172A] hover:text-[#0145F2] inline-flex items-center justify-center gap-1 transition"
              >
                <Download className="w-3 h-3" />
                <span>PNG</span>
              </button>
              <button
                type="button"
                onClick={onOpenQrTab}
                className="px-2.5 py-1.5 rounded-md bg-[#EEF3FF] hover:bg-[#D6E2FF]/70 text-[11px] font-bold text-[#0145F2] inline-flex items-center justify-center gap-1 transition"
              >
                <span>Customize</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-3.5 space-y-2.5 shadow-2xs">
            <div className="aspect-[16/10] w-full rounded-md bg-[#EDF1F5] border border-slate-100 flex items-center justify-center overflow-hidden">
              {target.coverUrl ? (
                <img
                  src={target.coverUrl}
                  alt={target.title}
                  className="w-full h-full object-contain"
                />
              ) : (
                <TargetIcon className="w-7 h-7 text-[#0145F2]" />
              )}
            </div>
            <div className="space-y-1">
              <p className="text-xs font-bold text-[#0F172A] line-clamp-2">{target.title}</p>
              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full">
                <Lock className="w-2.5 h-2.5" />
                {target.status === 'draft' ? 'Private — only visible to you' : 'Ready to share'}
              </span>
            </div>
          </div>
        )}

        {/* Live Access Summary Checklist */}
        <div className="space-y-2 pt-1">
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Access Summary
          </div>
          <ul className="space-y-2 text-[11px] text-[#475569]">
            <li className="flex items-start gap-2">
              <ShieldCheck className="w-3.5 h-3.5 text-[#0145F2] shrink-0 mt-0.5" />
              <span className="leading-snug">{accessSummary}</span>
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
              <span className="leading-snug">{permissionSummary}</span>
            </li>
            <li className="flex items-start gap-2">
              <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
              <span className="leading-snug tabular-nums">
                {expirySummary}
                {viewsSummary ? ` · ${viewsSummary}` : ''}
              </span>
            </li>
          </ul>
        </div>
      </div>

      {(onOpenReader || readerHref) && (
        <button
          type="button"
          onClick={() => {
            if (onOpenReader) {
              onOpenReader();
            } else if (readerHref) {
              window.open(readerHref, '_blank', 'noopener,noreferrer');
            }
          }}
          className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] hover:border-[#0145F2] text-xs font-bold text-[#0F172A] hover:text-[#0145F2] inline-flex items-center justify-center gap-1.5 transition"
        >
          <ExternalLink className="w-3.5 h-3.5" />
          <span>Open Reader</span>
        </button>
      )}
    </aside>
  );
};
