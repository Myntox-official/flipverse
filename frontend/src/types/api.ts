export interface ApiEnvelope<T> {
  data?: T;
  error?: string;
  code?: string;
}

export interface PresignedUploadResponse {
  flipbookId: string;
  r2Key: string;
  presigned: {
    uploadUrl: string;
    key: string;
    publicUrl: string;
    expiresIn: number;
  } | null;
  fallbackUploadEndpoint: string;
}

export interface ConversionJobStatus {
  id: string;
  flipbookId: string;
  status: 'queued' | 'processing' | 'completed' | 'failed';
  progress: number;
  pageCount?: number;
  manifestUrl?: string;
  errorMessage?: string;
}
