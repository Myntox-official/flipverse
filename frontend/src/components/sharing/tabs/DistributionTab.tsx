import React from 'react';
import { BookOpen, ExternalLink, Info, Mail, Share2 } from 'lucide-react';
import { notify } from '../../feedback/notify';
import type { ShareLinkDTO, ShareTarget } from '../types';
import { ShareAccessPill } from '../components/ShareAccessPill';

interface DistributionTabProps {
  target: ShareTarget;
  selectedLink: ShareLinkDTO | null;
  onQuickCreate: () => Promise<void>;
  creating: boolean;
}

export const DistributionTab: React.FC<DistributionTabProps> = ({
  target,
  selectedLink,
  onQuickCreate,
  creating
}) => {
  if (!selectedLink) {
    return (
      <div className="p-6 rounded-lg border border-dashed border-[#E2E8F0] bg-[#F8FAFC] text-center space-y-3">
        <div className="w-10 h-10 mx-auto rounded-lg bg-[#EEF3FF] text-[#0145F2] flex items-center justify-center">
          <Share2 className="w-5 h-5" />
        </div>
        <div className="space-y-1">
          <p className="text-sm font-bold text-[#0F172A]">Generate a share link to post on social</p>
          <p className="text-xs text-[#475569]">
            Create a share link first so recipients open cleanly with rich preview metadata.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void onQuickCreate()}
          disabled={creating}
          className="px-4 py-2 rounded-lg bg-[#0145F2] hover:bg-[#0035C0] text-[#FFFFFF] text-xs font-bold transition"
        >
          {creating ? 'Generating…' : 'Create Share Link'}
        </button>
      </div>
    );
  }

  const shareUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/s/${selectedLink.token}` : '';
  const isRestricted = selectedLink.accessMode !== 'public';
  const encodedUrl = encodeURIComponent(shareUrl);
  const encodedTitle = encodeURIComponent(target.title);

  const openSocial = (href: string) => {
    window.open(href, '_blank', 'noopener,noreferrer');
    notify.info('Opened share composer.');
  };

  return (
    <div className="space-y-4">
      {isRestricted && (
        <div className="p-3 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] flex items-start gap-2.5 text-xs text-amber-900">
          <Info className="w-4 h-4 shrink-0 text-[#B45309] mt-0.5" />
          <span>
            This link is access-restricted (<strong>{selectedLink.accessMode.replace('_', ' ')}</strong>). Public social sharing is disabled to prevent unintended exposure — only recipients with your passcode or invite can open it.
          </span>
        </div>
      )}

      {/* Link Preview Card */}
      <div className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] overflow-hidden flex items-stretch">
        <div className="w-24 sm:w-28 bg-[#EDF1F5] border-r border-[#E2E8F0] shrink-0 flex items-center justify-center overflow-hidden">
          {target.coverUrl ? (
            <img src={target.coverUrl} alt={target.title} className="w-full h-full object-cover" />
          ) : (
            <BookOpen className="w-6 h-6 text-[#94A3B8]" />
          )}
        </div>
        <div className="p-3.5 min-w-0 flex-1 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#5A657D]">
              {typeof window !== 'undefined' ? window.location.host : 'flipverse.app'}
            </span>
            <ShareAccessPill mode={selectedLink.accessMode} />
          </div>
          <p className="text-sm font-bold text-[#0F172A] truncate">{target.title}</p>
          <p className="text-[11px] font-mono text-slate-500 truncate">/s/{selectedLink.token}</p>
        </div>
      </div>

      {/* Distribution Buttons */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <a
          href={`mailto:?subject=${encodedTitle}&body=${encodeURIComponent(`Read "${target.title}": ${shareUrl}`)}`}
          className="px-3 py-2.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] hover:border-[#0145F2] hover:bg-[#EEF3FF] text-xs font-bold text-[#0F172A] hover:text-[#0145F2] inline-flex items-center justify-center gap-1.5 transition"
        >
          <Mail className="w-3.5 h-3.5" />
          <span>Email</span>
        </a>

        <button
          type="button"
          disabled={isRestricted}
          onClick={() => openSocial(`https://wa.me/?text=${encodedTitle}%20${encodedUrl}`)}
          className="px-3 py-2.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] hover:border-[#0145F2] hover:bg-[#EEF3FF] disabled:opacity-45 disabled:hover:bg-[#FFFFFF] disabled:hover:border-[#E2E8F0] text-xs font-bold text-[#0F172A] inline-flex items-center justify-center gap-1.5 transition"
        >
          <ExternalLink className="w-3.5 h-3.5" />
          <span>WhatsApp</span>
        </button>

        <button
          type="button"
          disabled={isRestricted}
          onClick={() => openSocial(`https://www.linkedin.com/sharing/share-offsite/?url=${encodedUrl}`)}
          className="px-3 py-2.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] hover:border-[#0145F2] hover:bg-[#EEF3FF] disabled:opacity-45 disabled:hover:bg-[#FFFFFF] disabled:hover:border-[#E2E8F0] text-xs font-bold text-[#0F172A] inline-flex items-center justify-center gap-1.5 transition"
        >
          <ExternalLink className="w-3.5 h-3.5" />
          <span>LinkedIn</span>
        </button>

        <button
          type="button"
          disabled={isRestricted}
          onClick={() => openSocial(`https://twitter.com/intent/tweet?text=${encodedTitle}&url=${encodedUrl}`)}
          className="px-3 py-2.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] hover:border-[#0145F2] hover:bg-[#EEF3FF] disabled:opacity-45 disabled:hover:bg-[#FFFFFF] disabled:hover:border-[#E2E8F0] text-xs font-bold text-[#0F172A] inline-flex items-center justify-center gap-1.5 transition"
        >
          <ExternalLink className="w-3.5 h-3.5" />
          <span>X / Twitter</span>
        </button>
      </div>
    </div>
  );
};
