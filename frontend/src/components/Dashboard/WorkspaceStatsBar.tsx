import React from 'react';
import { BarChart3, ShieldCheck } from 'lucide-react';
import { AnimatedBookOpenIcon, AnimatedLinkIcon } from '../icons/animated';
import { useAnimatedIconRef } from '../icons/types';
import { Flipbook } from '../../types';
import { getCanonicalPublishStatus } from '../../utils/flipbookStatus';

export interface WorkspaceStatsBarProps {
  flipbooks: Flipbook[];
}

const KpiCard: React.FC<{
  label: string;
  value: string;
  hint: string;
  renderIcon: (ref: React.RefObject<import('../icons/types').AnimatedIconHandle>) => React.ReactNode;
}> = ({ label, value, hint, renderIcon }) => {
  const { iconRef, parentHandlers } = useAnimatedIconRef();
  return (
    <div
      {...parentHandlers}
      className="bg-[#FFFFFF] border border-slate-200/80 hover:border-[#0145F2]/30 rounded-lg p-3.5 sm:p-4 shadow-[0_6px_24px_rgb(15,23,42,0.04)] transition-colors flex items-start justify-between gap-3"
    >
      <div className="min-w-0 space-y-1">
        <div className="text-[11px] font-bold uppercase tracking-wider text-[#64748B] truncate">
          {label}
        </div>
        <div className="text-2xl sm:text-[26px] font-extrabold text-[#0F172A] font-display tabular-nums leading-tight">
          {value}
        </div>
        <div className="text-[11px] text-[#475569] truncate">{hint}</div>
      </div>
      <div className="w-10 h-10 rounded-lg bg-[#0145F2]/10 border border-[#D6E2FF] text-[#0145F2] flex items-center justify-center shrink-0">
        {renderIcon(iconRef)}
      </div>
    </div>
  );
};

export const WorkspaceStatsBar: React.FC<WorkspaceStatsBarProps> = ({ flipbooks }) => {
  const totalBooks = flipbooks.length;
  let publishedBooks = 0;
  let unlistedBooks = 0;
  let draftBooks = 0;
  for (const fb of flipbooks) {
    const s = getCanonicalPublishStatus(fb);
    if (s === 'published') publishedBooks++;
    else if (s === 'unlisted') unlistedBooks++;
    else draftBooks++;
  }
  const totalViews = flipbooks.reduce((sum, fb) => sum + (fb.viewsCount ?? fb.views ?? 0), 0);
  const activeShareLinks = flipbooks.reduce(
    (sum, fb) => sum + (typeof fb.activeShareLinksCount === 'number' ? fb.activeShareLinksCount : fb.defaultShareToken ? 1 : 0),
    0
  );
  const protectedBooks = flipbooks.filter(
    (fb) =>
      Boolean(fb.hasPassword || fb.status === 'password') ||
      fb.visibility === 'restricted' ||
      fb.visibility === 'private'
  ).length;

  const statusParts = [`${publishedBooks} published`];
  if (unlistedBooks > 0) statusParts.push(`${unlistedBooks} unlisted`);
  statusParts.push(`${draftBooks} draft`);

  const cards = [
    {
      label: 'Total Flipbooks',
      value: totalBooks.toLocaleString(),
      hint: statusParts.join(' · '),
      renderIcon: (ref: React.RefObject<import('../icons/types').AnimatedIconHandle>) => (
        <AnimatedBookOpenIcon ref={ref} size={18} strokeWidth={1.75} />
      )
    },
    {
      label: 'Total Views',
      value: totalViews.toLocaleString(),
      hint: 'Cumulative reader opens',
      renderIcon: () => <BarChart3 size={18} strokeWidth={1.75} aria-hidden="true" />
    },
    {
      label: 'Active Share Links / QR',
      value: activeShareLinks.toLocaleString(),
      hint: 'Short links & QR endpoints',
      renderIcon: (ref: React.RefObject<import('../icons/types').AnimatedIconHandle>) => (
        <AnimatedLinkIcon ref={ref} size={18} strokeWidth={1.75} />
      )
    },
    {
      label: 'Protected Books',
      value: protectedBooks.toLocaleString(),
      hint: 'Passcode or restricted access',
      renderIcon: () => <ShieldCheck size={18} strokeWidth={1.75} aria-hidden="true" />
    }
  ];

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
      {cards.map((card) => (
        <KpiCard key={card.label} {...card} />
      ))}
    </div>
  );
};
