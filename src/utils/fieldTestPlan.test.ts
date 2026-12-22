import test from 'node:test';
import assert from 'node:assert/strict';
import { CanvasSheet, FieldTestCase, FieldTestPlan, PlacedDevice, PunchListItem } from '../types/cad';
import {
  buildFieldTestPlanCsv,
  buildPunchListCsv,
  createFieldTestCase,
  createPunchItem,
  createPunchItemFromTest,
  generateStandardFieldTests,
  formatFieldDate,
  getAcceptanceReadiness,
  getFieldTestPlanSummary,
  getFieldTargetKey,
  getPunchItemsForTest,
  isAcceptedWithOpenWork,
  isFieldTestPlanReadyForAcceptance,
  mergeFieldTestPlans,
  normalizeFieldTarget,
  removeFieldTestCase,
  removePunchListItem,
  reopenPunchItem,
  resolveFieldTargetLabel,
  resolveFieldTargetSheetLabel,
  resolvePunchItem,
  setFieldTestStatus,
  sortFieldTests,
  sortPunchItems,
  startPunchItem,
  updateFieldTestCase,
  updatePunchItem,
  upsertFieldTestCase,
  upsertPunchListItem,
} from './fieldTestPlan';

function makeDevice(overrides: Partial<PlacedDevice> & Pick<PlacedDevice, 'id'>): PlacedDevice {
  const { id, ...rest } = overrides;
  return {
    id,
    templateId: 'tpl-1',
    deviceTag: 'SW-01',
    model: 'Switcher',
    manufacturer: 'Extron',
    category: 'video-switch',
    x: 100,
    y: 100,
    width: 200,
    height: 140,
    inputs: [],
    outputs: [],
    ...rest,
  };
}

function makeSheet(): CanvasSheet {
  const sw = makeDevice({
    id: 'dev-sw',
    deviceTag: 'SW-01',
    inputs: [
      {
        id: 'sw-in-1',
        name: 'HDMI IN 1',
        direction: 'input',
        signalCategory: 'video',
        connectorType: 'HDMI',
      },
    ],
    outputs: [
      {
        id: 'sw-out-1',
        name: 'HDMI OUT 1',
        direction: 'output',
        signalCategory: 'video',
        connectorType: 'HDMI',
      },
    ],
  });
  const display = makeDevice({
    id: 'dev-disp',
    deviceTag: 'DISP-01',
    model: 'Display',
    category: 'display',
    inputs: [
      {
        id: 'disp-in-1',
        name: 'HDMI IN',
        direction: 'input',
        signalCategory: 'video',
        connectorType: 'HDMI',
      },
    ],
  });
  return {
    id: 'sheet-1',
    sheetNumber: 'AV-101',
    name: 'Main Room',
    devices: [sw, display],
    cables: [
      {
        id: 'cab-1',
        cableIdTag: 'V1001',
        fromDeviceId: 'dev-sw',
        fromPortId: 'sw-out-1',
        toDeviceId: 'dev-disp',
        toPortId: 'disp-in-1',
        color: '#38bdf8',
        signalCategory: 'video',
        cableType: 'HDMI 18Gbps',
        lineStyle: 'orthogonal',
      },
    ],
    symbols: [],
    annotations: [],
  } as unknown as CanvasSheet;
}

test('normalizeFieldTarget keeps only fields for the target type', () => {
  const portTarget = normalizeFieldTarget({
    sheetId: 'sheet-1',
    targetType: 'port',
    deviceId: 'dev-sw',
    portId: 'sw-out-1',
    portDirection: 'output',
    cableId: 'should-drop',
    targetLabel: '  SW-01 · OUT HDMI OUT 1  ',
  });
  assert.deepEqual(portTarget, {
    sheetId: 'sheet-1',
    targetType: 'port',
    deviceId: 'dev-sw',
    portId: 'sw-out-1',
    portDirection: 'output',
    targetLabel: 'SW-01 · OUT HDMI OUT 1',
  });
  assert.equal(getFieldTargetKey(portTarget), 'port|sheet-1|dev-sw||output|sw-out-1');

  const cableTarget = normalizeFieldTarget({
    sheetId: 'sheet-1',
    targetType: 'cable',
    deviceId: 'drop',
    cableId: 'cab-1',
  });
  assert.deepEqual(cableTarget, { sheetId: 'sheet-1', targetType: 'cable', cableId: 'cab-1' });
});

test('resolveFieldTargetLabel resolves live device, port, cable, sheet and removed targets', () => {
  const sheet = makeSheet();
  assert.equal(
    resolveFieldTargetLabel({ sheetId: 'sheet-1', targetType: 'sheet' }, [sheet]),
    'AV-101'
  );
  assert.equal(
    resolveFieldTargetLabel(
      { sheetId: 'sheet-1', targetType: 'device', deviceId: 'dev-disp' },
      [sheet]
    ),
    'DISP-01'
  );
  assert.equal(
    resolveFieldTargetLabel(
      {
        sheetId: 'sheet-1',
        targetType: 'port',
        deviceId: 'dev-sw',
        portId: 'sw-out-1',
        portDirection: 'output',
      },
      [sheet]
    ),
    'SW-01 · OUT HDMI OUT 1'
  );
  assert.equal(
    resolveFieldTargetLabel({ sheetId: 'sheet-1', targetType: 'cable', cableId: 'cab-1' }, [sheet]),
    'V1001 (SW-01 → DISP-01)'
  );
  assert.equal(
    resolveFieldTargetLabel({ sheetId: 'sheet-1', targetType: 'device', deviceId: 'gone' }, [sheet]),
    'Removed device'
  );
  assert.equal(
    resolveFieldTargetLabel(
      { sheetId: 'missing', targetType: 'cable', cableId: 'cab-1' },
      [sheet]
    ),
    'V1001 (SW-01 → DISP-01)'
  );
  assert.equal(
    resolveFieldTargetSheetLabel(
      { sheetId: 'missing', targetType: 'cable', cableId: 'cab-1' },
      [sheet]
    ),
    'AV-101'
  );
});

test('field test status updates record technician, timestamp, and reset cleanly', () => {
  const target = { sheetId: 'sheet-1', targetType: 'sheet' as const };
  const test = createFieldTestCase({
    title: '  HDMI pass-through  ',
    target,
    expectedResult: '1080p60 signal locks',
    now: new Date('2026-12-22T10:00:00.000Z'),
  });
  assert.equal(test.title, 'HDMI pass-through');
  assert.equal(test.status, 'planned');
  assert.equal(test.createdAt, '2026-12-22T10:00:00.000Z');

  const failed = setFieldTestStatus(
    test,
    'failed',
    'Dana',
    'No signal on input 2',
    new Date('2026-12-22T11:00:00.000Z')
  );
  assert.equal(failed.status, 'failed');
  assert.equal(failed.testedBy, 'Dana');
  assert.equal(failed.testedAt, '2026-12-22T11:00:00.000Z');
  assert.equal(failed.actualResult, 'No signal on input 2');

  const reset = setFieldTestStatus(failed, 'planned', 'Dana', undefined, new Date('2026-12-22T12:00:00.000Z'));
  assert.equal(reset.status, 'planned');
  assert.equal(reset.testedAt, undefined);
  assert.equal(reset.actualResult, 'No signal on input 2');

  const edited = updateFieldTestCase(
    reset,
    { title: 'HDMI pass-through check', description: 'Verify EDID' },
    new Date('2026-12-22T12:30:00.000Z')
  );
  assert.equal(edited.title, 'HDMI pass-through check');
  assert.equal(edited.description, 'Verify EDID');
  assert.equal(edited.updatedAt, '2026-12-22T12:30:00.000Z');
});

test('punch items require a resolution note, can reopen, and edit fields', () => {
  const item = createPunchItem({
    title: 'Re-terminate HDMI',
    target: { sheetId: 'sheet-1', targetType: 'port', deviceId: 'dev-disp', portId: 'disp-in-1' },
    severity: 'high',
    assignedTo: 'Alex',
    dueDate: '2026-12-24',
    now: new Date('2026-12-22T10:00:00.000Z'),
  });
  assert.equal(item.status, 'open');

  const started = startPunchItem(item, new Date('2026-12-22T10:30:00.000Z'));
  assert.equal(started.status, 'in-progress');

  const unchanged = resolvePunchItem(started, '   ', 'Alex', new Date('2026-12-22T11:00:00.000Z'));
  assert.equal(unchanged.status, 'in-progress');

  const resolved = resolvePunchItem(
    started,
    'Replaced connector and verified lock',
    'Alex',
    new Date('2026-12-22T11:05:00.000Z')
  );
  assert.equal(resolved.status, 'resolved');
  assert.equal(resolved.resolutionNote, 'Replaced connector and verified lock');
  assert.equal(resolved.resolvedBy, 'Alex');
  assert.equal(resolved.resolvedAt, '2026-12-22T11:05:00.000Z');

  const reopened = reopenPunchItem(resolved, new Date('2026-12-22T12:00:00.000Z'));
  assert.equal(reopened.status, 'open');
  assert.equal(reopened.resolutionNote, undefined);
  assert.equal(reopened.resolvedAt, undefined);
  assert.equal(reopened.updatedAt, '2026-12-22T12:00:00.000Z');

  const edited = updatePunchItem(
    reopened,
    { title: 'Re-terminate and test HDMI', severity: 'critical' },
    new Date('2026-12-22T12:15:00.000Z')
  );
  assert.equal(edited.title, 'Re-terminate and test HDMI');
  assert.equal(edited.severity, 'critical');
});

test('failed test creates a linked punch item and dedupes active links', () => {
  const test = createFieldTestCase({
    id: 'ft-1',
    title: 'HDMI signal test',
    target: { sheetId: 'sheet-1', targetType: 'cable', cableId: 'cab-1' },
    status: 'failed',
    expectedResult: '1080p locks',
    actualResult: 'No signal',
    testedBy: 'Dana',
    now: new Date('2026-12-22T10:00:00.000Z'),
  });
  const punch = createPunchItemFromTest(test, 'Owner', new Date('2026-12-22T10:05:00.000Z'));
  assert.equal(punch.severity, 'high');
  assert.equal(punch.sourceTestId, 'ft-1');
  assert.equal(punch.assignedTo, 'Dana');
  assert.match(punch.description || '', /Observed: No signal/);
  assert.match(punch.description || '', /Expected: 1080p locks/);
  assert.deepEqual(punch.target, test.target);

  const plan = upsertPunchListItem(
    { tests: [test], punchItems: [] },
    punch,
    new Date('2026-12-22T10:06:00.000Z')
  );
  assert.equal(getPunchItemsForTest(plan, 'ft-1').length, 1);
});

test('generateStandardFieldTests creates device and cable tests and skips existing targets', () => {
  const sheet = makeSheet();
  const generated = generateStandardFieldTests([sheet], [], new Date('2026-12-22T10:00:00.000Z'));
  assert.equal(generated.length, 3);
  assert.equal(
    generated.filter((test) => test.target.targetType === 'device').length,
    2
  );
  const cableTest = generated.find((test) => test.target.targetType === 'cable');
  assert.ok(cableTest);
  assert.equal(cableTest!.category, 'signal');
  assert.equal(cableTest!.target.cableId, 'cab-1');
  assert.match(cableTest!.expectedResult || '', /SW-01 HDMI OUT 1 to DISP-01 HDMI IN/);

  const secondPass = generateStandardFieldTests(
    [sheet],
    generated,
    new Date('2026-12-22T10:05:00.000Z')
  );
  assert.equal(secondPass.length, 0);
});

test('summary counts test statuses, punch statuses, and sign-off blockers', () => {
  const now = new Date('2026-12-22T10:00:00.000Z');
  const target = { sheetId: 'sheet-1', targetType: 'sheet' as const };
  const tests: FieldTestCase[] = [
    createFieldTestCase({ id: 't1', title: 'A', target, now }),
    createFieldTestCase({ id: 't2', title: 'B', target, now }),
    createFieldTestCase({ id: 't3', title: 'C', target, now }),
    createFieldTestCase({ id: 't4', title: 'D', target, now }),
  ];
  tests[0] = setFieldTestStatus(tests[0], 'passed', 'Dana', 'OK', now);
  tests[1] = setFieldTestStatus(tests[1], 'failed', 'Dana', 'Bad', now);
  tests[2] = setFieldTestStatus(tests[2], 'blocked', 'Dana', 'Waiting on part', now);
  const punchItems: PunchListItem[] = [
    createPunchItem({ id: 'p1', title: 'Open', target, severity: 'critical', now }),
    createPunchItem({ id: 'p2', title: 'Working', target, severity: 'low', now }),
    createPunchItem({ id: 'p3', title: 'Closed', target, severity: 'high', now }),
  ];
  punchItems[1] = startPunchItem(punchItems[1], now);
  punchItems[2] = resolvePunchItem(punchItems[2], 'Fixed', 'Alex', now);
  const plan = { tests, punchItems };
  const summary = getFieldTestPlanSummary(plan);
  assert.deepEqual(summary, {
    totalTests: 4,
    planned: 1,
    passed: 1,
    failed: 1,
    blocked: 1,
    completionPercent: 25,
    totalPunch: 3,
    openPunch: 1,
    inProgressPunch: 1,
    resolvedPunch: 1,
    activePunch: 2,
    criticalOpenPunch: 1,
    incompleteTests: 3,
    blockers: 5,
  });
  assert.equal(isFieldTestPlanReadyForAcceptance(plan), false);
  assert.equal(
    isFieldTestPlanReadyForAcceptance({ tests: [tests[0]], punchItems: [punchItems[2]] }),
    true
  );
  assert.equal(
    isFieldTestPlanReadyForAcceptance({ tests: [tests[3]], punchItems: [] }),
    false
  );
  assert.equal(getFieldTestPlanSummary(undefined).blockers, 0);
});

test('acceptance readiness blocks planned, blocked, failed tests, open punch, and faults', () => {
  const now = new Date('2026-12-22T10:00:00.000Z');
  const target = { sheetId: 'sheet-1', targetType: 'sheet' as const };
  const planned = createFieldTestCase({ id: 't1', title: 'Planned', target, now });
  const blocked = setFieldTestStatus(
    createFieldTestCase({ id: 't2', title: 'Blocked', target, now }),
    'blocked',
    'Dana',
    'Waiting on part',
    now
  );
  const passed = setFieldTestStatus(
    createFieldTestCase({ id: 't3', title: 'Passed', target, now }),
    'passed',
    'Dana',
    'OK',
    now
  );
  const punch = createPunchItem({ id: 'p1', title: 'Open punch', target, now });

  const plannedReadiness = getAcceptanceReadiness({ tests: [planned], punchItems: [] });
  assert.equal(plannedReadiness.ready, false);
  assert.equal(plannedReadiness.incompleteTests, 1);
  assert.equal(plannedReadiness.totalBlockers, 1);

  const blockedReadiness = getAcceptanceReadiness({ tests: [blocked], punchItems: [] });
  assert.equal(blockedReadiness.ready, false);
  assert.equal(blockedReadiness.blockedTests, 1);

  const mixed = getAcceptanceReadiness({ tests: [planned, blocked, passed], punchItems: [punch] }, 2);
  assert.equal(mixed.ready, false);
  assert.equal(mixed.incompleteTests, 2);
  assert.equal(mixed.openPunchItems, 1);
  assert.equal(mixed.commissioningFaults, 2);
  assert.equal(mixed.totalBlockers, 5);

  const ready = getAcceptanceReadiness({ tests: [passed], punchItems: [] }, 0);
  assert.equal(ready.ready, true);
  assert.equal(ready.totalBlockers, 0);
  assert.equal(getAcceptanceReadiness(undefined, 0).ready, true);

  assert.equal(
    isAcceptedWithOpenWork(
      {
        fieldTestPlan: { tests: [planned], punchItems: [] },
        commissioningSignOff: { acceptanceStatus: 'accepted' },
      },
      0
    ),
    true
  );
  assert.equal(
    isAcceptedWithOpenWork(
      {
        fieldTestPlan: { tests: [passed], punchItems: [] },
        commissioningSignOff: { acceptanceStatus: 'accepted' },
      },
      0
    ),
    false
  );
  assert.equal(
    isAcceptedWithOpenWork(
      {
        fieldTestPlan: { tests: [passed], punchItems: [] },
        commissioningSignOff: { acceptanceStatus: 'conditional' },
      },
      0
    ),
    false
  );
});

test('formatFieldDate uses the local calendar date', () => {
  const localEvening = new Date(2026, 11, 22, 20, 30, 0);
  assert.equal(formatFieldDate(localEvening.toISOString()), '2026-12-22');
  assert.equal(formatFieldDate(undefined), '—');
  assert.equal(formatFieldDate('not-a-date'), 'not-a-date');
});

test('sortFieldTests and sortPunchItems put unresolved work first', () => {
  const now = new Date('2026-12-22T10:00:00.000Z');
  const target = { sheetId: 'sheet-1', targetType: 'sheet' as const };
  const passed = setFieldTestStatus(createFieldTestCase({ id: 'a', title: 'A', target, now }), 'passed', 'D', 'ok', now);
  const failed = setFieldTestStatus(createFieldTestCase({ id: 'b', title: 'B', target, now }), 'failed', 'D', 'bad', now);
  const blocked = setFieldTestStatus(createFieldTestCase({ id: 'c', title: 'C', target, now }), 'blocked', 'D', 'wait', now);
  const planned = createFieldTestCase({ id: 'd', title: 'D', target, now });
  assert.deepEqual(
    sortFieldTests([passed, planned, blocked, failed]).map((test) => test.id),
    ['b', 'c', 'd', 'a']
  );

  const lowOpen = createPunchItem({ id: 'low', title: 'Low', target, severity: 'low', now });
  const highResolved = resolvePunchItem(
    createPunchItem({ id: 'high-res', title: 'High', target, severity: 'high', now }),
    'Done',
    'A',
    now
  );
  const criticalOpen = createPunchItem({ id: 'crit', title: 'Crit', target, severity: 'critical', now });
  assert.deepEqual(
    sortPunchItems([highResolved, lowOpen, criticalOpen]).map((item) => item.id),
    ['crit', 'low', 'high-res']
  );
});

test('plan builders add, update, and remove tests and punch items', () => {
  const now = new Date('2026-12-22T10:00:00.000Z');
  const target = { sheetId: 'sheet-1', targetType: 'sheet' as const };
  const test = createFieldTestCase({ id: 'ft-1', title: 'Test', target, now });
  const punch = createPunchItem({ id: 'pi-1', title: 'Punch', target, now });
  let plan: FieldTestPlan = { tests: [], punchItems: [] };
  plan = upsertFieldTestCase(plan, test, now);
  assert.equal(plan.tests.length, 1);
  plan = upsertFieldTestCase(plan, { ...test, title: 'Updated' }, now);
  assert.equal(plan.tests.length, 1);
  assert.equal(plan.tests[0].title, 'Updated');
  plan = upsertPunchListItem(plan, punch, now);
  assert.equal(plan.punchItems.length, 1);
  plan = upsertPunchListItem(plan, { ...punch, title: 'Updated punch' }, now);
  assert.equal(plan.punchItems.length, 1);
  assert.equal(plan.punchItems[0].title, 'Updated punch');
  plan = removeFieldTestCase(plan, 'ft-1', now);
  plan = removePunchListItem(plan, 'pi-1', now);
  assert.equal(plan.tests.length, 0);
  assert.equal(plan.punchItems.length, 0);
});

test('mergeFieldTestPlans adds both sides, keeps newer edits, and merges evidence', () => {
  const now = new Date('2026-12-22T10:00:00.000Z');
  const later = new Date('2026-12-22T11:00:00.000Z');
  const target = { sheetId: 'sheet-1', targetType: 'sheet' as const };
  const sharedBase = createFieldTestCase({ id: 'ft-shared', title: 'Shared', target, now });
  const sharedIncoming = setFieldTestStatus(
    sharedBase,
    'passed',
    'Dana',
    'Verified',
    later
  );
  const evidence = {
    id: 'ev-1',
    kind: 'photo' as const,
    dataUrl: 'data:image/png;base64,AAAA',
    capturedAt: '2026-12-22T11:05:00.000Z',
    capturedBy: 'Dana',
  };
  sharedIncoming.evidence = [evidence];
  const currentTest = createFieldTestCase({ id: 'ft-current', title: 'Current', target, now });
  const incomingTest = createFieldTestCase({ id: 'ft-incoming', title: 'Incoming', target, now });
  const currentPunch = createPunchItem({ id: 'pi-shared', title: 'Punch', target, now });
  const resolvedIncoming = resolvePunchItem(
    currentPunch,
    'Fixed cable',
    'Alex',
    later
  );

  const merged = mergeFieldTestPlans(
    {
      tests: [sharedBase, currentTest],
      punchItems: [currentPunch],
      updatedAt: now.toISOString(),
    },
    {
      tests: [sharedIncoming, incomingTest],
      punchItems: [resolvedIncoming],
      updatedAt: later.toISOString(),
    }
  );
  assert.ok(merged);
  assert.equal(merged!.tests.length, 3);
  assert.equal(merged!.tests[0].id, 'ft-shared');
  assert.equal(merged!.tests[0].status, 'passed');
  assert.equal(merged!.tests[0].evidence?.length, 1);
  assert.equal(merged!.tests[0].updatedAt, later.toISOString());
  assert.ok(merged!.tests.some((test) => test.id === 'ft-current'));
  assert.ok(merged!.tests.some((test) => test.id === 'ft-incoming'));
  assert.equal(merged!.punchItems[0].status, 'resolved');
  assert.equal(merged!.punchItems[0].resolutionNote, 'Fixed cable');
  assert.equal(merged!.updatedAt, later.toISOString());

  // Older incoming must not roll back newer current status.
  const mergedOlder = mergeFieldTestPlans(
    { tests: [sharedIncoming], punchItems: [], updatedAt: later.toISOString() },
    { tests: [sharedBase], punchItems: [], updatedAt: now.toISOString() }
  );
  assert.equal(mergedOlder!.tests[0].status, 'passed');
  assert.equal(mergedOlder!.tests[0].evidence?.length, 1);
  assert.equal(mergeFieldTestPlans(undefined, undefined), undefined);
});

test('CSV exports include field plan and punch list rows with escaped text', () => {
  const sheet = makeSheet();
  const test = setFieldTestStatus(
    createFieldTestCase({
      id: 'ft-1',
      title: 'Check "HDMI", input = 1',
      target: { sheetId: 'sheet-1', targetType: 'port', deviceId: 'dev-disp', portId: 'disp-in-1' },
      category: 'signal',
      now: new Date('2026-12-22T10:00:00.000Z'),
    }),
    'passed',
    'Dana',
    '1080p60 locked',
    new Date('2026-12-22T10:00:00.000Z')
  );
  const punch = createPunchItem({
    id: 'pi-1',
    title: 'Replace cable',
    target: { sheetId: 'sheet-1', targetType: 'cable', cableId: 'cab-1' },
    severity: 'high',
    assignedTo: 'Alex',
    now: new Date('2026-12-22T10:00:00.000Z'),
  });
  const plan = { tests: [test], punchItems: [punch] };

  const testsCsv = buildFieldTestPlanCsv([sheet], plan);
  assert.match(testsCsv, /"Expected Result"/);
  assert.match(testsCsv, /"AV-101","Port","DISP-01 · IN HDMI IN"/);
  assert.match(testsCsv, /"Check ""HDMI"", input = 1"/);
  assert.match(testsCsv, /"Dana","2026-12-22","0"/);

  const punchCsv = buildPunchListCsv([sheet], plan);
  assert.match(punchCsv, /"Punch Item","Severity"/);
  assert.match(punchCsv, /"AV-101","Cable","V1001 \(SW-01 → DISP-01\)","Replace cable","High","Open","Alex"/);
});
