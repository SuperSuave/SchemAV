import test from 'node:test';
import assert from 'node:assert/strict';
import { CommissioningEvidence } from '../types/cad';
import {
  addEvidenceItem,
  filterValidEvidence,
  isImageDataUrl,
  isValidEvidenceItem,
  mergeEvidenceLists,
  needsCloseoutEvidence,
  removeEvidenceItem,
} from './evidence';
import {
  mergeCableCommissioningRecords,
  mergeDeviceCommissioningRecords,
} from './commissioning';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function makeEvidence(id: string, kind: CommissioningEvidence['kind'], capturedAt: string): CommissioningEvidence {
  return {
    id,
    kind,
    dataUrl: PNG,
    capturedAt,
    capturedBy: 'Tech A',
    caption: kind,
  };
}

test('evidence validation and closeout requirements', () => {
  assert.equal(needsCloseoutEvidence('fault'), true);
  assert.equal(needsCloseoutEvidence('verified'), true);
  assert.equal(needsCloseoutEvidence('tested'), false);
  assert.equal(needsCloseoutEvidence('pending'), false);

  assert.equal(isImageDataUrl(PNG), true);
  assert.equal(isImageDataUrl('data:text/html;base64,AAAA'), false);
  assert.equal(isImageDataUrl('https://example.com/photo.jpg'), false);

  const valid = makeEvidence('ev-1', 'photo', '2026-12-22T10:00:00.000Z');
  assert.equal(isValidEvidenceItem(valid), true);
  assert.equal(isValidEvidenceItem({ ...valid, kind: 'video' }), false);
  assert.equal(isValidEvidenceItem({ ...valid, dataUrl: 'javascript:alert(1)' }), false);
  assert.deepEqual(
    filterValidEvidence([valid, { bad: true }, null, makeEvidence('ev-2', 'signature', '2026-12-22T10:01:00.000Z')]).map((e) => e.id),
    ['ev-1', 'ev-2']
  );
});

test('addEvidenceItem enforces maximum count and updates by id', () => {
  let list: CommissioningEvidence[] = [];
  for (let i = 0; i < 15; i += 1) {
    list = addEvidenceItem(list, makeEvidence(`ev-${i}`, 'photo', `2026-12-22T10:${String(i).padStart(2, '0')}:00.000Z`), 12);
  }
  assert.equal(list.length, 12);
  assert.equal(list[0].id, 'ev-3');
  assert.equal(list[11].id, 'ev-14');

  const updated = addEvidenceItem(list, { ...makeEvidence('ev-14', 'screenshot', '2026-12-22T10:14:00.000Z'), caption: 'updated' }, 12);
  assert.equal(updated.length, 12);
  assert.equal(updated.find((e) => e.id === 'ev-14')?.kind, 'screenshot');
  assert.equal(updated.find((e) => e.id === 'ev-14')?.caption, 'updated');
});

test('removeEvidenceItem returns undefined when the last item is removed', () => {
  const list = [makeEvidence('ev-1', 'photo', '2026-12-22T10:00:00.000Z')];
  assert.deepEqual(removeEvidenceItem(list, 'ev-1'), undefined);
  assert.equal(removeEvidenceItem(undefined, 'ev-1'), undefined);
  const two = [...list, makeEvidence('ev-2', 'signature', '2026-12-22T10:02:00.000Z')];
  assert.deepEqual(removeEvidenceItem(two, 'ev-1')?.map((e) => e.id), ['ev-2']);
});

test('mergeEvidenceLists unions offline attachments by id in capture order', () => {
  const local = [
    makeEvidence('ev-2', 'signature', '2026-12-22T10:02:00.000Z'),
    makeEvidence('ev-1', 'photo', '2026-12-22T10:00:00.000Z'),
  ];
  const remote = [
    makeEvidence('ev-3', 'screenshot', '2026-12-22T10:05:00.000Z'),
    makeEvidence('ev-2', 'signature', '2026-12-22T10:02:00.000Z'),
  ];
  const merged = mergeEvidenceLists(local, remote);
  assert.deepEqual(merged?.map((e) => e.id), ['ev-1', 'ev-2', 'ev-3']);
  assert.equal(mergeEvidenceLists([], []), undefined);
  assert.equal(mergeEvidenceLists(undefined, [local[0]])?.length, 1);
});

test('commissioning record merge keeps newer scalars and combined evidence', () => {
  const older = {
    status: 'fault' as const,
    faultNote: 'Open pair',
    updatedAt: '2026-12-22T10:00:00.000Z',
    evidence: [makeEvidence('ev-1', 'photo', '2026-12-22T10:00:00.000Z')],
  };
  const newer = {
    status: 'verified' as const,
    testedBy: 'AM',
    updatedAt: '2026-12-22 10:30',
    evidence: [makeEvidence('ev-2', 'signature', '2026-12-22T10:30:00.000Z')],
  };
  const cableMerged = mergeCableCommissioningRecords(older, newer);
  assert.equal(cableMerged.status, 'verified');
  assert.equal(cableMerged.testedBy, 'AM');
  assert.deepEqual(cableMerged.evidence?.map((e) => e.id), ['ev-1', 'ev-2']);

  const reverse = mergeCableCommissioningRecords(newer, older);
  assert.equal(reverse.status, 'verified');
  assert.deepEqual(reverse.evidence?.map((e) => e.id), ['ev-1', 'ev-2']);

  const deviceMerged = mergeDeviceCommissioningRecords(
    { status: 'fault', notes: 'No power', updatedAt: '2026-12-22T09:00:00.000Z', evidence: [makeEvidence('ev-a', 'photo', '2026-12-22T09:00:00.000Z')] },
    { status: 'verified', serialNumber: 'SN-1', updatedAt: '2026-12-22T11:00:00.000Z' }
  );
  assert.equal(deviceMerged.status, 'verified');
  assert.equal(deviceMerged.serialNumber, 'SN-1');
  assert.deepEqual(deviceMerged.evidence?.map((e) => e.id), ['ev-a']);
});
