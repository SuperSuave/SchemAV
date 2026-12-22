import test from 'node:test';
import assert from 'node:assert/strict';
import {
  WORKSPACE_SAFE_BOUNDS,
  autoSpaceSheetDevices,
  calculateRequiredHorizontalGap,
  computeAlignedColumnStartY,
  constrainDevicePosition,
  getDeviceLayout,
  getDeviceSignalFlowTier,
  orderColumnByConnectedPorts,
} from './cadLayout';
import { PROJECT_TEMPLATES } from '../data/templates';
import {
  arrangeDevicesByLocation,
  createLocationGroup,
  expandZonesToFitDevices,
} from './locationGroups';
import {
  computeSheetCableRoutes,
  computeZoneOverlapPenalty,
  countUnlikeCollinearOverlap,
  generateSmartOrthogonalPath,
  isPathWithinBounds,
  ObstacleBox,
  pathCollidesWithAnyDevice,
  Point,
  ZoneObstacleBox,
} from './routing';
import { CableConnection, PlacedDevice, PortDefinition, SignalCategory } from '../types/cad';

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
  signalCategory: SignalCategory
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
  };
}

test('getDeviceSignalFlowTier sorts Inputs (0) -> Center In/Out (1) -> Outputs (2)', () => {
  const pc = makeDevice({
    id: 'pc',
    category: 'video-source',
    outputs: [makePort('out1', 'output', 'video', 'HDMI')],
  });
  const mic = makeDevice({
    id: 'mic',
    category: 'audio-source',
    outputs: [makePort('out1', 'output', 'audio-mic', 'XLR')],
  });
  const netSwitch = makeDevice({
    id: 'sw',
    category: 'network',
    inputs: [makePort('in1', 'input', 'network', 'RJ45')],
    outputs: [makePort('out1', 'output', 'network', 'RJ45')],
  });
  const ctrl = makeDevice({
    id: 'ctrl',
    category: 'control',
    inputs: [makePort('in1', 'input', 'network', 'RJ45')],
    outputs: [makePort('out1', 'output', 'control', 'RS-232')],
  });
  const scaler = makeDevice({
    id: 'scl',
    category: 'video-switch',
    inputs: [makePort('in1', 'input', 'video', 'HDMI')],
    outputs: [makePort('out1', 'output', 'video', 'HDMI')],
  });
  const amp = makeDevice({
    id: 'amp',
    category: 'amplifier',
    inputs: [makePort('in1', 'input', 'audio-line', 'Euroblock')],
    outputs: [makePort('out1', 'output', 'audio-speaker', 'Euroblock')],
  });
  const disp = makeDevice({
    id: 'disp',
    category: 'display',
    inputs: [makePort('in1', 'input', 'video', 'HDMI')],
  });
  // Daisy-chained speaker still belongs in Right Outputs (tier 2)
  const spk = makeDevice({
    id: 'spk',
    category: 'speaker',
    inputs: [makePort('in1', 'input', 'audio-speaker', 'Euroblock')],
    outputs: [makePort('thru', 'output', 'audio-speaker', 'Euroblock')],
  });

  assert.equal(getDeviceSignalFlowTier(pc), 0);
  assert.equal(getDeviceSignalFlowTier(mic), 0);
  assert.equal(getDeviceSignalFlowTier(netSwitch), 1);
  assert.equal(getDeviceSignalFlowTier(ctrl), 1);
  assert.equal(getDeviceSignalFlowTier(scaler), 1);
  assert.equal(getDeviceSignalFlowTier(amp), 1);
  assert.equal(getDeviceSignalFlowTier(disp), 2);
  assert.equal(getDeviceSignalFlowTier(spk), 2);
});

test('autoSpaceSheetDevices places Inputs left, In/Out center, Outputs right within 0.75" PDF margins', () => {
  // Deliberately scramble initial X coordinates backwards
  const spk = makeDevice({
    id: 'spk',
    category: 'speaker',
    x: 100,
    y: 120,
    inputs: [makePort('s-in', 'input', 'audio-speaker', 'Euroblock')],
    outputs: [makePort('s-thru', 'output', 'audio-speaker', 'Euroblock')],
  });
  const disp = makeDevice({
    id: 'disp',
    category: 'display',
    x: 120,
    y: 340,
    inputs: [makePort('d-in', 'input', 'video', 'HDMI')],
  });
  const scaler = makeDevice({
    id: 'scl',
    category: 'video-switch',
    x: 700,
    y: 200,
    inputs: [makePort('v-in', 'input', 'video', 'HDMI')],
    outputs: [
      makePort('v-out', 'output', 'video', 'HDMI'),
      makePort('a-out', 'output', 'audio-line', 'Euroblock'),
    ],
  });
  const amp = makeDevice({
    id: 'amp',
    category: 'amplifier',
    x: 800,
    y: 500,
    inputs: [makePort('amp-in', 'input', 'audio-line', 'Euroblock')],
    outputs: [makePort('amp-out', 'output', 'audio-speaker', 'Euroblock')],
  });
  const cam = makeDevice({
    id: 'cam',
    category: 'video-source',
    x: 2400,
    y: 200,
    outputs: [makePort('c-out', 'output', 'video', 'HDMI')],
  });
  const pc = makeDevice({
    id: 'pc',
    category: 'video-source',
    x: 2500,
    y: 500,
    outputs: [makePort('p-out', 'output', 'video', 'HDMI')],
  });

  const cables = [
    makeCable('1', cam, 'c-out', scaler, 'v-in', 'video'),
    makeCable('2', scaler, 'v-out', disp, 'd-in', 'video'),
    makeCable('3', scaler, 'a-out', amp, 'amp-in', 'audio-line'),
    makeCable('4', amp, 'amp-out', spk, 's-in', 'audio-speaker'),
  ];

  const spaced = autoSpaceSheetDevices([spk, disp, scaler, amp, cam, pc], cables);
  const byId = new Map(spaced.map((d) => [d.id, d]));

  assert.ok(byId.get('cam')!.x < byId.get('scl')!.x, 'Camera (input) should be left of scaler (center)');
  assert.ok(byId.get('pc')!.x < byId.get('scl')!.x, 'PC (input) should be left of scaler (center)');
  assert.ok(byId.get('scl')!.x < byId.get('amp')!.x, 'Scaler should be left of downstream amp');
  assert.ok(byId.get('amp')!.x < byId.get('disp')!.x, 'Center should be left of display (output)');
  assert.ok(byId.get('amp')!.x < byId.get('spk')!.x, 'Center should be left of speaker (output)');

  for (const dev of spaced) {
    const lay = getDeviceLayout(dev);
    assert.ok(dev.x - lay.maxLeftOutset >= WORKSPACE_SAFE_BOUNDS.minX);
    assert.ok(dev.x + lay.deviceWidth + lay.maxRightOutset <= WORKSPACE_SAFE_BOUNDS.maxX);
    assert.ok(dev.y >= WORKSPACE_SAFE_BOUNDS.minY);
    assert.ok(dev.y + lay.totalHeight <= WORKSPACE_SAFE_BOUNDS.maxY);
  }
});

test('calculateRequiredHorizontalGap sizes raceways by distinct cable types, not duplicate like cables', () => {
  const leftSame = makeDevice({
    id: 'l-same',
    x: 200,
    outputs: [
      makePort('v1', 'output', 'video'),
      makePort('v2', 'output', 'video'),
      makePort('v3', 'output', 'video'),
      makePort('v4', 'output', 'video'),
    ],
  });
  const rightSame = makeDevice({
    id: 'r-same',
    x: 800,
    inputs: [
      makePort('v1', 'input', 'video'),
      makePort('v2', 'input', 'video'),
      makePort('v3', 'input', 'video'),
      makePort('v4', 'input', 'video'),
    ],
  });
  const fourVideoCables = [
    makeCable('1', leftSame, 'v1', rightSame, 'v1', 'video'),
    makeCable('2', leftSame, 'v2', rightSame, 'v2', 'video'),
    makeCable('3', leftSame, 'v3', rightSame, 'v3', 'video'),
    makeCable('4', leftSame, 'v4', rightSame, 'v4', 'video'),
  ];
  const gapSameType = calculateRequiredHorizontalGap(leftSame, rightSame, fourVideoCables);

  const leftMixed = makeDevice({
    id: 'l-mix',
    x: 200,
    outputs: [
      makePort('v', 'output', 'video', 'HDMI'),
      makePort('a', 'output', 'audio-line', 'Euroblock'),
      makePort('c', 'output', 'control', 'RS-232'),
      makePort('n', 'output', 'network', 'RJ45'),
    ],
  });
  const rightMixed = makeDevice({
    id: 'r-mix',
    x: 800,
    inputs: [
      makePort('v', 'input', 'video', 'HDMI'),
      makePort('a', 'input', 'audio-line', 'Euroblock'),
      makePort('c', 'input', 'control', 'RS-232'),
      makePort('n', 'input', 'network', 'RJ45'),
    ],
  });
  const fourMixedCables = [
    makeCable('1', leftMixed, 'v', rightMixed, 'v', 'video'),
    makeCable('2', leftMixed, 'a', rightMixed, 'a', 'audio-line'),
    makeCable('3', leftMixed, 'c', rightMixed, 'c', 'control'),
    makeCable('4', leftMixed, 'n', rightMixed, 'n', 'network'),
  ];
  const gapMixedTypes = calculateRequiredHorizontalGap(leftMixed, rightMixed, fourMixedCables);

  assert.equal(gapSameType, 260); // 1 distinct type: 200 + 1*20 + 40
  assert.equal(gapMixedTypes, 320); // 4 distinct types: 200 + 4*20 + 40
  assert.ok(gapMixedTypes > gapSameType);
});

test('orthogonal routing keeps all cables inside 0.75" PDF margins and prevents unlike cables from overlapping', () => {
  // Place devices right near the top-left printable margin and run wrap-around + forward cables of mixed types
  const left = makeDevice({
    id: 'src',
    category: 'video-switch',
    x: 120,
    y: 80,
    outputs: [
      makePort('out-v', 'output', 'video', 'HDMI'),
      makePort('out-a', 'output', 'audio-line', 'Euroblock'),
      makePort('out-c', 'output', 'control', 'RS-232'),
      makePort('out-n', 'output', 'network', 'RJ45'),
    ],
  });
  const right = makeDevice({
    id: 'dst',
    category: 'video-switch',
    x: 720,
    y: 220,
    inputs: [
      makePort('in-v', 'input', 'video', 'HDMI'),
      makePort('in-a', 'input', 'audio-line', 'Euroblock'),
      makePort('in-c', 'input', 'control', 'RS-232'),
      makePort('in-n', 'input', 'network', 'RJ45'),
    ],
  });
  // Add a wrap-around target placed to the LEFT of its source near the top border
  const backSrc = makeDevice({
    id: 'bsrc',
    category: 'video-switch',
    x: 1200,
    y: 100,
    outputs: [
      makePort('b-v', 'output', 'video', 'HDMI'),
      makePort('b-c', 'output', 'control', 'RS-232'),
    ],
  });
  const backDst = makeDevice({
    id: 'bdst',
    category: 'video-switch',
    x: 200,
    y: 520,
    inputs: [
      makePort('bi-v', 'input', 'video', 'HDMI'),
      makePort('bi-c', 'input', 'control', 'RS-232'),
    ],
  });

  const devs = [left, right, backSrc, backDst];
  const cables = [
    makeCable('1', left, 'out-v', right, 'in-v', 'video'),
    makeCable('2', left, 'out-a', right, 'in-a', 'audio-line'),
    makeCable('3', left, 'out-c', right, 'in-c', 'control'),
    makeCable('4', left, 'out-n', right, 'in-n', 'network'),
    makeCable('5', backSrc, 'b-v', backDst, 'bi-v', 'video'),
    makeCable('6', backSrc, 'b-c', backDst, 'bi-c', 'control'),
  ];

  const obstacles: ObstacleBox[] = devs.map((d) => {
    const lay = getDeviceLayout(d);
    return { id: d.id, x: d.x, y: d.y, width: lay.deviceWidth, height: lay.totalHeight };
  });

  const getPortCoords = (deviceId: string, portId: string, isOutput: boolean): Point | null => {
    const d = devs.find((x) => x.id === deviceId);
    if (!d) return null;
    const lay = getDeviceLayout(d);
    const list = isOutput ? lay.outputPositions : lay.signalInputPositions;
    const entry = list.find((p) => p.port.id === portId);
    if (!entry) return null;
    return {
      x: isOutput ? d.x + lay.deviceWidth + entry.outsetX : d.x - entry.outsetX,
      y: d.y + entry.y,
    };
  };

  const routed = computeSheetCableRoutes(cables, obstacles, getPortCoords);

  for (const cable of cables) {
    const entry = routed.cableRouteMap.get(cable.id)!;
    assert.ok(
      isPathWithinBounds(entry.points, WORKSPACE_SAFE_BOUNDS),
      `Cable ${cable.id} (${cable.signalCategory}) exited 0.75" PDF margins: ${JSON.stringify(entry.points)}`
    );
    const otherSegs = routed.allRoutedSegments.filter((s) => s.cableId !== cable.id);
    const unlikeOverlaps = countUnlikeCollinearOverlap(entry.points, otherSegs, cable.signalCategory);
    assert.equal(
      unlikeOverlaps,
      0,
      `Cable ${cable.id} (${cable.signalCategory}) overlapped an unlike cable!`
    );
  }
});

test('constrainDevicePosition keeps dragged devices strictly inside 0.75" PDF margins', () => {
  const dev = makeDevice({
    id: 'edge-dev',
    outputs: [makePort('o1', 'output', 'video', 'HDMI')],
    inputs: [makePort('i1', 'input', 'video', 'HDMI')],
  });
  const lay = getDeviceLayout(dev);
  const topLeft = constrainDevicePosition(dev.id, -200, -200, lay, [dev], []);
  assert.ok(topLeft.x - lay.maxLeftOutset >= WORKSPACE_SAFE_BOUNDS.minX);
  assert.ok(topLeft.y >= WORKSPACE_SAFE_BOUNDS.minY);

  const botRight = constrainDevicePosition(dev.id, 9000, 9000, lay, [dev], []);
  assert.ok(botRight.x + lay.deviceWidth + lay.maxRightOutset <= WORKSPACE_SAFE_BOUNDS.maxX);
  assert.ok(botRight.y + lay.totalHeight <= WORKSPACE_SAFE_BOUNDS.maxY);
});

test('expandZonesToFitDevices auto-expands unlocked zones to include new devices without shrinking', () => {
  const d1 = makeDevice({ id: 'd1', x: 200, y: 200, location: 'AV Rack 01 / U01' });
  const zone = createLocationGroup({
    name: 'AV Rack 01',
    x: 120,
    y: 120,
    width: 440,
    height: 360,
  });

  // Add a second device to the same location sitting outside the right/bottom edge
  const d2 = makeDevice({
    id: 'd2',
    x: 700,
    y: 500,
    location: 'AV Rack 01 / U04',
    outputs: [makePort('o1', 'output', 'video', 'HDMI')],
  });

  const expanded = expandZonesToFitDevices([zone], [d1, d2], []);
  const z = expanded[0];
  assert.ok(z.x <= zone.x, 'Zone should never shrink left edge');
  assert.ok(z.y <= zone.y, 'Zone should never shrink top edge');
  assert.ok(z.x + z.width >= d2.x + d2.width + 40, 'Zone should expand right to fit new device');
  assert.ok(z.y + z.height >= d2.y + getDeviceLayout(d2).totalHeight + 40, 'Zone should expand down to fit new device');
  assert.ok(z.x >= WORKSPACE_SAFE_BOUNDS.minX);
  assert.ok(z.y >= WORKSPACE_SAFE_BOUNDS.minY);
  assert.ok(z.x + z.width <= WORKSPACE_SAFE_BOUNDS.maxX);
  assert.ok(z.y + z.height <= WORKSPACE_SAFE_BOUNDS.maxY);

  // Locked zones must NOT expand
  const lockedZone = { ...zone, locked: true };
  const unchanged = expandZonesToFitDevices([lockedZone], [d1, d2], []);
  assert.deepEqual(unchanged[0], lockedZone);
});

test('expandZonesToFitDevices expands unlocked zones when a cross-zone cable or Euroblock wire is added after arrangement', () => {
  const src = makeDevice({
    id: 'src',
    x: 200,
    y: 200,
    location: 'Lectern',
    outputs: [makePort('o1', 'output', 'audio-line', 'Euroblock')],
  });
  const dst = makeDevice({
    id: 'dst',
    x: 900,
    y: 200,
    location: 'Rack',
    inputs: [makePort('i1', 'input', 'audio-line', 'Euroblock')],
  });

  // Start with zones tightly fitted to unwired devices (40px outset + 40px pad)
  const initialZones = [
    createLocationGroup({ name: 'Lectern', x: 120, y: 120, width: src.width + 160, height: 320 }),
    createLocationGroup({ name: 'Rack', x: 820, y: 120, width: dst.width + 160, height: 320 }),
  ];

  // Add a cross-zone cable on Euroblock ports in 'wired' mode
  const cable = makeCable('c1', src, 'o1', dst, 'i1', 'audio-line');
  const expanded = expandZonesToFitDevices(initialZones, [src, dst], [cable], 'wired');

  const srcRightBefore = initialZones[0].x + initialZones[0].width;
  const srcRightAfter = expanded[0].x + expanded[0].width;
  const dstLeftBefore = initialZones[1].x;
  const dstLeftAfter = expanded[1].x;

  assert.ok(srcRightAfter > srcRightBefore, `Expected source zone to expand right (${srcRightBefore} -> ${srcRightAfter})`);
  assert.ok(dstLeftAfter < dstLeftBefore, `Expected destination zone to expand left (${dstLeftBefore} -> ${dstLeftAfter})`);

  // Ensure both zones contain the full breakout apex + 20px port gap + badge width + 20px border clearance
  const srcLayout = getDeviceLayout(src, { wiredPortIds: new Set(['o1']), euroblockMode: 'wired' });
  const dstLayout = getDeviceLayout(dst, { wiredPortIds: new Set(['i1']), euroblockMode: 'wired' });
  assert.ok(
    srcRightAfter >= src.x + srcLayout.deviceWidth + srcLayout.maxRightOutset + 100,
    'Source zone must enclose expanded Euroblock breakout + cable badge'
  );
  assert.ok(
    dstLeftAfter <= dst.x - dstLayout.maxLeftOutset - 100,
    'Destination zone must enclose expanded Euroblock breakout + cable badge'
  );

  // Locked zone stays unchanged
  const locked = initialZones.map((z, i) => (i === 0 ? { ...z, locked: true } : z));
  const afterLocked = expandZonesToFitDevices(locked, [src, dst], [cable], 'wired');
  assert.deepEqual(afterLocked[0], locked[0]);
  assert.ok(afterLocked[1].x < locked[1].x);
});

test('arrangeDevicesByLocation respects Left Inputs -> Center In/Out -> Right Outputs and PDF margins', () => {
  const cam = makeDevice({
    id: 'cam',
    category: 'video-source',
    x: 2000,
    y: 200,
    location: 'Lectern',
    outputs: [makePort('o1', 'output', 'video')],
  });
  const sw = makeDevice({
    id: 'sw',
    category: 'video-switch',
    x: 200,
    y: 200,
    location: 'AV Rack',
    inputs: [makePort('i1', 'input', 'video')],
    outputs: [makePort('o1', 'output', 'video')],
  });
  const proj = makeDevice({
    id: 'proj',
    category: 'display',
    x: 100,
    y: 600,
    location: 'Ceiling Wall',
    inputs: [makePort('i1', 'input', 'video')],
  });

  const res = arrangeDevicesByLocation([proj, sw, cam], [], []);
  const zLectern = res.locationGroups.find((g) => g.name === 'Lectern')!;
  const zRack = res.locationGroups.find((g) => g.name === 'AV Rack')!;
  const zWall = res.locationGroups.find((g) => g.name === 'Ceiling Wall')!;

  assert.ok(zLectern.x < zRack.x, 'Input zone should be left of Center In/Out zone');
  assert.ok(zRack.x < zWall.x, 'Center In/Out zone should be left of Output zone');
  for (const z of res.locationGroups) {
    assert.ok(z.x >= WORKSPACE_SAFE_BOUNDS.minX);
    assert.ok(z.y >= WORKSPACE_SAFE_BOUNDS.minY);
    assert.ok(z.x + z.width <= WORKSPACE_SAFE_BOUNDS.maxX);
    assert.ok(z.y + z.height <= WORKSPACE_SAFE_BOUNDS.maxY);
  }
});

test('arrangeDevicesByLocation reserves a perimeter cable gutter and wrap-around cables avoid location zones', () => {
  const pc = makeDevice({
    id: 'pc-01',
    category: 'video-source',
    x: 200,
    y: 200,
    location: 'Lectern Rack / U01',
    outputs: [makePort('hdmi-out', 'output', 'video', 'HDMI')],
  });
  const sw = makeDevice({
    id: 'sw-01',
    category: 'video-switch',
    x: 800,
    y: 200,
    location: 'Main Rack / U01',
    inputs: [
      makePort('sw-v-in', 'input', 'video', 'HDMI'),
      makePort('sw-c-in', 'input', 'control', 'RS-232'),
    ],
    outputs: [
      makePort('sw-v-out', 'output', 'video', 'HDMI'),
      makePort('sw-c-out', 'output', 'control', 'RS-232'),
    ],
  });
  const ctrl = makeDevice({
    id: 'ctrl-01',
    category: 'control',
    x: 400,
    y: 800,
    location: 'Floor Box',
    inputs: [makePort('c-in', 'input', 'control', 'RS-232')],
    outputs: [makePort('c-out', 'output', 'control', 'RS-232')],
  });

  const cables = [
    makeCable('1', pc, 'hdmi-out', sw, 'sw-v-in', 'video'),
    // Wrap-around control cable running backward from Main Rack to Floor Box near Lectern Rack
    makeCable('2', sw, 'sw-c-out', ctrl, 'c-in', 'control'),
  ];

  const arranged = arrangeDevicesByLocation([pc, sw, ctrl], cables, []);
  const zLectern = arranged.locationGroups.find((g) => g.name === 'Lectern Rack')!;
  const zMain = arranged.locationGroups.find((g) => g.name === 'Main Rack')!;
  const zFloor = arranged.locationGroups.find((g) => g.name === 'Floor Box')!;

  // Top-left perimeter raceway gutter (>= 120 px inside 0.75" PDF margin)
  assert.ok(zLectern.x >= WORKSPACE_SAFE_BOUNDS.minX + 120, `Expected Lectern Rack x >= 200, got ${zLectern.x}`);
  assert.ok(zLectern.y >= WORKSPACE_SAFE_BOUNDS.minY + 120, `Expected Lectern Rack y >= 200, got ${zLectern.y}`);

  const devs = arranged.devices;
  const obstacles: ObstacleBox[] = devs.map((d) => {
    const lay = getDeviceLayout(d);
    return { id: d.id, x: d.x, y: d.y, width: lay.deviceWidth, height: lay.totalHeight };
  });
  const routingZones: ZoneObstacleBox[] = arranged.locationGroups.map((z) => ({
    id: z.id,
    x: z.x,
    y: z.y,
    width: z.width,
    height: z.height,
    memberDeviceIds: devs
      .filter((d) => {
        const lay = getDeviceLayout(d);
        const cx = d.x + lay.deviceWidth / 2;
        const cy = d.y + lay.totalHeight / 2;
        return cx >= z.x && cx <= z.x + z.width && cy >= z.y && cy <= z.y + z.height;
      })
      .map((d) => d.id),
  }));
  const getPortCoords = (deviceId: string, portId: string, isOutput: boolean): Point | null => {
    const d = devs.find((x) => x.id === deviceId);
    if (!d) return null;
    const lay = getDeviceLayout(d);
    const list = isOutput ? lay.outputPositions : lay.signalInputPositions;
    const entry = list.find((p) => p.port.id === portId);
    if (!entry) return null;
    return {
      x: isOutput ? d.x + lay.deviceWidth + entry.outsetX : d.x - entry.outsetX,
      y: d.y + entry.y,
    };
  };

  const routed = computeSheetCableRoutes(cables, obstacles, getPortCoords, undefined, routingZones);
  for (const cable of cables) {
    const entry = routed.cableRouteMap.get(cable.id)!;
    assert.ok(isPathWithinBounds(entry.points, WORKSPACE_SAFE_BOUNDS));
    assert.equal(
      computeZoneOverlapPenalty(entry.points, routingZones, cable.fromDeviceId, cable.toDeviceId),
      0,
      `Cable ${cable.id} overlapped a zone: ${JSON.stringify(entry.points)}`
    );
  }

  // Ensure zones stay inside PDF margins
  assert.ok(zMain.x + zMain.width <= WORKSPACE_SAFE_BOUNDS.maxX);
  assert.ok(zFloor.y + zFloor.height <= WORKSPACE_SAFE_BOUNDS.maxY);
});

test('wrap-around cables route around even a flush-edge (80, 80) foreign zone without overlapping it', () => {
  const pc = makeDevice({
    id: 'pc-01',
    category: 'video-source',
    x: 160,
    y: 160,
    location: 'Lectern Rack',
    outputs: [makePort('hdmi-out', 'output', 'video', 'HDMI')],
  });
  const backSrc = makeDevice({
    id: 'src-right',
    category: 'video-switch',
    x: 1200,
    y: 140,
    outputs: [makePort('c-out', 'output', 'control', 'RS-232')],
  });
  const backDst = makeDevice({
    id: 'dst-left',
    category: 'video-switch',
    x: 200,
    y: 620,
    inputs: [makePort('c-in', 'input', 'control', 'RS-232')],
  });
  const devs = [pc, backSrc, backDst];
  const cables = [makeCable('wrap', backSrc, 'c-out', backDst, 'c-in', 'control')];
  const obstacles: ObstacleBox[] = devs.map((d) => {
    const lay = getDeviceLayout(d);
    return { id: d.id, x: d.x, y: d.y, width: lay.deviceWidth, height: lay.totalHeight };
  });
  // Flush at (80, 80) matching the reported screenshot layout
  const zones: ZoneObstacleBox[] = [
    { id: 'z-lectern', x: 80, y: 80, width: 420, height: 320, memberDeviceIds: ['pc-01'] },
  ];
  const getPortCoords = (deviceId: string, portId: string, isOutput: boolean): Point | null => {
    const d = devs.find((x) => x.id === deviceId);
    if (!d) return null;
    const lay = getDeviceLayout(d);
    const list = isOutput ? lay.outputPositions : lay.signalInputPositions;
    const entry = list.find((p) => p.port.id === portId);
    if (!entry) return null;
    return {
      x: isOutput ? d.x + lay.deviceWidth + entry.outsetX : d.x - entry.outsetX,
      y: d.y + entry.y,
    };
  };

  const routed = computeSheetCableRoutes(cables, obstacles, getPortCoords, undefined, zones);
  const entry = routed.cableRouteMap.get('wrap')!;
  assert.ok(isPathWithinBounds(entry.points, WORKSPACE_SAFE_BOUNDS));
  assert.equal(
    computeZoneOverlapPenalty(entry.points, zones, backSrc.id, backDst.id),
    0,
    `Wrap-around cable cut through flush-edge foreign zone: ${JSON.stringify(entry.points)}`
  );
});

test('stacked intra-zone right->left cable wraps tightly around both devices without shooting into distant zones or cutting through target body', () => {
  const sw = makeDevice({
    id: 'sw',
    category: 'video-switch',
    x: 900,
    y: 400,
    width: 340,
    location: 'AV Rack 01',
    outputs: [makePort('rs232-out', 'output', 'control', 'RS-232')],
  });
  const ctrl = makeDevice({
    id: 'ctrl',
    category: 'control',
    x: 900,
    y: 640,
    width: 280,
    location: 'AV Rack 01',
    inputs: [makePort('com-in', 'input', 'control', 'RS-232')],
  });
  const farA = makeDevice({
    id: 'far-a',
    category: 'display',
    x: 2700,
    y: 300,
    location: 'Zone A',
    inputs: [makePort('v-in', 'input', 'video', 'HDMI')],
  });
  const farB = makeDevice({
    id: 'far-b',
    category: 'speaker',
    x: 3400,
    y: 300,
    location: 'Zone B',
    inputs: [makePort('s-in', 'input', 'audio-speaker', 'Euroblock')],
  });

  const devs = [sw, ctrl, farA, farB];
  const cables = [makeCable('c2002', sw, 'rs232-out', ctrl, 'com-in', 'control')];
  const obstacles: ObstacleBox[] = devs.map((d) => {
    const lay = getDeviceLayout(d);
    return { id: d.id, x: d.x, y: d.y, width: lay.deviceWidth, height: lay.totalHeight };
  });
  const zones: ZoneObstacleBox[] = [
    { id: 'z-rack', x: 800, y: 300, width: 800, height: 600, memberDeviceIds: ['sw', 'ctrl'] },
    { id: 'z-a', x: 2620, y: 200, width: 460, height: 320, memberDeviceIds: ['far-a'] },
    { id: 'z-b', x: 3300, y: 200, width: 460, height: 320, memberDeviceIds: ['far-b'] },
  ];
  const getPortCoords = (deviceId: string, portId: string, isOutput: boolean): Point | null => {
    const d = devs.find((x) => x.id === deviceId);
    if (!d) return null;
    const lay = getDeviceLayout(d);
    const list = isOutput ? lay.outputPositions : lay.signalInputPositions;
    const entry = list.find((p) => p.port.id === portId);
    if (!entry) return null;
    return {
      x: isOutput ? d.x + lay.deviceWidth + entry.outsetX : d.x - entry.outsetX,
      y: d.y + entry.y,
    };
  };

  const routed = computeSheetCableRoutes(cables, obstacles, getPortCoords, undefined, zones);
  const entry = routed.cableRouteMap.get('c2002')!;
  const maxX = Math.max(...entry.points.map((p) => p.x));
  const minX = Math.min(...entry.points.map((p) => p.x));
  const swPortX = entry.points[0].x;
  const ctrlPortX = entry.points[entry.points.length - 1].x;

  assert.ok(isPathWithinBounds(entry.points, WORKSPACE_SAFE_BOUNDS));
  assert.equal(pathCollidesWithAnyDevice(entry.points, obstacles, sw.id, ctrl.id), false);
  assert.equal(computeZoneOverlapPenalty(entry.points, zones, sw.id, ctrl.id), 0);
  // Must stay tightly local (well inside its own area, never wandering into far inter-zone gap at x=3190)
  assert.ok(maxX <= swPortX + 320, `Cable wandered too far right: maxX=${maxX}, portX=${swPortX}`);
  assert.ok(minX >= ctrlPortX - 320, `Cable wandered too far left: minX=${minX}, portX=${ctrlPortX}`);
  // Preserve minimum 100px exit & enter label stub clearance
  assert.ok(entry.points[1].x >= swPortX + 100, `Exit stub too short: ${JSON.stringify(entry.points)}`);
  assert.ok(
    entry.points[entry.points.length - 2].x <= ctrlPortX - 100,
    `Enter stub too short: ${JSON.stringify(entry.points)}`
  );
});

test('like-category vertical video cables share the exact same trunk axis instead of running 20px parallel into a neighbor badge', () => {
  const sw = makeDevice({
    id: 'sw',
    category: 'video-switch',
    x: 900,
    y: 980,
    width: 340,
    location: 'AV Rack 01',
    outputs: [
      makePort('dtp-out', 'output', 'video', 'RJ45'),
      makePort('ctrl-out', 'output', 'control', 'RS-232'),
    ],
    inputs: [makePort('hdmi-in', 'input', 'video', 'HDMI')],
  });
  const doc = makeDevice({
    id: 'doc',
    category: 'video-source',
    x: 2240,
    y: 260,
    width: 260,
    location: 'Instructor Lectern',
    outputs: [makePort('hdmi-out', 'output', 'video', 'HDMI')],
  });
  const disp = makeDevice({
    id: 'disp',
    category: 'display',
    x: 2240,
    y: 420,
    width: 280,
    location: 'Instructor Lectern',
    inputs: [makePort('hdmi-in', 'input', 'video', 'HDMI')],
  });
  const dtprx = makeDevice({
    id: 'dtprx',
    category: 'video-switch',
    x: 2820,
    y: 260,
    width: 280,
    location: 'Behind Display',
    inputs: [
      makePort('dtp-in', 'input', 'video', 'RJ45'),
      makePort('ctrl-in', 'input', 'control', 'RS-232'),
    ],
  });

  const obstacles: ObstacleBox[] = [sw, doc, disp, dtprx].map((d) => {
    const lay = getDeviceLayout(d);
    return { id: d.id, x: d.x, y: d.y, width: lay.deviceWidth, height: lay.totalHeight };
  });
  const zones: ZoneObstacleBox[] = [
    { id: 'rack', x: 800, y: 200, width: 1160, height: 1820, memberDeviceIds: ['sw'] },
    { id: 'lec', x: 2160, y: 200, width: 440, height: 440, memberDeviceIds: ['doc', 'disp'] },
    { id: 'beh', x: 2720, y: 200, width: 460, height: 320, memberDeviceIds: ['dtprx'] },
  ];

  const existing = [
    // V1002 (video) leaves DOC-01 at x=2540 and drops down cleanly at x=2640
    { cableId: 'v1002', signalCategory: 'video' as const, fromDeviceId: 'doc', toDeviceId: 'sw', type: 'horizontal' as const, coord: 340, spanMin: 2540, spanMax: 2640 },
    { cableId: 'v1002', signalCategory: 'video' as const, fromDeviceId: 'doc', toDeviceId: 'sw', type: 'vertical' as const, coord: 2640, spanMin: 340, spanMax: 2000 },
    // C2001 (control) occupies x=2660 (must remain separated from video)
    { cableId: 'c2001', signalCategory: 'control' as const, fromDeviceId: 'sw', toDeviceId: 'dtprx', type: 'horizontal' as const, coord: 1200, spanMin: 1280, spanMax: 2660 },
    { cableId: 'c2001', signalCategory: 'control' as const, fromDeviceId: 'sw', toDeviceId: 'dtprx', type: 'vertical' as const, coord: 2660, spanMin: 420, spanMax: 1200 },
    { cableId: 'c2001', signalCategory: 'control' as const, fromDeviceId: 'sw', toDeviceId: 'dtprx', type: 'horizontal' as const, coord: 420, spanMin: 2660, spanMax: 2780 },
  ];

  const v2002 = computeSheetCableRoutes(
    [makeCable('v2002', sw, 'dtp-out', dtprx, 'dtp-in', 'video')],
    obstacles,
    (devId, portId) => {
      if (devId === 'sw' && portId === 'dtp-out') return { x: 1280, y: 1120 };
      if (devId === 'dtprx' && portId === 'dtp-in') return { x: 2780, y: 340 };
      return null;
    },
    () => null,
    zones
  );
  // Sanity: run direct generateSmartOrthogonalPath with existing V1002 & C2001 segments
  assert.ok(v2002.cableRouteMap.get('v2002'));

  return import('./routing').then(({ generateSmartOrthogonalPath }) => {
    const res = generateSmartOrthogonalPath({ x: 1280, y: 1120 }, { x: 2780, y: 340 }, {
      obstacles,
      zones,
      fromDeviceId: 'sw',
      toDeviceId: 'dtprx',
      laneOffset: 0,
      signalCategory: 'video',
      fromDirection: 'right',
      toDirection: 'left',
      stubLength: 100,
      existingSegments: existing,
    });
    const verticalTrunkX = res.points.find((p, i) => i > 0 && res.points[i - 1].x === p.x)?.x;
    assert.equal(
      verticalTrunkX,
      2640,
      `Expected V2002 to share V1002's exact vertical lane x=2640 instead of ${verticalTrunkX}: ${JSON.stringify(res.points)}`
    );
    assert.equal(countUnlikeCollinearOverlap(res.points, existing, 'video'), 0);
    assert.equal(computeZoneOverlapPenalty(res.points, zones, 'sw', 'dtprx'), 0);
  });
});

test('forward cross-zone cable detours around a foreign zone instead of slicing through it', () => {
  const src = makeDevice({
    id: 'src',
    category: 'video-source',
    x: 400,
    y: 400,
    outputs: [makePort('hdmi-out', 'output', 'video', 'HDMI')],
  });
  const dst = makeDevice({
    id: 'dst',
    category: 'display',
    x: 1400,
    y: 400,
    inputs: [makePort('hdmi-in', 'input', 'video', 'HDMI')],
  });
  const cable = makeCable('zone1', src, 'hdmi-out', dst, 'hdmi-in', 'video');
  const zones: ZoneObstacleBox[] = [
    {
      id: 'foreign-zone',
      x: 900,
      y: 380,
      width: 400,
      height: 260,
      memberDeviceIds: [],
    },
  ];
  const routed = computeSheetCableRoutes(
    [cable],
    [],
    (deviceId, portId) => {
      if (deviceId === 'src' && portId === 'hdmi-out') return { x: 700, y: 440 };
      if (deviceId === 'dst' && portId === 'hdmi-in') return { x: 1460, y: 500 };
      return null;
    },
    undefined,
    zones
  );
  const entry = routed.cableRouteMap.get('zone1')!;
  assert.ok(entry, 'Expected a route for the cross-zone cable');
  assert.equal(computeZoneOverlapPenalty(entry.points, zones, 'src', 'dst'), 0);
  assert.equal(isPathWithinBounds(entry.points, WORKSPACE_SAFE_BOUNDS), true);
  assert.ok(
    entry.points.some((p) => p.y < 360),
    `Expected route to bypass above the foreign zone, got ${JSON.stringify(entry.points)}`
  );
});

test('zone-avoiding detour never trades a foreign zone crossing for unlike-cable overlap', () => {
  const bounds = { minX: 0, minY: 340, maxX: 2000, maxY: 920 };
  const zones: ZoneObstacleBox[] = [
    { id: 'block', x: 900, y: 380, width: 400, height: 260, memberDeviceIds: [] },
  ];
  const existing = [660, 680, 860, 880].map((y, i) => ({
    cableId: `audio-${i}`,
    signalCategory: 'audio-line' as const,
    fromDeviceId: 'other-a',
    toDeviceId: 'other-b',
    type: 'horizontal' as const,
    coord: y,
    spanMin: 760,
    spanMax: 1460,
  }));
  const res = generateSmartOrthogonalPath(
    { x: 700, y: 440 },
    { x: 1460, y: 500 },
    {
      zones,
      existingSegments: existing,
      signalCategory: 'video',
      fromDirection: 'right',
      toDirection: 'left',
      stubLength: 100,
      bounds,
    }
  );
  assert.equal(
    countUnlikeCollinearOverlap(res.points, existing, 'video'),
    0,
    `Zone detour overlapped an unlike cable: ${JSON.stringify(res.points)}`
  );
});

test('connected-port vertical ordering places upper-port destinations above lower-port destinations in autoSpaceSheetDevices', () => {
  const hub = makeDevice({
    id: 'hub',
    category: 'video-switch',
    x: 500,
    y: 400,
    width: 300,
    outputs: [
      makePort('top-out', 'output', 'video', 'HDMI'),
      makePort('mid-out', 'output', 'video', 'HDMI'),
      makePort('bot-out', 'output', 'video', 'HDMI'),
    ],
  });
  // Intentionally scrambled original Y coordinates (bottom destination starts highest)
  const dBot = makeDevice({
    id: 'd-bot',
    category: 'display',
    x: 1200,
    y: 100,
    inputs: [makePort('in', 'input', 'video', 'HDMI')],
  });
  const dTop = makeDevice({
    id: 'd-top',
    category: 'display',
    x: 1200,
    y: 900,
    inputs: [makePort('in', 'input', 'video', 'HDMI')],
  });
  const dMid = makeDevice({
    id: 'd-mid',
    category: 'display',
    x: 1200,
    y: 500,
    inputs: [makePort('in', 'input', 'video', 'HDMI')],
  });
  const cables = [
    makeCable('c1', hub, 'top-out', dTop, 'in', 'video'),
    makeCable('c2', hub, 'mid-out', dMid, 'in', 'video'),
    makeCable('c3', hub, 'bot-out', dBot, 'in', 'video'),
  ];

  const laid = autoSpaceSheetDevices([hub, dBot, dMid, dTop], cables);
  const byId = new Map(laid.map((d) => [d.id, d]));
  assert.ok(byId.get('d-top')!.y < byId.get('d-mid')!.y, 'd-top should sit above d-mid');
  assert.ok(byId.get('d-mid')!.y < byId.get('d-bot')!.y, 'd-mid should sit above d-bot');

  const wiredMap = new Map<string, Set<string>>();
  const ordered = orderColumnByConnectedPorts([dBot, dTop, dMid], cables, new Map([[hub.id, hub]]), wiredMap);
  assert.deepEqual(ordered.map((d) => d.id), ['d-top', 'd-mid', 'd-bot']);
});

test('computeAlignedColumnStartY shifts intermediate column clear of straight-through pass-through rays', () => {
  const hub = makeDevice({
    id: 'hub',
    category: 'video-switch',
    x: 400,
    y: 260,
    outputs: [
      makePort('ext-top', 'output', 'video', 'HDMI'),
      makePort('int-bot', 'output', 'audio-line', 'Euroblock'),
    ],
  });
  const leaf = makeDevice({
    id: 'leaf',
    category: 'amplifier',
    x: 1000,
    y: 260,
    inputs: [makePort('in', 'input', 'audio-line', 'Euroblock')],
  });
  const cable = makeCable('a1', hub, 'int-bot', leaf, 'in', 'audio-line');
  const wiredMap = new Map<string, Set<string>>([
    [hub.id, new Set(['ext-top', 'int-bot'])],
    [leaf.id, new Set(['in'])],
  ]);
  // Outbound pass-through ray at y=360 should push leaf cleanly below y=370
  const startY = computeAlignedColumnStartY(
    [leaf],
    [cable],
    new Map([[hub.id, hub]]),
    wiredMap,
    'wired',
    200,
    2000,
    260,
    [360]
  );
  assert.ok(startY >= 370, `Expected leaf shifted clear of ray y=360, got startY=${startY}`);
});

test('arrangeDevicesByLocation on Extron IN1608 template keeps all zones non-overlapping inside safe bounds with reduced crossings', () => {
  const sheet = PROJECT_TEMPLATES[0].sheets[0];
  const wiredMap = new Map<string, Set<string>>();
  for (const c of sheet.cables) {
    if (!wiredMap.has(c.fromDeviceId)) wiredMap.set(c.fromDeviceId, new Set());
    if (!wiredMap.has(c.toDeviceId)) wiredMap.set(c.toDeviceId, new Set());
    wiredMap.get(c.fromDeviceId)!.add(c.fromPortId);
    wiredMap.get(c.toDeviceId)!.add(c.toPortId);
  }

  const res = arrangeDevicesByLocation(sheet.devices, sheet.cables, sheet.locationGroups || [], 'expanded');

  // All zones stay strictly inside WORKSPACE_SAFE_BOUNDS and never overlap each other
  for (const z of res.locationGroups) {
    assert.ok(z.x >= WORKSPACE_SAFE_BOUNDS.minX, `${z.name} left out of bounds: ${z.x}`);
    assert.ok(z.y >= WORKSPACE_SAFE_BOUNDS.minY, `${z.name} top out of bounds: ${z.y}`);
    assert.ok(z.x + z.width <= WORKSPACE_SAFE_BOUNDS.maxX, `${z.name} right out of bounds: ${z.x + z.width}`);
    assert.ok(z.y + z.height <= WORKSPACE_SAFE_BOUNDS.maxY, `${z.name} bottom out of bounds: ${z.y + z.height}`);
  }
  for (let i = 0; i < res.locationGroups.length; i++) {
    for (let j = i + 1; j < res.locationGroups.length; j++) {
      const a = res.locationGroups[i];
      const b = res.locationGroups[j];
      const overlaps =
        a.x < b.x + b.width &&
        a.x + a.width > b.x &&
        a.y < b.y + b.height &&
        a.y + a.height > b.y;
      assert.equal(overlaps, false, `Zones overlap: ${a.name} vs ${b.name}`);
    }
  }

  const obstacles: ObstacleBox[] = res.devices.map((d) => {
    const lay = getDeviceLayout(d, { wiredPortIds: wiredMap.get(d.id), euroblockMode: 'expanded' });
    return { id: d.id, x: d.x, y: d.y, width: lay.deviceWidth, height: lay.totalHeight };
  });
  const zoneBoxes: ZoneObstacleBox[] = res.locationGroups.map((z) => ({
    id: z.id,
    x: z.x,
    y: z.y,
    width: z.width,
    height: z.height,
    memberDeviceIds: res.devices
      .filter((d) => d.location?.toLowerCase().startsWith(z.name.toLowerCase()))
      .map((d) => d.id),
  }));
  const getPortCoords = (devId: string, portId: string, isOutput: boolean): Point | null => {
    const d = res.devices.find((x) => x.id === devId);
    if (!d) return null;
    const lay = getDeviceLayout(d, { wiredPortIds: wiredMap.get(d.id), euroblockMode: 'expanded' });
    const list = isOutput ? lay.outputPositions : lay.signalInputPositions;
    const entry = list.find((p) => p.port.id === portId);
    if (!entry) return null;
    return {
      x: isOutput ? d.x + lay.deviceWidth + entry.outsetX : d.x - entry.outsetX,
      y: d.y + entry.y,
    };
  };

  const routed = computeSheetCableRoutes(sheet.cables, obstacles, getPortCoords, undefined, zoneBoxes);
  const segs: Array<{
    cableId: string;
    signalCategory: SignalCategory;
    fromDeviceId: string;
    toDeviceId: string;
    type: 'horizontal' | 'vertical';
    coord: number;
    spanMin: number;
    spanMax: number;
  }> = [];
  let totalLen = 0;

  for (const c of sheet.cables) {
    const entry = routed.cableRouteMap.get(c.id)!;
    assert.ok(entry, `Missing route for ${c.cableIdTag}`);
    assert.ok(isPathWithinBounds(entry.points, WORKSPACE_SAFE_BOUNDS), `${c.cableIdTag} left safe bounds`);
    assert.equal(
      pathCollidesWithAnyDevice(entry.points, obstacles, c.fromDeviceId, c.toDeviceId),
      false,
      `${c.cableIdTag} collided with a device`
    );
    assert.equal(
      countUnlikeCollinearOverlap(entry.points, segs, c.signalCategory),
      0,
      `${c.cableIdTag} overlapped an unlike cable`
    );
    for (let i = 0; i < entry.points.length - 1; i++) {
      const a = entry.points[i];
      const b = entry.points[i + 1];
      totalLen += Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
      if (a.y === b.y && a.x !== b.x) {
        segs.push({
          cableId: c.id,
          signalCategory: c.signalCategory,
          fromDeviceId: c.fromDeviceId,
          toDeviceId: c.toDeviceId,
          type: 'horizontal',
          coord: a.y,
          spanMin: Math.min(a.x, b.x),
          spanMax: Math.max(a.x, b.x),
        });
      } else if (a.x === b.x && a.y !== b.y) {
        segs.push({
          cableId: c.id,
          signalCategory: c.signalCategory,
          fromDeviceId: c.fromDeviceId,
          toDeviceId: c.toDeviceId,
          type: 'vertical',
          coord: a.x,
          spanMin: Math.min(a.y, b.y),
          spanMax: Math.max(a.y, b.y),
        });
      }
    }
  }

  let crossings = 0;
  for (let i = 0; i < segs.length; i++) {
    for (let j = i + 1; j < segs.length; j++) {
      const a = segs[i];
      const b = segs[j];
      if (a.cableId === b.cableId || a.type === b.type) continue;
      const h = a.type === 'horizontal' ? a : b;
      const v = a.type === 'horizontal' ? b : a;
      if (v.coord > h.spanMin && v.coord < h.spanMax && h.coord > v.spanMin && h.coord < v.spanMax) {
        crossings++;
      }
    }
  }

  // Baseline before connected-port ordering was 11 crossings / 25,020px total wire length
  assert.ok(crossings <= 7, `Expected <= 7 crossings, got ${crossings}`);
  assert.ok(totalLen <= 16000, `Expected <= 16000px total wire length, got ${totalLen}`);
});
