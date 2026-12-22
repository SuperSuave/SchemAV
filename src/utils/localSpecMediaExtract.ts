/**
 * Browser-side local extraction for PDF and image spec sheets.
 *
 * This fallback is used when the Node API route is not available (static web
 * builds, Capacitor Android, or offline Electron if IPC is unavailable). PDFs
 * read their text layer with pdf.js, scanned PDF pages render to canvas, and
 * images use bundled offline Tesseract OCR assets under /tessdata.
 */
const MAX_EXTRACTED_CHARS = 24000;
const MIN_TEXT_CHARS = 20;
const MAX_PDF_PAGES = 60;
const MAX_OCR_PDF_PAGES = 4;
const PDF_RENDER_MAX_DIMENSION = 1600;
const OCR_TIMEOUT_MS = 60000;
const MAX_IMAGE_DIMENSION = 12000;
const MAX_IMAGE_PIXELS = 25_000_000;

type OcrSource = Blob | HTMLCanvasElement;
type OcrWorker = {
  recognize: (source: OcrSource) => Promise<{ data?: { text?: string } }>;
  terminate: () => Promise<unknown>;
};

function readableError(message: string): Error {
  const error = new Error(message);
  (error as Error & { readable?: boolean }).readable = true;
  return error;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error || 'unknown error');
}

function compactLength(text: string): number {
  return String(text || '').replace(/\s+/g, '').length;
}

function normalizeText(text: string): string {
  return String(text || '')
    .replace(/\u00a0/g, ' ')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function decodeDataUrl(dataUrl: string): Uint8Array {
  const comma = dataUrl.indexOf(',');
  if (comma < 0) return new Uint8Array();
  const payload = dataUrl.slice(comma + 1);
  try {
    const binary = atob(payload);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return new Uint8Array();
  }
}

function hasSupportedImageSignature(bytes: Uint8Array): boolean {
  const png = bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  const jpeg = bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const webp =
    bytes.length > 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50;
  return png || jpeg || webp;
}

async function validateBrowserImage(bytes: Uint8Array, mimeType: string): Promise<Blob> {
  if (bytes.length === 0) {
    throw readableError('The image file is empty. Choose another file or paste the spec text.');
  }
  if (!hasSupportedImageSignature(bytes)) {
    throw readableError('This image is not a valid PNG, JPG, or WebP file. Choose another file or paste the spec text.');
  }
  const blob = new Blob([bytes as unknown as BlobPart], { type: mimeType });
  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(blob);
  } catch {
    throw readableError('This image could not be decoded. Choose another PNG, JPG, or WebP file or paste the spec text.');
  }
  const { width, height } = bitmap;
  bitmap.close();
  if (width < 8 || height < 8) {
    throw readableError('This image is too small for local OCR. Use a clearer screenshot, paste the spec text, or use Gemini AI.');
  }
  if (width > MAX_IMAGE_DIMENSION || height > MAX_IMAGE_DIMENSION || width * height > MAX_IMAGE_PIXELS) {
    throw readableError(
      `This image is too large for local OCR (${width}×${height}). Use a screenshot under ${MAX_IMAGE_DIMENSION} pixels per side, paste the spec text, or use Gemini AI.`
    );
  }
  return blob;
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(readableError(message)), timeoutMs);
  });
  promise.catch(() => {});
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

async function createBrowserOcrWorker(): Promise<OcrWorker> {
  const [tesseract, workerAsset, coreAsset] = await Promise.all([
    import('tesseract.js'),
    import('tesseract.js/dist/worker.min.js?url'),
    import('tesseract.js-core/tesseract-core-simd-lstm.wasm.js?url'),
  ]);
  const langPath = new URL('./tessdata', document.baseURI).href.replace(/\/$/, '');
  return (await tesseract.createWorker('eng', 1, {
    workerPath: workerAsset.default,
    corePath: coreAsset.default,
    langPath,
    gzip: true,
    cacheMethod: 'none',
    errorHandler: () => {},
  })) as unknown as OcrWorker;
}

async function recognizeImagesWithOcr(images: OcrSource[], maxChars: number): Promise<string> {
  if (images.length === 0) {
    throw readableError('No readable text was found in this file. Paste the spec text or use Gemini AI.');
  }
  let worker: OcrWorker | null = null;
  try {
    worker = await createBrowserOcrWorker();
    const pages: string[] = [];
    let firstError: unknown = null;
    for (const image of images) {
      try {
        const result = await withTimeout(
          worker.recognize(image),
          OCR_TIMEOUT_MS,
          'Local image text reading timed out. Try a smaller screenshot, paste the text, or use Gemini AI.'
        );
        const pageText = normalizeText(result?.data?.text || '');
        if (compactLength(pageText) >= MIN_TEXT_CHARS) pages.push(pageText);
      } catch (error) {
        if (!firstError) firstError = error;
        if (images.length === 1) throw error;
      }
    }
    const combined = normalizeText(pages.join('\n\n')).slice(0, maxChars);
    if (compactLength(combined) < MIN_TEXT_CHARS) {
      if (firstError instanceof Error && (firstError as Error & { readable?: boolean }).readable) throw firstError;
      throw readableError(
        'No readable text was found in this image. Use a clearer screenshot, paste the spec text, or use Gemini AI.'
      );
    }
    return combined;
  } catch (error) {
    if ((error as { readable?: boolean })?.readable) throw error;
    throw readableError(`Local image text reading failed (${errorMessage(error)}). Paste the spec text or use Gemini AI.`);
  } finally {
    if (worker) {
      try {
        await worker.terminate();
      } catch {
        // The worker may already be gone after a timeout or crash.
      }
    }
  }
}

function pdfItemsToText(items: unknown[]): string {
  const rows: { y: number; items: { x: number; str: string; width: number; height: number }[] }[] = [];
  for (const rawItem of Array.isArray(items) ? items : []) {
    const item = rawItem as { str?: unknown; transform?: unknown; width?: unknown; height?: unknown };
    if (!item || typeof item.str !== 'string' || !item.str.trim()) continue;
    const transform = Array.isArray(item.transform) ? item.transform : [];
    const x = Number(transform[4] ?? 0);
    const y = Number(transform[5] ?? 0);
    const height = Math.abs(Number(item.height ?? transform[3] ?? 10)) || 10;
    const tolerance = Math.max(2, Math.min(height, 16) * 0.45);
    let row = rows.find((candidate) => Math.abs(candidate.y - y) <= tolerance);
    if (!row) {
      row = { y, items: [] };
      rows.push(row);
    }
    row.items.push({
      x,
      str: item.str,
      width: Number(item.width) || Math.max(item.str.length * height * 0.45, height * 0.4),
      height,
    });
  }

  rows.sort((a, b) => b.y - a.y);
  const lines: string[] = [];
  for (const row of rows) {
    const sorted = row.items.sort((a, b) => a.x - b.x);
    let line = '';
    let previousEnd: number | null = null;
    for (const item of sorted) {
      const text = item.str.replace(/\s+/g, ' ').trim();
      if (!text) continue;
      if (previousEnd !== null) {
        const gap = item.x - previousEnd;
        const charHeight = Math.max(8, item.height);
        if (gap > Math.max(16, charHeight * 1.6)) {
          line += ' | ';
        } else if (gap > charHeight * 0.25 && !line.endsWith(' ') && !text.startsWith(' ')) {
          line += ' ';
        }
      }
      line += text;
      previousEnd = item.x + Math.max(item.width, item.height * 0.25);
    }
    const cleaned = line
      .replace(/\s+/g, ' ')
      .replace(/\s*\|\s*/g, ' | ')
      .trim();
    if (cleaned) lines.push(cleaned);
  }
  return lines.join('\n');
}

async function extractPdfText(bytes: Uint8Array): Promise<string> {
  if (bytes.length === 0) throw readableError('The PDF file is empty. Choose another file or paste the spec text.');
  const header = String.fromCharCode(...bytes.subarray(0, 5));
  if (header !== '%PDF-') {
    throw readableError('This file is not a valid PDF. Choose another file or paste the spec text.');
  }

  const [pdfjs, workerAsset] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);
  if (!pdfjs.GlobalWorkerOptions.workerSrc) pdfjs.GlobalWorkerOptions.workerSrc = workerAsset.default;

  let loadingTask: ReturnType<typeof pdfjs.getDocument> | null = null;
  let pdfDocument: Awaited<ReturnType<typeof pdfjs.getDocument>['promise']> | null = null;
  try {
    loadingTask = pdfjs.getDocument({
      data: bytes,
      verbosity: 0,
    });
    try {
      pdfDocument = await loadingTask.promise;
    } catch (error) {
      throw readableError(`Could not read this PDF (${errorMessage(error)}). Paste the text or use Gemini AI.`);
    }

    const pageLimit = Math.min(pdfDocument.numPages, MAX_PDF_PAGES);
    const pageTexts: string[] = [];
    let totalLength = 0;
    for (let pageNumber = 1; pageNumber <= pageLimit && totalLength < MAX_EXTRACTED_CHARS; pageNumber += 1) {
      const page = await pdfDocument.getPage(pageNumber);
      const content = await page.getTextContent();
      const pageText = pdfItemsToText(content.items as unknown[]);
      if (pageText) {
        pageTexts.push(pageText);
        totalLength += pageText.length + 2;
      }
      page.cleanup();
    }
    let text = normalizeText(pageTexts.join('\n\n')).slice(0, MAX_EXTRACTED_CHARS);
    if (compactLength(text) >= MIN_TEXT_CHARS) return text;

    const ocrPages = Math.min(pdfDocument.numPages, MAX_OCR_PDF_PAGES);
    const canvases: HTMLCanvasElement[] = [];
    for (let pageNumber = 1; pageNumber <= ocrPages; pageNumber += 1) {
      const page = await pdfDocument.getPage(pageNumber);
      try {
        const baseViewport = page.getViewport({ scale: 1 });
        const longestSide = Math.max(baseViewport.width, baseViewport.height) || 1;
        const scale = Math.max(0.1, Math.min(2, PDF_RENDER_MAX_DIMENSION / longestSide));
        const viewport = page.getViewport({ scale });
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.ceil(viewport.width));
        canvas.height = Math.max(1, Math.ceil(viewport.height));
        const context = canvas.getContext('2d');
        if (!context) throw new Error('canvas is not available');
        await page.render({
          canvasContext: context,
          viewport,
          canvas,
        } as Parameters<typeof page.render>[0]).promise;
        canvases.push(canvas);
      } finally {
        page.cleanup();
      }
    }
    text = await recognizeImagesWithOcr(canvases, MAX_EXTRACTED_CHARS);
    return text;
  } finally {
    try {
      if (loadingTask) await loadingTask.destroy();
    } catch {
      // Ignore cleanup errors from malformed PDFs.
    }
  }
}

/** Extracts source text locally in the browser from a PDF or image data URL. */
export async function extractLocalSpecMedia(input: {
  fileName?: string;
  mimeType?: string;
  dataBase64?: string;
}): Promise<string> {
  try {
    const bytes = decodeDataUrl(input.dataBase64 || '');
    const mime = (input.mimeType || '').toLowerCase();
    if (mime === 'application/pdf') return await extractPdfText(bytes);
    if (['image/png', 'image/jpeg', 'image/jpg', 'image/webp'].includes(mime)) {
      const blob = await validateBrowserImage(bytes, mime);
      return await recognizeImagesWithOcr([blob], MAX_EXTRACTED_CHARS);
    }
    throw readableError('Upload a PDF, PNG, JPG, or WebP spec sheet, or paste the spec text.');
  } catch (error) {
    if ((error as { readable?: boolean })?.readable) throw error;
    throw readableError(
      `Local file parsing could not run in this build (${errorMessage(error)}). Paste the spec text to parse it locally.`
    );
  }
}
