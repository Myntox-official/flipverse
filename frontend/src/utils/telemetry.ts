export type DeviceKind = 'desktop' | 'mobile' | 'tablet';

export function detectDeviceType(userAgent?: string, viewportWidth?: number): DeviceKind {
  const ua = (
    userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '')
  ).toLowerCase();
  const width =
    viewportWidth ?? (typeof window !== 'undefined' ? window.innerWidth : 1280);

  if (/ipad|tablet|playbook|silk|android(?!.*mobile)/i.test(ua)) {
    return 'tablet';
  }
  if (/mobile|iphone|ipod|android.*mobile|blackberry|opera mini|iemobile/i.test(ua)) {
    return 'mobile';
  }
  if (width > 0 && width <= 640) return 'mobile';
  if (width > 640 && width <= 1024 && 'ontouchstart' in (globalThis as Record<string, unknown>)) {
    return 'tablet';
  }
  return 'desktop';
}

export function formatDurationClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}h ${String(mins).padStart(2, '0')}m`;
  }
  return `${mins}m ${secs}s`;
}

export function formatRelativeTime(timestamp: string | number | null | undefined, nowMs = Date.now()): string {
  if (!timestamp) return 'Never';
  const ts = typeof timestamp === 'number' ? timestamp : Date.parse(timestamp);
  if (!Number.isFinite(ts)) return 'Never';
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 5) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays}d ago`;
}

export interface SvgPoint {
  x: number;
  y: number;
}

export function buildSmoothSvgPath(points: SvgPoint[], baselineY?: number): {
  linePath: string;
  areaPath: string;
} {
  if (points.length === 0) {
    return { linePath: '', areaPath: '' };
  }
  if (points.length === 1) {
    const p = points[0];
    const linePath = `M ${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
    const areaPath =
      baselineY !== undefined
        ? `${linePath} L ${p.x.toFixed(1)} ${baselineY.toFixed(1)} Z`
        : '';
    return { linePath, areaPath };
  }

  let line = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i === 0 ? i : i - 1];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2 < points.length ? i + 2 : i + 1];

    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;

    const minY = Math.min(p1.y, p2.y);
    const maxY = Math.max(p1.y, p2.y);
    const clampedCp1y = baselineY !== undefined ? Math.min(baselineY, Math.max(0, cp1y)) : Math.max(minY - 12, Math.min(maxY + 12, cp1y));
    const clampedCp2y = baselineY !== undefined ? Math.min(baselineY, Math.max(0, cp2y)) : Math.max(minY - 12, Math.min(maxY + 12, cp2y));

    line += ` C ${cp1x.toFixed(1)} ${clampedCp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${clampedCp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }

  const areaPath =
    baselineY !== undefined
      ? `${line} L ${points[points.length - 1].x.toFixed(1)} ${baselineY.toFixed(1)} L ${points[0].x.toFixed(1)} ${baselineY.toFixed(1)} Z`
      : '';

  return { linePath: line, areaPath };
}

export interface PageDropoffRow {
  pageNumber: number;
  views: number;
}

export function computeDropoffInsights(pageDropoff: PageDropoffRow[]): {
  peakPage: PageDropoffRow | null;
  biggestDropFromPage: number | null;
  biggestDropPct: number;
  retentionByPage: Array<PageDropoffRow & { shareOfPeakPct: number }>;
} {
  if (!pageDropoff || pageDropoff.length === 0) {
    return {
      peakPage: null,
      biggestDropFromPage: null,
      biggestDropPct: 0,
      retentionByPage: []
    };
  }

  let peakPage = pageDropoff[0];
  for (const row of pageDropoff) {
    if (row.views > peakPage.views) peakPage = row;
  }

  const maxViews = Math.max(1, peakPage.views);
  let biggestDropFromPage: number | null = null;
  let biggestDropPct = 0;

  for (let i = 0; i < pageDropoff.length - 1; i++) {
    const curr = pageDropoff[i];
    const next = pageDropoff[i + 1];
    if (curr.views > 0 && next.views < curr.views) {
      const dropPct = Math.round(((curr.views - next.views) / curr.views) * 100);
      if (dropPct > biggestDropPct) {
        biggestDropPct = dropPct;
        biggestDropFromPage = curr.pageNumber;
      }
    }
  }

  return {
    peakPage: peakPage.views > 0 ? peakPage : null,
    biggestDropFromPage,
    biggestDropPct,
    retentionByPage: pageDropoff.map((row) => ({
      ...row,
      shareOfPeakPct: peakPage.views > 0 ? Math.round((row.views / maxViews) * 100) : 0
    }))
  };
}
