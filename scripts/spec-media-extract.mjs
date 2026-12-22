/**
 * Local text extraction for uploaded or linked spec-sheet PDFs and images.
 *
 * PDF text uses pdf.js on the server. Scanned PDFs without a text layer render
 * their first pages and fall back to OCR. Images use Tesseract.js with the
 * bundled English language data, so OCR works without a network connection or
 * API key.
 */
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const MAX_EXTRACTED_CHARS = 24000;
const MIN_PDF_TEXT_CHARS = 20;
const MIN_OCR_TEXT_CHARS = 20;
const MAX_PDF_PAGES = 60;
const MAX_OCR_PDF_PAGES = 4;
const PDF_RENDER_MAX_DIMENSION = 1600;
const OCR_TIMEOUT_MS = 60000;
const MAX_IMAGE_DIMENSION = 12000;
const MAX_IMAGE_PIXELS = 25_000_000;

let pdfjsPromise = null;
let ocrQueue = Promise.resolve();

function compactLength(text) {
  return String(text || '').replace(/\s+/g, '').length;
}

function readableError(message) {
  const error = new Error(message);
  error.readable = true;
  return error;
}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error || 'unknown error');
}

function normalizeExtractedText(text) {
  return String(text || '')
    .replace(/\u00a0/g, ' ')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

async function loadPdfJs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import('pdfjs-dist/legacy/build/pdf.mjs');
  }
  return pdfjsPromise;
}

function pdfjsAssetRoot() {
  return path.dirname(require.resolve('pdfjs-dist/package.json'));
}

/** Rebuilds readable lines from pdf.js text items, keeping table columns as pipe rows. */
function pdfItemsToText(items) {
  const rows = [];
  for (const item of Array.isArray(items) ? items : []) {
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
  const lines = [];
  for (const row of rows) {
    const sorted = row.items.sort((a, b) => a.x - b.x);
    let line = '';
    let previousEnd = null;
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

function inspectImage(bytes) {
  if (bytes.length < 24) return null;
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a &&
    bytes.length > 32 &&
    bytes.subarray(12, 16).toString('latin1') === 'IHDR'
  ) {
    const width = bytes.readUInt32BE(16);
    const height = bytes.readUInt32BE(20);
    return { format: 'PNG', width, height };
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff && bytes.length > 100) {
    let offset = 2;
    while (offset + 9 < bytes.length) {
      if (bytes[offset] !== 0xff) {
        offset += 1;
        continue;
      }
      while (offset < bytes.length && bytes[offset] === 0xff) offset += 1;
      if (offset >= bytes.length) break;
      const marker = bytes[offset];
      offset += 1;
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      if (marker === 0xd9 || marker === 0xda) break;
      if (offset + 1 >= bytes.length) break;
      const length = bytes.readUInt16BE(offset);
      if (length < 2 || offset + length > bytes.length) break;
      const isStartOfFrame =
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf);
      if (isStartOfFrame && length >= 7) {
        const height = bytes.readUInt16BE(offset + 3);
        const width = bytes.readUInt16BE(offset + 5);
        return { format: 'JPG', width, height };
      }
      offset += length;
    }
    return null;
  }
  if (
    bytes.subarray(0, 4).toString('latin1') === 'RIFF' &&
    bytes.subarray(8, 12).toString('latin1') === 'WEBP'
  ) {
    const chunk = bytes.subarray(12, 16).toString('latin1');
    if (chunk === 'VP8X' && bytes.length >= 30) {
      const width = 1 + bytes.readUIntLE(24, 3);
      const height = 1 + bytes.readUIntLE(27, 3);
      return { format: 'WebP', width, height };
    }
    if (chunk === 'VP8 ' && bytes.length >= 30) {
      const width = bytes.readUInt16LE(26) & 0x3fff;
      const height = bytes.readUInt16LE(28) & 0x3fff;
      return { format: 'WebP', width, height };
    }
    if (chunk === 'VP8L' && bytes.length >= 25) {
      const bits = bytes.readUInt32LE(21);
      const width = (bits & 0x3fff) + 1;
      const height = ((bits >> 14) & 0x3fff) + 1;
      return { format: 'WebP', width, height };
    }
  }
  return null;
}

function validateImageBuffer(bytes) {
  if (bytes.length === 0) throw readableError('The image file is empty. Choose another file or paste the spec text.');
  const info = inspectImage(bytes);
  if (!info || !Number.isFinite(info.width) || !Number.isFinite(info.height) || info.width < 8 || info.height < 8) {
    throw readableError('This image is not a valid PNG, JPG, or WebP file. Choose another file or paste the spec text.');
  }
  if (
    info.width > MAX_IMAGE_DIMENSION ||
    info.height > MAX_IMAGE_DIMENSION ||
    info.width * info.height > MAX_IMAGE_PIXELS
  ) {
    throw readableError(
      `This image is too large for local OCR (${info.width}×${info.height}). Use a screenshot under ${MAX_IMAGE_DIMENSION} pixels per side, paste the spec text, or use Gemini AI.`
    );
  }
  return info;
}

function runExclusiveOcr(task) {
  const run = ocrQueue.then(task, task);
  ocrQueue = run.catch(() => {});
  return run;
}

function recognizeWithTimeout(worker, buffer, timeoutMs) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(
        readableError(
          'Local image text reading timed out. Try a smaller screenshot, paste the text, or use Gemini AI.'
        )
      );
    }, timeoutMs);
  });
  const recognition = worker.recognize(buffer);
  recognition.catch(() => {});
  return Promise.race([recognition, timeout]).finally(() => clearTimeout(timer));
}

function bundledLanguagePath(engData) {
  const compactPath = path.join(path.dirname(engData.langPath), '4.0.0_best_int');
  if (existsSync(path.join(compactPath, 'eng.traineddata.gz'))) return compactPath;
  return engData.langPath;
}

/**
 * Runs OCR on one or more validated image buffers using one worker. The caller
 * must already hold the OCR queue slot.
 */
async function recognizeImagesWithWorker(images, options = {}) {
  const validated = images.map(({ bytes }) => {
    validateImageBuffer(bytes);
    return bytes;
  });
  if (validated.length === 0) return '';
  const maxChars = Number.isFinite(options.maxChars) ? options.maxChars : MAX_EXTRACTED_CHARS;
  const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : OCR_TIMEOUT_MS;
  let worker;
  try {
    const [{ createWorker }, engModule] = await Promise.all([
      import('tesseract.js'),
      import('@tesseract.js-data/eng'),
    ]);
    const engData = engModule.default || engModule;
    const ignoredErrorHandler = () => {};
    worker = await createWorker('eng', 1, {
      langPath: bundledLanguagePath(engData),
      gzip: true,
      cacheMethod: 'none',
      errorHandler: ignoredErrorHandler,
    });

    const pages = [];
    let firstError = null;
    for (const bytes of validated) {
      try {
        const result = await recognizeWithTimeout(worker, bytes, timeoutMs);
        const pageText = normalizeExtractedText(result?.data?.text || '');
        if (compactLength(pageText) >= MIN_OCR_TEXT_CHARS) pages.push(pageText);
      } catch (error) {
        if (!firstError) firstError = error;
        if (validated.length === 1) throw error;
      }
    }
    const combined = normalizeExtractedText(pages.join('\n\n')).slice(0, maxChars);
    if (compactLength(combined) < MIN_OCR_TEXT_CHARS) {
      if (firstError?.readable) throw firstError;
      throw readableError(
        'No readable text was found in this image. Use a clearer screenshot, paste the spec text, or use Gemini AI.'
      );
    }
    return combined;
  } catch (error) {
    if (error?.readable) throw error;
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

async function renderPdfPagesForOcr(pdfDocument, pageLimit) {
  const { createCanvas } = await import('@napi-rs/canvas');
  const images = [];
  for (let pageNumber = 1; pageNumber <= pageLimit; pageNumber += 1) {
    const page = await pdfDocument.getPage(pageNumber);
    try {
      const baseViewport = page.getViewport({ scale: 1 });
      const longestSide = Math.max(baseViewport.width, baseViewport.height) || 1;
      const scale = Math.min(2, PDF_RENDER_MAX_DIMENSION / longestSide);
      const viewport = page.getViewport({ scale: Math.max(scale, 0.5) });
      const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
      const context = canvas.getContext('2d');
      await page.render({ canvasContext: context, viewport, canvas }).promise;
      images.push({ bytes: canvas.toBuffer('image/png') });
    } finally {
      if (typeof page.cleanup === 'function') page.cleanup();
    }
  }
  return images;
}

/**
 * Reads embedded text from a PDF buffer. Scanned PDFs without a text layer can
 * render their first pages and run local OCR when `allowOcr` is true.
 */
export async function extractTextFromPdfBuffer(buffer, options = {}) {
  const bytes = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || []);
  if (bytes.length === 0) throw readableError('The PDF file is empty. Choose another file or paste the spec text.');
  if (bytes.subarray(0, 5).toString('latin1') !== '%PDF-') {
    throw readableError('This file is not a valid PDF. Choose another file or paste the spec text.');
  }

  const maxChars = Number.isFinite(options.maxChars) ? options.maxChars : MAX_EXTRACTED_CHARS;
  let pdfjs;
  try {
    pdfjs = await loadPdfJs();
  } catch (error) {
    throw readableError(`Local PDF reading is not available (${errorMessage(error)}). Paste the spec text instead.`);
  }

  const root = pdfjsAssetRoot();
  let pdfDocument;
  try {
    const loadingTask = pdfjs.getDocument({
      data: new Uint8Array(bytes),
      cMapUrl: `${path.join(root, 'cmaps')}${path.sep}`,
      cMapPacked: true,
      standardFontDataUrl: `${path.join(root, 'standard_fonts')}${path.sep}`,
      disableFontFace: true,
      useSystemFonts: false,
      isEvalSupported: false,
      verbosity: 0,
    });
    pdfDocument = await loadingTask.promise;
  } catch (error) {
    const message = errorMessage(error).replace(/^[A-Za-z]+Exception:\s*/, '');
    throw readableError(`Could not read this PDF (${message}). Paste the text or use Gemini AI.`);
  }

  try {
    const pageLimit = Math.min(pdfDocument.numPages, options.maxPages ?? MAX_PDF_PAGES);
    const pageTexts = [];
    let totalLength = 0;
    for (let pageNumber = 1; pageNumber <= pageLimit && totalLength < maxChars; pageNumber += 1) {
      const page = await pdfDocument.getPage(pageNumber);
      const content = await page.getTextContent();
      const pageText = pdfItemsToText(content.items);
      if (pageText) {
        pageTexts.push(pageText);
        totalLength += pageText.length + 2;
      }
      if (typeof page.cleanup === 'function') page.cleanup();
    }
    let text = normalizeExtractedText(pageTexts.join('\n\n')).slice(0, maxChars);
    if (compactLength(text) >= MIN_PDF_TEXT_CHARS) return text;

    if (!options.allowOcr) {
      throw readableError(
        'This PDF has no selectable text. It may be a scan. Upload page images for local OCR, paste the spec text, or use Gemini AI.'
      );
    }

    const ocrPages = Math.min(pdfDocument.numPages, options.maxOcrPages ?? MAX_OCR_PDF_PAGES);
    let images;
    try {
      images = await renderPdfPagesForOcr(pdfDocument, ocrPages);
    } catch (error) {
      throw readableError(
        `This PDF has no selectable text, and local OCR could not render its pages (${errorMessage(error)}). Upload page images, paste the spec text, or use Gemini AI.`
      );
    }
    try {
      text = await runExclusiveOcr(() => recognizeImagesWithWorker(images, { maxChars }));
    } catch (error) {
      if (error?.readable && /no readable text/i.test(error.message)) {
        throw readableError(
          'This PDF has no selectable text, and local OCR could not read its pages. Paste the spec text, upload clearer page images, or use Gemini AI.'
        );
      }
      throw error;
    }
    return text;
  } catch (error) {
    if (error?.readable) throw error;
    throw readableError(`Could not read the text in this PDF (${errorMessage(error)}). Paste the text or use Gemini AI.`);
  } finally {
    try {
      if (typeof pdfDocument.destroy === 'function') await pdfDocument.destroy();
    } catch {
      // Ignore cleanup errors from malformed PDFs.
    }
  }
}

/** Runs offline English OCR on a PNG, JPG, or WebP image buffer. */
export async function extractTextFromImageBuffer(buffer, options = {}) {
  const bytes = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || []);
  validateImageBuffer(bytes);
  return runExclusiveOcr(() => recognizeImagesWithWorker([{ bytes }], options));
}
