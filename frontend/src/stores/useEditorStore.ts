import { create } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import type {
  EditorPayload,
  Flipbook,
  FlipbookInteraction,
  InteractionType,
  LeadFormConfig,
  PageManifestItem,
  ReaderInputConfig,
  StyleConfig
} from '../types';
import { api } from '../services/api';
import { queryClient, queryKeys } from '../lib/query-client';
import { mergeFlipbookUpdate } from '../utils/flipbookMerge';
import {
  DEFAULT_EDITOR_ZOOM,
  buildDefaultPageManifest,
  clampEditorZoom,
  createDefaultLeadFormConfig,
  createDefaultReaderInputConfig,
  createDefaultStyleConfig,
  mergeStyleConfig
} from '../utils/editorDefaults';

export type EditorSection = 'style' | 'settings' | 'interactions';

interface EditorSnapshot {
  styleConfig: StyleConfig;
  pageManifest: PageManifestItem[];
  leadFormConfig: LeadFormConfig;
  readerInputConfig: ReaderInputConfig;
  interactions: FlipbookInteraction[];
}

interface EditorStoreState {
  ebookId: string | null;
  flipbook: Flipbook | null;
  styleConfig: StyleConfig;
  pageManifest: PageManifestItem[];
  leadFormConfig: LeadFormConfig;
  readerInputConfig: ReaderInputConfig;
  passwordProtected: boolean;
  interactions: FlipbookInteraction[];
  undoStack: EditorSnapshot[];
  redoStack: EditorSnapshot[];
  activeSection: EditorSection;
  activeTool: InteractionType | null;
  selectedInteractionId: string | null;
  currentPageIndex: number;
  zoomLevel: number;
  isDirty: boolean;
  isSaving: boolean;
  saveError: string | null;
  lastSavedAt: string | null;
  initFromEditorPayload: (payload: EditorPayload) => void;
  initFromFlipbook: (fb: Flipbook) => void;
  setActiveSection: (section: EditorSection) => void;
  setActiveTool: (tool: InteractionType | null) => void;
  setSelectedInteractionId: (id: string | null) => void;
  setCurrentPageIndex: (index: number) => void;
  setZoomLevel: (zoom: number) => void;
  updateStyleConfig: (updater: (prev: StyleConfig) => StyleConfig) => void;
  updateTitleAndSubtitle: (title: string, subtitle?: string) => void;
  setPageManifest: (pages: PageManifestItem[], updatedBook?: Flipbook) => void;
  setLeadFormConfig: (config: LeadFormConfig) => void;
  setReaderInputConfig: (config: ReaderInputConfig) => void;
  setPasswordProtected: (enabled: boolean) => void;
  replaceFlipbookSnapshot: (fb: Flipbook) => void;
  addInteractionLocal: (interaction: FlipbookInteraction) => void;
  updateInteractionLocal: (id: string, updates: Partial<FlipbookInteraction>, schedulePersist?: boolean) => void;
  removeInteractionLocal: (id: string) => void;
  undo: () => void;
  redo: () => void;
  saveNow: () => Promise<Flipbook | null>;
  resetStore: () => void;
}

const MAX_HISTORY = 50;
let autoSaveTimer: ReturnType<typeof setTimeout> | null = null;
const pendingInteractionTimers = new Map<string, ReturnType<typeof setTimeout>>();

function cloneSnapshot(state: {
  styleConfig: StyleConfig;
  pageManifest: PageManifestItem[];
  leadFormConfig: LeadFormConfig;
  readerInputConfig: ReaderInputConfig;
  interactions: FlipbookInteraction[];
}): EditorSnapshot {
  return JSON.parse(
    JSON.stringify({
      styleConfig: state.styleConfig,
      pageManifest: state.pageManifest,
      leadFormConfig: state.leadFormConfig,
      readerInputConfig: state.readerInputConfig,
      interactions: state.interactions
    })
  ) as EditorSnapshot;
}

function clearTimers(): void {
  if (autoSaveTimer) {
    clearTimeout(autoSaveTimer);
    autoSaveTimer = null;
  }
  for (const timer of pendingInteractionTimers.values()) {
    clearTimeout(timer);
  }
  pendingInteractionTimers.clear();
}

function isSafePersistableUrl(value?: string): boolean {
  if (!value || !value.trim()) return true;
  const trimmed = value.trim();
  if (trimmed.startsWith('/api/assets/')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'mailto:' || parsed.protocol === 'tel:';
  } catch {
    return false;
  }
}

function buildPersistableStyleConfig(styleConfig: StyleConfig): StyleConfig {
  return {
    ...styleConfig,
    background: {
      ...styleConfig.background,
      imageUrl: isSafePersistableUrl(styleConfig.background.imageUrl)
        ? styleConfig.background.imageUrl
        : undefined
    },
    logo: {
      ...styleConfig.logo,
      imageUrl: isSafePersistableUrl(styleConfig.logo.imageUrl) ? styleConfig.logo.imageUrl : undefined,
      linkUrl: isSafePersistableUrl(styleConfig.logo.linkUrl) ? styleConfig.logo.linkUrl : undefined
    },
    backgroundAudio: {
      ...styleConfig.backgroundAudio,
      audioUrl: isSafePersistableUrl(styleConfig.backgroundAudio.audioUrl)
        ? styleConfig.backgroundAudio.audioUrl
        : undefined
    }
  };
}

export const useEditorStore = create<EditorStoreState>((set, get) => ({
  ebookId: null,
  flipbook: null,
  styleConfig: createDefaultStyleConfig(),
  pageManifest: [],
  leadFormConfig: createDefaultLeadFormConfig(),
  readerInputConfig: createDefaultReaderInputConfig(),
  passwordProtected: false,
  interactions: [],
  undoStack: [],
  redoStack: [],
  activeSection: 'style',
  activeTool: null,
  selectedInteractionId: null,
  currentPageIndex: 0,
  zoomLevel: DEFAULT_EDITOR_ZOOM,
  isDirty: false,
  isSaving: false,
  saveError: null,
  lastSavedAt: null,

  initFromEditorPayload: (payload) => {
    const rawAny = payload as unknown as { ebook?: Flipbook; flipbook?: Flipbook };
    const book = payload.flipbook ?? rawAny.ebook;
    if (!book) return;

    const cur = get();
    const sameBook = cur.ebookId === book.id;
    if (sameBook && (cur.isDirty || cur.isSaving)) {
      return;
    }

    clearTimers();
    const styleConfig =
      payload.styleConfig && Object.keys(payload.styleConfig).length > 0
        ? payload.styleConfig
        : mergeStyleConfig(book);
    const pageManifest =
      payload.pageManifest && payload.pageManifest.length > 0
        ? payload.pageManifest
        : book.pageManifest && book.pageManifest.length > 0
          ? book.pageManifest
          : buildDefaultPageManifest(book.pages);
    set({
      ebookId: book.id,
      flipbook: book,
      styleConfig,
      pageManifest,
      leadFormConfig: payload.leadFormConfig ?? book.leadFormConfig ?? createDefaultLeadFormConfig(),
      readerInputConfig: payload.readerInputConfig ?? book.readerInputConfig ?? createDefaultReaderInputConfig(),
      passwordProtected: Boolean(payload.passwordProtected ?? book.passwordProtected),
      interactions: payload.interactions || [],
      ...(sameBook
        ? {}
        : {
            undoStack: [],
            redoStack: [],
            selectedInteractionId: null,
            activeTool: null,
            currentPageIndex: 0,
            zoomLevel: DEFAULT_EDITOR_ZOOM
          }),
      isDirty: false,
      isSaving: false,
      saveError: null,
      lastSavedAt: book.updatedAt || null
    });
  },

  initFromFlipbook: (fb) => {
    const cur = get();
    const sameBook = cur.ebookId === fb.id;
    if (sameBook && (cur.isDirty || cur.isSaving)) {
      return;
    }
    clearTimers();
    const styleConfig = mergeStyleConfig(fb);
    const pageManifest =
      fb.pageManifest && fb.pageManifest.length > 0 ? fb.pageManifest : buildDefaultPageManifest(fb.pages);
    set({
      ebookId: fb.id,
      flipbook: fb,
      styleConfig,
      pageManifest,
      leadFormConfig: fb.leadFormConfig || createDefaultLeadFormConfig(),
      readerInputConfig: fb.readerInputConfig || createDefaultReaderInputConfig(),
      passwordProtected: Boolean(fb.passwordProtected || fb.hasPassword || fb.status === 'password'),
      interactions: fb.interactions || [],
      ...(sameBook
        ? {}
        : {
            undoStack: [],
            redoStack: [],
            selectedInteractionId: null,
            activeTool: null,
            currentPageIndex: 0,
            zoomLevel: DEFAULT_EDITOR_ZOOM
          }),
      isDirty: false,
      isSaving: false,
      saveError: null,
      lastSavedAt: fb.updatedAt || null
    });
  },

  setActiveSection: (section) => set({ activeSection: section, activeTool: section === 'interactions' ? get().activeTool : null }),
  setActiveTool: (tool) => set({ activeTool: tool, activeSection: tool ? 'interactions' : get().activeSection }),
  setSelectedInteractionId: (id) => set({ selectedInteractionId: id }),
  setCurrentPageIndex: (index) => set({ currentPageIndex: Math.max(0, index) }),
  setZoomLevel: (zoom) => set({ zoomLevel: clampEditorZoom(zoom) }),

  updateStyleConfig: (updater) => {
    const state = get();
    const prevSnapshot = cloneSnapshot(state);
    const nextStyle = updater(state.styleConfig);
    set({
      styleConfig: nextStyle,
      flipbook: state.flipbook
        ? {
            ...state.flipbook,
            styleConfig: nextStyle,
            title: nextStyle.titleCard.title || state.flipbook.title,
            subtitle: nextStyle.titleCard.subtitle
          }
        : null,
      undoStack: [...state.undoStack.slice(-(MAX_HISTORY - 1)), prevSnapshot],
      redoStack: [],
      isDirty: true,
      saveError: null
    });

    if (autoSaveTimer) clearTimeout(autoSaveTimer);
    autoSaveTimer = setTimeout(() => {
      void get().saveNow();
    }, 600);
  },

  updateTitleAndSubtitle: (title, subtitle) => {
    const state = get();
    const nextStyle: StyleConfig = {
      ...state.styleConfig,
      titleCard: {
        ...state.styleConfig.titleCard,
        title,
        ...(subtitle !== undefined ? { subtitle } : {})
      }
    };
    set({
      styleConfig: nextStyle,
      flipbook: state.flipbook
        ? {
            ...state.flipbook,
            title,
            ...(subtitle !== undefined ? { subtitle } : {}),
            styleConfig: nextStyle
          }
        : null,
      isDirty: true,
      saveError: null
    });
    if (autoSaveTimer) clearTimeout(autoSaveTimer);
    autoSaveTimer = setTimeout(() => {
      void get().saveNow();
    }, 600);
  },

  setPageManifest: (pages, updatedBook) => {
    const state = get();
    const prevSnapshot = cloneSnapshot(state);
    const nextIdx = Math.max(0, Math.min(state.currentPageIndex, Math.max(0, pages.length - 1)));
    set({
      pageManifest: pages,
      currentPageIndex: nextIdx,
      flipbook: updatedBook || (state.flipbook ? { ...state.flipbook, pageManifest: pages } : null),
      undoStack: [...state.undoStack.slice(-(MAX_HISTORY - 1)), prevSnapshot],
      redoStack: [],
      lastSavedAt: new Date().toISOString()
    });
  },

  setLeadFormConfig: (config) => {
    const state = get();
    set({
      leadFormConfig: config,
      flipbook: state.flipbook ? { ...state.flipbook, leadFormConfig: config } : null,
      lastSavedAt: new Date().toISOString()
    });
  },

  setReaderInputConfig: (config) => {
    const state = get();
    set({
      readerInputConfig: config,
      flipbook: state.flipbook ? { ...state.flipbook, readerInputConfig: config } : null,
      lastSavedAt: new Date().toISOString()
    });
  },

  setPasswordProtected: (enabled) => {
    const state = get();
    set({
      passwordProtected: enabled,
      flipbook: state.flipbook
        ? {
            ...state.flipbook,
            passwordProtected: enabled,
            hasPassword: enabled
          }
        : null,
      lastSavedAt: new Date().toISOString()
    });
  },

  replaceFlipbookSnapshot: (fb) => {
    const styleConfig = fb.styleConfig || mergeStyleConfig(fb);
    const pageManifest =
      fb.pageManifest && fb.pageManifest.length > 0 ? fb.pageManifest : buildDefaultPageManifest(fb.pages);
    const nextIdx = Math.max(0, Math.min(get().currentPageIndex, Math.max(0, pageManifest.length - 1)));
    set({
      flipbook: fb,
      styleConfig,
      pageManifest,
      currentPageIndex: nextIdx,
      leadFormConfig: fb.leadFormConfig || get().leadFormConfig,
      readerInputConfig: fb.readerInputConfig || get().readerInputConfig,
      passwordProtected: Boolean(fb.passwordProtected || fb.hasPassword || fb.status === 'password'),
      interactions: fb.interactions || get().interactions,
      lastSavedAt: fb.updatedAt || new Date().toISOString()
    });
  },

  addInteractionLocal: (interaction) => {
    const state = get();
    const prevSnapshot = cloneSnapshot(state);
    const nextList = [...state.interactions, interaction];
    set({
      interactions: nextList,
      selectedInteractionId: interaction.id,
      activeTool: null,
      flipbook: state.flipbook ? { ...state.flipbook, interactions: nextList } : null,
      undoStack: [...state.undoStack.slice(-(MAX_HISTORY - 1)), prevSnapshot],
      redoStack: [],
      lastSavedAt: new Date().toISOString()
    });
  },

  updateInteractionLocal: (id, updates, schedulePersist = true) => {
    const state = get();
    const nextList = state.interactions.map((item) =>
      item.id === id ? { ...item, ...updates, updatedAt: new Date().toISOString() } : item
    );
    set({
      interactions: nextList,
      flipbook: state.flipbook ? { ...state.flipbook, interactions: nextList } : null
    });

    if (schedulePersist && state.ebookId) {
      const existingTimer = pendingInteractionTimers.get(id);
      if (existingTimer) clearTimeout(existingTimer);
      const targetBookId = state.ebookId;
      pendingInteractionTimers.set(
        id,
        setTimeout(() => {
          pendingInteractionTimers.delete(id);
          const latest = get().interactions.find((item) => item.id === id);
          if (!latest) return;
          void api
            .updateInteraction(targetBookId, id, {
              xPct: latest.xPct,
              yPct: latest.yPct,
              wPct: latest.wPct,
              hPct: latest.hPct,
              zIndex: latest.zIndex,
              payload: latest.payload
            })
            .then(() => set({ lastSavedAt: new Date().toISOString(), saveError: null }))
            .catch((err: unknown) => {
              set({ saveError: err instanceof Error ? err.message : 'Failed to save interaction' });
            });
        }, 450)
      );
    }
  },

  removeInteractionLocal: (id) => {
    const state = get();
    const prevSnapshot = cloneSnapshot(state);
    const nextList = state.interactions.filter((item) => item.id !== id);
    set({
      interactions: nextList,
      selectedInteractionId: state.selectedInteractionId === id ? null : state.selectedInteractionId,
      flipbook: state.flipbook ? { ...state.flipbook, interactions: nextList } : null,
      undoStack: [...state.undoStack.slice(-(MAX_HISTORY - 1)), prevSnapshot],
      redoStack: [],
      lastSavedAt: new Date().toISOString()
    });
  },

  undo: () => {
    const state = get();
    if (state.undoStack.length === 0) return;
    const prev = state.undoStack[state.undoStack.length - 1];
    const currentSnap = cloneSnapshot(state);
    set({
      styleConfig: prev.styleConfig,
      pageManifest: prev.pageManifest,
      leadFormConfig: prev.leadFormConfig,
      readerInputConfig: prev.readerInputConfig,
      interactions: prev.interactions,
      undoStack: state.undoStack.slice(0, -1),
      redoStack: [...state.redoStack.slice(-(MAX_HISTORY - 1)), currentSnap],
      isDirty: true,
      saveError: null
    });
    if (autoSaveTimer) clearTimeout(autoSaveTimer);
    autoSaveTimer = setTimeout(() => {
      void get().saveNow();
    }, 500);
  },

  redo: () => {
    const state = get();
    if (state.redoStack.length === 0) return;
    const next = state.redoStack[state.redoStack.length - 1];
    const currentSnap = cloneSnapshot(state);
    set({
      styleConfig: next.styleConfig,
      pageManifest: next.pageManifest,
      leadFormConfig: next.leadFormConfig,
      readerInputConfig: next.readerInputConfig,
      interactions: next.interactions,
      undoStack: [...state.undoStack.slice(-(MAX_HISTORY - 1)), currentSnap],
      redoStack: state.redoStack.slice(0, -1),
      isDirty: true,
      saveError: null
    });
    if (autoSaveTimer) clearTimeout(autoSaveTimer);
    autoSaveTimer = setTimeout(() => {
      void get().saveNow();
    }, 500);
  },

  saveNow: async () => {
    if (autoSaveTimer) {
      clearTimeout(autoSaveTimer);
      autoSaveTimer = null;
    }
    const { ebookId, styleConfig, flipbook, pageManifest } = get();
    if (!ebookId) return null;
    set({ isSaving: true, saveError: null });
    try {
      const payloadToSave = buildPersistableStyleConfig(styleConfig);
      const styleRes = await api.patchEditorConfig(ebookId, payloadToSave);
      let finalBook = styleRes.flipbook ?? (styleRes as unknown as { ebook?: typeof flipbook }).ebook ?? flipbook;
      if (flipbook && finalBook && styleConfig.titleCard.title && styleConfig.titleCard.title !== finalBook.title) {
        finalBook = await api.patchPublishSettings(ebookId, {
          title: styleConfig.titleCard.title,
          subtitle: styleConfig.titleCard.subtitle
        });
      }
      const mergedBook = finalBook ? mergeFlipbookUpdate(flipbook ?? undefined, finalBook) : finalBook;
      const nextBookWithLocal = {
        ...mergedBook,
        pageManifest,
        interactions: get().interactions,
        leadFormConfig: get().leadFormConfig,
        readerInputConfig: get().readerInputConfig
      };
      const mergedStyle: StyleConfig = {
        ...styleRes.styleConfig,
        background: {
          ...styleRes.styleConfig.background,
          imageUrl: styleConfig.background.imageUrl
        },
        logo: {
          ...styleRes.styleConfig.logo,
          imageUrl: styleConfig.logo.imageUrl,
          linkUrl: styleConfig.logo.linkUrl,
          widthPx: styleRes.styleConfig?.logo?.widthPx ?? styleConfig.logo.widthPx ?? 112
        },
        backgroundAudio: {
          ...styleRes.styleConfig.backgroundAudio,
          audioUrl: styleConfig.backgroundAudio.audioUrl
        }
      };
      set({
        flipbook: nextBookWithLocal,
        styleConfig: mergedStyle,
        isDirty: false,
        isSaving: false,
        saveError: null,
        lastSavedAt: new Date().toISOString()
      });

      queryClient.setQueryData(queryKeys.ebooks.detail(ebookId), nextBookWithLocal);
      queryClient.setQueryData(queryKeys.ebooks.editor(ebookId), {
        flipbook: nextBookWithLocal,
        styleConfig: mergedStyle,
        pageManifest,
        leadFormConfig: nextBookWithLocal.leadFormConfig,
        readerInputConfig: nextBookWithLocal.readerInputConfig,
        passwordProtected: get().passwordProtected,
        interactions: get().interactions
      });
      queryClient.setQueriesData<Flipbook[]>({ queryKey: ['ebooks', 'list'] }, (prev) =>
        Array.isArray(prev)
          ? prev.map((b) => (b.id === ebookId ? { ...b, ...nextBookWithLocal } : b))
          : prev
      );
      return nextBookWithLocal as Flipbook;
    } catch (err: unknown) {
      set({
        isSaving: false,
        saveError: err instanceof Error ? err.message : 'Failed to save changes'
      });
      return null;
    }
  },

  resetStore: () => {
    clearTimers();
    set({
      ebookId: null,
      flipbook: null,
      styleConfig: createDefaultStyleConfig(),
      pageManifest: [],
      leadFormConfig: createDefaultLeadFormConfig(),
      readerInputConfig: createDefaultReaderInputConfig(),
      passwordProtected: false,
      interactions: [],
      undoStack: [],
      redoStack: [],
      activeSection: 'style',
      activeTool: null,
      selectedInteractionId: null,
      currentPageIndex: 0,
      zoomLevel: DEFAULT_EDITOR_ZOOM,
      isDirty: false,
      isSaving: false,
      saveError: null,
      lastSavedAt: null
    });
  }
}));

export function useEditorStyle() {
  return useEditorStore(
    useShallow((s) => ({
      styleConfig: s.styleConfig,
      updateStyleConfig: s.updateStyleConfig
    }))
  );
}

export function useEditorSaveStatus() {
  return useEditorStore(
    useShallow((s) => ({
      isDirty: s.isDirty,
      isSaving: s.isSaving,
      saveError: s.saveError,
      lastSavedAt: s.lastSavedAt,
      canUndo: s.undoStack.length > 0,
      canRedo: s.redoStack.length > 0,
      undo: s.undo,
      redo: s.redo,
      saveNow: s.saveNow
    }))
  );
}
