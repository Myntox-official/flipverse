import React, { useMemo, useState } from 'react';
import { Code2, Lock } from 'lucide-react';
import { AnimatedCheckIcon, AnimatedLinkIcon } from '../../icons/animated';
import { useAnimatedIcon } from '../../icons/motion-icon-kit';
import { notify } from '../../feedback/notify';
import { Toggle } from '../../ui/Toggle';
import type { ShareLinkDTO, ShareTarget, UpdateShareInput } from '../types';

interface EmbedTabProps {
  target: ShareTarget;
  selectedLink: ShareLinkDTO | null;
  isEnterprise: boolean;
  onUpdateLink: (linkId: string, patch: UpdateShareInput) => Promise<unknown>;
  onQuickCreate: () => Promise<void>;
  onOpenPricing?: () => void;
  creating: boolean;
}

const SIZE_PRESETS = [
  { id: 'responsive', label: 'Responsive 16:10', style: 'width:100%;aspect-ratio:16/10;', w: '100%', h: '560' },
  { id: 'compact', label: 'Compact 640×420', style: '', w: '640', h: '420' },
  { id: 'full', label: 'Full 100% × 680px', style: 'width:100%;height:680px;', w: '100%', h: '680' }
] as const;

export const EmbedTab: React.FC<EmbedTabProps> = ({
  target,
  selectedLink,
  isEnterprise,
  onUpdateLink,
  onQuickCreate,
  onOpenPricing,
  creating
}) => {
  const [preset, setPreset] = useState<'responsive' | 'compact' | 'full'>('responsive');
  const [originsDraft, setOriginsDraft] = useState(
    (selectedLink?.allowedEmbedOrigins || []).join(', ')
  );
  const [copied, setCopied] = useState(false);
  const { iconRef, bindParent } = useAnimatedIcon();

  const embedUrl =
    selectedLink && typeof window !== 'undefined'
      ? `${window.location.origin}/s/${selectedLink.token}?embed=1`
      : '';

  const iframeCode = useMemo(() => {
    if (!embedUrl) return '';
    const p = SIZE_PRESETS.find((s) => s.id === preset) ?? SIZE_PRESETS[0];
    return `<iframe src="${embedUrl}" title="${target.title.replace(/"/g, '&quot;')}" width="${p.w}" height="${p.h}" style="border:0;border-radius:10px;${p.style}" allow="fullscreen" loading="lazy" referrerpolicy="no-referrer"></iframe>`;
  }, [embedUrl, preset, target.title]);

  if (target.status === 'draft') {
    return (
      <div className="p-5 rounded-lg border border-amber-200 bg-amber-50 text-xs text-amber-900">
        Publish this ebook before embedding it on external websites.
      </div>
    );
  }

  if (!selectedLink) {
    return (
      <div className="p-6 rounded-lg border border-dashed border-[#E2E8F0] bg-[#F8FAFC] text-center space-y-3">
        <div className="w-10 h-10 mx-auto rounded-lg bg-[#EEF3FF] text-[#0145F2] flex items-center justify-center">
          <Code2 className="w-5 h-5" />
        </div>
        <div className="space-y-1">
          <p className="text-sm font-bold text-[#0F172A]">Create a link to generate an embed code</p>
          <p className="text-xs text-[#475569]">
            Embed iframes strictly bind to an active <code className="font-mono">/s/</code> share token and honor your download/print restrictions.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void onQuickCreate()}
          disabled={creating}
          className="px-4 py-2 rounded-lg bg-[#0145F2] hover:bg-[#0037C8] text-[#FFFFFF] text-xs font-bold transition"
        >
          {creating ? 'Generating…' : 'Create Embeddable Link'}
        </button>
      </div>
    );
  }

  const handleToggleEmbed = async (enabled: boolean) => {
    try {
      await onUpdateLink(selectedLink.id, { allowEmbed: enabled });
      notify.success(enabled ? 'Embedding enabled for this share link.' : 'Embedding disabled.');
    } catch (err: unknown) {
      notify.error(err instanceof Error ? err.message : 'Unable to update embed permission.');
    }
  };

  const handleSaveOrigins = async () => {
    const origins = originsDraft
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    try {
      await onUpdateLink(selectedLink.id, { allowedEmbedOrigins: origins });
      notify.success('Allowed embed origins saved and enforced via CSP frame-ancestors.');
    } catch (err: unknown) {
      notify.error(err instanceof Error ? err.message : 'Unable to save embed origins.');
    }
  };

  const handleCopyEmbed = async () => {
    await navigator.clipboard.writeText(iframeCode);
    setCopied(true);
    notify.success('Embed iframe snippet copied.');
    window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="space-y-4">
      <div className="p-3 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] flex items-center justify-between gap-3">
        <div>
          <p className="text-xs font-bold text-[#0F172A]">Allow iframe embedding</p>
          <p className="text-[11px] text-[#64748B]">
            Emits <code className="font-mono">Content-Security-Policy: frame-ancestors</code> headers cleanly.
          </p>
        </div>
        <Toggle
          ariaLabel="Allow iframe embedding"
          checked={selectedLink.allowEmbed}
          onChange={(v) => void handleToggleEmbed(v)}
        />
      </div>

      {selectedLink.allowEmbed && (
        <>
          <div className="flex flex-wrap gap-1.5">
            {SIZE_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPreset(p.id)}
                className={`px-3 py-1.5 rounded-lg border text-xs font-semibold transition ${
                  preset === p.id
                    ? 'border-[#0145F2] bg-[#EEF3FF] text-[#0145F2]'
                    : 'border-[#E2E8F0] bg-[#FFFFFF] text-[#475569] hover:border-slate-300'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="relative">
            <pre className="p-3 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] text-[11px] font-mono text-[#0F172A] overflow-x-auto whitespace-pre-wrap break-all">
              {iframeCode}
            </pre>
            <div className="mt-2 flex justify-end">
              <button
                type="button"
                {...bindParent}
                onClick={() => void handleCopyEmbed()}
                className="px-3.5 py-2 rounded-lg bg-[#0145F2] hover:bg-[#0037C8] text-[#FFFFFF] text-xs font-bold inline-flex items-center gap-1.5 transition"
              >
                {copied ? <AnimatedCheckIcon ref={iconRef} size={14} active /> : <AnimatedLinkIcon ref={iconRef} size={14} />}
                <span>{copied ? 'Copied Embed Code' : 'Copy Embed Code'}</span>
              </button>
            </div>
          </div>

          <div className="p-3 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[#0F172A]">Allowed Embed Domains (Optional)</span>
              {!isEnterprise && (
                <button
                  type="button"
                  onClick={onOpenPricing}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 hover:bg-[#EEF3FF] text-[10px] font-bold text-slate-600 hover:text-[#0145F2]"
                >
                  <Lock className="w-2.5 h-2.5" /> Enterprise
                </button>
              )}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                disabled={!isEnterprise}
                value={originsDraft}
                onChange={(e) => setOriginsDraft(e.target.value)}
                placeholder="https://docs.company.com, https://portal.acme.com"
                className="flex-1 px-3 py-1.5 rounded-lg border border-[#E2E8F0] disabled:bg-slate-50 text-xs text-[#0F172A] focus:outline-none focus:border-[#0145F2]"
              />
              {isEnterprise && (
                <button
                  type="button"
                  onClick={() => void handleSaveOrigins()}
                  className="px-3 py-1.5 rounded-lg border border-[#E2E8F0] hover:border-[#0145F2] text-xs font-bold text-[#0F172A] hover:text-[#0145F2]"
                >
                  Save
                </button>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
