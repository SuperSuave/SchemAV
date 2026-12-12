import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CS4_CRESTRON_CRESNET_PINS,
  CS5_EXTRON_COM_PINS,
  applyColorSchemeToPins,
  buildWiredPortMap,
  getCleanPortLabel,
  getConductorStrokeColor,
  getEuroblockPins,
  getExpandedEuroblockRowSpan,
  getShortConnectorTag,
  isNoConnectPin,
  resizeEuroblockPins,
  shouldExpandEuroblock,
} from './euroblock';
import {
  CONNECTOR_TAB_OUTSET,
  EUROBLOCK_BREAKOUT_OUTSET,
  GRID_SIZE,
  HEADER_HEIGHT,
  getDeviceLayout,
} from './cadLayout';
import { DEFAULT_DEVICE_TEMPLATES } from '../data/defaultComponents';
import { PROJECT_TEMPLATES } from '../data/templates';
import { PortDefinition } from '../types/cad';

test('Euroblock CS-X naming and pinout defaults match AV industry standards', () => {
  const cs5Audio: PortDefinition = {
    id: 'a1',
    name: 'AUDIO IN 1 (Euroblock)',
    direction: 'input',
    signalCategory: 'audio-line',
    connectorType: 'Euroblock',
  };
  assert.equal(getShortConnectorTag(cs5Audio), 'CS-5');
  assert.equal(getCleanPortLabel(cs5Audio), 'AUDIO IN 1');
  const aPins = getEuroblockPins(cs5Audio);
  assert.ok(aPins && aPins.length === 5);
  assert.deepEqual(
    aPins.map((p) => p.label),
    ['L+', 'L-', 'GND', 'R+', 'R-']
  );

  const cs3Mic: PortDefinition = {
    id: 'm1',
    name: 'MIC/LINE 1',
    direction: 'input',
    signalCategory: 'audio-mic',
    connectorType: 'Euroblock',
  };
  assert.equal(getShortConnectorTag(cs3Mic), 'CS-3');
  const mPins = getEuroblockPins(cs3Mic);
  assert.ok(mPins && mPins.length === 3);
  assert.deepEqual(
    mPins.map((p) => p.label),
    ['+', '-', 'GND']
  );

  const cs2Spk: PortDefinition = {
    id: 's1',
    name: 'MA OUT 70V (70W)',
    direction: 'output',
    signalCategory: 'audio-speaker',
    connectorType: 'Euroblock',
    voltageOrLevel: 'speaker-70v',
  };
  assert.equal(getShortConnectorTag(cs2Spk), 'CS-2');
  const sPins = getEuroblockPins(cs2Spk);
  assert.ok(sPins && sPins.length === 2);
  assert.deepEqual(
    sPins.map((p) => p.label),
    ['70V+', 'COM-']
  );

  const rs232Ir: PortDefinition = {
    id: 'c1',
    name: 'DTP RS-232/IR',
    direction: 'output',
    signalCategory: 'control',
    connectorType: 'Euroblock',
  };
  assert.equal(getShortConnectorTag(rs232Ir), 'CS-5');
  const cPins = getEuroblockPins(rs232Ir);
  assert.ok(cPins && cPins.length === 5);
  assert.deepEqual(
    cPins.map((p) => p.label),
    ['TX', 'RX', 'GND', 'IR S', 'IR G']
  );
});

test('shouldExpandEuroblock obeys Auto (Wired), Expand All, Compact, and per-port overrides', () => {
  const port: PortDefinition = {
    id: 'p1',
    name: 'AUDIO IN 1',
    direction: 'input',
    signalCategory: 'audio-line',
    connectorType: 'Euroblock',
  };

  assert.equal(shouldExpandEuroblock(port, true, 'wired'), true);
  assert.equal(shouldExpandEuroblock(port, false, 'wired'), false);
  assert.equal(shouldExpandEuroblock(port, false, 'expanded'), true);
  assert.equal(shouldExpandEuroblock(port, true, 'collapsed'), false);

  const forcedOpen = { ...port, isExpanded: true };
  assert.equal(shouldExpandEuroblock(forcedOpen, false, 'wired'), true);
  assert.equal(shouldExpandEuroblock(forcedOpen, false, 'collapsed'), true);

  const forcedClosed = { ...port, isExpanded: false };
  assert.equal(shouldExpandEuroblock(forcedClosed, true, 'wired'), false);
  assert.equal(shouldExpandEuroblock(forcedClosed, true, 'expanded'), false);
});

test('applyColorSchemeToPins supports Crestron RED/WHT/BLU/BLK/SH, Standard AV, Extron, and Clear', () => {
  // Crestron on Extron COM 1 (Tx, Rx, G, RTS, CTS) -> puts SH on G, fills signal pins RED/WHT/BLU/BLK
  const crestronOnExtronCom = applyColorSchemeToPins(CS5_EXTRON_COM_PINS, 'crestron');
  assert.deepEqual(
    crestronOnExtronCom.map((p) => p.wireColor),
    ['RED', 'WHT', 'SH', 'BLU', 'BLK']
  );
  assert.deepEqual(
    crestronOnExtronCom.map((p) => p.label),
    ['Tx', 'Rx', 'G', 'RTS', 'CTS']
  );

  // Crestron on 5-pin without explicit G/GND -> RED, WHT, BLU, BLK, SH
  const generic5 = [1, 2, 3, 4, 5].map((n) => ({ pinNumber: n, label: `P${n}` }));
  assert.deepEqual(
    applyColorSchemeToPins(generic5, 'crestron').map((p) => p.wireColor),
    ['RED', 'WHT', 'BLU', 'BLK', 'SH']
  );

  // Crestron on 4-pin Cresnet -> RED, WHT, BLU, BLK
  assert.deepEqual(
    applyColorSchemeToPins(CS4_CRESTRON_CRESNET_PINS, 'crestron').map((p) => p.wireColor),
    ['RED', 'WHT', 'BLU', 'BLK']
  );

  // Standard AV on 5-pin with ground at pin 3 -> RED, BLK, SH, WHT, GRN
  assert.deepEqual(
    applyColorSchemeToPins(CS5_EXTRON_COM_PINS, 'standard-av').map((p) => p.wireColor),
    ['RED', 'BLK', 'SH', 'WHT', 'GRN']
  );

  // Clear removes all wire colors while preserving labels
  const cleared = applyColorSchemeToPins(CS5_EXTRON_COM_PINS, 'clear');
  assert.deepEqual(
    cleared.map((p) => p.wireColor),
    ['', '', '', '', '']
  );
});

test('resizeEuroblockPins clamps 2..8, preserves labels/colors, and keeps odd row spans', () => {
  const shrunk = resizeEuroblockPins(CS5_EXTRON_COM_PINS, 3);
  assert.equal(shrunk.length, 3);
  assert.deepEqual(
    shrunk.map((p) => [p.pinNumber, p.label, p.wireColor]),
    [
      [1, 'Tx', 'RED'],
      [2, 'Rx', 'WHT'],
      [3, 'G', 'SH'],
    ]
  );

  const grown = resizeEuroblockPins(shrunk, 6);
  assert.equal(grown.length, 6);
  assert.equal(grown[0].label, 'Tx');
  assert.equal(grown[5].pinNumber, 6);
  assert.equal(grown[5].label, 'P6');

  assert.equal(resizeEuroblockPins(shrunk, 1).length, 2);
  assert.equal(resizeEuroblockPins(shrunk, 12).length, 8);

  for (let count = 2; count <= 8; count++) {
    const span = getExpandedEuroblockRowSpan(count);
    assert.equal(span % 2, 1, `Row span for CS-${count} must be odd`);
    assert.ok(span >= 3, `Row span for CS-${count} must be >= 3`);
  }

  assert.equal(isNoConnectPin({ pinNumber: 4, label: 'RTS', wireColor: 'NC' }), true);
  assert.equal(isNoConnectPin({ pinNumber: 4, label: 'RTS', wireColor: 'nc' }), true);
  assert.equal(isNoConnectPin({ pinNumber: 1, label: 'Tx', wireColor: 'RED' }), false);
  assert.equal(getConductorStrokeColor('BLU'), '#60a5fa');
  assert.equal(getConductorStrokeColor('SHD'), '#64748b');
});

test('Extron IPCP Pro 250 xi template matches rear-panel silkscreen labels and passes 20px grid invariants', () => {
  const ipcpTemplate = DEFAULT_DEVICE_TEMPLATES.find((t) => t.id === 'extron-ipcp-250xi');
  assert.ok(ipcpTemplate, 'Extron IPCP Pro 250 xi template must exist');

  const inputById = new Map(ipcpTemplate.inputs.map((p) => [p.id, p]));
  const outputById = new Map(ipcpTemplate.outputs.map((p) => [p.id, p]));

  assert.deepEqual(
    getEuroblockPins(inputById.get('in-com-1')!)?.map((p) => p.label),
    ['Tx', 'Rx', 'G', 'RTS', 'CTS']
  );
  assert.deepEqual(
    getEuroblockPins(inputById.get('in-digital-in')!)?.map((p) => p.label),
    ['1', '2', '3', '4', 'G']
  );
  assert.deepEqual(
    getEuroblockPins(inputById.get('in-vol')!)?.map((p) => p.label),
    ['V', 'C', 'G']
  );
  assert.deepEqual(
    getEuroblockPins(inputById.get('in-dc-pwr')!)?.map((p) => p.label),
    ['+', '-']
  );
  assert.deepEqual(
    getEuroblockPins(outputById.get('out-rs232')!)?.map((p) => p.label),
    ['Tx', 'Rx', 'G']
  );
  assert.deepEqual(
    getEuroblockPins(outputById.get('out-ir')!)?.map((p) => p.label),
    ['S', 'G']
  );
  assert.deepEqual(
    getEuroblockPins(outputById.get('out-relay')!)?.map((p) => p.label),
    ['1', '2', 'C']
  );
  assert.deepEqual(
    getEuroblockPins(outputById.get('out-ebus')!)?.map((p) => p.label),
    ['+V', '+S', '-S', 'G']
  );

  const sheet = PROJECT_TEMPLATES[0].sheets[0];
  const wiredMap = buildWiredPortMap(sheet.cables);
  const ctrlDevice = sheet.devices.find((d) => d.templateId === 'extron-ipcp-250xi');
  assert.ok(ctrlDevice, 'Default IN1608 project must place CTRL-01 (IPCP Pro 250 xi)');

  for (const mode of ['wired', 'expanded', 'collapsed'] as const) {
    const layout = getDeviceLayout(ctrlDevice, {
      wiredPortIds: wiredMap.get(ctrlDevice.id),
      euroblockMode: mode,
    });
    assert.equal(layout.totalHeight % GRID_SIZE, 0, `CTRL-01 totalHeight multiple of 20 in mode=${mode}`);
    assert.equal(layout.footerTop % GRID_SIZE, 0, `CTRL-01 footerTop multiple of 20 in mode=${mode}`);
    for (const pos of [...layout.signalInputPositions, ...layout.outputPositions]) {
      assert.equal(pos.y % GRID_SIZE, 0, `CTRL-01 port ${pos.port.id} y aligned to 20px grid`);
    }
    assert.ok(layout.powerPortPosition, 'CTRL-01 should have a dedicated 12V DC power port');
    assert.equal(layout.powerPortPosition.y % GRID_SIZE, 0);
    assert.equal(layout.powerPortPosition.isExpanded, mode === 'expanded');
  }
});

test('Extron IN1608 xi MA 70 layout satisfies 20px CAD grid invariants across all CS-X modes', () => {
  const in1608 = DEFAULT_DEVICE_TEMPLATES.find((t) => t.id === 'extron-in1608-switcher');
  assert.ok(in1608, 'Extron IN1608 xi MA 70 template must exist');
  assert.equal(in1608.deviceTag, 'SW-01');
  assert.equal(in1608.modelNumber, '60-1238-83');

  const sheet = PROJECT_TEMPLATES[0].sheets[0];
  const wiredMap = buildWiredPortMap(sheet.cables);
  const swDevice = sheet.devices.find((d) => d.templateId === 'extron-in1608-switcher');
  assert.ok(swDevice, 'Default project must showcase Extron IN1608 xi MA 70');

  const wiredSet = wiredMap.get(swDevice.id);
  assert.ok(wiredSet && wiredSet.size >= 8, 'IN1608 should have wired ports in default project');

  // Verify row spans are always odd >= 3 so port anchors stay locked on 20px grid
  assert.equal(getExpandedEuroblockRowSpan(2), 3);
  assert.equal(getExpandedEuroblockRowSpan(3), 3);
  assert.equal(getExpandedEuroblockRowSpan(5), 5);

  for (const mode of ['wired', 'expanded', 'collapsed'] as const) {
    const layout = getDeviceLayout(swDevice, { wiredPortIds: wiredSet, euroblockMode: mode });
    assert.equal(layout.totalHeight % GRID_SIZE, 0, `totalHeight must be multiple of 20 in mode=${mode}`);
    assert.equal(layout.footerTop % GRID_SIZE, 0, `footerTop must be multiple of 20 in mode=${mode}`);

    const checkColumn = (entries: typeof layout.signalInputPositions, colName: string) => {
      for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        assert.equal(entry.y % GRID_SIZE, 0, `${colName} ${entry.port.id} y must align to 20px grid`);
        assert.equal(
          entry.outsetX,
          entry.isExpanded ? EUROBLOCK_BREAKOUT_OUTSET : CONNECTOR_TAB_OUTSET,
          `${colName} ${entry.port.id} outsetX mismatch`
        );
        assert.ok(entry.topY >= HEADER_HEIGHT, `${colName} ${entry.port.id} overlaps header`);
        assert.ok(
          entry.topY + entry.bandHeight <= layout.footerTop,
          `${colName} ${entry.port.id} overlaps footer`
        );
        if (i > 0) {
          const prev = entries[i - 1];
          assert.ok(
            prev.topY + prev.bandHeight <= entry.topY,
            `${colName} ports ${prev.port.id} and ${entry.port.id} vertically overlap in mode=${mode}`
          );
        }
      }
    };

    checkColumn(layout.signalInputPositions, 'left');
    checkColumn(layout.outputPositions, 'right');

    if (layout.powerPortPosition) {
      assert.equal(layout.powerPortPosition.y % GRID_SIZE, 0);
      const lastInput = layout.signalInputPositions[layout.signalInputPositions.length - 1];
      assert.ok(
        lastInput.topY + lastInput.bandHeight <= layout.powerPortPosition.topY,
        'Power inlet must sit cleanly below last signal input'
      );
    }
  }

  // In 'wired' mode, wired CS-X ports expand while unwired CS-X ports remain compact
  const wiredLayout = getDeviceLayout(swDevice, { wiredPortIds: wiredSet, euroblockMode: 'wired' });
  const expandedInputs = wiredLayout.signalInputPositions.filter((e) => e.isExpanded);
  const compactEuroblockInputs = wiredLayout.signalInputPositions.filter(
    (e) => !e.isExpanded && e.port.connectorType === 'Euroblock'
  );
  assert.ok(expandedInputs.length >= 2, 'Wired Euroblock inputs on IN1608 should expand in wired mode');
  assert.ok(compactEuroblockInputs.length >= 6, 'Unwired Euroblock inputs on IN1608 should stay compact in wired mode');
});
