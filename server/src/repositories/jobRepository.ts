import { pgSelect, pgUpsert } from '../db/client.js';
import type { ConversionJob } from '../types/index.js';

interface PgConversionJobRow {
  id: string;
  flipbook_id: string;
  user_id: string;
  r2_source_key: string;
  status: ConversionJob['status'];
  progress: number;
  page_count?: number | null;
  error_message?: string | null;
  created_at: string;
  updated_at: string;
}

const jobsMap = new Map<string, ConversionJob>();

export const jobRepository = {
  get(jobId: string): ConversionJob | undefined {
    return jobsMap.get(jobId);
  },

  async getAsync(jobId: string): Promise<ConversionJob | undefined> {
    const local = jobsMap.get(jobId);
    if (local) return local;
    const rows = await pgSelect<PgConversionJobRow>(
      'conversion_jobs',
      `select=id,flipbook_id,user_id,r2_source_key,status,progress,page_count,error_message,created_at,updated_at&id=eq.${encodeURIComponent(jobId)}`
    );
    if (rows?.[0]) {
      const r = rows[0];
      return {
        id: r.id,
        flipbookId: r.flipbook_id,
        userId: r.user_id,
        r2SourceKey: r.r2_source_key,
        status: r.status,
        progress: r.progress,
        pageCount: r.page_count ?? undefined,
        errorMessage: r.error_message ?? undefined,
        createdAt: r.created_at,
        updatedAt: r.updated_at
      };
    }
    return undefined;
  },

  async save(job: ConversionJob): Promise<void> {
    jobsMap.set(job.id, job);
    await pgUpsert(
      'conversion_jobs',
      {
        id: job.id,
        flipbook_id: job.flipbookId,
        user_id: job.userId,
        r2_source_key: job.r2SourceKey,
        status: job.status,
        progress: job.progress,
        page_count: job.pageCount ?? null,
        error_message: job.errorMessage ?? null,
        updated_at: job.updatedAt
      },
      'id'
    );
  }
};
