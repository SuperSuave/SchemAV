import JSZip from 'jszip';

export type XlsxCellFormat = 'number' | 'integer';

export interface XlsxCellObject {
  value: string | number | boolean | null | undefined;
  format?: XlsxCellFormat | 'currency';
  bold?: boolean;
}

export type XlsxCell = string | number | boolean | null | undefined | XlsxCellObject;

export interface XlsxColumn {
  width?: number;
}

export interface XlsxSheet {
  name: string;
  rows: XlsxCell[][];
  columns?: XlsxColumn[];
  /** Row index (0-based) styled as a header row. Defaults to 0. Set -1 for no header row. */
  headerRowIndex?: number;
  /** Freeze rows above the header row. Defaults to true when a header row exists. */
  freezeHeader?: boolean;
}

function escapeXml(value: string): string {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function columnLetter(index: number): string {
  let n = index + 1;
  let result = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    result = String.fromCharCode(65 + rem) + result;
    n = Math.floor((n - 1) / 26);
  }
  return result;
}

export function sanitizeXlsxSheetName(name: string, fallbackIndex: number): string {
  const cleaned = (name || '')
    .replace(/[\\/?*[\]:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 31);
  return cleaned || `Sheet${fallbackIndex + 1}`;
}

function normalizeCell(cell: XlsxCell): {
  value: string | number | boolean | null | undefined;
  format?: XlsxCellFormat | 'currency';
  bold?: boolean;
} {
  if (cell !== null && typeof cell === 'object') {
    return cell;
  }
  return { value: cell };
}

function styleIndexFor(
  normalized: ReturnType<typeof normalizeCell>,
  isHeader: boolean
): number {
  if (isHeader) return 1;
  if (normalized.format === 'currency') return normalized.bold ? 4 : 2;
  if (normalized.format === 'number' || normalized.format === 'integer') return 3;
  if (normalized.bold) return 5;
  return 0;
}

function buildWorksheetXml(sheet: XlsxSheet, sheetIndex: number): string {
  const headerRowIndex = sheet.headerRowIndex ?? 0;
  const freeze = sheet.freezeHeader ?? headerRowIndex >= 0;
  const rowsXml: string[] = [];

  sheet.rows.forEach((row, rowIndex) => {
    const cellXml: string[] = [];
    (row || []).forEach((rawCell, colIndex) => {
      const normalized = normalizeCell(rawCell);
      const ref = `${columnLetter(colIndex)}${rowIndex + 1}`;
      const style = styleIndexFor(normalized, rowIndex === headerRowIndex);
      const styleAttr = style > 0 ? ` s="${style}"` : '';
      const value = normalized.value;

      if (value === null || value === undefined || value === '') {
        cellXml.push(`<c r="${ref}"${styleAttr}/>`);
        return;
      }
      if (typeof value === 'number') {
        if (!Number.isFinite(value)) {
          cellXml.push(`<c r="${ref}"${styleAttr}/>`);
          return;
        }
        cellXml.push(`<c r="${ref}"${styleAttr}><v>${value}</v></c>`);
        return;
      }
      if (typeof value === 'boolean') {
        cellXml.push(`<c r="${ref}"${styleAttr} t="b"><v>${value ? 1 : 0}</v></c>`);
        return;
      }
      const text = String(value);
      const preserve = text !== text.trim() || text.includes('\n');
      cellXml.push(
        `<c r="${ref}"${styleAttr} t="inlineStr"><is><t${preserve ? ' xml:space="preserve"' : ''}>${escapeXml(text)}</t></is></c>`
      );
    });
    rowsXml.push(`<row r="${rowIndex + 1}">${cellXml.join('')}</row>`);
  });

  let colsXml = '';
  if (sheet.columns && sheet.columns.length > 0) {
    const cols = sheet.columns
      .map((col, idx) => {
        const width = col?.width;
        if (typeof width !== 'number' || !Number.isFinite(width) || width <= 0) return '';
        const clamped = Math.min(80, Math.max(6, width));
        return `<col min="${idx + 1}" max="${idx + 1}" width="${clamped}" customWidth="1"/>`;
      })
      .filter(Boolean);
    if (cols.length > 0) {
      colsXml = `<cols>${cols.join('')}</cols>`;
    }
  }

  let sheetViewXml = '<sheetViews><sheetView workbookViewId="0"/></sheetViews>';
  if (freeze && headerRowIndex >= 0) {
    const splitCount = headerRowIndex + 1;
    sheetViewXml = `<sheetViews><sheetView workbookViewId="0"><pane ySplit="${splitCount}" topLeftCell="A${splitCount + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`;
  }

  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    sheetViewXml +
    `<sheetFormatPr defaultRowHeight="15"/>` +
    colsXml +
    `<sheetData>${rowsXml.join('')}</sheetData>` +
    `</worksheet>`
  );
}

function buildStylesXml(): string {
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<fonts count="3">` +
    `<font><sz val="11"/><color theme="1"/><name val="Calibri"/><family val="2"/></font>` +
    `<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/><family val="2"/></font>` +
    `<font><b/><sz val="11"/><color theme="1"/><name val="Calibri"/><family val="2"/></font>` +
    `</fonts>` +
    `<fills count="3">` +
    `<fill><patternFill patternType="none"/></fill>` +
    `<fill><patternFill patternType="gray125"/></fill>` +
    `<fill><patternFill patternType="solid"><fgColor rgb="FF1E293B"/><bgColor indexed="64"/></patternFill></fill>` +
    `</fills>` +
    `<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>` +
    `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
    `<cellXfs count="6">` +
    `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>` +
    `<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center"/></xf>` +
    `<xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>` +
    `<xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>` +
    `<xf numFmtId="4" fontId="2" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>` +
    `<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>` +
    `</cellXfs>` +
    `<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>` +
    `</styleSheet>`
  );
}

function buildWorkbookXml(sheetNames: string[]): string {
  const sheets = sheetNames
    .map(
      (name, idx) =>
        `<sheet name="${escapeXml(name)}" sheetId="${idx + 1}" r:id="rId${idx + 1}"/>`
    )
    .join('');
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<sheets>${sheets}</sheets>` +
    `</workbook>`
  );
}

function buildWorkbookRelsXml(sheetCount: number): string {
  const rels: string[] = [];
  for (let i = 0; i < sheetCount; i += 1) {
    rels.push(
      `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`
    );
  }
  rels.push(
    `<Relationship Id="rId${sheetCount + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`
  );
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join('')}</Relationships>`
  );
}

function buildContentTypesXml(sheetCount: number): string {
  const overrides: string[] = [
    `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>`,
    `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>`,
  ];
  for (let i = 0; i < sheetCount; i += 1) {
    overrides.push(
      `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    );
  }
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    overrides.join('') +
    `</Types>`
  );
}

export async function buildXlsxArrayBuffer(sheets: XlsxSheet[]): Promise<ArrayBuffer> {
  const safeSheets = sheets.length > 0 ? sheets : [{ name: 'Sheet1', rows: [] }];
  const usedNames = new Set<string>();
  const normalizedSheets = safeSheets.map((sheet, idx) => {
    let base = sanitizeXlsxSheetName(sheet.name, idx);
    let name = base;
    let suffix = 2;
    while (usedNames.has(name.toLowerCase())) {
      const tail = ` (${suffix++})`;
      name = `${base.slice(0, 31 - tail.length)}${tail}`;
    }
    usedNames.add(name.toLowerCase());
    base = name;
    return { ...sheet, name: base };
  });

  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    buildContentTypesXml(normalizedSheets.length)
  );
  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
      `</Relationships>`
  );
  zip.file('xl/workbook.xml', buildWorkbookXml(normalizedSheets.map((s) => s.name)));
  zip.file('xl/_rels/workbook.xml.rels', buildWorkbookRelsXml(normalizedSheets.length));
  zip.file('xl/styles.xml', buildStylesXml());
  normalizedSheets.forEach((sheet, idx) => {
    zip.file(`xl/worksheets/sheet${idx + 1}.xml`, buildWorksheetXml(sheet, idx));
  });

  return zip.generateAsync({
    type: 'arraybuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
}

export async function buildXlsxBlob(sheets: XlsxSheet[]): Promise<Blob> {
  const buffer = await buildXlsxArrayBuffer(sheets);
  return new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}
