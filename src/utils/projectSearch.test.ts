import test from 'node:test';
import assert from 'node:assert/strict';
import type { CanvasSheet, PlacedDevice } from '../types/cad';
import { buildProjectSearchIndex, searchProjectIndex } from './projectSearch';

function makeSwDevice(): PlacedDevice {
  return {
    id: 'dev-sw',
    templateId: 'tpl-sw',
    deviceTag: 'SW-01',
    customName: 'Main Matrix Switcher',
    model: 'DTP CrossPoint 4K',
    modelNumber: 'DTP-84',
    manufacturer: 'Extron',
    category: 'video-switch',
    x: 100,
    y: 100,
    width: 280,
    height: 200,
    hostname: 'sw-core-01.local',
    ipAddress: '10.20.1.11',
    location: 'Rack A / U4',
    notes: 'Primary AV matrix',
    inputs: [
      {
        id: 'in-hdmi-1',
        name: 'HDMI In 1',
        direction: 'input',
        signalCategory: 'video',
        connectorType: 'HDMI',
      },
    ],
    outputs: [
      {
        id: 'out-hdmi-1',
        name: 'HDMI Out 1',
        direction: 'output',
        signalCategory: 'video',
        connectorType: 'HDMI',
        description: 'Confidence monitor feed',
      },
    ],
  };
}

function makeDspDevice(): PlacedDevice {
  return {
    id: 'dev-dsp',
    templateId: 'tpl-dsp',
    deviceTag: 'DSP-01',
    productName: 'Core 110f DSP',
    model: 'Core 110f',
    manufacturer: 'Q-SYS',
    category: 'dsp',
    x: 520,
    y: 100,
    width: 280,
    height: 180,
    ipAddress: '10.20.1.20',
    inputs: [
      {
        id: 'dsp-in-1',
        name: 'Analog In 1',
        direction: 'input',
        signalCategory: 'audio-line',
        connectorType: 'Euroblock',
      },
    ],
    outputs: [],
  };
}

function makeDisplayDevice(): PlacedDevice {
  return {
    id: 'dev-disp',
    templateId: 'tpl-disp',
    deviceTag: 'DISP-01',
    customName: 'Lobby Display 1',
    model: 'QM55B',
    modelNumber: 'LH55QMB',
    manufacturer: 'Samsung',
    category: 'display',
    x: 160,
    y: 140,
    width: 240,
    height: 140,
    inputs: [
      {
        id: 'disp-in-1',
        name: 'HDMI In 1',
        direction: 'input',
        signalCategory: 'video',
        connectorType: 'HDMI',
        description: 'Digital signage feed',
      },
    ],
    outputs: [],
  };
}

function makeSheets(): CanvasSheet[] {
  return [
    {
      id: 'sheet-1',
      name: 'Main Conference Room',
      sheetNumber: 'AV-101',
      description: 'Primary display and DSP signal flow',
      devices: [makeSwDevice(), makeDspDevice()],
      cables: [],
      annotations: [],
    },
    {
      id: 'sheet-2',
      name: 'Lobby Displays',
      sheetNumber: 'AV-201',
      description: 'Digital signage displays',
      devices: [makeDisplayDevice()],
      cables: [],
      annotations: [],
    },
  ];
}

test('buildProjectSearchIndex records sheet, device, and port totals', () => {
  const index = buildProjectSearchIndex(makeSheets());
  assert.deepEqual(index.stats, { sheets: 2, devices: 3, ports: 4 });
  assert.equal(index.entries.length, 2 + 3 + 4);
});

test('empty query lists sheets by default and all items per type filter', () => {
  const index = buildProjectSearchIndex(makeSheets());
  const all = searchProjectIndex(index, '   ');

  assert.deepEqual(
    all.results.map((r) => r.sheetId),
    ['sheet-1', 'sheet-2']
  );
  assert.equal(all.results[0].type, 'sheet');
  assert.equal(all.results[0].title, 'Main Conference Room');
  assert.deepEqual(all.counts, { sheet: 2, device: 3, port: 4 });
  assert.equal(all.totalMatches, 9);
  assert.equal(all.filteredMatches, 2);
  assert.equal(all.limited, false);
  assert.equal(all.query, '');

  const devices = searchProjectIndex(index, '', { type: 'device' });
  assert.equal(devices.results.length, 3);
  assert.ok(devices.results.every((r) => r.type === 'device'));

  const ports = searchProjectIndex(index, '', { type: 'port' });
  assert.equal(ports.results.length, 4);
  assert.ok(ports.results.every((r) => r.type === 'port'));

  const limitedSheets = searchProjectIndex(index, '', { limit: 1 });
  assert.equal(limitedSheets.results.length, 1);
  assert.equal(limitedSheets.limited, true);
});

test('finds sheets by number, compact number, name, and description', () => {
  const index = buildProjectSearchIndex(makeSheets());

  const byNumber = searchProjectIndex(index, 'AV-101');
  assert.equal(byNumber.results[0].type, 'sheet');
  assert.equal(byNumber.results[0].sheetId, 'sheet-1');
  assert.equal(byNumber.results[0].matchedField, 'Sheet number');
  assert.deepEqual(byNumber.counts, { sheet: 1, device: 0, port: 0 });

  const byCompact = searchProjectIndex(index, 'av101');
  assert.equal(byCompact.results[0].type, 'sheet');
  assert.equal(byCompact.results[0].sheetId, 'sheet-1');

  const byName = searchProjectIndex(index, 'lobby', { type: 'sheet' });
  assert.equal(byName.results[0].sheetId, 'sheet-2');

  const byDescription = searchProjectIndex(index, 'signage', { type: 'sheet' });
  assert.equal(byDescription.results[0].sheetId, 'sheet-2');
  assert.equal(byDescription.results[0].matchedField, 'Sheet description');
});

test('finds devices by tag and compact tag, ranking the device above its ports', () => {
  const index = buildProjectSearchIndex(makeSheets());

  for (const query of ['sw-01', 'SW-01', 'sw01', 'sw 01']) {
    const response = searchProjectIndex(index, query);
    assert.equal(response.results[0].type, 'device', `query ${query}`);
    assert.equal(response.results[0].id, 'device:sheet-1:dev-sw');
    assert.equal(response.results[0].deviceTag, 'SW-01');
    assert.equal(response.results[0].title, 'Main Matrix Switcher');
    assert.equal(response.results[0].subtitle, 'Extron · DTP-84');
    assert.equal(response.results[0].matchedField, 'Device tag');
    assert.equal(response.counts.device, 1);
    assert.equal(response.counts.port, 2);
    assert.equal(response.counts.sheet, 0);
  }
});

test('finds devices by manufacturer, IP, notes, and product name', () => {
  const index = buildProjectSearchIndex(makeSheets());

  const byManufacturer = searchProjectIndex(index, 'Q-SYS', { type: 'device' });
  assert.equal(byManufacturer.results[0].deviceId, 'dev-dsp');
  assert.equal(byManufacturer.results[0].title, 'Core 110f DSP');

  const byIp = searchProjectIndex(index, '10.20.1.11', { type: 'device' });
  assert.equal(byIp.results[0].deviceId, 'dev-sw');
  assert.equal(byIp.results[0].matchedField, 'IP address');

  const byNotes = searchProjectIndex(index, 'primary av matrix', { type: 'device' });
  assert.equal(byNotes.results[0].deviceId, 'dev-sw');

  const byProduct = searchProjectIndex(index, 'crosspoint', { type: 'device' });
  assert.equal(byProduct.results[0].deviceId, 'dev-sw');
});

test('finds ports by connector/name and returns full navigation context', () => {
  const index = buildProjectSearchIndex(makeSheets());

  const hdmi = searchProjectIndex(index, 'HDMI');
  assert.deepEqual(hdmi.counts, { sheet: 0, device: 0, port: 3 });
  assert.ok(hdmi.results.every((r) => r.type === 'port'));
  assert.ok(hdmi.results.every((r) => r.portConnector === 'HDMI'));
  assert.ok(hdmi.results.some((r) => r.deviceId === 'dev-disp' && r.portId === 'disp-in-1'));

  const limited = searchProjectIndex(index, 'HDMI', { limit: 1 });
  assert.equal(limited.results.length, 1);
  assert.equal(limited.filteredMatches, 3);
  assert.equal(limited.limited, true);

  const wrongType = searchProjectIndex(index, 'HDMI', { type: 'device' });
  assert.equal(wrongType.results.length, 0);
  assert.equal(wrongType.filteredMatches, 0);
  assert.equal(wrongType.limited, false);
  assert.deepEqual(wrongType.counts, { sheet: 0, device: 0, port: 3 });

  const swOutput = searchProjectIndex(index, 'confidence monitor');
  assert.equal(swOutput.results[0].type, 'port');
  assert.equal(swOutput.results[0].deviceId, 'dev-sw');
  assert.equal(swOutput.results[0].portId, 'out-hdmi-1');
  assert.equal(swOutput.results[0].portDirection, 'output');
  assert.equal(swOutput.results[0].portConnector, 'HDMI');
  assert.equal(swOutput.results[0].portSignalCategory, 'video');
  assert.equal(swOutput.results[0].sheetId, 'sheet-1');
  assert.equal(swOutput.results[0].sheetNumber, 'AV-101');
  assert.equal(swOutput.results[0].matchedField, 'Port description');
  assert.equal(swOutput.results[0].subtitle, 'Output · SW-01 · Main Matrix Switcher');
});

test('multi-token queries combine device tags and port fields on the same port', () => {
  const index = buildProjectSearchIndex(makeSheets());

  const composite = searchProjectIndex(index, 'SW-01 HDMI Out');
  assert.equal(composite.totalMatches, 1);
  assert.deepEqual(composite.counts, { sheet: 0, device: 0, port: 1 });
  assert.equal(composite.results[0].type, 'port');
  assert.equal(composite.results[0].deviceId, 'dev-sw');
  assert.equal(composite.results[0].portId, 'out-hdmi-1');

  const compactPort = searchProjectIndex(index, 'hdmiin1', { type: 'port' });
  assert.equal(compactPort.results[0].id, 'port:sheet-1:dev-sw:in-hdmi-1');
  assert.equal(compactPort.filteredMatches, 2);

  const spacedPort = searchProjectIndex(index, 'hdmi in 1', { type: 'port' });
  assert.equal(spacedPort.results[0].id, 'port:sheet-1:dev-sw:in-hdmi-1');
});

test('no-match queries return empty results and counts', () => {
  const index = buildProjectSearchIndex(makeSheets());
  const response = searchProjectIndex(index, 'zzzz-no-such-item');

  assert.deepEqual(response.results, []);
  assert.deepEqual(response.counts, { sheet: 0, device: 0, port: 0 });
  assert.equal(response.totalMatches, 0);
  assert.equal(response.filteredMatches, 0);
  assert.equal(response.limited, false);
  assert.equal(response.query, 'zzzz-no-such-item');
});

test('compact tag matching is prefix-only and does not pull in longer tags that end with it', () => {
  const sw: PlacedDevice = {
    ...makeSwDevice(),
  };
  const nsw: PlacedDevice = {
    ...makeSwDevice(),
    id: 'dev-nsw',
    deviceTag: 'NSW-01',
    customName: 'Managed PoE Switch',
    ipAddress: '10.20.1.40',
  };
  const index = buildProjectSearchIndex([
    {
      id: 'sheet-1',
      name: 'Switching',
      sheetNumber: 'AV-101',
      description: '',
      devices: [sw, nsw],
      cables: [],
      annotations: [],
    },
  ]);

  const response = searchProjectIndex(index, 'sw-01');
  assert.equal(response.results[0].id, 'device:sheet-1:dev-sw');
  assert.equal(response.counts.device, 1);
  assert.equal(response.counts.port, 2);
  assert.ok(response.results.every((r) => r.deviceId === 'dev-sw'));
});

test('numeric tokens on port queries match port fields, not inherited device-tag digits', () => {
  const device: PlacedDevice = {
    ...makeSwDevice(),
    id: 'dev-aud',
    deviceTag: 'SW-01',
    customName: 'Audio Switcher',
    inputs: [
      {
        id: 'aud-1',
        name: 'AUD IN 1',
        direction: 'input',
        signalCategory: 'audio-line',
        connectorType: 'Euroblock',
      },
      {
        id: 'aud-2',
        name: 'AUD IN 2',
        direction: 'input',
        signalCategory: 'audio-line',
        connectorType: 'Euroblock',
      },
      {
        id: 'hdmi-1',
        name: 'HDMI 1',
        direction: 'input',
        signalCategory: 'video',
        connectorType: 'HDMI',
      },
    ],
    outputs: [],
  };
  const index = buildProjectSearchIndex([
    {
      id: 'sheet-1',
      name: 'Audio Rack',
      sheetNumber: 'AV-101',
      description: '',
      devices: [device],
      cables: [],
      annotations: [],
    },
  ]);

  const composite = searchProjectIndex(index, 'SW-01 AUD IN 1', { type: 'port' });
  assert.equal(composite.results.length, 1);
  assert.equal(composite.results[0].portId, 'aud-1');
  assert.equal(composite.counts.port, 1);
  assert.equal(composite.filteredMatches, 1);

  const numeric = searchProjectIndex(index, '1', { type: 'port' });
  assert.deepEqual(
    numeric.results.map((r) => r.portId).sort(),
    ['aud-1', 'hdmi-1']
  );
});

test('results are ordered by descending relevance score', () => {
  const index = buildProjectSearchIndex(makeSheets());
  const response = searchProjectIndex(index, 'hdmi out');
  assert.ok(response.results.length >= 1);
  for (let i = 1; i < response.results.length; i++) {
    assert.ok(response.results[i - 1].score >= response.results[i].score);
  }
});
