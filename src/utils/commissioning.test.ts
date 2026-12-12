import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeCommissioningStats,
  computeLengthVariance,
  formatMacAddress,
  getAdjacentQueueTarget,
  getUniqueProjectCables,
  getUnverifiedQueue,
  isValidMacAddress,
} from './commissioning';
import { CanvasSheet, CableConnection, PlacedDevice } from '../types/cad';

function makeDevice(id: string, tag: string, status?: PlacedDevice['commissioning']): PlacedDevice {
  return {
    id,
    templateId: 'tpl',
    deviceTag: tag,
    model: 'Model X',
    manufacturer: 'Extron',
    category: 'dsp',
    x: 100,
    y: 100,
    width: 240,
    height: 160,
    inputs: [{ id: 'in-1', name: 'IN 1', direction: 'input', signalCategory: 'video', connectorType: 'HDMI' }],
    outputs: [{ id: 'out-1', name: 'OUT 1', direction: 'output', signalCategory: 'video', connectorType: 'HDMI' }],
    commissioning: status,
  };
}

function makeCable(
  id: string,
  tag: string,
  fromDeviceId: string,
  toDeviceId: string,
  opts: Partial<CableConnection> = {}
): CableConnection {
  return {
    id,
    cableIdTag: tag,
    fromDeviceId,
    fromPortId: 'out-1',
    toDeviceId,
    toPortId: 'in-1',
    color: '#EAB308',
    signalCategory: 'video',
    cableType: 'Cat6A',
    lineStyle: 'orthogonal',
    lengthMeters: 10,
    ...opts,
  };
}

test('deduplicates cross-sheet cables and aggregates commissioning stats accurately', () => {
  const dev1 = makeDevice('d1', 'SW-01', { status: 'verified', serialNumber: 'SN1001' });
  const dev2 = makeDevice('d2', 'DSP-01', { status: 'fault', notes: 'No PoE' });
  const dev3 = makeDevice('d3', 'DISP-01');

  const crossCable = makeCable('c-cross', 'V1001', 'd1', 'd3', {
    isCrossSheet: true,
    fromSheetId: 's1',
    toSheetId: 's2',
    commissioning: { status: 'verified', measuredLengthMeters: 12.5 },
  });
  const localCable = makeCable('c-local', 'A1001', 'd1', 'd2', {
    commissioning: { status: 'fault', faultNote: 'Open shield' },
  });

  const sheets: CanvasSheet[] = [
    {
      id: 's1',
      name: 'Rack Sheet',
      sheetNumber: 'AV-101',
      description: '',
      devices: [dev1, dev2],
      cables: [crossCable, localCable],
      annotations: [],
    },
    {
      id: 's2',
      name: 'Display Sheet',
      sheetNumber: 'AV-102',
      description: '',
      devices: [dev3],
      cables: [crossCable], // cross-sheet duplicate instance
      annotations: [],
    },
  ];

  const unique = getUniqueProjectCables(sheets);
  assert.equal(unique.length, 2);
  assert.deepEqual(unique[0].sheetNumbers, ['AV-101', 'AV-102']);

  const stats = computeCommissioningStats(sheets);
  assert.equal(stats.totalCables, 2);
  assert.equal(stats.verifiedCables, 1);
  assert.equal(stats.faultCables, 1);
  assert.equal(stats.remainingCables, 1);

  assert.equal(stats.totalDevices, 3);
  assert.equal(stats.verifiedDevices, 1);
  assert.equal(stats.faultDevices, 1);
  assert.equal(stats.remainingDevices, 2);

  assert.equal(stats.totalItems, 5);
  assert.equal(stats.verifiedItems, 2);
  assert.equal(stats.completionPercent, 40);
});

test('computes planned vs actual length variance in metric and imperial', () => {
  const overrun = computeLengthVariance(10.0, 12.5);
  assert.ok(overrun);
  assert.equal(overrun.deltaMeters, 2.5);
  assert.equal(overrun.deltaPercent, 25);
  assert.equal(overrun.isOverrun, true);
  assert.equal(overrun.formattedMeters, '+2.5 m (+25%)');

  const underrun = computeLengthVariance(20.0, 18.0);
  assert.ok(underrun);
  assert.equal(underrun.deltaMeters, -2.0);
  assert.equal(underrun.deltaPercent, -10);
  assert.equal(underrun.isUnderrun, true);
  assert.equal(underrun.formattedMeters, '-2.0 m (-10%)');

  assert.equal(computeLengthVariance(10, undefined), null);
});

test('formats and validates MAC addresses cleanly', () => {
  assert.equal(formatMacAddress('aabbccddeeff'), 'AA:BB:CC:DD:EE:FF');
  assert.equal(formatMacAddress('00-1a-2b-3c-4d-5e'), '00:1A:2B:3C:4D:5E');
  assert.equal(formatMacAddress('001a.2b3c.4d5e'), '00:1A:2B:3C:4D:5E');
  assert.equal(formatMacAddress('001a2b'), '00:1A:2B');
  assert.equal(isValidMacAddress('AA:BB:CC:DD:EE:FF'), true);
  assert.equal(isValidMacAddress('AA:BB:CC'), false);
});

test('navigates Prev/Next unverified queue cleanly with wrap-around', () => {
  const sheets: CanvasSheet[] = [
    {
      id: 's1',
      name: 'S1',
      sheetNumber: 'AV-101',
      description: '',
      devices: [makeDevice('d1', 'SW-01'), makeDevice('d2', 'DSP-01')],
      cables: [
        makeCable('c1', 'V1001', 'd1', 'd2', { commissioning: { status: 'unpulled' } }),
        makeCable('c2', 'V1002', 'd1', 'd2', { commissioning: { status: 'verified' } }),
        makeCable('c3', 'V1003', 'd1', 'd2', { commissioning: { status: 'pulled' } }),
      ],
      annotations: [],
    },
  ];

  const queue = getUnverifiedQueue(sheets, 'cable');
  assert.equal(queue.length, 2);
  assert.deepEqual(
    queue.map((q) => q.id),
    ['c1', 'c3']
  );

  assert.equal(getAdjacentQueueTarget(queue, 'c1', 'next')?.id, 'c3');
  assert.equal(getAdjacentQueueTarget(queue, 'c3', 'next')?.id, 'c1');
  assert.equal(getAdjacentQueueTarget(queue, 'c1', 'prev')?.id, 'c3');
  assert.equal(getAdjacentQueueTarget(queue, 'c2', 'next')?.id, 'c1');
});
