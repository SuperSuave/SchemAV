import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildProjectFilename,
  cloneTemplateAsNewProject,
  createBlankProject,
  createProjectSnapshotHash,
  deleteSavedProject,
  duplicateSavedProject,
  parseOpenedProjectFile,
  SavedProjectRecord,
  saveProjectAsCopy,
  serializeProjectFile,
  summarizeSavedProject,
  upsertSavedProject,
} from './projectLibrary';
import { PROJECT_TEMPLATES } from '../data/templates';

test('createBlankProject builds a valid empty single-sheet project with defaults and custom overrides', () => {
  const fixedDate = new Date('2026-12-12T17:00:00.000Z');
  const created = createBlankProject({
    name: 'Boardroom West AV',
    client: 'Northwind Corp',
    location: 'Floor 3',
    engineer: 'A. Medina, CTS-D',
    company: 'Apex AV',
    firstSheetName: 'Audio Signal Flow',
    firstSheetNumber: 'AV-201',
    now: fixedDate,
  });

  assert.equal(created.metadata.name, 'Boardroom West AV');
  assert.equal(created.metadata.client, 'Northwind Corp');
  assert.equal(created.metadata.location, 'Floor 3');
  assert.equal(created.metadata.engineer, 'A. Medina, CTS-D');
  assert.equal(created.metadata.company, 'Apex AV');
  assert.equal(created.metadata.revision, 'Rev A');
  assert.equal(created.metadata.date, '2026-12-12');
  assert.equal(created.sheets.length, 1);
  assert.equal(created.sheets[0].sheetNumber, 'AV-201');
  assert.equal(created.sheets[0].name, 'Audio Signal Flow');
  assert.equal(created.sheets[0].devices.length, 0);
  assert.equal(created.sheets[0].cables.length, 0);
  assert.equal(created.activeSheetId, created.sheets[0].id);
});

test('cloneTemplateAsNewProject creates an isolated copy with a fresh project ID', () => {
  const template = PROJECT_TEMPLATES[0];
  const cloned = cloneTemplateAsNewProject(template, {
    name: 'Training Room 4B',
    client: 'Contoso',
  });

  assert.notEqual(cloned.metadata.id, template.metadata.id);
  assert.equal(cloned.metadata.name, 'Training Room 4B');
  assert.equal(cloned.metadata.client, 'Contoso');
  assert.equal(cloned.sheets.length, template.sheets.length);
  assert.equal(cloned.activeSheetId, cloned.sheets[0].id);

  // Mutating the clone does not mutate the built-in template
  cloned.sheets[0].name = 'Modified Sheet';
  assert.notEqual(template.sheets[0].name, 'Modified Sheet');
});

test('serializeProjectFile and parseOpenedProjectFile round-trip project state cleanly', () => {
  const blank = createBlankProject({ name: 'Auditorium Upgrade' });
  const raw = serializeProjectFile(
    blank.metadata,
    blank.sheets,
    blank.activeSheetId,
    '2026-12-12T17:30:00.000Z'
  );
  const parsed = parseOpenedProjectFile(raw);

  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.metadata.name, 'Auditorium Upgrade');
    assert.equal(parsed.metadata.id, blank.metadata.id);
    assert.equal(parsed.sheets.length, 1);
    assert.equal(parsed.activeSheetId, blank.activeSheetId);
    assert.equal(parsed.exportedAt, '2026-12-12T17:30:00.000Z');
  }

  const invalid = parseOpenedProjectFile('{"invalid": true}');
  assert.equal(invalid.ok, false);
});

test('buildProjectFilename sanitizes project names and adds .schemav.json extension', () => {
  assert.equal(
    buildProjectFilename('HQ Executive Boardroom (Rev C) / West'),
    'HQ_Executive_Boardroom_Rev_C_West.schemav.json'
  );
  assert.equal(buildProjectFilename('   '), 'SchemAV_Project.schemav.json');
});

test('upsertSavedProject, saveProjectAsCopy, duplicateSavedProject, and deleteSavedProject manage library cleanly', () => {
  const p1 = createBlankProject({ name: 'Project One' });
  const p2 = createBlankProject({ name: 'Project Two' });

  let library: SavedProjectRecord[] = [];
  const r1 = upsertSavedProject(library, {
    ...p1,
    savedAt: '2026-12-12T10:00:00.000Z',
  });
  library = r1.projects;
  assert.equal(library.length, 1);

  const r2 = upsertSavedProject(library, {
    ...p2,
    savedAt: '2026-12-12T11:00:00.000Z',
  });
  library = r2.projects;
  assert.equal(library.length, 2);
  // Sorted newest-first
  assert.equal(library[0].metadata.name, 'Project Two');

  // Updating p1 moves it to the top without duplicating its record
  const r1Updated = upsertSavedProject(library, {
    id: r1.savedRecord.id,
    metadata: { ...r1.savedRecord.metadata, name: 'Project One Revised' },
    sheets: r1.savedRecord.sheets,
    activeSheetId: r1.savedRecord.activeSheetId,
    savedAt: '2026-12-12T12:00:00.000Z',
  });
  library = r1Updated.projects;
  assert.equal(library.length, 2);
  assert.equal(library[0].metadata.name, 'Project One Revised');

  // Save As creates a distinct record with a new ID
  const copyRes = saveProjectAsCopy(library, {
    newName: 'Project One Backup',
    newRevision: 'Rev B',
    metadata: r1Updated.savedRecord.metadata,
    sheets: r1Updated.savedRecord.sheets,
    activeSheetId: r1Updated.savedRecord.activeSheetId,
    savedAt: '2026-12-12T13:00:00.000Z',
  });
  library = copyRes.projects;
  assert.equal(library.length, 3);
  assert.notEqual(copyRes.savedRecord.id, r1Updated.savedRecord.id);
  assert.equal(copyRes.savedRecord.metadata.name, 'Project One Backup');
  assert.equal(copyRes.savedRecord.metadata.revision, 'Rev B');

  // Duplicate
  const dupRes = duplicateSavedProject(library, r2.savedRecord.id, '2026-12-12T14:00:00.000Z');
  library = dupRes.projects;
  assert.equal(library.length, 4);
  assert.equal(dupRes.duplicated?.metadata.name, 'Project Two (Copy)');

  // Delete
  library = deleteSavedProject(library, copyRes.savedRecord.id);
  assert.equal(library.length, 3);
  assert.equal(library.some((p) => p.id === copyRes.savedRecord.id), false);
});

test('summarizeSavedProject deduplicates cross-sheet cables and detects snapshot hash changes', () => {
  const tmpl = PROJECT_TEMPLATES[0];
  const stats = summarizeSavedProject({ sheets: tmpl.sheets });
  assert.equal(stats.sheetCount, tmpl.sheets.length);
  assert.ok(stats.deviceCount > 0);
  assert.ok(stats.cableCount > 0);

  const hashA = createProjectSnapshotHash(tmpl.metadata, tmpl.sheets);
  const hashB = createProjectSnapshotHash({ ...tmpl.metadata, name: 'Renamed' }, tmpl.sheets);
  assert.notEqual(hashA, hashB);
});
