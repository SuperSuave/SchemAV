import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import {
  buildXlsxArrayBuffer,
  columnLetter,
  sanitizeXlsxSheetName,
} from './xlsx';

test('columnLetter maps zero-based indexes to Excel columns', () => {
  assert.equal(columnLetter(0), 'A');
  assert.equal(columnLetter(25), 'Z');
  assert.equal(columnLetter(26), 'AA');
  assert.equal(columnLetter(51), 'AZ');
  assert.equal(columnLetter(52), 'BA');
});

test('sanitizeXlsxSheetName strips invalid characters and enforces maximum length', () => {
  assert.equal(sanitizeXlsxSheetName('Quote: [Rev A]', 0), 'Quote Rev A');
  assert.equal(sanitizeXlsxSheetName('   ', 2), 'Sheet3');
  assert.equal(sanitizeXlsxSheetName('A'.repeat(40), 0).length, 31);
});

test('buildXlsxArrayBuffer creates a valid multi-sheet workbook ZIP with inline strings and numbers', async () => {
  const buffer = await buildXlsxArrayBuffer([
    {
      name: 'Quote',
      headerRowIndex: 1,
      rows: [
        ['Quotation'],
        ['Category', 'Item', 'Qty', 'Cost'],
        ['Equipment', 'Switch & DSP <Rev A>', 2, { value: 1234.5, format: 'currency' }],
        [],
      ],
      columns: [{ width: 20 }, { width: 30 }],
    },
    {
      name: 'Quote', // duplicate name must be made unique
      rows: [['Labor'], ['Hours', 12.5]],
    },
  ]);

  const zip = await JSZip.loadAsync(buffer);
  const contentTypes = await zip.file('[Content_Types].xml')!.async('string');
  assert.match(contentTypes, /xl\/worksheets\/sheet2\.xml/);
  const workbook = await zip.file('xl/workbook.xml')!.async('string');
  assert.match(workbook, /name="Quote"/);
  assert.match(workbook, /name="Quote \(2\)"/);

  const sheet1 = await zip.file('xl/worksheets/sheet1.xml')!.async('string');
  assert.match(sheet1, /Quotation/);
  assert.match(sheet1, /Switch &amp; DSP &lt;Rev A&gt;/);
  assert.match(sheet1, /<v>1234\.5<\/v>/);
  assert.match(sheet1, /<pane ySplit="2" topLeftCell="A3"/);

  const sheet2 = await zip.file('xl/worksheets/sheet2.xml')!.async('string');
  assert.match(sheet2, /<v>12\.5<\/v>/);
});
