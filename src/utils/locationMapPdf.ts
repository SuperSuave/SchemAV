import { jsPDF } from 'jspdf';
import {
  CanvasSheet,
  EuroblockDisplayMode,
  MeasurementSystem,
  PhysicalLayout,
  ProjectMetadata,
} from '../types/cad';
import {
  LOCATION_ROUTE_TYPE_LABELS,
  MAP_CARD_HEIGHT,
  MAP_CARD_WIDTH,
  PhysicalLayoutAnalysis,
  analyzePhysicalLayout,
} from './physicalLayout';
import {
  formatLength,
  formatLengthValue,
  getMeasurementSystem,
  getSystemLabel,
  getUnitLabel,
} from './measurementUnits';

export interface LocationMapPdfParams {
  sheets: CanvasSheet[];
  metadata: ProjectMetadata;
  layout?: PhysicalLayout | null;
  euroblockMode?: EuroblockDisplayMode;
  system?: MeasurementSystem;
}

function fitText(text: string, maxChars: number): string {
  const clean = (text || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, Math.max(1, maxChars - 1))}…`;
}

function signedLength(meters: number, system: MeasurementSystem): string {
  const sign = meters > 0.0005 ? '+' : '';
  return `${sign}${formatLength(meters, system)}`;
}

const KIND_COLORS: Record<string, [number, number, number]> = {
  rack: [14, 165, 233],
  room: [59, 130, 246],
  lectern: [245, 158, 11],
  ceiling: [168, 85, 247],
  wall: [16, 185, 129],
  custom: [100, 116, 139],
};

/**
 * Appends a readable, print-oriented Location Map report to a new PDF document.
 * Diagram positions are only for readability; every distance comes from stored routes.
 */
export function createLocationMapPdf(params: LocationMapPdfParams): jsPDF {
  const { sheets, metadata } = params;
  const system = params.system ?? getMeasurementSystem();
  const unit = getUnitLabel(system);
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'letter' });
  const analysis = analyzePhysicalLayout(
    sheets,
    params.layout ?? metadata.physicalLayout,
    params.euroblockMode ?? 'wired'
  );

  const getDims = () => {
    const w = doc.internal.pageSize.getWidth();
    const h = doc.internal.pageSize.getHeight();
    const margin = 12;
    return { w, h, margin, contentW: w - margin * 2 };
  };

  const drawHeader = (sectionCode: string, title: string, subtitle: string) => {
    const { w, margin, contentW } = getDims();
    doc.setFillColor(15, 23, 42);
    doc.rect(margin, margin, contentW, 18, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(248, 250, 252);
    doc.text(`${sectionCode}  —  ${title}`, margin + 4, margin + 7.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(148, 163, 184);
    doc.text(subtitle, margin + 4, margin + 13.5);
    doc.setFont('courier', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(56, 189, 248);
    doc.text(
      `${fitText(metadata.name || 'Untitled Project', 40)} · REV ${metadata.revision || '—'}`,
      w - margin - 4,
      margin + 7.5,
      { align: 'right' }
    );
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `Units: ${getSystemLabel(system)} · ${metadata.date || ''}`,
      w - margin - 4,
      margin + 13.5,
      { align: 'right' }
    );
  };

  const drawFooter = (label: string) => {
    const { w, h, margin } = getDims();
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.2);
    doc.line(margin, h - margin + 2, w - margin, h - margin + 2);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.6);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `SchemAV · Location Map & Route Report · ${fitText(metadata.company || 'AV Systems', 34)} · ${label}`,
      margin,
      h - margin + 6
    );
    doc.text('Diagram is not to scale', w - margin, h - margin + 6, { align: 'right' });
  };

  // =========================================================================
  // SECTION 1: LOCATION MAP DIAGRAM & SUMMARY
  // =========================================================================
  drawHeader(
    'MAP-01',
    'LOCATION MAP & ROUTE SUMMARY',
    'Grouped locations, cable routes, and planned length overview — distances are typed values, not scaled from drawings'
  );

  {
    const { margin, contentW } = getDims();
    const cardGap = 3.5;
    const cardW = (contentW - cardGap * 3) / 4;
    const cardY = margin + 23;
    const cards: Array<{ label: string; value: string; sub: string; color: [number, number, number] }> = [
      {
        label: 'LOCATIONS',
        value: String(analysis.stats.locationCount),
        sub: `${analysis.locations.filter((l) => l.source === 'zone').length} from zones · rest from device labels`,
        color: [2, 132, 199],
      },
      {
        label: 'ROUTE LINKS',
        value: String(analysis.stats.routeCount),
        sub: 'Bidirectional location-to-location routes',
        color: [124, 58, 237],
      },
      {
        label: 'ESTIMATED CABLES',
        value: `${analysis.stats.estimatedCableCount} / ${analysis.stats.cableCount}`,
        sub: 'Cables with a complete route or same-location rule',
        color: [5, 150, 105],
      },
      {
        label: 'NEED ROUTE',
        value: String(analysis.stats.unroutedCableCount),
        sub:
          analysis.stats.unroutedCableCount === 0
            ? 'Every cross-location cable has a route'
            : `${analysis.stats.unroutedPairCount} location pair(s) missing a route`,
        color: analysis.stats.unroutedCableCount > 0 ? [217, 119, 6] : [5, 150, 105],
      },
    ];

    cards.forEach((card, idx) => {
      const cx = margin + idx * (cardW + cardGap);
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(203, 213, 225);
      doc.setLineWidth(0.3);
      doc.roundedRect(cx, cardY, cardW, 18, 1.4, 1.4, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.2);
      doc.setTextColor(100, 116, 139);
      doc.text(card.label, cx + 3, cardY + 4.8);
      doc.setFont('courier', 'bold');
      doc.setFontSize(12.5);
      doc.setTextColor(card.color[0], card.color[1], card.color[2]);
      doc.text(card.value, cx + 3, cardY + 11.2);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6);
      doc.setTextColor(71, 85, 105);
      doc.text(fitText(card.sub, 44), cx + 3, cardY + 15.5);
    });

    const diagramY = cardY + 23;
    const h = doc.internal.pageSize.getHeight();
    const diagramH = h - margin - 13 - diagramY;
    const diagramX = margin;
    const diagramW = contentW;

    doc.setFillColor(8, 17, 31);
    doc.setDrawColor(30, 41, 59);
    doc.roundedRect(diagramX, diagramY, diagramW, diagramH, 2, 2, 'FD');

    if (analysis.nodes.length === 0) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10);
      doc.setTextColor(148, 163, 184);
      doc.text(
        'No locations found. Add a Location Zone or assign a Location to a device, then reopen this report.',
        diagramX + diagramW / 2,
        diagramY + diagramH / 2,
        { align: 'center' }
      );
    } else {
      const pad = 14;
      const xs = analysis.nodes.map((n) => n.x);
      const ys = analysis.nodes.map((n) => n.y);
      const minX = Math.min(...xs);
      const minY = Math.min(...ys);
      const spanX = Math.max(...xs) - minX + MAP_CARD_WIDTH;
      const spanY = Math.max(...ys) - minY + MAP_CARD_HEIGHT;
      const availW = diagramW - pad * 2;
      const availH = diagramH - pad * 2 - 6;
      const scale = Math.min(availW / Math.max(spanX, 1), availH / Math.max(spanY, 1), 0.62);
      const scaledW = spanX * scale;
      const scaledH = spanY * scale;
      const originX = diagramX + (diagramW - scaledW) / 2;
      const originY = diagramY + 5 + (availH - scaledH) / 2;
      const nodeW = Math.max(24, MAP_CARD_WIDTH * scale);
      const nodeH = Math.max(14, MAP_CARD_HEIGHT * scale);
      const nodePos = new Map(
        analysis.nodes.map((node) => [
          node.key,
          {
            x: originX + (node.x - minX) * scale,
            y: originY + (node.y - minY) * scale,
            node,
          },
        ])
      );

      // Routes first, behind the cards.
      for (const summary of analysis.routeSummaries) {
        const a = nodePos.get(summary.link.fromLocationKey);
        const b = nodePos.get(summary.link.toLocationKey);
        if (!a || !b) continue;
        const ax = a.x + nodeW / 2;
        const ay = a.y + nodeH / 2;
        const bx = b.x + nodeW / 2;
        const by = b.y + nodeH / 2;
        doc.setDrawColor(56, 189, 248);
        doc.setLineWidth(0.55);
        if (summary.totalMeters <= 0) {
          doc.setLineDashPattern([1.2, 1], 0);
        }
        doc.line(ax, ay, bx, by);
        doc.setLineDashPattern([], 0);

        const mx = (ax + bx) / 2;
        const my = (ay + by) / 2;
        const label = formatLength(summary.totalMeters, system);
        doc.setFont('courier', 'bold');
        doc.setFontSize(6.4);
        const labelW = doc.getTextWidth(label) + 3;
        doc.setFillColor(15, 23, 42);
        doc.roundedRect(mx - labelW / 2, my - 2.4, labelW, 4.8, 0.9, 0.9, 'F');
        doc.setTextColor(125, 211, 252);
        doc.text(label, mx, my + 1.3, { align: 'center' });
      }

      // Location cards.
      for (const pos of nodePos.values()) {
        const node = pos.node;
        const color = KIND_COLORS[node.kind] || KIND_COLORS.custom;
        doc.setFillColor(15, 23, 42);
        doc.setDrawColor(color[0], color[1], color[2]);
        doc.setLineWidth(0.45);
        doc.roundedRect(pos.x, pos.y, nodeW, nodeH, 1.5, 1.5, 'FD');
        doc.setFillColor(color[0], color[1], color[2]);
        doc.rect(pos.x, pos.y, 1.6, nodeH, 'F');

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.4);
        doc.setTextColor(241, 245, 249);
        doc.text(
          fitText(node.name, Math.max(12, Math.floor(nodeW / 1.6))),
          pos.x + 4,
          pos.y + 5.2
        );

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(5.8);
        doc.setTextColor(148, 163, 184);
        doc.text(
          fitText(
            `${node.devices.length} device${node.devices.length === 1 ? '' : 's'} · ${node.kind}`,
            Math.max(14, Math.floor(nodeW / 1.35))
          ),
          pos.x + 4,
          pos.y + 9.3
        );

        const tags = node.devices
          .slice(0, 3)
          .map((d) => d.device.deviceTag || d.device.customName || d.device.model)
          .join(' · ');
        doc.setTextColor(203, 213, 225);
        doc.text(
          fitText(
            tags || 'No devices assigned',
            Math.max(14, Math.floor(nodeW / 1.3))
          ),
          pos.x + 4,
          pos.y + 13.3
        );
      }

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.4);
      doc.setTextColor(148, 163, 184);
      doc.text(
        'Card positions only show grouping and relationship. Plan cable lengths from the route table and rules on the next pages.',
        diagramX + 4,
        diagramY + diagramH - 3.2
      );
    }

    drawFooter('Map Overview');
  }

  // =========================================================================
  // SECTION 2: ROUTE LINK SCHEDULE
  // =========================================================================
  {
    const { margin, contentW, h } = getDims();
    doc.addPage();
    drawHeader(
      'MAP-02',
      'ROUTE LINK SCHEDULE',
      'Horizontal distance plus vertical drop between locations — all values entered by the user'
    );

    const tableY = margin + 24;
    const headerH = 7;
    const rowH = 6.6;
    const rowsPerPage = Math.max(1, Math.floor((h - margin - tableY - headerH - 8) / rowH));
    const rows = analysis.routeSummaries;
    const totalPages = Math.max(1, Math.ceil(rows.length / rowsPerPage));
    const colRatios = [0.07, 0.2, 0.2, 0.15, 0.1, 0.1, 0.1, 0.08];
    const colWidths = colRatios.map((r) => r * contentW);
    const headers = [
      '#',
      'FROM LOCATION',
      'TO LOCATION',
      'ROUTE TYPE',
      'HORIZONTAL',
      'VERTICAL',
      'TOTAL',
      'CABLES',
    ];

    for (let pageIdx = 0; pageIdx < totalPages; pageIdx++) {
      if (pageIdx > 0) doc.addPage();
      if (pageIdx > 0) {
        drawHeader(
          'MAP-02 (CONT.)',
          'ROUTE LINK SCHEDULE',
          'Continued route links'
        );
      }

      doc.setFillColor(30, 41, 59);
      doc.rect(margin, tableY, contentW, headerH, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.6);
      doc.setTextColor(255, 255, 255);
      let headerX = margin + 2;
      headers.forEach((header, idx) => {
        doc.text(header, headerX, tableY + 4.6);
        headerX += colWidths[idx];
      });

      const slice = rows.slice(pageIdx * rowsPerPage, (pageIdx + 1) * rowsPerPage);
      if (slice.length === 0) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(100, 116, 139);
        doc.text(
          'No route links yet. Open Engineering → Location Map and draw a route between two locations.',
          margin + 2,
          tableY + headerH + 8
        );
      }

      let ry = tableY + headerH;
      slice.forEach((summary, idx) => {
        if (idx % 2 === 0) {
          doc.setFillColor(248, 250, 252);
          doc.rect(margin, ry, contentW, rowH, 'F');
        }
        doc.setDrawColor(226, 232, 240);
        doc.setLineWidth(0.15);
        doc.line(margin, ry + rowH, margin + contentW, ry + rowH);

        let x = margin + 2;
        const ty = ry + 4.4;
        doc.setFont('courier', 'bold');
        doc.setFontSize(6.6);
        doc.setTextColor(15, 23, 42);
        doc.text(String(pageIdx * rowsPerPage + idx + 1).padStart(2, '0'), x, ty);
        x += colWidths[0];

        doc.setFont('helvetica', 'normal');
        doc.text(fitText(summary.fromName, 28), x, ty);
        x += colWidths[1];
        doc.text(fitText(summary.toName, 28), x, ty);
        x += colWidths[2];
        doc.setTextColor(71, 85, 105);
        doc.text(
          fitText(
            summary.link.routeType
              ? LOCATION_ROUTE_TYPE_LABELS[summary.link.routeType]
              : 'Not specified',
            24
          ),
          x,
          ty
        );
        x += colWidths[3];

        doc.setFont('courier', 'normal');
        doc.setTextColor(30, 41, 59);
        doc.text(
          `${formatLengthValue(summary.link.horizontalMeters, system)} ${unit}`,
          x,
          ty
        );
        x += colWidths[4];
        doc.text(
          `${formatLengthValue(summary.link.verticalMeters, system)} ${unit}`,
          x,
          ty
        );
        x += colWidths[5];
        doc.setFont('courier', 'bold');
        doc.setTextColor(2, 132, 199);
        doc.text(`${formatLengthValue(summary.totalMeters, system)} ${unit}`, x, ty);
        x += colWidths[6];
        doc.text(String(summary.cableCount), x, ty);

        ry += rowH;
      });

      drawFooter('Route Link Schedule');
    }
  }

  // =========================================================================
  // SECTION 3: CABLE LENGTH ESTIMATES
  // =========================================================================
  {
    const { margin, contentW, h } = getDims();
    doc.addPage();
    drawHeader(
      'MAP-03',
      'CABLE LENGTH ESTIMATES & BREAKDOWN',
      'Stored planned length compared with the current route-based estimate — apply changes in the Location Map'
    );

    const tableY = margin + 24;
    const headerH = 7;
    const rowH = 6.4;
    const rowsPerPage = Math.max(1, Math.floor((h - margin - tableY - headerH - 8) / rowH));
    const rows = analysis.cableRows;
    const totalPages = Math.max(1, Math.ceil(rows.length / rowsPerPage));
    const colRatios = [0.1, 0.07, 0.22, 0.15, 0.18, 0.09, 0.1, 0.09];
    const colWidths = colRatios.map((r) => r * contentW);
    const headers = [
      'CABLE ID',
      'SIGNAL',
      'LOCATION ROUTE',
      'ROUTE DISTANCE',
      'LOOPS / ALLOWANCE',
      'STORED',
      'ESTIMATE',
      'CHANGE',
    ];

    for (let pageIdx = 0; pageIdx < totalPages; pageIdx++) {
      if (pageIdx > 0) doc.addPage();
      if (pageIdx > 0) {
        drawHeader(
          'MAP-03 (CONT.)',
          'CABLE LENGTH ESTIMATES & BREAKDOWN',
          'Continued cable estimates'
        );
      }

      doc.setFillColor(30, 41, 59);
      doc.rect(margin, tableY, contentW, headerH, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.6);
      doc.setTextColor(255, 255, 255);
      let headerX = margin + 2;
      headers.forEach((header, idx) => {
        doc.text(header, headerX, tableY + 4.6);
        headerX += colWidths[idx];
      });

      const slice = rows.slice(pageIdx * rowsPerPage, (pageIdx + 1) * rowsPerPage);
      if (slice.length === 0) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(100, 116, 139);
        doc.text(
          'No cables in this project yet. Add devices and wire them, then return to the Location Map.',
          margin + 2,
          tableY + headerH + 8
        );
      }

      let ry = tableY + headerH;
      slice.forEach((row, idx) => {
        const est = row.estimate;
        if (idx % 2 === 0) {
          doc.setFillColor(248, 250, 252);
          doc.rect(margin, ry, contentW, rowH, 'F');
        }
        doc.setDrawColor(226, 232, 240);
        doc.setLineWidth(0.15);
        doc.line(margin, ry + rowH, margin + contentW, ry + rowH);

        let x = margin + 2;
        const ty = ry + 4.3;

        doc.setFont('courier', 'bold');
        doc.setFontSize(6.5);
        doc.setTextColor(15, 23, 42);
        doc.text(fitText(row.cable.cableIdTag, 15), x, ty);
        x += colWidths[0];

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.2);
        doc.setTextColor(71, 85, 105);
        doc.text(fitText(row.cable.signalCategory, 10), x, ty);
        x += colWidths[1];

        doc.setTextColor(15, 23, 42);
        doc.text(fitText(row.routeLabel, 40), x, ty);
        x += colWidths[2];

        doc.setFont('courier', 'normal');
        doc.setTextColor(30, 41, 59);
        if (est.status === 'estimated') {
          const routeDist = est.sameLocation
            ? `Same location (${formatLength(est.baseMeters, system)})`
            : `H ${formatLengthValue(est.routeHorizontalMeters, system)} + D ${formatLengthValue(est.routeVerticalMeters, system)} ${unit}`;
          doc.text(fitText(routeDist, 32), x, ty);
        } else {
          doc.setTextColor(180, 83, 9);
          doc.text(est.status === 'unrouted' ? 'Add a route link' : 'Missing endpoint device', x, ty);
        }
        x += colWidths[3];

        doc.setTextColor(71, 85, 105);
        if (est.status === 'estimated') {
          const rules = `+${formatLength(est.endpointLoopTotalMeters, system)} loops · +${est.slackPercent}% · ${est.roundingIncrementMeters > 0 ? `round ${formatLength(est.roundingIncrementMeters, system, 0)}` : 'no rounding'}`;
          doc.text(fitText(rules, 36), x, ty);
        } else {
          doc.text('—', x, ty);
        }
        x += colWidths[4];

        doc.text(`${formatLength(row.currentMeters, system)}`, x, ty);
        x += colWidths[5];

        if (est.status === 'estimated' && est.plannedMeters !== null) {
          doc.setFont('courier', 'bold');
          doc.setTextColor(2, 132, 199);
          doc.text(formatLength(est.plannedMeters, system), x, ty);
          x += colWidths[6];
          if (row.deltaMeters !== null && Math.abs(row.deltaMeters) > 0.001) {
            doc.setTextColor(row.deltaMeters > 0 ? 180 : 5, row.deltaMeters > 0 ? 83 : 150, row.deltaMeters > 0 ? 9 : 105);
            doc.text(signedLength(row.deltaMeters, system), x, ty);
          } else {
            doc.setTextColor(100, 116, 139);
            doc.text('No change', x, ty);
          }
        } else {
          doc.setTextColor(148, 163, 184);
          doc.text('—', x, ty);
          x += colWidths[6];
          doc.text('—', x, ty);
        }

        ry += rowH;
      });

      drawFooter('Cable Length Estimates');
    }
  }

  // Add page numbers once the page count is known.
  const pageCount = doc.getNumberOfPages();
  for (let page = 1; page <= pageCount; page++) {
    doc.setPage(page);
    const { w, h, margin } = getDims();
    doc.setFont('courier', 'normal');
    doc.setFontSize(6.6);
    doc.setTextColor(100, 116, 139);
    doc.text(`Page ${page} of ${pageCount}`, w - margin, h - margin + 10.5, {
      align: 'right',
    });
  }

  return doc;
}

export function exportLocationMapReportPdf(params: LocationMapPdfParams): void {
  const doc = createLocationMapPdf(params);
  const slug = (params.metadata.name || 'SchemAV_Project')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_');
  doc.save(`${slug || 'SchemAV_Project'}_Location_Map_Routes.pdf`);
}

export type { PhysicalLayoutAnalysis };
