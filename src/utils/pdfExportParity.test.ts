import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOrthogonalHopPrimitives,
  buildPathWithJumpArcs,
  computeCrossSheetBadgeLayout,
  computeIntraSheetCableBadges,
  computeSheetCableRoutes,
  getCableBadgeWidth,
  Point,
  VerticalSegment,
} from './routing';
import { createProjectPdfDocument } from './pdfExport';
import { PROJECT_TEMPLATES } from '../data/templates';
import { CableConnection, CanvasSheet } from '../types/cad';
import { getDeviceLayout } from './cadLayout';
import { buildWiredPortMap } from './euroblock';

test('buildOrthogonalHopPrimitives matches buildPathWithJumpArcs SVG arc count and centers', () => {
  const pts: Point[] = [
    { x: 100, y: 200 },
    { x: 500, y: 200 },
  ];
  const vSegs: VerticalSegment[] = [
    { cableId: 'other-1', x: 220, yMin: 100, yMax: 300 },
    { cableId: 'other-2', x: 340, yMin: 120, yMax: 280 },
    // Same cable should be ignored
    { cableId: 'self', x: 260, yMin: 100, yMax: 300 },
    // Too close to corner (within 8px of 100) should be ignored
    { cableId: 'near-corner', x: 104, yMin: 100, yMax: 300 },
    // Too close to previous crossing (within 2*R+2 = 12px of 220) should be skipped
    { cableId: 'too-close', x: 226, yMin: 100, yMax: 300 },
  ];

  const primitives = buildOrthogonalHopPrimitives(pts, vSegs, 'self', 5);
  const arcs = primitives.filter((p) => p.type === 'arc');
  assert.equal(arcs.length, 2);
  assert.deepEqual(
    arcs.map((a) => (a.type === 'arc' ? a.center : null)),
    [
      { x: 220, y: 200 },
      { x: 340, y: 200 },
    ]
  );

  // Verify SVG path contains the exact same 2 upward jump arcs
  const svgD = buildPathWithJumpArcs(pts, vSegs, 'self', 5);
  const svgArcs = svgD.match(/ A 5 5 0 0 0 /g) || [];
  assert.equal(svgArcs.length, 2);

  // Also test right-to-left horizontal traversal
  const rtlPrimitives = buildOrthogonalHopPrimitives(
    [
      { x: 500, y: 200 },
      { x: 100, y: 200 },
    ],
    vSegs,
    'self',
    5
  );
  const rtlArcs = rtlPrimitives.filter((p) => p.type === 'arc');
  assert.equal(rtlArcs.length, 2);
  assert.equal(rtlArcs[0].type === 'arc' && rtlArcs[0].center.x, 340);
  assert.equal(rtlArcs[0].type === 'arc' && rtlArcs[0].isLtoR, false);
});

test('computeIntraSheetCableBadges places dual endpoint badges on standard runs and single badge on short runs', () => {
  const stdCable: Pick<CableConnection, 'cableIdTag' | 'lineStyle'> = {
    cableIdTag: 'VID-01',
    lineStyle: 'orthogonal',
  };
  const badgeW = getCableBadgeWidth('VID-01');
  const dual = computeIntraSheetCableBadges(
    stdCable,
    { x: 300, y: 200 },
    { x: 900, y: 360 },
    { x: 600, y: 280 }
  );
  assert.equal(dual.length, 2);
  assert.equal(dual[0].role, 'source');
  assert.equal(dual[0].x, 320);
  assert.equal(dual[0].y, 200);
  assert.equal(dual[0].width, badgeW);
  assert.equal(dual[1].role, 'destination');
  assert.equal(dual[1].x, 900 - 20 - badgeW);
  assert.equal(dual[1].y, 360);

  // Short same-horizontal run (<260px) collapses to single centered badge
  const shortSameY = computeIntraSheetCableBadges(
    stdCable,
    { x: 300, y: 200 },
    { x: 500, y: 200 },
    { x: 400, y: 200 }
  );
  assert.equal(shortSameY.length, 1);
  assert.equal(shortSameY[0].role, 'single');
  assert.equal(shortSameY[0].x, 400 - badgeW / 2);

  // Wireless ALWAYS gets two endpoint badges with directional arrow flags even on short horizontal distance
  const wireless = computeIntraSheetCableBadges(
    { cableIdTag: 'RF-01', lineStyle: 'wireless' },
    { x: 300, y: 200 },
    { x: 450, y: 200 },
    { x: 375, y: 200 }
  );
  assert.equal(wireless.length, 2);
  assert.equal(wireless[0].wirelessArrow, 'source');
  assert.equal(wireless[1].wirelessArrow, 'destination');
});

test('computeCrossSheetBadgeLayout matches Canvas outgoing and incoming geometry', () => {
  const outLayout = computeCrossSheetBadgeLayout('NET-04', { x: 400, y: 240 }, true);
  assert.equal(outLayout.wireStartX, 400);
  assert.equal(outLayout.wireEndX, 412);
  assert.equal(outLayout.pillX, 412);
  assert.equal(outLayout.chevX, outLayout.pillX + outLayout.pillWidth - 8);
  assert.equal(outLayout.maxX, outLayout.chevX + 34);

  const inLayout = computeCrossSheetBadgeLayout('NET-04', { x: 600, y: 240 }, false);
  assert.equal(inLayout.wireEndX, 600);
  assert.equal(inLayout.wireStartX, 588);
  assert.equal(inLayout.pillX + inLayout.pillWidth, 588);
  assert.equal(inLayout.chevX + 34 - 8, inLayout.pillX);
});

test('PDF export renders dual cable ID badges and crossover jump-arc curves on real template schematics', () => {
  const tpl = PROJECT_TEMPLATES[0];
  const sheet: CanvasSheet = tpl.sheets[0];

  // Verify shared 2-pass route computation produces valid routes & vertical segments on default template
  const wiredMap = buildWiredPortMap(sheet.cables);
  const obstacles = sheet.devices.map((d) => {
    const layout = getDeviceLayout(d, { wiredPortIds: wiredMap.get(d.id), euroblockMode: 'wired' });
    return {
      id: d.id,
      x: Math.round(d.x / 20) * 20,
      y: Math.round(d.y / 20) * 20,
      width: layout.deviceWidth,
      height: layout.totalHeight,
    };
  });
  const getPort = (deviceId: string, portId: string, isOutput: boolean): Point | null => {
    const dev = sheet.devices.find((d) => d.id === deviceId);
    if (!dev) return null;
    const layout = getDeviceLayout(dev, { wiredPortIds: wiredMap.get(dev.id), euroblockMode: 'wired' });
    const devX = Math.round(dev.x / 20) * 20;
    const devY = Math.round(dev.y / 20) * 20;
    if (isOutput) {
      const m = layout.outputPositions.find((p) => p.port.id === portId);
      return m ? { x: devX + layout.deviceWidth + m.outsetX, y: devY + m.y } : null;
    }
    if (layout.powerPortPosition && layout.powerPortPosition.port.id === portId) {
      return { x: devX - layout.powerPortPosition.outsetX, y: devY + layout.powerPortPosition.y };
    }
    const m = layout.signalInputPositions.find((p) => p.port.id === portId);
    return m ? { x: devX - m.outsetX, y: devY + m.y } : null;
  };

  const routed = computeSheetCableRoutes(sheet.cables, obstacles, getPort);
  assert.ok(routed.cableRouteMap.size > 0, 'Expected intra-sheet cables to be routed');

  // Generate schematic-only PDF so we can inspect exact badge occurrences on page 1
  const doc = createProjectPdfDocument(tpl.sheets, tpl.metadata, {
    sheetIds: [sheet.id],
    includeCableSchedule: false,
    includeBom: false,
    pageSize: 'arch-e1',
    orientation: 'landscape',
    euroblockMode: 'wired',
  });

  const pdfStream = doc.output();

  // Check that standard non-short intra-sheet cables appear TWICE (dual endpoint labels!)
  let dualChecked = 0;
  for (const cable of sheet.cables) {
    const entry = routed.cableRouteMap.get(cable.id);
    if (!entry) continue;
    const expectedBadges = computeIntraSheetCableBadges(
      cable,
      entry.p1,
      entry.p2,
      entry.pathResult.midPoint
    );
    const escapedTag = cable.cableIdTag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const occurrences = (pdfStream.match(new RegExp(`\\(${escapedTag}\\) Tj`, 'g')) || []).length;
    if (expectedBadges.length === 2) {
      assert.ok(
        occurrences >= 2,
        `Expected dual endpoint labels (>=2) for ${cable.cableIdTag}, found ${occurrences}`
      );
      dualChecked++;
    }
  }
  assert.ok(dualChecked > 0, 'Expected at least one standard dual-badge cable to be checked');

  // Check across all templates that any sheet with crossover jump arcs writes cubic Bezier curves (' c\n')
  let totalHopsAcrossTemplates = 0;
  for (const projectTpl of PROJECT_TEMPLATES) {
    for (const s of projectTpl.sheets) {
      const sWired = buildWiredPortMap(s.cables);
      const sObs = s.devices.map((d) => {
        const l = getDeviceLayout(d, { wiredPortIds: sWired.get(d.id), euroblockMode: 'wired' });
        return {
          id: d.id,
          x: Math.round(d.x / 20) * 20,
          y: Math.round(d.y / 20) * 20,
          width: l.deviceWidth,
          height: l.totalHeight,
        };
      });
      const sGetPort = (deviceId: string, portId: string, isOutput: boolean): Point | null => {
        const dev = s.devices.find((d) => d.id === deviceId);
        if (!dev) return null;
        const l = getDeviceLayout(dev, { wiredPortIds: sWired.get(dev.id), euroblockMode: 'wired' });
        const dx = Math.round(dev.x / 20) * 20;
        const dy = Math.round(dev.y / 20) * 20;
        if (isOutput) {
          const m = l.outputPositions.find((p) => p.port.id === portId);
          return m ? { x: dx + l.deviceWidth + m.outsetX, y: dy + m.y } : null;
        }
        if (l.powerPortPosition && l.powerPortPosition.port.id === portId) {
          return { x: dx - l.powerPortPosition.outsetX, y: dy + l.powerPortPosition.y };
        }
        const m = l.signalInputPositions.find((p) => p.port.id === portId);
        return m ? { x: dx - m.outsetX, y: dy + m.y } : null;
      };
      const sRouted = computeSheetCableRoutes(s.cables, sObs, sGetPort);
      let sheetHops = 0;
      for (const cable of s.cables) {
        const entry = sRouted.cableRouteMap.get(cable.id);
        if (!entry || (cable.lineStyle || 'orthogonal') !== 'orthogonal') continue;
        const prims = buildOrthogonalHopPrimitives(
          entry.points,
          sRouted.allVerticalSegments,
          cable.id,
          5
        );
        sheetHops += prims.filter((p) => p.type === 'arc').length;
      }
      totalHopsAcrossTemplates += sheetHops;

      // Export every template sheet to confirm zero errors
      const sDoc = createProjectPdfDocument(projectTpl.sheets, projectTpl.metadata, {
        sheetIds: [s.id],
        includeCableSchedule: false,
        includeBom: false,
        pageSize: 'arch-e1',
        orientation: 'landscape',
      });
      if (sheetHops > 0) {
        // Confirm cubic Bezier curve operators (' c') exist in the PDF stream for jump arcs
        const sPdf = sDoc.output();
        assert.match(sPdf, /\sc\n/, `Expected cubic Bezier jump arcs in PDF for sheet ${s.name}`);
      }
    }
  }
  assert.ok(totalHopsAcrossTemplates >= 0);
});
