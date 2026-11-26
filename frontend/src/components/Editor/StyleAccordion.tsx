import React, { useState } from 'react';
import {
  ChevronDown,
  Image as ImageIcon,
  Layers,
  ListTree,
  Music,
  Palette,
  Plus,
  Sliders,
  Sparkles,
  Trash2,
  Type,
  Upload
} from 'lucide-react';
import type { CornerPosition, PageEffectMode, TocEntry } from '../../types';
import { api } from '../../services/api';
import { useEditorStyle } from '../../stores/useEditorStore';

type StylePanelKey = 'title' | 'effect' | 'background' | 'logo' | 'controls' | 'toc' | 'audio';

export interface StyleAccordionProps {
  ebookId: string;
  totalPages: number;
  onNotify: (msg: string, kind?: 'success' | 'error') => void;
}

const PAGE_EFFECTS: Array<{ id: PageEffectMode; label: string }> = [
  { id: 'magazine', label: 'Magazine' },
  { id: 'book', label: 'Book' },
  { id: 'album', label: 'Album' },
  { id: 'slider', label: 'Slider' },
  { id: 'coverflow', label: 'Coverflow' },
  { id: 'cards', label: 'Cards' },
  { id: 'onepage', label: 'One Page' }
];

const PRESET_GRADIENTS: Array<{ label: string; from: string; to: string; angle: number }> = [
  { label: 'Canvas Cloud', from: '#EDF1F5', to: '#DCE3EC', angle: 135 },
  { label: 'Electric Mist', from: '#E0E8FF', to: '#EDF1F5', angle: 135 },
  { label: 'Electric Blue', from: '#0145F2', to: '#3B82F6', angle: 135 },
  { label: 'Warm Paper', from: '#F8FAFC', to: '#E2E8F0', angle: 160 }
];

export const StyleAccordion: React.FC<StyleAccordionProps> = ({ ebookId, totalPages, onNotify }) => {
  const { styleConfig, updateStyleConfig } = useEditorStyle();
  const [openPanel, setOpenPanel] = useState<StylePanelKey | null>('title');
  const [uploadingKind, setUploadingKind] = useState<'background' | 'logo' | 'audio' | null>(null);

  const toggle = (key: StylePanelKey) => setOpenPanel((prev) => (prev === key ? null : key));

  const handleAssetUpload = async (file: File, kind: 'background' | 'logo' | 'audio') => {
    setUploadingKind(kind);
    try {
      const uploaded = await api.uploadEditorAsset(ebookId, file, kind);
      if (kind === 'background') {
        updateStyleConfig((prev) => ({
          ...prev,
          background: {
            ...prev.background,
            type: 'image',
            imageUrl: uploaded.url,
            imagePath: uploaded.path
          }
        }));
      } else if (kind === 'logo') {
        updateStyleConfig((prev) => ({
          ...prev,
          logo: {
            ...prev.logo,
            enabled: true,
            imageUrl: uploaded.url,
            imagePath: uploaded.path
          }
        }));
      } else {
        updateStyleConfig((prev) => ({
          ...prev,
          backgroundAudio: {
            ...prev.backgroundAudio,
            enabled: true,
            audioUrl: uploaded.url,
            audioPath: uploaded.path
          }
        }));
      }
      onNotify(`Uploaded ${kind} asset.`);
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : `Failed to upload ${kind} asset`, 'error');
    } finally {
      setUploadingKind(null);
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

  const renderPanelHeader = (key: StylePanelKey, label: string, Icon: React.ComponentType<{ className?: string }>) => {
    const isOpen = openPanel === key;
    return (
      <button
        type="button"
        onClick={() => toggle(key)}
        className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-bold text-[#0A1128] hover:bg-[#EDF1F5]/70 transition rounded-lg"
      >
        <span className="flex items-center gap-2.5">
          <Icon className="w-4 h-4 text-[#0145F2]" />
          <span>{label}</span>
        </span>
        <ChevronDown className={`w-4 h-4 text-[#5A657D] transition-transform ${isOpen ? 'rotate-180 text-[#0145F2]' : ''}`} />
      </button>
    );
  };

  return (
    <div className="space-y-1.5">
      <div className="rounded-lg border border-[#DCE3EC] bg-[#FFFFFF]">
        {renderPanelHeader('title', 'Title', Type)}
        {openPanel === 'title' && (
          <div className="px-3.5 pb-3.5 pt-1 space-y-3 border-t border-[#DCE3EC]/70">
            <label className="flex items-center justify-between text-xs font-semibold text-[#0A1128] cursor-pointer pt-2">
              <span>Show floating title card</span>
              <input
                type="checkbox"
                checked={styleConfig.titleCard.visible}
                onChange={(e) =>
                  updateStyleConfig((prev) => ({
                    ...prev,
                    titleCard: { ...prev.titleCard, visible: e.target.checked }
                  }))
                }
                className="w-4 h-4 accent-[#0145F2] rounded-lg"
              />
            </label>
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
              className="w-full px-3 py-2 rounded-lg border border-[#DCE3EC] text-xs text-[#0A1128] focus:outline-none focus:border-[#0145F2]"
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
              className="w-full px-3 py-2 rounded-lg border border-[#DCE3EC] text-xs text-[#0A1128] focus:outline-none focus:border-[#0145F2]"
            />
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex rounded-lg border border-[#DCE3EC] p-0.5 bg-[#EDF1F5]">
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
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                      styleConfig.titleCard.position === pos ? 'bg-[#FFFFFF] text-[#0145F2] shadow-sm' : 'text-[#5A657D]'
                    }`}
                  >
                    {pos === 'top-left' ? 'Left' : 'Center'}
                  </button>
                ))}
              </div>
              <label className="flex items-center gap-1.5 text-[11px] font-semibold text-[#5A657D] cursor-pointer">
                <input
                  type="checkbox"
                  checked={styleConfig.titleCard.showCardBackground}
                  onChange={(e) =>
                    updateStyleConfig((prev) => ({
                      ...prev,
                      titleCard: { ...prev.titleCard, showCardBackground: e.target.checked }
                    }))
                  }
                  className="w-3.5 h-3.5 accent-[#0145F2] rounded-lg"
                />
                <span>Card backdrop</span>
              </label>
            </div>
          </div>
        )}
      </div>

      <div className="rounded-lg border border-[#DCE3EC] bg-[#FFFFFF]">
        {renderPanelHeader('effect', 'Page Effect', Sparkles)}
        {openPanel === 'effect' && (
          <div className="px-3.5 pb-3.5 pt-2 space-y-3 border-t border-[#DCE3EC]/70">
            <div className="grid grid-cols-2 gap-1.5">
              {PAGE_EFFECTS.map((ef) => (
                <button
                  key={ef.id}
                  type="button"
                  onClick={() =>
                    updateStyleConfig((prev) => ({
                      ...prev,
                      pageEffect: { ...prev.pageEffect, mode: ef.id }
                    }))
                  }
                  className={`py-2 px-2.5 rounded-lg border text-xs font-bold transition ${
                    styleConfig.pageEffect.mode === ef.id
                      ? 'bg-[#E0E8FF] border-[#0145F2] text-[#0145F2]'
                      : 'bg-[#FFFFFF] border-[#DCE3EC] text-[#5A657D] hover:border-[#0145F2]/40'
                  }`}
                >
                  {ef.label}
                </button>
              ))}
            </div>
            <div>
              <div className="flex justify-between text-[11px] font-semibold text-[#5A657D] mb-1">
                <span>Flip Speed</span>
                <span className="text-[#0145F2] font-bold">{styleConfig.pageEffect.flipSpeedMs}ms</span>
              </div>
              <input
                type="range"
                min={200}
                max={1400}
                step={20}
                value={styleConfig.pageEffect.flipSpeedMs}
                onChange={(e) =>
                  updateStyleConfig((prev) => ({
                    ...prev,
                    pageEffect: { ...prev.pageEffect, flipSpeedMs: Number(e.target.value) }
                  }))
                }
                className="w-full accent-[#0145F2]"
              />
            </div>
            <label className="flex items-center justify-between text-xs font-semibold text-[#0A1128] cursor-pointer">
              <span>Page-turn sound</span>
              <input
                type="checkbox"
                checked={styleConfig.pageEffect.pageSoundEnabled}
                onChange={(e) =>
                  updateStyleConfig((prev) => ({
                    ...prev,
                    pageEffect: { ...prev.pageEffect, pageSoundEnabled: e.target.checked }
                  }))
                }
                className="w-4 h-4 accent-[#0145F2] rounded-lg"
              />
            </label>
            <label className="flex items-center justify-between text-xs font-semibold text-[#0A1128] cursor-pointer">
              <span>Hardcover spine</span>
              <input
                type="checkbox"
                checked={styleConfig.pageEffect.hardCover}
                onChange={(e) =>
                  updateStyleConfig((prev) => ({
                    ...prev,
                    pageEffect: { ...prev.pageEffect, hardCover: e.target.checked }
                  }))
                }
                className="w-4 h-4 accent-[#0145F2] rounded-lg"
              />
            </label>
          </div>
        )}
      </div>

      <div className="rounded-lg border border-[#DCE3EC] bg-[#FFFFFF]">
        {renderPanelHeader('background', 'Background', Palette)}
        {openPanel === 'background' && (
          <div className="px-3.5 pb-3.5 pt-2 space-y-3 border-t border-[#DCE3EC]/70">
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
                  className={`py-1.5 rounded-lg border text-xs font-bold capitalize transition ${
                    styleConfig.background.type === t
                      ? 'bg-[#E0E8FF] border-[#0145F2] text-[#0145F2]'
                      : 'border-[#DCE3EC] text-[#5A657D] hover:bg-[#EDF1F5]'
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
                  className="w-10 h-9 rounded-lg border border-[#DCE3EC] cursor-pointer"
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
                  className="flex-1 px-3 py-2 rounded-lg border border-[#DCE3EC] text-xs font-mono text-[#0A1128]"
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
                      className="p-2 rounded-lg border border-[#DCE3EC] hover:border-[#0145F2] flex items-center gap-2 text-left transition"
                    >
                      <span
                        className="w-5 h-5 rounded-lg border border-[#DCE3EC] shrink-0"
                        style={{ background: `linear-gradient(${preset.angle}deg, ${preset.from}, ${preset.to})` }}
                      />
                      <span className="text-[11px] font-bold text-[#0A1128] truncate">{preset.label}</span>
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-[11px] font-semibold text-[#5A657D] space-y-1">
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
                      className="w-full h-8 rounded-lg border border-[#DCE3EC] cursor-pointer"
                    />
                  </label>
                  <label className="text-[11px] font-semibold text-[#5A657D] space-y-1">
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
                      className="w-full h-8 rounded-lg border border-[#DCE3EC] cursor-pointer"
                    />
                  </label>
                </div>
              </div>
            )}

            {styleConfig.background.type === 'image' && (
              <div className="space-y-2.5">
                <label className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg border border-dashed border-[#0145F2]/50 bg-[#E0E8FF]/40 text-xs font-bold text-[#0145F2] cursor-pointer hover:bg-[#E0E8FF]/70 transition">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploadingKind === 'background' ? 'Uploading...' : 'Upload Background Image'}</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    className="sr-only"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleAssetUpload(f, 'background');
                    }}
                  />
                </label>
                <input
                  type="text"
                  placeholder="Or paste https:// image URL..."
                  value={styleConfig.background.imageUrl || ''}
                  onChange={(e) =>
                    updateStyleConfig((prev) => ({
                      ...prev,
                      background: { ...prev.background, imageUrl: e.target.value }
                    }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-[#DCE3EC] text-xs text-[#0A1128]"
                />
                <div>
                  <div className="flex justify-between text-[11px] font-semibold text-[#5A657D]">
                    <span>Blur</span>
                    <span>{styleConfig.background.blurPx}px</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={24}
                    value={styleConfig.background.blurPx}
                    onChange={(e) =>
                      updateStyleConfig((prev) => ({
                        ...prev,
                        background: { ...prev.background, blurPx: Number(e.target.value) }
                      }))
                    }
                    className="w-full accent-[#0145F2]"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-[11px] font-semibold text-[#5A657D]">
                    <span>Opacity</span>
                    <span>{Math.round(styleConfig.background.opacity * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.1}
                    max={1}
                    step={0.05}
                    value={styleConfig.background.opacity}
                    onChange={(e) =>
                      updateStyleConfig((prev) => ({
                        ...prev,
                        background: { ...prev.background, opacity: Number(e.target.value) }
                      }))
                    }
                    className="w-full accent-[#0145F2]"
                  />
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="rounded-lg border border-[#DCE3EC] bg-[#FFFFFF]">
        {renderPanelHeader('logo', 'Logo', ImageIcon)}
        {openPanel === 'logo' && (
          <div className="px-3.5 pb-3.5 pt-2 space-y-3 border-t border-[#DCE3EC]/70">
            <label className="flex items-center justify-between text-xs font-semibold text-[#0A1128] cursor-pointer">
              <span>Show brand logo</span>
              <input
                type="checkbox"
                checked={styleConfig.logo.enabled}
                onChange={(e) =>
                  updateStyleConfig((prev) => ({
                    ...prev,
                    logo: { ...prev.logo, enabled: e.target.checked }
                  }))
                }
                className="w-4 h-4 accent-[#0145F2] rounded-lg"
              />
            </label>
            <label className="flex items-center justify-center gap-2 py-2 px-3 rounded-lg border border-dashed border-[#0145F2]/50 bg-[#E0E8FF]/40 text-xs font-bold text-[#0145F2] cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              <span>{uploadingKind === 'logo' ? 'Uploading...' : 'Upload Logo Image'}</span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleAssetUpload(f, 'logo');
                }}
              />
            </label>
            <input
              type="text"
              placeholder="Logo URL (https://...)"
              value={styleConfig.logo.imageUrl || ''}
              onChange={(e) =>
                updateStyleConfig((prev) => ({
                  ...prev,
                  logo: { ...prev.logo, imageUrl: e.target.value, enabled: Boolean(e.target.value) }
                }))
              }
              className="w-full px-3 py-2 rounded-lg border border-[#DCE3EC] text-xs text-[#0A1128]"
            />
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
              className="w-full px-3 py-2 rounded-lg border border-[#DCE3EC] text-xs text-[#0A1128]"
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
                  className={`py-1.5 px-2 rounded-lg border text-[11px] font-bold capitalize transition ${
                    styleConfig.logo.position === pos
                      ? 'bg-[#E0E8FF] border-[#0145F2] text-[#0145F2]'
                      : 'border-[#DCE3EC] text-[#5A657D]'
                  }`}
                >
                  {pos.replace('-', ' ')}
                </button>
              ))}
            </div>
            <div>
              <div className="flex justify-between text-[11px] font-semibold text-[#5A657D]">
                <span>Logo width</span>
                <span>{styleConfig.logo.widthPx}px</span>
              </div>
              <input
                type="range"
                min={48}
                max={260}
                value={styleConfig.logo.widthPx}
                onChange={(e) =>
                  updateStyleConfig((prev) => ({
                    ...prev,
                    logo: { ...prev.logo, widthPx: Number(e.target.value) }
                  }))
                }
                className="w-full accent-[#0145F2]"
              />
            </div>
          </div>
        )}
      </div>

      <div className="rounded-lg border border-[#DCE3EC] bg-[#FFFFFF]">
        {renderPanelHeader('controls', 'Controls', Sliders)}
        {openPanel === 'controls' && (
          <div className="px-3.5 pb-3.5 pt-2 space-y-2 border-t border-[#DCE3EC]/70">
            {([
              { key: 'showThumbnails', label: 'Thumbnails drawer' },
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
              <label key={item.key} className="flex items-center justify-between text-xs font-semibold text-[#0A1128] cursor-pointer">
                <span>{item.label}</span>
                <input
                  type="checkbox"
                  checked={styleConfig.controls[item.key]}
                  onChange={(e) =>
                    updateStyleConfig((prev) => ({
                      ...prev,
                      controls: { ...prev.controls, [item.key]: e.target.checked }
                    }))
                  }
                  className="w-4 h-4 accent-[#0145F2] rounded-lg"
                />
              </label>
            ))}
          </div>
        )}
      </div>

      <div className="rounded-lg border border-[#DCE3EC] bg-[#FFFFFF]">
        {renderPanelHeader('toc', 'Table of contents', ListTree)}
        {openPanel === 'toc' && (
          <div className="px-3.5 pb-3.5 pt-2 space-y-2.5 border-t border-[#DCE3EC]/70">
            <button
              type="button"
              onClick={addTocEntry}
              className="w-full py-2 px-3 rounded-lg bg-[#E0E8FF] hover:bg-[#0145F2] text-[#0145F2] hover:text-[#FFFFFF] text-xs font-bold flex items-center justify-center gap-1.5 transition"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add TOC Entry</span>
            </button>
            {styleConfig.toc.length === 0 ? (
              <p className="text-[11px] text-[#5A657D] text-center py-2">No chapters configured yet.</p>
            ) : (
              <div className="space-y-2 max-h-60 overflow-y-auto">
                {styleConfig.toc.map((entry) => (
                  <div key={entry.id} className="p-2.5 rounded-lg bg-[#EDF1F5] border border-[#DCE3EC] space-y-1.5">
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={entry.title}
                        onChange={(e) => updateTocEntry(entry.id, { title: e.target.value })}
                        className="flex-1 px-2 py-1 rounded-lg border border-[#DCE3EC] bg-[#FFFFFF] text-xs text-[#0A1128]"
                      />
                      <button
                        type="button"
                        onClick={() => removeTocEntry(entry.id)}
                        className="p-1 text-[#DC2626] hover:bg-[#FEF2F2] rounded-lg"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <label className="flex items-center gap-1.5 text-[#5A657D]">
                        <span>Page</span>
                        <input
                          type="number"
                          min={1}
                          max={Math.max(1, totalPages)}
                          value={entry.pageNumber}
                          onChange={(e) =>
                            updateTocEntry(entry.id, { pageNumber: Math.max(1, Number(e.target.value) || 1) })
                          }
                          className="w-14 px-2 py-1 rounded-lg border border-[#DCE3EC] bg-[#FFFFFF] text-[#0A1128] font-bold"
                        />
                      </label>
                      <label className="flex items-center gap-1.5 text-[#5A657D]">
                        <Layers className="w-3 h-3" />
                        <select
                          value={entry.level}
                          onChange={(e) => updateTocEntry(entry.id, { level: Number(e.target.value) })}
                          className="px-2 py-1 rounded-lg border border-[#DCE3EC] bg-[#FFFFFF] text-[#0A1128]"
                        >
                          <option value={0}>Chapter</option>
                          <option value={1}>Section</option>
                          <option value={2}>Sub</option>
                        </select>
                      </label>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="rounded-lg border border-[#DCE3EC] bg-[#FFFFFF]">
        {renderPanelHeader('audio', 'Background Audio', Music)}
        {openPanel === 'audio' && (
          <div className="px-3.5 pb-3.5 pt-2 space-y-3 border-t border-[#DCE3EC]/70">
            <label className="flex items-center justify-between text-xs font-semibold text-[#0A1128] cursor-pointer">
              <span>Enable ambient track</span>
              <input
                type="checkbox"
                checked={styleConfig.backgroundAudio.enabled}
                onChange={(e) =>
                  updateStyleConfig((prev) => ({
                    ...prev,
                    backgroundAudio: { ...prev.backgroundAudio, enabled: e.target.checked }
                  }))
                }
                className="w-4 h-4 accent-[#0145F2] rounded-lg"
              />
            </label>
            <label className="flex items-center justify-center gap-2 py-2 px-3 rounded-lg border border-dashed border-[#0145F2]/50 bg-[#E0E8FF]/40 text-xs font-bold text-[#0145F2] cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              <span>{uploadingKind === 'audio' ? 'Uploading...' : 'Upload MP3 / WAV'}</span>
              <input
                type="file"
                accept="audio/mpeg,audio/wav,audio/ogg,audio/mp4"
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleAssetUpload(f, 'audio');
                }}
              />
            </label>
            {styleConfig.backgroundAudio.audioUrl && (
              <audio controls src={styleConfig.backgroundAudio.audioUrl} className="w-full h-8" />
            )}
            <div>
              <div className="flex justify-between text-[11px] font-semibold text-[#5A657D]">
                <span>Volume</span>
                <span>{Math.round(styleConfig.backgroundAudio.volume * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={styleConfig.backgroundAudio.volume}
                onChange={(e) =>
                  updateStyleConfig((prev) => ({
                    ...prev,
                    backgroundAudio: { ...prev.backgroundAudio, volume: Number(e.target.value) }
                  }))
                }
                className="w-full accent-[#0145F2]"
              />
            </div>
            <label className="flex items-center justify-between text-xs font-semibold text-[#0A1128] cursor-pointer">
              <span>Loop audio</span>
              <input
                type="checkbox"
                checked={styleConfig.backgroundAudio.loop}
                onChange={(e) =>
                  updateStyleConfig((prev) => ({
                    ...prev,
                    backgroundAudio: { ...prev.backgroundAudio, loop: e.target.checked }
                  }))
                }
                className="w-4 h-4 accent-[#0145F2] rounded-lg"
              />
            </label>
            <label className="flex items-center justify-between text-xs font-semibold text-[#0A1128] cursor-pointer">
              <span>Autoplay on open</span>
              <input
                type="checkbox"
                checked={styleConfig.backgroundAudio.autoplay}
                onChange={(e) =>
                  updateStyleConfig((prev) => ({
                    ...prev,
                    backgroundAudio: { ...prev.backgroundAudio, autoplay: e.target.checked }
                  }))
                }
                className="w-4 h-4 accent-[#0145F2] rounded-lg"
              />
            </label>
          </div>
        )}
      </div>
    </div>
  );
};
