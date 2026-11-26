import React, { useRef, useState } from 'react';
import { AlertCircle, UploadCloud, X } from 'lucide-react';
import type { Flipbook, VisibilityMode } from '../../types';
import { convertPdfToFlipbookPages, type ConversionProgress } from '../../services/pdfService';
import { api } from '../../services/api';
import { validatePdfFile } from '../../utils/fileValidation';
import { hasValidPdfMagicBytes } from '../../lib/security';
import { getErrorMessage } from '../../utils/errors';

export interface UploadFlipbookModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeOrgId?: string;
  onCreateFlipbook: (flipbook: Partial<Flipbook>) => Promise<void>;
  onCreatedSuccess?: (title: string) => void;
}

const VISIBILITY_OPTIONS: Array<{ value: VisibilityMode; label: string; hint: string }> = [
  { value: 'private', label: 'Private Draft', hint: 'Only you can open' },
  { value: 'unlisted', label: 'Unlisted / Link & QR', hint: 'Accessible via share token link' },
  { value: 'public', label: 'Public Showcase', hint: 'Listed in public library & open read' },
  { value: 'restricted', label: 'Restricted / Members', hint: 'Sign in + org or explicit grant required' }
];

export const UploadFlipbookModal: React.FC<UploadFlipbookModalProps> = ({
  isOpen,
  onClose,
  activeOrgId,
  onCreateFlipbook,
  onCreatedSuccess
}) => {
  const [visibility, setVisibility] = useState<VisibilityMode>('private');
  const [isDragOver, setIsDragOver] = useState(false);
  const [isConverting, setIsConverting] = useState(false);
  const [progress, setProgress] = useState<ConversionProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!isOpen) return null;

  const processFile = async (file: File) => {
    setError(null);
    const validation = validatePdfFile(file, 100);
    if (!validation.valid) {
      setError(validation.error || 'Please select a valid PDF file.');
      return;
    }
    const validMagic = await hasValidPdfMagicBytes(file);
    if (!validMagic) {
      setError('Invalid PDF header (%PDF- missing). Corrupted or disguised files are blocked.');
      return;
    }

    setIsConverting(true);
    try {
      const title = file.name.replace(/\.pdf$/i, '').replace(/[-_]/g, ' ').trim() || 'Untitled Flipbook';

      let usedPresigned = false;
      let presignedFlipbookId: string | undefined;
      try {
        const presignRes = await api.presignUpload(file.name, 'application/pdf', activeOrgId);
        if (presignRes?.presigned?.uploadUrl) {
          presignedFlipbookId = presignRes.flipbookId;
          setProgress({ currentPage: 0, totalPages: 0, percentage: 20, status: 'Uploading PDF directly to R2...' });
          const putRes = await fetch(presignRes.presigned.uploadUrl, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/pdf' },
            body: file
          });
          if (putRes.ok) {
            setProgress({ currentPage: 0, totalPages: 0, percentage: 50, status: 'Processing PDF in cloud worker...' });
            const enqueued = await api.enqueueConversion(presignRes.flipbookId, presignRes.r2Key, activeOrgId);
            if (enqueued?.job?.id) {
              for (let attempt = 0; attempt < 20; attempt++) {
                const statusRes = await api.getJobStatus(enqueued.job.id);
                const job = statusRes?.job;
                if (job?.status === 'completed') {
                  usedPresigned = true;
                  break;
                }
                if (job?.status === 'failed') {
                  throw new Error(job.errorMessage || 'Worker conversion failed');
                }
                setProgress({
                  currentPage: 0,
                  totalPages: job?.pageCount || 0,
                  percentage: Math.max(55, job?.progress || 60),
                  status: 'Rendering cloud WebP pages...'
                });
                await new Promise((r) => setTimeout(r, 750));
              }
            }
          }
        }
      } catch {
        usedPresigned = false;
      }

      if (usedPresigned) {
        await onCreateFlipbook({
          id: presignedFlipbookId,
          title,
          orgId: activeOrgId,
          description: `Imported from ${file.name}`,
          pages: [],
          sizeBytes: file.size,
          visibility,
          processingStatus: 'ready',
          status: visibility === 'private' ? 'draft' : 'published'
        });
      } else {
        const pages = await convertPdfToFlipbookPages(file, (prog) => setProgress(prog));
        await onCreateFlipbook({
          title,
          orgId: activeOrgId,
          description: `Imported from ${file.name}`,
          pages,
          thumbnailUrl: pages[0]?.imageUrl || '',
          sizeBytes: file.size,
          visibility,
          status: visibility === 'private' ? 'draft' : 'published'
        });
      }
      onCreatedSuccess?.(title);
      onClose();
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'Failed to upload and convert PDF.'));
    } finally {
      setIsConverting(false);
      setProgress(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="upload-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0A1128]/25 backdrop-blur-sm p-4"
    >
      <div className="bg-[#FFFFFF] rounded-lg max-w-xl w-full p-6 sm:p-8 shadow-card border border-[#DCE3EC] space-y-5">
        <div className="flex items-center justify-between pb-4 border-b border-[#DCE3EC]">
          <div>
            <h3 id="upload-modal-title" className="text-lg sm:text-xl font-extrabold text-[#0A1128]">
              Upload &amp; Create Ebook
            </h3>
            <p className="text-xs text-[#5A657D] mt-0.5">
              Drop a PDF to generate a live 3D interactive ebook.
            </p>
          </div>
          <button
            type="button"
            disabled={isConverting}
            onClick={onClose}
            aria-label="Close upload modal"
            className="p-1.5 rounded-lg text-[#5A657D] hover:text-[#0A1128] hover:bg-[#E0E8FF] transition disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {isConverting ? (
          <div className="text-center py-8 space-y-4">
            <div className="w-14 h-14 border-4 border-[#0145F2] border-t-transparent rounded-full animate-spin mx-auto" />
            <h4 className="font-bold text-base text-[#0A1128]">
              {progress?.status || 'Converting PDF Pages...'}
            </h4>
            <div className="w-full bg-[#EDF1F5] rounded-lg h-2.5 max-w-xs mx-auto overflow-hidden">
              <div
                className="bg-[#0145F2] h-full rounded-lg transition-all duration-200"
                style={{ width: `${Math.max(15, progress?.percentage || 25)}%` }}
              />
            </div>
            <p className="text-xs text-[#5A657D]">
              {progress?.currentPage
                ? `Rendering page ${progress.currentPage} of ${progress.totalPages || '?'}`
                : 'Preparing high-resolution textures'}
            </p>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="space-y-2">
              <label className="block text-xs font-bold text-[#0A1128] uppercase tracking-wider">
                Initial Visibility
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {VISIBILITY_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setVisibility(opt.value)}
                    className={`p-3 rounded-lg border text-left transition ${
                      visibility === opt.value
                        ? 'bg-[#E0E8FF] border-[#0145F2] text-[#0A1128]'
                        : 'bg-[#EDF1F5]/50 border-[#DCE3EC] text-[#5A657D] hover:border-[#0145F2]/40'
                    }`}
                  >
                    <div className="text-xs font-bold text-[#0A1128]">{opt.label}</div>
                    <div className="text-[11px] text-[#5A657D]">{opt.hint}</div>
                  </button>
                ))}
              </div>
            </div>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragOver(true);
              }}
              onDragLeave={() => setIsDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragOver(false);
                const f = e.dataTransfer.files?.[0];
                if (f) void processFile(f);
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`border-2 border-dashed rounded-lg p-8 flex flex-col items-center justify-center cursor-pointer transition ${
                isDragOver
                  ? 'border-[#0145F2] bg-[#E0E8FF]/60'
                  : 'border-[#DCE3EC] hover:border-[#0145F2] bg-[#EDF1F5]/60 hover:bg-[#E0E8FF]/35'
              }`}
            >
              <UploadCloud className="w-10 h-10 text-[#0145F2] mb-2.5" />
              <span className="text-sm font-bold text-[#0A1128]">
                Drop PDF here or Browse Files
              </span>
              <span className="text-xs text-[#5A657D] mt-1">Valid PDF up to 100 MB</span>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/pdf"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void processFile(f);
                }}
                className="sr-only"
              />
            </div>

            {error && (
              <div className="p-3 rounded-lg bg-[#FEF2F2] border border-[#DC2626]/25 text-[#DC2626] text-xs font-semibold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
