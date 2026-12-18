import React, { useEffect, useRef, useState } from 'react';
import {
  Copy,
  Eye,
  EyeOff,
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
import { FlipverseSelect } from '../ui/FlipverseSelect';
import { Toggle } from '../ui/Toggle';
import { AccordionSection } from '../ui/Accordion';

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
  const [showPassword, setShowPassword] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [savingLeadForm, setSavingLeadForm] = useState(false);
  const [leadDirty, setLeadDirty] = useState(false);
  const leadTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (leadTimerRef.current) clearTimeout(leadTimerRef.current);
    };
  }, []);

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

  const persistLeadForm = async (next: LeadFormConfig, silent = false) => {
    if (leadTimerRef.current) {
      clearTimeout(leadTimerRef.current);
      leadTimerRef.current = null;
    }
    setLeadFormConfig(next);
    setSavingLeadForm(true);
    try {
      const normalized: LeadFormConfig = {
        ...next,
        submitButtonLabel: next.submitButtonLabel.trim() || 'Unlock Publication',
        fields: next.fields.map((f) => ({
          ...f,
          label: f.label.trim() || 'Field'
        }))
      };
      const res = await api.patchLeadFormConfig(ebookId, normalized);
      setLeadFormConfig(res.leadFormConfig);
      setLeadDirty(false);
      if (!silent) onNotify('Lead capture settings saved.');
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Unable to save lead form.', 'error');
    } finally {
      setSavingLeadForm(false);
    }
  };

  const updateLeadFormDraft = (next: LeadFormConfig) => {
    setLeadFormConfig(next);
    setLeadDirty(true);
    if (leadTimerRef.current) clearTimeout(leadTimerRef.current);
    leadTimerRef.current = setTimeout(() => {
      void persistLeadForm(next, true);
    }, 800);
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
    updateLeadFormDraft({
      ...leadFormConfig,
      fields: [...leadFormConfig.fields, newField]
    });
  };

  return (
    <div className="space-y-2">
      <AccordionSection
        isOpen={openPanel === 'replace'}
        onToggle={() => toggle('replace')}
        title="Replace PDF"
        icon={<FileUp className="w-3.5 h-3.5" />}
      >
        <p className="text-[11px] text-[#475569] leading-relaxed">
          Swaps underlying PDF pages in place while preserving your style settings, hotspots, and active share links.
        </p>
        <label className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg border border-dashed border-[#0145F2]/45 bg-[#EEF3FF]/60 hover:bg-[#EEF3FF] text-xs font-bold text-[#0145F2] cursor-pointer transition-all active:scale-[0.98]">
          <FileUp className="w-4 h-4" />
          <span>{replacingPdf ? 'Replacing PDF...' : 'Select Replacement PDF'}</span>
          <input
            type="file"
            accept="application/pdf"
            disabled={replacingPdf}
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void handleReplacePdfFile(f);
            }}
          />
        </label>
      </AccordionSection>

      <AccordionSection
        isOpen={openPanel === 'organize'}
        onToggle={() => toggle('organize')}
        title="Organize Pages"
        icon={<Layers className="w-3.5 h-3.5" />}
      >
        <p className="text-[11px] text-[#475569] tabular-nums">
          {pageManifest.filter((p) => !p.isHidden).length} visible pages configured.
        </p>
        <button
          type="button"
          onClick={() => setOrganizeOpen(true)}
          className="w-full py-2 px-3 rounded-lg bg-[#EEF3FF] hover:bg-[#0145F2] border border-[#D6E2FF] text-[#0145F2] hover:text-[#FFFFFF] text-xs font-bold transition-all active:scale-[0.98]"
        >
          Open Page Organizer
        </button>
      </AccordionSection>

      <AccordionSection
        isOpen={openPanel === 'copy'}
        onToggle={() => toggle('copy')}
        title="Copy flipbook"
        icon={<Copy className="w-3.5 h-3.5" />}
      >
        <p className="text-[11px] text-[#475569]">
          Clones style, page layout, and interactions into a fresh private draft.
        </p>
        <button
          type="button"
          disabled={duplicating}
          onClick={() => void handleDuplicate()}
          className="w-full py-2 px-3 rounded-lg bg-[#EDF1F5] hover:bg-[#EEF3FF] border border-slate-200/80 text-xs font-bold text-[#0F172A] hover:text-[#0145F2] transition-all active:scale-[0.98] disabled:opacity-50"
        >
          {duplicating ? 'Duplicating...' : 'Duplicate Flipbook'}
        </button>
      </AccordionSection>

      <AccordionSection
        isOpen={openPanel === 'password'}
        onToggle={() => toggle('password')}
        title="Password protect"
        icon={<Lock className="w-3.5 h-3.5" />}
      >
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold text-[#0F172A]">Status</span>
          <span
            className={`px-2 py-0.5 rounded-lg text-[10px] font-bold uppercase ${
              passwordProtected ? 'bg-[#EEF3FF] text-[#0145F2] border border-[#D6E2FF]' : 'bg-[#EDF1F5] text-[#5A657D]'
            }`}
          >
            {passwordProtected ? 'Protected' : 'Unlocked'}
          </span>
        </div>
        <div className="relative">
          <input
            type={showPassword ? 'text' : 'password'}
            value={passwordDraft}
            onChange={(e) => setPasswordDraft(e.target.value)}
            placeholder={passwordProtected ? 'New passcode to replace...' : 'Set reader passcode...'}
            className="w-full pl-3 pr-9 py-2 rounded-lg border border-slate-200/90 text-xs text-[#0F172A] focus:outline-none focus:border-[#0145F2] focus:ring-2 focus:ring-[#0145F2]/15 transition-all"
          />
          <button
            type="button"
            onClick={() => setShowPassword((v) => !v)}
            aria-label={showPassword ? 'Hide password' : 'Show password'}
            className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-[#5A657D] hover:text-[#0F172A]"
          >
            {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
          </button>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            disabled={savingPassword || !passwordDraft.trim()}
            onClick={() => void handleSavePassword(true)}
            className="flex-1 py-2 px-3 rounded-lg bg-[#0145F2] hover:bg-[#0035C0] text-[#FFFFFF] text-xs font-bold transition-all active:scale-[0.98] disabled:opacity-50"
          >
            {passwordProtected ? 'Update Password' : 'Enable Lock'}
          </button>
          {passwordProtected && (
            <button
              type="button"
              disabled={savingPassword}
              onClick={() => void handleSavePassword(false)}
              className="py-2 px-3 rounded-lg bg-[#FFF1F2] hover:bg-[#FFE4E6] text-[#BE123C] text-xs font-bold transition-all active:scale-[0.98]"
            >
              Remove
            </button>
          )}
        </div>
      </AccordionSection>

      <AccordionSection
        isOpen={openPanel === 'leadform'}
        onToggle={() => toggle('leadform')}
        title="Capture lead form"
        icon={<UserCheck className="w-3.5 h-3.5" />}
      >
        <div className="flex items-center justify-between text-xs font-semibold text-[#0F172A]">
          <span>Enable lead capture gate</span>
          <Toggle
            size="sm"
            ariaLabel="Enable lead capture gate"
            checked={leadFormConfig.enabled}
            onChange={(checked) => void persistLeadForm({ ...leadFormConfig, enabled: checked })}
          />
        </div>
        <div className="grid grid-cols-2 gap-2 items-end">
          <label className="text-[11px] font-semibold text-[#475569] space-y-1">
            <span>Trigger Page</span>
            <input
              type="number"
              min={1}
              max={Math.max(1, pageManifest.length)}
              value={leadFormConfig.triggerPage}
              onChange={(e) =>
                updateLeadFormDraft({ ...leadFormConfig, triggerPage: Math.max(1, Number(e.target.value) || 1) })
              }
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200/90 text-xs text-[#0F172A] tabular-nums focus:outline-none focus:border-[#0145F2] transition-all"
            />
          </label>
          <div className="flex items-center justify-between gap-2 pb-1 text-[11px] font-semibold text-[#475569]">
            <span>Allow skip</span>
            <Toggle
              size="sm"
              ariaLabel="Allow skip lead form"
              checked={leadFormConfig.allowSkip}
              onChange={(checked) => updateLeadFormDraft({ ...leadFormConfig, allowSkip: checked })}
            />
          </div>
        </div>
        <input
          type="text"
          value={leadFormConfig.title}
          onChange={(e) => updateLeadFormDraft({ ...leadFormConfig, title: e.target.value })}
          placeholder="Form heading"
          className="w-full px-3 py-1.5 rounded-lg border border-slate-200/90 text-xs text-[#0F172A] focus:outline-none focus:border-[#0145F2] transition-all"
        />
        <textarea
          rows={2}
          value={leadFormConfig.description}
          onChange={(e) => updateLeadFormDraft({ ...leadFormConfig, description: e.target.value })}
          placeholder="Form description"
          className="w-full px-3 py-1.5 rounded-lg border border-slate-200/90 text-xs text-[#0F172A] focus:outline-none focus:border-[#0145F2] transition-all resize-none"
        />
        <input
          type="text"
          value={leadFormConfig.submitButtonLabel}
          onChange={(e) => updateLeadFormDraft({ ...leadFormConfig, submitButtonLabel: e.target.value })}
          placeholder="Submit button label"
          className="w-full px-3 py-1.5 rounded-lg border border-slate-200/90 text-xs text-[#0F172A] focus:outline-none focus:border-[#0145F2] transition-all"
        />
        <div className="space-y-2">
          <div className="flex items-center justify-between text-[11px] font-bold text-[#475569]">
            <span>Fields</span>
            <button
              type="button"
              onClick={addLeadField}
              className="text-[#0145F2] hover:text-[#0035C0] inline-flex items-center gap-1 active:scale-95 transition-all"
            >
              <Plus className="w-3 h-3" /> Add Field
            </button>
          </div>
          {leadFormConfig.fields.map((field) => (
            <div key={field.id} className="space-y-1 p-2 rounded-lg bg-[#EDF1F5]/60 border border-slate-200/70">
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={field.label}
                  onChange={(e) =>
                    updateLeadFormDraft({
                      ...leadFormConfig,
                      fields: leadFormConfig.fields.map((f) =>
                        f.id === field.id ? { ...f, label: e.target.value } : f
                      )
                    })
                  }
                  className="flex-1 min-w-0 px-2 py-1.5 rounded-lg border border-slate-200/90 bg-white text-xs text-[#0F172A] focus:outline-none focus:border-[#0145F2] transition-all"
                />
                <FlipverseSelect<'email' | 'text' | 'tel'>
                  ariaLabel={`Type for ${field.label || 'lead field'}`}
                  size="sm"
                  fullWidth={false}
                  align="right"
                  minMenuWidth={112}
                  value={field.type}
                  onChange={(val) =>
                    updateLeadFormDraft({
                      ...leadFormConfig,
                      fields: leadFormConfig.fields.map((f) =>
                        f.id === field.id ? { ...f, type: val } : f
                      )
                    })
                  }
                  options={[
                    { value: 'email', label: 'Email' },
                    { value: 'text', label: 'Text' },
                    { value: 'tel', label: 'Phone' }
                  ]}
                />
                <button
                  type="button"
                  aria-label="Remove lead field"
                  onClick={() =>
                    updateLeadFormDraft({
                      ...leadFormConfig,
                      fields: leadFormConfig.fields.filter((f) => f.id !== field.id)
                    })
                  }
                  className="p-1.5 rounded-lg text-[#5A657D] hover:text-[#BE123C] hover:bg-[#FFF1F2] transition-colors active:scale-95"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="flex items-center justify-between text-[10px] font-semibold text-[#475569] px-0.5">
                <span>Required field</span>
                <Toggle
                  size="sm"
                  ariaLabel={`Required ${field.label}`}
                  checked={field.required}
                  onChange={(checked) =>
                    updateLeadFormDraft({
                      ...leadFormConfig,
                      fields: leadFormConfig.fields.map((f) =>
                        f.id === field.id ? { ...f, required: checked } : f
                      )
                    })
                  }
                />
              </div>
            </div>
          ))}
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            disabled={savingLeadForm}
            onClick={() => void persistLeadForm(leadFormConfig)}
            className="flex-1 py-2 px-3 rounded-lg bg-[#0145F2] hover:bg-[#0035C0] text-[#FFFFFF] text-xs font-bold transition-all active:scale-[0.98] disabled:opacity-50"
          >
            {savingLeadForm ? 'Saving...' : leadDirty ? 'Save Form*' : 'Save Form'}
          </button>
          <button
            type="button"
            onClick={() => setDrawerMode('leads')}
            className="py-2 px-3 rounded-lg bg-[#EDF1F5] hover:bg-[#EEF3FF] border border-slate-200/80 text-xs font-bold text-[#0F172A] hover:text-[#0145F2] transition-all active:scale-[0.98]"
          >
            View / CSV
          </button>
        </div>
      </AccordionSection>

      <AccordionSection
        isOpen={openPanel === 'readerinput'}
        onToggle={() => toggle('readerinput')}
        title="Reader input"
        icon={<MessageSquare className="w-3.5 h-3.5" />}
      >
        {([
          { key: 'enabled', label: 'Enable reader notes & feedback' },
          { key: 'allowNotes', label: 'Allow page notes' },
          { key: 'allowFeedback', label: 'Allow reader feedback' },
          { key: 'requireEmail', label: 'Require reader email' }
        ] as const).map((item) => (
          <div key={item.key} className="flex items-center justify-between text-xs font-semibold text-[#0F172A]">
            <span>{item.label}</span>
            <Toggle
              size="sm"
              ariaLabel={item.label}
              checked={readerInputConfig[item.key]}
              onChange={(checked) => void persistReaderInput({ ...readerInputConfig, [item.key]: checked })}
            />
          </div>
        ))}
        <button
          type="button"
          onClick={() => setDrawerMode('inputs')}
          className="w-full py-2 px-3 rounded-lg bg-[#EEF3FF] hover:bg-[#0145F2] border border-[#D6E2FF] text-[#0145F2] hover:text-[#FFFFFF] text-xs font-bold transition-all active:scale-[0.98]"
        >
          View Collected Reader Inputs
        </button>
      </AccordionSection>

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
