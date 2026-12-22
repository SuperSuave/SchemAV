import { CommissioningEvidence, CommissioningEvidenceKind } from '../types/cad';

export const MAX_EVIDENCE_ITEMS = 12;
export const MAX_EVIDENCE_FILE_BYTES = 15 * 1024 * 1024;
export const EVIDENCE_MAX_DIMENSION = 1100;

export const EVIDENCE_KIND_LABELS: Record<CommissioningEvidenceKind, string> = {
  photo: 'Photo',
  screenshot: 'Screenshot',
  signature: 'Signature',
};

export function createEvidenceId(now: number = Date.now()): string {
  return `ev-${now}-${Math.random().toString(36).slice(2, 8)}`;
}

/** True for statuses where closeout evidence is expected (Fault and Verified). */
export function needsCloseoutEvidence(status: string | undefined): boolean {
  return status === 'fault' || status === 'verified';
}

export function addEvidenceItem(
  list: CommissioningEvidence[] | undefined,
  item: CommissioningEvidence,
  maxItems: number = MAX_EVIDENCE_ITEMS
): CommissioningEvidence[] {
  const current = list ? [...list] : [];
  const existingIdx = current.findIndex((entry) => entry.id === item.id);
  if (existingIdx >= 0) {
    current[existingIdx] = item;
    return current;
  }
  current.push(item);
  while (current.length > maxItems) current.shift();
  return current;
}

export function removeEvidenceItem(
  list: CommissioningEvidence[] | undefined,
  evidenceId: string
): CommissioningEvidence[] | undefined {
  if (!list) return undefined;
  const next = list.filter((entry) => entry.id !== evidenceId);
  return next.length > 0 ? next : undefined;
}

/** Unions evidence lists by id, keeping the earliest copy of each id in capture order. */
export function mergeEvidenceLists(
  current?: CommissioningEvidence[],
  incoming?: CommissioningEvidence[]
): CommissioningEvidence[] | undefined {
  if (!current?.length && !incoming?.length) return undefined;
  const byId = new Map<string, CommissioningEvidence>();
  for (const item of current || []) byId.set(item.id, { ...item });
  for (const item of incoming || []) {
    if (!byId.has(item.id)) byId.set(item.id, { ...item });
  }
  return Array.from(byId.values()).sort((a, b) => a.capturedAt.localeCompare(b.capturedAt));
}

export function isImageDataUrl(value: string): boolean {
  return /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(value);
}

export function isValidEvidenceItem(value: unknown): value is CommissioningEvidence {
  if (!value || typeof value !== 'object') return false;
  const item = value as Partial<CommissioningEvidence>;
  return (
    typeof item.id === 'string' &&
    item.id.length > 0 &&
    (item.kind === 'photo' || item.kind === 'screenshot' || item.kind === 'signature') &&
    typeof item.dataUrl === 'string' &&
    isImageDataUrl(item.dataUrl) &&
    typeof item.capturedAt === 'string'
  );
}

export function filterValidEvidence(list: unknown): CommissioningEvidence[] {
  return Array.isArray(list) ? list.filter(isValidEvidenceItem) : [];
}

export function formatEvidenceTimestamp(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('Could not read the selected image.'));
    reader.readAsDataURL(file);
  });
}

function loadImageElement(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('The selected file is not a readable image.'));
    image.src = dataUrl;
  });
}

/**
 * Downsizes and compresses an image data URL for offline storage in the project.
 * Returns a JPEG data URL (white matte) unless the image is already small.
 */
export async function compressEvidenceDataUrl(
  dataUrl: string,
  options: { maxDimension?: number; quality?: number; keepPng?: boolean } = {}
): Promise<string> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') return dataUrl;
  const maxDimension = options.maxDimension ?? EVIDENCE_MAX_DIMENSION;
  const quality = options.quality ?? 0.78;
  const image = await loadImageElement(dataUrl);
  const width = image.naturalWidth || image.width;
  const height = image.naturalHeight || image.height;
  if (!width || !height) return dataUrl;

  const scale = Math.min(1, maxDimension / Math.max(width, height));
  const targetW = Math.max(1, Math.round(width * scale));
  const targetH = Math.max(1, Math.round(height * scale));
  const keepPng =
    options.keepPng === true ||
    (dataUrl.startsWith('data:image/png') && dataUrl.length < 180_000 && scale === 1);
  if (scale === 1 && keepPng && dataUrl.length < 400_000) return dataUrl;

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return dataUrl;
  if (!keepPng) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetW, targetH);
  }
  ctx.drawImage(image, 0, 0, targetW, targetH);
  if (keepPng) {
    const png = canvas.toDataURL('image/png');
    return png.length < dataUrl.length || scale < 1 ? png : dataUrl;
  }
  return canvas.toDataURL('image/jpeg', quality);
}

/** Converts a picked/captured image file into a compressed evidence record. */
export async function fileToEvidence(
  file: File,
  kind: CommissioningEvidenceKind,
  capturedBy?: string
): Promise<CommissioningEvidence> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Choose an image file (PNG, JPG, WebP, or screenshot).');
  }
  if (file.size > MAX_EVIDENCE_FILE_BYTES) {
    throw new Error('Image is larger than 15 MB. Choose a smaller photo or screenshot.');
  }
  const rawDataUrl = await readFileAsDataUrl(file);
  const compressed = await compressEvidenceDataUrl(rawDataUrl, { keepPng: kind === 'screenshot' });
  return {
    id: createEvidenceId(),
    kind,
    dataUrl: compressed,
    capturedAt: new Date().toISOString(),
    capturedBy: capturedBy?.trim() || undefined,
    fileName: file.name || undefined,
  };
}

export function evidenceFileName(item: CommissioningEvidence): string {
  return item.fileName || `${item.kind}-${item.id}.jpg`;
}
