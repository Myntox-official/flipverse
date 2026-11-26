import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft, Palette, Sliders, Layers, Share2, ExternalLink,
  CheckCircle2, AlertCircle, ChevronLeft, ChevronRight, ZoomIn, ZoomOut,
  RotateCcw, RotateCw, Cloud, Globe, RefreshCw, Save, PanelLeft, X
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import type { Flipbook, PlanLimits } from '../../types';
import { useEditorStore, useEditorSaveStatus } from '../../stores/useEditorStore';
import { StyleAccordion } from './StyleAccordion';
import { SettingsAccordion } from './SettingsAccordion';
import { InteractionsAccordion } from './InteractionsAccordion';
import { EditorPageCanvas } from './EditorPageCanvas';
import { InteractionPayloadEditor } from './InteractionPayloadEditor';
import { api } from '../../services/api';
import { authFetch } from '../../services/rbacApi';
import { getErrorMessage } from '../../utils/errors';

interface EditorStudioProps {
  flipbook: Flipbook;
  onSave: (updated: Flipbook) => Promise<void>;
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
  { key: 'style', label: 'Style', icon: <Palette size={15} /> },
  { key: 'settings', label: 'Settings', icon: <Sliders size={15} /> },
  { key: 'interactions', label: 'Hotspots', icon: <Layers size={15} /> },
];

export const EditorStudio: React.FC<EditorStudioProps> = ({
  flipbook: initialFlipbook,
  onSave,
  onPublish,
  onBack,
}) => {
  const {
    ebookId,
    pageManifest,
    currentPageIndex,
    setCurrentPageIndex,
    zoomLevel,
    setZoomLevel,
    activeSection,
    setActiveSection,
    selectedInteractionId,
    initFromFlipbook,
    saveNow,
    undo,
    redo,
    undoStack,
    redoStack,
    resetStore,
  } = useEditorStore(
    useShallow(s => ({
      ebookId: s.ebookId,
      pageManifest: s.pageManifest,
      currentPageIndex: s.currentPageIndex,
      setCurrentPageIndex: s.setCurrentPageIndex,
      zoomLevel: s.zoomLevel,
      setZoomLevel: s.setZoomLevel,
      activeSection: s.activeSection,
      setActiveSection: s.setActiveSection,
      selectedInteractionId: s.selectedInteractionId,
      initFromFlipbook: s.initFromFlipbook,
      saveNow: s.saveNow,
      undo: s.undo,
      redo: s.redo,
      undoStack: s.undoStack,
      redoStack: s.redoStack,
      resetStore: s.resetStore,
    }))
  );

  const saveStatus = useEditorSaveStatus();

  const [isFetchingPayload, setIsFetchingPayload] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>('style');
  const [mobileToolsOpen, setMobileToolsOpen] = useState(false);

  const [customDomainInput, setCustomDomainInput] = useState('');
  const [activeDomainRecord, setActiveDomainRecord] = useState<CustomDomainRecord | null>(null);
  const [isDomainLoading, setIsDomainLoading] = useState(false);
  const [domainMessage, setDomainMessage] = useState<string | null>(null);
  const [isSyncingR2, setIsSyncingR2] = useState(false);
  const [syncR2Message, setSyncR2Message] = useState<string | null>(null);

  const initialized = useRef(false);

  useEffect(() => {
    if (initialized.current) return;
    initialized.current = true;

    const load = async () => {
      setIsFetchingPayload(true);
      setFetchError(null);
      try {
        const payload = await api.getEditorPayload(initialFlipbook.id);
        const store = useEditorStore.getState();
        store.initFromEditorPayload(payload);
      } catch {
        initFromFlipbook(initialFlipbook);
      } finally {
        setIsFetchingPayload(false);
      }
    };

    void load();

    authFetch(`/api/flipbooks/${initialFlipbook.id}/custom-domains`)
      .then(res => res.json() as Promise<CustomDomainRecord[]>)
      .then(records => {
        if (Array.isArray(records) && records.length > 0) {
          setActiveDomainRecord(records[0]);
          setCustomDomainInput(records[0].domain);
        }
      })
      .catch(() => {});

    return () => { resetStore(); };
  }, [initialFlipbook, initFromFlipbook, resetStore]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const meta = e.metaKey || e.ctrlKey;
      if (!meta) return;
      if (e.key === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
      if ((e.key === 'z' && e.shiftKey) || e.key === 'y') { e.preventDefault(); redo(); }
      if (e.key === 's') {
        e.preventDefault();
        saveNow().then(updated => { if (updated) void onSave(updated); }).catch(() => {});
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [undo, redo, saveNow, onSave]);

  const handleSaveNow = async () => {
    const updated = await saveNow();
    if (updated) await onSave(updated);
  };

  const handleTabChange = (tab: SidebarTab) => {
    setSidebarTab(tab);
    if (tab === 'style') setActiveSection('style');
    else if (tab === 'settings') setActiveSection('settings');
    else setActiveSection('interactions');
  };

  const currentPage = pageManifest[currentPageIndex];
  const pageImageUrl = currentPage?.imageUrl ?? currentPage?.highResUrl ?? null;
  const pageLabel = `Page ${currentPageIndex + 1} of ${pageManifest.length}`;

  const handleAddCustomDomain = async () => {
    if (!customDomainInput.trim()) return;
    setIsDomainLoading(true);
    setDomainMessage(null);
    try {
      const res = await authFetch('/api/custom-domains', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ domain: customDomainInput.trim(), flipbookId: initialFlipbook.id }),
      });
      const data = await res.json() as CustomDomainRecord;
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
      const data = await res.json() as CustomDomainRecord;
      if (!res.ok) throw new Error((data as unknown as { error?: string }).error ?? 'Check failed');
      setActiveDomainRecord(prev => (prev ? { ...prev, ...data } : data));
      setDomainMessage(`SSL is ${data.sslStatus ?? 'active'}`);
    } catch (err: unknown) {
      setDomainMessage(`Error: ${getErrorMessage(err)}`);
    } finally {
      setIsDomainLoading(false);
    }
  };

  const handleSyncToR2 = async () => {
    if (isSyncingR2) return;
    setIsSyncingR2(true);
    setSyncR2Message(null);
    try {
      const res = await authFetch(`/api/ebooks/${ebookId}/sync-r2`, { method: 'POST' });
      const data = await res.json() as { message?: string };
      setSyncR2Message(data.message ?? 'Sync complete');
    } catch (err: unknown) {
      setSyncR2Message(`Error: ${getErrorMessage(err)}`);
    } finally {
      setIsSyncingR2(false);
    }
  };

  const handleDuplicated = useCallback((updated: Flipbook) => {
    void onSave(updated);
  }, [onSave]);

  const handleNotify = useCallback((msg: string) => {
    setSyncR2Message(msg);
    setTimeout(() => setSyncR2Message(null), 4000);
  }, []);

  if (isFetchingPayload) {
    return (
      <div className="flex items-center justify-center w-full h-screen bg-[#EDF1F5]">
        <div className="w-8 h-8 border-2 border-[#0145F2] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="flex flex-col h-screen bg-[#EDF1F5] overflow-hidden">
      <header className="flex items-center justify-between gap-3 px-4 py-2.5 bg-white border-b border-[#DCE3EC] flex-shrink-0 z-30">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setMobileToolsOpen(true)}
            aria-label="Open studio tools"
            className="lg:hidden p-1.5 rounded-lg border border-[#DCE3EC] text-[#5A657D] hover:text-[#0145F2]"
          >
            <PanelLeft size={16} />
          </button>
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to dashboard"
            className="flex items-center gap-1.5 text-xs font-medium text-[#5A657D] hover:text-[#0A1128] transition-colors"
          >
            <ArrowLeft size={16} />
            <span className="hidden sm:inline">Back</span>
          </button>
          <div className="hidden sm:block w-px h-5 bg-[#DCE3EC]" />
          <span className="text-sm font-semibold text-[#0A1128] truncate max-w-xs">
            {initialFlipbook.title}
          </span>
          {fetchError && (
            <span className="text-xs text-amber-600 flex items-center gap-1">
              <AlertCircle size={12} />
              Offline mode
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 flex-shrink-0">
          <button
            type="button"
            onClick={undo}
            disabled={undoStack.length === 0}
            aria-label="Undo"
            className="p-1.5 rounded-lg text-[#5A657D] hover:text-[#0A1128] hover:bg-[#EDF1F5] disabled:opacity-30 transition-colors"
          >
            <RotateCcw size={15} />
          </button>
          <button
            type="button"
            onClick={redo}
            disabled={redoStack.length === 0}
            aria-label="Redo"
            className="p-1.5 rounded-lg text-[#5A657D] hover:text-[#0A1128] hover:bg-[#EDF1F5] disabled:opacity-30 transition-colors"
          >
            <RotateCw size={15} />
          </button>

          <div className="hidden sm:block w-px h-5 bg-[#DCE3EC]" />

          {saveStatus.isSaving ? (
            <span className="text-xs text-[#5A657D] flex items-center gap-1.5">
              <span className="w-3.5 h-3.5 border-2 border-[#5A657D]/30 border-t-[#5A657D] rounded-full animate-spin" />
              Saving…
            </span>
          ) : saveStatus.saveError ? (
            <span className="text-xs text-red-500 flex items-center gap-1.5">
              <AlertCircle size={13} />
              Save failed
            </span>
          ) : saveStatus.lastSavedAt ? (
            <span className="text-xs text-[#5A657D] flex items-center gap-1.5">
              <CheckCircle2 size={13} className="text-green-500" />
              <span className="hidden sm:inline">Saved</span>
            </span>
          ) : null}

          {initialFlipbook.slug && (
            <a
              href={`/s/${initialFlipbook.slug}`}
              target="_blank"
              rel="noreferrer"
              className="hidden sm:flex items-center gap-1.5 text-xs font-medium text-[#5A657D] hover:text-[#0145F2] px-3 py-1.5 rounded-lg border border-[#DCE3EC] hover:border-[#0145F2]/40 transition-colors"
            >
              <ExternalLink size={13} />
              Preview
            </a>
          )}

          <button
            type="button"
            onClick={onPublish}
            className="flex items-center gap-1.5 text-xs font-semibold text-[#0145F2] bg-[#E0E8FF] hover:bg-[#0145F2] hover:text-white px-3.5 py-1.5 rounded-lg transition-colors"
          >
            <Share2 size={13} />
            <span className="hidden sm:inline">Share</span>
          </button>

          <button
            type="button"
            onClick={() => void handleSaveNow()}
            disabled={saveStatus.isSaving}
            className="flex items-center gap-1.5 text-xs font-bold text-white bg-[#0145F2] hover:bg-[#0035C0] px-4 py-1.5 rounded-lg transition-colors shadow-sm disabled:opacity-50"
          >
            <Save size={13} />
            <span className="hidden sm:inline">Save</span>
          </button>
        </div>
      </header>

      <div className="flex flex-1 overflow-hidden relative">
        {mobileToolsOpen && (
          <div
            onClick={() => setMobileToolsOpen(false)}
            className="fixed inset-0 bg-[#0A1128]/30 backdrop-blur-sm z-30 lg:hidden"
          />
        )}
        <aside
          className={
            `fixed inset-y-0 left-0 w-80 xl:w-96 bg-white border-r border-[#DCE3EC] flex flex-col flex-shrink-0 z-40 transition-transform duration-200 lg:static lg:translate-x-0 lg:z-20 ` +
            (mobileToolsOpen ? 'translate-x-0' : '-translate-x-full')
          }
        >
          <div className="flex items-center justify-between px-3 py-2 border-b border-[#DCE3EC] lg:hidden">
            <span className="text-xs font-bold text-[#0A1128]">Studio Tools</span>
            <button
              type="button"
              onClick={() => setMobileToolsOpen(false)}
              aria-label="Close studio tools"
              className="p-1 rounded text-[#5A657D] hover:text-[#0A1128]"
            >
              <X size={16} />
            </button>
          </div>
          <div className="flex border-b border-[#DCE3EC] bg-[#EDF1F5] p-1.5 gap-1">
            {TABS.map(tab => (
              <button
                key={tab.key}
                type="button"
                onClick={() => handleTabChange(tab.key)}
                aria-pressed={sidebarTab === tab.key}
                className={
                  `flex-1 py-2 text-xs font-semibold rounded-lg flex items-center justify-center gap-1.5 transition-colors ` +
                  (sidebarTab === tab.key
                    ? 'bg-white text-[#0145F2] shadow-sm'
                    : 'text-[#5A657D] hover:text-[#0A1128]')
                }
              >
                {tab.icon}
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto">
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
            {sidebarTab === 'interactions' && <InteractionsAccordion />}
          </div>

          {sidebarTab === 'settings' && (
            <div className="border-t border-[#DCE3EC] p-3 space-y-3">
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#0A1128]">
                  <Globe size={12} className="text-[#0145F2]" />
                  Custom Domain
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="catalog.mybrand.com"
                    value={customDomainInput}
                    onChange={e => setCustomDomainInput(e.target.value)}
                    className="flex-1 text-xs rounded-lg border border-[#DCE3EC] bg-white px-2.5 py-2 text-[#0A1128] placeholder-[#DCE3EC] focus:outline-none focus:border-[#0145F2]"
                  />
                  <button
                    type="button"
                    onClick={() => void handleAddCustomDomain()}
                    disabled={isDomainLoading || !customDomainInput.trim()}
                    className="px-2.5 py-1.5 text-xs font-semibold bg-[#0145F2] hover:bg-[#0035C0] disabled:opacity-50 text-white rounded-lg transition-colors"
                  >
                    {isDomainLoading ? '…' : 'Connect'}
                  </button>
                </div>
                {domainMessage && <p className="text-xs text-[#5A657D]">{domainMessage}</p>}
                {activeDomainRecord && (
                  <div className="p-2 bg-[#E0E8FF] rounded-lg text-xs text-[#0A1128] space-y-1">
                    <div className="flex justify-between">
                      <span className="font-semibold truncate">{activeDomainRecord.domain}</span>
                      <span className="text-[10px] font-bold text-[#0145F2]">SSL: {activeDomainRecord.sslStatus ?? 'Pending'}</span>
                    </div>
                    {activeDomainRecord.verificationDns && (
                      <p className="font-mono text-[10px] break-all text-[#5A657D]">
                        CNAME {activeDomainRecord.verificationDns.name} → {activeDomainRecord.verificationDns.value}
                      </p>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleVerifyCustomDomain()}
                      disabled={isDomainLoading}
                      className="flex items-center gap-1 text-[11px] text-[#0145F2] hover:underline"
                    >
                      <RefreshCw size={10} className={isDomainLoading ? 'animate-spin' : ''} />
                      Check DNS & SSL
                    </button>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#0A1128]">
                  <Cloud size={12} className="text-[#0145F2]" />
                  Sync to R2
                </div>
                <button
                  type="button"
                  onClick={() => void handleSyncToR2()}
                  disabled={isSyncingR2}
                  className="text-xs font-semibold text-[#0145F2] hover:underline disabled:opacity-50 flex items-center gap-1"
                >
                  <Cloud size={11} className={isSyncingR2 ? 'animate-bounce' : ''} />
                  {isSyncingR2 ? 'Syncing…' : 'Sync Pages'}
                </button>
              </div>
              {syncR2Message && <p className="text-xs text-[#5A657D]">{syncR2Message}</p>}
            </div>
          )}
        </aside>

        <main className="flex-1 flex flex-col overflow-hidden">
          <div className="flex-1 flex overflow-hidden">
            <div className="flex-1 flex flex-col p-4 overflow-hidden">
              <div className="flex-1 overflow-hidden">
                <EditorPageCanvas
                  pageImageUrl={pageImageUrl}
                  pageLabel={pageLabel}
                />
              </div>

              <div className="flex items-center justify-center gap-3 mt-3 flex-shrink-0">
                <button
                  type="button"
                  onClick={() => setZoomLevel(Math.max(50, zoomLevel - 10))}
                  aria-label="Zoom out"
                  className="p-1.5 rounded-lg border border-[#DCE3EC] bg-white text-[#5A657D] hover:text-[#0A1128] hover:border-[#0145F2]/40 transition-colors"
                >
                  <ZoomOut size={14} />
                </button>
                <span className="text-xs text-[#5A657D] w-10 text-center">{zoomLevel}%</span>
                <button
                  type="button"
                  onClick={() => setZoomLevel(Math.min(200, zoomLevel + 10))}
                  aria-label="Zoom in"
                  className="p-1.5 rounded-lg border border-[#DCE3EC] bg-white text-[#5A657D] hover:text-[#0A1128] hover:border-[#0145F2]/40 transition-colors"
                >
                  <ZoomIn size={14} />
                </button>

                <div className="w-px h-5 bg-[#DCE3EC]" />

                <button
                  type="button"
                  onClick={() => setCurrentPageIndex(Math.max(0, currentPageIndex - 1))}
                  disabled={currentPageIndex === 0}
                  aria-label="Previous page"
                  className="p-1.5 rounded-lg border border-[#DCE3EC] bg-white text-[#5A657D] hover:text-[#0A1128] hover:border-[#0145F2]/40 disabled:opacity-30 transition-colors"
                >
                  <ChevronLeft size={14} />
                </button>
                <span className="text-xs text-[#5A657D]">
                  {currentPageIndex + 1} / {pageManifest.length}
                </span>
                <button
                  type="button"
                  onClick={() => setCurrentPageIndex(Math.min(pageManifest.length - 1, currentPageIndex + 1))}
                  disabled={currentPageIndex >= pageManifest.length - 1}
                  aria-label="Next page"
                  className="p-1.5 rounded-lg border border-[#DCE3EC] bg-white text-[#5A657D] hover:text-[#0A1128] hover:border-[#0145F2]/40 disabled:opacity-30 transition-colors"
                >
                  <ChevronRight size={14} />
                </button>
              </div>

              {pageManifest.length > 1 && (
                <div className="flex gap-1.5 mt-2 overflow-x-auto pb-1 flex-shrink-0">
                  {pageManifest.map((page, idx) => (
                    <button
                      key={page.pageId}
                      type="button"
                      onClick={() => setCurrentPageIndex(idx)}
                      aria-label={`Go to page ${idx + 1}`}
                      aria-pressed={idx === currentPageIndex}
                      className={
                        `flex-shrink-0 w-10 h-14 rounded border-2 overflow-hidden transition-colors ` +
                        (idx === currentPageIndex ? 'border-[#0145F2]' : 'border-[#DCE3EC] hover:border-[#0145F2]/40')
                      }
                    >
                      {page?.imageUrl ?? page.highResUrl ? (
                        <img src={page?.imageUrl ?? page.highResUrl} alt={`Page ${idx + 1}`} className="w-full h-full object-cover" />
                      ) : (
                        <div className="w-full h-full bg-[#EDF1F5] flex items-center justify-center text-[8px] text-[#5A657D]">
                          {idx + 1}
                        </div>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {selectedInteractionId && sidebarTab === 'interactions' && (
              <div className="w-64 border-l border-[#DCE3EC] bg-white flex-shrink-0 overflow-y-auto">
                <div className="p-3 border-b border-[#DCE3EC]">
                  <p className="text-xs font-semibold text-[#0A1128]">Hotspot Properties</p>
                </div>
                <InteractionPayloadEditor />
              </div>
            )}
          </div>
        </main>
      </div>
    </div>
  );
};

export default EditorStudio;
