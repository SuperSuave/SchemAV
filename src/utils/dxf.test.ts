import test from 'node:test';
import assert from 'node:assert/strict';
import { CanvasSheet, ProjectMetadata } from '../types/cad';
import {
  dxfDraftsToPlacedDevices,
  exportProjectToDxf,
  parseDxfDevices,
} from './dxf';

function makeSheets(): CanvasSheet[] {
  return [
    {
      id: 'sheet-1',
      name: 'Main Schematic',
      sheetNumber: 'AV-101',
      description: 'Audio system',
      devices: [
        {
          id: 'dev-1',
          deviceTag: 'DSP-01',
          templateId: 'tpl-1',
          customName: 'Main DSP',
          model: 'DSP-X',
          manufacturer: 'AVCorp',
          category: 'dsp',
          x: 120,
          y: 140,
          width: 200,
          height: 120,
          inputs: [],
          outputs: [],
        },
      ],
      cables: [
        {
          id: 'cable-1',
          cableIdTag: 'AV-101-C01',
          fromDeviceId: 'dev-1',
          fromPortId: 'out-1',
          toDeviceId: 'dev-1',
          toPortId: 'in-1',
          signalCategory: 'audio-line',
          cableType: 'XLR',
          color: '#38bdf8',
          lineStyle: 'orthogonal',
          lengthMeters: 10,
          waypoints: [{ x: 300, y: 200 }],
          commissioning: { status: 'verified' },
        },
      ],
      annotations: [
        { id: 'pin-1', x: 220, y: 180, author: 'AM', comment: 'Check gain', status: 'open', createdAt: '2026-12-22' },
      ],
      symbols: [
        { id: 'sym-1', category: 'text-box', variant: 'note', text: 'Rack 01', x: 420, y: 200 },
      ],
      locationGroups: [
        {
          id: 'loc-1',
          name: 'AV Rack 01',
          kind: 'rack',
          x: 80,
          y: 80,
          width: 320,
          height: 260,
        },
      ],
    } as unknown as CanvasSheet,
  ];
}

const metadata: ProjectMetadata = {
  id: 'proj-dxf',
  name: 'DXF Test Project',
  client: '',
  location: '',
  engineer: '',
  company: '',
  revision: 'Rev A',
  date: '2026-12-22',
  notes: '',
  revisions: [],
};

test('exportProjectToDxf writes layered R2000 ASCII DXF entities', () => {
  const dxf = exportProjectToDxf(makeSheets(), metadata);
  assert.match(dxf, /AC1015/);
  assert.match(dxf, /\nLAYER\n/);
  assert.match(dxf, /\nDEVICES\n/);
  assert.match(dxf, /\nCABLES\n/);
  assert.match(dxf, /\nZONES\n/);
  assert.match(dxf, /\nLWPOLYLINE\n/);
  assert.match(dxf, /\nDSP-01\n/);
  assert.match(dxf, /\nAV-101-C01\n/);
  assert.match(dxf, /\nAV Rack 01\n/);
  assert.match(dxf, /AM: Check gain/);
  assert.match(dxf, /\nEOF\n$/);
  // Text labels must be unique-ified and ASCII-safe.
  assert.ok(!dxf.includes('undefined'));
});

test('parseDxfDevices extracts text labels matched to closed polylines', () => {
  const dxf = [
    '0', 'SECTION', '2', 'ENTITIES',
    '0', 'LWPOLYLINE', '8', 'ROOM', '90', '4', '70', '1',
    '10', '100', '20', '100',
    '10', '260', '20', '100',
    '10', '260', '20', '200',
    '10', '100', '20', '200',
    '0', 'TEXT', '8', 'LABELS', '10', '120', '20', '150', '40', '10', '1', 'DSP-01',
    '0', 'TEXT', '8', 'LABELS', '10', '400', '20', '150', '40', '10', '1', 'Free Label',
    '0', 'CIRCLE', '8', 'ROOM', '10', '500', '20', '300', '40', '25',
    '0', 'ENDSEC', '0', 'EOF',
  ].join('\n');
  const result = parseDxfDevices(dxf);
  assert.equal(result.labelCount, 2);
  assert.equal(result.boxCount, 2);
  assert.equal(result.devices.length, 2);
  const dsp = result.devices.find((d) => d.label === 'DSP-01');
  assert.ok(dsp);
  assert.equal(dsp?.width, 160);
  assert.equal(dsp?.height, 100);
  assert.equal(dsp?.layer, 'LABELS');
  const free = result.devices.find((d) => d.label === 'Free Label');
  assert.ok(free);
  assert.equal(free?.width, 180);
  assert.ok(result.devices.every((d) => d.x >= 0 && d.y >= 0));
});

test('parseDxfDevices round-trips exported project geometry and handles empty input', () => {
  const exported = exportProjectToDxf(makeSheets(), metadata);
  const parsed = parseDxfDevices(exported);
  assert.ok(parsed.devices.some((d) => d.label === 'DSP-01'));
  assert.ok(parsed.devices.length >= 1);
  assert.equal(parsed.warnings.filter((w) => w.includes('No TEXT')).length, 0);

  const placed = dxfDraftsToPlacedDevices(parsed.devices);
  assert.equal(placed.length, parsed.devices.length);
  assert.ok(placed.every((d) => d.templateId === 'dxf-imported' && d.deviceTag));
  assert.ok(placed.some((d) => d.notes?.includes('DXF')));

  const empty = parseDxfDevices('0\nSECTION\n2\nENTITIES\n0\nENDSEC\n0\nEOF');
  assert.equal(empty.devices.length, 0);
  assert.ok(empty.warnings.length > 0);
});
