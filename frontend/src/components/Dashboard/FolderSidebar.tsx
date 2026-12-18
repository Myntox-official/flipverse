import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, m } from 'motion/react';
import {
  ChevronDown,
  ChevronRight,
  Folder,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  Star,
  X
} from 'lucide-react';
import {
  AnimatedFolderPlusIcon,
  AnimatedInboxIcon,
  AnimatedLayersIcon,
  AnimatedPenLineIcon,
  AnimatedShareIcon,
  AnimatedTrashIcon
} from '../icons/animated';
import { TactileFolderIcon } from '../collections/TactileFolderIcon';
import { computeDropdownPosition } from '../ui/dropdownUtils';
import { DRAWER_SPRING } from '../../lib/motion';
import type { Collection } from '../../types';
import { getCollectionDotClass } from '../../utils/flipbookVisibility';

interface FolderNode extends Collection {
  children: FolderNode[];
}

function buildFolderTree(collections: Collection[], pinnedIds: Set<string>): FolderNode[] {
  const byId = new Map<string, FolderNode>();
  const valid = collections.filter((c) => Boolean(c.id));
  for (const c of valid) {
    byId.set(c.id, { ...c, name: c.name?.trim() || 'Untitled Folder', children: [] });
  }
  const roots: FolderNode[] = [];
  for (const node of byId.values()) {
    if (node.parentId && byId.has(node.parentId) && node.parentId !== node.id) {
      byId.get(node.parentId)!.children.push(node);
    } else {
      roots.push(node);
    }
  }
  const sortNodes = (list: FolderNode[]) => {
    list.sort((a, b) => {
      const aPinned = pinnedIds.has(a.id) ? 0 : 1;
      const bPinned = pinnedIds.has(b.id) ? 0 : 1;
      if (aPinned !== bPinned) return aPinned - bPinned;
      return a.name.localeCompare(b.name);
    });
    list.forEach((n) => sortNodes(n.children));
  };
  sortNodes(roots);
  return roots;
}

export interface FolderSidebarProps {
  collections: Collection[];
  collectionsLoading: boolean;
  activeCollectionId: string;
  totalBooksCount: number;
  unfiledBooksCount: number;
  pinnedIds?: Set<string>;
  canEdit: boolean;
  canShare: boolean;
  collapsed: boolean;
  mobileOpen: boolean;
  dragOverFolderId: string | null;
  onToggleCollapse: () => void;
  onCloseMobile: () => void;
  onSelectCollection: (id: string) => void;
  onDragOverFolder: (id: string | null) => void;
  onDropOnFolder: (ebookId: string, targetCollectionId: string | null) => void;
  onOpenCreateFolder: (parentId?: string | null) => void;
  onOpenCustomizeFolder: (col: Collection) => void;
  onTogglePinFolder?: (colId: string) => void;
  onDeleteFolder: (col: Collection) => Promise<void>;
  onShareFolder: (col: Collection) => void;
}

export const FolderSidebar: React.FC<FolderSidebarProps> = ({
  collections,
  collectionsLoading,
  activeCollectionId,
  totalBooksCount,
  unfiledBooksCount,
  pinnedIds = new Set<string>(),
  canEdit,
  canShare,
  collapsed,
  mobileOpen,
  dragOverFolderId,
  onToggleCollapse,
  onCloseMobile,
  onSelectCollection,
  onDragOverFolder,
  onDropOnFolder,
  onOpenCreateFolder,
  onOpenCustomizeFolder,
  onTogglePinFolder,
  onDeleteFolder,
  onShareFolder
}) => {
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [menuState, setMenuState] = useState<{ node: FolderNode; anchorEl: HTMLElement } | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuState) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (menuState.anchorEl.contains(target) || menuRef.current?.contains(target)) return;
      setMenuState(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuState(null);
    };
    const onScrollOrResize = () => setMenuState(null);
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onScrollOrResize);
    window.addEventListener('scroll', onScrollOrResize, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('scroll', onScrollOrResize, true);
    };
  }, [menuState]);

  const tree = useMemo(() => buildFolderTree(collections, pinnedIds), [collections, pinnedIds]);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const renderTree = (nodes: FolderNode[], level = 0) =>
    nodes.map((node) => {
      const hasChildren = node.children.length > 0;
      const isExpanded = expandedIds.has(node.id) || node.children.some((c) => c.id === activeCollectionId);
      const isActive = activeCollectionId === node.id;
      const isDropTarget = dragOverFolderId === node.id;
      const isMenuOpen = menuState?.node.id === node.id;
      const isPinned = pinnedIds.has(node.id);
      const hasActions = canEdit || canShare;

      if (collapsed) {
        return (
          <button
            key={node.id}
            type="button"
            title={`${node.name} (${node.bookCount})`}
            onClick={() => onSelectCollection(node.id)}
            onDragOver={(e) => {
              if (!canEdit) return;
              e.preventDefault();
              onDragOverFolder(node.id);
            }}
            onDragLeave={() => onDragOverFolder(null)}
            onDrop={(e) => {
              e.preventDefault();
              onDragOverFolder(null);
              const id = e.dataTransfer.getData('application/x-flipverse-ebook-id');
              if (id && canEdit) onDropOnFolder(id, node.id);
            }}
            className={`w-10 h-10 mx-auto rounded-lg flex items-center justify-center border transition ${
              isDropTarget
                ? 'border-[#0145F2] ring-2 ring-[#0145F2]/30 bg-[#EEF3FF]'
                : isActive
                  ? 'bg-[#0145F2]/[0.09] ring-1 ring-[#0145F2]/25 border-transparent'
                  : 'bg-[#FFFFFF] border-transparent hover:bg-[#EDF1F5]'
            }`}
          >
            <TactileFolderIcon color={node.color} variant="mini" size={20} />
          </button>
        );
      }

      return (
        <div key={node.id} className="space-y-0.5">
          <div
            onDragOver={(e) => {
              if (!canEdit) return;
              e.preventDefault();
              onDragOverFolder(node.id);
            }}
            onDragLeave={() => onDragOverFolder(null)}
            onDrop={(e) => {
              e.preventDefault();
              onDragOverFolder(null);
              const id = e.dataTransfer.getData('application/x-flipverse-ebook-id');
              if (id && canEdit) onDropOnFolder(id, node.id);
            }}
            style={{ paddingLeft: `${level * 12 + 8}px` }}
            className={`group relative flex items-center gap-1.5 pr-2.5 py-2 rounded-lg text-xs transition border ${
              isDropTarget
                ? 'border-[#0145F2] ring-2 ring-[#0145F2]/30 bg-[#EEF3FF] text-[#0145F2] font-semibold'
                : isActive
                  ? 'bg-[#0145F2]/[0.09] text-[#0145F2] font-semibold ring-1 ring-[#0145F2]/20 border-transparent before:absolute before:left-0 before:inset-y-1.5 before:w-[3px] before:rounded-r-full before:bg-[#0145F2]'
                  : 'border-transparent text-[#0F172A] font-medium hover:bg-[#EDF1F5]'
            }`}
          >
            {hasChildren ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleExpand(node.id);
                }}
                aria-label={isExpanded ? `Collapse ${node.name}` : `Expand ${node.name}`}
                className="p-0.5 rounded text-[#5A657D] hover:text-[#0F172A] shrink-0"
              >
                {isExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
              </button>
            ) : (
              <span className="w-4 shrink-0" />
            )}

            <button
              type="button"
              onClick={() => {
                onSelectCollection(node.id);
                onCloseMobile();
              }}
              className="flex-1 min-w-0 flex items-center gap-2 text-left"
            >
              <TactileFolderIcon color={node.color} variant="mini" size={20} className="shrink-0" />
              <span className="truncate">{node.name}</span>
              {isPinned && (
                <Star className="w-3 h-3 text-amber-500 fill-amber-400 shrink-0" aria-label="Pinned folder" />
              )}
            </button>

            <div className="w-7 flex items-center justify-end shrink-0">
              <span
                className={`tabular-nums text-[11px] font-semibold ${
                  hasActions ? 'group-hover:hidden group-focus-within:hidden' : ''
                } ${isMenuOpen ? 'hidden' : ''} ${isActive ? 'text-[#0145F2]' : 'text-[#5A657D]'}`}
              >
                {node.bookCount}
              </span>

              {hasActions && (
                <button
                  type="button"
                  aria-label={`Folder options for ${node.name}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    const el = e.currentTarget;
                    setMenuState((prev) => (prev?.node.id === node.id ? null : { node, anchorEl: el }));
                  }}
                  className={`${
                    isMenuOpen ? 'inline-flex' : 'hidden group-hover:inline-flex group-focus-within:inline-flex'
                  } p-1 rounded-md text-[#475569] hover:text-[#0145F2] hover:bg-[#FFFFFF] transition`}
                >
                  <MoreHorizontal className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {hasChildren && isExpanded && <div className="space-y-0.5">{renderTree(node.children, level + 1)}</div>}
        </div>
      );
    });

  const panelBody = (
    <div className="flex flex-col">
      <div className={`flex items-center ${collapsed ? 'justify-center' : 'justify-between'} px-3 py-2.5 border-b border-[#E2E8F0]`}>
        {!collapsed && (
          <div className="flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-wider text-[#475569]">
            <Folder className="w-3.5 h-3.5 text-[#0145F2]" />
            <span>Folders</span>
          </div>
        )}
        <div className="flex items-center gap-1">
          {!collapsed && canEdit && (
            <button
              type="button"
              onClick={() => onOpenCreateFolder(null)}
              aria-label="New folder"
              title="New folder"
              className="p-1.5 rounded-lg text-[#0145F2] hover:bg-[#EEF3FF] transition"
            >
              <AnimatedFolderPlusIcon size={16} />
            </button>
          )}
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={collapsed ? 'Expand folder rail' : 'Collapse folder rail'}
            title={collapsed ? 'Expand folders' : 'Collapse folders'}
            className="hidden lg:inline-flex p-1.5 rounded-lg text-[#5A657D] hover:text-[#0F172A] hover:bg-[#EDF1F5] transition"
          >
            {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close folders drawer"
            className="lg:hidden p-1.5 rounded-lg text-[#5A657D] hover:text-[#0F172A]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="p-2 space-y-0.5">
        <button
          type="button"
          title={`All Ebooks (${totalBooksCount})`}
          onClick={() => {
            onSelectCollection('all');
            onCloseMobile();
          }}
          className={`relative w-full flex items-center ${collapsed ? 'justify-center px-0' : 'gap-2.5 px-2.5 pr-2.5'} py-2 rounded-lg text-xs transition ${
            activeCollectionId === 'all'
              ? 'bg-[#0145F2]/[0.09] text-[#0145F2] font-semibold ring-1 ring-[#0145F2]/20 before:absolute before:left-0 before:inset-y-1.5 before:w-[3px] before:rounded-r-full before:bg-[#0145F2]'
              : 'text-[#0F172A] font-medium hover:bg-[#EDF1F5]'
          }`}
        >
          <AnimatedLayersIcon size={16} className="shrink-0" />
          {!collapsed && (
            <>
              <span className="truncate flex-1 text-left">All Ebooks</span>
              <span className={`w-7 text-right tabular-nums text-[11px] font-semibold ${activeCollectionId === 'all' ? 'text-[#0145F2]' : 'text-[#5A657D]'}`}>
                {totalBooksCount}
              </span>
            </>
          )}
        </button>

        <button
          type="button"
          title={`Unfiled (${unfiledBooksCount})`}
          onClick={() => {
            onSelectCollection('unfiled');
            onCloseMobile();
          }}
          onDragOver={(e) => {
            if (!canEdit) return;
            e.preventDefault();
            onDragOverFolder('unfiled');
          }}
          onDragLeave={() => onDragOverFolder(null)}
          onDrop={(e) => {
            e.preventDefault();
            onDragOverFolder(null);
            const id = e.dataTransfer.getData('application/x-flipverse-ebook-id');
            if (id && canEdit) onDropOnFolder(id, null);
          }}
          className={`relative w-full flex items-center ${collapsed ? 'justify-center px-0' : 'gap-2.5 px-2.5 pr-2.5'} py-2 rounded-lg text-xs border transition ${
            dragOverFolderId === 'unfiled'
              ? 'border-[#0145F2] ring-2 ring-[#0145F2]/30 bg-[#EEF3FF] text-[#0145F2] font-semibold'
              : activeCollectionId === 'unfiled'
                ? 'bg-[#0145F2]/[0.09] text-[#0145F2] font-semibold ring-1 ring-[#0145F2]/20 border-transparent before:absolute before:left-0 before:inset-y-1.5 before:w-[3px] before:rounded-r-full before:bg-[#0145F2]'
                : 'border-transparent text-[#0F172A] font-medium hover:bg-[#EDF1F5]'
          }`}
        >
          <AnimatedInboxIcon size={16} className="shrink-0" />
          {!collapsed && (
            <>
              <span className="truncate flex-1 text-left">Unfiled</span>
              <span className={`w-7 text-right tabular-nums text-[11px] font-semibold ${activeCollectionId === 'unfiled' ? 'text-[#0145F2]' : 'text-[#5A657D]'}`}>
                {unfiledBooksCount}
              </span>
            </>
          )}
        </button>

        <div className="pt-2 mt-2 border-t border-[#E2E8F0]/80 space-y-0.5">
          {collectionsLoading && collections.length === 0 ? (
            !collapsed && (
              <div role="status" aria-busy="true" className="space-y-1.5 px-2 py-1">
                <span className="sr-only">Loading folders...</span>
                <div className="h-7 rounded-lg fv-shimmer" />
                <div className="h-7 w-4/5 rounded-lg fv-shimmer" />
                <div className="h-7 w-3/5 rounded-lg fv-shimmer" />
              </div>
            )
          ) : tree.length === 0 ? (
            !collapsed && (
              <div className="px-2.5 py-2.5 text-[11px] text-[#5A657D]">
                No folders yet.
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => onOpenCreateFolder(null)}
                    className="block mt-1 font-bold text-[#0145F2] hover:underline"
                  >
                    + Create your first folder
                  </button>
                )}
              </div>
            )
          ) : (
            renderTree(tree)
          )}
        </div>
      </div>

      {!collapsed && (
        <div className="px-3 py-2 border-t border-[#E2E8F0]/80 bg-[#F8FAFC] rounded-b-lg flex items-center justify-between text-[11px] text-[#5A657D] tabular-nums">
          <span>{collections.length} {collections.length === 1 ? 'folder' : 'folders'}</span>
          <span>{totalBooksCount} {totalBooksCount === 1 ? 'ebook' : 'ebooks'}</span>
        </div>
      )}
    </div>
  );

  const menuPortal =
    menuState && typeof document !== 'undefined'
      ? (() => {
          const rect = menuState.anchorEl.getBoundingClientRect();
          const coords = computeDropdownPosition(
            {
              top: rect.top,
              left: rect.left,
              right: rect.right,
              bottom: rect.bottom,
              width: rect.width,
              height: rect.height
            },
            { width: window.innerWidth, height: window.innerHeight },
            { estimatedHeight: 220, minWidth: 204, align: 'right', gap: 6, maxAllowedHeight: 300 }
          );
          const node = menuState.node;
          const isPinned = pinnedIds.has(node.id);
          return createPortal(
            <div
              ref={menuRef}
              style={{ position: 'fixed', top: coords.top, left: coords.left, width: 204, zIndex: 90 }}
              className="rounded-lg bg-[#FFFFFF] border border-[#E2E8F0] shadow-popover overflow-hidden text-xs text-[#0F172A]"
            >
              <div className="px-3 py-2 bg-[#F8FAFC] border-b border-[#E2E8F0] flex items-center gap-2">
                <TactileFolderIcon color={node.color} variant="mini" size={16} className="shrink-0" />
                <span className="font-bold truncate flex-1">{node.name}</span>
                <span className="text-[10px] text-[#5A657D] tabular-nums">{node.bookCount}</span>
              </div>
              <div className="py-1">
                {canEdit && node.depth < 3 && (
                  <button
                    type="button"
                    onClick={() => {
                      setMenuState(null);
                      onOpenCreateFolder(node.id);
                    }}
                    className="w-full px-3 py-2 text-left hover:bg-[#EDF1F5] flex items-center gap-2 font-medium"
                  >
                    <AnimatedFolderPlusIcon size={14} className="text-[#0145F2]" />
                    <span>New subfolder</span>
                  </button>
                )}
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => {
                      setMenuState(null);
                      onOpenCustomizeFolder(node);
                    }}
                    className="w-full px-3 py-2 text-left hover:bg-[#EDF1F5] flex items-center gap-2 font-medium"
                  >
                    <AnimatedPenLineIcon size={14} className="text-[#475569]" />
                    <span>Customize folder</span>
                  </button>
                )}
                {onTogglePinFolder && (
                  <button
                    type="button"
                    onClick={() => {
                      setMenuState(null);
                      onTogglePinFolder(node.id);
                    }}
                    className="w-full px-3 py-2 text-left hover:bg-[#EDF1F5] flex items-center gap-2 font-medium"
                  >
                    <Star className={`w-3.5 h-3.5 ${isPinned ? 'text-amber-500 fill-amber-400' : 'text-[#475569]'}`} />
                    <span>{isPinned ? 'Unpin from top' : 'Pin to top'}</span>
                  </button>
                )}
                {canShare && (
                  <button
                    type="button"
                    onClick={() => {
                      setMenuState(null);
                      onShareFolder(node);
                    }}
                    className="w-full px-3 py-2 text-left hover:bg-[#EDF1F5] flex items-center gap-2 font-medium"
                  >
                    <AnimatedShareIcon size={14} className="text-[#0145F2]" />
                    <span>Share folder</span>
                  </button>
                )}
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => {
                      setMenuState(null);
                      void onDeleteFolder(node);
                    }}
                    className="w-full px-3 py-2 text-left hover:bg-[#FFF1F2] text-[#BE123C] flex items-center gap-2 font-medium"
                  >
                    <AnimatedTrashIcon size={14} />
                    <span>Delete folder</span>
                  </button>
                )}
              </div>
            </div>,
            document.body
          );
        })()
      : null;

  return (
    <>
      <aside
        className={`hidden lg:block shrink-0 h-fit max-h-[calc(100vh-6.5rem)] overflow-y-auto lg:sticky lg:top-20 bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg shadow-[0_6px_20px_rgb(15,23,42,0.03)] transition-all duration-200 ${
          collapsed ? 'w-14' : 'w-64'
        }`}
      >
        {panelBody}
      </aside>

      <AnimatePresence>
        {mobileOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <m.button
              type="button"
              aria-label="Close folders drawer"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="fixed inset-0 bg-slate-900/30 backdrop-blur-[1px]"
              onClick={onCloseMobile}
            />
            <m.aside
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={DRAWER_SPRING}
              className="relative w-72 max-w-[85vw] bg-[#FFFFFF] border-r border-[#E2E8F0] h-full overflow-y-auto shadow-2xl z-10"
            >
              {panelBody}
            </m.aside>
          </div>
        )}
      </AnimatePresence>

      {menuPortal}
    </>
  );
};
