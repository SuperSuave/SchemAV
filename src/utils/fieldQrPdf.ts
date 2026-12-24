import { jsPDF } from 'jspdf';
import { encodeQr, qrToSvgString } from './qrCode';
import { FieldQrItem } from './fieldQr';
import { escapeCsvCell } from './wireLabels';

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Renders a QR code for a field link to a PNG data URL using an in-browser canvas. */
export function renderQrLinkToPngDataUrl(link: string, targetPixels = 320): string {
  const qr = encodeQr(link);
  const quietZone = 4;
  const totalModules = qr.size + quietZone * 2;
  const scale = Math.max(2, Math.floor(targetPixels / totalModules));
  const canvas = document.createElement('canvas');
  canvas.width = totalModules * scale;
  canvas.height = totalModules * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available for QR rendering.');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#000000';
  for (let y = 0; y < qr.size; y += 1) {
    for (let x = 0; x < qr.size; x += 1) {
      if (qr.modules[y][x]) {
        ctx.fillRect(
          (x + quietZone) * scale,
          (y + quietZone) * scale,
          scale,
          scale
        );
      }
    }
  }
  return canvas.toDataURL('image/png');
}

/**
 * Builds a UTF-8 BOM CSV of field QR labels for label-printer software such as
 * DYMO Connect or Brother P-Touch Editor (mail-merge / database import).
 */
export function generateFieldQrLabelCsv(items: FieldQrItem[]): string {
  const headers = ['Label', 'Kind', 'Sheet', 'Details', 'QR Link'];
  const rows = items.map((item) => [
    item.label,
    item.kind,
    item.sheetNumber,
    item.subtitle,
    item.link,
  ]);
  const body = [headers, ...rows]
    .map((row) => row.map((cell) => escapeCsvCell(String(cell ?? ''))).join(','))
    .join('\r\n');
  return `\uFEFF${body}`;
}

function truncateText(value: string, maxLength: number): string {
  const clean = (value || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLength) return clean;
  return `${clean.slice(0, Math.max(1, maxLength - 1))}…`;
}

/**
 * Builds a printable field QR label PDF: 2 columns × 4 labels per letter page.
 * Each label has a scannable QR code, asset/cable tag, route or model subtitle,
 * sheet, and commissioning status.
 */
export function buildFieldQrLabelPdf(items: FieldQrItem[], projectName: string): jsPDF {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'letter' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 12;
  const headerH = 12;
  const gap = 4;
  const cols = 2;
  const rows = 4;
  const labelW = (pageW - margin * 2 - gap * (cols - 1)) / cols;
  const labelH = (pageH - margin * 2 - headerH - gap * (rows - 1)) / rows;
  const perPage = cols * rows;
  const pageCount = Math.max(1, Math.ceil(items.length / perPage));

  for (let pageIndex = 0; pageIndex < pageCount; pageIndex += 1) {
    if (pageIndex > 0) doc.addPage('letter', 'portrait');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(15, 23, 42);
    doc.text(`SchemAV Field QR Labels — ${truncateText(projectName, 55)}`, margin, margin + 3);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Scan with a phone camera or the in-app scanner to open the item. Page ${pageIndex + 1} of ${pageCount}`,
      margin,
      margin + 8
    );
    doc.setDrawColor(203, 213, 225);
    doc.line(margin, margin + headerH - 2, pageW - margin, margin + headerH - 2);

    for (let slot = 0; slot < perPage; slot += 1) {
      const itemIndex = pageIndex * perPage + slot;
      const item = items[itemIndex];
      if (!item) break;
      const col = slot % cols;
      const row = Math.floor(slot / cols);
      const x = margin + col * (labelW + gap);
      const y = margin + headerH + row * (labelH + gap);

      doc.setDrawColor(148, 163, 184);
      doc.setLineWidth(0.25);
      doc.roundedRect(x, y, labelW, labelH, 2, 2, 'S');

      const qrSize = Math.min(34, labelH - 10);
      let qrRendered = false;
      try {
        const png = renderQrLinkToPngDataUrl(item.link, 420);
        doc.addImage(png, 'PNG', x + 3.5, y + (labelH - qrSize) / 2, qrSize, qrSize);
        qrRendered = true;
      } catch {
        doc.setFontSize(7);
        doc.setTextColor(180, 83, 9);
        doc.text('QR content too long', x + 4, y + labelH / 2);
      }

      const textX = qrRendered ? x + qrSize + 6 : x + 4;
      const textW = labelW - (qrRendered ? qrSize + 10 : 8);
      const kindLabel = item.kind === 'cable' ? 'CABLE' : 'DEVICE';
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7);
      doc.setTextColor(2, 132, 199);
      doc.text(`${kindLabel} · ${item.sheetNumber}`, textX, y + 7);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.setTextColor(15, 23, 42);
      doc.text(truncateText(item.label, 26), textX, y + 14.5);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(51, 65, 85);
      const subtitleLines = doc.splitTextToSize(item.subtitle, textW).slice(0, 3);
      doc.text(subtitleLines, textX, y + 20);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7);
      doc.setTextColor(100, 116, 139);
      doc.text(
        truncateText(`${item.sheetName}${item.evidenceCount > 0 ? ` · ${item.evidenceCount} evidence` : ''}`, 42),
        textX,
        y + labelH - 8
      );
      doc.text(`Status: ${item.status}`, textX, y + labelH - 4.5);
      if (!qrRendered) {
        doc.setFontSize(6);
        doc.setTextColor(100, 116, 139);
        doc.text(truncateText(item.compactLink, 60), textX, y + labelH - 12);
      }
    }
  }
  return doc;
}

/** Builds a standalone HTML label sheet for browser printing. */
export function buildFieldQrPrintHtml(items: FieldQrItem[], projectName: string): string {
  const labels = items
    .map((item) => {
      let qrSvg = '';
      try {
        qrSvg = buildQrSvg(item.link);
      } catch {
        qrSvg = '<div class="qr-error">QR content too long</div>';
      }
      const kind = item.kind === 'cable' ? 'CABLE' : 'DEVICE';
      return `<article class="label">
        <div class="qr">${qrSvg}</div>
        <div class="meta">
          <div class="kind">${escapeHtml(kind)} · ${escapeHtml(item.sheetNumber)}</div>
          <div class="tag">${escapeHtml(item.label)}</div>
          <div class="sub">${escapeHtml(item.subtitle)}</div>
          <div class="foot">${escapeHtml(item.sheetName)} · Status: ${escapeHtml(item.status)}${
            item.evidenceCount > 0 ? ` · ${item.evidenceCount} evidence` : ''
          }</div>
        </div>
      </article>`;
    })
    .join('');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>SchemAV Field QR Labels — ${escapeHtml(projectName)}</title>
<style>
  @page { size: letter portrait; margin: 10mm; }
  * { box-sizing: border-box; }
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif; margin: 0; color: #0f172a; }
  h1 { font-size: 14px; margin: 0 0 4px; }
  .hint { font-size: 10px; color: #64748b; margin-bottom: 10px; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 4mm; }
  .label { display: flex; align-items: center; gap: 3.5mm; border: 0.4mm solid #94a3b8; border-radius: 2mm; padding: 3mm; height: 62mm; break-inside: avoid; }
  .qr { width: 36mm; height: 36mm; flex: 0 0 36mm; }
  .qr svg { width: 100%; height: 100%; display: block; }
  .qr-error { font-size: 8px; color: #b45309; }
  .meta { min-width: 0; flex: 1; }
  .kind { font-size: 8px; font-weight: 700; color: #0284c7; letter-spacing: 0.04em; }
  .tag { font-size: 13px; font-weight: 700; margin: 1mm 0; word-break: break-word; }
  .sub { font-size: 8.5px; color: #334155; line-height: 1.3; word-break: break-word; }
  .foot { font-size: 8px; color: #64748b; margin-top: 2mm; }
  @media print { body { print-color-adjust: exact; } }
</style>
</head>
<body>
  <h1>SchemAV Field QR Labels — ${escapeHtml(projectName)}</h1>
  <div class="hint">Scan with a phone camera or the in-app scanner to open the item. Print at 100% scale.</div>
  <div class="grid">${labels}</div>
  <script>window.onload = function () { window.focus(); window.print(); };</script>
</body>
</html>`;
}

function buildQrSvg(link: string): string {
  return qrToSvgString(encodeQr(link), { size: 144, quietZone: 4 });
}
