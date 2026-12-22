import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CableConnection,
  CanvasSheet,
  LocationGroup,
  PhysicalLayout,
  PlacedDevice,
  PortDefinition,
} from '../types/cad';
import {
  analyzePhysicalLayout,
  applyCableLengthUpdates,
  buildCableLengthUpdates,
  computeCableEstimate,
  createDefaultPhysicalLayout,
  deriveProjectLocations,
  findShortestRoute,
  getDefaultIncludedCableIds,
  makeLocationKey,
  normalizePhysicalLayout,
} from './physicalLayout';
import {
  DEFAULT_LENGTH_ESTIMATE_SETTINGS,
  METERS_PER_FOOT,
  formatLength,
  fromMeters,
} from './measurementUnits';

function makePort(id: string, direction: 'input' | 'output'): PortDefinition {
  return {
    id,
    name: id.toUpperCase(),
    direction,
    signalCategory: 'video',
    connectorType: 'HDMI',
  };
}

function makeDevice(
  id: string,
  overrides: Omit<Partial<PlacedDevice>, 'id'> = {}
): PlacedDevice {
  return {
    id,
    templateId: `tpl-${id}`,
    deviceTag: id.toUpperCase(),
    model: `Model ${id}`,
    manufacturer: 'Extron',
    category: 'dsp',
    x: 100,
    y: 100,
    width: 200,
    height: 100,
    inputs: [makePort('in-1', 'input')],
    outputs: [makePort('out-1', 'output')],
    ...overrides,
  };
}

function makeCable(
  id: string,
  tag: string,
  fromDeviceId: string,
  toDeviceId: string,
  overrides: Partial<CableConnection> = {}
): CableConnection {
  return {
    id,
    cableIdTag: tag,
    fromDeviceId,
    fromPortId: 'out-1',
    toDeviceId,
    toPortId: 'in-1',
    color: '#38bdf8',
    signalCategory: 'video',
    cableType: 'HDMI Cable',
    lineStyle: 'orthogonal',
    lengthMeters: 5,
    ...overrides,
  };
}

function makeZone(
  id: string,
  name: string,
  x: number,
  y: number,
  width: number,
  height: number,
  kind: LocationGroup['kind']
): LocationGroup {
  return {
    id,
    name,
    kind,
    x,
    y,
    width,
    height,
  };
}

function buildFixture() {
  const dRackA = makeDevice('d-rack-a', { location: 'AV Rack 01 / U14' });
  const dRackB = makeDevice('d-rack-b', { location: 'AV Rack 01 / U03' });
  const dCeil = makeDevice('d-ceil', { x: 620, y: 220, location: 'Ceiling' });
  const dWall = makeDevice('d-wall', { x: 1040, y: 220, location: 'Display Wall' });
  const dLoose = makeDevice('d-loose');

  const ceilingZone = makeZone('z-ceil', 'Ceiling', 480, 120, 460, 300, 'ceiling');
  const wallZone = makeZone('z-wall', 'Display Wall', 900, 120, 460, 300, 'wall');

  const cRackCeil = makeCable('c-rack-ceil', 'V1001', 'd-rack-a', 'd-ceil');
  const cCeilWall = makeCable('c-ceil-wall', 'V1002', 'd-ceil', 'd-wall');
  const cSame = makeCable('c-same', 'V1003', 'd-rack-a', 'd-rack-b');
  const cNoRoute = makeCable('c-noroute', 'V1004', 'd-loose', 'd-ceil');

  const sheets: CanvasSheet[] = [
    {
      id: 's1',
      name: 'Main',
      sheetNumber: 'AV-101',
      description: '',
      devices: [dRackA, dCeil, dLoose],
      cables: [cRackCeil, cSame, cNoRoute],
      annotations: [],
      locationGroups: [ceilingZone],
    },
    {
      id: 's2',
      name: 'Displays & Rack',
      sheetNumber: 'AV-102',
      description: '',
      devices: [dRackB, dWall],
      cables: [cCeilWall, cRackCeil],
      annotations: [],
      locationGroups: [wallZone],
    },
  ];

  return {
    sheets,
    dRackA,
    dRackB,
    dCeil,
    dWall,
    dLoose,
    links: [
      {
        id: 'route-r-c',
        fromLocationKey: makeLocationKey('AV Rack 01')!,
        toLocationKey: makeLocationKey('Ceiling')!,
        horizontalMeters: 30 * METERS_PER_FOOT,
        verticalMeters: 10 * METERS_PER_FOOT,
        routeType: 'cable-tray' as const,
      },
      {
        id: 'route-c-w',
        fromLocationKey: makeLocationKey('Ceiling')!,
        toLocationKey: makeLocationKey('Display Wall')!,
        horizontalMeters: 20 * METERS_PER_FOOT,
        verticalMeters: 0,
        routeType: 'cable-tray' as const,
      },
    ],
  };
}

test('normalizes location keys and merges same-name zones/locations across sheets', () => {
  assert.equal(makeLocationKey('AV Rack 01 / U14'), makeLocationKey('AV Rack 01'));
  assert.equal(makeLocationKey('  av   rack 01 '), makeLocationKey('AV RACK 01'));
  assert.equal(makeLocationKey('Unassigned'), null);

  const { sheets } = buildFixture();
  const { locations, deviceLocationKeyById, locationByKey } = deriveProjectLocations(sheets);

  const rackKey = makeLocationKey('AV Rack 01')!;
  const ceilingKey = makeLocationKey('Ceiling')!;
  const wallKey = makeLocationKey('Display Wall')!;
  const unassignedKey = 'unassigned:s1';

  assert.equal(locations.length, 4);
  assert.deepEqual(locationByKey.get(rackKey)?.deviceIds.sort(), ['d-rack-a', 'd-rack-b']);
  assert.deepEqual(locationByKey.get(ceilingKey)?.deviceIds, ['d-ceil']);
  assert.deepEqual(locationByKey.get(wallKey)?.deviceIds, ['d-wall']);
  assert.deepEqual(locationByKey.get(unassignedKey)?.deviceIds, ['d-loose']);
  assert.equal(locationByKey.get(wallKey)?.kind, 'wall');
  assert.equal(deviceLocationKeyById.get('d-rack-b'), rackKey);
});

test('computes shortest multi-hop routes and returns null when no route exists', () => {
  const { links } = buildFixture();
  const rackKey = makeLocationKey('AV Rack 01')!;
  const wallKey = makeLocationKey('Display Wall')!;

  const path = findShortestRoute(rackKey, wallKey, links);
  assert.ok(path);
  assert.deepEqual(path.linkIds, ['route-r-c', 'route-c-w']);
  assert.equal(path.locationKeys.length, 3);

  assert.equal(findShortestRoute(rackKey, 'loc:nowhere', links), null);
});

test('treats a zero-distance route as incomplete instead of estimating from loops only', () => {
  const rackKey = makeLocationKey('AV Rack 01')!;
  const ceilKey = makeLocationKey('Ceiling')!;
  const zeroLink = {
    id: 'zero-route',
    fromLocationKey: rackKey,
    toLocationKey: ceilKey,
    horizontalMeters: 0,
    verticalMeters: 0,
    routeType: 'cable-tray' as const,
  };
  const estimate = computeCableEstimate({
    fromLocationKey: rackKey,
    toLocationKey: ceilKey,
    links: [zeroLink],
    settings: DEFAULT_LENGTH_ESTIMATE_SETTINGS,
  });
  assert.equal(estimate.status, 'unrouted');
  assert.equal(estimate.plannedMeters, null);
  assert.equal(findShortestRoute(rackKey, ceilKey, [zeroLink]), null);

  // A zero link is skipped when a measured alternate chain exists.
  const alternate = [
    zeroLink,
    {
      id: 'alt-1',
      fromLocationKey: rackKey,
      toLocationKey: 'loc:wall',
      horizontalMeters: 2,
      verticalMeters: 0,
      routeType: 'cable-tray' as const,
    },
    {
      id: 'alt-2',
      fromLocationKey: 'loc:wall',
      toLocationKey: ceilKey,
      horizontalMeters: 3,
      verticalMeters: 0,
      routeType: 'cable-tray' as const,
    },
  ];
  const path = findShortestRoute(rackKey, ceilKey, alternate);
  assert.ok(path);
  assert.deepEqual(path.linkIds, ['alt-1', 'alt-2']);
});

test('estimates direct, multi-hop, and same-location cables with imperial defaults', () => {
  const { sheets, links } = buildFixture();
  const layout: PhysicalLayout = {
    nodes: [],
    links,
    settings: { ...DEFAULT_LENGTH_ESTIMATE_SETTINGS },
  };
  const analysis = analyzePhysicalLayout(sheets, layout);

  assert.equal(analysis.locations.length, 4);
  assert.equal(analysis.links.length, 2);
  assert.equal(analysis.cableRows.length, 4);

  const row = (id: string) => analysis.cableRows.find((r) => r.cable.id === id)!;

  // 30 ft + 10 ft drop = 40 ft; + 2 x 5 ft loops = 50 ft; +10% = 55 ft; round to 5 ft = 55 ft
  assert.equal(row('c-rack-ceil').estimate.status, 'estimated');
  assert.equal(fromMeters(row('c-rack-ceil').estimate.baseMeters!, 'imperial'), 40);
  assert.equal(fromMeters(row('c-rack-ceil').estimate.plannedMeters!, 'imperial'), 55);
  assert.equal(row('c-rack-ceil').routeLabel, 'AV Rack 01 → Ceiling');

  // Direct link: 20 ft + 0 drop + 10 ft loops = 30 ft; +10% = 33 ft; round up to 5 ft = 35 ft
  assert.equal(row('c-ceil-wall').estimate.status, 'estimated');
  assert.deepEqual(row('c-ceil-wall').estimate.routeLinkIds, ['route-c-w']);
  assert.equal(fromMeters(row('c-ceil-wall').estimate.plannedMeters!, 'imperial'), 35);

  // Multi-hop Rack -> Ceiling -> Wall: 30 + 10 + 20 = 60 ft; + 10 ft loops = 70 ft;
  // +10% = 77 ft; round up to 5 ft = 80 ft.
  const multiHop = computeCableEstimate({
    fromLocationKey: makeLocationKey('AV Rack 01'),
    toLocationKey: makeLocationKey('Display Wall'),
    links,
    settings: layout.settings,
  });
  assert.equal(multiHop.status, 'estimated');
  assert.deepEqual(multiHop.routeLinkIds, ['route-r-c', 'route-c-w']);
  assert.equal(fromMeters(multiHop.plannedMeters!, 'imperial'), 80);

  // Same location: 6 ft default + 10 ft loops = 16 ft; +10% = 17.6 ft; round up to 5 ft = 20 ft
  assert.equal(row('c-same').estimate.status, 'estimated');
  assert.equal(row('c-same').estimate.sameLocation, true);
  assert.equal(row('c-same').estimate.routeLinkIds.length, 0);
  assert.equal(fromMeters(row('c-same').estimate.plannedMeters!, 'imperial'), 20);

  // Unassigned -> Ceiling has no route link
  assert.equal(row('c-noroute').estimate.status, 'unrouted');
  assert.equal(row('c-noroute').estimate.plannedMeters, null);
  assert.equal(row('c-noroute').routeLabel, 'Route needed');

  assert.equal(analysis.stats.estimatedCableCount, 3);
  assert.equal(analysis.stats.unroutedCableCount, 1);
  assert.equal(analysis.stats.unroutedPairCount, 1);
  assert.equal(analysis.routeSummaries.find((r) => r.link.id === 'route-r-c')?.cableCount, 1);
  assert.equal(analysis.routeSummaries.find((r) => r.link.id === 'route-c-w')?.cableCount, 1);
  assert.equal(formatLength(row('c-ceil-wall').estimate.plannedMeters!, 'imperial'), '35.0 ft');
});

test('allows rule changes and disabling purchase rounding', () => {
  const links = [
    {
      id: 'r1',
      fromLocationKey: 'a',
      toLocationKey: 'b',
      horizontalMeters: 10,
      verticalMeters: 0,
    },
  ];
  const estimate = computeCableEstimate({
    fromLocationKey: 'a',
    toLocationKey: 'b',
    links,
    settings: {
      endpointLoopMeters: 1,
      slackPercent: 10,
      roundingIncrementMeters: 0,
    },
  });
  assert.equal(estimate.status, 'estimated');
  // (10 + 2) * 1.10 = 13.2; no rounding
  assert.equal(estimate.plannedMeters, 13.2);

  const rounded = computeCableEstimate({
    fromLocationKey: 'a',
    toLocationKey: 'b',
    links,
    settings: {
      endpointLoopMeters: 1,
      slackPercent: 10,
      roundingIncrementMeters: 5,
    },
  });
  assert.equal(rounded.plannedMeters, 15);
});

test('apply workflow updates cross-sheet cable copies and then reports no pending updates', () => {
  const { sheets, links } = buildFixture();
  const layout: PhysicalLayout = {
    nodes: [],
    links,
    settings: { ...DEFAULT_LENGTH_ESTIMATE_SETTINGS },
  };
  const analysis = analyzePhysicalLayout(sheets, layout);
  const included = getDefaultIncludedCableIds(analysis);

  // c-noroute is unrouted; the other three start as "unset" and are included.
  assert.deepEqual(Array.from(included).sort(), ['c-ceil-wall', 'c-rack-ceil', 'c-same']);

  const updates = buildCableLengthUpdates(analysis, included);
  assert.equal(updates.length, 3);
  const updatedSheets = applyCableLengthUpdates(sheets, updates, 'imperial');

  // Cross-sheet cable exists on both sheets and both copies must be updated.
  for (const sheet of [updatedSheets[0], updatedSheets[1]]) {
    const copy = sheet.cables.find((c) => c.id === 'c-rack-ceil');
    if (copy) {
      assert.ok(Math.abs(copy.lengthMeters! - 55 * METERS_PER_FOOT) < 0.001);
      assert.equal(copy.lengthSource, 'estimated');
      assert.equal(copy.lengthUnit, 'feet');
      assert.equal(copy.lengthEstimate?.status, 'estimated');
    }
  }
  assert.equal(
    updatedSheets[0].cables.find((c) => c.id === 'c-rack-ceil')?.lengthSource,
    'estimated'
  );
  assert.equal(
    updatedSheets[1].cables.find((c) => c.id === 'c-rack-ceil')?.lengthSource,
    'estimated'
  );

  const after = analyzePhysicalLayout(updatedSheets, layout);
  assert.equal(getDefaultIncludedCableIds(after).size, 0);
  assert.equal(after.stats.pendingUpdateCount, 0);
  assert.equal(after.cableRows.find((r) => r.cable.id === 'c-rack-ceil')?.needsUpdate, false);
});

test('manual cable overrides are excluded by default but can be applied explicitly', () => {
  const { sheets, links } = buildFixture();
  const manualSheets = sheets.map((sheet) => ({
    ...sheet,
    cables: sheet.cables.map((cable) =>
      cable.id === 'c-rack-ceil'
        ? { ...cable, lengthSource: 'manual' as const, lengthMeters: 12.1 }
        : cable
    ),
  }));
  const layout: PhysicalLayout = {
    nodes: [],
    links,
    settings: { ...DEFAULT_LENGTH_ESTIMATE_SETTINGS },
  };
  const analysis = analyzePhysicalLayout(manualSheets, layout);
  const row = analysis.cableRows.find((r) => r.cable.id === 'c-rack-ceil')!;
  assert.equal(row.currentSource, 'manual');
  assert.equal(row.needsUpdate, true);

  const defaults = getDefaultIncludedCableIds(analysis);
  assert.equal(defaults.has('c-rack-ceil'), false);
  assert.equal(defaults.has('c-ceil-wall'), true);

  const explicit = new Set(defaults);
  explicit.add('c-rack-ceil');
  const updates = buildCableLengthUpdates(analysis, explicit);
  assert.equal(updates.length, 3);
  const applied = applyCableLengthUpdates(manualSheets, updates, 'imperial');
  assert.equal(applied[0].cables.find((c) => c.id === 'c-rack-ceil')?.lengthSource, 'estimated');
});

test('removing a route makes affected cables unrouted', () => {
  const { sheets, links } = buildFixture();
  const layout: PhysicalLayout = {
    nodes: [],
    links: [links[1]], // remove Rack <-> Ceiling link
    settings: { ...DEFAULT_LENGTH_ESTIMATE_SETTINGS },
  };
  const analysis = analyzePhysicalLayout(sheets, layout);
  assert.equal(analysis.cableRows.find((r) => r.cable.id === 'c-rack-ceil')?.estimate.status, 'unrouted');
  assert.equal(analysis.cableRows.find((r) => r.cable.id === 'c-ceil-wall')?.estimate.status, 'estimated');
  // Same-location c-same stays estimateable without any routes.
  assert.equal(analysis.cableRows.find((r) => r.cable.id === 'c-same')?.estimate.status, 'estimated');
});

test('normalizes stored layout data and removes invalid or duplicate entries', () => {
  const dirty = {
    nodes: [
      { key: 'loc:a', x: 50, y: 60 },
      { key: 'loc:a', x: 90, y: 90 },
      { key: '', x: 10, y: 10 },
      { key: 'loc:b', x: Number.NaN, y: 20 },
    ],
    links: [
      { id: 'l1', fromLocationKey: 'a', toLocationKey: 'b', horizontalMeters: 5, verticalMeters: 1 },
      { id: 'l2', fromLocationKey: 'b', toLocationKey: 'a', horizontalMeters: 9, verticalMeters: 0 },
      { id: 'l3', fromLocationKey: 'a', toLocationKey: 'a', horizontalMeters: 3, verticalMeters: 0 },
    ],
    settings: {
      sameLocationMeters: -4,
      endpointLoopMeters: 2,
      slackPercent: 250,
      roundingIncrementMeters: 1,
    },
  } as unknown as PhysicalLayout;

  const normalized = normalizePhysicalLayout(dirty);
  assert.equal(normalized.nodes.length, 1);
  assert.deepEqual(normalized.nodes[0], { key: 'loc:a', x: 50, y: 60 });
  assert.equal(normalized.links.length, 1);
  assert.equal(normalized.links[0].horizontalMeters, 5);
  assert.equal(normalized.settings.sameLocationMeters, 0);
  assert.equal(normalized.settings.slackPercent, 100);

  assert.deepEqual(normalizePhysicalLayout(undefined), createDefaultPhysicalLayout());
});
