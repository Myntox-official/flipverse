import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { DRAWER_SPRING } from '../../lib/motion';
import { Download, MessageSquare, Users, X } from 'lucide-react';
import type { FlipbookReaderInput } from '../../types';
import { api, type LeadSubmission } from '../../services/api';

export interface LeadsAndInputsDrawerProps {
  mode: 'leads' | 'inputs' | null;
  ebookId: string;
  onClose: () => void;
  onNotify: (msg: string, kind?: 'success' | 'error') => void;
}

export const LeadsAndInputsDrawer: React.FC<LeadsAndInputsDrawerProps> = ({
  mode,
  ebookId,
  onClose,
  onNotify
}) => {
  const [leads, setLeads] = useState<LeadSubmission[]>([]);
  const [inputs, setInputs] = useState<FlipbookReaderInput[]>([]);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    if (!mode) return;
    setLoading(true);
    if (mode === 'leads') {
      api
        .getLeads(ebookId)
        .then(setLeads)
        .catch(() => setLeads([]))
        .finally(() => setLoading(false));
    } else {
      api
        .getReaderInputs(ebookId)
        .then(setInputs)
        .catch(() => setInputs([]))
        .finally(() => setLoading(false));
    }
  }, [mode, ebookId]);

  useEffect(() => {
    if (!mode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mode, onClose]);

  const handleExportCsv = async () => {
    setExporting(true);
    try {
      const csv = await api.exportLeadsCsv(ebookId);
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `flipbook-leads-${ebookId}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      onNotify('Exported leads CSV.');
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Unable to export leads CSV.', 'error');
    } finally {
      setExporting(false);
    }
  };

  return (
    <AnimatePresence>
      {mode && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={mode === 'leads' ? 'Captured Leads' : 'Reader Inputs'}
          className="fixed inset-0 z-50 flex justify-end"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={onClose}
            className="fixed inset-0 bg-[#0F172A]/25 backdrop-blur-sm"
          />

          <motion.div
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={DRAWER_SPRING}
            className="relative z-10 w-full max-w-lg bg-[#FFFFFF] border-l border-[#E2E8F0] h-full flex flex-col shadow-modal"
          >
            <div className="px-6 py-4 border-b border-slate-200/80 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="w-8 h-8 rounded-lg bg-[#EEF3FF] text-[#0145F2] flex items-center justify-center">
                  {mode === 'leads' ? <Users className="w-4 h-4" /> : <MessageSquare className="w-4 h-4" />}
                </span>
                <h3 className="text-base font-extrabold text-[#0F172A]">
                  {mode === 'leads' ? 'Captured Leads' : 'Reader Notes & Feedback'}
                </h3>
              </div>
              <div className="flex items-center gap-2">
                {mode === 'leads' && leads.length > 0 && (
                  <button
                    type="button"
                    disabled={exporting}
                    onClick={() => void handleExportCsv()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#EEF3FF] hover:bg-[#0145F2] text-[#0145F2] hover:text-[#FFFFFF] text-xs font-bold transition-all active:scale-95 disabled:opacity-50"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{exporting ? 'Exporting...' : 'Export CSV'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close drawer"
                  className="p-1.5 rounded-lg text-[#5A657D] hover:text-[#0F172A] hover:bg-[#EDF1F5] transition-colors active:scale-95"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-3">
              {loading ? (
                <div role="status" aria-busy="true" className="space-y-3">
                  <span className="sr-only">Loading captured items...</span>
                  {[1, 2, 3].map((n) => (
                    <div key={n} className="h-20 rounded-lg fv-shimmer" />
                  ))}
                </div>
              ) : mode === 'leads' ? (
                leads.length === 0 ? (
                  <div className="p-8 text-center rounded-lg bg-[#EDF1F5] border border-slate-200/80 text-xs font-medium text-[#5A657D]">
                    No leads captured yet.
                  </div>
                ) : (
                  leads.map((lead) => (
                    <div key={lead.id} className="p-4 rounded-lg bg-[#EDF1F5]/75 border border-slate-200/80 space-y-1 text-xs">
                      <div className="flex items-center justify-between font-bold text-[#0F172A]">
                        <span>{lead.email}</span>
                        <span className="text-[11px] text-[#0145F2] tabular-nums">Page {lead.pageNumber}</span>
                      </div>
                      {lead.name && <div className="text-[#475569]">Name: {lead.name}</div>}
                      {lead.customFields && Object.keys(lead.customFields).length > 0 && (
                        <div className="text-[11px] text-[#475569] pt-1">
                          {Object.entries(lead.customFields)
                            .map(([k, v]) => `${k}: ${String(v)}`)
                            .join(' · ')}
                        </div>
                      )}
                      <div className="text-[10px] text-[#5A657D]">
                        {new Date(lead.submittedAt).toLocaleString()}
                      </div>
                    </div>
                  ))
                )
              ) : inputs.length === 0 ? (
                <div className="p-8 text-center rounded-lg bg-[#EDF1F5] border border-slate-200/80 text-xs font-medium text-[#5A657D]">
                  No reader notes or feedback submitted yet.
                </div>
              ) : (
                inputs.map((entry) => (
                  <div key={entry.id} className="p-4 rounded-lg bg-[#EDF1F5]/75 border border-slate-200/80 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="px-2 py-0.5 rounded-lg bg-[#EEF3FF] text-[#0145F2] text-[10px] font-bold uppercase">
                        {entry.inputType}
                      </span>
                      <span className="text-[11px] text-[#5A657D]">{entry.pageId}</span>
                    </div>
                    <div className="text-[#0F172A] font-medium">
                      {String(entry.content.text || entry.content.message || JSON.stringify(entry.content))}
                    </div>
                    {entry.readerIdentifier && (
                      <div className="text-[11px] text-[#475569]">Reader: {entry.readerIdentifier}</div>
                    )}
                    <div className="text-[10px] text-[#5A657D]">
                      {new Date(entry.createdAt).toLocaleString()}
                    </div>
                  </div>
                ))
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
