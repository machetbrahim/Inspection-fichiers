import * as pdfjsLib from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

export interface ExtractedPageMeta {
  pageNumber: number;
  widthPt: number;
  heightPt: number;
  extractedText: string;
  fonts: string[];
  imageCount: number;
}

export async function loadPdfDocument(source: string | ArrayBuffer) {
  const init =
    typeof source === 'string'
      ? { url: source }
      : { data: new Uint8Array(source) };
  const loadingTask = pdfjsLib.getDocument(init);
  return loadingTask.promise;
}

export async function extractAllPagesMetadata(
  pdfDoc: pdfjsLib.PDFDocumentProxy,
  onProgress?: (current: number, total: number) => void
): Promise<ExtractedPageMeta[]> {
  const pages: ExtractedPageMeta[] = [];
  const total = pdfDoc.numPages;

  for (let i = 1; i <= total; i++) {
    const page = await pdfDoc.getPage(i);
    const viewport = page.getViewport({ scale: 1 });
    const textContent = await page.getTextContent();

    const fontSet = new Set<string>();
    const lines: string[] = [];
    let currentY: number | null = null;
    let currentLine = '';

    for (const item of textContent.items) {
      if ('str' in item) {
        if (item.fontName) {
          fontSet.add(item.fontName.slice(0, 60));
        }
        const y = Math.round(item.transform[5]);
        if (currentY !== null && Math.abs(y - currentY) > 6) {
          if (currentLine.trim()) lines.push(currentLine.trim());
          currentLine = item.str;
        } else {
          currentLine = currentLine ? `${currentLine} ${item.str}` : item.str;
        }
        currentY = y;
      }
    }
    if (currentLine.trim()) lines.push(currentLine.trim());

    let imageCount = 0;
    try {
      const ops = await page.getOperatorList();
      const paintOps = [
        pdfjsLib.OPS.paintImageXObject,
        pdfjsLib.OPS.paintInlineImageXObject,
        pdfjsLib.OPS.paintImageMaskXObject,
      ];
      for (const fn of ops.fnArray) {
        if (paintOps.includes(fn)) imageCount++;
      }
    } catch {
      imageCount = 0;
    }

    pages.push({
      pageNumber: i,
      widthPt: Math.round(viewport.width * 10) / 10,
      heightPt: Math.round(viewport.height * 10) / 10,
      extractedText: lines.join('\n').slice(0, 23500),
      fonts: Array.from(fontSet).slice(0, 15),
      imageCount: Math.min(500, imageCount),
    });

    if (onProgress) onProgress(i, total);
  }

  return pages;
}

export async function renderPdfPageToDataUrl(
  pdfDoc: pdfjsLib.PDFDocumentProxy,
  pageNumber: number,
  scale = 1.5,
  format: 'image/jpeg' | 'image/png' = 'image/jpeg'
): Promise<{ dataUrl: string; width: number; height: number }> {
  const page = await pdfDoc.getPage(pageNumber);
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not initialize canvas rendering context.');

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({ canvasContext: ctx, viewport, canvas }).promise;
  return {
    dataUrl: canvas.toDataURL(format, 0.88),
    width: canvas.width,
    height: canvas.height,
  };
}
