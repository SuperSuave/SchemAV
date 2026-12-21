import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SYMBOL_PRESETS,
  evaluatePointAlongPolyline,
  projectPointOntoPolyline,
  findNearestCableForPoint,
  resolveSheetSymbolGeometries,
  resolveSymbolWorldPosition,
  createSymbolFromPreset,
  getPolylineSamplePoints,
  getPresetByVariant,
  getSymbolEstimatedSize,
} from './cableSymbols';
import { CableConnection } from '../types/cad';
import {
  computeSheetCableRoutes,
  resolveSheetBadgePlacements,
  RoutedSegment,
  ZoneObstacleBox,
} from './routing';
import { arrangeDevicesByLocation } from './locationGroups';
import { getDeviceLayout } from './cadLayout';
import { PROJECT_TEMPLATES } from '../data/templates';

const sampleCable: CableConnection = {
  id: 'cab-1',
  cableIdTag: 'V1001',
  fromDeviceId: 'dev-a',
  fromPortId: 'out-1',
  toDeviceId: 'dev-b',
  toPortId: 'in-1',
  color: '#EAB308',
  signalCategory: 'video',
  cableType: 'HDMI 2.0',
  lineStyle: 'orthogonal',
};

test('evaluatePointAlongPolyline tracks orthogonal S-path accurately with segment orientation', () => {
  const polyline = [
    { x: 100, y: 100 },
    { x: 200, y: 100 }, // 100px horizontal
    { x: 200, y: 300 }, // 200px vertical
    { x: 300, y: 300 }, // 100px horizontal (total = 400px)
  ];

  // Midpoint t=0.5 should be at distance 200px -> (200, 200) on the vertical segment
  const mid = evaluatePointAlongPolyline(polyline, 0.5);
  assert.equal(Math.round(mid.point.x), 200);
  assert.equal(Math.round(mid.point.y), 200);
  assert.equal(mid.orientation, 'vertical');

  // Quarter point t=0.125 -> distance 50px -> (150, 100) on first horizontal segment
  const q1 = evaluatePointAlongPolyline(polyline, 0.125);
  assert.equal(Math.round(q1.point.x), 150);
  assert.equal(Math.round(q1.point.y), 100);
  assert.equal(q1.orientation, 'horizontal');

  // Clamp out-of-range t values safely
  const start = evaluatePointAlongPolyline(polyline, -0.5);
  assert.equal(start.point.x, 100);
  assert.equal(start.point.y, 100);

  const end = evaluatePointAlongPolyline(polyline, 1.8);
  assert.equal(end.point.x, 300);
  assert.equal(end.point.y, 300);
});

test('projectPointOntoPolyline projects cursor onto closest cable segment and computes distance', () => {
  const polyline = [
    { x: 0, y: 100 },
    { x: 200, y: 100 },
    { x: 200, y: 300 },
  ];

  // Point 12px above first horizontal segment at x=100
  const projH = projectPointOntoPolyline({ x: 100, y: 88 }, polyline, 0);
  assert.equal(Math.round(projH.point.x), 100);
  assert.equal(Math.round(projH.point.y), 100);
  assert.equal(Math.round(projH.distance), 12);
  assert.equal(projH.orientation, 'horizontal');
  assert.ok(Math.abs(projH.t - 0.25) < 0.01);

  // Point 15px right of vertical segment at y=200
  const projV = projectPointOntoPolyline({ x: 215, y: 200 }, polyline, 0);
  assert.equal(Math.round(projV.point.x), 200);
  assert.equal(Math.round(projV.point.y), 200);
  assert.equal(Math.round(projV.distance), 15);
  assert.equal(projV.orientation, 'vertical');
  assert.ok(Math.abs(projV.t - 0.75) < 0.01);
});

test('findNearestCableForPoint snaps within threshold and ignores distant cables', () => {
  const map = new Map([
    ['cab-1', [{ x: 100, y: 100 }, { x: 400, y: 100 }]],
    ['cab-2', [{ x: 100, y: 300 }, { x: 400, y: 300 }]],
  ]);

  const nearCab1 = findNearestCableForPoint({ x: 250, y: 118 }, map, 40);
  assert.ok(nearCab1);
  assert.equal(nearCab1.cableId, 'cab-1');
  assert.ok(Math.abs(nearCab1.projection.t - 0.5) < 0.02);

  const tooFar = findNearestCableForPoint({ x: 250, y: 200 }, map, 40);
  assert.equal(tooFar, null);
});

test('resolveSymbolWorldPosition dynamically tracks cable movement and inherits cable color', () => {
  const preset = getPresetByVariant('textbox-callout');
  const sym = createSymbolFromPreset(preset, {
    x: 0,
    y: 0,
    attachedCableId: 'cab-1',
    cablePositionT: 0.5,
  });

  // Initial cable position
  const map1 = new Map([['cab-1', [{ x: 100, y: 100 }, { x: 300, y: 100 }]]]);
  const geom1 = resolveSymbolWorldPosition(sym, [sampleCable], map1);
  assert.equal(geom1.isAttached, true);
  assert.equal(geom1.anchor.x, 200);
  assert.equal(geom1.anchor.y, 100);
  assert.equal(geom1.position.x, 200 + (sym.offsetX ?? 0));
  assert.equal(geom1.position.y, 100 + (sym.offsetY ?? 0));
  assert.equal(geom1.resolvedColor, '#EAB308');
  assert.equal(geom1.attachedCableTag, 'V1001');

  // Move cable +80px vertically -> symbol follows automatically!
  const map2 = new Map([['cab-1', [{ x: 100, y: 180 }, { x: 300, y: 180 }]]]);
  const geom2 = resolveSymbolWorldPosition(sym, [sampleCable], map2);
  assert.equal(geom2.anchor.y, 180);
  assert.equal(geom2.position.y, 180 + (sym.offsetY ?? 0));

  // Unattached symbol uses its world (x, y)
  const freeSym = createSymbolFromPreset(preset, { x: 420, y: 260, attachedCableId: null });
  const geomFree = resolveSymbolWorldPosition(freeSym, [sampleCable], map2);
  assert.equal(geomFree.isAttached, false);
  assert.equal(geomFree.position.x, 420);
  assert.equal(geomFree.position.y, 260);
});

test('getPolylineSamplePoints densifies curved cables for smooth symbol projection', () => {
  const curvedCable: CableConnection = { ...sampleCable, lineStyle: 'curved' };
  const sampled = getPolylineSamplePoints(curvedCable, [
    { x: 100, y: 100 },
    { x: 500, y: 260 },
  ]);
  assert.ok(sampled.length >= 20);
  assert.equal(sampled[0].x, 100);
  assert.equal(sampled[sampled.length - 1].x, 500);
});

test('SYMBOL_PRESETS includes Text Box, AVIXA, and Page Reference categories', () => {
  const categories = new Set(SYMBOL_PRESETS.map((p) => p.category));
  assert.ok(categories.has('textbox'));
  assert.ok(categories.has('avixa'));
  assert.ok(categories.has('page-ref'));
  assert.ok(SYMBOL_PRESETS.filter((p) => p.category === 'avixa').length >= 6);
  assert.ok(SYMBOL_PRESETS.filter((p) => p.category === 'page-ref').length >= 4);
});

test('resolveSheetSymbolGeometries nudges callouts off neighboring wires and slides inline page-refs off zone borders', () => {
  const conduit = createSymbolFromPreset(getPresetByVariant('avixa-conduit-callout'), {
    x: 0,
    y: 0,
    attachedCableId: 'cab-1',
    cablePositionT: 0.5,
  });
  const pageRef = createSymbolFromPreset(getPresetByVariant('page-ref-out'), {
    x: 0,
    y: 0,
    attachedCableId: 'cab-1',
    cablePositionT: 0.5,
  });
  const poly = new Map([['cab-1', [{ x: 1000, y: 100 }, { x: 1000, y: 500 }]]]);
  const foreignWire: RoutedSegment = {
    cableId: 'cab-other',
    signalCategory: 'control',
    type: 'vertical',
    coord: 960,
    spanMin: 50,
    spanMax: 500,
  };
  const resolved = resolveSheetSymbolGeometries([conduit], [sampleCable], poly, {
    routedSegments: [foreignWire],
  });
  const cGeom = resolved.get(conduit.id)!;
  const cSz = getSymbolEstimatedSize(conduit);
  assert.equal(cGeom.anchor.x, 1000, 'Anchor must remain pinned to its own cable');
  assert.ok(
    cGeom.position.x - cSz.width / 2 >= foreignWire.coord ||
      cGeom.position.x + cSz.width / 2 <= foreignWire.coord,
    `Conduit callout should clear foreign wire x=${foreignWire.coord}: pos=${JSON.stringify(cGeom.position)}`
  );

  // Inline page-ref sitting on a horizontal cable straddling zone right border x=600
  const hPoly = new Map([['cab-1', [{ x: 300, y: 200 }, { x: 900, y: 200 }]]]);
  const zone: ZoneObstacleBox = { id: 'z1', x: 100, y: 100, width: 500, height: 300, memberDeviceIds: [] };
  const refResolved = resolveSheetSymbolGeometries([pageRef], [sampleCable], hPoly, {
    zones: [zone],
  });
  const rGeom = refResolved.get(pageRef.id)!;
  const rSz = getSymbolEstimatedSize(pageRef);
  assert.equal(rGeom.anchor.y, 200);
  const straddlesBorder =
    rGeom.position.x - rSz.width / 2 < 600 && rGeom.position.x + rSz.width / 2 > 600;
  assert.equal(straddlesBorder, false, `Page-ref should slide clear of zone border x=600: ${JSON.stringify(rGeom.position)}`);
});

test('Extron IN1608 template arranged by location has zero badge/symbol collisions with wires, badges, or zone borders', () => {
  const sheet = PROJECT_TEMPLATES[0].sheets[0];
  const wiredMap = new Map<string, Set<string>>();
  for (const c of sheet.cables) {
    if (!wiredMap.has(c.fromDeviceId)) wiredMap.set(c.fromDeviceId, new Set());
    if (!wiredMap.has(c.toDeviceId)) wiredMap.set(c.toDeviceId, new Set());
    wiredMap.get(c.fromDeviceId)!.add(c.fromPortId);
    wiredMap.get(c.toDeviceId)!.add(c.toPortId);
  }
  const arranged = arrangeDevicesByLocation(sheet.devices, sheet.cables, sheet.locationGroups || [], 'expanded');
  const obstacles = arranged.devices.map((d) => {
    const l = getDeviceLayout(d, { wiredPortIds: wiredMap.get(d.id), euroblockMode: 'expanded' });
    return { id: d.id, x: d.x, y: d.y, width: l.deviceWidth, height: l.totalHeight };
  });
  const zones: ZoneObstacleBox[] = arranged.locationGroups.map((z) => ({
    id: z.id,
    x: z.x,
    y: z.y,
    width: z.width,
    height: z.height,
    memberDeviceIds: arranged.devices
      .filter((d) => d.location?.toLowerCase().startsWith(z.name.toLowerCase()))
      .map((d) => d.id),
  }));
  const getPort = (devId: string, portId: string, isOut: boolean) => {
    const d = arranged.devices.find((x) => x.id === devId);
    if (!d) return null;
    const l = getDeviceLayout(d, { wiredPortIds: wiredMap.get(d.id), euroblockMode: 'expanded' });
    const entry = (isOut ? l.outputPositions : l.signalInputPositions).find((p) => p.port.id === portId);
    return entry ? { x: isOut ? d.x + l.deviceWidth + entry.outsetX : d.x - entry.outsetX, y: d.y + entry.y } : null;
  };
  const routed = computeSheetCableRoutes(sheet.cables, obstacles, getPort, undefined, zones);
  const poly = new Map<string, Array<{ x: number; y: number }>>();
  sheet.cables.forEach((c) => {
    const r = routed.cableRouteMap.get(c.id);
    if (r) poly.set(c.id, r.points);
  });
  const badgeMap = resolveSheetBadgePlacements({
    cables: sheet.cables,
    cableRouteMap: routed.cableRouteMap,
    allRoutedSegments: routed.allRoutedSegments,
    obstacles,
    zones,
  });
  const allBadges = Array.from(badgeMap.values()).flat();
  const symMap = resolveSheetSymbolGeometries(sheet.symbols || [], sheet.cables, poly, {
    badges: allBadges,
    routedSegments: routed.allRoutedSegments,
    obstacles,
    zones,
  });

  for (const c of sheet.cables) {
    for (const b of badgeMap.get(c.id) || []) {
      for (const z of zones) {
        const hitL = b.x < z.x && b.x + b.width > z.x && b.y + 9 > z.y && b.y - 9 < z.y + z.height;
        const hitR = b.x < z.x + z.width && b.x + b.width > z.x + z.width && b.y + 9 > z.y && b.y - 9 < z.y + z.height;
        const hitHdr = b.x < z.x + z.width && b.x + b.width > z.x && b.y - 9 < z.y && b.y + 9 > z.y - 34;
        assert.equal(hitL || hitR || hitHdr, false, `Badge ${b.label} hit zone border`);
      }
      for (const s of routed.allRoutedSegments) {
        if (s.cableId === c.id) continue;
        if (s.type === 'vertical') {
          const hit = s.coord > b.x - 1 && s.coord < b.x + b.width + 1 && s.spanMax > b.y - 9 && s.spanMin < b.y + 9;
          assert.equal(hit, false, `Badge ${b.label} crossed vertical wire ${s.cableId}`);
        }
      }
    }
  }
  for (let i = 0; i < allBadges.length; i++) {
    for (let j = i + 1; j < allBadges.length; j++) {
      const a = allBadges[i];
      const b = allBadges[j];
      const overlap = a.x < b.x + b.width && a.x + a.width > b.x && a.y - 9 < b.y + 9 && a.y + 9 > b.y - 9;
      assert.equal(overlap, false, `Badges overlapped: ${a.label} vs ${b.label}`);
    }
  }
  for (const sym of sheet.symbols || []) {
    const g = symMap.get(sym.id)!;
    const sz = getSymbolEstimatedSize(sym);
    const sx1 = g.position.x - sz.width / 2;
    const sy1 = g.position.y - sz.height / 2;
    const sx2 = g.position.x + sz.width / 2;
    const sy2 = g.position.y + sz.height / 2;
    for (const s of routed.allRoutedSegments) {
      if (s.cableId === sym.attachedCableId) continue;
      if (s.type === 'vertical') {
        assert.equal(
          s.coord > sx1 && s.coord < sx2 && s.spanMax > sy1 && s.spanMin < sy2,
          false,
          `Symbol ${sym.text} hit vertical wire ${s.cableId}`
        );
      } else {
        assert.equal(
          s.coord > sy1 && s.coord < sy2 && s.spanMax > sx1 && s.spanMin < sx2,
          false,
          `Symbol ${sym.text} hit horizontal wire ${s.cableId}`
        );
      }
    }
    for (const b of allBadges) {
      assert.equal(
        sx1 < b.x + b.width && sx2 > b.x && sy1 < b.y + 9 && sy2 > b.y - 9,
        false,
        `Symbol ${sym.text} overlapped badge ${b.label}`
      );
    }
    for (const z of zones) {
      const hitL = sx1 < z.x && sx2 > z.x && sy2 > z.y && sy1 < z.y + z.height;
      const hitR = sx1 < z.x + z.width && sx2 > z.x + z.width && sy2 > z.y && sy1 < z.y + z.height;
      const hitT = sx2 > z.x && sx1 < z.x + z.width && sy1 < z.y && sy2 > z.y;
      const hitB = sx2 > z.x && sx1 < z.x + z.width && sy1 < z.y + z.height && sy2 > z.y + z.height;
      assert.equal(hitL || hitR || hitT || hitB, false, `Symbol ${sym.text} hit zone border`);
    }
  }
});
