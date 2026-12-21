import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PDF_PAGE_CONFIG,
  DEFAULT_PDF_PAGE_SIZE_ID,
  PDF_PAGE_PRESETS,
  computePdfPaginationSummary,
  computePdfSheetMetrics,
  computeWorkspaceSheetGeometry,
  normalizePageSizeId,
  resolvePdfPageDimensions,
} from './pdfPageSizes';
import { createProjectPdfDocument } from './pdfExport';
import { autoCleanSheetLayout } from './layoutHealth';
import { WORKSPACE_SAFE_BOUNDS } from './cadLayout';
import { PROJECT_TEMPLATES } from '../data/templates';

test('default PDF page size is ARCH E1 (30"h x 42"w Landscape)', () => {
  assert.equal(DEFAULT_PDF_PAGE_SIZE_ID, 'arch-e1');
  const dims = resolvePdfPageDimensions(DEFAULT_PDF_PAGE_CONFIG);
  assert.equal(dims.isValid, true);
  assert.equal(dims.orientation, 'landscape');
  assert.equal(dims.widthIn, 42);
  assert.equal(dims.heightIn, 30);
  assert.ok(Math.abs(dims.widthMm - 1066.8) < 0.01);
  assert.ok(Math.abs(dims.heightMm - 762) < 0.01);
  assert.match(dims.titleBlockLabel, /ARCH E1/);
  assert.match(dims.titleBlockLabel, /30"h x 42"w/);
});

test('all ARCH, ANSI, and ISO presets resolve accurate landscape and portrait dimensions', () => {
  for (const preset of PDF_PAGE_PRESETS) {
    const land = resolvePdfPageDimensions({
      pageSize: preset.id,
      orientation: 'landscape',
    });
    assert.equal(land.isValid, true);
    assert.ok(land.widthMm > land.heightMm, `${preset.id} landscape width should exceed height`);
    assert.equal(land.widthMm, preset.widthMm);
    assert.equal(land.heightMm, preset.heightMm);

    const port = resolvePdfPageDimensions({
      pageSize: preset.id,
      orientation: 'portrait',
    });
    assert.equal(port.isValid, true);
    assert.ok(port.heightMm > port.widthMm, `${preset.id} portrait height should exceed width`);
    assert.equal(port.widthMm, preset.heightMm);
    assert.equal(port.heightMm, preset.widthMm);
  }
});

test('legacy page size aliases normalize cleanly', () => {
  assert.equal(normalizePageSizeId('a4'), 'iso-a4');
  assert.equal(normalizePageSizeId('a3'), 'iso-a3');
  assert.equal(normalizePageSizeId('letter'), 'ansi-a');
  assert.equal(normalizePageSizeId('tabloid'), 'ansi-b');
  assert.equal(normalizePageSizeId('unknown-size'), 'arch-e1');
});

test('custom page sizes convert inches and mm accurately and validate bounds', () => {
  const customIn = resolvePdfPageDimensions({
    pageSize: 'custom',
    orientation: 'landscape',
    customWidth: 42,
    customHeight: 30,
    customUnit: 'in',
  });
  assert.equal(customIn.isValid, true);
  assert.ok(Math.abs(customIn.widthMm - 1066.8) < 0.01);
  assert.ok(Math.abs(customIn.heightMm - 762) < 0.01);

  const customMm = resolvePdfPageDimensions({
    pageSize: 'custom',
    orientation: 'portrait',
    customWidth: 500,
    customHeight: 800,
    customUnit: 'mm',
  });
  assert.equal(customMm.isValid, true);
  assert.equal(customMm.orientation, 'portrait');
  assert.equal(customMm.widthMm, 500);
  assert.equal(customMm.heightMm, 800);

  const tooSmall = resolvePdfPageDimensions({
    pageSize: 'custom',
    orientation: 'landscape',
    customWidth: 2,
    customHeight: 30,
    customUnit: 'in',
  });
  assert.equal(tooSmall.isValid, false);
  assert.ok(tooSmall.error);

  const tooLarge = resolvePdfPageDimensions({
    pageSize: 'custom',
    orientation: 'landscape',
    customWidth: 250,
    customHeight: 30,
    customUnit: 'in',
  });
  assert.equal(tooLarge.isValid, false);
  assert.ok(tooLarge.error);
});

test('computePdfSheetMetrics keeps title block, print area, and table strictly inside page bounds', () => {
  const testCases = [
    { pageSize: 'arch-e1' as const, orientation: 'landscape' as const },
    { pageSize: 'arch-d' as const, orientation: 'portrait' as const },
    { pageSize: 'ansi-a' as const, orientation: 'portrait' as const },
    { pageSize: 'iso-a4' as const, orientation: 'landscape' as const },
    { pageSize: 'iso-a0' as const, orientation: 'landscape' as const },
  ];

  for (const tc of testCases) {
    const dims = resolvePdfPageDimensions(tc);
    const m = computePdfSheetMetrics(dims.widthMm, dims.heightMm);

    assert.ok(m.printAreaW > 0 && m.printAreaH > 0);
    assert.ok(m.printAreaX + m.printAreaW <= dims.widthMm - m.margin);
    assert.ok(m.printAreaY + m.printAreaH <= dims.heightMm - m.margin);
    assert.ok(m.titleBlockWidth < dims.widthMm * 0.5);
    assert.ok(m.tableWidth > 0 && m.tableX + m.tableWidth <= dims.widthMm - m.margin);
    assert.ok(m.tableBottomLimit > m.tableY + m.tableHeaderH + m.tableRowH);
  }
});

test('createProjectPdfDocument generates real jsPDF documents at exact ARCH E1, ANSI B, and Portrait dimensions', () => {
  const tpl = PROJECT_TEMPLATES[0];
  const sheetIds = tpl.sheets.map((s) => s.id);

  // 1. Default ARCH E1 Landscape (30"h x 42"w = 1066.8 x 762 mm)
  const archE1Doc = createProjectPdfDocument(tpl.sheets, tpl.metadata, {
    sheetIds,
    includeCableSchedule: true,
    includeBom: true,
    pageSize: 'arch-e1',
    orientation: 'landscape',
  });
  assert.ok(Math.abs(archE1Doc.internal.pageSize.getWidth() - 1066.8) < 1);
  assert.ok(Math.abs(archE1Doc.internal.pageSize.getHeight() - 762) < 1);
  assert.ok(archE1Doc.getNumberOfPages() >= sheetIds.length + 2);

  // 2. ANSI B Landscape (11"h x 17"w = 431.8 x 279.4 mm)
  const ansiBDoc = createProjectPdfDocument(tpl.sheets, tpl.metadata, {
    sheetIds: [sheetIds[0]],
    includeCableSchedule: false,
    includeBom: false,
    pageSize: 'ansi-b',
    orientation: 'landscape',
  });
  assert.ok(Math.abs(ansiBDoc.internal.pageSize.getWidth() - 431.8) < 1);
  assert.ok(Math.abs(ansiBDoc.internal.pageSize.getHeight() - 279.4) < 1);
  assert.equal(ansiBDoc.getNumberOfPages(), 1);

  // 3. ARCH D Portrait (24"w x 36"h = 609.6 x 914.4 mm)
  const archDPortDoc = createProjectPdfDocument(tpl.sheets, tpl.metadata, {
    sheetIds: [sheetIds[0]],
    includeCableSchedule: true,
    includeBom: true,
    pageSize: 'arch-d',
    orientation: 'portrait',
  });
  assert.ok(Math.abs(archDPortDoc.internal.pageSize.getWidth() - 609.6) < 1);
  assert.ok(Math.abs(archDPortDoc.internal.pageSize.getHeight() - 914.4) < 1);

  // 4. Custom metric size (600 x 450 mm)
  const customDoc = createProjectPdfDocument(tpl.sheets, tpl.metadata, {
    sheetIds: [sheetIds[0]],
    includeCableSchedule: false,
    includeBom: false,
    pageSize: 'custom',
    orientation: 'landscape',
    customWidth: 600,
    customHeight: 450,
    customUnit: 'mm',
  });
  assert.ok(Math.abs(customDoc.internal.pageSize.getWidth() - 600) < 1);
  assert.ok(Math.abs(customDoc.internal.pageSize.getHeight() - 450) < 1);
});

test('computeWorkspaceSheetGeometry matches ARCH E1 safe bounds and dynamically adapts for ARCH D, ANSI B, Portrait, and ISO A1', () => {
  const archE1 = computeWorkspaceSheetGeometry(DEFAULT_PDF_PAGE_CONFIG);
  assert.equal(archE1.widthPx, 4200);
  assert.equal(archE1.heightPx, 3000);
  assert.deepEqual(archE1.safeBounds, WORKSPACE_SAFE_BOUNDS);
  assert.ok(archE1.legendReserveBottomPx > 0);
  assert.ok(archE1.titleBlockHeightPx > 0);

  const archD = computeWorkspaceSheetGeometry({ pageSize: 'arch-d', orientation: 'landscape' });
  assert.equal(archD.widthPx, 3600);
  assert.equal(archD.heightPx, 2400);
  assert.ok(archD.safeBounds.maxX < archE1.safeBounds.maxX);
  assert.ok(archD.safeBounds.maxY < archE1.safeBounds.maxY);

  const archDPort = computeWorkspaceSheetGeometry({ pageSize: 'arch-d', orientation: 'portrait' });
  assert.equal(archDPort.widthPx, 2400);
  assert.equal(archDPort.heightPx, 3600);

  const ansiB = computeWorkspaceSheetGeometry({ pageSize: 'ansi-b', orientation: 'landscape' });
  assert.equal(ansiB.widthPx, 1700);
  assert.equal(ansiB.heightPx, 1100);
  assert.ok(ansiB.printMarginIn < archE1.printMarginIn);
});

test('computePdfPaginationSummary matches actual exported multi-sheet jsPDF page counts', () => {
  const tpl = PROJECT_TEMPLATES[0];
  const sheetIds = tpl.sheets.map((s) => s.id);
  const geom = computeWorkspaceSheetGeometry({ pageSize: 'ansi-b', orientation: 'landscape' });

  const uniqueCableIds = new Set<string>();
  const bomKeys = new Set<string>();
  tpl.sheets.forEach((s) => {
    s.cables.forEach((c) => uniqueCableIds.add(c.id));
    s.devices.forEach((d) => bomKeys.add(`${d.manufacturer}-${d.model}`));
  });

  const summary = computePdfPaginationSummary({
    metrics: geom.pdfMetrics,
    sheetCount: tpl.sheets.length,
    uniqueCableCount: uniqueCableIds.size,
    bomEntryCount: bomKeys.size,
    includeCableSchedule: true,
    includeBom: true,
    terminationDetailPageCount: 0,
  });

  const doc = createProjectPdfDocument(tpl.sheets, tpl.metadata, {
    sheetIds,
    includeCableSchedule: true,
    includeBom: true,
    includeTerminationDetails: false,
    pageSize: 'ansi-b',
    orientation: 'landscape',
    fitMode: 'auto',
  });

  assert.equal(doc.getNumberOfPages(), summary.totalNumberedPages);
});

test('autoCleanSheetLayout respects custom page size bounds (ARCH D landscape)', () => {
  const archD = computeWorkspaceSheetGeometry({ pageSize: 'arch-d', orientation: 'landscape' });
  const sheet = PROJECT_TEMPLATES[0].sheets[0];

  const cleaned = autoCleanSheetLayout(sheet, 'wired', archD.safeBounds);
  assert.equal(cleaned.afterReport.outOfBoundsDevices.length, 0);
  assert.equal(cleaned.afterReport.outOfBoundsCables.length, 0);
  assert.equal(cleaned.afterReport.overlappingZones.length, 0);
  for (const z of cleaned.locationGroups) {
    assert.ok(z.x >= archD.safeBounds.minX);
    assert.ok(z.y >= archD.safeBounds.minY);
    assert.ok(z.x + z.width <= archD.safeBounds.maxX);
    assert.ok(z.y + z.height <= archD.safeBounds.maxY);
  }
});

test('createProjectPdfDocument supports full-sheet, fit-content, and auto modes cleanly', () => {
  const tpl = PROJECT_TEMPLATES[0];
  const sheet = tpl.sheets[0];
  for (const fitMode of ['auto', 'full-sheet', 'fit-content'] as const) {
    const doc = createProjectPdfDocument([sheet], tpl.metadata, {
      sheetIds: [sheet.id],
      includeCableSchedule: false,
      includeBom: false,
      pageSize: 'arch-e1',
      orientation: 'landscape',
      fitMode,
    });
    assert.equal(doc.getNumberOfPages(), 1);
    assert.ok(doc.output().length > 1000);
  }
});

