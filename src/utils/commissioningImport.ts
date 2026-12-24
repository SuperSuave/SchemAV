import {
  CableCommissioningRecord,
  CableCommissioningStatus,
  CanvasSheet,
  ContinuityTestResult,
  DeviceCommissioningRecord,
  DeviceCommissioningStatus,
} from '../types/cad';
import {
  ProjectCableEntry,
  ProjectDeviceEntry,
  formatMacAddress,
  getProjectDevices,
  getUniqueProjectCables,
  isValidMacAddress,
  mergeCableCommissioning,
  mergeDeviceCommissioning,
} from './commissioning';
import { parseCsvRows, readXlsxRows } from './deviceListImport';

export type CommissioningImportKind = 'cable' | 'device';

export interface CommissioningImportUpdate {
  type: CommissioningImportKind;
  /** Project-internal cable or device id. */
  id: string;
  /** Display tag shown in the preview (Cable ID or device tag). */
  tag: string;
  patch: Partial<CableCommissioningRecord> | Partial<DeviceCommissioningRecord>;
}

export interface CommissioningImportResult {
  updates: CommissioningImportUpdate[];
  errors: string[];
  /** Non-blank data rows after the header row. */
  receivedRows: number;
  /** Rows that produced a valid update. */
  matchedRows: number;
}

export const COMMISSIONING_IMPORT_HEADERS = [
  'Type',
  'ID',
  'Status',
  'Continuity',
  'Measured Length (m)',
  'Signal Test Note',
  'Fault Note',
  'Tested By',
  'Serial Number',
  'MAC Address',
  'Firmware Version',
  'Verified IP',
  'Installed Location',
  'Verified By',
  'Notes',
  'Updated At',
] as const;

export const COMMISSIONING_IMPORT_CSV_TEMPLATE = [
  COMMISSIONING_IMPORT_HEADERS.join(','),
  [
    'Cable',
    'V1001',
    'verified',
    'pass',
    '12.5',
    '1080p60 locked at display',
    '',
    'A. Tech',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
  ].join(','),
  [
    'Device',
    'DSP-01',
    'verified',
    '',
    '',
    '',
    '',
    '',
    'SN-DSP-001',
    'AA:BB:CC:DD:EE:01',
    '3.2.1',
    '10.10.20.15',
    'AV Rack 01',
    'A. Tech',
    'Commissioned',
    '',
  ].join(','),
].join('\n');

const CABLE_STATUS_ALIASES: Record<string, CableCommissioningStatus> = {
  unpulled: 'unpulled',
  notpulled: 'unpulled',
  none: 'unpulled',
  pulled: 'pulled',
  terminated: 'terminated',
  term: 'terminated',
  termination: 'terminated',
  tested: 'tested',
  continuitytested: 'tested',
  continuitytest: 'tested',
  verified: 'verified',
  signalverified: 'verified',
  complete: 'verified',
  completed: 'verified',
  done: 'verified',
  fault: 'fault',
  faulty: 'fault',
  faultreterm: 'fault',
  faultreterminate: 'fault',
  reterm: 'fault',
  reterminate: 'fault',
  failed: 'fault',
};

const DEVICE_STATUS_ALIASES: Record<string, DeviceCommissioningStatus> = {
  pending: 'pending',
  notstarted: 'pending',
  mounted: 'mounted',
  installed: 'mounted',
  powered: 'powered',
  power: 'powered',
  poweron: 'powered',
  configured: 'configured',
  config: 'configured',
  programmed: 'configured',
  verified: 'verified',
  complete: 'verified',
  completed: 'verified',
  done: 'verified',
  fault: 'fault',
  faulty: 'fault',
  failed: 'fault',
};

const CONTINUITY_ALIASES: Record<string, ContinuityTestResult> = {
  pass: 'pass',
  passed: 'pass',
  ok: 'pass',
  good: 'pass',
  fail: 'fail',
  failed: 'fail',
  fault: 'fail',
  nottested: 'not-tested',
  notest: 'not-tested',
  none: 'not-tested',
  pending: 'not-tested',
  na: 'not-tested',
  skipped: 'not-tested',
};

const COLUMN_ALIASES = {
  type: ['type', 'entitytype', 'kind', 'entity', 'itemtype', 'recordtype'],
  tag: [
    'id',
    'tag',
    'cableid',
    'cableidtag',
    'cabletag',
    'cable',
    'devicetag',
    'deviceid',
    'device',
    'assettag',
    'asset',
    'item',
  ],
  status: ['status', 'commissioningstatus', 'state'],
  continuity: ['continuity', 'continuityresult', 'continuitytest', 'continuitytestresult'],
  lengthMeters: [
    'measuredlengthm',
    'measuredlength',
    'lengthm',
    'length',
    'measuredlengthmeters',
    'lengthmeters',
    'measuredlengthmeter',
  ],
  signalNote: ['signaltestnote', 'signalnote', 'signaltest'],
  faultNote: ['faultnote', 'faultnotes', 'fault'],
  testedBy: ['testedby', 'tester', 'technician', 'testedbytechnician'],
  serial: ['serial', 'serialnumber', 'sn', 'servicetag'],
  mac: ['mac', 'macaddress'],
  firmware: ['firmware', 'firmwareversion', 'fw', 'fwversion'],
  verifiedIp: ['verifiedip', 'ip', 'ipaddress', 'ipaddr'],
  installedLocation: ['installedlocation', 'location'],
  verifiedBy: ['verifiedby', 'commissionedby', 'checkedby'],
  notes: ['notes', 'note', 'comments', 'comment', 'remarks', 'remark'],
  updatedAt: ['updatedat', 'timestamp', 'updated', 'recordedat'],
} as const;

type ColumnKey = keyof typeof COLUMN_ALIASES;
type ColumnMap = Partial<Record<ColumnKey, number>>;

const TYPE_CABLE_KEYS = new Set(['cable', 'cables', 'wire', 'wires', 'run', 'cablecommissioning']);
const TYPE_DEVICE_KEYS = new Set([
  'device',
  'devices',
  'equipment',
  'hardware',
  'asset',
  'unit',
  'devicecommissioning',
]);

function cellText(value: unknown): string {
  return value === null || value === undefined ? '' : String(value);
}

function normalizeKey(value: string): string {
  return (value || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function normalizeTag(value: string): string {
  return (value || '').trim().toLowerCase();
}

function clampText(value: string, maxLength: number): string {
  const trimmed = value.trim();
  return trimmed.length > maxLength ? trimmed.slice(0, maxLength) : trimmed;
}

function buildColumnMap(headerRow: string[]): ColumnMap {
  const normalized = headerRow.map((cell) => normalizeKey(cellText(cell)));
  const map: ColumnMap = {};
  for (const key of Object.keys(COLUMN_ALIASES) as ColumnKey[]) {
    const aliases = COLUMN_ALIASES[key] as readonly string[];
    const index = normalized.findIndex((header) => header !== '' && aliases.includes(header));
    if (index >= 0) map[key] = index;
  }
  return map;
}

function findHeaderRowIndex(rows: unknown[][]): number {
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index] || [];
    if (row.some((cell) => cellText(cell).trim() !== '')) return index;
  }
  return -1;
}

function parseUpdatedAt(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const normalized = /^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/.test(trimmed)
    ? trimmed.replace(/\s+/, 'T')
    : trimmed;
  const ms = Date.parse(normalized);
  if (Number.isNaN(ms)) return undefined;
  return new Date(ms).toISOString();
}

function parseLengthMeters(raw: string): { ok: true; value?: number } | { ok: false } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true };
  const normalized = trimmed
    .replace(/\s*m$/i, '')
    .replace(/(\d),(\d)/g, '$1.$2')
    .trim();
  if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(normalized)) return { ok: false };
  const value = Number(normalized);
  if (!Number.isFinite(value) || value <= 0 || value > 1_000_000) return { ok: false };
  return { ok: true, value: Math.round(value * 100) / 100 };
}

type DeviceLookup =
  | { state: 'none' }
  | { state: 'one'; entry: ProjectDeviceEntry }
  | { state: 'many'; count: number };

interface DeviceLookupMaps {
  byTag: Map<string, ProjectDeviceEntry[]>;
  byName: Map<string, ProjectDeviceEntry[]>;
  byModel: Map<string, ProjectDeviceEntry[]>;
}

function buildDeviceLookup(devices: ProjectDeviceEntry[]): DeviceLookupMaps {
  const byTag = new Map<string, ProjectDeviceEntry[]>();
  const byName = new Map<string, ProjectDeviceEntry[]>();
  const byModel = new Map<string, ProjectDeviceEntry[]>();
  const add = (
    map: Map<string, ProjectDeviceEntry[]>,
    value: string | undefined,
    entry: ProjectDeviceEntry
  ) => {
    const key = normalizeTag(value || '');
    if (!key) return;
    const list = map.get(key);
    if (list) list.push(entry);
    else map.set(key, [entry]);
  };
  for (const entry of devices) {
    add(byTag, entry.device.deviceTag, entry);
    add(byName, entry.device.customName, entry);
    add(byModel, entry.device.model, entry);
  }
  return { byTag, byName, byModel };
}

function pickDeviceMatch(map: Map<string, ProjectDeviceEntry[]>, tag: string): DeviceLookup {
  const matches = map.get(normalizeTag(tag));
  if (!matches || matches.length === 0) return { state: 'none' };
  if (matches.length === 1) return { state: 'one', entry: matches[0] };
  return { state: 'many', count: matches.length };
}

function findDeviceByTag(lookup: DeviceLookupMaps, tag: string): DeviceLookup {
  const byTag = pickDeviceMatch(lookup.byTag, tag);
  if (byTag.state !== 'none') return byTag;
  const byName = pickDeviceMatch(lookup.byName, tag);
  if (byName.state !== 'none') return byName;
  return pickDeviceMatch(lookup.byModel, tag);
}

function buildCablePatch(
  values: Record<ColumnKey, string>,
  rowNumber: number,
  errors: string[]
): Partial<CableCommissioningRecord> | null {
  const patch: Partial<CableCommissioningRecord> = {};

  if (values.status) {
    const resolved = CABLE_STATUS_ALIASES[normalizeKey(values.status)];
    if (!resolved) {
      errors.push(
        `Row ${rowNumber}: invalid cable status "${clampText(values.status, 40)}". Use unpulled, pulled, terminated, tested, verified, or fault.`
      );
      return null;
    }
    patch.status = resolved;
  }

  if (values.continuity) {
    const resolved = CONTINUITY_ALIASES[normalizeKey(values.continuity)];
    if (!resolved) {
      errors.push(
        `Row ${rowNumber}: invalid continuity result "${clampText(values.continuity, 40)}". Use pass, fail, or not-tested.`
      );
      return null;
    }
    patch.continuityResult = resolved;
  }

  const length = parseLengthMeters(values.lengthMeters);
  if (!length.ok) {
    errors.push(
      `Row ${rowNumber}: measured length "${clampText(values.lengthMeters, 40)}" must be a positive number of meters.`
    );
    return null;
  }
  if (length.value !== undefined) patch.measuredLengthMeters = length.value;

  if (values.signalNote) patch.signalTestNote = clampText(values.signalNote, 1000);
  if (values.faultNote) patch.faultNote = clampText(values.faultNote, 1000);
  if (values.testedBy) patch.testedBy = clampText(values.testedBy, 120);

  const updatedAt = parseUpdatedAt(values.updatedAt);
  if (updatedAt) patch.updatedAt = updatedAt;

  return patch;
}

function buildDevicePatch(
  values: Record<ColumnKey, string>,
  rowNumber: number,
  errors: string[]
): Partial<DeviceCommissioningRecord> | null {
  const patch: Partial<DeviceCommissioningRecord> = {};

  if (values.status) {
    const resolved = DEVICE_STATUS_ALIASES[normalizeKey(values.status)];
    if (!resolved) {
      errors.push(
        `Row ${rowNumber}: invalid device status "${clampText(values.status, 40)}". Use pending, mounted, powered, configured, verified, or fault.`
      );
      return null;
    }
    patch.status = resolved;
  }

  if (values.mac) {
    const formatted = formatMacAddress(values.mac);
    if (!isValidMacAddress(formatted)) {
      errors.push(
        `Row ${rowNumber}: MAC address "${clampText(values.mac, 40)}" is not valid. Use 6 hex pairs such as AA:BB:CC:DD:EE:01.`
      );
      return null;
    }
    patch.macAddress = formatted;
  }

  if (values.serial) patch.serialNumber = clampText(values.serial, 200);
  if (values.firmware) patch.firmwareVersion = clampText(values.firmware, 200);
  if (values.verifiedIp) patch.verifiedIp = clampText(values.verifiedIp, 120);
  if (values.installedLocation) patch.installedLocation = clampText(values.installedLocation, 300);
  if (values.verifiedBy) patch.verifiedBy = clampText(values.verifiedBy, 120);
  if (values.notes) patch.notes = clampText(values.notes, 2000);

  const updatedAt = parseUpdatedAt(values.updatedAt);
  if (updatedAt) patch.updatedAt = updatedAt;

  return patch;
}

function readRowValues(row: unknown[], columns: ColumnMap): Record<ColumnKey, string> {
  const values = {} as Record<ColumnKey, string>;
  for (const key of Object.keys(COLUMN_ALIASES) as ColumnKey[]) {
    const index = columns[key];
    const raw = index === undefined ? '' : cellText(row[index]);
    values[key] = raw.trim();
  }
  return values;
}

/**
 * Parses spreadsheet rows (header row first) into commissioning record updates.
 * Rows match cables by Cable ID (case-insensitive) and devices by device tag,
 * then custom name, then model. Unknown or invalid rows are reported in errors.
 */
export function parseCommissioningRows(
  rows: unknown[][],
  sheets: CanvasSheet[]
): CommissioningImportResult {
  const errors: string[] = [];
  const updates: CommissioningImportUpdate[] = [];
  const safeRows = Array.isArray(rows) ? rows : [];
  const headerRowIndex = findHeaderRowIndex(safeRows);

  if (headerRowIndex < 0) {
    return {
      updates,
      errors: ['The file is empty. Add a header row and at least one data row.'],
      receivedRows: 0,
      matchedRows: 0,
    };
  }

  const headerRow = (safeRows[headerRowIndex] || []).map((cell) => cellText(cell));
  const columns = buildColumnMap(headerRow);
  if (columns.tag === undefined) {
    return {
      updates,
      errors: [
        'Missing ID column. The first row must be a header with an ID column (ID, Tag, Cable ID, or Device Tag).',
      ],
      receivedRows: 0,
      matchedRows: 0,
    };
  }

  const cableByTag = new Map<string, ProjectCableEntry>();
  for (const entry of getUniqueProjectCables(sheets || [])) {
    const key = normalizeTag(entry.cable.cableIdTag);
    if (key && !cableByTag.has(key)) cableByTag.set(key, entry);
  }
  const deviceLookup = buildDeviceLookup(getProjectDevices(sheets || []));

  let receivedRows = 0;

  for (let index = headerRowIndex + 1; index < safeRows.length; index += 1) {
    const row = safeRows[index] || [];
    if (!row.some((cell) => cellText(cell).trim() !== '')) continue;
    receivedRows += 1;
    const rowNumber = index + 1;
    const values = readRowValues(row, columns);

    let kind: CommissioningImportKind | undefined;
    const typeKey = normalizeKey(values.type);
    if (typeKey) {
      if (TYPE_CABLE_KEYS.has(typeKey)) kind = 'cable';
      else if (TYPE_DEVICE_KEYS.has(typeKey)) kind = 'device';
      else {
        errors.push(
          `Row ${rowNumber}: unknown Type "${clampText(values.type, 40)}". Use Cable or Device.`
        );
        continue;
      }
    }

    const tag = clampText(values.tag, 120);
    if (!tag) {
      errors.push(`Row ${rowNumber}: missing ID. Add a cable ID or device tag in the ID column.`);
      continue;
    }

    const cableMatch = cableByTag.get(normalizeTag(tag));
    const deviceMatch = findDeviceByTag(deviceLookup, tag);

    if (!kind) {
      if (cableMatch && deviceMatch.state !== 'none') {
        errors.push(
          `Row ${rowNumber}: "${tag}" matches both a cable and a device. Add the Type column (Cable or Device).`
        );
        continue;
      }
      if (cableMatch) kind = 'cable';
      else if (deviceMatch.state === 'one') kind = 'device';
      else if (deviceMatch.state === 'many') {
        errors.push(
          `Row ${rowNumber}: "${tag}" matches ${deviceMatch.count} devices. Use a unique device tag.`
        );
        continue;
      } else {
        errors.push(`Row ${rowNumber}: no cable or device with tag "${tag}".`);
        continue;
      }
    }

    if (kind === 'cable') {
      if (!cableMatch) {
        errors.push(`Row ${rowNumber}: no cable with ID "${tag}".`);
        continue;
      }
      const patch = buildCablePatch(values, rowNumber, errors);
      if (!patch) continue;
      if (Object.keys(patch).length === 0) {
        errors.push(`Row ${rowNumber}: no values to update for cable "${tag}". Add a Status or another field.`);
        continue;
      }
      updates.push({
        type: 'cable',
        id: cableMatch.cable.id,
        tag: cableMatch.cable.cableIdTag.trim() || tag,
        patch,
      });
    } else {
      if (deviceMatch.state === 'none') {
        errors.push(`Row ${rowNumber}: no device with tag "${tag}".`);
        continue;
      }
      if (deviceMatch.state === 'many') {
        errors.push(
          `Row ${rowNumber}: "${tag}" matches ${deviceMatch.count} devices. Use a unique device tag.`
        );
        continue;
      }
      const device = deviceMatch.entry.device;
      const patch = buildDevicePatch(values, rowNumber, errors);
      if (!patch) continue;
      if (Object.keys(patch).length === 0) {
        errors.push(`Row ${rowNumber}: no values to update for device "${tag}". Add a Status or another field.`);
        continue;
      }
      updates.push({
        type: 'device',
        id: device.id,
        tag: (device.deviceTag || device.customName || device.model || tag).trim(),
        patch,
      });
    }
  }

  return { updates, errors, receivedRows, matchedRows: updates.length };
}

/** Parses a CSV file's text into commissioning updates for the given project sheets. */
export function parseCommissioningCsv(
  csvText: string,
  sheets: CanvasSheet[]
): CommissioningImportResult {
  return parseCommissioningRows(parseCsvRows(csvText || ''), sheets);
}

/** Parses the first worksheet of an XLSX workbook into commissioning updates. */
export async function parseCommissioningXlsx(
  data: ArrayBuffer | Uint8Array,
  sheets: CanvasSheet[]
): Promise<CommissioningImportResult> {
  const { rows } = await readXlsxRows(data);
  return parseCommissioningRows(rows, sheets);
}

/**
 * Applies parsed updates to project sheets without mutating the inputs.
 * Cable updates apply to every sheet copy with the same cable id (cross-sheet
 * runs stay in sync), existing evidence is preserved, and updatedAt is stamped
 * when the spreadsheet did not provide one.
 */
export function applyCommissioningImport(
  sheets: CanvasSheet[],
  result: CommissioningImportResult
): { sheets: CanvasSheet[]; updatedCables: number; updatedDevices: number } {
  const cablePatches = new Map<string, Partial<CableCommissioningRecord>>();
  const devicePatches = new Map<string, Partial<DeviceCommissioningRecord>>();
  const updates = Array.isArray(result?.updates) ? result.updates : [];

  for (const update of updates) {
    if (!update || typeof update.id !== 'string' || !update.id) continue;
    if (update.type === 'cable') {
      const patch = update.patch as Partial<CableCommissioningRecord>;
      cablePatches.set(update.id, { ...(cablePatches.get(update.id) || {}), ...patch });
    } else if (update.type === 'device') {
      const patch = update.patch as Partial<DeviceCommissioningRecord>;
      devicePatches.set(update.id, { ...(devicePatches.get(update.id) || {}), ...patch });
    }
  }

  if (cablePatches.size === 0 && devicePatches.size === 0) {
    return { sheets, updatedCables: 0, updatedDevices: 0 };
  }

  const updatedCableIds = new Set<string>();
  const updatedDeviceIds = new Set<string>();
  let anySheetChanged = false;

  const nextSheets = (sheets || []).map((sheet) => {
    let sheetChanged = false;

    const nextCables = (sheet.cables || []).map((cable) => {
      const patch = cablePatches.get(cable.id);
      if (!patch) return cable;
      sheetChanged = true;
      updatedCableIds.add(cable.id);
      return {
        ...cable,
        commissioning: mergeCableCommissioning(cable.commissioning, patch),
      };
    });

    const nextDevices = (sheet.devices || []).map((device) => {
      const patch = devicePatches.get(device.id);
      if (!patch) return device;
      sheetChanged = true;
      updatedDeviceIds.add(device.id);
      return {
        ...device,
        commissioning: mergeDeviceCommissioning(device.commissioning, patch),
      };
    });

    if (!sheetChanged) return sheet;
    anySheetChanged = true;
    return { ...sheet, cables: nextCables, devices: nextDevices };
  });

  return {
    sheets: anySheetChanged ? nextSheets : sheets,
    updatedCables: updatedCableIds.size,
    updatedDevices: updatedDeviceIds.size,
  };
}
