import React, { useRef } from 'react';
import { BookOpen, Check, Edit3, ExternalLink, Eye, Lock, MoreHorizontal, Share2, Trash2 } from 'lucide-react';
import type { Collection, Flipbook } from '../../types';
import { getVisibilityMeta } from '../../utils/flipbookVisibility';
import { TactileFolderIcon, getTactileColorSpec } from '../collections/TactileFolderIcon';
import { usePrefetchFlipbook } from '../../hooks/usePrefetchFlipbook';

export interface FlipbookTableProps {
  flipbooks: Flipbook[];
  canManage: (fb: Flipbook) => boolean;
  canDelete?: (fb: Flipbook) => boolean;
  canShare?: (fb: Flipbook) => boolean;
  selectionMode?: boolean;
  selectedIds?: Set<string>;
  activeMenuBookId?: string | null;
  folderById?: Map<string, Collection>;
  showFolderBadge?: boolean;
  onToggleSelect?: (id: string) => void;
  onOpenMenu: (fb: Flipbook, anchorEl?: HTMLElement | null) => void;
  onQuickPreview?: (fb: Flipbook) => void;
  onOpenReader: (fb: Flipbook) => void;
  onEdit: (fb: Flipbook) => void;
  onShare: (fb: Flipbook) => void;
  onDelete: (fb: Flipbook) => void;
  onSelectFolder?: (collectionId: string) => void;
}

export const FlipbookTable: React.FC<FlipbookTableProps> = React.memo(({
  flipbooks,
  canManage,
  canDelete,
  canShare,
  selectionMode = false,
  selectedIds,
  activeMenuBookId = null,
  folderById,
  showFolderBadge = false,
  onToggleSelect,
  onOpenMenu,
  onQuickPreview,
  onOpenReader,
  onEdit,
  onShare,
  onDelete,
  onSelectFolder
}) => {
  const menuButtonRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const { bindPrefetch } = usePrefetchFlipbook();
  return (
    <div className="bg-[#FFFFFF] rounded-lg border border-[#E2E8F0] shadow-card overflow-x-auto">
      <table className="w-full text-left text-xs text-[#0F172A] min-w-[720px]">
        <thead className="bg-[#EDF1F5] border-b border-slate-200/80 text-[#5A657D] font-bold uppercase tracking-wider text-[11px]">
          <tr>
            {selectionMode && <th className="w-10 px-4 py-3.5" />}
            <th className="sticky left-0 z-10 bg-[#EDF1F5] px-5 py-3.5 border-r border-slate-200/70">Publication</th>
            <th className="px-4 py-3.5">Status</th>
            <th className="px-4 py-3.5">Pages</th>
            <th className="px-4 py-3.5">Views</th>
            <th className="px-4 py-3.5">Updated</th>
            <th className="px-5 py-3.5 text-right">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200/75">
          {flipbooks.map((fb) => {
            const meta = getVisibilityMeta(fb);
            const VisIcon = meta.icon;
            const coverUrl = fb.thumbnailUrl || fb.pages[0]?.imageUrl;
            const editable = canManage(fb);
            const deletable = canDelete ? canDelete(fb) : editable;
            const shareable = canShare ? canShare(fb) : editable;
            const isSelected = Boolean(selectedIds?.has(fb.id));
            const viewsCount = fb.viewsCount ?? fb.views ?? 0;
            const folder = fb.collectionId && folderById ? folderById.get(fb.collectionId) : undefined;

            return (
              <tr
                key={fb.id}
                {...bindPrefetch(fb, 'all')}
                className="group hover:bg-[#E0E8FF]/25 transition"
              >
                {selectionMode && (
                  <td className="px-4 py-3.5">
                    <button
                      type="button"
                      onClick={() => onToggleSelect?.(fb.id)}
                      aria-label={`Select ${fb.title}`}
                      className={`w-5 h-5 rounded-lg border flex items-center justify-center transition ${
                        isSelected
                          ? 'bg-[#0145F2] border-[#0145F2] text-[#FFFFFF]'
                          : 'bg-[#FFFFFF] border-[#DCE3EC] text-transparent hover:border-[#0145F2]'
                      }`}
                    >
                      <Check className="w-3 h-3" />
                    </button>
                  </td>
                )}
                <td className="sticky left-0 z-10 bg-[#FFFFFF] group-hover:bg-[#EEF3FF] px-5 py-3.5 border-r border-[#DCE3EC]/60">
                  <div className="flex items-center gap-3">
                    {coverUrl ? (
                      <img
                        src={coverUrl}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        className="w-10 h-[52px] object-cover rounded-lg border border-[#DCE3EC] shrink-0"
                      />
                    ) : (
                      <div className="w-10 h-[52px] rounded-lg bg-[#E0E8FF] text-[#0145F2] flex items-center justify-center shrink-0">
                        <BookOpen className="w-4 h-4" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => (onQuickPreview ? onQuickPreview(fb) : onOpenReader(fb))}
                        title={fb.title}
                        className="font-bold text-sm text-[#0A1128] hover:text-[#0145F2] text-left truncate max-w-[200px] sm:max-w-[240px] block"
                      >
                        {fb.title}
                      </button>
                      <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                        {showFolderBadge && folder ? (
                          <button
                            type="button"
                            onClick={() => onSelectFolder?.(folder.id)}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#EDF1F5] hover:bg-[#E0E8FF] text-[10px] font-bold text-[#475569] hover:text-[#0145F2] transition"
                          >
                            <TactileFolderIcon color={folder.color} variant="mini" size={14} className="shrink-0" />
                            <span className="truncate max-w-[110px]">{folder.name}</span>
                          </button>
                        ) : null}
                        {fb.categories?.slice(0, 2).map((cat) => (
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
                        {fb.categories && fb.categories.length > 2 && (
                          <span className="text-[10px] font-bold text-[#5A657D]">+{fb.categories.length - 2}</span>
                        )}
                        <span className="text-[11px] text-[#5A657D] truncate max-w-[180px] sm:max-w-[220px]">
                          {fb.description || 'Interactive 3D flipbook publication.'}
                        </span>
                      </div>
                    </div>
                  </div>
                </td>
                <td className="px-4 py-3.5">
                  <div className="inline-flex items-center gap-1.5">
                    <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-lg inline-flex items-center gap-1 ${meta.chipClass}`}>
                      <VisIcon className="w-3 h-3" />
                      {meta.label}
                    </span>
                    {meta.hasPasscode && <Lock className="w-3 h-3 text-[#0A1128]" />}
                  </div>
                </td>
                <td className="px-4 py-3.5 font-semibold tabular-nums">{fb.pages.length}</td>
                <td className="px-4 py-3.5 font-bold tabular-nums">{viewsCount.toLocaleString()}</td>
                <td className="px-4 py-3.5 text-[#5A657D] tabular-nums">{new Date(fb.updatedAt).toLocaleDateString()}</td>
                <td className="px-5 py-3.5 text-right">
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => (onQuickPreview ? onQuickPreview(fb) : onOpenReader(fb))}
                      title="Quick Preview"
                      className="min-w-[40px] min-h-[40px] sm:min-w-0 sm:min-h-0 p-1.5 inline-flex items-center justify-center rounded-lg text-[#0145F2] hover:bg-[#E0E8FF] transition"
                    >
                      <Eye className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenReader(fb)}
                      title="Open Full Reader"
                      className="p-1.5 rounded-lg text-[#5A657D] hover:text-[#0145F2] hover:bg-[#E0E8FF] transition"
                    >
                      <ExternalLink className="w-4 h-4" />
                    </button>
                    {editable && (
                      <button
                        type="button"
                        onClick={() => onEdit(fb)}
                        title="Open Editor"
                        className="p-1.5 rounded-lg text-[#5A657D] hover:text-[#0145F2] hover:bg-[#E0E8FF] transition"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onShare(fb)}
                      aria-label={shareable ? `Share ${fb.title}` : `Share locked for ${fb.title}`}
                      title={shareable ? 'Share & QR' : 'Sharing locked on current plan'}
                      className={`relative p-1.5 rounded-lg transition ${
                        shareable
                          ? 'text-[#475569] hover:text-[#0145F2] hover:bg-[#E0E8FF]'
                          : 'text-[#94A3B8] cursor-not-allowed'
                      }`}
                    >
                      <Share2 className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
                      {!shareable && (
                        <Lock className="w-2.5 h-2.5 text-[#94A3B8] absolute -bottom-0.5 -right-0.5 bg-[#FFFFFF] rounded-full" strokeWidth={1.75} aria-hidden="true" />
                      )}
                    </button>
                    {deletable && (
                      <button
                        type="button"
                        onClick={() => onDelete(fb)}
                        title="Delete"
                        className="p-1.5 rounded-lg text-[#BE123C] hover:bg-[#FFF1F2] transition"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                    <button
                      ref={(el) => {
                        menuButtonRefs.current[fb.id] = el;
                      }}
                      type="button"
                      aria-haspopup="menu"
                      aria-expanded={activeMenuBookId === fb.id}
                      onClick={(e) => onOpenMenu(fb, e.currentTarget)}
                      title="More actions"
                      className={`p-1.5 rounded-lg transition active:scale-95 ${
                        activeMenuBookId === fb.id
                          ? 'bg-[#0145F2] text-[#FFFFFF]'
                          : 'text-[#5A657D] hover:text-[#0145F2] hover:bg-[#E0E8FF]'
                      }`}
                    >
                      <MoreHorizontal className="w-4 h-4" />
                    </button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
});
