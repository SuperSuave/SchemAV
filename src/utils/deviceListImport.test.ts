import test from 'node:test';
import assert from 'node:assert/strict';
import { buildXlsxArrayBuffer } from './xlsx';
import {
  DEVICE_IMPORT_CSV_TEMPLATE,
  deviceDraftsToPlacedDevices,
  deviceRowsToDrafts,
  parseCsvRows,
  parseDeviceListCsv,
  parseDeviceListRows,
  parseDeviceListXlsx,
  readXlsxRows,
} from './deviceListImport';

test('parseCsvRows handles quotes, escaped quotes, and embedded commas', () => {
  const rows = parseCsvRows('Tag,Name,Notes\nDSP-01,"Main DSP","Uses ""A"" input, rack 1"\n\nAMP-01,"Amp, 2ch",OK');
  assert.equal(rows.length, 3);
  assert.equal(rows[1][1], 'Main DSP');
  assert.equal(rows[1][2], 'Uses "A" input, rack 1');
  assert.equal(rows[2][1], 'Amp, 2ch');
});

test('parseDeviceListCsv parses template rows, quantities, ports, and aliases', () => {
  const parsed = parseDeviceListCsv(DEVICE_IMPORT_CSV_TEMPLATE);
  assert.equal(parsed.errors.length, 0);
  assert.equal(parsed.rows.length, 3);
  assert.equal(parsed.totalDevices, 4);
  const first = parsed.rows[0];
  assert.equal(first.deviceTag, 'DSP-01');
  assert.equal(first.category, 'dsp');
  assert.equal(first.signalCategory, 'audio-line');
  assert.equal(first.connectorType, 'Euroblock');
  assert.deepEqual(first.inputs, ['IN 1', 'IN 2', 'Dante 1']);
  assert.deepEqual(first.outputs, ['OUT 1', 'OUT 2', 'Dante 1']);
  assert.equal(first.serialNumber, 'SN-001');
  assert.equal(parsed.rows[2].quantity, 2);

  const drafts = deviceRowsToDrafts(parsed.rows);
  assert.equal(drafts.length, 4);
  const spareCopies = drafts.filter((d) => d.customName.startsWith('Spare DSP'));
  assert.deepEqual(spareCopies.map((d) => d.deviceTag), ['DSP-03', 'DSP-03-2']);
  assert.equal(spareCopies[1].serialNumber, undefined);
});

test('parseDeviceListRows accepts numeric port counts and normalizes enums', () => {
  const rows = [
    ['Asset Tag', 'Description', 'Make', 'Model No', 'Type', 'Room', 'Qty', 'Inputs', 'Outputs', 'Signal', 'Connector'],
    ['SW-01', 'Network Switch', 'NetCo', 'NS-24', 'Network Switch', 'IDF', '1', '24', '2', 'PoE', 'RJ45'],
    ['', '', '', '', '', '', '', '', '', '', ''],
    ['CAM-01', '', 'CamCo', 'CAM-4K', 'Camera', 'Ceiling', '3', '', '', 'Video', 'HDMI'],
  ];
  const parsed = parseDeviceListRows(rows);
  assert.equal(parsed.errors.length, 0);
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.rows[0].category, 'network');
  assert.equal(parsed.rows[0].signalCategory, 'network');
  assert.equal(parsed.rows[0].connectorType, 'RJ45');
  assert.equal(parsed.rows[0].inputs.length, 24);
  assert.equal(parsed.rows[0].outputs.length, 2);
  assert.equal(parsed.rows[1].category, 'video-source');
  assert.equal(parsed.totalDevices, 4);
});

test('parseDeviceListRows reports missing headers and limit issues', () => {
  const bad = parseDeviceListRows([['Foo', 'Bar'], ['1', '2']]);
  assert.equal(bad.rows.length, 0);
  assert.match(bad.errors[0], /headers/i);

  const tooMany = parseDeviceListRows([
    ['Tag', 'Model', 'Qty'],
    ['A', 'M', '100'],
    ['B', 'M', '100'],
    ['C', 'M', '100'],
    ['D', 'M', '100'],
    ['E', 'M', '100'],
    ['F', 'M', '50'],
  ]);
  assert.equal(tooMany.rows.length, 5);
  assert.equal(tooMany.totalDevices, 500);
  assert.match(tooMany.errors[0], /limit/i);

  const blankLine = parseDeviceListRows([['Tag', 'Model'], ['', ''], ['A', 'M']]);
  assert.equal(blankLine.rows.length, 1);
  const badRow = parseDeviceListRows([['Tag', 'Model'], ['A', 'M'], ['', '', '']]);
  assert.equal(badRow.rows.length, 1);
});

test('readXlsxRows and parseDeviceListXlsx read the first worksheet', async () => {
  const buffer = await buildXlsxArrayBuffer([
    {
      name: 'Devices',
      rows: [
        ['Tag', 'Name', 'Manufacturer', 'Model', 'Category', 'Quantity', 'Inputs', 'Outputs'],
        ['DSP-01', 'Main DSP', 'AVCorp', 'DSP-X', 'DSP', 1, 2, 2],
        ['AMP-01', 'Amp 2ch', 'AVCorp', 'AMP-2', 'Amplifier', 2, 'CH 1;CH 2', 'OUT 1;OUT 2'],
      ],
    },
  ]);
  const { rows } = await readXlsxRows(buffer);
  assert.equal(rows.length, 3);
  assert.equal(rows[1][0], 'DSP-01');
  assert.equal(rows[1][4], 'DSP');
  assert.equal(rows[2][1], 'Amp 2ch');

  const parsed = await parseDeviceListXlsx(new Uint8Array(buffer));
  assert.equal(parsed.errors.length, 0);
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.totalDevices, 3);
  assert.equal(parsed.rows[0].category, 'dsp');
  assert.deepEqual(parsed.rows[0].inputs, ['IN 1', 'IN 2']);
  assert.equal(parsed.rows[1].category, 'amplifier');
  assert.equal(parsed.rows[1].connectorType, 'Euroblock');
});

test('deviceDraftsToPlacedDevices creates gridded devices with unique tags and ports', () => {
  const parsed = parseDeviceListRows([
    ['Tag', 'Name', 'Model', 'Category', 'Quantity', 'Inputs', 'Outputs', 'Signal', 'Serial Number'],
    ['DSP-01', 'Main DSP', 'DSP-X', 'DSP', 2, 'IN A;IN B', 'OUT A', 'Dante', 'SN-1'],
  ]);
  const drafts = deviceRowsToDrafts(parsed.rows);
  const devices = deviceDraftsToPlacedDevices(drafts, {
    startX: 100,
    startY: 80,
    columns: 2,
    existingTags: ['DSP-01'],
  });
  assert.equal(devices.length, 2);
  assert.equal(devices[0].deviceTag, 'DSP-01-2');
  assert.equal(devices[1].deviceTag, 'DSP-01-2-2');
  assert.equal(devices[0].x, 100);
  assert.equal(devices[1].x, 380);
  assert.equal(devices[1].y, 80);
  assert.equal(devices[0].inputs.length, 2);
  assert.equal(devices[0].outputs[0].signalCategory, 'dante');
  assert.equal(devices[0].commissioning?.serialNumber, 'SN-1');
  assert.equal(devices[1].commissioning, undefined);
  assert.ok(devices.every((d) => d.id && d.id.startsWith('dev-import-')));
});
