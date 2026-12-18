import React, { useState } from 'react';
import {
  BookOpen,
  Check,
  Edit3,
  ExternalLink,
  Eye,
  Lock,
  MoreHorizontal
} from 'lucide-react';
import type { Collection, Flipbook } from '../../types';
import { PagePeelCorner } from '../InteractiveBook/PagePeelCorner';
import { TactileFolderIcon, getTactileColorSpec } from '../collections/TactileFolderIcon';
import { usePrefetchFlipbook } from '../../hooks/usePrefetchFlipbook';
import { getVisibilityMeta } from '../../utils/flipbookVisibility';

export type GridDensity = 'compact' | 'large';

export interface FlipbookGridProps {
  flipbooks: Flipbook[];
  density?: GridDensity;
  selectionMode?: boolean;
  canDrag?: boolean;
  selectedIds?: Set<string>;
  activeMenuBookId?: string | null;
  folderById?: Map<string, Collection>;
  showFolderBadge?: boolean;
  canManage?: (fb: Flipbook) => boolean;
  onToggleSelect?: (id: string) => void;
  onOpenMenu: (fb: Flipbook, anchorEl?: HTMLElement | null) => void;
  onQuickPreview?: (fb: Flipbook) => void;
  onOpenReader: (fb: Flipbook) => void;
  onEdit?: (fb: Flipbook) => void;
  onSelectFolder?: (collectionId: string) => void;
}

interface FlipbookGridCardProps {
  fb: Flipbook;
  isCompact: boolean;
  selectionMode: boolean;
  canDrag: boolean;
  isSelected: boolean;
  isMenuOpen: boolean;
  folder?: Collection;
  showFolderBadge: boolean;
  editable: boolean;
  onToggleSelect?: (id: string) => void;
  onOpenMenu: (fb: Flipbook, anchorEl?: HTMLElement | null) => void;
  onQuickPreview?: (fb: Flipbook) => void;
  onOpenReader: (fb: Flipbook) => void;
  onEdit?: (fb: Flipbook) => void;
  onSelectFolder?: (collectionId: string) => void;
}

interface FlipbookCardCoverProps {
  fb: Flipbook;
  coverUrl?: string;
  isCompact: boolean;
  selectionMode: boolean;
  isSelected: boolean;
  isMenuOpen: boolean;
  editable: boolean;
  cardHovered: boolean;
  meta: ReturnType<typeof getVisibilityMeta>;
  viewsCount: number;
  pageCount: number;
  onCardClick: () => void;
  onToggleSelect?: (id: string) => void;
  onOpenMenu: (fb: Flipbook, anchorEl?: HTMLElement | null) => void;
  onTriggerPreview: () => void;
  onOpenReader: (fb: Flipbook) => void;
  onEdit?: (fb: Flipbook) => void;
}

const FlipbookCardCover: React.FC<FlipbookCardCoverProps> = ({
  fb,
  coverUrl,
  isCompact,
  selectionMode,
  isSelected,
  isMenuOpen,
  editable,
  cardHovered,
  meta,
  viewsCount,
  pageCount,
  onCardClick,
  onToggleSelect,
  onOpenMenu,
  onTriggerPreview,
  onOpenReader,
  onEdit
}) => {
  const VisIcon = meta.icon;
  return (
    <div
      onClick={onCardClick}
      className={`relative ${isCompact ? 'm-2.5 mb-0 aspect-[4/5] p-3' : 'm-3 mb-0 aspect-[3/4] p-4'} rounded-lg bg-[#EDF1F5] flex items-center justify-center overflow-hidden cursor-pointer border border-[#E2E8F0]`}
    >
      {coverUrl ? (
        <div className="relative h-full w-auto max-w-full flex items-center justify-center">
          <img
            src={coverUrl}
            alt={fb.title}
            loading="lazy"
            decoding="async"
            crossOrigin="anonymous"
            className="h-full w-auto object-contain rounded-lg shadow-[0_10px_24px_rgba(15,23,42,0.16)] transition-transform duration-300 group-hover:scale-[1.03]"
          />
          <div className="pointer-events-none absolute inset-y-0 left-0 w-3 rounded-l-lg bg-gradient-to-r from-slate-900/15 via-slate-900/5 to-transparent" />
        </div>
      ) : (
        <div className="w-28 h-40 rounded-lg bg-[#0145F2] text-[#FFFFFF] flex flex-col items-center justify-center p-4 shadow-[0_10px_24px_rgba(1,69,242,0.28)] relative overflow-hidden">
          <div className="pointer-events-none absolute inset-y-0 left-0 w-2.5 bg-black/15" />
          <BookOpen className="w-7 h-7 mb-2" />
          <span className="text-[11px] font-bold text-center line-clamp-2">{fb.title}</span>
        </div>
      )}

      <div className="absolute top-2 left-2 flex flex-wrap items-center gap-1">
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
        {!isCompact && (
          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-lg inline-flex items-center gap-1 ${meta.chipClass}`}>
            <VisIcon className="w-3 h-3" />
            <span>{meta.label}</span>
          </span>
        )}
        {meta.hasPasscode && (
          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-lg bg-[#0F172A] text-[#FFFFFF] inline-flex items-center">
            <Lock className="w-2.5 h-2.5" />
          </span>
        )}
      </div>

      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={isMenuOpen}
        onClick={(e) => {
          e.stopPropagation();
          onOpenMenu(fb, e.currentTarget);
        }}
        aria-label={`Open actions for ${fb.title}`}
        className={`absolute top-2 right-2 w-7 h-7 rounded-lg border flex items-center justify-center shadow-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2] active:scale-95 ${
          isMenuOpen
            ? 'bg-[#0145F2] text-[#FFFFFF] border-[#0145F2]'
            : 'bg-[#FFFFFF]/95 hover:bg-[#0145F2] text-[#0F172A] hover:text-[#FFFFFF] border-[#E2E8F0]'
        }`}
      >
        <MoreHorizontal className="w-4 h-4" />
      </button>

      {!isCompact && (
        <div className="hidden md:flex absolute inset-x-2.5 bottom-9 justify-center gap-1.5 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 translate-y-1 group-hover:translate-y-0 group-focus-within:translate-y-0 transition-all duration-150 pointer-events-none group-hover:pointer-events-auto group-focus-within:pointer-events-auto">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onTriggerPreview();
            }}
            className="px-2.5 py-1.5 rounded-lg bg-[#FFFFFF]/95 hover:bg-[#0145F2] text-[#0F172A] hover:text-[#FFFFFF] border border-[#E2E8F0] shadow-md text-[11px] font-bold inline-flex items-center gap-1 transition"
          >
            <Eye className="w-3 h-3" />
            <span>Preview</span>
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenReader(fb);
            }}
            className="px-2.5 py-1.5 rounded-lg bg-[#FFFFFF]/95 hover:bg-[#0145F2] text-[#0F172A] hover:text-[#FFFFFF] border border-[#E2E8F0] shadow-md text-[11px] font-bold inline-flex items-center gap-1 transition"
          >
            <ExternalLink className="w-3 h-3" />
            <span>Read</span>
          </button>
          {editable && onEdit && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onEdit(fb);
              }}
              className="px-2.5 py-1.5 rounded-lg bg-[#FFFFFF]/95 hover:bg-[#0145F2] text-[#0F172A] hover:text-[#FFFFFF] border border-[#E2E8F0] shadow-md text-[11px] font-bold inline-flex items-center gap-1 transition"
            >
              <Edit3 className="w-3 h-3" />
              <span>Edit</span>
            </button>
          )}
        </div>
      )}

      <div className="absolute bottom-2 left-2 flex items-center gap-1">
        <div className="bg-[#FFFFFF]/95 border border-[#E2E8F0] text-[#0F172A] text-[10px] font-bold px-1.5 py-0.5 rounded-lg tabular-nums">
          {pageCount} {pageCount === 1 ? 'pg' : 'pgs'}
        </div>
        {!isCompact && (
          <div
            title={`${viewsCount.toLocaleString()} views`}
            className="bg-[#FFFFFF]/95 border border-[#E2E8F0] text-[#0F172A] text-[10px] font-bold px-1.5 py-0.5 rounded-lg inline-flex items-center gap-1 tabular-nums"
          >
            <Eye className="w-3 h-3 text-[#0145F2]" />
            <span>{viewsCount.toLocaleString()}</span>
          </div>
        )}
      </div>

      {!isCompact && (
        <PagePeelCorner
          side="right"
          isCover={false}
          ariaLabel={`Preview ${fb.title}`}
          onActivate={onTriggerPreview}
          cardHovered={cardHovered}
          cornerRadiusPx={8}
        />
      )}
    </div>
  );
};

interface FlipbookCardBodyProps {
  fb: Flipbook;
  isCompact: boolean;
  folder?: Collection;
  showFolderBadge: boolean;
  editable: boolean;
  meta: ReturnType<typeof getVisibilityMeta>;
  onCardClick: () => void;
  onTriggerPreview: () => void;
  onOpenReader: (fb: Flipbook) => void;
  onEdit?: (fb: Flipbook) => void;
  onSelectFolder?: (collectionId: string) => void;
}

const STATUS_DOT_CLASSES: Record<string, string> = {
  Published: 'bg-[#0145F2]',
  Unlisted: 'bg-amber-500'
};

const FlipbookCardTags: React.FC<{
  folder?: Collection;
  showFolderBadge: boolean;
  categories?: Flipbook['categories'];
  onSelectFolder?: (collectionId: string) => void;
}> = ({ folder, showFolderBadge, categories, onSelectFolder }) => {
  const visibleFolder = showFolderBadge ? folder : undefined;
  const cats = categories ?? [];
  if (!visibleFolder && cats.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-1">
      {visibleFolder && (
        <button
          type="button"
          onClick={() => onSelectFolder?.(visibleFolder.id)}
          className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-[#EDF1F5] hover:bg-[#E0E8FF] text-[10px] font-bold text-[#475569] hover:text-[#0145F2] transition max-w-full"
        >
          <TactileFolderIcon color={visibleFolder.color} variant="mini" size={14} className="shrink-0" />
          <span className="truncate">{visibleFolder.name}</span>
        </button>
      )}
      {cats.slice(0, 2).map((cat) => (
        <span
          key={cat.id}
          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#F8FAFC] border border-[#E2E8F0] text-[10px] font-semibold text-[#475569]"
        >
          <span
            className="w-1.5 h-1.5 rounded-full shrink-0"
            style={{ backgroundColor: getTactileColorSpec(cat.color).swatch }}
          />
          <span className="truncate max-w-[76px]">{cat.name}</span>
        </span>
      ))}
      {cats.length > 2 && <span className="text-[10px] font-bold text-[#5A657D]">+{cats.length - 2}</span>}
    </div>
  );
};

const FlipbookCardBody: React.FC<FlipbookCardBodyProps> = ({
  fb,
  isCompact,
  folder,
  showFolderBadge,
  editable,
  meta,
  onCardClick,
  onTriggerPreview,
  onOpenReader,
  onEdit,
  onSelectFolder
}) => {
  const statusDotClass = STATUS_DOT_CLASSES[meta.label] ?? 'bg-slate-400';
  const showEditAction = Boolean(editable && onEdit);
  const secondaryAction = () => (showEditAction && onEdit ? onEdit(fb) : onOpenReader(fb));

  return (
    <div className={`${isCompact ? 'p-3' : 'p-3.5'} space-y-2`}>
      <div className="min-w-0">
        <h3
          onClick={onCardClick}
          title={fb.title}
          className={`font-display font-extrabold text-[#0F172A] hover:text-[#0145F2] cursor-pointer transition ${
            isCompact ? 'text-xs truncate' : 'text-sm line-clamp-2 leading-snug'
          }`}
        >
          {fb.title}
        </h3>
        <div className="flex items-center gap-2 mt-1 text-[11px] text-[#5A657D] tabular-nums">
          {isCompact && (
            <span className="inline-flex items-center gap-1 font-semibold text-[#475569]">
              <span className={`w-1.5 h-1.5 rounded-full ${statusDotClass}`} />
              {meta.label}
            </span>
          )}
          <span className="truncate">Updated {new Date(fb.updatedAt).toLocaleDateString()}</span>
        </div>
      </div>

      <FlipbookCardTags
        folder={folder}
        showFolderBadge={showFolderBadge}
        categories={fb.categories}
        onSelectFolder={onSelectFolder}
      />

      <div className="flex items-center gap-2 pt-0.5">
        <button
          type="button"
          onClick={onTriggerPreview}
          className="flex-1 px-2.5 py-1.5 rounded-lg bg-[#EEF3FF] hover:bg-[#0145F2] active:scale-[0.98] border border-[#D6E2FF] text-[#0145F2] hover:text-[#FFFFFF] text-xs font-bold transition-[background-color,color,transform] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2]"
        >
          Preview
        </button>
        {!isCompact && (
          <button
            type="button"
            onClick={secondaryAction}
            className="px-2.5 py-1.5 rounded-lg bg-[#FFFFFF] hover:bg-[#EDF1F5] active:scale-[0.98] border border-[#E2E8F0] hover:border-[#94A3B8] text-[#0F172A] text-xs font-bold transition-[background-color,border-color,transform] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2]"
          >
            {showEditAction ? 'Edit' : 'Open'}
          </button>
        )}
      </div>
    </div>
  );
};

const FlipbookGridCard: React.FC<FlipbookGridCardProps> = React.memo(({
  fb,
  isCompact,
  selectionMode,
  canDrag,
  isSelected,
  isMenuOpen,
  folder,
  showFolderBadge,
  editable,
  onToggleSelect,
  onOpenMenu,
  onQuickPreview,
  onOpenReader,
  onEdit,
  onSelectFolder
}) => {
  const [cardHovered, setCardHovered] = useState(false);
  const { bindPrefetch } = usePrefetchFlipbook();
  const meta = getVisibilityMeta(fb);
  const coverUrl = fb.thumbnailUrl || fb.pages[0]?.imageUrl;
  const viewsCount = fb.viewsCount ?? fb.views ?? 0;
  const pageCount = fb.pages.length;
  const triggerPreview = () => (onQuickPreview ? onQuickPreview(fb) : onOpenReader(fb));

  const handleCardClick = () => {
    if (selectionMode && onToggleSelect) {
      onToggleSelect(fb.id);
      return;
    }
    triggerPreview();
  };

  const hoverPrefetch = bindPrefetch(fb, 'all');

  return (
    <article
      draggable={canDrag}
      onDragStart={(e) => {
        if (!canDrag) return;
        e.dataTransfer.setData('application/x-flipverse-ebook-id', fb.id);
        e.dataTransfer.effectAllowed = 'move';
      }}
      onMouseEnter={() => {
        setCardHovered(true);
        hoverPrefetch.onMouseEnter();
      }}
      onMouseLeave={() => {
        setCardHovered(false);
        hoverPrefetch.onMouseLeave();
      }}
      onFocus={hoverPrefetch.onFocus}
      onBlur={hoverPrefetch.onBlur}
      className={`group bg-[#FFFFFF] rounded-lg border shadow-card hover:shadow-popover hover:-translate-y-0.5 transition-[border-color,box-shadow,transform] duration-200 ease-out overflow-hidden flex flex-col justify-between ${
        isSelected ? 'border-[#0145F2] ring-2 ring-[#0145F2]/25' : 'border-[#E2E8F0] hover:border-[#0145F2]/40'
      }`}
    >
      <FlipbookCardCover
        fb={fb}
        coverUrl={coverUrl}
        isCompact={isCompact}
        selectionMode={selectionMode}
        isSelected={isSelected}
        isMenuOpen={isMenuOpen}
        editable={editable}
        cardHovered={cardHovered}
        meta={meta}
        viewsCount={viewsCount}
        pageCount={pageCount}
        onCardClick={handleCardClick}
        onToggleSelect={onToggleSelect}
        onOpenMenu={onOpenMenu}
        onTriggerPreview={triggerPreview}
        onOpenReader={onOpenReader}
        onEdit={onEdit}
      />

      <FlipbookCardBody
        fb={fb}
        isCompact={isCompact}
        folder={folder}
        showFolderBadge={showFolderBadge}
        editable={editable}
        meta={meta}
        onCardClick={handleCardClick}
        onTriggerPreview={triggerPreview}
        onOpenReader={onOpenReader}
        onEdit={onEdit}
        onSelectFolder={onSelectFolder}
      />
    </article>
  );
});

export const FlipbookGrid: React.FC<FlipbookGridProps> = React.memo(({
  flipbooks,
  density = 'large',
  selectionMode = false,
  canDrag = false,
  selectedIds,
  activeMenuBookId = null,
  folderById,
  showFolderBadge = false,
  canManage,
  onToggleSelect,
  onOpenMenu,
  onQuickPreview,
  onOpenReader,
  onEdit,
  onSelectFolder
}) => {
  const isCompact = density === 'compact';
  const gridClasses = isCompact
    ? 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4'
    : 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5';

  return (
    <div className={gridClasses}>
      {flipbooks.map((fb) => (
        <FlipbookGridCard
          key={fb.id}
          fb={fb}
          isCompact={isCompact}
          selectionMode={selectionMode}
          canDrag={canDrag}
          isSelected={Boolean(selectedIds?.has(fb.id))}
          isMenuOpen={activeMenuBookId === fb.id}
          folder={fb.collectionId && folderById ? folderById.get(fb.collectionId) : undefined}
          showFolderBadge={showFolderBadge}
          editable={canManage ? canManage(fb) : false}
          onToggleSelect={onToggleSelect}
          onOpenMenu={onOpenMenu}
          onQuickPreview={onQuickPreview}
          onOpenReader={onOpenReader}
          onEdit={onEdit}
          onSelectFolder={onSelectFolder}
        />
      ))}
    </div>
  );
});
