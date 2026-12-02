import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Check,
  Eye,
  EyeOff,
  MoveDown,
  MoveUp,
  Plus,
  RotateCw,
  Trash2,
  X
} from 'lucide-react';
import type { PageManifestItem } from '../../types';
import { api } from '../../services/api';

export interface OrganizePagesModalProps {
  isOpen: boolean;
  ebookId: string;
  pages: PageManifestItem[];
  onClose: () => void;
  onSaved: (pages: PageManifestItem[], updatedBook?: Awaited<ReturnType<typeof api.patchPagesManifest>>['flipbook']) => void;
  onNotify: (msg: string, kind?: 'success' | 'error') => void;
}

export const OrganizePagesModal: React.FC<OrganizePagesModalProps> = ({
  isOpen,
  ebookId,
  pages,
  onClose,
  onSaved,
  onNotify
}) => {
  const [draft, setDraft] = useState<PageManifestItem[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setDraft(pages.map((p) => ({ ...p })));
    }
  }, [isOpen, pages]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const moveItem = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= draft.length) return;
    const next = [...draft];
    const tmp = next[idx];
    next[idx] = next[target];
    next[target] = tmp;
    setDraft(next);
  };

  const rotateItem = (idx: number) => {
    setDraft((prev) =>
      prev.map((item, i) =>
        i === idx ? { ...item, rotation: (((item.rotation + 90) % 360) as 0 | 90 | 180 | 270) } : item
      )
    );
  };

  const toggleHidden = (idx: number) => {
    const visibleCount = draft.filter((p) => !p.isHidden).length;
    if (!draft[idx].isHidden && visibleCount <= 1) {
      onNotify('At least one page must remain visible.', 'error');
      return;
    }
    setDraft((prev) => prev.map((item, i) => (i === idx ? { ...item, isHidden: !item.isHidden } : item)));
  };

  const removeItem = (idx: number) => {
    const remainingVisible = draft.filter((p, i) => i !== idx && !p.isHidden).length;
    if (remainingVisible === 0) {
      onNotify('At least one visible page is required.', 'error');
      return;
    }
    setDraft((prev) => prev.filter((_, i) => i !== idx));
  };

  const insertBlankAfter = (idx: number) => {
    const blank: PageManifestItem = {
      pageId: `blank-${Date.now()}`,
      sourcePageIndex: -1,
      rotation: 0,
      isHidden: false,
      isBlank: true,
      label: 'Blank Page',
      width: draft[0]?.width || 600,
      height: draft[0]?.height || 850
    };
    setDraft((prev) => [...prev.slice(0, idx + 1), blank, ...prev.slice(idx + 1)]);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await api.patchPagesManifest(ebookId, draft);
      onSaved(res.pageManifest, res.flipbook);
      onNotify('Page layout saved.');
      onClose();
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Unable to save page order.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Organize Pages"
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={onClose}
            className="fixed inset-0 bg-[#0F172A]/30 backdrop-blur-xs"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 12 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="relative z-10 w-full max-w-4xl bg-[#FFFFFF] border border-slate-200/90 rounded-lg shadow-[0_24px_60px_rgba(15,23,42,0.18)] flex flex-col max-h-[88vh] overflow-hidden"
          >
            <div className="px-6 py-4 border-b border-slate-200/80 flex items-center justify-between">
              <div>
                <h3 className="text-base font-extrabold text-[#0F172A]">Organize Pages</h3>
                <p className="text-xs text-[#64748B]">Reorder pages, rotate 90°, hide/remove, or insert blank spreads.</p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close page organizer"
                className="p-1.5 rounded-lg text-[#64748B] hover:text-[#0F172A] hover:bg-[#EDF1F5] transition-colors active:scale-95"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4 bg-[#EDF1F5]/60">
              {draft.map((item, idx) => (
                <motion.div
                  layout
                  key={item.pageId}
                  transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                  className={`rounded-lg border bg-[#FFFFFF] p-3 flex flex-col gap-2.5 shadow-xs transition-opacity ${
                    item.isHidden ? 'opacity-50 border-slate-200/80' : 'border-slate-200/80'
                  }`}
                >
                  <div className="aspect-[3/4] rounded-lg bg-[#EDF1F5] border border-slate-200/75 overflow-hidden flex items-center justify-center">
                    {item.isBlank || !item.imageUrl ? (
                      <span className="text-[11px] font-bold text-[#64748B] uppercase">Blank Page</span>
                    ) : (
                      <img
                        src={item.imageUrl}
                        alt={item.label}
                        style={{ transform: `rotate(${item.rotation}deg)` }}
                        className="w-full h-full object-contain transition-transform duration-200 ease-out"
                      />
                    )}
                  </div>
                  <div className="flex items-center justify-between text-xs font-bold text-[#0F172A]">
                    <span className="truncate">
                      #{idx + 1} · {item.label}
                    </span>
                    <span className="text-[10px] text-[#64748B] tabular-nums">{item.rotation}°</span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-1 pt-1.5 border-t border-slate-200/80">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveItem(idx, -1)}
                        title="Move earlier"
                        className="p-1.5 rounded-lg hover:bg-[#EEF3FF] text-[#64748B] hover:text-[#0145F2] disabled:opacity-30 transition-colors active:scale-95"
                      >
                        <MoveUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === draft.length - 1}
                        onClick={() => moveItem(idx, 1)}
                        title="Move later"
                        className="p-1.5 rounded-lg hover:bg-[#EEF3FF] text-[#64748B] hover:text-[#0145F2] disabled:opacity-30 transition-colors active:scale-95"
                      >
                        <MoveDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => rotateItem(idx)}
                        title="Rotate 90°"
                        className="p-1.5 rounded-lg hover:bg-[#EEF3FF] text-[#64748B] hover:text-[#0145F2] transition-colors active:scale-95"
                      >
                        <RotateCw className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => insertBlankAfter(idx)}
                        title="Insert blank page after"
                        className="p-1.5 rounded-lg hover:bg-[#EEF3FF] text-[#64748B] hover:text-[#0145F2] transition-colors active:scale-95"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleHidden(idx)}
                        title={item.isHidden ? 'Show page' : 'Hide page'}
                        className="p-1.5 rounded-lg hover:bg-[#EDF1F5] text-[#64748B] transition-colors active:scale-95"
                      >
                        {item.isHidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => removeItem(idx)}
                        title="Delete page"
                        className="p-1.5 rounded-lg hover:bg-red-50 text-[#DC2626] transition-colors active:scale-95"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </motion.div>
              ))}
            </div>

            <div className="px-6 py-4 border-t border-slate-200/80 flex items-center justify-between bg-[#FFFFFF]">
              <span className="text-xs font-semibold text-[#475569] tabular-nums">
                {draft.filter((p) => !p.isHidden).length} visible / {draft.length} total pages
              </span>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-lg border border-slate-200/90 text-xs font-bold text-[#0F172A] hover:bg-[#EDF1F5] transition-colors active:scale-[0.98]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSave()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0145F2] hover:bg-[#0037C8] text-[#FFFFFF] text-xs font-bold shadow-[0_6px_18px_rgba(1,69,242,0.24)] disabled:opacity-50 transition-all active:scale-[0.98]"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{saving ? 'Applying...' : 'Apply Page Changes'}</span>
                </button>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
