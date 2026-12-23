import { badRequest, internalError, serviceUnavailable } from '../apperr/error';
import { MediaStatuses, type MediaObject } from '../domain/media';
import type { PgExecutor } from '../platform/postgres/tx';
import type { R2Client } from '../platform/r2/client';
import { buildTenantObjectKey, sanitizeKey } from '../platform/r2/keys';
import { MAX_PRESIGNED_UPLOAD_BYTES, validateUploadSpec } from '../platform/r2/presign';
import { MediaRepo } from '../repository/mediaRepo';

export interface PresignUploadResult {
  mediaId: string;
  objectKey: string;
  uploadUrl: string;
  expiresIn: number;
  maxBytes: number;
}

export class StorageService {
  private readonly r2: R2Client;
  private readonly media: MediaRepo;

  constructor(r2: R2Client, media: MediaRepo) {
    this.r2 = r2;
    this.media = media;
  }

  async initPresignedUpload(
    db: PgExecutor,
    params: {
      workspaceId: string;
      userId: string;
      category: string;
      contentType: string;
      sizeBytes: number;
    }
  ): Promise<PresignUploadResult> {
    const ext = validateUploadSpec(params.contentType, params.sizeBytes);
    const key = buildTenantObjectKey(params.workspaceId, params.category, ext);
    const obj = await this.media.createPending(db, {
      workspaceId: params.workspaceId,
      uploadedBy: params.userId,
      objectKey: key,
      contentType: params.contentType,
      sizeBytes: params.sizeBytes
    });

    const ttlSeconds = 600;
    let uploadUrl = '';
    if (this.r2.isPresignConfigured()) {
      try {
        uploadUrl = await this.r2.presignPutObject(key, params.contentType, params.sizeBytes, ttlSeconds);
      } catch (err) {
        throw internalError('Failed to sign R2 upload URL.', err);
      }
    }

    return {
      mediaId: obj.id,
      objectKey: key,
      uploadUrl,
      expiresIn: ttlSeconds,
      maxBytes: MAX_PRESIGNED_UPLOAD_BYTES
    };
  }

  async confirmUpload(db: PgExecutor, workspaceId: string, mediaId: string): Promise<MediaObject> {
    const obj = await this.media.getById(db, workspaceId, mediaId);
    const cleanKey = sanitizeKey(obj.objectKey);
    const expectedPrefix = `tenants/${workspaceId}/`;
    if (!cleanKey.startsWith(expectedPrefix)) {
      throw badRequest('Object key does not belong to the active workspace.');
    }
    let verifiedSize = obj.sizeBytes;
    if (this.r2.hasBucket()) {
      const head = await this.r2.headObject(cleanKey);
      if (!head) {
        throw badRequest('Uploaded object not found in R2 storage.');
      }
      if (head.size > MAX_PRESIGNED_UPLOAD_BYTES) {
        await this.r2.deleteObject(cleanKey);
        throw badRequest('Uploaded object exceeds maximum allowed size.');
      }
      verifiedSize = head.size;
    }
    await this.media.markActive(db, obj.id, verifiedSize);
    return {
      ...obj,
      status: MediaStatuses.Active,
      sizeBytes: verifiedSize
    };
  }

  async presignDownload(db: PgExecutor, workspaceId: string, mediaId: string): Promise<string> {
    const obj = await this.media.getById(db, workspaceId, mediaId);
    if (!this.r2.isPresignConfigured()) {
      throw serviceUnavailable('Cloudflare R2 is not configured.');
    }
    try {
      return await this.r2.presignGetObject(sanitizeKey(obj.objectKey), 300);
    } catch (err) {
      throw internalError('Failed to sign download URL.', err);
    }
  }

  async deleteMedia(db: PgExecutor, workspaceId: string, mediaId: string): Promise<void> {
    const obj = await this.media.getById(db, workspaceId, mediaId);
    await this.media.markDeleted(db, workspaceId, mediaId);
    if (this.r2.hasBucket()) {
      await this.r2.deleteObject(sanitizeKey(obj.objectKey)).catch(() => undefined);
    }
  }
}
