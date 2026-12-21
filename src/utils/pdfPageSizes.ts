export type PdfPageSeries = 'arch' | 'ansi' | 'iso' | 'custom';
export type PdfPageOrientation = 'landscape' | 'portrait';
export type PdfCustomUnit = 'in' | 'mm';

export type PdfPresetPageSizeId =
  | 'arch-c'
  | 'arch-d'
  | 'arch-e1'
  | 'arch-e'
  | 'ansi-a'
  | 'ansi-b'
  | 'ansi-c'
  | 'ansi-d'
  | 'ansi-e'
  | 'iso-a4'
  | 'iso-a3'
  | 'iso-a2'
  | 'iso-a1'
  | 'iso-a0';

export type PdfPageSizeId = PdfPresetPageSizeId | 'custom';

export interface PdfPagePreset {
  id: PdfPresetPageSizeId;
  series: Exclude<PdfPageSeries, 'custom'>;
  name: string;
  shortName: string;
  /** Landscape width (longer edge) in inches */
  widthIn: number;
  /** Landscape height (shorter edge) in inches */
  heightIn: number;
  /** Landscape width (longer edge) in millimeters */
  widthMm: number;
  /** Landscape height (shorter edge) in millimeters */
  heightMm: number;
  /** Primary display unit for this drafting standard */
  primaryUnit: PdfCustomUnit;
  /** Brief AV / AEC drafting usage note */
  typicalUse: string;
  /** Marks common AVIXA / AEC recommended drawing formats */
  recommended?: boolean;
}

export interface PdfPageConfig {
  pageSize: PdfPageSizeId;
  orientation: PdfPageOrientation;
  customWidth?: number;
  customHeight?: number;
  customUnit?: PdfCustomUnit;
}

export interface ResolvedPdfPageDimensions {
  pageSize: PdfPageSizeId;
  orientation: PdfPageOrientation;
  widthMm: number;
  heightMm: number;
  widthIn: number;
  heightIn: number;
  primaryUnit: PdfCustomUnit;
  /** Display name e.g. "ARCH E1" or "Custom" */
  name: string;
  /** Compact title block label e.g. 'ARCH E1 (30" x 42")' */
  titleBlockLabel: string;
  /** Human-readable oriented dimensions e.g. '30"h x 42"w (762 x 1067 mm)' */
  dimensionsSummary: string;
  isValid: boolean;
  error?: string;
}

export interface PdfSheetMetrics {
  margin: number;
  innerOffset: number;
  uiScale: number;
  titleBlockWidth: number;
  titleBlockHeight: number;
  titleBlockScale: number;
  legendReservedHeight: number;
  printAreaX: number;
  printAreaY: number;
  printAreaW: number;
  printAreaH: number;
  maxSchematicScale: number;
  tableX: number;
  tableY: number;
  tableWidth: number;
  tableHeaderH: number;
  tableRowH: number;
  tableBottomLimit: number;
  tableFontSize: number;
  tableHeaderFontSize: number;
}

export const MM_PER_INCH = 25.4;
export const MIN_CUSTOM_MM = 101.6; // 4 inches
export const MAX_CUSTOM_MM = 3048; // 120 inches (safely under PDF 1.7 200" limit)
export const MIN_CUSTOM_IN = 4;
export const MAX_CUSTOM_IN = 120;

export const DEFAULT_PDF_PAGE_SIZE_ID: PdfPresetPageSizeId = 'arch-e1';
export const DEFAULT_PDF_ORIENTATION: PdfPageOrientation = 'landscape';

export const DEFAULT_PDF_PAGE_CONFIG: PdfPageConfig = {
  pageSize: DEFAULT_PDF_PAGE_SIZE_ID,
  orientation: DEFAULT_PDF_ORIENTATION,
  customWidth: 42,
  customHeight: 30,
  customUnit: 'in',
};

/**
 * Standard North American Architectural (ARCH), Engineering (ANSI/ASME Y14.1),
 * and International (ISO 216) drawing sheet sizes used in AVIXA-aligned AV design sets.
 */
export const PDF_PAGE_PRESETS: readonly PdfPagePreset[] = [
  // Architectural Series (North American AV / AEC standard)
  {
    id: 'arch-e1',
    series: 'arch',
    name: 'ARCH E1',
    shortName: 'ARCH E1',
    widthIn: 42,
    heightIn: 30,
    widthMm: 1066.8,
    heightMm: 762,
    primaryUnit: 'in',
    typicalUse: 'Default · Commercial AV & architectural drawing sets',
    recommended: true,
  },
  {
    id: 'arch-d',
    series: 'arch',
    name: 'ARCH D',
    shortName: 'ARCH D',
    widthIn: 36,
    heightIn: 24,
    widthMm: 914.4,
    heightMm: 609.6,
    primaryUnit: 'in',
    typicalUse: 'Standard full-size AV & permit construction sets',
    recommended: true,
  },
  {
    id: 'arch-c',
    series: 'arch',
    name: 'ARCH C',
    shortName: 'ARCH C',
    widthIn: 24,
    heightIn: 18,
    widthMm: 609.6,
    heightMm: 457.2,
    primaryUnit: 'in',
    typicalUse: 'Mid-size architectural room coordination drawings',
  },
  {
    id: 'arch-e',
    series: 'arch',
    name: 'ARCH E',
    shortName: 'ARCH E',
    widthIn: 48,
    heightIn: 36,
    widthMm: 1219.2,
    heightMm: 914.4,
    primaryUnit: 'in',
    typicalUse: 'Large campus, stadium & multi-rack master diagrams',
  },

  // ANSI / ASME Y14.1 Engineering Series
  {
    id: 'ansi-b',
    series: 'ansi',
    name: 'ANSI B (Tabloid)',
    shortName: 'ANSI B',
    widthIn: 17,
    heightIn: 11,
    widthMm: 431.8,
    heightMm: 279.4,
    primaryUnit: 'in',
    typicalUse: 'Half-size field schematics, binders & AV submittals',
    recommended: true,
  },
  {
    id: 'ansi-d',
    series: 'ansi',
    name: 'ANSI D',
    shortName: 'ANSI D',
    widthIn: 34,
    heightIn: 22,
    widthMm: 863.6,
    heightMm: 558.8,
    primaryUnit: 'in',
    typicalUse: 'Full-size engineering & government CAD packages',
  },
  {
    id: 'ansi-c',
    series: 'ansi',
    name: 'ANSI C',
    shortName: 'ANSI C',
    widthIn: 22,
    heightIn: 17,
    widthMm: 558.8,
    heightMm: 431.8,
    primaryUnit: 'in',
    typicalUse: 'Compact engineering single-line schematics',
  },
  {
    id: 'ansi-e',
    series: 'ansi',
    name: 'ANSI E',
    shortName: 'ANSI E',
    widthIn: 44,
    heightIn: 34,
    widthMm: 1117.6,
    heightMm: 863.6,
    primaryUnit: 'in',
    typicalUse: 'Oversize engineering facility schematics',
  },
  {
    id: 'ansi-a',
    series: 'ansi',
    name: 'ANSI A (Letter)',
    shortName: 'ANSI A',
    widthIn: 11,
    heightIn: 8.5,
    widthMm: 279.4,
    heightMm: 215.9,
    primaryUnit: 'in',
    typicalUse: 'Desktop review, rack sheets & single-room notes',
  },

  // ISO 216 Metric Series
  {
    id: 'iso-a1',
    series: 'iso',
    name: 'ISO A1',
    shortName: 'ISO A1',
    widthIn: 33.11,
    heightIn: 23.39,
    widthMm: 841,
    heightMm: 594,
    primaryUnit: 'mm',
    typicalUse: 'International full-size AV & architectural sets',
    recommended: true,
  },
  {
    id: 'iso-a3',
    series: 'iso',
    name: 'ISO A3',
    shortName: 'ISO A3',
    widthIn: 16.54,
    heightIn: 11.69,
    widthMm: 420,
    heightMm: 297,
    primaryUnit: 'mm',
    typicalUse: 'International half-size schematics & field binders',
  },
  {
    id: 'iso-a2',
    series: 'iso',
    name: 'ISO A2',
    shortName: 'ISO A2',
    widthIn: 23.39,
    heightIn: 16.54,
    widthMm: 594,
    heightMm: 420,
    primaryUnit: 'mm',
    typicalUse: 'Mid-size metric room signal-flow drawings',
  },
  {
    id: 'iso-a0',
    series: 'iso',
    name: 'ISO A0',
    shortName: 'ISO A0',
    widthIn: 46.81,
    heightIn: 33.11,
    widthMm: 1189,
    heightMm: 841,
    primaryUnit: 'mm',
    typicalUse: 'Large metric master infrastructure drawings',
  },
  {
    id: 'iso-a4',
    series: 'iso',
    name: 'ISO A4',
    shortName: 'ISO A4',
    widthIn: 11.69,
    heightIn: 8.27,
    widthMm: 297,
    heightMm: 210,
    primaryUnit: 'mm',
    typicalUse: 'Compact metric reports & cable schedules',
  },
];

const LEGACY_PAGE_SIZE_ALIASES: Record<string, PdfPresetPageSizeId> = {
  a4: 'iso-a4',
  a3: 'iso-a3',
  a2: 'iso-a2',
  a1: 'iso-a1',
  a0: 'iso-a0',
  letter: 'ansi-a',
  tabloid: 'ansi-b',
  ledger: 'ansi-b',
};

export function normalizePageSizeId(raw?: string): PdfPageSizeId {
  if (!raw) return DEFAULT_PDF_PAGE_SIZE_ID;
  const lowered = raw.trim().toLowerCase();
  if (lowered === 'custom') return 'custom';
  if (LEGACY_PAGE_SIZE_ALIASES[lowered]) return LEGACY_PAGE_SIZE_ALIASES[lowered];
  const match = PDF_PAGE_PRESETS.find((p) => p.id === lowered);
  return match ? match.id : DEFAULT_PDF_PAGE_SIZE_ID;
}

export function getPagePreset(id: PdfPageSizeId): PdfPagePreset | undefined {
  if (id === 'custom') return undefined;
  return PDF_PAGE_PRESETS.find((p) => p.id === id);
}

export function getPresetsBySeries(series: Exclude<PdfPageSeries, 'custom'>): PdfPagePreset[] {
  return PDF_PAGE_PRESETS.filter((p) => p.series === series);
}

export function formatInches(val: number): string {
  const rounded = Math.round(val * 100) / 100;
  return Number.isInteger(rounded) ? `${rounded}"` : `${Number(rounded.toFixed(2))}"`;
}

export function formatMm(val: number): string {
  return `${Math.round(val)}`;
}

export function resolvePdfPageDimensions(config: PdfPageConfig): ResolvedPdfPageDimensions {
  const normalizedId = normalizePageSizeId(config.pageSize);
  const orientation: PdfPageOrientation = config.orientation === 'portrait' ? 'portrait' : 'landscape';

  if (normalizedId === 'custom') {
    const unit: PdfCustomUnit = config.customUnit === 'mm' ? 'mm' : 'in';
    const rawW = Number(config.customWidth);
    const rawH = Number(config.customHeight);

    const minVal = unit === 'in' ? MIN_CUSTOM_IN : Math.ceil(MIN_CUSTOM_MM);
    const maxVal = unit === 'in' ? MAX_CUSTOM_IN : MAX_CUSTOM_MM;

    if (!Number.isFinite(rawW) || !Number.isFinite(rawH) || rawW <= 0 || rawH <= 0) {
      return {
        pageSize: 'custom',
        orientation,
        widthMm: 1066.8,
        heightMm: 762,
        widthIn: 42,
        heightIn: 30,
        primaryUnit: unit,
        name: 'Custom',
        titleBlockLabel: 'CUSTOM',
        dimensionsSummary: 'Enter valid width and height',
        isValid: false,
        error: `Width and height must be positive numbers (${minVal}–${maxVal} ${unit}).`,
      };
    }

    const rawWidthMm = unit === 'in' ? rawW * MM_PER_INCH : rawW;
    const rawHeightMm = unit === 'in' ? rawH * MM_PER_INCH : rawH;

    if (
      rawWidthMm < MIN_CUSTOM_MM - 0.05 ||
      rawHeightMm < MIN_CUSTOM_MM - 0.05 ||
      rawWidthMm > MAX_CUSTOM_MM + 0.05 ||
      rawHeightMm > MAX_CUSTOM_MM + 0.05
    ) {
      return {
        pageSize: 'custom',
        orientation,
        widthMm: rawWidthMm,
        heightMm: rawHeightMm,
        widthIn: rawWidthMm / MM_PER_INCH,
        heightIn: rawHeightMm / MM_PER_INCH,
        primaryUnit: unit,
        name: 'Custom',
        titleBlockLabel: 'CUSTOM',
        dimensionsSummary:
          unit === 'in'
            ? `${formatInches(rawHeightMm / MM_PER_INCH)}h × ${formatInches(rawWidthMm / MM_PER_INCH)}w`
            : `${formatMm(rawWidthMm)} × ${formatMm(rawHeightMm)} mm`,
        isValid: false,
        error: `Dimensions must be between ${minVal} and ${maxVal} ${unit}.`,
      };
    }

    const widthMm = rawWidthMm;
    const heightMm = rawHeightMm;
    const widthIn = widthMm / MM_PER_INCH;
    const heightIn = heightMm / MM_PER_INCH;
    const resolvedOrientation: PdfPageOrientation = widthMm >= heightMm ? 'landscape' : 'portrait';

    const titleBlockLabel =
      unit === 'in'
        ? `CUSTOM (${formatInches(heightIn)}h x ${formatInches(widthIn)}w)`
        : `CUSTOM (${formatMm(widthMm)} x ${formatMm(heightMm)} mm)`;

    const dimensionsSummary =
      unit === 'in'
        ? `${formatInches(heightIn)}h × ${formatInches(widthIn)}w (${formatMm(widthMm)} × ${formatMm(heightMm)} mm)`
        : `${formatMm(widthMm)} × ${formatMm(heightMm)} mm (${formatInches(heightIn)}h × ${formatInches(widthIn)}w)`;

    return {
      pageSize: 'custom',
      orientation: resolvedOrientation,
      widthMm,
      heightMm,
      widthIn,
      heightIn,
      primaryUnit: unit,
      name: 'Custom',
      titleBlockLabel,
      dimensionsSummary,
      isValid: true,
    };
  }

  const preset = getPagePreset(normalizedId) || PDF_PAGE_PRESETS[0];
  const widthMm = orientation === 'landscape' ? preset.widthMm : preset.heightMm;
  const heightMm = orientation === 'landscape' ? preset.heightMm : preset.widthMm;
  const widthIn = orientation === 'landscape' ? preset.widthIn : preset.heightIn;
  const heightIn = orientation === 'landscape' ? preset.heightIn : preset.widthIn;

  const titleBlockLabel =
    preset.primaryUnit === 'in'
      ? `${preset.shortName} (${formatInches(heightIn)}h x ${formatInches(widthIn)}w)`
      : `${preset.shortName} (${formatMm(widthMm)} x ${formatMm(heightMm)} mm)`;

  const dimensionsSummary =
    preset.primaryUnit === 'in'
      ? `${formatInches(heightIn)}h × ${formatInches(widthIn)}w (${formatMm(widthMm)} × ${formatMm(heightMm)} mm)`
      : `${formatMm(widthMm)} × ${formatMm(heightMm)} mm (${formatInches(heightIn)}h × ${formatInches(widthIn)}w)`;

  return {
    pageSize: preset.id,
    orientation,
    widthMm,
    heightMm,
    widthIn,
    heightIn,
    primaryUnit: preset.primaryUnit,
    name: preset.name,
    titleBlockLabel,
    dimensionsSummary,
    isValid: true,
  };
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

/**
 * Computes proportional borders, title block geometry, schematic print area,
 * and schedule table sizing so any sheet from ANSI A (8.5"x11") to ARCH E (36"x48") / A0
 * maintains balanced engineering proportions without overlap or microscopic typography.
 */
export function computePdfSheetMetrics(pageWidth: number, pageHeight: number): PdfSheetMetrics {
  const minDim = Math.min(pageWidth, pageHeight);
  const margin = clamp(minDim * 0.028, 7.5, 19); // ~10mm on A4, ~19mm (0.75") on ARCH E1/E
  const innerOffset = clamp(margin * 0.2, 1.5, 3.8);

  const innerW = Math.max(40, pageWidth - (margin + innerOffset) * 2);
  const innerH = Math.max(40, pageHeight - (margin + innerOffset) * 2);

  // Scale relative to A4 Landscape (297 x 210 mm), capped for authentic CAD proportions on large sheets
  const rawUiScale = Math.min(pageWidth / 297, pageHeight / 210);
  const uiScale = clamp(rawUiScale, 0.72, 2.35);

  // Title block scales smoothly while never exceeding 46% of inner width or 22% of inner height
  const desiredTbW = 96 * uiScale;
  const desiredTbH = 35 * uiScale;
  const tbFitFactor = Math.min(1, (innerW * 0.46) / desiredTbW, (innerH * 0.22) / desiredTbH);
  const titleBlockScale = uiScale * tbFitFactor;
  const titleBlockWidth = 96 * titleBlockScale;
  const titleBlockHeight = 35 * titleBlockScale;

  const legendReservedHeight = Math.max(titleBlockHeight + 4 * titleBlockScale, 28 * uiScale);

  const printPad = 4 * uiScale;
  const printAreaX = margin + innerOffset + printPad;
  const printAreaY = margin + innerOffset + printPad;
  const printAreaW = Math.max(30, innerW - printPad * 2);
  const printAreaH = Math.max(30, innerH - legendReservedHeight - printPad * 1.5);

  // Allow schematics to scale cleanly up onto large-format ARCH D / E1 / E sheets
  const maxSchematicScale = 0.22 * Math.max(1, Math.min(pageWidth / 297, pageHeight / 210));

  // Table layout metrics (Cable Schedule & BOM)
  const tableScale = clamp(rawUiScale, 0.78, 1.85);
  const tablePad = 4 * tableScale;
  const tableX = margin + innerOffset + tablePad;
  const tableY = margin + innerOffset + 6 * tableScale;
  const tableWidth = Math.max(60, innerW - tablePad * 2);
  const tableHeaderH = 7 * tableScale;
  const tableRowH = 6 * tableScale;
  const tableBottomLimit = pageHeight - margin - innerOffset - titleBlockHeight - 4 * tableScale;
  const tableFontSize = 5.8 * tableScale;
  const tableHeaderFontSize = 6.5 * tableScale;

  return {
    margin,
    innerOffset,
    uiScale,
    titleBlockWidth,
    titleBlockHeight,
    titleBlockScale,
    legendReservedHeight,
    printAreaX,
    printAreaY,
    printAreaW,
    printAreaH,
    maxSchematicScale,
    tableX,
    tableY,
    tableWidth,
    tableHeaderH,
    tableRowH,
    tableBottomLimit,
    tableFontSize,
    tableHeaderFontSize,
  };
}

export const WORKSPACE_PX_PER_INCH_CONST = 100;
export const WORKSPACE_GRID_SIZE_CONST = 20;
export const PDF_PAGE_CONFIG_STORAGE_KEY = 'schemav_pdf_page_config_v1';

export interface WorkspaceBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface WorkspaceSheetGeometry {
  pageSize: PdfPageSizeId;
  orientation: PdfPageOrientation;
  name: string;
  titleBlockLabel: string;
  dimensionsSummary: string;
  primaryUnit: PdfCustomUnit;
  widthIn: number;
  heightIn: number;
  widthMm: number;
  heightMm: number;
  widthPx: number;
  heightPx: number;
  printMarginMm: number;
  printMarginIn: number;
  printMarginPx: number;
  marginGridPx: number;
  safeBounds: WorkspaceBounds;
  /** Bottom-right PDF title block footprint projected into canvas pixels (100px/in) */
  titleBlockWidthPx: number;
  titleBlockHeightPx: number;
  /** Bottom strip reserved in PDF schematics for title block + signal legend (canvas px) */
  legendReserveBottomPx: number;
  /** Exact jsPDF-aligned sheet metrics in millimeters */
  pdfMetrics: PdfSheetMetrics;
}

/**
 * Projects any PDF page preset/orientation/custom size into exact live CAD workspace
 * coordinates (100 px = 1 inch, 20 px grid) so Canvas, Auto-Layout, Layout Health,
 * and PDF Export share a single source of truth.
 */
export function computeWorkspaceSheetGeometry(
  config: PdfPageConfig = DEFAULT_PDF_PAGE_CONFIG
): WorkspaceSheetGeometry {
  const resolved = resolvePdfPageDimensions(config);
  const effective = resolved.isValid
    ? resolved
    : resolvePdfPageDimensions(DEFAULT_PDF_PAGE_CONFIG);
  const pdfMetrics = computePdfSheetMetrics(effective.widthMm, effective.heightMm);

  const widthPx = Math.round(effective.widthIn * WORKSPACE_PX_PER_INCH_CONST);
  const heightPx = Math.round(effective.heightIn * WORKSPACE_PX_PER_INCH_CONST);
  const printMarginIn = Number((pdfMetrics.margin / MM_PER_INCH).toFixed(2));
  const printMarginPx = Math.round(printMarginIn * WORKSPACE_PX_PER_INCH_CONST);
  const marginGridPx =
    Math.ceil(printMarginPx / WORKSPACE_GRID_SIZE_CONST) * WORKSPACE_GRID_SIZE_CONST;

  const minX = marginGridPx;
  const minY = marginGridPx;
  const maxX = Math.max(minX + 200, widthPx - marginGridPx);
  const maxY = Math.max(minY + 200, heightPx - marginGridPx);

  const mmToPx = WORKSPACE_PX_PER_INCH_CONST / MM_PER_INCH;
  const titleBlockWidthPx = Math.round(pdfMetrics.titleBlockWidth * mmToPx);
  const titleBlockHeightPx = Math.round(pdfMetrics.titleBlockHeight * mmToPx);
  const legendReserveBottomPx = Math.round(pdfMetrics.legendReservedHeight * mmToPx);

  return {
    pageSize: effective.pageSize,
    orientation: effective.orientation,
    name: effective.name,
    titleBlockLabel: effective.titleBlockLabel,
    dimensionsSummary: effective.dimensionsSummary,
    primaryUnit: effective.primaryUnit,
    widthIn: effective.widthIn,
    heightIn: effective.heightIn,
    widthMm: effective.widthMm,
    heightMm: effective.heightMm,
    widthPx,
    heightPx,
    printMarginMm: pdfMetrics.margin,
    printMarginIn,
    printMarginPx,
    marginGridPx,
    safeBounds: { minX, minY, maxX, maxY },
    titleBlockWidthPx,
    titleBlockHeightPx,
    legendReserveBottomPx,
    pdfMetrics,
  };
}

export function loadSavedPdfPageConfig(): PdfPageConfig {
  try {
    const raw =
      typeof localStorage !== 'undefined'
        ? localStorage.getItem(PDF_PAGE_CONFIG_STORAGE_KEY)
        : null;
    if (!raw) return DEFAULT_PDF_PAGE_CONFIG;
    const parsed = JSON.parse(raw) as Partial<PdfPageConfig>;
    return {
      pageSize: normalizePageSizeId(parsed.pageSize),
      orientation: parsed.orientation === 'portrait' ? 'portrait' : 'landscape',
      customWidth: typeof parsed.customWidth === 'number' ? parsed.customWidth : 42,
      customHeight: typeof parsed.customHeight === 'number' ? parsed.customHeight : 30,
      customUnit: parsed.customUnit === 'mm' ? 'mm' : 'in',
    };
  } catch {
    return DEFAULT_PDF_PAGE_CONFIG;
  }
}

export function savePdfPageConfig(config: PdfPageConfig): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(PDF_PAGE_CONFIG_STORAGE_KEY, JSON.stringify(config));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export interface PdfPaginationSummary {
  rowsPerTablePage: number;
  cableSchedulePageCount: number;
  bomPageCount: number;
  totalNumberedPages: number;
}

/**
 * Shared pagination calculation used by both pdfExport.ts ("SHEET X OF Y")
 * and PdfExportModal.tsx so the preview page count always matches the exported PDF.
 */
export function computePdfPaginationSummary(params: {
  metrics: PdfSheetMetrics;
  sheetCount: number;
  uniqueCableCount: number;
  bomEntryCount: number;
  includeCableSchedule: boolean;
  includeBom: boolean;
  terminationDetailPageCount: number;
}): PdfPaginationSummary {
  const { metrics } = params;
  const rowsPerTablePage = Math.max(
    1,
    Math.floor(
      (metrics.tableBottomLimit - (metrics.tableY + metrics.tableHeaderH)) / metrics.tableRowH
    )
  );
  const cableSchedulePageCount = params.includeCableSchedule
    ? Math.max(1, Math.ceil(params.uniqueCableCount / rowsPerTablePage))
    : 0;
  const bomPageCount = params.includeBom
    ? Math.max(1, Math.ceil(params.bomEntryCount / rowsPerTablePage))
    : 0;
  const totalNumberedPages =
    params.sheetCount +
    cableSchedulePageCount +
    bomPageCount +
    params.terminationDetailPageCount;
  return {
    rowsPerTablePage,
    cableSchedulePageCount,
    bomPageCount,
    totalNumberedPages,
  };
}

