import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AutoWireChainPlan,
  buildLayoutFixPlan,
  buildValidationFixPlan,
  CableFixUpdate,
  DeviceFixUpdate,
  planAutoWireChain,
  ValidationFixContext,
} from './validationFixes';
import { runPreflightChecks } from './preflight';
import { validateAllCables, validateCable } from './validation';
import { calculateRequiredHorizontalGap, getDeviceLayout } from './cadLayout';
import { CableConnection, PlacedDevice, PortDefinition, SignalCategory } from '../types/cad';

function makeDevice(overrides: Partial<PlacedDevice> & { id: string }): PlacedDevice {
  return {
    templateId: 'test-tpl',
    model: 'Test Device',
    manufacturer: 'TestCo',
    category: 'video-switch',
    x: 100,
    y: 100,
    width: 240,
    height: 100,
    inputs: [],
    outputs: [],
    ...overrides,
  };
}

type PortSeed = Pick<PortDefinition, 'id' | 'name' | 'direction' | 'signalCategory' | 'connectorType'> &
  Partial<PortDefinition>;

function port(seed: PortSeed): PortDefinition {
  return { ...seed };
}

function hdmi(
  id: string,
  name: string,
  direction: 'input' | 'output'
): PortDefinition {
  return port({
    id,
    name,
    direction,
    signalCategory: 'video',
    connectorType: 'HDMI',
  });
}

function sdi(
  id: string,
  name: string,
  direction: 'input' | 'output'
): PortDefinition {
  return port({
    id,
    name,
    direction,
    signalCategory: 'video',
    connectorType: 'SDI',
  });
}

function rj45(
  id: string,
  name: string,
  direction: 'input' | 'output' | 'bidirectional' = 'bidirectional',
  signalCategory: SignalCategory = 'network'
): PortDefinition {
  return port({
    id,
    name,
    direction,
    signalCategory,
    connectorType: 'RJ45',
  });
}

function makeCable(
  overrides: Partial<CableConnection> & {
    id: string;
    fromDeviceId: string;
    fromPortId: string;
    toDeviceId: string;
    toPortId: string;
  }
): CableConnection {
  return {
    cableIdTag: overrides.id.toUpperCase(),
    color: '#38bdf8',
    signalCategory: 'video',
    cableType: 'Test Cable',
    lineStyle: 'orthogonal',
    ...overrides,
  };
}

const BOUNDS = { minX: 30, maxX: 4000, minY: 30, maxY: 3000 };

function makeCtx(
  devices: PlacedDevice[],
  cables: CableConnection[],
  extra: Partial<ValidationFixContext> = {}
): ValidationFixContext {
  return {
    devices,
    cables,
    sheetDevices: devices,
    sheetCables: cables,
    euroblockMode: 'wired',
    bounds: BOUNDS,
    ...extra,
  };
}

function applyCableUpdates(
  cables: CableConnection[],
  updates: CableFixUpdate[]
): CableConnection[] {
  const byId = new Map(updates.map((update) => [update.cableId, update.updates]));
  return cables.map((cable) => {
    const patch = byId.get(cable.id);
    return patch ? { ...cable, ...patch } : cable;
  });
}

function applyDeviceUpdates(
  devices: PlacedDevice[],
  updates: DeviceFixUpdate[]
): PlacedDevice[] {
  const byId = new Map(updates.map((update) => [update.deviceId, update.updates]));
  return devices.map((device) => {
    const patch = byId.get(device.id);
    return patch ? { ...device, ...patch } : device;
  });
}

test('Match Ports fixes an output-to-output cable and validates cleanly', () => {
  const camera = makeDevice({
    id: 'cam',
    deviceTag: 'CAM-01',
    model: 'Camera One',
    category: 'video-source',
    outputs: [hdmi('cam-out', 'HDMI OUT', 'output')],
  });
  const switcher = makeDevice({
    id: 'sw',
    deviceTag: 'SW-01',
    model: 'Switcher One',
    category: 'video-switch',
    inputs: [hdmi('sw-in', 'HDMI IN 1', 'input')],
    outputs: [hdmi('sw-out', 'HDMI OUT 1', 'output')],
  });
  const devices = [camera, switcher];
  const badCable = makeCable({
    id: 'c-bad',
    cableIdTag: 'V1001',
    fromDeviceId: 'cam',
    fromPortId: 'cam-out',
    toDeviceId: 'sw',
    toPortId: 'sw-out',
  });
  const cables = [badCable];
  const [issue] = validateCable(badCable, devices);
  assert.ok(issue);
  assert.match(issue.id, /^err-dir-out-out-/);

  const plan = buildValidationFixPlan(issue, makeCtx(devices, cables));
  assert.ok(plan, 'expected a port match plan');
  assert.equal(plan.primary.label, 'Match Ports');
  assert.equal(plan.primary.cableUpdates.length, 1);
  assert.equal(plan.primary.cableUpdates[0].cableId, 'c-bad');
  assert.equal(plan.primary.cableUpdates[0].updates.fromPortId, 'cam-out');
  assert.equal(plan.primary.cableUpdates[0].updates.toPortId, 'sw-in');
  assert.match(plan.primary.summary, /V1001/);
  assert.match(plan.primary.summary, /HDMI IN 1/);

  const fixed = applyCableUpdates(cables, plan.primary.cableUpdates);
  assert.equal(validateCable(fixed[0], devices).length, 0);
});

test('Match Ports fixes an input-to-input cable by swapping endpoints', () => {
  const display = makeDevice({
    id: 'disp',
    deviceTag: 'DISP-01',
    model: 'Display One',
    category: 'display',
    inputs: [hdmi('disp-in', 'HDMI IN', 'input')],
  });
  const switcher = makeDevice({
    id: 'sw',
    deviceTag: 'SW-01',
    model: 'Switcher One',
    category: 'video-switch',
    inputs: [hdmi('sw-in', 'HDMI IN', 'input')],
    outputs: [hdmi('sw-out', 'HDMI OUT', 'output')],
  });
  const devices = [display, switcher];
  const badCable = makeCable({
    id: 'c-in-in',
    cableIdTag: 'V1002',
    fromDeviceId: 'disp',
    fromPortId: 'disp-in',
    toDeviceId: 'sw',
    toPortId: 'sw-in',
  });
  const [issue] = validateCable(badCable, devices);
  assert.ok(issue);
  assert.match(issue.id, /^err-dir-in-in-/);

  const plan = buildValidationFixPlan(issue, makeCtx(devices, [badCable]));
  assert.ok(plan);
  const updates = plan.primary.cableUpdates[0].updates;
  assert.equal(updates.fromDeviceId, 'sw');
  assert.equal(updates.fromPortId, 'sw-out');
  assert.equal(updates.toDeviceId, 'disp');
  assert.equal(updates.toPortId, 'disp-in');

  const fixed = applyCableUpdates([badCable], plan.primary.cableUpdates);
  assert.equal(validateCable(fixed[0], devices).length, 0);
});

test('Match Ports keeps the current source connector when an HDMI/SDI alternative exists', () => {
  const source = makeDevice({
    id: 'src',
    deviceTag: 'SRC-01',
    model: 'Source One',
    category: 'video-source',
    outputs: [hdmi('src-hdmi', 'HDMI OUT', 'output'), sdi('src-sdi', 'SDI OUT', 'output')],
  });
  const display = makeDevice({
    id: 'disp',
    deviceTag: 'DISP-01',
    model: 'Display One',
    category: 'display',
    inputs: [hdmi('disp-hdmi', 'HDMI IN', 'input'), sdi('disp-sdi', 'SDI IN', 'input')],
  });
  const badCable = makeCable({
    id: 'c-hdmi-sdi',
    cableIdTag: 'V1003',
    fromDeviceId: 'src',
    fromPortId: 'src-hdmi',
    toDeviceId: 'disp',
    toPortId: 'disp-sdi',
  });
  const [issue] = validateCable(badCable, [source, display]);
  assert.ok(issue);
  assert.match(issue.id, /^warn-hdmi-sdi-/);

  const plan = buildValidationFixPlan(issue, makeCtx([source, display], [badCable]));
  assert.ok(plan);
  const updates = plan.primary.cableUpdates[0].updates;
  assert.equal(updates.fromPortId, 'src-hdmi');
  assert.equal(updates.toPortId, 'disp-hdmi');
  assert.equal(validateCable({ ...badCable, ...updates }, [source, display]).length, 0);
});

test('Match Ports changes cable signal category when the compatible port family differs', () => {
  const source = makeDevice({
    id: 'src',
    deviceTag: 'SRC-02',
    model: 'Source Two',
    category: 'video-source',
    outputs: [
      hdmi('src-hdmi', 'HDMI OUT', 'output'),
      port({
        id: 'src-line',
        name: 'LINE OUT',
        direction: 'output',
        signalCategory: 'audio-line',
        connectorType: 'XLR',
      }),
    ],
  });
  const dsp = makeDevice({
    id: 'dsp',
    deviceTag: 'DSP-01',
    model: 'DSP One',
    category: 'dsp',
    inputs: [
      port({
        id: 'dsp-line',
        name: 'LINE IN',
        direction: 'input',
        signalCategory: 'audio-line',
        connectorType: 'Euroblock',
        voltageOrLevel: 'line',
      }),
    ],
  });
  const badCable = makeCable({
    id: 'c-cat',
    cableIdTag: 'V1004',
    fromDeviceId: 'src',
    fromPortId: 'src-hdmi',
    toDeviceId: 'dsp',
    toPortId: 'dsp-line',
    cableType: 'HDMI Cable',
    cableModelId: 'belden-hdmi',
    cableModelName: 'Belden HDMI',
    cableManufacturer: 'Belden',
    cablePartNumber: 'HDMI-1',
  });
  const [issue] = validateCable(badCable, [source, dsp]);
  assert.ok(issue);
  assert.match(issue.id, /^warn-category-mismatch-/);

  const plan = buildValidationFixPlan(issue, makeCtx([source, dsp], [badCable]));
  assert.ok(plan);
  const updates = plan.primary.cableUpdates[0].updates;
  assert.equal(updates.fromPortId, 'src-line');
  assert.equal(updates.toPortId, 'dsp-line');
  assert.equal(updates.signalCategory, 'audio-line');
  assert.equal(updates.cableType, 'XLR Cable');
  const fixed: CableConnection = { ...badCable, ...updates };
  assert.equal(fixed.signalCategory, 'audio-line');
  assert.equal(fixed.cableType, 'XLR Cable');
  assert.equal(fixed.cableModelId, undefined);
  assert.equal(fixed.cableModelName, undefined);
  assert.equal(fixed.cableManufacturer, undefined);
  assert.equal(fixed.cablePartNumber, undefined);
  assert.equal(validateCable(fixed, [source, dsp]).length, 0);
});

test('Match Ports avoids swapping endpoints on cross-sheet cables', () => {
  const makeCrossSheetPair = (crossSheet: boolean) => {
    const display = makeDevice({
      id: 'disp',
      deviceTag: 'DISP-01',
      model: 'Display One',
      category: 'display',
      inputs: [hdmi('disp-in', 'HDMI IN', 'input')],
    });
    const switcher = makeDevice({
      id: 'sw',
      deviceTag: 'SW-01',
      model: 'Switcher One',
      category: 'video-switch',
      inputs: [hdmi('sw-in', 'HDMI IN', 'input')],
      outputs: [hdmi('sw-out', 'HDMI OUT', 'output')],
    });
    const badCable = makeCable({
      id: 'c-in-in',
      cableIdTag: 'V1005',
      fromDeviceId: 'disp',
      fromPortId: 'disp-in',
      toDeviceId: 'sw',
      toPortId: 'sw-in',
      isCrossSheet: crossSheet,
      fromSheetId: crossSheet ? 'sheet-a' : undefined,
      toSheetId: crossSheet ? 'sheet-b' : undefined,
    });
    return { devices: [display, switcher], badCable };
  };

  const sameSheet = makeCrossSheetPair(false);
  const [sameSheetIssue] = validateCable(sameSheet.badCable, sameSheet.devices);
  assert.ok(sameSheetIssue);
  assert.ok(buildValidationFixPlan(sameSheetIssue, makeCtx(sameSheet.devices, [sameSheet.badCable])));

  const crossSheet = makeCrossSheetPair(true);
  const [crossSheetIssue] = validateCable(crossSheet.badCable, crossSheet.devices);
  assert.ok(crossSheetIssue);
  assert.equal(
    buildValidationFixPlan(crossSheetIssue, makeCtx(crossSheet.devices, [crossSheet.badCable])),
    null
  );
});

test('Match Ports returns null when all compatible ports are occupied', () => {
  const camera = makeDevice({
    id: 'cam',
    deviceTag: 'CAM-01',
    model: 'Camera One',
    category: 'video-source',
    outputs: [hdmi('cam-out', 'HDMI OUT', 'output')],
  });
  const otherCamera = makeDevice({
    id: 'cam-2',
    deviceTag: 'CAM-02',
    model: 'Camera One',
    category: 'video-source',
    outputs: [hdmi('cam2-out', 'HDMI OUT', 'output')],
  });
  const switcher = makeDevice({
    id: 'sw',
    deviceTag: 'SW-01',
    model: 'Switcher One',
    category: 'video-switch',
    inputs: [hdmi('sw-in', 'HDMI IN 1', 'input')],
    outputs: [hdmi('sw-out', 'HDMI OUT 1', 'output')],
  });
  const occupiedCable = makeCable({
    id: 'c-existing',
    cableIdTag: 'V1000',
    fromDeviceId: 'cam-2',
    fromPortId: 'cam2-out',
    toDeviceId: 'sw',
    toPortId: 'sw-in',
  });
  const badCable = makeCable({
    id: 'c-bad',
    cableIdTag: 'V1001',
    fromDeviceId: 'cam',
    fromPortId: 'cam-out',
    toDeviceId: 'sw',
    toPortId: 'sw-out',
  });
  const devices = [camera, otherCamera, switcher];
  const cables = [occupiedCable, badCable];
  const [issue] = validateCable(badCable, devices);
  assert.ok(issue);
  const plan = buildValidationFixPlan(issue, makeCtx(devices, cables));
  assert.equal(plan, null);
});

test('Fix All applies the port match to similar device models only', () => {
  const makePair = (prefix: string, templateId: string, model: string) => {
    const camera = makeDevice({
      id: `${prefix}-cam`,
      templateId,
      deviceTag: `${prefix.toUpperCase()}-CAM`,
      model,
      manufacturer: 'CamCo',
      category: 'video-source',
      outputs: [hdmi(`${prefix}-cam-out`, 'HDMI OUT', 'output')],
    });
    const display = makeDevice({
      id: `${prefix}-disp`,
      templateId,
      deviceTag: `${prefix.toUpperCase()}-DISP`,
      model: `${model} Display`,
      manufacturer: 'CamCo',
      category: 'display',
      inputs: [
        sdi(`${prefix}-disp-sdi`, 'SDI IN', 'input'),
        hdmi(`${prefix}-disp-hdmi`, 'HDMI IN', 'input'),
      ],
    });
    const cable = makeCable({
      id: `${prefix}-cable`,
      cableIdTag: `${prefix.toUpperCase()}-V1`,
      fromDeviceId: `${prefix}-cam`,
      fromPortId: `${prefix}-cam-out`,
      toDeviceId: `${prefix}-disp`,
      toPortId: `${prefix}-disp-sdi`,
    });
    return { camera, display, cable };
  };

  const a = makePair('a', 'cam-tpl-a', 'Cam Model A');
  const b = makePair('b', 'cam-tpl-a', 'Cam Model A');
  const c = makePair('c', 'cam-tpl-c', 'Cam Model C');
  const devices = [a.camera, a.display, b.camera, b.display, c.camera, c.display];
  const cables = [a.cable, b.cable, c.cable];
  const [issue] = validateCable(a.cable, devices);
  assert.ok(issue);
  assert.match(issue.id, /^warn-hdmi-sdi-/);

  const plan = buildValidationFixPlan(issue, makeCtx(devices, cables));
  assert.ok(plan);
  assert.ok(plan.similar, 'expected similar fixes');
  assert.equal(plan.similar.label, 'Fix All (2)');
  assert.deepEqual(
    plan.similar.cableUpdates.map((update) => update.cableId).sort(),
    ['a-cable', 'b-cable']
  );
  assert.equal(plan.primary.cableUpdates.length, 1);
  assert.equal(plan.primary.cableUpdates[0].cableId, 'a-cable');

  const fixedAll = applyCableUpdates(cables, plan.similar.cableUpdates);
  assert.equal(validateCable(fixedAll.find((cable) => cable.id === 'a-cable')!, devices).length, 0);
  assert.equal(validateCable(fixedAll.find((cable) => cable.id === 'b-cable')!, devices).length, 0);
  assert.equal(validateCable(fixedAll.find((cable) => cable.id === 'c-cable')!, devices).length, 1);
});

test('Move to Free Port fixes duplicate switch port use and offers Fix All for similar switches', () => {
  const makeSwitch = (id: string, deviceTag: string) =>
    makeDevice({
      id,
      templateId: 'sw-8port-tpl',
      deviceTag,
      model: 'NetSwitch 8',
      manufacturer: 'NetCo',
      category: 'network',
      inputs: [],
      outputs: [
        rj45(`${id}-p1`, 'Port 1'),
        rj45(`${id}-p2`, 'Port 2'),
        rj45(`${id}-p3`, 'Port 3'),
        rj45(`${id}-p4`, 'Port 4'),
      ],
    });
  const makeEndpoint = (id: string) =>
    makeDevice({
      id,
      templateId: 'endpoint-tpl',
      deviceTag: id.toUpperCase(),
      model: 'Crestron TX',
      manufacturer: 'Crestron',
      category: 'video-source',
      inputs: [],
      outputs: [rj45(`${id}-lan`, 'LAN')],
    });

  const sw1 = makeSwitch('sw1', 'SW-01');
  const sw2 = makeSwitch('sw2', 'SW-02');
  const a = makeEndpoint('a');
  const b = makeEndpoint('b');
  const c = makeEndpoint('c');
  const d = makeEndpoint('d');
  const e = makeEndpoint('e');
  const f = makeEndpoint('f');

  const sw1a = makeCable({ id: 'sw1-a', cableIdTag: 'C1001', fromDeviceId: 'a', fromPortId: 'a-lan', toDeviceId: 'sw1', toPortId: 'sw1-p1' });
  const sw1b = makeCable({ id: 'sw1-b', cableIdTag: 'C1002', fromDeviceId: 'b', fromPortId: 'b-lan', toDeviceId: 'sw1', toPortId: 'sw1-p1' });
  const sw1c = makeCable({ id: 'sw1-c', cableIdTag: 'C1003', fromDeviceId: 'c', fromPortId: 'c-lan', toDeviceId: 'sw1', toPortId: 'sw1-p2' });
  const sw2a = makeCable({ id: 'sw2-a', cableIdTag: 'C1004', fromDeviceId: 'd', fromPortId: 'd-lan', toDeviceId: 'sw2', toPortId: 'sw2-p1' });
  const sw2b = makeCable({ id: 'sw2-b', cableIdTag: 'C1005', fromDeviceId: 'e', fromPortId: 'e-lan', toDeviceId: 'sw2', toPortId: 'sw2-p1' });
  const sw2c = makeCable({ id: 'sw2-c', cableIdTag: 'C1006', fromDeviceId: 'f', fromPortId: 'f-lan', toDeviceId: 'sw2', toPortId: 'sw2-p2' });

  const devices = [sw1, sw2, a, b, c, d, e, f];
  const cables = [sw1a, sw1b, sw1c, sw2a, sw2b, sw2c];
  const preflight = runPreflightChecks({ devices, cables }).issues;
  const issue = preflight.find(
    (item) => item.ruleId === 'switch-ports' && item.fromDeviceId === 'sw1' && item.title === 'Switch Port Used by Multiple Cables'
  );
  assert.ok(issue, 'expected duplicate switch port issue');

  const plan = buildValidationFixPlan(issue, makeCtx(devices, cables));
  assert.ok(plan);
  assert.equal(plan.primary.label, 'Move to Free Port');
  assert.equal(plan.primary.cableUpdates.length, 1);
  assert.equal(plan.primary.cableUpdates[0].cableId, 'sw1-b');
  assert.equal(plan.primary.cableUpdates[0].updates.toPortId, 'sw1-p3');

  const fixedPrimaryCables = applyCableUpdates(cables, plan.primary.cableUpdates);
  const remainingPreflight = runPreflightChecks({ devices, cables: fixedPrimaryCables }).issues;
  assert.equal(
    remainingPreflight.some(
      (item) => item.ruleId === 'switch-ports' && item.fromDeviceId === 'sw1' && item.title === 'Switch Port Used by Multiple Cables'
    ),
    false
  );
  assert.ok(
    remainingPreflight.some(
      (item) => item.ruleId === 'switch-ports' && item.fromDeviceId === 'sw2' && item.title === 'Switch Port Used by Multiple Cables'
    )
  );

  assert.ok(plan.similar, 'expected similar switch fixes');
  assert.equal(plan.similar.label, 'Fix All (2)');
  assert.deepEqual(
    plan.similar.cableUpdates.map((update) => update.cableId).sort(),
    ['sw1-b', 'sw2-b']
  );
  const fixedAll = applyCableUpdates(cables, plan.similar.cableUpdates);
  const cleanPreflight = runPreflightChecks({ devices, cables: fixedAll }).issues;
  assert.equal(
    cleanPreflight.some((item) => item.title === 'Switch Port Used by Multiple Cables'),
    false
  );
});

test('Assign Free IP updates duplicate IP devices and commissioning verifiedIp', () => {
  const base = {
    templateId: 'dsp-tpl',
    model: 'DSP One',
    manufacturer: 'DSPCo',
    category: 'dsp' as const,
  };
  const d1 = makeDevice({ ...base, id: 'd1', deviceTag: 'DSP-01', ipAddress: '192.168.10.50' });
  const d2 = makeDevice({
    ...base,
    id: 'd2',
    deviceTag: 'DSP-02',
    ipAddress: '192.168.10.50',
    commissioning: {
      status: 'verified',
      verifiedIp: '192.168.10.50',
      macAddress: 'AA:BB:CC:DD:EE:01',
    },
  });
  const d3 = makeDevice({ ...base, id: 'd3', deviceTag: 'DSP-03', ipAddress: '192.168.10.51' });
  const devices = [d1, d2, d3];
  const issue = runPreflightChecks({ devices, cables: [] }).issues.find(
    (item) => item.ruleId === 'duplicate-ip'
  );
  assert.ok(issue);

  const plan = buildValidationFixPlan(issue, makeCtx(devices, []));
  assert.ok(plan);
  assert.equal(plan.primary.label, 'Assign Free IP');
  assert.equal(plan.primary.deviceUpdates.length, 1);
  assert.equal(plan.primary.deviceUpdates[0].deviceId, 'd2');
  assert.equal(plan.primary.deviceUpdates[0].updates.ipAddress, '192.168.10.52');
  assert.equal(plan.primary.deviceUpdates[0].updates.commissioning?.verifiedIp, '192.168.10.52');
  assert.equal(plan.primary.deviceUpdates[0].updates.commissioning?.macAddress, 'AA:BB:CC:DD:EE:01');

  const fixed = applyDeviceUpdates(devices, plan.primary.deviceUpdates);
  const remaining = runPreflightChecks({ devices: fixed, cables: [] }).issues;
  assert.equal(remaining.some((item) => item.ruleId === 'duplicate-ip'), false);
});

test('Assign Free IPs handles more than two devices sharing one address', () => {
  const base = {
    templateId: 'dsp-tpl',
    model: 'DSP One',
    manufacturer: 'DSPCo',
    category: 'dsp' as const,
  };
  const devices = [
    makeDevice({ ...base, id: 'd1', deviceTag: 'DSP-01', ipAddress: '10.0.0.20' }),
    makeDevice({ ...base, id: 'd2', deviceTag: 'DSP-02', ipAddress: '10.0.0.20' }),
    makeDevice({ ...base, id: 'd3', deviceTag: 'DSP-03', ipAddress: '10.0.0.20' }),
  ];
  const issue = runPreflightChecks({ devices, cables: [] }).issues.find(
    (item) => item.ruleId === 'duplicate-ip'
  );
  assert.ok(issue);
  const plan = buildValidationFixPlan(issue, makeCtx(devices, []));
  assert.ok(plan);
  assert.equal(plan.primary.label, 'Assign 2 Free IPs');
  assert.deepEqual(
    plan.primary.deviceUpdates.map((update) => update.updates.ipAddress),
    ['10.0.0.21', '10.0.0.22']
  );
  const fixed = applyDeviceUpdates(devices, plan.primary.deviceUpdates);
  assert.equal(
    runPreflightChecks({ devices: fixed, cables: [] }).issues.some(
      (item) => item.ruleId === 'duplicate-ip'
    ),
    false
  );
});

test('Assign Unique Name renames duplicate hostnames while preserving the domain', () => {
  const base = {
    templateId: 'dsp-tpl',
    model: 'DSP One',
    manufacturer: 'DSPCo',
    category: 'dsp' as const,
  };
  const devices = [
    makeDevice({ ...base, id: 'd1', deviceTag: 'DSP-01', hostname: 'dsp-core.corp.local' }),
    makeDevice({ ...base, id: 'd2', deviceTag: 'DSP-02', hostname: 'dsp-core.corp.local' }),
    makeDevice({ ...base, id: 'd3', deviceTag: 'DSP-03', hostname: 'dsp-core-2.corp.local' }),
  ];
  const issue = runPreflightChecks({ devices, cables: [] }).issues.find(
    (item) => item.ruleId === 'duplicate-hostname'
  );
  assert.ok(issue);
  const plan = buildValidationFixPlan(issue, makeCtx(devices, []));
  assert.ok(plan);
  assert.equal(plan.primary.label, 'Assign Unique Name');
  assert.equal(plan.primary.deviceUpdates.length, 1);
  assert.equal(plan.primary.deviceUpdates[0].deviceId, 'd2');
  assert.equal(plan.primary.deviceUpdates[0].updates.hostname, 'dsp-core-3.corp.local');
  const fixed = applyDeviceUpdates(devices, plan.primary.deviceUpdates);
  assert.equal(
    runPreflightChecks({ devices: fixed, cables: [] }).issues.some(
      (item) => item.ruleId === 'duplicate-hostname'
    ),
    false
  );
});

test('Fix Spacing resolves overlapping device blocks and tight horizontal spacing', () => {
  const top = makeDevice({
    id: 'top',
    deviceTag: 'TOP-01',
    x: 200,
    y: 100,
    outputs: [hdmi('top-out', 'HDMI OUT', 'output')],
  });
  const bottom = makeDevice({
    id: 'bottom',
    deviceTag: 'BOT-01',
    x: 200,
    y: 120,
    inputs: [hdmi('bottom-in', 'HDMI IN', 'input')],
  });
  const devices = [top, bottom];
  const cables = [
    makeCable({
      id: 'c-vertical',
      cableIdTag: 'V2001',
      fromDeviceId: 'top',
      fromPortId: 'top-out',
      toDeviceId: 'bottom',
      toPortId: 'bottom-in',
    }),
  ];
  const issues = validateAllCables(devices, cables, devices);
  const overlapIssue = issues.find((item) => item.id.startsWith('warn-v-clearance-'));
  assert.ok(overlapIssue);
  const plan = buildValidationFixPlan(overlapIssue, makeCtx(devices, cables));
  assert.ok(plan);
  assert.equal(plan.primary.label, 'Fix Spacing');
  const fixedDevices = applyDeviceUpdates(devices, plan.primary.deviceUpdates);
  assert.equal(validateAllCables(fixedDevices, cables, fixedDevices).length, 0);

  const left = makeDevice({
    id: 'left',
    deviceTag: 'LEFT-01',
    x: 200,
    y: 500,
    outputs: [hdmi('left-out', 'HDMI OUT', 'output')],
  });
  const right = makeDevice({
    id: 'right',
    deviceTag: 'RIGHT-01',
    x: 480,
    y: 500,
    inputs: [hdmi('right-in', 'HDMI IN', 'input')],
  });
  const hCable = makeCable({
    id: 'c-horizontal',
    cableIdTag: 'V2002',
    fromDeviceId: 'left',
    fromPortId: 'left-out',
    toDeviceId: 'right',
    toPortId: 'right-in',
  });
  const leftLayout = getDeviceLayout(left);
  const actualGap = right.x - (left.x + leftLayout.deviceWidth);
  assert.ok(actualGap > 0);
  assert.ok(actualGap < calculateRequiredHorizontalGap(left, right, [hCable]));

  const hDevices = [left, right];
  const hIssues = validateAllCables(hDevices, [hCable], hDevices);
  const hIssue = hIssues.find((item) => item.id.startsWith('warn-clearance-'));
  assert.ok(hIssue, `expected horizontal clearance issue, got ${JSON.stringify(hIssues)}`);
  const hPlan = buildValidationFixPlan(hIssue, makeCtx(hDevices, [hCable]));
  assert.ok(hPlan);
  assert.equal(hPlan.primary.deviceUpdates[0].deviceId, 'right');
  const fixedHDevices = applyDeviceUpdates(hDevices, hPlan.primary.deviceUpdates);
  assert.equal(validateAllCables(fixedHDevices, [hCable], fixedHDevices).length, 0);
});

test('Fix Spacing moves the left device when moving the right device would crowd its neighbor', () => {
  const left = makeDevice({
    id: 'left',
    deviceTag: 'LEFT-01',
    category: 'video-source',
    x: 400,
    y: 200,
    outputs: [hdmi('left-out', 'HDMI OUT', 'output')],
  });
  const right = makeDevice({
    id: 'right',
    deviceTag: 'RIGHT-01',
    category: 'video-switch',
    x: 0,
    y: 200,
    inputs: [hdmi('right-in', 'HDMI IN', 'input')],
    outputs: [hdmi('right-out', 'HDMI OUT', 'output')],
  });
  const neighbor = makeDevice({
    id: 'neighbor',
    deviceTag: 'NEIGH-01',
    category: 'display',
    x: 0,
    y: 200,
    inputs: [hdmi('neighbor-in', 'HDMI IN', 'input')],
  });
  const c1 = makeCable({
    id: 'c-near-1',
    cableIdTag: 'V3001',
    fromDeviceId: 'left',
    fromPortId: 'left-out',
    toDeviceId: 'right',
    toPortId: 'right-in',
  });
  const c2 = makeCable({
    id: 'c-near-2',
    cableIdTag: 'V3002',
    fromDeviceId: 'right',
    fromPortId: 'right-out',
    toDeviceId: 'neighbor',
    toPortId: 'neighbor-in',
  });
  const cables = [c1, c2];
  const leftLayout = getDeviceLayout(left);
  const rightLayout = getDeviceLayout(right);
  const requiredLeft = calculateRequiredHorizontalGap(left, right, cables);
  const requiredRight = calculateRequiredHorizontalGap(right, neighbor, cables);
  right.x = left.x + leftLayout.deviceWidth + requiredLeft - 20;
  neighbor.x = right.x + rightLayout.deviceWidth + requiredRight;

  const devices = [left, right, neighbor];
  const beforeIssues = validateAllCables(devices, cables, devices);
  const issue = beforeIssues.find((item) => item.id.startsWith('warn-clearance-'));
  assert.ok(issue, `expected horizontal clearance warning, got ${JSON.stringify(beforeIssues)}`);

  const plan = buildValidationFixPlan(issue, makeCtx(devices, cables));
  assert.ok(plan, 'expected a spacing fix that avoids the neighbor');
  assert.equal(plan.primary.deviceUpdates.length, 1);
  assert.equal(plan.primary.deviceUpdates[0].deviceId, 'left');
  assert.equal(plan.primary.deviceUpdates[0].updates.x, left.x - 20);

  const fixed = applyDeviceUpdates(devices, plan.primary.deviceUpdates);
  assert.equal(
    validateAllCables(fixed, cables, fixed).filter((item) => item.id.startsWith('warn-clearance-')).length,
    0
  );
});

test('Move Inside Margin pulls an out-of-bounds device into the safe area', () => {
  const device = makeDevice({
    id: 'oob',
    deviceTag: 'OOB-01',
    x: 3900,
    y: 10,
    inputs: [hdmi('in', 'HDMI IN', 'input')],
    outputs: [hdmi('out', 'HDMI OUT', 'output')],
  });
  const bounds = { minX: 50, maxX: 1200, minY: 50, maxY: 800 };
  const ctx = makeCtx([device], [], { bounds });
  const plan = buildLayoutFixPlan(
    {
      id: `layout-oob-dev-${device.id}`,
      severity: 'warning',
      title: 'Device outside margin',
      detail: 'Out of bounds',
      deviceId: device.id,
    },
    ctx
  );
  assert.ok(plan);
  assert.equal(plan.label, 'Move Inside Margin');
  assert.equal(plan.deviceUpdates.length, 1);
  const [fixed] = applyDeviceUpdates([device], plan.deviceUpdates);
  const layout = getDeviceLayout(fixed);
  assert.ok(fixed.x - layout.maxLeftOutset >= bounds.minX);
  assert.ok(fixed.x + layout.deviceWidth + layout.maxRightOutset <= bounds.maxX);
  assert.ok(fixed.y >= bounds.minY);
  assert.ok(fixed.y + layout.totalHeight <= bounds.maxY);
});

test('Move Inside Margin picks another legal position instead of overlapping a device', () => {
  const bounds = { minX: 50, maxX: 1200, minY: 50, maxY: 800 };
  const device = makeDevice({ id: 'oob', deviceTag: 'OOB-01', x: 3900, y: 10 });
  const layout = getDeviceLayout(device);
  const clampedX = Math.round(
    Math.max(bounds.minX + layout.maxLeftOutset, bounds.maxX - layout.deviceWidth - layout.maxRightOutset)
  );
  const neighbor = makeDevice({
    id: 'neighbor',
    deviceTag: 'NEIGH-01',
    x: clampedX,
    y: bounds.minY,
  });
  const devices = [device, neighbor];
  const ctx = makeCtx(devices, [], { bounds });
  const plan = buildLayoutFixPlan(
    {
      id: `layout-oob-dev-${device.id}`,
      severity: 'warning',
      title: 'Device outside margin',
      detail: 'Out of bounds',
      deviceId: device.id,
    },
    ctx
  );
  assert.ok(plan, 'expected a non-overlapping margin fix');
  const fixed = applyDeviceUpdates(devices, plan.deviceUpdates);
  const moved = fixed.find((entry) => entry.id === 'oob')!;
  assert.notEqual(moved.y, bounds.minY);
  assert.ok(moved.y + layout.totalHeight <= bounds.maxY);
  assert.equal(validateAllCables(fixed, [], fixed).length, 0);
});

test('Move Inside Margin returns null when a device cannot fit inside the safe area', () => {
  const bounds = { minX: 50, maxX: 200, minY: 50, maxY: 200 };
  const device = makeDevice({ id: 'wide', deviceTag: 'WIDE-01', x: 500, y: 10, width: 240 });
  const plan = buildLayoutFixPlan(
    {
      id: `layout-oob-dev-${device.id}`,
      severity: 'warning',
      title: 'Device outside margin',
      detail: 'Out of bounds',
      deviceId: device.id,
    },
    makeCtx([device], [], { bounds })
  );
  assert.equal(plan, null);
});

test('buildValidationFixPlan leaves issues without safe automatic fixes alone', () => {
  const zoneIssue = {
    id: 'err-70v-overload-zone-1',
    cableId: 'c1',
    severity: 'error' as const,
    title: '70V/100V Amp Overload Clip',
    message: 'Overloaded',
    fromDeviceId: 'amp',
    fromPortName: 'SPK OUT',
    toDeviceId: 'spk',
    toPortName: 'IN',
    zoneId: 'zone-1',
  };
  assert.equal(buildValidationFixPlan(zoneIssue, makeCtx([], [])), null);

  const poeIssue = {
    id: 'preflight-poe-sw1',
    cableId: '',
    severity: 'error' as const,
    ruleId: 'poe-budget' as const,
    category: 'preflight' as const,
    title: 'PoE Budget Exceeded',
    message: 'Too much load',
    fromDeviceId: 'sw1',
    fromPortName: '',
    toDeviceId: 'sw1',
    toPortName: '',
  };
  assert.equal(buildValidationFixPlan(poeIssue, makeCtx([], [])), null);
});

test('planAutoWireChain wires a left-to-right chain through compatible open ports', () => {
  const camera = makeDevice({
    id: 'cam',
    deviceTag: 'CAM-01',
    model: 'Camera One',
    category: 'video-source',
    x: 100,
    y: 200,
    outputs: [hdmi('cam-out', 'HDMI OUT', 'output')],
  });
  const switcher = makeDevice({
    id: 'sw',
    deviceTag: 'SW-01',
    model: 'Switcher One',
    category: 'video-switch',
    x: 500,
    y: 200,
    inputs: [hdmi('sw-in-1', 'HDMI IN 1', 'input'), hdmi('sw-in-2', 'HDMI IN 2', 'input')],
    outputs: [hdmi('sw-out-1', 'HDMI OUT 1', 'output'), hdmi('sw-out-2', 'HDMI OUT 2', 'output')],
  });
  const display = makeDevice({
    id: 'disp',
    deviceTag: 'DISP-01',
    model: 'Display One',
    category: 'display',
    x: 900,
    y: 200,
    inputs: [hdmi('disp-in', 'HDMI IN', 'input')],
  });
  const devices = [camera, switcher, display];
  const plan = planAutoWireChain({
    devices,
    cables: [],
    colorForCategory: () => '#38bdf8',
    createId: (index) => `auto-${index}`,
  });
  assert.equal(plan.additions.length, 2);
  assert.equal(plan.pairs.length, 2);
  assert.deepEqual(
    plan.pairs.map((pair) => [
      pair.fromDeviceId,
      pair.fromPortId,
      pair.toDeviceId,
      pair.toPortId,
    ]),
    [
      ['cam', 'cam-out', 'sw', 'sw-in-1'],
      ['sw', 'sw-out-1', 'disp', 'disp-in'],
    ]
  );
  assert.equal(plan.additions[0].id, 'auto-1');
  assert.equal(plan.additions[1].id, 'auto-2');
  assert.ok(plan.additions.every((cable) => cable.lineStyle === 'orthogonal'));
  assert.ok(plan.additions.every((cable) => cable.lengthUnit === 'meters'));
  assert.notEqual(plan.additions[0].cableIdTag, plan.additions[1].cableIdTag);
  for (const cable of plan.additions) {
    assert.equal(validateCable(cable, devices).length, 0);
  }
});

test('planAutoWireChain skips occupied ports, ignores power links, and respects scope', () => {
  const camera = makeDevice({
    id: 'cam',
    deviceTag: 'CAM-01',
    model: 'Camera One',
    category: 'video-source',
    x: 100,
    y: 200,
    outputs: [hdmi('cam-out', 'HDMI OUT', 'output')],
  });
  const otherCamera = makeDevice({
    id: 'cam-2',
    deviceTag: 'CAM-02',
    model: 'Camera Two',
    category: 'video-source',
    x: 120,
    y: 400,
    outputs: [hdmi('cam2-out', 'HDMI OUT', 'output')],
  });
  const switcher = makeDevice({
    id: 'sw',
    deviceTag: 'SW-01',
    model: 'Switcher One',
    category: 'video-switch',
    x: 500,
    y: 200,
    inputs: [hdmi('sw-in-1', 'HDMI IN 1', 'input'), hdmi('sw-in-2', 'HDMI IN 2', 'input')],
    outputs: [hdmi('sw-out-1', 'HDMI OUT 1', 'output')],
  });
  const display = makeDevice({
    id: 'disp',
    deviceTag: 'DISP-01',
    model: 'Display One',
    category: 'display',
    x: 900,
    y: 200,
    inputs: [hdmi('disp-in', 'HDMI IN', 'input')],
  });
  const pdu = makeDevice({
    id: 'pdu',
    deviceTag: 'PDU-01',
    model: 'Power Distro',
    category: 'power',
    x: 700,
    y: 500,
    outputs: [
      port({
        id: 'pdu-ac',
        name: 'AC OUT',
        direction: 'output',
        signalCategory: 'power',
        connectorType: 'IEC-AC',
        voltageOrLevel: 'line-ac',
      }),
    ],
  });
  const amp = makeDevice({
    id: 'amp',
    deviceTag: 'AMP-01',
    model: 'Amplifier One',
    category: 'amplifier',
    x: 1000,
    y: 500,
    inputs: [
      port({
        id: 'amp-ac',
        name: 'AC IN',
        direction: 'input',
        signalCategory: 'power',
        connectorType: 'IEC-AC',
        voltageOrLevel: 'line-ac',
      }),
    ],
  });
  const existing = makeCable({
    id: 'existing',
    cableIdTag: 'V1000',
    fromDeviceId: 'cam-2',
    fromPortId: 'cam2-out',
    toDeviceId: 'sw',
    toPortId: 'sw-in-1',
  });
  const devices = [camera, otherCamera, switcher, display, pdu, amp];
  const cables = [existing];

  const plan = planAutoWireChain({
    devices,
    cables,
    colorForCategory: () => '#38bdf8',
    createId: (index) => `auto-${index}`,
  });
  const camSw = plan.pairs.find((pair) => pair.fromDeviceId === 'cam' && pair.toDeviceId === 'sw');
  const swDisp = plan.pairs.find((pair) => pair.fromDeviceId === 'sw' && pair.toDeviceId === 'disp');
  assert.ok(camSw);
  assert.ok(swDisp);
  assert.equal(camSw.toPortId, 'sw-in-2');
  assert.equal(swDisp.toPortId, 'disp-in');
  assert.equal(
    plan.additions.some((cable) => cable.signalCategory === 'power'),
    false
  );

  const scoped = planAutoWireChain({
    devices,
    cables,
    colorForCategory: () => '#38bdf8',
    scopeDeviceIds: ['sw', 'disp'],
    createId: (index) => `scoped-${index}`,
  });
  assert.equal(scoped.additions.length, 1);
  assert.equal(scoped.additions[0].fromDeviceId, 'sw');
  assert.equal(scoped.additions[0].toDeviceId, 'disp');
  assert.equal(scoped.additions[0].id, 'scoped-1');
});

test('planAutoWireChain returns no additions when no compatible open pair exists', () => {
  const source = makeDevice({
    id: 'src',
    deviceTag: 'SRC-01',
    model: 'HDMI Source',
    category: 'video-source',
    x: 100,
    y: 100,
    outputs: [hdmi('src-out', 'HDMI OUT', 'output')],
  });
  const display = makeDevice({
    id: 'disp',
    deviceTag: 'DISP-01',
    model: 'SDI Display',
    category: 'display',
    x: 500,
    y: 100,
    inputs: [sdi('disp-in', 'SDI IN', 'input')],
  });
  const plan: AutoWireChainPlan = planAutoWireChain({
    devices: [source, display],
    cables: [],
    colorForCategory: () => '#38bdf8',
  });
  assert.equal(plan.additions.length, 0);
  assert.equal(plan.pairs.length, 0);
});
