import {
  CableCommissioningRecord,
  CableCommissioningStatus,
  CableConnection,
  CanvasSheet,
  DeviceCommissioningRecord,
  DeviceCommissioningStatus,
  PlacedDevice,
  ProjectMetadata,
} from '../types/cad';
import { METERS_TO_FEET } from '../data/cableLibrary';
import { mergeEvidenceLists } from './evidence';

export const PROJECT_STORAGE_KEY = 'schemav_active_project_v1';

export interface CableStatusMeta {
  status: CableCommissioningStatus;
  label: string;
  shortLabel: string;
  canvasTag: string;
  strokeColor: string;
  dashed: boolean;
  textClass: string;
  borderClass: string;
  bgClass: string;
}

export const CABLE_STATUS_ORDER: CableCommissioningStatus[] = [
  'unpulled',
  'pulled',
  'terminated',
  'tested',
  'verified',
  'fault',
];

export const CABLE_STATUS_META: Record<CableCommissioningStatus, CableStatusMeta> = {
  unpulled: {
    status: 'unpulled',
    label: 'Unpulled',
    shortLabel: 'Unpulled',
    canvasTag: 'UNPULLED',
    strokeColor: '#64748b',
    dashed: true,
    textClass: 'text-slate-400',
    borderClass: 'border-slate-600/70',
    bgClass: 'bg-slate-800/70',
  },
  pulled: {
    status: 'pulled',
    label: 'Pulled',
    shortLabel: 'Pulled',
    canvasTag: 'PULLED',
    strokeColor: '#38bdf8',
    dashed: false,
    textClass: 'text-sky-300',
    borderClass: 'border-sky-500/50',
    bgClass: 'bg-sky-500/15',
  },
  terminated: {
    status: 'terminated',
    label: 'Terminated',
    shortLabel: 'Term',
    canvasTag: 'TERM',
    strokeColor: '#818cf8',
    dashed: false,
    textClass: 'text-indigo-300',
    borderClass: 'border-indigo-500/50',
    bgClass: 'bg-indigo-500/15',
  },
  tested: {
    status: 'tested',
    label: 'Continuity Tested',
    shortLabel: 'Tested',
    canvasTag: 'TESTED',
    strokeColor: '#22d3ee',
    dashed: false,
    textClass: 'text-cyan-300',
    borderClass: 'border-cyan-500/50',
    bgClass: 'bg-cyan-500/15',
  },
  verified: {
    status: 'verified',
    label: 'Signal Verified',
    shortLabel: 'Verified',
    canvasTag: '✓ VERIFIED',
    strokeColor: '#10b981',
    dashed: false,
    textClass: 'text-emerald-300',
    borderClass: 'border-emerald-500/50',
    bgClass: 'bg-emerald-500/15',
  },
  fault: {
    status: 'fault',
    label: 'Fault / Re-Term',
    shortLabel: 'Fault',
    canvasTag: 'FAULT',
    strokeColor: '#ef4444',
    dashed: false,
    textClass: 'text-rose-300',
    borderClass: 'border-rose-500/60',
    bgClass: 'bg-rose-500/20',
  },
};

export interface DeviceStatusMeta {
  status: DeviceCommissioningStatus;
  label: string;
  shortLabel: string;
  accentHex: string;
  textClass: string;
  borderClass: string;
  bgClass: string;
}

export const DEVICE_STATUS_ORDER: DeviceCommissioningStatus[] = [
  'pending',
  'mounted',
  'powered',
  'configured',
  'verified',
  'fault',
];

export const DEVICE_STATUS_META: Record<DeviceCommissioningStatus, DeviceStatusMeta> = {
  pending: {
    status: 'pending',
    label: 'Pending',
    shortLabel: 'Pending',
    accentHex: '#64748b',
    textClass: 'text-slate-400',
    borderClass: 'border-slate-600/70',
    bgClass: 'bg-slate-800/80',
  },
  mounted: {
    status: 'mounted',
    label: 'Mounted',
    shortLabel: 'Mounted',
    accentHex: '#38bdf8',
    textClass: 'text-sky-300',
    borderClass: 'border-sky-500/50',
    bgClass: 'bg-sky-500/15',
  },
  powered: {
    status: 'powered',
    label: 'Powered',
    shortLabel: 'Powered',
    accentHex: '#818cf8',
    textClass: 'text-indigo-300',
    borderClass: 'border-indigo-500/50',
    bgClass: 'bg-indigo-500/15',
  },
  configured: {
    status: 'configured',
    label: 'Configured',
    shortLabel: 'Config',
    accentHex: '#22d3ee',
    textClass: 'text-cyan-300',
    borderClass: 'border-cyan-500/50',
    bgClass: 'bg-cyan-500/15',
  },
  verified: {
    status: 'verified',
    label: 'Verified',
    shortLabel: 'Verified',
    accentHex: '#10b981',
    textClass: 'text-emerald-300',
    borderClass: 'border-emerald-500/50',
    bgClass: 'bg-emerald-500/15',
  },
  fault: {
    status: 'fault',
    label: 'Fault',
    shortLabel: 'Fault',
    accentHex: '#ef4444',
    textClass: 'text-rose-300',
    borderClass: 'border-rose-500/60',
    bgClass: 'bg-rose-500/20',
  },
};

export function getCableCommissioningStatus(cable: CableConnection): CableCommissioningStatus {
  return cable.commissioning?.status ?? 'unpulled';
}

export function getDeviceCommissioningStatus(device: PlacedDevice): DeviceCommissioningStatus {
  return device.commissioning?.status ?? 'pending';
}

export interface ProjectCableEntry {
  cable: CableConnection;
  primarySheetId: string;
  primarySheetNumber: string;
  sheetIds: string[];
  sheetNumbers: string[];
  fromDevice?: PlacedDevice;
  toDevice?: PlacedDevice;
  fromPortName: string;
  toPortName: string;
}

/**
 * Deduplicates cables across sheets (cross-sheet runs appear on both source & dest sheets)
 * and resolves endpoint device & port metadata for schedules, labels, and commissioning lists.
 */
export function getUniqueProjectCables(
  sheets: CanvasSheet[],
  scopeSheetId?: string
): ProjectCableEntry[] {
  const allDevices = sheets.flatMap((s) => s.devices);
  const deviceMap = new Map(allDevices.map((d) => [d.id, d]));
  const targetSheets = scopeSheetId ? sheets.filter((s) => s.id === scopeSheetId) : sheets;

  const entryMap = new Map<string, ProjectCableEntry>();

  for (const sheet of targetSheets) {
    for (const cable of sheet.cables) {
      const existing = entryMap.get(cable.id);
      if (existing) {
        if (!existing.sheetIds.includes(sheet.id)) {
          existing.sheetIds.push(sheet.id);
          existing.sheetNumbers.push(sheet.sheetNumber);
        }
        continue;
      }

      const fromDevice = deviceMap.get(cable.fromDeviceId);
      const toDevice = deviceMap.get(cable.toDeviceId);
      const fromPort = fromDevice
        ? [...fromDevice.inputs, ...fromDevice.outputs].find((p) => p.id === cable.fromPortId)
        : undefined;
      const toPort = toDevice
        ? [...toDevice.inputs, ...toDevice.outputs].find((p) => p.id === cable.toPortId)
        : undefined;

      entryMap.set(cable.id, {
        cable,
        primarySheetId: cable.fromSheetId || sheet.id,
        primarySheetNumber: sheet.sheetNumber,
        sheetIds: [sheet.id],
        sheetNumbers: [sheet.sheetNumber],
        fromDevice,
        toDevice,
        fromPortName: fromPort?.name || cable.fromPortId,
        toPortName: toPort?.name || cable.toPortId,
      });
    }
  }

  return Array.from(entryMap.values());
}

export interface ProjectDeviceEntry {
  device: PlacedDevice;
  sheetId: string;
  sheetNumber: string;
  sheetName: string;
}

export function getProjectDevices(
  sheets: CanvasSheet[],
  scopeSheetId?: string
): ProjectDeviceEntry[] {
  const targetSheets = scopeSheetId ? sheets.filter((s) => s.id === scopeSheetId) : sheets;
  return targetSheets.flatMap((sheet) =>
    sheet.devices.map((device) => ({
      device,
      sheetId: sheet.id,
      sheetNumber: sheet.sheetNumber,
      sheetName: sheet.name,
    }))
  );
}

export interface CommissioningStats {
  totalCables: number;
  verifiedCables: number;
  faultCables: number;
  remainingCables: number;
  cableByStatus: Record<CableCommissioningStatus, number>;
  totalDevices: number;
  verifiedDevices: number;
  faultDevices: number;
  remainingDevices: number;
  deviceByStatus: Record<DeviceCommissioningStatus, number>;
  totalItems: number;
  verifiedItems: number;
  faultItems: number;
  completionPercent: number;
}

export function computeCommissioningStats(
  sheets: CanvasSheet[],
  scopeSheetId?: string
): CommissioningStats {
  const uniqueCables = getUniqueProjectCables(sheets, scopeSheetId);
  const devices = getProjectDevices(sheets, scopeSheetId);

  const cableByStatus: Record<CableCommissioningStatus, number> = {
    unpulled: 0,
    pulled: 0,
    terminated: 0,
    tested: 0,
    verified: 0,
    fault: 0,
  };

  for (const entry of uniqueCables) {
    const status = getCableCommissioningStatus(entry.cable);
    cableByStatus[status] += 1;
  }

  const deviceByStatus: Record<DeviceCommissioningStatus, number> = {
    pending: 0,
    mounted: 0,
    powered: 0,
    configured: 0,
    verified: 0,
    fault: 0,
  };

  for (const entry of devices) {
    const status = getDeviceCommissioningStatus(entry.device);
    deviceByStatus[status] += 1;
  }

  const totalCables = uniqueCables.length;
  const verifiedCables = cableByStatus.verified;
  const faultCables = cableByStatus.fault;
  const remainingCables = totalCables - verifiedCables;

  const totalDevices = devices.length;
  const verifiedDevices = deviceByStatus.verified;
  const faultDevices = deviceByStatus.fault;
  const remainingDevices = totalDevices - verifiedDevices;

  const totalItems = totalCables + totalDevices;
  const verifiedItems = verifiedCables + verifiedDevices;
  const faultItems = faultCables + faultDevices;
  const completionPercent = totalItems > 0 ? Math.round((verifiedItems / totalItems) * 100) : 0;

  return {
    totalCables,
    verifiedCables,
    faultCables,
    remainingCables,
    cableByStatus,
    totalDevices,
    verifiedDevices,
    faultDevices,
    remainingDevices,
    deviceByStatus,
    totalItems,
    verifiedItems,
    faultItems,
    completionPercent,
  };
}

export interface LengthVarianceResult {
  plannedMeters: number;
  actualMeters: number;
  deltaMeters: number;
  deltaFeet: number;
  deltaPercent: number;
  formattedMeters: string;
  formattedFeet: string;
  isOverrun: boolean;
  isUnderrun: boolean;
}

export function computeLengthVariance(
  plannedMeters: number | undefined,
  actualMeters: number | undefined
): LengthVarianceResult | null {
  if (
    actualMeters === undefined ||
    actualMeters === null ||
    !Number.isFinite(actualMeters) ||
    actualMeters <= 0
  ) {
    return null;
  }
  const planned = plannedMeters && plannedMeters > 0 ? plannedMeters : 5.0;
  const deltaMeters = Math.round((actualMeters - planned) * 10) / 10;
  const deltaFeet = Math.round(deltaMeters * METERS_TO_FEET * 10) / 10;
  const deltaPercent = Math.round(((actualMeters - planned) / planned) * 100);
  const sign = deltaMeters > 0 ? '+' : '';
  const pctSign = deltaPercent > 0 ? '+' : '';

  return {
    plannedMeters: planned,
    actualMeters,
    deltaMeters,
    deltaFeet,
    deltaPercent,
    formattedMeters: `${sign}${deltaMeters.toFixed(1)} m (${pctSign}${deltaPercent}%)`,
    formattedFeet: `${sign}${deltaFeet.toFixed(1)} ft (${pctSign}${deltaPercent}%)`,
    isOverrun: deltaMeters > 0.05,
    isUnderrun: deltaMeters < -0.05,
  };
}

/**
 * Formats MAC addresses cleanly into uppercase colon-delimited pairs (AA:BB:CC:DD:EE:FF).
 * Accepts raw hex strings, hyphen-delimited (aa-bb-cc-dd-ee-ff), or Cisco dot format (aabb.ccdd.eeff).
 */
export function formatMacAddress(raw: string): string {
  const cleanHex = raw.replace(/[^0-9a-fA-F]/g, '').toUpperCase().slice(0, 12);
  if (cleanHex.length === 0) return '';
  const pairs: string[] = [];
  for (let i = 0; i < cleanHex.length; i += 2) {
    pairs.push(cleanHex.slice(i, i + 2));
  }
  return pairs.join(':');
}

export function isValidMacAddress(mac?: string): boolean {
  if (!mac) return false;
  return /^([0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(mac.trim().toUpperCase());
}

export interface CommissioningQueueItem {
  type: 'cable' | 'device';
  id: string;
  sheetId: string;
  label: string;
  status: CableCommissioningStatus | DeviceCommissioningStatus;
}

export function getUnverifiedQueue(
  sheets: CanvasSheet[],
  kind: 'cable' | 'device'
): CommissioningQueueItem[] {
  if (kind === 'cable') {
    return getUniqueProjectCables(sheets)
      .filter((entry) => getCableCommissioningStatus(entry.cable) !== 'verified')
      .map((entry) => ({
        type: 'cable' as const,
        id: entry.cable.id,
        sheetId: entry.primarySheetId,
        label: entry.cable.cableIdTag,
        status: getCableCommissioningStatus(entry.cable),
      }));
  }

  return getProjectDevices(sheets)
    .filter((entry) => getDeviceCommissioningStatus(entry.device) !== 'verified')
    .map((entry) => ({
      type: 'device' as const,
      id: entry.device.id,
      sheetId: entry.sheetId,
      label: entry.device.deviceTag || entry.device.customName || entry.device.model,
      status: getDeviceCommissioningStatus(entry.device),
    }));
}

export function getAdjacentQueueTarget(
  queue: CommissioningQueueItem[],
  currentId: string | null,
  direction: 'prev' | 'next'
): CommissioningQueueItem | null {
  if (queue.length === 0) return null;
  if (!currentId) return direction === 'next' ? queue[0] : queue[queue.length - 1];

  const idx = queue.findIndex((item) => item.id === currentId);
  if (idx === -1) {
    return direction === 'next' ? queue[0] : queue[queue.length - 1];
  }
  const nextIdx =
    direction === 'next'
      ? (idx + 1) % queue.length
      : (idx - 1 + queue.length) % queue.length;
  return queue[nextIdx];
}

export function formatTimestampNow(): string {
  return new Date().toISOString().replace('T', ' ').slice(0, 16);
}

export interface PersistedProjectBundle {
  version: number;
  savedAt: string;
  activeSheetId: string;
  metadata: ProjectMetadata;
  sheets: CanvasSheet[];
}

export function loadPersistedProject(): PersistedProjectBundle | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(PROJECT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedProjectBundle>;
    if (
      !parsed ||
      !Array.isArray(parsed.sheets) ||
      parsed.sheets.length === 0 ||
      !parsed.metadata ||
      typeof parsed.metadata.name !== 'string'
    ) {
      return null;
    }
    const validActiveSheetId =
      typeof parsed.activeSheetId === 'string' &&
      parsed.sheets.some((s) => s.id === parsed.activeSheetId)
        ? parsed.activeSheetId
        : parsed.sheets[0].id;
    return {
      version: 1,
      savedAt: parsed.savedAt || new Date().toISOString(),
      activeSheetId: validActiveSheetId,
      metadata: parsed.metadata,
      sheets: parsed.sheets,
    };
  } catch {
    return null;
  }
}

export function savePersistedProject(
  metadata: ProjectMetadata,
  sheets: CanvasSheet[],
  activeSheetId: string
): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return false;
  try {
    const payload: PersistedProjectBundle = {
      version: 1,
      savedAt: new Date().toISOString(),
      activeSheetId,
      metadata,
      sheets,
    };
    window.localStorage.setItem(PROJECT_STORAGE_KEY, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export function mergeCableCommissioning(
  existing: CableCommissioningRecord | undefined,
  updates: Partial<CableCommissioningRecord>
): CableCommissioningRecord {
  return {
    status: existing?.status ?? 'unpulled',
    ...existing,
    ...updates,
    updatedAt: updates.updatedAt ?? formatTimestampNow(),
  };
}

export function mergeDeviceCommissioning(
  existing: DeviceCommissioningRecord | undefined,
  updates: Partial<DeviceCommissioningRecord>
): DeviceCommissioningRecord {
  return {
    status: existing?.status ?? 'pending',
    ...existing,
    ...updates,
    updatedAt: updates.updatedAt ?? formatTimestampNow(),
  };
}

function commissioningTime(value?: string): number {
  if (!value) return 0;
  const normalized = value.includes('T') ? value : value.replace(' ', 'T');
  const parsed = Date.parse(normalized);
  return Number.isNaN(parsed) ? 0 : parsed;
}

/**
 * Merges two commissioning records from different sources (e.g. team sync):
 * the newer record wins for scalar fields, while evidence attachments from
 * both sides are preserved by id.
 */
export function mergeCableCommissioningRecords(
  current: CableCommissioningRecord | undefined,
  incoming: CableCommissioningRecord | undefined
): CableCommissioningRecord {
  const incomingIsNewer = commissioningTime(incoming?.updatedAt) >= commissioningTime(current?.updatedAt);
  const base = incomingIsNewer ? incoming : current;
  const mergedEvidence = mergeEvidenceLists(current?.evidence, incoming?.evidence);
  const next: CableCommissioningRecord = {
    ...(base || { status: 'unpulled' as CableCommissioningStatus }),
  };
  if (!base) next.status = 'unpulled';
  delete next.evidence;
  if (mergedEvidence?.length) next.evidence = mergedEvidence;
  return next;
}

export function mergeDeviceCommissioningRecords(
  current: DeviceCommissioningRecord | undefined,
  incoming: DeviceCommissioningRecord | undefined
): DeviceCommissioningRecord {
  const incomingIsNewer = commissioningTime(incoming?.updatedAt) >= commissioningTime(current?.updatedAt);
  const base = incomingIsNewer ? incoming : current;
  const mergedEvidence = mergeEvidenceLists(current?.evidence, incoming?.evidence);
  const next: DeviceCommissioningRecord = {
    ...(base || { status: 'pending' as DeviceCommissioningStatus }),
  };
  if (!base) next.status = 'pending';
  delete next.evidence;
  if (mergedEvidence?.length) next.evidence = mergedEvidence;
  return next;
}
