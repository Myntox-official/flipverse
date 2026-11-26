import 'dotenv/config';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { Worker, Job } from 'bullmq';
import sharp from 'sharp';

const execFileAsync = promisify(execFile);

interface PdfJobPayload {
  jobId: string;
  flipbookId: string;
  orgId?: string;
  r2SourceUrl: string;
  r2SourceKey: string;
}

function buildOrgBookKey(orgId: string | undefined, bookId: string, subPath: string): string {
  const safeOrg = (orgId || 'public').replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeBook = bookId.replace(/[^a-zA-Z0-9_-]/g, '_');
  return `${safeOrg}/${safeBook}/${subPath.replace(/^\/+/, '')}`;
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

async function supabasePatch(table: string, filter: string, body: Record<string, unknown>): Promise<void> {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return;
  await fetch(`${url.replace(/\/$/, '')}/rest/v1/${table}?${filter}`, {
    method: 'PATCH',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000)
  });
}

async function supabaseInsert(table: string, rows: unknown): Promise<void> {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return;
  await fetch(`${url.replace(/\/$/, '')}/rest/v1/${table}`, {
    method: 'POST',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(rows),
    signal: AbortSignal.timeout(10000)
  });
}

export async function processPdfJob(job: Job<PdfJobPayload>): Promise<void> {
  const { jobId, flipbookId, orgId, r2SourceUrl } = job.data;
  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), `fv-${flipbookId}-`));

  try {
    await supabasePatch('conversion_jobs', `id=eq.${jobId}`, { status: 'processing', progress: 10 });

    const pdfRes = await fetch(r2SourceUrl, { signal: AbortSignal.timeout(30000) });
    if (!pdfRes.ok) throw new Error(`Failed to fetch source PDF [${pdfRes.status}]`);
    const pdfPath = path.join(tmpDir, 'source.pdf');
    await fs.promises.writeFile(pdfPath, Buffer.from(await pdfRes.arrayBuffer()));

    const pagePrefix = path.join(tmpDir, 'page');
    await execFileAsync('pdftoppm', ['-png', '-r', '150', pdfPath, pagePrefix]);

    const pngFiles = (await fs.promises.readdir(tmpDir))
      .filter((f) => f.startsWith('page-') && f.endsWith('.png'))
      .sort();

    let pageTexts: string[] = [];
    try {
      const { stdout } = await execFileAsync('pdftotext', [pdfPath, '-']);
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

    for (let i = 0; i < pngFiles.length; i++) {
      const pageNumber = i + 1;
      const padded = String(pageNumber).padStart(3, '0');
      const rawBuf = await fs.promises.readFile(path.join(tmpDir, pngFiles[i]));
      const meta = await sharp(rawBuf).metadata();

      const lowBuf = await sharp(rawBuf).resize({ width: 640, withoutEnlargement: true }).webp({ quality: 75 }).toBuffer();
      const highBuf = await sharp(rawBuf).resize({ width: 1600, withoutEnlargement: true }).webp({ quality: 88 }).toBuffer();

      const lowUrl = await signAndPutR2(buildOrgBookKey(orgId, flipbookId, `pages/low/${padded}.webp`), lowBuf, 'image/webp');
      const highUrl = await signAndPutR2(buildOrgBookKey(orgId, flipbookId, `pages/high/${padded}.webp`), highBuf, 'image/webp');

      if (pageNumber === 1) {
        coverUrl = await signAndPutR2(buildOrgBookKey(orgId, flipbookId, 'cover.webp'), lowBuf, 'image/webp');
      }

      manifestPages.push({
        pageNumber,
        lowResUrl: lowUrl,
        highResUrl: highUrl,
        width: meta.width || 800,
        height: meta.height || 1100
      });

      const pageText = (pageTexts[i] || '').trim();
      if (pageText) {
        const embedding = await generateEmbedding(pageText);
        chunkRows.push({
          flipbook_id: flipbookId,
          org_id: orgId || null,
          page_number: pageNumber,
          chunk_index: 0,
          content: pageText.slice(0, 4000),
          embedding: embedding ? `[${embedding.join(',')}]` : null
        });
      }

      const progress = Math.round(15 + ((i + 1) / pngFiles.length) * 80);
      await job.updateProgress(progress);
    }

    if (chunkRows.length > 0) {
      await supabaseInsert('book_chunks', chunkRows);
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
      buildOrgBookKey(orgId, flipbookId, 'manifest.json'),
      Buffer.from(JSON.stringify(manifest), 'utf8'),
      'application/json'
    );

    await supabasePatch('flipbooks', `id=eq.${flipbookId}`, {
      manifest_url: manifestUrl,
      thumbnail_url: coverUrl,
      r2_prefix: buildOrgBookKey(orgId, flipbookId, ''),
      processing_status: 'ready'
    });
    await supabasePatch('conversion_jobs', `id=eq.${jobId}`, {
      status: 'completed',
      progress: 100,
      page_count: manifestPages.length
    });
  } catch (err: unknown) {
    await supabasePatch('conversion_jobs', `id=eq.${jobId}`, {
      status: 'failed',
      error_message: err instanceof Error ? err.message : 'PDF conversion failed'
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
