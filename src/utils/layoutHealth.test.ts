import test from 'node:test';
import assert from 'node:assert/strict';
import { PROJECT_TEMPLATES } from '../data/templates';
import {
  CableConnection,
  LocationGroup,
  PlacedDevice,
  PortDefinition,
  SignalCategory,
} from '../types/cad';
import { getDeviceLayout } from './cadLayout';
import { buildWiredPortMap } from './euroblock';
import { autoCleanSheetLayout, computeSheetLayoutReport } from './layoutHealth';
import { createLocationGroup } from './locationGroups';
import { computeWorkspaceSheetGeometry } from './pdfPageSizes';
import { computeSheetCableRoutes, LABEL_OFFSET, resolveSheetBadgePlacements } from './routing';

function makePort(
  id: string,
  direction: 'input' | 'output',
  signalCategory: SignalCategory,
  connectorType: PortDefinition['connectorType'] = 'HDMI'
): PortDefinition {
  return { id, name: id.toUpperCase(), direction, signalCategory, connectorType };
}

function makeDevice(overrides: Partial<PlacedDevice> & { id: string }): PlacedDevice {
  return {
    templateId: 'tpl-test',
    deviceTag: overrides.id.toUpperCase(),
    model: 'Test Model',
    manufacturer: 'TestCo',
    category: 'video-switch',
    x: 400,
    y: 400,
    width: 260,
    height: 160,
    inputs: [],
    outputs: [],
    ...overrides,
  };
}

function makeCable(
  id: string,
  from: PlacedDevice,
  fromPortId: string,
  to: PlacedDevice,
  toPortId: string,
  signalCategory: SignalCategory,
  waypoints?: Array<{ x: number; y: number }>
): CableConnection {
  return {
    id,
    cableIdTag: `${signalCategory.slice(0, 1).toUpperCase()}${id}`,
    fromDeviceId: from.id,
    fromPortId,
    toDeviceId: to.id,
    toPortId,
    signalCategory,
    cableType: signalCategory,
    color: '#38bdf8',
    lineStyle: 'orthogonal',
    waypoints,
  };
}

test('computeSheetLayoutReport flags out-of-bounds devices and overlapping location zones', () => {
  const pc = makeDevice({
    id: 'pc',
    category: 'video-source',
    x: 20, // inside 0.75" non-printable margin (< 80)
    y: 30,
    location: 'Lectern',
    outputs: [makePort('out-v', 'output', 'video', 'HDMI')],
  });
  const disp = makeDevice({
    id: 'disp',
    category: 'display',
    x: 700,
    y: 400,
    location: 'Wall',
    inputs: [makePort('in-v', 'input', 'video', 'HDMI')],
  });
  const zones: LocationGroup[] = [
    createLocationGroup({ name: 'Lectern', x: 100, y: 100, width: 420, height: 320, color: '#38bdf8' }),
    createLocationGroup({ name: 'Wall', x: 380, y: 200, width: 420, height: 320, color: '#a78bfa' }),
  ];
  const cables = [makeCable('c1', pc, 'out-v', disp, 'in-v', 'video')];

  const report = computeSheetLayoutReport({ devices: [pc, disp], cables, locationGroups: zones }, 'wired');

  assert.deepEqual(report.outOfBoundsDevices, ['pc']);
  assert.equal(report.overlappingZones.length, 1);
  assert.ok(report.issueCount >= 2, `Expected >= 2 issues, got ${report.issueCount}`);
  assert.ok(report.issues.some((i) => i.deviceId === 'pc'));
});

test('autoCleanSheetLayout fixes dirty layout and clears waypoints only on flagged cables', () => {
  const srcA = makeDevice({
    id: 'srcA',
    category: 'video-source',
    x: 10, // OOB
    y: 200,
    location: 'Lectern',
    outputs: [makePort('v1', 'output', 'video', 'HDMI')],
  });
  const srcB = makeDevice({
    id: 'srcB',
    category: 'audio-source',
    x: 200,
    y: 620,
    location: 'Lectern',
    outputs: [makePort('a1', 'output', 'audio-line', 'Euroblock')],
  });
  const mid = makeDevice({
    id: 'mid',
    category: 'video-switch',
    x: 900,
    y: 400,
    location: 'Rack',
    inputs: [
      makePort('in-v', 'input', 'video', 'HDMI'),
      makePort('in-a', 'input', 'audio-line', 'Euroblock'),
    ],
    outputs: [makePort('out-v', 'output', 'video', 'HDMI')],
  });
  const dst = makeDevice({
    id: 'dst',
    category: 'display',
    x: 1500,
    y: 400,
    location: 'Display Wall',
    inputs: [makePort('in-v', 'input', 'video', 'HDMI')],
  });

  // Deliberately overlapping zones
  const zones: LocationGroup[] = [
    createLocationGroup({ name: 'Lectern', x: 80, y: 120, width: 600, height: 680, color: '#38bdf8' }),
    createLocationGroup({ name: 'Rack', x: 500, y: 200, width: 600, height: 480, color: '#22c55e' }),
    createLocationGroup({ name: 'Display Wall', x: 1400, y: 200, width: 420, height: 340, color: '#eab308' }),
  ];

  const badWaypoints = [{ x: 10, y: 40 }, { x: 10, y: 440 }]; // leaves safe bounds
  const healthyWaypoints = [{ x: 1280, y: 480 }, { x: 1280, y: 480 }];

  const cables = [
    makeCable('bad', srcA, 'v1', mid, 'in-v', 'video', badWaypoints),
    makeCable('ok', mid, 'out-v', dst, 'in-v', 'video', healthyWaypoints),
    makeCable('aud', srcB, 'a1', mid, 'in-a', 'audio-line'),
  ];

  const res = autoCleanSheetLayout({ devices: [srcA, srcB, mid, dst], cables, locationGroups: zones }, 'wired');

  assert.equal(res.modeUsed, 'by-location');
  assert.ok(res.beforeReport.issueCount >= 3, `Expected dirty beforeReport, got ${res.beforeReport.issueCount}`);
  assert.equal(res.afterReport.outOfBoundsDevices.length, 0);
  assert.equal(res.afterReport.outOfBoundsCables.length, 0);
  assert.equal(res.afterReport.overlappingZones.length, 0);
  assert.equal(res.afterReport.deviceCollisionCables.length, 0);
  assert.equal(res.afterReport.unlikeOverlapCables.length, 0);
  assert.ok(res.afterReport.issueCount < res.beforeReport.issueCount);

  const badCableAfter = res.cables.find((c) => c.id === 'bad')!;
  const okCableAfter = res.cables.find((c) => c.id === 'ok')!;
  assert.equal(badCableAfter.waypoints?.length ?? 0, 0, 'Flagged cable waypoints should be cleared');
  assert.deepEqual(okCableAfter.waypoints, healthyWaypoints, 'Healthy cable waypoints should be preserved');
});

test('autoCleanSheetLayout uses signal-flow mode when devices have no location tags', () => {
  const disp = makeDevice({
    id: 'disp',
    category: 'display',
    x: 100,
    y: 200,
    inputs: [makePort('in-v', 'input', 'video', 'HDMI')],
  });
  const pc = makeDevice({
    id: 'pc',
    category: 'video-source',
    x: 1200,
    y: 200,
    outputs: [makePort('out-v', 'output', 'video', 'HDMI')],
  });
  const cables = [makeCable('v1', pc, 'out-v', disp, 'in-v', 'video')];

  const res = autoCleanSheetLayout({ devices: [disp, pc], cables, locationGroups: [] }, 'wired');
  assert.equal(res.modeUsed, 'signal-flow');
  const pcAfter = res.devices.find((d) => d.id === 'pc')!;
  const dispAfter = res.devices.find((d) => d.id === 'disp')!;
  assert.ok(pcAfter.x < dispAfter.x, 'Input should be placed left of output');
  assert.equal(res.afterReport.issueCount, 0);
});

test('autoCleanSheetLayout on Extron IN1608 template achieves clean zones, margins, and <= 7 crossings', () => {
  const sheet = PROJECT_TEMPLATES[0].sheets[0];
  const res = autoCleanSheetLayout(sheet, 'expanded');

  assert.equal(res.modeUsed, 'by-location');
  assert.equal(res.afterReport.outOfBoundsDevices.length, 0);
  assert.equal(res.afterReport.outOfBoundsCables.length, 0);
  assert.equal(res.afterReport.overlappingZones.length, 0);
  assert.equal(res.afterReport.deviceCollisionCables.length, 0);
  assert.equal(res.afterReport.unlikeOverlapCables.length, 0);
  assert.equal(res.afterReport.zoneOverlapCables.length, 0);
  assert.ok(
    res.afterReport.crossingCount <= 7,
    `Expected <= 7 crossings, got ${res.afterReport.crossingCount}`
  );
  assert.ok(
    res.afterReport.crossingCount <= res.beforeReport.crossingCount,
    `Expected crossings not to increase, got ${res.beforeReport.crossingCount} -> ${res.afterReport.crossingCount}`
  );
  assert.ok(res.afterReport.issueCount <= res.beforeReport.issueCount);
});

test('autoCleanSheetLayout removes all layout issues on every built-in template sheet', () => {
  for (const template of PROJECT_TEMPLATES) {
    for (const sheet of template.sheets) {
      if (!sheet.devices.length) continue;
      const res = autoCleanSheetLayout(sheet, 'wired');
      assert.equal(
        res.afterReport.issueCount,
        0,
        `${template.name} / ${sheet.sheetNumber}: ${res.afterReport.issues.map((i) => i.title).join('; ')}`
      );
      assert.equal(res.afterReport.zoneOverlapCables.length, 0);
      assert.equal(res.afterReport.outOfBoundsDevices.length, 0);
    }
  }
});

test('autoCleanSheetLayout keeps V2001 and all cross-zone cables off location zone borders', () => {
  const sheet = PROJECT_TEMPLATES[0].sheets[0];
  const archE1 = computeWorkspaceSheetGeometry({ pageSize: 'arch-e1', orientation: 'landscape' });
  const archD = computeWorkspaceSheetGeometry({ pageSize: 'arch-d', orientation: 'landscape' });
  for (const { label, bounds } of [
    { label: 'arch-e1', bounds: archE1.safeBounds },
    { label: 'arch-d', bounds: archD.safeBounds },
  ]) {
    for (const mode of ['wired', 'expanded'] as const) {
      const res = autoCleanSheetLayout(sheet, mode, bounds);
      assert.equal(res.afterReport.unlikeOverlapCables.length, 0, `[${label}/${mode}] expected 0 unlike overlaps`);
      assert.equal(res.afterReport.overlappingZones.length, 0, `[${label}/${mode}] expected 0 overlapping zones`);
      assert.equal(res.afterReport.outOfBoundsDevices.length, 0, `[${label}/${mode}] expected 0 OOB devices`);
      assert.equal(res.afterReport.outOfBoundsCables.length, 0, `[${label}/${mode}] expected 0 OOB cables`);
      assert.equal(res.afterReport.deviceCollisionCables.length, 0, `[${label}/${mode}] expected 0 device collisions`);

      const wiredMap = buildWiredPortMap(res.cables);
      const devMap = new Map(res.devices.map((d) => [d.id, d]));
      const obstacles = res.devices.map((d) => {
        const lay = getDeviceLayout(d, { wiredPortIds: wiredMap.get(d.id), euroblockMode: mode });
        return { id: d.id, x: d.x, y: d.y, width: lay.deviceWidth, height: lay.totalHeight };
      });
      const getPort = (devId: string, portId: string, isOut: boolean) => {
        const d = devMap.get(devId);
        if (!d) return null;
        const lay = getDeviceLayout(d, { wiredPortIds: wiredMap.get(d.id), euroblockMode: mode });
        const list = isOut ? lay.outputPositions : lay.signalInputPositions;
        const entry = list.find((p) => p.port.id === portId);
        if (entry) {
          return {
            x: isOut ? d.x + lay.deviceWidth + entry.outsetX : d.x - entry.outsetX,
            y: d.y + entry.y,
          };
        }
        return null;
      };
      const zoneBoxes = res.locationGroups.map((z) => {
        const zName = z.name.trim().toLowerCase();
        const memberDeviceIds = res.devices
          .filter((d) => {
            const loc = (d.location || '').trim().toLowerCase();
            return (
              zName.length > 0 &&
              (loc === zName ||
                loc.startsWith(`${zName} `) ||
                loc.startsWith(`${zName}/`) ||
                loc.startsWith(`${zName}-`) ||
                loc.startsWith(`${zName}—`))
            );
          })
          .map((d) => d.id);
        return { id: z.id, name: z.name, x: z.x, y: z.y, width: z.width, height: z.height, memberDeviceIds };
      });

      const routed = computeSheetCableRoutes(res.cables, obstacles, getPort, undefined, zoneBoxes, bounds);
      for (const cable of res.cables) {
        const routeEntry = routed.cableRouteMap.get(cable.id);
        if (!routeEntry) continue;
        const pts: Array<{ x: number; y: number }> = routeEntry.points;
        for (const z of zoneBoxes) {
          if (z.memberDeviceIds.includes(cable.fromDeviceId) && z.memberDeviceIds.includes(cable.toDeviceId)) {
            continue;
          }
          for (let i = 0; i < pts.length - 1; i++) {
            const p1: { x: number; y: number } = pts[i];
            const p2: { x: number; y: number } = pts[i + 1];
            const isV: boolean = Math.abs(p1.x - p2.x) < 0.1;
            const isH: boolean = Math.abs(p1.y - p2.y) < 0.1;
            if (isV) {
              const onLeft: boolean = Math.abs(p1.x - z.x) < 1;
              const onRight: boolean = Math.abs(p1.x - (z.x + z.width)) < 1;
              const overlapsY: boolean = Math.max(p1.y, p2.y) > z.y - 20 && Math.min(p1.y, p2.y) < z.y + z.height;
              assert.equal(
                (onLeft || onRight) && overlapsY,
                false,
                `[${label}/${mode}] Cable ${cable.cableIdTag} vertical segment at x=${p1.x} runs on border of ${z.name}`
              );
            }
            if (isH) {
              const onTop: boolean = Math.abs(p1.y - z.y) < 1;
              const onBottom: boolean = Math.abs(p1.y - (z.y + z.height)) < 1;
              const overlapsX: boolean = Math.max(p1.x, p2.x) > z.x && Math.min(p1.x, p2.x) < z.x + z.width;
              assert.equal(
                (onTop || onBottom) && overlapsX,
                false,
                `[${label}/${mode}] Cable ${cable.cableIdTag} horizontal segment at y=${p1.y} runs on border of ${z.name}`
              );
            }
          }
        }
      }
    }
  }
});

test('cable labels keep 20px port gap, stay inside own location zone, and align with captive screw breakouts', () => {
  const sheet = PROJECT_TEMPLATES[0].sheets[0];
  const archE1 = computeWorkspaceSheetGeometry({ pageSize: 'arch-e1', orientation: 'landscape' });
  const archD = computeWorkspaceSheetGeometry({ pageSize: 'arch-d', orientation: 'landscape' });

  for (const { label, bounds } of [
    { label: 'arch-e1', bounds: archE1.safeBounds },
    { label: 'arch-d', bounds: archD.safeBounds },
  ]) {
    for (const mode of ['wired', 'expanded'] as const) {
      const res = autoCleanSheetLayout(sheet, mode, bounds);
      const wiredMap = buildWiredPortMap(res.cables);
      const devMap = new Map(res.devices.map((d) => [d.id, d]));
      const obstacles = res.devices.map((d) => {
        const lay = getDeviceLayout(d, { wiredPortIds: wiredMap.get(d.id), euroblockMode: mode });
        return { id: d.id, x: d.x, y: d.y, width: lay.deviceWidth, height: lay.totalHeight };
      });
      const getPort = (devId: string, portId: string, isOut: boolean) => {
        const d = devMap.get(devId);
        if (!d) return null;
        const lay = getDeviceLayout(d, { wiredPortIds: wiredMap.get(d.id), euroblockMode: mode });
        const list = isOut ? lay.outputPositions : lay.signalInputPositions;
        const entry = list.find((p) => p.port.id === portId);
        return entry
          ? { x: isOut ? d.x + lay.deviceWidth + entry.outsetX : d.x - entry.outsetX, y: d.y + entry.y }
          : null;
      };
      const zoneBoxes = res.locationGroups.map((z) => {
        const zName = z.name.trim().toLowerCase();
        const memberDeviceIds = res.devices
          .filter((d) => {
            const loc = (d.location || '').trim().toLowerCase();
            return (
              zName.length > 0 &&
              (loc === zName ||
                loc.startsWith(`${zName} `) ||
                loc.startsWith(`${zName}/`) ||
                loc.startsWith(`${zName}-`) ||
                loc.startsWith(`${zName}—`))
            );
          })
          .map((d) => d.id);
        return { id: z.id, name: z.name, x: z.x, y: z.y, width: z.width, height: z.height, memberDeviceIds };
      });

      const routed = computeSheetCableRoutes(res.cables, obstacles, getPort, undefined, zoneBoxes, bounds);
      const badges = resolveSheetBadgePlacements({
        cables: res.cables,
        cableRouteMap: routed.cableRouteMap,
        allRoutedSegments: routed.allRoutedSegments,
        obstacles,
        zones: zoneBoxes,
      });

      const swRightXs = new Set<number>();
      const rxLeftEdges = new Set<number>();

      for (const cable of res.cables) {
        const route = routed.cableRouteMap.get(cable.id);
        if (!route) continue;
        const list = badges.get(cable.id) || [];
        for (const badge of list) {
          if (badge.role === 'source') {
            const portX = route.points[0].x;
            assert.ok(
              badge.x - portX >= LABEL_OFFSET,
              `[${label}/${mode}] ${cable.cableIdTag} source label gap ${badge.x - portX}px < ${LABEL_OFFSET}px`
            );
            const zone = zoneBoxes.find((z) => z.memberDeviceIds.includes(cable.fromDeviceId));
            if (zone) {
              assert.ok(
                badge.x >= zone.x && badge.x + badge.width <= zone.x + zone.width,
                `[${label}/${mode}] ${cable.cableIdTag} source label outside zone ${zone.name}`
              );
            }
            if (cable.fromDeviceId === 'dev-in1608-sw') {
              swRightXs.add(badge.x);
            }
          }
          if (badge.role === 'destination') {
            const portX = route.points[route.points.length - 1].x;
            assert.ok(
              portX - (badge.x + badge.width) >= LABEL_OFFSET,
              `[${label}/${mode}] ${cable.cableIdTag} dest label gap ${portX - (badge.x + badge.width)}px < ${LABEL_OFFSET}px`
            );
            const zone = zoneBoxes.find((z) => z.memberDeviceIds.includes(cable.toDeviceId));
            if (zone) {
              assert.ok(
                badge.x >= zone.x && badge.x + badge.width <= zone.x + zone.width,
                `[${label}/${mode}] ${cable.cableIdTag} dest label outside zone ${zone.name}`
              );
            }
            if (cable.toDeviceId === 'dev-in1608-dtprx') {
              rxLeftEdges.add(badge.x + badge.width);
            }
          }
        }
      }

      assert.equal(swRightXs.size, 1, `[${label}/${mode}] SW-01 right-edge labels must align vertically, got ${[...swRightXs]}`);
      assert.equal(rxLeftEdges.size, 1, `[${label}/${mode}] DTP-RX1 left-edge labels must align vertically, got ${[...rxLeftEdges]}`);
    }
  }
});
