import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BadgeCheck,
  BookOpenCheck,
  Image as ImageIcon,
  Layers,
  ListTree,
  Music,
  Palette,
  Play,
  Plus,
  SlidersHorizontal,
  Trash2,
  Type,
  Upload,
  X
} from 'lucide-react';
import { AnimatedVolumeIcon } from '../icons/animated';
import type {
  CornerPosition,
  MediaAsset,
  PageEffectMode,
  PaperFinish,
  PaperHardness,
  ReadingDirection,
  TocEntry
} from '../../types';
import { api } from '../../services/api';
import { useEditorStore, useEditorStyle } from '../../stores/useEditorStore';
import { FlipverseSelect } from '../ui/FlipverseSelect';
import { RangeSlider } from '../ui/RangeSlider';
import { Toggle } from '../ui/Toggle';
import { AccordionSection } from '../ui/Accordion';

type StylePanelKey = 'title' | 'effect' | 'background' | 'logo' | 'controls' | 'toc' | 'audio';

function normalizeOptionalUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^(javascript|data|vbscript):/i.test(trimmed)) return '';
  if (/^(https?:\/\/|\/api\/assets\/|mailto:|tel:)/i.test(trimmed)) return trimmed;
  if (/^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/.test(trimmed)) return `https://${trimmed}`;
  return trimmed;
}

export interface StyleAccordionProps {
  ebookId: string;
  totalPages: number;
  onNotify: (msg: string, kind?: 'success' | 'error') => void;
}

const PAGE_EFFECTS: Array<{ id: PageEffectMode; label: string }> = [
  { id: 'magazine', label: 'Magazine' },
  { id: 'book', label: 'Book' },
  { id: 'hardcover_3d', label: 'Hardcover 3D' },
  { id: 'realistic_curl', label: 'Realistic Curl' },
  { id: 'album', label: 'Album' },
  { id: 'one_page', label: 'One Page' },
  { id: 'slider', label: 'Slider' },
  { id: 'coverflow', label: 'Coverflow' },
  { id: 'cards', label: 'Cards' },
  { id: 'vertical_flip', label: 'Vertical Flip' },
  { id: 'scroll', label: 'Scroll' },
  { id: 'editorial_fade', label: 'Editorial Fade' }
];

const PRESET_GRADIENTS: Array<{ label: string; from: string; to: string; angle: number }> = [
  { label: 'Canvas Cloud', from: '#EDF1F5', to: '#DCE3EC', angle: 135 },
  { label: 'Electric Mist', from: '#E0E8FF', to: '#EDF1F5', angle: 135 },
  { label: 'Electric Blue', from: '#0145F2', to: '#3B82F6', angle: 135 },
  { label: 'Warm Paper', from: '#F8FAFC', to: '#E2E8F0', angle: 160 }
];

export const StyleAccordion: React.FC<StyleAccordionProps> = ({ ebookId: _ebookId, totalPages, onNotify }) => {
  const { styleConfig, updateStyleConfig } = useEditorStyle();
  const currentPageIndex = useEditorStore((s) => s.currentPageIndex);
  const setCurrentPageIndex = useEditorStore((s) => s.setCurrentPageIndex);
  const [openPanel, setOpenPanel] = useState<StylePanelKey | null>('title');
  const [uploadingKind, setUploadingKind] = useState<'background' | 'logo' | 'audio' | null>(null);
  const [uploadProgress, setUploadProgress] = useState(0);
  const uploadAbortRef = useRef<AbortController | null>(null);
  const [vaultAssets, setVaultAssets] = useState<MediaAsset[]>([]);

  const loadVaultAssets = useCallback(async () => {
    try {
      const res = await api.listMediaAssets();
      setVaultAssets(res.assets || []);
    } catch {
      // Non-blocking: vault picker simply stays empty if offline
    }
  }, []);

  useEffect(() => {
    void loadVaultAssets();
  }, [loadVaultAssets]);

  const toggle = (key: StylePanelKey) => setOpenPanel((prev) => (prev === key ? null : key));

  const handleAssetUpload = async (file: File, kind: 'background' | 'logo' | 'audio') => {
    uploadAbortRef.current?.abort();
    const controller = new AbortController();
    uploadAbortRef.current = controller;
    setUploadingKind(kind);
    setUploadProgress(0);
    try {
      const { asset, url } = await api.uploadMediaAsset(file, kind, {
        onProgress: setUploadProgress,
        signal: controller.signal
      });
      setVaultAssets((prev) => [asset, ...prev.filter((a) => a.id !== asset.id)]);
      if (kind === 'background') {
        updateStyleConfig((prev) => ({
          ...prev,
          background: {
            ...prev.background,
            type: 'image',
            imageAssetId: asset.id,
            imageUrl: url || asset.url || '',
            imagePath: asset.r2Key
          }
        }));
      } else if (kind === 'logo') {
        updateStyleConfig((prev) => ({
          ...prev,
          logo: {
            ...prev.logo,
            enabled: true,
            assetId: asset.id,
            imageUrl: url || asset.url || '',
            imagePath: asset.r2Key
          }
        }));
      } else {
        updateStyleConfig((prev) => ({
          ...prev,
          backgroundAudio: {
            ...prev.backgroundAudio,
            enabled: true,
            assetId: asset.id,
            audioUrl: url || asset.url || '',
            audioPath: asset.r2Key,
            filename: asset.originalFilename,
            durationMs: asset.durationMs
          }
        }));
      }
      onNotify(`Uploaded ${kind} to Media Vault.`);
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        onNotify(`${kind} upload cancelled.`);
      } else {
        onNotify(err instanceof Error ? err.message : `Failed to upload ${kind} asset`, 'error');
      }
    } finally {
      setUploadingKind(null);
      setUploadProgress(0);
    }
  };

  const addTocEntry = () => {
    const next: TocEntry = {
      id: `toc-${Date.now()}`,
      title: `Section ${styleConfig.toc.length + 1}`,
      pageNumber: 1,
      level: 0
    };
    updateStyleConfig((prev) => ({ ...prev, toc: [...prev.toc, next] }));
  };

  const updateTocEntry = (id: string, patch: Partial<TocEntry>) => {
    updateStyleConfig((prev) => ({
      ...prev,
      toc: prev.toc.map((t) => (t.id === id ? { ...t, ...patch } : t))
    }));
  };

  const removeTocEntry = (id: string) => {
    updateStyleConfig((prev) => ({
      ...prev,
      toc: prev.toc.filter((t) => t.id !== id)
    }));
  };

  return (
    <div className="space-y-2">
      <AccordionSection
        isOpen={openPanel === 'title'}
        onToggle={() => toggle('title')}
        title="Title"
        icon={<Type className="w-3.5 h-3.5" />}
      >
        <div className="flex items-center justify-between text-xs font-semibold text-[#0F172A]">
          <span>Show floating title card</span>
          <Toggle
            size="sm"
            ariaLabel="Show floating title card"
            checked={styleConfig.titleCard.visible}
            onChange={(checked) =>
              updateStyleConfig((prev) => ({
                ...prev,
                titleCard: { ...prev.titleCard, visible: checked }
              }))
            }
          />
        </div>
        <input
          type="text"
          value={styleConfig.titleCard.title}
          onChange={(e) =>
            updateStyleConfig((prev) => ({
              ...prev,
              titleCard: { ...prev.titleCard, title: e.target.value }
            }))
          }
          placeholder="Title text"
          className="w-full px-3 py-2 rounded-lg border border-slate-200/90 text-xs text-[#0F172A] focus:outline-none focus:border-[#0145F2] focus:ring-2 focus:ring-[#0145F2]/15 transition-all"
        />
        <input
          type="text"
          value={styleConfig.titleCard.subtitle}
          onChange={(e) =>
            updateStyleConfig((prev) => ({
              ...prev,
              titleCard: { ...prev.titleCard, subtitle: e.target.value }
            }))
          }
          placeholder="Subtitle (optional)"
          className="w-full px-3 py-2 rounded-lg border border-slate-200/90 text-xs text-[#0F172A] focus:outline-none focus:border-[#0145F2] focus:ring-2 focus:ring-[#0145F2]/15 transition-all"
        />
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex rounded-lg border border-slate-200/80 p-0.5 bg-[#EDF1F5]">
            {(['top-left', 'top-center'] as const).map((pos) => (
              <button
                key={pos}
                type="button"
                onClick={() =>
                  updateStyleConfig((prev) => ({
                    ...prev,
                    titleCard: { ...prev.titleCard, position: pos }
                  }))
                }
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all active:scale-95 ${
                  styleConfig.titleCard.position === pos ? 'bg-[#FFFFFF] text-[#0145F2] shadow-sm' : 'text-[#5A657D] hover:text-[#0F172A]'
                }`}
              >
                {pos === 'top-left' ? 'Left' : 'Center'}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2 text-[11px] font-semibold text-[#475569]">
            <span>Card backdrop</span>
            <Toggle
              size="sm"
              ariaLabel="Card backdrop"
              checked={styleConfig.titleCard.showCardBackground}
              onChange={(checked) =>
                updateStyleConfig((prev) => ({
                  ...prev,
                  titleCard: { ...prev.titleCard, showCardBackground: checked }
                }))
              }
            />
          </div>
        </div>
      </AccordionSection>

      <AccordionSection
        isOpen={openPanel === 'effect'}
        onToggle={() => toggle('effect')}
        title="Page Effect"
        icon={<BookOpenCheck className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />}
      >
        <div className="grid grid-cols-2 gap-1.5">
          {PAGE_EFFECTS.map((ef) => {
            const isActive =
              styleConfig.pageEffect.mode === ef.id ||
              (ef.id === 'one_page' && styleConfig.pageEffect.mode === 'onepage');
            return (
              <button
                key={ef.id}
                type="button"
                aria-pressed={isActive}
                onClick={() =>
                  updateStyleConfig((prev) => ({
                    ...prev,
                    pageEffect: { ...prev.pageEffect, mode: ef.id }
                  }))
                }
                className={`py-2 px-2.5 rounded-lg border text-xs transition-all active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2] ${
                  isActive
                    ? 'bg-[#EEF3FF] border-[#0145F2] text-[#0145F2] font-bold shadow-sm'
                    : 'bg-[#FFFFFF] border-slate-200/80 text-[#475569] font-medium hover:border-slate-300 hover:text-[#0F172A]'
                }`}
              >
                {ef.label}
              </button>
            );
          })}
        </div>
        <div>
          <div className="flex justify-between text-[11px] font-semibold text-[#475569] mb-1">
            <span>Flip Speed</span>
            <span className="text-[#0145F2] font-bold tabular-nums">{styleConfig.pageEffect.flipSpeedMs}ms</span>
          </div>
          <RangeSlider
            ariaLabel="Flip Speed"
            min={250}
            max={1400}
            step={20}
            value={styleConfig.pageEffect.flipSpeedMs}
            onChange={(val) =>
              updateStyleConfig((prev) => ({
                ...prev,
                pageEffect: { ...prev.pageEffect, flipSpeedMs: val }
              }))
            }
          />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <span className="block text-[11px] font-semibold text-[#475569] mb-1">Direction</span>
            <div className="inline-flex w-full rounded-lg border border-slate-200/80 p-0.5 bg-[#EDF1F5]">
              {(['ltr', 'rtl'] as ReadingDirection[]).map((dir) => (
                <button
                  key={dir}
                  type="button"
                  onClick={() =>
                    updateStyleConfig((prev) => ({
                      ...prev,
                      pageEffect: { ...prev.pageEffect, readingDirection: dir }
                    }))
                  }
                  className={`flex-1 py-1 rounded-md text-[11px] font-bold uppercase transition-all ${
                    (styleConfig.pageEffect.readingDirection ?? 'ltr') === dir
                      ? 'bg-[#FFFFFF] text-[#0145F2] shadow-sm'
                      : 'text-[#5A657D] hover:text-[#0F172A]'
                  }`}
                >
                  {dir}
                </button>
              ))}
            </div>
          </div>
          <div>
            <span className="block text-[11px] font-semibold text-[#475569] mb-1">Paper Finish</span>
            <div className="inline-flex w-full rounded-lg border border-slate-200/80 p-0.5 bg-[#EDF1F5]">
              {(['matte', 'satin', 'glossy'] as PaperFinish[]).map((fin) => (
                <button
                  key={fin}
                  type="button"
                  onClick={() =>
                    updateStyleConfig((prev) => ({
                      ...prev,
                      pageEffect: { ...prev.pageEffect, paperFinish: fin }
                    }))
                  }
                  className={`flex-1 py-1 rounded-md text-[10px] font-bold capitalize transition-all ${
                    (styleConfig.pageEffect.paperFinish ?? 'satin') === fin
                      ? 'bg-[#FFFFFF] text-[#0145F2] shadow-sm'
                      : 'text-[#5A657D] hover:text-[#0F172A]'
                  }`}
                >
                  {fin}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div>
          <span className="block text-[11px] font-semibold text-[#475569] mb-1">Paper Hardness</span>
          <div className="inline-flex w-full rounded-lg border border-slate-200/80 p-0.5 bg-[#EDF1F5]">
            {(['soft', 'medium', 'stiff'] as PaperHardness[]).map((hard) => (
              <button
                key={hard}
                type="button"
                onClick={() =>
                  updateStyleConfig((prev) => ({
                    ...prev,
                    pageEffect: { ...prev.pageEffect, paperHardness: hard }
                  }))
                }
                className={`flex-1 py-1 rounded-md text-[11px] font-bold capitalize transition-all ${
                  (styleConfig.pageEffect.paperHardness ?? 'medium') === hard
                    ? 'bg-[#FFFFFF] text-[#0145F2] shadow-sm'
                    : 'text-[#5A657D] hover:text-[#0F172A]'
                }`}
              >
                {hard}
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center justify-between text-xs font-semibold text-[#0F172A]">
          <span>Page-turn sound</span>
          <Toggle
            size="sm"
            ariaLabel="Page-turn sound"
            checked={styleConfig.pageEffect.pageSoundEnabled}
            onChange={(checked) =>
              updateStyleConfig((prev) => ({
                ...prev,
                pageEffect: { ...prev.pageEffect, pageSoundEnabled: checked }
              }))
            }
          />
        </div>
        <div className="flex items-center justify-between text-xs font-semibold text-[#0F172A]">
          <span>Hardcover spine</span>
          <Toggle
            size="sm"
            ariaLabel="Hardcover spine"
            checked={styleConfig.pageEffect.hardCover}
            onChange={(checked) =>
              updateStyleConfig((prev) => ({
                ...prev,
                pageEffect: { ...prev.pageEffect, hardCover: checked }
              }))
            }
          />
        </div>
        <button
          type="button"
          onClick={() => {
            if (totalPages <= 1) return;
            const nextIdx = currentPageIndex + 1 < totalPages ? currentPageIndex + 1 : 0;
            setCurrentPageIndex(nextIdx);
          }}
          className="w-full py-2 px-3 rounded-lg border border-[#0145F2]/30 bg-[#EEF3FF]/70 hover:bg-[#EEF3FF] text-xs font-bold text-[#0145F2] inline-flex items-center justify-center gap-1.5 transition-all active:scale-[0.98]"
        >
          <Play className="w-3.5 h-3.5" strokeWidth={1.75} />
          <span>Preview Flip</span>
        </button>
      </AccordionSection>

      <AccordionSection
        isOpen={openPanel === 'background'}
        onToggle={() => toggle('background')}
        title="Background"
        icon={<Palette className="w-3.5 h-3.5" />}
      >
        <div className="grid grid-cols-3 gap-1.5">
          {(['solid', 'gradient', 'image'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() =>
                updateStyleConfig((prev) => ({
                  ...prev,
                  background: { ...prev.background, type: t }
                }))
              }
              className={`py-1.5 rounded-lg border text-xs font-bold capitalize transition-all active:scale-95 ${
                styleConfig.background.type === t
                  ? 'bg-[#EEF3FF] border-[#0145F2] text-[#0145F2]'
                  : 'border-slate-200/80 text-[#475569] hover:bg-[#EDF1F5]'
              }`}
            >
              {t}
            </button>
          ))}
        </div>

        {styleConfig.background.type === 'solid' && (
          <div className="flex items-center gap-2.5">
            <input
              type="color"
              value={styleConfig.background.color}
              onChange={(e) =>
                updateStyleConfig((prev) => ({
                  ...prev,
                  background: { ...prev.background, color: e.target.value }
                }))
              }
              className="w-10 h-9 rounded-lg border border-slate-200/90 cursor-pointer"
            />
            <input
              type="text"
              value={styleConfig.background.color}
              onChange={(e) => {
                const val = e.target.value;
                if (/^#[0-9a-fA-F]{0,8}$/.test(val)) {
                  updateStyleConfig((prev) => ({
                    ...prev,
                    background: { ...prev.background, color: val }
                  }));
                }
              }}
              className="flex-1 px-3 py-2 rounded-lg border border-slate-200/90 text-xs font-mono text-[#0F172A] focus:outline-none focus:border-[#0145F2]"
            />
          </div>
        )}

        {styleConfig.background.type === 'gradient' && (
          <div className="space-y-2.5">
            <div className="grid grid-cols-2 gap-1.5">
              {PRESET_GRADIENTS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() =>
                    updateStyleConfig((prev) => ({
                      ...prev,
                      background: {
                        ...prev.background,
                        gradientFrom: preset.from,
                        gradientTo: preset.to,
                        gradientAngle: preset.angle
                      }
                    }))
                  }
                  className="p-2 rounded-lg border border-slate-200/80 hover:border-[#0145F2] flex items-center gap-2 text-left transition-all active:scale-95"
                >
                  <span
                    className="w-5 h-5 rounded-lg border border-slate-200/80 shrink-0"
                    style={{ background: `linear-gradient(${preset.angle}deg, ${preset.from}, ${preset.to})` }}
                  />
                  <span className="text-[11px] font-bold text-[#0F172A] truncate">{preset.label}</span>
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-[11px] font-semibold text-[#475569] space-y-1">
                <span>From</span>
                <input
                  type="color"
                  value={styleConfig.background.gradientFrom}
                  onChange={(e) =>
                    updateStyleConfig((prev) => ({
                      ...prev,
                      background: { ...prev.background, gradientFrom: e.target.value }
                    }))
                  }
                  className="w-full h-8 rounded-lg border border-slate-200/90 cursor-pointer"
                />
              </label>
              <label className="text-[11px] font-semibold text-[#475569] space-y-1">
                <span>To</span>
                <input
                  type="color"
                  value={styleConfig.background.gradientTo}
                  onChange={(e) =>
                    updateStyleConfig((prev) => ({
                      ...prev,
                      background: { ...prev.background, gradientTo: e.target.value }
                    }))
                  }
                  className="w-full h-8 rounded-lg border border-slate-200/90 cursor-pointer"
                />
              </label>
            </div>
            <div>
              <div className="flex justify-between text-[11px] font-semibold text-[#475569] mb-1">
                <span>Gradient Angle</span>
                <span className="tabular-nums font-bold text-[#0145F2]">{styleConfig.background.gradientAngle}°</span>
              </div>
              <RangeSlider
                ariaLabel="Gradient Angle"
                min={0}
                max={360}
                step={5}
                value={styleConfig.background.gradientAngle}
                onChange={(val) =>
                  updateStyleConfig((prev) => ({
                    ...prev,
                    background: { ...prev.background, gradientAngle: val }
                  }))
                }
              />
            </div>
          </div>
        )}

        {styleConfig.background.type === 'image' && (
          <div className="space-y-2.5">
            <label className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg border border-dashed border-[#0145F2]/45 bg-[#EEF3FF]/60 hover:bg-[#EEF3FF] text-xs font-bold text-[#0145F2] cursor-pointer transition-all active:scale-[0.98]">
              <Upload className="w-3.5 h-3.5" />
              <span>{uploadingKind === 'background' ? `Uploading ${uploadProgress}%...` : 'Upload Background Image'}</span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) void handleAssetUpload(f, 'background');
                }}
              />
            </label>
            {uploadingKind === 'background' && (
              <div className="flex items-center gap-2">
                <div className="flex-1 h-1.5 rounded-full bg-slate-200 overflow-hidden">
                  <div className="h-full bg-[#0145F2] transition-all" style={{ width: `${uploadProgress}%` }} />
                </div>
                <button
                  type="button"
                  onClick={() => uploadAbortRef.current?.abort()}
                  aria-label="Cancel background upload"
                  className="text-[11px] font-semibold text-rose-600 hover:underline inline-flex items-center gap-0.5"
                >
                  <X className="w-3 h-3" /> Cancel
                </button>
              </div>
            )}
            {vaultAssets.some((a) => a.assetKind === 'background') && (
              <div className="space-y-1">
                <span className="block text-[10px] font-semibold uppercase tracking-wider text-[#5A657D]">
                  Workspace Backgrounds
                </span>
                <div className="grid grid-cols-4 gap-1.5">
                  {vaultAssets
                    .filter((a) => a.assetKind === 'background')
                    .slice(0, 8)
                    .map((asset) => {
                      const active = styleConfig.background.imageAssetId === asset.id;
                      return (
                        <button
                          key={asset.id}
                          type="button"
                          onClick={() =>
                            updateStyleConfig((prev) => ({
                              ...prev,
                              background: {
                                ...prev.background,
                                type: 'image',
                                imageAssetId: asset.id,
                                imageUrl: asset.url || '',
                                imagePath: asset.r2Key
                              }
                            }))
                          }
                          title={asset.originalFilename}
                          className={`h-10 rounded-md overflow-hidden border transition-all ${
                            active ? 'border-[#0145F2] ring-2 ring-[#0145F2]/25' : 'border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          {asset.url ? (
                            <img src={asset.url} alt={asset.originalFilename} className="w-full h-full object-cover" />
                          ) : (
                            <span className="text-[10px] text-slate-500 px-1 truncate">{asset.originalFilename}</span>
                          )}
                        </button>
                      );
                    })}
                </div>
              </div>
            )}
            <div className="flex gap-1.5">
              <input
                type="text"
                placeholder="Or paste https:// image URL..."
                value={styleConfig.background.imageUrl || ''}
                onChange={(e) =>
                  updateStyleConfig((prev) => ({
                    ...prev,
                    background: { ...prev.background, imageAssetId: null, imageUrl: e.target.value }
                  }))
                }
                onBlur={(e) => {
                  const normalized = normalizeOptionalUrl(e.target.value);
                  if (normalized !== (styleConfig.background.imageUrl || '')) {
                    updateStyleConfig((prev) => ({
                      ...prev,
                      background: { ...prev.background, imageAssetId: null, imageUrl: normalized || undefined }
                    }));
                  }
                }}
                className="flex-1 min-w-0 px-3 py-2 rounded-lg border border-slate-200/90 text-xs text-[#0F172A] focus:outline-none focus:border-[#0145F2]"
              />
              {styleConfig.background.imageUrl && (
                <button
                  type="button"
                  onClick={() =>
                    updateStyleConfig((prev) => ({
                      ...prev,
                      background: { ...prev.background, imageAssetId: null, imageUrl: undefined, imagePath: undefined }
                    }))
                  }
                  aria-label="Clear background image"
                  className="px-2.5 rounded-lg border border-slate-200/90 text-[#BE123C] hover:bg-[#FFF1F2] transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {(['cover', 'contain'] as const).map((fit) => (
                <button
                  key={fit}
                  type="button"
                  onClick={() =>
                    updateStyleConfig((prev) => ({
                      ...prev,
                      background: { ...prev.background, imageFit: fit }
                    }))
                  }
                  className={`py-1.5 rounded-lg border text-[11px] font-bold capitalize transition-all ${
                    (styleConfig.background.imageFit ?? 'cover') === fit
                      ? 'bg-[#EEF3FF] border-[#0145F2] text-[#0145F2]'
                      : 'border-slate-200/80 text-[#5A657D] hover:text-[#0F172A]'
                  }`}
                >
                  {fit}
                </button>
              ))}
            </div>
            <div>
              <div className="flex justify-between text-[11px] font-semibold text-[#475569] mb-1">
                <span>Blur</span>
                <span className="tabular-nums font-bold text-[#0145F2]">{styleConfig.background.blurPx}px</span>
              </div>
              <RangeSlider
                ariaLabel="Background Blur"
                min={0}
                max={24}
                value={styleConfig.background.blurPx}
                onChange={(val) =>
                  updateStyleConfig((prev) => ({
                    ...prev,
                    background: { ...prev.background, blurPx: val }
                  }))
                }
              />
            </div>
            <div>
              <div className="flex justify-between text-[11px] font-semibold text-[#475569] mb-1">
                <span>Opacity</span>
                <span className="tabular-nums font-bold text-[#0145F2]">{Math.round(styleConfig.background.opacity * 100)}%</span>
              </div>
              <RangeSlider
                ariaLabel="Background Opacity"
                min={0.1}
                max={1}
                step={0.05}
                value={styleConfig.background.opacity}
                onChange={(val) =>
                  updateStyleConfig((prev) => ({
                    ...prev,
                    background: { ...prev.background, opacity: val }
                  }))
                }
              />
            </div>
          </div>
        )}
      </AccordionSection>

      <AccordionSection
        isOpen={openPanel === 'logo'}
        onToggle={() => toggle('logo')}
        title="Logo"
        icon={<BadgeCheck className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />}
      >
        <div className="flex items-center justify-between text-xs font-semibold text-[#0F172A]">
          <span>Show brand logo</span>
          <Toggle
            size="sm"
            ariaLabel="Show brand logo"
            checked={styleConfig.logo.enabled}
            onChange={(checked) =>
              updateStyleConfig((prev) => ({
                ...prev,
                logo: { ...prev.logo, enabled: checked }
              }))
            }
          />
        </div>
        <label className="flex items-center justify-center gap-2 py-2 px-3 rounded-lg border border-dashed border-[#0145F2]/45 bg-[#EEF3FF]/60 hover:bg-[#EEF3FF] text-xs font-bold text-[#0145F2] cursor-pointer transition-all active:scale-[0.98]">
          <Upload className="w-3.5 h-3.5" />
          <span>{uploadingKind === 'logo' ? `Uploading ${uploadProgress}%...` : 'Upload Logo Image'}</span>
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void handleAssetUpload(f, 'logo');
            }}
          />
        </label>
        {vaultAssets.some((a) => a.assetKind === 'logo') && (
          <div className="space-y-1">
            <span className="block text-[10px] font-semibold uppercase tracking-wider text-[#5A657D]">
              Saved Workspace Logos
            </span>
            <div className="grid grid-cols-4 gap-1.5">
              {vaultAssets
                .filter((a) => a.assetKind === 'logo')
                .slice(0, 8)
                .map((asset) => {
                  const active = styleConfig.logo.assetId === asset.id;
                  return (
                    <button
                      key={asset.id}
                      type="button"
                      onClick={() =>
                        updateStyleConfig((prev) => ({
                          ...prev,
                          logo: {
                            ...prev.logo,
                            enabled: true,
                            assetId: asset.id,
                            imageUrl: asset.url || '',
                            imagePath: asset.r2Key
                          }
                        }))
                      }
                      title={asset.originalFilename}
                      className={`h-10 p-1 rounded-md overflow-hidden border bg-slate-50 flex items-center justify-center transition-all ${
                        active ? 'border-[#0145F2] ring-2 ring-[#0145F2]/25' : 'border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      {asset.url ? (
                        <img src={asset.url} alt={asset.originalFilename} className="max-h-full max-w-full object-contain" />
                      ) : (
                        <span className="text-[10px] text-slate-500 truncate">{asset.originalFilename}</span>
                      )}
                    </button>
                  );
                })}
            </div>
          </div>
        )}
        <div className="flex gap-1.5">
          <input
            type="text"
            placeholder="Logo URL (https://...)"
            value={styleConfig.logo.imageUrl || ''}
            onChange={(e) =>
              updateStyleConfig((prev) => ({
                ...prev,
                logo: { ...prev.logo, assetId: null, imageUrl: e.target.value, enabled: Boolean(e.target.value) }
              }))
            }
            onBlur={(e) => {
              const normalized = normalizeOptionalUrl(e.target.value);
              if (normalized !== (styleConfig.logo.imageUrl || '')) {
                updateStyleConfig((prev) => ({
                  ...prev,
                  logo: { ...prev.logo, assetId: null, imageUrl: normalized || undefined, enabled: Boolean(normalized) }
                }));
              }
            }}
            className="flex-1 min-w-0 px-3 py-2 rounded-lg border border-slate-200/90 text-xs text-[#0F172A] focus:outline-none focus:border-[#0145F2]"
          />
          {styleConfig.logo.imageUrl && (
            <button
              type="button"
              onClick={() =>
                updateStyleConfig((prev) => ({
                  ...prev,
                  logo: { ...prev.logo, assetId: null, imageUrl: undefined, imagePath: undefined, enabled: false }
                }))
              }
              aria-label="Clear brand logo"
              className="px-2.5 rounded-lg border border-slate-200/90 text-[#BE123C] hover:bg-[#FFF1F2] transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        <input
          type="text"
          placeholder="Click-through URL (https://yourbrand.com)"
          value={styleConfig.logo.linkUrl || ''}
          onChange={(e) =>
            updateStyleConfig((prev) => ({
              ...prev,
              logo: { ...prev.logo, linkUrl: e.target.value }
            }))
          }
          onBlur={(e) => {
            const normalized = normalizeOptionalUrl(e.target.value);
            if (normalized !== (styleConfig.logo.linkUrl || '')) {
              updateStyleConfig((prev) => ({
                ...prev,
                logo: { ...prev.logo, linkUrl: normalized || undefined }
              }));
            }
          }}
          className="w-full px-3 py-2 rounded-lg border border-slate-200/90 text-xs text-[#0F172A] focus:outline-none focus:border-[#0145F2]"
        />
        <div className="grid grid-cols-2 gap-1.5">
          {(['bottom-left', 'top-left', 'bottom-right', 'top-right'] as CornerPosition[]).map((pos) => (
            <button
              key={pos}
              type="button"
              onClick={() =>
                updateStyleConfig((prev) => ({
                  ...prev,
                  logo: { ...prev.logo, position: pos }
                }))
              }
              className={`py-1.5 px-2 rounded-lg border text-[11px] font-bold capitalize transition-all active:scale-95 ${
                styleConfig.logo.position === pos
                  ? 'bg-[#EEF3FF] border-[#0145F2] text-[#0145F2]'
                  : 'border-slate-200/80 text-[#5A657D] hover:text-[#0F172A]'
              }`}
            >
              {pos.replace('-', ' ')}
            </button>
          ))}
        </div>
        <div>
          <div className="flex justify-between text-[11px] font-semibold text-[#475569] mb-1">
            <span>Logo width</span>
            <span className="tabular-nums font-bold text-[#0145F2]">
              {Number.isFinite(styleConfig.logo.widthPx) && styleConfig.logo.widthPx > 0 ? styleConfig.logo.widthPx : 112}px
            </span>
          </div>
          <RangeSlider
            ariaLabel="Logo width"
            min={48}
            max={260}
            value={Number.isFinite(styleConfig.logo.widthPx) && styleConfig.logo.widthPx > 0 ? styleConfig.logo.widthPx : 112}
            onChange={(val) =>
              updateStyleConfig((prev) => ({
                ...prev,
                logo: { ...prev.logo, widthPx: val }
              }))
            }
          />
        </div>
      </AccordionSection>

      <AccordionSection
        isOpen={openPanel === 'controls'}
        onToggle={() => toggle('controls')}
        title="Controls"
        icon={<SlidersHorizontal className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />}
      >
        {([
          { key: 'showThumbnails', label: 'Thumbnails drawer' },
          { key: 'showToc', label: 'Table of contents button' },
          { key: 'showZoom', label: 'Zoom controls' },
          { key: 'showFullscreen', label: 'Fullscreen button' },
          { key: 'showSound', label: 'Audio / Sound toggle' },
          { key: 'showShare', label: 'Share button' },
          { key: 'showDownload', label: 'Download button' },
          { key: 'showPrint', label: 'Print button' },
          { key: 'showSearch', label: 'Search drawer' },
          { key: 'showPageCounter', label: 'Page counter pill' },
          { key: 'showScrubber', label: 'Bottom scrubber bar' },
          { key: 'showPrevNext', label: 'Prev / Next arrows' }
        ] as const).map((item) => (
          <div key={item.key} className="flex items-center justify-between text-xs font-semibold text-[#0F172A]">
            <span>{item.label}</span>
            <Toggle
              size="sm"
              ariaLabel={item.label}
              checked={styleConfig.controls[item.key] ?? true}
              onChange={(checked) =>
                updateStyleConfig((prev) => ({
                  ...prev,
                  controls: { ...prev.controls, [item.key]: checked }
                }))
              }
            />
          </div>
        ))}
      </AccordionSection>

      <AccordionSection
        isOpen={openPanel === 'toc'}
        onToggle={() => toggle('toc')}
        title="Table of contents"
        icon={<ListTree className="w-3.5 h-3.5" />}
      >
        <button
          type="button"
          onClick={addTocEntry}
          className="w-full py-2 px-3 rounded-lg bg-[#EEF3FF] hover:bg-[#0145F2] border border-[#D6E2FF] text-[#0145F2] hover:text-[#FFFFFF] text-xs font-bold flex items-center justify-center gap-1.5 transition-all active:scale-[0.98]"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Add Bookmark</span>
        </button>
        {styleConfig.toc.length === 0 ? (
          <p className="text-[11px] text-[#5A657D] text-center py-2">No table-of-contents bookmarks yet.</p>
        ) : (
          <div className="space-y-2 max-h-60 overflow-y-auto">
            {styleConfig.toc.map((entry) => (
              <div key={entry.id} className="p-2.5 rounded-lg bg-[#EDF1F5]/75 border border-slate-200/80 space-y-2">
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={entry.title}
                    onChange={(e) => updateTocEntry(entry.id, { title: e.target.value })}
                    className="flex-1 min-w-0 px-2 py-1 rounded-lg border border-slate-200/90 bg-[#FFFFFF] text-xs font-semibold text-[#0F172A] focus:outline-none focus:border-[#0145F2]"
                  />
                  <button
                    type="button"
                    onClick={() => setCurrentPageIndex(Math.max(0, Math.min(totalPages - 1, entry.pageNumber - 1)))}
                    className="px-2 py-1 rounded-lg bg-[#FFFFFF] border border-slate-200/90 text-[10px] font-bold text-[#0145F2] hover:bg-[#EEF3FF] transition-colors"
                    title={`Jump to page ${entry.pageNumber}`}
                  >
                    Go
                  </button>
                  <button
                    type="button"
                    aria-label="Remove bookmark"
                    onClick={() => removeTocEntry(entry.id)}
                    className="p-1 text-[#BE123C] hover:bg-[#FFF1F2] rounded-lg transition-colors active:scale-95"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <label className="flex items-center gap-1.5 text-[#475569] font-semibold">
                    <span>Page</span>
                    <input
                      type="number"
                      min={1}
                      max={Math.max(1, totalPages)}
                      value={entry.pageNumber}
                      onChange={(e) =>
                        updateTocEntry(entry.id, {
                          pageNumber: Math.max(1, Math.min(Math.max(1, totalPages), Number(e.target.value) || 1))
                        })
                      }
                      className="w-14 px-2 py-1 rounded-lg border border-slate-200/90 bg-[#FFFFFF] text-[#0F172A] font-bold tabular-nums focus:outline-none focus:border-[#0145F2]"
                    />
                  </label>
                  <div className="flex items-center gap-1.5 text-[#475569]">
                    <Layers className="w-3 h-3" />
                    <FlipverseSelect
                      ariaLabel="Heading level"
                      size="sm"
                      fullWidth={false}
                      align="right"
                      minMenuWidth={120}
                      value={String(entry.level)}
                      onChange={(val) => updateTocEntry(entry.id, { level: Number(val) })}
                      options={[
                        { value: '0', label: 'Chapter' },
                        { value: '1', label: 'Section' },
                        { value: '2', label: 'Sub' }
                      ]}
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </AccordionSection>

      <AccordionSection
        isOpen={openPanel === 'audio'}
        onToggle={() => toggle('audio')}
        title="Background Audio"
        icon={<AnimatedVolumeIcon size={15} strokeWidth={1.75} />}
      >
        <div className="flex items-center justify-between text-xs font-semibold text-[#0F172A]">
          <span>Enable ambient track</span>
          <Toggle
            size="sm"
            ariaLabel="Enable ambient track"
            checked={styleConfig.backgroundAudio.enabled}
            onChange={(checked) =>
              updateStyleConfig((prev) => ({
                ...prev,
                backgroundAudio: { ...prev.backgroundAudio, enabled: checked }
              }))
            }
          />
        </div>
        <label className="flex items-center justify-center gap-2 py-2 px-3 rounded-lg border border-dashed border-[#0145F2]/45 bg-[#EEF3FF]/60 hover:bg-[#EEF3FF] text-xs font-bold text-[#0145F2] cursor-pointer transition-all active:scale-[0.98]">
          <Upload className="w-3.5 h-3.5" />
          <span>{uploadingKind === 'audio' ? `Uploading ${uploadProgress}%...` : 'Upload MP3 / OGG / M4A / WAV'}</span>
          <input
            type="file"
            accept="audio/mpeg,audio/wav,audio/ogg,audio/mp4,audio/aac"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void handleAssetUpload(f, 'audio');
            }}
          />
        </label>
        {vaultAssets.some((a) => a.assetKind === 'audio') && (
          <div className="space-y-1">
            <span className="block text-[10px] font-semibold uppercase tracking-wider text-[#5A657D]">
              Saved Workspace Tracks
            </span>
            <div className="space-y-1 max-h-28 overflow-y-auto">
              {vaultAssets
                .filter((a) => a.assetKind === 'audio')
                .slice(0, 6)
                .map((asset) => {
                  const active = styleConfig.backgroundAudio.assetId === asset.id;
                  return (
                    <button
                      key={asset.id}
                      type="button"
                      onClick={() =>
                        updateStyleConfig((prev) => ({
                          ...prev,
                          backgroundAudio: {
                            ...prev.backgroundAudio,
                            enabled: true,
                            assetId: asset.id,
                            audioUrl: asset.url || '',
                            audioPath: asset.r2Key,
                            filename: asset.originalFilename,
                            durationMs: asset.durationMs
                          }
                        }))
                      }
                      className={`w-full px-2.5 py-1.5 rounded-md border text-left text-[11px] font-medium flex items-center gap-2 transition-all ${
                        active
                          ? 'bg-[#EEF3FF] border-[#0145F2] text-[#0145F2]'
                          : 'bg-[#FFFFFF] border-slate-200/80 text-[#475569] hover:border-slate-300'
                      }`}
                    >
                      <Music className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate flex-1">{asset.originalFilename}</span>
                    </button>
                  );
                })}
            </div>
          </div>
        )}
        {styleConfig.backgroundAudio.audioUrl && (
          <div className="space-y-1.5">
            {styleConfig.backgroundAudio.filename && (
              <p className="text-[11px] font-medium text-slate-600 truncate">
                {styleConfig.backgroundAudio.filename}
              </p>
            )}
            <div className="flex items-center gap-1.5">
              <audio controls src={styleConfig.backgroundAudio.audioUrl} className="flex-1 min-w-0 h-8" />
              <button
                type="button"
                onClick={() =>
                  updateStyleConfig((prev) => ({
                    ...prev,
                    backgroundAudio: {
                      ...prev.backgroundAudio,
                      assetId: null,
                      audioUrl: undefined,
                      audioPath: undefined,
                      filename: undefined,
                      enabled: false
                    }
                  }))
                }
                aria-label="Remove audio track"
                className="p-1.5 rounded-lg border border-slate-200/90 text-[#BE123C] hover:bg-[#FFF1F2] transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
        <div>
          <div className="flex justify-between text-[11px] font-semibold text-[#475569] mb-1">
            <span>Volume</span>
            <span className="tabular-nums font-bold text-[#0145F2]">
              {Math.round(styleConfig.backgroundAudio.volume * 100)}%
            </span>
          </div>
          <RangeSlider
            ariaLabel="Background Audio Volume"
            min={0}
            max={1}
            step={0.05}
            value={styleConfig.backgroundAudio.volume}
            onChange={(val) =>
              updateStyleConfig((prev) => ({
                ...prev,
                backgroundAudio: { ...prev.backgroundAudio, volume: val }
              }))
            }
          />
        </div>
        <div className="flex items-center justify-between text-xs font-semibold text-[#0F172A]">
          <span>Loop audio</span>
          <Toggle
            size="sm"
            ariaLabel="Loop audio"
            checked={styleConfig.backgroundAudio.loop}
            onChange={(checked) =>
              updateStyleConfig((prev) => ({
                ...prev,
                backgroundAudio: { ...prev.backgroundAudio, loop: checked }
              }))
            }
          />
        </div>
        <div className="flex items-center justify-between text-xs font-semibold text-[#0F172A]">
          <span>Autoplay on open</span>
          <Toggle
            size="sm"
            ariaLabel="Autoplay on open"
            checked={styleConfig.backgroundAudio.autoplay}
            onChange={(checked) =>
              updateStyleConfig((prev) => ({
                ...prev,
                backgroundAudio: { ...prev.backgroundAudio, autoplay: checked }
              }))
            }
          />
        </div>
      </AccordionSection>
    </div>
  );
};
