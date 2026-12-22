import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_DEVICE_TEMPLATES } from '../data/defaultComponents';
import { VERIFIED_VENDOR_PACKS } from '../data/vendorPacks';
import { DeviceTemplate, TeamLibrarySnapshot, VerifiedVendorPack } from '../types/cad';
import {
  comparePackVersions,
  findTemplateDuplicates,
  getPackInstallStatus,
  getTemplateVersion,
  installVendorPack,
  listTemplateVersions,
  mergeLibrarySnapshots,
  normalizeTeamLibrarySnapshot,
  prepareTemplateForSave,
  restoreTemplateVersion,
  scanTemplateDuplicates,
  upsertInstalledPack,
} from './deviceLibrary';

function makeTemplate(overrides: Partial<DeviceTemplate> = {}): DeviceTemplate {
  return {
    id: 'custom-1',
    model: 'MX-100',
    productName: 'Matrix Switcher 100',
    modelNumber: 'MX-100-PART',
    manufacturer: 'AVCorp',
    category: 'video-switch',
    rackUnits: 1,
    width: 260,
    height: 120,
    inputs: [],
    outputs: [],
    ...overrides,
  };
}

function makePack(overrides: Partial<VerifiedVendorPack> = {}): VerifiedVendorPack {
  return {
    id: 'vendor-pack-avcorp',
    name: 'AVCorp Verified Pack',
    vendor: 'AVCorp',
    version: '1.2.0',
    verifiedAt: '2026-12-22',
    verifiedBy: 'SchemAV catalog review',
    verificationNote: 'Checked.',
    templates: [
      makeTemplate({ id: 'pack-mx-100', model: 'MX-100', modelNumber: 'MX-100-PART' }),
    ],
    ...overrides,
  };
}

test('verified vendor packs cover real vendor templates with versions and verification metadata', () => {
  assert.ok(VERIFIED_VENDOR_PACKS.length >= 8);
  const extron = VERIFIED_VENDOR_PACKS.find((pack) => pack.vendor === 'Extron');
  assert.ok(extron);
  assert.equal(extron?.templates.length, 9);
  assert.ok(comparePackVersions(extron?.version, '1.0.0') > 0);
  for (const pack of VERIFIED_VENDOR_PACKS) {
    assert.match(pack.id, /^vendor-pack-/);
    assert.ok(pack.templates.length > 0);
    assert.equal(pack.verifiedBy, 'SchemAV catalog review');
    assert.ok(pack.verificationNote.length > 10);
    for (const template of pack.templates) {
      assert.equal(template.manufacturer, pack.vendor);
      assert.equal(template.id.includes('pack'), false);
    }
  }
});

test('scanTemplateDuplicates groups matching part numbers, models, and product names across libraries', () => {
  const standard = [
    makeTemplate({ id: 'std-1', model: 'Panel 10', productName: 'Touch Panel Ten', modelNumber: 'TP-10', manufacturer: 'AVCorp' }),
    makeTemplate({ id: 'std-2', model: 'Panel 10', productName: 'Touch Panel Ten', modelNumber: 'TP-10', manufacturer: 'AVCorp' }),
  ];
  const custom = [
    makeTemplate({ id: 'custom-a', model: 'Other', productName: 'Touch Panel Ten', modelNumber: 'tp 10', manufacturer: 'avcorp' }),
    makeTemplate({ id: 'custom-unique', model: 'Unique', productName: 'Unique Device', modelNumber: 'U-1', manufacturer: 'OtherCo' }),
  ];

  const groups = scanTemplateDuplicates(standard, custom);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].reason, 'part-number');
  assert.equal(groups[0].items.length, 3);
  assert.ok(groups[0].items.some((item) => item.source === 'custom' && item.template.id === 'custom-a'));
});

test('scanTemplateDuplicates catches product-name copies without mislabeling the reason', () => {
  const standard = [
    makeTemplate({ id: 'std-1', model: 'Panel 10', productName: 'Touch Panel Ten', modelNumber: 'TP-10', manufacturer: 'AVCorp' }),
  ];
  const custom = [
    makeTemplate({ id: 'custom-copy', model: 'Panel 10 Copy', productName: 'Touch Panel Ten', modelNumber: 'TP-10-COPY', manufacturer: 'AVCorp' }),
  ];
  const groups = scanTemplateDuplicates(standard, custom);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].reason, 'product-name');
  for (const item of groups[0].items) assert.equal(item.reason, 'product-name');
});

test('findTemplateDuplicates finds candidate matches and respects file exclusion', () => {
  const standard = [makeTemplate({ id: 'std-1', model: 'MX-100', modelNumber: 'MX-100-PART' })];
  const custom = [makeTemplate({ id: 'custom-1', model: 'MX-100', modelNumber: 'MX-100-PART' })];
  const matches = findTemplateDuplicates(makeTemplate({ id: 'custom-new' }), standard, custom);
  assert.equal(matches.length, 2);
  assert.equal(matches[0].reason, 'part-number');

  const editing = findTemplateDuplicates(
    makeTemplate({ id: 'custom-1' }),
    standard,
    custom,
    { excludeId: 'custom-1' }
  );
  assert.equal(editing.length, 1);
  assert.equal(editing[0].source, 'standard');
});

test('prepareTemplateForSave versions new edits, records history, and clears pack verification', () => {
  const original: DeviceTemplate = {
    ...makeTemplate({ id: 'pack-mx-100' }),
    templateVersion: 1,
    templateUpdatedAt: '2026-12-01T00:00:00.000Z',
    templateUpdatedBy: 'Catalog',
    verified: true,
    verifiedAt: '2026-12-01',
    verifiedBy: 'SchemAV catalog review',
    vendorPackId: 'vendor-pack-avcorp',
    vendorPackVersion: '1.0.0',
  };

  const unchanged = prepareTemplateForSave(
    original,
    { ...makeTemplate({ id: 'pack-mx-100' }) },
    'Alex',
    '2026-12-02T00:00:00.000Z'
  );
  assert.equal(unchanged, original);
  assert.equal(getTemplateVersion(unchanged), 1);

  const edited = prepareTemplateForSave(
    original,
    makeTemplate({ id: 'pack-mx-100', notes: 'Changed port label' }),
    'Alex',
    '2026-12-03T00:00:00.000Z'
  );
  assert.equal(edited.templateVersion, 2);
  assert.equal(edited.templateHistory?.length, 1);
  assert.equal(edited.templateHistory?.[0].version, 1);
  assert.equal(edited.templateHistory?.[0].savedBy, 'Catalog');
  assert.equal(edited.verified, undefined);
  assert.equal(edited.vendorPackId, undefined);
  assert.equal(edited.templateUpdatedBy, 'Alex');
  assert.equal(edited.templateUpdatedAt, '2026-12-03T00:00:00.000Z');

  const created = prepareTemplateForSave(undefined, makeTemplate({ id: 'custom-new' }), 'Alex', '2026-12-04T00:00:00.000Z');
  assert.equal(created.templateVersion, 1);
  assert.equal(created.templateHistory?.length, 0);
});

test('restoreTemplateVersion records a new version when restored content matches current', () => {
  const original: DeviceTemplate = {
    ...makeTemplate({ id: 'pack-mx-100', notes: 'Verified content' }),
    templateVersion: 1,
    templateUpdatedAt: '2026-12-01T00:00:00.000Z',
    verified: true,
    verifiedAt: '2026-12-01',
    verifiedBy: 'SchemAV catalog review',
    vendorPackId: 'vendor-pack-avcorp',
    vendorPackVersion: '1.0.0',
  };
  const edited = prepareTemplateForSave(
    original,
    makeTemplate({ id: 'pack-mx-100', notes: 'Manual edit' }),
    'Alex',
    '2026-12-02T00:00:00.000Z'
  );
  const reverted = prepareTemplateForSave(
    edited,
    makeTemplate({ id: 'pack-mx-100', notes: 'Verified content' }),
    'Alex',
    '2026-12-03T00:00:00.000Z'
  );
  assert.equal(reverted.templateVersion, 3);
  assert.equal(reverted.verified, undefined);

  const restored = restoreTemplateVersion(reverted, 1, 'Alex', '2026-12-04T00:00:00.000Z');
  assert.ok(restored);
  assert.equal(restored?.templateVersion, 4);
  assert.equal(restored?.templateVersionNote, 'Restored from v1');
  assert.equal(restored?.verified, true);
  assert.equal(restored?.templateUpdatedAt, '2026-12-04T00:00:00.000Z');
  assert.deepEqual(restored?.templateHistory?.map((entry) => entry.version), [3, 2, 1]);

  // Inputs stay untouched.
  assert.equal(reverted.verified, undefined);
  assert.equal(reverted.templateVersion, 3);
  assert.equal(original.verified, true);
});

test('restoreTemplateVersion creates a new version and returns the old snapshot content', () => {
  const original: DeviceTemplate = {
    ...makeTemplate({ id: 'pack-mx-100', notes: 'Verified content' }),
    templateVersion: 1,
    templateUpdatedAt: '2026-12-01T00:00:00.000Z',
    verified: true,
    verifiedAt: '2026-12-01',
    verifiedBy: 'SchemAV catalog review',
    vendorPackId: 'vendor-pack-avcorp',
    vendorPackVersion: '1.0.0',
  };
  const edited = prepareTemplateForSave(
    original,
    makeTemplate({ id: 'pack-mx-100', notes: 'Manual edit' }),
    'Alex',
    '2026-12-02T00:00:00.000Z'
  );
  const restored = restoreTemplateVersion(edited, 1, 'Alex', '2026-12-03T00:00:00.000Z');
  assert.ok(restored);
  assert.equal(restored?.notes, 'Verified content');
  assert.equal(restored?.templateVersion, 3);
  assert.equal(restored?.templateVersionNote, 'Restored from v1');
  assert.equal(restored?.verified, true);
  assert.equal(restored?.vendorPackId, 'vendor-pack-avcorp');
  assert.equal(restored?.templateHistory?.map((entry) => entry.version).join(','), '2,1');

  const versions = listTemplateVersions(restored as DeviceTemplate);
  assert.equal(versions[0].version, 3);
  assert.equal(versions[0].isCurrent, true);
  assert.equal(restoreTemplateVersion(edited, 99, 'Alex'), null);
});

test('installVendorPack verifies templates, adds missing ones, and avoids duplicate updates', () => {
  const existing = makeTemplate({ id: 'pack-mx-100', notes: 'Old content' });
  const pack = makePack();
  const first = installVendorPack([existing], pack, '2026-12-10T00:00:00.000Z');
  assert.equal(first.addedCount, 0);
  assert.equal(first.updatedCount, 1);
  const installedTemplate = first.standardTemplates[0];
  assert.equal(installedTemplate.verified, true);
  assert.equal(installedTemplate.vendorPackId, pack.id);
  assert.equal(installedTemplate.vendorPackVersion, pack.version);
  assert.equal(installedTemplate.templateVersion, 2);
  assert.equal(installedTemplate.notes, undefined);

  const second = installVendorPack(first.standardTemplates, pack, '2026-12-11T00:00:00.000Z');
  assert.equal(second.unchangedCount, 1);
  assert.equal(second.updatedCount, 0);
  assert.equal(second.standardTemplates[0].templateVersion, 2);

  const withMissing = installVendorPack([], pack, '2026-12-10T00:00:00.000Z');
  assert.equal(withMissing.addedCount, 1);
  assert.equal(withMissing.standardTemplates[0].templateVersion, 1);

  const newerPack = makePack({ version: '1.3.0' });
  const third = installVendorPack(first.standardTemplates, newerPack, '2026-12-12T00:00:00.000Z');
  assert.equal(third.updatedCount, 1);
  assert.equal(third.standardTemplates[0].vendorPackVersion, '1.3.0');
  assert.equal(third.standardTemplates[0].templateVersion, 2);
});

test('pack install status and registry helpers compare versions', () => {
  const pack = makePack();
  assert.equal(getPackInstallStatus(pack, []), 'not-installed');
  assert.equal(
    getPackInstallStatus(pack, [{ packId: pack.id, version: '1.1.0', installedAt: '2026-12-01' }]),
    'update-available'
  );
  assert.equal(
    getPackInstallStatus(pack, [{ packId: pack.id, version: '1.2.0', installedAt: '2026-12-01' }]),
    'installed'
  );
  assert.ok(comparePackVersions('1.10.0', '1.9.9') > 0);
  const registry = upsertInstalledPack([], { packId: 'b', version: '1.0.0', installedAt: 'x' });
  const updated = upsertInstalledPack(registry, { packId: 'a', version: '1.0.0', installedAt: 'y' });
  assert.equal(updated.map((entry) => entry.packId).join(','), 'a,b');
  const replaced = upsertInstalledPack(updated, { packId: 'a', version: '2.0.0', installedAt: 'z' });
  assert.equal(replaced.find((entry) => entry.packId === 'a')?.version, '2.0.0');
});

test('mergeLibrarySnapshots adds remote templates, lets newer versions win, and ignores stale data', () => {
  const localTemplate: DeviceTemplate = {
    ...makeTemplate({ id: 'custom-local', notes: 'v2 local' }),
    templateVersion: 2,
    templateUpdatedAt: '2026-12-05T00:00:00.000Z',
  };
  const local: TeamLibrarySnapshot = {
    templates: [localTemplate],
    installedPacks: [{ packId: 'pack-a', version: '1.0.0', installedAt: '2026-12-01T00:00:00.000Z' }],
    updatedAt: '2026-12-05T00:00:00.000Z',
  };
  const remote: TeamLibrarySnapshot = {
    templates: [
      {
        ...makeTemplate({ id: 'custom-remote' }),
        templateVersion: 1,
        templateUpdatedAt: '2026-12-06T00:00:00.000Z',
      },
      {
        ...makeTemplate({ id: 'custom-local', notes: 'v3 remote' }),
        templateVersion: 3,
        templateUpdatedAt: '2026-12-07T00:00:00.000Z',
      },
    ],
    installedPacks: [
      { packId: 'pack-a', version: '1.1.0', installedAt: '2026-12-07T00:00:00.000Z' },
      { packId: 'pack-b', version: '1.0.0', installedAt: '2026-12-07T00:00:00.000Z' },
    ],
    updatedAt: '2026-12-07T00:00:00.000Z',
  };

  const merged = mergeLibrarySnapshots(local, remote);
  assert.equal(merged.changed, true);
  assert.equal(merged.addedCount, 1);
  assert.equal(merged.updatedCount, 1);
  assert.equal(merged.packsUpdated, 2);
  assert.equal(merged.library.templates.length, 2);
  assert.equal(merged.library.templates.find((t) => t.id === 'custom-local')?.templateVersion, 3);
  assert.equal(merged.library.installedPacks.find((p) => p.packId === 'pack-a')?.version, '1.1.0');
  assert.equal(merged.library.updatedAt, '2026-12-07T00:00:00.000Z');

  const stale = mergeLibrarySnapshots(merged.library, local);
  assert.equal(stale.changed, false);
  assert.equal(stale.library, merged.library);
  assert.equal(stale.skippedCount, 1);
});

test('mergeLibrarySnapshots prefers the winning branch history on concurrent edits', () => {
  const makeBranch = (notes: string, historyNote: string, updatedAt: string): DeviceTemplate => ({
    ...makeTemplate({ id: 'custom-branch', notes }),
    templateVersion: 3,
    templateUpdatedAt: updatedAt,
    templateHistory: [
      {
        version: 2,
        savedAt: '2026-12-01T00:00:00.000Z',
        savedBy: 'Peer',
        template: { ...makeTemplate({ id: 'custom-branch', notes: historyNote }), templateVersion: 2 },
      },
      {
        version: 1,
        savedAt: '2026-11-30T00:00:00.000Z',
        savedBy: 'Peer',
        template: { ...makeTemplate({ id: 'custom-branch', notes: 'v1' }), templateVersion: 1 },
      },
    ],
  });
  const local: TeamLibrarySnapshot = {
    templates: [makeBranch('Local v3', 'Local v2', '2026-12-05T00:00:00.000Z')],
    installedPacks: [],
    updatedAt: '2026-12-05T00:00:00.000Z',
  };
  const remote: TeamLibrarySnapshot = {
    templates: [makeBranch('Remote v3', 'Remote v2', '2026-12-06T00:00:00.000Z')],
    installedPacks: [],
    updatedAt: '2026-12-06T00:00:00.000Z',
  };

  const merged = mergeLibrarySnapshots(local, remote);
  assert.equal(merged.changed, true);
  const winner = merged.library.templates[0];
  assert.equal(winner.notes, 'Remote v3');
  assert.equal(winner.templateHistory?.find((entry) => entry.version === 2)?.template.notes, 'Remote v2');
  assert.equal(winner.templateHistory?.find((entry) => entry.version === 1)?.template.notes, 'v1');
});

test('mergeLibrarySnapshots syncs gear template edits and keeps local-only gear templates', () => {
  const localStandard: DeviceTemplate[] = [
    { ...makeTemplate({ id: 'std-1', notes: 'Gear v1', modelNumber: 'G-1' }), templateVersion: 1, templateUpdatedAt: '2026-12-01T00:00:00.000Z' },
    { ...makeTemplate({ id: 'std-local-only', notes: 'Local only', modelNumber: 'G-LOCAL' }), templateVersion: 1 },
  ];
  const remoteStandard: DeviceTemplate[] = [
    { ...makeTemplate({ id: 'std-1', notes: 'Gear v2 remote', modelNumber: 'G-1' }), templateVersion: 2, templateUpdatedAt: '2026-12-02T00:00:00.000Z' },
    { ...makeTemplate({ id: 'std-remote-only', notes: 'Remote only', modelNumber: 'G-REMOTE' }), templateVersion: 1, templateUpdatedAt: '2026-12-02T00:00:00.000Z' },
  ];
  const local: TeamLibrarySnapshot = {
    templates: [],
    standardTemplates: localStandard,
    installedPacks: [],
    updatedAt: '2026-12-01T00:00:00.000Z',
  };
  const remote: TeamLibrarySnapshot = {
    templates: [],
    standardTemplates: remoteStandard,
    installedPacks: [],
    updatedAt: '2026-12-02T00:00:00.000Z',
  };

  const merged = mergeLibrarySnapshots(local, remote);
  assert.equal(merged.changed, true);
  assert.equal(merged.addedCount, 1);
  assert.equal(merged.updatedCount, 1);
  const gear = merged.library.standardTemplates || [];
  assert.equal(gear.length, 3);
  assert.equal(gear.find((template) => template.id === 'std-1')?.notes, 'Gear v2 remote');
  assert.ok(gear.some((template) => template.id === 'std-local-only'));
  assert.ok(gear.some((template) => template.id === 'std-remote-only'));
});

test('mergeLibrarySnapshots converges on equal version and timestamp with different content', () => {
  const left: TeamLibrarySnapshot = {
    templates: [{
      ...makeTemplate({ id: 'custom-tie', notes: 'Alpha' }),
      templateVersion: 1,
      templateUpdatedAt: '2026-12-05T00:00:00.000Z',
    }],
    installedPacks: [],
    updatedAt: '2026-12-05T00:00:00.000Z',
  };
  const right: TeamLibrarySnapshot = {
    templates: [{
      ...makeTemplate({ id: 'custom-tie', notes: 'Beta' }),
      templateVersion: 1,
      templateUpdatedAt: '2026-12-05T00:00:00.000Z',
    }],
    installedPacks: [],
    updatedAt: '2026-12-05T00:00:00.000Z',
  };
  const leftMerged = mergeLibrarySnapshots(left, right).library;
  const rightMerged = mergeLibrarySnapshots(right, left).library;
  assert.equal(leftMerged.templates[0].notes, rightMerged.templates[0].notes);
});

test('normalizeTeamLibrarySnapshot validates payload shapes', () => {
  assert.equal(normalizeTeamLibrarySnapshot(null), null);
  assert.equal(normalizeTeamLibrarySnapshot({ templates: 'no', installedPacks: [] }), null);
  assert.equal(normalizeTeamLibrarySnapshot({ templates: [{ id: 'x' }], installedPacks: [] }), null);

  const valid = normalizeTeamLibrarySnapshot({
    templates: [makeTemplate({ id: 'custom-1' })],
    standardTemplates: [makeTemplate({ id: 'std-1' })],
    installedPacks: [{ packId: 'pack-a', version: '1.0.0', installedAt: '2026-12-01' }],
    updatedAt: '2026-12-01T00:00:00.000Z',
  });
  assert.ok(valid);
  assert.equal(valid?.templates.length, 1);
  assert.equal(valid?.standardTemplates?.length, 1);
  assert.equal(valid?.installedPacks[0].packId, 'pack-a');

  const legacy = normalizeTeamLibrarySnapshot({
    templates: [],
    installedPacks: [],
    updatedAt: '2026-12-01T00:00:00.000Z',
  });
  assert.ok(legacy);
  assert.equal(legacy?.standardTemplates, undefined);

  assert.equal(
    normalizeTeamLibrarySnapshot({ templates: [], standardTemplates: [{ id: 'bad' }], installedPacks: [] }),
    null
  );
});

test('built-in catalog templates have unique identities and no accidental duplicates', () => {
  const groups = scanTemplateDuplicates(DEFAULT_DEVICE_TEMPLATES, []);
  assert.equal(groups.length, 0);
});
