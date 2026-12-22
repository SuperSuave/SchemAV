import test from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import type { CanvasSheet, CableConnection, PlacedDevice, PortDefinition } from '../types/cad';
import {
  buildProjectSearchIndex,
  getCachedProjectSearchIndex,
  searchProjectIndex,
} from './projectSearch';
import type { ProjectSearchIndexCache } from './projectSearch';
import {
  buildDeviceLayoutMap,
  buildDevicePortCoordinateIndex,
  getDevicePortCoordinateKey,
} from './cadLayout';
import { buildWiredPortMap } from './euroblock';
import { computeSheetCableRoutes } from './routing';
import { getPortSideOnDevice } from './portUtils';
import {
  MAX_ZOOM,
  MIN_ZOOM,
  computeFitToContentViewport,
} from './canvasNavigation';

/**
 * Large-project stress fixture:
 * 50 sheets x 60 devices = 3,000 devices
 * 3,000 devices x 8 ports = 24,000 searchable ports
 * 50 sheets x 40 cables = 2,000 cables
 */
const SHEET_COUNT = 50;
const DEVICES_PER_SHEET = 60;
const INPUT_COUNT = 4;
const OUTPUT_COUNT = 4;
const CABLES_PER_SHEET = 40;
const DEVICE_WIDTH = 260;
const DEVICE_HEIGHT = 200;

// Generous ceilings: these catch accidental O(n^2) scans without being flaky on slow CI machines.
const INDEX_BUILD_BUDGET_MS = 3000;
const SEARCH_BATCH_BUDGET_MS = 2500;
const DRAWING_PREP_BUDGET_MS = 1500;
const ROUTING_BUDGET_MS = 2000;

function buildLargeProject(): CanvasSheet[] {
  const sheets: CanvasSheet[] = [];

  for (let sheetIndex = 0; sheetIndex < SHEET_COUNT; sheetIndex++) {
    const sheetNo = sheetIndex + 1;
    const sheetId = `stress-sheet-${sheetNo}`;
    const sheetNumber = `AV-${101 + sheetIndex}`;
    const sheetName = `Floor ${sheetNo} AV Rack`;
    const devices: PlacedDevice[] = [];

    for (let deviceIndex = 0; deviceIndex < DEVICES_PER_SHEET; deviceIndex++) {
      const deviceNo = deviceIndex + 1;
      const columns = 6;
      const inputs: PortDefinition[] = Array.from({ length: INPUT_COUNT }, (_, i) => ({
        id: `in-${i + 1}`,
        name: `Input ${i + 1}`,
        direction: 'input',
        signalCategory: i % 2 === 0 ? 'video' : 'audio-line',
        connectorType: i % 2 === 0 ? 'HDMI' : 'Euroblock',
      }));
      const outputs: PortDefinition[] = Array.from({ length: OUTPUT_COUNT }, (_, i) => ({
        id: `out-${i + 1}`,
        name: i < 3 ? `HDMI Out ${i + 1}` : `Network Out ${i + 1}`,
        direction: 'output',
        signalCategory: i < 3 ? 'video' : 'network',
        connectorType: i < 3 ? 'HDMI' : 'RJ45',
      }));

      devices.push({
        id: `dev-${sheetNo}-${deviceNo}`,
        templateId: 'tpl-stress',
        deviceTag: `DEV-${sheetNo}-${deviceNo}`,
        customName: `Room ${sheetNo} Device ${deviceNo}`,
        model: deviceIndex % 2 === 0 ? 'DTP CrossPoint 4K' : 'Core 110f DSP',
        modelNumber: `MOD-${deviceIndex % 12}`,
        manufacturer: deviceIndex % 2 === 0 ? 'Extron' : 'Q-SYS',
        category: deviceIndex % 2 === 0 ? 'video-switch' : 'dsp',
        x: 120 + (deviceIndex % columns) * 420,
        y: 120 + Math.floor(deviceIndex / columns) * 360,
        width: DEVICE_WIDTH,
        height: DEVICE_HEIGHT,
        ipAddress: `10.${sheetNo}.${deviceNo}.10`,
        hostname: `dev-${sheetNo}-${deviceNo}.av.local`,
        location: `Rack ${sheetNo}`,
        inputs,
        outputs,
      });
    }

    const cables: CableConnection[] = [];
    for (let cableIndex = 0; cableIndex < CABLES_PER_SHEET; cableIndex++) {
      const fromDev = devices[cableIndex % devices.length];
      const toDev = devices[(cableIndex + 1) % devices.length];
      cables.push({
        id: `cable-${sheetNo}-${cableIndex + 1}`,
        cableIdTag: `C-${sheetNo}-${cableIndex + 1}`,
        fromDeviceId: fromDev.id,
        fromPortId: 'out-1',
        toDeviceId: toDev.id,
        // Every fourth link lands on a wired Euroblock input so layouts exercise CS-X expansion.
        toPortId: cableIndex % 4 === 3 ? 'in-2' : 'in-1',
        color: '#EAB308',
        signalCategory: 'video',
        cableType: 'HDMI',
        lineStyle: 'orthogonal',
      });
    }

    sheets.push({
      id: sheetId,
      name: sheetName,
      sheetNumber,
      description: `Stress sheet ${sheetNo} with ${DEVICES_PER_SHEET} devices`,
      devices,
      cables,
      annotations: [],
    });
  }

  return sheets;
}

test('large project stress: index build and fast target lookups', () => {
  const sheets = buildLargeProject();
  assert.equal(sheets.length, 50);
  assert.equal(sheets.reduce((sum, sheet) => sum + sheet.devices.length, 0), 3000);
  assert.equal(sheets.reduce((sum, sheet) => sum + sheet.cables.length, 0), 2000);

  const buildStart = performance.now();
  const index = buildProjectSearchIndex(sheets);
  const buildMs = performance.now() - buildStart;

  assert.deepEqual(index.stats, { sheets: 50, devices: 3000, ports: 24000 });
  assert.equal(index.entries.length, 50 + 3000 + 24000);
  assert.ok(
    buildMs < INDEX_BUILD_BUDGET_MS,
    `index build took ${buildMs.toFixed(1)} ms (budget ${INDEX_BUILD_BUDGET_MS} ms)`
  );
  console.log(
    `[stress] Indexed ${index.stats.sheets} sheets, ${index.stats.devices} devices, ${index.stats.ports} ports in ${buildMs.toFixed(1)} ms`
  );

  // Sheet lookup by compact number
  const sheetHit = searchProjectIndex(index, 'av131', { type: 'sheet' });
  assert.equal(sheetHit.results[0].sheetId, 'stress-sheet-31');
  assert.equal(sheetHit.results[0].sheetNumber, 'AV-131');
  assert.equal(sheetHit.results[0].matchedField, 'Sheet number');
  assert.equal(sheetHit.counts.sheet, 1);

  // Device lookup by compact tag
  const deviceHit = searchProjectIndex(index, 'dev2417', { type: 'device' });
  assert.equal(deviceHit.results[0].deviceId, 'dev-24-17');
  assert.equal(deviceHit.results[0].deviceTag, 'DEV-24-17');
  assert.equal(deviceHit.results[0].sheetId, 'stress-sheet-24');
  assert.equal(deviceHit.counts.device, 1);

  // Device lookup by IP address
  const ipHit = searchProjectIndex(index, '10.24.17.10', { type: 'device' });
  assert.equal(ipHit.results[0].deviceId, 'dev-24-17');
  assert.equal(ipHit.results[0].matchedField, 'IP address');

  // Port lookup combining device tag + port name
  const portHit = searchProjectIndex(index, 'DEV-24-17 HDMI Out 3', { type: 'port' });
  assert.equal(portHit.results[0].type, 'port');
  assert.equal(portHit.results[0].deviceId, 'dev-24-17');
  assert.equal(portHit.results[0].portId, 'out-3');
  assert.equal(portHit.results[0].portConnector, 'HDMI');
  assert.equal(portHit.results[0].sheetId, 'stress-sheet-24');
  assert.equal(portHit.results[0].subtitle, 'Output · DEV-24-17 · Room 24 Device 17');
  assert.equal(portHit.counts.port, 1);

  // Broad query reports full counts but only returns the requested page
  const broad = searchProjectIndex(index, 'Extron CrossPoint', { type: 'device' });
  assert.equal(broad.counts.device, 1500);
  assert.equal(broad.filteredMatches, 1500);
  assert.equal(broad.results.length, 80);
  assert.equal(broad.limited, true);
});

test('large project stress: 60 mixed navigation searches stay fast', () => {
  const sheets = buildLargeProject();
  const index = buildProjectSearchIndex(sheets);

  interface ExpectedCase {
    query: string;
    type: 'sheet' | 'device' | 'port';
    sheetId: string;
    deviceId?: string;
    portId?: string;
  }

  const cases: ExpectedCase[] = [];
  for (let i = 0; i < 20; i++) {
    const sheetIndex = (i * 2) % SHEET_COUNT;
    const sheetNo = sheetIndex + 1;
    cases.push({
      query: `AV-${101 + sheetIndex}`,
      type: 'sheet',
      sheetId: `stress-sheet-${sheetNo}`,
    });
  }
  for (let i = 0; i < 20; i++) {
    const sheetIndex = (i * 3) % SHEET_COUNT;
    const deviceIndex = (i * 7) % DEVICES_PER_SHEET;
    const sheetNo = sheetIndex + 1;
    const deviceNo = deviceIndex + 1;
    cases.push({
      query: `DEV-${sheetNo}-${deviceNo}`,
      type: 'device',
      sheetId: `stress-sheet-${sheetNo}`,
      deviceId: `dev-${sheetNo}-${deviceNo}`,
    });
  }
  for (let i = 0; i < 20; i++) {
    const sheetIndex = (i * 5) % SHEET_COUNT;
    const deviceIndex = (i * 11) % DEVICES_PER_SHEET;
    const sheetNo = sheetIndex + 1;
    const deviceNo = deviceIndex + 1;
    cases.push({
      query: `DEV-${sheetNo}-${deviceNo} HDMI Out 1`,
      type: 'port',
      sheetId: `stress-sheet-${sheetNo}`,
      deviceId: `dev-${sheetNo}-${deviceNo}`,
      portId: 'out-1',
    });
  }

  const start = performance.now();
  for (const expected of cases) {
    const response = searchProjectIndex(index, expected.query, { type: expected.type });
    const top = response.results[0];
    assert.ok(top, `expected a result for ${expected.query}`);
    assert.equal(top.type, expected.type, `type for ${expected.query}`);
    assert.equal(top.sheetId, expected.sheetId, `sheet for ${expected.query}`);
    if (expected.deviceId) {
      assert.equal(top.deviceId, expected.deviceId, `device for ${expected.query}`);
    }
    if (expected.portId) {
      assert.equal(top.portId, expected.portId, `port for ${expected.query}`);
    }
  }
  const elapsed = performance.now() - start;
  assert.ok(
    elapsed < SEARCH_BATCH_BUDGET_MS,
    `60 searches took ${elapsed.toFixed(1)} ms (budget ${SEARCH_BATCH_BUDGET_MS} ms)`
  );
  console.log(
    `[stress] ${cases.length} navigation searches in ${elapsed.toFixed(1)} ms (${(elapsed / cases.length).toFixed(2)} ms/search)`
  );
});

test('large project stress: cached index makes reopen instant until sheets change', () => {
  const sheets = buildLargeProject();
  const cache: ProjectSearchIndexCache = { sheets: null, index: null };
  const first = getCachedProjectSearchIndex(cache, sheets);

  const cachedStart = performance.now();
  const second = getCachedProjectSearchIndex(cache, sheets);
  const cachedMs = performance.now() - cachedStart;
  assert.equal(second, first);
  assert.ok(cachedMs < 25, `cached index lookup took ${cachedMs.toFixed(2)} ms`);

  const editedSheets = [...sheets];
  const rebuilt = getCachedProjectSearchIndex(cache, editedSheets);
  assert.notEqual(rebuilt, first);
  assert.deepEqual(rebuilt.stats, first.stats);
  console.log(`[stress] Cached index reopen lookup ${cachedMs.toFixed(2)} ms`);
});

test('large project stress: routing a 60-device / 40-cable sheet stays fast', () => {
  const sheet = buildLargeProject()[0];
  const deviceById = new Map(sheet.devices.map((device) => [device.id, device]));
  const wiredPortMap = buildWiredPortMap(sheet.cables);
  const layoutByDeviceId = buildDeviceLayoutMap(sheet.devices, { wiredPortMap });
  const obstacles = sheet.devices.map((device) => {
    const layout = layoutByDeviceId.get(device.id)!;
    return {
      id: device.id,
      x: Math.round(device.x / 20) * 20,
      y: Math.round(device.y / 20) * 20,
      width: layout.deviceWidth,
      height: layout.totalHeight,
    };
  });

  // Shared production helper: precomputed grid-locked port centers instead of rescanning devices.
  const portCoordinates = buildDevicePortCoordinateIndex(sheet.devices, layoutByDeviceId);
  const getPortCoordinates = (deviceId: string, portId: string, isOutput: boolean) => {
    const entry = portCoordinates.get(getDevicePortCoordinateKey(deviceId, portId));
    if (!entry) return null;
    return isOutput ? entry.right ?? entry.left ?? null : entry.left ?? entry.right ?? null;
  };
  const getPortSide = (deviceId: string, portId: string) =>
    getPortSideOnDevice(deviceById.get(deviceId), portId);

  const start = performance.now();
  const routed = computeSheetCableRoutes(
    sheet.cables,
    obstacles,
    getPortCoordinates,
    getPortSide
  );
  const elapsed = performance.now() - start;

  assert.equal(sheet.cables.length, 40);
  assert.equal(routed.cableRouteMap.size, 40);
  for (const cable of sheet.cables) {
    const route = routed.cableRouteMap.get(cable.id);
    assert.ok(route && route.points.length >= 2, `expected a route for ${cable.id}`);
  }
  assert.ok(
    elapsed < ROUTING_BUDGET_MS,
    `routing 40 cables took ${elapsed.toFixed(1)} ms (budget ${ROUTING_BUDGET_MS} ms)`
  );
  console.log(
    `[stress] Routed ${routed.cableRouteMap.size} cables across ${sheet.devices.length} devices in ${elapsed.toFixed(1)} ms`
  );
});

test('large project stress: drawing geometry prep for 3,000 devices stays fast', () => {
  const sheets = buildLargeProject();
  const rects: Array<{ x: number; y: number; width: number; height: number }> = [];

  const start = performance.now();
  let totalDeviceHeight = 0;
  for (const sheet of sheets) {
    const wiredPortMap = buildWiredPortMap(sheet.cables);
    const layoutByDeviceId = buildDeviceLayoutMap(sheet.devices, { wiredPortMap });
    for (const device of sheet.devices) {
      const layout = layoutByDeviceId.get(device.id)!;
      totalDeviceHeight += layout.totalHeight;
      rects.push({
        x: device.x,
        y: device.y,
        width: layout.deviceWidth,
        height: layout.totalHeight,
      });
    }
  }
  const fit = computeFitToContentViewport(rects, 1440, 900);
  const elapsed = performance.now() - start;

  assert.equal(rects.length, 3000);
  assert.ok(totalDeviceHeight > 0);
  assert.ok(Number.isFinite(fit.zoom));
  assert.ok(fit.zoom >= MIN_ZOOM && fit.zoom <= MAX_ZOOM);
  assert.ok(Number.isFinite(fit.pan.x) && Number.isFinite(fit.pan.y));
  assert.ok(
    elapsed < DRAWING_PREP_BUDGET_MS,
    `device layout + fit prep took ${elapsed.toFixed(1)} ms (budget ${DRAWING_PREP_BUDGET_MS} ms)`
  );
  console.log(
    `[stress] Layout + fit prep for ${rects.length} devices in ${elapsed.toFixed(1)} ms (fit zoom ${fit.zoom})`
  );
});
