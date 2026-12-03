import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  CheckCircle2,
  CheckSquare,
  ChevronRight,
  Edit2,
  Folder,
  FolderInput,
  FolderPlus,
  Grid,
  Inbox,
  LayoutGrid,
  List as ListIcon,
  Lock,
  Menu,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  UploadCloud,
  X
} from 'lucide-react';
import type { Collection, CollectionColor, Flipbook, Organization, PlanLimits, PlanTier, User } from '../../types';
import { useAccessControl } from '../../hooks/useAccessControl';
import { useDebounce } from '../../hooks/useDebounce';
import { api } from '../../services/api';
import { rbacApi } from '../../services/rbacApi';
import { getErrorMessage } from '../../utils/errors';
import { WorkspaceSidebar, type WorkspaceSection } from './WorkspaceSidebar';
import { WorkspaceStatsBar } from './WorkspaceStatsBar';
import { FlipbookGrid, type GridDensity } from './FlipbookGrid';
import { DashboardGridSkeleton } from '../ui/Skeletons';
import { FlipbookTable } from './FlipbookTable';
import { CardActionMenu } from './CardActionMenu';
import { SelectDropdown } from '../ui/Dropdown';
import { PublishSettingsModal } from './PublishSettingsModal';
import { UploadFlipbookModal } from './UploadFlipbookModal';
import { DeleteConfirmModal } from './DeleteConfirmModal';
import { MoveToFolderModal } from './MoveToFolderModal';
import { UnifiedShareModal } from '../Publishing/UnifiedShareModal';

const TeamMembersPanel = React.lazy(() =>
  import('../Org/TeamMembersPanel').then((m) => ({ default: m.TeamMembersPanel }))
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

type StatusFilter = 'all' | 'published' | 'draft';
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
    plan,
    role,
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
  const [sortBy, setSortBy] = useState<SortOption>(() => {
    if (typeof window === 'undefined') return 'newest';
    try {
      const raw = window.localStorage.getItem(`fv_prefs_${user.id}`);
      const parsed = raw ? (JSON.parse(raw) as { sortBy?: SortOption }) : null;
      return parsed?.sortBy || 'newest';
    } catch {
      return 'newest';
    }
  });
  const [viewMode, setViewMode] = useState<LibraryViewMode>(() => {
    if (typeof window === 'undefined') return 'compact';
    try {
      const raw = window.localStorage.getItem(`fv_prefs_${user.id}`);
      const parsed = raw ? (JSON.parse(raw) as { viewMode?: LibraryViewMode }) : null;
      return parsed?.viewMode || 'compact';
    } catch {
      return 'compact';
    }
  });
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [menuState, setMenuState] = useState<{ flipbook: Flipbook; anchorEl: HTMLElement | null } | null>(null);
  const [publishSettingsBook, setPublishSettingsBook] = useState<Flipbook | null>(null);
  const [deletingBook, setDeletingBook] = useState<Flipbook | null>(null);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [collectionsLoading, setCollectionsLoading] = useState(false);
  const [activeCollectionId, setActiveCollectionId] = useState<'all' | 'unfiled' | string>('all');
  const [moveModalBooks, setMoveModalBooks] = useState<Flipbook[] | null>(null);
  const [creatingFolderOpen, setCreatingFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [newFolderColor, setNewFolderColor] = useState<CollectionColor>('blue');
  const [dragOverFolderId, setDragOverFolderId] = useState<string | null>(null);
  const [sharingCollection, setSharingCollection] = useState<Collection | null>(null);
  const [renamingFolderId, setRenamingFolderId] = useState<string | null>(null);
  const [renameFolderValue, setRenameFolderValue] = useState('');
  const [toast, setToast] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const collectionsReqRef = useRef(0);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(`fv_prefs_${user.id}`, JSON.stringify({ sortBy, viewMode }));
    } catch {
      // Ignore storage quota errors
    }
  }, [user.id, sortBy, viewMode]);

  const loadCollections = useCallback(async () => {
    const reqId = ++collectionsReqRef.current;
    setCollectionsLoading(true);
    try {
      const res = await api.getCollections();
      if (reqId === collectionsReqRef.current) {
        setCollections(res.collections || []);
      }
    } catch {
      if (reqId === collectionsReqRef.current) {
        setCollections([]);
      }
    } finally {
      if (reqId === collectionsReqRef.current) {
        setCollectionsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    setCollections([]);
    setActiveCollectionId('all');
    void loadCollections();
  }, [user.id, activeOrg?.orgId, loadCollections]);

  const notify = (text: string, kind: 'success' | 'error' = 'success') => {
    setToast({ text, kind });
    setTimeout(() => setToast(null), 3500);
  };

  const selectedOrganization: Organization | null = activeOrg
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
    : null;

  const ownedFlipbooks = useMemo(() => {
    if (activeOrg) {
      return flipbooks.filter((fb) => fb.orgId === activeOrg.orgId);
    }
    return flipbooks.filter((fb) => !fb.orgId && fb.userId === user.id);
  }, [flipbooks, activeOrg, user.id]);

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
        const pubStatus =
          fb.publishStatus ||
          (fb.visibility === 'private' || fb.status === 'draft' ? 'draft' : 'published');
        if (statusFilter === 'draft' && pubStatus !== 'draft') return false;
        if (statusFilter === 'published' && pubStatus === 'draft') return false;
        if (!q) return true;
        return (
          fb.title.toLowerCase().includes(q) ||
          Boolean(fb.description && fb.description.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => {
        if (sortBy === 'views') return (b.viewsCount ?? b.views ?? 0) - (a.viewsCount ?? a.views ?? 0);
        if (sortBy === 'title') return a.title.localeCompare(b.title);
        if (sortBy === 'oldest') return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
        return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
      });
  }, [sectionBooks, activeOrg, activeSection, activeCollectionId, statusFilter, debouncedSearch, sortBy]);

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

  const canManageBook = (fb: Flipbook): boolean => {
    if (fb.orgId) {
      return Boolean(
        activeOrg &&
          fb.orgId === activeOrg.orgId &&
          activeOrg.status === 'active' &&
          canEdit
      );
    }
    return Boolean(fb.userId === user.id && canEdit);
  };

  const canDeleteBook = (fb: Flipbook): boolean => {
    if (fb.orgId) {
      return Boolean(
        activeOrg &&
          fb.orgId === activeOrg.orgId &&
          activeOrg.status === 'active' &&
          canDelete
      );
    }
    return Boolean(fb.userId === user.id && canDelete);
  };

  const canShareBook = (fb: Flipbook): boolean => {
    if (fb.orgId) {
      return Boolean(
        activeOrg &&
          fb.orgId === activeOrg.orgId &&
          activeOrg.status === 'active' &&
          canShare
      );
    }
    return Boolean(fb.userId === user.id && canShare);
  };

  const handleShareRequest = (fb: Flipbook) => {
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
  };

  const handleCopyShareLink = async (fb: Flipbook) => {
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
  };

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

  const toggleSelectId = (id: string) => {
    setSelectionMode(true);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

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
      notify(
        ebookIds.length === 1
          ? `Moved ebook to "${targetName}".`
          : `Moved ${ebookIds.length} ebooks to "${targetName}".`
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

  const handleRenameFolderSubmit = async (e: React.FormEvent, col: Collection) => {
    e.preventDefault();
    const trimmed = renameFolderValue.trim();
    if (!trimmed || trimmed === col.name) {
      setRenamingFolderId(null);
      return;
    }
    try {
      const updated = await api.updateCollection(col.id, { name: trimmed });
      setCollections((prev) => prev.map((c) => (c.id === col.id ? { ...c, name: updated.name } : c)));
      setRenamingFolderId(null);
      notify(`Renamed folder to "${updated.name}".`);
    } catch (err: unknown) {
      notify(getErrorMessage(err, 'Unable to rename folder.'), 'error');
    }
  };

  const handleCreateFolderSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newFolderName.trim();
    if (!trimmed) return;
    try {
      const parentId =
        activeCollectionId !== 'all' && activeCollectionId !== 'unfiled' ? activeCollectionId : null;
      const created = await api.createCollection({
        name: trimmed,
        color: newFolderColor,
        parentId
      });
      setNewFolderName('');
      setCreatingFolderOpen(false);
      await loadCollections();
      setActiveCollectionId(created.id);
      notify(`Created folder "${created.name}".`);
    } catch (err: unknown) {
      notify(getErrorMessage(err, 'Unable to create folder.'), 'error');
    }
  };

  const handleDeleteFolder = async (col: Collection) => {
    if (
      typeof window !== 'undefined' &&
      !window.confirm(
        `Delete folder "${col.name}"? Ebooks inside will NOT be deleted—they will be moved to Unfiled.`
      )
    ) {
      return;
    }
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

  const statusCounts = useMemo(() => {
    let published = 0;
    let draft = 0;
    for (const fb of sectionBooks) {
      const pubStatus =
        fb.publishStatus ||
        (fb.visibility === 'private' || fb.status === 'draft' ? 'draft' : 'published');
      if (pubStatus === 'draft') draft++;
      else published++;
    }
    return { all: sectionBooks.length, published, draft };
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
        <div className="max-w-[1600px] mx-auto w-full space-y-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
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
                <div className="flex flex-wrap items-center gap-2.5">
                  <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-[#0F172A] tracking-tight truncate">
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
                  <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-[#EEF3FF] border border-[#D6E2FF] text-[10px] font-extrabold uppercase tracking-wider text-[#0145F2]">
                    {plan} · {activeOrg?.role || role || 'viewer'}
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-[#475569] mt-1">
                  {activeOrg
                    ? `Organization Workspace (${activeOrg.orgSlug})`
                    : organizations.length > 0
                      ? `Personal Workspace · ${organizations.length} organization workspace(s) available`
                      : 'Manage publications, configure security gates, and inspect reader analytics'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              {onOpenPlayground && (
                <button
                  type="button"
                  onClick={onOpenPlayground}
                  className="min-h-11 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#FFFFFF] hover:bg-[#EEF3FF] border border-slate-200/80 hover:border-[#D6E2FF] text-xs font-bold text-[#0F172A] hover:text-[#0145F2] shadow-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2]"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#0145F2]" />
                  <span>3D Physics Studio</span>
                </button>
              )}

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
                  className="min-h-11 inline-flex items-center justify-center gap-1.5 bg-[#0145F2] hover:bg-[#0037C8] active:scale-[0.98] text-[#FFFFFF] text-xs font-bold px-5 py-2.5 rounded-lg shadow-[0_8px_22px_rgba(1,69,242,0.24)] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2]"
                >
                  {freeLimitReached ? <Lock className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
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

          {!activeOrg && plan === 'free' && quotas && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-[#FFFFFF] border border-slate-200/80 px-4 py-3 shadow-[0_4px_16px_rgb(15,23,42,0.03)] text-xs">
              <div className="flex flex-wrap items-center gap-2 text-[#0F172A]">
                <span className="px-2 py-0.5 rounded-lg bg-[#EEF3FF] border border-[#D6E2FF] text-[#0145F2] text-[10px] font-extrabold uppercase">
                  Free Tier
                </span>
                <span className="tabular-nums">
                  Lifetime quota:{' '}
                  <strong>
                    {quotas.maxLifetimeEbooks !== null
                      ? `${quotas.ebooksUsed} / ${quotas.maxLifetimeEbooks}`
                      : quotas.ebooksUsed}
                  </strong>{' '}
                  ebooks generated · External link &amp; QR sharing unlocks on Standard.
                </span>
              </div>
              <button
                type="button"
                onClick={onOpenPricing}
                className="font-bold text-[#0145F2] hover:underline shrink-0"
              >
                Upgrade Plan
              </button>
            </div>
          )}

          {!activeOrg && plan === 'standard' && quotas && quotas.dailyShareLimit !== null && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-[#EEF3FF] border border-[#D6E2FF] px-4 py-3 text-xs">
              <span className="text-[#0F172A] tabular-nums">
                Standard Daily Share Quota (UTC): <strong>{quotas.sharesUsedToday} / {quotas.dailyShareLimit}</strong> used today ({quotas.sharesRemainingToday ?? 0} remaining).
              </span>
            </div>
          )}

          <WorkspaceStatsBar flipbooks={ownedFlipbooks} />

          {activeSection === 'mine' && (
            <div className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg p-3 sm:p-4 shadow-[0_4px_16px_rgb(15,23,42,0.03)] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-[#0F172A]">
                  <Folder className="w-4 h-4 text-[#0145F2]" />
                  <span>Folders</span>
                  {activeBreadcrumbs.length > 0 && (
                    <nav aria-label="Folder breadcrumbs" className="flex items-center gap-1 text-[#475569] font-medium ml-1">
                      <button
                        type="button"
                        onClick={() => setActiveCollectionId('all')}
                        className="hover:text-[#0145F2] transition"
                      >
                        All Ebooks
                      </button>
                      {activeBreadcrumbs.map((bc) => (
                        <React.Fragment key={bc.id}>
                          <ChevronRight className="w-3.5 h-3.5 text-[#94A3B8]" />
                          <button
                            type="button"
                            onClick={() => setActiveCollectionId(bc.id)}
                            className="hover:text-[#0145F2] transition truncate max-w-[140px]"
                          >
                            {bc.name}
                          </button>
                        </React.Fragment>
                      ))}
                    </nav>
                  )}
                </div>

                {canEdit && (
                  <div className="flex items-center gap-2">
                    {activeCollectionId !== 'all' && activeCollectionId !== 'unfiled' && (
                      <button
                        type="button"
                        onClick={() => {
                          const col = collections.find((c) => c.id === activeCollectionId);
                          if (col) setSharingCollection(col);
                        }}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold text-[#0F172A] bg-[#FFFFFF] border border-[#E2E8F0] hover:border-[#0145F2] hover:text-[#0145F2] transition"
                      >
                        <FolderInput className="w-3.5 h-3.5" />
                        <span>Share folder</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setCreatingFolderOpen((v) => !v)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold text-[#0145F2] bg-[#EEF3FF] hover:bg-[#E0E8FF] transition"
                    >
                      <FolderPlus className="w-3.5 h-3.5" />
                      <span>New folder</span>
                    </button>
                  </div>
                )}
              </div>

              {creatingFolderOpen && canEdit && (
                <form onSubmit={(e) => void handleCreateFolderSubmit(e)} className="flex flex-wrap items-center gap-2 pt-1">
                  <input
                    type="text"
                    value={newFolderName}
                    onChange={(e) => setNewFolderName(e.target.value)}
                    placeholder="Folder name (e.g., Grade 6 Science)..."
                    maxLength={80}
                    autoFocus
                    className="flex-1 min-w-[200px] px-3 py-1.5 text-xs rounded-lg border border-[#E2E8F0] focus:outline-none focus:border-[#0145F2]"
                  />
                  <div className="flex items-center gap-1">
                    {(['blue', 'emerald', 'amber', 'rose', 'teal', 'slate'] as CollectionColor[]).map((c) => (
                      <button
                        key={c}
                        type="button"
                        aria-label={`Color ${c}`}
                        onClick={() => setNewFolderColor(c)}
                        className={`w-5 h-5 rounded-full border-2 transition ${
                          c === 'blue'
                            ? 'bg-[#0145F2]'
                            : c === 'emerald'
                              ? 'bg-emerald-500'
                              : c === 'amber'
                                ? 'bg-amber-500'
                                : c === 'rose'
                                  ? 'bg-rose-500'
                                  : c === 'teal'
                                    ? 'bg-teal-500'
                                    : 'bg-slate-400'
                        } ${newFolderColor === c ? 'border-[#0F172A] scale-110' : 'border-transparent'}`}
                      />
                    ))}
                  </div>
                  <button
                    type="submit"
                    disabled={!newFolderName.trim()}
                    className="px-3 py-1.5 rounded-lg bg-[#0145F2] text-[#FFFFFF] text-xs font-bold disabled:opacity-50"
                  >
                    Create
                  </button>
                </form>
              )}

              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                <button
                  type="button"
                  onClick={() => setActiveCollectionId('all')}
                  className={`shrink-0 inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-bold border transition ${
                    activeCollectionId === 'all'
                      ? 'bg-[#0145F2] border-[#0145F2] text-[#FFFFFF]'
                      : 'bg-[#FFFFFF] border-[#E2E8F0] text-[#0F172A] hover:bg-slate-50'
                  }`}
                >
                  <span>All Ebooks</span>
                  <span className={`tabular-nums text-[11px] ${activeCollectionId === 'all' ? 'text-[#FFFFFF]/80' : 'text-[#64748B]'}`}>
                    {ownedFlipbooks.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveCollectionId('unfiled')}
                  onDragOver={(e) => {
                    if (!canEdit) return;
                    e.preventDefault();
                    setDragOverFolderId('unfiled');
                  }}
                  onDragLeave={() => setDragOverFolderId(null)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragOverFolderId(null);
                    const id = e.dataTransfer.getData('application/x-flipverse-ebook-id');
                    if (id && canEdit) void handleMoveBooks([id], null);
                  }}
                  className={`shrink-0 inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-bold border transition ${
                    dragOverFolderId === 'unfiled'
                      ? 'border-[#0145F2] ring-2 ring-[#0145F2]/30 bg-[#EEF3FF] text-[#0145F2]'
                      : activeCollectionId === 'unfiled'
                        ? 'bg-[#0145F2] border-[#0145F2] text-[#FFFFFF]'
                        : 'bg-[#FFFFFF] border-[#E2E8F0] text-[#0F172A] hover:bg-slate-50'
                  }`}
                >
                  <Inbox className="w-3.5 h-3.5" />
                  <span>Unfiled</span>
                  <span className={`tabular-nums text-[11px] ${activeCollectionId === 'unfiled' ? 'text-[#FFFFFF]/80' : 'text-[#64748B]'}`}>
                    {ownedFlipbooks.filter((b) => !b.collectionId).length}
                  </span>
                </button>

                {collectionsLoading && collections.length === 0 ? (
                  <div className="h-8 w-28 rounded-lg bg-slate-200/80 animate-pulse shrink-0" />
                ) : (
                  collections.map((col) => {
                    const isActive = activeCollectionId === col.id;
                    const isDropTarget = dragOverFolderId === col.id;
                    const dotClass =
                      col.color === 'emerald'
                        ? 'bg-emerald-500'
                        : col.color === 'amber'
                          ? 'bg-amber-500'
                          : col.color === 'rose'
                            ? 'bg-rose-500'
                            : col.color === 'teal'
                              ? 'bg-teal-500'
                              : col.color === 'slate'
                                ? 'bg-slate-400'
                                : 'bg-[#0145F2]';
                    return (
                      <div
                        key={col.id}
                        onDragOver={(e) => {
                          if (!canEdit) return;
                          e.preventDefault();
                          setDragOverFolderId(col.id);
                        }}
                        onDragLeave={() => setDragOverFolderId(null)}
                        onDrop={(e) => {
                          e.preventDefault();
                          setDragOverFolderId(null);
                          const id = e.dataTransfer.getData('application/x-flipverse-ebook-id');
                          if (id && canEdit) void handleMoveBooks([id], col.id).catch(() => undefined);
                        }}
                        className={`shrink-0 inline-flex items-center gap-1.5 pl-3 pr-2 py-1.5 rounded-lg text-xs font-bold border transition ${
                          isDropTarget
                            ? 'border-[#0145F2] ring-2 ring-[#0145F2]/30 bg-[#EEF3FF] text-[#0145F2]'
                            : isActive
                              ? 'bg-[#0145F2] border-[#0145F2] text-[#FFFFFF]'
                              : 'bg-[#FFFFFF] border-[#E2E8F0] text-[#0F172A] hover:bg-slate-50'
                        }`}
                      >
                        {renamingFolderId === col.id ? (
                          <form onSubmit={(e) => void handleRenameFolderSubmit(e, col)} className="inline-flex items-center gap-1">
                            <input
                              type="text"
                              value={renameFolderValue}
                              onChange={(e) => setRenameFolderValue(e.target.value)}
                              onBlur={() => setRenamingFolderId(null)}
                              maxLength={80}
                              autoFocus
                              className="w-28 px-1.5 py-0.5 rounded bg-[#FFFFFF] text-[#0F172A] text-xs focus:outline-none"
                            />
                          </form>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setActiveCollectionId(col.id)}
                            className="inline-flex items-center gap-2"
                          >
                            <span className={`w-2 h-2 rounded-full ${isActive ? 'bg-[#FFFFFF]' : dotClass}`} />
                            <span>{col.depth > 1 ? `${'↳ '.repeat(col.depth - 1)}${col.name}` : col.name}</span>
                            <span className={`tabular-nums text-[11px] ${isActive ? 'text-[#FFFFFF]/80' : 'text-[#64748B]'}`}>
                              {col.bookCount}
                            </span>
                          </button>
                        )}
                        {canEdit && renamingFolderId !== col.id && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setRenamingFolderId(col.id);
                                setRenameFolderValue(col.name);
                              }}
                              aria-label={`Rename folder ${col.name}`}
                              title="Rename folder"
                              className={`p-0.5 rounded hover:bg-black/10 transition ${isActive ? 'text-[#FFFFFF]/80' : 'text-[#94A3B8] hover:text-[#0145F2]'}`}
                            >
                              <Edit2 className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteFolder(col)}
                              aria-label={`Delete folder ${col.name}`}
                              title="Delete folder (keeps ebooks)"
                              className={`p-0.5 rounded hover:bg-black/10 transition ${isActive ? 'text-[#FFFFFF]/80' : 'text-[#94A3B8] hover:text-red-600'}`}
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {(activeSection === 'mine' || activeSection === 'shared') && (
            <div className="bg-[#FFFFFF] border border-slate-200/80 rounded-lg p-3 sm:p-4 shadow-[0_6px_24px_rgb(15,23,42,0.04)] space-y-3">
              <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5 flex-1">
                  <div className="relative flex-1 min-w-[220px] max-w-lg">
                    <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      aria-label="Search workspace flipbooks"
                      placeholder="Search flipbooks by title or description..."
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      className="w-full min-h-[42px] pl-9 pr-9 py-2 rounded-lg bg-[#EDF1F5]/75 border border-slate-200/80 text-xs text-[#0F172A] placeholder:text-[#64748B] focus:outline-none focus:bg-[#FFFFFF] focus:border-[#0145F2] focus:ring-2 focus:ring-[#0145F2]/20"
                    />
                    {search.trim() && (
                      <button
                        type="button"
                        onClick={() => setSearch('')}
                        aria-label="Clear search query"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-lg text-[#64748B] hover:text-[#0F172A] hover:bg-[#EDF1F5]"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="inline-flex items-center p-1 rounded-lg bg-[#EDF1F5] border border-slate-200/80">
                    {(['all', 'published', 'draft'] as const).map((status) => (
                      <button
                        key={status}
                        type="button"
                        onClick={() => setStatusFilter(status)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold capitalize transition inline-flex items-center gap-1.5 ${
                          statusFilter === status
                            ? 'bg-[#FFFFFF] text-[#0145F2] shadow-sm'
                            : 'text-[#475569] hover:text-[#0F172A]'
                        }`}
                      >
                        <span>{status}</span>
                        <span className="text-[10px] text-[#64748B] tabular-nums">
                          {statusCounts[status]}
                        </span>
                      </button>
                    ))}
                  </div>

                  <SelectDropdown<SortOption>
                    ariaLabel="Sort flipbooks"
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
                    <button
                      type="button"
                      onClick={() => setViewMode('compact')}
                      aria-label="Compact grid view"
                      title="Compact Grid"
                      className={`p-2 rounded-lg transition ${
                        viewMode === 'compact' ? 'bg-[#FFFFFF] text-[#0145F2] shadow-sm' : 'text-[#64748B] hover:text-[#0F172A]'
                      }`}
                    >
                      <Grid className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode('large')}
                      aria-label="Large grid view"
                      title="Large Grid"
                      className={`p-2 rounded-lg transition ${
                        viewMode === 'large' ? 'bg-[#FFFFFF] text-[#0145F2] shadow-sm' : 'text-[#64748B] hover:text-[#0F172A]'
                      }`}
                    >
                      <LayoutGrid className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode('list')}
                      aria-label="List view"
                      title="List View"
                      className={`p-2 rounded-lg transition ${
                        viewMode === 'list' ? 'bg-[#FFFFFF] text-[#0145F2] shadow-sm' : 'text-[#64748B] hover:text-[#0F172A]'
                      }`}
                    >
                      <ListIcon className="w-4 h-4" />
                    </button>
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
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0145F2] hover:bg-[#0037C8] text-[#FFFFFF] font-bold transition"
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
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-[#FFFFFF] font-bold transition disabled:opacity-50"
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
              className={`px-4 py-3 rounded-lg border shadow-sm flex items-center gap-2.5 text-xs font-bold ${
                toast.kind === 'error'
                  ? 'bg-[#FEF2F2] border-[#DC2626]/25 text-[#DC2626]'
                  : 'bg-[#FFFFFF] border-[#D6E2FF] text-[#0145F2]'
              }`}
            >
              {toast.kind === 'error' ? <AlertCircle className="w-4 h-4 shrink-0" /> : <CheckCircle2 className="w-4 h-4 shrink-0" />}
              <span>{toast.text}</span>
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
            <div className="bg-[#FFFFFF] rounded-lg border border-slate-200/80 shadow-[0_8px_30px_rgb(15,23,42,0.04)] p-6 space-y-4">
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
            <DashboardGridSkeleton density={viewMode === 'large' ? 'large' : 'compact'} count={8} />
          ) : error ? (
            <div className="bg-[#FFFFFF] rounded-lg p-12 text-center border border-red-200 shadow-[0_8px_30px_rgb(15,23,42,0.04)] space-y-3">
              <div className="w-12 h-12 rounded-lg bg-red-50 text-red-600 flex items-center justify-center mx-auto">
                <AlertCircle className="w-6 h-6" />
              </div>
              <h3 className="text-base font-extrabold text-[#0F172A]">Unable to load workspace ebooks</h3>
              <p className="text-xs text-[#475569] max-w-md mx-auto">{error}</p>
              {onRetry && (
                <button
                  type="button"
                  onClick={onRetry}
                  className="min-h-11 inline-flex items-center gap-1.5 px-5 py-2.5 bg-[#0145F2] hover:bg-[#0037C8] text-[#FFFFFF] text-xs font-bold rounded-lg transition"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Retry Loading Workspace</span>
                </button>
              )}
            </div>
          ) : filteredBooks.length === 0 ? (
            <div className="bg-[#FFFFFF] rounded-lg p-12 text-center border-2 border-dashed border-slate-200/90 shadow-[0_8px_30px_rgb(15,23,42,0.03)] space-y-4">
              <div className="w-14 h-14 bg-[#EEF3FF] border border-[#D6E2FF] text-[#0145F2] rounded-lg flex items-center justify-center mx-auto">
                <UploadCloud className="w-7 h-7" />
              </div>
              <div>
                <h3 className="text-base sm:text-lg font-extrabold text-[#0F172A]">
                  {search.trim() || statusFilter !== 'all'
                    ? 'No matching flipbooks found'
                    : 'No flipbooks yet — upload your first PDF'}
                </h3>
                <p className="text-xs text-[#475569] max-w-sm mx-auto mt-1">
                  {search.trim() || statusFilter !== 'all'
                    ? 'Try adjusting your search query or status filter.'
                    : 'Upload a PDF to create an interactive 3D publication.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-3">
                {canUploadFlipbook && !search.trim() && statusFilter === 'all' && activeSection === 'mine' && (
                  <button
                    type="button"
                    onClick={() => setUploadModalOpen(true)}
                    className="min-h-11 inline-flex items-center gap-1.5 bg-[#0145F2] hover:bg-[#0037C8] text-[#FFFFFF] font-bold text-xs px-5 py-2.5 rounded-lg shadow-[0_6px_18px_rgba(1,69,242,0.22)] transition"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Upload First PDF</span>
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
          ) : viewMode === 'list' ? (
            <FlipbookTable
              flipbooks={filteredBooks}
              canManage={canManageBook}
              canDelete={canDeleteBook}
              canShare={canShareBook}
              selectionMode={selectionMode}
              selectedIds={selectedIds}
              activeMenuBookId={menuState?.flipbook.id ?? null}
              onToggleSelect={toggleSelectId}
              onOpenMenu={(fb, anchorEl) =>
                setMenuState((prev) =>
                  prev?.flipbook.id === fb.id ? null : { flipbook: fb, anchorEl: anchorEl ?? null }
                )
              }
              onOpenReader={onSelectFlipbook}
              onEdit={onEditFlipbook}
              onShare={handleShareRequest}
              onDelete={setDeletingBook}
            />
          ) : (
            <FlipbookGrid
              flipbooks={filteredBooks}
              density={viewMode as GridDensity}
              selectionMode={selectionMode}
              canDrag={canEdit && activeSection === 'mine'}
              selectedIds={selectedIds}
              activeMenuBookId={menuState?.flipbook.id ?? null}
              onToggleSelect={toggleSelectId}
              onOpenMenu={(fb, anchorEl) =>
                setMenuState((prev) =>
                  prev?.flipbook.id === fb.id ? null : { flipbook: fb, anchorEl: anchorEl ?? null }
                )
              }
              onOpenReader={onSelectFlipbook}
            />
          )}
        </div>
      </div>

      <CardActionMenu
        flipbook={menuState?.flipbook ?? null}
        anchorEl={menuState?.anchorEl ?? null}
        canEdit={menuState ? canManageBook(menuState.flipbook) : false}
        canDelete={menuState ? canDeleteBook(menuState.flipbook) : false}
        canShare={menuState ? canShareBook(menuState.flipbook) : false}
        isEnterpriseViewer={isEnterpriseViewer}
        plan={plan}
        dailyShareUsageText={dailyShareText}
        isSelected={menuState ? selectedIds.has(menuState.flipbook.id) : false}
        onClose={() => setMenuState(null)}
        onPublishSettings={(fb) => setPublishSettingsBook(fb)}
        onOpenEditor={onEditFlipbook}
        onPreview={onSelectFlipbook}
        onShare={handleShareRequest}
        onCopyLink={(fb) => void handleCopyShareLink(fb)}
        onMoveToFolder={(fb) => setMoveModalBooks([fb])}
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

      <UploadFlipbookModal
        isOpen={uploadModalOpen}
        onClose={() => setUploadModalOpen(false)}
        activeOrgId={activeOrg?.orgId}
        onCreateFlipbook={async (book) => {
          const targetCollectionId =
            activeSection === 'mine' && activeCollectionId !== 'all' && activeCollectionId !== 'unfiled'
              ? activeCollectionId
              : undefined;
          await onCreateFlipbook({ ...book, collectionId: targetCollectionId });
          await Promise.all([refreshAccess(), loadCollections()]);
        }}
        onCreatedSuccess={(title) => notify(`Created "${title}" in your workspace.`)}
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
        type="collection"
        id={sharingCollection?.id || ''}
        title={sharingCollection?.name || ''}
        onClose={() => setSharingCollection(null)}
        onOpenPricing={onOpenPricing}
      />
    </div>
  );
};
