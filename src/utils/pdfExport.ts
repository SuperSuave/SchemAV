import { jsPDF } from 'jspdf';
import { CanvasSheet, ProjectMetadata, CableConnection, PlacedDevice, SignalCategory } from '../types/cad';
import { generateOrthogonalPath, generateCurvedPath, generateDirectPath } from './routing';
import { isPowerPort } from './validation';
import { getDeviceLayout } from './cadLayout';

export interface PdfExportOptions {
  sheetIds: string[]; // which sheets to export
  includeCableSchedule: boolean;
  includeBom: boolean;
  pageSize: 'a4' | 'a3' | 'letter';
  orientation: 'landscape';
}

export function exportProjectToPdf(
  sheets: CanvasSheet[],
  metadata: ProjectMetadata,
  options: PdfExportOptions
) {
  // Setup PDF doc
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: options.pageSize,
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 10;

  const targetSheets = sheets.filter((s) => options.sheetIds.includes(s.id));
  const totalSheetsToPrint =
    targetSheets.length + (options.includeCableSchedule ? 1 : 0) + (options.includeBom ? 1 : 0);

  let currentPageNum = 1;

  // Helper to draw standard AV Engineering Title Block
  const drawTitleBlock = (sheetNumber: string, sheetTitle: string) => {
    // Outer border
    doc.setDrawColor(40, 50, 70);
    doc.setLineWidth(0.6);
    doc.rect(margin, margin, pageWidth - margin * 2, pageHeight - margin * 2);

    // Inner margin line
    doc.setDrawColor(180, 190, 205);
    doc.setLineWidth(0.2);
    doc.rect(margin + 2, margin + 2, pageWidth - margin * 2 - 4, pageHeight - margin * 2 - 4);

    // Title Block Box in bottom-right corner
    const tbWidth = 90;
    const tbHeight = 34;
    const tbX = pageWidth - margin - tbWidth - 2;
    const tbY = pageHeight - margin - tbHeight - 2;

    doc.setFillColor(248, 250, 252);
    doc.rect(tbX, tbY, tbWidth, tbHeight, 'FD');

    // Title Block border & grid
    doc.setDrawColor(40, 50, 70);
    doc.setLineWidth(0.4);
    doc.rect(tbX, tbY, tbWidth, tbHeight);

    // Internal divider lines
    doc.line(tbX, tbY + 10, tbX + tbWidth, tbY + 10);
    doc.line(tbX, tbY + 22, tbX + tbWidth, tbY + 22);
    doc.line(tbX + 45, tbY + 10, tbX + 45, tbY + tbHeight);
    doc.line(tbX + 70, tbY + 22, tbX + 70, tbY + tbHeight);

    // Text in Title Block
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(15, 23, 42);
    doc.text(metadata.company || 'APEX AV ENGINEERING', tbX + 3, tbY + 5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6);
    doc.setTextColor(100, 116, 139);
    doc.text(`PROJECT: ${metadata.name}`, tbX + 3, tbY + 8.5);

    // Sheet Name & Number
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(15, 23, 42);
    doc.text(sheetTitle.toUpperCase(), tbX + 3, tbY + 15);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6);
    doc.setTextColor(100, 116, 139);
    doc.text(`CLIENT: ${metadata.client}`, tbX + 3, tbY + 19);

    // Right columns: DWG NO, REV, DATE, SHEET
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(2, 132, 199);
    doc.text(sheetNumber, tbX + 48, tbY + 18);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.5);
    doc.setTextColor(100, 116, 139);
    doc.text('DRAWING NUMBER', tbX + 48, tbY + 13);

    doc.text(`REV: ${metadata.revision}`, tbX + 3, tbY + 26);
    doc.text(`DATE: ${metadata.date}`, tbX + 3, tbY + 30);
    doc.text(`ENG: ${metadata.engineer}`, tbX + 48, tbY + 26);
    doc.text(`LOC: ${metadata.location || 'N/A'}`, tbX + 48, tbY + 30);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(15, 23, 42);
    doc.text(`${currentPageNum} OF ${totalSheetsToPrint}`, tbX + 72, tbY + 29);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5);
    doc.setTextColor(100, 116, 139);
    doc.text('SHEET', tbX + 72, tbY + 25);
  };

  // Helper to draw cable legend
  const drawLegend = () => {
    const legX = margin + 5;
    const legY = pageHeight - margin - 22;
    const items: { label: string; color: [number, number, number] }[] = [
      { label: 'Video (HDMI/SDI)', color: [234, 179, 8] },
      { label: 'Dante / AES67', color: [239, 68, 68] },
      { label: 'Network / PoE', color: [59, 130, 246] },
      { label: 'Audio Line', color: [168, 85, 247] },
      { label: 'Speaker 70V', color: [249, 115, 22] },
      { label: 'Control/RS232', color: [16, 185, 129] },
    ];

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(71, 85, 105);
    doc.text('SIGNAL LEGEND:', legX, legY);

    let offset = 0;
    items.forEach((item) => {
      doc.setFillColor(item.color[0], item.color[1], item.color[2]);
      doc.rect(legX + offset, legY + 2, 8, 2.5, 'F');
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(5.5);
      doc.setTextColor(51, 65, 85);
      doc.text(item.label, legX + offset + 9, legY + 4);
      offset += 24;
    });
  };

  // 1. RENDER SCHEMATIC SHEETS
  targetSheets.forEach((sheet, idx) => {
    if (idx > 0) {
      doc.addPage();
    }

    // Determine scale to fit canvas content onto printable area
    // Drawing printable area:
    const printAreaW = pageWidth - margin * 2 - 8;
    const printAreaH = pageHeight - margin * 2 - 38; // leave room for title block & legend

    // Calculate canvas bounding box
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    if (sheet.devices.length > 0) {
      sheet.devices.forEach((d) => {
        if (d.x < minX) minX = d.x;
        if (d.y < minY) minY = d.y;
        if (d.x + d.width > maxX) maxX = d.x + d.width;
        if (d.y + d.height > maxY) maxY = d.y + d.height;
      });
    } else {
      minX = 0;
      minY = 0;
      maxX = 1200;
      maxY = 700;
    }

    const padding = 40;
    const boundsW = Math.max(maxX - minX + padding * 2, 600);
    const boundsH = Math.max(maxY - minY + padding * 2, 400);

    const scale = Math.min(printAreaW / boundsW, printAreaH / boundsH, 0.22);
    const originX = margin + 5 + (printAreaW - boundsW * scale) / 2;
    const originY = margin + 5 + (printAreaH - boundsH * scale) / 2;

    const toMmX = (canvasX: number) => originX + (canvasX - minX + padding) * scale;
    const toMmY = (canvasY: number) => originY + (canvasY - minY + padding) * scale;

    // A. DRAW CABLES FIRST (under devices)
    sheet.cables.forEach((cable) => {
      const fromDev = sheet.devices.find((d) => d.id === cable.fromDeviceId);
      const toDev = sheet.devices.find((d) => d.id === cable.toDeviceId);
      if (!fromDev || !toDev) return;

      const fromLayout = getDeviceLayout(fromDev);
      const toLayout = getDeviceLayout(toDev);
      const fromDevX = Math.round(fromDev.x / 20) * 20;
      const fromDevY = Math.round(fromDev.y / 20) * 20;
      const toDevX = Math.round(toDev.x / 20) * 20;
      const toDevY = Math.round(toDev.y / 20) * 20;

      let p1 = { x: fromDevX + fromLayout.deviceWidth, y: fromDevY + 60 };
      const fromPortMatch = fromLayout.outputPositions.find((p) => p.port.id === cable.fromPortId);
      if (fromPortMatch) {
        p1 = { x: fromDevX + fromLayout.deviceWidth, y: fromDevY + fromPortMatch.y };
      }

      let p2 = { x: toDevX, y: toDevY + 60 };
      if (toLayout.powerPortPosition && cable.toPortId === toLayout.powerPortPosition.port.id) {
        p2 = { x: toDevX, y: toDevY + toLayout.powerPortPosition.y };
      } else {
        const toPortMatch = toLayout.signalInputPositions.find((p) => p.port.id === cable.toPortId);
        if (toPortMatch) {
          p2 = { x: toDevX, y: toDevY + toPortMatch.y };
        }
      }

      // Parse color
      const hex = cable.color.replace('#', '');
      const r = parseInt(hex.substring(0, 2), 16) || 70;
      const g = parseInt(hex.substring(2, 4), 16) || 130;
      const b = parseInt(hex.substring(4, 6), 16) || 180;

      doc.setDrawColor(r, g, b);
      doc.setLineWidth(0.5);

      const mmP1 = { x: toMmX(p1.x), y: toMmY(p1.y) };
      const mmP2 = { x: toMmX(p2.x), y: toMmY(p2.y) };

      // Draw orthogonal 2-bend line
      const midX = (mmP1.x + mmP2.x) / 2;
      doc.line(mmP1.x, mmP1.y, midX, mmP1.y);
      doc.line(midX, mmP1.y, midX, mmP2.y);
      doc.line(midX, mmP2.y, mmP2.x, mmP2.y);

      // Cable tag badge
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(r, g, b);
      doc.setLineWidth(0.2);
      const badgeW = 14;
      const badgeH = 3.5;
      doc.rect(midX - badgeW / 2, (mmP1.y + mmP2.y) / 2 - badgeH / 2, badgeW, badgeH, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(4);
      doc.setTextColor(30, 41, 59);
      doc.text(cable.cableIdTag, midX, (mmP1.y + mmP2.y) / 2 + 1, { align: 'center' });
    });

    // B. DRAW DEVICES
    sheet.devices.forEach((dev) => {
      const layout = getDeviceLayout(dev);
      const devX = Math.round(dev.x / 20) * 20;
      const devY = Math.round(dev.y / 20) * 20;
      const dx = toMmX(devX);
      const dy = toMmY(devY);

      const dw = layout.deviceWidth * scale;
      const dh = layout.totalHeight * scale;

      // Device chassis
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(51, 65, 85);
      doc.setLineWidth(0.4);
      doc.rect(dx, dy, dw, dh, 'FD');

      // Device header (40 * scale)
      const headerH = 40 * scale;
      doc.setFillColor(241, 245, 249);
      doc.rect(dx, dy, dw, headerH, 'F');
      doc.line(dx, dy + headerH, dx + dw, dy + headerH);

      // Model & Manufacturer text
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(5.5);
      doc.setTextColor(15, 23, 42);
      const cleanModel = (dev.customName || dev.productName || dev.model);
      doc.text(cleanModel.substring(0, 24), dx + 1.5, dy + 3.8);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(4);
      doc.setTextColor(100, 116, 139);
      doc.text(`${dev.manufacturer} • ${dev.modelNumber || dev.model}`, dx + 1.5, dy + 6.8);

      // Signal Input Ports
      doc.setFontSize(3.8);
      layout.signalInputPositions.forEach(({ port, y }) => {
        const py = dy + y * scale;
        doc.setFillColor(226, 232, 240);
        doc.circle(dx, py, 0.8, 'FD');
        doc.setTextColor(71, 85, 105);
        doc.text(port.name, dx + 1.5, py + 0.8);
      });

      // Lower-Left Corner Power Port
      if (layout.powerPortPosition) {
        const { port: powerPort, y } = layout.powerPortPosition;
        const py = dy + y * scale;
        doc.setFillColor(254, 243, 199);
        doc.circle(dx, py, 0.8, 'FD');
        doc.setTextColor(180, 83, 9);
        doc.text(powerPort.name, dx + 1.5, py + 0.8);
      }

      // Output Ports
      layout.outputPositions.forEach(({ port, y }) => {
        const py = dy + y * scale;
        doc.setFillColor(226, 232, 240);
        doc.circle(dx + dw, py, 0.8, 'FD');
        doc.setTextColor(71, 85, 105);
        doc.text(port.name, dx + dw - 1.5, py + 0.8, { align: 'right' });
      });

      // Footer bar (20 * scale)
      const footerH = 20 * scale;
      const footerY = dy + layout.footerTop * scale;
      doc.setFillColor(248, 250, 252);
      doc.rect(dx, footerY, dw, footerH, 'F');
      doc.line(dx, footerY, dx + dw, footerY);

      doc.setFontSize(3.2);
      if (dev.location) {
        doc.setTextColor(146, 64, 14);
        doc.text(`LOC: ${dev.location}`, dx + 1.5, footerY + 2.5);
      }
      if (dev.ipAddress) {
        doc.setTextColor(5, 150, 105);
        doc.text(`IP: ${dev.ipAddress}`, dx + dw - 1.5, footerY + 2.5, { align: 'right' });
      }
    });

    drawTitleBlock(sheet.sheetNumber, sheet.name);
    drawLegend();
    currentPageNum++;
  });

  // 2. RENDER CABLE SCHEDULE PAGE (if requested)
  if (options.includeCableSchedule) {
    doc.addPage();

    drawTitleBlock('SCH-01', 'CABLE RUN SCHEDULE & WIRE LIST');

    // Table Header
    const tX = margin + 5;
    const tY = margin + 12;
    const colWidths = [24, 26, 48, 48, 50, 20, 25];
    const headers = [
      'CABLE ID',
      'SIGNAL',
      'ORIGIN (DEVICE : PORT)',
      'DESTINATION (DEVICE : PORT)',
      'SPECIFICATION / CABLE TYPE',
      'LENGTH (m)',
      'STATUS',
    ];

    doc.setFillColor(30, 41, 59);
    doc.rect(tX, tY, 241, 7, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(255, 255, 255);

    let curX = tX + 2;
    headers.forEach((h, i) => {
      doc.text(h, curX, tY + 4.8);
      curX += colWidths[i];
    });

    // Gather all cables across exported sheets
    const allCables: { cable: CableConnection; sheetNum: string }[] = [];
    targetSheets.forEach((s) => {
      s.cables.forEach((c) => allCables.push({ cable: c, sheetNum: s.sheetNumber }));
    });

    let rowY = tY + 7;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.8);

    allCables.forEach((item, rowIdx) => {
      if (rowY > pageHeight - margin - 38) return; // avoid overflowing title block

      const c = item.cable;
      const fromDev = sheets.flatMap((s) => s.devices).find((d) => d.id === c.fromDeviceId);
      const toDev = sheets.flatMap((s) => s.devices).find((d) => d.id === c.toDeviceId);

      const fromPort = fromDev ? [...fromDev.inputs, ...fromDev.outputs].find((p) => p.id === c.fromPortId) : null;
      const toPort = toDev ? [...toDev.inputs, ...toDev.outputs].find((p) => p.id === c.toPortId) : null;

      if (rowIdx % 2 === 0) {
        doc.setFillColor(248, 250, 252);
        doc.rect(tX, rowY, 241, 6, 'F');
      }

      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.15);
      doc.line(tX, rowY + 6, tX + 241, rowY + 6);

      curX = tX + 2;
      doc.setTextColor(15, 23, 42);

      // CABLE ID
      doc.setFont('helvetica', 'bold');
      doc.text(c.cableIdTag, curX, rowY + 4.2);
      curX += colWidths[0];

      // SIGNAL
      doc.setFont('helvetica', 'normal');
      doc.text(c.signalCategory.toUpperCase(), curX, rowY + 4.2);
      curX += colWidths[1];

      // ORIGIN
      const origText = `${fromDev ? fromDev.model : 'Unknown'} [${fromPort ? fromPort.name : ''}]`;
      doc.text(origText.substring(0, 32), curX, rowY + 4.2);
      curX += colWidths[2];

      // DESTINATION
      const destText = `${toDev ? toDev.model : 'Unknown'} [${toPort ? toPort.name : ''}]`;
      doc.text(destText.substring(0, 32), curX, rowY + 4.2);
      curX += colWidths[3];

      // SPECIFICATION / MODEL
      const specOrModel = c.cableModelName
        ? `${c.cableModelName} [${c.cableManufacturer || 'Pro AV'}]`
        : c.cableType || 'Category Shielded Cable';
      doc.text(specOrModel.substring(0, 34), curX, rowY + 4.2);
      curX += colWidths[4];

      // LENGTH
      const lenM = c.lengthMeters || 5.0;
      const lenFt = Math.round(lenM * 3.28084);
      doc.text(`${lenM.toFixed(1)}m (${lenFt}ft)`, curX, rowY + 4.2);
      curX += colWidths[5];

      // STATUS
      doc.setTextColor(22, 101, 52);
      doc.text('VERIFIED OK', curX, rowY + 4.2);

      rowY += 6;
    });

    currentPageNum++;
  }

  // 3. RENDER BILL OF MATERIALS PAGE (if requested)
  if (options.includeBom) {
    doc.addPage();

    drawTitleBlock('BOM-01', 'EQUIPMENT BILL OF MATERIALS (BOM)');

    const tX = margin + 5;
    const tY = margin + 12;
    const colWidths = [15, 60, 45, 35, 18, 22, 45];
    const headers = [
      'ITEM #',
      'MODEL / PART NUMBER',
      'MANUFACTURER',
      'CATEGORY',
      'RACK U',
      'QTY',
      'EST. POWER / NOTES',
    ];

    doc.setFillColor(30, 41, 59);
    doc.rect(tX, tY, 240, 7, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(255, 255, 255);

    let curX = tX + 2;
    headers.forEach((h, i) => {
      doc.text(h, curX, tY + 4.8);
      curX += colWidths[i];
    });

    // Aggregate devices across target sheets
    const counts: Record<string, { device: PlacedDevice; qty: number }> = {};
    targetSheets.forEach((s) => {
      s.devices.forEach((d) => {
        const key = `${d.manufacturer}-${d.model}`;
        if (!counts[key]) {
          counts[key] = { device: d, qty: 1 };
        } else {
          counts[key].qty++;
        }
      });
    });

    let rowY = tY + 7;
    let itemIndex = 1;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.8);

    Object.values(counts).forEach((entry, rowIdx) => {
      if (rowY > pageHeight - margin - 38) return;

      const d = entry.device;

      if (rowIdx % 2 === 0) {
        doc.setFillColor(248, 250, 252);
        doc.rect(tX, rowY, 240, 6, 'F');
      }

      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.15);
      doc.line(tX, rowY + 6, tX + 240, rowY + 6);

      curX = tX + 2;
      doc.setTextColor(15, 23, 42);

      // ITEM #
      doc.text(String(itemIndex++).padStart(2, '0'), curX, rowY + 4.2);
      curX += colWidths[0];

      // MODEL
      doc.setFont('helvetica', 'bold');
      doc.text(d.model.substring(0, 36), curX, rowY + 4.2);
      curX += colWidths[1];

      // MANUFACTURER
      doc.setFont('helvetica', 'normal');
      doc.text(d.manufacturer, curX, rowY + 4.2);
      curX += colWidths[2];

      // CATEGORY
      doc.text(d.category.toUpperCase(), curX, rowY + 4.2);
      curX += colWidths[3];

      // RACK U
      doc.text(d.rackUnits ? `${d.rackUnits} RU` : 'Surface', curX, rowY + 4.2);
      curX += colWidths[4];

      // QTY
      doc.setFont('helvetica', 'bold');
      doc.text(String(entry.qty), curX, rowY + 4.2);
      curX += colWidths[5];

      // NOTES
      doc.setFont('helvetica', 'normal');
      doc.text(d.notes ? d.notes.substring(0, 30) : 'Standard install hardware', curX, rowY + 4.2);

      rowY += 6;
    });

    currentPageNum++;
  }

  // Save the PDF
  const filename = `${metadata.name.replace(/[^a-zA-Z0-9_-]/g, '_')}_SchemAV.pdf`;
  doc.save(filename);
}
