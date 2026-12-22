import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import {
  buildCableScheduleCsv,
  buildCableTakeoffCsv,
  buildEquipmentBomCsv,
  buildHandoverFilename,
  buildHandoverPackage,
  buildHandoverReadme,
} from './handoverPackage';
import { createBlankProject } from './projectLibrary';

test('buildHandoverFilename includes sanitized project name, revision and date', () => {
  const project = createBlankProject({ name: 'Room 101 AV / Upgrade' });
  project.metadata.revision = 'Rev B';
  const filename = buildHandoverFilename(project.metadata, new Date('2026-12-22T15:00:00.000Z'));
  assert.equal(filename, 'SchemAV_Handover_Room_101_AV_Upgrade_Rev_B_2026-12-22.zip');
});

test('handover CSV builders emit headers for an empty project', () => {
  assert.match(buildCableScheduleCsv([]), /"Cable ID"/);
  assert.match(buildEquipmentBomCsv([]), /"Model \/ Product"/);
  assert.match(buildCableTakeoffCsv([]), /"Cable Model \/ Specification"/);
});

test('handover CSV builders neutralize spreadsheet formula cells', () => {
  const project = createBlankProject({ name: 'Formula Test' });
  const sheet = project.sheets[0];
  sheet.devices.push({
    id: 'dev-formula',
    templateId: 'tpl-formula',
    customName: '=HYPERLINK("http://evil.example","Click")',
    model: '+SUM(A1:A2)',
    manufacturer: '@AVCorp',
    category: 'dsp',
    x: 0,
    y: 0,
    width: 120,
    height: 80,
    inputs: [],
    outputs: [],
  });
  sheet.devices.push({
    id: 'dev-formula-2',
    templateId: 'tpl-formula-2',
    customName: 'Second Device',
    productName: '=1+1',
    modelNumber: '@SUM(A1)',
    model: 'NormalModel',
    manufacturer: '+AVCorp',
    category: 'dsp',
    x: 200,
    y: 0,
    width: 120,
    height: 80,
    inputs: [],
    outputs: [],
  });
  const csv = buildEquipmentBomCsv([sheet]);
  assert.ok(csv.includes('"\'+AVCorp"'));
  assert.ok(csv.includes('"\'=1+1 (@SUM(A1))"'));
});

test('buildHandoverReadme lists contents and revision', () => {
  const project = createBlankProject({ name: 'Library AV' });
  const readme = buildHandoverReadme(project.metadata, {
    packageName: 'SchemAV_Handover_Library_AV_Rev_A_2026-12-22',
    generatedAt: '2026-12-22T15:00:00.000Z',
    date: '2026-12-22',
    revision: project.metadata.revision,
    contents: [
      {
        path: '01_Drawings/Test.pdf',
        category: 'drawings',
        description: 'Test drawing',
        bytes: 1234,
      },
    ],
  });
  assert.match(readme, /Library AV/);
  assert.match(readme, /01_Drawings\/Test\.pdf/);
  assert.match(readme, /manifest\.json/);
});

test('buildHandoverPackage packs drawings, schedules, reports, project file and manifest', async () => {
  const project = createBlankProject({ name: 'Empty Room AV' });
  const result = await buildHandoverPackage(
    {
      sheets: project.sheets,
      metadata: project.metadata,
      activeSheetId: project.activeSheetId,
      now: new Date('2026-12-22T15:00:00.000Z'),
    },
    {}
  );

  assert.match(result.filename, /^SchemAV_Handover_Empty_Room_AV_Rev_A_2026-12-22\.zip$/);
  assert.equal(result.blob.type, 'application/zip');
  assert.ok(result.files.includes('README.txt'));
  assert.ok(result.files.includes('manifest.json'));
  assert.ok(result.files.some((f) => f.startsWith('01_Drawings/') && f.endsWith('.pdf')));
  assert.ok(result.files.includes('02_Schedules/Cable_Schedule.csv'));
  assert.ok(result.files.includes('02_Schedules/Bill_of_Materials_Equipment.csv'));
  assert.ok(result.files.includes('02_Schedules/Field_Test_Plan.csv'));
  assert.ok(result.files.includes('02_Schedules/Punch_List.csv'));
  assert.ok(result.files.includes('04_Reports/AsBuilt_Commissioning_Report.pdf'));
  assert.ok(result.files.includes('04_Reports/Location_Map_and_Routes.pdf'));
  assert.ok(result.files.some((f) => f.startsWith('05_Project/') && f.endsWith('.schemav.json')));
  // No cables means no wire labels are added.
  assert.equal(result.files.some((f) => f.startsWith('03_Labels/')), false);

  const buffer = await result.blob.arrayBuffer();
  const zip = await JSZip.loadAsync(buffer);
  const manifestEntry = zip.file(`${result.baseName}/manifest.json`);
  assert.ok(manifestEntry);
  const manifest = JSON.parse(await manifestEntry!.async('string'));
  assert.equal(manifest.revision, project.metadata.revision);
  assert.equal(manifest.date, '2026-12-22');
  assert.equal(manifest.project.name, 'Empty Room AV');
  assert.equal(manifest.summary.sheetCount, 1);
  assert.equal(manifest.summary.fileCount, result.files.length - 1); // manifest lists deliverables, not itself
  assert.equal(manifest.contents.some((f: { path: string }) => f.path === 'manifest.json'), false);
  assert.equal(result.manifest.contents.some((f) => f.path === 'manifest.json'), false);

  const projectEntry = zip.file(
    `${result.baseName}/${result.files.find((f) => f.endsWith('.schemav.json'))}`
  );
  assert.ok(projectEntry);
  const parsedProject = JSON.parse(await projectEntry!.async('string'));
  assert.equal(parsedProject.metadata.name, 'Empty Room AV');
  assert.equal(parsedProject.sheets.length, 1);

  const readmeEntry = zip.file(`${result.baseName}/README.txt`);
  assert.ok(readmeEntry);
  assert.match(await readmeEntry!.async('string'), /CONTENTS/);
});
