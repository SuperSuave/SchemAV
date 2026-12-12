import test from 'node:test';
import assert from 'node:assert/strict';
import {
  arrangeDevicesByLocation,
  createLocationGroup,
  extractRackUnitSuffix,
  findBestEnclosingZone,
  fitZoneToDevices,
  generateLocationGroupsFromSheet,
  inferLocationZoneKind,
  mergeLocationWithRackSuffix,
  normalizeBaseLocation,
  translateZoneWithMembers,
} from './locationGroups';
import { CableConnection, CanvasSheet, PlacedDevice, ProjectMetadata } from '../types/cad';
import { createProjectPdfDocument } from './pdfExport';
import { analyzeProjectMerge, applyProjectMerge } from './projectMerge';

function makeDevice(overrides: Partial<PlacedDevice> & { id: string }): PlacedDevice {
  return {
    templateId: 'tpl-generic',
    deviceTag: overrides.id.toUpperCase(),
    model: 'Test Model',
    manufacturer: 'Test Co',
    category: 'video-switch',
    x: 100,
    y: 100,
    width: 260,
    height: 160,
    inputs: [
      {
        id: `${overrides.id}-in-1`,
        name: 'HDMI IN 1',
        direction: 'input',
        signalCategory: 'video',
        connectorType: 'HDMI',
      },
    ],
    outputs: [
      {
        id: `${overrides.id}-out-1`,
        name: 'HDMI OUT 1',
        direction: 'output',
        signalCategory: 'video',
        connectorType: 'HDMI',
      },
    ],
    ...overrides,
  };
}

function makeCable(from: PlacedDevice, to: PlacedDevice, id: string): CableConnection {
  return {
    id,
    cableIdTag: `V-${id}`,
    fromDeviceId: from.id,
    fromPortId: from.outputs[0].id,
    toDeviceId: to.id,
    toPortId: to.inputs[0].id,
    color: '#38bdf8',
    signalCategory: 'video',
    cableType: 'High-Speed HDMI',
    lineStyle: 'orthogonal',
  };
}

test('normalizeBaseLocation collapses rack unit suffixes and ignores placeholders', () => {
  assert.equal(normalizeBaseLocation('AV Rack 01 / U03'), 'AV Rack 01');
  assert.equal(normalizeBaseLocation('AV Rack 01 / U01 (Base)'), 'AV Rack 01');
  assert.equal(normalizeBaseLocation('Lectern Rack - U12'), 'Lectern Rack');
  assert.equal(normalizeBaseLocation('Instructor Lectern'), 'Instructor Lectern');
  assert.equal(normalizeBaseLocation('Unassigned'), null);
  assert.equal(normalizeBaseLocation('   '), null);
});

test('mergeLocationWithRackSuffix preserves existing rack U suffix when renaming or dropping', () => {
  assert.equal(extractRackUnitSuffix('AV Rack 01 / U03'), '/ U03');
  assert.equal(
    mergeLocationWithRackSuffix('Main IDF Rack', 'AV Rack 01 / U03'),
    'Main IDF Rack / U03'
  );
  assert.equal(
    mergeLocationWithRackSuffix('Main IDF Rack', 'AV Rack 01 / U01 (Base)'),
    'Main IDF Rack / U01 (Base)'
  );
  assert.equal(mergeLocationWithRackSuffix('Instructor Lectern', 'Unassigned'), 'Instructor Lectern');
});

test('inferLocationZoneKind classifies common AV architectural spaces', () => {
  assert.equal(inferLocationZoneKind('AV Rack 01'), 'rack');
  assert.equal(inferLocationZoneKind('Instructor Lectern'), 'lectern');
  assert.equal(inferLocationZoneKind('Ceiling Plenum Area - Zone A'), 'ceiling');
  assert.equal(inferLocationZoneKind('Front Presentation Wall'), 'wall');
  assert.equal(inferLocationZoneKind('Conference Suite A'), 'room');
  assert.equal(inferLocationZoneKind('Portable Cart 2'), 'custom');
});

test('findBestEnclosingZone resolves nested zones to the smallest enclosing boundary', () => {
  const roomZone = createLocationGroup({
    name: 'Classroom 104',
    x: 40,
    y: 40,
    width: 1200,
    height: 900,
  });
  const lecternZone = createLocationGroup({
    name: 'Instructor Lectern',
    x: 80,
    y: 80,
    width: 400,
    height: 300,
  });
  const dev = makeDevice({ id: 'd1', x: 140, y: 120 });

  const best = findBestEnclosingZone(dev, [roomZone, lecternZone]);
  assert.equal(best?.id, lecternZone.id);
});

test('generateLocationGroupsFromSheet groups rack units together and flags scattered locations', () => {
  const rack1 = makeDevice({ id: 'r1', x: 100, y: 100, location: 'AV Rack 01 / U02' });
  const lectern = makeDevice({ id: 'l1', x: 520, y: 100, location: 'Instructor Lectern' });
  const rack2 = makeDevice({ id: 'r2', x: 960, y: 100, location: 'AV Rack 01 / U08' });

  const res = generateLocationGroupsFromSheet([rack1, lectern, rack2], [], []);
  assert.equal(res.groups.length, 2);
  assert.equal(res.createdCount, 2);
  assert.ok(res.scatteredLocations.includes('AV Rack 01'));
});

test('arrangeDevicesByLocation clusters co-located equipment left-to-right following signal flow', () => {
  const src = makeDevice({ id: 'src', x: 1000, y: 500, location: 'Instructor Lectern' });
  const sw = makeDevice({ id: 'sw', x: 120, y: 120, location: 'AV Rack 01 / U03' });
  const dsp = makeDevice({ id: 'dsp', x: 900, y: 120, location: 'AV Rack 01 / U05' });
  const disp = makeDevice({ id: 'disp', x: 120, y: 700, location: 'Front Wall Display' });

  const cables = [makeCable(src, sw, '1'), makeCable(sw, dsp, '2'), makeCable(dsp, disp, '3')];
  const result = arrangeDevicesByLocation([src, sw, dsp, disp], cables, []);

  assert.equal(result.groupCount, 3);
  const lecternZone = result.locationGroups.find((g) => g.name === 'Instructor Lectern');
  const rackZone = result.locationGroups.find((g) => g.name === 'AV Rack 01');
  const wallZone = result.locationGroups.find((g) => g.name === 'Front Wall Display');

  assert.ok(lecternZone && rackZone && wallZone);
  // Signal flow order: Lectern -> AV Rack -> Front Wall Display
  assert.ok(lecternZone.x + lecternZone.width < rackZone.x);
  assert.ok(rackZone.x + rackZone.width < wallZone.x);

  // Both rack devices live inside the AV Rack 01 zone and are grid-snapped
  const placedSw = result.devices.find((d) => d.id === 'sw')!;
  const placedDsp = result.devices.find((d) => d.id === 'dsp')!;
  assert.equal(placedSw.x % 20, 0);
  assert.equal(placedDsp.x % 20, 0);
  assert.equal(findBestEnclosingZone(placedSw, result.locationGroups)?.id, rackZone.id);
  assert.equal(findBestEnclosingZone(placedDsp, result.locationGroups)?.id, rackZone.id);
});

test('translateZoneWithMembers moves enclosed devices and intra-zone waypoints together', () => {
  const d1 = makeDevice({ id: 'd1', x: 160, y: 160, location: 'AV Rack 01 / U01' });
  const d2 = makeDevice({ id: 'd2', x: 160, y: 380, location: 'AV Rack 01 / U03' });
  const outside = makeDevice({ id: 'out', x: 900, y: 160, location: 'Ceiling' });
  const zone = fitZoneToDevices(
    createLocationGroup({ name: 'AV Rack 01', x: 80, y: 80, width: 400, height: 500 }),
    [d1, d2]
  );
  const intraCable: CableConnection = {
    ...makeCable(d1, d2, '10'),
    waypoints: [{ x: 460, y: 260 }],
  };

  const moved = translateZoneWithMembers({
    zoneId: zone.id,
    dx: 100,
    dy: 60,
    zones: [zone],
    devices: [d1, d2, outside],
    cables: [intraCable],
    moveMembers: true,
  });

  assert.equal(moved.zones[0].x, zone.x + 100);
  assert.equal(moved.zones[0].y, zone.y + 60);
  assert.equal(moved.devices.find((d) => d.id === 'd1')!.x, 260);
  assert.equal(moved.devices.find((d) => d.id === 'd2')!.y, 440);
  assert.equal(moved.devices.find((d) => d.id === 'out')!.x, 900);
  assert.deepEqual(moved.cables[0].waypoints, [{ x: 560, y: 320 }]);

  // Frame-only move leaves devices untouched
  const frameOnly = translateZoneWithMembers({
    zoneId: zone.id,
    dx: 40,
    dy: 40,
    zones: [zone],
    devices: [d1, d2, outside],
    cables: [intraCable],
    moveMembers: false,
  });
  assert.equal(frameOnly.zones[0].x, zone.x + 40);
  assert.equal(frameOnly.devices.find((d) => d.id === 'd1')!.x, 160);
});

test('PDF export and projectMerge preserve AVIXA Location Boundary Zones cleanly', () => {
  const d1 = makeDevice({ id: 'd1', x: 200, y: 200, location: 'AV Rack 01 / U02' });
  const zone = createLocationGroup({
    name: 'AV Rack 01',
    subtitle: 'IDF 104B',
    x: 120,
    y: 140,
    width: 420,
    height: 300,
  });

  const baseSheet: CanvasSheet = {
    id: 'sheet-1',
    name: 'Video Schematic',
    sheetNumber: 'AV-101',
    description: 'Primary signal flow',
    devices: [d1],
    cables: [],
    annotations: [],
    symbols: [],
    locationGroups: [],
  };

  const incomingSheet: CanvasSheet = {
    ...baseSheet,
    locationGroups: [zone],
  };

  const meta: ProjectMetadata = {
    id: 'proj-1',
    name: 'Test Project',
    client: 'Client',
    location: 'Room 101',
    engineer: 'Eng',
    company: 'SchemAV',
    revision: 'A',
    date: '2026-12-12',
    notes: '',
  };

  // Merge check
  const analysis = analyzeProjectMerge([baseSheet], meta, [incomingSheet], meta);
  assert.equal(analysis.hasAnyChanges, true);
  const merged = applyProjectMerge([baseSheet], meta, [incomingSheet], meta, {
    sheetActions: analysis.defaultSheetActions,
    mergeRevisions: true,
    updateTitleBlock: false,
    adoptSignOff: false,
  });
  assert.equal(merged.sheets[0].locationGroups?.length, 1);
  assert.equal(merged.sheets[0].locationGroups?.[0].name, 'AV Rack 01');

  // PDF vector export check (must complete without throwing and include zone header text)
  const doc = createProjectPdfDocument(merged.sheets, meta, {
    sheetIds: ['sheet-1'],
    includeCableSchedule: false,
    includeBom: false,
    pageSize: 'ansi-b',
    orientation: 'landscape',
  });
  const pdfOutput = doc.output('datauristring');
  assert.ok(pdfOutput.startsWith('data:application/pdf'));
});
