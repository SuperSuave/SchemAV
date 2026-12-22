import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { PROJECT_TEMPLATES } from '../data/templates';
import {
  addBomExtraItem,
  addBomRevisionSnapshot,
  buildBomExcelFile,
  buildBomExcelSheets,
  compareBomRevisions,
  computeBomEstimate,
  createBomRevisionSnapshot,
  formatBomCurrency,
  normalizeBomEstimating,
  removeBomExtraItem,
  setBomCurrency,
  setBomEquipmentLaborHours,
  setBomLaborSettings,
  setBomPriceEntry,
  updateBomExtraItem,
} from './bomEstimate';
import { createBlankProject } from './projectLibrary';

test('computeBomEstimate returns zero totals for an empty project', () => {
  const blank = createBlankProject({ name: 'Empty' });
  const estimate = computeBomEstimate(blank.sheets, undefined);
  assert.equal(estimate.equipment.length, 0);
  assert.equal(estimate.cables.length, 0);
  assert.equal(estimate.totals.total, 0);
  assert.equal(estimate.settings.currency, 'USD');
});

test('computeBomEstimate prices equipment, cables, extras and labor', () => {
  const tpl = PROJECT_TEMPLATES[0];
  const base = computeBomEstimate(tpl.sheets, undefined);
  assert.ok(base.equipment.length > 0);
  assert.ok(base.cables.length > 0);
  assert.equal(base.cableRuns, base.cables.reduce((sum, c) => sum + c.count, 0));

  const equipmentLine = base.equipment[0];
  const cableLine = base.cables[0];
  let settings = normalizeBomEstimating(undefined);
  settings = setBomCurrency(settings, 'CAD');
  settings = setBomLaborSettings(settings, { laborRate: 100, cableLaborHoursPerRun: 0.5 });
  settings = setBomPriceEntry(settings, 'equipment', equipmentLine.key, {
    unitCost: 1200,
    supplier: 'AV Supply Co',
    partNumber: 'SKU-1',
  });
  settings = setBomEquipmentLaborHours(settings, equipmentLine.key, 2);
  settings = setBomPriceEntry(settings, 'cable', cableLine.key, { unitCost: 250 });

  const added = addBomExtraItem(settings, 'connector');
  settings = added.settings;
  settings = updateBomExtraItem(settings, added.item.id, {
    name: 'RJ45 connector',
    quantity: 24,
    unitCost: 3.5,
  });

  const estimate = computeBomEstimate(tpl.sheets, settings);
  const pricedEquip = estimate.equipment.find((l) => l.key === equipmentLine.key)!;
  assert.equal(pricedEquip.unitCost, 1200);
  assert.equal(pricedEquip.materialCost, 1200 * equipmentLine.qty);
  assert.equal(pricedEquip.laborHoursPerUnit, 2);
  assert.equal(pricedEquip.laborCost, 2 * equipmentLine.qty * 100);

  const pricedCable = estimate.cables.find((l) => l.key === cableLine.key)!;
  assert.equal(pricedCable.materialCost, pricedCable.spools * 250);
  assert.equal(pricedCable.laborHours, pricedCable.count * 0.5);

  assert.equal(estimate.extras.length, 1);
  assert.equal(estimate.extras[0].totalCost, 24 * 3.5);
  assert.equal(estimate.totals.equipment, estimate.equipment.reduce((s, l) => s + l.materialCost, 0));
  assert.equal(estimate.totals.labor, estimate.laborHours * 100);
  assert.equal(estimate.totals.total, estimate.totals.material + estimate.totals.labor);
  assert.equal(estimate.settings.currency, 'CAD');

  const withoutExtra = computeBomEstimate(tpl.sheets, removeBomExtraItem(settings, added.item.id));
  assert.equal(withoutExtra.extras.length, 0);
});

test('normalizeBomEstimating sanitizes bad values and drops invalid entries', () => {
  const normalized = normalizeBomEstimating({
    currency: 'XXX',
    laborRate: -50,
    cableLaborHoursPerRun: -1,
    equipmentPrices: {
      a: { unitCost: -2 },
      b: { unitCost: 50, supplier: '  Vendor  ' },
      bad: null as never,
    },
    equipmentLaborHours: { a: -3, b: 1.5 },
    extraItems: [
      { id: '', category: 'connector', name: '', quantity: 0, unitCost: 0, unit: 'ea' },
      { id: 'keep', category: 'mount', name: 'Mount', quantity: -5, unitCost: -10, unit: '' },
    ],
  });
  assert.equal(normalized.currency, 'USD');
  assert.equal(normalized.laborRate, 0);
  assert.equal(normalized.cableLaborHoursPerRun, 0);
  assert.equal(normalized.equipmentPrices?.a, undefined);
  assert.equal(normalized.equipmentPrices?.b?.supplier, 'Vendor');
  assert.equal(normalized.equipmentLaborHours?.a, undefined);
  assert.equal(normalized.equipmentLaborHours?.b, 1.5);
  assert.equal(normalized.extraItems?.length, 1);
  assert.equal(normalized.extraItems?.[0].quantity, 0);
  assert.equal(normalized.extraItems?.[0].unitCost, 0);
  assert.equal(normalized.extraItems?.[0].unit, 'ea');
});

test('revision snapshots compare quantity, price, extra item and labor changes', () => {
  const tpl = PROJECT_TEMPLATES[0];
  const baseSettings = normalizeBomEstimating(undefined);
  const baseEstimate = computeBomEstimate(tpl.sheets, baseSettings);
  const baseSnapshot = createBomRevisionSnapshot(
    baseEstimate,
    'Rev A baseline',
    'Rev A',
    new Date('2026-12-20T10:00:00.000Z')
  );

  let nextSettings = baseSettings;
  const equipKey = baseEstimate.equipment[0].key;
  nextSettings = setBomPriceEntry(nextSettings, 'equipment', equipKey, { unitCost: 500 });
  nextSettings = setBomEquipmentLaborHours(nextSettings, equipKey, 1);
  nextSettings = setBomLaborSettings(nextSettings, { laborRate: 100 });
  const added = addBomExtraItem(nextSettings, 'license');
  nextSettings = added.settings;
  nextSettings = updateBomExtraItem(nextSettings, added.item.id, {
    name: 'DSP license',
    quantity: 2,
    unitCost: 750,
  });
  nextSettings = addBomRevisionSnapshot(
    nextSettings,
    createBomRevisionSnapshot(
      computeBomEstimate(tpl.sheets, nextSettings),
      'Rev B priced',
      'Rev B',
      new Date('2026-12-22T10:00:00.000Z')
    )
  );

  const secondSnapshot = nextSettings.revisionSnapshots![0];
  const compareEstimate = computeBomEstimate(tpl.sheets, nextSettings);
  const compareSnapshot = createBomRevisionSnapshot(compareEstimate, 'Rev C current', 'Rev C');
  const diff = compareBomRevisions(baseSnapshot, compareSnapshot);

  assert.equal(diff.totals.base.total, baseSnapshot.totals.total);
  assert.equal(diff.totals.compare.total, compareSnapshot.totals.total);
  assert.equal(diff.totals.deltaTotal, compareSnapshot.totals.total - baseSnapshot.totals.total);

  const changedEquip = diff.equipment.find((r) => r.key === equipKey)!;
  assert.equal(changedEquip.status, 'changed');
  assert.equal(changedEquip.compareUnitCost, 500);
  assert.equal(changedEquip.baseUnitCost, 0);
  assert.equal(diff.extras.length, 1);
  assert.equal(diff.extras[0].status, 'added');
  assert.equal(diff.extras[0].deltaCost, 1500);
  assert.ok(diff.labor.deltaCost > 0);
  assert.ok(diff.changedCount >= 2);

  const sameDiff = compareBomRevisions(baseSnapshot, baseSnapshot);
  assert.equal(sameDiff.changedCount, 0);
  assert.ok(sameDiff.equipment.every((r) => r.status === 'unchanged'));
  assert.equal(nextSettings.revisionSnapshots!.length, 1);
  assert.equal(secondSnapshot.label, 'Rev B priced');
});

test('formatBomCurrency formats supported and unknown currencies without throwing', () => {
  assert.match(formatBomCurrency(1234.5, 'USD'), /\$1,234\.50/);
  assert.match(formatBomCurrency(1234.5, 'EUR'), /1,234\.50/);
  assert.match(formatBomCurrency(100, 'ZZZ'), /ZZZ\s100\.00/);
});

test('Excel quote and purchase order workbooks include estimate sheets and revision comparison', async () => {
  const tpl = PROJECT_TEMPLATES[0];
  const baseEstimate = computeBomEstimate(tpl.sheets, undefined);
  const baseSnapshot = createBomRevisionSnapshot(baseEstimate, 'Baseline', 'Rev A');
  let settings = setBomPriceEntry(undefined, 'equipment', baseEstimate.equipment[0].key, { unitCost: 900 });
  settings = setBomLaborSettings(settings, { laborRate: 95 });
  const estimate = computeBomEstimate(tpl.sheets, settings);
  const compareSnapshot = createBomRevisionSnapshot(estimate, 'Current', 'Rev B');
  const comparison = compareBomRevisions(baseSnapshot, compareSnapshot);

  const metadata = { ...tpl.metadata, name: 'Boardroom / AV', revision: 'Rev B' };
  const sheets = buildBomExcelSheets({
    estimate,
    metadata,
    documentType: 'purchase-order',
    compare: { baseLabel: 'Baseline', compareLabel: 'Current', comparison },
    now: new Date('2026-12-22T12:00:00.000Z'),
  });
  assert.deepEqual(
    sheets.map((s) => s.name),
    ['Purchase Order', 'Equipment', 'Cables', 'Extras & Labor', 'Revision Compare']
  );
  assert.match(String(sheets[0].rows[0][0]), /PURCHASE ORDER/);

  const quote = await buildBomExcelFile({
    estimate,
    metadata,
    documentType: 'quote',
    now: new Date('2026-12-22T12:00:00.000Z'),
  });
  assert.equal(quote.filename, 'Boardroom_AV_Quote_Rev_B_2026-12-22.xlsx');
  assert.match(quote.blob.type, /spreadsheetml\.sheet/);
  const zip = await JSZip.loadAsync(await quote.blob.arrayBuffer());
  const workbook = await zip.file('xl/workbook.xml')!.async('string');
  assert.match(workbook, /name="Quote"/);
  assert.equal(workbook.includes('Revision Compare'), false);

  const po = await buildBomExcelFile({
    estimate,
    metadata,
    documentType: 'purchase-order',
    compare: { baseLabel: 'Baseline', compareLabel: 'Current', comparison },
    now: new Date('2026-12-22T12:00:00.000Z'),
  });
  assert.equal(po.filename, 'Boardroom_AV_Purchase_Order_Rev_B_2026-12-22.xlsx');
  const poZip = await JSZip.loadAsync(await po.blob.arrayBuffer());
  const poWorkbook = await poZip.file('xl/workbook.xml')!.async('string');
  assert.match(poWorkbook, /name="Revision Compare"/);
  const compareSheet = await poZip.file('xl/worksheets/sheet5.xml')!.async('string');
  assert.match(compareSheet, /BOM REVISION COMPARISON/);
  assert.match(compareSheet, /Baseline/);
});
