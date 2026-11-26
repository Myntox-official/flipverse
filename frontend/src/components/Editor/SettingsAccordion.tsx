import React, { useState } from 'react';
import {
  ChevronDown,
  Copy,
  FileUp,
  Layers,
  Lock,
  MessageSquare,
  Plus,
  Trash2,
  UserCheck
} from 'lucide-react';
import type { Flipbook, LeadFormConfig, LeadFormField, ReaderInputConfig } from '../../types';
import { api } from '../../services/api';
import { convertPdfToFlipbookPages } from '../../services/pdfService';
import { useEditorStore } from '../../stores/useEditorStore';
import { hasValidPdfMagicBytes } from '../../lib/security';
import { validatePdfFile } from '../../utils/fileValidation';
import { OrganizePagesModal } from './OrganizePagesModal';
import { LeadsAndInputsDrawer } from './LeadsAndInputsDrawer';

type SettingsPanelKey = 'replace' | 'organize' | 'copy' | 'password' | 'leadform' | 'readerinput';

export interface SettingsAccordionProps {
  ebookId: string;
  onDuplicated?: (copy: Flipbook) => void;
  onNotify: (msg: string, kind?: 'success' | 'error') => void;
}

export const SettingsAccordion: React.FC<SettingsAccordionProps> = ({
  ebookId,
  onDuplicated,
  onNotify
}) => {
  const pageManifest = useEditorStore((s) => s.pageManifest);
  const leadFormConfig = useEditorStore((s) => s.leadFormConfig);
  const readerInputConfig = useEditorStore((s) => s.readerInputConfig);
  const passwordProtected = useEditorStore((s) => s.passwordProtected);
  const setPageManifest = useEditorStore((s) => s.setPageManifest);
  const setLeadFormConfig = useEditorStore((s) => s.setLeadFormConfig);
  const setReaderInputConfig = useEditorStore((s) => s.setReaderInputConfig);
  const setPasswordProtected = useEditorStore((s) => s.setPasswordProtected);
  const replaceFlipbookSnapshot = useEditorStore((s) => s.replaceFlipbookSnapshot);

  const [openPanel, setOpenPanel] = useState<SettingsPanelKey | null>('replace');
  const [replacingPdf, setReplacingPdf] = useState(false);
  const [duplicating, setDuplicating] = useState(false);
  const [organizeOpen, setOrganizeOpen] = useState(false);
  const [drawerMode, setDrawerMode] = useState<'leads' | 'inputs' | null>(null);
  const [passwordDraft, setPasswordDraft] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [savingLeadForm, setSavingLeadForm] = useState(false);

  const toggle = (key: SettingsPanelKey) => setOpenPanel((prev) => (prev === key ? null : key));

  const handleReplacePdfFile = async (file: File) => {
    const valid = validatePdfFile(file, 100);
    if (!valid.valid) {
      onNotify(valid.error || 'Invalid PDF file', 'error');
      return;
    }
    if (!(await hasValidPdfMagicBytes(file))) {
      onNotify('Invalid PDF header (%PDF- missing).', 'error');
      return;
    }
    setReplacingPdf(true);
    try {
      const renderedPages = await convertPdfToFlipbookPages(file);
      const updated = await api.replacePdf(
        ebookId,
        file,
        renderedPages,
        renderedPages[0]?.imageUrl
      );
      replaceFlipbookSnapshot(updated);
      onNotify('PDF replaced cleanly with all styles, interactions, and share links preserved.');
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Unable to replace PDF.', 'error');
    } finally {
      setReplacingPdf(false);
    }
  };

  const handleDuplicate = async () => {
    setDuplicating(true);
    try {
      const copy = await api.duplicateFlipbook(ebookId);
      onNotify(`Created duplicate "${copy.title}".`);
      onDuplicated?.(copy);
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Unable to duplicate flipbook.', 'error');
    } finally {
      setDuplicating(false);
    }
  };

  const handleSavePassword = async (enabled: boolean) => {
    if (enabled && passwordDraft.trim().length < 4) {
      onNotify('Password must be at least 4 characters.', 'error');
      return;
    }
    setSavingPassword(true);
    try {
      const res = await api.patchPasswordConfig(ebookId, enabled, enabled ? passwordDraft.trim() : undefined);
      setPasswordProtected(res.passwordProtected);
      replaceFlipbookSnapshot(res.flipbook);
      setPasswordDraft('');
      onNotify(res.passwordProtected ? 'Password protection enabled.' : 'Password protection removed.');
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Failed to update password protection.', 'error');
    } finally {
      setSavingPassword(false);
    }
  };

  const persistLeadForm = async (next: LeadFormConfig) => {
    setLeadFormConfig(next);
    setSavingLeadForm(true);
    try {
      const res = await api.patchLeadFormConfig(ebookId, next);
      setLeadFormConfig(res.leadFormConfig);
      onNotify('Lead capture settings saved.');
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Unable to save lead form.', 'error');
    } finally {
      setSavingLeadForm(false);
    }
  };

  const persistReaderInput = async (next: ReaderInputConfig) => {
    setReaderInputConfig(next);
    try {
      const res = await api.patchReaderInputConfig(ebookId, next);
      setReaderInputConfig(res.readerInputConfig);
      onNotify('Reader input settings updated.');
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Unable to update reader input settings.', 'error');
    }
  };

  const addLeadField = () => {
    const newField: LeadFormField = {
      id: `field_${Date.now()}`,
      label: 'Company',
      type: 'text',
      required: false
    };
    setLeadFormConfig({
      ...leadFormConfig,
      fields: [...leadFormConfig.fields, newField]
    });
  };

  const renderPanelHeader = (key: SettingsPanelKey, label: string, Icon: React.ComponentType<{ className?: string }>) => {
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
        {renderPanelHeader('replace', 'Replace PDF', FileUp)}
        {openPanel === 'replace' && (
          <div className="px-3.5 pb-3.5 pt-2 space-y-2.5 border-t border-[#DCE3EC]/70">
            <p className="text-[11px] text-[#5A657D] leading-relaxed">
              Swaps underlying PDF pages in place while preserving your style settings, hotspots, and active share links (does not consume a new generation quota).
            </p>
            <label className="flex items-center justify-center gap-2 py-3 px-3 rounded-lg border border-dashed border-[#0145F2]/50 bg-[#E0E8FF]/40 text-xs font-bold text-[#0145F2] cursor-pointer hover:bg-[#E0E8FF]/70 transition">
              <FileUp className="w-4 h-4" />
              <span>{replacingPdf ? 'Replacing PDF...' : 'Select Replacement PDF'}</span>
              <input
                type="file"
                accept="application/pdf"
                disabled={replacingPdf}
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleReplacePdfFile(f);
                }}
              />
            </label>
          </div>
        )}
      </div>

      <div className="rounded-lg border border-[#DCE3EC] bg-[#FFFFFF]">
        {renderPanelHeader('organize', 'Organize Pages', Layers)}
        {openPanel === 'organize' && (
          <div className="px-3.5 pb-3.5 pt-2 space-y-2.5 border-t border-[#DCE3EC]/70">
            <p className="text-[11px] text-[#5A657D]">
              {pageManifest.filter((p) => !p.isHidden).length} visible pages configured.
            </p>
            <button
              type="button"
              onClick={() => setOrganizeOpen(true)}
              className="w-full py-2 px-3 rounded-lg bg-[#E0E8FF] hover:bg-[#0145F2] text-[#0145F2] hover:text-[#FFFFFF] text-xs font-bold transition"
            >
              Open Page Organizer
            </button>
          </div>
        )}
      </div>

      <div className="rounded-lg border border-[#DCE3EC] bg-[#FFFFFF]">
        {renderPanelHeader('copy', 'Copy flipbook', Copy)}
        {openPanel === 'copy' && (
          <div className="px-3.5 pb-3.5 pt-2 space-y-2.5 border-t border-[#DCE3EC]/70">
            <p className="text-[11px] text-[#5A657D]">
              Clones style, page layout, and interactions into a fresh private draft (counts as 1 generation).
            </p>
            <button
              type="button"
              disabled={duplicating}
              onClick={() => void handleDuplicate()}
              className="w-full py-2 px-3 rounded-lg bg-[#EDF1F5] hover:bg-[#E0E8FF] border border-[#DCE3EC] text-xs font-bold text-[#0A1128] hover:text-[#0145F2] transition disabled:opacity-50"
            >
              {duplicating ? 'Duplicating...' : 'Duplicate Flipbook'}
            </button>
          </div>
        )}
      </div>

      <div className="rounded-lg border border-[#DCE3EC] bg-[#FFFFFF]">
        {renderPanelHeader('password', 'Password protect', Lock)}
        {openPanel === 'password' && (
          <div className="px-3.5 pb-3.5 pt-2 space-y-2.5 border-t border-[#DCE3EC]/70">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[#0A1128]">Status</span>
              <span
                className={`px-2 py-0.5 rounded-lg text-[10px] font-bold uppercase ${
                  passwordProtected ? 'bg-[#E0E8FF] text-[#0145F2]' : 'bg-[#EDF1F5] text-[#5A657D]'
                }`}
              >
                {passwordProtected ? 'Protected' : 'Unlocked'}
              </span>
            </div>
            <input
              type="password"
              value={passwordDraft}
              onChange={(e) => setPasswordDraft(e.target.value)}
              placeholder={passwordProtected ? 'New passcode to replace...' : 'Set reader passcode...'}
              className="w-full px-3 py-2 rounded-lg border border-[#DCE3EC] text-xs text-[#0A1128]"
            />
            <div className="flex gap-2">
              <button
                type="button"
                disabled={savingPassword || !passwordDraft.trim()}
                onClick={() => void handleSavePassword(true)}
                className="flex-1 py-2 px-3 rounded-lg bg-[#0145F2] hover:bg-[#0035C0] text-[#FFFFFF] text-xs font-bold disabled:opacity-50"
              >
                {passwordProtected ? 'Update Password' : 'Enable Lock'}
              </button>
              {passwordProtected && (
                <button
                  type="button"
                  disabled={savingPassword}
                  onClick={() => void handleSavePassword(false)}
                  className="py-2 px-3 rounded-lg bg-[#FEF2F2] text-[#DC2626] text-xs font-bold"
                >
                  Remove
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="rounded-lg border border-[#DCE3EC] bg-[#FFFFFF]">
        {renderPanelHeader('leadform', 'Capture lead form', UserCheck)}
        {openPanel === 'leadform' && (
          <div className="px-3.5 pb-3.5 pt-2 space-y-2.5 border-t border-[#DCE3EC]/70">
            <label className="flex items-center justify-between text-xs font-semibold text-[#0A1128] cursor-pointer">
              <span>Enable lead capture gate</span>
              <input
                type="checkbox"
                checked={leadFormConfig.enabled}
                onChange={(e) => void persistLeadForm({ ...leadFormConfig, enabled: e.target.checked })}
                className="w-4 h-4 accent-[#0145F2] rounded-lg"
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-[11px] font-semibold text-[#5A657D] space-y-1">
                <span>Trigger Page</span>
                <input
                  type="number"
                  min={1}
                  max={Math.max(1, pageManifest.length)}
                  value={leadFormConfig.triggerPage}
                  onChange={(e) =>
                    setLeadFormConfig({ ...leadFormConfig, triggerPage: Math.max(1, Number(e.target.value) || 1) })
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg border border-[#DCE3EC] text-xs text-[#0A1128]"
                />
              </label>
              <label className="flex items-center gap-1.5 text-[11px] font-semibold text-[#5A657D] pt-4 cursor-pointer">
                <input
                  type="checkbox"
                  checked={leadFormConfig.allowSkip}
                  onChange={(e) => setLeadFormConfig({ ...leadFormConfig, allowSkip: e.target.checked })}
                  className="w-3.5 h-3.5 accent-[#0145F2] rounded-lg"
                />
                <span>Allow skip</span>
              </label>
            </div>
            <input
              type="text"
              value={leadFormConfig.title}
              onChange={(e) => setLeadFormConfig({ ...leadFormConfig, title: e.target.value })}
              placeholder="Form heading"
              className="w-full px-3 py-1.5 rounded-lg border border-[#DCE3EC] text-xs text-[#0A1128]"
            />
            <textarea
              rows={2}
              value={leadFormConfig.description}
              onChange={(e) => setLeadFormConfig({ ...leadFormConfig, description: e.target.value })}
              placeholder="Form description"
              className="w-full px-3 py-1.5 rounded-lg border border-[#DCE3EC] text-xs text-[#0A1128]"
            />
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-bold text-[#5A657D]">
                <span>Fields</span>
                <button
                  type="button"
                  onClick={addLeadField}
                  className="text-[#0145F2] inline-flex items-center gap-1"
                >
                  <Plus className="w-3 h-3" /> Add Field
                </button>
              </div>
              {leadFormConfig.fields.map((field) => (
                <div key={field.id} className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={field.label}
                    onChange={(e) =>
                      setLeadFormConfig({
                        ...leadFormConfig,
                        fields: leadFormConfig.fields.map((f) =>
                          f.id === field.id ? { ...f, label: e.target.value } : f
                        )
                      })
                    }
                    className="flex-1 px-2 py-1 rounded-lg border border-[#DCE3EC] text-xs"
                  />
                  <select
                    value={field.type}
                    onChange={(e) =>
                      setLeadFormConfig({
                        ...leadFormConfig,
                        fields: leadFormConfig.fields.map((f) =>
                          f.id === field.id ? { ...f, type: e.target.value as 'email' | 'text' | 'tel' } : f
                        )
                      })
                    }
                    className="px-1.5 py-1 rounded-lg border border-[#DCE3EC] text-[11px]"
                  >
                    <option value="email">Email</option>
                    <option value="text">Text</option>
                    <option value="tel">Phone</option>
                  </select>
                  <button
                    type="button"
                    onClick={() =>
                      setLeadFormConfig({
                        ...leadFormConfig,
                        fields: leadFormConfig.fields.filter((f) => f.id !== field.id)
                      })
                    }
                    className="p-1 text-[#DC2626]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={savingLeadForm}
                onClick={() => void persistLeadForm(leadFormConfig)}
                className="flex-1 py-2 px-3 rounded-lg bg-[#0145F2] text-[#FFFFFF] text-xs font-bold"
              >
                {savingLeadForm ? 'Saving...' : 'Save Form'}
              </button>
              <button
                type="button"
                onClick={() => setDrawerMode('leads')}
                className="py-2 px-3 rounded-lg bg-[#EDF1F5] border border-[#DCE3EC] text-xs font-bold text-[#0A1128]"
              >
                View / CSV
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="rounded-lg border border-[#DCE3EC] bg-[#FFFFFF]">
        {renderPanelHeader('readerinput', 'Reader input', MessageSquare)}
        {openPanel === 'readerinput' && (
          <div className="px-3.5 pb-3.5 pt-2 space-y-2.5 border-t border-[#DCE3EC]/70">
            {([
              { key: 'enabled', label: 'Enable reader notes & feedback' },
              { key: 'allowNotes', label: 'Allow page notes' },
              { key: 'allowFeedback', label: 'Allow reader feedback' },
              { key: 'requireEmail', label: 'Require reader email' }
            ] as const).map((item) => (
              <label key={item.key} className="flex items-center justify-between text-xs font-semibold text-[#0A1128] cursor-pointer">
                <span>{item.label}</span>
                <input
                  type="checkbox"
                  checked={readerInputConfig[item.key]}
                  onChange={(e) => void persistReaderInput({ ...readerInputConfig, [item.key]: e.target.checked })}
                  className="w-4 h-4 accent-[#0145F2] rounded-lg"
                />
              </label>
            ))}
            <button
              type="button"
              onClick={() => setDrawerMode('inputs')}
              className="w-full py-2 px-3 rounded-lg bg-[#E0E8FF] hover:bg-[#0145F2] text-[#0145F2] hover:text-[#FFFFFF] text-xs font-bold transition"
            >
              View Collected Reader Inputs
            </button>
          </div>
        )}
      </div>

      <OrganizePagesModal
        isOpen={organizeOpen}
        ebookId={ebookId}
        pages={pageManifest}
        onClose={() => setOrganizeOpen(false)}
        onSaved={(nextPages, updatedBook) => setPageManifest(nextPages, updatedBook)}
        onNotify={onNotify}
      />

      <LeadsAndInputsDrawer
        mode={drawerMode}
        ebookId={ebookId}
        onClose={() => setDrawerMode(null)}
        onNotify={onNotify}
      />
    </div>
  );
};
