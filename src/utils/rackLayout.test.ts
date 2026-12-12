import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MountedRackItem,
  computeSlotOccupancy,
  findNextFreeSlot,
  getDropSpanPreview,
  autoArrangeAvixa,
  computeRackMetrics,
  computeFitRowHeight,
  computeInitialPlacements,
} from './rackLayout';
import { PlacedDevice, RackAccessory } from '../types/cad';

function makeDevice(overrides: Partial<PlacedDevice> & { id: string }): PlacedDevice {
  return {
    templateId: 'test-tpl',
    model: overrides.model || 'Test Model',
    manufacturer: overrides.manufacturer || 'TestCo',
    category: overrides.category || 'video-switch',
    rackUnits: overrides.rackUnits ?? 1,
    x: 0,
    y: 0,
    width: 260,
    height: 160,
    inputs: [],
    outputs: [],
    ...overrides,
  };
}

test('computeSlotOccupancy allows side-by-side half-width devices without conflict and flags true overlaps', () => {
  const items: MountedRackItem[] = [
    {
      id: 'half-left',
      kind: 'device',
      name: 'VoiceLift Pro',
      subtitle: 'Extron',
      uStart: 3,
      uHeight: 1,
      rackWidth: 'half',
      rackHorizontalPosition: 0,
      powerWatts: 20,
    },
    {
      id: 'half-right',
      kind: 'device',
      name: 'ListenWIFI Server',
      subtitle: 'Listen',
      uStart: 3,
      uHeight: 1,
      rackWidth: 'half',
      rackHorizontalPosition: 1,
      powerWatts: 12,
    },
  ];

  const clean = computeSlotOccupancy(items, 24);
  assert.equal(clean.conflictingSlots.size, 0);
  assert.equal(clean.totalUsedRu, 1);
  assert.equal(clean.occupiedSlots.has(3), true);

  // Add a colliding full-width device on U3
  items.push({
    id: 'full-collide',
    kind: 'device',
    name: 'Switcher',
    subtitle: 'Extron',
    uStart: 3,
    uHeight: 2,
    rackWidth: 'full',
    rackHorizontalPosition: 0,
    powerWatts: 75,
  });

  const conflicted = computeSlotOccupancy(items, 24);
  assert.equal(conflicted.conflictingSlots.has(3), true);
  assert.equal(conflicted.conflictingSlots.has(4), false);
  assert.equal(conflicted.totalUsedRu, 2);
});

test('computeSlotOccupancy detects out-of-bounds items when rack height shrinks', () => {
  const items: MountedRackItem[] = [
    {
      id: 'top-shelf',
      kind: 'accessory',
      name: '1U Shelf',
      subtitle: '',
      uStart: 17,
      uHeight: 1,
      rackWidth: 'full',
      rackHorizontalPosition: 0,
      accessoryType: 'shelf',
      powerWatts: 0,
    },
  ];

  const res = computeSlotOccupancy(items, 12);
  assert.equal(res.outOfBoundsIds.has('top-shelf'), true);
});

test('findNextFreeSlot finds ganged right-half slot on partially occupied U', () => {
  const items: MountedRackItem[] = [
    {
      id: 'half-left',
      kind: 'device',
      name: 'Unit A',
      subtitle: '',
      uStart: 1,
      uHeight: 1,
      rackWidth: 'half',
      rackHorizontalPosition: 0,
      powerWatts: 15,
    },
  ];

  const halfSlot = findNextFreeSlot(items, 24, 1, 'half', 0);
  assert.deepEqual(halfSlot, { uStart: 1, horizontalPos: 1 });

  const fullSlot = findNextFreeSlot(items, 24, 2, 'full', 0);
  assert.deepEqual(fullSlot, { uStart: 2, horizontalPos: 0 });
});

test('getDropSpanPreview clamps multi-U items at top of rack and flags collisions', () => {
  const items: MountedRackItem[] = [
    {
      id: 'sw-1',
      kind: 'device',
      name: 'Matrix',
      subtitle: '',
      uStart: 10,
      uHeight: 2,
      rackWidth: 'full',
      rackHorizontalPosition: 0,
      powerWatts: 80,
    },
  ];

  // Dragging a 2U device to U24 clamps to U23-U24 without conflict
  const topPreview = getDropSpanPreview(24, 2, 24, 'full', 0, items, 'new-dev');
  assert.equal(topPreview.startU, 23);
  assert.equal(topPreview.endU, 24);
  assert.equal(topPreview.hasConflict, false);

  // Dragging a 2U device to U9 overlaps U10 -> conflict
  const overlapPreview = getDropSpanPreview(9, 2, 24, 'full', 0, items, 'new-dev');
  assert.equal(overlapPreview.startU, 9);
  assert.equal(overlapPreview.endU, 10);
  assert.equal(overlapPreview.hasConflict, true);

  // Moving the same item within its own footprint ignores self-collision
  const selfPreview = getDropSpanPreview(11, 2, 24, 'full', 0, items, 'sw-1');
  assert.equal(selfPreview.hasConflict, false);
});

test('autoArrangeAvixa resolves all conflicts, places heavy power/amps lower, and gangs half-width gear', () => {
  const devices: PlacedDevice[] = [
    makeDevice({ id: 'nsw', category: 'network', rackUnits: 1, location: 'AV Rack 01 / U03', powerConsumptionWatts: 150 }),
    makeDevice({ id: 'pdu', category: 'power', rackUnits: 1, location: 'AV Rack 01 / U03', powerConsumptionWatts: 15 }),
    makeDevice({ id: 'amp', category: 'amplifier', rackUnits: 2, location: 'AV Rack 01 / U03', powerConsumptionWatts: 320 }),
    makeDevice({ id: 'vl', category: 'audio-source', rackUnits: 1, rackWidth: 'half', rackHorizontalPosition: 0, location: 'AV Rack 01 / U03' }),
    makeDevice({ id: 'als', category: 'audio-source', rackUnits: 1, rackWidth: 'half', rackHorizontalPosition: 0, location: 'AV Rack 01 / U03' }),
    makeDevice({ id: 'sw', category: 'video-switch', rackUnits: 2, location: 'AV Rack 01 / U05' }),
  ];

  const accessories: RackAccessory[] = [
    { id: 'vent-1', name: '1U Vented', type: 'blank-vented', rackUnits: 1, uStart: 13 },
    { id: 'shelf-1', name: '1U Shelf', type: 'shelf', rackUnits: 1, uStart: 17 },
  ];

  const arranged = autoArrangeAvixa(devices, accessories, 24);

  // Power at U1, Amp at U2-U3, half-width VL & ALS ganged on U4 (slots 0 & 1), SW above them, NSW at top of hardware
  assert.equal(arranged.devicePlacements.pdu.uStart, 1);
  assert.equal(arranged.devicePlacements.amp.uStart, 2);
  assert.equal(arranged.devicePlacements.vl.uStart, arranged.devicePlacements.als.uStart);
  assert.notEqual(
    arranged.devicePlacements.vl.horizontalPos,
    arranged.devicePlacements.als.horizontalPos
  );
  assert.ok(arranged.devicePlacements.nsw.uStart > arranged.devicePlacements.sw.uStart);

  // Verify zero conflicts in final arranged state
  const mounted: MountedRackItem[] = [
    ...devices.map((d) => ({
      id: d.id,
      kind: 'device' as const,
      name: d.model,
      subtitle: d.manufacturer,
      uStart: arranged.devicePlacements[d.id].uStart,
      uHeight: d.rackUnits || 1,
      rackWidth: d.rackWidth || 'full',
      rackHorizontalPosition: arranged.devicePlacements[d.id].horizontalPos,
      powerWatts: d.powerConsumptionWatts || 0,
    })),
    ...arranged.accessories.map((a) => ({
      id: a.id,
      kind: 'accessory' as const,
      name: a.name,
      subtitle: '',
      uStart: a.uStart,
      uHeight: a.rackUnits,
      rackWidth: 'full' as const,
      rackHorizontalPosition: 0,
      accessoryType: a.type,
      powerWatts: 0,
    })),
  ];

  const occ = computeSlotOccupancy(mounted, 24);
  assert.equal(occ.conflictingSlots.size, 0);
  assert.equal(occ.outOfBoundsIds.size, 0);
});

test('computeRackMetrics computes accurate power, BTU/hr, amps, and RU counts', () => {
  const items: MountedRackItem[] = [
    {
      id: 'd1',
      kind: 'device',
      name: 'Amp',
      subtitle: '',
      uStart: 1,
      uHeight: 2,
      rackWidth: 'full',
      rackHorizontalPosition: 0,
      powerWatts: 240,
    },
    {
      id: 'd2',
      kind: 'device',
      name: 'Switch',
      subtitle: '',
      uStart: 5,
      uHeight: 1,
      rackWidth: 'full',
      rackHorizontalPosition: 0,
      powerWatts: 120,
    },
    {
      id: 'a1',
      kind: 'accessory',
      name: '1U Vented',
      subtitle: '',
      uStart: 10,
      uHeight: 1,
      rackWidth: 'full',
      rackHorizontalPosition: 0,
      accessoryType: 'blank-vented',
      powerWatts: 0,
    },
  ];

  const occ = computeSlotOccupancy(items, 24);
  const metrics = computeRackMetrics(items, 24, occ);

  assert.equal(metrics.usedRu, 4);
  assert.equal(metrics.freeRu, 20);
  assert.equal(metrics.totalWatts, 360);
  assert.equal(metrics.btuPerHour, Math.round(360 * 3.412));
  assert.equal(metrics.amps120v, 3);
  assert.equal(metrics.hardwareCount, 2);
  assert.equal(metrics.ventedBlankCount, 1);
});

test('computeFitRowHeight keeps entire 24U and 48U racks within viewport bounds', () => {
  const row24 = computeFitRowHeight(680, 24);
  assert.ok(row24 >= 18 && row24 <= 30, `Expected reasonable 24U fit row height, got ${row24}`);
  assert.ok(row24 * 24 + 112 <= 680);

  const row48 = computeFitRowHeight(680, 48);
  assert.ok(row48 >= 11 && row48 <= 14, `Expected compact 48U fit row height, got ${row48}`);
});

test('computeInitialPlacements places explicit U locations and avoids accessories for unplaced items', () => {
  const devices: PlacedDevice[] = [
    makeDevice({ id: 'd1', location: 'AV Rack 01 / U05', rackUnits: 2 }),
    makeDevice({ id: 'd2', location: 'Equipment Rack', rackUnits: 1 }),
  ];
  const accessories: RackAccessory[] = [
    { id: 'acc1', name: '1U Blank', type: 'blank-solid', rackUnits: 1, uStart: 1 },
  ];

  const placements = computeInitialPlacements(devices, 24, accessories);
  assert.equal(placements.d1, 5);
  assert.equal(placements.d2, 2); // Skips U1 occupied by acc1
});
