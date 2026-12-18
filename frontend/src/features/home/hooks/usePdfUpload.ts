import { useState, useCallback } from 'react';
import type { ConversionProgress } from '../../../services/pdfService';
import { validatePdfFile } from '../../../utils/fileValidation';
import { hasValidPdfMagicBytes, sanitizeText } from '../../../utils/security';
import { api } from '../../../services/api';
import { Flipbook } from '../../../types';

export interface UsePdfUploadOptions {
  onCreateFlipbook: (flipbook: Partial<Flipbook>) => Promise<void>;
  onSuccess?: () => void;
  maxSizeBytes?: number;
}

export function usePdfUpload({
  onCreateFlipbook,
  onSuccess,
  maxSizeBytes = 100 * 1024 * 1024
}: UsePdfUploadOptions) {
  const [isConverting, setIsConverting] = useState(false);
  const [progress, setProgress] = useState<ConversionProgress | null>(null);
  const [error, setError] = useState<string | null>(null);

  const uploadAndConvert = useCallback(
    async (file: File) => {
      setError(null);

      const validation = validatePdfFile(file, Math.round(maxSizeBytes / (1024 * 1024)));
      if (!validation.valid) {
        setError(validation.error || 'Invalid PDF file.');
        return;
      }

      const isPdfMagic = await hasValidPdfMagicBytes(file);
      if (!isPdfMagic) {
        setError('Security check failed: Invalid PDF signature (%PDF- header missing).');
        return;
      }

      setIsConverting(true);

      try {
        let storagePath: string | undefined;
        try {
          const r2Res = await api.uploadPdfToR2(file);
          storagePath = r2Res.r2Key;
        } catch {
          // Best-effort for unauthenticated homepage demo; authenticated uploads persist to R2.
        }

        const { convertPdfToFlipbookPages } = await import('../../../services/pdfService');
        const pages = await convertPdfToFlipbookPages(file, prog => {
          setProgress(prog);
        });

        const title = sanitizeText(
          file.name.replace(/\.pdf$/i, '').replace(/[-_]/g, ' '),
          180
        ) || 'Untitled Publication';

        await onCreateFlipbook({
          title,
          description: `Imported from ${file.name}`,
          storagePath,
          pages,
          thumbnailUrl: pages[0]?.imageUrl || '',
          sizeBytes: file.size,
          status: 'published'
        });

        if (onSuccess) {
          onSuccess();
        }
      } catch (err: unknown) {
        console.error('PDF conversion failed:', err);
        setError(err instanceof Error ? err.message : 'Failed to convert PDF document. Please try another file.');
      } finally {
        setIsConverting(false);
        setProgress(null);
      }
    },
    [onCreateFlipbook, onSuccess, maxSizeBytes]
  );

  const clearError = useCallback(() => setError(null), []);

  return {
    isConverting,
    progress,
    error,
    clearError,
    uploadAndConvert
  };
}
