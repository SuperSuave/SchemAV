import JSZip from 'jszip';
import {
  ConnectorType,
  DeviceTemplate,
  EquipmentCategory,
  PlacedDevice,
  PortDefinition,
  SignalCategory,
} from '../types/cad';

export interface DeviceListRow {
  rowNumber: number;
  deviceTag?: string;
  customName: string;
  manufacturer: string;
  model: string;
  productName?: string;
  category: EquipmentCategory;
  location?: string;
  ipAddress?: string;
  hostname?: string;
  serialNumber?: string;
  notes?: string;
  quantity: number;
  inputs: string[];
  outputs: string[];
  signalCategory: SignalCategory;
  connectorType: ConnectorType;
  rackUnits?: number;
  width?: number;
  height?: number;
}

export interface DeviceListParseResult {
  rows: DeviceListRow[];
  errors: string[];
  totalDevices: number;
}

export interface DeviceDraft {
  deviceTag?: string;
  customName: string;
  manufacturer: string;
  model: string;
  productName?: string;
  category: EquipmentCategory;
  location?: string;
  ipAddress?: string;
  hostname?: string;
  serialNumber?: string;
  notes?: string;
  inputs: string[];
  outputs: string[];
  signalCategory: SignalCategory;
  connectorType?: ConnectorType;
  rackUnits?: number;
  width?: number;
  height?: number;
}

export interface PlacedDeviceLayoutOptions {
  startX?: number;
  startY?: number;
  columns?: number;
  cellWidth?: number;
  cellHeight?: number;
  existingTags?: Iterable<string>;
}

const MAX_TOTAL_DEVICES = 500;

export const DEVICE_IMPORT_CSV_TEMPLATE = [
  'Tag,Name,Manufacturer,Model,Category,Location,IP Address,Hostname,Serial Number,Quantity,Inputs,Outputs,Signal,Connector,Notes',
  'DSP-01,Main DSP,AVCorp,DSP-X,dsp,AV Rack 01,10.10.20.15,dsp-01.local,SN-001,1,"IN 1;IN 2;Dante 1","OUT 1;OUT 2;Dante 1",audio-line,Euroblock,Imported from design list',
  'DSP-02,Backup DSP,AVCorp,DSP-X,dsp,AV Rack 02,,dsp-02.local,,1,"IN 1;IN 2","OUT 1;OUT 2",audio-line,Euroblock,Spare unit',
  'DSP-03,Spare DSP,AVCorp,DSP-X,dsp,Storage,,,SN-003,2,"IN 1;IN 2","OUT 1;OUT 2",audio-line,Euroblock,Spare stock',
].join('\n');

const CATEGORY_ALIASES: Record<string, EquipmentCategory> = {
  videosource: 'video-source',
  source: 'video-source',
  camera: 'video-source',
  videoswitch: 'video-switch',
  switcher: 'video-switch',
  matrix: 'video-switch',
  display: 'display',
  monitor: 'display',
  projector: 'display',
  audiosource: 'audio-source',
  microphone: 'audio-source',
  mic: 'audio-source',
  dsp: 'dsp',
  audio: 'dsp',
  amplifier: 'amplifier',
  amp: 'amplifier',
  speaker: 'speaker',
  loudspeaker: 'speaker',
  network: 'network',
  networkswitch: 'network',
  switch: 'network',
  control: 'control',
  controller: 'control',
  conferencing: 'conferencing',
  conference: 'conferencing',
  codec: 'conferencing',
  power: 'power',
  pdu: 'power',
  ups: 'power',
};

const SIGNAL_ALIASES: Record<string, SignalCategory> = {
  video: 'video',
  videoline: 'video',
  hdmi: 'video',
  sdi: 'video',
  audioline: 'audio-line',
  audio: 'audio-line',
  line: 'audio-line',
  linelvl: 'audio-line',
  audiomic: 'audio-mic',
  mic: 'audio-mic',
  microphone: 'audio-mic',
  audiospeaker: 'audio-speaker',
  speaker: 'audio-speaker',
  speaker70v: 'audio-speaker',
  amplifier: 'audio-speaker',
  dante: 'dante',
  danteaudio: 'dante',
  network: 'network',
  poe: 'network',
  ethernet: 'network',
  ip: 'network',
  control: 'control',
  rs232: 'control',
  serial: 'control',
  ir: 'control',
  usb: 'usb',
  conferencing: 'usb',
  power: 'power',
  ac: 'power',
  lowvoltage: 'power',
};

const CONNECTOR_ALIASES: Record<string, ConnectorType> = {
  hdmi: 'HDMI',
  sdi: 'SDI',
  displayport: 'DisplayPort',
  dp: 'DisplayPort',
  hdbaset: 'HDBaseT',
  hd15: 'HD15',
  vga: 'HD15',
  xlr: 'XLR',
  euroblock: 'Euroblock',
  phoenix: 'Euroblock',
  speakon: 'Speakon',
  rca: 'RCA',
  '35mm': '3.5mm',
  aux: '3.5mm',
  rj45: 'RJ45',
  cat6: 'RJ45',
  cat6a: 'RJ45',
  ethernet: 'RJ45',
  fiber: 'Fiber',
  usbc: 'USB-C',
  usba: 'USB-A',
  usbb: 'USB-B',
  rs232: 'RS-232',
  serial: 'RS-232',
  relay: 'Relay',
  iecac: 'IEC-AC',
  iec: 'IEC-AC',
  ac: 'IEC-AC',
  dcbarrel: 'DC-Barrel',
  dc: 'DC-Barrel',
};

function normalizeKey(value: string): string {
  return (value || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function normalizeEnumKey(value: string): string {
  return (value || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
}

export function normalizeEquipmentCategory(value: string | undefined): EquipmentCategory {
  const key = normalizeEnumKey(value || '');
  return CATEGORY_ALIASES[key] || 'control';
}

export function normalizeSignalCategory(value: string | undefined): SignalCategory {
  const key = normalizeEnumKey(value || '');
  return SIGNAL_ALIASES[key] || 'audio-line';
}

export function normalizeConnectorType(value: string | undefined): ConnectorType {
  const key = normalizeEnumKey(value || '');
  return CONNECTOR_ALIASES[key] || 'Euroblock';
}

/** Parses CSV text (including quoted fields and embedded newlines) into rows. */
export function parseCsvRows(csvText: string): string[][] {
  const text = (csvText || '').replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (inQuotes) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += char;
      }
      continue;
    }
    if (char === '"') {
      inQuotes = true;
    } else if (char === ',') {
      row.push(cell);
      cell = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i += 1;
      row.push(cell);
      cell = '';
      if (row.some((value) => value.trim() !== '')) rows.push(row);
      row = [];
    } else {
      cell += char;
    }
  }
  row.push(cell);
  if (row.some((value) => value.trim() !== '')) rows.push(row);
  return rows;
}

const FIELD_ALIASES: Record<string, string[]> = {
  tag: ['tag', 'devicetag', 'deviceid', 'assettag', 'reference', 'ref'],
  name: ['name', 'customname', 'devicename', 'description', 'label'],
  manufacturer: ['manufacturer', 'make', 'brand', 'vendor', 'mfr'],
  model: ['model', 'modelnumber', 'partnumber', 'sku', 'modelno'],
  productName: ['productname', 'product'],
  category: ['category', 'type', 'devicetype', 'equipmenttype'],
  location: ['location', 'room', 'zone', 'installedlocation'],
  ipAddress: ['ip', 'ipaddress', 'ipaddr'],
  hostname: ['hostname', 'host'],
  serialNumber: ['serial', 'serialnumber', 'servicetag'],
  notes: ['notes', 'note', 'remark', 'remarks', 'comments'],
  quantity: ['qty', 'quantity', 'count', 'copies'],
  inputs: ['inputs', 'inputports', 'input'],
  outputs: ['outputs', 'outputports', 'output'],
  signal: ['signal', 'signalcategory', 'signaltype'],
  connector: ['connector', 'connectortype'],
  rackUnits: ['rackunits', 'ru', 'u'],
  width: ['width'],
  height: ['height'],
};

function buildColumnIndex(headerRow: string[]): Record<string, number> {
  const normalized = headerRow.map((cell) => normalizeKey(cell));
  const index: Record<string, number> = {};
  for (const [field, aliases] of Object.entries(FIELD_ALIASES)) {
    const aliasSet = new Set(aliases);
    const found = normalized.findIndex((header) => aliasSet.has(header));
    if (found >= 0) index[field] = found;
  }
  return index;
}

function parsePortList(raw: string, prefix: string): string[] {
  const value = (raw || '').trim();
  if (!value) return [];
  if (/^\d+$/.test(value)) {
    const count = Math.min(32, Math.max(0, Number.parseInt(value, 10)));
    return Array.from({ length: count }, (_, i) => `${prefix} ${i + 1}`);
  }
  return value
    .split(/[;|]+/)
    .map((part) => part.trim())
    .filter(Boolean)
    .slice(0, 32);
}

/** Parses header + data rows (from CSV or XLSX) into device list rows. */
export function parseDeviceListRows(
  rows: (string | number | boolean | null | undefined)[][]
): DeviceListParseResult {
  const errors: string[] = [];
  if (!rows.length) {
    return { rows: [], errors: ['The file is empty.'], totalDevices: 0 };
  }
  const cellText = (value: unknown): string => (value === null || value === undefined ? '' : String(value));
  let headerRowIndex = 0;
  while (
    headerRowIndex < rows.length &&
    rows[headerRowIndex].every((cell) => !cellText(cell).trim())
  ) {
    headerRowIndex += 1;
  }
  if (headerRowIndex >= rows.length) {
    return { rows: [], errors: ['The file is empty.'], totalDevices: 0 };
  }
  const headerRow = rows[headerRowIndex].map((cell) => cellText(cell));
  const columns = buildColumnIndex(headerRow);
  const hasIdentityColumn =
    columns.model !== undefined || columns.name !== undefined || columns.tag !== undefined;
  if (!hasIdentityColumn) {
    return {
      rows: [],
      errors: [
        'No recognized headers found. Use headers such as Tag, Name, Manufacturer, Model, Category, Location, Quantity, Inputs, Outputs.',
      ],
      totalDevices: 0,
    };
  }

  const parsed: DeviceListRow[] = [];
  let totalDevices = 0;
  for (let r = headerRowIndex + 1; r < rows.length; r += 1) {
    const row = rows[r];
    if (!row || row.every((cell) => !cellText(cell).trim())) continue;
    const cell = (field: string): string => {
      const idx = columns[field];
      return idx !== undefined ? cellText(row[idx]).trim() : '';
    };
    const deviceTag = cell('tag');
    const customName = cell('name');
    const model = cell('model');
    const manufacturer = cell('manufacturer');
    if (!deviceTag && !customName && !model) {
      errors.push(`Row ${r + 1}: skipped because Tag, Name, and Model are all blank.`);
      continue;
    }
    const qtyRaw = cell('quantity');
    const parsedQty = qtyRaw ? Number.parseInt(qtyRaw, 10) : 1;
    const quantity = Number.isFinite(parsedQty) && parsedQty > 0 ? Math.min(100, parsedQty) : 1;
    if (qtyRaw && (!Number.isFinite(parsedQty) || parsedQty < 1)) {
      errors.push(`Row ${r + 1}: invalid quantity "${qtyRaw}", using 1.`);
    }
    if (totalDevices + quantity > MAX_TOTAL_DEVICES) {
      errors.push(`Row ${r + 1}: skipped because the import limit of ${MAX_TOTAL_DEVICES} devices would be exceeded.`);
      continue;
    }
    const widthNum = Number.parseFloat(cell('width'));
    const heightNum = Number.parseFloat(cell('height'));
    const ruNum = Number.parseFloat(cell('rackUnits'));
    const resolvedName = customName || model || deviceTag;
    parsed.push({
      rowNumber: r + 1,
      deviceTag: deviceTag || undefined,
      customName: resolvedName,
      manufacturer: manufacturer || 'Imported',
      model: model || resolvedName,
      productName: cell('productName') || undefined,
      category: normalizeEquipmentCategory(cell('category')),
      location: cell('location') || undefined,
      ipAddress: cell('ipAddress') || undefined,
      hostname: cell('hostname') || undefined,
      serialNumber: cell('serialNumber') || undefined,
      notes: cell('notes') || undefined,
      quantity,
      inputs: parsePortList(cell('inputs'), 'IN'),
      outputs: parsePortList(cell('outputs'), 'OUT'),
      signalCategory: normalizeSignalCategory(cell('signal')),
      connectorType: normalizeConnectorType(cell('connector')),
      rackUnits: Number.isFinite(ruNum) && ruNum > 0 ? Math.min(12, ruNum) : undefined,
      width: Number.isFinite(widthNum) && widthNum >= 80 ? Math.min(400, widthNum) : undefined,
      height: Number.isFinite(heightNum) && heightNum >= 60 ? Math.min(600, heightNum) : undefined,
    });
    totalDevices += quantity;
  }

  if (!parsed.length && errors.length === 0) {
    errors.push('No device rows were found below the header row.');
  }
  return { rows: parsed, errors, totalDevices };
}

export function parseDeviceListCsv(csvText: string): DeviceListParseResult {
  return parseDeviceListRows(parseCsvRows(csvText));
}

function decodeXmlEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number.parseInt(dec, 10)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function columnIndexFromRef(ref: string): number {
  const letters = (ref.match(/^[A-Za-z]+/) || ['A'])[0].toUpperCase();
  let index = 0;
  for (const char of letters) {
    index = index * 26 + (char.charCodeAt(0) - 64);
  }
  return Math.max(0, index - 1);
}

function getXmlAttr(attrs: string, name: string): string | null {
  const match = attrs.match(new RegExp(`(?:^|\\s)${name}="([^"]*)"`));
  return match ? decodeXmlEntities(match[1]) : null;
}

function parseSharedStringsXml(xml: string): string[] {
  const strings: string[] = [];
  const siRegex = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
  let match: RegExpExecArray | null;
  while ((match = siRegex.exec(xml)) !== null) {
    const inner = match[1];
    let text = '';
    const tRegex = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
    let tMatch: RegExpExecArray | null;
    while ((tMatch = tRegex.exec(inner)) !== null) {
      text += decodeXmlEntities(tMatch[1]);
    }
    strings.push(text);
  }
  return strings;
}

function parseWorksheetRowsXml(xml: string, sharedStrings: string[]): string[][] {
  const rows: string[][] = [];
  const rowRegex = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
  let rowMatch: RegExpExecArray | null;
  while ((rowMatch = rowRegex.exec(xml)) !== null) {
    const rowInner = rowMatch[1];
    const cells: string[] = [];
    const cellRegex = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let cellMatch: RegExpExecArray | null;
    let sequentialIndex = 0;
    while ((cellMatch = cellRegex.exec(rowInner)) !== null) {
      const attrs = cellMatch[1] || '';
      const cellInner = cellMatch[2] || '';
      const ref = getXmlAttr(attrs, 'r');
      const type = getXmlAttr(attrs, 't') || '';
      const colIndex = ref ? columnIndexFromRef(ref) : sequentialIndex;
      sequentialIndex = colIndex + 1;

      let value = '';
      if (type === 'inlineStr') {
        const tRegex = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
        let tMatch: RegExpExecArray | null;
        while ((tMatch = tRegex.exec(cellInner)) !== null) {
          value += decodeXmlEntities(tMatch[1]);
        }
      } else {
        const vMatch = cellInner.match(/<v\b[^>]*>([\s\S]*?)<\/v>/);
        const rawValue = vMatch ? decodeXmlEntities(vMatch[1]) : '';
        if (type === 's') {
          const idx = Number.parseInt(rawValue, 10);
          value = Number.isFinite(idx) ? (sharedStrings[idx] ?? '') : '';
        } else if (type === 'b') {
          value = rawValue === '1' ? 'TRUE' : 'FALSE';
        } else {
          value = rawValue;
        }
      }
      while (cells.length < colIndex) cells.push('');
      cells[colIndex] = value;
    }
    if (cells.some((cellValue) => cellValue.trim() !== '')) rows.push(cells);
  }
  return rows;
}

async function resolveFirstWorksheetPath(zip: JSZip): Promise<{ path: string; sheetName?: string }> {
  const workbookFile = zip.file('xl/workbook.xml');
  const relsFile = zip.file('xl/_rels/workbook.xml.rels');
  if (workbookFile && relsFile) {
    try {
      const workbookXml = await workbookFile.async('string');
      const relsXml = await relsFile.async('string');
      const sheetMatch = workbookXml.match(/<sheet\b([^>]*?)\/?>/);
      if (sheetMatch) {
        const attrs = sheetMatch[1];
        const name = getXmlAttr(attrs, 'name') || undefined;
        const rid = getXmlAttr(attrs, 'r:id');
        if (rid) {
          const relRegex = /<Relationship\b([^>]*?)\/?>/g;
          let relMatch: RegExpExecArray | null;
          while ((relMatch = relRegex.exec(relsXml)) !== null) {
            const relAttrs = relMatch[1];
            if (getXmlAttr(relAttrs, 'Id') === rid) {
              let target = getXmlAttr(relAttrs, 'Target') || '';
              target = target.replace(/^\/+/, '');
              const path = target.startsWith('xl/') ? target : `xl/${target}`;
              if (zip.file(path)) return { path, sheetName: name };
            }
          }
        }
        if (zip.file('xl/worksheets/sheet1.xml')) {
          return { path: 'xl/worksheets/sheet1.xml', sheetName: name };
        }
      }
    } catch {
      // Fall through to worksheet discovery.
    }
  }
  const worksheetPaths = Object.keys(zip.files)
    .filter((path) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(path))
    .sort((a, b) => {
      const numA = Number.parseInt(a.match(/sheet(\d+)\.xml/i)?.[1] || '0', 10);
      const numB = Number.parseInt(b.match(/sheet(\d+)\.xml/i)?.[1] || '0', 10);
      return numA - numB;
    });
  return { path: worksheetPaths[0] || 'xl/worksheets/sheet1.xml' };
}

/** Reads the first worksheet of an XLSX workbook into a 2D array of cell strings. */
export async function readXlsxRows(
  data: ArrayBuffer | Uint8Array
): Promise<{ rows: string[][]; sheetName?: string }> {
  const zip = await JSZip.loadAsync(data);
  const { path, sheetName } = await resolveFirstWorksheetPath(zip);
  const worksheetFile = zip.file(path);
  if (!worksheetFile) {
    throw new Error('The workbook does not contain a readable first worksheet.');
  }
  const sharedStringsFile = zip.file('xl/sharedStrings.xml');
  const sharedStrings = sharedStringsFile
    ? parseSharedStringsXml(await sharedStringsFile.async('string'))
    : [];
  const worksheetXml = await worksheetFile.async('string');
  return { rows: parseWorksheetRowsXml(worksheetXml, sharedStrings), sheetName };
}

/** Parses an XLSX workbook's first sheet as a device list. */
export async function parseDeviceListXlsx(data: ArrayBuffer | Uint8Array): Promise<DeviceListParseResult> {
  const { rows } = await readXlsxRows(data);
  return parseDeviceListRows(rows);
}

/** Expands quantities into one draft per physical device with unique tags. */
export function deviceRowsToDrafts(rows: DeviceListRow[]): DeviceDraft[] {
  const drafts: DeviceDraft[] = [];
  for (const row of rows) {
    for (let i = 0; i < row.quantity; i += 1) {
      const suffix = i === 0 ? '' : `-${i + 1}`;
      drafts.push({
        deviceTag: row.deviceTag ? `${row.deviceTag}${suffix}` : undefined,
        customName: i === 0 ? row.customName : `${row.customName} ${i + 1}`,
        manufacturer: row.manufacturer,
        model: row.model,
        productName: row.productName,
        category: row.category,
        location: row.location,
        ipAddress: row.ipAddress,
        hostname: row.hostname,
        serialNumber: i === 0 ? row.serialNumber : undefined,
        notes: row.notes,
        inputs: row.inputs,
        outputs: row.outputs,
        signalCategory: row.signalCategory,
        connectorType: row.connectorType,
        rackUnits: row.rackUnits,
        width: row.width,
        height: row.height,
      });
    }
  }
  return drafts;
}

function uniqueTag(base: string, used: Set<string>): string {
  if (!used.has(base)) {
    used.add(base);
    return base;
  }
  let suffix = 2;
  while (used.has(`${base}-${suffix}`)) suffix += 1;
  const tag = `${base}-${suffix}`;
  used.add(tag);
  return tag;
}

function buildPorts(
  names: string[],
  direction: 'input' | 'output',
  signalCategory: SignalCategory,
  connectorType: ConnectorType
): PortDefinition[] {
  const prefix = direction === 'input' ? 'in' : 'out';
  return names.map((name, index) => ({
    id: `${prefix}-${index + 1}`,
    name,
    direction,
    signalCategory,
    connectorType,
  }));
}

/** Converts drafts (CSV/XLSX) into automatically gridded placed devices. */
export function deviceDraftsToPlacedDevices(
  drafts: DeviceDraft[],
  options: PlacedDeviceLayoutOptions = {}
): PlacedDevice[] {
  const startX = options.startX ?? 100;
  const startY = options.startY ?? 100;
  const columns = Math.max(1, options.columns ?? 4);
  const cellWidth = options.cellWidth ?? 280;
  const cellHeight = options.cellHeight ?? 230;
  const usedTags = new Set<string>(options.existingTags || []);
  const stamp = Date.now();

  return drafts.map((draft, index) => {
    const portCount = Math.max(draft.inputs.length, draft.outputs.length, 0);
    const width = draft.width ?? 180;
    const height = draft.height ?? Math.min(420, Math.max(110, 76 + portCount * 18));
    const col = index % columns;
    const row = Math.floor(index / columns);
    const tag = uniqueTag(
      (draft.deviceTag || `DEV-${String(index + 1).padStart(2, '0')}`).slice(0, 32),
      usedTags
    );
    const signalCategory = draft.signalCategory;
    const connectorType = draft.connectorType || 'Euroblock';
    const device: PlacedDevice = {
      id: `dev-import-${stamp}-${index}-${Math.random().toString(36).slice(2, 6)}`,
      templateId: 'imported-device',
      deviceTag: tag,
      customName: draft.customName || draft.model || tag,
      model: draft.model || 'Imported Device',
      productName: draft.productName || draft.customName || draft.model || undefined,
      manufacturer: draft.manufacturer || 'Imported',
      category: draft.category,
      rackUnits: draft.rackUnits,
      x: Math.round(startX + col * cellWidth),
      y: Math.round(startY + row * cellHeight),
      width,
      height,
      inputs: buildPorts(draft.inputs, 'input', signalCategory, connectorType),
      outputs: buildPorts(draft.outputs, 'output', signalCategory, connectorType),
      location: draft.location,
      ipAddress: draft.ipAddress,
      hostname: draft.hostname,
      notes: draft.notes,
      ...(draft.serialNumber
        ? {
            commissioning: {
              status: 'pending' as const,
              serialNumber: draft.serialNumber,
            },
          }
        : {}),
    };
    return device;
  });
}

/** Builds a reusable custom template from an imported row/draft (optional helper). */
export function deviceDraftToTemplate(draft: DeviceDraft, id: string): DeviceTemplate {
  return {
    id,
    deviceTag: draft.deviceTag,
    model: draft.model || 'Imported Device',
    productName: draft.productName || draft.customName,
    manufacturer: draft.manufacturer || 'Imported',
    category: draft.category,
    width: draft.width ?? 180,
    height: draft.height ?? 110,
    inputs: buildPorts(draft.inputs, 'input', draft.signalCategory, draft.connectorType || 'Euroblock'),
    outputs: buildPorts(draft.outputs, 'output', draft.signalCategory, draft.connectorType || 'Euroblock'),
  };
}
