/**
 * Browser capture payload helpers.
 *
 * A capture link carries the product page text in the URL fragment:
 *   #spec-capture=z.<compressed-base64url-json>  (deflate-raw)
 *   #spec-capture=p.<base64url-json>             (plain fallback)
 *
 * The codec matches browser-extension/capture-runtime.js so bookmarklets and
 * the extension can hand captures to the app without a server request.
 */
export const SPEC_CAPTURE_KEY = 'spec-capture';
export const SPEC_CAPTURE_MAX_TEXT = 24000;
const SPEC_CAPTURE_MIN_TEXT = 20;
const MAX_TITLE_CHARS = 200;

export type SpecCaptureSource = 'browser' | 'bookmarklet' | 'extension';

export interface SpecCapturePayload {
  v: 1;
  url: string;
  title: string;
  text: string;
  capturedAt: string;
  source: SpecCaptureSource;
}

function compactLength(value: string): number {
  return String(value || '').replace(/\s+/g, '').length;
}

function cleanInline(value: unknown): string {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

export function normalizeCaptureText(value: unknown, maxChars = SPEC_CAPTURE_MAX_TEXT): string {
  const limit = Number.isFinite(maxChars) && maxChars > 0 ? maxChars : SPEC_CAPTURE_MAX_TEXT;
  let text = String(value || '')
    .replace(/\u0000/g, '')
    .replace(/[\u0001-\u0008\u000b\u000c\u000e-\u001f]/g, ' ')
    .replace(/\u00a0/g, ' ')
    .replace(/\u200b/g, '')
    .replace(/\r\n?/g, '\n')
    .replace(/\t+/g, ' | ')
    .replace(/[ \f\v]+/g, ' ')
    .split('\n')
    .map((line) => line.trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (text.length > limit) {
    let cut = text.slice(0, limit);
    const breakAt = cut.lastIndexOf('\n');
    if (breakAt > limit * 0.7) cut = cut.slice(0, breakAt);
    text = cut.trim();
  }
  return text;
}

function sanitizeCaptureUrl(value: unknown): string {
  const text = String(value || '').trim();
  if (!text) return '';
  try {
    const parsed = new URL(text);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : '';
  } catch {
    return '';
  }
}

export function sanitizeSpecCapturePayload(raw: unknown): SpecCapturePayload | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const text = normalizeCaptureText(record.text, SPEC_CAPTURE_MAX_TEXT);
  if (compactLength(text) < SPEC_CAPTURE_MIN_TEXT) return null;
  const source: SpecCaptureSource =
    record.source === 'extension' || record.source === 'bookmarklet' ? record.source : 'browser';
  const capturedAt =
    typeof record.capturedAt === 'string' && Number.isFinite(Date.parse(record.capturedAt))
      ? record.capturedAt
      : new Date().toISOString();
  return {
    v: 1,
    url: sanitizeCaptureUrl(record.url),
    title: cleanInline(record.title).slice(0, MAX_TITLE_CHARS),
    text,
    capturedAt,
    source,
  };
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(value: string): Uint8Array {
  let b64 = String(value || '').replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4) b64 += '=';
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function deflateBytes(bytes: Uint8Array): Promise<Uint8Array | null> {
  if (
    typeof CompressionStream === 'undefined' ||
    typeof Blob === 'undefined' ||
    typeof Response === 'undefined'
  ) {
    return null;
  }
  try {
    const stream = new Blob([bytes as unknown as BlobPart])
      .stream()
      .pipeThrough(new CompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch {
    return null;
  }
}

async function inflateBytes(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as unknown as BlobPart])
    .stream()
    .pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function encodeSpecCapturePayload(raw: unknown): Promise<string> {
  const payload = sanitizeSpecCapturePayload(raw);
  if (!payload) throw new Error('No readable product text was found on this page.');
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  const packed = await deflateBytes(bytes);
  if (packed && packed.length > 0) return `z.${bytesToBase64Url(packed)}`;
  return `p.${bytesToBase64Url(bytes)}`;
}

export async function decodeSpecCaptureToken(token: string): Promise<SpecCapturePayload | null> {
  try {
    const value = String(token || '').trim();
    const prefix = value.slice(0, 2);
    let bytes = base64UrlToBytes(value.slice(2));
    if (prefix === 'z.') bytes = await inflateBytes(bytes);
    else if (prefix !== 'p.') return null;
    const parsed = JSON.parse(new TextDecoder().decode(bytes));
    return sanitizeSpecCapturePayload(parsed);
  } catch {
    return null;
  }
}

export function normalizeSpecCaptureBase(baseUrl: string): string {
  const value = String(baseUrl || '').trim() || 'http://localhost:3000';
  if (/^schemav:/i.test(value)) {
    const custom = value.replace(/#.*$/, '').replace(/\/+$/, '');
    return custom || 'schemav://capture';
  }
  const parsed = new URL(value);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('The SchemAV address must start with http:// or https://.');
  }
  parsed.hash = '';
  return parsed.toString();
}

export async function buildSpecCaptureUrl(baseUrl: string, rawPayload: unknown): Promise<string> {
  const target = normalizeSpecCaptureBase(baseUrl);
  const token = await encodeSpecCapturePayload(rawPayload);
  return `${target}#${SPEC_CAPTURE_KEY}=${token}`;
}

/** Returns the capture token from a hash or query parameter on http(s) or schemav: links. */
export function extractSpecCaptureToken(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    const hash = parsed.hash.replace(/^#/, '');
    if (hash) {
      const hashParams = new URLSearchParams(hash.startsWith('?') ? hash.slice(1) : hash);
      const hashToken = hashParams.get(SPEC_CAPTURE_KEY);
      if (hashToken) return hashToken;
    }
    return parsed.searchParams.get(SPEC_CAPTURE_KEY);
  } catch {
    return null;
  }
}

export function hasSpecCaptureToken(rawUrl: string): boolean {
  return Boolean(extractSpecCaptureToken(rawUrl));
}

/** Removes only the capture parameter while keeping other query and hash parameters. */
export function stripSpecCaptureFromUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return rawUrl;
    parsed.searchParams.delete(SPEC_CAPTURE_KEY);
    const rawHash = parsed.hash.replace(/^#/, '');
    if (rawHash) {
      const hashParams = new URLSearchParams(rawHash.startsWith('?') ? rawHash.slice(1) : rawHash);
      if (hashParams.has(SPEC_CAPTURE_KEY)) {
        hashParams.delete(SPEC_CAPTURE_KEY);
        const rest = hashParams.toString();
        parsed.hash = rest ? `#${rest}` : '';
      }
    }
    return parsed.toString();
  } catch {
    return rawUrl;
  }
}

/** Selects the target for a bookmarklet generated in the current SchemAV window. */
export function getBrowserCaptureTargetBase(win?: {
  location?: { protocol?: string; origin?: string; pathname?: string };
  desktopEnv?: { isElectron?: boolean };
}): string {
  const target = win ?? (typeof window !== 'undefined' ? window : undefined);
  const protocol = target?.location?.protocol || '';
  if (target?.desktopEnv?.isElectron || protocol === 'file:' || protocol === '') {
    return 'schemav://capture';
  }
  if (protocol === 'http:' || protocol === 'https:') {
    return `${target?.location?.origin || ''}${target?.location?.pathname || '/'}`;
  }
  return 'schemav://capture';
}

export function assembleBrowserCaptureBookmarklet(baseUrl: string, runtimeSource: string): string {
  const target = JSON.stringify(baseUrl);
  const runtime = String(runtimeSource || '').trim();
  const code = `(function(){${runtime}\nvar target=${target};\n(async function(){try{var payload=SchemavCapture.extractPagePayload();payload.source='bookmarklet';var url=await SchemavCapture.buildUrl(target,payload);var opened=window.open(url,'_blank');if(opened){try{opened.opener=null;}catch(e){}}else{window.location.href=url;}}catch(error){window.alert('SchemAV capture failed: '+(error&&error.message?error.message:error));}})();})()`;
  return `javascript:${encodeURIComponent(code)}`;
}
