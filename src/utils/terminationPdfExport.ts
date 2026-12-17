import { jsPDF } from 'jspdf';
import {
  COLLAR_COLOR_META,
  ProjectTerminationUsage,
  TerminationDetailSpec,
} from '../data/terminationDetails';
import { PdfSheetMetrics } from './pdfPageSizes';
import { prepareTerminationSvgForPdf } from './terminationSvgUtils';

/**
 * Rasterizes a standalone Blueprint SVG string into a crisp high-resolution PNG
 * data URL using an offscreen HTML5 canvas (browser environment only).
 */
async function rasterizeSvgToPngDataUrl(
  svgMarkup: string,
  widthPx = 1760,
  heightPx = 1000
): Promise<string | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return null;
  }

  return new Promise<string | null>((resolve) => {
    try {
      const blob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = widthPx;
          canvas.height = heightPx;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            URL.revokeObjectURL(url);
            resolve(null);
            return;
          }
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, widthPx, heightPx);
          ctx.drawImage(img, 0, 0, widthPx, heightPx);
          const pngDataUrl = canvas.toDataURL('image/png');
          URL.revokeObjectURL(url);
          resolve(pngDataUrl);
        } catch {
          URL.revokeObjectURL(url);
          resolve(null);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        resolve(null);
      };
      img.src = url;
    } catch {
      resolve(null);
    }
  });
}

/**
 * Pre-renders all actively used termination detail SVGs into high-res PNG data URLs
 * so exported PDFs match the exact on-screen curated CAD drawings 1-for-1.
 */
export async function prerenderTerminationDetailImages(
  usages: ProjectTerminationUsage[]
): Promise<Record<string, string>> {
  const images: Record<string, string> = {};
  if (typeof window === 'undefined' || usages.length === 0) return images;

  await Promise.all(
    usages.map(async (usage) => {
      const sampleTag = usage.cableTags.length === 1 ? usage.cableTags[0] : 'CABLE #';
      const svgMarkup = prepareTerminationSvgForPdf(usage.detail.id, sampleTag);
      if (!svgMarkup) return;
      const dataUrl = await rasterizeSvgToPngDataUrl(svgMarkup, 1760, 1000);
      if (dataUrl) {
        images[usage.detail.id] = dataUrl;
      }
    })
  );

  return images;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  const norm =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const r = parseInt(norm.substring(0, 2), 16);
  const g = parseInt(norm.substring(2, 4), 16);
  const b = parseInt(norm.substring(4, 6), 16);
  return [
    Number.isFinite(r) ? r : 30,
    Number.isFinite(g) ? g : 41,
    Number.isFinite(b) ? b : 59,
  ];
}

function getConductorRgb(code: string): [number, number, number] {
  const c = code.trim().toUpperCase();
  if (c === 'RED') return [220, 38, 38];
  if (c === 'BLK') return [15, 23, 42];
  if (c === 'WHT') return [148, 163, 184];
  if (c === 'GRN') return [22, 163, 74];
  if (c === 'GRN/WHT') return [74, 222, 128];
  if (c === 'BLU') return [37, 99, 235];
  if (c === 'BLU/WHT') return [96, 165, 250];
  if (c === 'ORG') return [234, 88, 12];
  if (c === 'ORG/WHT') return [251, 146, 60];
  if (c === 'BRN') return [120, 53, 15];
  if (c === 'BRN/WHT') return [180, 83, 9];
  if (c === 'SH') return [100, 116, 139];
  return [71, 85, 105];
}

export function getTerminationGridLayout(isLandscape: boolean): {
  cols: number;
  rows: number;
  slotsPerPage: number;
} {
  if (isLandscape) {
    return { cols: 3, rows: 3, slotsPerPage: 9 };
  }
  return { cols: 2, rows: 4, slotsPerPage: 8 };
}

/**
 * Computes exact number of Termination Detail pages (including 1 Legend cell on page 1).
 */
export function computeTerminationDetailPageCount(
  usageCount: number,
  isLandscape: boolean
): number {
  if (usageCount <= 0) return 0;
  const { slotsPerPage } = getTerminationGridLayout(isLandscape);
  const totalSlotsNeeded = usageCount + 1; // +1 for Workmanship Legend box on TD-01
  return Math.max(1, Math.ceil(totalSlotsNeeded / slotsPerPage));
}

function fitText(text: string, maxWidthMm: number, fontSizePt: number): string {
  const avgCharMm = fontSizePt * 0.19;
  const maxChars = Math.max(5, Math.floor(maxWidthMm / avgCharMm));
  return text.length > maxChars ? `${text.substring(0, maxChars - 1)}…` : text;
}

function drawLegendCell(
  doc: jsPDF,
  x: number,
  y: number,
  w: number,
  h: number
) {
  const s = Math.min(w / 85, h / 54);
  const lw = Math.max(0.18, 0.28 * s);

  // Outer Legend Border (bold double-frame feel matching C-01 Legend)
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(lw * 1.4);
  doc.rect(x, y, w, h, 'FD');

  // Header strip
  doc.setFillColor(241, 245, 249);
  doc.rect(x, y, w, 6.2 * s, 'F');
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(lw);
  doc.line(x, y + 6.2 * s, x + w, y + 6.2 * s);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(Math.max(5.5, 6.5 * s));
  doc.setTextColor(15, 23, 42);
  doc.text('TERMINATION WORKMANSHIP LEGEND', x + w / 2, y + 4.2 * s, {
    align: 'center',
  });

  // Diagram center coordinates
  const cy = y + h * 0.48;
  const leftX = x + w * 0.12;
  const bareLen = w * 0.09;
  const insLen = w * 0.14;
  const collarLen = w * 0.08;
  const jacketStartX = leftX + bareLen + insLen + collarLen;
  const labelStartX = jacketStartX + w * 0.06;
  const labelW = w * 0.28;
  const cableEndX = x + w * 0.9;

  // Bare wires (top hot, mid shield, bottom cold)
  const wireOffsets = [-4.2 * s, 0, 4.2 * s];
  const wireColors: [number, number, number][] = [
    [220, 38, 38],
    [100, 116, 139],
    [15, 23, 42],
  ];

  wireOffsets.forEach((dy, i) => {
    const wy = cy + dy;
    // Bare copper tip (1/8")
    doc.setDrawColor(180, 83, 9);
    doc.setLineWidth(lw * 1.1);
    doc.line(leftX, wy, leftX + bareLen, wy);

    // Insulated conductor / clear shrink on shield
    if (i === 1) {
      doc.setFillColor(226, 232, 240);
      doc.setDrawColor(71, 85, 105);
      doc.setLineWidth(lw * 0.7);
      doc.rect(leftX + bareLen, wy - 1.2 * s, insLen, 2.4 * s, 'FD');
    } else {
      doc.setDrawColor(wireColors[i][0], wireColors[i][1], wireColors[i][2]);
      doc.setLineWidth(lw * 1.8);
      doc.line(leftX + bareLen, wy, leftX + bareLen + insLen, wy);
    }
  });

  // Colored Heat Shrink Collar Tubing (1/4")
  doc.setFillColor(2, 132, 199);
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(lw);
  doc.rect(
    leftX + bareLen + insLen,
    cy - 5.2 * s,
    collarLen,
    10.4 * s,
    'FD'
  );

  // Outer cable jacket
  doc.setFillColor(203, 213, 225);
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(lw);
  doc.rect(jacketStartX, cy - 4.4 * s, cableEndX - jacketStartX, 8.8 * s, 'FD');

  // Repeating self-laminating wire label (1")
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(lw * 0.9);
  doc.rect(labelStartX, cy - 4.1 * s, labelW, 8.2 * s, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(Math.max(4.2, 4.6 * s));
  doc.setTextColor(15, 23, 42);
  doc.text('CABLE #', labelStartX + labelW / 2, cy - 0.8 * s, { align: 'center' });
  doc.text('CABLE #', labelStartX + labelW / 2, cy + 2.8 * s, { align: 'center' });

  // Dimension ticks & concise callout labels
  doc.setDrawColor(71, 85, 105);
  doc.setLineWidth(lw * 0.65);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(Math.max(4.0, 4.3 * s));
  doc.setTextColor(30, 41, 59);

  // 3/16" bare callout
  const dimY1 = cy + 9.2 * s;
  doc.line(leftX, cy + 5 * s, leftX, dimY1);
  doc.line(leftX + bareLen, cy + 5 * s, leftX + bareLen, dimY1);
  doc.line(leftX, dimY1 - 1 * s, leftX + bareLen, dimY1 - 1 * s);
  doc.text('3/16"', leftX + bareLen / 2, dimY1 + 2.6 * s, { align: 'center' });

  // Clear shrink callout
  const clearMidX = leftX + bareLen + insLen * 0.5;
  doc.line(clearMidX, cy - 1.4 * s, clearMidX, cy - 10.5 * s);
  doc.text('CLEAR SHRINK', clearMidX, cy - 11.4 * s, { align: 'center' });

  // Collar callout
  const collarMidX = leftX + bareLen + insLen + collarLen / 2;
  doc.line(collarMidX, cy - 5.4 * s, collarMidX + 4 * s, cy - 8.5 * s);
  doc.text('1/4" OVERHANG · 1" COLLAR', collarMidX + 5 * s, cy - 8.5 * s);

  // Label callout
  const labelMidX = labelStartX + labelW / 2;
  doc.line(labelMidX, cy + 4.4 * s, labelMidX, dimY1);
  doc.text('1/4" GAP · REPEATING LABEL', labelMidX, dimY1 + 2.6 * s, {
    align: 'center',
  });

  // Bottom color standard key bar
  const footerY = y + h - 8.2 * s;
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(lw * 0.7);
  doc.line(x + 2 * s, footerY, x + w - 2 * s, footerY);

  const keyItems: { label: string; rgb: [number, number, number] }[] = [
    { label: 'BLU: ALL AUDIO', rgb: [29, 111, 226] },
    { label: 'PUR: CONTROL', rgb: [123, 44, 191] },
    { label: '3:1 BLK: RJ45', rgb: [15, 23, 42] },
  ];
  const itemW = (w - 4 * s) / keyItems.length;
  keyItems.forEach((item, idx) => {
    const ix = x + 2.5 * s + idx * itemW;
    const iy = footerY + 2.5 * s;
    doc.setFillColor(item.rgb[0], item.rgb[1], item.rgb[2]);
    doc.rect(ix, iy, 2.4 * s, 2.4 * s, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(Math.max(3.8, 4.1 * s));
    doc.setTextColor(15, 23, 42);
    doc.text(item.label, ix + 3.2 * s, iy + 2.0 * s);
  });
}

function drawDetailVectorGeometry(
  doc: jsPDF,
  detail: TerminationDetailSpec,
  bx: number,
  by: number,
  bw: number,
  bh: number,
  sampleCableTag: string
) {
  const s = Math.min(bw / 82, bh / 36);
  const lw = Math.max(0.16, 0.24 * s);
  const collarMeta = COLLAR_COLOR_META[detail.collarColor];
  const collarRgb = hexToRgb(collarMeta.hex);

  const labelText = sampleCableTag.length > 14 ? sampleCableTag.substring(0, 14) : sampleCableTag;

  // 1. PHOENIX / CAPTIVE SCREW TERMINALS
  if (detail.geometry === 'phoenix') {
    const pinCount = detail.pins.length;
    const blockW = 8.5 * s;
    const rowStep = Math.min(5.2 * s, (bh - 5 * s) / Math.max(2, pinCount));
    const blockH = pinCount * rowStep + 2.4 * s;
    const blockX = bx + bw * 0.14;
    const blockY = by + (bh - blockH) / 2;

    // Captive screw block body
    doc.setFillColor(241, 245, 249);
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(lw * 1.1);
    doc.rect(blockX, blockY, blockW, blockH, 'FD');

    const collarX = bx + bw * 0.52;
    const collarW = 4.2 * s;
    const jacketX = collarX + collarW;
    const jacketEndX = bx + bw * 0.94;
    const labelX = jacketX + 2.5 * s;
    const labelW = Math.max(12 * s, jacketEndX - labelX - 2.5 * s);

    // Cable jacket(s) & collars (supports dual-jacket stereo/relay)
    const groups = detail.dualCable ? [0, 1] : [0];
    const groupCenterYs = detail.dualCable
      ? [by + bh * 0.3, by + bh * 0.7]
      : [by + bh * 0.5];

    groups.forEach((gIdx) => {
      const gy = groupCenterYs[gIdx];
      const jH = detail.dualCable ? 5.6 * s : 7.0 * s;

      // Colored collar
      doc.setFillColor(collarRgb[0], collarRgb[1], collarRgb[2]);
      doc.setDrawColor(15, 23, 42);
      doc.setLineWidth(lw * 0.9);
      doc.rect(collarX, gy - jH / 2 - 0.6 * s, collarW, jH + 1.2 * s, 'FD');

      // Jacket
      doc.setFillColor(203, 213, 225);
      doc.rect(jacketX, gy - jH / 2, jacketEndX - jacketX, jH, 'FD');

      // Wire Label
      doc.setFillColor(255, 255, 255);
      doc.rect(labelX, gy - jH / 2 + 0.5 * s, labelW, jH - 1.0 * s, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(Math.max(3.6, 4.0 * s));
      doc.setTextColor(15, 23, 42);
      doc.text(labelText, labelX + labelW / 2, gy + 1.1 * s, { align: 'center' });
    });

    // Individual screw terminals & conductors
    detail.pins.forEach((pin, idx) => {
      const py = blockY + 1.2 * s + (idx + 0.5) * rowStep;
      const screwR = Math.min(1.8 * s, rowStep * 0.36);

      // Terminal label left of block
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(Math.max(3.8, 4.2 * s));
      doc.setTextColor(15, 23, 42);
      const shortTerm = pin.terminal.split(' ')[0].substring(0, 5);
      doc.text(shortTerm, blockX - 1.5 * s, py + 1.1 * s, { align: 'right' });

      // Captive screw circle + diagonal slot
      doc.setFillColor(226, 232, 240);
      doc.setDrawColor(15, 23, 42);
      doc.setLineWidth(lw * 0.8);
      doc.circle(blockX + blockW / 2, py, screwR, 'FD');
      doc.line(
        blockX + blockW / 2 - screwR * 0.6,
        py - screwR * 0.6,
        blockX + blockW / 2 + screwR * 0.6,
        py + screwR * 0.6
      );

      // Conductor path to collar
      const gIdx = detail.dualCable ? (pin.cableGroup ?? (idx < Math.ceil(pinCount / 2) ? 0 : 1)) : 0;
      const targetY = groupCenterYs[gIdx];
      const wireStartX = blockX + blockW;

      if (pin.liftedShield) {
        // Folded back shield + wire tie
        doc.setDrawColor(100, 116, 139);
        doc.setLineWidth(lw * 0.9);
        doc.line(collarX, targetY + 2.8 * s, jacketX + 5 * s, targetY + 4.4 * s);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(Math.max(3.4, 3.6 * s));
        doc.setTextColor(71, 85, 105);
        doc.text('N/C (LIFTED)', wireStartX + 1.4 * s, py + 1.0 * s);
      } else if (pin.isNc) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(Math.max(3.4, 3.6 * s));
        doc.setTextColor(100, 116, 139);
        doc.text('N/C', wireStartX + 1.4 * s, py + 1.0 * s);
      } else if (pin.jumperToIndex !== undefined) {
        const destY = blockY + 1.2 * s + (pin.jumperToIndex + 0.5) * rowStep;
        doc.setDrawColor(100, 116, 139);
        doc.setLineWidth(lw * 1.2);
        const loopX = wireStartX + 4.5 * s;
        doc.line(wireStartX, py, loopX, py);
        doc.line(loopX, py, loopX, destY);
        doc.line(loopX, destY, wireStartX, destY);
      } else {
        const rgb = getConductorRgb(pin.wireColor);
        doc.setDrawColor(rgb[0], rgb[1], rgb[2]);
        doc.setLineWidth(pin.isShield ? lw * 1.1 : lw * 1.5);
        const midX = wireStartX + (collarX - wireStartX) * 0.55;
        doc.line(wireStartX, py, midX, py);
        doc.line(midX, py, collarX, targetY);

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(Math.max(3.3, 3.6 * s));
        doc.setTextColor(rgb[0], rgb[1], rgb[2]);
        doc.text(pin.wireColor.substring(0, 6), wireStartX + 1.2 * s, py - 0.7 * s);
      }
    });
    return;
  }

  // 2. TRS / TS / RCA PLUGS
  if (detail.geometry === 'trs' || detail.geometry === 'ts' || detail.geometry === 'rca') {
    const cy = by + bh * 0.5;
    const plugX = bx + bw * 0.08;
    const plugW = bw * 0.28;
    const bodyH = 7.4 * s;

    // Plug tip & shaft
    doc.setFillColor(226, 232, 240);
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(lw);
    doc.rect(plugX, cy - 2.0 * s, plugW * 0.55, 4.0 * s, 'FD');
    if (detail.geometry === 'trs') {
      // Insulator rings
      doc.setFillColor(15, 23, 42);
      doc.rect(plugX + plugW * 0.16, cy - 2.0 * s, 1.0 * s, 4.0 * s, 'F');
      doc.rect(plugX + plugW * 0.34, cy - 2.0 * s, 1.0 * s, 4.0 * s, 'F');
    } else if (detail.geometry === 'ts') {
      doc.setFillColor(15, 23, 42);
      doc.rect(plugX + plugW * 0.22, cy - 2.0 * s, 1.0 * s, 4.0 * s, 'F');
    }

    // Connector barrel
    doc.setFillColor(241, 245, 249);
    doc.rect(plugX + plugW * 0.55, cy - bodyH / 2, plugW * 0.45, bodyH, 'FD');

    const wireStartX = plugX + plugW;
    const collarX = bx + bw * 0.56;
    const collarW = 4.2 * s;
    const jacketX = collarX + collarW;
    const jacketEndX = bx + bw * 0.94;
    const labelX = jacketX + 2.2 * s;
    const labelW = Math.max(12 * s, jacketEndX - labelX - 2.2 * s);

    // Collar + Jacket + Label
    doc.setFillColor(collarRgb[0], collarRgb[1], collarRgb[2]);
    doc.setDrawColor(15, 23, 42);
    doc.rect(collarX, cy - 3.6 * s, collarW, 7.2 * s, 'FD');
    doc.setFillColor(203, 213, 225);
    doc.rect(jacketX, cy - 3.0 * s, jacketEndX - jacketX, 6.0 * s, 'FD');
    doc.setFillColor(255, 255, 255);
    doc.rect(labelX, cy - 2.6 * s, labelW, 5.2 * s, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(Math.max(3.6, 4.0 * s));
    doc.setTextColor(15, 23, 42);
    doc.text(labelText, labelX + labelW / 2, cy + 1.0 * s, { align: 'center' });

    // Conductor lines
    detail.pins.forEach((pin, idx) => {
      const offset =
        detail.pins.length === 2
          ? idx === 0
            ? -2.8 * s
            : 2.8 * s
          : (idx - 1) * 3.2 * s;
      const py = cy + offset;
      const rgb = getConductorRgb(pin.wireColor);
      if (pin.liftedShield) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(Math.max(3.3, 3.6 * s));
        doc.setTextColor(71, 85, 105);
        doc.text('SHIELD LIFTED', wireStartX + 1.5 * s, py + 1.2 * s);
      } else {
        doc.setDrawColor(rgb[0], rgb[1], rgb[2]);
        doc.setLineWidth(lw * 1.4);
        doc.line(wireStartX, py, collarX, cy + offset * 0.45);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(Math.max(3.3, 3.6 * s));
        doc.setTextColor(rgb[0], rgb[1], rgb[2]);
        doc.text(pin.terminal, wireStartX + 1.2 * s, py - 0.6 * s);
      }
    });
    return;
  }

  // 3. 3-PIN XLR MALE / FEMALE
  if (detail.geometry === 'xlr-m' || detail.geometry === 'xlr-f') {
    const cy = by + bh * 0.5;
    const faceCx = bx + bw * 0.19;
    const faceR = Math.min(8.2 * s, bh * 0.34);

    // Circular XLR front face
    doc.setFillColor(241, 245, 249);
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(lw * 1.1);
    doc.circle(faceCx, cy, faceR, 'FD');

    const isFemale = detail.geometry === 'xlr-f';
    const pinPositions = isFemale
      ? [
          { num: '1', px: faceCx - faceR * 0.42, py: cy - faceR * 0.25 },
          { num: '2', px: faceCx + faceR * 0.42, py: cy - faceR * 0.25 },
          { num: '3', px: faceCx, py: cy + faceR * 0.42 },
        ]
      : [
          { num: '2', px: faceCx - faceR * 0.42, py: cy - faceR * 0.25 },
          { num: '1', px: faceCx + faceR * 0.42, py: cy - faceR * 0.25 },
          { num: '3', px: faceCx, py: cy + faceR * 0.42 },
        ];

    pinPositions.forEach((pp) => {
      doc.setFillColor(isFemale ? 15 : 226, isFemale ? 23 : 232, isFemale ? 42 : 240);
      doc.circle(pp.px, pp.py, 1.3 * s, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(Math.max(3.4, 3.8 * s));
      doc.setTextColor(15, 23, 42);
      doc.text(pp.num, pp.px, pp.py - 1.8 * s, { align: 'center' });
    });

    // Cable assembly on right
    const collarX = bx + bw * 0.56;
    const collarW = 4.2 * s;
    const jacketX = collarX + collarW;
    const jacketEndX = bx + bw * 0.94;
    const labelX = jacketX + 2.2 * s;
    const labelW = Math.max(12 * s, jacketEndX - labelX - 2.2 * s);

    doc.setFillColor(collarRgb[0], collarRgb[1], collarRgb[2]);
    doc.setDrawColor(15, 23, 42);
    doc.rect(collarX, cy - 3.6 * s, collarW, 7.2 * s, 'FD');
    doc.setFillColor(203, 213, 225);
    doc.rect(jacketX, cy - 3.0 * s, jacketEndX - jacketX, 6.0 * s, 'FD');
    doc.setFillColor(255, 255, 255);
    doc.rect(labelX, cy - 2.6 * s, labelW, 5.2 * s, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(Math.max(3.6, 4.0 * s));
    doc.setTextColor(15, 23, 42);
    doc.text(labelText, labelX + labelW / 2, cy + 1.0 * s, { align: 'center' });

    // Pinout callout lines between XLR face and collar
    const leadStartX = faceCx + faceR + 2 * s;
    detail.pins.forEach((pin, idx) => {
      const py = cy + (idx - 1) * 4.6 * s;
      const rgb = getConductorRgb(pin.wireColor);
      if (pin.liftedShield) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(Math.max(3.2, 3.4 * s));
        doc.setTextColor(71, 85, 105);
        doc.text('P1: LEAVE LOOSE', leadStartX, py + 1.0 * s);
      } else {
        doc.setDrawColor(rgb[0], rgb[1], rgb[2]);
        doc.setLineWidth(lw * 1.4);
        doc.line(leadStartX, py, collarX, cy + (idx - 1) * 1.4 * s);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(Math.max(3.2, 3.5 * s));
        doc.setTextColor(rgb[0], rgb[1], rgb[2]);
        doc.text(`${pin.terminal.replace('PIN ', 'P')}: ${pin.wireColor}`, leadStartX, py - 0.8 * s);
      }
    });
    return;
  }

  // 4. DB9 RS-232
  if (detail.geometry === 'db9') {
    const cy = by + bh * 0.5;
    const shellW = 11 * s;
    const shellH = 16 * s;
    const mX = bx + bw * 0.08;
    const fX = mX + shellW + 3.5 * s;

    [
      { x: mX, label: 'MALE' },
      { x: fX, label: 'FEMALE' },
    ].forEach((sh) => {
      doc.setFillColor(241, 245, 249);
      doc.setDrawColor(15, 23, 42);
      doc.setLineWidth(lw);
      doc.rect(sh.x, cy - shellH / 2, shellW, shellH, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(Math.max(3.3, 3.5 * s));
      doc.setTextColor(15, 23, 42);
      doc.text(sh.label, sh.x + shellW / 2, cy - shellH / 2 - 1.2 * s, { align: 'center' });
      // 5 pins left col, 4 pins right col
      for (let i = 0; i < 5; i++) {
        doc.circle(sh.x + shellW * 0.34, cy - shellH * 0.32 + i * (shellH * 0.16), 0.75 * s, 'S');
      }
      for (let i = 0; i < 4; i++) {
        doc.circle(sh.x + shellW * 0.66, cy - shellH * 0.24 + i * (shellH * 0.16), 0.75 * s, 'S');
      }
    });

    const collarX = bx + bw * 0.62;
    const collarW = 4.0 * s;
    const jacketX = collarX + collarW;
    const jacketEndX = bx + bw * 0.94;
    const labelX = jacketX + 1.8 * s;
    const labelW = Math.max(10 * s, jacketEndX - labelX - 1.8 * s);

    doc.setFillColor(collarRgb[0], collarRgb[1], collarRgb[2]);
    doc.setDrawColor(15, 23, 42);
    doc.rect(collarX, cy - 3.4 * s, collarW, 6.8 * s, 'FD');
    doc.setFillColor(203, 213, 225);
    doc.rect(jacketX, cy - 2.8 * s, jacketEndX - jacketX, 5.6 * s, 'FD');
    doc.setFillColor(255, 255, 255);
    doc.rect(labelX, cy - 2.4 * s, labelW, 4.8 * s, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(Math.max(3.4, 3.8 * s));
    doc.setTextColor(15, 23, 42);
    doc.text(labelText, labelX + labelW / 2, cy + 1.0 * s, { align: 'center' });

    const leadX = fX + shellW + 2.5 * s;
    const db9Labels = ['P2 RX (RED)', 'P3 TX (BLK)', 'P5 GND (SH)'];
    const db9Rgbs: [number, number, number][] = [
      [220, 38, 38],
      [15, 23, 42],
      [100, 116, 139],
    ];
    db9Labels.forEach((lbl, idx) => {
      const py = cy + (idx - 1) * 4.8 * s;
      doc.setDrawColor(db9Rgbs[idx][0], db9Rgbs[idx][1], db9Rgbs[idx][2]);
      doc.setLineWidth(lw * 1.3);
      doc.line(leadX, py, collarX, cy + (idx - 1) * 1.2 * s);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(Math.max(3.2, 3.5 * s));
      doc.setTextColor(db9Rgbs[idx][0], db9Rgbs[idx][1], db9Rgbs[idx][2]);
      doc.text(lbl, leadX, py - 0.8 * s);
    });
    return;
  }

  // 5. RJ45 PLUG & KEYSTONE (568B / SHIELDED XTP-DTP)
  const cy = by + bh * 0.5;
  const connX = bx + bw * 0.34;
  const connW = 14 * s;
  const connH = 12 * s;

  // T568B 8-pin color legend on the left
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(Math.max(3.1, 3.3 * s));
  detail.pins.forEach((pin, idx) => {
    const py = by + 3.2 * s + idx * ((bh - 5 * s) / 8);
    const rgb = getConductorRgb(pin.wireColor);
    doc.setFillColor(rgb[0], rgb[1], rgb[2]);
    doc.rect(bx + 2 * s, py - 1.6 * s, 2.0 * s, 2.0 * s, 'F');
    doc.setTextColor(15, 23, 42);
    doc.text(pin.wireLabel.substring(0, 13), bx + 4.8 * s, py);
  });

  // RJ45 Plug or Keystone body
  doc.setFillColor(detail.isShieldedRj45 ? 203 : 241, detail.isShieldedRj45 ? 213 : 245, detail.isShieldedRj45 ? 225 : 249);
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(lw * 1.1);
  doc.rect(connX, cy - connH / 2, connW, connH, 'FD');

  // 8 gold contacts inside plug/keystone
  for (let i = 0; i < 8; i++) {
    const cyPin = cy - connH * 0.38 + i * (connH * 0.11);
    doc.setDrawColor(217, 119, 6);
    doc.setLineWidth(lw * 0.9);
    doc.line(connX + 1.5 * s, cyPin, connX + 5.5 * s, cyPin);
  }

  // Strain relief / grounding tie + Jacket + Label
  const strainX = connX + connW;
  const strainW = 6.5 * s;
  const jacketX = strainX + strainW;
  const jacketEndX = bx + bw * 0.96;
  const labelX = jacketX + 1.5 * s;
  const labelW = Math.max(10 * s, jacketEndX - labelX - 1.5 * s);

  doc.setFillColor(15, 23, 42);
  doc.rect(strainX, cy - 3.6 * s, strainW, 7.2 * s, 'FD');
  doc.setFillColor(203, 213, 225);
  doc.setDrawColor(15, 23, 42);
  doc.rect(jacketX, cy - 3.0 * s, jacketEndX - jacketX, 6.0 * s, 'FD');
  doc.setFillColor(255, 255, 255);
  doc.rect(labelX, cy - 2.6 * s, labelW, 5.2 * s, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(Math.max(3.4, 3.8 * s));
  doc.setTextColor(15, 23, 42);
  doc.text(labelText, labelX + labelW / 2, cy + 1.0 * s, { align: 'center' });

  // Shielded XTP/DTP note above connector
  if (detail.isShieldedRj45) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(Math.max(3.2, 3.4 * s));
    doc.setTextColor(2, 132, 199);
    const shieldNote =
      detail.geometry === 'rj45-keystone'
        ? 'FOLD BRAID OVER JACKET & BOND TIE'
        : 'FOLD DRAIN BACK & CRIMP WING TIPS';
    doc.text(shieldNote, connX + connW / 2, cy - connH / 2 - 1.8 * s, { align: 'center' });
  }
}

function drawDetailCardCell(
  doc: jsPDF,
  usage: ProjectTerminationUsage,
  x: number,
  y: number,
  w: number,
  h: number,
  preRenderedPngDataUrl?: string
) {
  const { detail, cableTags } = usage;
  const s = Math.min(w / 85, h / 54);
  const lw = Math.max(0.16, 0.24 * s);

  if (preRenderedPngDataUrl) {
    // Outer CAD Detail Box
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(lw * 1.1);
    doc.rect(x, y, w, h, 'FD');

    // Reserve concise bottom strip for project cable IDs
    const cableStripH = 4.6 * s;
    const pad = 0.8 * s;
    const availW = Math.max(10, w - pad * 2);
    const availH = Math.max(10, h - cableStripH - pad * 2);
    const svgAspect = 880 / 500;
    let imgW = availW;
    let imgH = imgW / svgAspect;
    if (imgH > availH) {
      imgH = availH;
      imgW = imgH * svgAspect;
    }
    const imgX = x + (w - imgW) / 2;
    const imgY = y + pad + (availH - imgH) / 2;

    doc.addImage(preRenderedPngDataUrl, 'PNG', imgX, imgY, imgW, imgH, undefined, 'FAST');

    // Matching Project Cable IDs line beneath the curated SVG card
    const maxShow = 4;
    const shown = cableTags.slice(0, maxShow).join(', ');
    const suffix = cableTags.length > maxShow ? ` (+${cableTags.length - maxShow} more)` : '';
    const cablesText = `USED ON (${cableTags.length}): ${shown}${suffix}`;
    const cableFontPt = Math.max(3.6, 3.9 * s);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(cableFontPt);
    doc.setTextColor(71, 85, 105);
    doc.text(fitText(cablesText, w - 4 * s, cableFontPt), x + 2 * s, y + h - 1.5 * s);
    return;
  }

  // Outer CAD Detail Box
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(lw * 1.1);
  doc.rect(x, y, w, h, 'FD');

  // Top quiet metadata line (Collar spec + Strip spec)
  const collarMeta = COLLAR_COLOR_META[detail.collarColor];
  const collarRgb = hexToRgb(collarMeta.hex);
  const topPad = 2.4 * s;
  doc.setFillColor(collarRgb[0], collarRgb[1], collarRgb[2]);
  doc.rect(x + topPad, y + 2.0 * s, 2.2 * s, 2.2 * s, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(Math.max(3.6, 3.9 * s));
  doc.setTextColor(51, 65, 85);
  doc.text(
    fitText(
      `${collarMeta.shortLabel.toUpperCase()} · STRIP ${detail.stripSpecs.jacketStrip || detail.stripSpecs.bareConductor}`,
      w - 18 * s,
      Math.max(3.6, 3.9 * s)
    ),
    x + topPad + 3.2 * s,
    y + 3.8 * s
  );

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(100, 116, 139);
  doc.text(detail.sheetRef, x + w - topPad, y + 3.8 * s, { align: 'right' });

  // Vector diagram body
  const diagY = y + 5.5 * s;
  const footerH = 11.5 * s;
  const diagH = Math.max(16, h - 5.5 * s - footerH);
  const sampleTag = cableTags.length === 1 ? cableTags[0] : 'CABLE #';
  drawDetailVectorGeometry(doc, detail, x + 1.5 * s, diagY, w - 3 * s, diagH, sampleTag);

  // Bottom C-01 Style Detail Callout Bar: [ 109 ] TITLE [ 109 ]
  const barY = y + h - footerH;
  const barH = 5.4 * s;
  const codeBoxW = 9.5 * s;
  const barX = x + 2.2 * s;
  const barW = w - 4.4 * s;

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(lw);
  doc.rect(barX, barY, barW, barH, 'FD');
  doc.line(barX + codeBoxW, barY, barX + codeBoxW, barY + barH);
  doc.line(barX + barW - codeBoxW, barY, barX + barW - codeBoxW, barY + barH);

  doc.setFont('helvetica', 'bold');
  const codeFontPt = Math.max(4.4, 4.8 * s);
  doc.setFontSize(codeFontPt);
  doc.setTextColor(2, 132, 199);
  doc.text(detail.code, barX + codeBoxW / 2, barY + barH * 0.68, { align: 'center' });
  doc.text(detail.code, barX + barW - codeBoxW / 2, barY + barH * 0.68, { align: 'center' });

  const titleFontPt = Math.max(4.0, 4.4 * s);
  doc.setFontSize(titleFontPt);
  doc.setTextColor(15, 23, 42);
  doc.text(
    fitText(detail.title, barW - codeBoxW * 2 - 2 * s, titleFontPt),
    barX + barW / 2,
    barY + barH * 0.68,
    { align: 'center' }
  );

  // Matching Project Cable IDs line beneath callout bar
  const cablesLineY = barY + barH + 3.6 * s;
  const maxShow = 4;
  const shown = cableTags.slice(0, maxShow).join(', ');
  const suffix = cableTags.length > maxShow ? ` (+${cableTags.length - maxShow} more)` : '';
  const cablesText = `USED ON (${cableTags.length}): ${shown}${suffix}`;
  const cableFontPt = Math.max(3.6, 3.9 * s);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(cableFontPt);
  doc.setTextColor(71, 85, 105);
  doc.text(fitText(cablesText, barW, cableFontPt), barX, cablesLineY);
}

/**
 * Appends vector CAD Connector Termination Details sheet(s) (`TD-01`, `TD-02`, ...)
 * containing the Workmanship Legend + only the termination standards actively used
 * across the exported project.
 */
export function appendTerminationDetailPages(
  doc: jsPDF,
  usages: ProjectTerminationUsage[],
  options: {
    metrics: PdfSheetMetrics;
    isLandscape: boolean;
    startNewPage: () => void;
    drawTitleBlock: (sheetNumber: string, sheetTitle: string) => void;
    onPageDone: () => void;
    preRenderedImages?: Record<string, string>;
  }
) {
  if (usages.length === 0) return;

  const {
    metrics,
    isLandscape,
    startNewPage,
    drawTitleBlock,
    onPageDone,
    preRenderedImages,
  } = options;
  const { cols, rows, slotsPerPage } = getTerminationGridLayout(isLandscape);
  const pageCount = computeTerminationDetailPageCount(usages.length, isLandscape);

  // Build ordered slot list: Slot 0 is Legend, followed by each used detail
  type SlotItem =
    | { kind: 'legend' }
    | { kind: 'detail'; usage: ProjectTerminationUsage };

  const slots: SlotItem[] = [
    { kind: 'legend' },
    ...usages.map((usage): SlotItem => ({ kind: 'detail', usage })),
  ];

  const gap = Math.max(3.5, 4.0 * metrics.uiScale);
  const areaX = metrics.printAreaX;
  const areaY = metrics.printAreaY;
  const areaW = metrics.printAreaW;
  const areaH = metrics.printAreaH;

  const cellW = (areaW - gap * (cols - 1)) / cols;
  const cellH = (areaH - gap * (rows - 1)) / rows;

  for (let p = 0; p < pageCount; p++) {
    startNewPage();
    const sheetNum = `TD-${String(p + 1).padStart(2, '0')}`;
    const sheetTitle =
      pageCount > 1
        ? `CONNECTOR TERMINATION DETAILS (${p + 1}/${pageCount})`
        : 'CONNECTOR TERMINATION DETAILS';
    drawTitleBlock(sheetNum, sheetTitle);

    const pageSlots = slots.slice(p * slotsPerPage, (p + 1) * slotsPerPage);
    pageSlots.forEach((slot, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const cx = areaX + col * (cellW + gap);
      const cy = areaY + row * (cellH + gap);

      if (slot.kind === 'legend') {
        drawLegendCell(doc, cx, cy, cellW, cellH);
      } else {
        drawDetailCardCell(
          doc,
          slot.usage,
          cx,
          cy,
          cellW,
          cellH,
          preRenderedImages?.[slot.usage.detail.id]
        );
      }
    });

    onPageDone();
  }
}
