import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveWheelNavigation,
  computeGridTileOffset,
  shouldStartCanvasPan,
  isPanSurfaceLocked,
  hasExceededDragThreshold,
  computeFitToContentViewport,
  zoomAroundAnchor,
  MIN_ZOOM,
  MAX_ZOOM,
} from './canvasNavigation';

test('unified wheel: two-finger scroll pans smoothly with sub-pixel precision without zooming', () => {
  const result = resolveWheelNavigation(
    {
      deltaX: 12.4,
      deltaY: -0.6,
      deltaMode: 0,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      cursorX: 500,
      cursorY: 300,
    },
    { zoom: 0.75, pan: { x: 100, y: 80 } }
  );

  assert.equal(result.type, 'pan');
  if (result.type === 'pan') {
    assert.ok(Math.abs(result.pan.x - 87.6) < 1e-6);
    assert.ok(Math.abs(result.pan.y - 80.6) < 1e-6);
  }
});

test('unified wheel: Shift + vertical scroll pans horizontally for 1D mouse wheels', () => {
  const result = resolveWheelNavigation(
    {
      deltaX: 0,
      deltaY: 80,
      deltaMode: 0,
      ctrlKey: false,
      metaKey: false,
      shiftKey: true,
      cursorX: 300,
      cursorY: 200,
    },
    { zoom: 1, pan: { x: 10, y: 20 } }
  );

  assert.equal(result.type, 'pan');
  if (result.type === 'pan') {
    assert.deepEqual(result.pan, { x: -70, y: 20 });
  }
});

test('unified wheel: pinch-to-zoom (ctrlKey) and Cmd+scroll zoom smoothly anchored at cursor', () => {
  const start = { zoom: 1, pan: { x: 100, y: 50 } };
  const cursorX = 400;
  const cursorY = 250;
  const worldBeforeX = (cursorX - start.pan.x) / start.zoom;
  const worldBeforeY = (cursorY - start.pan.y) / start.zoom;

  const pinch = resolveWheelNavigation(
    {
      deltaX: 0,
      deltaY: -20,
      deltaMode: 0,
      ctrlKey: true,
      metaKey: false,
      shiftKey: false,
      cursorX,
      cursorY,
    },
    start
  );

  assert.equal(pinch.type, 'zoom');
  if (pinch.type === 'zoom') {
    assert.ok(pinch.zoom > start.zoom, 'negative pinch deltaY should zoom in');
    const worldAfterX = (cursorX - pinch.pan.x) / pinch.zoom;
    const worldAfterY = (cursorY - pinch.pan.y) / pinch.zoom;
    assert.ok(Math.abs(worldAfterX - worldBeforeX) < 0.01, 'world X should stay sub-pixel anchored');
    assert.ok(Math.abs(worldAfterY - worldBeforeY) < 0.01, 'world Y should stay sub-pixel anchored');
  }

  const cmdScroll = resolveWheelNavigation(
    {
      deltaX: 0,
      deltaY: -100,
      deltaMode: 0,
      ctrlKey: false,
      metaKey: true,
      shiftKey: false,
      cursorX,
      cursorY,
    },
    start
  );
  assert.equal(cmdScroll.type, 'zoom');
});

test('computeGridTileOffset wraps cleanly into [0, 100 * zoom) for negative and positive pan', () => {
  const pos = computeGridTileOffset(125, 250, 1);
  assert.deepEqual(pos, { x: 25, y: 50 });

  const neg = computeGridTileOffset(-30, -140, 1);
  assert.deepEqual(neg, { x: 70, y: 60 });

  const scaled = computeGridTileOffset(-25, 175, 0.5);
  // majorStep = 50 -> -25 mod 50 = 25, 175 mod 50 = 25
  assert.deepEqual(scaled, { x: 25, y: 25 });
});

test('zoomAroundAnchor clamps to MIN_ZOOM and MAX_ZOOM', () => {
  const atMax = zoomAroundAnchor({ zoom: MAX_ZOOM, pan: { x: 0, y: 0 } }, 99, 200, 200);
  assert.equal(atMax.zoom, MAX_ZOOM);

  const atMin = zoomAroundAnchor({ zoom: MIN_ZOOM, pan: { x: 0, y: 0 } }, 0.01, 200, 200);
  assert.equal(atMin.zoom, MIN_ZOOM);
});

test('shouldStartCanvasPan triggers on Pan tool, Option/Alt+left-drag, and middle-click', () => {
  assert.equal(shouldStartCanvasPan({ button: 0, altKey: false, currentTool: 'pan' }), true);
  assert.equal(shouldStartCanvasPan({ button: 0, altKey: true, currentTool: 'select' }), true);
  assert.equal(shouldStartCanvasPan({ button: 0, altKey: true, currentTool: 'wire' }), true);
  assert.equal(shouldStartCanvasPan({ button: 1, altKey: false, currentTool: 'select' }), true);
  assert.equal(shouldStartCanvasPan({ button: 1, altKey: false, currentTool: 'symbol' }), true);

  assert.equal(shouldStartCanvasPan({ button: 0, altKey: false, currentTool: 'select' }), false);
  assert.equal(shouldStartCanvasPan({ button: 0, altKey: false, currentTool: 'wire' }), false);
  assert.equal(shouldStartCanvasPan({ button: 2, altKey: false, currentTool: 'pan' }), false);
});

test('isPanSurfaceLocked locks canvas items during Pan tool, Option hold, or active pan', () => {
  assert.equal(isPanSurfaceLocked('pan', false, false), true);
  assert.equal(isPanSurfaceLocked('select', true, false), true);
  assert.equal(isPanSurfaceLocked('select', false, true), true);
  assert.equal(isPanSurfaceLocked('select', false, false), false);
});

test('hasExceededDragThreshold prevents accidental micro-drags under 5px', () => {
  assert.equal(hasExceededDragThreshold({ x: 100, y: 100 }, { x: 102, y: 103 }), false);
  assert.equal(hasExceededDragThreshold({ x: 100, y: 100 }, { x: 105, y: 100 }), true);
  assert.equal(hasExceededDragThreshold({ x: 100, y: 100 }, { x: 104, y: 104 }), true);
});

test('computeFitToContentViewport centers and fits placed devices within viewport bounds', () => {
  const fit = computeFitToContentViewport(
    [
      { x: 100, y: 100, width: 260, height: 200 },
      { x: 900, y: 400, width: 260, height: 220 },
    ],
    1200,
    800,
    60
  );

  assert.ok(fit.zoom > 0.85 && fit.zoom <= 1.15);
  const screenCenterX = 630 * fit.zoom + fit.pan.x;
  const screenCenterY = 360 * fit.zoom + fit.pan.y;
  assert.ok(Math.abs(screenCenterX - 600) <= 2);
  assert.ok(Math.abs(screenCenterY - 400) <= 2);

  const emptyFit = computeFitToContentViewport([], 1200, 800);
  assert.equal(emptyFit.zoom, 0.75);
});
