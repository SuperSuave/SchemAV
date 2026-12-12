import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_WIRE_LABEL_CONFIG,
  auditWireLabels,
  calculateMaxCharsForPreset,
  calculateMaxLinesForPreset,
  createLs8eqReferencePdf,
  createWireLabelSheetPdf,
  generateBradyCsv,
  generateBrotherPTouchCsv,
  generatePanduitLs8eqCsv,
  getPresetById,
  resolveEffectiveRepeatLines,
} from './wireLabels';
import { createAsBuiltReportPdf } from './asBuiltPdfExport';
import { getUniqueProjectCables } from './commissioning';
import { PROJECT_TEMPLATES } from '../data/templates';

test('defaults match AVIXA F501.01 and Panduit PanTher LS8EQ standards (10 pt, Auto repeat)', () => {
  assert.equal(DEFAULT_WIRE_LABEL_CONFIG.fontSizePt, 10);
  assert.equal(DEFAULT_WIRE_LABEL_CONFIG.repeatLines, 'auto');
  assert.equal(DEFAULT_WIRE_LABEL_CONFIG.copiesPerCable, 2);
  assert.equal(DEFAULT_WIRE_LABEL_CONFIG.includeColorBar, false);
  assert.equal(DEFAULT_WIRE_LABEL_CONFIG.presetId, 'S100X150VAC');

  // Verify Panduit S100X150VAC (0.50" print zone) auto-repeat line capacity
  const s100x150 = getPresetById('S100X150VAC');
  assert.equal(calculateMaxLinesForPreset(s100x150, 10), 3);
  assert.equal(calculateMaxLinesForPreset(s100x150, 8), 5);
  assert.equal(resolveEffectiveRepeatLines(s100x150, 10, 'auto'), 3);
  assert.equal(resolveEffectiveRepeatLines(s100x150, 8, 'auto'), 5);
  assert.equal(resolveEffectiveRepeatLines(s100x150, 10, 2), 2);
});

test('flags duplicate Cable IDs across sheets and width overflow based on font size & cassette', () => {
  const baseTemplate = PROJECT_TEMPLATES[0];
  const entries = getUniqueProjectCables(baseTemplate.sheets);
  assert.ok(entries.length >= 2);

  // Create a synthetic duplicate + long cable ID
  const dupEntries = [
    entries[0],
    {
      ...entries[1],
      cable: {
        ...entries[1].cable,
        id: 'synthetic-dup',
        cableIdTag: entries[0].cable.cableIdTag,
      },
    },
    {
      ...entries[1],
      cable: {
        ...entries[1].cable,
        id: 'synthetic-long',
        cableIdTag: 'VID-RACK01-LONG-9999',
      },
    },
  ];

  const ls8eqPreset = getPresetById('S100X150VAC');
  const audit10ptAuto = auditWireLabels(dupEntries, dupEntries, ls8eqPreset, 10, 'auto');
  assert.ok(audit10ptAuto.duplicateTags.includes(entries[0].cable.cableIdTag.toUpperCase()));
  assert.ok(audit10ptAuto.overflowCableIds.includes('synthetic-long'));
  assert.equal(audit10ptAuto.heightOverflow, false);
  assert.equal(audit10ptAuto.maxLines, 3);

  // Manual 5× at 10 pt flags height overflow, whereas 5× at 8 pt fits cleanly
  assert.equal(auditWireLabels(entries, entries, ls8eqPreset, 10, 5).heightOverflow, true);
  assert.equal(auditWireLabels(entries, entries, ls8eqPreset, 8, 5).heightOverflow, false);

  // Larger 12 pt font fits fewer characters than 8 pt
  const chars8 = calculateMaxCharsForPreset(ls8eqPreset, 8);
  const chars12 = calculateMaxCharsForPreset(ls8eqPreset, 12);
  assert.ok(chars8 > chars12);
});

test('generates strict Cable-ID-only CSV exports (single-line auto-repeat by default & manual multi-line)', () => {
  const entries = getUniqueProjectCables(PROJECT_TEMPLATES[0].sheets).slice(0, 2);
  const firstId = entries[0].cable.cableIdTag;

  // Panduit LS8EQ Auto mode (default 10 pt): outputs single Cable_ID column (LS8EQ repeats until full)
  const panduitAutoCsv = generatePanduitLs8eqCsv(entries, {
    ...DEFAULT_WIRE_LABEL_CONFIG,
    printerProfile: 'panduit-ls8eq',
    presetId: 'S100X150VAC',
    fontSizePt: 10,
    repeatLines: 'auto',
    copiesPerCable: 2,
  });
  const autoLines = panduitAutoCsv.split('\r\n');
  assert.equal(autoLines.length, 5);
  assert.equal(autoLines[0], 'Cassette_Part,Font_Size_Pt,End_Copy,Repeat_Mode,Cable_ID');
  assert.equal(autoLines[1], `S100X150VAC,10pt,END-A,AUTO (3x),${firstId}`);
  assert.equal(autoLines[2], `S100X150VAC,10pt,END-B,AUTO (3x),${firstId}`);

  // Panduit LS8EQ Manual repeat mode (explicit Line_1..Line_N columns)
  const panduitManualCsv = generatePanduitLs8eqCsv(entries, {
    ...DEFAULT_WIRE_LABEL_CONFIG,
    fontSizePt: 8,
    repeatLines: 3,
    copiesPerCable: 1,
  });
  const manualLines = panduitManualCsv.split('\r\n');
  assert.equal(manualLines.length, 3);
  assert.ok(manualLines[0].includes('Line_1,Line_2,Line_3'));
  assert.ok(manualLines[1].includes(`S100X150VAC,8pt,SINGLE,${firstId},${firstId},${firstId}`));

  // Brady B-427 CSV (auto single-line)
  const bradyCsv = generateBradyCsv(entries, {
    ...DEFAULT_WIRE_LABEL_CONFIG,
    printerProfile: 'brady',
    presetId: 'M6-32-427',
    copiesPerCable: 2,
  });
  assert.equal(bradyCsv.split('\r\n').length, 5);
  assert.ok(bradyCsv.includes(`M6-32-427,${firstId},AUTO (3x),1`));

  // Brother P-Touch CSV starts with UTF-8 BOM (auto single-line)
  const brotherCsv = generateBrotherPTouchCsv(entries, {
    ...DEFAULT_WIRE_LABEL_CONFIG,
    printerProfile: 'brother-ptouch',
    presetId: 'TZe-FX241',
    copiesPerCable: 2,
  });
  assert.equal(brotherCsv.charCodeAt(0), 0xfeff);
  assert.equal(brotherCsv.split('\r\n').length, 5);
});

test('generates vector PDF wire-label sheets, LS8EQ reference PDF, and As-Built Commissioning Report PDF', () => {
  const tpl = PROJECT_TEMPLATES[0];
  const entries = getUniqueProjectCables(tpl.sheets);

  const labelDoc = createWireLabelSheetPdf(entries, tpl.metadata, {
    ...DEFAULT_WIRE_LABEL_CONFIG,
    printerProfile: 'pdf-sheet',
    presetId: 'pdf-letter-1x150',
    includeColorBar: true,
  });
  assert.ok(labelDoc.getNumberOfPages() >= 1);

  const refDoc = createLs8eqReferencePdf(entries, tpl.metadata, DEFAULT_WIRE_LABEL_CONFIG);
  assert.ok(refDoc.getNumberOfPages() >= 1);

  const asBuiltDoc = createAsBuiltReportPdf(tpl.sheets, tpl.metadata);
  assert.ok(asBuiltDoc.getNumberOfPages() >= 4);
});
