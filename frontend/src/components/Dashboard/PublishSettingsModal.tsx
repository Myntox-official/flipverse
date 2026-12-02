import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Copy, ExternalLink, Globe, Link2, Lock, Share2, Shield, X } from 'lucide-react';
import type { Flipbook, PublishStatus, VisibilityMode } from '../../types';
import { api } from '../../services/api';
import { Toggle } from '../ui/Toggle';

export interface PublishSettingsModalProps {
  flipbook: Flipbook | null;
  onClose: () => void;
  onSaved: (updated: Flipbook) => void;
  onOpenShare?: (flipbook: Flipbook) => void;
}

type AvailabilityChoice = 'published' | 'unlisted' | 'restricted' | 'draft';

function sanitizeSlugForSave(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function resolveAvailability(fb: Flipbook): AvailabilityChoice {
  if (fb.visibility === 'restricted') return 'restricted';
  if (fb.visibility === 'private' || fb.publishStatus === 'draft' || fb.status === 'draft') return 'draft';
  if (fb.visibility === 'unlisted' || fb.publishStatus === 'unlisted') return 'unlisted';
  return 'published';
}

const AVAILABILITY_TO_API: Record<
  AvailabilityChoice,
  { publishStatus: PublishStatus; visibility: VisibilityMode }
> = {
  published: { publishStatus: 'published', visibility: 'public' },
  unlisted: { publishStatus: 'unlisted', visibility: 'unlisted' },
  restricted: { publishStatus: 'published', visibility: 'restricted' },
  draft: { publishStatus: 'draft', visibility: 'private' }
};

export const PublishSettingsModal: React.FC<PublishSettingsModalProps> = ({
  flipbook,
  onClose,
  onSaved,
  onOpenShare
}) => {
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [description, setDescription] = useState('');
  const [slug, setSlug] = useState('');
  const [availability, setAvailability] = useState<AvailabilityChoice>('published');
  const [allowDownload, setAllowDownload] = useState(true);
  const [allowPrint, setAllowPrint] = useState(true);
  const [allowAiAssistant, setAllowAiAssistant] = useState(true);
  const [saving, setSaving] = useState(false);
  const [copiedSlugUrl, setCopiedSlugUrl] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!flipbook) return;
    setTitle(flipbook.title || '');
    setSubtitle(flipbook.subtitle || flipbook.styleConfig?.titleCard?.subtitle || '');
    setDescription(flipbook.description || '');
    setSlug(flipbook.slug || '');
    setAvailability(resolveAvailability(flipbook));
    setAllowDownload(flipbook.allowDownload ?? flipbook.settings?.navigation?.allowDownload ?? true);
    setAllowPrint(flipbook.allowPrint ?? flipbook.settings?.navigation?.allowPrint ?? true);
    setAllowAiAssistant(flipbook.allowAiAssistant ?? true);
    setCopiedSlugUrl(false);
    setError(null);
  }, [flipbook]);

  useEffect(() => {
    if (!flipbook) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [flipbook, onClose]);

  const cleanSlug = sanitizeSlugForSave(slug);
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const readerPreviewPath =
    availability === 'published'
      ? `/view/${encodeURIComponent(cleanSlug || flipbook?.id || '')}`
      : flipbook?.defaultShareToken
        ? `/s/${encodeURIComponent(flipbook.defaultShareToken)}`
        : `/view/${encodeURIComponent(flipbook?.id || '')}`;

  const handleCopyReaderUrl = async () => {
    if (!flipbook) return;
    await navigator.clipboard.writeText(`${origin}${readerPreviewPath}`).catch(() => {});
    setCopiedSlugUrl(true);
    setTimeout(() => setCopiedSlugUrl(false), 2000);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!flipbook) return;
    if (!title.trim()) {
      setError('Title is required.');
      return;
    }
    if (slug.trim() && cleanSlug.length < 2) {
      setError('URL slug must contain at least 2 lowercase letters or numbers.');
      return;
    }

    setSaving(true);
    setError(null);
    const target = AVAILABILITY_TO_API[availability];
    try {
      const updated = await api.patchPublishSettings(flipbook.id, {
        title: title.trim(),
        subtitle: subtitle.trim(),
        description: description.trim(),
        slug: cleanSlug.length >= 2 ? cleanSlug : undefined,
        publishStatus: target.publishStatus,
        visibility: target.visibility,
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
    <AnimatePresence>
      {flipbook && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="publish-settings-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={onClose}
            className="fixed inset-0 bg-[#0A1128]/30 backdrop-blur-xs"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="relative z-10 w-full max-w-lg bg-[#FFFFFF] border border-[#DCE3EC] rounded-lg shadow-[0_24px_60px_rgba(15,23,42,0.18)] overflow-hidden"
          >
            <div className="px-6 py-4 border-b border-[#DCE3EC] flex items-center justify-between">
              <div>
                <h3 id="publish-settings-title" className="text-base font-extrabold text-[#0A1128]">
                  Publish Settings
                </h3>
                <p className="text-xs text-[#5A657D]">Configure metadata, URL slug, availability, and reader permissions.</p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close publish settings"
                className="p-1.5 rounded-lg text-[#5A657D] hover:text-[#0A1128] hover:bg-[#EDF1F5] transition active:scale-95"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSubmit(e)} className="p-6 space-y-4 max-h-[82vh] overflow-y-auto">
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
                  className="w-full px-3.5 py-2.5 rounded-lg border border-[#DCE3EC] bg-[#FFFFFF] text-sm text-[#0A1128] focus:outline-none focus:border-[#0145F2] focus:ring-2 focus:ring-[#0145F2]/20 transition"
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
                  className="w-full px-3.5 py-2.5 rounded-lg border border-[#DCE3EC] bg-[#FFFFFF] text-xs text-[#0A1128] focus:outline-none focus:border-[#0145F2] transition"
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
                  placeholder="Short summary for showcase cards & shared links"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-[#DCE3EC] bg-[#FFFFFF] text-xs text-[#0A1128] focus:outline-none focus:border-[#0145F2] transition resize-none"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label htmlFor="pub-slug" className="block text-xs font-bold text-[#0A1128]">
                    URL Slug
                  </label>
                  <div className="inline-flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleCopyReaderUrl()}
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0145F2] hover:underline"
                    >
                      {copiedSlugUrl ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedSlugUrl ? 'Copied URL' : 'Copy URL'}</span>
                    </button>
                    <a
                      href={readerPreviewPath}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-[#475569] hover:text-[#0145F2]"
                    >
                      <span>Open</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                </div>
                <div className="flex items-center">
                  <span className="px-3 py-2.5 rounded-l-lg bg-[#EDF1F5] border border-r-0 border-[#DCE3EC] text-xs text-[#5A657D]">
                    /view/
                  </span>
                  <input
                    id="pub-slug"
                    type="text"
                    value={slug}
                    onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'))}
                    onBlur={() => setSlug(cleanSlug)}
                    placeholder="my-flipbook-slug"
                    className="flex-1 min-w-0 px-3 py-2.5 rounded-r-lg border border-[#DCE3EC] bg-[#FFFFFF] text-xs font-mono text-[#0A1128] focus:outline-none focus:border-[#0145F2]"
                  />
                </div>
                {availability !== 'published' && (
                  <p className="text-[11px] text-[#64748B]">
                    {availability === 'draft'
                      ? 'Drafts are private to you until published.'
                      : availability === 'restricted'
                        ? 'Restricted books require sign-in + org membership or explicit grant.'
                        : 'Unlisted books are hidden from the public feed; share via a /s/ token link.'}
                  </p>
                )}
              </div>

              <div className="space-y-2">
                <span className="block text-xs font-bold text-[#0A1128]">Availability &amp; Visibility</span>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {([
                    { value: 'published', label: 'Published', icon: Globe },
                    { value: 'unlisted', label: 'Unlisted', icon: Link2 },
                    { value: 'restricted', label: 'Restricted', icon: Shield },
                    { value: 'draft', label: 'Draft', icon: Lock }
                  ] as const).map(({ value, label, icon: Icon }) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setAvailability(value)}
                      aria-pressed={availability === value}
                      className={`p-2.5 rounded-lg border text-xs font-bold flex items-center justify-center gap-1.5 transition active:scale-[0.98] ${
                        availability === value
                          ? 'bg-[#E0E8FF] border-[#0145F2] text-[#0145F2]'
                          : 'bg-[#FFFFFF] border-[#DCE3EC] text-[#5A657D] hover:bg-[#EDF1F5]'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span>{label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="p-3.5 rounded-lg bg-[#EDF1F5] border border-[#DCE3EC] space-y-2.5">
                <div className="flex items-center justify-between text-xs font-semibold text-[#0A1128]">
                  <span>Allow PDF Download</span>
                  <Toggle
                    size="sm"
                    ariaLabel="Allow PDF Download"
                    checked={allowDownload}
                    onChange={setAllowDownload}
                  />
                </div>
                <div className="flex items-center justify-between text-xs font-semibold text-[#0A1128]">
                  <span>Allow Printing</span>
                  <Toggle
                    size="sm"
                    ariaLabel="Allow Printing"
                    checked={allowPrint}
                    onChange={setAllowPrint}
                  />
                </div>
                <div className="flex items-center justify-between text-xs font-semibold text-[#0A1128]">
                  <span>Enable AI Assistant</span>
                  <Toggle
                    size="sm"
                    ariaLabel="Enable AI Assistant"
                    checked={allowAiAssistant}
                    onChange={setAllowAiAssistant}
                  />
                </div>
              </div>

              <div className="pt-2 flex flex-wrap items-center justify-between gap-2.5 border-t border-[#DCE3EC]">
                <div>
                  {onOpenShare && (
                    <button
                      type="button"
                      onClick={() => {
                        const targetBook = flipbook;
                        onClose();
                        onOpenShare(targetBook);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#EEF3FF] hover:bg-[#0145F2] border border-[#D6E2FF] text-[#0145F2] hover:text-white text-xs font-bold transition active:scale-[0.98]"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                      <span>Share &amp; QR</span>
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 rounded-lg bg-[#FFFFFF] border border-[#DCE3EC] text-xs font-bold text-[#0A1128] hover:bg-[#EDF1F5] transition active:scale-[0.98]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0145F2] hover:bg-[#0035C0] text-[#FFFFFF] text-xs font-bold shadow-card transition disabled:opacity-50 active:scale-[0.98]"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>{saving ? 'Saving...' : 'Save Settings'}</span>
                  </button>
                </div>
              </div>
            </form>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
