import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { computeDropdownPosition } from '../ui/dropdownUtils';
import {
  ChevronDown,
  ChevronRight,
  Folder,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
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
import type { Collection, CollectionColor } from '../../types';

export const COLLECTION_COLORS: CollectionColor[] = ['blue', 'emerald', 'amber', 'rose', 'teal', 'slate'];

export function getCollectionDotClass(color?: CollectionColor | string): string {
  switch (color) {
    case 'emerald':
      return 'bg-emerald-500';
    case 'amber':
      return 'bg-amber-500';
    case 'rose':
      return 'bg-rose-500';
    case 'teal':
      return 'bg-teal-500';
    case 'slate':
      return 'bg-slate-400';
    case 'blue':
    default:
      return 'bg-[#0145F2]';
  }
}

interface FolderNode extends Collection {
  children: FolderNode[];
}

function buildFolderTree(collections: Collection[]): FolderNode[] {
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
    list.sort((a, b) => a.name.localeCompare(b.name));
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
  onCreateFolder: (name: string, color: CollectionColor, parentId: string | null) => Promise<void>;
  onUpdateFolder: (id: string, name: string, color: CollectionColor) => Promise<void>;
  onDeleteFolder: (col: Collection) => Promise<void>;
  onShareFolder: (col: Collection) => void;
}

export const FolderSidebar: React.FC<FolderSidebarProps> = ({
  collections,
  collectionsLoading,
  activeCollectionId,
  totalBooksCount,
  unfiledBooksCount,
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
  onCreateFolder,
  onUpdateFolder,
  onDeleteFolder,
  onShareFolder
}) => {
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [creatingParentId, setCreatingParentId] = useState<string | null | undefined>(undefined);
  const [newName, setNewName] = useState('');
  const [newColor, setNewColor] = useState<CollectionColor>('blue');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editColor, setEditColor] = useState<CollectionColor>('blue');
  const [menuState, setMenuState] = useState<{ node: FolderNode; anchorEl: HTMLElement } | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [submitting, setSubmitting] = useState(false);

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

  const tree = useMemo(() => buildFolderTree(collections), [collections]);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed || submitting) return;
    setSubmitting(true);
    try {
      await onCreateFolder(trimmed, newColor, creatingParentId ?? null);
      if (creatingParentId) {
        setExpandedIds((prev) => new Set(prev).add(creatingParentId));
      }
      setNewName('');
      setNewColor('blue');
      setCreatingParentId(undefined);
    } finally {
      setSubmitting(false);
    }
  };

  const handleEditSubmit = async (e: React.FormEvent, col: Collection) => {
    e.preventDefault();
    const trimmed = editName.trim();
    if (!trimmed || submitting) return;
    setSubmitting(true);
    try {
      await onUpdateFolder(col.id, trimmed, editColor);
      setEditingId(null);
    } finally {
      setSubmitting(false);
    }
  };

  const renderTree = (nodes: FolderNode[], level = 0) =>
    nodes.map((node) => {
      const hasChildren = node.children.length > 0;
      const isExpanded = expandedIds.has(node.id) || node.children.some((c) => c.id === activeCollectionId);
      const isActive = activeCollectionId === node.id;
      const isDropTarget = dragOverFolderId === node.id;
      const isEditing = editingId === node.id;
      const isMenuOpen = menuState?.node.id === node.id;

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
                  ? 'bg-[#0145F2] border-[#0145F2] text-[#FFFFFF]'
                  : 'bg-[#FFFFFF] border-transparent hover:bg-[#EDF1F5] text-[#0F172A]'
            }`}
          >
            <span className={`w-2.5 h-2.5 rounded-full ${isActive ? 'bg-[#FFFFFF]' : getCollectionDotClass(node.color)}`} />
          </button>
        );
      }

      return (
        <div key={node.id} className="space-y-0.5">
          {isEditing ? (
            <form
              onSubmit={(e) => void handleEditSubmit(e, node)}
              className="p-2 rounded-lg bg-[#EDF1F5] border border-[#E2E8F0] space-y-2"
              style={{ marginLeft: `${level * 12}px` }}
            >
              <input
                type="text"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                maxLength={80}
                autoFocus
                className="w-full px-2.5 py-1 text-xs rounded-lg bg-[#FFFFFF] border border-[#E2E8F0] focus:outline-none focus:border-[#0145F2]"
              />
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1">
                  {COLLECTION_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      aria-label={`Color ${c}`}
                      onClick={() => setEditColor(c)}
                      className={`w-4 h-4 rounded-full border-2 ${getCollectionDotClass(c)} ${
                        editColor === c ? 'border-[#0F172A] scale-110' : 'border-transparent'
                      }`}
                    />
                  ))}
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setEditingId(null)}
                    className="px-2 py-1 rounded text-[11px] font-semibold text-[#475569] hover:text-[#0F172A]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={!editName.trim() || submitting}
                    className="px-2.5 py-1 rounded-lg bg-[#0145F2] text-[#FFFFFF] text-[11px] font-bold disabled:opacity-50"
                  >
                    Save
                  </button>
                </div>
              </div>
            </form>
          ) : (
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
              className={`group relative flex items-center gap-1.5 pr-2 py-1.5 rounded-lg text-xs font-semibold transition border ${
                isDropTarget
                  ? 'border-[#0145F2] ring-2 ring-[#0145F2]/30 bg-[#EEF3FF] text-[#0145F2]'
                  : isActive
                    ? 'bg-[#0145F2] border-[#0145F2] text-[#FFFFFF] shadow-sm'
                    : 'border-transparent text-[#0F172A] hover:bg-[#EDF1F5]'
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
                  className={`p-0.5 rounded ${isActive ? 'text-[#FFFFFF]/80 hover:text-[#FFFFFF]' : 'text-[#64748B] hover:text-[#0F172A]'}`}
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
                <span className={`w-2 h-2 rounded-full shrink-0 ${isActive ? 'bg-[#FFFFFF]' : getCollectionDotClass(node.color)}`} />
                <span className="truncate">{node.name}</span>
                <span className={`ml-auto text-[11px] tabular-nums shrink-0 ${isActive ? 'text-[#FFFFFF]/80' : 'text-[#64748B]'}`}>
                  {node.bookCount}
                </span>
              </button>

              {(canEdit || canShare) && (
                <button
                  type="button"
                  aria-label={`Folder options for ${node.name}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    const el = e.currentTarget;
                    setMenuState((prev) => (prev?.node.id === node.id ? null : { node, anchorEl: el }));
                  }}
                  className={`p-1 rounded opacity-0 group-hover:opacity-100 focus:opacity-100 transition ${
                    isMenuOpen ? 'opacity-100' : ''
                  } ${isActive ? 'text-[#FFFFFF] hover:bg-white/15' : 'text-[#64748B] hover:text-[#0145F2] hover:bg-white'}`}
                >
                  <MoreHorizontal className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}

          {hasChildren && isExpanded && <div className="space-y-0.5">{renderTree(node.children, level + 1)}</div>}
        </div>
      );
    });

  const panelBody = (
    <div className="flex flex-col h-full">
      <div className={`flex items-center ${collapsed ? 'justify-center' : 'justify-between'} px-3 py-3 border-b border-[#E2E8F0]`}>
        {!collapsed && (
          <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-[#475569]">
            <Folder className="w-3.5 h-3.5 text-[#0145F2]" />
            <span>Folders</span>
          </div>
        )}
        <div className="flex items-center gap-1">
          {!collapsed && canEdit && (
            <button
              type="button"
              onClick={() => {
                setCreatingParentId(creatingParentId === undefined ? null : undefined);
                setNewName('');
              }}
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
            className="hidden lg:inline-flex p-1.5 rounded-lg text-[#64748B] hover:text-[#0F172A] hover:bg-[#EDF1F5] transition"
          >
            {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close folders drawer"
            className="lg:hidden p-1.5 rounded-lg text-[#64748B] hover:text-[#0F172A]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="p-2.5 space-y-1 flex-1">
        {!collapsed && creatingParentId !== undefined && canEdit && (
          <form onSubmit={(e) => void handleCreateSubmit(e)} className="mb-2 p-2.5 rounded-lg bg-[#EDF1F5] border border-[#E2E8F0] space-y-2">
            <div className="flex items-center justify-between text-[11px] font-bold text-[#475569]">
              <span>{creatingParentId ? 'New subfolder' : 'New folder'}</span>
              <button
                type="button"
                onClick={() => setCreatingParentId(undefined)}
                className="text-[#64748B] hover:text-[#0F172A]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Folder name..."
              maxLength={80}
              autoFocus
              className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-[#FFFFFF] border border-[#E2E8F0] focus:outline-none focus:border-[#0145F2]"
            />
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                {COLLECTION_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Color ${c}`}
                    onClick={() => setNewColor(c)}
                    className={`w-4 h-4 rounded-full border-2 ${getCollectionDotClass(c)} ${
                      newColor === c ? 'border-[#0F172A] scale-110' : 'border-transparent'
                    }`}
                  />
                ))}
              </div>
              <button
                type="submit"
                disabled={!newName.trim() || submitting}
                className="px-2.5 py-1 rounded-lg bg-[#0145F2] text-[#FFFFFF] text-[11px] font-bold disabled:opacity-50"
              >
                Create
              </button>
            </div>
          </form>
        )}

        <button
          type="button"
          title={`All Ebooks (${totalBooksCount})`}
          onClick={() => {
            onSelectCollection('all');
            onCloseMobile();
          }}
          className={`w-full flex items-center ${collapsed ? 'justify-center px-0' : 'gap-2.5 px-2.5'} py-2 rounded-lg text-xs font-bold transition ${
            activeCollectionId === 'all'
              ? 'bg-[#0145F2] text-[#FFFFFF] shadow-sm'
              : 'text-[#0F172A] hover:bg-[#EDF1F5]'
          }`}
        >
          <AnimatedLayersIcon size={16} className="shrink-0" />
          {!collapsed && (
            <>
              <span className="truncate">All Ebooks</span>
              <span className={`ml-auto text-[11px] tabular-nums ${activeCollectionId === 'all' ? 'text-[#FFFFFF]/80' : 'text-[#64748B]'}`}>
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
          className={`w-full flex items-center ${collapsed ? 'justify-center px-0' : 'gap-2.5 px-2.5'} py-2 rounded-lg text-xs font-bold border transition ${
            dragOverFolderId === 'unfiled'
              ? 'border-[#0145F2] ring-2 ring-[#0145F2]/30 bg-[#EEF3FF] text-[#0145F2]'
              : activeCollectionId === 'unfiled'
                ? 'bg-[#0145F2] border-[#0145F2] text-[#FFFFFF] shadow-sm'
                : 'border-transparent text-[#0F172A] hover:bg-[#EDF1F5]'
          }`}
        >
          <AnimatedInboxIcon size={16} className="shrink-0" />
          {!collapsed && (
            <>
              <span className="truncate">Unfiled</span>
              <span className={`ml-auto text-[11px] tabular-nums ${activeCollectionId === 'unfiled' ? 'text-[#FFFFFF]/80' : 'text-[#64748B]'}`}>
                {unfiledBooksCount}
              </span>
            </>
          )}
        </button>

        <div className="pt-2 mt-2 border-t border-[#E2E8F0]/80 space-y-0.5">
          {collectionsLoading && collections.length === 0 ? (
            !collapsed && (
              <div className="space-y-1.5 px-2 py-1">
                <div className="h-7 rounded-lg bg-slate-200/70 animate-pulse" />
                <div className="h-7 w-4/5 rounded-lg bg-slate-200/60 animate-pulse" />
              </div>
            )
          ) : tree.length === 0 ? (
            !collapsed && (
              <div className="px-2.5 py-3 text-[11px] text-[#64748B]">
                No folders yet.
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => setCreatingParentId(null)}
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
            { estimatedHeight: 160, minWidth: 184, align: 'right', gap: 6, maxAllowedHeight: 260 }
          );
          const node = menuState.node;
          return createPortal(
            <div
              ref={menuRef}
              style={{ position: 'fixed', top: coords.top, left: coords.left, width: 184, zIndex: 90 }}
              className="rounded-lg bg-[#FFFFFF] border border-[#E2E8F0] shadow-[0_10px_25px_-5px_rgba(15,23,42,0.12)] py-1 text-xs text-[#0F172A]"
            >
              {canEdit && node.depth < 3 && (
                <button
                  type="button"
                  onClick={() => {
                    setMenuState(null);
                    setCreatingParentId(node.id);
                    setNewName('');
                    setNewColor(node.color || 'blue');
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
                    setEditingId(node.id);
                    setEditName(node.name);
                    setEditColor(node.color || 'blue');
                  }}
                  className="w-full px-3 py-2 text-left hover:bg-[#EDF1F5] flex items-center gap-2 font-medium"
                >
                  <AnimatedPenLineIcon size={14} className="text-[#475569]" />
                  <span>Rename &amp; color</span>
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
                  className="w-full px-3 py-2 text-left hover:bg-rose-50 text-[#E11D48] flex items-center gap-2 font-medium"
                >
                  <AnimatedTrashIcon size={14} />
                  <span>Delete folder</span>
                </button>
              )}
            </div>,
            document.body
          );
        })()
      : null;

  return (
    <>
      <aside
        className={`hidden lg:flex lg:flex-col shrink-0 min-h-[380px] bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg shadow-[0_6px_20px_rgb(15,23,42,0.03)] transition-all duration-200 ${
          collapsed ? 'w-14' : 'w-64'
        }`}
      >
        {panelBody}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-900/30 backdrop-blur-[1px]" onClick={onCloseMobile} />
          <aside className="relative w-72 max-w-[85vw] bg-[#FFFFFF] border-r border-[#E2E8F0] h-full overflow-y-auto shadow-2xl z-10">
            {panelBody}
          </aside>
        </div>
      )}

      {menuPortal}
    </>
  );
};
