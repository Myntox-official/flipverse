import React, { useEffect, useState } from 'react';
import { Check, Folder, Star, X } from 'lucide-react';
import type { Collection, CollectionColor } from '../../types';
import { FlipverseSelect } from '../ui/FlipverseSelect';
import { TACTILE_FOLDER_PALETTE, TactileFolderIcon } from './TactileFolderIcon';

export interface CustomizeFolderModalProps {
  isOpen: boolean;
  mode: 'create' | 'edit';
  folder?: Collection | null;
  collections: Collection[];
  initialParentId?: string | null;
  isPinned?: boolean;
  initialDescription?: string;
  onClose: () => void;
  onSave: (payload: {
    id?: string;
    name: string;
    color: CollectionColor;
    parentId: string | null;
    description: string;
    pinned: boolean;
  }) => Promise<void>;
}

export const CustomizeFolderModal: React.FC<CustomizeFolderModalProps> = ({
  isOpen,
  mode,
  folder,
  collections,
  initialParentId = null,
  isPinned = false,
  initialDescription = '',
  onClose,
  onSave
}) => {
  const [name, setName] = useState('');
  const [color, setColor] = useState<CollectionColor>('blue');
  const [parentId, setParentId] = useState<string | null>(null);
  const [description, setDescription] = useState('');
  const [pinned, setPinned] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    if (mode === 'edit' && folder) {
      setName(folder.name);
      setColor(folder.color || 'blue');
      setParentId(folder.parentId ?? null);
      setDescription(initialDescription);
      setPinned(isPinned);
    } else {
      setName('');
      setColor('blue');
      setParentId(initialParentId ?? null);
      setDescription('');
      setPinned(false);
    }
  }, [folder, initialDescription, initialParentId, isOpen, isPinned, mode]);

  if (!isOpen) return null;

  const eligibleParents = collections.filter((c) => {
    if (c.depth >= 3) return false;
    if (mode === 'edit' && folder && c.id === folder.id) return false;
    return true;
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Please enter a folder name.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onSave({
        id: folder?.id,
        name: trimmed,
        color,
        parentId,
        description: description.trim(),
        pinned
      });
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to save folder.');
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
          <h3 className="text-sm font-extrabold text-[#0F172A]">
            {mode === 'create' ? 'Create Folder' : 'Customize Folder'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close folder customization modal"
            className="p-1.5 rounded-lg text-[#475569] hover:text-[#0F172A] hover:bg-slate-200/60 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="p-5 space-y-4">
          <div className="flex items-center gap-4 p-3.5 rounded-lg bg-[#EDF1F5]/80 border border-[#E2E8F0]">
            <TactileFolderIcon color={color} variant="card" size={64} hovered />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-extrabold text-[#0F172A] truncate">
                {name.trim() || 'Untitled Folder'}
              </div>
              <div className="text-xs text-[#5A657D] truncate mt-0.5">
                {description.trim() || 'Organize ebooks & share as a collection'}
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-[#0F172A] mb-1">Folder Name</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Grade 6 Science"
              maxLength={80}
              autoFocus
              className="w-full px-3 py-2 text-xs rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-[#0F172A] focus:outline-none focus:border-[#0145F2] focus:ring-2 focus:ring-[#0145F2]/20"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-[#0F172A] mb-1.5">Folder Color</label>
            <div className="grid grid-cols-5 gap-2">
              {TACTILE_FOLDER_PALETTE.map((swatch) => {
                const selected = color === swatch.id;
                return (
                  <button
                    key={swatch.id}
                    type="button"
                    title={swatch.label}
                    aria-label={swatch.label}
                    onClick={() => setColor(swatch.id)}
                    className={`h-8 rounded-lg flex items-center justify-center border transition ${
                      selected
                        ? 'border-[#0F172A] ring-2 ring-[#0145F2]/30 scale-[1.03]'
                        : 'border-slate-200 hover:border-slate-400'
                    }`}
                    style={{ backgroundColor: swatch.swatch }}
                  >
                    {selected && <Check className="w-3.5 h-3.5 text-[#FFFFFF]" strokeWidth={1.75} />}
                  </button>
                );
              })}
            </div>
          </div>

          {mode === 'create' && eligibleParents.length > 0 && (
            <div>
              <label className="block text-xs font-bold text-[#0F172A] mb-1">Parent Folder (Optional)</label>
              <FlipverseSelect
                size="sm"
                value={parentId || ''}
                onChange={(val) => setParentId(val || null)}
                searchable={eligibleParents.length > 5}
                searchPlaceholder="Filter folders..."
                ariaLabel="Parent Folder"
                options={[
                  {
                    value: '',
                    label: 'Top-level folder',
                    description: 'Place at root of library',
                    icon: <Folder className="h-3.5 w-3.5" />
                  },
                  ...eligibleParents.map((p) => ({
                    value: p.id,
                    label: p.depth > 1 ? `${'— '.repeat(p.depth - 1)}${p.name}` : p.name,
                    icon: <TactileFolderIcon color={p.color} size={16} />
                  }))
                ]}
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-[#0F172A] mb-1">Description (Optional)</label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Short note about what lives here..."
              maxLength={140}
              className="w-full px-3 py-2 text-xs rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-[#0F172A] focus:outline-none focus:border-[#0145F2]"
            />
          </div>

          <button
            type="button"
            onClick={() => setPinned((v) => !v)}
            className={`w-full px-3 py-2 rounded-lg border text-xs font-bold flex items-center justify-between transition ${
              pinned
                ? 'bg-[#EEF3FF] border-[#0145F2]/30 text-[#0145F2]'
                : 'bg-[#F8FAFC] border-[#E2E8F0] text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            <span className="inline-flex items-center gap-2">
              <Star className={`w-3.5 h-3.5 ${pinned ? 'fill-[#0145F2] text-[#0145F2]' : ''}`} />
              <span>Pin folder to top of sidebar</span>
            </span>
            <span>{pinned ? 'Pinned' : 'Off'}</span>
          </button>

          {error && <p className="text-xs font-semibold text-[#BE123C]">{error}</p>}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E2E8F0]">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-lg text-xs font-bold text-[#475569] hover:bg-[#EDF1F5] transition"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!name.trim() || submitting}
              className="px-4 py-2 rounded-lg bg-[#0145F2] hover:bg-[#0035C0] text-[#FFFFFF] text-xs font-bold disabled:opacity-50 transition"
            >
              {submitting ? 'Saving...' : mode === 'create' ? 'Create Folder' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
