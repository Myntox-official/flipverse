import crypto from 'node:crypto';
import { getServerEnv } from '../config/env.js';
import { uploadFile } from '../integrations/r2Storage.js';
import { logger } from '../lib/logger.js';
import { flipbookRepository } from '../repositories/flipbookRepository.js';
import { jobRepository } from '../repositories/jobRepository.js';
import type { ConversionJob, FlipbookManifest } from '../types/index.js';
import { buildOrgBookKey } from '../utils/validators.js';

export function getJob(jobId: string): ConversionJob | undefined {
  return jobRepository.get(jobId);
}

export async function getJobAsync(jobId: string): Promise<ConversionJob | undefined> {
  return jobRepository.getAsync(jobId);
}

export async function enqueueConversionJob(params: {
  flipbookId: string;
  userId: string;
  orgId?: string;
  r2SourceKey: string;
  onCompleted?: (job: ConversionJob, manifest: FlipbookManifest) => Promise<void> | void;
}): Promise<ConversionJob> {
  const now = new Date().toISOString();
  const job: ConversionJob = {
    id: crypto.randomUUID(),
    flipbookId: params.flipbookId,
    userId: params.userId,
    orgId: params.orgId,
    r2SourceKey: params.r2SourceKey,
    status: 'queued',
    progress: 5,
    createdAt: now,
    updatedAt: now
  };

  await jobRepository.save(job);

  const { workerEnqueueUrl, workerSharedSecret } = getServerEnv();
  if (workerEnqueueUrl) {
    try {
      await fetch(workerEnqueueUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(workerSharedSecret ? { 'x-worker-secret': workerSharedSecret } : {})
        },
        body: JSON.stringify({
          jobId: job.id,
          flipbookId: job.flipbookId,
          orgId: job.orgId,
          r2SourceKey: job.r2SourceKey
        }),
        signal: AbortSignal.timeout(8000)
      });
      return job;
    } catch (err: unknown) {
      logger.warn('conversionJob', 'External worker enqueue failed, falling back to in-process async', {
        error: err instanceof Error ? err.message : String(err)
      });
    }
  }

  setImmediate(async () => {
    try {
      job.status = 'processing';
      job.progress = 35;
      job.updatedAt = new Date().toISOString();
      await jobRepository.save(job);

      const book = flipbookRepository.findById(params.flipbookId);
      const pages = book?.pages || [];
      const manifest: FlipbookManifest = {
        flipbookId: params.flipbookId,
        orgId: params.orgId,
        pageCount: pages.length,
        coverUrl: book?.thumbnailUrl || pages[0]?.imageUrl || '',
        pages: pages.map((p) => ({
          pageNumber: p.pageNumber,
          lowResUrl: p.lowResUrl || p.imageUrl,
          highResUrl: p.highResUrl || p.imageUrl,
          width: p.width,
          height: p.height
        })),
        generatedAt: new Date().toISOString()
      };

      const manifestKey = buildOrgBookKey(params.orgId, params.flipbookId, 'manifest.json');
      const uploaded = await uploadFile(
        Buffer.from(JSON.stringify(manifest), 'utf8'),
        'manifest.json',
        'application/json',
        manifestKey
      );

      job.status = 'completed';
      job.progress = 100;
      job.pageCount = pages.length;
      job.manifestUrl = uploaded.url;
      job.updatedAt = new Date().toISOString();
      await jobRepository.save(job);

      if (book) {
        flipbookRepository.update(book.id, {
          manifestUrl: uploaded.url,
          r2Prefix: buildOrgBookKey(params.orgId, params.flipbookId, ''),
          processingStatus: 'ready'
        });
      }

      if (params.onCompleted) {
        await params.onCompleted(job, manifest);
      }
    } catch (err: unknown) {
      job.status = 'failed';
      job.errorMessage = err instanceof Error ? err.message : 'Conversion failed';
      job.updatedAt = new Date().toISOString();
      await jobRepository.save(job);
    }
  });

  return job;
}
