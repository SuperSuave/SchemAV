import {
  CableConnection,
  CanvasSheet,
  CanvasSymbol,
  LocationGroup,
  PlacedDevice,
  ProjectMetadata,
  RevisionEntry,
} from '../types/cad';
import {
  mergeCableCommissioningRecords,
  mergeDeviceCommissioningRecords,
} from './commissioning';
import { mergeAnnotationLists } from './review';
import { mergeFieldTestPlans } from './fieldTestPlan';

export interface ProjectBundle {
  version?: string;
  exportedAt?: string;
  metadata: ProjectMetadata;
  sheets: CanvasSheet[];
}

export type ParseBundleResult =
  | { ok: true; bundle: ProjectBundle }
  | { ok: false; error: string };

export type ExistingSheetMergeAction =
  | 'merge-additive'
  | 'use-incoming'
  | 'merge-annotations-only'
  | 'keep-current';

export type NewSheetMergeAction = 'add-sheet' | 'skip';

export type SheetMergeAction = ExistingSheetMergeAction | NewSheetMergeAction;

export interface SheetMergeDiff {
  incomingSheetId: string;
  incomingSheetName: string;
  incomingSheetNumber: string;
  matchedCurrentSheetId: string | null;
  matchedCurrentSheetName: string | null;
  matchedCurrentSheetNumber: string | null;
  matchType: 'id' | 'sheetNumber' | 'none';
  status: 'new' | 'modified' | 'unchanged';
  devicesAdded: number;
  devicesUpdated: number;
  devicesOnlyInCurrent: number;
  cablesAdded: number;
  cablesUpdated: number;
  cablesOnlyInCurrent: number;
  symbolsAdded: number;
  symbolsUpdated: number;
  annotationsAdded: number;
  annotationsUpdated: number;
  sheetMetaChanged: boolean;
  defaultAction: SheetMergeAction;
}

export interface MetadataMergeDiff {
  titleBlockFieldsChanged: string[];
  newRevisions: RevisionEntry[];
  incomingHasSignOffChange: boolean;
  incomingSignOffSigned: boolean;
  incomingSignOffSignee: string;
}

export interface ProjectMergeAnalysis {
  sheetDiffs: SheetMergeDiff[];
  metadataDiff: MetadataMergeDiff;
  hasAnyChanges: boolean;
  defaultSheetActions: Record<string, SheetMergeAction>;
  defaultMergeRevisions: boolean;
  defaultUpdateTitleBlock: boolean;
  defaultAdoptSignOff: boolean;
}

export interface ProjectMergePlan {
  sheetActions: Record<string, SheetMergeAction>;
  mergeRevisions: boolean;
  updateTitleBlock: boolean;
  adoptSignOff: boolean;
}

export interface MergeResultSummary {
  sheetsAdded: number;
  sheetsMerged: number;
  sheetsReplaced: number;
  sheetsCommentsOnly: number;
  sheetsSkipped: number;
  devicesAdded: number;
  devicesUpdated: number;
  cablesAdded: number;
  cablesUpdated: number;
  symbolsAdded: number;
  annotationsAdded: number;
  annotationsUpdated: number;
  revisionsAdded: number;
  titleBlockUpdated: boolean;
  signOffUpdated: boolean;
  fieldTestPlanUpdated: boolean;
}

export interface ProjectMergeResult {
  sheets: CanvasSheet[];
  metadata: ProjectMetadata;
  summary: MergeResultSummary;
}

function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value));
}

function getSignOffVersion(signOff?: ProjectMetadata['signOff']): string {
  return signOff?.updatedAt || signOff?.signedAt || '';
}

/**
 * Resolves approve/revoke conflicts using the explicit sign-off timestamp.
 * Legacy snapshots without updatedAt keep the conservative signed-wins rule.
 */
function shouldAdoptIncomingSignOff(
  current: ProjectMetadata,
  incoming: ProjectMetadata
): boolean {
  const cur = current.signOff;
  const inc = incoming.signOff;
  if (!inc) return false;

  const curSigned = Boolean(cur?.signed);
  const incSigned = Boolean(inc.signed);
  const curSignee = cur?.signee || current.engineer || '';
  const incSignee = inc.signee || incoming.engineer || '';
  const changed = incSigned !== curSigned || (incSigned && incSignee !== curSignee);
  if (!changed) return false;

  const curVersion = getSignOffVersion(cur);
  const incVersion = getSignOffVersion(inc);
  if (curVersion && incVersion) {
    if (curVersion !== incVersion) return incVersion > curVersion;
    return !curSigned && incSigned;
  }
  if (incVersion && !curVersion) return true;
  if (curVersion && !incVersion) return false;
  return !curSigned && incSigned;
}

function bumpSignOffVersion(version: string): string {
  const parsed = Date.parse(version);
  if (!Number.isNaN(parsed)) return new Date(parsed + 1).toISOString();
  return `${version}.1`;
}

function countOpenReviewItems(sheets: CanvasSheet[]): number {
  let openCount = 0;
  for (const sheet of sheets) {
    for (const annotation of sheet.annotations || []) {
      if (annotation.status === 'open') openCount += 1;
    }
  }
  return openCount;
}

function stableEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function normalizeSheetNumber(value: string | undefined): string {
  return (value || '').trim().toUpperCase();
}

function normalizeSheet(raw: CanvasSheet): CanvasSheet {
  return {
    ...deepClone(raw),
    name: typeof raw.name === 'string' ? raw.name : 'Untitled Sheet',
    sheetNumber: typeof raw.sheetNumber === 'string' ? raw.sheetNumber : '',
    description: typeof raw.description === 'string' ? raw.description : '',
    devices: Array.isArray(raw.devices) ? deepClone(raw.devices) : [],
    cables: Array.isArray(raw.cables) ? deepClone(raw.cables) : [],
    annotations: Array.isArray(raw.annotations) ? deepClone(raw.annotations) : [],
    symbols: Array.isArray(raw.symbols) ? deepClone(raw.symbols) : [],
    locationGroups: Array.isArray(raw.locationGroups) ? deepClone(raw.locationGroups) : [],
  };
}

export function parseProjectBundle(rawJson: string): ParseBundleResult {
  const trimmed = rawJson.trim();
  if (!trimmed) {
    return {
      ok: false,
      error: 'The provided JSON is empty. Choose a SchemAV .json file or paste valid project JSON.',
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return {
      ok: false,
      error: 'Unable to parse JSON project file. Please verify the file format.',
    };
  }

  if (!parsed || typeof parsed !== 'object') {
    return {
      ok: false,
      error: 'Invalid project file: expected a JSON object containing sheets and metadata.',
    };
  }

  const candidate = parsed as Record<string, unknown>;
  const validSheets =
    Array.isArray(candidate.sheets) &&
    candidate.sheets.length > 0 &&
    candidate.sheets.every(
      (s: unknown) =>
        s !== null &&
        typeof s === 'object' &&
        typeof (s as CanvasSheet).id === 'string' &&
        (s as CanvasSheet).id.trim().length > 0 &&
        Array.isArray((s as CanvasSheet).devices) &&
        Array.isArray((s as CanvasSheet).cables)
    );

  const validMetadata =
    candidate.metadata !== null &&
    typeof candidate.metadata === 'object' &&
    typeof (candidate.metadata as ProjectMetadata).name === 'string';

  if (!validSheets || !validMetadata) {
    return {
      ok: false,
      error:
        'Invalid project file schema: expected a non-empty sheets array (with devices and cables) and valid project metadata.',
    };
  }

  const rawMeta = candidate.metadata as ProjectMetadata;
  const normalizedMeta: ProjectMetadata = {
    ...deepClone(rawMeta),
    revisions: Array.isArray(rawMeta.revisions) ? deepClone(rawMeta.revisions) : [],
  };

  return {
    ok: true,
    bundle: {
      version: typeof candidate.version === 'string' ? candidate.version : undefined,
      exportedAt: typeof candidate.exportedAt === 'string' ? candidate.exportedAt : undefined,
      metadata: normalizedMeta,
      sheets: (candidate.sheets as CanvasSheet[]).map(normalizeSheet),
    },
  };
}

function revisionKey(entry: RevisionEntry): string {
  return `${(entry.rev || '').trim().toLowerCase()}|${(entry.date || '').trim()}|${(entry.description || '').trim().toLowerCase()}`;
}

function compareById<T extends { id: string }>(
  currentItems: T[],
  incomingItems: T[]
): { added: number; updated: number; onlyInCurrent: number } {
  const currentMap = new Map(currentItems.map((item) => [item.id, item]));
  const incomingIds = new Set(incomingItems.map((item) => item.id));

  let added = 0;
  let updated = 0;
  let onlyInCurrent = 0;

  for (const inc of incomingItems) {
    const cur = currentMap.get(inc.id);
    if (!cur) {
      added += 1;
    } else if (!stableEqual(cur, inc)) {
      updated += 1;
    }
  }

  for (const cur of currentItems) {
    if (!incomingIds.has(cur.id)) {
      onlyInCurrent += 1;
    }
  }

  return { added, updated, onlyInCurrent };
}

const TITLE_BLOCK_FIELDS: Array<{ key: keyof ProjectMetadata; label: string }> = [
  { key: 'name', label: 'Project Name' },
  { key: 'client', label: 'Client' },
  { key: 'location', label: 'Location' },
  { key: 'engineer', label: 'Engineer' },
  { key: 'company', label: 'Company' },
  { key: 'revision', label: 'Revision' },
  { key: 'notes', label: 'Project Notes' },
];

export function analyzeProjectMerge(
  currentSheets: CanvasSheet[],
  currentMetadata: ProjectMetadata,
  incomingSheets: CanvasSheet[],
  incomingMetadata: ProjectMetadata
): ProjectMergeAnalysis {
  const currentById = new Map(currentSheets.map((s) => [s.id, s]));
  const usedCurrentIds = new Set<string>();
  const sheetDiffs: SheetMergeDiff[] = [];
  const defaultSheetActions: Record<string, SheetMergeAction> = {};

  for (const rawInc of incomingSheets) {
    const inc = normalizeSheet(rawInc);
    let matched: CanvasSheet | undefined = currentById.get(inc.id);
    let matchType: SheetMergeDiff['matchType'] = matched ? 'id' : 'none';

    if (!matched) {
      const normNum = normalizeSheetNumber(inc.sheetNumber);
      if (normNum) {
        const byNum = currentSheets.find(
          (s) => !usedCurrentIds.has(s.id) && normalizeSheetNumber(s.sheetNumber) === normNum
        );
        if (byNum) {
          matched = byNum;
          matchType = 'sheetNumber';
        }
      }
    }

    if (matched) {
      usedCurrentIds.add(matched.id);
      const cur = normalizeSheet(matched);
      const devDiff = compareById(cur.devices, inc.devices);
      const cabDiff = compareById(cur.cables, inc.cables);
      const symDiff = compareById(cur.symbols || [], inc.symbols || []);
      const locDiff = compareById(cur.locationGroups || [], inc.locationGroups || []);
      const annMerge = mergeAnnotationLists(cur.annotations, inc.annotations);
      const annDiff = { added: annMerge.added, updated: annMerge.updated };
      const sheetMetaChanged =
        cur.name !== inc.name ||
        cur.sheetNumber !== inc.sheetNumber ||
        cur.description !== inc.description;

      const hasSchematicChanges =
        devDiff.added > 0 ||
        devDiff.updated > 0 ||
        cabDiff.added > 0 ||
        cabDiff.updated > 0 ||
        symDiff.added > 0 ||
        symDiff.updated > 0 ||
        locDiff.added > 0 ||
        locDiff.updated > 0 ||
        sheetMetaChanged;

      const hasIncomingChanges =
        hasSchematicChanges || annDiff.added > 0 || annDiff.updated > 0;

      const hasRemovalsOnly =
        !hasIncomingChanges &&
        (devDiff.onlyInCurrent > 0 ||
          cabDiff.onlyInCurrent > 0 ||
          symDiff.onlyInCurrent > 0 ||
          locDiff.onlyInCurrent > 0);

      const status: SheetMergeDiff['status'] =
        hasIncomingChanges || hasRemovalsOnly ? 'modified' : 'unchanged';

      let defaultAction: SheetMergeAction = 'keep-current';
      if (status === 'modified') {
        if (!hasSchematicChanges && (annDiff.added > 0 || annDiff.updated > 0)) {
          defaultAction = 'merge-annotations-only';
        } else if (hasSchematicChanges) {
          defaultAction = 'merge-additive';
        } else {
          // Incoming only lacks items that exist locally — default to keeping mine
          defaultAction = 'keep-current';
        }
      }

      sheetDiffs.push({
        incomingSheetId: inc.id,
        incomingSheetName: inc.name,
        incomingSheetNumber: inc.sheetNumber,
        matchedCurrentSheetId: cur.id,
        matchedCurrentSheetName: cur.name,
        matchedCurrentSheetNumber: cur.sheetNumber,
        matchType,
        status,
        devicesAdded: devDiff.added,
        devicesUpdated: devDiff.updated,
        devicesOnlyInCurrent: devDiff.onlyInCurrent,
        cablesAdded: cabDiff.added,
        cablesUpdated: cabDiff.updated,
        cablesOnlyInCurrent: cabDiff.onlyInCurrent,
        symbolsAdded: symDiff.added,
        symbolsUpdated: symDiff.updated,
        annotationsAdded: annDiff.added,
        annotationsUpdated: annDiff.updated,
        sheetMetaChanged,
        defaultAction,
      });
      defaultSheetActions[inc.id] = defaultAction;
    } else {
      sheetDiffs.push({
        incomingSheetId: inc.id,
        incomingSheetName: inc.name,
        incomingSheetNumber: inc.sheetNumber,
        matchedCurrentSheetId: null,
        matchedCurrentSheetName: null,
        matchedCurrentSheetNumber: null,
        matchType: 'none',
        status: 'new',
        devicesAdded: inc.devices.length,
        devicesUpdated: 0,
        devicesOnlyInCurrent: 0,
        cablesAdded: inc.cables.length,
        cablesUpdated: 0,
        cablesOnlyInCurrent: 0,
        symbolsAdded: (inc.symbols || []).length,
        symbolsUpdated: 0,
        annotationsAdded: inc.annotations.length,
        annotationsUpdated: 0,
        sheetMetaChanged: false,
        defaultAction: 'add-sheet',
      });
      defaultSheetActions[inc.id] = 'add-sheet';
    }
  }

  const titleBlockFieldsChanged: string[] = [];
  for (const field of TITLE_BLOCK_FIELDS) {
    const curVal = String(currentMetadata[field.key] ?? '').trim();
    const incVal = String(incomingMetadata[field.key] ?? '').trim();
    if (incVal !== curVal) {
      titleBlockFieldsChanged.push(field.label);
    }
  }

  const currentRevIds = new Set((currentMetadata.revisions || []).map((r) => r.id));
  const currentRevKeys = new Set((currentMetadata.revisions || []).map(revisionKey));
  const newRevisions = (incomingMetadata.revisions || []).filter(
    (rev) => !currentRevIds.has(rev.id) && !currentRevKeys.has(revisionKey(rev))
  );

  const curSigned = Boolean(currentMetadata.signOff?.signed);
  const incSigned = Boolean(incomingMetadata.signOff?.signed);
  const curSignee = currentMetadata.signOff?.signee || currentMetadata.engineer || '';
  const incSignee = incomingMetadata.signOff?.signee || incomingMetadata.engineer || '';
  const incomingHasSignOffChange =
    incSigned !== curSigned || (incSigned && incSignee !== curSignee);

  const metadataDiff: MetadataMergeDiff = {
    titleBlockFieldsChanged,
    newRevisions,
    incomingHasSignOffChange,
    incomingSignOffSigned: incSigned,
    incomingSignOffSignee: incSignee,
  };

  const hasAnyChanges =
    sheetDiffs.some((d) => d.status !== 'unchanged') ||
    titleBlockFieldsChanged.length > 0 ||
    newRevisions.length > 0 ||
    incomingHasSignOffChange;

  return {
    sheetDiffs,
    metadataDiff,
    hasAnyChanges,
    defaultSheetActions,
    defaultMergeRevisions: newRevisions.length > 0,
    defaultUpdateTitleBlock: false,
    defaultAdoptSignOff: shouldAdoptIncomingSignOff(currentMetadata, incomingMetadata),
  };
}

function remapCableSheetRefs(
  cable: CableConnection,
  sheetIdRemap: Map<string, string>
): CableConnection {
  const next = deepClone(cable);
  if (next.fromSheetId && sheetIdRemap.has(next.fromSheetId)) {
    next.fromSheetId = sheetIdRemap.get(next.fromSheetId);
  }
  if (next.toSheetId && sheetIdRemap.has(next.toSheetId)) {
    next.toSheetId = sheetIdRemap.get(next.toSheetId);
  }
  return next;
}

function mergeDeviceRecord(current: PlacedDevice, incoming: PlacedDevice): PlacedDevice {
  const next = deepClone(incoming);
  // Preserve existing field commissioning record if incoming lacks one;
  // otherwise keep the newer record and union offline evidence attachments.
  if (!next.commissioning && current.commissioning) {
    next.commissioning = deepClone(current.commissioning);
  } else if (next.commissioning && current.commissioning) {
    next.commissioning = mergeDeviceCommissioningRecords(current.commissioning, next.commissioning);
  }
  return next;
}

function mergeCableRecord(current: CableConnection, incoming: CableConnection): CableConnection {
  const next = deepClone(incoming);
  if (!next.commissioning && current.commissioning) {
    next.commissioning = deepClone(current.commissioning);
  } else if (next.commissioning && current.commissioning) {
    next.commissioning = mergeCableCommissioningRecords(current.commissioning, next.commissioning);
  }
  return next;
}

export function applyProjectMerge(
  currentSheets: CanvasSheet[],
  currentMetadata: ProjectMetadata,
  incomingSheets: CanvasSheet[],
  incomingMetadata: ProjectMetadata,
  plan: ProjectMergePlan
): ProjectMergeResult {
  const analysis = analyzeProjectMerge(
    currentSheets,
    currentMetadata,
    incomingSheets,
    incomingMetadata
  );

  const nextSheets: CanvasSheet[] = currentSheets.map(normalizeSheet);
  const sheetIndexById = new Map(nextSheets.map((s, idx) => [s.id, idx]));
  const incomingById = new Map(incomingSheets.map((s) => [s.id, normalizeSheet(s)]));

  // Track mapping from incoming sheet ID -> final target sheet ID (for cross-sheet cables & symbol page refs)
  const sheetIdRemap = new Map<string, string>();
  const existingIds = new Set(nextSheets.map((s) => s.id));

  for (const diff of analysis.sheetDiffs) {
    if (diff.matchedCurrentSheetId) {
      sheetIdRemap.set(diff.incomingSheetId, diff.matchedCurrentSheetId);
    } else if (plan.sheetActions[diff.incomingSheetId] === 'add-sheet') {
      let targetId = diff.incomingSheetId;
      if (existingIds.has(targetId)) {
        let suffix = 1;
        while (existingIds.has(`${diff.incomingSheetId}-merged-${suffix}`)) {
          suffix += 1;
        }
        targetId = `${diff.incomingSheetId}-merged-${suffix}`;
      }
      existingIds.add(targetId);
      sheetIdRemap.set(diff.incomingSheetId, targetId);
    }
  }

  const summary: MergeResultSummary = {
    sheetsAdded: 0,
    sheetsMerged: 0,
    sheetsReplaced: 0,
    sheetsCommentsOnly: 0,
    sheetsSkipped: 0,
    devicesAdded: 0,
    devicesUpdated: 0,
    cablesAdded: 0,
    cablesUpdated: 0,
    symbolsAdded: 0,
    annotationsAdded: 0,
    annotationsUpdated: 0,
    revisionsAdded: 0,
    titleBlockUpdated: false,
    signOffUpdated: false,
    fieldTestPlanUpdated: false,
  };

  // First pass: apply devices, symbols, annotations, and sheet additions so all target device IDs exist
  const pendingAdditiveCables: Array<{ targetSheetId: string; incomingCables: CableConnection[] }> =
    [];

  for (const diff of analysis.sheetDiffs) {
    const inc = incomingById.get(diff.incomingSheetId);
    if (!inc) continue;

    const action: SheetMergeAction =
      plan.sheetActions[diff.incomingSheetId] ?? diff.defaultAction;

    if (!diff.matchedCurrentSheetId) {
      if (action === 'add-sheet') {
        const targetId = sheetIdRemap.get(inc.id) || inc.id;
        const clonedSheet: CanvasSheet = {
          ...deepClone(inc),
          id: targetId,
          cables: inc.cables.map((c) => remapCableSheetRefs(c, sheetIdRemap)),
          symbols: (inc.symbols || []).map((sym) => ({
            ...deepClone(sym),
            targetSheetId:
              sym.targetSheetId && sheetIdRemap.has(sym.targetSheetId)
                ? sheetIdRemap.get(sym.targetSheetId)
                : sym.targetSheetId,
          })),
        };
        nextSheets.push(clonedSheet);
        sheetIndexById.set(targetId, nextSheets.length - 1);

        summary.sheetsAdded += 1;
        summary.devicesAdded += clonedSheet.devices.length;
        summary.cablesAdded += clonedSheet.cables.length;
        summary.symbolsAdded += (clonedSheet.symbols || []).length;
        summary.annotationsAdded += clonedSheet.annotations.length;
      } else {
        summary.sheetsSkipped += 1;
      }
      continue;
    }

    const targetIdx = sheetIndexById.get(diff.matchedCurrentSheetId);
    if (targetIdx === undefined) continue;
    const curSheet = nextSheets[targetIdx];

    if (action === 'keep-current' || action === 'skip') {
      summary.sheetsSkipped += 1;
      continue;
    }

    if (action === 'merge-annotations-only') {
      const annMerge = mergeAnnotationLists(curSheet.annotations, inc.annotations);
      nextSheets[targetIdx] = {
        ...curSheet,
        annotations: annMerge.merged,
      };
      summary.sheetsCommentsOnly += 1;
      summary.annotationsAdded += annMerge.added;
      summary.annotationsUpdated += annMerge.updated;
      continue;
    }

    if (action === 'use-incoming') {
      const remappedCables = inc.cables.map((c) => remapCableSheetRefs(c, sheetIdRemap));
      const remappedSymbols = (inc.symbols || []).map((sym) => ({
        ...deepClone(sym),
        targetSheetId:
          sym.targetSheetId && sheetIdRemap.has(sym.targetSheetId)
            ? sheetIdRemap.get(sym.targetSheetId)
            : sym.targetSheetId,
      }));
      nextSheets[targetIdx] = {
        ...deepClone(inc),
        id: curSheet.id,
        cables: remappedCables,
        symbols: remappedSymbols,
      };
      summary.sheetsReplaced += 1;
      summary.devicesAdded += diff.devicesAdded;
      summary.devicesUpdated += diff.devicesUpdated;
      summary.cablesAdded += diff.cablesAdded;
      summary.cablesUpdated += diff.cablesUpdated;
      summary.symbolsAdded += diff.symbolsAdded;
      summary.annotationsAdded += diff.annotationsAdded;
      summary.annotationsUpdated += diff.annotationsUpdated;
      continue;
    }

    // Default / 'merge-additive': keep all local items, add new incoming items, update modified ones
    const mergedDevices = deepClone(curSheet.devices);
    const deviceIndexById = new Map(mergedDevices.map((d, i) => [d.id, i]));

    for (const incDev of inc.devices) {
      const existingDevIdx = deviceIndexById.get(incDev.id);
      if (existingDevIdx === undefined) {
        mergedDevices.push(deepClone(incDev));
        deviceIndexById.set(incDev.id, mergedDevices.length - 1);
        summary.devicesAdded += 1;
      } else if (!stableEqual(mergedDevices[existingDevIdx], incDev)) {
        mergedDevices[existingDevIdx] = mergeDeviceRecord(mergedDevices[existingDevIdx], incDev);
        summary.devicesUpdated += 1;
      }
    }

    const mergedSymbols: CanvasSymbol[] = deepClone(curSheet.symbols || []);
    const symbolIndexById = new Map(mergedSymbols.map((sym, i) => [sym.id, i]));

    for (const incSym of inc.symbols || []) {
      const remappedSym: CanvasSymbol = {
        ...deepClone(incSym),
        targetSheetId:
          incSym.targetSheetId && sheetIdRemap.has(incSym.targetSheetId)
            ? sheetIdRemap.get(incSym.targetSheetId)
            : incSym.targetSheetId,
      };
      const existingSymIdx = symbolIndexById.get(remappedSym.id);
      if (existingSymIdx === undefined) {
        mergedSymbols.push(remappedSym);
        symbolIndexById.set(remappedSym.id, mergedSymbols.length - 1);
        summary.symbolsAdded += 1;
      } else if (!stableEqual(mergedSymbols[existingSymIdx], remappedSym)) {
        mergedSymbols[existingSymIdx] = remappedSym;
      }
    }

    const mergedLocationGroups: LocationGroup[] = deepClone(curSheet.locationGroups || []);
    const locationIndexById = new Map(mergedLocationGroups.map((loc, i) => [loc.id, i]));

    for (const incLoc of inc.locationGroups || []) {
      const clonedLoc = deepClone(incLoc);
      const existingLocIdx = locationIndexById.get(clonedLoc.id);
      if (existingLocIdx === undefined) {
        mergedLocationGroups.push(clonedLoc);
        locationIndexById.set(clonedLoc.id, mergedLocationGroups.length - 1);
      } else if (!stableEqual(mergedLocationGroups[existingLocIdx], clonedLoc)) {
        mergedLocationGroups[existingLocIdx] = clonedLoc;
      }
    }

    const annMerge = mergeAnnotationLists(curSheet.annotations, inc.annotations);
    summary.annotationsAdded += annMerge.added;
    summary.annotationsUpdated += annMerge.updated;

    nextSheets[targetIdx] = {
      ...curSheet,
      devices: mergedDevices,
      symbols: mergedSymbols,
      locationGroups: mergedLocationGroups,
      annotations: annMerge.merged,
    };

    pendingAdditiveCables.push({
      targetSheetId: curSheet.id,
      incomingCables: inc.cables.map((c) => remapCableSheetRefs(c, sheetIdRemap)),
    });
    summary.sheetsMerged += 1;
  }

  // Second pass: merge additive cables now that all project devices exist across all sheets
  const allDeviceIds = new Set(nextSheets.flatMap((s) => s.devices.map((d) => d.id)));

  for (const batch of pendingAdditiveCables) {
    const targetIdx = sheetIndexById.get(batch.targetSheetId);
    if (targetIdx === undefined) continue;
    const sheet = nextSheets[targetIdx];
    const mergedCables = deepClone(sheet.cables);
    const cableIndexById = new Map(mergedCables.map((c, i) => [c.id, i]));

    for (const incCable of batch.incomingCables) {
      // Skip cables whose endpoint devices do not exist anywhere in the merged project
      if (!allDeviceIds.has(incCable.fromDeviceId) || !allDeviceIds.has(incCable.toDeviceId)) {
        continue;
      }

      const existingCableIdx = cableIndexById.get(incCable.id);
      if (existingCableIdx === undefined) {
        mergedCables.push(deepClone(incCable));
        cableIndexById.set(incCable.id, mergedCables.length - 1);
        summary.cablesAdded += 1;
      } else if (!stableEqual(mergedCables[existingCableIdx], incCable)) {
        mergedCables[existingCableIdx] = mergeCableRecord(mergedCables[existingCableIdx], incCable);
        summary.cablesUpdated += 1;
      }
    }

    nextSheets[targetIdx] = {
      ...sheet,
      cables: mergedCables,
    };
  }

  // Merge project metadata
  const nextMetadata: ProjectMetadata = deepClone(currentMetadata);
  if (!Array.isArray(nextMetadata.revisions)) {
    nextMetadata.revisions = [];
  }

  if (plan.updateTitleBlock && analysis.metadataDiff.titleBlockFieldsChanged.length > 0) {
    nextMetadata.name = incomingMetadata.name || nextMetadata.name;
    nextMetadata.client = incomingMetadata.client ?? nextMetadata.client;
    nextMetadata.location = incomingMetadata.location ?? nextMetadata.location;
    nextMetadata.engineer = incomingMetadata.engineer ?? nextMetadata.engineer;
    nextMetadata.company = incomingMetadata.company ?? nextMetadata.company;
    nextMetadata.revision = incomingMetadata.revision ?? nextMetadata.revision;
    nextMetadata.notes = incomingMetadata.notes ?? nextMetadata.notes;
    summary.titleBlockUpdated = true;
  }

  if (plan.mergeRevisions && analysis.metadataDiff.newRevisions.length > 0) {
    nextMetadata.revisions = [
      ...nextMetadata.revisions,
      ...deepClone(analysis.metadataDiff.newRevisions),
    ];
    summary.revisionsAdded = analysis.metadataDiff.newRevisions.length;
  }

  if (plan.adoptSignOff && incomingMetadata.signOff) {
    nextMetadata.signOff = deepClone(incomingMetadata.signOff);
    summary.signOffUpdated = true;
  }

  // Approval requires zero open review items. If a merge preserves local open
  // comments/redlines or adopts a signed snapshot that conflicts with them,
  // invalidate the sign-off with a bumped version so stale signed copies cannot
  // re-approve the project on the next sync.
  if (nextMetadata.signOff?.signed && countOpenReviewItems(nextSheets) > 0) {
    const baseVersion = getSignOffVersion(nextMetadata.signOff);
    nextMetadata.signOff = {
      signed: false,
      signee: '',
      signedAt: undefined,
      updatedAt: baseVersion ? bumpSignOffVersion(baseVersion) : new Date(0).toISOString(),
    };
    summary.signOffUpdated = true;
  }

  // Keep the local Location Map when present; adopt the incoming one only when
  // the local project has no map yet.
  if (!nextMetadata.physicalLayout && incomingMetadata.physicalLayout) {
    nextMetadata.physicalLayout = deepClone(incomingMetadata.physicalLayout);
  }

  // Keep local preflight rule exceptions; adopt incoming exceptions only when
  // the local project has no preflight settings yet.
  if (!nextMetadata.preflight && incomingMetadata.preflight) {
    nextMetadata.preflight = deepClone(incomingMetadata.preflight);
  }

  // Keep local BOM estimating data when present; adopt the incoming estimate
  // only when the local project has none yet.
  if (!nextMetadata.bomEstimating && incomingMetadata.bomEstimating) {
    nextMetadata.bomEstimating = deepClone(incomingMetadata.bomEstimating);
  }

  // Field test plans merge additively: new tests and punch items from either peer are
  // kept, shared records pick the newer edit, and evidence photos are combined.
  const mergedFieldTestPlan = mergeFieldTestPlans(
    nextMetadata.fieldTestPlan,
    incomingMetadata.fieldTestPlan
  );
  if (
    mergedFieldTestPlan &&
    JSON.stringify(mergedFieldTestPlan) !== JSON.stringify(nextMetadata.fieldTestPlan)
  ) {
    nextMetadata.fieldTestPlan = mergedFieldTestPlan;
    summary.fieldTestPlanUpdated = true;
  }

  return {
    sheets: nextSheets,
    metadata: nextMetadata,
    summary,
  };
}
