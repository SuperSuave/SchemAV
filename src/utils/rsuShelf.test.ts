import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EXTRON_RSU_SPECS,
  clampRsuBay,
  computeFalseFrontPanels,
  computeRsuShelfLayout,
  createRsuShelfAccessory,
  findFreeRsuBay,
  formatFalseFrontSummary,
  formatRsuBayRange,
  getWidthInEighths,
} from './rsuShelf';
import {
  MountedRackItem,
  autoArrangeAvixa,
  computeRackMetrics,
  computeSlotOccupancy,
  findNextFreeSlot,
  getCoveredColumns,
  getDefaultRackScrewCount,
  getItemRackScrewCount,
  getItemRailEars,
} from './rackLayout';
import { PlacedDevice, RackAccessory } from '../types/cad';

function makeDevice(overrides: Partial<PlacedDevice> & { id: string }): PlacedDevice {
  return {
    templateId: 'test-tpl',
    model: overrides.model || 'Test Device',
    manufacturer: overrides.manufacturer || 'Extron',
    category: overrides.category || 'control',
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

test('Extron RSU catalog matches 68-195-01 Rev. G dimensions', () => {
  assert.equal(EXTRON_RSU_SPECS['RSU-129'].depthInches, 9.5);
  assert.equal(EXTRON_RSU_SPECS['RSU-129'].supportsRearRow, true);
  assert.equal(EXTRON_RSU_SPECS['RSU-126'].depthInches, 6.5);
  assert.equal(EXTRON_RSU_SPECS['RSU-126'].supportsRearRow, true);
  assert.equal(EXTRON_RSU_SPECS['RSU-123'].depthInches, 3.5);
  assert.equal(EXTRON_RSU_SPECS['RSU-123'].supportsRearRow, false);
  assert.equal(EXTRON_RSU_SPECS['RSU-129'].usableWidthInches, 17.5);
  assert.equal(EXTRON_RSU_SPECS['RSU-129'].totalWidthInches, 19);
});

test('width math and 1/8 rack column mapping support full, half, quarter, and eighth widths', () => {
  assert.equal(getWidthInEighths('full'), 8);
  assert.equal(getWidthInEighths('half'), 4);
  assert.equal(getWidthInEighths('quarter'), 2);
  assert.equal(getWidthInEighths('eighth'), 1);

  assert.deepEqual(getCoveredColumns('half', 0), [0, 1, 2, 3]);
  assert.deepEqual(getCoveredColumns('half', 1), [4, 5, 6, 7]);
  assert.deepEqual(getCoveredColumns('quarter', 2), [4, 5]);
  assert.deepEqual(getCoveredColumns('eighth', 5), [5]);
  assert.equal(clampRsuBay(7, 'quarter'), 6);
  assert.equal(clampRsuBay(6, 'half'), 4);
  assert.equal(formatRsuBayRange(0, 'quarter'), 'Bays 1–2');
  assert.equal(formatRsuBayRange(2, 'eighth'), 'Bay 3');
});

test('computeFalseFrontPanels decomposes arbitrary empty bay spans into 1/2, 1/4, and 1/8 plates', () => {
  // 1/4 IPCP Pro 250 xi at bays 0-1 -> remaining 6 bays = 1x 1/2 + 1x 1/4
  const afterQuarter = computeFalseFrontPanels(['d1', 'd1', null, null, null, null, null, null]);
  assert.deepEqual(afterQuarter.counts, { half: 1, quarter: 1, eighth: 0 });
  assert.equal(formatFalseFrontSummary(afterQuarter.counts), '1× 1/2 · 1× 1/4');

  // PDF 3-inch shelf diagram: 1/8 at bay 0 + 1/4 at bays 1-2 -> remaining 5 bays = 1x 1/2 + 1x 1/8
  const pdf3Inch = computeFalseFrontPanels(['da1', 'ctrl', 'ctrl', null, null, null, null, null]);
  assert.deepEqual(pdf3Inch.counts, { half: 1, quarter: 0, eighth: 1 });

  // PDF 9-inch shelf diagram: 1/4 at bays 0-1, 1/8 at bay 2, gap at bay 3, 1/2 at bays 4-7 -> 1x 1/8
  const pdf9Inch = computeFalseFrontPanels(['q1', 'q1', 'e1', null, 'h1', 'h1', 'h1', 'h1']);
  assert.deepEqual(pdf9Inch.counts, { half: 0, quarter: 0, eighth: 1 });
  assert.equal(pdf9Inch.segments[0].startBay, 3);
});

test('computeRsuShelfLayout supports mixed 1/8 + 1/4 + 1/2 devices and flags Extron 68-195-01 rules', () => {
  const shelf9 = createRsuShelfAccessory('RSU-129', 4, { id: 'rsu-u4' });
  const ipcp = makeDevice({
    id: 'ipcp-250xi',
    model: 'IPCP Pro 250 xi',
    rackWidth: 'quarter',
    rackDepthInches: 6,
    rackShelfId: 'rsu-u4',
    rackShelfBay: 0,
    rackShelfRow: 'front',
    powerConsumptionWatts: 15,
  });
  const da2 = makeDevice({
    id: 'da2-hd',
    model: 'DA2 HD 4K',
    rackWidth: 'eighth',
    rackDepthInches: 3,
    rackShelfId: 'rsu-u4',
    rackShelfBay: 2,
    rackShelfRow: 'front',
    powerConsumptionWatts: 8,
  });
  const rearDtp = makeDevice({
    id: 'dtp-rear',
    model: 'DTP HDMI 4K 230 Tx',
    rackWidth: 'quarter',
    rackDepthInches: 3,
    rackShelfId: 'rsu-u4',
    rackShelfBay: 0,
    rackShelfRow: 'rear',
    powerConsumptionWatts: 10,
  });

  const cleanLayout = computeRsuShelfLayout(shelf9, [ipcp, da2, rearDtp]);
  assert.equal(cleanLayout.hasConflict, false);
  assert.equal(cleanLayout.warnings.length, 0); // 6" + 3" = 9" <= 9.5", rear has 6 open bays for cable routing
  assert.equal(cleanLayout.frontUsedEighths, 3);
  assert.equal(cleanLayout.rearUsedEighths, 2);

  // Put IPCP 250xi (6" deep) on shallow 3.5" RSU-123 -> depth warning
  const shelf3 = createRsuShelfAccessory('RSU-123', 6, { id: 'rsu-u6' });
  const shallowLayout = computeRsuShelfLayout(shelf3, [{ ...ipcp, rackShelfId: 'rsu-u6' }]);
  assert.ok(shallowLayout.warnings.some((w) => w.code === 'device-depth-exceeds-shelf'));

  // Rear mounting on RSU-123 -> error
  const rearOn3 = computeRsuShelfLayout(shelf3, [
    { ...rearDtp, rackShelfId: 'rsu-u6', rackShelfRow: 'rear' },
  ]);
  assert.ok(rearOn3.warnings.some((w) => w.code === 'rear-unsupported-on-shallow'));

  // Fill all 8 rear bays while front has a device -> Extron rear cable routing clearance warning
  const fullRearA = makeDevice({
    id: 'r-half-1',
    rackWidth: 'half',
    rackDepthInches: 3,
    rackShelfId: 'rsu-u4',
    rackShelfBay: 0,
    rackShelfRow: 'rear',
  });
  const fullRearB = makeDevice({
    id: 'r-half-2',
    rackWidth: 'half',
    rackDepthInches: 3,
    rackShelfId: 'rsu-u4',
    rackShelfBay: 4,
    rackShelfRow: 'rear',
  });
  const cableBlocked = computeRsuShelfLayout(shelf9, [da2, fullRearA, fullRearB]);
  assert.ok(cableBlocked.warnings.some((w) => w.code === 'rear-cable-routing'));
});

test('findFreeRsuBay places 1/8 and 1/4 gear cleanly and preserves 1 rear cable routing bay', () => {
  const shelf9 = createRsuShelfAccessory('RSU-129', 4, { id: 'rsu-u4' });
  const ipcp = makeDevice({
    id: 'ipcp',
    rackWidth: 'quarter',
    rackDepthInches: 6,
    rackShelfId: 'rsu-u4',
    rackShelfBay: 0,
    rackShelfRow: 'front',
  });
  const layout = computeRsuShelfLayout(shelf9, [ipcp]);

  // Next 1/8 fits right beside 1/4 at bay 2
  assert.deepEqual(findFreeRsuBay(layout, 'eighth'), { row: 'front', bay: 2 });
  // Next 1/2 fits at bay 2 (or preferred bay 4)
  assert.deepEqual(findFreeRsuBay(layout, 'half', { preferredBay: 4 }), { row: 'front', bay: 4 });
});

test('rack occupancy, metrics, and AVIXA autoArrange keep RSU shelf + child devices conflict-free', () => {
  const rsu = createRsuShelfAccessory('RSU-129', 4, { id: 'rsu-1' });
  const ipcp = makeDevice({
    id: 'ipcp-250xi',
    model: 'IPCP Pro 250 xi',
    category: 'control',
    rackUnits: 1,
    rackWidth: 'quarter',
    rackDepthInches: 6,
    rackShelfId: 'rsu-1',
    rackShelfBay: 0,
    rackShelfRow: 'front',
    powerConsumptionWatts: 15,
  });
  const amp = makeDevice({
    id: 'amp-1',
    model: 'Power Amp',
    category: 'amplifier',
    rackUnits: 2,
    rackWidth: 'full',
    powerConsumptionWatts: 200,
  });

  const layout = computeRsuShelfLayout(rsu, [ipcp]);
  const mounted: MountedRackItem[] = [
    {
      id: rsu.id,
      kind: 'accessory',
      name: rsu.name,
      subtitle: rsu.notes || '',
      uStart: 4,
      uHeight: 1,
      rackWidth: 'full',
      rackHorizontalPosition: 0,
      accessoryType: 'rsu-shelf',
      powerWatts: 0,
      accessoryRef: rsu,
      rsuLayout: layout,
    },
    {
      id: ipcp.id,
      kind: 'device',
      name: ipcp.model,
      subtitle: 'Extron',
      uStart: 4,
      uHeight: 1,
      rackWidth: 'quarter',
      rackHorizontalPosition: 0,
      rackShelfId: rsu.id,
      rackShelfBay: 0,
      rackShelfRow: 'front',
      powerWatts: 15,
      deviceRef: ipcp,
    },
    {
      id: amp.id,
      kind: 'device',
      name: amp.model,
      subtitle: 'Extron',
      uStart: 1,
      uHeight: 2,
      rackWidth: 'full',
      rackHorizontalPosition: 0,
      powerWatts: 200,
      deviceRef: amp,
    },
  ];

  const occ = computeSlotOccupancy(mounted, 24);
  assert.equal(occ.conflictingSlots.size, 0);
  assert.equal(occ.totalUsedRu, 3); // 2U amp + 1U RSU shelf

  const metrics = computeRackMetrics(mounted, 24, occ);
  assert.equal(metrics.hardwareCount, 2); // Both amp & shelf-mounted ipcp counted
  assert.equal(metrics.totalWatts, 215);
  assert.equal(metrics.rsuShelfCount, 1);
  assert.deepEqual(metrics.falseFrontCounts, { half: 1, quarter: 1, eighth: 0 });

  // AVIXA autoArrange moves amp to U1-U2 and keeps RSU shelf + IPCP synchronized on the same U
  const arranged = autoArrangeAvixa([ipcp, amp], [rsu], 24);
  const movedShelf = arranged.accessories.find((a) => a.id === 'rsu-1')!;
  assert.equal(arranged.devicePlacements['amp-1'].uStart, 1);
  assert.equal(arranged.devicePlacements['ipcp-250xi'].uStart, movedShelf.uStart);
  assert.ok(movedShelf.uStart >= 3);

  // Verify standalone 1/8 rack width slot finding works down to 8 slots per U
  const standaloneEighths: MountedRackItem[] = Array.from({ length: 7 }, (_, idx) => ({
    id: `e-${idx}`,
    kind: 'device',
    name: `DA ${idx + 1}`,
    subtitle: 'Extron',
    uStart: 1,
    uHeight: 1,
    rackWidth: 'eighth',
    rackHorizontalPosition: idx,
    powerWatts: 5,
  }));
  assert.deepEqual(findNextFreeSlot(standaloneEighths, 24, 1, 'eighth', 0), {
    uStart: 1,
    horizontalPos: 7,
  });
});

test('#10-32 rack rail screws, rail ear mapping, overrides, and Extron #4-40 shelf fastener totals', () => {
  // EIA-310-E defaults by RU height & rail contact
  assert.equal(getDefaultRackScrewCount({ kind: 'device', uHeight: 1, rackWidth: 'full' }), 4);
  assert.equal(getDefaultRackScrewCount({ kind: 'device', uHeight: 2, rackWidth: 'full' }), 4);
  assert.equal(getDefaultRackScrewCount({ kind: 'device', uHeight: 3, rackWidth: 'full' }), 6);
  assert.equal(getDefaultRackScrewCount({ kind: 'device', uHeight: 4, rackWidth: 'full' }), 8);
  assert.equal(
    getDefaultRackScrewCount({ kind: 'device', uHeight: 1, rackWidth: 'half', horizontalPos: 0 }),
    2
  );
  assert.equal(
    getDefaultRackScrewCount({ kind: 'device', uHeight: 1, rackWidth: 'quarter', horizontalPos: 1 }),
    0
  );
  assert.equal(
    getDefaultRackScrewCount({ kind: 'accessory', uHeight: 1, accessoryType: 'rsu-shelf' }),
    4
  );
  assert.equal(
    getDefaultRackScrewCount({ kind: 'device', uHeight: 1, rackWidth: 'quarter', isShelfMounted: true }),
    0
  );

  // Rail ear visual mapping matches fastener totals
  const full1U: MountedRackItem = {
    id: 'sw-1',
    kind: 'device',
    name: 'Switch',
    subtitle: 'Netgear',
    uStart: 10,
    uHeight: 1,
    rackWidth: 'full',
    rackHorizontalPosition: 0,
    powerWatts: 50,
  };
  assert.deepEqual(getItemRailEars(full1U), {
    left: true,
    right: true,
    leftScrews: 2,
    rightScrews: 2,
    totalScrews: 4,
  });

  // Override full-width item to 2 screws -> 1 screw per rail ear
  assert.deepEqual(getItemRailEars({ ...full1U, rackScrewCountOverride: 2 }), {
    left: true,
    right: true,
    leftScrews: 1,
    rightScrews: 1,
    totalScrews: 2,
  });

  // Override to 0 screws -> no bolted ears
  assert.deepEqual(getItemRailEars({ ...full1U, rackScrewCountOverride: 0 }), {
    left: false,
    right: false,
    leftScrews: 0,
    rightScrews: 0,
    totalScrews: 0,
  });

  // Half-rack unit on left side -> left ear only with 2 screws
  const halfLeft: MountedRackItem = {
    id: 'half-l',
    kind: 'device',
    name: 'ListenWIFI',
    subtitle: 'Listen',
    uStart: 6,
    uHeight: 1,
    rackWidth: 'half',
    rackHorizontalPosition: 0,
    powerWatts: 10,
  };
  assert.deepEqual(getItemRailEars(halfLeft), {
    left: true,
    right: false,
    leftScrews: 2,
    rightScrews: 0,
    totalScrews: 2,
  });

  // Full BOM metrics with RSU shelf + shelf-mounted IPCP 250 xi + 2U amp (override 6) + 1U blank
  const rsu = createRsuShelfAccessory('RSU-129', 4, { id: 'rsu-1', includeFalseFronts: true });
  const ipcp = makeDevice({
    id: 'ipcp-250xi',
    model: 'IPCP Pro 250 xi',
    rackWidth: 'quarter',
    rackDepthInches: 6,
    rackShelfId: 'rsu-1',
    rackShelfBay: 0,
    rackShelfRow: 'front',
    rackScrewCount: 4, // Even if device has a standalone screw spec, RSU shelf mounting forces 0 #10-32
  });
  const layout = computeRsuShelfLayout(rsu, [ipcp]);
  const heavyAmp = makeDevice({
    id: 'amp-heavy',
    model: 'Heavy 2U Amp',
    rackUnits: 2,
    rackWidth: 'full',
    rackScrewCount: 6,
  });
  const blank1U: RackAccessory = {
    id: 'blank-1',
    name: '1U Solid Blank',
    type: 'blank-solid',
    rackUnits: 1,
    uStart: 8,
  };

  const mounted: MountedRackItem[] = [
    {
      id: rsu.id,
      kind: 'accessory',
      name: rsu.name,
      subtitle: '',
      uStart: 4,
      uHeight: 1,
      rackWidth: 'full',
      rackHorizontalPosition: 0,
      accessoryType: 'rsu-shelf',
      powerWatts: 0,
      accessoryRef: rsu,
      rsuLayout: layout,
    },
    {
      id: ipcp.id,
      kind: 'device',
      name: ipcp.model,
      subtitle: 'Extron',
      uStart: 4,
      uHeight: 1,
      rackWidth: 'quarter',
      rackHorizontalPosition: 0,
      rackShelfId: rsu.id,
      rackShelfBay: 0,
      rackShelfRow: 'front',
      powerWatts: 15,
      deviceRef: ipcp,
    },
    {
      id: heavyAmp.id,
      kind: 'device',
      name: heavyAmp.model,
      subtitle: 'Dynavector',
      uStart: 1,
      uHeight: 2,
      rackWidth: 'full',
      rackHorizontalPosition: 0,
      powerWatts: 400,
      deviceRef: heavyAmp,
    },
    halfLeft,
    {
      id: blank1U.id,
      kind: 'accessory',
      name: blank1U.name,
      subtitle: '',
      uStart: 8,
      uHeight: 1,
      rackWidth: 'full',
      rackHorizontalPosition: 0,
      accessoryType: 'blank-solid',
      powerWatts: 0,
      accessoryRef: blank1U,
    },
  ];

  const activeRsuIds = new Set(['rsu-1']);
  assert.equal(getItemRackScrewCount(mounted[1], activeRsuIds), 0); // IPCP on RSU -> 0 #10-32
  assert.equal(getItemRackScrewCount(mounted[2], activeRsuIds), 6); // Heavy amp override -> 6 #10-32

  const occ = computeSlotOccupancy(mounted, 24);
  const metrics = computeRackMetrics(mounted, 24, occ);
  assert.equal(metrics.screw1032Hardware, 8); // 6 (heavy amp) + 2 (halfLeft) + 0 (ipcp on RSU)
  assert.equal(metrics.screw1032Rsu, 4); // 4 (RSU-129)
  assert.equal(metrics.screw1032Accessories, 4); // 4 (1U solid blank)
  assert.equal(metrics.screw1032Count, 16);
  assert.equal(metrics.screw440Devices, 2); // 1 device * 2 screws
  assert.equal(metrics.screw440FalseFronts, 4); // 2 false fronts (1x 1/2 + 1x 1/4) * 2 screws
  assert.equal(metrics.screw440Count, 6);
});
