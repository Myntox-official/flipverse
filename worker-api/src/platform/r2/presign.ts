import { AwsClient } from 'aws4fetch';
import { validationError } from '../../apperr/error';
import { isR2PresignConfigured, type AppConfig } from '../../config/env';

export const MAX_PRESIGNED_UPLOAD_BYTES = 100 * 1024 * 1024;

const ALLOWED_MIME_TYPES: Record<string, string> = {
  'application/pdf': '.pdf',
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp'
};

export function validateUploadSpec(contentType: string, sizeBytes: number): string {
  const ext = ALLOWED_MIME_TYPES[contentType];
  if (!ext) {
    throw validationError('Unsupported file content type.', [
      {
        field: 'contentType',
        message: 'allowed types: application/pdf, image/png, image/jpeg, image/webp'
      }
    ]);
  }
  if (!Number.isFinite(sizeBytes) || sizeBytes < 0 || sizeBytes > MAX_PRESIGNED_UPLOAD_BYTES) {
    throw validationError('File size exceeds allowed limit.', [
      {
        field: 'sizeBytes',
        message: `must be between 0 and ${MAX_PRESIGNED_UPLOAD_BYTES} bytes`
      }
    ]);
  }
  return ext;
}

export class R2Presigner {
  private readonly client: AwsClient | null;
  private readonly accountId: string;
  private readonly bucketName: string;
  private readonly publicBaseUrl: string;

  constructor(cfg: AppConfig) {
    this.accountId = cfg.r2AccountId;
    this.bucketName = cfg.r2BucketName;
    this.publicBaseUrl = cfg.r2PublicBaseUrl;
    this.client = isR2PresignConfigured(cfg)
      ? new AwsClient({
          accessKeyId: cfg.r2AccessKeyId,
          secretAccessKey: cfg.r2SecretAccessKey,
          service: 's3',
          region: cfg.r2Region || 'auto'
        })
      : null;
  }

  isConfigured(): boolean {
    return this.client !== null;
  }

  publicUrl(key: string): string {
    if (!this.publicBaseUrl) return '';
    return `${this.publicBaseUrl}/${key.replace(/^\/+/, '')}`;
  }

  private objectEndpoint(key: string, ttlSeconds: number): URL {
    const cleanKey = key.replace(/^\/+/, '');
    const encodedKey = cleanKey.split('/').map((s) => encodeURIComponent(s)).join('/');
    const url = new URL(
      `https://${this.accountId}.r2.cloudflarestorage.com/${encodeURIComponent(this.bucketName)}/${encodedKey}`
    );
    url.searchParams.set('X-Amz-Expires', String(Math.max(1, Math.min(604800, Math.floor(ttlSeconds)))));
    return url;
  }

  async presignPutObject(
    key: string,
    contentType: string,
    sizeBytes: number,
    ttlSeconds = 900
  ): Promise<string> {
    if (!this.client) {
      throw new Error('cloudflare R2 presigner is not configured');
    }
    const headers: Record<string, string> = {
      'Content-Type': contentType
    };
    if (sizeBytes > 0) {
      headers['Content-Length'] = String(sizeBytes);
    }
    const req = await this.client.sign(this.objectEndpoint(key, ttlSeconds).toString(), {
      method: 'PUT',
      headers,
      aws: { signQuery: true }
    });
    return req.url;
  }

  async presignGetObject(key: string, ttlSeconds = 900): Promise<string> {
    if (!this.client) {
      throw new Error('cloudflare R2 presigner is not configured');
    }
    const req = await this.client.sign(this.objectEndpoint(key, ttlSeconds).toString(), {
      method: 'GET',
      aws: { signQuery: true }
    });
    return req.url;
  }
}
