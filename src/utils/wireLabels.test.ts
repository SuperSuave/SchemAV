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
  generateDymoCsv,
  generatePanduitLs8eqCsv,
  generatePrinterCsvForConfig,
  getPresetById,
  getPresetsForProfile,
  resolveEffectiveRepeatLines,
} from './wireLabels';
import { createAsBuiltReportPdf } from './asBuiltPdfExport';
import { getUniqueProjectCables } from './commissioning';
import { createFieldTestCase, createPunchItem, setFieldTestStatus } from './fieldTestPlan';
import { PROJECT_TEMPLATES } from '../data/templates';

test('defaults match AVIXA F501.01 and Panduit PanTher LS8EQ standards (8 pt, Auto repeat)', () => {
  assert.equal(DEFAULT_WIRE_LABEL_CONFIG.fontSizePt, 8);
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

  // Panduit LS8EQ Auto mode (default 8 pt): outputs single Cable_ID column (LS8EQ repeats until full)
  const panduitAutoCsv = generatePanduitLs8eqCsv(entries, {
    ...DEFAULT_WIRE_LABEL_CONFIG,
    printerProfile: 'panduit-ls8eq',
    presetId: 'S100X150VAC',
    repeatLines: 'auto',
    copiesPerCable: 2,
  });
  const autoLines = panduitAutoCsv.split('\r\n');
  assert.equal(autoLines.length, 5);
  assert.equal(autoLines[0], 'Cassette_Part,Font_Size_Pt,End_Copy,Repeat_Mode,Cable_ID');
  assert.equal(autoLines[1], `S100X150VAC,8pt,END-A,AUTO (5x),${firstId}`);
  assert.equal(autoLines[2], `S100X150VAC,8pt,END-B,AUTO (5x),${firstId}`);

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
  assert.ok(bradyCsv.includes(`M6-32-427,${firstId},AUTO (5x),1`));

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

test('exports DYMO CSV with BOM, auto single-label rows, and explicit stacked lines', () => {
  const dymoPresets = getPresetsForProfile('dymo');
  assert.equal(dymoPresets.length, 1);
  assert.equal(dymoPresets[0].id, 'dymo-rhino-19mm');
  assert.equal(getPresetById('dymo-rhino-19mm').profile, 'dymo');

  const entries = getUniqueProjectCables(PROJECT_TEMPLATES[0].sheets).slice(0, 2);
  const firstId = entries[0].cable.cableIdTag.trim();

  const autoConfig = {
    ...DEFAULT_WIRE_LABEL_CONFIG,
    printerProfile: 'dymo' as const,
    presetId: 'dymo-rhino-19mm',
    fontSizePt: 8 as const,
    repeatLines: 'auto' as const,
    copiesPerCable: 2 as const,
  };
  const autoCsv = generateDymoCsv(entries, autoConfig);
  assert.equal(autoCsv.charCodeAt(0), 0xfeff);
  const autoLines = autoCsv.slice(1).split('\r\n');
  assert.equal(autoLines[0], 'Cable ID,Label');
  assert.equal(autoLines.length, 1 + entries.length * 2);
  assert.equal(autoLines[1], `${firstId},${firstId}`);
  assert.equal(autoLines[2], `${firstId},${firstId}`);

  const manualCsv = generateDymoCsv(entries, {
    ...autoConfig,
    repeatLines: 3,
    copiesPerCable: 1,
  });
  assert.equal(manualCsv.charCodeAt(0), 0xfeff);
  const manualLines = manualCsv.slice(1).split('\r\n');
  assert.equal(manualLines[0], 'Cable ID,Line 1,Line 2,Line 3');
  assert.equal(manualLines.length, 1 + entries.length);
  assert.equal(manualLines[1], `${firstId},${firstId},${firstId},${firstId}`);

  const bundled = generatePrinterCsvForConfig(entries, autoConfig);
  assert.equal(bundled.filename, 'SchemAV_Dymo_dymo-rhino-19mm_8pt.csv');
  assert.equal(bundled.mimeType, 'text/csv;charset=utf-8');
  assert.equal(bundled.content, autoCsv);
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
  assert.ok(asBuiltDoc.getNumberOfPages() >= 5);

  const now = new Date('2026-12-22T10:00:00.000Z');
  const target = { sheetId: tpl.sheets[0].id, targetType: 'sheet' as const };
  const failedTest = setFieldTestStatus(
    createFieldTestCase({
      title: 'Verify HDMI signal at display',
      target,
      category: 'signal',
      expectedResult: '1080p60 locks',
      now,
    }),
    'failed',
    'Dana',
    'No signal observed',
    now
  );
  const passedTest = setFieldTestStatus(
    createFieldTestCase({
      id: 'ft-pass',
      title: 'Verify device power',
      target,
      category: 'functional',
      now,
    }),
    'passed',
    'Dana',
    'Power LED green',
    now
  );
  const asBuiltWithPlan = createAsBuiltReportPdf(tpl.sheets, {
    ...tpl.metadata,
    fieldTestPlan: {
      tests: [failedTest, passedTest],
      punchItems: [
        createPunchItem({
          title: 'Re-terminate HDMI at display',
          target,
          severity: 'high',
          assignedTo: 'Alex',
          now,
        }),
      ],
      updatedAt: now.toISOString(),
    },
  });
  assert.ok(asBuiltWithPlan.getNumberOfPages() >= 5);
  assert.ok(
    asBuiltWithPlan.output('arraybuffer').byteLength > asBuiltDoc.output('arraybuffer').byteLength
  );
});
