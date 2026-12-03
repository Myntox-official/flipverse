import type { Flipbook } from '../types';

export type CanonicalPublishStatus = 'published' | 'unlisted' | 'draft';

/**
 * Returns the single canonical publication status used consistently across
 * WorkspaceStatsBar KPIs, status filter pills, and card/table badges.
 */
export function getCanonicalPublishStatus(fb: Flipbook): CanonicalPublishStatus {
  if (fb.visibility === 'unlisted') return 'unlisted';
  if (fb.publishStatus === 'draft' || fb.visibility === 'private' || fb.status === 'draft') {
    return 'draft';
  }
  return 'published';
}
