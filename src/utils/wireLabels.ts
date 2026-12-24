import { jsPDF } from 'jspdf';
import {
  CableCommissioningStatus,
  CanvasSheet,
  ProjectMetadata,
  SignalCategory,
} from '../types/cad';
import { ProjectCableEntry, getUniqueProjectCables } from './commissioning';

export type WireLabelPrinterProfile =
  | 'pdf-sheet'
  | 'panduit-ls8eq'
  | 'brady'
  | 'brother-ptouch'
  | 'dymo';

export type WireLabelFontSizePt = 6 | 7 | 8 | 9 | 10 | 12;
export type WireLabelRepeatLines = 'auto' | 1 | 2 | 3 | 5;
export type WireLabelCopiesPerCable = 1 | 2;
export type WireLabelPdfPaper = 'letter' | 'a4';

export interface WireLabelPreset {
  id: string;
  profile: WireLabelPrinterProfile;
  partNumber: string;
  name: string;
  description: string;
  /** Physical width across cable axis (inches) */
  widthIn: number;
  /** Total wrap length including clear overlaminate tail (inches) */
  totalHeightIn: number;
  /** White printable window height (inches) */
  printZoneHeightIn: number;
  /** Thermal/print DPI used for overflow guidance */
  dpi: number;
  /** Whether the medium is heat-shrink sleeve (no clear overlaminate tail) */
  isHeatShrink?: boolean;
  /** Printable sheet paper size (PDF sheet profile only) */
  pdfPaper?: WireLabelPdfPaper;
  /** Default repeat lines that fit cleanly at 8pt */
  recommendedRepeats: number;
}

export const WIRE_LABEL_PRESETS: WireLabelPreset[] = [
  // 1. Printable PDF Wrap-Around Label Sheet
  {
    id: 'pdf-letter-1x150',
    profile: 'pdf-sheet',
    partNumber: 'US Letter · 1.00" × 1.50"',
    name: 'US Letter Self-Lam 1.00" × 1.50"',
    description: 'Cat6 / SDI / Mic / Line audio jackets (0.50" print window)',
    widthIn: 1.0,
    totalHeightIn: 1.5,
    printZoneHeightIn: 0.5,
    dpi: 300,
    pdfPaper: 'letter',
    recommendedRepeats: 3,
  },
  {
    id: 'pdf-letter-1x225',
    profile: 'pdf-sheet',
    partNumber: 'US Letter · 1.00" × 2.25"',
    name: 'US Letter Self-Lam 1.00" × 2.25"',
    description: 'Cat6A / Armored HDMI / Speaker jackets (0.75" print window)',
    widthIn: 1.0,
    totalHeightIn: 2.25,
    printZoneHeightIn: 0.75,
    dpi: 300,
    pdfPaper: 'letter',
    recommendedRepeats: 3,
  },
  {
    id: 'pdf-a4-1x150',
    profile: 'pdf-sheet',
    partNumber: 'A4 · 1.00" × 1.50"',
    name: 'A4 Self-Lam 1.00" × 1.50"',
    description: 'ISO A4 sheet · Standard Cat6 / audio jackets (0.50" print window)',
    widthIn: 1.0,
    totalHeightIn: 1.5,
    printZoneHeightIn: 0.5,
    dpi: 300,
    pdfPaper: 'a4',
    recommendedRepeats: 3,
  },
  {
    id: 'pdf-a4-1x225',
    profile: 'pdf-sheet',
    partNumber: 'A4 · 1.00" × 2.25"',
    name: 'A4 Self-Lam 1.00" × 2.25"',
    description: 'ISO A4 sheet · Heavy Cat6A / speaker bundles (0.75" print window)',
    widthIn: 1.0,
    totalHeightIn: 2.25,
    printZoneHeightIn: 0.75,
    dpi: 300,
    pdfPaper: 'a4',
    recommendedRepeats: 3,
  },

  // 2. Panduit PanTher LS8EQ (Primary P1™ Cassettes)
  {
    id: 'S100X150VAC',
    profile: 'panduit-ls8eq',
    partNumber: 'S100X150VAC',
    name: 'P1™ S100X150VAC Self-Laminating',
    description: '1.00" × 1.50" · 0.50" white print zone · Cat5e/Cat6/RG59 (180 dpi)',
    widthIn: 1.0,
    totalHeightIn: 1.5,
    printZoneHeightIn: 0.5,
    dpi: 180,
    recommendedRepeats: 3,
  },
  {
    id: 'S100X225VAC',
    profile: 'panduit-ls8eq',
    partNumber: 'S100X225VAC',
    name: 'P1™ S100X225VAC Self-Laminating',
    description: '1.00" × 2.25" · 0.75" white print zone · Cat6A/RG6/Speaker (180 dpi)',
    widthIn: 1.0,
    totalHeightIn: 2.25,
    printZoneHeightIn: 0.75,
    dpi: 180,
    recommendedRepeats: 3,
  },
  {
    id: 'S100X125VAC',
    profile: 'panduit-ls8eq',
    partNumber: 'S100X125VAC',
    name: 'P1™ S100X125VAC Self-Laminating',
    description: '1.00" × 1.25" · 0.38" white print zone · Thin mic/control leads (180 dpi)',
    widthIn: 1.0,
    totalHeightIn: 1.25,
    printZoneHeightIn: 0.38,
    dpi: 180,
    recommendedRepeats: 2,
  },
  {
    id: 'H000X044H1C',
    profile: 'panduit-ls8eq',
    partNumber: 'H000X044H1C',
    name: 'P1™ H000X044H1C Heat-Shrink',
    description: 'Continuous 0.44" flat polyolefin heat-shrink sleeve (180 dpi)',
    widthIn: 1.0,
    totalHeightIn: 0.44,
    printZoneHeightIn: 0.44,
    dpi: 180,
    isHeatShrink: true,
    recommendedRepeats: 2,
  },

  // 3. Brady Workstation (B-427 Self-Laminating Vinyl)
  {
    id: 'M6-11-427',
    profile: 'brady',
    partNumber: 'M6-11-427',
    name: 'Brady B-427 M6-11-427',
    description: '0.50" × 0.75" · 0.375" print zone · Compact patch & rack leads',
    widthIn: 0.5,
    totalHeightIn: 0.75,
    printZoneHeightIn: 0.375,
    dpi: 300,
    recommendedRepeats: 2,
  },
  {
    id: 'M6-32-427',
    profile: 'brady',
    partNumber: 'M6-32-427',
    name: 'Brady B-427 M6-32-427',
    description: '1.00" × 1.50" · 0.50" print zone · Standard Cat6 / SDI / Audio',
    widthIn: 1.0,
    totalHeightIn: 1.5,
    printZoneHeightIn: 0.5,
    dpi: 300,
    recommendedRepeats: 3,
  },
  {
    id: 'M21-750-427',
    profile: 'brady',
    partNumber: 'M21-750-427',
    name: 'Brady B-427 M21-750-427',
    description: '0.75" × 1.50" · 0.50" print zone · BMP21 / M210 portable cassette',
    widthIn: 0.75,
    totalHeightIn: 1.5,
    printZoneHeightIn: 0.5,
    dpi: 203,
    recommendedRepeats: 3,
  },

  // 4. Brother P-Touch Editor (TZe Flexible ID Tape)
  {
    id: 'TZe-FX241',
    profile: 'brother-ptouch',
    partNumber: 'TZe-FX241 (18mm)',
    name: 'Brother TZe-FX241 · 18mm Flex ID',
    description: '0.70" (18mm) Flexible ID laminated tape for wrap-around cable marking',
    widthIn: 0.7,
    totalHeightIn: 1.5,
    printZoneHeightIn: 0.55,
    dpi: 180,
    recommendedRepeats: 3,
  },
  {
    id: 'TZe-FX251',
    profile: 'brother-ptouch',
    partNumber: 'TZe-FX251 (24mm)',
    name: 'Brother TZe-FX251 · 24mm Flex ID',
    description: '0.94" (24mm) Flexible ID laminated tape for wide Cable IDs & bundles',
    widthIn: 0.94,
    totalHeightIn: 1.75,
    printZoneHeightIn: 0.65,
    dpi: 180,
    recommendedRepeats: 3,
  },

  // 5. DYMO Rhino / LabelWriter (CSV import for DYMO Connect / DYMO ID)
  {
    id: 'dymo-rhino-19mm',
    profile: 'dymo',
    partNumber: '18488 (19mm)',
    name: 'DYMO Rhino 19mm Vinyl',
    description: '0.75" (19mm) flexible vinyl tape for wrap-around cable labels',
    widthIn: 0.75,
    totalHeightIn: 1.5,
    printZoneHeightIn: 0.5,
    dpi: 180,
    recommendedRepeats: 3,
  },
];

export const WIRE_LABEL_FONT_SIZES: WireLabelFontSizePt[] = [6, 7, 8, 9, 10, 12];
export const WIRE_LABEL_REPEAT_OPTIONS: WireLabelRepeatLines[] = ['auto', 1, 2, 3, 5];

export function getPresetsForProfile(profile: WireLabelPrinterProfile): WireLabelPreset[] {
  return WIRE_LABEL_PRESETS.filter((p) => p.profile === profile);
}

export function getPresetById(id: string): WireLabelPreset {
  return WIRE_LABEL_PRESETS.find((p) => p.id === id) || WIRE_LABEL_PRESETS[4]; // default S100X150VAC
}

export interface WireLabelConfig {
  printerProfile: WireLabelPrinterProfile;
  presetId: string;
  fontSizePt: WireLabelFontSizePt;
  repeatLines: WireLabelRepeatLines;
  copiesPerCable: WireLabelCopiesPerCable;
  includeColorBar: boolean;
}

export const DEFAULT_WIRE_LABEL_CONFIG: WireLabelConfig = {
  printerProfile: 'panduit-ls8eq',
  presetId: 'S100X150VAC',
  fontSizePt: 8,
  repeatLines: 'auto',
  copiesPerCable: 2,
  includeColorBar: false,
};

/**
 * Calculates maximum monospace characters that fit cleanly inside a cassette's printable width
 * at the selected font size (accounting for 0.08" horizontal safety margins & 180 dpi thermal tolerances).
 */
export function calculateMaxCharsForPreset(
  preset: WireLabelPreset,
  fontSizePt: number
): number {
  const horizontalMarginIn = preset.widthIn <= 0.6 ? 0.05 : 0.08;
  const usableWidthIn = Math.max(0.25, preset.widthIn - horizontalMarginIn * 2);
  // Bold monospace glyph advance is ~0.62 * fontSizePt in points (72 pt = 1 inch)
  const dpiAllowance = preset.dpi <= 180 ? 1.05 : 1.0;
  const charWidthIn = ((fontSizePt * 0.62) / 72) * dpiAllowance;
  return Math.max(3, Math.floor(usableWidthIn / charWidthIn));
}

/**
 * Calibrated thermal-transfer vertical line pitch (inches per stacked Cable ID line)
 * matching Panduit PanTher LS8EQ auto-repeat wrap-around cassettes:
 * On S100X150VAC (0.50" print window): 10 pt → 3 lines, 8 pt → 5 lines.
 */
const THERMAL_LINE_PITCH_IN: Record<number, number> = {
  6: 0.075,
  7: 0.084,
  8: 0.092,
  9: 0.112,
  10: 0.138,
  12: 0.175,
};

/**
 * Calculates max vertical repeat lines that fit cleanly inside the white print window height.
 */
export function calculateMaxLinesForPreset(
  preset: WireLabelPreset,
  fontSizePt: number
): number {
  const usableHeightIn = Math.max(0.18, preset.printZoneHeightIn - 0.03);
  const linePitchIn = THERMAL_LINE_PITCH_IN[fontSizePt] ?? (fontSizePt * 1.0) / 72;
  return Math.max(1, Math.floor(usableHeightIn / linePitchIn));
}

/**
 * Resolves the actual stacked line count rendered inside the print window.
 * In `'auto'` mode (matching PanTher LS8EQ auto-repeat), fills the print window to capacity.
 */
export function resolveEffectiveRepeatLines(
  preset: WireLabelPreset,
  fontSizePt: number,
  repeatLines: WireLabelRepeatLines
): number {
  if (repeatLines === 'auto') {
    return calculateMaxLinesForPreset(preset, fontSizePt);
  }
  return repeatLines;
}

export interface WireLabelValidationIssue {
  cableId: string;
  cableIdTag: string;
  kind: 'duplicate-id' | 'width-overflow' | 'height-overflow';
  message: string;
}

export interface WireLabelAuditResult {
  duplicateTags: string[];
  overflowCableIds: string[];
  heightOverflow: boolean;
  maxChars: number;
  maxLines: number;
  issues: WireLabelValidationIssue[];
}

/**
 * Audits selected cables against AVIXA F501.01 uniqueness (across all project sheets)
 * and physical print-window width/height capacity for the chosen cassette and font size.
 */
export function auditWireLabels(
  selectedEntries: ProjectCableEntry[],
  allProjectEntries: ProjectCableEntry[],
  preset: WireLabelPreset,
  fontSizePt: number,
  repeatLines: WireLabelRepeatLines
): WireLabelAuditResult {
  const maxChars = calculateMaxCharsForPreset(preset, fontSizePt);
  const maxLines = calculateMaxLinesForPreset(preset, fontSizePt);
  const issues: WireLabelValidationIssue[] = [];

  // 1. AVIXA F501.01 Duplicate Cable ID check across entire project (already deduplicated by cable.id)
  const tagCounts = new Map<string, number>();
  for (const entry of allProjectEntries) {
    const normalized = entry.cable.cableIdTag.trim().toUpperCase();
    if (!normalized) continue;
    tagCounts.set(normalized, (tagCounts.get(normalized) || 0) + 1);
  }

  const duplicateTagSet = new Set<string>();
  for (const [tag, count] of tagCounts.entries()) {
    if (count > 1) duplicateTagSet.add(tag);
  }

  const overflowCableIds: string[] = [];
  const reportedDuplicateTags = new Set<string>();

  for (const entry of selectedEntries) {
    const tag = entry.cable.cableIdTag.trim();
    const norm = tag.toUpperCase();

    if (duplicateTagSet.has(norm)) {
      if (!reportedDuplicateTags.has(norm)) {
        reportedDuplicateTags.add(norm);
        issues.push({
          cableId: entry.cable.id,
          cableIdTag: tag,
          kind: 'duplicate-id',
          message: `Duplicate Cable ID "${tag}" found on ${tagCounts.get(norm)} distinct runs (violates AVIXA F501.01 uniqueness).`,
        });
      }
    }

    if (tag.length > maxChars) {
      overflowCableIds.push(entry.cable.id);
      issues.push({
        cableId: entry.cable.id,
        cableIdTag: tag,
        kind: 'width-overflow',
        message: `"${tag}" (${tag.length} chars) exceeds ${preset.partNumber} width at ${fontSizePt} pt (fits ${maxChars} chars).`,
      });
    }
  }

  const heightOverflow = repeatLines !== 'auto' && repeatLines > maxLines;
  if (heightOverflow) {
    issues.push({
      cableId: '__preset__',
      cableIdTag: preset.partNumber,
      kind: 'height-overflow',
      message: `${repeatLines}× repeat lines at ${fontSizePt} pt exceeds ${preset.printZoneHeightIn}" print window (max ${maxLines}× fits cleanly).`,
    });
  }

  return {
    duplicateTags: Array.from(duplicateTagSet),
    overflowCableIds,
    heightOverflow,
    maxChars,
    maxLines,
    issues,
  };
}

export function escapeCsvCell(value: string): string {
  if (/[",\n\r]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

/**
 * Generates Panduit Easy-Mark Plus™ USB Import CSV for PanTher LS8EQ.
 * Strict AVIXA F501.01 / TIA-606-C: prints Cable ID ONLY, duplicating each cable 2× (End A & End B) by default.
 * In `'auto'` mode, outputs a single `Cable_ID` column because LS8EQ Cable Wrap automatically repeats a
 * single line until the white print window is full (e.g. 3× at 10 pt, 5× at 8 pt on S100X150VAC).
 */
export function generatePanduitLs8eqCsv(
  entries: ProjectCableEntry[],
  config: WireLabelConfig
): string {
  const preset = getPresetById(config.presetId);
  const effectiveLines = resolveEffectiveRepeatLines(preset, config.fontSizePt, config.repeatLines);

  if (config.repeatLines === 'auto') {
    const headers = ['Cassette_Part', 'Font_Size_Pt', 'End_Copy', 'Repeat_Mode', 'Cable_ID'];
    const rows: string[][] = [];
    for (const entry of entries) {
      const id = entry.cable.cableIdTag.trim();
      const copyLabels = config.copiesPerCable === 2 ? ['END-A', 'END-B'] : ['SINGLE'];
      for (const copyLabel of copyLabels) {
        rows.push([
          preset.partNumber,
          `${config.fontSizePt}pt`,
          copyLabel,
          `AUTO (${effectiveLines}x)`,
          id,
        ]);
      }
    }
    return [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
  }

  const lineHeaders = Array.from({ length: effectiveLines }, (_, idx) => `Line_${idx + 1}`);
  const headers = ['Cassette_Part', 'Font_Size_Pt', 'End_Copy', ...lineHeaders];
  const rows: string[][] = [];

  for (const entry of entries) {
    const id = entry.cable.cableIdTag.trim();
    const copyLabels = config.copiesPerCable === 2 ? ['END-A', 'END-B'] : ['SINGLE'];
    for (const copyLabel of copyLabels) {
      const repeatedCols = Array.from({ length: effectiveLines }, () => id);
      rows.push([preset.partNumber, `${config.fontSizePt}pt`, copyLabel, ...repeatedCols]);
    }
  }

  return [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
}

/**
 * Generates Brady Workstation B-427 Self-Laminating CSV (Cable ID only; single-line auto-repeat or explicit lines).
 */
export function generateBradyCsv(
  entries: ProjectCableEntry[],
  config: WireLabelConfig
): string {
  const preset = getPresetById(config.presetId);
  const effectiveLines = resolveEffectiveRepeatLines(preset, config.fontSizePt, config.repeatLines);

  if (config.repeatLines === 'auto') {
    const headers = ['PartNumber', 'CableID', 'RepeatMode', 'Copies'];
    const rows: string[][] = [];
    for (const entry of entries) {
      const id = entry.cable.cableIdTag.trim();
      for (let c = 0; c < config.copiesPerCable; c++) {
        rows.push([preset.partNumber, id, `AUTO (${effectiveLines}x)`, '1']);
      }
    }
    return [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
  }

  const lineHeaders = Array.from({ length: effectiveLines }, (_, idx) => `WireID_Line${idx + 1}`);
  const headers = ['PartNumber', 'CableID', ...lineHeaders, 'Copies'];
  const rows: string[][] = [];

  for (const entry of entries) {
    const id = entry.cable.cableIdTag.trim();
    const repeatedCols = Array.from({ length: effectiveLines }, () => id);
    for (let c = 0; c < config.copiesPerCable; c++) {
      rows.push([preset.partNumber, id, ...repeatedCols, '1']);
    }
  }

  return [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
}

/**
 * Generates Brother P-Touch Editor CSV with UTF-8 BOM (\uFEFF) for TZe-FX Flexible ID cassettes.
 */
export function generateBrotherPTouchCsv(
  entries: ProjectCableEntry[],
  config: WireLabelConfig
): string {
  const preset = getPresetById(config.presetId);
  const effectiveLines = resolveEffectiveRepeatLines(preset, config.fontSizePt, config.repeatLines);

  if (config.repeatLines === 'auto') {
    const headers = ['Tape', 'CableID'];
    const rows: string[][] = [];
    for (const entry of entries) {
      const id = entry.cable.cableIdTag.trim();
      for (let c = 0; c < config.copiesPerCable; c++) {
        rows.push([preset.partNumber, id]);
      }
    }
    return '\uFEFF' + [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
  }

  const lineHeaders = Array.from({ length: effectiveLines }, (_, idx) => `Line${idx + 1}`);
  const headers = ['Tape', ...lineHeaders];
  const rows: string[][] = [];

  for (const entry of entries) {
    const id = entry.cable.cableIdTag.trim();
    const repeatedCols = Array.from({ length: effectiveLines }, () => id);
    for (let c = 0; c < config.copiesPerCable; c++) {
      rows.push([preset.partNumber, ...repeatedCols]);
    }
  }

  return '\uFEFF' + [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
}

/**
 * Generates DYMO Connect / DYMO ID import CSV with UTF-8 BOM for Rhino and LabelWriter label tape.
 * Auto mode outputs one Label column per copy; explicit mode outputs Line 1..Line N columns.
 */
export function generateDymoCsv(
  entries: ProjectCableEntry[],
  config: WireLabelConfig
): string {
  const preset = getPresetById(config.presetId);
  const effectiveLines = resolveEffectiveRepeatLines(preset, config.fontSizePt, config.repeatLines);

  if (config.repeatLines === 'auto') {
    const headers = ['Cable ID', 'Label'];
    const rows: string[][] = [];
    for (const entry of entries) {
      const id = entry.cable.cableIdTag.trim();
      for (let c = 0; c < config.copiesPerCable; c++) {
        rows.push([id, id]);
      }
    }
    return '\uFEFF' + [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
  }

  const lineHeaders = Array.from({ length: effectiveLines }, (_, idx) => `Line ${idx + 1}`);
  const headers = ['Cable ID', ...lineHeaders];
  const rows: string[][] = [];

  for (const entry of entries) {
    const id = entry.cable.cableIdTag.trim();
    const repeatedCols = Array.from({ length: effectiveLines }, () => id);
    for (let c = 0; c < config.copiesPerCable; c++) {
      rows.push([id, ...repeatedCols]);
    }
  }

  return '\uFEFF' + [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
}

export function generatePrinterCsvForConfig(
  entries: ProjectCableEntry[],
  config: WireLabelConfig
): { content: string; filename: string; mimeType: string } {
  const preset = getPresetById(config.presetId);
  const slug = preset.id.replace(/[^a-zA-Z0-9_-]/g, '_');

  if (config.printerProfile === 'brady') {
    return {
      content: generateBradyCsv(entries, config),
      filename: `SchemAV_Brady_${slug}_${config.fontSizePt}pt.csv`,
      mimeType: 'text/csv;charset=utf-8',
    };
  }
  if (config.printerProfile === 'brother-ptouch') {
    return {
      content: generateBrotherPTouchCsv(entries, config),
      filename: `SchemAV_BrotherPTouch_${slug}_${config.fontSizePt}pt.csv`,
      mimeType: 'text/csv;charset=utf-8',
    };
  }
  if (config.printerProfile === 'dymo') {
    return {
      content: generateDymoCsv(entries, config),
      filename: `SchemAV_Dymo_${slug}_${config.fontSizePt}pt.csv`,
      mimeType: 'text/csv;charset=utf-8',
    };
  }
  return {
    content: generatePanduitLs8eqCsv(entries, config),
    filename: `SchemAV_Panduit_LS8EQ_${slug}_${config.fontSizePt}pt.csv`,
    mimeType: 'text/csv;charset=utf-8',
  };
}

function parseHexRgb(hex?: string): [number, number, number] {
  const clean = (hex || '#0284c7').replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  return [
    Number.isFinite(r) ? r : 2,
    Number.isFinite(g) ? g : 132,
    Number.isFinite(b) ? b : 199,
  ];
}

const TIA_606_SIGNAL_COLORS: Record<SignalCategory, string> = {
  video: '#EAB308',
  'audio-line': '#A855F7',
  'audio-mic': '#EC4899',
  'audio-speaker': '#F97316',
  dante: '#EF4444',
  network: '#3B82F6',
  control: '#10B981',
  usb: '#06B6D4',
  power: '#64748B',
};

export function getTiaSignalAccentHex(category: SignalCategory, fallbackColor?: string): string {
  return TIA_606_SIGNAL_COLORS[category] || fallbackColor || '#0284c7';
}

/**
 * Generates a true-to-scale vector PDF wrap-around label sheet (US Letter or A4)
 * with cut crop marks, white print window, clear overlaminate tail boundary guides,
 * optional TIA-606 signal color edge strip, and Cable-ID-only typography at 8 pt default.
 */
export function createWireLabelSheetPdf(
  entries: ProjectCableEntry[],
  metadata: ProjectMetadata,
  config: WireLabelConfig
): jsPDF {
  const preset = getPresetById(config.presetId);
  const paper: WireLabelPdfPaper = preset.pdfPaper || 'letter';
  const pageWIn = paper === 'a4' ? 8.27 : 8.5;
  const pageHIn = paper === 'a4' ? 11.69 : 11.0;

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'in',
    format: [pageWIn, pageHIn],
  });

  // Expand copies (default 2× Both Ends per AVIXA F501.01 / TIA-606-C)
  const labelInstances: { cableIdTag: string; signalCategory: SignalCategory; color: string }[] = [];
  for (const entry of entries) {
    for (let i = 0; i < config.copiesPerCable; i++) {
      labelInstances.push({
        cableIdTag: entry.cable.cableIdTag.trim(),
        signalCategory: entry.cable.signalCategory,
        color: entry.cable.color,
      });
    }
  }

  const marginX = 0.45;
  const headerH = 0.62;
  const marginBottom = 0.45;
  const gapX = 0.08;
  const gapY = 0.1;

  const labelW = preset.widthIn;
  const labelH = preset.totalHeightIn;
  const printH = preset.printZoneHeightIn;

  const usableW = pageWIn - marginX * 2;
  const usableH = pageHIn - headerH - marginBottom;

  const cols = Math.max(1, Math.floor((usableW + gapX) / (labelW + gapX)));
  const rows = Math.max(1, Math.floor((usableH + gapY) / (labelH + gapY)));
  const perPage = cols * rows;
  const totalPages = Math.max(1, Math.ceil(labelInstances.length / perPage));

  const gridTotalW = cols * labelW + (cols - 1) * gapX;
  const startX = (pageWIn - gridTotalW) / 2;
  const startY = headerH + 0.12;

  const effectiveLines = resolveEffectiveRepeatLines(preset, config.fontSizePt, config.repeatLines);
  const repeatSummary =
    config.repeatLines === 'auto' ? `Auto (${effectiveLines}×)` : `${effectiveLines}× Repeat`;

  for (let pageIdx = 0; pageIdx < totalPages; pageIdx++) {
    if (pageIdx > 0) {
      doc.addPage([pageWIn, pageHIn], 'portrait');
    }

    // Header metadata strip (outside cut grid)
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text(
      `SCHEMAV WRAP-AROUND WIRE LABELS — ${metadata.name.substring(0, 42)}`,
      marginX,
      0.34
    );

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(71, 85, 105);
    doc.text(
      `AVIXA F501.01 / TIA-606-C · ${preset.widthIn.toFixed(2)}" × ${preset.totalHeightIn.toFixed(2)}" (${preset.printZoneHeightIn.toFixed(2)}" Print Zone) · ${config.fontSizePt}pt · ${repeatSummary} · ${config.copiesPerCable === 2 ? 'Both Ends (2×)' : 'Single End (1×)'}`,
      marginX,
      0.5
    );
    doc.text(`Page ${pageIdx + 1} / ${totalPages}`, pageWIn - marginX, 0.34, { align: 'right' });

    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.008);
    doc.line(marginX, 0.57, pageWIn - marginX, 0.57);

    const slice = labelInstances.slice(pageIdx * perPage, (pageIdx + 1) * perPage);

    slice.forEach((lbl, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const x = startX + col * (labelW + gapX);
      const y = startY + row * (labelH + gapY);

      // Clear overlaminate tail area (subtle stippled tint so cut/fold boundary is crisp)
      if (!preset.isHeatShrink && labelH > printH) {
        doc.setFillColor(244, 247, 251);
        doc.rect(x, y + printH, labelW, labelH - printH, 'F');
      }

      // White printable zone
      doc.setFillColor(255, 255, 255);
      doc.rect(x, y, labelW, printH, 'F');

      // Optional TIA-606 signal color accent edge strip (PDF sheets only)
      if (config.includeColorBar) {
        const [r, g, b] = parseHexRgb(getTiaSignalAccentHex(lbl.signalCategory, lbl.color));
        doc.setFillColor(r, g, b);
        doc.rect(x, y, 0.06, printH, 'F');
      }

      // Outer label cut outline
      doc.setDrawColor(148, 163, 184);
      doc.setLineWidth(0.006);
      doc.rect(x, y, labelW, labelH, 'S');

      // Laminate boundary guide line between white print zone & clear wrap tail
      if (!preset.isHeatShrink && labelH > printH) {
        doc.setDrawColor(100, 116, 139);
        doc.setLineWidth(0.005);
        doc.setLineDashPattern([0.04, 0.03], 0);
        doc.line(x, y + printH, x + labelW, y + printH);
        doc.setLineDashPattern([], 0);
      }

      // Corner cut crop ticks
      const tick = 0.04;
      doc.setDrawColor(71, 85, 105);
      doc.setLineWidth(0.006);
      // Top-left
      doc.line(x - tick, y, x - 0.01, y);
      doc.line(x, y - tick, x, y - 0.01);
      // Top-right
      doc.line(x + labelW + 0.01, y, x + labelW + tick, y);
      doc.line(x + labelW, y - tick, x + labelW, y - 0.01);
      // Bottom-left
      doc.line(x - tick, y + labelH, x - 0.01, y + labelH);
      doc.line(x, y + labelH + 0.01, x, y + labelH + tick);
      // Bottom-right
      doc.line(x + labelW + 0.01, y + labelH, x + labelW + tick, y + labelH);
      doc.line(x + labelW, y + labelH + 0.01, x + labelW, y + labelH + tick);

      // Strict AVIXA F501.01 Cable-ID-only text auto-repeated inside white print window
      const padY = 0.025;
      const usablePrintH = Math.max(0.14, printH - padY * 2);
      const slotH = usablePrintH / effectiveLines;
      const maxFitPt = slotH * 72 * 1.25;
      const renderFontPt = Math.min(config.fontSizePt, maxFitPt);

      doc.setFont('courier', 'bold');
      doc.setFontSize(renderFontPt);
      doc.setTextColor(15, 23, 42);

      const textCenterX = config.includeColorBar ? x + 0.06 + (labelW - 0.06) / 2 : x + labelW / 2;
      const baselineOffset = (renderFontPt / 72) * 0.34;

      for (let lineIdx = 0; lineIdx < effectiveLines; lineIdx++) {
        const centerY = y + padY + slotH * (lineIdx + 0.5);
        doc.text(lbl.cableIdTag, textCenterX, centerY + baselineOffset, { align: 'center' });
      }
    });
  }

  return doc;
}

/**
 * Generates the Panduit PanTher LS8EQ Handheld QWERTY Quick-Entry Reference PDF:
 * a pocket-ready checklist noting the selected P1™ cassette, 8 pt font, and repeat count,
 * pairing every exact Cable ID with its From/To device & port for technicians on a ladder.
 */
export function createLs8eqReferencePdf(
  entries: ProjectCableEntry[],
  metadata: ProjectMetadata,
  config: WireLabelConfig
): jsPDF {
  const preset = getPresetById(config.presetId);
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'letter',
  });

  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 12;
  const contentW = pageW - margin * 2;
  const rowH = 7.4;
  const tableStartY = 44;
  const rowsPerPage = Math.max(1, Math.floor((pageH - margin - tableStartY - 12) / rowH));
  const totalPages = Math.max(1, Math.ceil(entries.length / rowsPerPage));

  const cols = [
    { label: '[ ]', w: 9 },
    { label: 'EXACT CABLE ID', w: 32 },
    { label: 'QTY', w: 12 },
    { label: 'ORIGIN (FROM DEVICE : PORT)', w: 61 },
    { label: 'DESTINATION (TO DEVICE : PORT)', w: 61 },
    { label: 'SHEET', w: 16.9 },
  ];

  for (let p = 0; p < totalPages; p++) {
    if (p > 0) doc.addPage('letter', 'portrait');

    // Header Banner
    doc.setFillColor(15, 23, 42);
    doc.rect(margin, margin, contentW, 24, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(248, 250, 252);
    doc.text('PANDUIT PANTHER LS8EQ — FIELD QWERTY QUICK-ENTRY SHEET', margin + 4, margin + 8);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `Project: ${metadata.name.substring(0, 48)}  |  Rev ${metadata.revision}  |  Page ${p + 1} of ${totalPages}`,
      margin + 4,
      margin + 14
    );

    const effectiveLines = resolveEffectiveRepeatLines(preset, config.fontSizePt, config.repeatLines);
    const repeatDesc =
      config.repeatLines === 'auto'
        ? `Auto-Repeat (${effectiveLines}x — type 1 line)`
        : `Manual ${effectiveLines}x`;

    doc.setFont('courier', 'bold');
    doc.setFontSize(7.6);
    doc.setTextColor(56, 189, 248);
    doc.text(
      `SETUP: ${preset.partNumber} · ${config.fontSizePt}pt · ${repeatDesc} · Qty ${config.copiesPerCable}x (${config.copiesPerCable === 2 ? 'Both Ends' : 'Single'})`,
      margin + 4,
      margin + 20.5
    );

    // Table header
    doc.setFillColor(30, 41, 59);
    doc.rect(margin, tableStartY - 6.5, contentW, 6.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(255, 255, 255);

    let cx = margin + 2;
    for (const col of cols) {
      doc.text(col.label, cx, tableStartY - 2.2);
      cx += col.w;
    }

    const slice = entries.slice(p * rowsPerPage, (p + 1) * rowsPerPage);
    let y = tableStartY;

    slice.forEach((entry, idx) => {
      if (idx % 2 === 0) {
        doc.setFillColor(248, 250, 252);
        doc.rect(margin, y, contentW, rowH, 'F');
      }
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.2);
      doc.line(margin, y + rowH, margin + contentW, y + rowH);

      let x = margin + 2;
      const textY = y + 4.9;

      // Checkbox square
      doc.setDrawColor(71, 85, 105);
      doc.setLineWidth(0.3);
      doc.rect(x, y + 2, 3.2, 3.2, 'S');
      x += cols[0].w;

      // Exact Cable ID
      doc.setFont('courier', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(15, 23, 42);
      doc.text(entry.cable.cableIdTag.substring(0, 18), x, textY);
      x += cols[1].w;

      // Copies
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(2, 132, 199);
      doc.text(`${config.copiesPerCable}x`, x, textY);
      x += cols[2].w;

      // Origin
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.3);
      doc.setTextColor(30, 41, 59);
      const fromDevLabel =
        entry.fromDevice?.deviceTag || entry.fromDevice?.customName || entry.fromDevice?.model || 'Unknown';
      doc.text(`${fromDevLabel} : ${entry.fromPortName}`.substring(0, 34), x, textY);
      x += cols[3].w;

      // Destination
      const toDevLabel =
        entry.toDevice?.deviceTag || entry.toDevice?.customName || entry.toDevice?.model || 'Unknown';
      doc.text(`${toDevLabel} : ${entry.toPortName}`.substring(0, 34), x, textY);
      x += cols[4].w;

      // Sheet
      doc.setFont('courier', 'normal');
      doc.setFontSize(7.2);
      doc.setTextColor(71, 85, 105);
      doc.text(entry.sheetNumbers.join('/').substring(0, 11), x, textY);

      y += rowH;
    });

    // Footer standard reminder
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      'AVIXA F501.01 / ANSI/TIA-606-C: Print ONLY the unique Cable ID on wrap-around markers. Apply within 2–6 in. of both terminations.',
      margin,
      pageH - 7
    );
  }

  return doc;
}

export function filterCablesForWireLabels(
  sheets: CanvasSheet[],
  options: {
    sheetScope: 'all' | 'current';
    activeSheetId: string;
    signalFilter: string;
    statusFilter: 'all' | CableCommissioningStatus;
    search: string;
  }
): ProjectCableEntry[] {
  const base = getUniqueProjectCables(
    sheets,
    options.sheetScope === 'current' ? options.activeSheetId : undefined
  );
  const q = options.search.trim().toLowerCase();

  return base.filter((entry) => {
    const matchesSignal =
      options.signalFilter === 'all' || entry.cable.signalCategory === options.signalFilter;
    const status = entry.cable.commissioning?.status ?? 'unpulled';
    const matchesStatus = options.statusFilter === 'all' || status === options.statusFilter;
    const matchesSearch =
      !q ||
      entry.cable.cableIdTag.toLowerCase().includes(q) ||
      (entry.fromDevice?.deviceTag || '').toLowerCase().includes(q) ||
      (entry.fromDevice?.model || '').toLowerCase().includes(q) ||
      (entry.toDevice?.deviceTag || '').toLowerCase().includes(q) ||
      (entry.toDevice?.model || '').toLowerCase().includes(q) ||
      entry.fromPortName.toLowerCase().includes(q) ||
      entry.toPortName.toLowerCase().includes(q);
    return matchesSignal && matchesStatus && matchesSearch;
  });
}
