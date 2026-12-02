import React, { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  Link,
  Image as ImageIcon,
  Type,
  Video,
  Volume2,
  Globe,
  ExternalLink,
  Upload
} from 'lucide-react';
import { useEditorStore } from '../../stores/useEditorStore';
import { api } from '../../services/api';
import type { FlipbookInteraction, InteractionType } from '../../types';
import { getErrorMessage } from '../../utils/errors';
import { Toggle } from '../ui/Toggle';

interface InteractionPayloadEditorProps {
  onNotify?: (msg: string, kind?: 'success' | 'error') => void;
}

const TYPE_ICONS: Record<InteractionType, React.ReactNode> = {
  link: <Link size={14} />,
  image: <ImageIcon size={14} />,
  text: <Type size={14} />,
  video: <Video size={14} />,
  audio: <Volume2 size={14} />,
  web: <Globe size={14} />
};

function normalizeExternalUrl(raw: string, requireHttps = false): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^(https?:\/\/|\/uploads\/|\/api\/assets\/|mailto:|tel:)/i.test(trimmed)) {
    if (requireHttps && trimmed.startsWith('http://')) {
      return `https://${trimmed.slice(7)}`;
    }
    return trimmed;
  }
  if (/^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/.test(trimmed)) {
    return `https://${trimmed}`;
  }
  return trimmed;
}

export const InteractionPayloadEditor: React.FC<InteractionPayloadEditorProps> = ({ onNotify }) => {
  const { selectedInteractionId, interactions, pageManifest, updateInteractionLocal, ebookId } = useEditorStore(
    useShallow((s) => ({
      selectedInteractionId: s.selectedInteractionId,
      interactions: s.interactions,
      pageManifest: s.pageManifest,
      updateInteractionLocal: s.updateInteractionLocal,
      ebookId: s.ebookId
    }))
  );

  const [uploading, setUploading] = useState(false);

  const interaction: FlipbookInteraction | undefined = selectedInteractionId
    ? interactions.find((i) => i.id === selectedInteractionId)
    : undefined;

  if (!interaction) {
    return (
      <div className="flex flex-col items-center justify-center h-full py-10 text-center px-4">
        <ExternalLink size={28} className="text-[#DCE3EC] mb-2" />
        <p className="text-xs text-[#5A657D]">Select a hotspot to edit its properties</p>
      </div>
    );
  }

  const updatePayloadFields = (patch: Record<string, unknown>, persist = true) => {
    const nextPayload = { ...interaction.payload, ...patch };
    updateInteractionLocal(interaction.id, { payload: nextPayload }, persist);
  };

  const handleMediaUpload = async (file: File) => {
    if (!ebookId) return;
    setUploading(true);
    try {
      const uploaded = await api.uploadEditorAsset(ebookId, file, 'interaction');
      if (interaction.type === 'image') {
        updatePayloadFields({
          url: uploaded.url,
          imageUrl: uploaded.url,
          imagePath: uploaded.path
        });
      } else if (interaction.type === 'video') {
        updatePayloadFields({
          url: uploaded.url,
          videoUrl: uploaded.url,
          videoPath: uploaded.path
        });
      } else if (interaction.type === 'audio') {
        updatePayloadFields({
          url: uploaded.url,
          audioUrl: uploaded.url,
          audioPath: uploaded.path
        });
      }
      onNotify?.(`Uploaded ${interaction.type} media asset.`);
    } catch (err: unknown) {
      onNotify?.(getErrorMessage(err, `Failed to upload ${interaction.type} asset`), 'error');
    } finally {
      setUploading(false);
    }
  };

  const handlePositionChange = (field: 'xPct' | 'yPct' | 'wPct' | 'hPct', value: string) => {
    const num = parseFloat(value);
    if (Number.isNaN(num)) return;
    const min = field === 'wPct' || field === 'hPct' ? 2 : 0;
    const clamped = Math.max(min, Math.min(100, num));
    updateInteractionLocal(interaction.id, { [field]: clamped }, true);
  };

  const resolvedMediaUrl = String(
    interaction.payload?.url ??
      interaction.payload?.imageUrl ??
      interaction.payload?.videoUrl ??
      interaction.payload?.audioUrl ??
      ''
  );
  const resolvedLabel = String(interaction.payload?.label ?? interaction.payload?.title ?? '');
  const isPageLink =
    interaction.type === 'link' &&
    Boolean(interaction.payload?.pageNumber) &&
    !String(interaction.payload?.url ?? '').trim();

  return (
    <div className="flex flex-col h-full overflow-y-auto p-3.5 space-y-4">
      <div className="flex items-center gap-2 pb-2.5 border-b border-slate-200/80">
        <span className="w-7 h-7 rounded-lg bg-[#EEF3FF] text-[#0145F2] flex items-center justify-center">
          {TYPE_ICONS[interaction.type]}
        </span>
        <span className="text-xs font-extrabold text-[#0F172A] capitalize">{interaction.type} Hotspot</span>
      </div>

      <div className="space-y-3">
        <p className="text-[11px] font-bold text-[#64748B] uppercase tracking-wider">Content</p>

        {interaction.type === 'link' && (
          <>
            <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#EDF1F5] border border-slate-200/80">
              <button
                type="button"
                onClick={() => updatePayloadFields({ pageNumber: undefined })}
                className={`py-1 rounded-md text-[11px] font-bold transition-all ${
                  !isPageLink ? 'bg-white text-[#0145F2] shadow-xs' : 'text-[#64748B] hover:text-[#0F172A]'
                }`}
              >
                External URL
              </button>
              <button
                type="button"
                onClick={() =>
                  updatePayloadFields({
                    url: undefined,
                    pageNumber: Number(interaction.payload?.pageNumber) || 1
                  })
                }
                className={`py-1 rounded-md text-[11px] font-bold transition-all ${
                  isPageLink ? 'bg-white text-[#0145F2] shadow-xs' : 'text-[#64748B] hover:text-[#0F172A]'
                }`}
              >
                Go to Page
              </button>
            </div>

            {isPageLink ? (
              <div>
                <label className="block text-[11px] font-semibold text-[#475569] mb-1" htmlFor="link-page">
                  Target Page
                </label>
                <input
                  id="link-page"
                  type="number"
                  min={1}
                  max={Math.max(1, pageManifest.length)}
                  value={Number(interaction.payload?.pageNumber) || 1}
                  onChange={(e) =>
                    updatePayloadFields({
                      pageNumber: Math.max(1, Math.min(Math.max(1, pageManifest.length), Number(e.target.value) || 1))
                    })
                  }
                  className="w-full text-xs rounded-lg border border-slate-200/90 bg-white px-2.5 py-2 text-[#0F172A] tabular-nums focus:outline-none focus:border-[#0145F2]"
                />
              </div>
            ) : (
              <div>
                <label className="block text-[11px] font-semibold text-[#475569] mb-1" htmlFor="link-url">
                  URL
                </label>
                <input
                  id="link-url"
                  type="url"
                  placeholder="https://example.com"
                  value={String(interaction.payload?.url ?? '')}
                  onChange={(e) => updatePayloadFields({ url: e.target.value }, false)}
                  onBlur={(e) => updatePayloadFields({ url: normalizeExternalUrl(e.target.value) || undefined }, true)}
                  className="w-full text-xs rounded-lg border border-slate-200/90 bg-white px-2.5 py-2 text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#0145F2]"
                />
              </div>
            )}

            <div>
              <label className="block text-[11px] font-semibold text-[#475569] mb-1" htmlFor="link-label">
                Button Label
              </label>
              <input
                id="link-label"
                type="text"
                placeholder="Click here"
                value={resolvedLabel}
                onChange={(e) => updatePayloadFields({ label: e.target.value })}
                className="w-full text-xs rounded-lg border border-slate-200/90 bg-white px-2.5 py-2 text-[#0F172A] focus:outline-none focus:border-[#0145F2]"
              />
            </div>

            {!isPageLink && (
              <div className="flex items-center justify-between text-xs font-semibold text-[#0F172A]">
                <span>Open in new tab</span>
                <Toggle
                  size="sm"
                  ariaLabel="Open in new tab"
                  checked={interaction.payload?.openInNewTab !== false}
                  onChange={(checked) => updatePayloadFields({ openInNewTab: checked })}
                />
              </div>
            )}
          </>
        )}

        {interaction.type === 'image' && (
          <>
            <label className="flex items-center justify-center gap-2 py-2 px-3 rounded-lg border border-dashed border-[#0145F2]/45 bg-[#EEF3FF]/60 hover:bg-[#EEF3FF] text-xs font-bold text-[#0145F2] cursor-pointer transition-all">
              <Upload className="w-3.5 h-3.5" />
              <span>{uploading ? 'Uploading...' : 'Upload Image'}</span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) void handleMediaUpload(f);
                }}
              />
            </label>
            {resolvedMediaUrl && (
              <img
                src={resolvedMediaUrl}
                alt={String(interaction.payload?.alt ?? 'Preview')}
                className="w-full h-24 object-contain rounded-lg border border-slate-200/80 bg-[#EDF1F5]"
              />
            )}
            <div>
              <label className="block text-[11px] font-semibold text-[#475569] mb-1" htmlFor="img-url">
                Image URL
              </label>
              <input
                id="img-url"
                type="url"
                placeholder="https://…/image.png"
                value={resolvedMediaUrl}
                onChange={(e) => updatePayloadFields({ url: e.target.value, imageUrl: e.target.value }, false)}
                onBlur={(e) => {
                  const next = normalizeExternalUrl(e.target.value);
                  updatePayloadFields({ url: next || undefined, imageUrl: next || undefined }, true);
                }}
                className="w-full text-xs rounded-lg border border-slate-200/90 bg-white px-2.5 py-2 text-[#0F172A] focus:outline-none focus:border-[#0145F2]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#475569] mb-1" htmlFor="img-alt">
                Alt Text
              </label>
              <input
                id="img-alt"
                type="text"
                placeholder="Describe the image"
                value={String(interaction.payload?.alt ?? '')}
                onChange={(e) => updatePayloadFields({ alt: e.target.value })}
                className="w-full text-xs rounded-lg border border-slate-200/90 bg-white px-2.5 py-2 text-[#0F172A] focus:outline-none focus:border-[#0145F2]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#475569] mb-1" htmlFor="img-caption">
                Caption
              </label>
              <input
                id="img-caption"
                type="text"
                placeholder="Optional caption"
                value={String(interaction.payload?.caption ?? '')}
                onChange={(e) => updatePayloadFields({ caption: e.target.value })}
                className="w-full text-xs rounded-lg border border-slate-200/90 bg-white px-2.5 py-2 text-[#0F172A] focus:outline-none focus:border-[#0145F2]"
              />
            </div>
          </>
        )}

        {interaction.type === 'text' && (
          <>
            <div>
              <label className="block text-[11px] font-semibold text-[#475569] mb-1" htmlFor="txt-label">
                Heading / Tooltip
              </label>
              <input
                id="txt-label"
                type="text"
                placeholder="Optional heading"
                value={resolvedLabel}
                onChange={(e) => updatePayloadFields({ label: e.target.value })}
                className="w-full text-xs rounded-lg border border-slate-200/90 bg-white px-2.5 py-2 text-[#0F172A] focus:outline-none focus:border-[#0145F2]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#475569] mb-1" htmlFor="txt-body">
                Content
              </label>
              <textarea
                id="txt-body"
                rows={4}
                placeholder="Enter your text…"
                value={String(interaction.payload?.text ?? '')}
                onChange={(e) => updatePayloadFields({ text: e.target.value })}
                className="w-full text-xs rounded-lg border border-slate-200/90 bg-white px-2.5 py-2 text-[#0F172A] focus:outline-none focus:border-[#0145F2] resize-none"
              />
            </div>
          </>
        )}

        {interaction.type === 'video' && (
          <>
            <label className="flex items-center justify-center gap-2 py-2 px-3 rounded-lg border border-dashed border-[#0145F2]/45 bg-[#EEF3FF]/60 hover:bg-[#EEF3FF] text-xs font-bold text-[#0145F2] cursor-pointer transition-all">
              <Upload className="w-3.5 h-3.5" />
              <span>{uploading ? 'Uploading...' : 'Upload MP4 / WebM'}</span>
              <input
                type="file"
                accept="video/mp4,video/webm"
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) void handleMediaUpload(f);
                }}
              />
            </label>
            <div>
              <label className="block text-[11px] font-semibold text-[#475569] mb-1" htmlFor="vid-url">
                Video URL (MP4, YouTube, or Vimeo)
              </label>
              <input
                id="vid-url"
                type="url"
                placeholder="https://youtube.com/watch?v=... or .mp4"
                value={resolvedMediaUrl}
                onChange={(e) => updatePayloadFields({ url: e.target.value, videoUrl: e.target.value }, false)}
                onBlur={(e) => {
                  const next = normalizeExternalUrl(e.target.value);
                  updatePayloadFields({ url: next || undefined, videoUrl: next || undefined }, true);
                }}
                className="w-full text-xs rounded-lg border border-slate-200/90 bg-white px-2.5 py-2 text-[#0F172A] focus:outline-none focus:border-[#0145F2]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#475569] mb-1" htmlFor="vid-label">
                Label
              </label>
              <input
                id="vid-label"
                type="text"
                placeholder="Watch video"
                value={resolvedLabel}
                onChange={(e) => updatePayloadFields({ label: e.target.value, title: e.target.value })}
                className="w-full text-xs rounded-lg border border-slate-200/90 bg-white px-2.5 py-2 text-[#0F172A] focus:outline-none focus:border-[#0145F2]"
              />
            </div>
          </>
        )}

        {interaction.type === 'audio' && (
          <>
            <label className="flex items-center justify-center gap-2 py-2 px-3 rounded-lg border border-dashed border-[#0145F2]/45 bg-[#EEF3FF]/60 hover:bg-[#EEF3FF] text-xs font-bold text-[#0145F2] cursor-pointer transition-all">
              <Upload className="w-3.5 h-3.5" />
              <span>{uploading ? 'Uploading...' : 'Upload MP3 / WAV'}</span>
              <input
                type="file"
                accept="audio/mpeg,audio/wav,audio/ogg,audio/mp4"
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) void handleMediaUpload(f);
                }}
              />
            </label>
            {resolvedMediaUrl && <audio controls src={resolvedMediaUrl} className="w-full h-8" />}
            <div>
              <label className="block text-[11px] font-semibold text-[#475569] mb-1" htmlFor="aud-url">
                Audio URL
              </label>
              <input
                id="aud-url"
                type="url"
                placeholder="https://…/audio.mp3"
                value={resolvedMediaUrl}
                onChange={(e) => updatePayloadFields({ url: e.target.value, audioUrl: e.target.value }, false)}
                onBlur={(e) => {
                  const next = normalizeExternalUrl(e.target.value);
                  updatePayloadFields({ url: next || undefined, audioUrl: next || undefined }, true);
                }}
                className="w-full text-xs rounded-lg border border-slate-200/90 bg-white px-2.5 py-2 text-[#0F172A] focus:outline-none focus:border-[#0145F2]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#475569] mb-1" htmlFor="aud-label">
                Label
              </label>
              <input
                id="aud-label"
                type="text"
                placeholder="Listen"
                value={resolvedLabel}
                onChange={(e) => updatePayloadFields({ label: e.target.value, title: e.target.value })}
                className="w-full text-xs rounded-lg border border-slate-200/90 bg-white px-2.5 py-2 text-[#0F172A] focus:outline-none focus:border-[#0145F2]"
              />
            </div>
            <div className="flex items-center justify-between text-xs font-semibold text-[#0F172A]">
              <span>Loop audio</span>
              <Toggle
                size="sm"
                ariaLabel="Loop hotspot audio"
                checked={Boolean(interaction.payload?.loop)}
                onChange={(checked) => updatePayloadFields({ loop: checked })}
              />
            </div>
          </>
        )}

        {interaction.type === 'web' && (
          <>
            <div>
              <label className="block text-[11px] font-semibold text-[#475569] mb-1" htmlFor="web-url">
                Embed URL (HTTPS)
              </label>
              <input
                id="web-url"
                type="url"
                placeholder="https://example.com/embed"
                value={String(interaction.payload?.url ?? '')}
                onChange={(e) => updatePayloadFields({ url: e.target.value }, false)}
                onBlur={(e) =>
                  updatePayloadFields({ url: normalizeExternalUrl(e.target.value, true) || undefined }, true)
                }
                className="w-full text-xs rounded-lg border border-slate-200/90 bg-white px-2.5 py-2 text-[#0F172A] focus:outline-none focus:border-[#0145F2]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#475569] mb-1" htmlFor="web-label">
                Label
              </label>
              <input
                id="web-label"
                type="text"
                placeholder="Open site"
                value={resolvedLabel}
                onChange={(e) => updatePayloadFields({ label: e.target.value, title: e.target.value })}
                className="w-full text-xs rounded-lg border border-slate-200/90 bg-white px-2.5 py-2 text-[#0F172A] focus:outline-none focus:border-[#0145F2]"
              />
            </div>
          </>
        )}
      </div>

      <div className="space-y-3">
        <p className="text-[11px] font-bold text-[#64748B] uppercase tracking-wider">Position &amp; Size</p>
        <div className="grid grid-cols-2 gap-2">
          {(['xPct', 'yPct', 'wPct', 'hPct'] as const).map((field) => (
            <div key={field}>
              <label className="block text-[11px] font-semibold text-[#475569] mb-1" htmlFor={`pos-${field}`}>
                {field === 'xPct' ? 'X (%)' : field === 'yPct' ? 'Y (%)' : field === 'wPct' ? 'Width (%)' : 'Height (%)'}
              </label>
              <input
                id={`pos-${field}`}
                type="number"
                min={field === 'wPct' || field === 'hPct' ? 2 : 0}
                max={100}
                step={0.5}
                className="w-full text-xs font-mono rounded-lg border border-slate-200/90 bg-white px-2.5 py-2 text-[#0F172A] tabular-nums focus:outline-none focus:border-[#0145F2] focus:ring-2 focus:ring-[#0145F2]/15 transition-all"
                value={Number(interaction[field]).toFixed(1)}
                onChange={(e) => handlePositionChange(field, e.target.value)}
              />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
