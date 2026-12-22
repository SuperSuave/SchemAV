import {
  DeviceTemplate,
  DeviceTemplateVersionSnapshot,
  InstalledVendorPack,
  TeamLibrarySnapshot,
  VerifiedVendorPack,
} from '../types/cad';

export const CUSTOM_TEMPLATES_STORAGE_KEY = 'av_custom_templates';
export const STANDARD_TEMPLATES_STORAGE_KEY = 'av_editable_standard_templates';
export const INSTALLED_PACKS_STORAGE_KEY = 'av_installed_vendor_packs_v1';
export const LIBRARY_UPDATED_AT_STORAGE_KEY = 'av_library_updated_at_v1';
export const MAX_TEMPLATE_HISTORY = 12;

export type TemplateLibrarySource = 'standard' | 'custom';
export type TemplateDuplicateReason = 'part-number' | 'model-name' | 'product-name';

export interface TemplateDuplicateMatch {
  template: DeviceTemplate;
  source: TemplateLibrarySource;
  reason: TemplateDuplicateReason;
}

export interface TemplateDuplicateGroup {
  id: string;
  label: string;
  reason: TemplateDuplicateReason;
  items: TemplateDuplicateMatch[];
}

export interface TemplateVersionEntry {
  version: number;
  savedAt: string;
  savedBy: string;
  note?: string;
  isCurrent: boolean;
  verified: boolean;
}

export interface InstallVendorPackResult {
  standardTemplates: DeviceTemplate[];
  installed: InstalledVendorPack;
  addedCount: number;
  updatedCount: number;
  unchangedCount: number;
}

export interface LibraryMergeResult {
  library: TeamLibrarySnapshot;
  changed: boolean;
  addedCount: number;
  updatedCount: number;
  skippedCount: number;
  packsUpdated: number;
  changedPackIds: string[];
}

const DUPLICATE_REASON_RANK: Record<TemplateDuplicateReason, number> = {
  'part-number': 0,
  'model-name': 1,
  'product-name': 2,
};

export function normalizeLibraryKey(value?: string): string {
  return (value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(',')}}`;
}

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function getTemplateVersion(template: DeviceTemplate): number {
  const version = Number(template.templateVersion);
  return Number.isFinite(version) && version >= 1 ? Math.floor(version) : 1;
}

function contentOnly(template: DeviceTemplate): DeviceTemplate {
  const {
    templateVersion: _v,
    templateCreatedAt: _c,
    templateUpdatedAt: _u,
    templateUpdatedBy: _b,
    templateVersionNote: _n,
    templateHistory: _h,
    verified: _vf,
    verifiedAt: _va,
    verifiedBy: _vb,
    vendorPackId: _vp,
    vendorPackVersion: _vpv,
    ...content
  } = template;
  return content;
}

/** Stable signature of the hardware definition, ignoring version and verification metadata. */
export function templateContentSignature(template: DeviceTemplate): string {
  return stableStringify(contentOnly(template));
}

function templateSyncSignature(template: DeviceTemplate): string {
  return stableStringify({
    content: templateContentSignature(template),
    templateVersion: getTemplateVersion(template),
    templateUpdatedAt: template.templateUpdatedAt || '',
    templateVersionNote: template.templateVersionNote || '',
    verified: Boolean(template.verified),
    vendorPackId: template.vendorPackId || '',
    vendorPackVersion: template.vendorPackVersion || '',
  });
}

function stripHistory(template: DeviceTemplate): Omit<DeviceTemplate, 'templateHistory'> {
  const clone = cloneJson(template);
  delete clone.templateHistory;
  return clone;
}

function dedupeHistory(
  entries: DeviceTemplateVersionSnapshot[]
): DeviceTemplateVersionSnapshot[] {
  const byVersion = new Map<number, DeviceTemplateVersionSnapshot>();
  for (const entry of entries) {
    if (!entry || !Number.isFinite(entry.version)) continue;
    if (!byVersion.has(entry.version)) byVersion.set(entry.version, entry);
  }
  return Array.from(byVersion.values())
    .sort((a, b) => b.version - a.version)
    .slice(0, MAX_TEMPLATE_HISTORY);
}

function clearVerification(template: DeviceTemplate): DeviceTemplate {
  const next = { ...template };
  delete next.verified;
  delete next.verifiedAt;
  delete next.verifiedBy;
  delete next.vendorPackId;
  delete next.vendorPackVersion;
  return next;
}

/**
 * Prepares a template for saving. New templates start at version 1.
 * Edits to existing templates push the previous state into history and increment the version.
 * Editing a verified pack template clears its verified status because the content no longer matches the pack.
 */
export function prepareTemplateForSave(
  existing: DeviceTemplate | undefined,
  draft: DeviceTemplate,
  author: string,
  now: string = new Date().toISOString(),
  note?: string
): DeviceTemplate {
  const savedBy = author.trim() || 'Team Member';

  if (!existing) {
    const created: DeviceTemplate = {
      ...cloneJson(draft),
      templateVersion: 1,
      templateCreatedAt: now,
      templateUpdatedAt: now,
      templateUpdatedBy: savedBy,
      templateHistory: [],
    };
    if (note) created.templateVersionNote = note;
    else delete created.templateVersionNote;
    return created;
  }

  if (templateContentSignature(existing) === templateContentSignature(draft)) {
    return existing;
  }

  const previousVersion = getTemplateVersion(existing);
  const snapshot: DeviceTemplateVersionSnapshot = {
    version: previousVersion,
    savedAt: existing.templateUpdatedAt || existing.templateCreatedAt || now,
    savedBy: existing.templateUpdatedBy || savedBy,
    ...(existing.templateVersionNote ? { note: existing.templateVersionNote } : {}),
    template: stripHistory(existing),
  };

  const history = dedupeHistory([snapshot, ...(existing.templateHistory || [])]);
  const nextContent = clearVerification({ ...cloneJson(draft), id: existing.id });
  const next: DeviceTemplate = {
    ...nextContent,
    id: existing.id,
    templateVersion: previousVersion + 1,
    templateCreatedAt: existing.templateCreatedAt || existing.templateUpdatedAt || now,
    templateUpdatedAt: now,
    templateUpdatedBy: savedBy,
    templateHistory: history,
  };
  if (note) next.templateVersionNote = note;
  else delete next.templateVersionNote;
  return next;
}

/** Restores a previous snapshot as a new version so the change can be undone again. */
export function restoreTemplateVersion(
  template: DeviceTemplate,
  version: number,
  author: string,
  now: string = new Date().toISOString()
): DeviceTemplate | null {
  const snapshot = (template.templateHistory || []).find((entry) => entry.version === version);
  if (!snapshot) return null;
  const savedBy = author.trim() || 'Team Member';
  const restoredDraft = { ...cloneJson(snapshot.template), id: template.id };
  let prepared = prepareTemplateForSave(
    template,
    restoredDraft,
    author,
    now,
    `Restored from v${version}`
  );

  // If the restored content matches the current content, still record a new version so the
  // restore action is visible in history and can be undone.
  if (prepared === template) {
    const previousVersion = getTemplateVersion(template);
    const snapshotEntry: DeviceTemplateVersionSnapshot = {
      version: previousVersion,
      savedAt: template.templateUpdatedAt || template.templateCreatedAt || now,
      savedBy: template.templateUpdatedBy || savedBy,
      ...(template.templateVersionNote ? { note: template.templateVersionNote } : {}),
      template: stripHistory(template),
    };
    prepared = {
      ...clearVerification({ ...cloneJson(restoredDraft), id: template.id }),
      id: template.id,
      templateVersion: previousVersion + 1,
      templateCreatedAt: template.templateCreatedAt || template.templateUpdatedAt || now,
      templateUpdatedAt: now,
      templateUpdatedBy: savedBy,
      templateVersionNote: `Restored from v${version}`,
      templateHistory: dedupeHistory([snapshotEntry, ...(template.templateHistory || [])]),
    };
  }

  // Never mutate the input or a shared snapshot; build a fresh result with the snapshot's
  // verification state.
  const result: DeviceTemplate = { ...prepared };
  if (snapshot.template.verified) {
    result.verified = true;
    result.verifiedAt = snapshot.template.verifiedAt;
    result.verifiedBy = snapshot.template.verifiedBy;
    result.vendorPackId = snapshot.template.vendorPackId;
    result.vendorPackVersion = snapshot.template.vendorPackVersion;
  } else {
    delete result.verified;
    delete result.verifiedAt;
    delete result.verifiedBy;
    delete result.vendorPackId;
    delete result.vendorPackVersion;
  }
  return result;
}

export function listTemplateVersions(template: DeviceTemplate): TemplateVersionEntry[] {
  const entries: TemplateVersionEntry[] = [
    {
      version: getTemplateVersion(template),
      savedAt: template.templateUpdatedAt || template.templateCreatedAt || '',
      savedBy: template.templateUpdatedBy || '',
      ...(template.templateVersionNote ? { note: template.templateVersionNote } : {}),
      isCurrent: true,
      verified: Boolean(template.verified),
    },
  ];

  for (const snapshot of template.templateHistory || []) {
    entries.push({
      version: snapshot.version,
      savedAt: snapshot.savedAt || snapshot.template.templateUpdatedAt || '',
      savedBy: snapshot.savedBy || snapshot.template.templateUpdatedBy || '',
      ...(snapshot.note ? { note: snapshot.note } : {}),
      isCurrent: false,
      verified: Boolean(snapshot.template.verified),
    });
  }

  return entries.sort((a, b) => b.version - a.version);
}

function duplicateKeysForTemplate(template: DeviceTemplate): { key: string; reason: TemplateDuplicateReason }[] {
  const mfr = normalizeLibraryKey(template.manufacturer);
  const part = normalizeLibraryKey(template.modelNumber);
  const model = normalizeLibraryKey(template.model);
  const product = normalizeLibraryKey(template.productName);
  const prefix = mfr || '*';
  const keys: { key: string; reason: TemplateDuplicateReason }[] = [];

  if (part) keys.push({ key: `${prefix}|part|${part}`, reason: 'part-number' });
  if (model) keys.push({ key: `${prefix}|model|${model}`, reason: 'model-name' });
  if (product && product.length >= 4) {
    keys.push({ key: `${prefix}|product|${product}`, reason: 'product-name' });
  }
  return keys;
}

/** Returns duplicate matches for a candidate template against standard and custom libraries. */
export function findTemplateDuplicates(
  candidate: DeviceTemplate,
  standardTemplates: DeviceTemplate[],
  customTemplates: DeviceTemplate[],
  options: { excludeId?: string } = {}
): TemplateDuplicateMatch[] {
  const candidateKeys = duplicateKeysForTemplate(candidate);
  if (candidateKeys.length === 0) return [];

  const matches: TemplateDuplicateMatch[] = [];
  const lists: { list: DeviceTemplate[]; source: TemplateLibrarySource }[] = [
    { list: standardTemplates, source: 'standard' },
    { list: customTemplates, source: 'custom' },
  ];

  for (const { list, source } of lists) {
    for (const existing of list) {
      if (options.excludeId && existing.id === options.excludeId) continue;
      if (existing.id === candidate.id) continue;
      const existingKeys = new Map(
        duplicateKeysForTemplate(existing).map((entry) => [entry.key, entry.reason])
      );
      let bestReason: TemplateDuplicateReason | null = null;
      for (const candidateKey of candidateKeys) {
        const reason = existingKeys.get(candidateKey.key);
        if (
          reason &&
          (bestReason === null ||
            DUPLICATE_REASON_RANK[reason] < DUPLICATE_REASON_RANK[bestReason])
        ) {
          bestReason = reason;
        }
      }
      if (bestReason) {
        matches.push({ template: existing, source, reason: bestReason });
      }
    }
  }

  return matches.sort(
    (a, b) => DUPLICATE_REASON_RANK[a.reason] - DUPLICATE_REASON_RANK[b.reason]
  );
}

/** Scans the full library for duplicate groups, including standard vs custom copies. */
export function scanTemplateDuplicates(
  standardTemplates: DeviceTemplate[],
  customTemplates: DeviceTemplate[]
): TemplateDuplicateGroup[] {
  const entries: TemplateDuplicateMatch[] = [
    ...standardTemplates.map((template) => ({ template, source: 'standard' as const, reason: 'model-name' as const })),
    ...customTemplates.map((template) => ({ template, source: 'custom' as const, reason: 'model-name' as const })),
  ];

  const parent = entries.map((_, index) => index);
  const find = (index: number): number => {
    let current = index;
    while (parent[current] !== current) {
      parent[current] = parent[parent[current]];
      current = parent[current];
    }
    return current;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  const keyOwner = new Map<string, { index: number; reason: TemplateDuplicateReason }>();
  const keyCounts = new Map<string, number>();
  entries.forEach((entry, index) => {
    for (const { key, reason } of duplicateKeysForTemplate(entry.template)) {
      keyCounts.set(key, (keyCounts.get(key) || 0) + 1);
      const owner = keyOwner.get(key);
      if (!owner) {
        keyOwner.set(key, { index, reason });
      } else {
        union(owner.index, index);
      }
    }
  });

  const clusters = new Map<number, number[]>();
  entries.forEach((_, index) => {
    const root = find(index);
    const cluster = clusters.get(root) || [];
    cluster.push(index);
    clusters.set(root, cluster);
  });

  const groups: TemplateDuplicateGroup[] = [];
  for (const cluster of clusters.values()) {
    if (cluster.length < 2) continue;
    const items: TemplateDuplicateMatch[] = cluster.map((index) => {
      const entry = entries[index];
      const candidateKeys = duplicateKeysForTemplate(entry.template);
      let reason: TemplateDuplicateReason = 'product-name';
      for (const candidateKey of candidateKeys) {
        if ((keyCounts.get(candidateKey.key) || 0) < 2) continue;
        reason =
          DUPLICATE_REASON_RANK[candidateKey.reason] < DUPLICATE_REASON_RANK[reason]
            ? candidateKey.reason
            : reason;
      }
      return { ...entry, reason };
    });
    const reason = items.reduce<TemplateDuplicateReason>(
      (best, item) =>
        DUPLICATE_REASON_RANK[item.reason] < DUPLICATE_REASON_RANK[best] ? item.reason : best,
      'product-name'
    );
    const first = items[0].template;
    groups.push({
      id: items
        .map((item) => `${item.source}:${item.template.id}`)
        .sort()
        .join('|'),
      label:
        first.modelNumber || first.model || first.productName || first.manufacturer || 'Template',
      reason,
      items,
    });
  }

  return groups.sort(
    (a, b) =>
      DUPLICATE_REASON_RANK[a.reason] - DUPLICATE_REASON_RANK[b.reason] ||
      b.items.length - a.items.length ||
      a.label.localeCompare(b.label)
  );
}

export function parsePackVersion(version?: string): number[] {
  return String(version || '0')
    .split(/[^0-9]+/)
    .filter((part) => part.length > 0)
    .map((part) => Number(part));
}

/** Compares dotted version strings. Returns > 0 when a is newer than b. */
export function comparePackVersions(a?: string, b?: string): number {
  const left = parsePackVersion(a);
  const right = parsePackVersion(b);
  const length = Math.max(left.length, right.length);
  for (let i = 0; i < length; i += 1) {
    const diff = (left[i] || 0) - (right[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

export function getPackInstallStatus(
  pack: VerifiedVendorPack,
  installedPacks: InstalledVendorPack[]
): 'not-installed' | 'installed' | 'update-available' {
  const record = installedPacks.find((entry) => entry.packId === pack.id);
  if (!record) return 'not-installed';
  return comparePackVersions(record.version, pack.version) < 0 ? 'update-available' : 'installed';
}

export function upsertInstalledPack(
  installedPacks: InstalledVendorPack[],
  record: InstalledVendorPack
): InstalledVendorPack[] {
  const exists = installedPacks.some((entry) => entry.packId === record.packId);
  const next = exists
    ? installedPacks.map((entry) => (entry.packId === record.packId ? record : entry))
    : [...installedPacks, record];
  return next.sort((a, b) => a.packId.localeCompare(b.packId));
}

function verifiedTemplateFromPack(
  source: DeviceTemplate,
  pack: VerifiedVendorPack,
  existing: DeviceTemplate | undefined,
  installedAt: string
): DeviceTemplate {
  const packContent = cloneJson(clearVerification(source));
  const contentChanged = !existing || templateContentSignature(existing) !== templateContentSignature(source);
  const savedBy = `Verified pack: ${pack.vendor}`;

  if (!existing) {
    return {
      ...packContent,
      templateVersion: 1,
      templateCreatedAt: installedAt,
      templateUpdatedAt: installedAt,
      templateUpdatedBy: savedBy,
      templateVersionNote: `Verified pack v${pack.version}`,
      templateHistory: [],
      verified: true,
      verifiedAt: pack.verifiedAt,
      verifiedBy: pack.verifiedBy,
      vendorPackId: pack.id,
      vendorPackVersion: pack.version,
    };
  }

  let version = getTemplateVersion(existing);
  let history = existing.templateHistory || [];
  if (contentChanged) {
    const snapshot: DeviceTemplateVersionSnapshot = {
      version,
      savedAt: existing.templateUpdatedAt || existing.templateCreatedAt || installedAt,
      savedBy: existing.templateUpdatedBy || savedBy,
      ...(existing.templateVersionNote ? { note: existing.templateVersionNote } : {}),
      template: stripHistory(existing),
    };
    version += 1;
    history = dedupeHistory([snapshot, ...history]);
  }

  return {
    ...packContent,
    id: existing.id,
    templateVersion: version,
    templateCreatedAt: existing.templateCreatedAt || existing.templateUpdatedAt || installedAt,
    templateUpdatedAt: installedAt,
    templateUpdatedBy: savedBy,
    templateVersionNote: `Verified pack v${pack.version}`,
    templateHistory: history,
    verified: true,
    verifiedAt: pack.verifiedAt,
    verifiedBy: pack.verifiedBy,
    vendorPackId: pack.id,
    vendorPackVersion: pack.version,
  };
}

/**
 * Applies a verified vendor pack to the standard library. Existing templates keep their ID and
 * version history; content changes increment the template version. Missing templates are added.
 */
export function installVendorPack(
  standardTemplates: DeviceTemplate[],
  pack: VerifiedVendorPack,
  installedAt: string = new Date().toISOString()
): InstallVendorPackResult {
  const next = [...standardTemplates];
  const indexById = new Map(next.map((template, index) => [template.id, index]));
  let addedCount = 0;
  let updatedCount = 0;
  let unchangedCount = 0;

  for (const packTemplate of pack.templates) {
    const existingIndex = indexById.get(packTemplate.id);
    if (existingIndex !== undefined) {
      const existing = next[existingIndex];
      const needsUpdate =
        templateContentSignature(existing) !== templateContentSignature(packTemplate) ||
        !existing.verified ||
        existing.vendorPackId !== pack.id ||
        existing.vendorPackVersion !== pack.version;
      if (!needsUpdate) {
        unchangedCount += 1;
        continue;
      }
      next[existingIndex] = verifiedTemplateFromPack(packTemplate, pack, existing, installedAt);
      updatedCount += 1;
    } else {
      const index = next.length;
      next.push(verifiedTemplateFromPack(packTemplate, pack, undefined, installedAt));
      indexById.set(packTemplate.id, index);
      addedCount += 1;
    }
  }

  return {
    standardTemplates: next,
    installed: { packId: pack.id, version: pack.version, installedAt },
    addedCount,
    updatedCount,
    unchangedCount,
  };
}

function normalizeTemplateArray(rawList: unknown): DeviceTemplate[] | null {
  if (!Array.isArray(rawList)) return null;
  const templates: DeviceTemplate[] = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object') return null;
    const template = item as Partial<DeviceTemplate>;
    if (
      typeof template.id !== 'string' ||
      !template.id ||
      typeof template.model !== 'string' ||
      typeof template.manufacturer !== 'string' ||
      typeof template.category !== 'string' ||
      !Array.isArray(template.inputs) ||
      !Array.isArray(template.outputs)
    ) {
      return null;
    }
    templates.push(cloneJson(template as DeviceTemplate));
  }
  return templates;
}

/** Validates and normalizes a team library snapshot from a sync payload. Returns null if malformed. */
export function normalizeTeamLibrarySnapshot(raw: unknown): TeamLibrarySnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Partial<TeamLibrarySnapshot>;
  if (!Array.isArray(candidate.templates) || !Array.isArray(candidate.installedPacks)) return null;

  const templates = normalizeTemplateArray(candidate.templates);
  if (!templates) return null;

  let standardTemplates: DeviceTemplate[] | undefined;
  if (candidate.standardTemplates !== undefined) {
    const normalizedStandard = normalizeTemplateArray(candidate.standardTemplates);
    if (!normalizedStandard) return null;
    standardTemplates = normalizedStandard;
  }

  const installedPacks: InstalledVendorPack[] = [];
  for (const item of candidate.installedPacks) {
    if (!item || typeof item !== 'object') return null;
    const record = item as Partial<InstalledVendorPack>;
    if (typeof record.packId !== 'string' || !record.packId || typeof record.version !== 'string') {
      return null;
    }
    installedPacks.push({
      packId: record.packId,
      version: record.version,
      installedAt: typeof record.installedAt === 'string' ? record.installedAt : '',
    });
  }

  return {
    templates,
    ...(standardTemplates !== undefined ? { standardTemplates } : {}),
    installedPacks,
    updatedAt: typeof candidate.updatedAt === 'string' ? candidate.updatedAt : '',
  };
}

function compareTemplateFreshness(local: DeviceTemplate, remote: DeviceTemplate): number {
  const localVersion = getTemplateVersion(local);
  const remoteVersion = getTemplateVersion(remote);
  if (remoteVersion !== localVersion) return remoteVersion - localVersion;

  const localAt = local.templateUpdatedAt || '';
  const remoteAt = remote.templateUpdatedAt || '';
  if (remoteAt !== localAt) return remoteAt > localAt ? 1 : -1;

  const localSig = templateSyncSignature(local);
  const remoteSig = templateSyncSignature(remote);
  if (localSig === remoteSig) return 0;
  return remoteSig > localSig ? 1 : -1;
}

function mergeTemplateHistory(
  local: DeviceTemplate,
  incoming: DeviceTemplate
): DeviceTemplateVersionSnapshot[] {
  // The incoming template won the freshness check, so its snapshots describe the accepted
  // branch. Local-only snapshots fill gaps without overriding the winning branch.
  return dedupeHistory([
    ...(incoming.templateHistory || []),
    ...(local.templateHistory || []),
  ]);
}

function mergeTemplateList(
  localList: DeviceTemplate[],
  remoteList: DeviceTemplate[]
): { templates: DeviceTemplate[]; added: number; updated: number; skipped: number } {
  const nextTemplates = [...localList];
  const indexById = new Map(nextTemplates.map((template, index) => [template.id, index]));
  let added = 0;
  let updated = 0;
  let skipped = 0;

  for (const incoming of remoteList) {
    const existingIndex = indexById.get(incoming.id);
    if (existingIndex === undefined) {
      const normalized: DeviceTemplate = {
        ...cloneJson(incoming),
        templateVersion: getTemplateVersion(incoming),
        templateHistory: dedupeHistory(incoming.templateHistory || []),
      };
      indexById.set(incoming.id, nextTemplates.length);
      nextTemplates.push(normalized);
      added += 1;
      continue;
    }

    const existing = nextTemplates[existingIndex];
    const freshness = compareTemplateFreshness(existing, incoming);
    if (freshness <= 0) {
      skipped += 1;
      continue;
    }

    nextTemplates[existingIndex] = {
      ...cloneJson(incoming),
      templateVersion: getTemplateVersion(incoming),
      templateHistory: mergeTemplateHistory(existing, incoming),
    };
    updated += 1;
  }

  return { templates: nextTemplates, added, updated, skipped };
}

/**
 * Merges team library snapshots. Newer template versions win. Equal versions use the newer
 * edit timestamp, then a stable content tie-break so every peer converges to the same copy.
 * Installed pack records keep the highest pack version. Deletions are not synced.
 */
export function mergeLibrarySnapshots(
  local: TeamLibrarySnapshot,
  remote: TeamLibrarySnapshot
): LibraryMergeResult {
  const customMerged = mergeTemplateList(local.templates, remote.templates);
  const hasStandard =
    local.standardTemplates !== undefined || remote.standardTemplates !== undefined;
  const standardMerged = hasStandard
    ? mergeTemplateList(local.standardTemplates || [], remote.standardTemplates || [])
    : null;
  const addedCount = customMerged.added + (standardMerged?.added || 0);
  const updatedCount = customMerged.updated + (standardMerged?.updated || 0);
  const skippedCount = customMerged.skipped + (standardMerged?.skipped || 0);

  const nextPacks = [...local.installedPacks];
  const packIndex = new Map(nextPacks.map((record, index) => [record.packId, index]));
  const changedPackIds: string[] = [];
  let packsUpdated = 0;
  for (const incoming of remote.installedPacks) {
    const existingIndex = packIndex.get(incoming.packId);
    if (existingIndex === undefined) {
      packIndex.set(incoming.packId, nextPacks.length);
      nextPacks.push({ ...incoming });
      changedPackIds.push(incoming.packId);
      packsUpdated += 1;
      continue;
    }
    const existing = nextPacks[existingIndex];
    const versionDiff = comparePackVersions(incoming.version, existing.version);
    const shouldAdopt =
      versionDiff > 0 ||
      (versionDiff === 0 && (incoming.installedAt || '') > (existing.installedAt || ''));
    if (shouldAdopt) {
      nextPacks[existingIndex] = { ...incoming };
      changedPackIds.push(incoming.packId);
      packsUpdated += 1;
    }
  }
  nextPacks.sort((a, b) => a.packId.localeCompare(b.packId));

  const changed = addedCount > 0 || updatedCount > 0 || packsUpdated > 0;
  if (!changed) {
    return {
      library: local,
      changed: false,
      addedCount,
      updatedCount,
      skippedCount,
      packsUpdated,
      changedPackIds,
    };
  }

  return {
    library: {
      templates: customMerged.templates,
      ...(standardMerged ? { standardTemplates: standardMerged.templates } : {}),
      installedPacks: nextPacks,
      updatedAt:
        (remote.updatedAt || '') > (local.updatedAt || '')
          ? remote.updatedAt
          : local.updatedAt,
    },
    changed: true,
    addedCount,
    updatedCount,
    skippedCount,
    packsUpdated,
    changedPackIds,
  };
}

export function formatLibraryDateTime(value?: string): string {
  if (!value) return 'Never';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
