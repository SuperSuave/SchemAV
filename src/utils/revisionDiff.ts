import {
  CableConnection,
  CanvasSheet,
  LocationGroup,
  PlacedDevice,
  ProjectMetadata,
} from '../types/cad';
import { ProjectSnapshot } from './projectHistory';
import { getFieldTestPlanSummary } from './fieldTestPlan';

export type DiffChangeKind = 'added' | 'removed' | 'moved' | 'changed' | 'unchanged';

export interface ElementDiff<T> {
  id: string;
  label: string;
  kind: DiffChangeKind;
  detail?: string;
  current?: T;
  target?: T;
}

export type DeviceDiff = ElementDiff<PlacedDevice>;
export type CableDiff = ElementDiff<CableConnection>;
export type ZoneDiff = ElementDiff<LocationGroup>;

export interface SheetDiff {
  sheetId: string;
  sheetName: string;
  sheetNumber: string;
  currentSheet?: CanvasSheet;
  targetSheet?: CanvasSheet;
  presence: 'both' | 'current-only' | 'target-only';
  headerChanged: boolean;
  devices: DeviceDiff[];
  cables: CableDiff[];
  zones: ZoneDiff[];
  otherChanges: string[];
  changeCount: number;
  hasChanges: boolean;
}

export interface MetadataChange {
  field: string;
  label: string;
  current: string;
  target: string;
}

export interface RevisionDiffTotals {
  addedDevices: number;
  removedDevices: number;
  movedDevices: number;
  changedDevices: number;
  addedCables: number;
  removedCables: number;
  changedCables: number;
  changedZones: number;
  changedSheets: number;
  metadataChanges: number;
  projectChanges: number;
}

export interface RevisionDiff {
  sheets: SheetDiff[];
  metadataChanges: MetadataChange[];
  projectChanges: MetadataChange[];
  totals: RevisionDiffTotals;
  totalChangeCount: number;
  hasChanges: boolean;
}

function canonicalize(value: unknown): string {
  if (value === undefined) return 'undefined';
  if (value === null) return 'null';
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : 'null';
  }
  if (typeof value === 'string' || typeof value === 'boolean') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalize(item)).join(',')}]`;
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record)
      .filter((key) => record[key] !== undefined)
      .sort();
    return `{${keys
      .map((key) => `${JSON.stringify(key)}:${canonicalize(record[key])}`)
      .join(',')}}`;
  }
  return String(value);
}

function withoutKeys<T extends object>(value: T, keys: string[]): Record<string, unknown> {
  const omitted = new Set(keys);
  const result: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (!omitted.has(key) && entry !== undefined) result[key] = entry;
  }
  return result;
}

function valuesEqual(a: unknown, b: unknown): boolean {
  return canonicalize(a) === canonicalize(b);
}

function deviceLabel(device: PlacedDevice): string {
  return device.deviceTag?.trim() || device.customName?.trim() || device.model || device.id;
}

function cableLabel(cable: CableConnection): string {
  return cable.cableIdTag?.trim() || cable.id;
}

function zoneLabel(zone: LocationGroup): string {
  return zone.name?.trim() || zone.id;
}

function formatSignedPx(value: number): string {
  const rounded = Math.round(value);
  if (rounded > 0) return `+${rounded}`;
  return String(rounded);
}

function describeDeviceChange(
  current: PlacedDevice,
  target: PlacedDevice,
  moved: boolean,
  propertiesChanged: boolean
): string {
  const parts: string[] = [];
  const anyChanged = (keys: Array<keyof PlacedDevice>): boolean =>
    keys.some((key) => !valuesEqual(current[key], target[key]));

  if (anyChanged(['deviceTag', 'customName'])) parts.push('name changed');
  if (anyChanged(['model', 'manufacturer', 'productName', 'modelNumber', 'category'])) {
    parts.push('model changed');
  }
  if (anyChanged(['location'])) parts.push('location changed');
  if (anyChanged(['inputs', 'outputs'])) parts.push('ports changed');
  if (anyChanged(['hostname', 'ipAddress'])) parts.push('network changed');
  if (moved) {
    parts.push(
      `moved (${formatSignedPx(target.x - current.x)}, ${formatSignedPx(target.y - current.y)}) px`
    );
  }

  const covered = new Set<string>([
    'deviceTag',
    'customName',
    'model',
    'manufacturer',
    'productName',
    'modelNumber',
    'category',
    'location',
    'inputs',
    'outputs',
    'hostname',
    'ipAddress',
    'x',
    'y',
  ]);
  const otherChanged =
    canonicalize(withoutKeys(current, [...covered])) !==
    canonicalize(withoutKeys(target, [...covered]));
  if (otherChanged) parts.push('other details changed');
  if (parts.length === 0 && propertiesChanged) parts.push('properties changed');
  return parts.join('; ');
}

function describeCableChange(current: CableConnection, target: CableConnection): string {
  const parts: string[] = [];
  const anyChanged = (keys: Array<keyof CableConnection>): boolean =>
    keys.some((key) => !valuesEqual(current[key], target[key]));

  if (
    anyChanged([
      'fromDeviceId',
      'fromPortId',
      'toDeviceId',
      'toPortId',
      'fromSheetId',
      'toSheetId',
      'isCrossSheet',
      'fromTerminalPoint',
      'toTerminalPoint',
    ])
  ) {
    parts.push('connections changed');
  }
  if (anyChanged(['cableIdTag'])) parts.push('cable ID changed');
  if (
    anyChanged([
      'signalCategory',
      'cableType',
      'cableModelId',
      'cableModelName',
      'cableManufacturer',
      'cablePartNumber',
    ])
  ) {
    parts.push('cable type changed');
  }
  if (anyChanged(['lineStyle', 'waypoints'])) parts.push('route changed');
  if (anyChanged(['color', 'isCustomColor'])) parts.push('color changed');
  if (
    anyChanged([
      'lengthMeters',
      'lengthUnit',
      'lengthSource',
      'lengthEstimate',
    ])
  ) {
    parts.push('length changed');
  }
  if (anyChanged(['fromTerminationDetailId', 'toTerminationDetailId', 'notes'])) {
    parts.push('details changed');
  }
  if (anyChanged(['commissioning'])) parts.push('commissioning changed');
  return parts.length > 0 ? parts.join('; ') : 'properties changed';
}

function buildDeviceDiffs(
  currentDevices: PlacedDevice[],
  targetDevices: PlacedDevice[],
  currentOnly: boolean,
  targetOnly: boolean
): DeviceDiff[] {
  const currentById = new Map(currentDevices.map((d) => [d.id, d]));
  const targetById = new Map(targetDevices.map((d) => [d.id, d]));
  const orderedIds = [
    ...currentDevices.map((d) => d.id),
    ...targetDevices.map((d) => d.id).filter((id) => !currentById.has(id)),
  ];
  const diffs: DeviceDiff[] = [];

  for (const id of orderedIds) {
    const current = currentById.get(id);
    const target = targetById.get(id);
    const source = target || current;
    if (!source) continue;

    if (targetOnly || (!current && target)) {
      diffs.push({
        id,
        label: deviceLabel(source),
        kind: 'added',
        target,
      });
      continue;
    }
    if (currentOnly || (current && !target)) {
      diffs.push({
        id,
        label: deviceLabel(source),
        kind: 'removed',
        current,
      });
      continue;
    }
    if (!current || !target) continue;

    const moved = Math.abs(current.x - target.x) > 0.01 || Math.abs(current.y - target.y) > 0.01;
    const propertiesChanged =
      canonicalize(withoutKeys(current, ['x', 'y'])) !==
      canonicalize(withoutKeys(target, ['x', 'y']));
    const kind: DiffChangeKind = moved ? 'moved' : propertiesChanged ? 'changed' : 'unchanged';
    const detail =
      kind === 'unchanged' ? undefined : describeDeviceChange(current, target, moved, propertiesChanged);
    diffs.push({
      id,
      label: deviceLabel(target),
      kind,
      detail,
      current,
      target,
    });
  }
  return diffs;
}

function buildCableDiffs(
  currentCables: CableConnection[],
  targetCables: CableConnection[],
  currentOnly: boolean,
  targetOnly: boolean
): CableDiff[] {
  const currentById = new Map(currentCables.map((c) => [c.id, c]));
  const targetById = new Map(targetCables.map((c) => [c.id, c]));
  const orderedIds = [
    ...currentCables.map((c) => c.id),
    ...targetCables.map((c) => c.id).filter((id) => !currentById.has(id)),
  ];
  const diffs: CableDiff[] = [];

  for (const id of orderedIds) {
    const current = currentById.get(id);
    const target = targetById.get(id);
    const source = target || current;
    if (!source) continue;

    if (targetOnly || (!current && target)) {
      diffs.push({
        id,
        label: cableLabel(source),
        kind: 'added',
        target,
      });
      continue;
    }
    if (currentOnly || (current && !target)) {
      diffs.push({
        id,
        label: cableLabel(source),
        kind: 'removed',
        current,
      });
      continue;
    }
    if (!current || !target) continue;

    const changed = !valuesEqual(current, target);
    diffs.push({
      id,
      label: cableLabel(target),
      kind: changed ? 'changed' : 'unchanged',
      detail: changed ? describeCableChange(current, target) : undefined,
      current,
      target,
    });
  }
  return diffs;
}

function buildZoneDiffs(
  currentZones: LocationGroup[],
  targetZones: LocationGroup[],
  currentOnly: boolean,
  targetOnly: boolean
): ZoneDiff[] {
  const currentById = new Map(currentZones.map((z) => [z.id, z]));
  const targetById = new Map(targetZones.map((z) => [z.id, z]));
  const orderedIds = [
    ...currentZones.map((z) => z.id),
    ...targetZones.map((z) => z.id).filter((id) => !currentById.has(id)),
  ];
  const diffs: ZoneDiff[] = [];

  for (const id of orderedIds) {
    const current = currentById.get(id);
    const target = targetById.get(id);
    const source = target || current;
    if (!source) continue;

    if (targetOnly || (!current && target)) {
      diffs.push({
        id,
        label: zoneLabel(source),
        kind: 'added',
        target,
      });
      continue;
    }
    if (currentOnly || (current && !target)) {
      diffs.push({
        id,
        label: zoneLabel(source),
        kind: 'removed',
        current,
      });
      continue;
    }
    if (!current || !target) continue;

    const moved = Math.abs(current.x - target.x) > 0.01 || Math.abs(current.y - target.y) > 0.01;
    const resized =
      Math.abs(current.width - target.width) > 0.01 ||
      Math.abs(current.height - target.height) > 0.01;
    const propsChanged =
      canonicalize(withoutKeys(current, ['x', 'y', 'width', 'height'])) !==
      canonicalize(withoutKeys(target, ['x', 'y', 'width', 'height']));
    const kind: DiffChangeKind = moved ? 'moved' : propsChanged || resized ? 'changed' : 'unchanged';
    const details: string[] = [];
    if (current.name !== target.name) details.push(`renamed from "${current.name}"`);
    if (current.kind !== target.kind) details.push('kind changed');
    if ((current.subtitle || '') !== (target.subtitle || '')) details.push('subtitle changed');
    if (
      current.color !== target.color ||
      current.borderStyle !== target.borderStyle ||
      current.showFill !== target.showFill
    ) {
      details.push('style changed');
    }
    if (current.locked !== target.locked || current.autoAssignOnDrop !== target.autoAssignOnDrop) {
      details.push('behavior changed');
    }
    const handledKeys = [
      'name',
      'kind',
      'subtitle',
      'x',
      'y',
      'width',
      'height',
      'color',
      'borderStyle',
      'showFill',
      'locked',
      'autoAssignOnDrop',
    ];
    if (
      canonicalize(withoutKeys(current, handledKeys)) !==
      canonicalize(withoutKeys(target, handledKeys))
    ) {
      details.push('properties changed');
    }
    if (resized) {
      details.push(
        `resized (${formatSignedPx(target.width - current.width)} × ${formatSignedPx(
          target.height - current.height
        )}) px`
      );
    }
    if (moved) {
      details.push(
        `moved (${formatSignedPx(target.x - current.x)}, ${formatSignedPx(
          target.y - current.y
        )}) px`
      );
    }
    if (details.length === 0 && propsChanged) details.push('properties changed');
    diffs.push({
      id,
      label: zoneLabel(target),
      kind,
      detail: details.length > 0 ? details.join('; ') : undefined,
      current,
      target,
    });
  }
  return diffs;
}

function sheetHeaderChanged(a: CanvasSheet, b: CanvasSheet): boolean {
  return (
    a.name !== b.name ||
    a.sheetNumber !== b.sheetNumber ||
    a.description !== b.description
  );
}

function buildSheetDiff(
  currentSheet: CanvasSheet | undefined,
  targetSheet: CanvasSheet | undefined
): SheetDiff {
  const sheetId = targetSheet?.id || currentSheet?.id || '';
  const displaySheet = targetSheet || currentSheet;
  const presence: SheetDiff['presence'] = !currentSheet
    ? 'target-only'
    : !targetSheet
    ? 'current-only'
    : 'both';
  const currentOnly = presence === 'current-only';
  const targetOnly = presence === 'target-only';

  const devices = buildDeviceDiffs(
    currentSheet?.devices || [],
    targetSheet?.devices || [],
    currentOnly,
    targetOnly
  );
  const cables = buildCableDiffs(
    currentSheet?.cables || [],
    targetSheet?.cables || [],
    currentOnly,
    targetOnly
  );
  const zones = buildZoneDiffs(
    currentSheet?.locationGroups || [],
    targetSheet?.locationGroups || [],
    currentOnly,
    targetOnly
  );

  const headerChanged =
    Boolean(currentSheet && targetSheet) && sheetHeaderChanged(currentSheet!, targetSheet!);
  const annotationsChanged =
    Boolean(currentSheet && targetSheet) &&
    !valuesEqual(currentSheet!.annotations || [], targetSheet!.annotations || []);
  const symbolsChanged =
    Boolean(currentSheet && targetSheet) &&
    !valuesEqual(currentSheet!.symbols || [], targetSheet!.symbols || []);

  const otherChanges: string[] = [];
  if (headerChanged && currentSheet && targetSheet) {
    if (currentSheet.name !== targetSheet.name) {
      otherChanges.push(`Sheet name: "${currentSheet.name}" → "${targetSheet.name}"`);
    }
    if (currentSheet.sheetNumber !== targetSheet.sheetNumber) {
      otherChanges.push(
        `Sheet number: "${currentSheet.sheetNumber}" → "${targetSheet.sheetNumber}"`
      );
    }
    if (currentSheet.description !== targetSheet.description) {
      otherChanges.push(
        `Sheet description: "${currentSheet.description}" → "${targetSheet.description}"`
      );
    }
  }
  if (annotationsChanged && currentSheet && targetSheet) {
    const currentCount = currentSheet.annotations?.length || 0;
    const targetCount = targetSheet.annotations?.length || 0;
    otherChanges.push(
      currentCount === targetCount
        ? 'Annotations edited'
        : `Annotations: ${currentCount} → ${targetCount}`
    );
  }
  if (symbolsChanged && currentSheet && targetSheet) {
    const currentCount = currentSheet.symbols?.length || 0;
    const targetCount = targetSheet.symbols?.length || 0;
    otherChanges.push(
      currentCount === targetCount
        ? 'Symbols edited'
        : `Symbols: ${currentCount} → ${targetCount}`
    );
  }

  const changeCount =
    devices.filter((d) => d.kind !== 'unchanged').length +
    cables.filter((c) => c.kind !== 'unchanged').length +
    zones.filter((z) => z.kind !== 'unchanged').length +
    otherChanges.length;

  return {
    sheetId,
    sheetName: displaySheet?.name || 'Untitled sheet',
    sheetNumber: displaySheet?.sheetNumber || '',
    currentSheet,
    targetSheet,
    presence,
    headerChanged,
    devices,
    cables,
    zones,
    otherChanges,
    changeCount,
    hasChanges: presence !== 'both' || changeCount > 0,
  };
}

function summarizeRevisionHistory(metadata: ProjectMetadata): string {
  const entries = metadata.revisions || [];
  if (entries.length === 0) return 'None';
  const latest = entries[entries.length - 1];
  const label = latest.rev?.trim() || latest.description?.trim() || 'Unnamed';
  return `${entries.length} ${entries.length === 1 ? 'entry' : 'entries'} · latest ${label}`;
}

function buildMetadataChanges(
  current: ProjectMetadata,
  target: ProjectMetadata
): MetadataChange[] {
  const changes: MetadataChange[] = [];
  const fields: Array<{ field: keyof ProjectMetadata; label: string }> = [
    { field: 'name', label: 'Project name' },
    { field: 'client', label: 'Client' },
    { field: 'location', label: 'Location' },
    { field: 'engineer', label: 'Engineer' },
    { field: 'company', label: 'Company' },
    { field: 'revision', label: 'Revision' },
    { field: 'date', label: 'Date' },
    { field: 'notes', label: 'Notes' },
  ];

  for (const { field, label } of fields) {
    const currentValue = String(current[field] ?? '');
    const targetValue = String(target[field] ?? '');
    if (currentValue !== targetValue) {
      changes.push({ field, label, current: currentValue, target: targetValue });
    }
  }

  if (!valuesEqual(current.revisions || [], target.revisions || [])) {
    changes.push({
      field: 'revisions',
      label: 'Revision history',
      current: summarizeRevisionHistory(current),
      target: summarizeRevisionHistory(target),
    });
  }
  return changes;
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

function describeSignOff(signOff: ProjectMetadata['signOff']): string {
  if (!signOff) return 'Not set';
  if (!signOff.signed) return 'Not signed';
  return signOff.signee ? `Signed by ${signOff.signee}` : 'Signed';
}

function describeCommissioningSignOff(
  signOff: ProjectMetadata['commissioningSignOff']
): string {
  if (!signOff) return 'Not set';
  const parts: string[] = [];
  if (signOff.acceptanceStatus) parts.push(signOff.acceptanceStatus);
  if (signOff.leadTechnician) parts.push(`Lead: ${signOff.leadTechnician}`);
  if (signOff.clientRepresentative) parts.push(`Client: ${signOff.clientRepresentative}`);
  if (signOff.commissioningDate) parts.push(signOff.commissioningDate);
  if (signOff.generalNotes) parts.push('Notes added');
  return parts.length > 0 ? parts.join(' · ') : 'Configured';
}

function describePhysicalLayout(layout: ProjectMetadata['physicalLayout']): string {
  if (!layout) return 'Not set';
  const parts = [
    `${plural(layout.nodes?.length || 0, 'location')}`,
    `${plural(layout.links?.length || 0, 'route')}`,
  ];
  if (layout.settings) {
    parts.push(`${layout.settings.slackPercent}% slack`);
  }
  return parts.join(' · ');
}

function describePreflight(preflight: ProjectMetadata['preflight']): string {
  if (!preflight) return 'No exceptions';
  const disabledCount = Object.keys(preflight.disabledRules || {}).length;
  return disabledCount > 0 ? plural(disabledCount, 'disabled rule') : 'No exceptions';
}

function describeFieldTestPlan(plan: ProjectMetadata['fieldTestPlan']): string {
  if (!plan) return 'Not set';
  const summary = getFieldTestPlanSummary(plan);
  const parts: string[] = [];
  if (summary.totalTests > 0) {
    parts.push(
      `${plural(summary.totalTests, 'test')} (${summary.passed} passed${
        summary.failed > 0 ? `, ${summary.failed} failed` : ''
      })`
    );
  }
  if (summary.totalPunch > 0) {
    parts.push(
      `${plural(summary.activePunch, 'open punch item')}${
        summary.resolvedPunch > 0 ? `, ${summary.resolvedPunch} resolved` : ''
      }`
    );
  }
  return parts.length > 0 ? parts.join(' · ') : 'Empty plan';
}

function describeBomEstimating(bom: ProjectMetadata['bomEstimating']): string {
  if (!bom) return 'Default';
  const parts: string[] = [];
  if (bom.currency) parts.push(bom.currency);
  if (bom.revisionSnapshots?.length) {
    parts.push(plural(bom.revisionSnapshots.length, 'saved estimate'));
  }
  if (bom.extraItems?.length) parts.push(plural(bom.extraItems.length, 'extra item'));
  const priceCount =
    Object.keys(bom.equipmentPrices || {}).length + Object.keys(bom.cablePrices || {}).length;
  if (priceCount > 0) parts.push(plural(priceCount, 'price'));
  return parts.length > 0 ? parts.join(' · ') : 'Configured';
}

function humanizeFieldKey(key: string): string {
  const spaced = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ');
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function describeUnknownValue(value: unknown): string {
  if (value === undefined || value === null) return 'Not set';
  if (Array.isArray(value)) return `${plural(value.length, 'item')}`;
  if (typeof value === 'object') return 'Configured';
  return String(value);
}

function sheetReference(sheetId: string, sheets: CanvasSheet[]): string {
  const sheet = sheets.find((entry) => entry.id === sheetId);
  if (!sheet) return sheetId || 'None';
  const number = sheet.sheetNumber ? `${sheet.sheetNumber} — ` : '';
  return `${number}${sheet.name}`;
}

function buildProjectChanges(
  current: ProjectSnapshot,
  target: ProjectSnapshot
): MetadataChange[] {
  const changes: MetadataChange[] = [];
  const addComplexChange = (
    field: string,
    label: string,
    currentValue: unknown,
    targetValue: unknown,
    currentSummary: string,
    targetSummary: string
  ): void => {
    if (valuesEqual(currentValue, targetValue)) return;
    changes.push({
      field,
      label,
      current: currentSummary,
      target:
        currentSummary === targetSummary ? `${targetSummary} (edited)` : targetSummary,
    });
  };

  addComplexChange(
    'signOff',
    'Project sign-off',
    current.metadata.signOff,
    target.metadata.signOff,
    describeSignOff(current.metadata.signOff),
    describeSignOff(target.metadata.signOff)
  );
  addComplexChange(
    'commissioningSignOff',
    'Commissioning sign-off',
    current.metadata.commissioningSignOff,
    target.metadata.commissioningSignOff,
    describeCommissioningSignOff(current.metadata.commissioningSignOff),
    describeCommissioningSignOff(target.metadata.commissioningSignOff)
  );
  addComplexChange(
    'fieldTestPlan',
    'Field test plan & punch list',
    current.metadata.fieldTestPlan,
    target.metadata.fieldTestPlan,
    describeFieldTestPlan(current.metadata.fieldTestPlan),
    describeFieldTestPlan(target.metadata.fieldTestPlan)
  );
  addComplexChange(
    'physicalLayout',
    'Location map and length settings',
    current.metadata.physicalLayout,
    target.metadata.physicalLayout,
    describePhysicalLayout(current.metadata.physicalLayout),
    describePhysicalLayout(target.metadata.physicalLayout)
  );
  addComplexChange(
    'preflight',
    'Preflight exceptions',
    current.metadata.preflight,
    target.metadata.preflight,
    describePreflight(current.metadata.preflight),
    describePreflight(target.metadata.preflight)
  );
  addComplexChange(
    'bomEstimating',
    'BOM estimating settings',
    current.metadata.bomEstimating,
    target.metadata.bomEstimating,
    describeBomEstimating(current.metadata.bomEstimating),
    describeBomEstimating(target.metadata.bomEstimating)
  );

  const currentSheets = current.sheets || [];
  const targetSheets = target.sheets || [];
  if ((current.activeSheetId || '') !== (target.activeSheetId || '')) {
    changes.push({
      field: 'activeSheetId',
      label: 'Active sheet',
      current: sheetReference(current.activeSheetId, currentSheets),
      target: sheetReference(target.activeSheetId, targetSheets),
    });
  }

  const currentIds = currentSheets.map((sheet) => sheet.id);
  const targetIds = targetSheets.map((sheet) => sheet.id);
  const sameSheetSet =
    currentIds.length === targetIds.length &&
    currentIds.every((id) => targetIds.includes(id)) &&
    targetIds.every((id) => currentIds.includes(id));
  if (sameSheetSet && currentIds.some((id, index) => id !== targetIds[index])) {
    changes.push({
      field: 'sheetOrder',
      label: 'Sheet order',
      current: currentSheets.map((sheet) => sheet.sheetNumber || sheet.name).join(' → '),
      target: targetSheets.map((sheet) => sheet.sheetNumber || sheet.name).join(' → '),
    });
  }

  const knownKeys = new Set<string>([
    'id',
    'name',
    'client',
    'location',
    'engineer',
    'company',
    'revision',
    'date',
    'notes',
    'revisions',
    'signOff',
    'commissioningSignOff',
    'fieldTestPlan',
    'physicalLayout',
    'preflight',
    'bomEstimating',
    'metadataUpdatedAt',
  ]);
  const currentRecord = current.metadata as unknown as Record<string, unknown>;
  const targetRecord = target.metadata as unknown as Record<string, unknown>;
  const extraKeys = Array.from(
    new Set([...Object.keys(currentRecord), ...Object.keys(targetRecord)])
  )
    .filter((key) => !knownKeys.has(key))
    .sort();
  for (const key of extraKeys) {
    if (valuesEqual(currentRecord[key], targetRecord[key])) continue;
    changes.push({
      field: key,
      label: humanizeFieldKey(key),
      current: describeUnknownValue(currentRecord[key]),
      target: describeUnknownValue(targetRecord[key]),
    });
  }

  return changes;
}

/**
 * Compares the current project snapshot with a checkpoint snapshot (the restore target).
 * - added: present only in the checkpoint and would be added by restore
 * - removed: present only in the current project and would be removed by restore
 * - moved / changed: present in both snapshots with differences
 */
export function compareProjectRevisions(
  current: ProjectSnapshot,
  target: ProjectSnapshot
): RevisionDiff {
  const currentSheets = current.sheets || [];
  const targetSheets = target.sheets || [];
  const currentById = new Map(currentSheets.map((sheet) => [sheet.id, sheet]));
  const targetById = new Map(targetSheets.map((sheet) => [sheet.id, sheet]));
  const orderedSheetIds = [
    ...currentSheets.map((sheet) => sheet.id),
    ...targetSheets.map((sheet) => sheet.id).filter((id) => !currentById.has(id)),
  ];

  const sheets = orderedSheetIds.map((sheetId) =>
    buildSheetDiff(currentById.get(sheetId), targetById.get(sheetId))
  );
  const metadataChanges = buildMetadataChanges(current.metadata, target.metadata);
  const projectChanges = buildProjectChanges(current, target);

  const totals: RevisionDiffTotals = {
    addedDevices: 0,
    removedDevices: 0,
    movedDevices: 0,
    changedDevices: 0,
    addedCables: 0,
    removedCables: 0,
    changedCables: 0,
    changedZones: 0,
    changedSheets: sheets.filter((sheet) => sheet.hasChanges).length,
    metadataChanges: metadataChanges.length,
    projectChanges: projectChanges.length,
  };

  for (const sheet of sheets) {
    for (const device of sheet.devices) {
      if (device.kind === 'added') totals.addedDevices++;
      else if (device.kind === 'removed') totals.removedDevices++;
      else if (device.kind === 'moved') totals.movedDevices++;
      else if (device.kind === 'changed') totals.changedDevices++;
    }
    for (const cable of sheet.cables) {
      if (cable.kind === 'added') totals.addedCables++;
      else if (cable.kind === 'removed') totals.removedCables++;
      else if (cable.kind === 'changed') totals.changedCables++;
    }
    totals.changedZones += sheet.zones.filter((zone) => zone.kind !== 'unchanged').length;
  }

  const totalChangeCount =
    totals.addedDevices +
    totals.removedDevices +
    totals.movedDevices +
    totals.changedDevices +
    totals.addedCables +
    totals.removedCables +
    totals.changedCables +
    totals.changedZones +
    totals.metadataChanges +
    totals.projectChanges +
    sheets.reduce((sum, sheet) => sum + sheet.otherChanges.length, 0) +
    sheets.filter((sheet) => sheet.presence !== 'both').length;

  return {
    sheets,
    metadataChanges,
    projectChanges,
    totals,
    totalChangeCount,
    hasChanges: totalChangeCount > 0,
  };
}
