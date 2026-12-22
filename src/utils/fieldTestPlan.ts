import {
  CanvasSheet,
  CommissioningEvidence,
  FieldTestCategory,
  FieldTestCase,
  FieldTestPlan,
  FieldTestStatus,
  FieldTestTarget,
  FieldTestTargetType,
  PlacedDevice,
  ProjectMetadata,
  PunchListItem,
  PunchItemStatus,
  PunchSeverity,
  SignalCategory,
} from '../types/cad';
import {
  ProjectCableEntry,
  getProjectDevices,
  getUniqueProjectCables,
} from './commissioning';
import { mergeEvidenceLists } from './evidence';

export interface StatusToneMeta {
  label: string;
  textClass: string;
  borderClass: string;
  bgClass: string;
}

export const FIELD_TEST_STATUS_ORDER: FieldTestStatus[] = ['planned', 'passed', 'failed', 'blocked'];

export const FIELD_TEST_STATUS_META: Record<FieldTestStatus, StatusToneMeta> = {
  planned: {
    label: 'Planned',
    textClass: 'text-slate-300',
    borderClass: 'border-slate-500/45',
    bgClass: 'bg-slate-500/15',
  },
  passed: {
    label: 'Passed',
    textClass: 'text-emerald-300',
    borderClass: 'border-emerald-500/45',
    bgClass: 'bg-emerald-500/15',
  },
  failed: {
    label: 'Failed',
    textClass: 'text-rose-300',
    borderClass: 'border-rose-500/45',
    bgClass: 'bg-rose-500/15',
  },
  blocked: {
    label: 'Blocked',
    textClass: 'text-amber-300',
    borderClass: 'border-amber-500/45',
    bgClass: 'bg-amber-500/15',
  },
};

export const FIELD_TEST_CATEGORIES: FieldTestCategory[] = [
  'functional',
  'continuity',
  'signal',
  'audio',
  'display',
  'network',
  'control',
  'power',
  'safety',
  'other',
];

export const FIELD_TEST_CATEGORY_LABELS: Record<FieldTestCategory, string> = {
  functional: 'Functional Check',
  continuity: 'Continuity',
  signal: 'Signal Verification',
  audio: 'Audio',
  display: 'Display / Video',
  network: 'Network / Dante',
  control: 'Control',
  power: 'Power',
  safety: 'Safety',
  other: 'Other',
};

export const PUNCH_STATUS_ORDER: PunchItemStatus[] = ['open', 'in-progress', 'resolved'];

export const PUNCH_STATUS_META: Record<PunchItemStatus, StatusToneMeta> = {
  open: {
    label: 'Open',
    textClass: 'text-rose-300',
    borderClass: 'border-rose-500/45',
    bgClass: 'bg-rose-500/15',
  },
  'in-progress': {
    label: 'In Progress',
    textClass: 'text-sky-300',
    borderClass: 'border-sky-500/45',
    bgClass: 'bg-sky-500/15',
  },
  resolved: {
    label: 'Resolved',
    textClass: 'text-emerald-300',
    borderClass: 'border-emerald-500/45',
    bgClass: 'bg-emerald-500/15',
  },
};

export const PUNCH_SEVERITIES: PunchSeverity[] = ['low', 'medium', 'high', 'critical'];

export const PUNCH_SEVERITY_META: Record<PunchSeverity, StatusToneMeta & { rank: number }> = {
  low: {
    label: 'Low',
    rank: 1,
    textClass: 'text-slate-300',
    borderClass: 'border-slate-500/45',
    bgClass: 'bg-slate-500/15',
  },
  medium: {
    label: 'Medium',
    rank: 2,
    textClass: 'text-amber-300',
    borderClass: 'border-amber-500/45',
    bgClass: 'bg-amber-500/15',
  },
  high: {
    label: 'High',
    rank: 3,
    textClass: 'text-orange-300',
    borderClass: 'border-orange-500/45',
    bgClass: 'bg-orange-500/15',
  },
  critical: {
    label: 'Critical',
    rank: 4,
    textClass: 'text-rose-300',
    borderClass: 'border-rose-500/45',
    bgClass: 'bg-rose-500/15',
  },
};

export interface FieldTestPlanSummary {
  totalTests: number;
  planned: number;
  passed: number;
  failed: number;
  blocked: number;
  completionPercent: number;
  totalPunch: number;
  openPunch: number;
  inProgressPunch: number;
  resolvedPunch: number;
  activePunch: number;
  criticalOpenPunch: number;
  /** Planned, blocked, and failed tests that are not yet passed. */
  incompleteTests: number;
  /** Open / in-progress punch items plus incomplete field tests. */
  blockers: number;
}

export interface AcceptanceReadiness {
  ready: boolean;
  fieldBlockers: number;
  incompleteTests: number;
  plannedTests: number;
  failedTests: number;
  blockedTests: number;
  openPunchItems: number;
  commissioningFaults: number;
  totalBlockers: number;
}

export interface CreateFieldTestInput {
  id?: string;
  title: string;
  description?: string;
  category?: FieldTestCategory;
  target: FieldTestTarget;
  expectedResult?: string;
  status?: FieldTestStatus;
  actualResult?: string;
  testedBy?: string;
  testedAt?: string;
  evidence?: CommissioningEvidence[];
  now?: Date;
}

export type FieldTestCasePatch = Partial<
  Pick<
    FieldTestCase,
    'title' | 'description' | 'category' | 'target' | 'expectedResult' | 'actualResult'
  >
>;

export interface CreatePunchItemInput {
  id?: string;
  title: string;
  description?: string;
  severity?: PunchSeverity;
  target: FieldTestTarget;
  assignedTo?: string;
  dueDate?: string;
  sourceTestId?: string;
  createdBy?: string;
  evidence?: CommissioningEvidence[];
  now?: Date;
}

export type PunchItemPatch = Partial<
  Pick<PunchListItem, 'title' | 'description' | 'severity' | 'target' | 'assignedTo' | 'dueDate'>
>;

let fieldIdSequence = 0;

export function nextFieldId(prefix: 'ft' | 'pi' = 'ft'): string {
  fieldIdSequence = (fieldIdSequence + 1) % 46656;
  return `${prefix}-${Date.now().toString(36)}-${fieldIdSequence.toString(36)}`;
}

function isoNow(now?: Date): string {
  return (now || new Date()).toISOString();
}

function cleanOptionalText(value?: string): string | undefined {
  const trimmed = (value || '').trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function maxTimestamp(...values: Array<string | undefined | null>): string | undefined {
  let latest: string | undefined;
  for (const value of values) {
    if (value && (!latest || value > latest)) latest = value;
  }
  return latest;
}

export function formatFieldDate(value?: string): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  // Use the technician's local calendar date rather than the UTC date.
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function buildEmptyFieldTestPlan(): FieldTestPlan {
  return { tests: [], punchItems: [] };
}

/** Returns a safe, shallow-normalized plan from possibly older or partial metadata. */
export function getFieldTestPlan(
  metadata?: Pick<ProjectMetadata, 'fieldTestPlan'> | null
): FieldTestPlan {
  const raw = metadata?.fieldTestPlan;
  if (!raw || typeof raw !== 'object') return buildEmptyFieldTestPlan();
  return {
    tests: Array.isArray(raw.tests) ? raw.tests : [],
    punchItems: Array.isArray(raw.punchItems) ? raw.punchItems : [],
    ...(typeof raw.updatedAt === 'string' ? { updatedAt: raw.updatedAt } : {}),
  };
}

export function normalizeFieldTarget(target: FieldTestTarget): FieldTestTarget {
  const normalized: FieldTestTarget = {
    sheetId: target.sheetId || '',
    targetType: target.targetType || 'sheet',
  };
  if (normalized.targetType === 'device' || normalized.targetType === 'port') {
    if (target.deviceId) normalized.deviceId = target.deviceId;
  }
  if (normalized.targetType === 'cable' && target.cableId) {
    normalized.cableId = target.cableId;
  }
  if (normalized.targetType === 'port') {
    if (target.portId) normalized.portId = target.portId;
    if (target.portDirection === 'input' || target.portDirection === 'output') {
      normalized.portDirection = target.portDirection;
    }
  }
  const label = cleanOptionalText(target.targetLabel);
  if (label) normalized.targetLabel = label;
  return normalized;
}

export function getFieldTargetKey(target: FieldTestTarget): string {
  const normalized = normalizeFieldTarget(target);
  return [
    normalized.targetType,
    normalized.sheetId,
    normalized.deviceId || '',
    normalized.cableId || '',
    normalized.portDirection || '',
    normalized.portId || '',
  ].join('|');
}

export function getFieldTargetTypeLabel(targetType: FieldTestTargetType): string {
  switch (targetType) {
    case 'sheet':
      return 'Sheet';
    case 'device':
      return 'Device';
    case 'cable':
      return 'Cable';
    case 'port':
      return 'Port';
  }
}

function getDeviceLabel(device?: PlacedDevice | null): string | undefined {
  if (!device) return undefined;
  return device.deviceTag || device.customName || device.model || undefined;
}

function findSheetForTarget(target: FieldTestTarget, sheets: CanvasSheet[]): CanvasSheet | undefined {
  const direct = sheets.find((sheet) => sheet.id === target.sheetId);
  if (target.targetType === 'sheet') return direct;
  if (target.targetType === 'device' || target.targetType === 'port') {
    const owner = sheets.find((sheet) =>
      sheet.devices.some((device) => device.id === target.deviceId)
    );
    return owner || direct;
  }
  if (target.targetType === 'cable') {
    const owner = sheets.find((sheet) =>
      sheet.cables.some((cable) => cable.id === target.cableId)
    );
    return owner || direct;
  }
  return direct;
}

export function resolveFieldTargetSheet(
  target: FieldTestTarget,
  sheets: CanvasSheet[]
): CanvasSheet | undefined {
  return findSheetForTarget(normalizeFieldTarget(target), sheets);
}

export function resolveFieldTargetSheetLabel(
  target: FieldTestTarget,
  sheets: CanvasSheet[]
): string {
  const sheet = findSheetForTarget(normalizeFieldTarget(target), sheets);
  if (!sheet) return '—';
  return sheet.sheetNumber || sheet.name || '—';
}

export function resolveFieldTargetLabel(
  target: FieldTestTarget,
  sheets: CanvasSheet[]
): string {
  const normalized = normalizeFieldTarget(target);
  const sheet = findSheetForTarget(normalized, sheets);

  if (normalized.targetType === 'sheet') {
    return sheet ? sheet.sheetNumber || sheet.name || 'Sheet' : 'Removed sheet';
  }

  if (normalized.targetType === 'device') {
    const device = sheet?.devices.find((item) => item.id === normalized.deviceId);
    return getDeviceLabel(device) || 'Removed device';
  }

  if (normalized.targetType === 'port') {
    const device = sheet?.devices.find((item) => item.id === normalized.deviceId);
    const deviceLabel = getDeviceLabel(device);
    if (!device || !deviceLabel) return 'Removed device';
    const port = [...device.inputs, ...device.outputs].find(
      (item) => item.id === normalized.portId
    );
    if (!port) return `${deviceLabel} · Removed port`;
    const direction = normalized.portDirection || port.direction;
    const dirLabel =
      direction === 'output' ? 'OUT' : direction === 'input' ? 'IN' : 'I/O';
    return `${deviceLabel} · ${dirLabel} ${port.name}`;
  }

  const cable = sheet?.cables.find((item) => item.id === normalized.cableId);
  if (!cable) return 'Removed cable';
  const fromDevice = sheet?.devices.find((item) => item.id === cable.fromDeviceId);
  const toDevice = sheet?.devices.find((item) => item.id === cable.toDeviceId);
  const fromTag = getDeviceLabel(fromDevice);
  const toTag = getDeviceLabel(toDevice);
  const cableLabel = cable.cableIdTag || 'Cable';
  if (fromTag && toTag) return `${cableLabel} (${fromTag} → ${toTag})`;
  return cableLabel;
}

export function createFieldTestCase(input: CreateFieldTestInput): FieldTestCase {
  const stamp = isoNow(input.now);
  const evidence = input.evidence?.length ? input.evidence.map((item) => ({ ...item })) : undefined;
  return {
    id: input.id || nextFieldId('ft'),
    title: input.title.trim() || 'Untitled field test',
    description: cleanOptionalText(input.description),
    category: input.category || 'functional',
    target: normalizeFieldTarget(input.target),
    status: input.status || 'planned',
    expectedResult: cleanOptionalText(input.expectedResult),
    actualResult: cleanOptionalText(input.actualResult),
    testedBy: cleanOptionalText(input.testedBy),
    testedAt: input.testedAt,
    evidence,
    createdAt: stamp,
    updatedAt: stamp,
  };
}

export function createPunchItem(input: CreatePunchItemInput): PunchListItem {
  const stamp = isoNow(input.now);
  const evidence = input.evidence?.length ? input.evidence.map((item) => ({ ...item })) : undefined;
  return {
    id: input.id || nextFieldId('pi'),
    title: input.title.trim() || 'Untitled punch item',
    description: cleanOptionalText(input.description),
    severity: input.severity || 'medium',
    status: 'open',
    target: normalizeFieldTarget(input.target),
    assignedTo: cleanOptionalText(input.assignedTo),
    dueDate: cleanOptionalText(input.dueDate),
    evidence,
    sourceTestId: cleanOptionalText(input.sourceTestId),
    createdBy: cleanOptionalText(input.createdBy),
    createdAt: stamp,
    updatedAt: stamp,
  };
}

export function updateFieldTestCase(
  test: FieldTestCase,
  patch: FieldTestCasePatch,
  now: Date = new Date()
): FieldTestCase {
  return {
    ...test,
    ...patch,
    title: patch.title !== undefined ? patch.title.trim() || test.title : test.title,
    target: patch.target ? normalizeFieldTarget(patch.target) : test.target,
    updatedAt: isoNow(now),
  };
}

export function setFieldTestStatus(
  test: FieldTestCase,
  status: FieldTestStatus,
  actor?: string,
  actualResult?: string,
  now: Date = new Date()
): FieldTestCase {
  const stamp = isoNow(now);
  return {
    ...test,
    status,
    ...(actualResult !== undefined ? { actualResult: cleanOptionalText(actualResult) } : {}),
    testedBy:
      status === 'planned'
        ? test.testedBy
        : cleanOptionalText(actor) || test.testedBy || undefined,
    testedAt: status === 'planned' ? undefined : stamp,
    updatedAt: stamp,
  };
}

export function updatePunchItem(
  item: PunchListItem,
  patch: PunchItemPatch,
  now: Date = new Date()
): PunchListItem {
  return {
    ...item,
    ...patch,
    title: patch.title !== undefined ? patch.title.trim() || item.title : item.title,
    target: patch.target ? normalizeFieldTarget(patch.target) : item.target,
    updatedAt: isoNow(now),
  };
}

export function startPunchItem(item: PunchListItem, now: Date = new Date()): PunchListItem {
  if (item.status === 'resolved') return item;
  return { ...item, status: 'in-progress', updatedAt: isoNow(now) };
}

export function resolvePunchItem(
  item: PunchListItem,
  resolutionNote: string,
  resolvedBy?: string,
  now: Date = new Date()
): PunchListItem {
  const note = resolutionNote.trim();
  if (!note) return item;
  const stamp = isoNow(now);
  return {
    ...item,
    status: 'resolved',
    resolutionNote: note,
    resolvedBy: cleanOptionalText(resolvedBy) || item.resolvedBy,
    resolvedAt: stamp,
    updatedAt: stamp,
  };
}

export function reopenPunchItem(item: PunchListItem, now: Date = new Date()): PunchListItem {
  return {
    ...item,
    status: 'open',
    resolutionNote: undefined,
    resolvedBy: undefined,
    resolvedAt: undefined,
    updatedAt: isoNow(now),
  };
}

export function createPunchItemFromTest(
  test: FieldTestCase,
  author?: string,
  now: Date = new Date()
): PunchListItem {
  const detailLines = [
    test.actualResult ? `Observed: ${test.actualResult}` : '',
    test.expectedResult ? `Expected: ${test.expectedResult}` : '',
  ].filter(Boolean);
  return createPunchItem({
    title: `Resolve failed test: ${test.title}`,
    description: detailLines.join('\n') || undefined,
    severity: 'high',
    target: test.target,
    assignedTo: test.testedBy || author,
    sourceTestId: test.id,
    createdBy: author,
    now,
  });
}

export function getPunchItemsForTest(plan: FieldTestPlan, testId: string): PunchListItem[] {
  return (plan.punchItems || []).filter((item) => item.sourceTestId === testId);
}

export function upsertFieldTestCase(
  plan: FieldTestPlan,
  test: FieldTestCase,
  now: Date = new Date()
): FieldTestPlan {
  const exists = plan.tests.some((item) => item.id === test.id);
  return {
    ...plan,
    tests: exists ? plan.tests.map((item) => (item.id === test.id ? test : item)) : [...plan.tests, test],
    updatedAt: maxTimestamp(plan.updatedAt, test.updatedAt, isoNow(now)),
  };
}

export function removeFieldTestCase(
  plan: FieldTestPlan,
  testId: string,
  now: Date = new Date()
): FieldTestPlan {
  return {
    ...plan,
    tests: plan.tests.filter((item) => item.id !== testId),
    updatedAt: isoNow(now),
  };
}

export function upsertPunchListItem(
  plan: FieldTestPlan,
  item: PunchListItem,
  now: Date = new Date()
): FieldTestPlan {
  const exists = plan.punchItems.some((entry) => entry.id === item.id);
  return {
    ...plan,
    punchItems: exists
      ? plan.punchItems.map((entry) => (entry.id === item.id ? item : entry))
      : [...plan.punchItems, item],
    updatedAt: maxTimestamp(plan.updatedAt, item.updatedAt, isoNow(now)),
  };
}

export function removePunchListItem(
  plan: FieldTestPlan,
  itemId: string,
  now: Date = new Date()
): FieldTestPlan {
  return {
    ...plan,
    punchItems: plan.punchItems.filter((item) => item.id !== itemId),
    updatedAt: isoNow(now),
  };
}

export function getFieldTestPlanSummary(plan?: FieldTestPlan | null): FieldTestPlanSummary {
  const tests = Array.isArray(plan?.tests) ? plan!.tests : [];
  const punchItems = Array.isArray(plan?.punchItems) ? plan!.punchItems : [];
  const planned = tests.filter((test) => test.status === 'planned').length;
  const passed = tests.filter((test) => test.status === 'passed').length;
  const failed = tests.filter((test) => test.status === 'failed').length;
  const blocked = tests.filter((test) => test.status === 'blocked').length;
  const openPunch = punchItems.filter((item) => item.status === 'open').length;
  const inProgressPunch = punchItems.filter((item) => item.status === 'in-progress').length;
  const resolvedPunch = punchItems.filter((item) => item.status === 'resolved').length;
  const criticalOpenPunch = punchItems.filter(
    (item) => item.status !== 'resolved' && item.severity === 'critical'
  ).length;
  const totalTests = tests.length;
  const activePunch = openPunch + inProgressPunch;
  const incompleteTests = planned + failed + blocked;
  return {
    totalTests,
    planned,
    passed,
    failed,
    blocked,
    completionPercent: totalTests > 0 ? Math.round((passed / totalTests) * 100) : 0,
    totalPunch: punchItems.length,
    openPunch,
    inProgressPunch,
    resolvedPunch,
    activePunch,
    criticalOpenPunch,
    incompleteTests,
    blockers: activePunch + incompleteTests,
  };
}

/**
 * Single acceptance policy for field work: open punch items, incomplete tests
 * (planned / blocked / failed), and open commissioning faults block final acceptance.
 */
export function getAcceptanceReadiness(
  plan?: FieldTestPlan | null,
  commissioningFaults = 0
): AcceptanceReadiness {
  const summary = getFieldTestPlanSummary(plan);
  const faults = Math.max(0, commissioningFaults || 0);
  const totalBlockers = summary.blockers + faults;
  return {
    ready: totalBlockers === 0,
    fieldBlockers: summary.blockers,
    incompleteTests: summary.incompleteTests,
    plannedTests: summary.planned,
    failedTests: summary.failed,
    blockedTests: summary.blocked,
    openPunchItems: summary.activePunch,
    commissioningFaults: faults,
    totalBlockers,
  };
}

export function isFieldTestPlanReadyForAcceptance(plan?: FieldTestPlan | null): boolean {
  return getFieldTestPlanSummary(plan).blockers === 0;
}

/** True when a project is marked Accepted but open field work still exists. */
export function isAcceptedWithOpenWork(
  metadata: Pick<ProjectMetadata, 'fieldTestPlan' | 'commissioningSignOff'>,
  commissioningFaults = 0
): boolean {
  return (
    metadata.commissioningSignOff?.acceptanceStatus === 'accepted' &&
    !getAcceptanceReadiness(metadata.fieldTestPlan, commissioningFaults).ready
  );
}

const FIELD_TEST_STATUS_SORT_RANK: Record<FieldTestStatus, number> = {
  failed: 0,
  blocked: 1,
  planned: 2,
  passed: 3,
};

export function sortFieldTests(tests: FieldTestCase[]): FieldTestCase[] {
  return [...tests].sort((a, b) => {
    const byStatus = FIELD_TEST_STATUS_SORT_RANK[a.status] - FIELD_TEST_STATUS_SORT_RANK[b.status];
    if (byStatus !== 0) return byStatus;
    return (b.updatedAt || '').localeCompare(a.updatedAt || '');
  });
}

export function sortPunchItems(items: PunchListItem[]): PunchListItem[] {
  return [...items].sort((a, b) => {
    const resolvedA = a.status === 'resolved' ? 1 : 0;
    const resolvedB = b.status === 'resolved' ? 1 : 0;
    if (resolvedA !== resolvedB) return resolvedA - resolvedB;
    const bySeverity = PUNCH_SEVERITY_META[b.severity].rank - PUNCH_SEVERITY_META[a.severity].rank;
    if (bySeverity !== 0) return bySeverity;
    return (b.updatedAt || '').localeCompare(a.updatedAt || '');
  });
}

function fieldCategoryForSignal(signalCategory: SignalCategory): FieldTestCategory {
  switch (signalCategory) {
    case 'video':
    case 'usb':
      return 'signal';
    case 'audio-line':
    case 'audio-mic':
    case 'audio-speaker':
      return 'audio';
    case 'dante':
    case 'network':
      return 'network';
    case 'control':
      return 'control';
    case 'power':
      return 'power';
    default:
      return 'continuity';
  }
}

function cableExpectedResult(entry: ProjectCableEntry): string {
  const fromLabel = entry.fromDevice
    ? getDeviceLabel(entry.fromDevice) || 'source'
    : 'source';
  const toLabel = entry.toDevice ? getDeviceLabel(entry.toDevice) || 'destination' : 'destination';
  const fromPort = entry.fromPortName ? ` ${entry.fromPortName}` : '';
  const toPort = entry.toPortName ? ` ${entry.toPortName}` : '';
  return `Continuity passes and ${entry.cable.signalCategory} signal is verified from ${fromLabel}${fromPort} to ${toLabel}${toPort}.`;
}

/**
 * Builds standard device functional checks and cable continuity/signal tests for every
 * device and unique cable in the project. Existing targets with the same category are skipped.
 */
export function generateStandardFieldTests(
  sheets: CanvasSheet[],
  existingTests: FieldTestCase[] = [],
  now: Date = new Date()
): FieldTestCase[] {
  const existingKeys = new Set(
    existingTests.map((test) => `${test.category}|${getFieldTargetKey(test.target)}`)
  );
  const generated: FieldTestCase[] = [];

  for (const entry of getProjectDevices(sheets)) {
    const device = entry.device;
    const label = getDeviceLabel(device) || device.id;
    const target: FieldTestTarget = {
      sheetId: entry.sheetId,
      targetType: 'device',
      deviceId: device.id,
      targetLabel: label,
    };
    const key = `functional|${getFieldTargetKey(target)}`;
    if (existingKeys.has(key)) continue;
    existingKeys.add(key);
    generated.push(
      createFieldTestCase({
        title: `Functional check — ${label}`,
        description: `${device.manufacturer} ${device.model}${device.location ? ` · ${device.location}` : ''}`,
        category: 'functional',
        target,
        expectedResult:
          'Device powers up, is mounted securely, responds to control, and matches its design configuration.',
        now,
      })
    );
  }

  for (const entry of getUniqueProjectCables(sheets)) {
    const cable = entry.cable;
    const category = fieldCategoryForSignal(cable.signalCategory);
    const label = cable.cableIdTag || 'Cable';
    const target: FieldTestTarget = {
      sheetId: entry.primarySheetId,
      targetType: 'cable',
      cableId: cable.id,
      targetLabel: label,
    };
    const key = `${category}|${getFieldTargetKey(target)}`;
    if (existingKeys.has(key)) continue;
    existingKeys.add(key);
    generated.push(
      createFieldTestCase({
        title: `Continuity & signal test — ${label}`,
        description: `${cable.cableType} · ${cable.signalCategory}`,
        category,
        target,
        expectedResult: cableExpectedResult(entry),
        now,
      })
    );
  }

  return generated;
}

function cloneRecord<T>(record: T): T {
  return JSON.parse(JSON.stringify(record)) as T;
}

function pickNewerRecord<T extends { updatedAt?: string }>(current: T, incoming: T): T {
  const currentStamp = current.updatedAt || '';
  const incomingStamp = incoming.updatedAt || '';
  if (incomingStamp > currentStamp) return incoming;
  if (currentStamp > incomingStamp) return current;
  // Deterministic tie-breaker so both peers converge on the same record.
  return JSON.stringify(incoming) > JSON.stringify(current) ? incoming : current;
}

function mergeTestRecord(current: FieldTestCase, incoming: FieldTestCase): FieldTestCase {
  const newer = pickNewerRecord(current, incoming);
  const evidence = mergeEvidenceLists(current.evidence, incoming.evidence);
  const updatedAt = maxTimestamp(current.updatedAt, incoming.updatedAt, newer.updatedAt);
  const merged: FieldTestCase = { ...newer, updatedAt: updatedAt || newer.updatedAt };
  if (evidence?.length) merged.evidence = evidence;
  else delete merged.evidence;
  return merged;
}

function mergePunchRecord(current: PunchListItem, incoming: PunchListItem): PunchListItem {
  const newer = pickNewerRecord(current, incoming);
  const evidence = mergeEvidenceLists(current.evidence, incoming.evidence);
  const updatedAt = maxTimestamp(current.updatedAt, incoming.updatedAt, newer.updatedAt);
  const merged: PunchListItem = { ...newer, updatedAt: updatedAt || newer.updatedAt };
  if (evidence?.length) merged.evidence = evidence;
  else delete merged.evidence;
  return merged;
}

function mergeRecordLists<T extends { id: string; updatedAt?: string }>(
  currentList: T[],
  incomingList: T[],
  mergeRecord: (current: T, incoming: T) => T
): T[] {
  const incomingById = new Map(incomingList.map((item) => [item.id, item]));
  const seen = new Set<string>();
  const result: T[] = [];
  for (const current of currentList) {
    const incoming = incomingById.get(current.id);
    result.push(incoming ? mergeRecord(current, incoming) : cloneRecord(current));
    seen.add(current.id);
  }
  for (const incoming of incomingList) {
    if (seen.has(incoming.id)) continue;
    result.push(cloneRecord(incoming));
    seen.add(incoming.id);
  }
  return result;
}

/**
 * Team-sync merge for field test plans.
 * - Adds tests/punch items created on either peer.
 * - For shared IDs, the newer updatedAt wins and evidence photos are merged.
 * - Deletions are not propagated; project snapshots are additive like other collaboration data.
 */
export function mergeFieldTestPlans(
  current?: FieldTestPlan,
  incoming?: FieldTestPlan
): FieldTestPlan | undefined {
  if (!current && !incoming) return undefined;
  const tests = mergeRecordLists(
    Array.isArray(current?.tests) ? current!.tests : [],
    Array.isArray(incoming?.tests) ? incoming!.tests : [],
    mergeTestRecord
  );
  const punchItems = mergeRecordLists(
    Array.isArray(current?.punchItems) ? current!.punchItems : [],
    Array.isArray(incoming?.punchItems) ? incoming!.punchItems : [],
    mergePunchRecord
  );
  const latestItemStamp = maxTimestamp(
    ...tests.map((test) => test.updatedAt),
    ...punchItems.map((item) => item.updatedAt)
  );
  const updatedAt = maxTimestamp(current?.updatedAt, incoming?.updatedAt, latestItemStamp);
  return {
    tests,
    punchItems,
    ...(updatedAt ? { updatedAt } : {}),
  };
}

function csvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const text =
    typeof value === 'string' && /^(?:[\t\r ]*[=+\-@]|[\t\r])/.test(value) ? `'${raw}` : raw;
  return `"${text.replace(/"/g, '""')}"`;
}

function toCsv(
  headers: string[],
  rows: (string | number | null | undefined)[][]
): string {
  return (
    '\uFEFF' +
    [headers.map(csvCell).join(','), ...rows.map((row) => row.map(csvCell).join(','))].join('\r\n')
  );
}

export function buildFieldTestPlanCsv(sheets: CanvasSheet[], plan?: FieldTestPlan | null): string {
  const safePlan = getFieldTestPlan(plan ? { fieldTestPlan: plan } : null);
  const rows = sortFieldTests(safePlan.tests).map((test) => [
    resolveFieldTargetSheetLabel(test.target, sheets),
    getFieldTargetTypeLabel(test.target.targetType),
    resolveFieldTargetLabel(test.target, sheets),
    test.title,
    FIELD_TEST_CATEGORY_LABELS[test.category] || test.category,
    FIELD_TEST_STATUS_META[test.status]?.label || test.status,
    test.expectedResult || '',
    test.actualResult || '',
    test.testedBy || '',
    formatFieldDate(test.testedAt),
    test.evidence?.length || 0,
    test.description || '',
    test.id,
  ]);
  return toCsv(
    [
      'Sheet',
      'Target Type',
      'Target',
      'Test',
      'Category',
      'Status',
      'Expected Result',
      'Actual Result',
      'Tested By',
      'Tested Date',
      'Photo Count',
      'Description',
      'ID',
    ],
    rows
  );
}

export function buildPunchListCsv(sheets: CanvasSheet[], plan?: FieldTestPlan | null): string {
  const safePlan = getFieldTestPlan(plan ? { fieldTestPlan: plan } : null);
  const rows = sortPunchItems(safePlan.punchItems).map((item) => [
    resolveFieldTargetSheetLabel(item.target, sheets),
    getFieldTargetTypeLabel(item.target.targetType),
    resolveFieldTargetLabel(item.target, sheets),
    item.title,
    PUNCH_SEVERITY_META[item.severity]?.label || item.severity,
    PUNCH_STATUS_META[item.status]?.label || item.status,
    item.assignedTo || '',
    item.dueDate || '',
    item.description || '',
    item.resolutionNote || '',
    item.resolvedBy || '',
    formatFieldDate(item.resolvedAt),
    item.evidence?.length || 0,
    item.sourceTestId || '',
    item.id,
  ]);
  return toCsv(
    [
      'Sheet',
      'Target Type',
      'Target',
      'Punch Item',
      'Severity',
      'Status',
      'Assigned To',
      'Due Date',
      'Description',
      'Resolution Note',
      'Resolved By',
      'Resolved Date',
      'Photo Count',
      'Source Test ID',
      'ID',
    ],
    rows
  );
}
