import 'dotenv/config';
import dotenv from 'dotenv';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { Worker, Job } from 'bullmq';
import { Pool } from 'pg';
import sharp from 'sharp';

const execFileAsync = promisify(execFile);

interface PdfJobPayload {
  jobId: string;
  flipbookId: string;
  orgId?: string;
  r2_prefix?: string;
  r2SourceUrl: string;
  r2SourceKey: string;
}

function normalizeR2Prefix(rawPrefix: string | undefined, orgId: string | undefined, bookId: string): string {
  const trimmed = (rawPrefix || '').trim().replace(/^\/+/, '');
  if (trimmed && !trimmed.includes('..') && /^[a-zA-Z0-9/_-]+$/.test(trimmed)) {
    return trimmed.endsWith('/') ? trimmed : `${trimmed}/`;
  }
  const safeOrg = (orgId || 'public').replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeBook = bookId.replace(/[^a-zA-Z0-9_-]/g, '_');
  return `${safeOrg}/${safeBook}/`;
}

function buildOrgBookKey(orgId: string | undefined, bookId: string, subPath: string, r2Prefix?: string): string {
  const prefix = normalizeR2Prefix(r2Prefix, orgId, bookId);
  return `${prefix}${subPath.replace(/^\/+/, '')}`;
}

async function signAndPutR2(key: string, body: Buffer, contentType: string): Promise<string> {
  const accountId = process.env.R2_ACCOUNT_ID;
  const accessKeyId = process.env.R2_ACCESS_KEY_ID;
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
  const bucketName = process.env.R2_BUCKET_NAME;
  const publicBase = (process.env.R2_PUBLIC_URL || '').replace(/\/$/, '');

  if (!accountId || !accessKeyId || !secretAccessKey || !bucketName) {
    throw new Error('R2 credentials missing in worker-pdf environment.');
  }

  const host = `${accountId}.r2.cloudflarestorage.com`;
  const region = 'auto';
  const service = 's3';
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = crypto.createHash('sha256').update(body).digest('hex');
  const canonicalUri = `/${bucketName}/${key}`;
  const canonicalHeaders = `content-type:${contentType}\nhost:${host}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${amzDate}\n`;
  const signedHeaders = 'content-type;host;x-amz-content-sha256;x-amz-date';
  const canonicalRequest = `PUT\n${canonicalUri}\n\n${canonicalHeaders}\n${signedHeaders}\n${payloadHash}`;
  const scope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = `AWS4-HMAC-SHA256\n${amzDate}\n${scope}\n${crypto.createHash('sha256').update(canonicalRequest).digest('hex')}`;

  const kDate = crypto.createHmac('sha256', `AWS4${secretAccessKey}`).update(dateStamp).digest();
  const kRegion = crypto.createHmac('sha256', kDate).update(region).digest();
  const kService = crypto.createHmac('sha256', kRegion).update(service).digest();
  const kSigning = crypto.createHmac('sha256', kService).update('aws4_request').digest();
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex');

  const res = await fetch(`https://${host}${canonicalUri}`, {
    method: 'PUT',
    headers: {
      'Content-Type': contentType,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate,
      Authorization: `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`
    },
    body: new Uint8Array(body),
    signal: AbortSignal.timeout(15000)
  });

  if (!res.ok) {
    throw new Error(`R2 upload failed [${res.status}] for ${key}`);
  }
  return publicBase ? `${publicBase}/${key}` : `https://${host}${canonicalUri}`;
}

async function generateEmbedding(text: string): Promise<number[] | null> {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  const apiToken = process.env.CLOUDFLARE_API_TOKEN;
  if (!accountId || !apiToken || !text.trim()) return null;

  const res = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/@cf/baai/bge-base-en-v1.5`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: [text.slice(0, 2000)] }),
      signal: AbortSignal.timeout(10000)
    }
  );
  if (!res.ok) return null;
  const data = (await res.json()) as { result?: { data?: number[][] } };
  return data?.result?.data?.[0] || null;
}

dotenv.config({ path: path.resolve(process.cwd(), '../.env.local') });
const pgPool = process.env.DATABASE_URL ? new Pool({ connectionString: process.env.DATABASE_URL }) : null;

const ALLOWED_PATCH_TABLES = new Set(['conversion_jobs', 'flipbooks']);

async function pgPatchById(table: string, id: string, body: Record<string, unknown>): Promise<void> {
  if (!pgPool) return;
  if (!ALLOWED_PATCH_TABLES.has(table)) {
    throw new Error(`Unsupported target table for pgPatchById: ${table}`);
  }
  const entries = Object.entries(body).filter(([col]) => /^[a-z_][a-z0-9_]*$/.test(col));
  if (entries.length === 0) return;
  const setSql = entries.map(([col], idx) => `${col} = $${idx + 1}`).join(', ');
  const values = entries.map(([, val]) => val);
  await pgPool.query(`UPDATE public.${table} SET ${setSql} WHERE id = $${values.length + 1}`, [...values, id]);
}

async function pgInsertBookChunks(
  rows: Array<{
    flipbook_id: string;
    org_id: string | null;
    page_number: number;
    chunk_index: number;
    content: string;
    embedding: string | null;
  }>
): Promise<void> {
  if (!pgPool || rows.length === 0) return;
  const values: unknown[] = [];
  const tuples = rows.map((row, idx) => {
    const base = idx * 6;
    values.push(
      row.flipbook_id,
      row.org_id,
      row.page_number,
      row.chunk_index,
      row.content,
      row.embedding
    );
    return `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}::vector)`;
  });
  await pgPool.query(
    `INSERT INTO public.book_chunks (flipbook_id, org_id, page_number, chunk_index, content, embedding)
     VALUES ${tuples.join(', ')}`,
    values
  );
}

const MAX_PDF_BYTES = 100 * 1024 * 1024;
const MAX_PDF_PAGES = 500;

function validatePdfSourceUrl(rawUrl: string): URL {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:' && (process.env.NODE_ENV === 'production' || parsed.protocol !== 'http:')) {
    throw new Error('Blocked unsafe PDF source protocol');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Blocked PDF URL with embedded credentials');
  }
  const host = parsed.hostname.toLowerCase();
  const allowedHosts = new Set<string>();
  if (process.env.R2_ACCOUNT_ID) {
    allowedHosts.add(`${process.env.R2_ACCOUNT_ID.toLowerCase()}.r2.cloudflarestorage.com`);
  }
  if (process.env.R2_PUBLIC_URL) {
    try {
      allowedHosts.add(new URL(process.env.R2_PUBLIC_URL).hostname.toLowerCase());
    } catch {
      // ignore invalid optional env URL
    }
  }
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host.startsWith('169.254.') ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    host.endsWith('.internal') ||
    host.endsWith('.local')
  ) {
    throw new Error(`Blocked internal PDF source host: ${host}`);
  }
  if (allowedHosts.size > 0 && !allowedHosts.has(host)) {
    throw new Error(`Untrusted PDF source host: ${host}`);
  }
  return parsed;
}

export async function processPdfJob(job: Job<PdfJobPayload>): Promise<void> {
  const { jobId, flipbookId, orgId, r2_prefix: r2Prefix, r2SourceUrl } = job.data;
  const effectivePrefix = normalizeR2Prefix(r2Prefix, orgId, flipbookId);
  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), `fv-${flipbookId}-`));

  try {
    await pgPatchById('conversion_jobs', jobId, { status: 'processing', progress: 10 });

    const validatedSource = validatePdfSourceUrl(r2SourceUrl);
    const pdfRes = await fetch(validatedSource.toString(), { redirect: 'error', signal: AbortSignal.timeout(30000) });
    if (!pdfRes.ok) throw new Error(`Failed to fetch source PDF [${pdfRes.status}]`);
    const contentLength = Number(pdfRes.headers.get('content-length') || 0);
    if (contentLength > MAX_PDF_BYTES) {
      throw new Error(`Source PDF exceeds ${MAX_PDF_BYTES} byte limit`);
    }
    const pdfPath = path.join(tmpDir, 'source.pdf');
    if (!pdfRes.body) throw new Error('Source PDF response body is empty');
    const reader = pdfRes.body.getReader();
    const fileStream = fs.createWriteStream(pdfPath);
    let totalBytes = 0;
    let headerChecked = false;
    let headerBuf = Buffer.alloc(0);
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = Buffer.from(value);
        totalBytes += chunk.byteLength;
        if (totalBytes > MAX_PDF_BYTES) {
          throw new Error(`Source PDF exceeds ${MAX_PDF_BYTES} byte limit`);
        }
        if (!headerChecked) {
          headerBuf = Buffer.concat([headerBuf, chunk]);
          if (headerBuf.byteLength >= 5) {
            if (headerBuf.subarray(0, 5).toString('ascii') !== '%PDF-') {
              throw new Error('Downloaded file is not a valid PDF document');
            }
            headerChecked = true;
            headerBuf = Buffer.alloc(0);
          }
        }
        if (!fileStream.write(chunk)) {
          await new Promise<void>((resolve) => fileStream.once('drain', resolve));
        }
      }
      if (totalBytes === 0 || !headerChecked) {
        throw new Error(`Downloaded PDF size invalid (${totalBytes} bytes)`);
      }
    } finally {
      await new Promise<void>((resolve, reject) => {
        fileStream.end((err?: Error | null) => (err ? reject(err) : resolve()));
      });
    }

    const pagePrefix = path.join(tmpDir, 'page');
    await execFileAsync('pdftoppm', ['-png', '-r', '150', '-f', '1', '-l', String(MAX_PDF_PAGES), pdfPath, pagePrefix], {
      timeout: 120_000,
      maxBuffer: 10 * 1024 * 1024
    });

    const pngFiles = (await fs.promises.readdir(tmpDir))
      .filter((f) => f.startsWith('page-') && f.endsWith('.png'))
      .sort();

    let pageTexts: string[] = [];
    try {
      const { stdout } = await execFileAsync('pdftotext', ['-f', '1', '-l', String(MAX_PDF_PAGES), pdfPath, '-'], {
        timeout: 60_000,
        maxBuffer: 25 * 1024 * 1024
      });
      pageTexts = stdout.split('\f');
    } catch {
      pageTexts = [];
    }

    const manifestPages: Array<{ pageNumber: number; lowResUrl: string; highResUrl: string; width: number; height: number }> = [];
    const chunkRows: Array<{
      flipbook_id: string;
      org_id: string | null;
      page_number: number;
      chunk_index: number;
      content: string;
      embedding: string | null;
    }> = [];
    let coverUrl = '';

    const PAGE_CONCURRENCY = 4;
    let completedPages = 0;
    let lastReportedProgress = 15;
    let pageCursor = 0;
    const manifestSlots: Array<{ pageNumber: number; lowResUrl: string; highResUrl: string; width: number; height: number } | undefined> =
      new Array(pngFiles.length);
    const chunkSlots: Array<{
      flipbook_id: string;
      org_id: string | null;
      page_number: number;
      chunk_index: number;
      content: string;
      embedding: string | null;
    } | undefined> = new Array(pngFiles.length);

    async function processPageWorker(): Promise<void> {
      while (pageCursor < pngFiles.length) {
        const i = pageCursor++;
        const pageNumber = i + 1;
        const padded = String(pageNumber).padStart(3, '0');
        const rawBuf = await fs.promises.readFile(path.join(tmpDir, pngFiles[i]));
        const baseImage = sharp(rawBuf);
        const meta = await baseImage.metadata();

        const [lowBuf, highBuf] = await Promise.all([
          baseImage.clone().resize({ width: 640, withoutEnlargement: true }).webp({ quality: 75 }).toBuffer(),
          baseImage.clone().resize({ width: 1600, withoutEnlargement: true }).webp({ quality: 88 }).toBuffer()
        ]);

        const uploadTasks: Array<Promise<string>> = [
          signAndPutR2(buildOrgBookKey(orgId, flipbookId, `pages/low/${padded}.webp`, effectivePrefix), lowBuf, 'image/webp'),
          signAndPutR2(buildOrgBookKey(orgId, flipbookId, `pages/high/${padded}.webp`, effectivePrefix), highBuf, 'image/webp')
        ];
        if (pageNumber === 1) {
          uploadTasks.push(
            signAndPutR2(buildOrgBookKey(orgId, flipbookId, 'cover.webp', effectivePrefix), lowBuf, 'image/webp')
          );
        }

        const pageText = (pageTexts[i] || '').trim();
        const embeddingTask = pageText ? generateEmbedding(pageText) : Promise.resolve(null);
        const [uploaded, embedding] = await Promise.all([Promise.all(uploadTasks), embeddingTask]);

        const [lowUrl, highUrl, maybeCover] = uploaded;
        if (pageNumber === 1 && maybeCover) {
          coverUrl = maybeCover;
        }

        manifestSlots[i] = {
          pageNumber,
          lowResUrl: lowUrl,
          highResUrl: highUrl,
          width: meta.width || 800,
          height: meta.height || 1100
        };

        if (pageText) {
          chunkSlots[i] = {
            flipbook_id: flipbookId,
            org_id: orgId || null,
            page_number: pageNumber,
            chunk_index: 0,
            content: pageText.slice(0, 4000),
            embedding: embedding ? `[${embedding.join(',')}]` : null
          };
        }

        completedPages += 1;
        const progress = Math.round(15 + (completedPages / pngFiles.length) * 80);
        if (progress >= lastReportedProgress + 5 || completedPages === pngFiles.length) {
          lastReportedProgress = progress;
          await job.updateProgress(progress);
        }
      }
    }

    const pageWorkers = Array.from(
      { length: Math.min(PAGE_CONCURRENCY, pngFiles.length) },
      () => processPageWorker()
    );
    await Promise.all(pageWorkers);

    for (const entry of manifestSlots) {
      if (entry) manifestPages.push(entry);
    }
    for (const row of chunkSlots) {
      if (row) chunkRows.push(row);
    }

    if (chunkRows.length > 0) {
      await pgInsertBookChunks(chunkRows);
    }

    const manifest = {
      flipbookId,
      orgId,
      pageCount: manifestPages.length,
      coverUrl,
      pages: manifestPages,
      generatedAt: new Date().toISOString()
    };

    const manifestUrl = await signAndPutR2(
      buildOrgBookKey(orgId, flipbookId, 'manifest.json', effectivePrefix),
      Buffer.from(JSON.stringify(manifest), 'utf8'),
      'application/json'
    );

    await pgPatchById('flipbooks', flipbookId, {
      manifest_url: manifestUrl,
      thumbnail_url: coverUrl,
      r2_prefix: effectivePrefix,
      processing_status: 'ready'
    });
    await pgPatchById('conversion_jobs', jobId, {
      status: 'completed',
      progress: 100
    });
  } catch (err: unknown) {
    await pgPatchById('conversion_jobs', jobId, {
      status: 'failed',
      error: err instanceof Error ? err.message : 'PDF conversion failed'
    });
    throw err;
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true });
  }
}

const redisUrl = process.env.REDIS_URL || 'redis://127.0.0.1:6379';
const worker = new Worker<PdfJobPayload>('pdf-conversion', processPdfJob, {
  connection: { url: redisUrl },
  concurrency: Number(process.env.WORKER_CONCURRENCY || 2)
});

worker.on('completed', (job) => console.info(`[worker-pdf] Completed job ${job.id}`));
worker.on('failed', (job, err) => console.error(`[worker-pdf] Failed job ${job?.id}:`, err.message));
