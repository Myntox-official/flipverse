import React, { useEffect, useState } from 'react';
import { Check, Globe, Link2, Lock, X } from 'lucide-react';
import type { Flipbook, PublishStatus } from '../../types';
import { api } from '../../services/api';

export interface PublishSettingsModalProps {
  flipbook: Flipbook | null;
  onClose: () => void;
  onSaved: (updated: Flipbook) => void;
}

export const PublishSettingsModal: React.FC<PublishSettingsModalProps> = ({
  flipbook,
  onClose,
  onSaved
}) => {
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [description, setDescription] = useState('');
  const [slug, setSlug] = useState('');
  const [publishStatus, setPublishStatus] = useState<PublishStatus>('published');
  const [allowDownload, setAllowDownload] = useState(true);
  const [allowPrint, setAllowPrint] = useState(true);
  const [allowAiAssistant, setAllowAiAssistant] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!flipbook) return;
    setTitle(flipbook.title || '');
    setSubtitle(flipbook.subtitle || flipbook.styleConfig?.titleCard?.subtitle || '');
    setDescription(flipbook.description || '');
    setSlug(flipbook.slug || '');
    setPublishStatus(
      flipbook.publishStatus ||
        (flipbook.visibility === 'private' || flipbook.status === 'draft'
          ? 'draft'
          : flipbook.visibility === 'unlisted'
            ? 'unlisted'
            : 'published')
    );
    setAllowDownload(flipbook.allowDownload ?? true);
    setAllowPrint(flipbook.allowPrint ?? true);
    setAllowAiAssistant(flipbook.allowAiAssistant ?? true);
    setError(null);
  }, [flipbook]);

  if (!flipbook) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError('Title is required.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const updated = await api.patchPublishSettings(flipbook.id, {
        title: title.trim(),
        subtitle: subtitle.trim(),
        description: description.trim(),
        slug: slug.trim() || undefined,
        publishStatus,
        allowDownload,
        allowPrint,
        allowAiAssistant
      });
      onSaved(updated);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to save publish settings.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="publish-settings-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0A1128]/30 backdrop-blur-xs p-4"
    >
      <div className="fixed inset-0" onClick={onClose} />
      <div className="relative z-10 w-full max-w-lg bg-[#FFFFFF] border border-[#DCE3EC] rounded-lg shadow-card overflow-hidden">
        <div className="px-6 py-4 border-b border-[#DCE3EC] flex items-center justify-between">
          <div>
            <h3 id="publish-settings-title" className="text-base font-extrabold text-[#0A1128]">
              Publish Settings
            </h3>
            <p className="text-xs text-[#5A657D]">Configure metadata, URL slug, and availability status.</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close publish settings"
            className="p-1.5 rounded-lg text-[#5A657D] hover:text-[#0A1128] hover:bg-[#EDF1F5] transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 max-h-[82vh] overflow-y-auto">
          {error && (
            <div className="p-3 rounded-lg bg-[#FEF2F2] border border-[#DC2626]/25 text-xs font-semibold text-[#DC2626]">
              {error}
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="pub-title" className="block text-xs font-bold text-[#0A1128]">
              Publication Title
            </label>
            <input
              id="pub-title"
              type="text"
              required
              maxLength={200}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg border border-[#DCE3EC] bg-[#FFFFFF] text-sm text-[#0A1128] focus:outline-none focus:border-[#0145F2] focus:ring-2 focus:ring-[#0145F2]/20"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="pub-subtitle" className="block text-xs font-bold text-[#0A1128]">
              Subtitle
            </label>
            <input
              id="pub-subtitle"
              type="text"
              maxLength={300}
              value={subtitle}
              onChange={(e) => setSubtitle(e.target.value)}
              placeholder="Shown beneath title in the live reader"
              className="w-full px-3.5 py-2.5 rounded-lg border border-[#DCE3EC] bg-[#FFFFFF] text-xs text-[#0A1128] focus:outline-none focus:border-[#0145F2]"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="pub-description" className="block text-xs font-bold text-[#0A1128]">
              Description
            </label>
            <textarea
              id="pub-description"
              rows={3}
              maxLength={2000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg border border-[#DCE3EC] bg-[#FFFFFF] text-xs text-[#0A1128] focus:outline-none focus:border-[#0145F2]"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="pub-slug" className="block text-xs font-bold text-[#0A1128]">
              URL Slug
            </label>
            <div className="flex items-center">
              <span className="px-3 py-2.5 rounded-l-lg bg-[#EDF1F5] border border-r-0 border-[#DCE3EC] text-xs text-[#5A657D]">
                /view/
              </span>
              <input
                id="pub-slug"
                type="text"
                value={slug}
                onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'))}
                className="flex-1 px-3 py-2.5 rounded-r-lg border border-[#DCE3EC] bg-[#FFFFFF] text-xs font-mono text-[#0A1128] focus:outline-none focus:border-[#0145F2]"
              />
            </div>
          </div>

          <div className="space-y-2">
            <span className="block text-xs font-bold text-[#0A1128]">Publish Status</span>
            <div className="grid grid-cols-3 gap-2">
              {([
                { value: 'published', label: 'Published', icon: Globe },
                { value: 'unlisted', label: 'Unlisted', icon: Link2 },
                { value: 'draft', label: 'Draft', icon: Lock }
              ] as const).map(({ value, label, icon: Icon }) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setPublishStatus(value)}
                  className={`p-2.5 rounded-lg border text-xs font-bold flex items-center justify-center gap-1.5 transition ${
                    publishStatus === value
                      ? 'bg-[#E0E8FF] border-[#0145F2] text-[#0145F2]'
                      : 'bg-[#FFFFFF] border-[#DCE3EC] text-[#5A657D] hover:bg-[#EDF1F5]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="p-3.5 rounded-lg bg-[#EDF1F5] border border-[#DCE3EC] space-y-2">
            <label className="flex items-center justify-between text-xs font-semibold text-[#0A1128] cursor-pointer">
              <span>Allow PDF Download</span>
              <input
                type="checkbox"
                checked={allowDownload}
                onChange={(e) => setAllowDownload(e.target.checked)}
                className="w-4 h-4 accent-[#0145F2] rounded-lg"
              />
            </label>
            <label className="flex items-center justify-between text-xs font-semibold text-[#0A1128] cursor-pointer">
              <span>Allow Printing</span>
              <input
                type="checkbox"
                checked={allowPrint}
                onChange={(e) => setAllowPrint(e.target.checked)}
                className="w-4 h-4 accent-[#0145F2] rounded-lg"
              />
            </label>
            <label className="flex items-center justify-between text-xs font-semibold text-[#0A1128] cursor-pointer">
              <span>Enable AI Assistant</span>
              <input
                type="checkbox"
                checked={allowAiAssistant}
                onChange={(e) => setAllowAiAssistant(e.target.checked)}
                className="w-4 h-4 accent-[#0145F2] rounded-lg"
              />
            </label>
          </div>

          <div className="pt-2 flex items-center justify-end gap-2.5 border-t border-[#DCE3EC]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg bg-[#FFFFFF] border border-[#DCE3EC] text-xs font-bold text-[#0A1128] hover:bg-[#EDF1F5] transition"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0145F2] hover:bg-[#0035C0] text-[#FFFFFF] text-xs font-bold shadow-card transition disabled:opacity-50"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{saving ? 'Saving...' : 'Save Settings'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
