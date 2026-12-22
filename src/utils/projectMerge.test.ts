import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeProjectMerge,
  applyProjectMerge,
  parseProjectBundle,
} from './projectMerge';
import { CanvasSheet, FieldTestPlan, PlacedDevice, ProjectMetadata } from '../types/cad';
import {
  createFieldTestCase,
  createPunchItem,
  setFieldTestStatus,
} from './fieldTestPlan';

function makeDevice(id: string, name: string, x = 100, y = 100): PlacedDevice {
  return {
    id,
    templateId: 'tpl-1',
    customName: name,
    model: 'Model-X',
    manufacturer: 'AVCorp',
    category: 'dsp',
    x,
    y,
    width: 180,
    height: 120,
    inputs: [
      {
        id: 'in-1',
        name: 'IN 1',
        direction: 'input',
        signalCategory: 'audio-line',
        connectorType: 'Euroblock',
      },
    ],
    outputs: [
      {
        id: 'out-1',
        name: 'OUT 1',
        direction: 'output',
        signalCategory: 'audio-line',
        connectorType: 'Euroblock',
      },
    ],
  };
}

function makeBaseMetadata(): ProjectMetadata {
  return {
    id: 'proj-1',
    name: 'Boardroom AV System',
    client: 'Acme Corp',
    location: 'HQ Floor 4',
    engineer: 'A. Medina',
    company: 'Apex AV',
    revision: 'Rev A',
    date: '2026-12-01',
    notes: 'Initial release',
    revisions: [
      {
        id: 'rev-1',
        rev: 'A',
        date: '2026-12-01',
        description: 'Initial Schematic Release',
        approvedBy: 'AM',
      },
    ],
  };
}

function makeBaseSheets(): CanvasSheet[] {
  return [
    {
      id: 'sheet-audio',
      name: 'Audio DSP & Routing',
      sheetNumber: 'AV-101',
      description: 'Core audio sheet',
      devices: [makeDevice('dev-dsp', 'Core DSP', 100, 100)],
      cables: [],
      annotations: [
        {
          id: 'pin-1',
          x: 120,
          y: 80,
          author: 'Engineer A',
          comment: 'Confirm mic phantom power',
          status: 'open',
          createdAt: '2026-12-01',
        },
      ],
      symbols: [],
    },
  ];
}

test('parseProjectBundle validates valid bundles and rejects malformed payloads', () => {
  const valid = parseProjectBundle(
    JSON.stringify({
      version: '1.0.0',
      metadata: makeBaseMetadata(),
      sheets: makeBaseSheets(),
    })
  );
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.bundle.sheets.length, 1);
    assert.equal(valid.bundle.metadata.name, 'Boardroom AV System');
  }

  const empty = parseProjectBundle('   ');
  assert.equal(empty.ok, false);

  const badJson = parseProjectBundle('{not json');
  assert.equal(badJson.ok, false);

  const missingSheets = parseProjectBundle(JSON.stringify({ metadata: makeBaseMetadata(), sheets: [] }));
  assert.equal(missingSheets.ok, false);
});

test('analyzeProjectMerge detects new sheets, modified sheets, comments-only, and new revisions', () => {
  const currentSheets = makeBaseSheets();
  const currentMeta = makeBaseMetadata();

  const incomingSheets: CanvasSheet[] = [
    {
      ...currentSheets[0],
      devices: [
        ...currentSheets[0].devices,
        makeDevice('dev-amp', 'Power Amp', 420, 100),
      ],
      cables: [
        {
          id: 'cab-1',
          cableIdTag: 'A-01',
          fromDeviceId: 'dev-dsp',
          fromPortId: 'out-1',
          toDeviceId: 'dev-amp',
          toPortId: 'in-1',
          color: '#22c55e',
          signalCategory: 'audio-line',
          cableType: 'Belden 9451',
          lineStyle: 'orthogonal',
        },
      ],
      annotations: [
        { ...currentSheets[0].annotations[0], status: 'resolved' },
        {
          id: 'pin-2',
          x: 420,
          y: 60,
          author: 'Engineer B',
          comment: 'Verify rack U slot for amp',
          status: 'open',
          createdAt: '2026-12-02',
        },
      ],
    },
    {
      id: 'sheet-video',
      name: 'Video Switching',
      sheetNumber: 'AV-102',
      description: 'Video matrix sheet',
      devices: [makeDevice('dev-matrix', 'HDMI Matrix', 150, 150)],
      cables: [],
      annotations: [],
      symbols: [],
    },
  ];

  const incomingMeta: ProjectMetadata = {
    ...currentMeta,
    revision: 'Rev B',
    revisions: [
      ...(currentMeta.revisions || []),
      {
        id: 'rev-2',
        rev: 'B',
        date: '2026-12-02',
        description: 'Added amp and video sheet',
        approvedBy: 'JD',
      },
    ],
    signOff: {
      signed: true,
      signee: 'J. Doe, CTS-D',
      signedAt: '2026-12-02',
    },
  };

  const analysis = analyzeProjectMerge(currentSheets, currentMeta, incomingSheets, incomingMeta);
  assert.equal(analysis.hasAnyChanges, true);
  assert.equal(analysis.sheetDiffs.length, 2);

  const audioDiff = analysis.sheetDiffs[0];
  assert.equal(audioDiff.status, 'modified');
  assert.equal(audioDiff.defaultAction, 'merge-additive');
  assert.equal(audioDiff.devicesAdded, 1);
  assert.equal(audioDiff.cablesAdded, 1);
  assert.equal(audioDiff.annotationsAdded, 1);
  assert.equal(audioDiff.annotationsUpdated, 1);

  const videoDiff = analysis.sheetDiffs[1];
  assert.equal(videoDiff.status, 'new');
  assert.equal(videoDiff.defaultAction, 'add-sheet');
  assert.equal(videoDiff.devicesAdded, 1);

  assert.equal(analysis.metadataDiff.newRevisions.length, 1);
  assert.equal(analysis.defaultMergeRevisions, true);
  assert.equal(analysis.defaultAdoptSignOff, true);
  assert.equal(analysis.defaultUpdateTitleBlock, false);
});

test('applyProjectMerge additive merge keeps local-only devices while pulling teammate additions & comments', () => {
  const currentSheets = makeBaseSheets();
  // Engineer A added a local-only microphone on sheet-audio
  currentSheets[0].devices.push(makeDevice('dev-mic-local', 'Table Mic', 50, 260));
  const currentMeta = makeBaseMetadata();

  // Engineer B worked from the earlier copy and added an amp + cable + review pin + new video sheet
  const incomingSheets: CanvasSheet[] = [
    {
      ...makeBaseSheets()[0],
      devices: [
        makeDevice('dev-dsp', 'Core DSP', 100, 100),
        makeDevice('dev-amp', 'Power Amp', 420, 100),
      ],
      cables: [
        {
          id: 'cab-dsp-amp',
          cableIdTag: 'A-01',
          fromDeviceId: 'dev-dsp',
          fromPortId: 'out-1',
          toDeviceId: 'dev-amp',
          toPortId: 'in-1',
          color: '#22c55e',
          signalCategory: 'audio-line',
          cableType: 'Belden 9451',
          lineStyle: 'orthogonal',
        },
      ],
      annotations: [
        { ...makeBaseSheets()[0].annotations[0], status: 'resolved' },
        {
          id: 'pin-from-b',
          x: 420,
          y: 60,
          author: 'Engineer B',
          comment: 'Amp tap set to 70V',
          status: 'open',
          createdAt: '2026-12-03',
        },
      ],
    },
    {
      id: 'sheet-video',
      name: 'Video Switching',
      sheetNumber: 'AV-102',
      description: 'Video matrix sheet',
      devices: [makeDevice('dev-matrix', 'HDMI Matrix', 150, 150)],
      cables: [],
      annotations: [],
      symbols: [],
    },
  ];

  const incomingMeta: ProjectMetadata = {
    ...currentMeta,
    name: 'Renamed Copy',
    revisions: [
      ...(currentMeta.revisions || []),
      {
        id: 'rev-2',
        rev: 'B',
        date: '2026-12-03',
        description: 'Added Video sheet',
        approvedBy: 'EB',
      },
    ],
  };

  const analysis = analyzeProjectMerge(currentSheets, currentMeta, incomingSheets, incomingMeta);
  const result = applyProjectMerge(currentSheets, currentMeta, incomingSheets, incomingMeta, {
    sheetActions: analysis.defaultSheetActions,
    mergeRevisions: true,
    updateTitleBlock: false,
    adoptSignOff: false,
  });

  assert.equal(result.sheets.length, 2);
  const mergedAudio = result.sheets[0];
  // Engineer A's local-only mic is preserved AND Engineer B's amp was added
  assert.deepEqual(
    mergedAudio.devices.map((d) => d.id).sort(),
    ['dev-amp', 'dev-dsp', 'dev-mic-local']
  );
  assert.equal(mergedAudio.cables.length, 1);
  assert.equal(mergedAudio.annotations.length, 2);
  assert.equal(mergedAudio.annotations.find((p) => p.id === 'pin-1')?.status, 'resolved');
  assert.equal(mergedAudio.annotations.find((p) => p.id === 'pin-from-b')?.comment, 'Amp tap set to 70V');

  // Master project name preserved while revision entry merged
  assert.equal(result.metadata.name, 'Boardroom AV System');
  assert.equal(result.metadata.revisions?.length, 2);
  assert.equal(result.summary.sheetsAdded, 1);
  assert.equal(result.summary.sheetsMerged, 1);
  assert.equal(result.summary.devicesAdded, 2); // 1 amp + 1 matrix on new sheet
  assert.equal(result.summary.revisionsAdded, 1);
});

test('merge-annotations-only pulls review notes without touching schematic devices or cables', () => {
  const currentSheets = makeBaseSheets();
  const currentMeta = makeBaseMetadata();

  const incomingSheets: CanvasSheet[] = [
    {
      ...makeBaseSheets()[0],
      devices: [makeDevice('dev-dsp', 'Modified DSP Name', 500, 500)],
      annotations: [
        ...makeBaseSheets()[0].annotations,
        {
          id: 'pin-review',
          x: 200,
          y: 200,
          author: 'Reviewer',
          comment: 'Check conduit sizing',
          status: 'open',
          createdAt: '2026-12-04',
        },
      ],
    },
  ];

  const result = applyProjectMerge(currentSheets, currentMeta, incomingSheets, currentMeta, {
    sheetActions: { 'sheet-audio': 'merge-annotations-only' },
    mergeRevisions: false,
    updateTitleBlock: false,
    adoptSignOff: false,
  });

  assert.equal(result.sheets[0].devices[0].customName, 'Core DSP');
  assert.equal(result.sheets[0].devices[0].x, 100);
  assert.equal(result.sheets[0].annotations.length, 2);
  assert.equal(result.summary.sheetsCommentsOnly, 1);
  assert.equal(result.summary.annotationsAdded, 1);
});

test('use-incoming replaces only the targeted sheet while keeping other local sheets intact', () => {
  const currentSheets: CanvasSheet[] = [
    ...makeBaseSheets(),
    {
      id: 'sheet-control',
      name: 'Control',
      sheetNumber: 'AV-103',
      description: 'Control processor',
      devices: [makeDevice('dev-ctrl', 'Control CPU')],
      cables: [],
      annotations: [],
      symbols: [],
    },
  ];
  const currentMeta = makeBaseMetadata();

  const incomingSheets: CanvasSheet[] = [
    {
      id: 'sheet-audio',
      name: 'Audio DSP v2',
      sheetNumber: 'AV-101',
      description: 'Reworked audio sheet',
      devices: [makeDevice('dev-dsp-v2', 'Core DSP v2')],
      cables: [],
      annotations: [],
      symbols: [],
    },
  ];

  const result = applyProjectMerge(currentSheets, currentMeta, incomingSheets, currentMeta, {
    sheetActions: { 'sheet-audio': 'use-incoming' },
    mergeRevisions: false,
    updateTitleBlock: false,
    adoptSignOff: false,
  });

  assert.equal(result.sheets.length, 2);
  assert.equal(result.sheets[0].name, 'Audio DSP v2');
  assert.equal(result.sheets[0].devices[0].id, 'dev-dsp-v2');
  // Local-only control sheet untouched
  assert.equal(result.sheets[1].id, 'sheet-control');
  assert.equal(result.summary.sheetsReplaced, 1);
});

test('sign-off merge propagates revocations and newer signers while blocking approval with open items', () => {
  const cleanSheets = makeBaseSheets();
  cleanSheets[0].annotations = [];

  const planFor = (analysis: ReturnType<typeof analyzeProjectMerge>) => ({
    sheetActions: analysis.defaultSheetActions,
    mergeRevisions: analysis.defaultMergeRevisions,
    updateTitleBlock: analysis.defaultUpdateTitleBlock,
    adoptSignOff: analysis.defaultAdoptSignOff,
  });

  const signedLocal = makeBaseMetadata();
  signedLocal.signOff = {
    signed: true,
    signee: 'Lead A',
    signedAt: '2026-12-22',
    updatedAt: '2026-12-22T10:00:00.000Z',
  };
  const revokedIncoming = {
    ...makeBaseMetadata(),
    signOff: {
      signed: false,
      signee: '',
      updatedAt: '2026-12-22T11:00:00.000Z',
    },
  };

  // Newer revocation overrides a local signature.
  const revokeAnalysis = analyzeProjectMerge(
    cleanSheets,
    signedLocal,
    cleanSheets,
    revokedIncoming
  );
  assert.equal(revokeAnalysis.defaultAdoptSignOff, true);
  const revokedResult = applyProjectMerge(
    cleanSheets,
    signedLocal,
    cleanSheets,
    revokedIncoming,
    planFor(revokeAnalysis)
  );
  assert.equal(revokedResult.metadata.signOff?.signed, false);
  assert.equal(revokedResult.summary.signOffUpdated, true);

  // A stale signed snapshot must not re-approve the local revocation.
  const localRevoked = { ...makeBaseMetadata(), signOff: revokedIncoming.signOff };
  const staleAnalysis = analyzeProjectMerge(
    cleanSheets,
    localRevoked,
    cleanSheets,
    signedLocal
  );
  assert.equal(staleAnalysis.defaultAdoptSignOff, false);
  const staleResult = applyProjectMerge(
    cleanSheets,
    localRevoked,
    cleanSheets,
    signedLocal,
    planFor(staleAnalysis)
  );
  assert.equal(staleResult.metadata.signOff?.signed, false);
  assert.equal(staleResult.summary.signOffUpdated, false);

  // A newer signature from another reviewer replaces an older signature.
  const newerSignedIncoming = {
    ...makeBaseMetadata(),
    signOff: {
      signed: true,
      signee: 'Lead B',
      signedAt: '2026-12-22',
      updatedAt: '2026-12-22T12:00:00.000Z',
    },
  };
  const signerAnalysis = analyzeProjectMerge(
    cleanSheets,
    signedLocal,
    cleanSheets,
    newerSignedIncoming
  );
  assert.equal(signerAnalysis.defaultAdoptSignOff, true);
  const signerResult = applyProjectMerge(
    cleanSheets,
    signedLocal,
    cleanSheets,
    newerSignedIncoming,
    planFor(signerAnalysis)
  );
  assert.equal(signerResult.metadata.signOff?.signed, true);
  assert.equal(signerResult.metadata.signOff?.signee, 'Lead B');

  // Merging a signed snapshot with a preserved local open comment invalidates sign-off
  // and bumps the version so the same snapshot cannot re-approve on the next sync.
  const sheetsWithOpen = makeBaseSheets();
  const openResult = applyProjectMerge(
    sheetsWithOpen,
    makeBaseMetadata(),
    sheetsWithOpen,
    newerSignedIncoming,
    {
      sheetActions: { 'sheet-audio': 'merge-additive' },
      mergeRevisions: false,
      updateTitleBlock: false,
      adoptSignOff: true,
    }
  );
  assert.equal(openResult.metadata.signOff?.signed, false);
  assert.equal(openResult.summary.signOffUpdated, true);
  assert.equal(openResult.sheets[0].annotations.some((pin) => pin.status === 'open'), true);

  const repeatAnalysis = analyzeProjectMerge(
    openResult.sheets,
    openResult.metadata,
    sheetsWithOpen,
    newerSignedIncoming
  );
  assert.equal(repeatAnalysis.defaultAdoptSignOff, false);
  const repeatResult = applyProjectMerge(
    openResult.sheets,
    openResult.metadata,
    sheetsWithOpen,
    newerSignedIncoming,
    planFor(repeatAnalysis)
  );
  assert.equal(repeatResult.metadata.signOff?.signed, false);
  assert.equal(repeatResult.summary.signOffUpdated, false);
});

test('applyProjectMerge merges field test plans additively and reports plan updates', () => {
  const now = new Date('2026-12-22T10:00:00.000Z');
  const later = new Date('2026-12-22T11:00:00.000Z');
  const target = { sheetId: 'sheet-audio', targetType: 'sheet' as const };
  const localShared = createFieldTestCase({
    id: 'ft-shared',
    title: 'Shared field test',
    target,
    now,
  });
  const remoteShared = setFieldTestStatus(
    createFieldTestCase({ id: 'ft-shared', title: 'Shared field test', target, now }),
    'passed',
    'Dana',
    'Verified',
    later
  );
  const remoteOnly = createFieldTestCase({
    id: 'ft-remote',
    title: 'Remote field test',
    target,
    now: later,
  });
  const remotePunch = createPunchItem({
    id: 'pi-remote',
    title: 'Remote punch item',
    target,
    severity: 'high',
    now: later,
  });
  const localPlan: FieldTestPlan = {
    tests: [localShared],
    punchItems: [],
    updatedAt: now.toISOString(),
  };
  const remotePlan: FieldTestPlan = {
    tests: [remoteShared, remoteOnly],
    punchItems: [remotePunch],
    updatedAt: later.toISOString(),
  };
  const localMeta = makeBaseMetadata();
  localMeta.fieldTestPlan = localPlan;
  const remoteMeta = makeBaseMetadata();
  remoteMeta.fieldTestPlan = remotePlan;

  const analysis = analyzeProjectMerge(makeBaseSheets(), localMeta, makeBaseSheets(), remoteMeta);
  const options = {
    sheetActions: analysis.defaultSheetActions,
    mergeRevisions: analysis.defaultMergeRevisions,
    updateTitleBlock: analysis.defaultUpdateTitleBlock,
    adoptSignOff: analysis.defaultAdoptSignOff,
  };
  const result = applyProjectMerge(makeBaseSheets(), localMeta, makeBaseSheets(), remoteMeta, options);
  assert.equal(result.summary.fieldTestPlanUpdated, true);
  assert.equal(result.metadata.fieldTestPlan?.tests.length, 2);
  const shared = result.metadata.fieldTestPlan?.tests.find((test) => test.id === 'ft-shared');
  assert.equal(shared?.status, 'passed');
  assert.equal(shared?.testedBy, 'Dana');
  assert.equal(result.metadata.fieldTestPlan?.punchItems.length, 1);
  assert.equal(result.metadata.fieldTestPlan?.punchItems[0].id, 'pi-remote');

  const repeatAnalysis = analyzeProjectMerge(
    result.sheets,
    result.metadata,
    result.sheets,
    remoteMeta
  );
  const repeat = applyProjectMerge(
    result.sheets,
    result.metadata,
    result.sheets,
    remoteMeta,
    {
      sheetActions: repeatAnalysis.defaultSheetActions,
      mergeRevisions: repeatAnalysis.defaultMergeRevisions,
      updateTitleBlock: repeatAnalysis.defaultUpdateTitleBlock,
      adoptSignOff: repeatAnalysis.defaultAdoptSignOff,
    }
  );
  assert.equal(repeat.summary.fieldTestPlanUpdated, false);
  assert.equal(repeat.metadata.fieldTestPlan?.tests.length, 2);
  assert.equal(repeat.metadata.fieldTestPlan?.punchItems.length, 1);
});
