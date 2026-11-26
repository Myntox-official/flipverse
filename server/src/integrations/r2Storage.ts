import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { getServerEnv } from '../config/env.js';
import { UPLOADS_DIR } from '../db/client.js';
import { logger } from '../lib/logger.js';
import { getSignatureKey, signS3Request } from '../lib/sigV4.js';

if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

export interface UploadResult {
  url: string;
  key: string;
  size: number;
  storageProvider: 'cloudflare-r2' | 'local';
}

export function getR2Config() {
  const env = getServerEnv();
  if (!env.r2AccountId || !env.r2AccessKeyId || !env.r2SecretAccessKey || !env.r2BucketName) {
    return null;
  }
  return {
    accountId: env.r2AccountId,
    accessKeyId: env.r2AccessKeyId,
    secretAccessKey: env.r2SecretAccessKey,
    bucketName: env.r2BucketName,
    host: `${env.r2AccountId}.r2.cloudflarestorage.com`,
    region: env.r2Region,
    service: 's3',
    publicBaseUrl: env.r2PublicUrl
  };
}

export function isCloudflareR2Configured(): boolean {
  return Boolean(getR2Config());
}

export async function uploadFile(
  buffer: Buffer,
  originalFilename: string,
  mimeType = 'application/octet-stream',
  folder = 'flipbooks'
): Promise<UploadResult> {
  const ext =
    path.extname(originalFilename).toLowerCase() ||
    (mimeType === 'image/jpeg' ? '.jpg' : mimeType === 'image/png' ? '.png' : '');
  const uniqueName = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`;
  const cleanFolder = folder.replace(/^\/+|\/+$/g, '');
  const key = cleanFolder ? `${cleanFolder}/${uniqueName}` : uniqueName;

  const r2 = getR2Config();
  if (r2) {
    try {
      const canonicalUri = `/${r2.bucketName}/${key}`;
      const signed = signS3Request({
        method: 'PUT',
        path: canonicalUri,
        host: r2.host,
        region: r2.region,
        service: r2.service,
        accessKeyId: r2.accessKeyId,
        secretAccessKey: r2.secretAccessKey,
        payload: buffer,
        extraHeaders: { 'content-type': mimeType }
      });

      const response = await fetch(`https://${r2.host}${canonicalUri}`, {
        method: 'PUT',
        headers: signed.headers,
        body: new Uint8Array(buffer),
        signal: AbortSignal.timeout(15000)
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Cloudflare R2 upload failed [${response.status}]: ${errorText}`);
      }

      return {
        url: `/api/assets/r2/${encodeURIComponent(key)}`,
        key,
        size: buffer.length,
        storageProvider: 'cloudflare-r2'
      };
    } catch (err: unknown) {
      logger.warn('r2Storage', 'Cloudflare R2 upload failed, falling back to local storage', {
        error: err instanceof Error ? err.message : String(err)
      });
    }
  }

  const localFilePath = path.join(UPLOADS_DIR, key);
  const localDir = path.dirname(localFilePath);
  if (!fs.existsSync(localDir)) {
    await fs.promises.mkdir(localDir, { recursive: true });
  }
  await fs.promises.writeFile(localFilePath, buffer);

  return {
    url: `/uploads/${key}`,
    key,
    size: buffer.length,
    storageProvider: 'local'
  };
}

export async function uploadBase64Image(
  dataUrl: string,
  filename: string,
  folder = 'flipbooks'
): Promise<UploadResult> {
  let mimeType = 'image/png';
  let base64Data = dataUrl;

  const matches = dataUrl.match(/^data:([^;]+);base64,(.+)$/s);
  if (matches) {
    mimeType = matches[1];
    base64Data = matches[2];
  } else if (dataUrl.includes(';base64,')) {
    const parts = dataUrl.split(';base64,');
    mimeType = parts[0].replace(/^data:/, '');
    base64Data = parts[1];
  } else {
    const ext = path.extname(filename).toLowerCase();
    if (ext === '.jpg' || ext === '.jpeg') mimeType = 'image/jpeg';
    else if (ext === '.webp') mimeType = 'image/webp';
    else if (ext === '.svg') mimeType = 'image/svg+xml';
    else if (ext === '.gif') mimeType = 'image/gif';
    else if (ext === '.png') mimeType = 'image/png';
  }

  return uploadFile(Buffer.from(base64Data.trim(), 'base64'), filename, mimeType, folder);
}

export async function getFile(key: string): Promise<Buffer | null> {
  const cleanKey = key.replace(/^\/+/, '').replace(/^uploads\/+/, '');
  const r2 = getR2Config();

  if (r2) {
    try {
      const canonicalUri = `/${r2.bucketName}/${cleanKey}`;
      const signed = signS3Request({
        method: 'GET',
        path: canonicalUri,
        host: r2.host,
        region: r2.region,
        service: r2.service,
        accessKeyId: r2.accessKeyId,
        secretAccessKey: r2.secretAccessKey,
        payload: Buffer.alloc(0)
      });

      const response = await fetch(`https://${r2.host}${canonicalUri}`, {
        method: 'GET',
        headers: signed.headers,
        signal: AbortSignal.timeout(15000)
      });

      if (response.status === 404) return null;
      if (!response.ok) {
        throw new Error(`Cloudflare R2 getFile failed [${response.status}]`);
      }
      return Buffer.from(await response.arrayBuffer());
    } catch (err: unknown) {
      logger.warn('r2Storage', 'Cloudflare R2 getFile failed, falling back to local storage', {
        error: err instanceof Error ? err.message : String(err)
      });
    }
  }

  const candidatePaths = [
    path.join(UPLOADS_DIR, cleanKey),
    path.join(UPLOADS_DIR, path.basename(cleanKey)),
    path.resolve(cleanKey)
  ];

  for (const candidatePath of candidatePaths) {
    if (fs.existsSync(candidatePath) && fs.statSync(candidatePath).isFile()) {
      return await fs.promises.readFile(candidatePath);
    }
  }

  return null;
}

export async function deleteFile(key: string): Promise<boolean> {
  const cleanKey = key.replace(/^\/+/, '').replace(/^uploads\/+/, '');
  let r2Deleted = false;
  let localDeleted = false;

  const r2 = getR2Config();
  if (r2) {
    try {
      const canonicalUri = `/${r2.bucketName}/${cleanKey}`;
      const signed = signS3Request({
        method: 'DELETE',
        path: canonicalUri,
        host: r2.host,
        region: r2.region,
        service: r2.service,
        accessKeyId: r2.accessKeyId,
        secretAccessKey: r2.secretAccessKey,
        payload: Buffer.alloc(0)
      });

      const response = await fetch(`https://${r2.host}${canonicalUri}`, {
        method: 'DELETE',
        headers: signed.headers,
        signal: AbortSignal.timeout(10000)
      });
      if (response.status === 204 || response.status === 200 || response.ok) {
        r2Deleted = true;
      }
    } catch (err: unknown) {
      logger.warn('r2Storage', 'Cloudflare R2 delete failed', {
        error: err instanceof Error ? err.message : String(err)
      });
    }
  }

  const candidatePaths = [
    path.join(UPLOADS_DIR, cleanKey),
    path.join(UPLOADS_DIR, path.basename(cleanKey))
  ];
  for (const candidatePath of candidatePaths) {
    if (fs.existsSync(candidatePath) && fs.statSync(candidatePath).isFile()) {
      try {
        await fs.promises.unlink(candidatePath);
        localDeleted = true;
      } catch (err: unknown) {
        logger.warn('r2Storage', 'Failed to unlink local file', {
          candidatePath,
          error: err instanceof Error ? err.message : String(err)
        });
      }
    }
  }

  return r2Deleted || localDeleted || true;
}

export function createPresignedPutUrl(
  key: string,
  contentType = 'application/pdf',
  expiresInSeconds = 900,
  now = new Date()
): { uploadUrl: string; key: string; publicUrl: string; expiresIn: number } | null {
  const r2 = getR2Config();
  if (!r2) return null;

  const cleanKey = key.replace(/^\/+/, '');
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const credentialScope = `${dateStamp}/${r2.region}/${r2.service}/aws4_request`;
  const canonicalUri = `/${r2.bucketName}/${cleanKey}`;

  const queryParams = new URLSearchParams({
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${r2.accessKeyId}/${credentialScope}`,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': String(Math.max(60, Math.min(expiresInSeconds, 3600))),
    'X-Amz-SignedHeaders': 'content-type;host'
  });
  queryParams.sort();
  const canonicalQueryString = queryParams.toString();

  const canonicalHeaders = `content-type:${contentType}\nhost:${r2.host}\n`;
  const signedHeaders = 'content-type;host';
  const canonicalRequest = [
    'PUT',
    canonicalUri,
    canonicalQueryString,
    canonicalHeaders,
    signedHeaders,
    'UNSIGNED-PAYLOAD'
  ].join('\n');

  const canonicalRequestHash = crypto.createHash('sha256').update(canonicalRequest).digest('hex');
  const stringToSign = `AWS4-HMAC-SHA256\n${amzDate}\n${credentialScope}\n${canonicalRequestHash}`;
  const signingKey = getSignatureKey(r2.secretAccessKey, dateStamp, r2.region, r2.service);
  const signature = crypto.createHmac('sha256', signingKey).update(stringToSign).digest('hex');

  const uploadUrl = `https://${r2.host}${canonicalUri}?${canonicalQueryString}&X-Amz-Signature=${signature}`;
  const publicUrl = r2.publicBaseUrl ? `${r2.publicBaseUrl}/${cleanKey}` : uploadUrl.split('?')[0];

  return { uploadUrl, key: cleanKey, publicUrl, expiresIn: expiresInSeconds };
}

export function createPresignedGetUrl(
  key: string,
  expiresInSeconds = 300,
  now = new Date()
): string | null {
  const r2 = getR2Config();
  if (!r2) return null;

  const cleanKey = key.replace(/^\/+/, '');
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const credentialScope = `${dateStamp}/${r2.region}/${r2.service}/aws4_request`;
  const canonicalUri = `/${r2.bucketName}/${cleanKey}`;

  const queryParams = new URLSearchParams({
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${r2.accessKeyId}/${credentialScope}`,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': String(Math.max(60, Math.min(expiresInSeconds, 900))),
    'X-Amz-SignedHeaders': 'host'
  });
  queryParams.sort();
  const canonicalQueryString = queryParams.toString();

  const canonicalHeaders = `host:${r2.host}\n`;
  const signedHeaders = 'host';
  const canonicalRequest = [
    'GET',
    canonicalUri,
    canonicalQueryString,
    canonicalHeaders,
    signedHeaders,
    'UNSIGNED-PAYLOAD'
  ].join('\n');

  const canonicalRequestHash = crypto.createHash('sha256').update(canonicalRequest).digest('hex');
  const stringToSign = `AWS4-HMAC-SHA256\n${amzDate}\n${credentialScope}\n${canonicalRequestHash}`;
  const signingKey = getSignatureKey(r2.secretAccessKey, dateStamp, r2.region, r2.service);
  const signature = crypto.createHmac('sha256', signingKey).update(stringToSign).digest('hex');

  return `https://${r2.host}${canonicalUri}?${canonicalQueryString}&X-Amz-Signature=${signature}`;
}
