import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CableConnection,
  DeviceTemplate,
  PlacedDevice,
  PortDefinition,
} from '../types/cad';
import {
  clearPreflightRuleDisabled,
  getDisabledPreflightRuleIds,
  parseBandwidthMbps,
  runPreflightChecks,
  setPreflightRuleDisabled,
} from './preflight';

type PortOverrides = Partial<PortDefinition> & { id: string };

function port(overrides: PortOverrides): PortDefinition {
  return {
    name: overrides.id,
    type: 'output',
    direction: 'output',
    connectorType: 'RJ45',
    signalCategory: 'network',
    ...overrides,
  } as unknown as PortDefinition;
}

function device(overrides: Partial<PlacedDevice> & { id: string }): PlacedDevice {
  return {
    templateId: 'tpl-generic',
    category: 'network',
    model: 'Generic',
    productName: 'Generic Device',
    inputs: [],
    outputs: [],
    location: '',
    ...overrides,
  } as unknown as PlacedDevice;
}

function cable(
  overrides: Partial<CableConnection> & { id: string }
): CableConnection {
  return {
    cableIdTag: overrides.id,
    fromDeviceId: '',
    fromPortId: '',
    toDeviceId: '',
    toPortId: '',
    signalCategory: 'network',
    lineStyle: 'solid',
    lengthMeters: 3,
    ...overrides,
  } as unknown as CableConnection;
}

function issueIds(issues: ReturnType<typeof runPreflightChecks>['issues'], ruleId: string) {
  return issues.filter((issue) => issue.ruleId === ruleId);
}

test('flags duplicate IP addresses using verified IP first', () => {
  const devices = [
    device({ id: 'a', deviceTag: 'DISP-A', ipAddress: '192.168.10.50' }),
    device({
      id: 'b',
      deviceTag: 'DISP-B',
      ipAddress: '192.168.10.99',
      commissioning: { status: 'verified', verifiedIp: '192.168.10.50', macAddress: '' },
    }),
  ];
  const { issues } = runPreflightChecks({ devices, cables: [] });
  const dupes = issueIds(issues, 'duplicate-ip');
  assert.equal(dupes.length, 1);
  assert.equal(dupes[0].category, 'preflight');
  assert.equal(dupes[0].severity, 'error');
  assert.match(dupes[0].message, /192\.168\.10\.50/);
  assert.match(dupes[0].message, /DISP-A/);
  assert.match(dupes[0].message, /DISP-B/);
});

test('flags duplicate hostnames case-insensitively and duplicate valid MAC addresses', () => {
  const devices = [
    device({
      id: 'a',
      deviceTag: 'A',
      hostname: 'Rack-Switch',
      commissioning: { status: 'verified', verifiedIp: '', macAddress: 'AA:BB:CC:DD:EE:01' },
    }),
    device({
      id: 'b',
      deviceTag: 'B',
      hostname: ' rack-switch ',
      commissioning: { status: 'verified', verifiedIp: '', macAddress: 'aa-bb-cc-dd-ee-01' },
    }),
    device({
      id: 'c',
      deviceTag: 'C',
      hostname: 'unique-host',
      commissioning: { status: 'verified', verifiedIp: '', macAddress: 'not-a-mac' },
    }),
    device({
      id: 'd',
      deviceTag: 'D',
      hostname: 'other-host',
      commissioning: { status: 'verified', verifiedIp: '', macAddress: 'also-not-a-mac' },
    }),
  ];
  const { issues } = runPreflightChecks({ devices, cables: [] });
  assert.equal(issueIds(issues, 'duplicate-hostname').length, 1);
  const macs = issueIds(issues, 'duplicate-mac');
  assert.equal(macs.length, 1);
  assert.match(macs[0].message, /AA:BB:CC:DD:EE:01/);
});

test('flags switch port capacity overflow and ports used by multiple cables', () => {
  const sw = device({
    id: 'sw',
    deviceTag: 'SW-01',
    productName: '2-Port Switch',
    inputs: [port({ id: 'p1', name: 'Port 1' })],
    outputs: [port({ id: 'p2', name: 'Port 2' })],
  });
  const a = device({ id: 'a', category: 'display' });
  const b = device({ id: 'b', category: 'display' });
  const c = device({ id: 'c', category: 'display' });

  // p1 is used by two cables; three total connections exceed the 2 rated ports.
  const cables = [
    cable({ id: 'c1', fromDeviceId: 'sw', fromPortId: 'p1', toDeviceId: 'a', toPortId: 'in' }),
    cable({ id: 'c2', fromDeviceId: 'sw', fromPortId: 'p1', toDeviceId: 'b', toPortId: 'in' }),
    cable({ id: 'c3', fromDeviceId: 'sw', fromPortId: 'p2', toDeviceId: 'c', toPortId: 'in' }),
  ];
  const { issues } = runPreflightChecks({ devices: [sw, a, b, c], cables });
  assert.equal(issueIds(issues, 'switch-ports').length, 2);
  assert.ok(issues.some((i) => /Capacity Exceeded/.test(i.title)));
  assert.ok(issues.some((i) => /Multiple Cables/.test(i.title)));
});

test('does not flag a stock 12-port switch with all RJ45 and SFP ports in use', () => {
  const ports = Array.from({ length: 12 }, (_, index) =>
    port({
      id: `p${index + 1}`,
      name: index < 10 ? `Port ${index + 1}` : `SFP ${index - 9}`,
      connectorType: index < 10 ? 'RJ45' : 'Fiber',
    })
  );
  const sw = device({
    id: 'sw12',
    deviceTag: 'NSW-02',
    productName: '8-Port Gigabit PoE+ Switch',
    inputs: ports.slice(0, 4),
    outputs: ports.slice(4),
  });
  const endpoints = Array.from({ length: 12 }, (_, index) =>
    device({ id: `d${index}`, category: 'conferencing' })
  );
  const cables = endpoints.map((target, index) =>
    cable({
      id: `c${index}`,
      fromDeviceId: 'sw12',
      fromPortId: `p${index + 1}`,
      toDeviceId: target.id,
      toPortId: 'lan',
    })
  );
  const { issues } = runPreflightChecks({ devices: [sw, ...endpoints], cables });
  assert.equal(issueIds(issues, 'switch-ports').length, 0);
});

test('counts PoE loads connected to PoE switch ports even when the device port is not marked PoE', () => {
  const sw = device({
    id: 'sw',
    deviceTag: 'SW-POE',
    poeBudgetWatts: 90,
    outputs: [
      port({ id: 'p1', name: 'PoE+ 1', voltageOrLevel: 'poe' }),
      port({ id: 'p2', name: 'PoE+ 2', voltageOrLevel: 'poe' }),
    ],
  });
  const loads = [0, 1].map((index) =>
    device({
      id: `cam-${index}`,
      category: 'conferencing',
      powerConsumptionWatts: 45,
      inputs: [port({ id: 'lan', name: 'LAN' })],
    })
  );
  const cables = [0, 1].map((index) =>
    cable({
      id: `c-${index}`,
      fromDeviceId: 'sw',
      fromPortId: `p${index + 1}`,
      toDeviceId: `cam-${index}`,
      toPortId: 'lan',
    })
  );
  const poe = issueIds(runPreflightChecks({ devices: [sw, ...loads], cables }).issues, 'poe-budget');
  assert.equal(poe.length, 1);
  assert.equal(poe[0].severity, 'warning');
  assert.match(poe[0].message, /90 W/);
});

test('warns above 80% PoE budget and errors above 100%, with 15.4 W fallback', () => {
  const mkSwitch = (budget: number) =>
    device({
      id: 'sw',
      deviceTag: 'SW-01',
      poeBudgetWatts: budget,
      inputs: [],
      outputs: [
        port({ id: 'p1', name: 'PoE+ 1', voltageOrLevel: 'poe' }),
        port({ id: 'p2', name: 'PoE+ 2', voltageOrLevel: 'poe' }),
        port({ id: 'p3', name: 'PoE+ 3', voltageOrLevel: 'poe' }),
      ],
    });
  const poeDevicePort = port({ id: 'lan', name: 'LAN', voltageOrLevel: 'poe' });
  const loads = [30, 30, 30].map((watts, index) =>
    device({
      id: `dev-${index}`,
      category: 'control',
      deviceTag: `CAM-${index}`,
      powerConsumptionWatts: watts,
      inputs: [poeDevicePort],
    })
  );
  const cables = [0, 1, 2].map((index) =>
    cable({
      id: `c-${index}`,
      fromDeviceId: 'sw',
      fromPortId: `p${index + 1}`,
      toDeviceId: `dev-${index}`,
      toPortId: 'lan',
    })
  );

  const warn = runPreflightChecks({ devices: [mkSwitch(100), ...loads], cables }).issues;
  const warnIssues = issueIds(warn, 'poe-budget');
  assert.equal(warnIssues.length, 1);
  assert.equal(warnIssues[0].severity, 'warning');

  const over = runPreflightChecks({ devices: [mkSwitch(80), ...loads], cables }).issues;
  const overIssues = issueIds(over, 'poe-budget');
  assert.equal(overIssues.length, 1);
  assert.equal(overIssues[0].severity, 'error');

  const unknownLoads = [0, 1, 2].map((index) =>
    device({ id: `u-${index}`, category: 'control', inputs: [poeDevicePort] })
  );
  const fallbackCables = [0, 1, 2].map((index) =>
    cable({
      id: `fc-${index}`,
      fromDeviceId: 'sw',
      fromPortId: `p${index + 1}`,
      toDeviceId: `u-${index}`,
      toPortId: 'lan',
    })
  );
  // 3 × 15.4 W = 46.2 W → 46% of 100 W, no warning; with 50 W budget → 92% warning.
  assert.equal(
    issueIds(runPreflightChecks({ devices: [mkSwitch(100), ...unknownLoads], cables: fallbackCables }).issues, 'poe-budget').length,
    0
  );
  const fallbackIssues = issueIds(
    runPreflightChecks({ devices: [mkSwitch(50), ...unknownLoads], cables: fallbackCables }).issues,
    'poe-budget'
  );
  assert.equal(fallbackIssues.length, 1);
  assert.match(fallbackIssues[0].message, /46\.2 W/);
});

test('parses common video bandwidth labels', () => {
  assert.equal(parseBandwidthMbps('12G-SDI'), 12000);
  assert.equal(parseBandwidthMbps('3G-SDI'), 3000);
  assert.equal(parseBandwidthMbps('HD-SDI'), 1500);
  assert.equal(parseBandwidthMbps('10Gbps'), 10000);
  assert.ok((parseBandwidthMbps('1080p60') || 0) > 3000);
  assert.ok((parseBandwidthMbps('1080p60') || 0) < 3300);
  assert.ok((parseBandwidthMbps('4K60 4:2:0') || 0) > 6000);
  assert.ok((parseBandwidthMbps('4K60 4:4:4') || 0) > 12000);
  assert.equal(parseBandwidthMbps('HDBaseT'), null);
  assert.equal(parseBandwidthMbps(''), null);
});

test('flags video source bandwidth above sink capability', () => {
  const src = device({
    id: 'src',
    category: 'video-source',
    outputs: [port({ id: 'hdmi', name: 'HDMI Out', connectorType: 'HDMI', signalCategory: 'video', maxBandwidthOrFormat: '4K60 4:4:4' })],
  });
  const sink = device({
    id: 'sink',
    category: 'display',
    inputs: [port({ id: 'hdmi', name: 'HDMI In', direction: 'input', connectorType: 'HDMI', signalCategory: 'video', maxBandwidthOrFormat: '1080p60' })],
  });
  const cables = [
    cable({ id: 'v1', fromDeviceId: 'src', fromPortId: 'hdmi', toDeviceId: 'sink', toPortId: 'hdmi', signalCategory: 'video', lengthMeters: 2 }),
  ];
  const { issues } = runPreflightChecks({ devices: [src, sink], cables });
  const bw = issueIds(issues, 'video-bandwidth');
  assert.equal(bw.length, 1);
  assert.equal(bw[0].severity, 'warning');
  assert.match(bw[0].message, /4K60 4:4:4/);
  assert.match(bw[0].message, /1080p60/);
  // 2 m HDMI is within the 4K limit, so no distance issue.
  assert.equal(issueIds(issues, 'video-distance').length, 0);
});

test('flags HDMI, HDBaseT/DTP, and SDI runs beyond distance limits and skips fiber', () => {
  const mkPair = (
    fromConnector: PortDefinition['connectorType'],
    toConnector: PortDefinition['connectorType'],
    format: string
  ) => {
    const src = device({
      id: 'src',
      category: 'video-source',
      outputs: [port({ id: 'out', name: 'Out', connectorType: fromConnector, signalCategory: 'video', maxBandwidthOrFormat: format })],
    });
    const sink = device({
      id: 'sink',
      category: 'display',
      inputs: [port({ id: 'in', name: 'In', direction: 'input', connectorType: toConnector, signalCategory: 'video', maxBandwidthOrFormat: format })],
    });
    return { src, sink };
  };
  const run = (fromConnector: PortDefinition['connectorType'], toConnector: PortDefinition['connectorType'], format: string, lengthMeters: number) => {
    const { src, sink } = mkPair(fromConnector, toConnector, format);
    const cables = [
      cable({ id: 'v', fromDeviceId: 'src', fromPortId: 'out', toDeviceId: 'sink', toPortId: 'in', signalCategory: 'video', lengthMeters }),
    ];
    return issueIds(runPreflightChecks({ devices: [src, sink], cables }).issues, 'video-distance');
  };

  // 4K HDMI limit 4.6 m (15 ft)
  assert.equal(run('HDMI', 'HDMI', '4K60 4:4:4', 6).length, 1);
  assert.equal(run('HDMI', 'HDMI', '4K60 4:4:4', 4).length, 0);
  // 1080p HDMI limit 15.2 m (50 ft)
  assert.equal(run('HDMI', 'HDMI', '1080p60', 16).length, 1);
  assert.equal(run('HDMI', 'HDMI', '1080p60', 15).length, 0);
  // HDBaseT / DTP RJ45: 70 m for 4K, 100 m for 1080p
  assert.equal(run('HDMI', 'HDMI', '1080p60', 16).length, 1);
  assert.equal(run('HDBaseT', 'HDBaseT', '4K60 4:2:0', 75).length, 1);
  assert.equal(run('HDBaseT', 'HDBaseT', '1080p60', 90).length, 0);
  assert.equal(run('HDBaseT', 'HDBaseT', '1080p60', 105).length, 1);
  // SDI: 91.44 m for HD, 70 m for 4K
  assert.equal(run('SDI', 'SDI', 'HD-SDI', 100).length, 1);
  assert.equal(run('SDI', 'SDI', '12G-SDI', 75).length, 1);
  // Fiber is exempt
  assert.equal(run('Fiber', 'Fiber', '4K60 4:4:4', 300).length, 0);
});

test('warns above 80% and errors above 100% of rack circuit power', () => {
  const mkRack = (watts: number[]) => [
    device({ id: 'r1', category: 'network', rackUnits: 1, rackUnitPosition: 1, location: 'Main Rack', powerConsumptionWatts: watts[0] }),
    device({ id: 'r2', category: 'amplifier', rackUnits: 2, rackUnitPosition: 2, location: 'Main Rack', powerConsumptionWatts: watts[1] }),
    device({ id: 'out', category: 'display', location: 'Lobby', powerConsumptionWatts: 5000 }),
  ];
  const warnIssues = issueIds(runPreflightChecks({ devices: mkRack([1000, 1000]), cables: [] }).issues, 'rack-power');
  assert.equal(warnIssues.length, 1);
  assert.equal(warnIssues[0].severity, 'warning');
  assert.match(warnIssues[0].message, /Main Rack/);

  const errorIssues = issueIds(runPreflightChecks({ devices: mkRack([1500, 1000]), cables: [] }).issues, 'rack-power');
  assert.equal(errorIssues.length, 1);
  assert.equal(errorIssues[0].severity, 'error');

  // Uses template power when the placed device has no explicit value.
  const template = {
    id: 'tpl-amp',
    powerConsumptionWatts: 2500,
  } as unknown as DeviceTemplate;
  const viaTemplate = device({
    id: 'amp',
    templateId: 'tpl-amp',
    category: 'amplifier',
    rackUnits: 2,
    rackUnitPosition: 1,
    location: 'Rack B',
  });
  const templateIssues = issueIds(
    runPreflightChecks({ devices: [viaTemplate], cables: [], templates: [template] }).issues,
    'rack-power'
  );
  assert.equal(templateIssues.length, 1);
  assert.equal(templateIssues[0].severity, 'error');
});

test('rule exceptions require a written reason and clear cleanly', () => {
  const empty = getDisabledPreflightRuleIds(undefined);
  assert.equal(empty.size, 0);

  const ignored = setPreflightRuleDisabled(undefined, 'duplicate-ip', '   ');
  assert.equal(getDisabledPreflightRuleIds(ignored).has('duplicate-ip'), false);

  const withReason = setPreflightRuleDisabled(undefined, 'duplicate-ip', ' Lab addresses repeat by design ');
  assert.equal(getDisabledPreflightRuleIds(withReason).has('duplicate-ip'), true);
  assert.equal(withReason.disabledRules?.['duplicate-ip']?.reason, 'Lab addresses repeat by design');
  assert.ok(withReason.disabledRules?.['duplicate-ip']?.disabledAt);

  const twoRules = setPreflightRuleDisabled(withReason, 'rack-power', 'Separate circuit');
  assert.equal(getDisabledPreflightRuleIds(twoRules).size, 2);

  const cleared = clearPreflightRuleDisabled(twoRules, 'duplicate-ip');
  const disabled = getDisabledPreflightRuleIds(cleared);
  assert.equal(disabled.has('duplicate-ip'), false);
  assert.equal(disabled.has('rack-power'), true);

  // Blank-reason entries in stored data are ignored.
  const storedBlank = {
    disabledRules: { 'duplicate-ip': { reason: '  ', disabledAt: '2026-01-01T00:00:00.000Z' } },
  };
  assert.equal(getDisabledPreflightRuleIds(storedBlank).size, 0);
});
