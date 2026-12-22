import {
  CableConnection,
  CanvasSheet,
  PlacedDevice,
  ProjectMetadata,
} from '../types/cad';
import {
  getCableCommissioningStatus,
  getDeviceCommissioningStatus,
  getProjectDevices,
  getUniqueProjectCables,
} from './commissioning';
import { QR_MAX_BYTES } from './qrCode';

export interface FieldQrTarget {
  projectId: string;
  sheetId: string;
  deviceId?: string;
  cableId?: string;
  tag?: string;
}

export interface FieldQrItem {
  key: string;
  kind: 'cable' | 'device';
  id: string;
  label: string;
  subtitle: string;
  sheetId: string;
  sheetNumber: string;
  sheetName: string;
  status: string;
  evidenceCount: number;
  target: FieldQrTarget;
  link: string;
  compactLink: string;
}

export function buildFieldQrBaseUrl(): string {
  if (typeof window !== 'undefined' && window.location) {
    return `${window.location.origin}${window.location.pathname}`;
  }
  return 'https://schemav.local/';
}

export function buildCompactFieldQrLink(target: FieldQrTarget): string {
  const params = new URLSearchParams();
  params.set('p', target.projectId);
  params.set('s', target.sheetId);
  if (target.deviceId) params.set('d', target.deviceId);
  if (target.cableId) params.set('c', target.cableId);
  if (target.tag) params.set('t', target.tag);
  return `schemav:field?${params.toString()}`;
}

function utf8Length(value: string): number {
  return new TextEncoder().encode(value).length;
}

/**
 * Builds a scannable link to open the project at a specific sheet/device/cable.
 * Uses a full web URL while it fits in the QR payload; falls back to a compact
 * in-app URI for unusually long project or entity ids.
 */
export function buildFieldQrLink(target: FieldQrTarget, baseUrl: string = buildFieldQrBaseUrl()): string {
  try {
    const url = new URL(baseUrl);
    url.search = '';
    url.hash = '';
    const params = url.searchParams;
    params.set('field', '1');
    params.set('p', target.projectId);
    params.set('s', target.sheetId);
    if (target.deviceId) params.set('d', target.deviceId);
    if (target.cableId) params.set('c', target.cableId);
    if (target.tag) params.set('t', target.tag);
    const full = url.toString();
    if (utf8Length(full) <= QR_MAX_BYTES) return full;
  } catch {
    // Fall through to compact URI.
  }
  return buildCompactFieldQrLink(target);
}

/**
 * Parses a QR deep link (full web URL, compact schemav: URI, or query string).
 * Returns null if the payload is not a SchemAV field target.
 */
export function parseFieldQrLink(input: string): FieldQrTarget | null {
  const trimmed = (input || '').trim();
  if (!trimmed) return null;

  let params: URLSearchParams | null = null;
  if (/^schemav:field\?/i.test(trimmed)) {
    params = new URLSearchParams(trimmed.slice('schemav:field?'.length));
  } else if (trimmed.startsWith('?')) {
    params = new URLSearchParams(trimmed.slice(1));
  } else if (/^https?:\/\//i.test(trimmed)) {
    try {
      const url = new URL(trimmed);
      const field = url.searchParams.get('field');
      const hasTarget = url.searchParams.has('p') && url.searchParams.has('s');
      if (field === '1' || (field !== null && hasTarget)) {
        params = url.searchParams;
      }
    } catch {
      return null;
    }
  }

  if (!params) return null;
  const projectId = (params.get('p') || '').trim();
  const sheetId = (params.get('s') || '').trim();
  if (!projectId || !sheetId) return null;

  const deviceId = (params.get('d') || '').trim() || undefined;
  const cableId = (params.get('c') || '').trim() || undefined;
  const tag = (params.get('t') || '').trim() || undefined;
  if (!deviceId && !cableId) return null;
  return {
    projectId,
    sheetId,
    ...(deviceId ? { deviceId } : {}),
    ...(cableId ? { cableId } : {}),
    ...(tag ? { tag } : {}),
  };
}

export function getSheetDisplayNumber(sheet: CanvasSheet): string {
  return sheet.sheetNumber || sheet.id;
}

export function collectFieldQrItems(
  sheets: CanvasSheet[],
  metadata: ProjectMetadata,
  baseUrl?: string
): FieldQrItem[] {
  const items: FieldQrItem[] = [];
  const sheetById = new Map(sheets.map((sheet) => [sheet.id, sheet]));

  for (const entry of getUniqueProjectCables(sheets)) {
    const cable: CableConnection = entry.cable;
    const sheet = sheetById.get(entry.primarySheetId) || sheets[0];
    if (!sheet) continue;
    const fromTag = entry.fromDevice?.deviceTag || entry.fromDevice?.customName || entry.fromDevice?.model || 'Src';
    const toTag = entry.toDevice?.deviceTag || entry.toDevice?.customName || entry.toDevice?.model || 'Dst';
    const target: FieldQrTarget = {
      projectId: metadata.id,
      sheetId: sheet.id,
      cableId: cable.id,
      tag: cable.cableIdTag,
    };
    items.push({
      key: `cable:${cable.id}`,
      kind: 'cable',
      id: cable.id,
      label: cable.cableIdTag,
      subtitle: `${fromTag}:${entry.fromPortName} → ${toTag}:${entry.toPortName}`,
      sheetId: sheet.id,
      sheetNumber: sheet.sheetNumber,
      sheetName: sheet.name,
      status: getCableCommissioningStatus(cable),
      evidenceCount: cable.commissioning?.evidence?.length || 0,
      target,
      link: buildFieldQrLink(target, baseUrl),
      compactLink: buildCompactFieldQrLink(target),
    });
  }

  for (const entry of getProjectDevices(sheets)) {
    const device: PlacedDevice = entry.device;
    const sheet = sheetById.get(entry.sheetId) || sheets[0];
    if (!sheet) continue;
    const tag = device.deviceTag || device.customName || device.model || 'Device';
    const target: FieldQrTarget = {
      projectId: metadata.id,
      sheetId: sheet.id,
      deviceId: device.id,
      tag,
    };
    items.push({
      key: `device:${device.id}`,
      kind: 'device',
      id: device.id,
      label: tag,
      subtitle: `${device.manufacturer} ${device.model}`.trim() || device.category,
      sheetId: entry.sheetId,
      sheetNumber: entry.sheetNumber,
      sheetName: entry.sheetName,
      status: getDeviceCommissioningStatus(device),
      evidenceCount: device.commissioning?.evidence?.length || 0,
      target,
      link: buildFieldQrLink(target, baseUrl),
      compactLink: buildCompactFieldQrLink(target),
    });
  }

  return items.sort((a, b) => {
    if (a.sheetNumber !== b.sheetNumber) return a.sheetNumber.localeCompare(b.sheetNumber);
    if (a.kind !== b.kind) return a.kind === 'device' ? -1 : 1;
    return a.label.localeCompare(b.label);
  });
}

/** Finds a field QR item by scanned link or by typed asset/cable tag. */
export function resolveFieldQrInput(input: string, items: FieldQrItem[]): FieldQrItem | FieldQrTarget | null {
  const parsed = parseFieldQrLink(input);
  if (parsed) return parsed;
  const query = input.trim().toLowerCase();
  if (!query) return null;
  return (
    items.find((item) => item.label.toLowerCase() === query) ||
    items.find((item) => item.label.toLowerCase().includes(query)) ||
    null
  );
}
