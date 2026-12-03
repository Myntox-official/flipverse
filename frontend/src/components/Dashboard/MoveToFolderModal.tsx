import React, { useState } from 'react';
import { Folder, FolderPlus, Inbox, X } from 'lucide-react';
import type { Collection, CollectionColor } from '../../types';

interface MoveToFolderModalProps {
  isOpen: boolean;
  ebookIds: string[];
  ebookLabel: string;
  collections: Collection[];
  currentCollectionId?: string | null;
  onClose: () => void;
  onMove: (ebookIds: string[], collectionId: string | null) => Promise<void>;
  onCreateFolder: (name: string, color: CollectionColor, parentId: string | null) => Promise<Collection>;
}

const COLOR_DOT: Record<CollectionColor, string> = {
  blue: 'bg-[#0145F2]',
  emerald: 'bg-emerald-500',
  amber: 'bg-amber-500',
  rose: 'bg-rose-500',
  teal: 'bg-teal-500',
  slate: 'bg-slate-400'
};

export const MoveToFolderModal: React.FC<MoveToFolderModalProps> = ({
  isOpen,
  ebookIds,
  ebookLabel,
  collections,
  currentCollectionId,
  onClose,
  onMove,
  onCreateFolder
}) => {
  const [selectedId, setSelectedId] = useState<string | null>(currentCollectionId ?? null);
  const [submitting, setSubmitting] = useState(false);
  const [creatingName, setCreatingName] = useState('');
  const [showNew, setShowNew] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen || ebookIds.length === 0) return null;

  const handleConfirm = async () => {
    setSubmitting(true);
    setError(null);
    try {
      await onMove(ebookIds, selectedId);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to move ebook(s).');
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = creatingName.trim();
    if (!trimmed) return;
    setSubmitting(true);
    setError(null);
    try {
      const created = await onCreateFolder(trimmed, 'blue', null);
      setSelectedId(created.id);
      setCreatingName('');
      setShowNew(false);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to create folder.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/30 backdrop-blur-[2px] p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-[#E2E8F0] flex items-center justify-between bg-[#F8FAFC]">
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-[#0F172A]">Move to Folder</h3>
            <p className="text-xs text-[#475569] truncate mt-0.5">{ebookLabel}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close move modal"
            className="p-1.5 rounded-lg text-[#475569] hover:text-[#0F172A] hover:bg-slate-200/60 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-2 max-h-72 overflow-y-auto">
          <button
            type="button"
            onClick={() => setSelectedId(null)}
            className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-xs font-semibold border transition ${
              selectedId === null
                ? 'bg-[#EEF3FF] border-[#0145F2] text-[#0145F2]'
                : 'bg-[#FFFFFF] border-[#E2E8F0] text-[#0F172A] hover:bg-slate-50'
            }`}
          >
            <span className="flex items-center gap-2.5">
              <Inbox className="w-4 h-4 text-[#475569]" />
              <span>Unfiled (No folder)</span>
            </span>
          </button>

          {collections.map((col) => (
            <button
              key={col.id}
              type="button"
              onClick={() => setSelectedId(col.id)}
              style={{ paddingLeft: `${12 + (col.depth - 1) * 16}px` }}
              className={`w-full flex items-center justify-between pr-3 py-2.5 rounded-lg text-xs font-semibold border transition ${
                selectedId === col.id
                  ? 'bg-[#EEF3FF] border-[#0145F2] text-[#0145F2]'
                  : 'bg-[#FFFFFF] border-[#E2E8F0] text-[#0F172A] hover:bg-slate-50'
              }`}
            >
              <span className="flex items-center gap-2 min-w-0">
                <span className={`w-2 h-2 rounded-full shrink-0 ${COLOR_DOT[col.color] || COLOR_DOT.blue}`} />
                <Folder className="w-4 h-4 shrink-0 text-[#475569]" />
                <span className="truncate">{col.name}</span>
              </span>
              <span className="text-[11px] text-[#94A3B8] tabular-nums ml-2">{col.bookCount}</span>
            </button>
          ))}

          {showNew ? (
            <form onSubmit={(e) => void handleQuickCreate(e)} className="pt-2 flex items-center gap-2">
              <input
                type="text"
                value={creatingName}
                onChange={(e) => setCreatingName(e.target.value)}
                placeholder="New folder name..."
                maxLength={80}
                autoFocus
                className="flex-1 px-3 py-2 text-xs rounded-lg border border-[#E2E8F0] focus:outline-none focus:border-[#0145F2]"
              />
              <button
                type="submit"
                disabled={submitting || !creatingName.trim()}
                className="px-3 py-2 rounded-lg bg-[#0145F2] text-[#FFFFFF] text-xs font-bold disabled:opacity-50"
              >
                Add
              </button>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setShowNew(true)}
              className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-[#0145F2] hover:bg-[#EEF3FF] transition"
            >
              <FolderPlus className="w-4 h-4" />
              <span>Create new folder</span>
            </button>
          )}

          {error && <p className="text-xs font-medium text-red-600 px-1 pt-1">{error}</p>}
        </div>

        <div className="px-5 py-3.5 border-t border-[#E2E8F0] bg-[#F8FAFC] flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-xs font-semibold text-[#475569] hover:text-[#0F172A]"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleConfirm()}
            className="px-4 py-2 rounded-lg bg-[#0145F2] hover:bg-[#0037C8] text-[#FFFFFF] text-xs font-bold disabled:opacity-50"
          >
            {submitting ? 'Moving...' : 'Move'}
          </button>
        </div>
      </div>
    </div>
  );
};
