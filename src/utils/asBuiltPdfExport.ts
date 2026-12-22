import { jsPDF } from 'jspdf';
import { CanvasSheet, ProjectMetadata } from '../types/cad';
import {
  formatLengthValue,
  getMeasurementSystem,
  getUnitLabel,
} from './measurementUnits';
import {
  CABLE_STATUS_META,
  DEVICE_STATUS_META,
  computeCommissioningStats,
  computeLengthVariance,
  getCableCommissioningStatus,
  getDeviceCommissioningStatus,
  getProjectDevices,
  getUniqueProjectCables,
} from './commissioning';
import {
  FIELD_TEST_STATUS_META,
  PUNCH_SEVERITY_META,
  PUNCH_STATUS_META,
  formatFieldDate,
  getFieldTestPlan,
  getFieldTestPlanSummary,
  resolveFieldTargetLabel,
  resolveFieldTargetSheetLabel,
  sortPunchItems,
} from './fieldTestPlan';

export interface AsBuiltAppendOptions {
  /** If true, adds a new page before writing the first section (used when appending to an existing PDF) */
  startWithAddPage?: boolean;
  /** Optional target page format [widthMm, heightMm] when adding pages inside an existing multi-sheet PDF */
  pageFormat?: [number, number];
  pageOrientation?: 'landscape' | 'portrait';
}

function fitText(text: string, maxChars: number): string {
  const clean = (text || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, Math.max(1, maxChars - 1))}…`;
}

/**
 * Appends the 5-section As-Built Commissioning Sign-Off Report onto a jsPDF instance:
 * 1. Executive Progress Summary + Lead Technician & Client Representative sign-off blocks
 * 2. Cable Verification & Measured Length Variance Schedule
 * 3. Device Asset Register (Tag, Model, Location, Status, Serial #, MAC, Firmware, IP)
 * 4. Open Punch-List & Remediation Log (Field punch items and fault items grouped by sheet)
 * 5. Field Test Plan & Results (Planned tests, pass/fail results, technicians, evidence counts)
 */
export function appendAsBuiltReportPages(
  doc: jsPDF,
  sheets: CanvasSheet[],
  metadata: ProjectMetadata,
  options: AsBuiltAppendOptions = {}
): number {
  const pageFormat = options.pageFormat;
  const pageOrientation = options.pageOrientation || 'landscape';
  let pagesAdded = 0;

  const ensurePage = (isFirstSectionPage: boolean) => {
    if (isFirstSectionPage && !options.startWithAddPage && pagesAdded === 0) {
      pagesAdded = 1;
      return;
    }
    if (pageFormat) {
      doc.addPage(pageFormat, pageOrientation);
    } else {
      doc.addPage('letter', 'landscape');
    }
    pagesAdded += 1;
  };

  const getDims = () => {
    const w = doc.internal.pageSize.getWidth();
    const h = doc.internal.pageSize.getHeight();
    const margin = Math.max(10, Math.min(18, w * 0.035));
    return { w, h, margin, contentW: w - margin * 2 };
  };

  const drawSectionHeader = (code: string, title: string, subtitle: string) => {
    const { w, margin, contentW } = getDims();
    doc.setFillColor(15, 23, 42);
    doc.rect(margin, margin, contentW, 18, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(248, 250, 252);
    doc.text(`${code}  —  ${title}`, margin + 4, margin + 7.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(148, 163, 184);
    doc.text(subtitle, margin + 4, margin + 13.5);

    doc.setFont('courier', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(56, 189, 248);
    doc.text(
      `${metadata.name.substring(0, 32)} · REV ${metadata.revision}`,
      w - margin - 4,
      margin + 7.5,
      { align: 'right' }
    );
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `Client: ${metadata.client || 'N/A'} · ${metadata.commissioningSignOff?.commissioningDate || metadata.date}`,
      w - margin - 4,
      margin + 13.5,
      { align: 'right' }
    );
  };

  const drawFooter = (sectionLabel: string) => {
    const { w, h, margin } = getDims();
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.2);
    doc.line(margin, h - margin + 1, w - margin, h - margin + 1);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `SchemAV As-Built Commissioning Package · ${metadata.company || 'AV Systems Integration'} · ${sectionLabel}`,
      margin,
      h - margin + 5
    );
    doc.text(`AVIXA F501.01 / TIA-606-C Compliant Record`, w - margin, h - margin + 5, {
      align: 'right',
    });
  };

  const stats = computeCommissioningStats(sheets);
  const uniqueCables = getUniqueProjectCables(sheets);
  const allDevices = getProjectDevices(sheets);
  const signOff = metadata.commissioningSignOff || {};

  // =========================================================================
  // SECTION 1: EXECUTIVE PROGRESS SUMMARY & SIGN-OFF BLOCKS
  // =========================================================================
  ensurePage(true);
  drawSectionHeader(
    'COM-01',
    'EXECUTIVE COMMISSIONING SUMMARY & HANDOVER SIGN-OFF',
    'Live field verification status, project readiness metrics, and technician/client acceptance blocks'
  );

  {
    const { margin, contentW, h } = getDims();
    let y = margin + 24;

    // 4 KPI Metric Cards
    const cardGap = 4;
    const cardW = (contentW - cardGap * 3) / 4;
    const cardH = 22;
    const kpis = [
      {
        label: 'OVERALL COMPLETION',
        value: `${stats.completionPercent}%`,
        sub: `${stats.verifiedItems} / ${stats.totalItems} total items verified`,
        color: [16, 185, 129] as [number, number, number],
      },
      {
        label: 'CABLES VERIFIED',
        value: `${stats.verifiedCables} / ${stats.totalCables}`,
        sub: `${stats.cableByStatus.tested} tested · ${stats.cableByStatus.terminated} term · ${stats.cableByStatus.pulled} pulled`,
        color: [2, 132, 199] as [number, number, number],
      },
      {
        label: 'DEVICES VERIFIED',
        value: `${stats.verifiedDevices} / ${stats.totalDevices}`,
        sub: `${stats.deviceByStatus.configured} configured · ${stats.deviceByStatus.mounted} mounted`,
        color: [99, 102, 241] as [number, number, number],
      },
      {
        label: 'OPEN PUNCH-LIST FAULTS',
        value: `${stats.faultItems}`,
        sub:
          stats.faultItems === 0
            ? 'Zero open faults — Ready for sign-off'
            : `${stats.faultCables} cable(s) · ${stats.faultDevices} device(s) flagged`,
        color:
          stats.faultItems > 0
            ? ([220, 38, 38] as [number, number, number])
            : ([16, 185, 129] as [number, number, number]),
      },
    ];

    kpis.forEach((kpi, idx) => {
      const cx = margin + idx * (cardW + cardGap);
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(203, 213, 225);
      doc.setLineWidth(0.3);
      doc.roundedRect(cx, y, cardW, cardH, 1.5, 1.5, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.5);
      doc.setTextColor(100, 116, 139);
      doc.text(kpi.label, cx + 3.5, y + 5.5);

      doc.setFont('courier', 'bold');
      doc.setFontSize(14);
      doc.setTextColor(kpi.color[0], kpi.color[1], kpi.color[2]);
      doc.text(kpi.value, cx + 3.5, y + 13.5);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.5);
      doc.setTextColor(71, 85, 105);
      doc.text(fitText(kpi.sub, 38), cx + 3.5, y + 19);
    });

    y += cardH + 7;

    // Project Details & Acceptance Status Box
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(203, 213, 225);
    doc.rect(margin, y, contentW, 28, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(15, 23, 42);
    doc.text('PROJECT & HANDOVER METADATA', margin + 4, y + 6);

    const statusLabel =
      signOff.acceptanceStatus === 'accepted'
        ? 'ACCEPTED — SYSTEM HANDED OVER'
        : signOff.acceptanceStatus === 'conditional'
        ? 'CONDITIONAL ACCEPTANCE (PUNCH-LIST OPEN)'
        : 'IN-PROGRESS FIELD COMMISSIONING';
    const statusRgb: [number, number, number] =
      signOff.acceptanceStatus === 'accepted'
        ? [5, 150, 105]
        : signOff.acceptanceStatus === 'conditional'
        ? [217, 119, 6]
        : [2, 132, 199];

    doc.setFont('courier', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(statusRgb[0], statusRgb[1], statusRgb[2]);
    doc.text(statusLabel, margin + contentW - 4, y + 6, { align: 'right' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(51, 65, 85);
    doc.text(`Project: ${metadata.name}`, margin + 4, y + 12.5);
    doc.text(`Location / Room: ${metadata.location || 'N/A'}`, margin + 4, y + 17.5);
    doc.text(`Drawing Sheets Included: ${sheets.map((s) => s.sheetNumber).join(', ')}`, margin + 4, y + 22.5);

    const col2X = margin + contentW * 0.52;
    doc.text(`Client Organization: ${metadata.client || 'N/A'}`, col2X, y + 12.5);
    doc.text(`Design Engineer: ${metadata.engineer || 'N/A'}`, col2X, y + 17.5);
    doc.text(
      `General Notes: ${fitText(signOff.generalNotes || metadata.notes || 'None', 62)}`,
      col2X,
      y + 22.5
    );

    y += 35;

    // Two Formal Sign-Off Blocks: Lead Technician & Client Representative
    const sigBoxW = (contentW - 8) / 2;
    const sigBoxH = Math.min(48, Math.max(36, h - margin - y - 10));

    const drawSignOffBlock = (
      x: number,
      heading: string,
      printedName: string,
      roleSubtitle: string
    ) => {
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(148, 163, 184);
      doc.setLineWidth(0.35);
      doc.rect(x, y, sigBoxW, sigBoxH, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(15, 23, 42);
      doc.text(heading, x + 4, y + 6.5);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7);
      doc.setTextColor(100, 116, 139);
      doc.text(roleSubtitle, x + 4, y + 11.5);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(15, 23, 42);
      doc.text(`Name: ${printedName || '___________________________'}`, x + 4, y + 19.5);

      doc.setDrawColor(100, 116, 139);
      doc.setLineWidth(0.25);
      doc.line(x + 4, y + sigBoxH - 11, x + sigBoxW * 0.64, y + sigBoxH - 11);
      doc.line(x + sigBoxW * 0.7, y + sigBoxH - 11, x + sigBoxW - 4, y + sigBoxH - 11);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.5);
      doc.setTextColor(100, 116, 139);
      doc.text('Signature', x + 4, y + sigBoxH - 6.5);
      doc.text(
        `Date (${signOff.commissioningDate || metadata.date})`,
        x + sigBoxW * 0.7,
        y + sigBoxH - 6.5
      );
    };

    drawSignOffBlock(
      margin,
      'LEAD FIELD COMMISSIONING TECHNICIAN',
      signOff.leadTechnician || metadata.engineer || '',
      'Certifies cabling continuity, termination polarity, and signal verification'
    );
    drawSignOffBlock(
      margin + sigBoxW + 8,
      'CLIENT REPRESENTATIVE ACCEPTANCE',
      signOff.clientRepresentative || '',
      'Acknowledges as-built system performance and handover documentation'
    );

    drawFooter('Section 1 of 5 · Executive Summary & Sign-Off');
  }

  // =========================================================================
  // SECTION 2: CABLE VERIFICATION & MEASURED LENGTH VARIANCE SCHEDULE
  // =========================================================================
  {
    const { margin, contentW, h } = getDims();
    const tableY = margin + 23;
    const headerH = 7;
    const rowH = 6.5;
    const rowsPerPage = Math.max(1, Math.floor((h - margin - (tableY + headerH) - 6) / rowH));
    const totalCablePages = Math.max(1, Math.ceil(uniqueCables.length / rowsPerPage));

    const colRatios = [0.10, 0.20, 0.11, 0.08, 0.08, 0.08, 0.11, 0.08, 0.16];
    const colWidths = colRatios.map((r) => r * contentW);
    const measurementSystem = getMeasurementSystem();
    const lengthUnit = getUnitLabel(measurementSystem);
    const headers = [
      'CABLE ID',
      'FROM -> TO (PORTS)',
      'STAGE',
      'CONT.',
      `PLANNED (${lengthUnit})`,
      `ACTUAL (${lengthUnit})`,
      'VARIANCE',
      'TECH',
      'TEST / FAULT NOTES',
    ];

    for (let pageIdx = 0; pageIdx < totalCablePages; pageIdx++) {
      ensurePage(false);
      drawSectionHeader(
        `COM-02${totalCablePages > 1 ? ` (${pageIdx + 1}/${totalCablePages})` : ''}`,
        'CABLE VERIFICATION & MEASURED LENGTH VARIANCE SCHEDULE',
        'Point-to-point installation stage, continuity check, and planned vs. actual cable pull variance'
      );

      doc.setFillColor(30, 41, 59);
      doc.rect(margin, tableY, contentW, headerH, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.6);
      doc.setTextColor(255, 255, 255);

      let cx = margin + 1.8;
      headers.forEach((hdr, idx) => {
        doc.text(hdr, cx, tableY + 4.6);
        cx += colWidths[idx];
      });

      const slice = uniqueCables.slice(pageIdx * rowsPerPage, (pageIdx + 1) * rowsPerPage);
      let ry = tableY + headerH;

      slice.forEach((entry, idx) => {
        const c = entry.cable;
        const comm = c.commissioning;
        const status = getCableCommissioningStatus(c);
        const statusMeta = CABLE_STATUS_META[status];
        const planned = c.lengthMeters ?? 5.0;
        const actual = comm?.measuredLengthMeters;
        const variance = computeLengthVariance(planned, actual);

        if (idx % 2 === 0) {
          doc.setFillColor(248, 250, 252);
          doc.rect(margin, ry, contentW, rowH, 'F');
        }
        doc.setDrawColor(226, 232, 240);
        doc.setLineWidth(0.15);
        doc.line(margin, ry + rowH, margin + contentW, ry + rowH);

        let x = margin + 1.8;
        const ty = ry + 4.4;

        // Cable ID
        doc.setFont('courier', 'bold');
        doc.setFontSize(6.8);
        doc.setTextColor(15, 23, 42);
        doc.text(fitText(c.cableIdTag, 14), x, ty);
        x += colWidths[0];

        // From -> To
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.4);
        const fromTag = entry.fromDevice?.deviceTag || entry.fromDevice?.model || 'Src';
        const toTag = entry.toDevice?.deviceTag || entry.toDevice?.model || 'Dst';
        doc.text(fitText(`${fromTag}:${entry.fromPortName} -> ${toTag}:${entry.toPortName}`, 36), x, ty);
        x += colWidths[1];

        // Stage
        doc.setFont('helvetica', 'bold');
        if (status === 'verified') doc.setTextColor(5, 150, 105);
        else if (status === 'fault') doc.setTextColor(220, 38, 38);
        else if (status === 'unpulled') doc.setTextColor(100, 116, 139);
        else doc.setTextColor(2, 132, 199);
        doc.text(fitText(statusMeta.label, 16), x, ty);
        x += colWidths[2];

        // Continuity
        const cont = comm?.continuityResult || 'not-tested';
        doc.setTextColor(
          cont === 'pass' ? 5 : cont === 'fail' ? 220 : 100,
          cont === 'pass' ? 150 : cont === 'fail' ? 38 : 116,
          cont === 'pass' ? 105 : cont === 'fail' ? 38 : 139
        );
        doc.text(cont === 'pass' ? 'PASS' : cont === 'fail' ? 'FAIL' : '—', x, ty);
        x += colWidths[3];

        // Planned / Actual / Variance
        doc.setFont('courier', 'normal');
        doc.setTextColor(30, 41, 59);
        doc.text(`${formatLengthValue(planned, measurementSystem)}${lengthUnit}`, x, ty);
        x += colWidths[4];

        doc.text(
          actual !== undefined ? `${formatLengthValue(actual, measurementSystem)}${lengthUnit}` : '—',
          x,
          ty
        );
        x += colWidths[5];

        if (variance) {
          doc.setTextColor(variance.isOverrun ? 217 : 5, variance.isOverrun ? 119 : 150, variance.isOverrun ? 6 : 105);
          const varianceText =
            measurementSystem === 'imperial' ? variance.formattedFeet : variance.formattedMeters;
          doc.text(fitText(varianceText, 16), x, ty);
        } else {
          doc.setTextColor(148, 163, 184);
          doc.text('—', x, ty);
        }
        x += colWidths[6];

        // Tech
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(51, 65, 85);
        doc.text(fitText(comm?.testedBy || '—', 10), x, ty);
        x += colWidths[7];

        // Notes
        const combinedNote = [comm?.faultNote ? `FAULT: ${comm.faultNote}` : '', comm?.signalTestNote || '']
          .filter(Boolean)
          .join(' | ');
        doc.text(fitText(combinedNote || '—', 28), x, ty);

        ry += rowH;
      });

      drawFooter('Section 2 of 5 · Cable Verification & Variance Schedule');
    }
  }

  // =========================================================================
  // SECTION 3: DEVICE ASSET REGISTER
  // =========================================================================
  {
    const { margin, contentW, h } = getDims();
    const tableY = margin + 23;
    const headerH = 7;
    const rowH = 6.5;
    const rowsPerPage = Math.max(1, Math.floor((h - margin - (tableY + headerH) - 6) / rowH));
    const totalDevicePages = Math.max(1, Math.ceil(allDevices.length / rowsPerPage));

    const colRatios = [0.10, 0.17, 0.13, 0.10, 0.14, 0.14, 0.10, 0.12];
    const colWidths = colRatios.map((r) => r * contentW);
    const headers = [
      'DEVICE TAG',
      'MODEL / MANUFACTURER',
      'LOCATION',
      'STATUS',
      'SERIAL NUMBER',
      'MAC ADDRESS',
      'FIRMWARE',
      'VERIFIED IP',
    ];

    for (let pageIdx = 0; pageIdx < totalDevicePages; pageIdx++) {
      ensurePage(false);
      drawSectionHeader(
        `COM-03${totalDevicePages > 1 ? ` (${pageIdx + 1}/${totalDevicePages})` : ''}`,
        'AS-BUILT DEVICE ASSET REGISTER',
        'Verified hardware serial numbers, MAC addresses, firmware versions, and network assignments'
      );

      doc.setFillColor(30, 41, 59);
      doc.rect(margin, tableY, contentW, headerH, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.6);
      doc.setTextColor(255, 255, 255);

      let cx = margin + 1.8;
      headers.forEach((hdr, idx) => {
        doc.text(hdr, cx, tableY + 4.6);
        cx += colWidths[idx];
      });

      const slice = allDevices.slice(pageIdx * rowsPerPage, (pageIdx + 1) * rowsPerPage);
      let ry = tableY + headerH;

      slice.forEach((entry, idx) => {
        const d = entry.device;
        const comm = d.commissioning;
        const status = getDeviceCommissioningStatus(d);
        const statusMeta = DEVICE_STATUS_META[status];

        if (idx % 2 === 0) {
          doc.setFillColor(248, 250, 252);
          doc.rect(margin, ry, contentW, rowH, 'F');
        }
        doc.setDrawColor(226, 232, 240);
        doc.setLineWidth(0.15);
        doc.line(margin, ry + rowH, margin + contentW, ry + rowH);

        let x = margin + 1.8;
        const ty = ry + 4.4;

        doc.setFont('courier', 'bold');
        doc.setFontSize(6.8);
        doc.setTextColor(15, 23, 42);
        doc.text(fitText(d.deviceTag || d.customName || d.model, 14), x, ty);
        x += colWidths[0];

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.4);
        doc.text(fitText(`${d.manufacturer} ${d.model}`, 28), x, ty);
        x += colWidths[1];

        doc.text(fitText(comm?.installedLocation || d.location || 'Unassigned', 20), x, ty);
        x += colWidths[2];

        doc.setFont('helvetica', 'bold');
        if (status === 'verified') doc.setTextColor(5, 150, 105);
        else if (status === 'fault') doc.setTextColor(220, 38, 38);
        else if (status === 'pending') doc.setTextColor(100, 116, 139);
        else doc.setTextColor(2, 132, 199);
        doc.text(statusMeta.label, x, ty);
        x += colWidths[3];

        doc.setFont('courier', 'normal');
        doc.setTextColor(30, 41, 59);
        doc.text(fitText(comm?.serialNumber || '—', 20), x, ty);
        x += colWidths[4];

        doc.text(fitText(comm?.macAddress || '—', 20), x, ty);
        x += colWidths[5];

        doc.text(fitText(comm?.firmwareVersion || '—', 14), x, ty);
        x += colWidths[6];

        doc.text(fitText(comm?.verifiedIp || d.ipAddress || d.hostname || '—', 20), x, ty);

        ry += rowH;
      });

      drawFooter('Section 3 of 5 · As-Built Device Asset Register');
    }
  }

  // =========================================================================
  // SECTION 4: OPEN PUNCH-LIST & REMEDIATION LOG (FIELD PUNCH ITEMS + FAULT ITEMS)
  // =========================================================================
  {
    const { margin, contentW, h } = getDims();
    ensurePage(false);
    drawSectionHeader(
      'COM-04',
      'OPEN PUNCH-LIST & REMEDIATION LOG',
      'Open field punch items plus cables and devices flagged as Fault / Re-Term, grouped by drawing sheet'
    );

    const faultRows: {
      sheetNumber: string;
      sheetName: string;
      kind: 'PUNCH' | 'CABLE' | 'DEVICE';
      tag: string;
      detail: string;
      tech: string;
      note: string;
    }[] = [];

    const fieldPlan = getFieldTestPlan(metadata);
    for (const item of sortPunchItems(fieldPlan.punchItems)) {
      if (item.status === 'resolved') continue;
      faultRows.push({
        sheetNumber: resolveFieldTargetSheetLabel(item.target, sheets),
        sheetName: '',
        kind: 'PUNCH',
        tag: resolveFieldTargetLabel(item.target, sheets),
        detail: `${PUNCH_SEVERITY_META[item.severity]?.label || item.severity} · ${PUNCH_STATUS_META[item.status]?.label || item.status}`,
        tech: item.assignedTo || '—',
        note: `${item.title}${item.description ? ` — ${item.description}` : ''}`,
      });
    }

    for (const sheet of sheets) {
      const seenFaultCablesOnSheet = new Set<string>();
      for (const cable of sheet.cables) {
        if (getCableCommissioningStatus(cable) === 'fault' && !seenFaultCablesOnSheet.has(cable.id)) {
          seenFaultCablesOnSheet.add(cable.id);
          faultRows.push({
            sheetNumber: sheet.sheetNumber,
            sheetName: sheet.name,
            kind: 'CABLE',
            tag: cable.cableIdTag,
            detail: `${cable.signalCategory.toUpperCase()} · ${cable.cableType}`,
            tech: cable.commissioning?.testedBy || '—',
            note: cable.commissioning?.faultNote || cable.commissioning?.signalTestNote || 'Re-termination or testing required',
          });
        }
      }
      for (const dev of sheet.devices) {
        if (getDeviceCommissioningStatus(dev) === 'fault') {
          faultRows.push({
            sheetNumber: sheet.sheetNumber,
            sheetName: sheet.name,
            kind: 'DEVICE',
            tag: dev.deviceTag || dev.customName || dev.model,
            detail: `${dev.manufacturer} ${dev.model}`,
            tech: dev.commissioning?.verifiedBy || '—',
            note: dev.commissioning?.notes || 'Device fault flagged during commissioning',
          });
        }
      }
    }

    let y = margin + 25;

    if (faultRows.length === 0) {
      doc.setFillColor(236, 253, 245);
      doc.setDrawColor(16, 185, 129);
      doc.setLineWidth(0.4);
      doc.roundedRect(margin, y, contentW, 24, 2, 2, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(6, 95, 70);
      doc.text('0 OPEN PUNCH ITEMS OR FAULTS', margin + contentW / 2, y + 10.5, {
        align: 'center',
      });
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(4, 120, 87);
      doc.text(
        'No open field punch items or Fault / Re-Term cables and devices remain. See Section 5 for field test status.',
        margin + contentW / 2,
        y + 17,
        { align: 'center' }
      );
    } else {
      const colRatios = [0.11, 0.08, 0.20, 0.17, 0.10, 0.34];
      const colWidths = colRatios.map((r) => r * contentW);
      const headers = ['SHEET', 'TYPE', 'TARGET / TAG', 'DESCRIPTION', 'TECH', 'PUNCH / FAULT & REMEDIATION NOTE'];

      doc.setFillColor(127, 29, 29);
      doc.rect(margin, y, contentW, 7, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.8);
      doc.setTextColor(255, 255, 255);

      let cx = margin + 2;
      headers.forEach((hdr, idx) => {
        doc.text(hdr, cx, y + 4.7);
        cx += colWidths[idx];
      });
      y += 7;

      const rowH = 7;
      for (let i = 0; i < faultRows.length; i++) {
        const row = faultRows[i];
        if (y + rowH > h - margin - 6) {
          drawFooter('Section 4 of 5 · Open Punch-List & Remediation Log');
          ensurePage(false);
          drawSectionHeader(
            'COM-04 (CONT.)',
            'OPEN PUNCH-LIST & REMEDIATION LOG',
            'Continued punch item & fault remediation register'
          );
          y = margin + 25;
        }
        if (row.kind === 'PUNCH') {
          doc.setFillColor(255, 251, 235);
          doc.rect(margin, y, contentW, rowH, 'F');
        } else if (i % 2 === 0) {
          doc.setFillColor(254, 242, 242);
          doc.rect(margin, y, contentW, rowH, 'F');
        }
        doc.setDrawColor(226, 232, 240);
        doc.setLineWidth(0.18);
        doc.line(margin, y + rowH, margin + contentW, y + rowH);

        let x = margin + 2;
        const ty = y + 4.7;

        doc.setFont('courier', 'bold');
        doc.setFontSize(6.8);
        doc.setTextColor(15, 23, 42);
        doc.text(fitText(row.sheetNumber, 14), x, ty);
        x += colWidths[0];

        doc.setFont('helvetica', 'bold');
        if (row.kind === 'PUNCH') doc.setTextColor(180, 83, 9);
        else doc.setTextColor(185, 28, 28);
        doc.text(row.kind, x, ty);
        x += colWidths[1];

        doc.setFont('courier', 'bold');
        doc.setTextColor(15, 23, 42);
        doc.text(fitText(row.tag, 24), x, ty);
        x += colWidths[2];

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.6);
        doc.setTextColor(51, 65, 85);
        doc.text(fitText(row.detail, 26), x, ty);
        x += colWidths[3];

        doc.text(fitText(row.tech, 12), x, ty);
        x += colWidths[4];

        if (row.kind === 'PUNCH') doc.setTextColor(146, 64, 14);
        else doc.setTextColor(127, 29, 29);
        doc.text(fitText(row.note, 60), x, ty);

        y += rowH;
      }
    }

    drawFooter('Section 4 of 5 · Open Punch-List & Remediation Log');
  }

  // =========================================================================
  // SECTION 5: FIELD TEST PLAN & RESULTS
  // =========================================================================
  {
    const { margin, contentW, h } = getDims();
    const fieldPlan = getFieldTestPlan(metadata);
    const planSummary = getFieldTestPlanSummary(fieldPlan);
    const tests = [...fieldPlan.tests].sort((a, b) => {
      const sheetCompare = resolveFieldTargetSheetLabel(a.target, sheets).localeCompare(
        resolveFieldTargetSheetLabel(b.target, sheets)
      );
      if (sheetCompare !== 0) return sheetCompare;
      return (a.title || '').localeCompare(b.title || '');
    });

    ensurePage(false);
    drawSectionHeader(
      'COM-05',
      'FIELD TEST PLAN & RESULTS',
      'Planned tests, pass/fail results, actual readings, technicians & attached photo evidence'
    );

    let y = margin + 25;
    const tiles: { label: string; value: string; color: [number, number, number] }[] = [
      { label: 'TESTS PLANNED', value: String(planSummary.totalTests), color: [15, 23, 42] },
      { label: 'PASSED', value: String(planSummary.passed), color: [4, 120, 87] },
      { label: 'FAILED', value: String(planSummary.failed), color: [185, 28, 28] },
      { label: 'BLOCKED', value: String(planSummary.blocked), color: [180, 83, 9] },
      {
        label: 'OPEN PUNCH ITEMS',
        value: String(planSummary.activePunch),
        color: planSummary.activePunch > 0 ? [185, 28, 28] : [4, 120, 87],
      },
      { label: 'PASS RATE', value: `${planSummary.completionPercent}%`, color: [2, 132, 199] },
    ];
    const tileGap = 2.5;
    const tileW = (contentW - tileGap * (tiles.length - 1)) / tiles.length;
    const tileH = 17;
    tiles.forEach((tile, index) => {
      const x = margin + index * (tileW + tileGap);
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(203, 213, 225);
      doc.setLineWidth(0.25);
      doc.roundedRect(x, y, tileW, tileH, 1.5, 1.5, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.2);
      doc.setTextColor(100, 116, 139);
      doc.text(tile.label, x + 3, y + 5.5);
      doc.setFontSize(11);
      doc.setTextColor(tile.color[0], tile.color[1], tile.color[2]);
      doc.text(tile.value, x + 3, y + 13);
    });
    y += tileH + 5;

    if (tests.length === 0) {
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(203, 213, 225);
      doc.setLineWidth(0.4);
      doc.roundedRect(margin, y, contentW, 24, 2, 2, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(51, 65, 85);
      doc.text('NO FIELD TESTS PLANNED', margin + contentW / 2, y + 10.5, { align: 'center' });
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(100, 116, 139);
      doc.text(
        'Open Field Test Plan & Punch List in SchemAV to plan tests and record pass/fail results.',
        margin + contentW / 2,
        y + 17,
        { align: 'center' }
      );
    } else {
      const colRatios = [0.09, 0.19, 0.25, 0.08, 0.21, 0.18];
      const colWidths = colRatios.map((ratio) => ratio * contentW);
      const headers = ['SHEET', 'TARGET', 'TEST / EXPECTED RESULT', 'STATUS', 'ACTUAL RESULT / EVIDENCE', 'TECH / DATE'];

      const drawTableHeader = () => {
        doc.setFillColor(15, 23, 42);
        doc.rect(margin, y, contentW, 7, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.8);
        doc.setTextColor(255, 255, 255);
        let cx = margin + 2;
        headers.forEach((header, index) => {
          doc.text(header, cx, y + 4.7);
          cx += colWidths[index];
        });
        y += 7;
      };
      drawTableHeader();

      const rowH = 7.5;
      tests.forEach((test, index) => {
        if (y + rowH > h - margin - 6) {
          drawFooter('Section 5 of 5 · Field Test Plan & Results');
          ensurePage(false);
          drawSectionHeader(
            'COM-05 (CONT.)',
            'FIELD TEST PLAN & RESULTS',
            'Continued field test register'
          );
          y = margin + 25;
          drawTableHeader();
        }
        if (test.status === 'failed') {
          doc.setFillColor(254, 242, 242);
          doc.rect(margin, y, contentW, rowH, 'F');
        } else if (index % 2 === 0) {
          doc.setFillColor(248, 250, 252);
          doc.rect(margin, y, contentW, rowH, 'F');
        }
        doc.setDrawColor(226, 232, 240);
        doc.setLineWidth(0.18);
        doc.line(margin, y + rowH, margin + contentW, y + rowH);

        let x = margin + 2;
        const ty = y + 4.8;
        const statusMeta = FIELD_TEST_STATUS_META[test.status];
        const evidenceCount = test.evidence?.length || 0;
        const techDate = `${test.testedBy || '—'}${
          test.testedAt ? ` · ${formatFieldDate(test.testedAt)}` : ''
        }`;

        doc.setFont('courier', 'bold');
        doc.setFontSize(6.8);
        doc.setTextColor(15, 23, 42);
        doc.text(fitText(resolveFieldTargetSheetLabel(test.target, sheets), 14), x, ty);
        x += colWidths[0];

        doc.setFont('helvetica', 'bold');
        doc.text(fitText(resolveFieldTargetLabel(test.target, sheets), 25), x, ty);
        x += colWidths[1];

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.4);
        doc.setTextColor(51, 65, 85);
        const testText = `${test.title}${test.expectedResult ? ` — Expected: ${test.expectedResult}` : ''}`;
        doc.text(fitText(testText, 42), x, ty);
        x += colWidths[2];

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.3);
        if (test.status === 'failed') doc.setTextColor(185, 28, 28);
        else if (test.status === 'passed') doc.setTextColor(4, 120, 87);
        else if (test.status === 'blocked') doc.setTextColor(180, 83, 9);
        else doc.setTextColor(71, 85, 105);
        doc.text(statusMeta?.label || test.status, x, ty);
        x += colWidths[3];

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.4);
        doc.setTextColor(51, 65, 85);
        const actualText = `${test.actualResult || '—'}${
          evidenceCount > 0 ? ` · ${evidenceCount} photo${evidenceCount === 1 ? '' : 's'}` : ''
        }`;
        doc.text(fitText(actualText, 36), x, ty);
        x += colWidths[4];

        doc.setTextColor(71, 85, 105);
        doc.text(fitText(techDate, 24), x, ty);

        y += rowH;
      });
    }

    drawFooter('Section 5 of 5 · Field Test Plan & Results');
  }

  return pagesAdded;
}

export function createAsBuiltReportPdf(
  sheets: CanvasSheet[],
  metadata: ProjectMetadata
): jsPDF {
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'letter',
  });
  appendAsBuiltReportPages(doc, sheets, metadata, { startWithAddPage: false });
  return doc;
}

export function exportAsBuiltReportPdf(
  sheets: CanvasSheet[],
  metadata: ProjectMetadata
): void {
  const doc = createAsBuiltReportPdf(sheets, metadata);
  const slug = (metadata.name || 'SchemAV_Project').replace(/[^a-zA-Z0-9_-]/g, '_');
  doc.save(`${slug}_AsBuilt_Commissioning_Report.pdf`);
}
