import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import {
  CS4_STEREO_SPEAKER_PINS,
  findExistingTemplateDuplicate,
  parseMastersIndexXml,
  parseVisioMasterXml,
  parseVssxArchiveBuffer,
} from './vssxParser';
import { GRID_SIZE, getDeviceLayout } from './cadLayout';
import { DEFAULT_DEVICE_TEMPLATES } from '../data/defaultComponents';

const FIXTURES_DIR = path.resolve(process.cwd(), 'public/assets/aistudio');

function loadFixture(fileName: string): string {
  return fs.readFileSync(path.join(FIXTURES_DIR, fileName), 'utf8');
}

test('parses Extron IN1604 DTP (master1) including nested child group [F TYPE A] connector', () => {
  const xml = loadFixture('master1_58fba117.xml');
  const parsed = parseVisioMasterXml(xml, {
    masterId: '73',
    masterName: 'IN1604 DTP, 60-1457-01',
    sourceFile: 'master1.xml',
    index: 0,
  });

  assert.ok(parsed, 'master1 must parse cleanly');
  const t = parsed.template;
  assert.equal(t.manufacturer, 'Extron');
  assert.equal(t.model, 'IN1604 DTP');
  assert.equal(t.productName, 'IN1604 DTP');
  assert.equal(t.modelNumber, '60-1457-01');
  assert.equal(t.category, 'video-switch');
  assert.equal(t.inputs.length, 7, 'IN1604 DTP should have 7 left-edge inputs including power');
  assert.equal(t.outputs.length, 6, 'IN1604 DTP should have 6 right-edge ports');

  // Verify nested group connector [F TYPE A] on HDMI 2 was resolved
  const hdmi2 = t.inputs.find((p) => p.name === 'HDMI 2');
  assert.ok(hdmi2, 'HDMI 2 must exist');
  assert.equal(hdmi2.connectorType, 'HDMI');
  assert.equal(hdmi2.signalCategory, 'video');

  // Verify RGBHV 1, 3.5mm AUDIO 1, 5-pole CS AUDIO 2, and AC POWER
  const rgbhv1 = t.inputs.find((p) => p.name === 'RGBHV 1');
  assert.equal(rgbhv1?.connectorType, 'HD15');

  const aud1 = t.inputs.find((p) => p.name === 'AUD IN 1');
  assert.equal(aud1?.connectorType, '3.5mm');
  assert.equal(aud1?.signalCategory, 'audio-line');

  const aud2 = t.inputs.find((p) => p.name === 'AUD IN 2');
  assert.equal(aud2?.connectorType, 'Euroblock');
  assert.equal(aud2?.euroblockPins?.length, 5);

  const pwr = t.inputs.find((p) => p.signalCategory === 'power');
  assert.ok(pwr, 'Power input must be present on inputs');
  assert.equal(pwr.direction, 'input');

  // Right-edge outputs
  const dtpOut = t.outputs.find((p) => p.name === 'DTP OUT');
  assert.equal(dtpOut?.connectorType, 'RJ45');
  assert.equal(dtpOut?.signalCategory, 'video');

  const rs232Ir = t.outputs.find((p) => p.name.includes('RS-232/IR'));
  assert.equal(rs232Ir?.connectorType, 'Euroblock');
  assert.equal(rs232Ir?.euroblockPins?.length, 5);

  const contactIn = t.outputs.find((p) => p.name === 'CONTACT IN');
  assert.equal(contactIn?.direction, 'input');
  assert.equal(contactIn?.connectorType, 'Euroblock');
  assert.equal(contactIn?.euroblockPins?.length, 5);

  const rs232 = t.outputs.find((p) => p.name === 'RS-232');
  assert.equal(rs232?.direction, 'bidirectional');
  assert.equal(rs232?.euroblockPins?.length, 3);

  // Verify 20px CAD grid layout invariant
  const layout = getDeviceLayout(t);
  assert.equal(layout.totalHeight % GRID_SIZE, 0);
  assert.ok(layout.powerPortPosition, 'Power port should be placed in lower-left slot');
});

test('parses Extron IN1608 xi MA 70 (master3): Property overrides stale Shape NameU, merges L/R stereo audio, extracts 70V 100W amp', () => {
  const xml = loadFixture('master3_827bab4c.xml');
  const parsed = parseVisioMasterXml(xml, {
    masterId: '75',
    masterName: 'IN1608 xi MA 70, 60-1238-83',
    sourceFile: 'master3.xml',
    index: 2,
  });

  assert.ok(parsed, 'master3 must parse cleanly');
  const t = parsed.template;
  assert.equal(t.manufacturer, 'Extron');
  assert.equal(t.model, 'IN1608 xi MA 70');
  assert.equal(t.modelNumber, '60-1238-83');
  assert.equal(t.amplifierChannelWatts, 100);
  assert.equal(parsed.mergedStereoCount, 2, 'Two bracketed AUDIO [5 POLE CS] output pairs must merge');

  // 19 left inputs: 2 RGBHV + 4 HDMI + 6 AUD + 2 DTP + 2 RS232/IR + 2 MIC/LINE + 1 POWER
  assert.equal(t.inputs.length, 19);
  // 9 right outputs after merging the 2 stereo audio pairs (11 raw right pins -> 9 ports)
  assert.equal(t.outputs.length, 9);

  const ma70 = t.outputs.find((p) => p.name === 'MA OUT 70V');
  assert.ok(ma70, 'MA OUT 70V speaker output must exist');
  assert.equal(ma70.signalCategory, 'audio-speaker');
  assert.equal(ma70.voltageOrLevel, 'speaker-70v');
  assert.equal(ma70.connectorType, 'Euroblock');
  assert.equal(ma70.euroblockPins?.length, 2);
  assert.equal(ma70.amplifierRatedPowerWatts, 100);

  const audioOuts = t.outputs.filter((p) => p.signalCategory === 'audio-line');
  assert.equal(audioOuts.length, 2);
  assert.equal(audioOuts[0].euroblockPins?.length, 5);
  assert.equal(audioOuts[1].euroblockPins?.length, 5);

  const lan = t.outputs.find((p) => p.name === 'LAN');
  assert.equal(lan?.signalCategory, 'network');
  assert.equal(lan?.connectorType, 'RJ45');
  assert.equal(lan?.direction, 'bidirectional');

  // Duplicate detection should match SchemAV built-in IN1608 xi MA 70 by part number 60-1238-83
  const dup = findExistingTemplateDuplicate(t, [], DEFAULT_DEVICE_TEMPLATES);
  assert.ok(dup, 'Should detect built-in IN1608 xi MA 70 match');
  assert.equal(dup.source, 'standard');
  assert.equal(dup.matchReason, 'part-number');
});

test('parses Extron IN1608 xi SA (master4): merges stereo 4-pole speaker amp output & extracts 2x50W rating', () => {
  const xml = loadFixture('master4_00b46482.xml');
  const parsed = parseVisioMasterXml(xml, {
    masterId: '77',
    masterName: 'IN1608 xi SA, 60-1238-82',
    sourceFile: 'master4.xml',
    index: 3,
  });

  assert.ok(parsed);
  const t = parsed.template;
  assert.equal(t.model, 'IN1608 xi SA');
  assert.equal(t.modelNumber, '60-1238-82');
  assert.equal(t.amplifierChannelWatts, 50);
  // 2 stereo AUDIO [5 POLE CS] + 1 stereo SA OUT [4 POLE CS] = 3 merged stereo pairs
  assert.equal(parsed.mergedStereoCount, 3);
  assert.equal(t.outputs.length, 9);

  const saOut = t.outputs.find((p) => p.signalCategory === 'audio-speaker');
  assert.ok(saOut, 'SA OUT stereo speaker port must exist');
  assert.equal(saOut.voltageOrLevel, 'speaker-8ohm');
  assert.equal(saOut.connectorType, 'Euroblock');
  assert.deepEqual(saOut.euroblockPins, CS4_STEREO_SPEAKER_PINS);
  assert.equal(saOut.amplifierRatedPowerWatts, 50);
});

test('extracts a full .vssx ZIP archive with masters.xml and _rels/masters.xml.rels', async () => {
  const mastersXml = loadFixture('masters_6fe06ca2.xml');
  const indexEntries = parseMastersIndexXml(mastersXml);
  assert.ok(indexEntries.length >= 12, 'masters.xml should list all Extron DTP scaler masters');

  const zip = new JSZip();
  zip.file('visio/masters/masters.xml', mastersXml);
  zip.file(
    'visio/masters/_rels/masters.xml.rels',
    `<?xml version="1.0" encoding="utf-8"?>
    <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
      <Relationship Id="rId1" Type="http://schemas.microsoft.com/visio/2010/relationships/master" Target="master1.xml"/>
      <Relationship Id="rId2" Type="http://schemas.microsoft.com/visio/2010/relationships/master" Target="master2.xml"/>
      <Relationship Id="rId3" Type="http://schemas.microsoft.com/visio/2010/relationships/master" Target="master3.xml"/>
      <Relationship Id="rId4" Type="http://schemas.microsoft.com/visio/2010/relationships/master" Target="master4.xml"/>
    </Relationships>`
  );
  zip.file('visio/masters/master1.xml', loadFixture('master1_58fba117.xml'));
  zip.file('visio/masters/master2.xml', loadFixture('master2_a1b44655.xml'));
  zip.file('visio/masters/master3.xml', loadFixture('master3_827bab4c.xml'));
  zip.file('visio/masters/master4.xml', loadFixture('master4_00b46482.xml'));

  const buffer = await zip.generateAsync({ type: 'uint8array' });
  const result = await parseVssxArchiveBuffer(buffer, 'DTP - Scaler Switchers Eng.vssx');

  assert.equal(result.devices.length, 4);
  assert.deepEqual(
    result.devices.map((d) => `${d.template.model} (${d.template.modelNumber})`),
    [
      'IN1604 DTP (60-1457-01)',
      'IN1608 xi (60-1238-81)',
      'IN1608 xi MA 70 (60-1238-83)',
      'IN1608 xi SA (60-1238-82)',
    ]
  );

  for (const d of result.devices) {
    const layout = getDeviceLayout(d.template);
    assert.equal(layout.totalHeight % GRID_SIZE, 0);
  }
});

test('standardizes right-edge power inlet to lower-left input slot', () => {
  const syntheticXml = `<?xml version='1.0' encoding='utf-8'?>
  <MasterContents xmlns='http://schemas.microsoft.com/office/visio/2012/main'>
    <Shapes>
      <Shape ID='1' NameU='DTP HDMI 4K 230 Rx' Type='Group'>
        <Cell N='PinX' V='1'/><Cell N='PinY' V='1'/><Cell N='Width' V='2'/><Cell N='Height' V='2'/>
        <Cell N='LocPinX' V='1'/><Cell N='LocPinY' V='1'/>
        <Section N='Connection'>
          <Row T='Connection' IX='0'><Cell N='X' V='0'/><Cell N='Y' V='1.5'/></Row>
          <Row T='Connection' IX='1'><Cell N='X' V='2'/><Cell N='Y' V='1.5'/></Row>
          <Row T='Connection' IX='2'><Cell N='X' V='2'/><Cell N='Y' V='0.5'/></Row>
        </Section>
        <Section N='Property'>
          <Row N='R1'><Cell N='Label' V='Make'/><Cell N='Value' V='Extron'/></Row>
          <Row N='R2'><Cell N='Label' V='Model'/><Cell N='Value' V='DTP HDMI 4K 230 Rx'/></Row>
          <Row N='R3'><Cell N='Label' V='Part #'/><Cell N='Value' V='60-1271-13'/></Row>
        </Section>
        <Shapes>
          <Shape ID='2' Type='Shape'>
            <Cell N='PinX' V='0.3'/><Cell N='PinY' V='1.5'/><Cell N='Width' V='0.5'/><Cell N='Height' V='0.1'/>
            <Text>DTP IN [RJ-45 F]</Text>
          </Shape>
          <Shape ID='3' Type='Shape'>
            <Cell N='PinX' V='1.7'/><Cell N='PinY' V='1.5'/><Cell N='Width' V='0.5'/><Cell N='Height' V='0.1'/>
            <Text>HDMI OUT [F TYPE A]</Text>
          </Shape>
          <Shape ID='4' Type='Shape'>
            <Cell N='PinX' V='1.7'/><Cell N='PinY' V='0.5'/><Cell N='Width' V='0.5'/><Cell N='Height' V='0.1'/>
            <Text>12V DC POWER [2 POLE CS]</Text>
          </Shape>
        </Shapes>
      </Shape>
    </Shapes>
  </MasterContents>`;

  const parsed = parseVisioMasterXml(syntheticXml, {
    sourceFile: 'rx.xml',
    index: 0,
  });

  assert.ok(parsed);
  assert.equal(parsed.relocatedPowerToLeft, true);
  assert.equal(parsed.template.outputs.length, 1);
  assert.equal(parsed.template.inputs.length, 2);
  const pwr = parsed.template.inputs.find((p) => p.signalCategory === 'power');
  assert.ok(pwr, 'Relocated power port must be in inputs');
  assert.equal(pwr.direction, 'input');
  assert.equal(pwr.connectorType, 'Euroblock');
  assert.equal(pwr.euroblockPins?.length, 2);

  const layout = getDeviceLayout(parsed.template);
  assert.ok(layout.powerPortPosition, 'Layout must render relocated power in lower-left');
});

test('infers speaker ports as audio-speaker Euroblock (not HDMI/video) on speaker stencils with generic labels', () => {
  const speakerXml = `<?xml version='1.0' encoding='utf-8'?>
  <MasterContents xmlns='http://schemas.microsoft.com/office/visio/2012/main'>
    <Shapes>
      <Shape ID='1' NameU='SF 26CT, 42-222-03' Type='Group'>
        <Cell N='PinX' V='1'/><Cell N='PinY' V='1'/><Cell N='Width' V='2'/><Cell N='Height' V='1.5'/>
        <Cell N='LocPinX' V='1'/><Cell N='LocPinY' V='0.75'/>
        <Section N='Connection'>
          <Row T='Connection' IX='0'><Cell N='X' V='0'/><Cell N='Y' V='0.75'/></Row>
          <Row T='Connection' IX='1'><Cell N='X' V='2'/><Cell N='Y' V='0.75'/></Row>
        </Section>
        <Section N='Property'>
          <Row N='R1'><Cell N='Label' V='Make'/><Cell N='Value' V='Extron'/></Row>
          <Row N='R2'><Cell N='Label' V='Model'/><Cell N='Value' V='SF 26CT'/></Row>
          <Row N='R3'><Cell N='Label' V='Part #'/><Cell N='Value' V='42-222-03'/></Row>
          <Row N='R4'><Cell N='Label' V='Description'/><Cell N='Value' V='Two-Way Ceiling Speaker with 70/100V Transformer'/></Row>
        </Section>
        <Shapes>
          <Shape ID='2' Type='Shape'>
            <Cell N='PinX' V='0.3'/><Cell N='PinY' V='0.75'/><Cell N='Width' V='0.5'/><Cell N='Height' V='0.1'/>
            <Text>INPUT</Text>
          </Shape>
          <Shape ID='3' Type='Shape'>
            <Cell N='PinX' V='1.7'/><Cell N='PinY' V='0.75'/><Cell N='Width' V='0.5'/><Cell N='Height' V='0.1'/>
            <Text>LOOP THRU</Text>
          </Shape>
        </Shapes>
      </Shape>
    </Shapes>
  </MasterContents>`;

  const parsed = parseVisioMasterXml(speakerXml, {
    sourceFile: 'master7.xml',
    index: 0,
  });

  assert.ok(parsed);
  const t = parsed.template;
  assert.equal(t.category, 'speaker');
  assert.equal(t.rackUnits, 0);
  assert.equal(t.speakerVoltageMode, '70v');
  assert.equal(t.inputs.length, 1);
  assert.equal(t.inputs[0].signalCategory, 'audio-speaker');
  assert.equal(t.inputs[0].connectorType, 'Euroblock');
  assert.equal(t.inputs[0].voltageOrLevel, 'speaker-70v');
  assert.equal(parsed.autoAddedLoopThru, false);
  assert.equal(t.outputs.length, 1);
  assert.equal(t.outputs[0].signalCategory, 'audio-speaker');
  assert.equal(t.outputs[0].connectorType, 'Euroblock');
});

test('auto-adds a LOOP THRU output port for single-input speaker stencils so they can daisy-chain', () => {
  const singleInSpeakerXml = `<?xml version='1.0' encoding='utf-8'?>
  <MasterContents xmlns='http://schemas.microsoft.com/office/visio/2012/main'>
    <Shapes>
      <Shape ID='1' NameU='SM 26T, 42-226-03' Type='Group'>
        <Cell N='PinX' V='1'/><Cell N='PinY' V='1'/><Cell N='Width' V='2'/><Cell N='Height' V='1.5'/>
        <Cell N='LocPinX' V='1'/><Cell N='LocPinY' V='0.75'/>
        <Section N='Connection'>
          <Row T='Connection' IX='0'><Cell N='X' V='0'/><Cell N='Y' V='0.75'/></Row>
        </Section>
        <Section N='Property'>
          <Row N='R1'><Cell N='Label' V='Make'/><Cell N='Value' V='Extron'/></Row>
          <Row N='R2'><Cell N='Label' V='Model'/><Cell N='Value' V='SM 26T'/></Row>
          <Row N='R3'><Cell N='Label' V='Part #'/><Cell N='Value' V='42-226-03'/></Row>
          <Row N='R4'><Cell N='Label' V='Description'/><Cell N='Value' V='Two-Way Surface Mount Speaker with 70/100V Transformer'/></Row>
        </Section>
        <Shapes>
          <Shape ID='2' Type='Shape'>
            <Cell N='PinX' V='0.3'/><Cell N='PinY' V='0.75'/><Cell N='Width' V='0.5'/><Cell N='Height' V='0.1'/>
            <Text>IN [2 POLE CS]</Text>
          </Shape>
        </Shapes>
      </Shape>
    </Shapes>
  </MasterContents>`;

  const parsed = parseVisioMasterXml(singleInSpeakerXml, {
    sourceFile: 'master8.xml',
    index: 0,
  });

  assert.ok(parsed);
  assert.equal(parsed.autoAddedLoopThru, true);
  assert.equal(parsed.template.category, 'speaker');
  assert.equal(parsed.template.inputs.length, 1);
  assert.equal(parsed.template.outputs.length, 1);
  assert.equal(parsed.template.outputs[0].name, 'LOOP THRU');
  assert.equal(parsed.template.outputs[0].direction, 'output');
  assert.equal(parsed.template.outputs[0].signalCategory, 'audio-speaker');
  assert.equal(parsed.template.outputs[0].connectorType, 'Euroblock');
  assert.equal(parsed.template.outputs[0].voltageOrLevel, 'speaker-70v');
  assert.equal(parsed.template.outputs[0].euroblockPins?.length, 2);
});
