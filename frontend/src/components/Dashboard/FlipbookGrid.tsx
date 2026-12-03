import React, { useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  Eye,
  Globe,
  Link2,
  Lock,
  MoreHorizontal,
  Shield
} from 'lucide-react';
import type { Flipbook } from '../../types';
import { PagePeelCorner } from '../InteractiveBook/PagePeelCorner';

export type GridDensity = 'compact' | 'large';

export interface FlipbookGridProps {
  flipbooks: Flipbook[];
  density?: GridDensity;
  selectionMode?: boolean;
  canDrag?: boolean;
  selectedIds?: Set<string>;
  activeMenuBookId?: string | null;
  onToggleSelect?: (id: string) => void;
  onOpenMenu: (fb: Flipbook, anchorEl?: HTMLElement | null) => void;
  onOpenReader: (fb: Flipbook) => void;
}

export function getVisibilityMeta(fb: Flipbook) {
  const vis = fb.visibility || (fb.status === 'draft' ? 'private' : 'public');
  const hasPasscode = Boolean(fb.hasPassword || fb.passwordProtected || fb.status === 'password');
  if (vis === 'public') {
    return { label: 'Published', hasPasscode, icon: Globe, chipClass: 'bg-[#EEF3FF] text-[#0145F2] border border-[#D6E2FF]' };
  }
  if (vis === 'unlisted') {
    return { label: 'Unlisted', hasPasscode, icon: Link2, chipClass: 'bg-[#FFFFFF] text-[#0145F2] border border-slate-200/80' };
  }
  if (vis === 'restricted') {
    return { label: 'Restricted', hasPasscode, icon: Shield, chipClass: 'bg-[#0145F2] text-[#FFFFFF]' };
  }
  return { label: 'Draft', hasPasscode, icon: Lock, chipClass: 'bg-[#EDF1F5] text-[#475569] border border-slate-200/80' };
}

export const FlipbookGrid: React.FC<FlipbookGridProps> = ({
  flipbooks,
  density = 'compact',
  selectionMode = false,
  canDrag = false,
  selectedIds,
  activeMenuBookId = null,
  onToggleSelect,
  onOpenMenu,
  onOpenReader
}) => {
  const [hoveredCardId, setHoveredCardId] = useState<string | null>(null);
  const menuButtonRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const gridClasses =
    density === 'large'
      ? 'grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-6'
      : 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-5';

  return (
    <div className={gridClasses}>
      {flipbooks.map((fb) => {
        const meta = getVisibilityMeta(fb);
        const VisIcon = meta.icon;
        const coverUrl = fb.thumbnailUrl || fb.pages[0]?.imageUrl;
        const isSelected = Boolean(selectedIds?.has(fb.id));
        const isMenuOpen = activeMenuBookId === fb.id;
        const viewsCount = fb.viewsCount ?? fb.views ?? 0;

        const handleCardClick = () => {
          if (selectionMode && onToggleSelect) {
            onToggleSelect(fb.id);
            return;
          }
          onOpenMenu(fb, menuButtonRefs.current[fb.id] ?? null);
        };

        return (
          <article
            key={fb.id}
            draggable={canDrag}
            onDragStart={(e) => {
              if (!canDrag) return;
              e.dataTransfer.setData('application/x-flipverse-ebook-id', fb.id);
              e.dataTransfer.effectAllowed = 'move';
            }}
            onMouseEnter={() => setHoveredCardId(fb.id)}
            onMouseLeave={() => setHoveredCardId(null)}
            className={`group bg-[#FFFFFF] rounded-lg border shadow-[0_8px_24px_rgb(15,23,42,0.04)] hover:shadow-[0_14px_34px_rgba(1,69,242,0.08)] transition-all duration-200 overflow-hidden flex flex-col justify-between ${
              isSelected ? 'border-[#0145F2] ring-2 ring-[#0145F2]/25' : 'border-slate-200/80 hover:border-[#0145F2]/35'
            }`}
          >
            <div
              onClick={handleCardClick}
              className="relative m-3 mb-0 rounded-lg bg-[#EDF1F5] aspect-[16/11] flex items-center justify-center overflow-hidden cursor-pointer p-4 border border-slate-200/80"
            >
              {coverUrl ? (
                <img
                  src={coverUrl}
                  alt={fb.title}
                  loading="lazy"
                  decoding="async"
                  crossOrigin="anonymous"
                  className="h-full object-contain rounded-lg shadow-[0_8px_20px_rgba(15,23,42,0.14)] transition-transform duration-300 group-hover:scale-[1.03]"
                />
              ) : (
                <div className="w-28 h-40 rounded-lg bg-[#0145F2] text-[#FFFFFF] flex flex-col items-center justify-center p-4 shadow-[0_10px_24px_rgba(1,69,242,0.28)]">
                  <BookOpen className="w-7 h-7 mb-2" />
                  <span className="text-[11px] font-bold text-center line-clamp-2">{fb.title}</span>
                </div>
              )}

              <div className="absolute top-2.5 left-2.5 flex flex-wrap items-center gap-1.5">
                {selectionMode && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleSelect?.(fb.id);
                    }}
                    aria-label={`Select ${fb.title}`}
                    className={`w-6 h-6 rounded-lg border flex items-center justify-center transition ${
                      isSelected
                        ? 'bg-[#0145F2] border-[#0145F2] text-[#FFFFFF]'
                        : 'bg-[#FFFFFF]/95 border-slate-200 text-transparent hover:border-[#0145F2]'
                    }`}
                  >
                    <Check className="w-3.5 h-3.5" />
                  </button>
                )}
                <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-lg inline-flex items-center gap-1 ${meta.chipClass}`}>
                  <VisIcon className="w-3 h-3" />
                  <span>{meta.label}</span>
                </span>
                {meta.hasPasscode && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-lg bg-[#0F172A] text-[#FFFFFF] inline-flex items-center gap-1">
                    <Lock className="w-2.5 h-2.5" />
                  </span>
                )}
              </div>

              <button
                ref={(el) => {
                  menuButtonRefs.current[fb.id] = el;
                }}
                type="button"
                aria-haspopup="menu"
                aria-expanded={isMenuOpen}
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenMenu(fb, e.currentTarget);
                }}
                aria-label={`Open actions for ${fb.title}`}
                className={`absolute top-2.5 right-2.5 w-8 h-8 rounded-lg border flex items-center justify-center shadow-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2] active:scale-95 ${
                  isMenuOpen
                    ? 'bg-[#0145F2] text-[#FFFFFF] border-[#0145F2]'
                    : 'bg-[#FFFFFF]/95 hover:bg-[#0145F2] text-[#0F172A] hover:text-[#FFFFFF] border-slate-200/80'
                }`}
              >
                <MoreHorizontal className="w-4 h-4" />
              </button>

              <div className="absolute bottom-2.5 left-2.5 flex items-center gap-1.5">
                <div className="bg-[#FFFFFF]/95 border border-slate-200/80 text-[#0F172A] text-[10px] font-bold px-2 py-0.5 rounded-lg tabular-nums">
                  {fb.pages.length} {fb.pages.length === 1 ? 'pg' : 'pgs'}
                </div>

                <div
                  title={`${viewsCount.toLocaleString()} views`}
                  className="bg-[#FFFFFF]/95 border border-slate-200/80 text-[#0F172A] text-[10px] font-bold px-2 py-0.5 rounded-lg inline-flex items-center gap-1 shadow-xs tabular-nums"
                >
                  <Eye className="w-3 h-3 text-[#0145F2]" />
                  <span>{viewsCount.toLocaleString()}</span>
                </div>
              </div>

              <PagePeelCorner
                side="right"
                isCover={false}
                ariaLabel={`Preview ${fb.title}`}
                onActivate={() => onOpenReader(fb)}
                cardHovered={hoveredCardId === fb.id}
                cornerRadiusPx={8}
              />
            </div>

            <div className="p-4 flex items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <h3
                  onClick={handleCardClick}
                  title={fb.title}
                  className="font-display font-extrabold text-sm text-[#0F172A] hover:text-[#0145F2] cursor-pointer truncate transition"
                >
                  {fb.title}
                </h3>
                <p className="text-[11px] text-[#64748B] mt-0.5 tabular-nums">
                  Updated {new Date(fb.updatedAt).toLocaleDateString()}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onOpenReader(fb)}
                className="shrink-0 px-3 py-1.5 rounded-lg bg-[#EEF3FF] hover:bg-[#0145F2] border border-[#D6E2FF] text-[#0145F2] hover:text-[#FFFFFF] text-xs font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2]"
              >
                Preview
              </button>
            </div>
          </article>
        );
      })}
    </div>
  );
};
