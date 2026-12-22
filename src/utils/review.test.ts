import test from 'node:test';
import assert from 'node:assert/strict';
import { AnnotationPin, CanvasSheet, PlacedDevice } from '../types/cad';
import {
  appendAnnotationReply,
  applyAnnotationStatus,
  buildFreehandPath,
  createAnnotationReply,
  createRedlinePoints,
  createReviewAnnotation,
  getAnnotationKind,
  getAnnotationTargetLabel,
  getAnnotationTargetType,
  getArrowHeadPoints,
  getRedlineBounds,
  getTargetAnchor,
  isRedlineLargeEnough,
  isReviewReadyForApproval,
  makeRedlineMarkup,
  mergeAnnotationLists,
  resolveAnnotationPosition,
  summarizeReview,
} from './review';

function makeDevice(overrides: Partial<PlacedDevice> & Pick<PlacedDevice, 'id'>): PlacedDevice {
  const { id, ...rest } = overrides;
  return {
    id,
    templateId: 'tpl-1',
    deviceTag: 'SW-01',
    model: 'Switcher',
    manufacturer: 'Extron',
    category: 'video-switch',
    x: 200,
    y: 140,
    width: 260,
    height: 160,
    inputs: [],
    outputs: [],
    ...rest,
  };
}

function makeSheet(): CanvasSheet {
  return {
    id: 'sheet-1',
    name: 'Main Schematic',
    sheetNumber: 'AV-101',
    description: '',
    devices: [makeDevice({ id: 'dev-1', deviceTag: 'SW-01' })],
    cables: [
      {
        id: 'cab-1',
        cableIdTag: 'V1001',
        fromDeviceId: 'dev-1',
        fromPortId: 'out-1',
        toDeviceId: 'dev-2',
        toPortId: 'in-1',
        color: '#2563eb',
        signalCategory: 'video',
        cableType: 'HDMI',
        lineStyle: 'orthogonal',
        waypoints: [{ x: 640, y: 300 }],
      },
    ],
    annotations: [],
  };
}

test('creates sheet, device, and cable comments with resolved target labels', () => {
  const sheet = makeSheet();
  const now = new Date('2026-12-22T12:00:00.000Z');

  const sheetPin = createReviewAnnotation({
    author: 'Reviewer',
    comment: 'Check overall flow',
    now,
  });
  assert.equal(sheetPin.status, 'open');
  assert.equal(sheetPin.createdAt, '2026-12-22');
  assert.equal(getAnnotationKind(sheetPin), 'pin');
  assert.equal(getAnnotationTargetType(sheetPin), 'sheet');
  assert.equal(getAnnotationTargetLabel(sheetPin, sheet), 'Sheet');

  const devicePin = createReviewAnnotation({
    sheet,
    targetType: 'device',
    targetId: 'dev-1',
    author: 'Reviewer',
    comment: 'Verify EDID setting',
    now,
  });
  assert.equal(getAnnotationTargetLabel(devicePin, sheet), 'SW-01');
  assert.equal(devicePin.targetLabel, 'SW-01');
  assert.deepEqual(
    { x: devicePin.x, y: devicePin.y },
    { x: 484, y: 124 }
  );
  assert.deepEqual(resolveAnnotationPosition(devicePin, sheet), { x: 484, y: 124 });
  assert.deepEqual(
    resolveAnnotationPosition(devicePin, sheet, { deviceWidth: 300 }),
    { x: 524, y: 124 }
  );

  const cablePin = createReviewAnnotation({
    sheet,
    targetType: 'cable',
    targetId: 'cab-1',
    author: 'Reviewer',
    comment: 'Confirm cable label',
    now,
  });
  assert.equal(getAnnotationTargetLabel(cablePin, sheet), 'V1001');
  assert.deepEqual(resolveAnnotationPosition(cablePin, sheet), { x: cablePin.x, y: cablePin.y });
  assert.deepEqual(
    resolveAnnotationPosition(cablePin, sheet, { cablePoint: { x: 640, y: 300 } }),
    { x: 640, y: 300 }
  );
  assert.equal(getAnnotationTargetLabel(cablePin, sheet).includes('V1001'), true);

  // Live target labels follow device renames and flag removed targets.
  sheet.devices[0].deviceTag = 'SW-RENAMED';
  assert.equal(getAnnotationTargetLabel(devicePin, sheet), 'SW-RENAMED');
  sheet.devices = [];
  const removedDevicePin = createReviewAnnotation({
    comment: 'Legacy note',
    now,
  });
  removedDevicePin.targetType = 'device';
  removedDevicePin.targetId = 'missing-device';
  removedDevicePin.targetLabel = 'Old SW-01';
  assert.equal(getAnnotationTargetLabel(removedDevicePin, sheet), 'Removed device');

  const fallbackAnchor = getTargetAnchor(sheet, 'sheet', undefined, { x: 10, y: 20 });
  assert.deepEqual(fallbackAnchor, { x: 10, y: 20 });
});

test('creates redline annotations and normalizes redline shapes', () => {
  const now = new Date('2026-12-22T12:00:00.000Z');
  const start = { x: 300, y: 260 };
  const end = { x: 180, y: 140 };

  const rectPoints = createRedlinePoints('rectangle', start, end);
  assert.deepEqual(rectPoints, [
    { x: 180, y: 140 },
    { x: 300, y: 260 },
  ]);
  assert.deepEqual(getRedlineBounds(rectPoints), { x: 180, y: 140, width: 120, height: 120 });

  const freehand = [
    { x: 100, y: 100 },
    { x: 130, y: 150 },
    { x: 180, y: 170 },
  ];
  assert.equal(buildFreehandPath(freehand), 'M 100 100 L 130 150 L 180 170');
  assert.equal(isRedlineLargeEnough('freehand', freehand[0], freehand[2], freehand), true);
  assert.equal(isRedlineLargeEnough('arrow', { x: 0, y: 0 }, { x: 5, y: 5 }), false);

  const arrowHead = getArrowHeadPoints({ x: 0, y: 0 }, { x: 100, y: 0 });
  const headPoints = arrowHead.split(' ');
  assert.equal(headPoints.length, 3);
  assert.equal(headPoints[0], '100,0');

  const markup = makeRedlineMarkup('rectangle', [start, end], '#ef4444');
  const pin = createReviewAnnotation({
    comment: '',
    author: 'Reviewer',
    redline: markup,
    now,
  });
  assert.equal(getAnnotationKind(pin), 'redline');
  assert.equal(pin.comment, 'Box redline');
  assert.deepEqual({ x: pin.x, y: pin.y }, { x: 180, y: 140 });
  assert.equal(pin.redline?.shape, 'rectangle');
});

test('adds replies and transitions comment status with review metadata', () => {
  const now = new Date('2026-12-22T12:00:00.000Z');
  const pin = createReviewAnnotation({
    author: 'Designer',
    comment: 'Please check amp tap',
    now,
  });
  const reply = createAnnotationReply('Reviewer', 'Tap is now 70V', now);
  const withReply = appendAnnotationReply(pin, reply);

  assert.equal(pin.replies, undefined);
  assert.equal(withReply.replies?.length, 1);
  assert.equal(withReply.replies?.[0].author, 'Reviewer');
  assert.equal(appendAnnotationReply(withReply, createAnnotationReply('Reviewer', '   ', now)), withReply);

  const resolved = applyAnnotationStatus(withReply, 'resolved', 'Reviewer', now);
  assert.equal(resolved.status, 'resolved');
  assert.equal(resolved.resolvedBy, 'Reviewer');
  assert.equal(resolved.resolvedAt, '2026-12-22');
  assert.equal(resolved.approvedBy, undefined);

  const approved = applyAnnotationStatus(resolved, 'approved', 'Lead', now);
  assert.equal(approved.status, 'approved');
  assert.equal(approved.approvedBy, 'Lead');
  assert.equal(approved.approvedAt, '2026-12-22');
  assert.equal(approved.resolvedBy, 'Reviewer');

  const reopened = applyAnnotationStatus(approved, 'open', 'Lead', now);
  assert.equal(reopened.status, 'open');
  assert.equal(reopened.resolvedBy, undefined);
  assert.equal(reopened.approvedAt, undefined);
  assert.equal(reopened.replies?.length, 1);
});

test('summarizes open, resolved, approved, and redline items for approval', () => {
  const sheet = makeSheet();
  const base: AnnotationPin = {
    id: 'pin-open',
    x: 100,
    y: 100,
    author: 'A',
    comment: 'Open comment',
    status: 'open',
    createdAt: '2026-12-22',
  };
  sheet.annotations = [
    base,
    { ...base, id: 'pin-resolved', status: 'resolved' },
    { ...base, id: 'pin-approved', status: 'approved' },
    {
      ...base,
      id: 'pin-redline',
      kind: 'redline',
      redline: makeRedlineMarkup('arrow', [{ x: 20, y: 20 }, { x: 80, y: 80 }]),
    },
  ];

  const summary = summarizeReview([sheet]);
  assert.deepEqual(summary, {
    total: 4,
    open: 2,
    resolved: 1,
    approved: 1,
    redlines: 1,
    openRedlines: 1,
    threadsWithReplies: 0,
    sheetsWithOpen: 1,
  });
  assert.equal(isReviewReadyForApproval([sheet]), false);

  sheet.annotations = sheet.annotations.map((pin) =>
    pin.status === 'open' ? applyAnnotationStatus(pin, 'resolved', 'Reviewer') : pin
  );
  assert.equal(isReviewReadyForApproval([sheet]), true);
  assert.equal(summarizeReview([sheet]).open, 0);
});

test('merges annotation replies, transitions, targets, and redlines without duplicates', () => {
  const now = new Date('2026-12-22T12:00:00.000Z');
  const local: AnnotationPin = {
    id: 'pin-1',
    x: 100,
    y: 100,
    author: 'Designer',
    comment: 'Original comment',
    status: 'open',
    createdAt: '2026-12-21',
    replies: [createAnnotationReply('Designer', 'Local reply', now)],
  };
  const incoming: AnnotationPin = {
    ...local,
    status: 'resolved',
    comment: 'Updated comment',
    resolvedBy: 'Reviewer',
    resolvedAt: '2026-12-22',
    targetType: 'device',
    targetId: 'dev-1',
    targetLabel: 'SW-01',
    replies: [
      local.replies![0],
      createAnnotationReply('Reviewer', 'Remote reply', now),
    ],
  };
  const incomingRedline: AnnotationPin = {
    id: 'pin-2',
    x: 200,
    y: 200,
    author: 'Reviewer',
    comment: 'Move this block',
    status: 'open',
    createdAt: '2026-12-22',
    kind: 'redline',
    redline: makeRedlineMarkup('rectangle', [{ x: 200, y: 200 }, { x: 300, y: 320 }]),
  };

  const result = mergeAnnotationLists([local], [incoming, incomingRedline]);
  assert.equal(result.added, 1);
  assert.equal(result.updated, 1);
  assert.equal(result.merged.length, 2);
  const mergedPin = result.merged.find((pin) => pin.id === 'pin-1')!;
  assert.equal(mergedPin.status, 'resolved');
  assert.equal(mergedPin.comment, 'Updated comment');
  assert.equal(mergedPin.targetLabel, 'SW-01');
  assert.equal(mergedPin.replies?.length, 2);
  assert.equal(mergedPin.replies?.[1].comment, 'Remote reply');
  const mergedRedline = result.merged.find((pin) => pin.id === 'pin-2')!;
  assert.equal(mergedRedline.kind, 'redline');
  assert.equal(mergedRedline.redline?.shape, 'rectangle');

  const repeat = mergeAnnotationLists(result.merged, [incoming, incomingRedline]);
  assert.equal(repeat.added, 0);
  assert.equal(repeat.updated, 0);
  assert.equal(repeat.merged.find((pin) => pin.id === 'pin-1')?.replies?.length, 2);

  const localApproved = applyAnnotationStatus(local, 'approved', 'Lead', now);
  const staleIncoming: AnnotationPin = { ...local, status: 'resolved' };
  const statusMerge = mergeAnnotationLists([localApproved], [staleIncoming]);
  assert.equal(statusMerge.merged[0].status, 'approved');
  assert.equal(statusMerge.updated, 0);
});

test('newer reopened thread transitions win merge conflicts', () => {
  const base: AnnotationPin = {
    id: 'pin-reopen',
    x: 100,
    y: 100,
    author: 'Designer',
    comment: 'Check label',
    status: 'open',
    createdAt: '2026-12-22',
  };
  const resolved = applyAnnotationStatus(
    base,
    'resolved',
    'Reviewer',
    new Date('2026-12-22T12:00:00.000Z')
  );
  const reopened = applyAnnotationStatus(
    resolved,
    'open',
    'Lead',
    new Date('2026-12-22T12:05:00.000Z')
  );

  assert.equal(reopened.status, 'open');
  assert.equal(reopened.resolvedBy, undefined);
  assert.equal(reopened.updatedAt, '2026-12-22T12:05:00.000Z');
  assert.equal(reopened.updatedAt! > resolved.updatedAt!, true);

  const merged = mergeAnnotationLists([resolved], [reopened]);
  assert.equal(merged.updated, 1);
  assert.equal(merged.merged[0].status, 'open');
  assert.equal(merged.merged[0].resolvedBy, undefined);
  assert.equal(merged.merged[0].approvedBy, undefined);

  // A stale resolved copy arriving after the reopen must not undo it.
  const reverse = mergeAnnotationLists([reopened], [resolved]);
  assert.equal(reverse.updated, 0);
  assert.equal(reverse.merged[0].status, 'open');
});
