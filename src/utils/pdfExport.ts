import { jsPDF } from 'jspdf';
import {
  formatLength,
  formatOtherSystem,
  getMeasurementSystem,
  getUnitLabel,
} from './measurementUnits';
import {
  CanvasSheet,
  ProjectMetadata,
  CableConnection,
  PlacedDevice,
  EuroblockDisplayMode,
  CanvasSymbol,
  LocationGroup,
} from '../types/cad';
import { LOCATION_ZONE_DEFAULT_COLOR } from './locationGroups';
import {
  resolveSheetSymbolGeometries,
  resolveSymbolWorldPosition,
  supportsLeaderLine,
} from './cableSymbols';
import {
  buildOrthogonalHopPrimitives,
  CableBadgePlacement,
  computeCrossSheetBadgeLayout,
  computeSheetCableRoutes,
  ObstacleBox,
  Point,
  resolveSheetBadgePlacements,
  sampleCurvedPathPoints,
} from './routing';
import { validateAllCables } from './validation';
import {
  getDeviceLayout,
  HEADER_HEIGHT,
  FOOTER_HEIGHT,
  PortLayoutEntry,
} from './cadLayout';
import {
  buildWiredPortMap,
  getCleanPortLabel,
  getConductorStrokeColor,
  getShortConnectorTag,
  isNoConnectPin,
} from './euroblock';
import { getPortSideOnDevice } from './portUtils';
import { DEFAULT_DEVICE_TEMPLATES } from '../data/defaultComponents';
import {
  PdfCustomUnit,
  PdfPageOrientation,
  PdfPageSizeId,
  computePdfPaginationSummary,
  computePdfSheetMetrics,
  computeWorkspaceSheetGeometry,
  resolvePdfPageDimensions,
} from './pdfPageSizes';

import { appendAsBuiltReportPages } from './asBuiltPdfExport';
import { collectProjectTerminationUsage } from '../data/terminationDetails';
import {
  appendTerminationDetailPages,
  computeTerminationDetailPageCount,
  prerenderTerminationDetailImages,
} from './terminationPdfExport';

export interface PdfExportOptions {
  sheetIds: string[]; // which sheets to export
  includeCableSchedule: boolean;
  includeBom: boolean;
  includeTerminationDetails?: boolean;
  includeAsBuiltReport?: boolean;
  pageSize: PdfPageSizeId | 'a4' | 'a3' | 'letter';
  orientation: PdfPageOrientation;
  customWidth?: number;
  customHeight?: number;
  customUnit?: PdfCustomUnit;
  euroblockMode?: EuroblockDisplayMode;
  fitMode?: 'auto' | 'full-sheet' | 'fit-content';
}

function parseHexColor(color?: string): [number, number, number] {
  const safeHex = (color || '#64748B').replace('#', '').trim();
  const normalized =
    safeHex.length === 3
      ? safeHex
          .split('')
          .map((ch) => ch + ch)
          .join('')
      : safeHex;
  const r = parseInt(normalized.substring(0, 2), 16);
  const g = parseInt(normalized.substring(2, 4), 16);
  const b = parseInt(normalized.substring(4, 6), 16);
  return [
    Number.isFinite(r) ? r : 100,
    Number.isFinite(g) ? g : 116,
    Number.isFinite(b) ? b : 139,
  ];
}

function resolveDevicePowerWatts(dev: PlacedDevice): number {
  if (typeof dev.powerConsumptionWatts === 'number') return dev.powerConsumptionWatts;
  const matchedTemplate = DEFAULT_DEVICE_TEMPLATES.find(
    (t) =>
      t.id === dev.templateId ||
      (t.manufacturer === dev.manufacturer && t.model === dev.model)
  );
  if (typeof matchedTemplate?.powerConsumptionWatts === 'number') {
    return matchedTemplate.powerConsumptionWatts;
  }
  return dev.category === 'speaker' ? 0 : 45;
}

function resolvePortPoint(
  dev: PlacedDevice,
  portId: string,
  preferOutput: boolean,
  wiredPortIds?: Set<string>,
  euroblockMode: EuroblockDisplayMode = 'wired'
): { point: Point; side: 'left' | 'right' } {
  const layout = getDeviceLayout(dev, { wiredPortIds, euroblockMode });
  const devX = Math.round(dev.x / 20) * 20;
  const devY = Math.round(dev.y / 20) * 20;

  const findOnRight = () => {
    const outMatch = layout.outputPositions.find((p) => p.port.id === portId);
    if (outMatch) {
      return {
        point: { x: devX + layout.deviceWidth + outMatch.outsetX, y: devY + outMatch.y },
        side: 'right' as const,
      };
    }
    return null;
  };

  const findOnLeft = () => {
    if (layout.powerPortPosition && layout.powerPortPosition.port.id === portId) {
      return {
        point: { x: devX - layout.powerPortPosition.outsetX, y: devY + layout.powerPortPosition.y },
        side: 'left' as const,
      };
    }
    const inMatch = layout.signalInputPositions.find((p) => p.port.id === portId);
    if (inMatch) {
      return {
        point: { x: devX - inMatch.outsetX, y: devY + inMatch.y },
        side: 'left' as const,
      };
    }
    return null;
  };

  if (preferOutput) {
    return (
      findOnRight() ||
      findOnLeft() || {
        point: { x: devX + layout.deviceWidth + 40, y: devY + HEADER_HEIGHT + 20 },
        side: 'right',
      }
    );
  }

  return (
    findOnLeft() ||
    findOnRight() || {
      point: { x: devX - 40, y: devY + HEADER_HEIGHT + 20 },
      side: 'left',
    }
  );
}

export function createProjectPdfDocument(
  sheets: CanvasSheet[],
  metadata: ProjectMetadata,
  options: PdfExportOptions,
  preRenderedTerminationImages?: Record<string, string>
): jsPDF {
  const resolvedPage = resolvePdfPageDimensions({
    pageSize: options.pageSize as PdfPageSizeId,
    orientation: options.orientation,
    customWidth: options.customWidth,
    customHeight: options.customHeight,
    customUnit: options.customUnit,
  });

  // Setup PDF doc with exact physical dimensions in mm
  const doc = new jsPDF({
    orientation: resolvedPage.orientation,
    unit: 'mm',
    format: [resolvedPage.widthMm, resolvedPage.heightMm],
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const metrics = computePdfSheetMetrics(pageWidth, pageHeight);
  const sheetGeometry = computeWorkspaceSheetGeometry({
    pageSize: options.pageSize as PdfPageSizeId,
    orientation: options.orientation,
    customWidth: options.customWidth,
    customHeight: options.customHeight,
    customUnit: options.customUnit,
  });
  const { margin, innerOffset, uiScale, titleBlockScale } = metrics;

  const targetSheets = sheets.filter((s) => options.sheetIds.includes(s.id));
  const allProjectDevices = sheets.flatMap((s) => s.devices);

  // Deduplicate cables across exported sheets (cross-sheet cables appear on both sheets)
  const uniqueCableMap = new Map<string, { cable: CableConnection; sheetNums: string[] }>();
  targetSheets.forEach((s) => {
    s.cables.forEach((c) => {
      const existing = uniqueCableMap.get(c.id);
      if (existing) {
        if (!existing.sheetNums.includes(s.sheetNumber)) {
          existing.sheetNums.push(s.sheetNumber);
        }
      } else {
        uniqueCableMap.set(c.id, { cable: c, sheetNums: [s.sheetNumber] });
      }
    });
  });
  const uniqueCables = Array.from(uniqueCableMap.values());

  // Compute real electrical validation status per cable
  const allIssues = validateAllCables(
    allProjectDevices,
    uniqueCables.map((u) => u.cable)
  );
  const cableStatusMap = new Map<string, 'ERROR' | 'WARNING' | 'VERIFIED OK'>();
  allIssues.forEach((issue) => {
    if (!issue.cableId) return;
    const prev = cableStatusMap.get(issue.cableId);
    if (issue.severity === 'error') {
      cableStatusMap.set(issue.cableId, 'ERROR');
    } else if (issue.severity === 'warning' && prev !== 'ERROR') {
      cableStatusMap.set(issue.cableId, 'WARNING');
    }
  });

  // Aggregate BOM entries across target sheets
  const bomCounts: Record<string, { device: PlacedDevice; qty: number }> = {};
  targetSheets.forEach((s) => {
    s.devices.forEach((d) => {
      const key = `${d.manufacturer}-${d.model}`;
      if (!bomCounts[key]) {
        bomCounts[key] = { device: d, qty: 1 };
      } else {
        bomCounts[key].qty++;
      }
    });
  });
  const bomEntries = Object.values(bomCounts);

  // Calculate accurate pagination counts scaled to the active sheet geometry (shared with PdfExportModal)
  const tableStartY = metrics.tableY;
  const tableHeaderH = metrics.tableHeaderH;
  const tableRowH = metrics.tableRowH;
  const tableBottomLimit = metrics.tableBottomLimit;

  const terminationUsages = options.includeTerminationDetails
    ? collectProjectTerminationUsage(sheets, options.sheetIds)
    : [];
  const terminationDetailPageCount = computeTerminationDetailPageCount(
    terminationUsages.length,
    resolvedPage.orientation === 'landscape'
  );

  const pagination = computePdfPaginationSummary({
    metrics,
    sheetCount: targetSheets.length,
    uniqueCableCount: uniqueCables.length,
    bomEntryCount: bomEntries.length,
    includeCableSchedule: options.includeCableSchedule,
    includeBom: options.includeBom,
    terminationDetailPageCount,
  });
  const { rowsPerTablePage, cableSchedulePageCount, bomPageCount } = pagination;
  const totalSheetsToPrint = pagination.totalNumberedPages;
  let currentPageNum = 1;
  let hasWrittenFirstPage = false;

  const startNewPage = () => {
    if (hasWrittenFirstPage) {
      doc.addPage([resolvedPage.widthMm, resolvedPage.heightMm], resolvedPage.orientation);
    }
    hasWrittenFirstPage = true;
  };

  // Helper to draw standard AV Engineering Title Block (proportionally scaled to sheet size)
  const drawTitleBlock = (sheetNumber: string, sheetTitle: string) => {
    const s = titleBlockScale;

    // Outer border
    doc.setDrawColor(40, 50, 70);
    doc.setLineWidth(0.6 * Math.min(uiScale, 1.8));
    doc.rect(margin, margin, pageWidth - margin * 2, pageHeight - margin * 2);

    // Inner margin line
    doc.setDrawColor(180, 190, 205);
    doc.setLineWidth(0.2 * Math.min(uiScale, 1.8));
    doc.rect(
      margin + innerOffset,
      margin + innerOffset,
      pageWidth - (margin + innerOffset) * 2,
      pageHeight - (margin + innerOffset) * 2
    );

    // Title Block Box in bottom-right corner
    const tbWidth = metrics.titleBlockWidth;
    const tbHeight = metrics.titleBlockHeight;
    const tbX = pageWidth - margin - innerOffset - tbWidth;
    const tbY = pageHeight - margin - innerOffset - tbHeight;

    doc.setFillColor(248, 250, 252);
    doc.rect(tbX, tbY, tbWidth, tbHeight, 'FD');

    // Title Block border & grid
    doc.setDrawColor(40, 50, 70);
    doc.setLineWidth(0.4 * Math.min(s, 1.8));
    doc.rect(tbX, tbY, tbWidth, tbHeight);

    // Internal divider lines
    doc.line(tbX, tbY + 10 * s, tbX + tbWidth, tbY + 10 * s);
    doc.line(tbX, tbY + 22 * s, tbX + tbWidth, tbY + 22 * s);
    doc.line(tbX + 48 * s, tbY + 10 * s, tbX + 48 * s, tbY + tbHeight);
    doc.line(tbX + 74 * s, tbY + 22 * s, tbX + 74 * s, tbY + tbHeight);

    // Text in Title Block
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9 * s);
    doc.setTextColor(15, 23, 42);
    doc.text(metadata.company || 'APEX AV ENGINEERING', tbX + 3 * s, tbY + 5 * s);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6 * s);
    doc.setTextColor(100, 116, 139);
    doc.text(`PROJECT: ${metadata.name}`.substring(0, 44), tbX + 3 * s, tbY + 8.5 * s);

    // Optional CTS-D Sign-Off Stamp
    if (metadata.signOff?.signed) {
      doc.setFillColor(209, 250, 229);
      doc.setDrawColor(16, 185, 129);
      doc.setLineWidth(0.25 * Math.min(s, 1.6));
      doc.rect(tbX + 56 * s, tbY + 1.8 * s, 38 * s, 6.4 * s, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(4.5 * s);
      doc.setTextColor(6, 95, 70);
      doc.text('CTS-D APPROVED', tbX + 75 * s, tbY + 4.4 * s, { align: 'center' });
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(4 * s);
      doc.text(
        (metadata.signOff.signee || metadata.engineer || '').substring(0, 20),
        tbX + 75 * s,
        tbY + 7.2 * s,
        { align: 'center' }
      );
    }

    // Sheet Name & Number
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5 * s);
    doc.setTextColor(15, 23, 42);
    doc.text(sheetTitle.toUpperCase().substring(0, 28), tbX + 3 * s, tbY + 15 * s);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.8 * s);
    doc.setTextColor(100, 116, 139);
    doc.text(`CLIENT: ${metadata.client}`.substring(0, 32), tbX + 3 * s, tbY + 19.2 * s);

    // Right columns: DWG NO, REV, DATE, SIZE, SHEET
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10 * s);
    doc.setTextColor(2, 132, 199);
    doc.text(sheetNumber, tbX + 51 * s, tbY + 18.2 * s);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.3 * s);
    doc.setTextColor(100, 116, 139);
    doc.text('DRAWING NUMBER', tbX + 51 * s, tbY + 13 * s);

    doc.text(`REV: ${metadata.revision}  |  DATE: ${metadata.date}`, tbX + 3 * s, tbY + 26.2 * s);
    doc.text(`SIZE: ${resolvedPage.titleBlockLabel}`.substring(0, 32), tbX + 3 * s, tbY + 31 * s);
    doc.text(`ENG: ${metadata.engineer}`.substring(0, 20), tbX + 51 * s, tbY + 26.2 * s);
    doc.text(`LOC: ${metadata.location || 'N/A'}`.substring(0, 20), tbX + 51 * s, tbY + 31 * s);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7 * s);
    doc.setTextColor(15, 23, 42);
    doc.text(`${currentPageNum} OF ${totalSheetsToPrint}`, tbX + 76.5 * s, tbY + 30.2 * s);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5 * s);
    doc.setTextColor(100, 116, 139);
    doc.text('SHEET', tbX + 76.5 * s, tbY + 25.5 * s);
  };

  // Helper to draw cable legend (auto-wraps cleanly when narrow)
  const drawLegend = () => {
    const s = titleBlockScale;
    const legX = margin + innerOffset + 3.5 * s;
    const availW = pageWidth - margin * 2 - innerOffset * 2 - metrics.titleBlockWidth - 10 * s;
    const items: { label: string; color: [number, number, number] }[] = [
      { label: 'Video (HDMI/SDI)', color: [234, 179, 8] },
      { label: 'Dante / AES67', color: [239, 68, 68] },
      { label: 'Network / PoE', color: [59, 130, 246] },
      { label: 'Audio Line', color: [168, 85, 247] },
      { label: 'Speaker 70V', color: [249, 115, 22] },
      { label: 'Control/RS232', color: [16, 185, 129] },
    ];

    const itemStep = 24.5 * s;
    const useTwoRows = availW < itemStep * items.length;
    const colsPerRow = useTwoRows ? 3 : items.length;
    const legY = pageHeight - margin - innerOffset - (useTwoRows ? 18 * s : 11 * s);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.2 * s);
    doc.setTextColor(71, 85, 105);
    doc.text('SIGNAL LEGEND:', legX, legY);

    items.forEach((item, idx) => {
      const col = idx % colsPerRow;
      const row = Math.floor(idx / colsPerRow);
      const ix = legX + col * (useTwoRows ? Math.min(itemStep, Math.max(24, availW / 3)) : itemStep);
      const iy = legY + 2 * s + row * 6 * s;

      doc.setFillColor(item.color[0], item.color[1], item.color[2]);
      doc.rect(ix, iy, 7.5 * s, 2.3 * s, 'F');
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(5.3 * s);
      doc.setTextColor(51, 65, 85);
      doc.text(item.label, ix + 8.8 * s, iy + 1.9 * s);
    });
  };

  // Helper to draw a workspace-matched cable tag badge in exact canvas-scaled coordinates
  const drawCanvasCableBadge = (
    placement: CableBadgePlacement,
    rgb: [number, number, number],
    toMmX: (cx: number) => number,
    toMmY: (cy: number) => number,
    scale: number
  ) => {
    const bx = toMmX(placement.x);
    const by = toMmY(placement.y);
    const bw = placement.width * scale;
    const bh = placement.height * scale;
    const rx = Math.min(3 * scale, bh * 0.25);
    const borderW = Math.max(0.2, Math.min(0.65, 1.5 * scale));

    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(rgb[0], rgb[1], rgb[2]);
    doc.setLineWidth(borderW);
    doc.roundedRect(bx, by - bh / 2, bw, bh, rx, rx, 'FD');

    // Wireless directional arrow flag layered over the right side of the badge
    if (placement.wirelessArrow) {
      const tipCanvasX =
        placement.wirelessArrow === 'source'
          ? placement.x + placement.width + 2
          : placement.x + placement.width + 20;
      const baseCanvasX = placement.x + placement.width - 8;
      const xBase = toMmX(baseCanvasX);
      const xTip = toMmX(tipCanvasX);
      const yTop = by - bh / 2;
      const yBot = by + bh / 2;

      doc.setFillColor(rgb[0], rgb[1], rgb[2]);
      doc.setDrawColor(rgb[0], rgb[1], rgb[2]);
      doc.setLineWidth(borderW);
      doc.triangle(xBase, yTop, xTip, by, xBase, yBot, 'FD');
    }

    // Auto-fitted monospace text matching Canvas.tsx (8px bold monospace inside 18px pill)
    const availW = Math.max(
      1,
      placement.wirelessArrow ? bw - 10 * scale : bw - 2 * scale
    );
    let fontSize = Math.max(1.8, Math.min(11, 8.2 * scale * 2.8346));
    doc.setFont('courier', 'bold');
    doc.setFontSize(fontSize);
    const measuredW = doc.getTextWidth(placement.label);
    if (measuredW > availW && measuredW > 0) {
      fontSize = Math.max(1.6, fontSize * (availW / measuredW));
      doc.setFontSize(fontSize);
    }

    const textCenterCanvasX =
      placement.wirelessArrow === 'source'
        ? placement.x + (placement.width - 5) / 2
        : placement.wirelessArrow === 'destination'
        ? placement.x + (placement.width - 8) / 2
        : placement.x + placement.width / 2;

    doc.setTextColor(15, 23, 42);
    doc.text(placement.label, toMmX(textCenterCanvasX), by, {
      align: 'center',
      baseline: 'middle',
    });
  };

  // Helper to draw a workspace-matched cross-sheet link badge (Cable ID pill + pointed sheet chevron)
  const drawCrossSheetLinkBadge = (
    tagText: string,
    anchor: Point,
    isOutgoing: boolean,
    sheetLabel: string,
    rgb: [number, number, number],
    toMmX: (cx: number) => number,
    toMmY: (cy: number) => number,
    scale: number
  ) => {
    const geom = computeCrossSheetBadgeLayout(tagText, anchor, isOutgoing);
    const py = toMmY(geom.y);
    const bh = geom.height * scale;
    const rx = Math.min(3 * scale, bh * 0.25);
    const borderW = Math.max(0.2, Math.min(0.6, 1.3 * scale));

    // 1. Cable ID Pill
    const pillX = toMmX(geom.pillX);
    const pillW = geom.pillWidth * scale;
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(rgb[0], rgb[1], rgb[2]);
    doc.setLineWidth(borderW);
    doc.roundedRect(pillX, py - bh / 2, pillW, bh, rx, rx, 'FD');

    const pillTextCenterCanvasX = isOutgoing
      ? geom.pillX + (geom.pillWidth - geom.overlap) / 2
      : geom.pillX + geom.pillWidth / 2;
    const pillAvailW = Math.max(
      1,
      (isOutgoing ? geom.pillWidth - geom.overlap - 2 : geom.pillWidth - 2) * scale
    );
    let tagFontSize = Math.max(1.8, Math.min(10.5, 8 * scale * 2.8346));
    doc.setFont('courier', 'bold');
    doc.setFontSize(tagFontSize);
    const tagMeasured = doc.getTextWidth(tagText);
    if (tagMeasured > pillAvailW && tagMeasured > 0) {
      tagFontSize = Math.max(1.6, tagFontSize * (pillAvailW / tagMeasured));
      doc.setFontSize(tagFontSize);
    }
    doc.setTextColor(15, 23, 42);
    doc.text(tagText, toMmX(pillTextCenterCanvasX), py, {
      align: 'center',
      baseline: 'middle',
    });

    // 2. Pointed Sheet Reference Chevron layered on top (points right: 0,-8 -> 26,-8 -> 34,0 -> 26,8 -> 0,8)
    const cx0 = toMmX(geom.chevX);
    const cy0 = py - bh / 2;
    const bodyW = 26 * scale;
    const tipW = 8 * scale;

    doc.setFillColor(241, 245, 249);
    doc.setDrawColor(rgb[0], rgb[1], rgb[2]);
    doc.setLineWidth(Math.max(0.22, Math.min(0.65, 1.4 * scale)));
    doc.lines(
      [
        [bodyW, 0],
        [tipW, bh / 2],
        [-tipW, bh / 2],
        [-bodyW, 0],
        [0, -bh],
      ],
      cx0,
      cy0,
      [1, 1],
      'FD',
      true
    );

    let sheetFontSize = Math.max(1.8, Math.min(9.5, 7.5 * scale * 2.8346));
    doc.setFont('courier', 'bold');
    doc.setFontSize(sheetFontSize);
    const sheetAvailW = Math.max(1, 24 * scale);
    const sheetMeasured = doc.getTextWidth(sheetLabel);
    if (sheetMeasured > sheetAvailW && sheetMeasured > 0) {
      sheetFontSize = Math.max(1.5, sheetFontSize * (sheetAvailW / sheetMeasured));
      doc.setFontSize(sheetFontSize);
    }
    doc.setTextColor(2, 132, 199);
    doc.text(sheetLabel, toMmX(geom.chevX + 15), py, {
      align: 'center',
      baseline: 'middle',
    });
  };

  // Helper to draw an orthogonal cable path with crisp semicircular crossover jump arcs (exact match to Canvas SVG)
  const drawOrthogonalWireWithHops = (
    points: Point[],
    allVerticalSegments: ReturnType<typeof computeSheetCableRoutes>['allVerticalSegments'],
    cableId: string,
    toMmX: (cx: number) => number,
    toMmY: (cy: number) => number,
    scale: number
  ) => {
    const primitives = buildOrthogonalHopPrimitives(points, allVerticalSegments, cableId, 5);
    if (primitives.length === 0) return;

    // Two 90-degree cubic Beziers approximate an exact semicircle to < 0.02% error
    const KAPPA = 0.5522847498;
    const pathOps: number[][] = [];
    const startX = toMmX(primitives[0].from.x);
    const startY = toMmY(primitives[0].from.y);

    for (const prim of primitives) {
      if (prim.type === 'line') {
        const dx = toMmX(prim.to.x) - toMmX(prim.from.x);
        const dy = toMmY(prim.to.y) - toMmY(prim.from.y);
        if (Math.hypot(dx, dy) > 0.0005) {
          pathOps.push([dx, dy]);
        }
      } else {
        const r = prim.radius * scale;
        const kr = r * KAPPA;
        const dir = prim.isLtoR ? 1 : -1;
        // Upward quarter-circle from base to apex (y decreases upward in PDF top-down coords)
        pathOps.push([0, -kr, dir * (r - kr), -r, dir * r, -r]);
        // Downward quarter-circle from apex back to horizontal wire
        pathOps.push([dir * kr, 0, dir * r, r - kr, dir * r, r]);
      }
    }

    if (pathOps.length > 0) {
      doc.lines(pathOps, startX, startY, [1, 1], 'S', false);
    }
  };

  // 1. RENDER SCHEMATIC SHEETS
  const euroblockMode = options.euroblockMode ?? 'wired';
  targetSheets.forEach((sheet) => {
    startNewPage();

    const sheetWiredMap = buildWiredPortMap(sheet.cables);
    const { printAreaX, printAreaY, printAreaW, printAreaH } = metrics;

    // Exact workspace port coordinate resolver (matches Canvas.tsx getPortCoordinates 1:1)
    const getSheetPortCoordinates = (
      deviceId: string,
      portId: string,
      isOutput: boolean
    ): Point | null => {
      const dev = sheet.devices.find((d) => d.id === deviceId);
      if (!dev) return null;

      const layout = getDeviceLayout(dev, {
        wiredPortIds: sheetWiredMap.get(dev.id),
        euroblockMode,
      });
      const devX = Math.round(dev.x / 20) * 20;
      const devY = Math.round(dev.y / 20) * 20;

      const findRight = (): Point | null => {
        const match = layout.outputPositions.find((p) => p.port.id === portId);
        return match ? { x: devX + layout.deviceWidth + match.outsetX, y: devY + match.y } : null;
      };
      const findLeft = (): Point | null => {
        if (layout.powerPortPosition && layout.powerPortPosition.port.id === portId) {
          return {
            x: devX - layout.powerPortPosition.outsetX,
            y: devY + layout.powerPortPosition.y,
          };
        }
        const match = layout.signalInputPositions.find((p) => p.port.id === portId);
        return match ? { x: devX - match.outsetX, y: devY + match.y } : null;
      };

      const resolved = isOutput ? findRight() ?? findLeft() : findLeft() ?? findRight();
      if (resolved) return resolved;

      // Graceful fallback for any legacy/mismatched port side
      return resolvePortPoint(
        dev,
        portId,
        isOutput,
        sheetWiredMap.get(dev.id),
        euroblockMode
      ).point;
    };

    const getSheetPortSide = (deviceId: string, portId: string): 'left' | 'right' | null => {
      const dev = sheet.devices.find((d) => d.id === deviceId);
      return getPortSideOnDevice(dev, portId);
    };

    // Build obstacle boxes for shared 2-pass smart routing (exact device physical boundaries)
    const obstacles: ObstacleBox[] = sheet.devices.map((d) => {
      const layout = getDeviceLayout(d, {
        wiredPortIds: sheetWiredMap.get(d.id),
        euroblockMode,
      });
      return {
        id: d.id,
        x: Math.round(d.x / 20) * 20,
        y: Math.round(d.y / 20) * 20,
        width: layout.deviceWidth,
        height: layout.totalHeight,
      };
    });

    const sheetZones = sheet.locationGroups || [];
    const routingZones = sheetZones.map((z) => {
      const memberDeviceIds: string[] = [];
      for (const d of sheet.devices) {
        const lay = getDeviceLayout(d, {
          wiredPortIds: sheetWiredMap.get(d.id),
          euroblockMode,
        });
        const dx = Math.round(d.x / 20) * 20;
        const dy = Math.round(d.y / 20) * 20;
        const cx = dx + lay.deviceWidth / 2;
        const cy = dy + lay.totalHeight / 2;
        if (cx >= z.x && cx <= z.x + z.width && cy >= z.y && cy <= z.y + z.height) {
          memberDeviceIds.push(d.id);
        }
      }
      return {
        id: z.id,
        x: z.x,
        y: z.y,
        width: z.width,
        height: z.height,
        memberDeviceIds,
      };
    });

    // Precompute exact 2-pass workspace cable routes & vertical segments BEFORE computing sheet bounds
    const { cableRouteMap, allVerticalSegments, allRoutedSegments } = computeSheetCableRoutes(
      sheet.cables,
      obstacles,
      getSheetPortCoordinates,
      getSheetPortSide,
      routingZones,
      sheetGeometry.safeBounds
    );

    // Precompute sampled polylines for curved cables & symbol projection
    const sheetCablePolylines = new Map<string, Point[]>();
    sheet.cables.forEach((cable) => {
      const route = cableRouteMap.get(cable.id);
      if (route) {
        if (cable.lineStyle === 'curved') {
          sheetCablePolylines.set(
            cable.id,
            sampleCurvedPathPoints(route.p1, route.p2, route.laneOffset, 24)
          );
        } else {
          sheetCablePolylines.set(cable.id, route.points);
        }
        return;
      }
      const p1 = getSheetPortCoordinates(cable.fromDeviceId, cable.fromPortId, true);
      const p2 = getSheetPortCoordinates(cable.toDeviceId, cable.toPortId, false);
      if (p1 && !p2) {
        sheetCablePolylines.set(cable.id, [p1, { x: p1.x + 88, y: p1.y }]);
      } else if (!p1 && p2) {
        sheetCablePolylines.set(cable.id, [{ x: p2.x - 88, y: p2.y }, p2]);
      }
    });

    // Compute collision-free badge placements & symbol geometries (100% parity with Canvas)
    const sheetBadgeMap = resolveSheetBadgePlacements({
      cables: sheet.cables,
      cableRouteMap,
      allRoutedSegments,
      obstacles,
      zones: routingZones,
    });
    const allSheetBadges = Array.from(sheetBadgeMap.values()).flat();
    const sheetSymbolGeomMap = resolveSheetSymbolGeometries(
      sheet.symbols || [],
      sheet.cables,
      sheetCablePolylines,
      {
        badges: allSheetBadges,
        routedSegments: allRoutedSegments,
        obstacles,
        zones: routingZones,
      }
    );

    // Compute exact bounds including devices, routed cable corridors, badges, cross-sheet chevrons, and symbols
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    const expandBounds = (x: number, y: number) => {
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    };

    const sheetLocationGroups = sheet.locationGroups || [];

    if (sheet.devices.length > 0 || sheetLocationGroups.length > 0) {
      sheet.devices.forEach((d) => {
        const layout = getDeviceLayout(d, {
          wiredPortIds: sheetWiredMap.get(d.id),
          euroblockMode,
        });
        const devX = Math.round(d.x / 20) * 20;
        const devY = Math.round(d.y / 20) * 20;
        expandBounds(devX - layout.maxLeftOutset, devY);
        expandBounds(devX + layout.deviceWidth + layout.maxRightOutset, devY + layout.totalHeight);
      });

      // Include AVIXA Location Boundary Zones (including top-left header tab clearance)
      sheetLocationGroups.forEach((z) => {
        expandBounds(z.x, Math.max(0, z.y - 24));
        expandBounds(z.x + z.width, z.y + z.height);
      });

      // Include all routed cable paths, jump-arc headroom, and badge extents
      sheet.cables.forEach((cable) => {
        const route = cableRouteMap.get(cable.id);
        if (route) {
          const pts = sheetCablePolylines.get(cable.id) || route.points;
          pts.forEach((pt) => {
            expandBounds(pt.x, pt.y - 6);
            expandBounds(pt.x, pt.y + 6);
          });
          const badges = sheetBadgeMap.get(cable.id) || [];
          badges.forEach((b) => {
            const extraRight =
              b.wirelessArrow === 'destination' ? 20 : b.wirelessArrow === 'source' ? 2 : 0;
            expandBounds(b.x, b.y - b.height / 2);
            expandBounds(b.x + b.width + extraRight, b.y + b.height / 2);
          });
        } else {
          const p1 = getSheetPortCoordinates(cable.fromDeviceId, cable.fromPortId, true);
          const p2 = getSheetPortCoordinates(cable.toDeviceId, cable.toPortId, false);
          if (p1 && !p2) {
            const geom = computeCrossSheetBadgeLayout(cable.cableIdTag, p1, true);
            expandBounds(geom.minX, geom.y - geom.height / 2);
            expandBounds(geom.maxX, geom.y + geom.height / 2);
          } else if (!p1 && p2) {
            const geom = computeCrossSheetBadgeLayout(cable.cableIdTag, p2, false);
            expandBounds(geom.minX, geom.y - geom.height / 2);
            expandBounds(geom.maxX, geom.y + geom.height / 2);
          }
        }
      });

      // Include cable-attached / free symbols
      (sheet.symbols || []).forEach((sym) => {
        const geom =
          sheetSymbolGeomMap.get(sym.id) ||
          resolveSymbolWorldPosition(sym, sheet.cables, sheetCablePolylines);
        expandBounds(geom.position.x - 50, geom.position.y - 24);
        expandBounds(geom.position.x + 50, geom.position.y + 24);
      });
    } else {
      minX = 0;
      minY = 0;
      maxX = 1200;
      maxY = 700;
    }

    const padding = 45;
    const boundsW = Math.max(maxX - minX + padding * 2, 600);
    const boundsH = Math.max(maxY - minY + padding * 2, 400);

    const requestedFitMode = options.fitMode ?? 'auto';
    const printableBottomY =
      sheetGeometry.heightPx - sheetGeometry.marginGridPx - sheetGeometry.legendReserveBottomPx;
    const contentFitsSheet1to1 =
      minX >= sheetGeometry.safeBounds.minX - 4 &&
      maxX <= sheetGeometry.safeBounds.maxX + 4 &&
      minY >= sheetGeometry.safeBounds.minY - 4 &&
      maxY <= printableBottomY + 4;

    const useFullSheet =
      requestedFitMode === 'full-sheet' ||
      (requestedFitMode === 'auto' && contentFitsSheet1to1);

    const fullSheetScale = Math.min(
      pageWidth / Math.max(1, sheetGeometry.widthPx),
      pageHeight / Math.max(1, sheetGeometry.heightPx)
    );
    const fitScale = Math.min(
      printAreaW / boundsW,
      printAreaH / boundsH,
      metrics.maxSchematicScale
    );

    const scale = useFullSheet ? fullSheetScale : fitScale;
    const k = Math.max(0.7, Math.min(4.2, scale / 0.16));
    const strokeK = Math.max(0.75, Math.min(2.4, k * 0.75));
    const wireWidthMm = Math.max(0.28, Math.min(0.95, 2 * scale));
    const originX = useFullSheet
      ? (pageWidth - sheetGeometry.widthPx * scale) / 2
      : printAreaX + (printAreaW - boundsW * scale) / 2;
    const originY = useFullSheet
      ? (pageHeight - sheetGeometry.heightPx * scale) / 2
      : printAreaY + (printAreaH - boundsH * scale) / 2;

    const toMmX = useFullSheet
      ? (canvasX: number) => originX + canvasX * scale
      : (canvasX: number) => originX + (canvasX - minX + padding) * scale;
    const toMmY = useFullSheet
      ? (canvasY: number) => originY + canvasY * scale
      : (canvasY: number) => originY + (canvasY - minY + padding) * scale;

    // 0. LAYER 0: AVIXA LOCATION BOUNDARY ZONES (drawn behind cables and devices)
    if (sheetLocationGroups.length > 0) {
      const sortedZones = [...sheetLocationGroups].sort(
        (a, b) => b.width * b.height - a.width * a.height
      );

      const getDashMm = (style: LocationGroup['borderStyle']): number[] => {
        const unit = Math.max(0.8, Math.min(2.6, 8 * scale));
        switch (style) {
          case 'solid':
            return [];
          case 'dotted':
            return [unit * 0.35, unit * 0.6];
          case 'dash-dot':
            return [unit * 1.4, unit * 0.55, unit * 0.35, unit * 0.55];
          case 'dashed':
          default:
            return [unit * 1.15, unit * 0.7];
        }
      };

      sortedZones.forEach((zone) => {
        const zx = toMmX(zone.x);
        const zy = toMmY(zone.y);
        const zw = zone.width * scale;
        const zh = zone.height * scale;
        const cornerR = Math.max(0.7, Math.min(2.0, 6 * scale));
        const rgb = parseHexColor(zone.color || LOCATION_ZONE_DEFAULT_COLOR);

        // Subtle architectural print fill tint (mixed 95% white so it prints clean on white paper)
        if (zone.showFill !== false) {
          const tintR = Math.round(255 - (255 - rgb[0]) * 0.06);
          const tintG = Math.round(255 - (255 - rgb[1]) * 0.06);
          const tintB = Math.round(255 - (255 - rgb[2]) * 0.06);
          doc.setFillColor(tintR, tintG, tintB);
          doc.roundedRect(zx, zy, zw, zh, cornerR, cornerR, 'F');
        }

        // Vector dashed/dotted/solid perimeter stroke
        const dashPattern = getDashMm(zone.borderStyle);
        doc.setLineDashPattern(dashPattern, 0);
        doc.setDrawColor(rgb[0], rgb[1], rgb[2]);
        doc.setLineWidth(Math.max(0.24, Math.min(0.65, 1.4 * scale)));
        doc.roundedRect(zx, zy, zw, zh, cornerR, cornerR, 'S');
        doc.setLineDashPattern([], 0);

        // Solid architectural corner ticks
        const tick = Math.max(1.2, Math.min(3.5, 12 * scale));
        doc.setLineWidth(Math.max(0.32, Math.min(0.75, 1.8 * scale)));
        // Top-left
        doc.line(zx, zy + tick, zx, zy);
        doc.line(zx, zy, zx + tick, zy);
        // Top-right
        doc.line(zx + zw - tick, zy, zx + zw, zy);
        doc.line(zx + zw, zy, zx + zw, zy + tick);
        // Bottom-left
        doc.line(zx, zy + zh - tick, zx, zy + zh);
        doc.line(zx, zy + zh, zx + tick, zy + zh);
        // Bottom-right
        doc.line(zx + zw - tick, zy + zh, zx + zw, zy + zh);
        doc.line(zx + zw, zy + zh - tick, zx + zw, zy + zh);

        // Top-left architectural header tab
        const tabFontPt = Math.max(4.8, Math.min(8.5, 6.2 * k));
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(tabFontPt);
        const tabLabel = zone.subtitle
          ? `${zone.name.toUpperCase()}  |  ${zone.subtitle}`
          : zone.name.toUpperCase();
        const padX = Math.max(1.4, 2.2 * strokeK);
        const tabH = Math.max(3.2, Math.min(6.2, 22 * scale));
        const textW = doc.getTextWidth(tabLabel);
        const tabW = Math.min(zw - Math.max(2, 16 * scale), textW + padX * 2);
        const tabX = zx + Math.max(1.8, 12 * scale);
        const tabY = zy - tabH / 2;

        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(rgb[0], rgb[1], rgb[2]);
        doc.setLineWidth(Math.max(0.24, Math.min(0.55, 1.2 * scale)));
        doc.roundedRect(tabX, tabY, Math.max(tabW, 8), tabH, 0.7, 0.7, 'FD');

        doc.setTextColor(30, 41, 59);
        doc.text(tabLabel, tabX + padX, tabY + tabH * 0.67, {
          maxWidth: Math.max(4, tabW - padX * 2),
        });
      });

      doc.setLineDashPattern([], 0);
    }

    // A. LAYER 1: DRAW ALL CABLE WIRES FIRST (under devices and under all cable ID labels)
    doc.setLineCap('round');
    doc.setLineJoin('round');

    sheet.cables.forEach((cable) => {
      const rgb = parseHexColor(cable.color);
      doc.setDrawColor(rgb[0], rgb[1], rgb[2]);
      doc.setLineWidth(wireWidthMm);

      const p1 = getSheetPortCoordinates(cable.fromDeviceId, cable.fromPortId, true);
      const p2 = getSheetPortCoordinates(cable.toDeviceId, cable.toPortId, false);

      // Cross-sheet cable stub wire (exact 12px stub matching Canvas.tsx)
      if ((p1 && !p2) || (!p1 && p2)) {
        const isOutgoing = Boolean(p1);
        const anchor = (p1 || p2)!;
        const geom = computeCrossSheetBadgeLayout(cable.cableIdTag, anchor, isOutgoing);
        doc.line(toMmX(geom.wireStartX), toMmY(geom.y), toMmX(geom.wireEndX), toMmY(geom.y));
        return;
      }

      if (!p1 || !p2) return;
      const route = cableRouteMap.get(cable.id);
      if (!route) return;

      const style = cable.lineStyle || 'orthogonal';

      if (style === 'wireless') {
        // Exact 20px wire stubs entering ports (matching Canvas.tsx)
        const p1StubX = route.fromDirection === 'right' ? p1.x + 20 : p1.x - 20;
        const p2StubX = route.toDirection === 'left' ? p2.x - 20 : p2.x + 20;
        doc.line(toMmX(p1.x), toMmY(p1.y), toMmX(p1StubX), toMmY(p1.y));
        doc.line(toMmX(p2StubX), toMmY(p2.y), toMmX(p2.x), toMmY(p2.y));
        return;
      }

      if (style === 'direct') {
        doc.line(toMmX(p1.x), toMmY(p1.y), toMmX(p2.x), toMmY(p2.y));
        return;
      }

      if (style === 'curved') {
        const pts = sheetCablePolylines.get(cable.id) || sampleCurvedPathPoints(p1, p2, route.laneOffset, 24);
        const ops: number[][] = [];
        for (let i = 1; i < pts.length; i++) {
          ops.push([
            toMmX(pts[i].x) - toMmX(pts[i - 1].x),
            toMmY(pts[i].y) - toMmY(pts[i - 1].y),
          ]);
        }
        if (ops.length > 0) {
          doc.lines(ops, toMmX(pts[0].x), toMmY(pts[0].y), [1, 1], 'S', false);
        }
        return;
      }

      // Default: Smart 2-Pass Orthogonal wire WITH semicircular crossover jump arcs
      drawOrthogonalWireWithHops(
        route.points,
        allVerticalSegments,
        cable.id,
        toMmX,
        toMmY,
        scale
      );
    });

    // Restore crisp miter corners for device chassis & port tabs
    doc.setLineCap('butt');
    doc.setLineJoin('miter');

    // B. LAYER 2: DRAW DEVICES (3-line Crestron-style headers, external connector tabs, expanded CS-X breakouts)
    const drawPdfPort = (
      entry: PortLayoutEntry,
      side: 'left' | 'right',
      dx: number,
      dy: number,
      dw: number,
      isPower: boolean = false
    ) => {
      const py = dy + entry.y * scale;
      const cleanLabel = getCleanPortLabel(entry.port);
      const connTag = getShortConnectorTag(entry.port);

      if (entry.isExpanded && entry.pins && entry.pins.length > 0) {
        const pins = entry.pins;
        const pinStep = 14 * scale;
        const boxH = pins.length * pinStep;
        const topY = py - boxH / 2;
        const pinBoxW = 16 * scale;
        const outerX = side === 'right' ? dx + dw : dx;
        const dir = side === 'right' ? 1 : -1;

        // Inner bracket around pin function labels
        const bracketW = Math.min(dw * 0.44, 115 * scale);
        const bracketX = side === 'right' ? outerX - bracketW : outerX;
        doc.setDrawColor(148, 163, 184);
        doc.setLineWidth(0.2 * strokeK);
        doc.setFillColor(248, 250, 252);
        doc.rect(bracketX, topY, bracketW, boxH, 'FD');

        // Port signal label inside bracket
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(3.2 * k);
        doc.setTextColor(15, 23, 42);
        if (side === 'right') {
          doc.text(cleanLabel.substring(0, 16), bracketX + 1.2 * k, py - 0.5 * k);
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(2.7 * k);
          doc.setTextColor(100, 116, 139);
          doc.text(connTag, bracketX + 1.2 * k, py + 2.2 * k);
        } else {
          doc.text(cleanLabel.substring(0, 16), bracketX + bracketW - 1.2 * k, py - 0.5 * k, { align: 'right' });
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(2.7 * k);
          doc.setTextColor(100, 116, 139);
          doc.text(connTag, bracketX + bracketW - 1.2 * k, py + 2.2 * k, { align: 'right' });
        }

        // Border pin-number box (1..N)
        const pinBoxX = side === 'right' ? outerX : outerX - pinBoxW;
        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(71, 85, 105);
        doc.setLineWidth(0.25 * strokeK);
        doc.rect(pinBoxX, topY, pinBoxW, boxH, 'FD');

        const jacketX = outerX + dir * 52 * scale;
        const endPinX = outerX + dir * entry.outsetX * scale;

        pins.forEach((pin, idx) => {
          const pinCenterY = topY + idx * pinStep + pinStep / 2;
          if (idx > 0) {
            doc.setDrawColor(203, 213, 225);
            doc.setLineWidth(0.15 * strokeK);
            doc.line(pinBoxX, topY + idx * pinStep, pinBoxX + pinBoxW, topY + idx * pinStep);
          }

          // Pin function label inside device wall
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(2.8 * k);
          doc.setTextColor(51, 65, 85);
          if (side === 'right') {
            doc.text(pin.label, outerX - 1.2 * k, pinCenterY + 0.8 * k, { align: 'right' });
          } else {
            doc.text(pin.label, outerX + 1.2 * k, pinCenterY + 0.8 * k);
          }

          // Pin number inside border cell
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(2.8 * k);
          doc.setTextColor(15, 23, 42);
          doc.text(String(pin.pinNumber), pinBoxX + pinBoxW / 2, pinCenterY + 0.8 * k, {
            align: 'center',
          });

          // Individual conductor wire out to jacket capsule (skip if NC)
          if (isNoConnectPin(pin)) {
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(2.3 * k);
            doc.setTextColor(148, 163, 184);
            const ncX = side === 'right' ? pinBoxX + pinBoxW + 2.2 * k : pinBoxX - 2.2 * k;
            doc.text('NC', ncX, pinCenterY + 0.7 * k, { align: 'center' });
          } else {
            const wireRgb = parseHexColor(getConductorStrokeColor(pin.wireColor));
            doc.setDrawColor(wireRgb[0], wireRgb[1], wireRgb[2]);
            doc.setLineWidth(0.25 * strokeK);
            const wireStartX = side === 'right' ? pinBoxX + pinBoxW : pinBoxX;
            doc.line(wireStartX, pinCenterY, jacketX, pinCenterY);

            if (pin.wireColor) {
              doc.setFont('helvetica', 'bold');
              doc.setFontSize(2.4 * k);
              doc.setTextColor(71, 85, 105);
              doc.text(pin.wireColor, (wireStartX + jacketX) / 2, pinCenterY - 0.5 * k, {
                align: 'center',
              });
            }
          }
        });

        // Cable jacket oval capsule & exit stub to exact ±60px pin
        const capW = Math.max(1.1 * k, 6 * scale);
        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(51, 65, 85);
        doc.setLineWidth(0.25 * strokeK);
        doc.roundedRect(jacketX - capW / 2, topY + 0.4 * k, capW, Math.max(2 * k, boxH - 0.8 * k), capW / 2, capW / 2, 'FD');
        doc.line(jacketX + dir * (capW / 2), py, endPinX, py);
        return;
      }

      // Compact port with Crestron-style external border connector tab
      const tabW = 36 * scale;
      const tabH = 14 * scale;
      const tabX = side === 'right' ? dx + dw : dx - tabW;
      const endPinX = side === 'right' ? dx + dw + entry.outsetX * scale : dx - entry.outsetX * scale;

      doc.setFillColor(isPower ? 254 : 248, isPower ? 243 : 250, isPower ? 199 : 252);
      doc.setDrawColor(71, 85, 105);
      doc.setLineWidth(0.22 * strokeK);
      doc.rect(tabX, py - tabH / 2, tabW, tabH, 'FD');

      // Short lead from tab outer edge to cable anchor
      doc.line(side === 'right' ? tabX + tabW : tabX, py, endPinX, py);

      // Connector tag inside external border tab
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(2.8 * k);
      doc.setTextColor(30, 41, 59);
      doc.text(connTag, tabX + tabW / 2, py + 0.8 * k, { align: 'center' });

      // Clean signal label inside device body
      doc.setFont('helvetica', isPower ? 'bold' : 'normal');
      doc.setFontSize(3.4 * k);
      if (isPower) {
        doc.setTextColor(180, 83, 9);
      } else {
        doc.setTextColor(51, 65, 85);
      }
      if (side === 'right') {
        doc.text(cleanLabel.substring(0, 22), dx + dw - 1.5 * k, py + 0.9 * k, { align: 'right' });
      } else {
        doc.text(cleanLabel.substring(0, 22), dx + 1.5 * k, py + 0.9 * k);
      }
    };

    sheet.devices.forEach((dev) => {
      const layout = getDeviceLayout(dev, {
        wiredPortIds: sheetWiredMap.get(dev.id),
        euroblockMode,
      });
      const devX = Math.round(dev.x / 20) * 20;
      const devY = Math.round(dev.y / 20) * 20;
      const dx = toMmX(devX);
      const dy = toMmY(devY);

      const dw = layout.deviceWidth * scale;
      const dh = layout.totalHeight * scale;

      // Device chassis
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(51, 65, 85);
      doc.setLineWidth(0.4 * strokeK);
      doc.rect(dx, dy, dw, dh, 'FD');

      // Device 3-line header (HEADER_HEIGHT = 60 * scale)
      const headerH = HEADER_HEIGHT * scale;
      doc.setFillColor(241, 245, 249);
      doc.rect(dx, dy, dw, headerH, 'F');
      doc.line(dx, dy + headerH, dx + dw, dy + headerH);

      const primaryTag = dev.deviceTag || dev.customName || dev.model;
      const functionalTitle = dev.deviceTag
        ? dev.customName || dev.productName || dev.model
        : dev.productName || dev.model;
      const modelMeta = [
        dev.manufacturer,
        dev.model,
        dev.modelNumber && dev.modelNumber !== dev.model ? dev.modelNumber : null,
      ]
        .filter(Boolean)
        .join(' · ');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(5.4 * k);
      doc.setTextColor(15, 23, 42);
      doc.text(primaryTag.substring(0, 24), dx + 1.5 * k, dy + headerH * 0.32);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(4.1 * k);
      doc.setTextColor(30, 41, 59);
      doc.text(functionalTitle.substring(0, 30), dx + 1.5 * k, dy + headerH * 0.62);

      doc.setFontSize(3.4 * k);
      doc.setTextColor(100, 116, 139);
      doc.text(modelMeta.substring(0, 34), dx + 1.5 * k, dy + headerH * 0.88);

      // Section group headers
      layout.groupHeaders.forEach((grp) => {
        const gy = dy + grp.y * scale;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(2.9 * k);
        doc.setTextColor(100, 116, 139);
        if (grp.side === 'right') {
          doc.text(grp.label, dx + dw - 1.5 * k, gy + 0.8 * k, { align: 'right' });
        } else {
          doc.text(grp.label, dx + 1.5 * k, gy + 0.8 * k);
        }
      });

      // Signal Input Ports
      layout.signalInputPositions.forEach((entry) => {
        drawPdfPort(entry, 'left', dx, dy, dw, false);
      });

      // Lower-Left Corner Power Port
      if (layout.powerPortPosition) {
        drawPdfPort(layout.powerPortPosition, 'left', dx, dy, dw, true);
      }

      // Output Ports
      layout.outputPositions.forEach((entry) => {
        drawPdfPort(entry, 'right', dx, dy, dw, false);
      });

      // Footer bar (FOOTER_HEIGHT = 20 * scale)
      const footerH = FOOTER_HEIGHT * scale;
      const footerY = dy + layout.footerTop * scale;
      doc.setFillColor(248, 250, 252);
      doc.rect(dx, footerY, dw, footerH, 'F');
      doc.line(dx, footerY, dx + dw, footerY);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(3.2 * k);
      if (dev.location) {
        doc.setTextColor(146, 64, 14);
        doc.text(`LOC: ${dev.location}`, dx + 1.5 * k, footerY + footerH * 0.68);
      }
      if (dev.ipAddress) {
        doc.setTextColor(5, 150, 105);
        doc.text(`IP: ${dev.ipAddress}`, dx + dw - 1.5 * k, footerY + footerH * 0.68, { align: 'right' });
      }
    });

    // C. LAYER 3: DRAW ALL CABLE ID LABELS & CROSS-SHEET BADGES (strictly ON TOP of all wires & devices)
    sheet.cables.forEach((cable) => {
      const rgb = parseHexColor(cable.color);
      const p1 = getSheetPortCoordinates(cable.fromDeviceId, cable.fromPortId, true);
      const p2 = getSheetPortCoordinates(cable.toDeviceId, cable.toPortId, false);

      // Outgoing / incoming cross-sheet off-page link badges
      if ((p1 && !p2) || (!p1 && p2)) {
        const isOutgoing = Boolean(p1);
        const anchor = (p1 || p2)!;
        const remoteSheet = sheets.find(
          (s) =>
            s.devices.some((d) => d.id === (isOutgoing ? cable.toDeviceId : cable.fromDeviceId)) ||
            s.id === (isOutgoing ? cable.toSheetId : cable.fromSheetId)
        );
        const sheetLabel = remoteSheet?.sheetNumber || (isOutgoing ? 'DEST' : 'SRC');
        drawCrossSheetLinkBadge(
          cable.cableIdTag,
          anchor,
          isOutgoing,
          sheetLabel,
          rgb,
          toMmX,
          toMmY,
          scale
        );
        return;
      }

      if (!p1 || !p2) return;
      const route = cableRouteMap.get(cable.id);
      if (!route) return;

      const badges = sheetBadgeMap.get(cable.id) || [];
      badges.forEach((placement) => {
        drawCanvasCableBadge(placement, rgb, toMmX, toMmY, scale);
      });
    });

    // D. LAYER 4: DRAW CABLE-ATTACHED SYMBOLS (Text Boxes, AVIXA Symbols & Page References)
    const drawPdfSymbol = (sym: CanvasSymbol) => {
      const geom =
        sheetSymbolGeomMap.get(sym.id) ||
        resolveSymbolWorldPosition(sym, sheet.cables, sheetCablePolylines);
      const rgb = parseHexColor(geom.resolvedColor);
      const ax = toMmX(geom.anchor.x);
      const ay = toMmY(geom.anchor.y);
      const px = toMmX(geom.position.x);
      const py = toMmY(geom.position.y);
      const hasOffset = Math.hypot(geom.position.x - geom.anchor.x, geom.position.y - geom.anchor.y) > 8;

      // Leader line & anchor collar
      if (geom.isAttached && hasOffset && supportsLeaderLine(sym.variant)) {
        doc.setDrawColor(rgb[0], rgb[1], rgb[2]);
        doc.setLineWidth(0.24 * strokeK);
        doc.line(ax, ay, px, py);
      }

      if (geom.isAttached && sym.variant === 'avixa-conduit-callout') {
        const rx = (geom.orientation === 'vertical' ? 12 : 5.5) * scale;
        const ry = (geom.orientation === 'vertical' ? 5.5 : 12) * scale;
        doc.setDrawColor(rgb[0], rgb[1], rgb[2]);
        doc.setLineWidth(0.3 * strokeK);
        doc.ellipse(ax, ay, Math.max(0.8 * k, rx), Math.max(0.8 * k, ry), 'S');
      } else if (geom.isAttached && hasOffset && supportsLeaderLine(sym.variant)) {
        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(rgb[0], rgb[1], rgb[2]);
        doc.setLineWidth(0.25 * strokeK);
        doc.circle(ax, ay, 0.7 * k, 'FD');
      }

      const targetSheet = sym.targetSheetId
        ? sheets.find((s) => s.id === sym.targetSheetId)
        : undefined;
      const primaryText =
        sym.category === 'page-ref' && targetSheet
          ? targetSheet.sheetNumber
          : sym.text || 'SYM';
      const subtext = sym.subtext?.trim() || '';

      // 1. Text Boxes
      if (
        sym.variant === 'textbox-callout' ||
        sym.variant === 'textbox-inline' ||
        sym.variant === 'textbox-note'
      ) {
        const boxW = Math.max(14 * k, (sym.width || Math.max(primaryText.length * 6.2 + 20, 108)) * scale);
        const boxH = Math.max((subtext ? 7.2 : 4.8) * k, (subtext ? 36 : 24) * scale);
        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(rgb[0], rgb[1], rgb[2]);
        doc.setLineWidth(sym.borderStyle === 'none' ? 0 : 0.3 * strokeK);
        if (sym.borderStyle !== 'none') {
          doc.roundedRect(px - boxW / 2, py - boxH / 2, boxW, boxH, 0.8 * k, 0.8 * k, 'FD');
        } else {
          doc.roundedRect(px - boxW / 2, py - boxH / 2, boxW, boxH, 0.8 * k, 0.8 * k, 'F');
        }

        if (subtext) {
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(2.6 * k);
          doc.setTextColor(rgb[0], rgb[1], rgb[2]);
          doc.text(subtext.toUpperCase().substring(0, 24), px, py - boxH * 0.16, { align: 'center' });
        }

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(3.5 * k);
        doc.setTextColor(15, 23, 42);
        doc.text(primaryText.substring(0, 28), px, subtext ? py + boxH * 0.24 : py + 1.0 * k, {
          align: 'center',
        });
        return;
      }

      // 2. Page Reference Symbols
      if (sym.category === 'page-ref') {
        if (sym.variant === 'page-ref-detail') {
          const r = Math.max(3.6 * k, 20 * scale);
          doc.setFillColor(255, 255, 255);
          doc.setDrawColor(rgb[0], rgb[1], rgb[2]);
          doc.setLineWidth(0.35 * strokeK);
          doc.circle(px, py, r, 'FD');
          doc.line(px - r, py, px + r, py);
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(3.2 * k);
          doc.setTextColor(rgb[0], rgb[1], rgb[2]);
          doc.text(primaryText.substring(0, 10), px, py - 0.7 * k, { align: 'center' });
          doc.setFontSize(2.5 * k);
          doc.setTextColor(71, 85, 105);
          doc.text((sym.sheetZone || subtext || 'DTL').substring(0, 10), px, py + 2.3 * k, {
            align: 'center',
          });
          return;
        }

        const w = Math.max(13 * k, 80 * scale);
        const h = Math.max(4.6 * k, 24 * scale);
        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(rgb[0], rgb[1], rgb[2]);
        doc.setLineWidth(0.35 * strokeK);
        doc.roundedRect(px - w / 2, py - h / 2, w, h, 0.8 * k, 0.8 * k, 'FD');
        const label = sym.sheetZone ? `${primaryText} [${sym.sheetZone}]` : primaryText;
        const prefix = sym.variant === 'page-ref-in' ? '<< ' : sym.variant === 'page-ref-bi' ? '<> ' : '';
        const suffix = sym.variant === 'page-ref-out' ? ' >>' : '';
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(3.4 * k);
        doc.setTextColor(15, 23, 42);
        doc.text(`${prefix}${label}${suffix}`.substring(0, 22), px, py + 1.0 * k, { align: 'center' });
        if (subtext) {
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(2.5 * k);
          doc.setTextColor(100, 116, 139);
          doc.text(subtext.substring(0, 20), px, py + h / 2 + 2.4 * k, { align: 'center' });
        }
        return;
      }

      // 3. AVIXA Standard Symbols
      if (sym.variant === 'avixa-shield-ground') {
        doc.setDrawColor(rgb[0], rgb[1], rgb[2]);
        doc.setLineWidth(0.32 * strokeK);
        doc.ellipse(px, py, 1.3 * k, 2.2 * k, 'S');
        doc.line(px, py + 2.2 * k, px, py + 5.2 * k);
        doc.line(px - 2.4 * k, py + 5.2 * k, px + 2.4 * k, py + 5.2 * k);
        doc.line(px - 1.5 * k, py + 6.1 * k, px + 1.5 * k, py + 6.1 * k);
        doc.line(px - 0.7 * k, py + 7.0 * k, px + 0.7 * k, py + 7.0 * k);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(2.8 * k);
        doc.setTextColor(30, 41, 59);
        doc.text(primaryText.substring(0, 16), px, py - 3.0 * k, { align: 'center' });
        return;
      }

      if (sym.variant === 'avixa-bundle-slash') {
        doc.setDrawColor(rgb[0], rgb[1], rgb[2]);
        doc.setLineWidth(0.45 * strokeK);
        doc.line(px - 1.6 * k, py + 2.4 * k, px + 1.6 * k, py - 2.4 * k);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(3.2 * k);
        doc.setTextColor(15, 23, 42);
        doc.text(primaryText.substring(0, 12), px, py - 3.2 * k, { align: 'center' });
        return;
      }

      // Default pill/badge representation for Signal Flag, Conduit Callout, Wall Plate, Patch Bay, Inline Pad, Bulkhead
      const badgeW = Math.max(12 * k, (Math.max(primaryText.length, subtext.length) * 1.4 + 4) * k);
      const badgeH = (subtext ? 6.2 : 4.2) * k;
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(rgb[0], rgb[1], rgb[2]);
      doc.setLineWidth(0.32 * strokeK);
      doc.roundedRect(px - badgeW / 2, py - badgeH / 2, badgeW, badgeH, 0.7 * k, 0.7 * k, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(3.3 * k);
      doc.setTextColor(15, 23, 42);
      doc.text(primaryText.substring(0, 22), px, subtext ? py - 0.4 * k : py + 1.0 * k, { align: 'center' });
      if (subtext) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(2.5 * k);
        doc.setTextColor(rgb[0], rgb[1], rgb[2]);
        doc.text(subtext.substring(0, 22), px, py + 2.2 * k, { align: 'center' });
      }
    };

    (sheet.symbols || []).forEach(drawPdfSymbol);

    drawTitleBlock(sheet.sheetNumber, sheet.name);
    drawLegend();
    currentPageNum++;
  });

  // Helper to clip table text cleanly to column width
  const fitChars = (text: string, colW: number, fontSizePt: number): string => {
    const avgCharMm = fontSizePt * 0.195;
    const maxChars = Math.max(6, Math.floor((colW - 3) / avgCharMm));
    return text.length > maxChars ? `${text.substring(0, maxChars - 1)}…` : text;
  };

  // 2. RENDER CABLE SCHEDULE PAGES (paginated, deduplicated, scaled proportionally to sheet width)
  if (options.includeCableSchedule) {
    const tX = metrics.tableX;
    const tY = tableStartY;
    const totalTableW = metrics.tableWidth;
    const colRatios = [0.10, 0.11, 0.20, 0.20, 0.21, 0.08, 0.10];
    const colWidths = colRatios.map((r) => r * totalTableW);
    const headers = [
      'CABLE ID',
      'SIGNAL',
      'ORIGIN (DEVICE : PORT)',
      'DESTINATION (DEVICE : PORT)',
      'SPECIFICATION / CABLE TYPE',
      `LENGTH (${getUnitLabel(getMeasurementSystem())})`,
      'STATUS',
    ];
    const cellPad = Math.max(1.8, tableRowH * 0.32);

    for (let pageIdx = 0; pageIdx < cableSchedulePageCount; pageIdx++) {
      startNewPage();
      const pageLabel = `SCH-${String(pageIdx + 1).padStart(2, '0')}`;
      const pageTitle =
        cableSchedulePageCount > 1
          ? `CABLE RUN SCHEDULE (${pageIdx + 1}/${cableSchedulePageCount})`
          : 'CABLE RUN SCHEDULE & WIRE LIST';
      drawTitleBlock(pageLabel, pageTitle);

      // Table Header
      doc.setFillColor(30, 41, 59);
      doc.rect(tX, tY, totalTableW, tableHeaderH, 'F');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(metrics.tableHeaderFontSize);
      doc.setTextColor(255, 255, 255);

      let curX = tX + cellPad;
      headers.forEach((h, i) => {
        doc.text(fitChars(h, colWidths[i], metrics.tableHeaderFontSize), curX, tY + tableHeaderH * 0.68);
        curX += colWidths[i];
      });

      const slice = uniqueCables.slice(
        pageIdx * rowsPerTablePage,
        (pageIdx + 1) * rowsPerTablePage
      );

      let rowY = tY + tableHeaderH;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(metrics.tableFontSize);

      slice.forEach((item, rowIdx) => {
        const c = item.cable;
        const fromDev = allProjectDevices.find((d) => d.id === c.fromDeviceId);
        const toDev = allProjectDevices.find((d) => d.id === c.toDeviceId);

        const fromPort = fromDev
          ? [...fromDev.inputs, ...fromDev.outputs].find((p) => p.id === c.fromPortId)
          : null;
        const toPort = toDev
          ? [...toDev.inputs, ...toDev.outputs].find((p) => p.id === c.toPortId)
          : null;

        if (rowIdx % 2 === 0) {
          doc.setFillColor(248, 250, 252);
          doc.rect(tX, rowY, totalTableW, tableRowH, 'F');
        }

        doc.setDrawColor(226, 232, 240);
        doc.setLineWidth(0.15);
        doc.line(tX, rowY + tableRowH, tX + totalTableW, rowY + tableRowH);

        curX = tX + cellPad;
        const textY = rowY + tableRowH * 0.68;
        doc.setTextColor(15, 23, 42);

        // CABLE ID
        doc.setFont('helvetica', 'bold');
        doc.text(fitChars(c.cableIdTag, colWidths[0], metrics.tableFontSize), curX, textY);
        curX += colWidths[0];

        // SIGNAL
        doc.setFont('helvetica', 'normal');
        doc.text(fitChars(c.signalCategory.toUpperCase(), colWidths[1], metrics.tableFontSize), curX, textY);
        curX += colWidths[1];

        // ORIGIN
        const origText = `${fromDev ? fromDev.model : 'Unknown'} [${fromPort ? fromPort.name : ''}]`;
        doc.text(fitChars(origText, colWidths[2], metrics.tableFontSize), curX, textY);
        curX += colWidths[2];

        // DESTINATION
        const destText = `${toDev ? toDev.model : 'Unknown'} [${toPort ? toPort.name : ''}]`;
        doc.text(fitChars(destText, colWidths[3], metrics.tableFontSize), curX, textY);
        curX += colWidths[3];

        // SPECIFICATION / MODEL
        const specOrModel = c.cableModelName
          ? `${c.cableModelName} [${c.cableManufacturer || 'Pro AV'}]`
          : c.cableType || 'Category Shielded Cable';
        doc.text(fitChars(specOrModel, colWidths[4], metrics.tableFontSize), curX, textY);
        curX += colWidths[4];

        // LENGTH (uses the saved app-wide unit preference)
        const lenM = c.lengthMeters || 5.0;
        const unitSystem = getMeasurementSystem();
        const lengthLabel = `${formatLength(lenM, unitSystem)} (${formatOtherSystem(lenM, unitSystem, 0)})`;
        doc.text(fitChars(lengthLabel, colWidths[5], metrics.tableFontSize), curX, textY);
        curX += colWidths[5];

        // REAL VALIDATION STATUS
        const status = cableStatusMap.get(c.id) || 'VERIFIED OK';
        if (status === 'ERROR') {
          doc.setTextColor(190, 18, 60);
        } else if (status === 'WARNING') {
          doc.setTextColor(180, 83, 9);
        } else {
          doc.setTextColor(22, 101, 52);
        }
        doc.setFont('helvetica', 'bold');
        doc.text(fitChars(status, colWidths[6], metrics.tableFontSize), curX, textY);

        rowY += tableRowH;
      });

      currentPageNum++;
    }
  }

  // 3. RENDER BILL OF MATERIALS PAGES (paginated, scaled proportionally to sheet width)
  if (options.includeBom) {
    const tX = metrics.tableX;
    const tY = tableStartY;
    const totalTableW = metrics.tableWidth;
    const colRatios = [0.06, 0.24, 0.18, 0.13, 0.08, 0.06, 0.25];
    const colWidths = colRatios.map((r) => r * totalTableW);
    const headers = [
      'ITEM #',
      'MODEL / PART NUMBER',
      'MANUFACTURER',
      'CATEGORY',
      'RACK U',
      'QTY',
      'EST. POWER / NOTES',
    ];
    const cellPad = Math.max(1.8, tableRowH * 0.32);

    for (let pageIdx = 0; pageIdx < bomPageCount; pageIdx++) {
      startNewPage();
      const pageLabel = `BOM-${String(pageIdx + 1).padStart(2, '0')}`;
      const pageTitle =
        bomPageCount > 1
          ? `EQUIPMENT BILL OF MATERIALS (${pageIdx + 1}/${bomPageCount})`
          : 'EQUIPMENT BILL OF MATERIALS (BOM)';
      drawTitleBlock(pageLabel, pageTitle);

      doc.setFillColor(30, 41, 59);
      doc.rect(tX, tY, totalTableW, tableHeaderH, 'F');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(metrics.tableHeaderFontSize);
      doc.setTextColor(255, 255, 255);

      let curX = tX + cellPad;
      headers.forEach((h, i) => {
        doc.text(fitChars(h, colWidths[i], metrics.tableHeaderFontSize), curX, tY + tableHeaderH * 0.68);
        curX += colWidths[i];
      });

      const slice = bomEntries.slice(
        pageIdx * rowsPerTablePage,
        (pageIdx + 1) * rowsPerTablePage
      );

      let rowY = tY + tableHeaderH;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(metrics.tableFontSize);

      slice.forEach((entry, rowIdx) => {
        const d = entry.device;
        const itemNum = pageIdx * rowsPerTablePage + rowIdx + 1;

        if (rowIdx % 2 === 0) {
          doc.setFillColor(248, 250, 252);
          doc.rect(tX, rowY, totalTableW, tableRowH, 'F');
        }

        doc.setDrawColor(226, 232, 240);
        doc.setLineWidth(0.15);
        doc.line(tX, rowY + tableRowH, tX + totalTableW, rowY + tableRowH);

        curX = tX + cellPad;
        const textY = rowY + tableRowH * 0.68;
        doc.setTextColor(15, 23, 42);

        // ITEM #
        doc.text(String(itemNum).padStart(2, '0'), curX, textY);
        curX += colWidths[0];

        // MODEL
        doc.setFont('helvetica', 'bold');
        doc.text(fitChars(d.model, colWidths[1], metrics.tableFontSize), curX, textY);
        curX += colWidths[1];

        // MANUFACTURER
        doc.setFont('helvetica', 'normal');
        doc.text(fitChars(d.manufacturer, colWidths[2], metrics.tableFontSize), curX, textY);
        curX += colWidths[2];

        // CATEGORY
        doc.text(fitChars(d.category.toUpperCase(), colWidths[3], metrics.tableFontSize), curX, textY);
        curX += colWidths[3];

        // RACK U
        doc.text(d.rackUnits ? `${d.rackUnits} RU` : 'Surface', curX, textY);
        curX += colWidths[4];

        // QTY
        doc.setFont('helvetica', 'bold');
        doc.text(String(entry.qty), curX, textY);
        curX += colWidths[5];

        // EST. POWER / NOTES
        doc.setFont('helvetica', 'normal');
        const unitW = resolveDevicePowerWatts(d);
        const totalW = unitW * entry.qty;
        const powerPrefix = unitW > 0 ? `${totalW}W (${unitW}W ea)` : 'Passive (0W)';
        const noteText = d.notes ? `${powerPrefix} · ${d.notes}` : powerPrefix;
        doc.text(fitChars(noteText, colWidths[6], metrics.tableFontSize), curX, textY);

        rowY += tableRowH;
      });

      currentPageNum++;
    }
  }

  // 3B. OPTIONAL CONNECTOR TERMINATION DETAILS SHEETS (TD-01, C-01/C-02 style)
  if (options.includeTerminationDetails && terminationUsages.length > 0) {
    appendTerminationDetailPages(doc, terminationUsages, {
      metrics,
      isLandscape: resolvedPage.orientation === 'landscape',
      startNewPage,
      drawTitleBlock,
      onPageDone: () => {
        currentPageNum++;
      },
      preRenderedImages: preRenderedTerminationImages,
    });
  }

  // 4. OPTIONAL AS-BUILT COMMISSIONING SIGN-OFF REPORT APPENDIX
  if (options.includeAsBuiltReport) {
    appendAsBuiltReportPages(doc, sheets, metadata, {
      startWithAddPage: true,
      pageFormat: [279.4, 215.9],
      pageOrientation: 'landscape',
    });
  }

  return doc;
}

export async function exportProjectToPdf(
  sheets: CanvasSheet[],
  metadata: ProjectMetadata,
  options: PdfExportOptions
) {
  let preRenderedTerminationImages: Record<string, string> | undefined;
  if (options.includeTerminationDetails) {
    const selectedSheets = sheets.filter((s) => options.sheetIds.includes(s.id));
    const sheetsToRender = selectedSheets.length > 0 ? selectedSheets : sheets;
    const terminationUsages = collectProjectTerminationUsage(
      sheets,
      sheetsToRender.map((s) => s.id)
    );
    if (terminationUsages.length > 0) {
      preRenderedTerminationImages = await prerenderTerminationDetailImages(terminationUsages);
    }
  }

  const doc = createProjectPdfDocument(
    sheets,
    metadata,
    options,
    preRenderedTerminationImages
  );
  const resolvedPage = resolvePdfPageDimensions({
    pageSize: options.pageSize as PdfPageSizeId,
    orientation: options.orientation,
    customWidth: options.customWidth,
    customHeight: options.customHeight,
    customUnit: options.customUnit,
  });
  const sizeSlug = resolvedPage.pageSize.toUpperCase();
  const filename = `${metadata.name.replace(/[^a-zA-Z0-9_-]/g, '_')}_${sizeSlug}_SchemAV.pdf`;
  doc.save(filename);
}
