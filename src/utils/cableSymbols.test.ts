import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SYMBOL_PRESETS,
  evaluatePointAlongPolyline,
  projectPointOntoPolyline,
  findNearestCableForPoint,
  resolveSymbolWorldPosition,
  createSymbolFromPreset,
  getPolylineSamplePoints,
  getPresetByVariant,
} from './cableSymbols';
import { CableConnection } from '../types/cad';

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
