import { resolveApiUrl } from '../services/httpClient';
import type { FlipbookPage } from '../types';

export function computeVisiblePageWindow(
  currentPage: number,
  totalPages: number,
  radius: number = 1
): number[] {
  if (totalPages <= 0) return [];
  const safeCurrent = Math.max(1, Math.min(currentPage, totalPages));
  const minPage = Math.max(1, safeCurrent - radius);
  const maxPage = Math.min(totalPages, safeCurrent + radius);
  const pages: number[] = [];
  for (let p = minPage; p <= maxPage; p++) {
    pages.push(p);
  }
  return pages;
}

export interface RawManifestPage {
  pageNumber?: number;
  page_number?: number;
  imageUrl?: string;
  highResUrl?: string;
  lowResUrl?: string;
  thumbUrl?: string;
  high_res_url?: string;
  low_res_url?: string;
  width?: number;
  height?: number;
  text?: string;
}

export interface FlipbookManifestPayload {
  pages?: RawManifestPage[];
}

export function resolvePageImageUrl(page: FlipbookPage, preferHighRes: boolean): string {
  const raw = preferHighRes
    ? page.highResUrl || page.imageUrl || page.lowResUrl || ''
    : page.lowResUrl || page.imageUrl || page.highResUrl || '';
  return raw ? String(resolveApiUrl(raw)) : '';
}

export function hydratePagesFromManifest(
  manifest: FlipbookManifestPayload,
  manifestUrl?: string
): FlipbookPage[] {
  if (!manifest?.pages || !Array.isArray(manifest.pages)) return [];

  const resolveUrl = (candidate?: string): string | undefined => {
    if (!candidate) return undefined;
    if (/^https?:\/\//i.test(candidate) || candidate.startsWith('/')) return candidate;
    if (!manifestUrl) return candidate;
    try {
      return new URL(candidate, manifestUrl).toString();
    } catch {
      return candidate;
    }
  };

  return manifest.pages
    .map((entry, idx) => {
      const pageNumber = Number(entry.pageNumber ?? entry.page_number ?? idx + 1);
      const highRes = resolveUrl(entry.highResUrl || entry.high_res_url || entry.imageUrl);
      const lowRes = resolveUrl(entry.lowResUrl || entry.low_res_url || entry.thumbUrl || highRes);
      const imageUrl = highRes || lowRes || '';
      return {
        pageNumber,
        imageUrl,
        highResUrl: highRes,
        lowResUrl: lowRes,
        width: Number(entry.width) || 800,
        height: Number(entry.height) || 1131,
        text: entry.text
      };
    })
    .filter((p) => Boolean(p.imageUrl))
    .sort((a, b) => a.pageNumber - b.pageNumber);
}
