export interface FileValidationResult {
  valid: boolean;
  isValid: boolean;
  error?: string;
  file?: File;
}

export function validatePdfFile(file: File, maxMb = 100): FileValidationResult {
  if (!file) {
    return { valid: false, isValid: false, error: 'No file provided.' };
  }

  const isPdfType = file.type === 'application/pdf';
  const hasPdfExtension = file.name.toLowerCase().endsWith('.pdf');

  if (!isPdfType && !hasPdfExtension) {
    return {
      valid: false,
      isValid: false,
      error: 'Invalid file format. Please upload a standard PDF document (.pdf).'
    };
  }

  const maxSizeBytes = maxMb * 1024 * 1024;
  if (file.size > maxSizeBytes) {
    return {
      valid: false,
      isValid: false,
      error: `File size exceeds the ${maxMb} MB limit. Your file is ${(file.size / (1024 * 1024)).toFixed(1)} MB.`
    };
  }

  if (file.size === 0) {
    return {
      valid: false,
      isValid: false,
      error: 'The uploaded PDF file is empty (0 bytes).'
    };
  }

  return { valid: true, isValid: true, file };
}
