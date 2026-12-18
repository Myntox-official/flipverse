import React, { useState, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { UploadCloud, AlertCircle, Sparkles, CheckCircle2 } from 'lucide-react';
import { validatePdfFile } from '../../utils/fileValidation';
import { hasValidPdfMagicBytes } from '../../utils/security';
import { ConversionProgress } from '../../services/pdfService';
import { cn } from '../../utils/cn';

export interface UploadDropzoneProps {
  onFileSelect: (file: File) => void;
  isConverting?: boolean;
  progress?: ConversionProgress | null;
  error?: string | null;
  className?: string;
  maxSizeBytes?: number;
}

export const UploadDropzone: React.FC<UploadDropzoneProps> = ({
  onFileSelect,
  isConverting = false,
  progress = null,
  error = null,
  className,
  maxSizeBytes = 100 * 1024 * 1024
}) => {
  const [isDragOver, setIsDragOver] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const displayError = error || localError;

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isConverting) setIsDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
    if (isConverting) return;

    const files = e.dataTransfer.files;
    if (files && files.length > 0) {
      processFile(files[0]);
    }
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      processFile(files[0]);
    }
  };

  const processFile = async (file: File) => {
    setLocalError(null);
    const validation = validatePdfFile(file, Math.round(maxSizeBytes / (1024 * 1024)));
    if (!validation.valid) {
      setLocalError(validation.error || 'Invalid file.');
      return;
    }
    const validMagic = await hasValidPdfMagicBytes(file);
    if (!validMagic) {
      setLocalError('Rejected: File header is not a valid PDF (%PDF-). Renamed executables or corrupted files are blocked.');
      return;
    }
    onFileSelect(file);
  };

  return (
    <div className={cn('w-full max-w-xl mx-auto', className)}>
      <AnimatePresence mode="wait">
        {isConverting ? (
          <motion.div
            key="converting-state"
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.96 }}
            className="bg-[#FFFFFF] rounded-lg p-8 border-2 border-[#0145F2] shadow-card space-y-5"
          >
            <div className="relative w-16 h-16 mx-auto">
              <div className="w-16 h-16 border-4 border-[#E0E8FF] border-t-[#0145F2] rounded-full animate-spin" />
              <div className="absolute inset-0 flex items-center justify-center">
                <Sparkles className="w-6 h-6 text-[#0145F2] animate-pulse" />
              </div>
            </div>

            <div className="text-center space-y-1">
              <h4 className="font-bold text-sm sm:text-base text-[#0A1128]">
                {progress?.status || 'Parsing Document Structure...'}
              </h4>
              <p className="text-xs text-[#5A657D]">
                {progress?.currentPage
                  ? `Rendering page ${progress.currentPage} of ${progress.totalPages || '?'}`
                  : 'Generating Retina 2x canvas textures'}
              </p>
            </div>

            <div className="space-y-1.5">
              <div className="w-full bg-[#EDF1F5] rounded-lg h-2.5 overflow-hidden">
                <motion.div
                  className="bg-[#0145F2] h-full rounded-lg"
                  initial={{ width: '10%' }}
                  animate={{ width: `${Math.max(15, progress?.percentage || 0)}%` }}
                  transition={{ duration: 0.2 }}
                />
              </div>
              <div className="flex justify-between text-[11px] font-semibold text-[#5A657D]">
                <span>Retina 2x Engine</span>
                <span>{Math.round(progress?.percentage || 15)}%</span>
              </div>
            </div>
          </motion.div>
        ) : (
          <motion.div
            key="dropzone-state"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
          >
            <label
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              className={cn(
                'group relative rounded-lg p-8 sm:p-10 flex flex-col items-center justify-center cursor-pointer transition-all duration-300 border-2 border-dashed shadow-card',
                isDragOver
                  ? 'border-[#0145F2] bg-[#E0E8FF] scale-[1.01]'
                  : 'border-[#DCE3EC] hover:border-[#0145F2] bg-[#FFFFFF] hover:bg-[#E0E8FF]/30'
              )}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="application/pdf"
                onChange={handleFileInputChange}
                className="sr-only"
              />

              <div
                className={cn(
                  'w-16 h-16 rounded-lg flex items-center justify-center mb-4 transition-transform duration-300',
                  isDragOver
                    ? 'bg-[#0145F2] text-[#FFFFFF] scale-110'
                    : 'bg-[#E0E8FF] text-[#0145F2] group-hover:scale-105'
                )}
              >
                <UploadCloud className="w-8 h-8" />
              </div>

              <div className="text-center space-y-1">
                <span className="text-base sm:text-lg font-bold text-[#0A1128] group-hover:text-[#0145F2] transition-colors block">
                  {isDragOver ? 'Drop PDF Document Here' : 'Drop your PDF here or Browse Files'}
                </span>
                <p className="text-xs text-[#5A657D]">
                  Multi-page PDF up to 100 MB • Instant Retina 3D generation
                </p>
              </div>

              <div className="mt-5 flex items-center gap-2 pt-3 border-t border-[#DCE3EC] text-[11px] text-[#5A657D] font-medium">
                <span className="inline-flex items-center gap-1 text-[#0A1128]">
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#0145F2]" />
                  Zero watermark on Standard &amp; Enterprise
                </span>
                <span>•</span>
                <span>Searchable vector text</span>
                <span>•</span>
                <span>100% Client-Side preview</span>
              </div>
            </label>
          </motion.div>
        )}
      </AnimatePresence>

      {displayError && (
        <motion.div
          initial={{ opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }}
          className="mt-3 flex items-center gap-2 text-xs font-semibold text-[#BE123C] bg-[#FFF1F2] border border-[#FECDD3] px-4 py-2.5 rounded-lg"
        >
          <AlertCircle className="w-4 h-4 flex-shrink-0" />
          <span>{displayError}</span>
        </motion.div>
      )}
    </div>
  );
};
