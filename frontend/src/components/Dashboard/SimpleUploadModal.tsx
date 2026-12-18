import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Folder,
  FolderPlus,
  ImagePlus,
  Lock,
  Plus,
  Tag,
  UploadCloud,
  X
} from 'lucide-react';
import type { Category, Collection, CollectionColor, Flipbook } from '../../types';
import { api } from '../../services/api';
import { convertPdfToFlipbookPages } from '../../services/pdfService';
import { validatePdfFile } from '../../utils/fileValidation';
import { hasValidPdfMagicBytes } from '../../lib/security';
import { getErrorMessage } from '../../utils/errors';
import { FlipverseSelect } from '../ui/FlipverseSelect';
import { TACTILE_FOLDER_PALETTE, TactileFolderIcon, getTactileColorSpec } from '../collections/TactileFolderIcon';
import { AnimatedUploadCloudIcon } from '../icons/flipverse-icons';
import { useAnimatedIcon } from '../icons/motion-icon-kit';

const STARTER_CATEGORIES: Array<{ name: string; color: CollectionColor }> = [
  { name: 'Guides', color: 'blue' },
  { name: 'Worksheets', color: 'emerald' },
  { name: 'Catalogs', color: 'amber' },
  { name: 'Reports', color: 'teal' },
  { name: 'Courseware', color: 'coral' },
  { name: 'Brochures', color: 'tangerine' }
];

export interface SimpleUploadModalProps {
  isOpen: boolean;
  initialBook?: Flipbook | null;
  activeOrgId?: string;
  defaultCollectionId?: string | null;
  collections: Collection[];
  categories: Category[];
  isFreeTier?: boolean;
  ebooksUsed?: number;
  maxLifetimeEbooks?: number | null;
  onClose: () => void;
  onOpenPricing?: () => void;
  onBookCreated: (book: Flipbook) => void;
  onBookUpdated: (book: Flipbook) => void;
  onCategoryCreated: (cat: Category) => void;
  onCollectionCreated: (col: Collection) => void;
  onOpenEditor?: (book: Flipbook) => void;
  onNotify?: (msg: string, kind?: 'success' | 'error') => void;
}

export const SimpleUploadModal: React.FC<SimpleUploadModalProps> = ({
  isOpen,
  initialBook = null,
  activeOrgId,
  defaultCollectionId = null,
  collections,
  categories,
  isFreeTier = false,
  ebooksUsed = 0,
  maxLifetimeEbooks = null,
  onClose,
  onOpenPricing,
  onBookCreated,
  onBookUpdated,
  onCategoryCreated,
  onCollectionCreated,
  onOpenEditor,
  onNotify
}) => {
  const [step, setStep] = useState<'upload' | 'organize'>(initialBook ? 'organize' : 'upload');
  const [isDragOver, setIsDragOver] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [uploadFileName, setUploadFileName] = useState('');
  const [uploadFileSize, setUploadFileSize] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);
  const { iconRef: uploadIconRef, bindParent: bindUploadDropzone } = useAnimatedIcon();

  // Step 2 state
  const [book, setBook] = useState<Flipbook | null>(initialBook);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [collectionId, setCollectionId] = useState<string | null>(defaultCollectionId);
  const [selectedCategoryIds, setSelectedCategoryIds] = useState<string[]>([]);
  const [status, setStatus] = useState<'draft' | 'published'>('draft');
  const [coverKey, setCoverKey] = useState<string | undefined>(undefined);
  const [coverPreviewUrl, setCoverPreviewUrl] = useState<string | undefined>(undefined);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [saving, setSaving] = useState(false);

  // Inline create category / folder
  const [newCatOpen, setNewCatOpen] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatColor, setNewCatColor] = useState<CollectionColor>('blue');
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    if (initialBook) {
      setStep('organize');
      setBook(initialBook);
      setTitle(initialBook.title || '');
      setDescription(initialBook.description || '');
      setCollectionId(initialBook.collectionId ?? null);
      setSelectedCategoryIds((initialBook.categories || []).map((c) => c.id));
      setStatus(initialBook.publishStatus === 'published' || initialBook.visibility === 'public' ? 'published' : 'draft');
      setCoverKey(undefined);
      setCoverPreviewUrl(initialBook.thumbnailUrl);
    } else {
      setStep('upload');
      setBook(null);
      setUploading(false);
      setUploadPct(0);
      setTitle('');
      setDescription('');
      setCollectionId(defaultCollectionId ?? null);
      setSelectedCategoryIds([]);
      setStatus('draft');
      setCoverKey(undefined);
      setCoverPreviewUrl(undefined);
    }
  }, [defaultCollectionId, initialBook, isOpen]);

  if (!isOpen) return null;

  const freeLimitReached = Boolean(
    !activeOrgId && isFreeTier && maxLifetimeEbooks !== null && ebooksUsed >= maxLifetimeEbooks
  );

  const handleFile = async (file: File) => {
    if (freeLimitReached) return;
    setError(null);
    const validation = validatePdfFile(file, 100);
    if (!validation.valid) {
      setError(validation.error || 'Please select a valid PDF file (up to 100 MB).');
      return;
    }
    const validMagic = await hasValidPdfMagicBytes(file);
    if (!validMagic) {
      setError('Invalid PDF header (%PDF- missing). Corrupted or disguised files are blocked.');
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setUploading(true);
    setUploadPct(5);
    setUploadFileName(file.name);
    setUploadFileSize(file.size);

    try {
      const presigned = await api.presignEbookUpload(file.name, file.size, activeOrgId);
      setUploadPct(15);

      let finalKey = presigned.objectKey;
      if (presigned.uploadUrl) {
        try {
          await api.putFileToR2WithProgress(presigned.uploadUrl, file, setUploadPct, controller.signal);
        } catch (putErr: unknown) {
          if (putErr instanceof DOMException && putErr.name === 'AbortError') throw putErr;
          const uploaded = await api.uploadFile(file);
          finalKey = uploaded.file.filename;
          setUploadPct(100);
        }
      } else {
        const uploaded = await api.uploadFile(file);
        finalKey = uploaded.file.filename;
        setUploadPct(100);
      }

      const completed = await api.completeEbookUpload({
        ebookId: presigned.ebookId,
        objectKey: finalKey,
        filename: file.name,
        sizeBytes: file.size,
        orgId: activeOrgId,
        collectionId: defaultCollectionId ?? null
      });

      const createdBook = completed.ebook;
      onBookCreated(createdBook);
      setBook(createdBook);
      setTitle(createdBook.title);
      setDescription(createdBook.description || '');
      setCollectionId(createdBook.collectionId ?? defaultCollectionId ?? null);
      setSelectedCategoryIds([]);
      setStatus('draft');
      setStep('organize');

      // Render pages + cover in background so card previews populate automatically
      void convertPdfToFlipbookPages(file)
        .then(async (pages) => {
          if (pages.length > 0) {
            const updated = await api.updateFlipbook(createdBook.id, {
              pages,
              thumbnailUrl: pages[0]?.imageUrl || '',
              processingStatus: 'ready'
            });
            onBookUpdated(updated);
            setBook((prev) => (prev && prev.id === updated.id ? { ...prev, ...updated } : prev));
          }
        })
        .catch(() => undefined);
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setError('Upload cancelled.');
      } else {
        setError(getErrorMessage(err, 'Failed to upload PDF. Please try again.'));
      }
    } finally {
      setUploading(false);
      abortRef.current = null;
    }
  };

  const handleToggleCategory = (catId: string) => {
    setSelectedCategoryIds((prev) => {
      if (prev.includes(catId)) return prev.filter((id) => id !== catId);
      if (prev.length >= 10) {
        setError('You can assign up to 10 categories per ebook.');
        return prev;
      }
      return [...prev, catId];
    });
  };

  const handleSelectStarter = async (starter: { name: string; color: CollectionColor }) => {
    const existing = categories.find((c) => c.name.toLowerCase() === starter.name.toLowerCase());
    if (existing) {
      handleToggleCategory(existing.id);
      return;
    }
    try {
      const created = await api.createCategory(starter.name, starter.color);
      onCategoryCreated(created);
      setSelectedCategoryIds((prev) => (prev.length < 10 ? [...prev, created.id] : prev));
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'Unable to create category.'));
    }
  };

  const handleCreateCategoryInline = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newCatName.trim();
    if (!trimmed) return;
    try {
      const created = await api.createCategory(trimmed, newCatColor);
      onCategoryCreated(created);
      setSelectedCategoryIds((prev) => (prev.length < 10 ? [...prev, created.id] : prev));
      setNewCatName('');
      setNewCatOpen(false);
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'Unable to create category.'));
    }
  };

  const handleCreateFolderInline = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newFolderName.trim();
    if (!trimmed) return;
    try {
      const created = await api.createCollection({ name: trimmed, color: 'blue', parentId: null });
      onCollectionCreated(created);
      setCollectionId(created.id);
      setNewFolderName('');
      setNewFolderOpen(false);
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'Unable to create folder.'));
    }
  };

  const handleCoverUpload = async (file: File) => {
    setUploadingCover(true);
    setError(null);
    try {
      const res = await api.uploadFile(file);
      setCoverKey(res.file.filename);
      setCoverPreviewUrl(res.file.url);
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'Failed to upload custom cover.'));
    } finally {
      setUploadingCover(false);
    }
  };

  const handleSaveOrganize = async (openInEditor = false) => {
    if (!book) return;
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError('Please enter a title.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const updated = await api.organizeEbook(book.id, {
        title: trimmedTitle,
        description: description.trim(),
        collectionId: collectionId ?? undefined,
        clearCollection: collectionId === null,
        categoryIds: selectedCategoryIds,
        coverKey,
        status
      });
      onBookUpdated(updated);
      onNotify?.(`Saved "${updated.title}".`);
      onClose();
      if (openInEditor) onOpenEditor?.(updated);
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'Unable to save organization settings.'));
    } finally {
      setSaving(false);
    }
  };

  const unusedStarters = STARTER_CATEGORIES.filter(
    (s) => !categories.some((c) => c.name.toLowerCase() === s.name.toLowerCase())
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="simple-upload-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/30 backdrop-blur-[2px] p-4"
    >
      <div className="bg-[#FFFFFF] rounded-lg max-w-xl w-full border border-[#E2E8F0] shadow-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E2E8F0] bg-[#F8FAFC] flex items-center justify-between gap-3">
          <div>
            <h3 id="simple-upload-title" className="text-base sm:text-lg font-extrabold text-[#0F172A]">
              {step === 'upload' ? 'Upload Ebook' : initialBook ? 'Organize & Customize' : 'Organize & Categorize'}
            </h3>
            <p className="text-xs text-[#475569] mt-0.5">
              {step === 'upload'
                ? 'Drop your PDF—you can organize folders and categories next.'
                : 'Assign folders, categories, cover, and status.'}
            </p>
          </div>
          <button
            type="button"
            disabled={uploading || saving}
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-lg text-[#475569] hover:text-[#0F172A] hover:bg-slate-200/60 transition disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 max-h-[82vh] overflow-y-auto space-y-5">
          {step === 'upload' ? (
            <>
              {!activeOrgId && isFreeTier && maxLifetimeEbooks !== null && (
                <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg bg-[#EEF3FF] border border-[#D6E2FF] text-xs">
                  <span className="font-semibold text-[#0F172A] tabular-nums">
                    Free Plan: <strong>{ebooksUsed} of {maxLifetimeEbooks}</strong> ebooks used
                  </span>
                  {freeLimitReached && onOpenPricing && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenPricing();
                      }}
                      className="font-extrabold text-[#0145F2] hover:underline"
                    >
                      Upgrade Plan
                    </button>
                  )}
                </div>
              )}

              {uploading ? (
                <div className="py-8 px-4 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] text-center space-y-4">
                  <div className="w-12 h-12 rounded-lg bg-[#EEF3FF] text-[#0145F2] flex items-center justify-center mx-auto">
                    <UploadCloud className="w-6 h-6 animate-pulse" />
                  </div>
                  <div>
                    <div className="text-sm font-extrabold text-[#0F172A] truncate max-w-sm mx-auto">
                      Uploading to cloud… {uploadPct}%
                    </div>
                    <div className="text-xs text-[#5A657D] mt-0.5 tabular-nums">
                      {uploadFileName} · {(uploadFileSize / (1024 * 1024)).toFixed(2)} MB
                    </div>
                  </div>
                  <div className="w-full max-w-xs mx-auto h-2.5 rounded-lg bg-[#E2E8F0] overflow-hidden">
                    <div
                      className="h-full bg-[#0145F2] transition-all duration-200"
                      style={{ width: `${Math.max(8, uploadPct)}%` }}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => abortRef.current?.abort()}
                    className="px-3.5 py-1.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-xs font-bold text-[#475569] hover:text-[#BE123C] transition"
                  >
                    Cancel Upload
                  </button>
                </div>
              ) : freeLimitReached ? (
                <div className="p-8 rounded-lg border-2 border-dashed border-[#E2E8F0] text-center space-y-3 bg-[#F8FAFC]">
                  <div className="w-12 h-12 rounded-lg bg-[#FFFFFF] border border-[#E2E8F0] text-[#475569] flex items-center justify-center mx-auto">
                    <Lock className="w-5 h-5" />
                  </div>
                  <div className="text-sm font-extrabold text-[#0F172A]">Free lifetime ebook limit reached</div>
                  <p className="text-xs text-[#475569]">
                    Upgrade to Standard or Enterprise to upload unlimited ebooks.
                  </p>
                  {onOpenPricing && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenPricing();
                      }}
                      className="px-4 py-2 rounded-lg bg-[#0145F2] text-[#FFFFFF] text-xs font-bold hover:bg-[#0035C0] transition"
                    >
                      Upgrade Plan
                    </button>
                  )}
                </div>
              ) : (
                <div
                  {...bindUploadDropzone}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragOver(true);
                  }}
                  onDragLeave={() => setIsDragOver(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDragOver(false);
                    const f = e.dataTransfer.files?.[0];
                    if (f) void handleFile(f);
                  }}
                  onClick={() => fileInputRef.current?.click()}
                  className={`border-2 border-dashed rounded-lg p-10 text-center cursor-pointer transition ${
                    isDragOver
                      ? 'border-[#0145F2] bg-[#EEF3FF]'
                      : 'border-[#CBD5E1] hover:border-[#0145F2] bg-[#F8FAFC] hover:bg-[#EEF3FF]/40'
                  }`}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="application/pdf,.pdf"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleFile(f);
                    }}
                    className="hidden"
                  />
                  <AnimatedUploadCloudIcon ref={uploadIconRef} size={40} className="text-[#0145F2] mx-auto mb-3" />
                  <p className="font-extrabold text-sm text-[#0F172A]">Drop PDF here or Browse Files</p>
                  <p className="text-xs text-[#5A657D] mt-1">Valid PDF up to 100 MB · Instant cloud upload</p>
                </div>
              )}
            </>
          ) : (
            <>
              {!initialBook && (
                <div className="flex items-center gap-2 px-3.5 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-800">
                  <CheckCircle2 className="w-4 h-4 text-[#047857] shrink-0" />
                  <span>Uploaded — rendering pages in background</span>
                </div>
              )}

              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-bold text-[#0F172A] mb-1">Title</label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    maxLength={120}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-[#0F172A] focus:outline-none focus:border-[#0145F2] focus:ring-2 focus:ring-[#0145F2]/20"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#0F172A] mb-1">Short Description</label>
                  <input
                    type="text"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Optional summary..."
                    maxLength={240}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-[#0F172A] focus:outline-none focus:border-[#0145F2]"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-[#0F172A] flex items-center gap-1.5">
                    <Tag className="w-3.5 h-3.5 text-[#0145F2]" />
                    <span>Categories ({selectedCategoryIds.length}/10)</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => setNewCatOpen((v) => !v)}
                    className="text-[11px] font-bold text-[#0145F2] hover:underline inline-flex items-center gap-1"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Add category</span>
                  </button>
                </div>

                {newCatOpen && (
                  <form onSubmit={(e) => void handleCreateCategoryInline(e)} className="p-2.5 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={newCatName}
                      onChange={(e) => setNewCatName(e.target.value)}
                      placeholder="Category name..."
                      maxLength={48}
                      autoFocus
                      className="flex-1 min-w-[140px] px-2.5 py-1.5 text-xs rounded-lg border border-[#E2E8F0] bg-[#FFFFFF]"
                    />
                    <div className="flex items-center gap-1">
                      {TACTILE_FOLDER_PALETTE.slice(0, 6).map((sw) => (
                        <button
                          key={sw.id}
                          type="button"
                          aria-label={sw.label}
                          onClick={() => setNewCatColor(sw.id)}
                          className={`w-4 h-4 rounded-full border-2 ${newCatColor === sw.id ? 'border-[#0F172A] scale-110' : 'border-transparent'}`}
                          style={{ backgroundColor: sw.swatch }}
                        />
                      ))}
                    </div>
                    <button
                      type="submit"
                      disabled={!newCatName.trim()}
                      className="px-2.5 py-1.5 rounded-lg bg-[#0145F2] text-[#FFFFFF] text-[11px] font-bold disabled:opacity-50"
                    >
                      Add
                    </button>
                  </form>
                )}

                <div className="flex flex-wrap gap-1.5">
                  {categories.map((cat) => {
                    const active = selectedCategoryIds.includes(cat.id);
                    const spec = getTactileColorSpec(cat.color);
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => handleToggleCategory(cat.id)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold border transition ${
                          active
                            ? 'bg-[#0145F2] border-[#0145F2] text-[#FFFFFF]'
                            : 'bg-[#FFFFFF] border-[#E2E8F0] text-[#0F172A] hover:border-[#0145F2]/50'
                        }`}
                      >
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: active ? '#FFFFFF' : spec.swatch }}
                        />
                        <span>{cat.name}</span>
                        {active && <Check className="w-3 h-3" />}
                      </button>
                    );
                  })}
                  {unusedStarters.map((st) => (
                    <button
                      key={st.name}
                      type="button"
                      onClick={() => void handleSelectStarter(st)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold border border-dashed border-[#CBD5E1] text-[#475569] hover:border-[#0145F2] hover:text-[#0145F2] transition"
                    >
                      <Plus className="w-3 h-3" />
                      <span>{st.name}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-[#0F172A]">Folder / Collection</label>
                  <button
                    type="button"
                    onClick={() => setNewFolderOpen((v) => !v)}
                    className="text-[11px] font-bold text-[#0145F2] hover:underline inline-flex items-center gap-1"
                  >
                    <FolderPlus className="w-3 h-3" />
                    <span>New folder</span>
                  </button>
                </div>
                {newFolderOpen && (
                  <form onSubmit={(e) => void handleCreateFolderInline(e)} className="flex items-center gap-2 mb-1.5">
                    <input
                      type="text"
                      value={newFolderName}
                      onChange={(e) => setNewFolderName(e.target.value)}
                      placeholder="Folder name..."
                      maxLength={80}
                      className="flex-1 px-2.5 py-1.5 text-xs rounded-lg border border-[#E2E8F0]"
                    />
                    <button
                      type="submit"
                      disabled={!newFolderName.trim()}
                      className="px-3 py-1.5 rounded-lg bg-[#0145F2] text-[#FFFFFF] text-xs font-bold disabled:opacity-50"
                    >
                      Create
                    </button>
                  </form>
                )}
                <FlipverseSelect
                  size="sm"
                  value={collectionId || ''}
                  onChange={(val) => setCollectionId(val || null)}
                  searchable={collections.length > 5}
                  searchPlaceholder="Filter folders..."
                  ariaLabel="Destination folder"
                  options={[
                    {
                      value: '',
                      label: 'Unfiled (No folder)',
                      description: 'Save to root library',
                      icon: <Folder className="h-3.5 w-3.5" />
                    },
                    ...collections.map((c) => ({
                      value: c.id,
                      label: c.depth > 1 ? `${'— '.repeat(c.depth - 1)}${c.name}` : c.name,
                      icon: <TactileFolderIcon color={c.color} size={16} />
                    }))
                  ]}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#0F172A] mb-1.5">Status</label>
                  <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-[#EDF1F5] border border-[#E2E8F0]">
                    <button
                      type="button"
                      onClick={() => setStatus('draft')}
                      className={`py-1.5 rounded-lg text-xs font-bold transition ${
                        status === 'draft' ? 'bg-[#FFFFFF] text-[#0F172A] shadow-sm' : 'text-[#475569]'
                      }`}
                    >
                      Save as Draft
                    </button>
                    <button
                      type="button"
                      onClick={() => setStatus('published')}
                      className={`py-1.5 rounded-lg text-xs font-bold transition ${
                        status === 'published' ? 'bg-[#0145F2] text-[#FFFFFF] shadow-sm' : 'text-[#475569]'
                      }`}
                    >
                      Publish Now
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#0F172A] mb-1.5">Custom Cover (Optional)</label>
                  <input
                    ref={coverInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleCoverUpload(f);
                    }}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={uploadingCover}
                    onClick={() => coverInputRef.current?.click()}
                    className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] hover:border-[#0145F2] text-xs font-semibold text-[#475569] flex items-center justify-center gap-2 transition"
                  >
                    <ImagePlus className="w-3.5 h-3.5 text-[#0145F2]" />
                    <span className="truncate">
                      {uploadingCover ? 'Uploading...' : coverPreviewUrl ? 'Cover attached (Replace)' : 'Auto Page 1 · Upload custom'}
                    </span>
                  </button>
                </div>
              </div>
            </>
          )}

          {error && (
            <div className="flex items-start gap-2 text-xs font-semibold text-[#BE123C] bg-[#FFF1F2] border border-[#FECDD3] p-3 rounded-lg">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {step === 'organize' && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#E2E8F0]">
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-2 rounded-lg text-xs font-bold text-[#475569] hover:bg-[#EDF1F5] transition"
              >
                Skip for now
              </button>
              <div className="flex items-center gap-2">
                {onOpenEditor && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleSaveOrganize(true)}
                    className="px-3.5 py-2 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] hover:border-[#0145F2] text-xs font-bold text-[#0F172A] transition"
                  >
                    Save &amp; Open Editor
                  </button>
                )}
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSaveOrganize(false)}
                  className="px-4 py-2 rounded-lg bg-[#0145F2] hover:bg-[#0035C0] text-[#FFFFFF] text-xs font-bold disabled:opacity-50 transition"
                >
                  {saving ? 'Saving...' : 'Save & Done'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
