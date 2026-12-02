export interface ApiEnvelope<T> {
  data?: T;
  error?: string;
  code?: string;
}

export interface PrivacyExportJob {
  id: string;
  userId: string;
  workspaceId?: string | null;
  status: 'pending' | 'processing' | 'completed' | 'failed' | 'expired';
  objectKey?: string | null;
  fileBytes: number;
  checksumSha256?: string | null;
  errorMessage?: string | null;
  downloadUrl?: string;
  expiresAt?: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt?: string | null;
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
