import test from 'node:test';
import assert from 'node:assert/strict';
import { CableConnection, CanvasSheet, DeviceCommissioningRecord, PlacedDevice } from '../types/cad';
import {
  COMMISSIONING_IMPORT_CSV_TEMPLATE,
  COMMISSIONING_IMPORT_HEADERS,
  applyCommissioningImport,
  parseCommissioningCsv,
  parseCommissioningRows,
  parseCommissioningXlsx,
} from './commissioningImport';
import { parseCsvRows } from './deviceListImport';
import { buildXlsxArrayBuffer } from './xlsx';

function makeDevice(
  id: string,
  options: {
    tag?: string;
    customName?: string;
    model?: string;
    commissioning?: DeviceCommissioningRecord;
  } = {}
): PlacedDevice {
  return {
    id,
    templateId: 'tpl',
    ...(options.tag ? { deviceTag: options.tag } : {}),
    ...(options.customName ? { customName: options.customName } : {}),
    model: options.model || 'Model X',
    manufacturer: 'Extron',
    category: 'dsp',
    x: 100,
    y: 100,
    width: 240,
    height: 160,
    inputs: [],
    outputs: [],
    ...(options.commissioning ? { commissioning: options.commissioning } : {}),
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

const photoEvidence = {
  id: 'ev-1',
  kind: 'photo' as const,
  dataUrl: 'data:image/png;base64,AAAA',
  capturedAt: '2026-12-20T09:00:00.000Z',
};

function makeSheets(): CanvasSheet[] {
  const d1 = makeDevice('d1', {
    tag: 'SW-01',
    customName: 'Video Switcher',
    model: 'SW-8',
    commissioning: {
      status: 'pending',
      notes: 'Existing note',
      evidence: [photoEvidence],
    },
  });
  const d2 = makeDevice('d2', {
    tag: 'DSP-01',
    customName: 'Main DSP',
    model: 'DSP-X',
    commissioning: { status: 'pending' },
  });
  const d3 = makeDevice('d3', {
    customName: 'Ceiling Speaker 1',
    model: 'SP-6',
    commissioning: { status: 'verified' },
  });
  const d6 = makeDevice('d6', { customName: 'Amp A', model: 'AMP-2' });
  const d7 = makeDevice('d7', { customName: 'Amp B', model: 'AMP-2' });

  const c1 = makeCable('c1', 'V1001', 'd1', 'd2', {
    isCrossSheet: true,
    fromSheetId: 's1',
    toSheetId: 's2',
    commissioning: {
      status: 'pulled',
      testedBy: 'Initial Tech',
      evidence: [photoEvidence],
    },
  });
  const c2 = makeCable('c2', 'A1001', 'd1', 'd2', {
    commissioning: { status: 'fault', faultNote: 'Open shield' },
  });

  return [
    {
      id: 's1',
      name: 'Rack Sheet',
      sheetNumber: 'AV-101',
      description: '',
      devices: [d1, d2, d6, d7],
      cables: [c1, c2],
      annotations: [],
    },
    {
      id: 's2',
      name: 'Display Sheet',
      sheetNumber: 'AV-102',
      description: '',
      devices: [d3],
      cables: [{ ...c1 }],
      annotations: [],
    },
  ];
}

function rowFromMap(values: Record<number, string>): string[] {
  return Array.from({ length: COMMISSIONING_IMPORT_HEADERS.length }, (_, index) => values[index] ?? '');
}

test('CSV template parses into valid cable and device updates', () => {
  const sheets = makeSheets();
  const rows = parseCsvRows(COMMISSIONING_IMPORT_CSV_TEMPLATE);
  assert.equal(rows.length, 3);
  for (const row of rows) {
    assert.equal(row.length, COMMISSIONING_IMPORT_HEADERS.length);
  }

  const result = parseCommissioningCsv(COMMISSIONING_IMPORT_CSV_TEMPLATE, sheets);
  assert.deepEqual(result.errors, []);
  assert.equal(result.receivedRows, 2);
  assert.equal(result.matchedRows, 2);
  assert.equal(result.updates.length, 2);

  const cableUpdate = result.updates.find((update) => update.type === 'cable');
  assert.ok(cableUpdate);
  assert.equal(cableUpdate.id, 'c1');
  assert.equal(cableUpdate.tag, 'V1001');
  assert.deepEqual(cableUpdate.patch, {
    status: 'verified',
    continuityResult: 'pass',
    measuredLengthMeters: 12.5,
    signalTestNote: '1080p60 locked at display',
    testedBy: 'A. Tech',
  });

  const deviceUpdate = result.updates.find((update) => update.type === 'device');
  assert.ok(deviceUpdate);
  assert.equal(deviceUpdate.id, 'd2');
  assert.equal(deviceUpdate.tag, 'DSP-01');
  assert.deepEqual(deviceUpdate.patch, {
    status: 'verified',
    serialNumber: 'SN-DSP-001',
    macAddress: 'AA:BB:CC:DD:EE:01',
    firmwareVersion: '3.2.1',
    verifiedIp: '10.10.20.15',
    installedLocation: 'AV Rack 01',
    verifiedBy: 'A. Tech',
    notes: 'Commissioned',
  });
});

test('header aliases, case-insensitive tags, inference, and device matching work', () => {
  const sheets = makeSheets();
  const csv = [
    'type,TAG,status,Length (m),Continuity Result,Signal Note,Serial,MAC,Firmware,IP Address,Location,Verified By,Notes',
    ',v1001,signal verified,15.25,passed,1080p ok,,,,,,,,',
    'device,Main DSP,config,,,,SN-9,aabbccddeeff,2.0.1,10.0.0.9,Rack 1,Tech,Note',
  ].join('\n');

  const result = parseCommissioningCsv(csv, sheets);
  assert.deepEqual(result.errors, []);
  assert.equal(result.updates.length, 2);

  const cableUpdate = result.updates[0];
  assert.equal(cableUpdate.type, 'cable');
  assert.equal(cableUpdate.id, 'c1');
  assert.deepEqual(cableUpdate.patch, {
    status: 'verified',
    continuityResult: 'pass',
    measuredLengthMeters: 15.25,
    signalTestNote: '1080p ok',
  });

  const deviceUpdate = result.updates[1];
  assert.equal(deviceUpdate.type, 'device');
  assert.equal(deviceUpdate.id, 'd2');
  assert.deepEqual(deviceUpdate.patch, {
    status: 'configured',
    serialNumber: 'SN-9',
    macAddress: 'AA:BB:CC:DD:EE:FF',
    firmwareVersion: '2.0.1',
    verifiedIp: '10.0.0.9',
    installedLocation: 'Rack 1',
    verifiedBy: 'Tech',
    notes: 'Note',
  });

  // Devices also match by custom name and by a unique model.
  const byName = parseCommissioningCsv('Type,ID,Status\nDevice,Ceiling Speaker 1,verified', sheets);
  assert.deepEqual(byName.errors, []);
  assert.equal(byName.updates[0]?.id, 'd3');

  const byModel = parseCommissioningCsv('Type,ID,Status\nDevice,SW-8,mounted', sheets);
  assert.deepEqual(byModel.errors, []);
  assert.equal(byModel.updates[0]?.id, 'd1');
  assert.deepEqual(byModel.updates[0]?.patch, { status: 'mounted' });
});

test('invalid rows report row-numbered errors and are skipped', () => {
  const sheets = makeSheets();
  const rows = [
    [...COMMISSIONING_IMPORT_HEADERS],
    rowFromMap({ 0: 'Cable', 1: 'V1001', 2: 'bogus' }),
    rowFromMap({ 0: 'Cable', 1: 'V1001', 4: 'ten' }),
    rowFromMap({ 0: 'Device', 1: 'DSP-01', 9: 'ZZ' }),
    rowFromMap({ 0: 'Cable', 1: 'NO-SUCH', 2: 'pulled' }),
    rowFromMap({ 0: 'Cable', 1: '', 2: 'pulled' }),
    rowFromMap({ 0: 'Gizmo', 1: 'V1001', 2: 'pulled' }),
    rowFromMap({ 0: 'Device', 1: 'AMP-2', 2: 'verified' }),
    rowFromMap({ 0: 'Cable', 1: 'V1001' }),
    rowFromMap({}),
  ];

  const result = parseCommissioningRows(rows, sheets);
  assert.equal(result.updates.length, 0);
  assert.equal(result.matchedRows, 0);
  assert.equal(result.receivedRows, 8);
  assert.equal(result.errors.length, 8);
  const expectedSnippets = [
    'Row 2: invalid cable status "bogus"',
    'Row 3: measured length "ten" must be a positive number of meters',
    'Row 4: MAC address "ZZ" is not valid',
    'Row 5: no cable with ID "NO-SUCH"',
    'Row 6: missing ID',
    'Row 7: unknown Type "Gizmo"',
    'Row 8: "AMP-2" matches 2 devices',
    'Row 9: no values to update for cable "V1001"',
  ];
  expectedSnippets.forEach((snippet, index) => {
    assert.ok(
      result.errors[index].includes(snippet),
      `Expected "${result.errors[index]}" to include "${snippet}"`
    );
  });

  // Invalid continuity and device status are also reported.
  const more = parseCommissioningCsv(
    [
      'Type,ID,Status,Continuity',
      'Cable,V1001,pulled,maybe',
      'Device,DSP-01,shipped,',
    ].join('\n'),
    sheets
  );
  assert.equal(more.updates.length, 0);
  assert.equal(more.errors.length, 2);
  assert.match(more.errors[0], /Row 2: invalid continuity result "maybe"/);
  assert.match(more.errors[1], /Row 3: invalid device status "shipped"/);
});

test('missing header or ID column returns a helpful error', () => {
  const sheets = makeSheets();
  const empty = parseCommissioningRows([], sheets);
  assert.equal(empty.updates.length, 0);
  assert.match(empty.errors[0], /file is empty/i);

  const noId = parseCommissioningRows(
    [
      ['Name', 'Status'],
      ['DSP-01', 'verified'],
    ],
    sheets
  );
  assert.equal(noId.updates.length, 0);
  assert.match(noId.errors[0], /Missing ID column/i);
});

test('a tag shared by a cable and a device requires the Type column', () => {
  const sheets: CanvasSheet[] = [
    {
      id: 's1',
      name: 'Sheet 1',
      sheetNumber: 'AV-101',
      description: '',
      devices: [makeDevice('d1', { tag: 'C2000', model: 'M1' })],
      cables: [makeCable('c1', 'C2000', 'd1', 'd1')],
      annotations: [],
    },
  ];
  const result = parseCommissioningCsv('Type,ID,Status\n,C2000,verified', sheets);
  assert.equal(result.updates.length, 0);
  assert.match(result.errors[0], /matches both a cable and a device/i);

  const withType = parseCommissioningCsv('Type,ID,Status\nCable,C2000,verified', sheets);
  assert.deepEqual(withType.errors, []);
  assert.equal(withType.updates[0]?.type, 'cable');
  assert.equal(withType.updates[0]?.id, 'c1');
});

test('applyCommissioningImport updates cross-sheet cables, keeps evidence, and does not mutate inputs', () => {
  const sheets = makeSheets();
  const beforeJson = JSON.stringify(sheets);
  const csv = [
    'Type,ID,Status,Continuity,Measured Length (m),Serial Number,Notes,Updated At',
    'Cable,V1001,,pass,7.5,,,2026-12-20T08:30:00.000Z',
    'Device,SW-01,mounted,,,,Replaced faceplate',
  ].join('\n');

  const parsed = parseCommissioningCsv(csv, sheets);
  assert.deepEqual(parsed.errors, []);
  assert.equal(parsed.updates.length, 2);

  const applied = applyCommissioningImport(sheets, parsed);
  assert.equal(applied.updatedCables, 1);
  assert.equal(applied.updatedDevices, 1);
  assert.notEqual(applied.sheets, sheets);
  assert.equal(JSON.stringify(sheets), beforeJson, 'input sheets must not be mutated');

  // Both copies of the cross-sheet cable receive the update and keep existing fields/evidence.
  const cable1 = applied.sheets[0].cables.find((cable) => cable.id === 'c1');
  const cable2 = applied.sheets[1].cables.find((cable) => cable.id === 'c1');
  assert.ok(cable1?.commissioning);
  assert.ok(cable2?.commissioning);
  assert.equal(cable1.commissioning.status, 'pulled', 'blank status keeps the existing status');
  assert.equal(cable2.commissioning.status, 'pulled');
  assert.equal(cable1.commissioning.continuityResult, 'pass');
  assert.equal(cable2.commissioning.continuityResult, 'pass');
  assert.equal(cable1.commissioning.measuredLengthMeters, 7.5);
  assert.equal(cable1.commissioning.testedBy, 'Initial Tech');
  assert.equal(cable1.commissioning.updatedAt, '2026-12-20T08:30:00.000Z');
  assert.deepEqual(cable1.commissioning.evidence, [photoEvidence]);
  assert.notEqual(cable1, sheets[0].cables[0]);

  // Untouched cables stay the same object.
  assert.equal(applied.sheets[0].cables[1], sheets[0].cables[1]);

  // Device evidence is preserved, the new notes replace the old notes, and updatedAt is stamped.
  const device = applied.sheets[0].devices.find((item) => item.id === 'd1');
  assert.ok(device?.commissioning);
  assert.equal(device.commissioning.status, 'mounted');
  assert.equal(device.commissioning.notes, 'Replaced faceplate');
  assert.deepEqual(device.commissioning.evidence, [photoEvidence]);
  assert.ok(device.commissioning.updatedAt && !Number.isNaN(Date.parse(device.commissioning.updatedAt)));

  // Unrelated device on the second sheet is untouched.
  assert.equal(applied.sheets[1].devices[0], sheets[1].devices[0]);
});

test('applyCommissioningImport combines repeated rows for the same item and ignores unknown ids', () => {
  const sheets = makeSheets();
  const parsed = parseCommissioningCsv(
    [
      'Type,ID,Status,Tested By,Notes',
      'Cable,V1001,tested,Tech A,',
      'Cable,V1001,verified,Tech B,',
      'Device,DSP-01,configured,,First',
      'Device,DSP-01,verified,,Second',
    ].join('\n'),
    sheets
  );
  assert.deepEqual(parsed.errors, []);
  const applied = applyCommissioningImport(sheets, parsed);
  const cable = applied.sheets[0].cables.find((item) => item.id === 'c1');
  assert.equal(cable?.commissioning?.status, 'verified');
  assert.equal(cable?.commissioning?.testedBy, 'Tech B');
  const device = applied.sheets[0].devices.find((item) => item.id === 'd2');
  assert.equal(device?.commissioning?.status, 'verified');
  assert.equal(device?.commissioning?.notes, 'Second');

  const emptyApplied = applyCommissioningImport(sheets, {
    updates: [],
    errors: [],
    receivedRows: 0,
    matchedRows: 0,
  });
  assert.equal(emptyApplied.sheets, sheets);
  assert.equal(emptyApplied.updatedCables, 0);
  assert.equal(emptyApplied.updatedDevices, 0);
});

test('parseCommissioningXlsx reads the first worksheet into updates', async () => {
  const sheets = makeSheets();
  const buffer = await buildXlsxArrayBuffer([
    {
      name: 'Commissioning',
      rows: [
        [...COMMISSIONING_IMPORT_HEADERS],
        ['Cable', 'V1001', 'tested', 'pass', 9.5, '1080p ok', '', 'A. Tech'],
        ['Device', 'DSP-01', 'powered', '', '', '', '', '', 'SN-77', 'aabbccddeeff', '1.0', '10.1.1.5', 'Rack 2', 'A. Tech', 'From Excel'],
      ],
    },
  ]);

  const result = await parseCommissioningXlsx(buffer, sheets);
  assert.deepEqual(result.errors, []);
  assert.equal(result.receivedRows, 2);
  assert.equal(result.updates.length, 2);
  const cableUpdate = result.updates.find((update) => update.type === 'cable');
  assert.ok(cableUpdate);
  assert.equal(cableUpdate.patch.status, 'tested');
  assert.equal(cableUpdate.patch.measuredLengthMeters, 9.5);
  assert.equal(cableUpdate.patch.continuityResult, 'pass');
  const deviceUpdate = result.updates.find((update) => update.type === 'device');
  assert.ok(deviceUpdate);
  assert.equal(deviceUpdate.patch.status, 'powered');
  assert.equal(deviceUpdate.patch.serialNumber, 'SN-77');
  assert.equal(deviceUpdate.patch.macAddress, 'AA:BB:CC:DD:EE:FF');
  assert.equal(deviceUpdate.patch.notes, 'From Excel');
});
