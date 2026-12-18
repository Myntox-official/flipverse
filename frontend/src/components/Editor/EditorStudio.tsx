import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQueries } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'motion/react';
import { DRAWER_SPRING, POPOVER_SPRING } from '../../lib/motion';
import {
  ArrowLeft, Palette, SlidersHorizontal, Layers, ExternalLink,
  AlertCircle, ChevronLeft, ChevronRight, ZoomIn, ZoomOut,
  Cloud, Globe, RefreshCw, Save, PanelLeft, X, Trash2
} from 'lucide-react';
import {
  AnimatedCheckIcon,
  AnimatedEyeIcon,
  AnimatedPenLineIcon,
  AnimatedRedoIcon,
  AnimatedShareIcon,
  AnimatedUndoIcon
} from '../icons/animated';
import { useShallow } from 'zustand/react/shallow';
import type { EditorPayload, Flipbook, PlanLimits } from '../../types';
import { useEditorStore, useEditorSaveStatus } from '../../stores/useEditorStore';
import {
  buildDefaultPageManifest,
  createDefaultLeadFormConfig,
  createDefaultReaderInputConfig,
  mergeStyleConfig
} from '../../utils/editorDefaults';
import { StyleAccordion } from './StyleAccordion';
import { SettingsAccordion } from './SettingsAccordion';
import { InteractionsAccordion } from './InteractionsAccordion';
import { EditorPageCanvas } from './EditorPageCanvas';
import { InteractionPayloadEditor } from './InteractionPayloadEditor';
import { authFetch } from '../../services/rbacApi';
import { api } from '../../services/api';
import { queryClient, queryKeys } from '../../lib/query-client';
import { predecodeFlipbookImages } from '../../hooks/usePrefetchFlipbook';
import { getErrorMessage } from '../../utils/errors';
import { computeSpreadPair } from '../../utils/spreadLayout';
import { useUnsavedChanges } from '../../hooks/useUnsavedChanges';

const FlipbookViewer = lazy(() =>
  import('../FlipbookViewer/FlipbookViewer').then((m) => ({ default: m.FlipbookViewer }))
);

interface EditorStudioProps {
  flipbook: Flipbook;
  onSave: (updated: Flipbook) => Promise<void>;
  onFlipbookSync?: (updated: Flipbook) => void;
  onDuplicated?: (copy: Flipbook) => void;
  onPublish: () => void;
  onBack: () => void;
  userPlan?: PlanLimits;
}

type SidebarTab = 'style' | 'settings' | 'interactions';

interface CustomDomainRecord {
  domain: string;
  flipbookId?: string;
  status?: string;
  sslStatus?: string;
  cnameTarget?: string;
  verificationDns?: { type: string; name: string; value: string };
}

const TABS: { key: SidebarTab; label: string; icon: React.ReactNode }[] = [
  { key: 'style', label: 'Style', icon: <Palette size={15} strokeWidth={1.75} aria-hidden="true" /> },
  { key: 'settings', label: 'Settings', icon: <SlidersHorizontal size={15} strokeWidth={1.75} aria-hidden="true" /> },
  { key: 'interactions', label: 'Hotspots', icon: <Layers size={15} strokeWidth={1.75} aria-hidden="true" /> }
];

export const EditorStudio: React.FC<EditorStudioProps> = ({
  flipbook: initialFlipbook,
  onSave,
  onFlipbookSync,
  onDuplicated,
  onPublish,
  onBack
}) => {
  const {
    ebookId,
    storeFlipbook,
    styleConfig,
    pageManifest,
    leadFormConfig,
    readerInputConfig,
    passwordProtected,
    interactions,
    currentPageIndex,
    setCurrentPageIndex,
    zoomLevel,
    setZoomLevel,
    setActiveSection,
    selectedInteractionId,
    setSelectedInteractionId,
    initFromFlipbook,
    replaceFlipbookSnapshot,
    saveNow,
    undo,
    redo,
    undoStack,
    redoStack,
    resetStore
  } = useEditorStore(
    useShallow((s) => ({
      ebookId: s.ebookId,
      storeFlipbook: s.flipbook,
      styleConfig: s.styleConfig,
      pageManifest: s.pageManifest,
      leadFormConfig: s.leadFormConfig,
      readerInputConfig: s.readerInputConfig,
      passwordProtected: s.passwordProtected,
      interactions: s.interactions,
      currentPageIndex: s.currentPageIndex,
      setCurrentPageIndex: s.setCurrentPageIndex,
      zoomLevel: s.zoomLevel,
      setZoomLevel: s.setZoomLevel,
      setActiveSection: s.setActiveSection,
      selectedInteractionId: s.selectedInteractionId,
      setSelectedInteractionId: s.setSelectedInteractionId,
      initFromFlipbook: s.initFromFlipbook,
      replaceFlipbookSnapshot: s.replaceFlipbookSnapshot,
      saveNow: s.saveNow,
      undo: s.undo,
      redo: s.redo,
      undoStack: s.undoStack,
      redoStack: s.redoStack,
      resetStore: s.resetStore
    }))
  );

  const saveStatus = useEditorSaveStatus();
  useUnsavedChanges(saveStatus.isDirty || saveStatus.isSaving);

  const [fetchError, setFetchError] = useState<string | null>(null);
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>('style');
  const [studioMode, setStudioMode] = useState<'edit' | 'preview'>('edit');
  const [spreadMode, setSpreadMode] = useState<'spread' | 'single'>('spread');
  const [mobileToolsOpen, setMobileToolsOpen] = useState(false);

  const [customDomainInput, setCustomDomainInput] = useState('');
  const [activeDomainRecord, setActiveDomainRecord] = useState<CustomDomainRecord | null>(null);
  const [isDomainLoading, setIsDomainLoading] = useState(false);
  const [domainMessage, setDomainMessage] = useState<string | null>(null);
  const [isSyncingR2, setIsSyncingR2] = useState(false);
  const [syncR2Message, setSyncR2Message] = useState<string | null>(null);
  const [syncR2Kind, setSyncR2Kind] = useState<'success' | 'error'>('success');

  const seededBookIdRef = useRef<string | null>(null);
  const hydratedPayloadAtRef = useRef<string | null>(null);
  const initialFlipbookRef = useRef(initialFlipbook);
  initialFlipbookRef.current = initialFlipbook;

  // Seed Studio synchronously on frame 1 from cache / Dashboard summary — zero blank spinner
  useEffect(() => {
    const targetId = initialFlipbook.id;
    if (seededBookIdRef.current === targetId) return;
    seededBookIdRef.current = targetId;
    hydratedPayloadAtRef.current = null;
    setFetchError(null);

    const cachedEditor = queryClient.getQueryData<Awaited<ReturnType<typeof api.getEditorPayload>>>(
      queryKeys.ebooks.editor(targetId)
    );
    if (cachedEditor) {
      useEditorStore.getState().initFromEditorPayload(cachedEditor);
      predecodeFlipbookImages(cachedEditor.flipbook ?? initialFlipbookRef.current);
      return;
    }

    const cachedDetail = queryClient.getQueryData<Flipbook>(queryKeys.ebooks.detail(targetId));
    const seed = cachedDetail ?? initialFlipbookRef.current;
    initFromFlipbook(seed);
    predecodeFlipbookImages(seed);
  }, [initialFlipbook.id, initFromFlipbook]);

  const [editorQuery, domainsQuery] = useQueries({
    queries: [
      {
        queryKey: queryKeys.ebooks.editor(initialFlipbook.id),
        staleTime: 60 * 1000,
        refetchOnWindowFocus: false,
        queryFn: async (): Promise<EditorPayload> => {
          try {
            return await api.getEditorPayload(initialFlipbook.id);
          } catch {
            const fullBook = await api.getFlipbookById(initialFlipbook.id);
            return {
              flipbook: fullBook,
              styleConfig: fullBook.styleConfig ?? mergeStyleConfig(fullBook),
              pageManifest:
                fullBook.pageManifest && fullBook.pageManifest.length > 0
                  ? fullBook.pageManifest
                  : buildDefaultPageManifest(fullBook.pages),
              leadFormConfig: fullBook.leadFormConfig ?? createDefaultLeadFormConfig(),
              readerInputConfig: fullBook.readerInputConfig ?? createDefaultReaderInputConfig(),
              passwordProtected: Boolean(fullBook.passwordProtected || fullBook.hasPassword),
              interactions: fullBook.interactions || []
            };
          }
        }
      },
      {
        queryKey: queryKeys.customDomains.list(initialFlipbook.id),
        staleTime: 60 * 1000,
        refetchOnWindowFocus: false,
        queryFn: async () => {
          const res = await authFetch(`/api/flipbooks/${encodeURIComponent(initialFlipbook.id)}/custom-domains`);
          if (!res.ok) return [] as CustomDomainRecord[];
          const records = (await res.json()) as CustomDomainRecord[];
          return Array.isArray(records) ? records : [];
        }
      }
    ]
  });

  useEffect(() => {
    if (!editorQuery.data) return;
    const key = `${initialFlipbook.id}:${editorQuery.dataUpdatedAt}`;
    if (hydratedPayloadAtRef.current === key) return;
    hydratedPayloadAtRef.current = key;
    useEditorStore.getState().initFromEditorPayload(editorQuery.data);
    predecodeFlipbookImages(editorQuery.data.flipbook ?? initialFlipbookRef.current);
    setFetchError(null);
  }, [editorQuery.data, editorQuery.dataUpdatedAt, initialFlipbook.id]);

  useEffect(() => {
    if (editorQuery.isError && !editorQuery.data && (initialFlipbookRef.current.pages?.length ?? 0) === 0) {
      setFetchError('Unable to load full page previews. Please retry.');
    }
  }, [editorQuery.isError, editorQuery.data]);

  useEffect(() => {
    const records = domainsQuery.data;
    if (!records) return;
    if (records.length > 0) {
      setActiveDomainRecord(records[0]);
      setCustomDomainInput((prev) => prev || records[0].domain);
    } else {
      setActiveDomainRecord(null);
    }
  }, [domainsQuery.data]);

  const isFetchingPayload = editorQuery.isFetching;

  useEffect(() => {
    if (styleConfig.pageEffect.mode === 'onepage' || styleConfig.pageEffect.mode === 'one_page') {
      setSpreadMode('single');
    } else if (
      styleConfig.pageEffect.mode === 'book' ||
      styleConfig.pageEffect.mode === 'magazine' ||
      styleConfig.pageEffect.mode === 'album'
    ) {
      setSpreadMode('spread');
    }
  }, [styleConfig.pageEffect.mode]);

  useEffect(() => {
    return () => {
      resetStore();
    };
  }, [resetStore]);

  const onFlipbookSyncRef = useRef(onFlipbookSync);
  onFlipbookSyncRef.current = onFlipbookSync;
  const lastSyncedAtRef = useRef<string | null>(null);

  useEffect(() => {
    if (!storeFlipbook || !onFlipbookSyncRef.current || !saveStatus.lastSavedAt) return;
    if (storeFlipbook.id !== initialFlipbook.id) return;
    if (lastSyncedAtRef.current === saveStatus.lastSavedAt) return;
    lastSyncedAtRef.current = saveStatus.lastSavedAt;
    onFlipbookSyncRef.current(storeFlipbook);
  }, [storeFlipbook, saveStatus.lastSavedAt, initialFlipbook.id]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const meta = e.metaKey || e.ctrlKey;
      if (!meta) return;
      if (e.key === 'z' && !e.shiftKey) {
        e.preventDefault();
        undo();
      }
      if ((e.key === 'z' && e.shiftKey) || e.key === 'y') {
        e.preventDefault();
        redo();
      }
      if (e.key === 's') {
        e.preventDefault();
        saveNow()
          .then((updated) => {
            if (updated) void onSave(updated);
          })
          .catch(() => {});
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [undo, redo, saveNow, onSave]);

  const handleSaveNow = async () => {
    const updated = await saveNow();
    if (updated) {
      onFlipbookSync?.(updated);
      await onSave(updated);
    }
  };

  const handleBackClick = async () => {
    if (useEditorStore.getState().isDirty) {
      const saved = await saveNow();
      if (saved) onFlipbookSync?.(saved);
    } else if (storeFlipbook) {
      onFlipbookSync?.(storeFlipbook);
    }
    onBack();
  };

  const handleTogglePreviewMode = async (mode: 'edit' | 'preview') => {
    if (mode === 'preview' && useEditorStore.getState().isDirty) {
      const saved = await saveNow();
      if (saved) onFlipbookSync?.(saved);
    }
    setStudioMode(mode);
  };

  const handleTabChange = (tab: SidebarTab) => {
    setSidebarTab(tab);
    if (tab === 'style') setActiveSection('style');
    else if (tab === 'settings') setActiveSection('settings');
    else setActiveSection('interactions');
  };

  const isSingleView = spreadMode === 'single' || styleConfig.pageEffect.mode === 'onepage' || styleConfig.pageEffect.mode === 'one_page' || pageManifest.length <= 1;
  const currentPageLabel = `Page ${currentPageIndex + 1} of ${Math.max(1, pageManifest.length)}`;
  const [spreadLeft] = computeSpreadPair(currentPageIndex + 1, Math.max(1, pageManifest.length));
  const canStepPrev = isSingleView ? currentPageIndex > 0 : (spreadLeft ?? 1) > 1;
  const canStepNext = isSingleView
    ? currentPageIndex < pageManifest.length - 1
    : (spreadLeft ?? 1) + 2 <= pageManifest.length;

  const handleStepPrev = () => {
    if (isSingleView) {
      setCurrentPageIndex(Math.max(0, currentPageIndex - 1));
    } else {
      const nextPage = Math.max(1, (spreadLeft ?? 1) - 2);
      setCurrentPageIndex(nextPage - 1);
    }
  };

  const handleStepNext = () => {
    if (isSingleView) {
      setCurrentPageIndex(Math.min(pageManifest.length - 1, currentPageIndex + 1));
    } else {
      const nextPage = Math.min(pageManifest.length, (spreadLeft ?? 1) + 2);
      setCurrentPageIndex(nextPage - 1);
    }
  };

  const livePreviewFlipbook = useMemo<Flipbook>(() => {
    const base = storeFlipbook || initialFlipbook;
    const visiblePages = pageManifest
      .filter((p) => !p.isHidden)
      .map((p, idx) => ({
        pageNumber: idx + 1,
        imageUrl: p.imageUrl || p.highResUrl || '',
        lowResUrl: p.lowResUrl,
        highResUrl: p.highResUrl,
        width: p.width || 600,
        height: p.height || 850,
        text: p.text
      }));

    return {
      ...base,
      title: styleConfig.titleCard.title || base.title,
      subtitle: styleConfig.titleCard.subtitle,
      styleConfig,
      pageManifest,
      pages: visiblePages.length > 0 ? visiblePages : base.pages,
      leadFormConfig,
      readerInputConfig,
      passwordProtected,
      interactions
    };
  }, [storeFlipbook, initialFlipbook, styleConfig, pageManifest, leadFormConfig, readerInputConfig, passwordProtected, interactions]);

  // Authenticated owners always preview via /view/:id so Draft flipbooks open cleanly without requiring a public share link
  const externalPreviewUrl = `/view/${encodeURIComponent(initialFlipbook.id)}`;

  const handleAddCustomDomain = async () => {
    if (!customDomainInput.trim()) return;
    setIsDomainLoading(true);
    setDomainMessage(null);
    try {
      const res = await authFetch('/api/custom-domains', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ domain: customDomainInput.trim(), flipbookId: initialFlipbook.id })
      });
      const data = (await res.json()) as CustomDomainRecord;
      if (!res.ok) throw new Error((data as unknown as { error?: string }).error ?? 'Failed');
      setActiveDomainRecord(data);
      setDomainMessage('Domain registered! Point your DNS CNAME to complete verification.');
    } catch (err: unknown) {
      setDomainMessage(`Error: ${getErrorMessage(err)}`);
    } finally {
      setIsDomainLoading(false);
    }
  };

  const handleVerifyCustomDomain = async () => {
    if (!activeDomainRecord?.domain) return;
    setIsDomainLoading(true);
    setDomainMessage(null);
    try {
      const res = await authFetch(`/api/custom-domains/${encodeURIComponent(activeDomainRecord.domain)}/status`);
      const data = (await res.json()) as CustomDomainRecord;
      if (!res.ok) throw new Error((data as unknown as { error?: string }).error ?? 'Check failed');
      setActiveDomainRecord((prev) => (prev ? { ...prev, ...data } : data));
      setDomainMessage(`SSL is ${data.sslStatus ?? 'active'}`);
    } catch (err: unknown) {
      setDomainMessage(`Error: ${getErrorMessage(err)}`);
    } finally {
      setIsDomainLoading(false);
    }
  };

  const handleRemoveCustomDomain = async () => {
    if (!activeDomainRecord?.domain) return;
    setIsDomainLoading(true);
    setDomainMessage(null);
    try {
      const res = await authFetch(`/api/custom-domains/${encodeURIComponent(activeDomainRecord.domain)}`, {
        method: 'DELETE'
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? 'Failed to remove domain');
      setActiveDomainRecord(null);
      setCustomDomainInput('');
      setDomainMessage('Custom domain removed.');
    } catch (err: unknown) {
      setDomainMessage(`Error: ${getErrorMessage(err)}`);
    } finally {
      setIsDomainLoading(false);
    }
  };

  const handleSyncToR2 = async () => {
    if (isSyncingR2 || !ebookId) return;
    setIsSyncingR2(true);
    setSyncR2Message(null);
    try {
      const res = await authFetch(`/api/ebooks/${encodeURIComponent(ebookId)}/sync-r2`, { method: 'POST' });
      const data = (await res.json().catch(() => ({}))) as { message?: string; error?: string; flipbook?: Flipbook };
      if (!res.ok) {
        throw new Error(data.error || `Sync failed (${res.status})`);
      }
      if (data.flipbook) {
        replaceFlipbookSnapshot(data.flipbook);
        onFlipbookSync?.(data.flipbook);
      }
      setSyncR2Kind('success');
      setSyncR2Message(data.message ?? 'Sync complete');
    } catch (err: unknown) {
      setSyncR2Kind('error');
      setSyncR2Message(`Error: ${getErrorMessage(err)}`);
    } finally {
      setIsSyncingR2(false);
    }
  };

  const handleNotify = useCallback((msg: string, kind: 'success' | 'error' = 'success') => {
    setSyncR2Kind(kind);
    setSyncR2Message(msg);
    setTimeout(() => setSyncR2Message(null), 4000);
  }, []);

  const handleDuplicated = useCallback(
    (copy: Flipbook) => {
      onDuplicated?.(copy);
    },
    [onDuplicated]
  );

  const sidebarInner = (
    <>
      <div className="p-2 border-b border-slate-200/80 bg-[#EDF1F5]/75">
        <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[#EDF1F5] border border-slate-200/80">
          {TABS.map((tab) => {
            const active = sidebarTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => handleTabChange(tab.key)}
                aria-pressed={active}
                className={`relative py-2 text-xs font-bold rounded-lg flex items-center justify-center gap-1.5 transition-colors duration-150 ${
                  active ? 'text-[#0145F2]' : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="editor-sidebar-tab-pill"
                    transition={POPOVER_SPRING}
                    className="absolute inset-0 rounded-lg bg-[#FFFFFF] border border-[#D6E2FF] shadow-sm"
                  />
                )}
                <span className="relative z-10 flex items-center gap-1.5">
                  {tab.icon}
                  <span>{tab.label}</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={sidebarTab}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            className="h-full"
          >
            {sidebarTab === 'style' && ebookId && (
              <StyleAccordion
                ebookId={ebookId}
                totalPages={pageManifest.length}
                onNotify={handleNotify}
              />
            )}
            {sidebarTab === 'settings' && ebookId && (
              <SettingsAccordion
                ebookId={ebookId}
                onDuplicated={handleDuplicated}
                onNotify={handleNotify}
              />
            )}
            {sidebarTab === 'interactions' && <InteractionsAccordion onNotify={handleNotify} />}
          </motion.div>
        </AnimatePresence>
      </div>

      {sidebarTab === 'settings' && (
        <div className="border-t border-slate-200/80 p-3.5 space-y-3 bg-[#EDF1F5]/40">
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#0F172A]">
              <Globe size={13} className="text-[#0145F2]" />
              <span>Custom Domain</span>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="catalog.mybrand.com"
                value={customDomainInput}
                onChange={(e) => setCustomDomainInput(e.target.value)}
                className="flex-1 min-w-0 text-xs rounded-lg border border-slate-200/90 bg-white px-2.5 py-2 text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#0145F2] focus:ring-2 focus:ring-[#0145F2]/15 transition-all"
              />
              <button
                type="button"
                onClick={() => void handleAddCustomDomain()}
                disabled={isDomainLoading || !customDomainInput.trim()}
                className="px-3 py-1.5 text-xs font-bold bg-[#0145F2] hover:bg-[#0035C0] disabled:opacity-50 text-white rounded-lg transition-all active:scale-95"
              >
                {isDomainLoading ? '…' : 'Connect'}
              </button>
            </div>
            {domainMessage && <p className="text-xs text-[#475569]">{domainMessage}</p>}
            {activeDomainRecord && (
              <div className="p-2.5 bg-[#EEF3FF] border border-[#D6E2FF] rounded-lg text-xs text-[#0F172A] space-y-1">
                <div className="flex justify-between gap-2">
                  <span className="font-bold truncate">{activeDomainRecord.domain}</span>
                  <span className="text-[10px] font-extrabold text-[#0145F2] uppercase shrink-0">
                    SSL: {activeDomainRecord.sslStatus ?? 'Pending'}
                  </span>
                </div>
                {activeDomainRecord.verificationDns && (
                  <p className="font-mono text-[10px] break-all text-[#475569]">
                    CNAME {activeDomainRecord.verificationDns.name} → {activeDomainRecord.verificationDns.value}
                  </p>
                )}
                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => void handleVerifyCustomDomain()}
                    disabled={isDomainLoading}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0145F2] hover:underline"
                  >
                    <RefreshCw size={10} className={isDomainLoading ? 'animate-spin' : ''} />
                    <span>Check DNS &amp; SSL</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRemoveCustomDomain()}
                    disabled={isDomainLoading}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-[#BE123C] hover:underline"
                  >
                    <Trash2 size={10} />
                    <span>Disconnect</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-200/70">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#0F172A]">
              <Cloud size={13} className="text-[#0145F2]" />
              <span>Sync to R2</span>
            </div>
            <button
              type="button"
              onClick={() => void handleSyncToR2()}
              disabled={isSyncingR2}
              className="text-xs font-bold text-[#0145F2] hover:text-[#0035C0] hover:underline disabled:opacity-50 inline-flex items-center gap-1 active:scale-95 transition-all"
            >
              <Cloud size={12} className={isSyncingR2 ? 'animate-bounce' : ''} />
              <span>{isSyncingR2 ? 'Syncing…' : 'Sync Pages'}</span>
            </button>
          </div>
          {syncR2Message && <p className="text-xs text-[#475569]">{syncR2Message}</p>}
        </div>
      )}
    </>
  );

  return (
    <div className="flex flex-col h-screen bg-[#EDF1F5] overflow-hidden">
      <header className="flex items-center justify-between gap-3 px-4 py-2.5 bg-white/95 backdrop-blur-md border-b border-[#E2E8F0] shadow-card flex-shrink-0 z-30">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => setMobileToolsOpen(true)}
            aria-label="Open studio tools"
            className="lg:hidden p-2 rounded-lg border border-slate-200/90 bg-[#EDF1F5] text-[#475569] hover:text-[#0145F2] hover:bg-[#EEF3FF] transition-all active:scale-95"
          >
            <PanelLeft size={16} />
          </button>
          <button
            type="button"
            onClick={() => void handleBackClick()}
            aria-label="Back to dashboard"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#EDF1F5] hover:bg-[#EEF3FF] border border-slate-200/80 text-xs font-bold text-[#475569] hover:text-[#0145F2] transition-all active:scale-95"
          >
            <ArrowLeft size={15} />
            <span className="hidden sm:inline">Back</span>
          </button>
          <div className="hidden sm:block w-px h-5 bg-slate-200" />
          <span className="text-sm font-extrabold text-[#0F172A] truncate max-w-xs">
            {storeFlipbook?.title || initialFlipbook.title}
          </span>
          {fetchError && (
            <span className="text-xs text-[#B45309] flex items-center gap-1 font-semibold">
              <AlertCircle size={12} />
              Offline mode
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 flex-shrink-0">
          <div className="inline-flex items-center rounded-lg bg-[#EDF1F5] border border-slate-200/80 p-0.5">
            <button
              type="button"
              onClick={undo}
              disabled={undoStack.length === 0}
              aria-label="Undo"
              title="Undo (Cmd/Ctrl+Z)"
              className="p-1.5 rounded-lg text-[#475569] hover:text-[#0F172A] hover:bg-white disabled:opacity-30 transition-all active:scale-95"
            >
              <AnimatedUndoIcon size={15} />
            </button>
            <button
              type="button"
              onClick={redo}
              disabled={redoStack.length === 0}
              aria-label="Redo"
              title="Redo (Cmd/Ctrl+Shift+Z)"
              className="p-1.5 rounded-lg text-[#475569] hover:text-[#0F172A] hover:bg-white disabled:opacity-30 transition-all active:scale-95"
            >
              <AnimatedRedoIcon size={15} />
            </button>
          </div>

          <div className="hidden sm:block w-px h-5 bg-slate-200" />

          <AnimatePresence mode="wait">
            {saveStatus.isSaving ? (
              <motion.span
                key="saving"
                initial={{ opacity: 0, y: 2 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -2 }}
                className="text-xs font-semibold text-[#475569] flex items-center gap-1.5 px-2"
              >
                <span className="w-3.5 h-3.5 border-2 border-[#0145F2]/30 border-t-[#0145F2] rounded-full animate-spin" />
                <span className="hidden sm:inline">Saving…</span>
              </motion.span>
            ) : saveStatus.saveError ? (
              <motion.button
                key="error"
                type="button"
                onClick={() => void saveStatus.saveNow()}
                initial={{ opacity: 0, y: 2 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -2 }}
                className="text-xs font-semibold text-[#BE123C] hover:text-[#9F1239] flex items-center gap-1.5 px-2"
              >
                <AlertCircle size={13} />
                <span>Save failed — Retry</span>
              </motion.button>
            ) : isFetchingPayload ? (
              <motion.span
                key="syncing"
                initial={{ opacity: 0, y: 2 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -2 }}
                className="text-xs font-semibold text-[#475569] flex items-center gap-1.5 px-2"
              >
                <span className="w-2 h-2 rounded-full bg-[#0145F2] animate-pulse" />
                <span className="hidden sm:inline">Syncing…</span>
              </motion.span>
            ) : saveStatus.lastSavedAt ? (
              <motion.span
                key="saved"
                initial={{ opacity: 0, y: 2 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -2 }}
                className="text-xs font-semibold text-[#047857] flex items-center gap-1.5 px-2"
              >
                <AnimatedCheckIcon size={14} active />
                <span className="hidden sm:inline">Saved</span>
              </motion.span>
            ) : null}
          </AnimatePresence>

          <div className="inline-flex items-center rounded-lg bg-[#EDF1F5] border border-slate-200/80 p-0.5">
            <button
              type="button"
              onClick={() => void handleTogglePreviewMode('edit')}
              aria-pressed={studioMode === 'edit'}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-bold transition-all ${
                studioMode === 'edit' ? 'bg-white text-[#0145F2] shadow-sm' : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              <AnimatedPenLineIcon size={13} />
              <span className="hidden sm:inline">Edit</span>
            </button>
            <button
              type="button"
              onClick={() => void handleTogglePreviewMode('preview')}
              aria-pressed={studioMode === 'preview'}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-bold transition-all ${
                studioMode === 'preview' ? 'bg-white text-[#0145F2] shadow-sm' : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              <AnimatedEyeIcon size={13} />
              <span className="hidden sm:inline">Live Preview</span>
            </button>
          </div>

          <a
            href={externalPreviewUrl}
            target="_blank"
            rel="noreferrer"
            title="Open full reader in new tab"
            className="hidden md:inline-flex items-center gap-1.5 text-xs font-bold text-[#475569] hover:text-[#0145F2] bg-[#EDF1F5] hover:bg-[#EEF3FF] px-3 py-1.5 rounded-lg border border-slate-200/80 transition-all active:scale-95"
          >
            <ExternalLink size={14} strokeWidth={1.75} aria-hidden="true" />
            <span>Open Reader</span>
          </a>

          <button
            type="button"
            onClick={onPublish}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0145F2] bg-[#EEF3FF] hover:bg-[#0145F2] hover:text-white border border-[#D6E2FF] px-3.5 py-1.5 rounded-lg transition-all active:scale-95"
          >
            <AnimatedShareIcon size={14} />
            <span className="hidden sm:inline">Share</span>
          </button>

          <button
            type="button"
            onClick={() => void handleSaveNow()}
            disabled={saveStatus.isSaving}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-white bg-[#0145F2] hover:bg-[#0035C0] px-4 py-1.5 rounded-lg transition-all active:scale-95 shadow-cta disabled:opacity-50"
          >
            <Save size={13} />
            <span className="hidden sm:inline">Save</span>
          </button>
        </div>
      </header>

      <div className="flex flex-1 overflow-hidden relative">
        <AnimatePresence>
          {mobileToolsOpen && (
            <div className="fixed inset-0 z-40 lg:hidden flex">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18 }}
                onClick={() => setMobileToolsOpen(false)}
                className="fixed inset-0 bg-[#0F172A]/25 backdrop-blur-sm"
              />
              <motion.aside
                initial={{ x: '-100%' }}
                animate={{ x: 0 }}
                exit={{ x: '-100%' }}
                transition={DRAWER_SPRING}
                className="relative z-10 w-80 max-w-[85vw] bg-white border-r border-slate-200/90 flex flex-col h-full shadow-2xl"
              >
                <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-slate-200/80">
                  <span className="text-xs font-extrabold text-[#0F172A]">Studio Tools</span>
                  <button
                    type="button"
                    onClick={() => setMobileToolsOpen(false)}
                    aria-label="Close studio tools"
                    className="p-1.5 rounded-lg text-[#5A657D] hover:text-[#0F172A] hover:bg-[#EDF1F5] transition-colors active:scale-95"
                  >
                    <X size={16} />
                  </button>
                </div>
                {sidebarInner}
              </motion.aside>
            </div>
          )}
        </AnimatePresence>

        <aside className="hidden lg:flex w-80 xl:w-96 bg-white border-r border-slate-200/80 flex-col flex-shrink-0 z-20">
          {sidebarInner}
        </aside>

        <main className="flex-1 flex flex-col overflow-hidden relative">
          <AnimatePresence>
            {syncR2Message && (
              <motion.div
                initial={{ opacity: 0, y: -10, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -10, scale: 0.97 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                className={`absolute top-3 left-1/2 -translate-x-1/2 z-40 px-3.5 py-2 rounded-lg text-white text-xs font-semibold shadow-lg pointer-events-none ${
                  syncR2Kind === 'error' ? 'bg-[#E11D48]' : 'bg-[#0F172A]'
                }`}
              >
                {syncR2Message}
              </motion.div>
            )}
          </AnimatePresence>

          {studioMode === 'preview' ? (
            <div className="flex-1 overflow-hidden relative">
              <Suspense
                fallback={
                  <div className="w-full h-full flex items-center justify-center p-6 bg-[#EDF1F5]">
                    <div className="w-full max-w-3xl aspect-[16/10] rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-4 grid grid-cols-2 gap-4">
                      <div className="rounded-md fv-shimmer" />
                      <div className="rounded-md fv-shimmer" />
                    </div>
                  </div>
                }
              >
                <FlipbookViewer
                  flipbook={livePreviewFlipbook}
                  isEditorPreview={true}
                  readerMode="owner"
                  onShare={onPublish}
                />
              </Suspense>
            </div>
          ) : (
            <div className="flex-1 flex overflow-hidden">
              <div className="flex-1 flex flex-col p-4 overflow-hidden">
                <div className="flex-1 overflow-hidden">
                  <EditorPageCanvas
                    pageLabel={currentPageLabel}
                    spreadMode={spreadMode}
                    canStepPrev={canStepPrev}
                    canStepNext={canStepNext}
                    onStepPrev={handleStepPrev}
                    onStepNext={handleStepNext}
                    onNotify={handleNotify}
                  />
                </div>

                <div className="flex items-center justify-center mt-3 flex-shrink-0">
                  <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white/95 backdrop-blur-md border border-slate-200/90 shadow-[0_8px_24px_rgba(15,23,42,0.07)]">
                    <div className="inline-flex items-center rounded-md bg-[#EDF1F5] p-0.5 mr-1">
                      <button
                        type="button"
                        onClick={() => setSpreadMode('single')}
                        aria-pressed={isSingleView}
                        title="Single page view"
                        className={`px-2 py-0.5 rounded text-[11px] font-bold transition-all ${
                          isSingleView ? 'bg-white text-[#0145F2] shadow-sm' : 'text-[#5A657D] hover:text-[#0F172A]'
                        }`}
                      >
                        1P
                      </button>
                      <button
                        type="button"
                        onClick={() => setSpreadMode('spread')}
                        disabled={styleConfig.pageEffect.mode === 'onepage' || styleConfig.pageEffect.mode === 'one_page'}
                        aria-pressed={!isSingleView}
                        title="Two-page book spread view"
                        className={`px-2 py-0.5 rounded text-[11px] font-bold transition-all disabled:opacity-40 ${
                          !isSingleView ? 'bg-white text-[#0145F2] shadow-sm' : 'text-[#5A657D] hover:text-[#0F172A]'
                        }`}
                      >
                        2P Book
                      </button>
                    </div>

                    <div className="w-px h-4 bg-slate-200" />

                    <button
                      type="button"
                      onClick={() => setZoomLevel(Math.max(50, zoomLevel - 10))}
                      aria-label="Zoom out"
                      className="p-1.5 rounded-lg text-[#475569] hover:text-[#0145F2] hover:bg-[#EEF3FF] transition-all active:scale-95"
                    >
                      <ZoomOut size={14} />
                    </button>
                    <button
                      type="button"
                      onClick={() => setZoomLevel(100)}
                      title="Reset zoom to 100%"
                      className="text-xs font-bold text-[#0F172A] hover:text-[#0145F2] w-11 text-center tabular-nums transition-colors"
                    >
                      {zoomLevel}%
                    </button>
                    <button
                      type="button"
                      onClick={() => setZoomLevel(Math.min(200, zoomLevel + 10))}
                      aria-label="Zoom in"
                      className="p-1.5 rounded-lg text-[#475569] hover:text-[#0145F2] hover:bg-[#EEF3FF] transition-all active:scale-95"
                    >
                      <ZoomIn size={14} />
                    </button>

                    <div className="w-px h-4 bg-slate-200 mx-1" />

                    <button
                      type="button"
                      onClick={handleStepPrev}
                      disabled={!canStepPrev}
                      aria-label="Previous page"
                      className="p-1.5 rounded-lg text-[#475569] hover:text-[#0145F2] hover:bg-[#EEF3FF] disabled:opacity-30 transition-all active:scale-95"
                    >
                      <ChevronLeft size={14} />
                    </button>
                    <span className="text-xs font-bold text-[#475569] px-1 tabular-nums">
                      {currentPageIndex + 1} / {pageManifest.length}
                    </span>
                    <button
                      type="button"
                      onClick={handleStepNext}
                      disabled={!canStepNext}
                      aria-label="Next page"
                      className="p-1.5 rounded-lg text-[#475569] hover:text-[#0145F2] hover:bg-[#EEF3FF] disabled:opacity-30 transition-all active:scale-95"
                    >
                      <ChevronRight size={14} />
                    </button>
                  </div>
                </div>

              {pageManifest.length > 1 && (
                <div className="flex items-center gap-2 mt-2.5 px-1 overflow-x-auto pb-1 flex-shrink-0">
                  {pageManifest.map((page, idx) => {
                    const active = idx === currentPageIndex;
                    return (
                      <button
                        key={page.pageId}
                        type="button"
                        onClick={() => setCurrentPageIndex(idx)}
                        aria-label={`Go to page ${idx + 1}`}
                        aria-pressed={active}
                        className={
                          `flex-shrink-0 w-10 h-14 rounded-lg border-2 overflow-hidden transition-all duration-150 ` +
                          (active
                            ? 'border-[#0145F2] ring-2 ring-[#EEF3FF] scale-[1.04] shadow-sm'
                            : 'border-slate-200/90 hover:border-[#0145F2]/50 hover:-translate-y-0.5')
                        }
                      >
                        {page?.imageUrl ?? page.highResUrl ? (
                          <img src={page?.imageUrl ?? page.highResUrl} alt={`Page ${idx + 1}`} className="w-full h-full object-cover" />
                        ) : (
                          <div className="w-full h-full bg-[#EDF1F5] flex items-center justify-center text-[9px] font-bold text-[#5A657D] tabular-nums">
                            {idx + 1}
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <AnimatePresence>
              {selectedInteractionId && sidebarTab === 'interactions' && (
                <motion.div
                  initial={{ opacity: 0, x: 24 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 24 }}
                  transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                  className="w-72 border-l border-slate-200/80 bg-white flex-shrink-0 flex flex-col overflow-hidden"
                >
                  <div className="p-3 border-b border-slate-200/80 flex items-center justify-between">
                    <p className="text-xs font-extrabold text-[#0F172A]">Hotspot Properties</p>
                    <button
                      type="button"
                      onClick={() => setSelectedInteractionId(null)}
                      aria-label="Close hotspot properties"
                      className="p-1 rounded-lg text-[#5A657D] hover:text-[#0F172A] hover:bg-[#EDF1F5] transition-colors active:scale-95"
                    >
                      <X size={14} />
                    </button>
                  </div>
                    <div className="flex-1 overflow-y-auto">
                      <InteractionPayloadEditor onNotify={handleNotify} />
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )}
        </main>
      </div>
    </div>
  );
};

export default EditorStudio;
