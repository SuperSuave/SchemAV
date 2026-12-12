import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkPortCompatibility,
  validateCable,
  validateAllCables,
} from './validation';
import { getAmpChannelRatedWatts } from './constantVoltage';
import { PROJECT_TEMPLATES } from '../data/templates';
import { DEFAULT_DEVICE_TEMPLATES } from '../data/defaultComponents';
import { CableConnection, PlacedDevice, PortDefinition } from '../types/cad';

function makeDevice(overrides: Partial<PlacedDevice> & { id: string }): PlacedDevice {
  return {
    templateId: 'test-tpl',
    model: 'Test Device',
    manufacturer: 'TestCo',
    category: 'video-switch',
    x: 100,
    y: 100,
    width: 260,
    height: 180,
    inputs: [],
    outputs: [],
    ...overrides,
  };
}

test('checkPortCompatibility allows valid pro-AV port pairings and rejects hazardous/invalid ones', () => {
  // Same port ID across two different devices MUST be allowed
  const rj45ControlA: PortDefinition = {
    id: 'lan-ctrl',
    name: 'LAN / Control',
    direction: 'bidirectional',
    signalCategory: 'control',
    connectorType: 'RJ45',
  };
  const rj45NetB: PortDefinition = {
    id: 'lan-ctrl',
    name: 'LAN 1',
    direction: 'bidirectional',
    signalCategory: 'network',
    connectorType: 'RJ45',
  };
  assert.equal(checkPortCompatibility(rj45ControlA, rj45NetB), true);

  // HDBaseT <-> RJ45 video
  const hdbasetOut: PortDefinition = {
    id: 'out-hdbt',
    name: 'HDBaseT OUT',
    direction: 'output',
    signalCategory: 'video',
    connectorType: 'HDBaseT',
  };
  const rj45VideoIn: PortDefinition = {
    id: 'in-dtp',
    name: 'DTP IN',
    direction: 'input',
    signalCategory: 'video',
    connectorType: 'RJ45',
  };
  assert.equal(checkPortCompatibility(hdbasetOut, rj45VideoIn), true);

  // Balanced analog audio XLR <-> Euroblock
  const xlrMicOut: PortDefinition = {
    id: 'mic-out',
    name: 'XLR OUT',
    direction: 'output',
    signalCategory: 'audio-mic',
    connectorType: 'XLR',
  };
  const euroblockMicIn: PortDefinition = {
    id: 'in-1',
    name: 'MIC/LINE IN 1',
    direction: 'input',
    signalCategory: 'audio-mic',
    connectorType: 'Euroblock',
  };
  assert.equal(checkPortCompatibility(xlrMicOut, euroblockMicIn), true);

  // USB-C <-> USB-A and USB-B
  const usbC: PortDefinition = {
    id: 'usb-c',
    name: 'USB-C',
    direction: 'bidirectional',
    signalCategory: 'usb',
    connectorType: 'USB-C',
  };
  const usbA: PortDefinition = {
    id: 'usb-a',
    name: 'USB-A',
    direction: 'bidirectional',
    signalCategory: 'usb',
    connectorType: 'USB-A',
  };
  assert.equal(checkPortCompatibility(usbC, usbA), true);

  // AC Mains -> DC Low-Voltage MUST be blocked
  const acOut: PortDefinition = {
    id: 'ac-1',
    name: 'AC OUTLET 1',
    direction: 'output',
    signalCategory: 'power',
    connectorType: 'IEC-AC',
    voltageOrLevel: 'line-ac',
  };
  const dcIn: PortDefinition = {
    id: 'pwr-dc',
    name: '12V DC IN',
    direction: 'input',
    signalCategory: 'power',
    connectorType: 'DC-Barrel',
    voltageOrLevel: 'low-voltage',
  };
  assert.equal(checkPortCompatibility(acOut, dcIn), false);

  // Speaker output -> Line input MUST be blocked
  const spkOut: PortDefinition = {
    id: 'spk-1',
    name: '70V SPK OUT',
    direction: 'output',
    signalCategory: 'audio-speaker',
    connectorType: 'Euroblock',
  };
  const lineIn: PortDefinition = {
    id: 'line-in',
    name: 'LINE IN',
    direction: 'input',
    signalCategory: 'audio-line',
    connectorType: 'Euroblock',
  };
  assert.equal(checkPortCompatibility(spkOut, lineIn), false);
});

test('validateCable catches AC mains wired to DC low-voltage inlet', () => {
  const pdu = makeDevice({
    id: 'pdu-1',
    category: 'power',
    outputs: [
      {
        id: 'out-ac-1',
        name: 'AC Outlet 1',
        direction: 'output',
        signalCategory: 'power',
        connectorType: 'IEC-AC',
        voltageOrLevel: 'line-ac',
      },
    ],
  });
  const cam = makeDevice({
    id: 'cam-1',
    category: 'video-source',
    x: 720,
    inputs: [
      {
        id: 'pwr-dc',
        name: '12V DC IN',
        direction: 'input',
        signalCategory: 'power',
        connectorType: 'DC-Barrel',
        voltageOrLevel: 'low-voltage',
      },
    ],
  });
  const badPowerCable: CableConnection = {
    id: 'c-bad-pwr',
    cableIdTag: 'P9001',
    fromDeviceId: 'pdu-1',
    fromPortId: 'out-ac-1',
    toDeviceId: 'cam-1',
    toPortId: 'pwr-dc',
    signalCategory: 'power',
    cableType: 'IEC Power',
    color: '#94A3B8',
    lineStyle: 'orthogonal',
  };

  const issues = validateCable(badPowerCable, [pdu, cam]);
  assert.ok(
    issues.some((i) => i.severity === 'error' && i.id.startsWith('err-ac-to-dc-')),
    'Expected electrical hazard error when wiring IEC-AC to DC-Barrel'
  );
});

test('validateAllCables skips cross-sheet spacing checks and catches overlapping devices on same sheet', () => {
  const sheet1Dev = makeDevice({ id: 'd1', x: 100, y: 100, height: 200 });
  const sheet2DevSameCoords = makeDevice({ id: 'd2', x: 100, y: 100, height: 200 });

  // Passing sheetDevices=[sheet1Dev] should NOT complain about sheet2DevSameCoords
  const crossSheetIssues = validateAllCables(
    [sheet1Dev, sheet2DevSameCoords],
    [],
    [sheet1Dev]
  );
  assert.equal(crossSheetIssues.length, 0);

  // Two overlapping devices on the SAME sheet MUST trigger Overlapping Device Blocks
  const overlappingDev = makeDevice({ id: 'd3', x: 100, y: 180, height: 200 });
  const overlapIssues = validateAllCables(
    [sheet1Dev, overlappingDev],
    [],
    [sheet1Dev, overlappingDev]
  );
  assert.ok(
    overlapIssues.some((i) => i.title === 'Overlapping Device Blocks'),
    'Expected Overlapping Device Blocks warning for vertically overlapping devices'
  );
});

test('getAmpChannelRatedWatts accurately resolves Extron IN1608 xi MA 70 to 70W', () => {
  const extronTpl = DEFAULT_DEVICE_TEMPLATES.find((t) => t.id === 'extron-in1608-switcher');
  assert.ok(extronTpl, 'Extron IN1608 xi MA 70 template should exist');
  const dev = makeDevice({
    ...extronTpl,
    id: 'dev-extron-test',
    templateId: extronTpl.id,
  });
  const spkPort = dev.outputs.find((p) => p.signalCategory === 'audio-speaker');
  assert.ok(spkPort, 'Extron IN1608 xi MA 70 should have a speaker output port');
  assert.equal(getAmpChannelRatedWatts(dev, spkPort), 70);
});

test('All project templates pass validation cleanly with zero duplicate cable tags and real power specs', () => {
  for (const tpl of PROJECT_TEMPLATES) {
    const allDevices = tpl.sheets.flatMap((s) => s.devices);
    const seenTagsByCableId = new Map<string, string>();
    const usedTags = new Set<string>();

    for (const sheet of tpl.sheets) {
      const issues = validateAllCables(allDevices, sheet.cables, sheet.devices);
      assert.equal(
        issues.length,
        0,
        `Template "${tpl.name}" sheet "${sheet.sheetNumber}" had unexpected validation issues: ${JSON.stringify(
          issues.map((i) => `${i.title}: ${i.message}`)
        )}`
      );

      for (const cable of sheet.cables) {
        if (!seenTagsByCableId.has(cable.id)) {
          assert.ok(
            !usedTags.has(cable.cableIdTag),
            `Template "${tpl.name}" has duplicate cableIdTag "${cable.cableIdTag}"`
          );
          seenTagsByCableId.set(cable.id, cable.cableIdTag);
          usedTags.add(cable.cableIdTag);
        }
      }

      for (const dev of sheet.devices) {
        assert.equal(
          typeof dev.powerConsumptionWatts,
          'number',
          `Device "${dev.model}" in "${tpl.name}" should have numeric powerConsumptionWatts`
        );
      }
    }
  }
});
