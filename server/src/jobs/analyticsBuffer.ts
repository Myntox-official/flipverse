import { pgRpc } from '../db/client.js';
import { flipbookRepository } from '../repositories/flipbookRepository.js';

export interface BufferedAnalyticsEvent {
  orgId?: string;
  flipbookId: string;
  event: 'view' | 'page_turn' | 'hotspot_click' | 'download';
  pageNumber?: number;
  hotspotId?: string;
  durationSeconds?: number;
  device: 'desktop' | 'mobile' | 'tablet';
  referrer?: string;
}

const buffer: BufferedAnalyticsEvent[] = [];
let flushTimer: NodeJS.Timeout | null = null;

export function enqueueAnalyticsEvent(ev: BufferedAnalyticsEvent): void {
  buffer.push(ev);
  if (!flushTimer) {
    flushTimer = setTimeout(() => {
      flushTimer = null;
      void flushAnalyticsBuffer();
    }, 5000);
    flushTimer.unref();
  }
}

export async function flushAnalyticsBuffer(): Promise<number> {
  if (buffer.length === 0) return 0;
  const batch = buffer.splice(0, buffer.length);
  const today = new Date().toISOString().slice(0, 10);
  const grouped = new Map<
    string,
    {
      org_id: string;
      flipbook_id: string;
      day: string;
      page_number: number;
      views: number;
      hotspot_clicks: number;
      total_dwell_ms: number;
      desktop_views: number;
      mobile_views: number;
      tablet_views: number;
    }
  >();

  for (const item of batch) {
    flipbookRepository.recordAnalytics({
      flipbookId: item.flipbookId,
      event: item.event,
      pageNumber: item.pageNumber,
      hotspotId: item.hotspotId,
      durationSeconds: item.durationSeconds,
      device: item.device,
      referrer: item.referrer,
      timestamp: new Date().toISOString()
    });

    const pageNum = item.pageNumber ?? 0;
    const key = `${item.flipbookId}:${today}:${pageNum}`;
    const acc = grouped.get(key) || {
      org_id: item.orgId || '',
      flipbook_id: item.flipbookId,
      day: today,
      page_number: pageNum,
      views: 0,
      hotspot_clicks: 0,
      total_dwell_ms: 0,
      desktop_views: 0,
      mobile_views: 0,
      tablet_views: 0
    };

    if (item.event === 'view' || item.event === 'page_turn') {
      acc.views += 1;
      if (item.device === 'desktop') acc.desktop_views += 1;
      else if (item.device === 'mobile') acc.mobile_views += 1;
      else acc.tablet_views += 1;
    }
    if (item.event === 'hotspot_click') acc.hotspot_clicks += 1;
    if (item.durationSeconds && item.durationSeconds > 0) {
      acc.total_dwell_ms += Math.round(item.durationSeconds * 1000);
    }
    grouped.set(key, acc);
  }

  const rows = Array.from(grouped.values());
  await pgRpc('upsert_analytics_rollups', { rows });
  return batch.length;
}
