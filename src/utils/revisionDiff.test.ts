import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CableConnection,
  CanvasSheet,
  LocationGroup,
  PlacedDevice,
  ProjectMetadata,
} from '../types/cad';
import { ProjectSnapshot } from './projectHistory';
import { compareProjectRevisions } from './revisionDiff';
import { createFieldTestCase, createPunchItem } from './fieldTestPlan';

function metadata(overrides: Partial<ProjectMetadata> = {}): ProjectMetadata {
  return {
    id: 'project-1',
    name: 'Lecture Hall AV',
    client: 'North Campus',
    location: 'Building A',
    engineer: 'A. Engineer',
    company: 'AV Design Co',
    revision: 'A',
    date: '2026-12-01',
    notes: '',
    ...overrides,
  };
}

function device(overrides: Partial<PlacedDevice> & Pick<PlacedDevice, 'id'>): PlacedDevice {
  const { id, ...rest } = overrides;
  return {
    id,
    templateId: 'tpl-generic',
    deviceTag: undefined,
    model: 'Generic Model',
    manufacturer: 'Generic',
    category: 'video-switch',
    x: 100,
    y: 100,
    width: 260,
    height: 160,
    inputs: [],
    outputs: [],
    ...rest,
  };
}

function cable(
  overrides: Partial<CableConnection> & Pick<CableConnection, 'id'>
): CableConnection {
  const { id, ...rest } = overrides;
  return {
    id,
    cableIdTag: `C-${id}`,
    fromDeviceId: 'dev-dsp',
    fromPortId: 'out-1',
    toDeviceId: 'dev-display',
    toPortId: 'in-1',
    color: '#2563eb',
    signalCategory: 'video',
    cableType: 'HDMI',
    lineStyle: 'orthogonal',
    waypoints: [],
    ...rest,
  };
}

function zone(overrides: Partial<LocationGroup> & Pick<LocationGroup, 'id'>): LocationGroup {
  const { id, ...rest } = overrides;
  return {
    id,
    name: id,
    kind: 'rack',
    x: 0,
    y: 0,
    width: 600,
    height: 400,
    ...rest,
  };
}

function baseSheet(): CanvasSheet {
  return {
    id: 'sheet-main',
    name: 'Main AV Schematic',
    sheetNumber: 'AV-101',
    description: 'Main signal flow',
    devices: [
      device({ id: 'dev-display', deviceTag: 'DISP-01', model: 'Display 1', x: 100, y: 100 }),
      device({ id: 'dev-dsp', deviceTag: 'DSP-01', model: 'Core 110f', x: 500, y: 100 }),
      device({ id: 'dev-old', deviceTag: 'OLD-01', model: 'Old Box', x: 900, y: 100 }),
      device({ id: 'dev-move', deviceTag: 'MOVE-01', model: 'Wall Plate', x: 300, y: 400 }),
      device({
        id: 'dev-edit',
        deviceTag: 'EDIT-01',
        model: 'Old Model',
        location: 'Rack 1',
        x: 700,
        y: 400,
      }),
    ],
    cables: [
      cable({ id: 'cab-keep', cableIdTag: 'C-VID-01' }),
      cable({ id: 'cab-remove', cableIdTag: 'C-OLD-01', toDeviceId: 'dev-old', toPortId: 'in-1' }),
      cable({
        id: 'cab-change',
        cableIdTag: 'C-VID-02',
        waypoints: [{ x: 10, y: 20 }],
      }),
    ],
    annotations: [],
    symbols: [],
    locationGroups: [
      zone({ id: 'zone-keep', name: 'Rack 01', x: 0, y: 0 }),
      zone({ id: 'zone-move', name: 'Lectern', x: 700, y: 300 }),
      zone({ id: 'zone-gone', name: 'Old Closet', x: 1300, y: 300 }),
    ],
  };
}

function currentSnapshot(): ProjectSnapshot {
  return {
    metadata: metadata(),
    activeSheetId: 'sheet-main',
    sheets: [
      baseSheet(),
      {
        id: 'sheet-current-only',
        name: 'Removed Sheet',
        sheetNumber: 'AV-100',
        description: 'Only in current',
        devices: [device({ id: 'dev-current-only', deviceTag: 'CUR-01' })],
        cables: [],
        annotations: [],
        symbols: [],
        locationGroups: [],
      },
    ],
  };
}

function targetSnapshot(): ProjectSnapshot {
  const main = baseSheet();
  main.description = 'Main signal flow, updated';
  main.devices = main.devices
    .filter((d) => d.id !== 'dev-old')
    .map((d) => {
      if (d.id === 'dev-move') return { ...d, y: d.y + 40 };
      if (d.id === 'dev-edit') {
        return { ...d, model: 'New Model', location: 'Rack 2' };
      }
      return d;
    })
    .concat(device({ id: 'dev-new', deviceTag: 'NEW-01', model: 'New Box', x: 1200, y: 100 }));
  main.cables = [
    main.cables.find((c) => c.id === 'cab-keep')!,
    cable({
      id: 'cab-change',
      cableIdTag: 'C-VID-02',
      waypoints: [{ x: 80, y: 90 }],
    }),
    cable({
      id: 'cab-add',
      cableIdTag: 'C-ADD-01',
      fromDeviceId: 'dev-dsp',
      toDeviceId: 'dev-new',
      toPortId: 'in-1',
    }),
  ];
  main.locationGroups = [
    zone({ id: 'zone-keep', name: 'Rack 01', x: 0, y: 0 }),
    zone({ id: 'zone-move', name: 'Lectern', x: 740, y: 300 }),
    zone({ id: 'zone-new', name: 'New Stage Box', x: 1300, y: 500 }),
  ];

  return {
    metadata: metadata({
      client: 'South Campus',
      revision: 'B',
      revisions: [
        {
          id: 'rev-a',
          rev: 'A',
          date: '2026-12-01',
          description: 'Initial release',
          approvedBy: 'AE',
        },
        {
          id: 'rev-b',
          rev: 'B',
          date: '2026-12-10',
          description: 'Added stage box',
          approvedBy: 'AE',
        },
      ],
    }),
    activeSheetId: 'sheet-main',
    sheets: [
      main,
      {
        id: 'sheet-target-only',
        name: 'New Sheet',
        sheetNumber: 'AV-102',
        description: 'Only in checkpoint',
        devices: [device({ id: 'dev-target-only', deviceTag: 'TGT-01' })],
        cables: [],
        annotations: [],
        symbols: [],
        locationGroups: [],
      },
    ],
  };
}

test('identical snapshots report no changes and ignore object key order', () => {
  const current = currentSnapshot();
  const target: ProjectSnapshot = JSON.parse(JSON.stringify(current));
  const firstSheet = target.sheets[0];
  firstSheet.devices[0] = Object.fromEntries(
    Object.entries(firstSheet.devices[0]).reverse()
  ) as unknown as PlacedDevice;
  firstSheet.cables[0] = Object.fromEntries(
    Object.entries(firstSheet.cables[0]).reverse()
  ) as unknown as CableConnection;

  const diff = compareProjectRevisions(current, target);

  assert.equal(diff.hasChanges, false);
  assert.equal(diff.totalChangeCount, 0);
  assert.equal(diff.metadataChanges.length, 0);
  assert.equal(diff.projectChanges.length, 0);
  assert.equal(diff.totals.changedSheets, 0);
  assert.equal(diff.sheets.length, 2);
  assert.equal(diff.sheets[0].hasChanges, false);
  assert.equal(diff.sheets[0].devices.every((d) => d.kind === 'unchanged'), true);
  assert.equal(diff.sheets[0].cables.every((c) => c.kind === 'unchanged'), true);
  assert.equal(diff.sheets[0].zones.every((z) => z.kind === 'unchanged'), true);
});

test('compares devices, cables, zones, sheets, and metadata against checkpoint', () => {
  const diff = compareProjectRevisions(currentSnapshot(), targetSnapshot());
  const main = diff.sheets.find((sheet) => sheet.sheetId === 'sheet-main')!;

  assert.equal(diff.hasChanges, true);
  assert.deepEqual(
    diff.sheets.map((sheet) => sheet.sheetId),
    ['sheet-main', 'sheet-current-only', 'sheet-target-only']
  );

  // Header change is captured with before/after text.
  assert.equal(main.headerChanged, true);
  assert.deepEqual(main.otherChanges, [
    'Sheet description: "Main signal flow" → "Main signal flow, updated"',
  ]);

  const devices = new Map(main.devices.map((d) => [d.id, d]));
  assert.equal(devices.get('dev-display')?.kind, 'unchanged');
  assert.equal(devices.get('dev-dsp')?.kind, 'unchanged');
  assert.equal(devices.get('dev-new')?.kind, 'added');
  assert.equal(devices.get('dev-new')?.label, 'NEW-01');
  assert.equal(devices.get('dev-new')?.target?.id, 'dev-new');
  assert.equal(devices.get('dev-old')?.kind, 'removed');
  assert.equal(devices.get('dev-old')?.current?.id, 'dev-old');
  assert.equal(devices.get('dev-move')?.kind, 'moved');
  assert.equal(devices.get('dev-move')?.detail, 'moved (0, +40) px');
  assert.equal(devices.get('dev-edit')?.kind, 'changed');
  assert.equal(devices.get('dev-edit')?.detail, 'model changed; location changed');

  const cables = new Map(main.cables.map((c) => [c.id, c]));
  assert.equal(cables.get('cab-keep')?.kind, 'unchanged');
  assert.equal(cables.get('cab-add')?.kind, 'added');
  assert.equal(cables.get('cab-add')?.label, 'C-ADD-01');
  assert.equal(cables.get('cab-remove')?.kind, 'removed');
  assert.equal(cables.get('cab-change')?.kind, 'changed');
  assert.equal(cables.get('cab-change')?.detail, 'route changed');

  const zones = new Map(main.zones.map((z) => [z.id, z]));
  assert.equal(zones.get('zone-keep')?.kind, 'unchanged');
  assert.equal(zones.get('zone-move')?.kind, 'moved');
  assert.equal(zones.get('zone-move')?.detail, 'moved (+40, 0) px');
  assert.equal(zones.get('zone-new')?.kind, 'added');
  assert.equal(zones.get('zone-gone')?.kind, 'removed');

  const currentOnly = diff.sheets.find((sheet) => sheet.sheetId === 'sheet-current-only')!;
  assert.equal(currentOnly.presence, 'current-only');
  assert.equal(currentOnly.hasChanges, true);
  assert.equal(currentOnly.devices[0].kind, 'removed');

  const targetOnly = diff.sheets.find((sheet) => sheet.sheetId === 'sheet-target-only')!;
  assert.equal(targetOnly.presence, 'target-only');
  assert.equal(targetOnly.hasChanges, true);
  assert.equal(targetOnly.devices[0].kind, 'added');

  assert.deepEqual(
    diff.metadataChanges.map((change) => change.field),
    ['client', 'revision', 'revisions']
  );
  assert.equal(diff.metadataChanges[0].current, 'North Campus');
  assert.equal(diff.metadataChanges[0].target, 'South Campus');
  assert.equal(diff.metadataChanges[2].current, 'None');
  assert.match(diff.metadataChanges[2].target, /^2 entries · latest B$/);

  assert.deepEqual(diff.totals, {
    addedDevices: 2,
    removedDevices: 2,
    movedDevices: 1,
    changedDevices: 1,
    addedCables: 1,
    removedCables: 1,
    changedCables: 1,
    changedZones: 3,
    changedSheets: 3,
    metadataChanges: 3,
    projectChanges: 0,
  });
  assert.equal(main.changeCount, 11);
  assert.equal(diff.totalChangeCount, 18);
});

test('detects annotation-only changes on a shared sheet', () => {
  const current = currentSnapshot();
  const target: ProjectSnapshot = JSON.parse(JSON.stringify(current));
  target.sheets[0].annotations = [
    {
      id: 'pin-1',
      x: 120,
      y: 240,
      author: 'Reviewer',
      comment: 'Check cable route',
      status: 'open',
      createdAt: '2026-12-20T09:00:00.000Z',
    },
  ];

  const diff = compareProjectRevisions(current, target);
  const main = diff.sheets[0];

  assert.equal(diff.hasChanges, true);
  assert.equal(main.headerChanged, false);
  assert.deepEqual(main.otherChanges, ['Annotations: 0 → 1']);
  assert.equal(main.changeCount, 1);
  assert.equal(diff.totals.changedSheets, 1);
  assert.equal(diff.totals.metadataChanges, 0);
});

test('reports non-title project state, active sheet, and sheet order changes', () => {
  const current = currentSnapshot();
  const target: ProjectSnapshot = JSON.parse(JSON.stringify(current));
  target.activeSheetId = 'sheet-current-only';
  target.sheets = [...target.sheets].reverse();
  target.metadata.signOff = {
    signed: true,
    signee: 'A. Engineer',
    signedAt: '2026-12-20T10:00:00.000Z',
  };
  target.metadata.commissioningSignOff = {
    acceptanceStatus: 'in-progress',
    leadTechnician: 'J. Tech',
  };
  target.metadata.physicalLayout = {
    nodes: [{ key: 'Room A', x: 100, y: 100 }],
    links: [],
    settings: {
      sameLocationMeters: 6,
      endpointLoopMeters: 1.5,
      slackPercent: 15,
      roundingIncrementMeters: 0.5,
    },
  };
  target.metadata.preflight = {
    disabledRules: {
      'duplicate-ip': {
        reason: 'Static lab IP plan approved',
        disabledAt: '2026-12-20T09:00:00.000Z',
      },
    },
  };
  target.metadata.bomEstimating = {
    currency: 'USD',
    laborRate: 85,
    cableLaborHoursPerRun: 0.5,
  };

  const diff = compareProjectRevisions(current, target);

  assert.equal(diff.hasChanges, true);
  assert.equal(diff.metadataChanges.length, 0);
  assert.equal(diff.totals.changedSheets, 0);
  assert.deepEqual(
    diff.projectChanges.map((change) => change.field),
    [
      'signOff',
      'commissioningSignOff',
      'physicalLayout',
      'preflight',
      'bomEstimating',
      'activeSheetId',
      'sheetOrder',
    ]
  );
  const byField = new Map(diff.projectChanges.map((change) => [change.field, change]));
  assert.equal(byField.get('signOff')?.current, 'Not set');
  assert.equal(byField.get('signOff')?.target, 'Signed by A. Engineer');
  assert.equal(byField.get('commissioningSignOff')?.target, 'in-progress · Lead: J. Tech');
  assert.equal(byField.get('physicalLayout')?.target, '1 location · 0 routes · 15% slack');
  assert.equal(byField.get('preflight')?.target, '1 disabled rule');
  assert.equal(byField.get('bomEstimating')?.target, 'USD');
  assert.equal(byField.get('activeSheetId')?.current, 'AV-101 — Main AV Schematic');
  assert.equal(byField.get('activeSheetId')?.target, 'AV-100 — Removed Sheet');
  assert.equal(byField.get('sheetOrder')?.current, 'AV-101 → AV-100');
  assert.equal(byField.get('sheetOrder')?.target, 'AV-100 → AV-101');
  assert.equal(diff.totals.projectChanges, 7);
  assert.equal(diff.totalChangeCount, 7);
});

test('reports edited complex settings even when their summaries match', () => {
  const current = currentSnapshot();
  current.metadata.bomEstimating = {
    currency: 'USD',
    laborRate: 85,
    cableLaborHoursPerRun: 0.5,
  };
  const target: ProjectSnapshot = JSON.parse(JSON.stringify(current));
  target.metadata.bomEstimating = {
    currency: 'USD',
    laborRate: 110,
    cableLaborHoursPerRun: 0.5,
  };

  const diff = compareProjectRevisions(current, target);

  assert.equal(diff.hasChanges, true);
  assert.equal(diff.projectChanges.length, 1);
  assert.equal(diff.projectChanges[0].field, 'bomEstimating');
  assert.equal(diff.projectChanges[0].current, 'USD');
  assert.equal(diff.projectChanges[0].target, 'USD (edited)');
});

test('reports field test plan and punch list changes', () => {
  const current = currentSnapshot();
  const target: ProjectSnapshot = JSON.parse(JSON.stringify(current));
  const now = new Date('2026-12-22T10:00:00.000Z');
  const fieldTarget = { sheetId: 'sheet-main', targetType: 'sheet' as const };
  target.metadata.fieldTestPlan = {
    tests: [createFieldTestCase({ id: 'ft-1', title: 'Verify signal', target: fieldTarget, now })],
    punchItems: [createPunchItem({ id: 'pi-1', title: 'Fix cable', target: fieldTarget, now })],
    updatedAt: now.toISOString(),
  };

  const diff = compareProjectRevisions(current, target);
  const change = diff.projectChanges.find((item) => item.field === 'fieldTestPlan');
  assert.ok(change);
  assert.equal(change!.current, 'Not set');
  assert.match(change!.target, /1 test \(0 passed\)/);
  assert.match(change!.target, /1 open punch item/);
});
