import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'motion/react';
import { POPOVER_SPRING } from '../../lib/motion';
import {
  AlertCircle,
  BarChart3,
  CheckCircle2,
  CheckSquare,
  ChevronRight,
  Folder,
  FolderInput,
  Grid3X3,
  Inbox,
  LayoutGrid,
  List as ListIcon,
  Lock,
  Menu,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Search,
  Share2,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  UploadCloud,
  X
} from 'lucide-react';
import { AnimatedPlusIcon, AnimatedSparklesIcon } from '../icons/animated';
import { ICON_SPRING } from '../icons/types';
import { TactileFolderIcon } from '../collections/TactileFolderIcon';
import { CustomizeFolderModal } from '../collections/CustomizeFolderModal';
import { useConfirm } from '../feedback/ConfirmDialogProvider';
import { notify as toastNotify } from '../feedback/notify';
import type { Category, Collection, CollectionColor, Flipbook, Organization, PlanLimits, PlanTier, User } from '../../types';
import { useAccessControl } from '../../hooks/useAccessControl';
import { useDebounce } from '../../hooks/useDebounce';
import { useIdlePrefetchFlipbooks } from '../../hooks/usePrefetchFlipbook';
import { api } from '../../services/api';
import { queryClient, queryKeys } from '../../lib/query-client';
import { rbacApi } from '../../services/rbacApi';
import { getErrorMessage } from '../../utils/errors';
import { getCanonicalPublishStatus } from '../../utils/flipbookStatus';
import { WorkspaceSidebar, type WorkspaceSection } from './WorkspaceSidebar';
import { WorkspaceStatsBar } from './WorkspaceStatsBar';
import { FolderSidebar } from './FolderSidebar';
import { getCollectionDotClass } from '../../utils/flipbookVisibility';
import { QuickPreviewModal } from './QuickPreviewModal';
import { FlipbookGrid, type GridDensity } from './FlipbookGrid';
import { DashboardGridSkeleton, DashboardTableSkeleton } from '../ui/Skeletons';
import { FlipbookTable } from './FlipbookTable';
import { CardActionMenu } from './CardActionMenu';
import { FlipverseSelect } from '../ui/FlipverseSelect';
import { PublishSettingsModal } from './PublishSettingsModal';
import { SimpleUploadModal } from './SimpleUploadModal';
import { DeleteConfirmModal } from './DeleteConfirmModal';
import { MoveToFolderModal } from './MoveToFolderModal';
import { UnifiedShareModal } from '../sharing/UnifiedShareModal';

const TeamMembersPanel = React.lazy(() =>
  import('../Org/TeamMembersPanel').then((m) => ({ default: m.TeamMembersPanel }))
);

interface CustomizeViewPopoverProps {
  open: boolean;
  onClose: () => void;
  showKpiBar: boolean;
  onToggleKpiBar: (next: boolean) => void;
  showFoldersInGrid: boolean;
  onToggleFoldersInGrid: (next: boolean) => void;
  showFolderBadges: boolean;
  onToggleFolderBadges: (next: boolean) => void;
}

const CustomizeViewPopover: React.FC<CustomizeViewPopoverProps> = ({
  open,
  onClose,
  showKpiBar,
  onToggleKpiBar,
  showFoldersInGrid,
  onToggleFoldersInGrid,
  showFolderBadges,
  onToggleFolderBadges
}) => (
  <AnimatePresence>
    {open && (
      <motion.div
        initial={{ opacity: 0, y: -6, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: -4, scale: 0.97 }}
        transition={POPOVER_SPRING}
        className="absolute right-0 top-full mt-2 z-40 w-64 rounded-lg bg-[#FFFFFF] border border-[#E2E8F0] shadow-xl p-3 space-y-2.5 text-xs text-[#0F172A] origin-top-right"
      >
        <div className="flex items-center justify-between pb-1.5 border-b border-[#E2E8F0]">
          <span className="font-extrabold">Customize Workspace</span>
          <button
            type="button"
            aria-label="Close customize workspace"
            onClick={onClose}
            className="p-1 rounded-md text-[#5A657D] hover:text-[#0F172A] hover:bg-[#EDF1F5] transition"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
        <label className="flex items-center justify-between gap-2 cursor-pointer py-1">
          <span className="font-medium">Show KPI Analytics bar</span>
          <input
            type="checkbox"
            checked={showKpiBar}
            onChange={(e) => onToggleKpiBar(e.target.checked)}
            className="accent-[#0145F2] rounded"
          />
        </label>
        <label className="flex items-center justify-between gap-2 cursor-pointer py-1">
          <span className="font-medium">Show Folders in main grid</span>
          <input
            type="checkbox"
            checked={showFoldersInGrid}
            onChange={(e) => onToggleFoldersInGrid(e.target.checked)}
            className="accent-[#0145F2] rounded"
          />
        </label>
        <label className="flex items-center justify-between gap-2 cursor-pointer py-1">
          <span className="font-medium">Show Folder badges on cards</span>
          <input
            type="checkbox"
            checked={showFolderBadges}
            onChange={(e) => onToggleFolderBadges(e.target.checked)}
            className="accent-[#0145F2] rounded"
          />
        </label>
        <div className="pt-1.5 border-t border-[#E2E8F0] flex items-center justify-between text-[11px] text-[#5A657D]">
          <span>Shortcuts</span>
          <span>`/` Search · `N` New · `Esc` Clear</span>
        </div>
      </motion.div>
    )}
  </AnimatePresence>
);
const DeveloperPortalPanel = React.lazy(() =>
  import('../Org/DeveloperPortalPanel').then((m) => ({ default: m.DeveloperPortalPanel }))
);

export interface DashboardViewProps {
  flipbooks: Flipbook[];
  user: User;
  plans?: Record<PlanTier, PlanLimits> | null;
  isLoading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  onSelectFlipbook: (flipbook: Flipbook) => void;
  onEditFlipbook: (flipbook: Flipbook) => void;
  onFlipbookUpdated?: (updated: Flipbook) => void;
  onViewAnalytics: (flipbook: Flipbook) => void;
  onShareFlipbook: (flipbook: Flipbook) => void;
  onCreateFlipbook: (flipbook: Partial<Flipbook>) => Promise<void>;
  onDeleteFlipbook: (id: string) => Promise<void>;
  onBulkDeleteFlipbooks?: (ids: string[]) => Promise<void>;
  onDuplicateFlipbook?: (id: string) => Promise<void>;
  onOpenPricing: () => void;
  onOpenBilling?: () => void;
  onOpenPlayground?: () => void;
  onGoHome?: () => void;
}

type StatusFilter = 'all' | 'published' | 'unlisted' | 'draft';
type SortOption = 'newest' | 'oldest' | 'views' | 'title';
type LibraryViewMode = 'compact' | 'large' | 'list';

export const DashboardView: React.FC<DashboardViewProps> = ({
  flipbooks,
  user,
  plans,
  isLoading = false,
  error = null,
  onRetry,
  onSelectFlipbook,
  onEditFlipbook,
  onFlipbookUpdated,
  onViewAnalytics,
  onShareFlipbook,
  onCreateFlipbook,
  onDeleteFlipbook,
  onBulkDeleteFlipbooks,
  onOpenPricing,
  onOpenBilling,
  onOpenPlayground,
  onGoHome
}) => {
  const {
    isLoaded,
    isSignedIn,
    plan,
    role,
    scopeKey,
    quotas,
    activeOrg,
    organizations,
    setActiveOrgId,
    canGenerate,
    canEdit,
    canDelete,
    canShare,
    canCreateOrg,
    refreshAccess
  } = useAccessControl();

  const [activeSection, setActiveSection] = useState<WorkspaceSection>('mine');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 180);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [initialPrefs] = useState<{
    sortBy?: SortOption;
    viewMode?: LibraryViewMode;
    showKpiBar?: boolean;
    showFoldersInGrid?: boolean;
    showFolderBadges?: boolean;
    pinnedFolderIds?: string[];
    folderDescriptions?: Record<string, string>;
  } | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      const raw = window.localStorage.getItem(`fv_prefs_${user.id}`);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });
  const [sortBy, setSortBy] = useState<SortOption>(() => initialPrefs?.sortBy || 'newest');
  const [viewMode, setViewMode] = useState<LibraryViewMode>(() => initialPrefs?.viewMode || 'large');
  const [showKpiBar, setShowKpiBar] = useState<boolean>(() => initialPrefs?.showKpiBar ?? true);
  const [showFoldersInGrid, setShowFoldersInGrid] = useState<boolean>(() => initialPrefs?.showFoldersInGrid ?? true);
  const [showFolderBadges, setShowFolderBadges] = useState<boolean>(() => initialPrefs?.showFolderBadges ?? true);
  const [pinnedFolderIds, setPinnedFolderIds] = useState<Set<string>>(
    () => new Set(initialPrefs?.pinnedFolderIds || [])
  );
  const [folderDescriptions, setFolderDescriptions] = useState<Record<string, string>>(
    () => initialPrefs?.folderDescriptions || {}
  );
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [menuState, setMenuState] = useState<{ flipbook: Flipbook; anchorEl: HTMLElement | null } | null>(null);
  const [publishSettingsBook, setPublishSettingsBook] = useState<Flipbook | null>(null);
  const [deletingBook, setDeletingBook] = useState<Flipbook | null>(null);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);
  const collectionsQueryKey = useMemo(() => queryKeys.collections.list(scopeKey), [scopeKey]);
  const categoriesQueryKey = useMemo(() => queryKeys.categories.list(scopeKey), [scopeKey]);

  const collectionsQuery = useQuery<Collection[]>({
    queryKey: collectionsQueryKey,
    enabled: Boolean(isLoaded && isSignedIn),
    staleTime: 60 * 1000,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      const res = await api.getCollections();
      return res.collections || [];
    }
  });

  const categoriesQuery = useQuery<Category[]>({
    queryKey: categoriesQueryKey,
    enabled: Boolean(isLoaded && isSignedIn),
    staleTime: 60 * 1000,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      const res = await api.getCategories();
      return res.categories || [];
    }
  });

  const collections = useMemo(() => collectionsQuery.data ?? [], [collectionsQuery.data]);
  const collectionsLoading = collectionsQuery.isPending && !collectionsQuery.data;
  const categories = useMemo(() => categoriesQuery.data ?? [], [categoriesQuery.data]);

  const setCollections = useCallback(
    (updater: Collection[] | ((prev: Collection[]) => Collection[])) => {
      queryClient.setQueryData<Collection[]>(collectionsQueryKey, (prev = []) =>
        typeof updater === 'function' ? updater(prev) : updater
      );
    },
    [collectionsQueryKey]
  );

  const setCategories = useCallback(
    (updater: Category[] | ((prev: Category[]) => Category[])) => {
      queryClient.setQueryData<Category[]>(categoriesQueryKey, (prev = []) =>
        typeof updater === 'function' ? updater(prev) : updater
      );
    },
    [categoriesQueryKey]
  );

  const [activeCategoryId, setActiveCategoryId] = useState<'all' | string>('all');
  const [organizingBook, setOrganizingBook] = useState<Flipbook | null>(null);
  const [activeCollectionId, setActiveCollectionId] = useState<'all' | 'unfiled' | string>('all');
  const [folderSidebarCollapsed, setFolderSidebarCollapsed] = useState(false);
  const [mobileFoldersOpen, setMobileFoldersOpen] = useState(false);
  const [quickPreviewBook, setQuickPreviewBook] = useState<Flipbook | null>(null);
  const [customizeModalState, setCustomizeModalState] = useState<{
    mode: 'create' | 'edit';
    folder?: Collection | null;
    parentId?: string | null;
  } | null>(null);
  const [customizeViewOpen, setCustomizeViewOpen] = useState(false);
  const [hoveredTileId, setHoveredTileId] = useState<string | null>(null);
  const [moveModalBooks, setMoveModalBooks] = useState<Flipbook[] | null>(null);
  const [dragOverFolderId, setDragOverFolderId] = useState<string | null>(null);
  const [sharingCollection, setSharingCollection] = useState<Collection | null>(null);
  const [toast, setToast] = useState<{ kind: 'success' | 'error'; text: string; undo?: () => void } | null>(null);
  const confirm = useConfirm();
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(
        `fv_prefs_${user.id}`,
        JSON.stringify({
          sortBy,
          viewMode,
          showKpiBar,
          showFoldersInGrid,
          showFolderBadges,
          pinnedFolderIds: Array.from(pinnedFolderIds),
          folderDescriptions
        })
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [user.id, sortBy, viewMode, showKpiBar, showFoldersInGrid, showFolderBadges, pinnedFolderIds, folderDescriptions]);

  const loadCollections = useCallback(async () => {
    await collectionsQuery.refetch();
  }, [collectionsQuery]);

  const loadCategories = useCallback(async () => {
    await categoriesQuery.refetch();
  }, [categoriesQuery]);

  useEffect(() => {
    setActiveCollectionId('all');
    setActiveCategoryId('all');
  }, [user.id, activeOrg?.orgId]);

  const notify = useCallback((text: string, kind: 'success' | 'error' = 'success') => {
    if (kind === 'error') {
      toastNotify.error(text);
    } else {
      toastNotify.success(text);
    }
    setToast(null);
  }, []);

  const selectedOrganization: Organization | null = useMemo(
    () =>
      activeOrg
        ? {
            id: activeOrg.orgId,
            name: activeOrg.orgName,
            slug: activeOrg.orgSlug,
            adminUserId: activeOrg.adminUserId,
            planTier: 'enterprise',
            seatLimit: 100,
            role: activeOrg.role,
            status: activeOrg.status
          }
        : null,
    [activeOrg]
  );

  const ownedFlipbooks = useMemo(() => {
    if (activeOrg) {
      return flipbooks.filter((fb) => fb.orgId === activeOrg.orgId);
    }
    return flipbooks.filter((fb) => !fb.orgId && fb.userId === user.id);
  }, [flipbooks, activeOrg, user.id]);

  useIdlePrefetchFlipbooks(ownedFlipbooks);

  const sharedFlipbooks = useMemo(() => {
    if (activeOrg) {
      return flipbooks.filter((fb) => fb.orgId !== activeOrg.orgId && fb.userId !== user.id);
    }
    return flipbooks.filter((fb) => Boolean(fb.orgId) || fb.userId !== user.id);
  }, [flipbooks, activeOrg, user.id]);

  const sectionBooks = activeSection === 'shared' ? sharedFlipbooks : ownedFlipbooks;

  const filteredBooks = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    return sectionBooks
      .filter((fb) => {
        if (activeOrg && activeSection !== 'shared' && fb.orgId !== activeOrg.orgId) return false;
        if (activeSection === 'mine') {
          if (activeCollectionId === 'unfiled' && fb.collectionId) return false;
          if (activeCollectionId !== 'all' && activeCollectionId !== 'unfiled' && fb.collectionId !== activeCollectionId) {
            return false;
          }
        }
        if (activeCategoryId !== 'all') {
          if (!fb.categories?.some((c) => c.id === activeCategoryId)) return false;
        }
        const pubStatus = getCanonicalPublishStatus(fb);
        if (statusFilter !== 'all' && pubStatus !== statusFilter) return false;
        if (!q) return true;
        return (
          fb.title.toLowerCase().includes(q) ||
          Boolean(fb.description && fb.description.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => {
        if (sortBy === 'views') return (b.viewsCount ?? b.views ?? 0) - (a.viewsCount ?? a.views ?? 0);
        if (sortBy === 'title') return a.title.localeCompare(b.title);
        if (sortBy === 'oldest') return Date.parse(a.createdAt) - Date.parse(b.createdAt);
        return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
      });
  }, [sectionBooks, activeOrg, activeSection, activeCollectionId, activeCategoryId, statusFilter, debouncedSearch, sortBy]);

  const freeLimitReached = Boolean(
    !activeOrg &&
      plan === 'free' &&
      quotas?.maxLifetimeEbooks !== null &&
      quotas?.maxLifetimeEbooks !== undefined &&
      quotas.ebooksUsed >= quotas.maxLifetimeEbooks
  );
  const canUploadFlipbook = canGenerate && !freeLimitReached;

  const isEnterpriseViewer = Boolean(
    (activeOrg && activeOrg.role === 'viewer') || (!activeOrg && plan === 'enterprise' && role === 'viewer')
  );

  const canManageBook = useCallback(
    (fb: Flipbook): boolean => {
      if (fb.orgId) {
        return Boolean(
          activeOrg &&
            fb.orgId === activeOrg.orgId &&
            activeOrg.status === 'active' &&
            canEdit
        );
      }
      return Boolean(fb.userId === user.id && canEdit);
    },
    [activeOrg, canEdit, user.id]
  );

  const canDeleteBook = useCallback(
    (fb: Flipbook): boolean => {
      if (fb.orgId) {
        return Boolean(
          activeOrg &&
            fb.orgId === activeOrg.orgId &&
            activeOrg.status === 'active' &&
            canDelete
        );
      }
      return Boolean(fb.userId === user.id && canDelete);
    },
    [activeOrg, canDelete, user.id]
  );

  const canShareBook = useCallback(
    (fb: Flipbook): boolean => {
      if (fb.orgId) {
        return Boolean(
          activeOrg &&
            fb.orgId === activeOrg.orgId &&
            activeOrg.status === 'active' &&
            canShare
        );
      }
      return Boolean(fb.userId === user.id && canShare);
    },
    [activeOrg, canShare, user.id]
  );

  const handleShareRequest = useCallback(
    (fb: Flipbook) => {
      if (!canShareBook(fb)) {
        notify(
          plan === 'free'
            ? 'Sharing is disabled on the Free plan. Upgrade to Standard or Enterprise to create share links.'
            : 'You do not have permission to share this ebook.',
          'error'
        );
        if (plan === 'free') onOpenPricing();
        return;
      }
      onShareFlipbook(fb);
    },
    [canShareBook, notify, onOpenPricing, onShareFlipbook, plan]
  );

  const handleCopyShareLink = useCallback(
    async (fb: Flipbook) => {
      if (!canShareBook(fb)) {
        notify(
          plan === 'free'
            ? 'Copy link is unavailable on the Free plan. Upgrade to Standard or Enterprise.'
            : 'You do not have permission to share this ebook.',
          'error'
        );
        if (plan === 'free') onOpenPricing();
        return;
      }

      try {
        let token = fb.defaultShareToken;
        if (!token) {
          const created = await rbacApi.createShareLink(fb.id, {
            label: 'Quick Share Link',
            requireLogin: fb.visibility === 'restricted'
          });
          token = created.token;
          onFlipbookUpdated?.({
            ...fb,
            defaultShareToken: token,
            activeShareLinksCount: (fb.activeShareLinksCount ?? 0) + 1
          });
          await refreshAccess();
        }
        const url = `${window.location.origin}/s/${token}`;
        await navigator.clipboard.writeText(url);
        notify('Copied share link to clipboard.');
      } catch (err: unknown) {
        notify(getErrorMessage(err, 'Unable to copy share link.'), 'error');
      }
    },
    [canShareBook, notify, onFlipbookUpdated, onOpenPricing, plan, refreshAccess]
  );

  const handleConfirmDelete = async (fb: Flipbook) => {
    try {
      await onDeleteFlipbook(fb.id);
      setDeletingBook(null);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(fb.id);
        return next;
      });
      await Promise.all([refreshAccess(), loadCollections()]);
      notify(`Deleted "${fb.title}".`);
    } catch (err: unknown) {
      notify(getErrorMessage(err, 'Failed to delete ebook.'), 'error');
    }
  };

  const toggleSelectId = useCallback((id: string) => {
    setSelectionMode(true);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const handleMoveBooks = async (ebookIds: string[], collectionId: string | null) => {
    const idSet = new Set(ebookIds);
    const prevSnapshots = flipbooks.filter((fb) => idSet.has(fb.id)).map((fb) => ({ ...fb }));
    const prevCollections = collections;

    // Optimistic update
    prevSnapshots.forEach((fb) => {
      onFlipbookUpdated?.({ ...fb, collectionId });
    });
    setCollections((prev) =>
      prev.map((col) => {
        const delta =
          (col.id === collectionId ? prevSnapshots.filter((b) => b.collectionId !== collectionId).length : 0) -
          prevSnapshots.filter((b) => b.collectionId === col.id && col.id !== collectionId).length;
        return delta !== 0 ? { ...col, bookCount: Math.max(0, col.bookCount + delta) } : col;
      })
    );

    try {
      await api.moveFlipbooksToCollection(ebookIds, collectionId);
      await loadCollections();
      const targetName =
        collectionId === null
          ? 'Unfiled'
          : prevCollections.find((c) => c.id === collectionId)?.name || 'folder';
      toastNotify.undoable(
        ebookIds.length === 1
          ? `Moved ebook to "${targetName}".`
          : `Moved ${ebookIds.length} ebooks to "${targetName}".`,
        async () => {
          const byPrev = new Map<string | null, string[]>();
          for (const snap of prevSnapshots) {
            const key = snap.collectionId ?? null;
            const arr = byPrev.get(key) || [];
            arr.push(snap.id);
            byPrev.set(key, arr);
          }
          for (const [prevColId, ids] of byPrev.entries()) {
            await api.moveFlipbooksToCollection(ids, prevColId);
          }
          prevSnapshots.forEach((fb) => onFlipbookUpdated?.(fb));
          await loadCollections();
          toastNotify.info('Reverted folder move.');
        }
      );
      setSelectedIds(new Set());
      setSelectionMode(false);
    } catch (err: unknown) {
      // Rollback optimistic changes on error
      prevSnapshots.forEach((fb) => onFlipbookUpdated?.(fb));
      setCollections(prevCollections);
      notify(getErrorMessage(err, 'Failed to move ebook(s).'), 'error');
      throw err;
    }
  };

  const handleSaveFolderCustomization = async (payload: {
    id?: string;
    name: string;
    color: CollectionColor;
    parentId: string | null;
    description: string;
    pinned: boolean;
  }) => {
    try {
      let targetId = payload.id;
      if (payload.id) {
        const updated = await api.updateCollection(payload.id, { name: payload.name, color: payload.color });
        setCollections((prev) =>
          prev.map((c) => (c.id === payload.id ? { ...c, name: updated.name, color: updated.color } : c))
        );
        notify(`Updated folder "${updated.name}".`);
      } else {
        const created = await api.createCollection({
          name: payload.name,
          color: payload.color,
          parentId: payload.parentId
        });
        targetId = created.id;
        await loadCollections();
        setActiveCollectionId(created.id);
        notify(`Created folder "${created.name}".`);
      }
      if (targetId) {
        setFolderDescriptions((prev) => ({ ...prev, [targetId!]: payload.description }));
        setPinnedFolderIds((prev) => {
          const next = new Set(prev);
          if (payload.pinned) next.add(targetId!);
          else next.delete(targetId!);
          return next;
        });
      }
    } catch (err: unknown) {
      notify(getErrorMessage(err, 'Unable to save folder.'), 'error');
      throw err;
    }
  };

  const handleTogglePinFolder = (colId: string) => {
    setPinnedFolderIds((prev) => {
      const next = new Set(prev);
      if (next.has(colId)) next.delete(colId);
      else next.add(colId);
      return next;
    });
  };

  const handleDeleteFolder = async (col: Collection) => {
    const ok = await confirm({
      title: `Delete folder "${col.name}"?`,
      description: 'This removes the folder from your workspace navigation.',
      note: 'Ebooks inside will NOT be deleted—they will safely move to Unfiled.',
      variant: 'warning',
      confirmLabel: 'Delete folder'
    });
    if (!ok) return;
    try {
      await api.deleteCollection(col.id);
      flipbooks.forEach((fb) => {
        if (fb.collectionId === col.id) {
          onFlipbookUpdated?.({ ...fb, collectionId: null });
        }
      });
      if (activeCollectionId === col.id) setActiveCollectionId('all');
      await loadCollections();
      notify(`Deleted folder "${col.name}". Ebooks moved to Unfiled.`);
    } catch (err: unknown) {
      notify(getErrorMessage(err, 'Unable to delete folder.'), 'error');
    }
  };

  const activeBreadcrumbs = useMemo(() => {
    if (activeCollectionId === 'all' || activeCollectionId === 'unfiled') return [];
    const byId = new Map(collections.map((c) => [c.id, c]));
    const chain: Collection[] = [];
    let cur = byId.get(activeCollectionId);
    let guard = 0;
    while (cur && guard < 5) {
      chain.unshift(cur);
      cur = cur.parentId ? byId.get(cur.parentId) : undefined;
      guard++;
    }
    return chain;
  }, [activeCollectionId, collections]);

  const handleBulkDelete = async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    setIsBulkDeleting(true);
    try {
      if (onBulkDeleteFlipbooks) {
        await onBulkDeleteFlipbooks(ids);
      } else {
        await api.bulkDeleteFlipbooks(ids);
        for (const id of ids) {
          await onDeleteFlipbook(id).catch((e: unknown) => {
            console.warn('Local flipbook state cleanup error:', e);
          });
        }
      }
      setSelectedIds(new Set());
      setSelectionMode(false);
      await refreshAccess();
      notify(`Deleted ${ids.length} selected flipbook(s).`);
    } catch (err: unknown) {
      notify(getErrorMessage(err, 'Unable to delete selected flipbooks.'), 'error');
    } finally {
      setIsBulkDeleting(false);
    }
  };

  const collectionsWithLiveCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const fb of ownedFlipbooks) {
      if (fb.collectionId) {
        counts.set(fb.collectionId, (counts.get(fb.collectionId) || 0) + 1);
      }
    }
    return collections.map((c) => ({
      ...c,
      bookCount: counts.has(c.id) ? counts.get(c.id)! : c.bookCount
    }));
  }, [collections, ownedFlipbooks]);

  const folderById = useMemo(
    () => new Map(collectionsWithLiveCounts.map((c) => [c.id, c])),
    [collectionsWithLiveCounts]
  );

  const canvasFolderTiles = useMemo(() => {
    if (!showFoldersInGrid || activeSection !== 'mine') return [];
    if (activeCollectionId === 'unfiled') return [];
    if (activeCollectionId === 'all') {
      return collectionsWithLiveCounts
        .filter((c) => !c.parentId)
        .sort((a, b) => {
          const ap = pinnedFolderIds.has(a.id) ? 0 : 1;
          const bp = pinnedFolderIds.has(b.id) ? 0 : 1;
          if (ap !== bp) return ap - bp;
          return a.name.localeCompare(b.name);
        });
    }
    return collectionsWithLiveCounts
      .filter((c) => c.parentId === activeCollectionId)
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [activeCollectionId, activeSection, collectionsWithLiveCounts, pinnedFolderIds, showFoldersInGrid]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      const isTyping =
        tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean((e.target as HTMLElement | null)?.isContentEditable);
      if (e.key === 'Escape') {
        setCustomizeViewOpen(false);
        setMenuState(null);
        if (selectionMode) {
          setSelectionMode(false);
          setSelectedIds(new Set());
        }
        return;
      }
      if (isTyping) return;
      if (e.key === '/') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if ((e.key === 'n' || e.key === 'N') && canUploadFlipbook && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        setUploadModalOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canUploadFlipbook, selectionMode]);

  const statusCounts = useMemo(() => {
    let published = 0;
    let unlisted = 0;
    let draft = 0;
    for (const fb of sectionBooks) {
      const s = getCanonicalPublishStatus(fb);
      if (s === 'published') published++;
      else if (s === 'unlisted') unlisted++;
      else draft++;
    }
    return { all: sectionBooks.length, published, unlisted, draft };
  }, [sectionBooks]);

  const dailyShareText =
    !activeOrg && quotas?.dailyShareLimit !== null && quotas?.dailyShareLimit !== undefined
      ? `${quotas.sharesUsedToday}/${quotas.dailyShareLimit} today`
      : null;

  return (
    <div className="w-full min-h-[calc(100vh-4rem)] bg-[#EDF1F5] px-3 sm:px-5 lg:px-6 xl:px-8 py-5 lg:py-6 flex gap-5 lg:gap-7 items-start overflow-x-clip">
      <WorkspaceSidebar
        activeSection={activeSection}
        onSelectSection={setActiveSection}
        activeOrg={selectedOrganization}
        activeOrgId={activeOrg?.orgId}
        activeOrgRole={activeOrg?.role}
        canCreateOrg={canCreateOrg}
        onSelectOrg={(org) => setActiveOrgId(org?.id || null)}
        onOpenPricing={onOpenPricing}
        onOpenBilling={onOpenBilling}
        onOpenPlayground={onOpenPlayground}
        onGoHome={onGoHome}
        roleLabel={`${plan} · ${activeOrg?.role || role || 'viewer'}`}
        user={user}
        ownedCount={ownedFlipbooks.length}
        sharedCount={sharedFlipbooks.length}
        plans={plans}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        mobileOpen={mobileDrawerOpen}
        onCloseMobile={() => setMobileDrawerOpen(false)}
      />

      <div className="flex-1 min-w-0 pt-0.5">
        <div className="max-w-[1600px] mx-auto w-full space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex items-start sm:items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(true)}
                aria-label="Open workspace sidebar"
                className="lg:hidden min-w-[44px] min-h-[44px] p-2 inline-flex items-center justify-center rounded-lg bg-[#FFFFFF] border border-slate-200/80 text-[#0F172A] shadow-sm shrink-0"
              >
                <Menu className="w-4 h-4" />
              </button>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="font-display text-xl sm:text-2xl font-extrabold text-[#0F172A] tracking-tight truncate">
                    {activeSection === 'mine'
                      ? activeOrg
                        ? `${activeOrg.orgName} Ebooks`
                        : 'My Flipbooks'
                      : activeSection === 'shared'
                        ? 'Shared with Me'
                        : activeSection === 'team'
                          ? 'Organization & Members'
                          : activeSection === 'developers'
                            ? 'API & Webhooks'
                            : 'Engagement Analytics'}
                  </h1>
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-lg bg-[#EEF3FF] border border-[#D6E2FF] text-[10px] font-extrabold uppercase tracking-wider text-[#0145F2]">
                    {plan} · {activeOrg?.role || role || 'viewer'}
                  </span>
                  {!activeOrg && plan === 'standard' && quotas && quotas.dailyShareLimit !== null && (
                    <span
                      title="Standard Daily Share Quota (UTC)"
                      className="inline-flex items-center px-2.5 py-0.5 rounded-lg bg-[#FFFFFF] border border-[#E2E8F0] text-[11px] font-bold text-[#475569] tabular-nums"
                    >
                      {quotas.sharesUsedToday}/{quotas.dailyShareLimit} shares today
                    </span>
                  )}
                  {(activeOrg || plan === 'enterprise') && (
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-lg bg-[#FFFFFF] border border-[#E2E8F0] text-[11px] font-bold text-[#0145F2]">
                      Unlimited shares
                    </span>
                  )}
                  {!activeOrg && plan === 'free' && quotas && (
                    <button
                      type="button"
                      onClick={onOpenPricing}
                      className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-[#FFFFFF] border border-[#E2E8F0] hover:border-[#0145F2] text-[11px] font-bold text-[#475569] hover:text-[#0145F2] tabular-nums transition"
                    >
                      <span>
                        {quotas.maxLifetimeEbooks !== null
                          ? `${quotas.ebooksUsed}/${quotas.maxLifetimeEbooks} ebooks`
                          : `${quotas.ebooksUsed} ebooks`}
                      </span>
                      <span className="text-[#0145F2]">· Upgrade</span>
                    </button>
                  )}
                </div>
                <p className="text-xs text-[#475569] mt-0.5">
                  {activeOrg
                    ? `Organization Workspace (${activeOrg.orgSlug})`
                    : organizations.length > 0
                      ? `Personal Workspace · ${organizations.length} organization workspace(s) available`
                      : 'Manage publications, configure security gates, and inspect reader analytics'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              {canGenerate ? (
                <button
                  type="button"
                  onClick={() => {
                    if (freeLimitReached) {
                      const limitLabel = quotas?.maxLifetimeEbooks ?? '';
                      notify(
                        `Free plan lifetime limit${limitLabel ? ` of ${limitLabel} ebooks` : ''} reached. Upgrade to continue generating.`,
                        'error'
                      );
                      onOpenPricing();
                      return;
                    }
                    setUploadModalOpen(true);
                  }}
                  className="min-h-11 inline-flex items-center justify-center gap-1.5 bg-[#0145F2] hover:bg-[#0035C0] active:scale-[0.98] text-[#FFFFFF] text-xs font-bold px-5 py-2.5 rounded-lg shadow-cta transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2]"
                >
                  {freeLimitReached ? <Lock className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" /> : <AnimatedPlusIcon size={16} />}
                  <span>
                    {freeLimitReached && quotas?.maxLifetimeEbooks
                      ? `Quota Full (${quotas.ebooksUsed}/${quotas.maxLifetimeEbooks}) — Upgrade`
                      : 'New Flipbook'}
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onOpenPricing}
                  className="min-h-11 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#FFFFFF] hover:bg-[#EEF3FF] border border-slate-200/80 hover:border-[#D6E2FF] text-xs font-bold text-[#0F172A] shadow-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2]"
                >
                  <Lock className="w-3.5 h-3.5 text-[#0145F2]" />
                  <span>Read-Only Viewer Mode · Upgrade</span>
                </button>
              )}
            </div>
          </div>

          {showKpiBar && <WorkspaceStatsBar flipbooks={ownedFlipbooks} />}

          <div className={activeSection === 'mine' ? 'flex flex-col lg:flex-row gap-4 items-start' : 'space-y-4'}>
            {activeSection === 'mine' && (
              <FolderSidebar
                collections={collectionsWithLiveCounts}
                collectionsLoading={collectionsLoading}
                activeCollectionId={activeCollectionId}
                totalBooksCount={ownedFlipbooks.length}
                unfiledBooksCount={ownedFlipbooks.filter((b) => !b.collectionId).length}
                pinnedIds={pinnedFolderIds}
                canEdit={canEdit}
                canShare={canShare}
                collapsed={folderSidebarCollapsed}
                mobileOpen={mobileFoldersOpen}
                dragOverFolderId={dragOverFolderId}
                onToggleCollapse={() => setFolderSidebarCollapsed((c) => !c)}
                onCloseMobile={() => setMobileFoldersOpen(false)}
                onSelectCollection={setActiveCollectionId}
                onDragOverFolder={setDragOverFolderId}
                onDropOnFolder={(ebookId, targetId) => {
                  void handleMoveBooks([ebookId], targetId).catch(() => undefined);
                }}
                onOpenCreateFolder={(parentId = null) =>
                  setCustomizeModalState({ mode: 'create', parentId })
                }
                onOpenCustomizeFolder={(col) =>
                  setCustomizeModalState({ mode: 'edit', folder: col })
                }
                onTogglePinFolder={handleTogglePinFolder}
                onDeleteFolder={handleDeleteFolder}
                onShareFolder={(col) => setSharingCollection(col)}
              />
            )}

            <div className="flex-1 min-w-0 w-full space-y-4">
              {activeSection === 'mine' && (
                <div className="flex flex-wrap items-center justify-between gap-2 bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg px-3.5 py-2.5 shadow-card">
                  <div className="flex items-center gap-2 min-w-0 text-xs">
                    <button
                      type="button"
                      onClick={() => setMobileFoldersOpen(true)}
                      className="lg:hidden inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#EEF3FF] text-[#0145F2] font-bold"
                    >
                      <Folder className="w-3.5 h-3.5" />
                      <span>Folders</span>
                    </button>
                    <nav aria-label="Folder breadcrumbs" className="flex items-center gap-1 text-[#475569] font-medium min-w-0 overflow-x-auto">
                      <button
                        type="button"
                        onClick={() => setActiveCollectionId('all')}
                        className={`px-1.5 py-0.5 rounded hover:text-[#0145F2] transition shrink-0 ${
                          activeCollectionId === 'all' ? 'font-extrabold text-[#0F172A]' : ''
                        }`}
                      >
                        All Ebooks
                      </button>
                      {activeCollectionId === 'unfiled' && (
                        <>
                          <ChevronRight className="w-3.5 h-3.5 text-[#94A3B8] shrink-0" />
                          <span className="font-extrabold text-[#0F172A] shrink-0">Unfiled</span>
                        </>
                      )}
                      {activeBreadcrumbs.map((bc, idx) => (
                        <React.Fragment key={bc.id}>
                          <ChevronRight className="w-3.5 h-3.5 text-[#94A3B8] shrink-0" />
                          <button
                            type="button"
                            onClick={() => setActiveCollectionId(bc.id)}
                            className={`inline-flex items-center gap-1.5 px-1.5 py-0.5 rounded hover:text-[#0145F2] transition truncate max-w-[160px] ${
                              idx === activeBreadcrumbs.length - 1 ? 'font-extrabold text-[#0F172A]' : ''
                            }`}
                          >
                            <TactileFolderIcon color={bc.color} variant="mini" size={16} className="shrink-0" />
                            <span className="truncate">{bc.name}</span>
                          </button>
                        </React.Fragment>
                      ))}
                    </nav>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {activeCollectionId !== 'all' && activeCollectionId !== 'unfiled' && canEdit && (folderById.get(activeCollectionId)?.depth ?? 1) < 3 && (
                      <button
                        type="button"
                        onClick={() => setCustomizeModalState({ mode: 'create', parentId: activeCollectionId })}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold text-[#475569] bg-[#FFFFFF] border border-[#E2E8F0] hover:border-[#0145F2] hover:text-[#0145F2] transition"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>New subfolder</span>
                      </button>
                    )}
                    {activeCollectionId !== 'all' && activeCollectionId !== 'unfiled' && canShare && (
                      <button
                        type="button"
                        onClick={() => {
                          const col = folderById.get(activeCollectionId);
                          if (col) setSharingCollection(col);
                        }}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold text-[#0F172A] bg-[#FFFFFF] border border-[#E2E8F0] hover:border-[#0145F2] hover:text-[#0145F2] transition"
                      >
                        <Share2 className="w-3.5 h-3.5 text-[#0145F2]" />
                        <span>Share folder</span>
                      </button>
                    )}
                    {activeCollectionId !== 'all' && activeCollectionId !== 'unfiled' && canUploadFlipbook && (
                      <button
                        type="button"
                        onClick={() => setUploadModalOpen(true)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold text-[#0145F2] bg-[#EEF3FF] hover:bg-[#E0E8FF] transition"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Upload here</span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              {activeSection === 'mine' && canvasFolderTiles.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between px-0.5">
                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#5A657D]">
                      {activeCollectionId === 'all' ? 'Folders' : 'Subfolders'} ({canvasFolderTiles.length})
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
                    {canvasFolderTiles.map((tile) => {
                      const isDrop = dragOverFolderId === tile.id;
                      const isHovered = hoveredTileId === tile.id;
                      return (
                        <div
                          key={tile.id}
                          onMouseEnter={() => setHoveredTileId(tile.id)}
                          onMouseLeave={() => setHoveredTileId(null)}
                          onDragOver={(e) => {
                            if (!canEdit) return;
                            e.preventDefault();
                            setDragOverFolderId(tile.id);
                          }}
                          onDragLeave={() => setDragOverFolderId(null)}
                          onDrop={(e) => {
                            e.preventDefault();
                            setDragOverFolderId(null);
                            const id = e.dataTransfer.getData('application/x-flipverse-ebook-id');
                            if (id && canEdit) void handleMoveBooks([id], tile.id).catch(() => undefined);
                          }}
                          className={`group relative p-3.5 rounded-lg bg-[#FFFFFF] border transition flex items-center gap-3 shadow-card ${
                            isDrop
                              ? 'border-[#0145F2] ring-2 ring-[#0145F2]/25 bg-[#EEF3FF]'
                              : 'border-[#E2E8F0] hover:border-[#0145F2]/40 hover:shadow-popover'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => setActiveCollectionId(tile.id)}
                            className="flex-1 min-w-0 flex items-center gap-3 text-left"
                          >
                            <TactileFolderIcon
                              color={tile.color}
                              variant="card"
                              size={52}
                              hovered={isHovered}
                              dragOver={isDrop}
                              className="shrink-0"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-extrabold text-[#0F172A] group-hover:text-[#0145F2] truncate transition">
                                {tile.name}
                              </div>
                              <div className="text-[11px] text-[#5A657D] tabular-nums mt-0.5">
                                {tile.bookCount} {tile.bookCount === 1 ? 'ebook' : 'ebooks'}
                              </div>
                            </div>
                          </button>

                          {(canShare || canEdit) && (
                            <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition shrink-0">
                              {canShare && (
                                <button
                                  type="button"
                                  title="Share folder"
                                  aria-label={`Share ${tile.name}`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSharingCollection(tile);
                                  }}
                                  className="p-1.5 rounded-lg text-[#475569] hover:text-[#0145F2] hover:bg-[#EEF3FF] transition"
                                >
                                  <Share2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                              {canEdit && (
                                <button
                                  type="button"
                                  title="Customize folder"
                                  aria-label={`Customize ${tile.name}`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setCustomizeModalState({ mode: 'edit', folder: tile });
                                  }}
                                  className="p-1.5 rounded-lg text-[#475569] hover:text-[#0145F2] hover:bg-[#EEF3FF] transition"
                                >
                                  <MoreHorizontal className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {(activeSection === 'mine' || activeSection === 'shared') && (
                <div className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg p-3 sm:p-4 shadow-card space-y-3">
                  <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2.5 flex-1">
                      <div className="relative flex-1 min-w-[200px] max-w-md">
                        <Search className="w-3.5 h-3.5 text-[#5A657D] absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          ref={searchInputRef}
                          type="text"
                          aria-label="Search workspace flipbooks"
                          placeholder="Search flipbooks (press / to focus)..."
                          value={search}
                          onChange={(e) => setSearch(e.target.value)}
                          className="w-full min-h-[40px] pl-9 pr-9 py-1.5 rounded-lg bg-[#EDF1F5]/75 border border-slate-200/80 text-xs text-[#0F172A] placeholder:text-[#5A657D] focus:outline-none focus:bg-[#FFFFFF] focus:border-[#0145F2] focus:ring-2 focus:ring-[#0145F2]/20"
                        />
                        {search.trim() && (
                          <button
                            type="button"
                            onClick={() => setSearch('')}
                            aria-label="Clear search query"
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-lg text-[#5A657D] hover:text-[#0F172A] hover:bg-[#EDF1F5]"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      <div className="inline-flex items-center p-1 rounded-lg bg-[#EDF1F5] border border-slate-200/80 overflow-x-auto">
                        {(['all', 'published', 'unlisted', 'draft'] as const).map((status) => (
                          <button
                            key={status}
                            type="button"
                            onClick={() => setStatusFilter(status)}
                            className={`px-2.5 py-1.5 rounded-lg text-xs font-bold capitalize transition inline-flex items-center gap-1.5 shrink-0 ${
                              statusFilter === status
                                ? 'bg-[#FFFFFF] text-[#0145F2] shadow-sm'
                                : 'text-[#475569] hover:text-[#0F172A]'
                            }`}
                          >
                            <span>{status}</span>
                            <span className="text-[10px] text-[#5A657D] tabular-nums">
                              {statusCounts[status]}
                            </span>
                          </button>
                        ))}
                      </div>

                      <FlipverseSelect<SortOption>
                        ariaLabel="Sort flipbooks"
                        size="sm"
                        fullWidth={false}
                        value={sortBy}
                        onChange={setSortBy}
                        align="right"
                        minMenuWidth={168}
                        options={[
                          { value: 'newest', label: 'Newest first' },
                          { value: 'oldest', label: 'Oldest first' },
                          { value: 'views', label: 'Most viewed' },
                          { value: 'title', label: 'Title A–Z' }
                        ]}
                      />

                      {categories.length > 0 && (
                        <FlipverseSelect<string>
                          ariaLabel="Filter by category"
                          size="sm"
                          fullWidth={false}
                          value={activeCategoryId}
                          onChange={setActiveCategoryId}
                          align="right"
                          minMenuWidth={172}
                          options={[
                            { value: 'all', label: 'All categories' },
                            ...categories.map((c) => ({
                              value: c.id,
                              label: `${c.name}${typeof c.ebookCount === 'number' ? ` (${c.ebookCount})` : ''}`
                            }))
                          ]}
                        />
                      )}
                    </div>

                <div className="flex items-center gap-2 self-start xl:self-auto">
                  <button
                    type="button"
                    onClick={() => {
                      if (selectionMode) {
                        setSelectionMode(false);
                        setSelectedIds(new Set());
                      } else {
                        setSelectionMode(true);
                      }
                    }}
                    className={`min-h-[40px] px-3 py-1.5 rounded-lg border text-xs font-bold inline-flex items-center gap-1.5 transition ${
                      selectionMode
                        ? 'bg-[#EEF3FF] border-[#0145F2] text-[#0145F2]'
                        : 'bg-[#FFFFFF] border-slate-200/80 text-[#475569] hover:text-[#0F172A]'
                    }`}
                  >
                    <CheckSquare className="w-3.5 h-3.5" />
                    <span>{selectionMode ? 'Cancel Select' : 'Select'}</span>
                  </button>

                  <div className="inline-flex items-center p-1 rounded-lg bg-[#EDF1F5] border border-slate-200/80">
                    {(
                      [
                        { mode: 'large' as const, label: 'Grid view', title: 'Standard Grid', Icon: LayoutGrid },
                        { mode: 'compact' as const, label: 'Compact grid view', title: 'Compact Grid', Icon: Grid3X3 },
                        { mode: 'list' as const, label: 'List view', title: 'List View', Icon: ListIcon }
                      ] as const
                    ).map(({ mode, label, title, Icon }) => {
                      const active = viewMode === mode;
                      return (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => setViewMode(mode)}
                          aria-label={label}
                          title={title}
                          className={`relative p-2 rounded-lg transition ${
                            active ? 'text-[#0145F2]' : 'text-[#475569] hover:text-[#0F172A]'
                          }`}
                        >
                          {active && (
                            <motion.span
                              layoutId="dashboard-view-mode-pill"
                              transition={ICON_SPRING}
                              className="absolute inset-0 rounded-lg bg-[#FFFFFF] shadow-sm"
                            />
                          )}
                          <Icon className="w-4 h-4 relative z-10" strokeWidth={1.75} aria-hidden="true" />
                        </button>
                      );
                    })}
                  </div>

                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setCustomizeViewOpen((v) => !v)}
                      aria-expanded={customizeViewOpen}
                      aria-label="Customize workspace view"
                      title="Customize View"
                      className={`min-h-[40px] px-2.5 py-1.5 rounded-lg border text-xs font-bold inline-flex items-center gap-1.5 transition ${
                        customizeViewOpen
                          ? 'bg-[#EEF3FF] border-[#0145F2] text-[#0145F2]'
                          : 'bg-[#FFFFFF] border-slate-200/80 text-[#475569] hover:text-[#0F172A]'
                      }`}
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">View</span>
                    </button>

                    <CustomizeViewPopover
                      open={customizeViewOpen}
                      onClose={() => setCustomizeViewOpen(false)}
                      showKpiBar={showKpiBar}
                      onToggleKpiBar={setShowKpiBar}
                      showFoldersInGrid={showFoldersInGrid}
                      onToggleFoldersInGrid={setShowFoldersInGrid}
                      showFolderBadges={showFolderBadges}
                      onToggleFolderBadges={setShowFolderBadges}
                    />
                  </div>
                </div>
              </div>

              {selectionMode && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-[#EEF3FF] border border-[#D6E2FF] px-4 py-2.5 text-xs">
                  <div className="flex items-center gap-3">
                    <span className="font-extrabold text-[#0145F2] tabular-nums">{selectedIds.size} selected</span>
                    <button
                      type="button"
                      onClick={() => setSelectedIds(new Set(filteredBooks.map((b) => b.id)))}
                      className="font-bold text-[#0F172A] hover:text-[#0145F2] transition"
                    >
                      Select all ({filteredBooks.length})
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {canEdit && selectedIds.size > 0 && (
                      <>
                        <button
                          type="button"
                          onClick={() => setMoveModalBooks(filteredBooks.filter((b) => selectedIds.has(b.id)))}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0145F2] hover:bg-[#0035C0] text-[#FFFFFF] font-bold transition"
                        >
                          <FolderInput className="w-3.5 h-3.5" />
                          <span>Move to folder</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleMoveBooks(Array.from(selectedIds), null)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#FFFFFF] border border-[#E2E8F0] hover:bg-slate-50 text-[#0F172A] font-bold transition"
                        >
                          <Inbox className="w-3.5 h-3.5" />
                          <span>Remove from folder</span>
                        </button>
                      </>
                    )}
                    {canDelete && selectedIds.size > 0 && (
                      <button
                        type="button"
                        disabled={isBulkDeleting}
                        onClick={() => void handleBulkDelete()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#E11D48] hover:bg-[#BE123C] text-[#FFFFFF] font-bold transition disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{isBulkDeleting ? 'Deleting...' : `Delete Selected (${selectedIds.size})`}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setSelectionMode(false);
                        setSelectedIds(new Set());
                      }}
                      aria-label="Clear selection"
                      className="p-1.5 rounded-lg bg-[#FFFFFF] text-[#0F172A] hover:bg-[#EDF1F5]"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {toast && (
            <div
              role="status"
              className={`px-4 py-3 rounded-lg border shadow-sm flex items-center justify-between gap-2.5 text-xs font-bold ${
                toast.kind === 'error'
                  ? 'bg-[#FFF1F2] border-[#FECDD3] text-[#BE123C]'
                  : 'bg-[#FFFFFF] border-[#D6E2FF] text-[#0145F2]'
              }`}
            >
              <div className="flex items-center gap-2.5">
                {toast.kind === 'error' ? <AlertCircle className="w-4 h-4 shrink-0" /> : <CheckCircle2 className="w-4 h-4 shrink-0" />}
                <span>{toast.text}</span>
              </div>
              {toast.undo && (
                <button
                  type="button"
                  onClick={() => {
                    const fn = toast.undo;
                    setToast(null);
                    fn?.();
                  }}
                  className="px-2.5 py-1 rounded-lg bg-[#EEF3FF] hover:bg-[#0145F2] text-[#0145F2] hover:text-[#FFFFFF] font-bold transition shrink-0"
                >
                  Undo
                </button>
              )}
            </div>
          )}

          {activeSection === 'team' ? (
            <Suspense fallback={<div className="p-8 text-xs text-[#475569]">Loading organization settings...</div>}>
              <TeamMembersPanel
                org={selectedOrganization}
                currentUserId={user.id}
                onSelectOrg={(created) => setActiveOrgId(created.id)}
                onOpenPricing={onOpenPricing}
                onNotify={notify}
              />
            </Suspense>
          ) : activeSection === 'developers' ? (
            <Suspense fallback={<div className="p-8 text-xs text-[#475569]">Loading developer portal...</div>}>
              <DeveloperPortalPanel orgId={activeOrg?.orgId} onNotify={notify} />
            </Suspense>
          ) : activeSection === 'analytics' ? (
            <div className="bg-[#FFFFFF] rounded-lg border border-[#E2E8F0] shadow-card p-6 space-y-4">
              <h2 className="text-base font-extrabold text-[#0F172A]">Select a Publication for Full Telemetry</h2>
              {ownedFlipbooks.length === 0 ? (
                <p className="text-xs text-[#475569]">Upload an ebook first to track views and reader sessions.</p>
              ) : (
                <div className="divide-y divide-slate-200/80">
                  {ownedFlipbooks.map((fb) => (
                    <div key={fb.id} className="py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div>
                        <div className="font-bold text-[#0F172A]">{fb.title}</div>
                        <div className="text-[#475569] tabular-nums">{(fb.viewsCount ?? fb.views).toLocaleString()} views</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onViewAnalytics(fb)}
                        className="min-h-10 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#EEF3FF] hover:bg-[#0145F2] border border-[#D6E2FF] text-[#0145F2] hover:text-[#FFFFFF] font-bold transition"
                      >
                        <BarChart3 className="w-3.5 h-3.5" />
                        Inspect Telemetry
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : isLoading ? (
            viewMode === 'list' ? (
              <DashboardTableSkeleton rows={6} />
            ) : (
              <DashboardGridSkeleton density={viewMode === 'large' ? 'large' : 'compact'} count={8} />
            )
          ) : error ? (
            <div className="bg-[#FFFFFF] rounded-lg p-12 text-center border border-[#FECDD3] shadow-card space-y-3">
              <div className="w-12 h-12 rounded-lg bg-[#FFF1F2] text-[#BE123C] flex items-center justify-center mx-auto">
                <AlertCircle className="w-6 h-6" />
              </div>
              <h3 className="text-base font-extrabold text-[#0F172A]">Unable to load workspace ebooks</h3>
              <p className="text-xs text-[#475569] max-w-md mx-auto">{error}</p>
              {onRetry && (
                <button
                  type="button"
                  onClick={onRetry}
                  className="min-h-11 inline-flex items-center gap-1.5 px-5 py-2.5 bg-[#0145F2] hover:bg-[#0035C0] text-[#FFFFFF] text-xs font-bold rounded-lg transition"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Retry Loading Workspace</span>
                </button>
              )}
            </div>
          ) : filteredBooks.length === 0 ? (
            (() => {
              const activeFolder =
                activeCollectionId !== 'all' && activeCollectionId !== 'unfiled'
                  ? folderById.get(activeCollectionId)
                  : undefined;
              const isEmptyCustomFolder = Boolean(activeFolder && !search.trim() && statusFilter === 'all' && activeSection === 'mine');
              return (
                <div className="bg-[#FFFFFF] rounded-lg p-12 text-center border-2 border-dashed border-[#DCE3EC] shadow-card space-y-4">
                  <div className="flex items-center justify-center mx-auto">
                    {isEmptyCustomFolder && activeFolder ? (
                      <TactileFolderIcon color={activeFolder.color} variant="card" size={72} hovered />
                    ) : (
                      <div className="w-14 h-14 bg-[#EEF3FF] border border-[#D6E2FF] text-[#0145F2] rounded-lg flex items-center justify-center">
                        <UploadCloud className="w-7 h-7" />
                      </div>
                    )}
                  </div>
                  <div>
                    <h3 className="text-base sm:text-lg font-extrabold text-[#0F172A]">
                      {search.trim() || statusFilter !== 'all'
                        ? 'No matching flipbooks found'
                        : isEmptyCustomFolder && activeFolder
                          ? `${activeFolder.name} is empty`
                          : 'No flipbooks yet — upload your first PDF'}
                    </h3>
                    <p className="text-xs text-[#475569] max-w-sm mx-auto mt-1">
                      {search.trim() || statusFilter !== 'all'
                        ? 'Try adjusting your search query or status filter.'
                        : isEmptyCustomFolder && activeFolder
                          ? `Drop ebooks here or upload directly into ${activeFolder.name}.`
                          : 'Upload a PDF to create an interactive 3D publication.'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-3">
                    {canUploadFlipbook && !search.trim() && statusFilter === 'all' && activeSection === 'mine' && (
                      <button
                        type="button"
                        onClick={() => setUploadModalOpen(true)}
                        className="min-h-11 inline-flex items-center gap-1.5 bg-[#0145F2] hover:bg-[#0035C0] text-[#FFFFFF] font-bold text-xs px-5 py-2.5 rounded-lg shadow-cta transition"
                      >
                        <Plus className="w-4 h-4" />
                        <span>
                          {isEmptyCustomFolder && activeFolder
                            ? `Upload to ${activeFolder.name}`
                            : 'Upload First PDF'}
                        </span>
                      </button>
                    )}
                    {onOpenPlayground && (
                      <button
                        type="button"
                        onClick={onOpenPlayground}
                        className="min-h-11 inline-flex items-center gap-1.5 bg-[#EDF1F5] hover:bg-[#EEF3FF] border border-slate-200/80 text-[#0F172A] font-bold text-xs px-5 py-2.5 rounded-lg transition"
                      >
                        <Sparkles className="w-4 h-4 text-[#0145F2]" />
                        <span>Try 3D Physics Studio</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })()
          ) : viewMode === 'list' ? (
            <FlipbookTable
              flipbooks={filteredBooks}
              canManage={canManageBook}
              canDelete={canDeleteBook}
              canShare={canShareBook}
              selectionMode={selectionMode}
              selectedIds={selectedIds}
              activeMenuBookId={menuState?.flipbook.id ?? null}
              folderById={folderById}
              showFolderBadge={showFolderBadges && activeSection === 'mine' && activeCollectionId === 'all'}
              onToggleSelect={toggleSelectId}
              onOpenMenu={(fb, anchorEl) =>
                setMenuState((prev) =>
                  prev?.flipbook.id === fb.id ? null : { flipbook: fb, anchorEl: anchorEl ?? null }
                )
              }
              onQuickPreview={setQuickPreviewBook}
              onOpenReader={onSelectFlipbook}
              onEdit={onEditFlipbook}
              onShare={handleShareRequest}
              onDelete={setDeletingBook}
              onSelectFolder={setActiveCollectionId}
            />
          ) : (
            <FlipbookGrid
              flipbooks={filteredBooks}
              density={viewMode as GridDensity}
              selectionMode={selectionMode}
              canDrag={canEdit && activeSection === 'mine'}
              selectedIds={selectedIds}
              activeMenuBookId={menuState?.flipbook.id ?? null}
              folderById={folderById}
              showFolderBadge={showFolderBadges && activeSection === 'mine' && activeCollectionId === 'all'}
              canManage={canManageBook}
              onToggleSelect={toggleSelectId}
              onOpenMenu={(fb, anchorEl) =>
                setMenuState((prev) =>
                  prev?.flipbook.id === fb.id ? null : { flipbook: fb, anchorEl: anchorEl ?? null }
                )
              }
              onQuickPreview={setQuickPreviewBook}
              onOpenReader={onSelectFlipbook}
              onEdit={onEditFlipbook}
              onSelectFolder={setActiveCollectionId}
            />
          )}
            </div>
          </div>
        </div>
      </div>

      <AnimatePresence>
        {selectionMode && selectedIds.size > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 18, x: '-50%', scale: 0.96 }}
            animate={{ opacity: 1, y: 0, x: '-50%', scale: 1 }}
            exit={{ opacity: 0, y: 14, x: '-50%', scale: 0.96 }}
            transition={POPOVER_SPRING}
            className="fixed bottom-5 left-1/2 z-40 px-4 py-2.5 rounded-lg bg-[#0F172A] text-[#FFFFFF] shadow-modal border border-slate-700 flex flex-wrap items-center gap-3 text-xs"
          >
            <span className="font-extrabold tabular-nums">{selectedIds.size} selected</span>
            {canEdit && (
              <button
                type="button"
                onClick={() => setMoveModalBooks(filteredBooks.filter((b) => selectedIds.has(b.id)))}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0145F2] hover:bg-[#0035C0] active:scale-[0.98] font-bold transition"
              >
                <FolderInput className="w-3.5 h-3.5" />
                <span>Move to folder</span>
              </button>
            )}
            {canDelete && (
              <button
                type="button"
                disabled={isBulkDeleting}
                onClick={() => void handleBulkDelete()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#E11D48] hover:bg-[#BE123C] active:scale-[0.98] font-bold transition disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setSelectionMode(false);
                setSelectedIds(new Set());
              }}
              className="px-2 py-1 rounded-lg text-slate-300 hover:text-[#FFFFFF] hover:bg-white/10 font-semibold transition"
            >
              Cancel
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <QuickPreviewModal
        flipbook={quickPreviewBook}
        canEdit={quickPreviewBook ? canManageBook(quickPreviewBook) : false}
        canShare={quickPreviewBook ? canShareBook(quickPreviewBook) : false}
        onClose={() => setQuickPreviewBook(null)}
        onOpenFullReader={onSelectFlipbook}
        onEdit={onEditFlipbook}
        onShare={handleShareRequest}
      />

      <CardActionMenu
        flipbook={menuState?.flipbook ?? null}
        anchorEl={menuState?.anchorEl ?? null}
        canEdit={menuState ? canManageBook(menuState.flipbook) : false}
        canDelete={menuState ? canDeleteBook(menuState.flipbook) : false}
        canShare={menuState ? canShareBook(menuState.flipbook) : false}
        isEnterpriseViewer={isEnterpriseViewer}
        plan={plan}
        dailyShareUsageText={dailyShareText}
        folderName={
          menuState?.flipbook.collectionId
            ? folderById.get(menuState.flipbook.collectionId)?.name ?? null
            : null
        }
        isSelected={menuState ? selectedIds.has(menuState.flipbook.id) : false}
        onClose={() => setMenuState(null)}
        onPublishSettings={(fb) => setPublishSettingsBook(fb)}
        onOpenEditor={onEditFlipbook}
        onOpenReader={onSelectFlipbook}
        onPreview={setQuickPreviewBook}
        onShare={handleShareRequest}
        onCopyLink={(fb) => void handleCopyShareLink(fb)}
        onMoveToFolder={(fb) => setMoveModalBooks([fb])}
        onOrganize={(fb) => setOrganizingBook(fb)}
        onDelete={(fb) => setDeletingBook(fb)}
        onToggleSelect={(fb) => toggleSelectId(fb.id)}
      />

      <PublishSettingsModal
        flipbook={publishSettingsBook}
        onClose={() => setPublishSettingsBook(null)}
        onSaved={(updated) => {
          onFlipbookUpdated?.(updated);
          notify(`Updated publish settings for "${updated.title}".`);
        }}
        onOpenShare={(fb) => handleShareRequest(fb)}
      />

      <SimpleUploadModal
        isOpen={uploadModalOpen || Boolean(organizingBook)}
        initialBook={organizingBook}
        activeOrgId={activeOrg?.orgId}
        defaultCollectionId={
          activeSection === 'mine' && activeCollectionId !== 'all' && activeCollectionId !== 'unfiled'
            ? activeCollectionId
            : null
        }
        collections={collectionsWithLiveCounts}
        categories={categories}
        isFreeTier={!activeOrg && plan === 'free'}
        ebooksUsed={quotas?.ebooksUsed ?? ownedFlipbooks.length}
        maxLifetimeEbooks={quotas?.maxLifetimeEbooks ?? 3}
        onClose={() => {
          setUploadModalOpen(false);
          setOrganizingBook(null);
        }}
        onOpenPricing={onOpenPricing}
        onBookCreated={(created) => {
          onFlipbookUpdated?.(created);
          void Promise.all([refreshAccess(), loadCollections()]);
        }}
        onBookUpdated={(updated) => {
          onFlipbookUpdated?.(updated);
          void Promise.all([loadCollections(), loadCategories()]);
        }}
        onCategoryCreated={(cat) => {
          setCategories((prev) => (prev.some((c) => c.id === cat.id) ? prev : [...prev, cat]));
        }}
        onCollectionCreated={(col) => {
          setCollections((prev) => (prev.some((c) => c.id === col.id) ? prev : [...prev, col]));
        }}
        onOpenEditor={onEditFlipbook}
        onNotify={notify}
      />

      <MoveToFolderModal
        isOpen={Boolean(moveModalBooks && moveModalBooks.length > 0)}
        ebookIds={(moveModalBooks || []).map((b) => b.id)}
        ebookLabel={
          moveModalBooks && moveModalBooks.length === 1
            ? moveModalBooks[0].title
            : `${moveModalBooks?.length || 0} selected ebooks`
        }
        collections={collections}
        currentCollectionId={moveModalBooks && moveModalBooks.length === 1 ? moveModalBooks[0].collectionId : null}
        onClose={() => setMoveModalBooks(null)}
        onMove={handleMoveBooks}
        onCreateFolder={async (name, color, parentId) => {
          const created = await api.createCollection({ name, color, parentId });
          await loadCollections();
          return created;
        }}
      />

      <DeleteConfirmModal
        flipbook={deletingBook}
        onCancel={() => setDeletingBook(null)}
        onConfirm={handleConfirmDelete}
      />

      <UnifiedShareModal
        isOpen={Boolean(sharingCollection)}
        target={{
          type: 'collection',
          id: sharingCollection?.id || '',
          title: sharingCollection?.name || '',
          status: 'published'
        }}
        onClose={() => setSharingCollection(null)}
        onOpenPricing={onOpenPricing}
      />

      <CustomizeFolderModal
        isOpen={Boolean(customizeModalState)}
        mode={customizeModalState?.mode || 'create'}
        folder={customizeModalState?.folder ?? null}
        collections={collectionsWithLiveCounts}
        initialParentId={customizeModalState?.parentId ?? null}
        isPinned={Boolean(customizeModalState?.folder && pinnedFolderIds.has(customizeModalState.folder.id))}
        initialDescription={
          customizeModalState?.folder ? folderDescriptions[customizeModalState.folder.id] || '' : ''
        }
        onClose={() => setCustomizeModalState(null)}
        onSave={handleSaveFolderCustomization}
      />
    </div>
  );
};
