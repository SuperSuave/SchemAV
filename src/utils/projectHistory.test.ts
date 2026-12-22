import test from 'node:test';
import assert from 'node:assert/strict';
import { createBlankProject } from './projectLibrary';
import {
  MAX_NAMED_CHECKPOINTS,
  addCheckpointToList,
  createNamedCheckpoint,
  formatCheckpointTimestamp,
  isValidCheckpoint,
  removeCheckpointFromList,
  summarizeCheckpoint,
} from './projectHistory';

function makeSnapshot(name = 'Room AV') {
  const project = createBlankProject({ name });
  return {
    metadata: project.metadata,
    sheets: project.sheets,
    activeSheetId: project.activeSheetId,
  };
}

test('createNamedCheckpoint requires a written name and deep-clones project state', () => {
  const snapshot = makeSnapshot('Original Name');
  const blank = createNamedCheckpoint(snapshot, '   ');
  assert.equal(blank.ok, false);
  if (!blank.ok) assert.match(blank.error, /name/i);

  const created = createNamedCheckpoint(snapshot, '  Review Draft  ', '  Before layout  ', new Date('2026-12-22T10:00:00.000Z'));
  assert.equal(created.ok, true);
  if (!created.ok) return;
  assert.equal(created.checkpoint.name, 'Review Draft');
  assert.equal(created.checkpoint.note, 'Before layout');
  assert.equal(created.checkpoint.createdAt, '2026-12-22T10:00:00.000Z');
  assert.equal(created.checkpoint.metadata.name, 'Original Name');

  created.checkpoint.sheets[0].name = 'Changed Later';
  assert.notEqual(snapshot.sheets[0].name, 'Changed Later');
});

test('addCheckpointToList orders newest first, removes duplicates, and caps saved checkpoints', () => {
  const snapshot = makeSnapshot();
  let list = [] as ReturnType<typeof addCheckpointToList>;
  for (let i = 0; i < MAX_NAMED_CHECKPOINTS + 3; i += 1) {
    const result = createNamedCheckpoint(
      snapshot,
      `Point ${i}`,
      undefined,
      new Date(Date.UTC(2026, 11, 22, 10, i))
    );
    assert.equal(result.ok, true);
    if (!result.ok) return;
    list = addCheckpointToList(list, result.checkpoint);
  }
  assert.equal(list.length, MAX_NAMED_CHECKPOINTS);
  assert.equal(list[0].name, `Point ${MAX_NAMED_CHECKPOINTS + 2}`);
  assert.equal(list[list.length - 1].name, 'Point 3');

  const repeated = addCheckpointToList(list, list[0]);
  assert.equal(repeated.length, MAX_NAMED_CHECKPOINTS);
  assert.equal(repeated.filter((c) => c.id === list[0].id).length, 1);
});

test('removeCheckpointFromList removes only the requested checkpoint', () => {
  const snapshot = makeSnapshot();
  const first = createNamedCheckpoint(snapshot, 'First', undefined, new Date('2026-12-22T10:00:00.000Z'));
  const second = createNamedCheckpoint(snapshot, 'Second', undefined, new Date('2026-12-22T11:00:00.000Z'));
  assert.equal(first.ok && second.ok, true);
  if (!first.ok || !second.ok) return;
  const list = addCheckpointToList(addCheckpointToList([], first.checkpoint), second.checkpoint);
  const remaining = removeCheckpointFromList(list, first.checkpoint.id);
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].id, second.checkpoint.id);
});

test('isValidCheckpoint rejects malformed values', () => {
  const snapshot = makeSnapshot();
  const created = createNamedCheckpoint(snapshot, 'Valid');
  assert.equal(created.ok, true);
  if (!created.ok) return;
  assert.equal(isValidCheckpoint(created.checkpoint), true);
  assert.equal(isValidCheckpoint({ ...created.checkpoint, sheets: [] }), false);
  assert.equal(isValidCheckpoint({ ...created.checkpoint, name: '' }), false);
  assert.equal(isValidCheckpoint(null), false);
});

test('summarizeCheckpoint reports sheets, devices, and unique cables', () => {
  const snapshot = makeSnapshot();
  const created = createNamedCheckpoint(snapshot, 'Summary');
  assert.equal(created.ok, true);
  if (!created.ok) return;
  const summary = summarizeCheckpoint(created.checkpoint);
  assert.deepEqual(summary, { sheetCount: 1, deviceCount: 0, cableCount: 0 });
});

test('formatCheckpointTimestamp returns the original text for invalid dates', () => {
  assert.equal(formatCheckpointTimestamp('not-a-date'), 'not-a-date');
  assert.notEqual(formatCheckpointTimestamp('2026-12-22T10:00:00.000Z'), '');
});
