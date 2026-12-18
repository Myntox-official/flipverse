import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Copy, Download, Link2, Printer, QrCode } from 'lucide-react';
import { notify } from '../../feedback/notify';
import { FlipverseSelect } from '../../ui/FlipverseSelect';
import type { ShareLinkDTO, ShareTarget } from '../types';

interface QrStudioTabProps {
  target: ShareTarget;
  links: ShareLinkDTO[];
  selectedLink: ShareLinkDTO | null;
  onSelectLinkId: (id: string) => void;
  onQuickCreate: () => Promise<void>;
  creating: boolean;
}

const QR_COLORS = [
  { id: 'ink', label: 'Deep Ink', hex: '#0F172A' },
  { id: 'blue', label: 'Electric Blue', hex: '#0145F2' },
  { id: 'slate', label: 'Neutral Slate', hex: '#334155' }
] as const;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export const QrStudioTab: React.FC<QrStudioTabProps> = ({
  target,
  links,
  selectedLink,
  onSelectLinkId,
  onQuickCreate,
  creating
}) => {
  const [fgColor, setFgColor] = useState<string>('#0F172A');
  const [showBadge, setShowBadge] = useState<boolean>(true);
  const [caption, setCaption] = useState<string>(`Scan to read "${target.title}"`);
  const [pngUrl, setPngUrl] = useState<string | null>(null);
  const [svgMarkup, setSvgMarkup] = useState<string>('');

  const shareUrl =
    selectedLink && typeof window !== 'undefined'
      ? `${window.location.origin}/s/${selectedLink.token}`
      : '';

  useEffect(() => {
    setCaption(`Scan to read "${target.title}"`);
  }, [target.title]);

  useEffect(() => {
    if (!shareUrl) {
      setPngUrl(null);
      setSvgMarkup('');
      return;
    }
    const opts = {
      width: 1024,
      margin: 2,
      errorCorrectionLevel: showBadge ? ('H' as const) : ('M' as const),
      color: { dark: fgColor, light: '#FFFFFF' }
    };
    void QRCode.toDataURL(shareUrl, opts)
      .then((u) => setPngUrl(u))
      .catch(() => setPngUrl(null));
    void QRCode.toString(shareUrl, { ...opts, type: 'svg' })
      .then((s) => setSvgMarkup(s))
      .catch(() => setSvgMarkup(''));
  }, [fgColor, shareUrl, showBadge]);

  if (!selectedLink) {
    return (
      <div className="p-6 rounded-lg border border-dashed border-[#E2E8F0] bg-[#F8FAFC] text-center space-y-3">
        <div className="w-10 h-10 mx-auto rounded-lg bg-[#EEF3FF] text-[#0145F2] flex items-center justify-center">
          <QrCode className="w-5 h-5" />
        </div>
        <div className="space-y-1">
          <p className="text-sm font-bold text-[#0F172A]">Create a secure link first</p>
          <p className="text-xs text-[#475569] max-w-sm mx-auto">
            Every QR code is bound strictly to an active, revocable <code className="font-mono">/s/</code> share token so it never breaks.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void onQuickCreate()}
          disabled={creating}
          className="px-4 py-2 rounded-lg bg-[#0145F2] hover:bg-[#0035C0] disabled:opacity-50 text-[#FFFFFF] text-xs font-bold shadow-sm transition"
        >
          {creating ? 'Generating…' : 'Create Link & QR Code'}
        </button>
      </div>
    );
  }

  const handleDownloadPng = () => {
    if (!pngUrl) return;
    const a = document.createElement('a');
    a.href = pngUrl;
    a.download = `${target.title.replace(/[^a-z0-9-_]+/gi, '-').toLowerCase()}-qr.png`;
    a.click();
    notify.success('High-res PNG QR code downloaded.');
  };

  const handleDownloadSvg = () => {
    if (!svgMarkup) return;
    const blob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${target.title.replace(/[^a-z0-9-_]+/gi, '-').toLowerCase()}-qr.svg`;
    a.click();
    URL.revokeObjectURL(url);
    notify.success('Vector SVG QR code downloaded.');
  };

  const handleCopyImage = async () => {
    if (!pngUrl || typeof ClipboardItem === 'undefined') {
      await navigator.clipboard.writeText(shareUrl);
      notify.success('Share URL copied to clipboard.');
      return;
    }
    try {
      const resp = await fetch(pngUrl);
      const blob = await resp.blob();
      await navigator.clipboard.write([new ClipboardItem({ [blob.type]: blob })]);
      notify.success('QR image copied to clipboard.');
    } catch {
      await navigator.clipboard.writeText(shareUrl);
      notify.success('Share URL copied to clipboard.');
    }
  };

  const handlePrintCard = () => {
    if (!pngUrl) return;
    const win = window.open('', '_blank', 'width=640,height=760');
    if (!win) return;
    win.opener = null;
    const safeTitle = escapeHtml(target.title);
    const safeCaption = escapeHtml(caption);
    const safeShareUrl = escapeHtml(shareUrl);
    const safePngUrl = escapeHtml(pngUrl);
    win.document.write(
      `<!doctype html><html><head><title>${safeTitle} QR</title><style>body{font-family:'DM Sans',system-ui,sans-serif;display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:100vh;margin:0;color:#0F172A}img{width:280px;height:280px;border:1px solid #E2E8F0;border-radius:6px;padding:12px}p{margin-top:14px;font-weight:700;font-size:15px}small{color:#5A657D;font-size:12px;margin-top:4px}</style></head><body><img src="${safePngUrl}" alt="QR Code"/><p>${safeCaption}</p><small>${safeShareUrl}</small><script>window.onload=function(){window.print()}</script></body></html>`
    );
    win.document.close();
  };

  return (
    <div className="space-y-4">
      {links.length > 1 && (
        <div>
          <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
            Bound Share Link
          </label>
          <FlipverseSelect
            size="sm"
            value={selectedLink.id}
            onChange={onSelectLinkId}
            searchable={links.length > 5}
            ariaLabel="Bound Share Link"
            options={links.map((l) => ({
              value: l.id,
              label: l.label,
              description: `/s/${l.token.slice(0, 12)}…`,
              icon: <Link2 className="h-3.5 w-3.5" />
            }))}
          />
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-[210px_1fr] gap-4 items-center p-4 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC]">
        <div className="relative mx-auto w-48 h-48 rounded-lg bg-[#FFFFFF] border border-[#E2E8F0] p-2.5 flex items-center justify-center shadow-sm">
          {pngUrl ? (
            <img src={pngUrl} alt="Scannable Share QR Code" className="w-full h-full object-contain" />
          ) : (
            <div className="w-full h-full rounded fv-shimmer" />
          )}
          {showBadge && pngUrl && (
            <div
              aria-hidden="true"
              className="absolute w-9 h-9 rounded-lg bg-[#FFFFFF] border border-[#E2E8F0] shadow-sm flex items-center justify-center"
            >
              <div className="w-6 h-6 rounded-md bg-[#0145F2] text-[#FFFFFF] flex items-center justify-center font-extrabold text-[11px]">
                F
              </div>
            </div>
          )}
        </div>

        <div className="space-y-3">
          <div>
            <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
              QR Foreground Color
            </span>
            <div className="flex items-center gap-2">
              {QR_COLORS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setFgColor(c.hex)}
                  aria-label={c.label}
                  className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1.5 transition ${
                    fgColor === c.hex
                      ? 'border-[#0145F2] bg-[#EEF3FF] text-[#0145F2]'
                      : 'border-[#E2E8F0] bg-[#FFFFFF] text-[#475569] hover:border-slate-300'
                  }`}
                >
                  <span className="w-3 h-3 rounded-full" style={{ backgroundColor: c.hex }} />
                  <span>{c.label}</span>
                </button>
              ))}
            </div>
          </div>

          <label className="flex items-center justify-between text-xs font-semibold text-[#0F172A] cursor-pointer">
            <span>Center Flipverse logo badge</span>
            <input
              type="checkbox"
              checked={showBadge}
              onChange={(e) => setShowBadge(e.target.checked)}
              className="rounded border-slate-300 text-[#0145F2] focus:ring-[#0145F2]"
            />
          </label>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Print Card Caption
            </label>
            <input
              type="text"
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              maxLength={90}
              className="w-full px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-xs text-[#0F172A] focus:outline-none focus:border-[#0145F2]"
            />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <button
          type="button"
          onClick={handleDownloadPng}
          className="px-3 py-2 rounded-lg bg-[#0145F2] hover:bg-[#0035C0] text-[#FFFFFF] text-xs font-bold inline-flex items-center justify-center gap-1.5 transition"
        >
          <Download className="w-3.5 h-3.5" />
          <span>PNG (1024px)</span>
        </button>
        <button
          type="button"
          onClick={handleDownloadSvg}
          className="px-3 py-2 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] hover:bg-[#F8FAFC] text-xs font-bold text-[#0F172A] inline-flex items-center justify-center gap-1.5 transition"
        >
          <Download className="w-3.5 h-3.5 text-[#0145F2]" />
          <span>SVG Vector</span>
        </button>
        <button
          type="button"
          onClick={() => void handleCopyImage()}
          className="px-3 py-2 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] hover:bg-[#F8FAFC] text-xs font-bold text-[#0F172A] inline-flex items-center justify-center gap-1.5 transition"
        >
          <Copy className="w-3.5 h-3.5 text-[#0145F2]" />
          <span>Copy QR</span>
        </button>
        <button
          type="button"
          onClick={handlePrintCard}
          className="px-3 py-2 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] hover:bg-[#F8FAFC] text-xs font-bold text-[#0F172A] inline-flex items-center justify-center gap-1.5 transition"
        >
          <Printer className="w-3.5 h-3.5 text-[#0145F2]" />
          <span>Print Card</span>
        </button>
      </div>
    </div>
  );
};
