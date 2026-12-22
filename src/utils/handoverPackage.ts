import JSZip from 'jszip';
import { jsPDF } from 'jspdf';
import {
  CanvasSheet,
  EuroblockDisplayMode,
  PlacedDevice,
  ProjectMetadata,
} from '../types/cad';
import { ProjectCableEntry, getUniqueProjectCables } from './commissioning';
import { createProjectPdfDocument, PdfExportOptions } from './pdfExport';
import { createAsBuiltReportPdf } from './asBuiltPdfExport';
import { buildFieldTestPlanCsv, buildPunchListCsv } from './fieldTestPlan';
import { createLocationMapPdf } from './locationMapPdf';
import {
  DEFAULT_WIRE_LABEL_CONFIG,
  createWireLabelSheetPdf,
  generatePrinterCsvForConfig,
} from './wireLabels';
import { serializeProjectFile } from './projectLibrary';
import {
  PdfPageConfig,
  loadSavedPdfPageConfig,
  resolvePdfPageDimensions,
} from './pdfPageSizes';
import { collectProjectTerminationUsage } from '../data/terminationDetails';
import { prerenderTerminationDetailImages } from './terminationPdfExport';
import { DEFAULT_DEVICE_TEMPLATES } from '../data/defaultComponents';
import { METERS_TO_FEET } from '../data/cableLibrary';

export type HandoverFileCategory =
  | 'drawings'
  | 'schedules'
  | 'labels'
  | 'reports'
  | 'project'
  | 'documentation';

export interface HandoverManifestFile {
  path: string;
  category: HandoverFileCategory;
  description: string;
  bytes: number;
}

export interface HandoverManifest {
  schemaVersion: 1;
  packageName: string;
  generatedAt: string;
  date: string;
  revision: string;
  project: {
    id: string;
    name: string;
    client: string;
    location: string;
    engineer: string;
    company: string;
  };
  summary: {
    sheetCount: number;
    deviceCount: number;
    uniqueCableCount: number;
    fileCount: number;
    totalBytes: number;
  };
  contents: HandoverManifestFile[];
}

export interface BuildHandoverPackageParams {
  sheets: CanvasSheet[];
  metadata: ProjectMetadata;
  activeSheetId: string;
  pageConfig?: PdfPageConfig;
  euroblockMode?: EuroblockDisplayMode;
  now?: Date;
}

export interface HandoverPackageResult {
  blob: Blob;
  filename: string;
  baseName: string;
  manifest: HandoverManifest;
  files: string[];
}

export interface BuildHandoverPackageOptions {
  onProgress?: (message: string) => void;
}

function slugify(value: string, fallback = 'Project'): string {
  const slug = (value || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return slug || fallback;
}

function csvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value);
  // Neutralize spreadsheet formula injection in text cells (=, +, -, @ and tab/CR prefixes).
  const text =
    typeof value === 'string' && /^(?:[\t\r ]*[=+\-@]|[\t\r])/.test(value) ? `'${raw}` : raw;
  return `"${text.replace(/"/g, '""')}"`;
}

function toCsv(
  headers: string[],
  rows: (string | number | null | undefined)[][]
): string {
  return (
    '\uFEFF' +
    [headers.map(csvCell).join(','), ...rows.map((row) => row.map(csvCell).join(','))].join('\r\n')
  );
}

function encodeText(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function byteLength(data: string | ArrayBuffer | Uint8Array): number {
  if (typeof data === 'string') return encodeText(data).byteLength;
  if (data instanceof Uint8Array) return data.byteLength;
  return data.byteLength;
}

export function buildHandoverFilename(metadata: ProjectMetadata, now: Date = new Date()): string {
  const projectSlug = slugify(metadata.name, 'SchemAV_Project');
  const revSlug = slugify(metadata.revision || 'Rev_A', 'Rev_A');
  const dateStr = now.toISOString().slice(0, 10);
  return `SchemAV_Handover_${projectSlug}_${revSlug}_${dateStr}.zip`;
}

function packageBaseName(metadata: ProjectMetadata, now: Date): string {
  return buildHandoverFilename(metadata, now).replace(/\.zip$/i, '');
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

export function buildCableScheduleCsv(sheets: CanvasSheet[]): string {
  const entries = getUniqueProjectCables(sheets);
  const headers = [
    'Cable ID',
    'Signal Category',
    'Cable Model',
    'Manufacturer',
    'Specification',
    'Part Number',
    'Length (m)',
    'Length (ft)',
    'Length Source',
    'Source Device',
    'Source Location',
    'Source Port',
    'Dest Device',
    'Dest Location',
    'Dest Port',
    'Drawing Sheet(s)',
    'Commissioning Status',
  ];
  const rows = entries.map((entry) => {
    const cable = entry.cable;
    const lengthMeters = cable.lengthMeters ?? 5.0;
    const fromDev = entry.fromDevice;
    const toDev = entry.toDevice;
    return [
      cable.cableIdTag,
      cable.signalCategory,
      cable.cableModelName || '',
      cable.cableManufacturer || '',
      cable.cableType || '',
      cable.cablePartNumber || '',
      lengthMeters.toFixed(2),
      (lengthMeters * METERS_TO_FEET).toFixed(2),
      cable.lengthSource || 'manual',
      fromDev ? fromDev.customName || fromDev.deviceTag || fromDev.model : 'Unknown',
      fromDev?.location || '',
      entry.fromPortName,
      toDev ? toDev.customName || toDev.deviceTag || toDev.model : 'Unknown',
      toDev?.location || '',
      entry.toPortName,
      entry.sheetNumbers.join(' -> '),
      cable.commissioning?.status || 'unpulled',
    ];
  });
  return toCsv(headers, rows);
}

export function buildEquipmentBomCsv(sheets: CanvasSheet[]): string {
  const groups: Record<
    string,
    {
      model: string;
      manufacturer: string;
      category: string;
      rackUnits: number;
      qty: number;
      unitPowerWatts: number;
      locations: string[];
    }
  > = {};

  for (const sheet of sheets) {
    for (const dev of sheet.devices) {
      const key = `${dev.manufacturer}___${dev.model}`;
      const unitPowerWatts = resolveDevicePowerWatts(dev);
      if (!groups[key]) {
        groups[key] = {
          model: dev.productName
            ? `${dev.productName} (${dev.modelNumber || dev.model})`
            : dev.model,
          manufacturer: dev.manufacturer,
          category: dev.category,
          rackUnits: dev.rackUnits || 0,
          qty: 1,
          unitPowerWatts,
          locations: dev.location ? [dev.location] : [],
        };
      } else {
        groups[key].qty += 1;
        if (dev.location && !groups[key].locations.includes(dev.location)) {
          groups[key].locations.push(dev.location);
        }
      }
    }
  }

  const headers = [
    'Item #',
    'Model / Product',
    'Manufacturer',
    'Category',
    'Installed Locations',
    'Form Factor (RU)',
    'Qty',
    'Unit Power (Watts)',
    'Total Power (Watts)',
  ];
  const rows = Object.values(groups).map((item, idx) => [
    idx + 1,
    item.model,
    item.manufacturer,
    item.category,
    item.locations.join('; ') || 'Unassigned',
    item.rackUnits ? `${item.rackUnits} RU` : 'Surface',
    item.qty,
    item.unitPowerWatts,
    item.unitPowerWatts * item.qty,
  ]);
  return toCsv(headers, rows);
}

export function buildCableTakeoffCsv(sheets: CanvasSheet[]): string {
  const groups: Record<
    string,
    {
      modelName: string;
      manufacturer: string;
      signalCategory: string;
      partNumber: string;
      count: number;
      totalMeters: number;
    }
  > = {};

  for (const entry of getUniqueProjectCables(sheets)) {
    const cable = entry.cable;
    const key = cable.cableModelName || cable.cableType || 'Category Cable (General)';
    const meters = cable.lengthMeters ?? 5.0;
    if (!groups[key]) {
      groups[key] = {
        modelName: key,
        manufacturer: cable.cableManufacturer || 'Standard',
        signalCategory: cable.signalCategory,
        partNumber: cable.cablePartNumber || '',
        count: 1,
        totalMeters: meters,
      };
    } else {
      groups[key].count += 1;
      groups[key].totalMeters += meters;
    }
  }

  const headers = [
    'Item #',
    'Cable Model / Specification',
    'Manufacturer',
    'Signal Category',
    'Part Number',
    'Total Runs (Qty)',
    'Total Length (m)',
    'Total Length (ft)',
    'Est. 1000ft / 305m Spools Required',
  ];
  const rows = Object.values(groups)
    .sort((a, b) => b.totalMeters - a.totalMeters)
    .map((item, idx) => [
      idx + 1,
      item.modelName,
      item.manufacturer,
      item.signalCategory,
      item.partNumber,
      item.count,
      item.totalMeters.toFixed(1),
      Math.round(item.totalMeters * METERS_TO_FEET),
      Math.ceil((item.totalMeters * METERS_TO_FEET) / 1000),
    ]);
  return toCsv(headers, rows);
}

export function buildHandoverReadme(
  metadata: ProjectMetadata,
  manifest: Pick<HandoverManifest, 'packageName' | 'generatedAt' | 'date' | 'revision' | 'contents'>
): string {
  const lines = [
    'SchemAV PROJECT HANDOVER PACKAGE',
    '================================',
    '',
    `Project:     ${metadata.name}`,
    `Revision:    ${metadata.revision || 'N/A'}`,
    `Date:        ${manifest.date}`,
    `Generated:   ${manifest.generatedAt}`,
    `Client:      ${metadata.client || 'N/A'}`,
    `Location:    ${metadata.location || 'N/A'}`,
    `Engineer:    ${metadata.engineer || 'N/A'}`,
    `Company:     ${metadata.company || 'N/A'}`,
    '',
    'CONTENTS',
    '--------',
  ];
  for (const file of manifest.contents) {
    lines.push(`- ${file.path} (${file.description}, ${file.bytes} bytes)`);
  }
  lines.push(
    '',
    'NOTES',
    '-----',
    '- Drawing PDFs are vector files. Print schematics at 100% on the sheet size named in the file.',
    '- The project file (.schemav.json) can be opened in SchemAV to continue editing.',
    '- Cable lengths come from entered or estimated values. Measured values appear in commissioning records.',
    '- manifest.json lists every deliverable, its category, size, and the project revision.',
    ''
  );
  return lines.join('\r\n');
}

export async function buildHandoverPackage(
  params: BuildHandoverPackageParams,
  options: BuildHandoverPackageOptions = {}
): Promise<HandoverPackageResult> {
  const { sheets, metadata, activeSheetId } = params;
  const now = params.now ?? new Date();
  const generatedAt = now.toISOString();
  const date = generatedAt.slice(0, 10);
  const baseName = packageBaseName(metadata, now);
  const filename = `${baseName}.zip`;
  const projectSlug = slugify(metadata.name, 'SchemAV_Project');
  const pageConfig = params.pageConfig ?? loadSavedPdfPageConfig();
  const resolvedPage = resolvePdfPageDimensions(pageConfig);
  const euroblockMode = params.euroblockMode ?? 'wired';

  const reportProgress = (message: string) => options.onProgress?.(message);

  const zip = new JSZip();
  const manifestFiles: HandoverManifestFile[] = [];

  const addFile = (
    path: string,
    data: string | ArrayBuffer | Uint8Array,
    category: HandoverFileCategory,
    description: string
  ) => {
    zip.file(`${baseName}/${path}`, data);
    manifestFiles.push({ path, category, description, bytes: byteLength(data) });
  };

  const addPdf = (path: string, doc: jsPDF, category: HandoverFileCategory, description: string) => {
    addFile(path, doc.output('arraybuffer'), category, description);
  };

  const uniqueCables = getUniqueProjectCables(sheets);
  const terminationUsages = collectProjectTerminationUsage(
    sheets,
    sheets.map((s) => s.id)
  );
  let preRenderedTerminationImages: Record<string, string> | undefined;
  if (terminationUsages.length > 0 && typeof document !== 'undefined') {
    try {
      reportProgress('Rendering termination detail sheets...');
      preRenderedTerminationImages = await prerenderTerminationDetailImages(terminationUsages);
    } catch (error) {
      console.warn('Could not prerender termination details for handover package', error);
    }
  }

  reportProgress('Generating schematic drawing PDFs...');
  const basePdfOptions: PdfExportOptions = {
    sheetIds: sheets.map((s) => s.id),
    includeCableSchedule: true,
    includeBom: true,
    includeTerminationDetails: terminationUsages.length > 0,
    includeAsBuiltReport: false,
    pageSize: pageConfig.pageSize,
    orientation: resolvedPage.orientation,
    customWidth: pageConfig.customWidth,
    customHeight: pageConfig.customHeight,
    customUnit: pageConfig.customUnit,
    euroblockMode,
    fitMode: 'auto',
  };
  const drawingPackageDoc = createProjectPdfDocument(
    sheets,
    metadata,
    basePdfOptions,
    preRenderedTerminationImages
  );
  addPdf(
    `01_Drawings/${projectSlug}_Schematic_Package.pdf`,
    drawingPackageDoc,
    'drawings',
    `Complete schematic set with cable schedule, BOM and termination details (${resolvedPage.name})`
  );

  sheets.forEach((sheet, index) => {
    const singleSheetOptions: PdfExportOptions = {
      ...basePdfOptions,
      sheetIds: [sheet.id],
      includeCableSchedule: false,
      includeBom: false,
      includeTerminationDetails: false,
    };
    const singleDoc = createProjectPdfDocument(sheets, metadata, singleSheetOptions);
    const sheetNumber = slugify(sheet.sheetNumber || `Sheet_${index + 1}`, `Sheet_${index + 1}`);
    const sheetName = slugify(sheet.name || 'Schematic', 'Schematic');
    addPdf(
      `01_Drawings/Sheets/${sheetNumber}_${sheetName}.pdf`,
      singleDoc,
      'drawings',
      `Schematic sheet ${sheet.sheetNumber || ''} - ${sheet.name || 'Schematic'}`
    );
  });

  reportProgress('Writing schedules and BOM...');
  addFile(
    '02_Schedules/Cable_Schedule.csv',
    buildCableScheduleCsv(sheets),
    'schedules',
    'Point-to-point cable run list with lengths, endpoints, sheets and commissioning status'
  );
  addFile(
    '02_Schedules/Cable_Material_Takeoff.csv',
    buildCableTakeoffCsv(sheets),
    'schedules',
    'Bulk cable takeoff grouped by cable model with spool estimate'
  );
  addFile(
    '02_Schedules/Bill_of_Materials_Equipment.csv',
    buildEquipmentBomCsv(sheets),
    'schedules',
    'Equipment schedule with quantities, locations, rack units and power load'
  );
  addFile(
    '02_Schedules/Field_Test_Plan.csv',
    buildFieldTestPlanCsv(sheets, metadata.fieldTestPlan),
    'schedules',
    'Planned field tests with targets, pass/fail results, technicians and evidence counts'
  );
  addFile(
    '02_Schedules/Punch_List.csv',
    buildPunchListCsv(sheets, metadata.fieldTestPlan),
    'schedules',
    'Field punch list with severity, status, assignee, due date, resolution and evidence counts'
  );

  if (uniqueCables.length > 0) {
    reportProgress('Generating wire labels...');
    const labelSheetConfig = {
      ...DEFAULT_WIRE_LABEL_CONFIG,
      printerProfile: 'pdf-sheet' as const,
      presetId: 'pdf-letter-1x150',
      includeColorBar: true,
    };
    const labelDoc = createWireLabelSheetPdf(uniqueCables, metadata, labelSheetConfig);
    addPdf(
      '03_Labels/Wire_Labels.pdf',
      labelDoc,
      'labels',
      'Print-at-100% wrap-around wire label sheets (both cable ends)'
    );
    const printerCsv = generatePrinterCsvForConfig(uniqueCables, DEFAULT_WIRE_LABEL_CONFIG);
    addFile(
      '03_Labels/Wire_Labels_Panduit_LS8EQ.csv',
      printerCsv.content,
      'labels',
      'Panduit Easy-Mark Plus CSV for the PanTher LS8EQ handheld label printer'
    );
  }

  reportProgress('Generating as-built and location reports...');
  const asBuiltDoc = createAsBuiltReportPdf(sheets, metadata);
  addPdf(
    '04_Reports/AsBuilt_Commissioning_Report.pdf',
    asBuiltDoc,
    'reports',
    'Commissioning sign-off summary, cable variance, asset register, field tests and punch list'
  );

  const locationMapDoc = createLocationMapPdf({
    sheets,
    metadata,
    layout: metadata.physicalLayout,
    euroblockMode,
  });
  addPdf(
    '04_Reports/Location_Map_and_Routes.pdf',
    locationMapDoc,
    'reports',
    'Grouped location blocks, cross-location cable routes and length estimates'
  );

  reportProgress('Adding project file and manifest...');
  const validActiveSheetId =
    activeSheetId && sheets.some((s) => s.id === activeSheetId)
      ? activeSheetId
      : sheets[0]?.id || '';
  const projectFile = serializeProjectFile(metadata, sheets, validActiveSheetId, generatedAt);
  const revSlug = slugify(metadata.revision || 'Rev_A', 'Rev_A');
  addFile(
    `05_Project/${projectSlug}_${revSlug}.schemav.json`,
    projectFile,
    'project',
    'Editable SchemAV project file with sheets, metadata, layout and commissioning data'
  );

  const nowRevision = metadata.revision || '';

  const readme = buildHandoverReadme(metadata, {
    packageName: baseName,
    generatedAt,
    date,
    revision: nowRevision,
    contents: manifestFiles,
  });
  addFile('README.txt', readme, 'documentation', 'Package overview and contents');

  const manifest: HandoverManifest = {
    schemaVersion: 1,
    packageName: baseName,
    generatedAt,
    date,
    revision: nowRevision,
    project: {
      id: metadata.id,
      name: metadata.name,
      client: metadata.client || '',
      location: metadata.location || '',
      engineer: metadata.engineer || '',
      company: metadata.company || '',
    },
    summary: {
      sheetCount: sheets.length,
      deviceCount: sheets.reduce((sum, s) => sum + s.devices.length, 0),
      uniqueCableCount: uniqueCables.length,
      fileCount: manifestFiles.length,
      totalBytes: manifestFiles.reduce((sum, f) => sum + f.bytes, 0),
    },
    contents: manifestFiles,
  };
  const manifestText = JSON.stringify(manifest, null, 2);
  zip.file(`${baseName}/manifest.json`, manifestText);

  const arrayBuffer = await zip.generateAsync({
    type: 'arraybuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
  const blob = new Blob([arrayBuffer], { type: 'application/zip' });

  return {
    blob,
    filename,
    baseName,
    manifest,
    files: [...manifestFiles.map((f) => f.path), 'manifest.json'],
  };
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  if (typeof document === 'undefined') return;
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
