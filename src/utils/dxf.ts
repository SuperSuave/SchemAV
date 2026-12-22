import { CanvasSheet, PlacedDevice, ProjectMetadata } from '../types/cad';

export interface DxfImportDraft {
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
  layer?: string;
}

export interface DxfImportResult {
  devices: DxfImportDraft[];
  warnings: string[];
  labelCount: number;
  boxCount: number;
}

function dxfPair(code: number, value: string | number): string {
  return `${code}\n${value}\n`;
}

function dxfText(value: string): string {
  return (value || '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/[^\x20-\x7E]/g, '?')
    .slice(0, 240);
}

function dxfRect(layer: string, x: number, y: number, width: number, height: number): string {
  return (
    dxfPair(0, 'LWPOLYLINE') +
    dxfPair(8, layer) +
    dxfPair(90, 4) +
    dxfPair(70, 1) +
    dxfPair(10, x.toFixed(2)) +
    dxfPair(20, y.toFixed(2)) +
    dxfPair(10, (x + width).toFixed(2)) +
    dxfPair(20, y.toFixed(2)) +
    dxfPair(10, (x + width).toFixed(2)) +
    dxfPair(20, (y + height).toFixed(2)) +
    dxfPair(10, x.toFixed(2)) +
    dxfPair(20, (y + height).toFixed(2))
  );
}

function dxfPolyline(layer: string, points: { x: number; y: number }[]): string {
  let out = dxfPair(0, 'LWPOLYLINE') + dxfPair(8, layer) + dxfPair(90, points.length) + dxfPair(70, 0);
  for (const point of points) {
    out += dxfPair(10, point.x.toFixed(2)) + dxfPair(20, point.y.toFixed(2));
  }
  return out;
}

function dxfLine(layer: string, x1: number, y1: number, x2: number, y2: number): string {
  return (
    dxfPair(0, 'LINE') +
    dxfPair(8, layer) +
    dxfPair(10, x1.toFixed(2)) +
    dxfPair(20, y1.toFixed(2)) +
    dxfPair(11, x2.toFixed(2)) +
    dxfPair(21, y2.toFixed(2))
  );
}

function dxfLabel(layer: string, x: number, y: number, height: number, text: string): string {
  return (
    dxfPair(0, 'TEXT') +
    dxfPair(8, layer) +
    dxfPair(10, x.toFixed(2)) +
    dxfPair(20, y.toFixed(2)) +
    dxfPair(40, height.toFixed(2)) +
    dxfPair(1, dxfText(text))
  );
}

const DXF_LAYERS: { name: string; color: number }[] = [
  { name: 'SHEET', color: 8 },
  { name: 'DEVICES', color: 7 },
  { name: 'CABLES', color: 4 },
  { name: 'ZONES', color: 9 },
  { name: 'TEXT', color: 2 },
  { name: 'REVIEW', color: 6 },
  { name: 'SYMBOLS', color: 5 },
];

/**
 * Exports all schematic sheets to an ASCII DXF (R2000) drawing with layers for
 * devices, cables, location zones, symbols, text labels, and review notes.
 * Coordinates are in canvas units (1 unit = 1 mm) with the Y axis flipped for CAD.
 */
export function exportProjectToDxf(sheets: CanvasSheet[], metadata: ProjectMetadata): string {
  const entities: string[] = [];
  let offsetX = 0;

  for (const sheet of sheets) {
    const devices = sheet.devices || [];
    const zones = sheet.locationGroups || [];
    const symbols = sheet.symbols || [];
    const annotations = sheet.annotations || [];

    let maxX = 1600;
    let maxY = 900;
    for (const d of devices) {
      maxX = Math.max(maxX, d.x + d.width);
      maxY = Math.max(maxY, d.y + d.height);
    }
    for (const z of zones) {
      maxX = Math.max(maxX, z.x + z.width);
      maxY = Math.max(maxY, z.y + z.height);
    }
    for (const s of symbols) {
      maxX = Math.max(maxX, s.x + 160);
      maxY = Math.max(maxY, s.y + 80);
    }
    const sheetW = maxX + 160;
    const sheetH = maxY + 160;
    const toY = (y: number) => sheetH - y;
    const tx = (x: number) => x + offsetX;

    entities.push(dxfRect('SHEET', offsetX, 0, sheetW, sheetH));
    entities.push(
      dxfLabel(
        'SHEET',
        offsetX + 20,
        sheetH - 30,
        18,
        `${sheet.sheetNumber || ''} ${sheet.name || 'Sheet'}`
      )
    );
    if (sheet.description) {
      entities.push(dxfLabel('SHEET', offsetX + 20, sheetH - 52, 10, sheet.description));
    }

    for (const group of zones) {
      entities.push(dxfRect('ZONES', tx(group.x), toY(group.y + group.height), group.width, group.height));
      entities.push(dxfLabel('ZONES', tx(group.x) + 8, toY(group.y) - 16, 11, group.name));
    }

    for (const device of devices) {
      entities.push(
        dxfRect(
          'DEVICES',
          tx(device.x),
          toY(device.y + device.height),
          device.width,
          device.height
        )
      );
      const primaryLabel = device.deviceTag || device.customName || device.model;
      entities.push(
        dxfLabel('TEXT', tx(device.x) + 8, toY(device.y + 24), 11, primaryLabel)
      );
      if (device.model && primaryLabel !== device.model) {
        entities.push(
          dxfLabel('TEXT', tx(device.x) + 8, toY(device.y + 40), 8, `${device.manufacturer} ${device.model}`)
        );
      }
    }

    const deviceById = new Map(devices.map((device) => [device.id, device]));
    for (const cable of sheet.cables || []) {
      const fromDev = deviceById.get(cable.fromDeviceId);
      const toDev = deviceById.get(cable.toDeviceId);
      if (!fromDev && !toDev) continue;
      const startPoint = fromDev
        ? { x: fromDev.x + fromDev.width, y: fromDev.y + fromDev.height / 2 }
        : { x: 0, y: 0 };
      const endPoint = toDev
        ? { x: toDev.x, y: toDev.y + toDev.height / 2 }
        : { x: startPoint.x + 80, y: startPoint.y };
      const waypoints = cable.waypoints || [];
      if (waypoints.length > 0) {
        const points = [startPoint, ...waypoints, endPoint].map((point) => ({
          x: tx(point.x),
          y: toY(point.y),
        }));
        entities.push(dxfPolyline('CABLES', points));
      } else {
        entities.push(
          dxfLine('CABLES', tx(startPoint.x), toY(startPoint.y), tx(endPoint.x), toY(endPoint.y))
        );
      }
      entities.push(
        dxfLabel(
          'CABLES',
          tx((startPoint.x + endPoint.x) / 2),
          toY((startPoint.y + endPoint.y) / 2) + 6,
          7,
          cable.cableIdTag
        )
      );
    }

    for (const symbol of symbols) {
      const label = symbol.text || symbol.subtext || symbol.category;
      if (!label) continue;
      entities.push(dxfRect('SYMBOLS', tx(symbol.x), toY(symbol.y), 120, 36));
      entities.push(dxfLabel('SYMBOLS', tx(symbol.x) + 4, toY(symbol.y) - 22, 8, label));
    }

    for (const pin of annotations) {
      entities.push(
        dxfLabel('REVIEW', tx(pin.x), toY(pin.y) - 10, 8, `${pin.author}: ${pin.comment}`)
      );
    }

    offsetX += sheetW + 400;
  }

  let out = '';
  out += dxfPair(0, 'SECTION') + dxfPair(2, 'HEADER');
  out += dxfPair(9, '$ACADVER') + dxfPair(1, 'AC1015');
  out += dxfPair(9, '$INSUNITS') + dxfPair(70, 4);
  out += dxfPair(9, '$EXTMIN') + dxfPair(10, 0) + dxfPair(20, 0) + dxfPair(30, 0);
  out += dxfPair(9, '$EXTMAX') + dxfPair(10, Math.max(offsetX, 1000)) + dxfPair(20, 1200) + dxfPair(30, 0);
  out += dxfPair(0, 'ENDSEC');

  out += dxfPair(0, 'SECTION') + dxfPair(2, 'TABLES');
  out += dxfPair(0, 'TABLE') + dxfPair(2, 'LAYER') + dxfPair(70, DXF_LAYERS.length);
  for (const layer of DXF_LAYERS) {
    out += dxfPair(0, 'LAYER');
    out += dxfPair(2, layer.name);
    out += dxfPair(70, 0);
    out += dxfPair(62, layer.color);
    out += dxfPair(6, 'CONTINUOUS');
  }
  out += dxfPair(0, 'ENDTAB') + dxfPair(0, 'ENDSEC');

  out += dxfPair(0, 'SECTION') + dxfPair(2, 'ENTITIES');
  out += entities.join('');
  out += dxfPair(0, 'ENDSEC') + dxfPair(0, 'EOF');
  return out;
}

interface ParsedDxfEntity {
  type: string;
  layer: string;
  x?: number;
  y?: number;
  x2?: number;
  y2?: number;
  radius?: number;
  flags: number;
  textParts: string[];
  vertices: { x: number; y: number }[];
}

function cleanMText(raw: string): string {
  return raw
    .replace(/\\P/g, ' ')
    .replace(/\\[A-Za-z][^;]*;/g, '')
    .replace(/[{}]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Parses a subset of ASCII DXF entities (TEXT, MTEXT, closed LWPOLYLINE, CIRCLE)
 * and turns text labels/boxes into device placement drafts for import.
 */
export function parseDxfDevices(dxfText: string): DxfImportResult {
  const warnings: string[] = [];
  const rawLines = (dxfText || '').split(/\r\n|\r|\n/);
  const pairs: { code: number; value: string }[] = [];
  for (let i = 0; i + 1 < rawLines.length; ) {
    const code = Number.parseInt(rawLines[i].trim(), 10);
    if (Number.isNaN(code)) {
      i += 1;
      continue;
    }
    pairs.push({ code, value: rawLines[i + 1].trim() });
    i += 2;
  }

  const labels: { text: string; x: number; y: number; layer: string }[] = [];
  const boxes: { x: number; y: number; width: number; height: number; layer: string }[] = [];
  let inEntities = false;
  let expectSectionName = false;
  let current: ParsedDxfEntity | null = null;

  const finalize = (entity: ParsedDxfEntity | null) => {
    if (!entity) return;
    if (entity.type === 'TEXT' || entity.type === 'MTEXT') {
      const x = entity.x;
      const y = entity.y;
      const text = cleanMText(entity.textParts.join(''));
      if (x !== undefined && y !== undefined && text) {
        labels.push({ text, x, y, layer: entity.layer });
      }
      return;
    }
    if (entity.type === 'LWPOLYLINE') {
      const closed = (entity.flags & 1) === 1;
      const vertices = entity.vertices;
      if (vertices.length >= 4 && (closed || vertices.length >= 4)) {
        const xs = vertices.map((v) => v.x);
        const ys = vertices.map((v) => v.y);
        const minX = Math.min(...xs);
        const maxX = Math.max(...xs);
        const minY = Math.min(...ys);
        const maxY = Math.max(...ys);
        const width = maxX - minX;
        const height = maxY - minY;
        if (width > 4 && height > 4) {
          boxes.push({ x: minX, y: minY, width, height, layer: entity.layer });
        }
      }
      return;
    }
    if (entity.type === 'CIRCLE') {
      if (entity.x !== undefined && entity.y !== undefined && entity.radius && entity.radius > 2) {
        boxes.push({
          x: entity.x - entity.radius,
          y: entity.y - entity.radius,
          width: entity.radius * 2,
          height: entity.radius * 2,
          layer: entity.layer,
        });
      }
    }
  };

  for (const pair of pairs) {
    if (pair.code === 0) {
      finalize(current);
      current = null;
      const value = pair.value.toUpperCase();
      if (value === 'SECTION') {
        expectSectionName = true;
        inEntities = false;
      } else if (value === 'ENDSEC') {
        inEntities = false;
        expectSectionName = false;
      } else if (inEntities) {
        current = {
          type: value,
          layer: '0',
          flags: 0,
          textParts: [],
          vertices: [],
        };
      }
      continue;
    }
    if (expectSectionName) {
      if (pair.code === 2) {
        inEntities = pair.value.toUpperCase() === 'ENTITIES';
        expectSectionName = false;
      }
      continue;
    }
    if (!inEntities || !current) continue;
    const entity: ParsedDxfEntity = current;
    switch (pair.code) {
      case 8:
        entity.layer = pair.value;
        break;
      case 10:
        if (entity.type === 'LWPOLYLINE') {
          entity.vertices.push({ x: Number(pair.value) || 0, y: 0 });
        } else {
          entity.x = Number(pair.value) || 0;
        }
        break;
      case 20:
        if (entity.type === 'LWPOLYLINE') {
          const last = entity.vertices[entity.vertices.length - 1];
          if (last) last.y = Number(pair.value) || 0;
        } else {
          entity.y = Number(pair.value) || 0;
        }
        break;
      case 11:
        entity.x2 = Number(pair.value) || 0;
        break;
      case 21:
        entity.y2 = Number(pair.value) || 0;
        break;
      case 40:
        if (entity.type === 'CIRCLE') entity.radius = Number(pair.value) || 0;
        break;
      case 70:
        entity.flags = Number(pair.value) || 0;
        break;
      case 3:
        if (entity.type === 'MTEXT') entity.textParts.push(pair.value);
        break;
      case 1:
        if (entity.type === 'TEXT' || entity.type === 'MTEXT') entity.textParts.push(pair.value);
        break;
      default:
        break;
    }
  }
  finalize(current);

  if (labels.length === 0 && boxes.length === 0) {
    warnings.push('No TEXT labels or closed polylines were found in the DXF ENTITIES section.');
    return { devices: [], warnings, labelCount: 0, boxCount: 0 };
  }

  const MAX_DRAFTS = 300;
  const rawDrafts: { label: string; left: number; top: number; width: number; height: number; layer?: string }[] = [];
  const usedBoxes = new Set<number>();

  if (labels.length > 0) {
    for (const label of labels.slice(0, MAX_DRAFTS)) {
      let matchIdx = -1;
      let matchArea = Infinity;
      boxes.forEach((box, index) => {
        if (usedBoxes.has(index)) return;
        const inside =
          label.x >= box.x - 12 &&
          label.x <= box.x + box.width + 12 &&
          label.y >= box.y - 12 &&
          label.y <= box.y + box.height + 12;
        if (!inside) return;
        const area = box.width * box.height;
        if (area < matchArea) {
          matchArea = area;
          matchIdx = index;
        }
      });
      let width = 180;
      let height = 110;
      let left = label.x - 20;
      let top = label.y + 34;
      if (matchIdx >= 0) {
        usedBoxes.add(matchIdx);
        const box = boxes[matchIdx];
        width = Math.min(320, Math.max(100, box.width));
        height = Math.min(220, Math.max(60, box.height));
        left = box.x;
        top = box.y + box.height;
      }
      rawDrafts.push({
        label: label.text,
        left,
        top,
        width,
        height,
        layer: label.layer !== '0' ? label.layer : undefined,
      });
    }
    if (labels.length > MAX_DRAFTS) {
      warnings.push(`Only the first ${MAX_DRAFTS} text labels were imported (${labels.length} found).`);
    }
  } else {
    for (let i = 0; i < Math.min(boxes.length, 150); i += 1) {
      const box = boxes[i];
      rawDrafts.push({
        label: `DXF Device ${i + 1}`,
        left: box.x,
        top: box.y + box.height,
        width: Math.min(320, Math.max(100, box.width)),
        height: Math.min(220, Math.max(60, box.height)),
        layer: box.layer !== '0' ? box.layer : undefined,
      });
    }
    warnings.push('No text labels found; closed shapes were imported as generic devices.');
  }

  const minLeft = Math.min(...rawDrafts.map((d) => d.left));
  const maxTop = Math.max(...rawDrafts.map((d) => d.top));
  const devices: DxfImportDraft[] = rawDrafts.map((draft) => ({
    label: draft.label,
    x: Math.round(draft.left - minLeft + 80),
    y: Math.round(maxTop - draft.top + 80),
    width: Math.round(draft.width),
    height: Math.round(draft.height),
    layer: draft.layer,
  }));

  return { devices, warnings, labelCount: labels.length, boxCount: boxes.length };
}

/** Turns parsed DXF drafts into placed devices with unique ids. */
export function dxfDraftsToPlacedDevices(drafts: DxfImportDraft[]): PlacedDevice[] {
  const stamp = Date.now();
  return drafts.map((draft, index) => ({
    id: `dev-dxf-${stamp}-${index}-${Math.random().toString(36).slice(2, 6)}`,
    templateId: 'dxf-imported',
    deviceTag: draft.label.slice(0, 32) || `DXF-${index + 1}`,
    customName: draft.label,
    model: 'Imported from DXF',
    productName: draft.label,
    manufacturer: 'DXF Import',
    category: 'control',
    x: draft.x,
    y: draft.y,
    width: draft.width,
    height: draft.height,
    inputs: [],
    outputs: [],
    notes: draft.layer ? `Imported from DXF layer "${draft.layer}"` : 'Imported from DXF',
  }));
}
