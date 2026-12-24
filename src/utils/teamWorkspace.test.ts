import test from 'node:test';
import assert from 'node:assert/strict';
import { CanvasSheet, PlacedDevice, ProjectMetadata } from '../types/cad';
import {
  createFieldTestCase,
} from './fieldTestPlan';
import {
  MAX_TEAM_SYNC_MARKERS,
  TEAM_ROLES,
  TEAM_SYNC_CONFIG_STORAGE_KEY,
  TEAM_SYNC_MARKERS_STORAGE_KEY,
  buildScopedTeamRoomId,
  buildTeamInviteLink,
  buildTeamSyncMarkerKey,
  canRoleEditProject,
  canRolePushState,
  clearTeamHostingBackup,
  clearTeamSyncMarker,
  decodeTeamInviteToken,
  extractTeamInviteRelay,
  extractTeamInviteToken,
  getDefaultTeamSyncServerUrl,
  getTeamInviteLinkOrigin,
  hashProjectState,
  isHostedTeamRelayUrl,
  isRemoteTeamPayloadForProject,
  isTeamInviteExpired,
  isValidTeamRole,
  loadTeamHostingBackup,
  loadTeamSyncConfig,
  loadTeamSyncMarker,
  mergeTeamProjectState,
  normalizeTeamRole,
  normalizeTeamSyncServerUrl,
  resolveTeamInviteRelay,
  saveTeamHostingBackup,
  saveTeamSyncConfig,
  saveTeamSyncMarker,
  teamInviteMatchesProject,
  validateTeamProjectStatePayload,
} from './teamWorkspace';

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
    inputs: [],
    outputs: [],
  };
}

function makeMetadata(overrides: Partial<ProjectMetadata> = {}): ProjectMetadata {
  return {
    id: 'proj-1',
    name: 'Team AV Project',
    client: 'Acme',
    location: 'HQ',
    engineer: 'Engineer',
    company: 'AVCo',
    revision: 'Rev A',
    date: '2026-12-01',
    notes: '',
    revisions: [],
    ...overrides,
  };
}

function makeSheets(): CanvasSheet[] {
  return [
    {
      id: 'sheet-1',
      name: 'System',
      sheetNumber: 'AV-101',
      description: 'Main',
      devices: [makeDevice('dev-1', 'DSP')],
      cables: [],
      annotations: [],
      symbols: [],
    },
  ];
}

test('team role helpers enforce Viewer read-only and push restrictions', () => {
  assert.equal(canRoleEditProject('owner'), true);
  assert.equal(canRoleEditProject('editor'), true);
  assert.equal(canRoleEditProject('viewer'), false);
  assert.equal(canRolePushState('viewer'), false);
  assert.equal(canRolePushState('editor'), true);
  assert.equal(TEAM_ROLES.viewer.canEdit, false);
  assert.equal(normalizeTeamRole('viewer'), 'viewer');
  assert.equal(normalizeTeamRole('superadmin'), 'editor');
  assert.equal(normalizeTeamRole(undefined), 'editor');
});

test('hosted relay config prefers the runtime URL and normalizes trailing slashes', () => {
  const target = globalThis as unknown as {
    window?: { __SCHEMAV_RUNTIME_CONFIG__?: { teamSyncUrl?: string } };
  };
  const previousWindow = target.window;
  try {
    target.window = {
      __SCHEMAV_RUNTIME_CONFIG__: { teamSyncUrl: 'https://sync.example.com///' },
    };
    assert.equal(getDefaultTeamSyncServerUrl(), 'https://sync.example.com');
    assert.equal(normalizeTeamSyncServerUrl(' https://sync.example.com/ '), 'https://sync.example.com');
    assert.equal(isHostedTeamRelayUrl('https://sync.example.com/', 'https://sync.example.com'), true);
    assert.equal(isHostedTeamRelayUrl('http://localhost:8787', 'https://sync.example.com'), false);

    target.window = {};
    assert.equal(getDefaultTeamSyncServerUrl(), '');
    assert.equal(isHostedTeamRelayUrl('http://localhost:8787', ''), false);
  } finally {
    if (previousWindow === undefined) delete target.window;
    else target.window = previousWindow;
  }
});

test('team sync config persists enabled state and keeps a separate hosted relay backup', () => {
  type TestWindow = {
    __SCHEMAV_RUNTIME_CONFIG__?: { teamSyncUrl?: string };
    localStorage?: {
      getItem: (key: string) => string | null;
      setItem: (key: string, value: string) => void;
      removeItem: (key: string) => void;
    };
  };
  const target = globalThis as unknown as { window?: TestWindow };
  const previousWindow = target.window;
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => (values.has(key) ? values.get(key)! : null),
    setItem: (key: string, value: string) => {
      values.set(key, String(value));
    },
    removeItem: (key: string) => {
      values.delete(key);
    },
  };
  try {
    target.window = { localStorage: storage };
    saveTeamSyncConfig({
      serverUrl: 'https://sync.example.com',
      roomId: 'main',
      autoSync: true,
      syncKey: 'old-key',
      enabled: false,
    });
    const saved = loadTeamSyncConfig();
    assert.equal(saved.serverUrl, 'https://sync.example.com');
    assert.equal(saved.syncKey, 'old-key');
    assert.equal(saved.enabled, false);

    // Legacy saved configs without an enabled flag reconnect when a URL exists.
    values.set(
      TEAM_SYNC_CONFIG_STORAGE_KEY,
      JSON.stringify({ serverUrl: 'http://localhost:8787', roomId: 'main', autoSync: true })
    );
    assert.equal(loadTeamSyncConfig().enabled, true);

    saveTeamHostingBackup({
      serverUrl: 'https://sync.example.com/',
      syncKey: 'hosted-key',
      localUrl: 'http://localhost:8787/',
    });
    assert.deepEqual(loadTeamHostingBackup(), {
      serverUrl: 'https://sync.example.com',
      syncKey: 'hosted-key',
      localUrl: 'http://localhost:8787',
    });
    saveTeamHostingBackup({ serverUrl: '', localUrl: 'http://localhost:8788' });
    assert.deepEqual(loadTeamHostingBackup(), {
      serverUrl: '',
      localUrl: 'http://localhost:8788',
    });
    clearTeamHostingBackup();
    assert.equal(loadTeamHostingBackup(), null);
  } finally {
    if (previousWindow === undefined) delete target.window;
    else target.window = previousWindow;
  }
});

test('hashProjectState is deterministic and changes with content', () => {
  const metadata = makeMetadata();
  const sheets = makeSheets();
  const hashA = hashProjectState(metadata, sheets);
  const hashB = hashProjectState(makeMetadata(), makeSheets());
  assert.equal(hashA, hashB);

  const renamed = makeMetadata({ name: 'Renamed Project' });
  assert.notEqual(hashProjectState(renamed, sheets), hashA);

  const movedSheets = makeSheets();
  movedSheets[0].devices[0].x = 500;
  assert.notEqual(hashProjectState(metadata, movedSheets), hashA);
});

test('validateTeamProjectStatePayload accepts valid snapshots and rejects tampered hashes', () => {
  const metadata = makeMetadata();
  const sheets = makeSheets();
  const payload = {
    clientId: 'client-a',
    fromName: 'Alex',
    role: 'editor',
    projectId: 'proj-1',
    activeSheetId: 'sheet-1',
    metadata,
    sheets,
    hash: hashProjectState(metadata, sheets),
    sentAt: '2026-12-22T10:00:00.000Z',
  };

  const valid = validateTeamProjectStatePayload(payload);
  assert.ok(valid);
  assert.equal(valid?.fromName, 'Alex');
  assert.equal(valid?.role, 'editor');

  const tampered = validateTeamProjectStatePayload({
    ...payload,
    sheets: [
      {
        ...sheets[0],
        devices: [makeDevice('dev-hacked', 'Injected', 999, 999)],
      },
    ],
  });
  assert.equal(tampered, null);

  assert.equal(validateTeamProjectStatePayload({ nonsense: true }), null);
});

test('mergeTeamProjectState merges teammate device additions and keeps local project id', () => {
  const currentMeta = makeMetadata();
  const currentSheets = makeSheets();

  const remoteMeta = makeMetadata({ name: 'Local Clone Should Not Replace Id' });
  const remoteSheets = makeSheets();
  remoteSheets[0].devices.push(makeDevice('dev-2', 'Amp', 400, 100));

  const result = mergeTeamProjectState(currentSheets, currentMeta, remoteSheets, remoteMeta);
  assert.equal(result.changed, true);
  assert.equal(result.metadata.id, 'proj-1');
  assert.equal(result.sheets[0].devices.length, 2);
  assert.ok(result.sheets[0].devices.some((d) => d.id === 'dev-2'));
  assert.match(result.summaryText, /device/i);
  assert.equal(result.summary?.devicesAdded, 1);
});

test('mergeTeamProjectState reports no change for identical snapshots', () => {
  const currentMeta = makeMetadata();
  const currentSheets = makeSheets();
  const result = mergeTeamProjectState(currentSheets, currentMeta, makeSheets(), makeMetadata());
  assert.equal(result.changed, false);
  assert.equal(result.sheets, currentSheets);
  assert.equal(result.metadata, currentMeta);
  assert.equal(result.summaryText, '');
});

test('mergeTeamProjectState adopts newer BOM estimating data by timestamp', () => {
  const currentMeta = makeMetadata({
    bomEstimating: {
      currency: 'USD',
      laborRate: 95,
      cableLaborHoursPerRun: 0.25,
      equipmentPrices: { 'Extron___DTP': { unitCost: 1000 } },
      extraItems: [],
      revisionSnapshots: [],
      updatedAt: '2026-12-01T00:00:00.000Z',
    },
  });
  const remoteMeta = makeMetadata({
    bomEstimating: {
      currency: 'EUR',
      laborRate: 110,
      cableLaborHoursPerRun: 0.25,
      equipmentPrices: { 'Extron___DTP': { unitCost: 1200 } },
      extraItems: [],
      revisionSnapshots: [],
      updatedAt: '2026-12-10T00:00:00.000Z',
    },
  });

  const result = mergeTeamProjectState(makeSheets(), currentMeta, makeSheets(), remoteMeta);
  assert.equal(result.changed, true);
  assert.equal(result.metadata.bomEstimating?.currency, 'EUR');
  assert.equal(result.metadata.bomEstimating?.laborRate, 110);
  assert.equal(result.metadata.bomEstimating?.equipmentPrices?.['Extron___DTP']?.unitCost, 1200);

  const staleResult = mergeTeamProjectState(makeSheets(), remoteMeta, makeSheets(), currentMeta);
  assert.equal(staleResult.changed, false);
  assert.equal(staleResult.metadata.bomEstimating?.currency, 'EUR');
});

test('mergeTeamProjectState syncs newer title-block metadata and keeps stale local metadata', () => {
  const currentMeta = makeMetadata({
    name: 'Original Title',
    client: 'Old Client',
    metadataUpdatedAt: '2026-12-01T00:00:00.000Z',
  });
  const remoteMeta = makeMetadata({
    name: 'Renamed by Teammate',
    client: 'New Client',
    metadataUpdatedAt: '2026-12-10T00:00:00.000Z',
  });
  const newer = mergeTeamProjectState(makeSheets(), currentMeta, makeSheets(), remoteMeta);
  assert.equal(newer.changed, true);
  assert.equal(newer.metadata.name, 'Renamed by Teammate');
  assert.equal(newer.metadata.client, 'New Client');
  assert.equal(newer.metadata.metadataUpdatedAt, '2026-12-10T00:00:00.000Z');
  assert.match(newer.summaryText, /title block/i);

  const stale = mergeTeamProjectState(makeSheets(), remoteMeta, makeSheets(), currentMeta);
  assert.equal(stale.changed, false);
  assert.equal(stale.metadata.name, 'Renamed by Teammate');

  // Legacy snapshots without timestamps still adopt incoming title-block fields.
  const legacyCurrent = makeMetadata({ name: 'Legacy Local' });
  const legacyRemote = makeMetadata({ name: 'Legacy Remote' });
  const legacy = mergeTeamProjectState(makeSheets(), legacyCurrent, makeSheets(), legacyRemote);
  assert.equal(legacy.changed, true);
  assert.equal(legacy.metadata.name, 'Legacy Remote');
});

test('mergeTeamProjectState adopts a newer Location Map and ignores a stale one', () => {
  const makeLayout = (key: string, updatedAt?: string): NonNullable<ProjectMetadata['physicalLayout']> => ({
    nodes: [{ key, x: 0, y: 0 }],
    links: [],
    settings: {
      sameLocationMeters: 3,
      endpointLoopMeters: 1,
      slackPercent: 10,
      roundingIncrementMeters: 0.5,
    },
    ...(updatedAt ? { updatedAt } : {}),
  });
  const currentMeta = makeMetadata({
    physicalLayout: makeLayout('old-room', '2026-12-01T00:00:00.000Z'),
  });
  const remoteMeta = makeMetadata({
    physicalLayout: makeLayout('new-room', '2026-12-10T00:00:00.000Z'),
  });
  const newer = mergeTeamProjectState(makeSheets(), currentMeta, makeSheets(), remoteMeta);
  assert.equal(newer.changed, true);
  assert.equal(newer.metadata.physicalLayout?.nodes[0]?.key, 'new-room');
  assert.equal(newer.metadata.physicalLayout?.updatedAt, '2026-12-10T00:00:00.000Z');
  assert.match(newer.summaryText, /location map/i);

  const stale = mergeTeamProjectState(makeSheets(), remoteMeta, makeSheets(), currentMeta);
  assert.equal(stale.changed, false);
  assert.equal(stale.metadata.physicalLayout?.nodes[0]?.key, 'new-room');
});

test('team payload project matching and scoped room ids isolate projects', () => {
  const payload = validateTeamProjectStatePayload({
    clientId: 'client-b',
    fromName: 'Blair',
    role: 'editor',
    projectId: 'proj-2',
    activeSheetId: 'sheet-1',
    metadata: makeMetadata({ id: 'proj-2' }),
    sheets: makeSheets(),
    hash: hashProjectState(makeMetadata({ id: 'proj-2' }), makeSheets()),
  });
  assert.ok(payload);
  assert.equal(isRemoteTeamPayloadForProject(payload, 'proj-2'), true);
  assert.equal(isRemoteTeamPayloadForProject(payload, 'proj-1'), false);
  assert.equal(isRemoteTeamPayloadForProject(payload, ''), false);
  assert.notEqual(buildScopedTeamRoomId('main', 'proj-1'), buildScopedTeamRoomId('main', 'proj-2'));
  assert.equal(buildScopedTeamRoomId('', 'proj-1'), 'main::proj-1');
});

test('team sync merges field test plans and reports the change once', () => {
  const now = new Date('2026-12-22T10:00:00.000Z');
  const currentMeta = makeMetadata();
  const remoteMeta = makeMetadata({
    fieldTestPlan: {
      tests: [
        createFieldTestCase({
          id: 'ft-remote',
          title: 'Remote field test',
          target: { sheetId: 'sheet-1', targetType: 'sheet' },
          now,
        }),
      ],
      punchItems: [],
      updatedAt: now.toISOString(),
    },
  });

  const result = mergeTeamProjectState(makeSheets(), currentMeta, makeSheets(), remoteMeta);
  assert.equal(result.changed, true);
  assert.equal(result.metadata.fieldTestPlan?.tests.length, 1);
  assert.equal(result.metadata.fieldTestPlan?.tests[0].id, 'ft-remote');
  assert.match(result.summaryText, /field test plan updated/);

  const repeat = mergeTeamProjectState(result.sheets, result.metadata, makeSheets(), remoteMeta);
  assert.equal(repeat.changed, false);
});

test('team sync hash includes the shared device library snapshot', () => {
  const metadata = makeMetadata();
  const sheets = makeSheets();
  const baseLibrary = {
    templates: [
      {
        id: 'custom-1',
        model: 'MX-100',
        manufacturer: 'AVCorp',
        category: 'video-switch' as const,
        width: 260,
        height: 120,
        inputs: [],
        outputs: [],
        templateVersion: 1,
        templateUpdatedAt: '2026-12-22T10:00:00.000Z',
      },
    ],
    installedPacks: [{ packId: 'vendor-pack-extron', version: '1.1.0', installedAt: '2026-12-22T10:00:00.000Z' }],
    updatedAt: '2026-12-22T10:00:00.000Z',
  };
  const legacyHash = hashProjectState(metadata, sheets);
  const libraryHash = hashProjectState(metadata, sheets, baseLibrary);
  assert.notEqual(libraryHash, legacyHash);
  assert.equal(hashProjectState(metadata, sheets, baseLibrary), libraryHash);

  const updatedLibrary = {
    ...baseLibrary,
    templates: [{ ...baseLibrary.templates[0], templateVersion: 2, templateUpdatedAt: '2026-12-22T11:00:00.000Z' }],
  };
  assert.notEqual(hashProjectState(metadata, sheets, updatedLibrary), libraryHash);
});

test('validateTeamProjectStatePayload accepts library snapshots and rejects tampered libraries', () => {
  const metadata = makeMetadata();
  const sheets = makeSheets();
  const library = {
    templates: [
      {
        id: 'custom-1',
        model: 'MX-100',
        productName: 'Matrix Switcher',
        manufacturer: 'AVCorp',
        category: 'video-switch' as const,
        width: 260,
        height: 120,
        inputs: [],
        outputs: [],
        templateVersion: 1,
        templateUpdatedAt: '2026-12-22T10:00:00.000Z',
      },
    ],
    installedPacks: [{ packId: 'vendor-pack-extron', version: '1.1.0', installedAt: '2026-12-22T10:00:00.000Z' }],
    updatedAt: '2026-12-22T10:00:00.000Z',
  };
  const payload = {
    clientId: 'client-a',
    fromName: 'Alex',
    role: 'editor',
    projectId: metadata.id,
    activeSheetId: 'sheet-1',
    metadata,
    sheets,
    library,
    hash: hashProjectState(metadata, sheets, library),
    sentAt: '2026-12-22T10:00:00.000Z',
  };

  const valid = validateTeamProjectStatePayload(payload);
  assert.ok(valid);
  assert.equal(valid?.library?.templates.length, 1);
  assert.equal(valid?.library?.installedPacks[0].version, '1.1.0');

  const tampered = validateTeamProjectStatePayload({
    ...payload,
    library: {
      ...library,
      templates: [{ ...library.templates[0], model: 'Injected' }],
    },
  });
  assert.equal(tampered, null);

  const malformed = validateTeamProjectStatePayload({ ...payload, library: { templates: 'bad' } });
  assert.equal(malformed, null);

  const legacy = validateTeamProjectStatePayload({
    ...payload,
    library: undefined,
    hash: hashProjectState(metadata, sheets),
  });
  assert.ok(legacy);
  assert.equal(legacy?.library, undefined);
});

function makeInviteToken(overrides: Record<string, unknown> = {}): string {
  const issuedAt = 1_800_000_000_000;
  const payload = {
    v: 1,
    room: 'main::proj-1',
    roomId: 'main',
    projectId: 'proj-1',
    role: 'viewer',
    iat: issuedAt,
    exp: issuedAt + 3_600_000,
    ...overrides,
  };
  return `${Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')}.c2lnbmF0dXJl`;
}

function makeLocalStorageMock() {
  const values = new Map<string, string>();
  return {
    values,
    storage: {
      getItem: (key: string) => (values.has(key) ? values.get(key)! : null),
      setItem: (key: string, value: string) => {
        values.set(key, String(value));
      },
      removeItem: (key: string) => {
        values.delete(key);
      },
    },
  };
}

test('team invite tokens decode claims and reject malformed, expired, or bad-role payloads', () => {
  const token = makeInviteToken();
  const decoded = decodeTeamInviteToken(token);
  assert.ok(decoded);
  assert.equal(decoded?.room, 'main::proj-1');
  assert.equal(decoded?.roomId, 'main');
  assert.equal(decoded?.projectId, 'proj-1');
  assert.equal(decoded?.role, 'viewer');
  assert.equal(decoded?.issuedAt, 1_800_000_000_000);
  assert.equal(decoded?.expiresAt, 1_800_003_600_000);

  const active = { inviteToken: token, inviteExpiresAt: 1_800_003_600_000 };
  assert.equal(isTeamInviteExpired(active, 1_800_003_000_000), false);
  assert.equal(isTeamInviteExpired(active, 1_800_003_600_000), true);
  assert.equal(isTeamInviteExpired({}, 1_800_003_600_000), false);
  assert.equal(isTeamInviteExpired({ inviteToken: token }, Date.now()), true);

  assert.equal(decodeTeamInviteToken('not-a-token'), null);
  assert.equal(decodeTeamInviteToken(''), null);
  assert.equal(decodeTeamInviteToken(`${Buffer.from('{"v":1}').toString('base64url')}.sig`), null);
  assert.equal(decodeTeamInviteToken(makeInviteToken({ role: 'superadmin' })), null);
  assert.equal(decodeTeamInviteToken(makeInviteToken({ v: 2 })), null);
  assert.equal(decodeTeamInviteToken(makeInviteToken({ roomId: '' })), null);
  assert.equal(decodeTeamInviteToken(makeInviteToken({ exp: 'soon' })), null);
  assert.equal(isValidTeamRole('owner'), true);
  assert.equal(isValidTeamRole('admin'), false);
});

test('team invite extraction accepts codes, hashes, and links, and link building normalizes the app URL', () => {
  const token = makeInviteToken();
  const link = buildTeamInviteLink('https://sync.example.com/', token);
  assert.equal(link, `https://sync.example.com/#team-invite=${encodeURIComponent(token)}`);
  assert.equal(buildTeamInviteLink('', token), '');
  assert.equal(buildTeamInviteLink('https://sync.example.com', '   '), '');

  assert.equal(extractTeamInviteToken(token), token);
  assert.equal(extractTeamInviteToken(`  ${token}  `), token);
  assert.equal(extractTeamInviteToken(link), token);
  assert.equal(extractTeamInviteToken(`#team-invite=${encodeURIComponent(token)}`), token);
  assert.equal(
    extractTeamInviteToken(`https://sync.example.com/?team-invite=${encodeURIComponent(token)}`),
    token
  );
  assert.equal(extractTeamInviteToken('https://sync.example.com/'), '');
  assert.equal(extractTeamInviteToken('hello world'), '');
  assert.equal(extractTeamInviteToken(''), '');

  assert.equal(getTeamInviteLinkOrigin(link), 'https://sync.example.com');
  assert.equal(getTeamInviteLinkOrigin(`#team-invite=${token}`), '');
  assert.equal(getTeamInviteLinkOrigin(token), '');
  assert.equal(getTeamInviteLinkOrigin('https://sync.example.com/'), '');

  // Links for an app and relay on different origins carry the relay URL.
  const crossLink = buildTeamInviteLink('https://app.example.com', token, 'https://relay.example.com/');
  assert.equal(
    crossLink,
    `https://app.example.com/#team-invite=${encodeURIComponent(token)}&relay=${encodeURIComponent('https://relay.example.com')}`
  );
  assert.equal(
    buildTeamInviteLink('https://sync.example.com', token, 'https://sync.example.com/'),
    link
  );
  assert.equal(buildTeamInviteLink('https://app.example.com/', token, 'not-a-url'), `https://app.example.com/#team-invite=${encodeURIComponent(token)}`);
  assert.equal(extractTeamInviteToken(crossLink), token);
  assert.equal(getTeamInviteLinkOrigin(crossLink), 'https://app.example.com');
  assert.equal(extractTeamInviteRelay(crossLink), 'https://relay.example.com');
  assert.equal(
    extractTeamInviteRelay(`#team-invite=${token}&relay=${encodeURIComponent('https://relay.example.com/')}`),
    'https://relay.example.com'
  );
  assert.equal(extractTeamInviteRelay(link), '');
  assert.equal(extractTeamInviteRelay(`#team-invite=${token}&relay=javascript%3Aalert(1)`), '');

  // Only the hosted or saved relay is trusted from an invite; another relay is refused.
  assert.deepEqual(resolveTeamInviteRelay(crossLink, 'https://relay.example.com', ''), {
    serverUrl: 'https://relay.example.com',
    untrustedRelay: '',
  });
  assert.deepEqual(
    resolveTeamInviteRelay(crossLink, 'https://sync.example.com', 'https://relay.example.com/'),
    { serverUrl: 'https://relay.example.com', untrustedRelay: '' }
  );
  assert.deepEqual(resolveTeamInviteRelay(crossLink, 'https://sync.example.com', ''), {
    serverUrl: '',
    untrustedRelay: 'https://relay.example.com',
  });
  assert.deepEqual(resolveTeamInviteRelay(crossLink, '', 'https://sync.example.com'), {
    serverUrl: '',
    untrustedRelay: 'https://relay.example.com',
  });
  assert.deepEqual(resolveTeamInviteRelay(link, '', 'https://sync.example.com/'), {
    serverUrl: 'https://sync.example.com',
    untrustedRelay: '',
  });
  assert.deepEqual(
    resolveTeamInviteRelay(token, 'https://hosted.example.com', 'https://sync.example.com'),
    { serverUrl: 'https://hosted.example.com', untrustedRelay: '' }
  );
  assert.equal(teamInviteMatchesProject({ inviteToken: token }, 'proj-1'), true);
  assert.equal(teamInviteMatchesProject({ inviteToken: token }, 'proj-2'), false);
  assert.equal(teamInviteMatchesProject({}, 'proj-1'), false);
  assert.equal(teamInviteMatchesProject({ inviteToken: 'forged' }, 'proj-1'), false);
});

test('team sync config persists valid invite fields and drops invalid invites', () => {
  type TestWindow = {
    __SCHEMAV_RUNTIME_CONFIG__?: { teamSyncUrl?: string };
    localStorage?: {
      getItem: (key: string) => string | null;
      setItem: (key: string, value: string) => void;
      removeItem: (key: string) => void;
    };
  };
  const target = globalThis as unknown as { window?: TestWindow };
  const previousWindow = target.window;
  const { values, storage } = makeLocalStorageMock();
  const token = makeInviteToken();
  try {
    target.window = { localStorage: storage };
    saveTeamSyncConfig({
      serverUrl: 'https://sync.example.com',
      roomId: 'main',
      autoSync: true,
      enabled: true,
      inviteToken: ` ${token} `,
      inviteRole: 'viewer',
      inviteExpiresAt: 1_800_003_600_000,
    });
    const saved = loadTeamSyncConfig();
    assert.equal(saved.inviteToken, token);
    assert.equal(saved.inviteRole, 'viewer');
    assert.equal(saved.inviteExpiresAt, 1_800_003_600_000);
    assert.equal(saved.enabled, true);

    saveTeamSyncConfig({
      serverUrl: 'https://sync.example.com',
      roomId: 'main',
      autoSync: true,
      inviteToken: token,
      inviteRole: 'superadmin' as never,
      inviteExpiresAt: 1_800_003_600_000,
    });
    const invalid = loadTeamSyncConfig();
    assert.equal(invalid.inviteToken, undefined);
    assert.equal(invalid.inviteRole, undefined);
    assert.equal(invalid.inviteExpiresAt, undefined);

    values.set(
      TEAM_SYNC_CONFIG_STORAGE_KEY,
      JSON.stringify({
        serverUrl: 'https://sync.example.com',
        roomId: 'main',
        autoSync: true,
        inviteToken: token,
        inviteRole: 'viewer',
        inviteExpiresAt: 'soon',
      })
    );
    assert.equal(loadTeamSyncConfig().inviteToken, undefined);
  } finally {
    if (previousWindow === undefined) delete target.window;
    else target.window = previousWindow;
  }
});

test('team sync markers track the last relay-accepted hash per room, project, and relay URL', () => {
  type TestWindow = {
    localStorage?: {
      getItem: (key: string) => string | null;
      setItem: (key: string, value: string) => void;
      removeItem: (key: string) => void;
    };
  };
  const target = globalThis as unknown as { window?: TestWindow };
  const previousWindow = target.window;
  const { values, storage } = makeLocalStorageMock();
  const scope = {
    serverUrl: 'https://sync.example.com/',
    roomId: 'main',
    projectId: 'proj-1',
  };
  try {
    target.window = { localStorage: storage };
    assert.equal(buildTeamSyncMarkerKey(scope), 'https://sync.example.com|main|proj-1');
    assert.equal(buildTeamSyncMarkerKey({ ...scope, serverUrl: '' }), '');
    assert.equal(loadTeamSyncMarker(scope), null);

    saveTeamSyncMarker(scope, { hash: 'hash-1', at: '2026-12-23T10:00:00.000Z' });
    assert.deepEqual(loadTeamSyncMarker({ ...scope, serverUrl: 'https://sync.example.com' }), {
      hash: 'hash-1',
      at: '2026-12-23T10:00:00.000Z',
    });
    assert.equal(loadTeamSyncMarker({ ...scope, projectId: 'proj-2' }), null);
    assert.equal(loadTeamSyncMarker({ ...scope, roomId: 'other' }), null);

    clearTeamSyncMarker(scope);
    assert.equal(loadTeamSyncMarker(scope), null);
    assert.equal(values.has(TEAM_SYNC_MARKERS_STORAGE_KEY), false);

    // More entries than the cap evicts the oldest timestamps first.
    for (let index = 0; index < MAX_TEAM_SYNC_MARKERS + 5; index += 1) {
      saveTeamSyncMarker(
        { ...scope, projectId: `proj-${index}` },
        { hash: `hash-${index}`, at: new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString() }
      );
    }
    const stored = JSON.parse(values.get(TEAM_SYNC_MARKERS_STORAGE_KEY) || '{}') as Record<
      string,
      { hash: string; at: string }
    >;
    assert.equal(Object.keys(stored).length, MAX_TEAM_SYNC_MARKERS);
    assert.equal(stored[buildTeamSyncMarkerKey({ ...scope, projectId: 'proj-0' })], undefined);
    assert.equal(
      stored[buildTeamSyncMarkerKey({ ...scope, projectId: `proj-${MAX_TEAM_SYNC_MARKERS + 4}` })]
        .hash,
      `hash-${MAX_TEAM_SYNC_MARKERS + 4}`
    );

    values.set(TEAM_SYNC_MARKERS_STORAGE_KEY, 'not json');
    assert.equal(loadTeamSyncMarker(scope), null);
  } finally {
    if (previousWindow === undefined) delete target.window;
    else target.window = previousWindow;
  }
});

test('team sync validates gear template changes in the library snapshot', () => {
  const metadata = makeMetadata();
  const sheets = makeSheets();
  const gearTemplate = {
    id: 'extron-in1608-switcher',
    model: 'IN1608 xi MA 70',
    productName: 'Switcher — Hall A',
    manufacturer: 'Extron',
    category: 'video-switch' as const,
    width: 260,
    height: 120,
    inputs: [],
    outputs: [],
    templateVersion: 2,
    templateUpdatedAt: '2026-12-22T12:00:00.000Z',
    verified: false,
  };
  const library = {
    templates: [],
    standardTemplates: [gearTemplate],
    installedPacks: [],
    updatedAt: '2026-12-22T12:00:00.000Z',
  };
  const hash = hashProjectState(metadata, sheets, library);
  const payload = {
    clientId: 'client-a',
    fromName: 'Alex',
    role: 'editor',
    projectId: metadata.id,
    activeSheetId: 'sheet-1',
    metadata,
    sheets,
    library,
    hash,
    sentAt: '2026-12-22T12:00:00.000Z',
  };

  const valid = validateTeamProjectStatePayload(payload);
  assert.ok(valid);
  assert.equal(valid?.library?.standardTemplates?.[0].productName, 'Switcher — Hall A');

  // A gear edit with a stale hash is rejected.
  const tampered = validateTeamProjectStatePayload({
    ...payload,
    library: {
      ...library,
      standardTemplates: [{ ...gearTemplate, productName: 'Injected Name' }],
    },
  });
  assert.equal(tampered, null);

  // Hash changes when the gear template version changes.
  assert.notEqual(
    hashProjectState(metadata, sheets, {
      ...library,
      standardTemplates: [{ ...gearTemplate, templateVersion: 3 }],
    }),
    hash
  );
});
