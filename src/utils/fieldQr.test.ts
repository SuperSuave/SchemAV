import test from 'node:test';
import assert from 'node:assert/strict';
import { CanvasSheet, ProjectMetadata } from '../types/cad';
import {
  buildCompactFieldQrLink,
  buildFieldQrLink,
  collectFieldQrItems,
  parseFieldQrLink,
  resolveFieldQrInput,
} from './fieldQr';
import { encodeQr } from './qrCode';
import { generateFieldQrLabelCsv } from './fieldQrPdf';

function makeMetadata(): ProjectMetadata {
  return {
    id: 'proj-qr-1',
    name: 'QR Field Project',
    client: 'Acme',
    location: 'HQ',
    engineer: 'Eng',
    company: 'AVCo',
    revision: 'Rev A',
    date: '2026-12-22',
    notes: '',
    revisions: [],
  };
}

function makeSheets(): CanvasSheet[] {
  return [
    {
      id: 'sheet-main',
      name: 'Main Rack',
      sheetNumber: 'AV-101',
      description: '',
      devices: [
        {
          id: 'dev-dsp',
          templateId: 'tpl-dsp',
          customName: 'Main DSP',
          deviceTag: 'DSP-01',
          model: 'DSP-X',
          manufacturer: 'AVCorp',
          category: 'dsp',
          x: 100,
          y: 100,
          width: 180,
          height: 120,
          inputs: [],
          outputs: [],
          commissioning: {
            status: 'fault',
            evidence: [
              {
                id: 'ev-1',
                kind: 'photo',
                dataUrl: 'data:image/jpeg;base64,AAAA',
                capturedAt: '2026-12-22T10:00:00.000Z',
              },
            ],
          },
        },
      ],
      cables: [
        {
          id: 'cable-1',
          cableIdTag: 'AV-101-C01',
          fromDeviceId: 'dev-dsp',
          fromPortId: 'out-1',
          toDeviceId: 'dev-dsp',
          toPortId: 'in-1',
          signalCategory: 'audio-line',
          cableType: 'XLR',
          lengthMeters: 10,
          color: '#38bdf8',
          lineStyle: 'orthogonal',
          waypoints: [],
          commissioning: { status: 'verified' },
        },
      ],
      annotations: [],
      symbols: [],
    },
  ];
}

test('buildFieldQrLink builds a scannable web URL that fits in a QR code', () => {
  const target = {
    projectId: 'proj-qr-1',
    sheetId: 'sheet-main',
    cableId: 'cable-1',
    tag: 'AV-101-C01',
  };
  const link = buildFieldQrLink(target, 'https://schemav.example.com/app/');
  assert.ok(link.startsWith('https://schemav.example.com/app/?'));
  assert.ok(link.includes('field=1'));
  assert.deepEqual(parseFieldQrLink(link), target);
  assert.doesNotThrow(() => encodeQr(link));
  assert.ok(encodeQr(link).size >= 21);
});

test('buildFieldQrLink falls back to compact URI when the full URL exceeds QR capacity', () => {
  const target = {
    projectId: 'p'.repeat(70),
    sheetId: 's'.repeat(50),
    deviceId: 'd'.repeat(40),
    tag: 'LONG-TAG',
  };
  const link = buildFieldQrLink(target, 'https://schemav.example.com/');
  assert.ok(link.startsWith('schemav:field?'));
  assert.deepEqual(parseFieldQrLink(link), target);
  assert.doesNotThrow(() => encodeQr(link));
  assert.equal(buildCompactFieldQrLink(target), link);
});

test('parseFieldQrLink rejects unrelated or incomplete links', () => {
  assert.equal(parseFieldQrLink(''), null);
  assert.equal(parseFieldQrLink('not a link'), null);
  assert.equal(parseFieldQrLink('https://example.com/?p=proj&s=sheet'), null);
  assert.equal(parseFieldQrLink('https://example.com/?field=1&p=proj&s=sheet'), null);
  assert.equal(parseFieldQrLink('schemav:field?p=proj'), null);
  assert.deepEqual(parseFieldQrLink('?field=1&p=proj&s=sheet&d=dev-1'), {
    projectId: 'proj',
    sheetId: 'sheet',
    deviceId: 'dev-1',
  });
});

test('collectFieldQrItems gathers cable and device labels with evidence counts', () => {
  const items = collectFieldQrItems(makeSheets(), makeMetadata(), 'https://schemav.example.com/');
  assert.equal(items.length, 2);
  const cable = items.find((item) => item.kind === 'cable');
  const device = items.find((item) => item.kind === 'device');
  assert.ok(cable && device);
  assert.equal(cable?.label, 'AV-101-C01');
  assert.equal(cable?.sheetId, 'sheet-main');
  assert.equal(cable?.status, 'verified');
  assert.equal(cable?.target.cableId, 'cable-1');
  assert.equal(device?.label, 'DSP-01');
  assert.equal(device?.evidenceCount, 1);
  assert.equal(device?.status, 'fault');
  assert.ok(device?.link.includes('field=1'));

  const deviceByTag = resolveFieldQrInput('DSP-01', items);
  assert.ok(deviceByTag && 'key' in deviceByTag);
  assert.equal(deviceByTag.key, 'device:dev-dsp');
  const cableByTag = resolveFieldQrInput('av-101-c01', items);
  assert.ok(cableByTag && 'key' in cableByTag);
  assert.equal(cableByTag.key, 'cable:cable-1');
  const parsed = resolveFieldQrInput(cable!.link, items);
  assert.ok(parsed && 'sheetId' in parsed && parsed.sheetId === 'sheet-main');
  assert.equal(resolveFieldQrInput('NOPE', items), null);
});

test('generateFieldQrLabelCsv exports BOM CSV rows for DYMO and Brother label software', () => {
  const items = collectFieldQrItems(makeSheets(), makeMetadata(), 'https://schemav.example.com/');
  const csv = generateFieldQrLabelCsv(items);
  assert.equal(csv.charCodeAt(0), 0xfeff);
  const lines = csv.slice(1).split('\r\n');
  assert.equal(lines[0], 'Label,Kind,Sheet,Details,QR Link');
  assert.equal(lines.length, 1 + items.length);
  assert.ok(lines[1].startsWith('DSP-01,device,AV-101,'));
  assert.ok(lines[1].includes('https://schemav.example.com/?field=1'));
  const cableLine = lines.find((line) => line.startsWith('AV-101-C01,'));
  assert.ok(cableLine);
  assert.ok(cableLine!.includes('DSP-01:'));

  // Cells with commas and quotes are escaped so header columns stay aligned.
  const tricky = [
    {
      ...items[0],
      label: 'TAG, "A"',
      subtitle: 'Line 1\nLine 2, "quoted"',
    },
  ];
  const escaped = generateFieldQrLabelCsv(tricky);
  const dataLine = escaped.slice(1).split('\r\n')[1];
  assert.ok(dataLine.startsWith('"TAG, ""A""",device,AV-101,"Line 1\nLine 2, ""quoted""",'));
  assert.equal(generateFieldQrLabelCsv([]).slice(1), 'Label,Kind,Sheet,Details,QR Link');
});
