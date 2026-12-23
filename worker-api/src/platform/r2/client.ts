import type { AppConfig } from '../../config/env';
import { R2Presigner } from './presign';

export class R2Client {
  private readonly bucket: R2Bucket | undefined;
  readonly presigner: R2Presigner;
  readonly bucketName: string;

  constructor(bucket: R2Bucket | undefined, cfg: AppConfig) {
    this.bucket = bucket;
    this.bucketName = cfg.r2BucketName;
    this.presigner = new R2Presigner(cfg);
  }

  hasBucket(): boolean {
    return Boolean(this.bucket);
  }

  isPresignConfigured(): boolean {
    return this.presigner.isConfigured();
  }

  publicUrl(key: string): string {
    return this.presigner.publicUrl(key);
  }

  async putObject(
    key: string,
    body: ReadableStream | ArrayBuffer | ArrayBufferView | string | Blob,
    contentType: string
  ): Promise<void> {
    if (!this.bucket) throw new Error('R2_BUCKET binding is not configured');
    await this.bucket.put(key, body, {
      httpMetadata: { contentType }
    });
  }

  async getObject(key: string): Promise<R2ObjectBody | null> {
    if (!this.bucket) throw new Error('R2_BUCKET binding is not configured');
    return this.bucket.get(key);
  }

  async getObjectRange(key: string, rangeHeader: string): Promise<R2ObjectBody | null> {
    if (!this.bucket) throw new Error('R2_BUCKET binding is not configured');
    const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
    if (!match) return this.bucket.get(key);
    const startRaw = match[1];
    const endRaw = match[2];
    if (startRaw && endRaw) {
      const offset = Number.parseInt(startRaw, 10);
      const end = Number.parseInt(endRaw, 10);
      if (Number.isFinite(offset) && Number.isFinite(end) && end >= offset) {
        return this.bucket.get(key, { range: { offset, length: end - offset + 1 } });
      }
    } else if (startRaw) {
      const offset = Number.parseInt(startRaw, 10);
      if (Number.isFinite(offset)) {
        return this.bucket.get(key, { range: { offset } });
      }
    } else if (endRaw) {
      const suffix = Number.parseInt(endRaw, 10);
      if (Number.isFinite(suffix) && suffix > 0) {
        return this.bucket.get(key, { range: { suffix } });
      }
    }
    return this.bucket.get(key);
  }

  async headObject(key: string): Promise<R2Object | null> {
    if (!this.bucket) throw new Error('R2_BUCKET binding is not configured');
    return this.bucket.head(key);
  }

  async deleteObject(key: string): Promise<void> {
    if (!this.bucket) throw new Error('R2_BUCKET binding is not configured');
    await this.bucket.delete(key);
  }

  async deleteObjects(keys: string[]): Promise<void> {
    if (!this.bucket || keys.length === 0) return;
    const chunkSize = 1000;
    for (let i = 0; i < keys.length; i += chunkSize) {
      await this.bucket.delete(keys.slice(i, i + chunkSize));
    }
  }

  async deletePrefix(prefix: string): Promise<number> {
    if (!this.bucket || !prefix) return 0;
    let cursor: string | undefined;
    let deleted = 0;
    do {
      const listed = await this.bucket.list({ prefix, cursor, limit: 1000 });
      const keys = listed.objects.map((o) => o.key);
      if (keys.length > 0) {
        await this.bucket.delete(keys);
        deleted += keys.length;
      }
      cursor = listed.truncated ? listed.cursor : undefined;
    } while (cursor);
    return deleted;
  }

  presignPutObject(key: string, contentType: string, sizeBytes: number, ttlSeconds = 900): Promise<string> {
    return this.presigner.presignPutObject(key, contentType, sizeBytes, ttlSeconds);
  }

  presignGetObject(key: string, ttlSeconds = 900): Promise<string> {
    return this.presigner.presignGetObject(key, ttlSeconds);
  }
}
