import * as pdfjsLib from 'pdfjs-dist';
import { FlipbookPage } from '../types';

if (typeof window !== 'undefined') {
  pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/build/pdf.worker.min.mjs',
    import.meta.url
  ).toString();
}

export interface ConversionProgress {
  currentPage: number;
  totalPages: number;
  percentage: number;
  status: string;
}

export async function convertPdfToFlipbookPages(
  fileOrBuffer: File | ArrayBuffer,
  onProgress?: (progress: ConversionProgress) => void
): Promise<FlipbookPage[]> {
  let arrayBuffer: ArrayBuffer;
  if (fileOrBuffer instanceof File) {
    arrayBuffer = await fileOrBuffer.arrayBuffer();
  } else {
    arrayBuffer = fileOrBuffer;
  }

  onProgress?.({
    currentPage: 0,
    totalPages: 0,
    percentage: 5,
    status: 'Parsing PDF document structure...'
  });

  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(arrayBuffer),
    cMapUrl: `https://cdn.jsdelivr.net/npm/pdfjs-dist@${pdfjsLib.version}/cmaps/`,
    cMapPacked: true,
  });

  const pdf = await loadingTask.promise;
  const totalPages = pdf.numPages;
  const pages: FlipbookPage[] = [];

  for (let i = 1; i <= totalPages; i++) {
    onProgress?.({
      currentPage: i,
      totalPages,
      percentage: Math.round(10 + (i / totalPages) * 85),
      status: `Rendering page ${i} of ${totalPages}...`
    });

    const page = await pdf.getPage(i);

    const viewport = page.getViewport({ scale: 1.5 });

    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    canvas.width = viewport.width;
    canvas.height = viewport.height;

    if (context) {
      await page.render({
        canvas,
        canvasContext: context,
        viewport
      }).promise;
    }

    let textContent = '';
    try {
      const textObj = await page.getTextContent();
      textContent = textObj.items
        .map((item) => ('str' in item && typeof item.str === 'string' ? item.str : ''))
        .join(' ');
    } catch (e) {
      // Non-fatal text extraction fallback
    }

    const imageUrl = canvas.toDataURL('image/jpeg', 0.92);
    pages.push({
      pageNumber: i,
      imageUrl,
      width: Math.round(viewport.width / 1.5),
      height: Math.round(viewport.height / 1.5),
      text: textContent
    });
  }

  onProgress?.({
    currentPage: totalPages,
    totalPages,
    percentage: 100,
    status: 'Conversion complete!'
  });

  return pages;
}
