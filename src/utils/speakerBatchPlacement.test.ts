import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSpeakerBatchPlacement,
  computeBalancedGrid,
  computeChannelLoadPreview,
  getCompatibleAmplifiers,
  isSpeakerTemplate,
  resolveSpeakerPorts,
  suggestStartingSpeakerNumber,
} from './speakerBatchPlacement';
import { DEFAULT_DEVICE_TEMPLATES, CABLE_COLOR_STANDARDS } from '../data/defaultComponents';
import { CableConnection, DeviceTemplate, PlacedDevice } from '../types/cad';

const speakerTemplate = DEFAULT_DEVICE_TEMPLATES.find((t) => t.id === 'ceiling-speakers-70v')!;
const ampTemplate = DEFAULT_DEVICE_TEMPLATES.find((t) => t.id === 'power-amp-4ch-70v')!;
const avixaColors = CABLE_COLOR_STANDARDS[0].mapping;

function makePlacedAmp(overrides: Partial<PlacedDevice> = {}): PlacedDevice {
  return {
    id: 'amp-1',
    templateId: ampTemplate.id,
    deviceTag: 'AMP-01',
    customName: 'Main Lobby Amp',
    model: ampTemplate.model,
    productName: ampTemplate.productName,
    modelNumber: ampTemplate.modelNumber,
    manufacturer: ampTemplate.manufacturer,
    category: 'amplifier',
    x: 100,
    y: 120,
    width: 260,
    height: 160,
    inputs: ampTemplate.inputs.map((p) => ({ ...p })),
    outputs: ampTemplate.outputs.map((p) => ({ ...p })),
    ...overrides,
  };
}

test('computeBalancedGrid expands vertically and splits evenly into equal columns', () => {
  const g4 = computeBalancedGrid(4, 'balanced-columns', 4);
  assert.equal(g4.columns, 1);
  assert.deepEqual(g4.columnSizes, [4]);

  const g6 = computeBalancedGrid(6, 'balanced-columns', 4);
  assert.equal(g6.columns, 2);
  assert.deepEqual(g6.columnSizes, [3, 3]);

  const g8 = computeBalancedGrid(8, 'balanced-columns', 4);
  assert.equal(g8.columns, 2);
  assert.deepEqual(g8.columnSizes, [4, 4]);

  const g9 = computeBalancedGrid(9, 'balanced-columns', 4);
  assert.equal(g9.columns, 3);
  assert.deepEqual(g9.columnSizes, [3, 3, 3]);

  const g12 = computeBalancedGrid(12, 'balanced-columns', 4);
  assert.equal(g12.columns, 3);
  assert.deepEqual(g12.columnSizes, [4, 4, 4]);

  const row = computeBalancedGrid(5, 'single-row', 4);
  assert.equal(row.columns, 5);
  assert.deepEqual(row.columnSizes, [1, 1, 1, 1, 1]);

  const col = computeBalancedGrid(6, 'single-column', 4);
  assert.equal(col.columns, 1);
  assert.deepEqual(col.columnSizes, [6]);
});

test('isSpeakerTemplate and resolveSpeakerPorts identify speaker input and loop-thru ports', () => {
  assert.equal(isSpeakerTemplate(speakerTemplate), true);
  assert.equal(isSpeakerTemplate(ampTemplate), false);

  const ports = resolveSpeakerPorts(speakerTemplate);
  assert.equal(ports.supportsDaisyChain, true);
  assert.equal(ports.inputPort?.id, 'in-spk-70v');
  assert.equal(ports.loopOutPort?.id, 'out-spk-loop');

  const noLoopTemplate: DeviceTemplate = {
    ...speakerTemplate,
    id: 'single-in-speaker',
    outputs: [],
  };
  const noLoopPorts = resolveSpeakerPorts(noLoopTemplate);
  assert.equal(noLoopPorts.supportsDaisyChain, false);
  assert.equal(noLoopPorts.inputPort?.id, 'in-spk-70v');
  assert.equal(noLoopPorts.loopOutPort, null);
});

test('buildSpeakerBatchPlacement wires amp + daisy-chain with hop-incremented cable tags and balanced columns', () => {
  const amp = makePlacedAmp();
  const result = buildSpeakerBatchPlacement({
    template: speakerTemplate,
    config: {
      count: 6,
      layoutMode: 'balanced-columns',
      maxPerColumn: 4,
      labelPrefix: 'SPK',
      startNumber: 1,
      locationOverride: 'Lobby Ceiling',
      daisyChain: true,
      wireToAmp: true,
      ampDeviceId: amp.id,
      ampPortId: 'out-spk-12',
      ampFeedMode: 'amp-direct',
      speakerTapWatts: 7.5,
    },
    existingDevices: [amp],
    existingCables: [],
    viewportAnchor: { x: 200, y: 200 },
    activeColorStandard: avixaColors,
    routingStyle: 'orthogonal',
    idSeed: 12345,
  });

  assert.equal(result.devices.length, 6);
  // 1 amp feed + 5 daisy-chain jumpers = 6 cables
  assert.equal(result.cables.length, 6);
  assert.deepEqual(result.grid.columnSizes, [3, 3]);

  // Sequential device tags and uniform location + tap
  assert.deepEqual(
    result.devices.map((d) => d.deviceTag),
    ['SPK-01', 'SPK-02', 'SPK-03', 'SPK-04', 'SPK-05', 'SPK-06']
  );
  assert.ok(result.devices.every((d) => d.location === 'Lobby Ceiling'));
  assert.ok(result.devices.every((d) => d.speakerTapWatts === 7.5));

  // Placed to the right of the amp on 20px grid in 2 equal columns
  assert.ok(result.devices[0].x > amp.x + amp.width);
  assert.equal(result.devices[0].x, result.devices[1].x);
  assert.equal(result.devices[1].x, result.devices[2].x);
  assert.ok(result.devices[3].x > result.devices[0].x);
  assert.equal(result.devices[3].y, result.devices[0].y);

  // Verify amp feed and daisy chain continuity + hop-incremented cable tags
  assert.equal(result.cables[0].fromDeviceId, amp.id);
  assert.equal(result.cables[0].toDeviceId, result.devices[0].id);
  assert.equal(result.cables[1].fromDeviceId, result.devices[0].id);
  assert.equal(result.cables[1].toDeviceId, result.devices[1].id);
  assert.deepEqual(result.cableTags, ['A2001', 'A2101', 'A2201', 'A2301', 'A2401', 'A2501']);
});

test('computeChannelLoadPreview combines existing channel load and recommends safe tap under 80%', () => {
  const amp = makePlacedAmp({ amplifierChannelWatts: 100 });
  const existingSpk: PlacedDevice = {
    id: 'spk-existing-1',
    templateId: speakerTemplate.id,
    deviceTag: 'SPK-01',
    model: speakerTemplate.model,
    manufacturer: speakerTemplate.manufacturer,
    category: 'speaker',
    x: 640,
    y: 120,
    width: 260,
    height: 120,
    inputs: speakerTemplate.inputs.map((p) => ({ ...p })),
    outputs: speakerTemplate.outputs.map((p) => ({ ...p })),
    speakerTapWatts: 7.5,
    speakerVoltageMode: '70v',
    availableTaps: [0.5, 1.0, 1.87, 3.75, 7.5],
  };
  const existingCable: CableConnection = {
    id: 'c-1',
    cableIdTag: 'A2001',
    fromDeviceId: amp.id,
    fromPortId: 'out-spk-12',
    toDeviceId: existingSpk.id,
    toPortId: 'in-spk-70v',
    color: '#F97316',
    signalCategory: 'audio-speaker',
    cableType: 'Euroblock Speaker Cable',
    lineStyle: 'orthogonal',
  };

  const amps = getCompatibleAmplifiers([amp, existingSpk], [existingCable]);
  assert.equal(amps.length, 1);
  const ch12 = amps[0].channels.find((c) => c.port.id === 'out-spk-12')!;
  assert.equal(ch12.existingSpeakerCount, 1);
  assert.equal(ch12.existingLoadWatts, 7.5);
  assert.equal(ch12.tailSpeaker?.device.id, existingSpk.id);

  // Suggest next speaker tag number continues at 2
  assert.equal(suggestStartingSpeakerNumber([amp, existingSpk], 'SPK'), 2);

  // Adding 12 speakers at 7.5W = 90W + 7.5W = 97.5W > 80W safe cap (100W channel)
  const preview = computeChannelLoadPreview(ch12, 12, 7.5, [0.5, 1.0, 1.87, 3.75, 7.5]);
  assert.equal(preview.status, 'overload');
  assert.equal(preview.combinedLoadWatts, 97.5);
  // 7.5 + 12 * 3.75 = 52.5W <= 80W -> recommended safe tap is 3.75W
  assert.equal(preview.recommendedSafeTap, 3.75);
});
