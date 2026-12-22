import test from 'node:test';
import assert from 'node:assert/strict';
import { CanvasSheet, PhysicalLayout, PlacedDevice, ProjectMetadata } from '../types/cad';
import { createLocationMapPdf } from './locationMapPdf';
import { DEFAULT_LENGTH_ESTIMATE_SETTINGS, METERS_PER_FOOT } from './measurementUnits';
import { makeLocationKey } from './physicalLayout';

function device(id: string, location: string): PlacedDevice {
  return {
    id,
    templateId: `tpl-${id}`,
    deviceTag: id.toUpperCase(),
    model: 'Test Model',
    manufacturer: 'Extron',
    category: 'dsp',
    x: 100,
    y: 100,
    width: 200,
    height: 100,
    location,
    inputs: [
      { id: 'in', name: 'IN', direction: 'input', signalCategory: 'video', connectorType: 'HDMI' },
    ],
    outputs: [
      { id: 'out', name: 'OUT', direction: 'output', signalCategory: 'video', connectorType: 'HDMI' },
    ],
  };
}

test('creates a multi-section Location Map PDF with imperial values', () => {
  const rack = device('rack', 'AV Rack 01');
  const display = device('display', 'Display Wall');
  const sheet: CanvasSheet = {
    id: 's1',
    name: 'Main',
    sheetNumber: 'AV-101',
    description: '',
    devices: [rack, display],
    cables: [
      {
        id: 'c1',
        cableIdTag: 'V1001',
        fromDeviceId: 'rack',
        fromPortId: 'out',
        toDeviceId: 'display',
        toPortId: 'in',
        color: '#38bdf8',
        signalCategory: 'video',
        cableType: 'HDMI',
        lineStyle: 'orthogonal',
        lengthMeters: 5,
      },
    ],
    annotations: [],
  };
  const layout: PhysicalLayout = {
    nodes: [
      { key: makeLocationKey('AV Rack 01')!, x: 44, y: 44 },
      { key: makeLocationKey('Display Wall')!, x: 400, y: 100 },
    ],
    links: [
      {
        id: 'r1',
        fromLocationKey: makeLocationKey('AV Rack 01')!,
        toLocationKey: makeLocationKey('Display Wall')!,
        horizontalMeters: 30 * METERS_PER_FOOT,
        verticalMeters: 10 * METERS_PER_FOOT,
        routeType: 'cable-tray',
      },
    ],
    settings: { ...DEFAULT_LENGTH_ESTIMATE_SETTINGS },
  };
  const metadata: ProjectMetadata = {
    id: 'p1',
    name: 'PDF Test',
    client: 'Client',
    location: 'Room 1',
    engineer: 'Engineer',
    company: 'Integrator',
    revision: 'Rev A',
    date: '2026-12-22',
    notes: '',
    physicalLayout: layout,
  };

  const doc = createLocationMapPdf({ sheets: [sheet], metadata, system: 'imperial' });
  assert.ok(doc.getNumberOfPages() >= 3);
  assert.ok(doc.output('arraybuffer').byteLength > 2000);
});
