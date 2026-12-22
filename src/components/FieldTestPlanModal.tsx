import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Clock,
  Lock,
  MapPin,
  Pencil,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  Wrench,
} from 'lucide-react';
import { Button, Input, Label, TextArea } from '@heroui/react';
import { AppModal, AppSelect, SelectOption } from './ui/HeroHelpers';
import { CommissioningEvidenceSection } from './CommissioningEvidenceSection';
import {
  CanvasSheet,
  FieldTestCategory,
  FieldTestCase,
  FieldTestPlan,
  FieldTestStatus,
  FieldTestTarget,
  FieldTestTargetType,
  ProjectMetadata,
  PunchListItem,
  PunchItemStatus,
  PunchSeverity,
} from '../types/cad';
import {
  FIELD_TEST_CATEGORIES,
  FIELD_TEST_CATEGORY_LABELS,
  FIELD_TEST_STATUS_META,
  FIELD_TEST_STATUS_ORDER,
  PUNCH_SEVERITIES,
  PUNCH_SEVERITY_META,
  PUNCH_STATUS_META,
  PUNCH_STATUS_ORDER,
  createFieldTestCase,
  createPunchItem,
  createPunchItemFromTest,
  formatFieldDate,
  generateStandardFieldTests,
  getFieldTestPlan,
  getFieldTestPlanSummary,
  getPunchItemsForTest,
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
} from '../utils/fieldTestPlan';
import { CommissioningEvidence } from '../types/cad';

interface FieldTestPlanModalProps {
  isOpen: boolean;
  onClose: () => void;
  sheets: CanvasSheet[];
  activeSheetId: string;
  metadata: ProjectMetadata;
  canEdit: boolean;
  author: string;
  selectedDeviceId?: string | null;
  selectedCableId?: string | null;
  onChangePlan: (plan: FieldTestPlan) => void;
  onNavigateToTarget: (target: FieldTestTarget) => void;
}

type PlanTab = 'tests' | 'punch';
type TestFilter = 'all' | FieldTestStatus;
type PunchFilter = 'all' | PunchItemStatus;

interface TargetDraft {
  sheetId: string;
  targetType: FieldTestTargetType;
  deviceId: string;
  cableId: string;
  /** `${direction}:${portId}` */
  portKey: string;
}

const TARGET_TYPE_OPTIONS: SelectOption[] = [
  { value: 'sheet', label: 'Whole sheet' },
  { value: 'device', label: 'Device' },
  { value: 'cable', label: 'Cable' },
  { value: 'port', label: 'Device port (IN / OUT)' },
];

const TEST_STATUS_FILTERS: Array<{ value: TestFilter; label: string }> = [
  { value: 'all', label: 'All' },
  ...FIELD_TEST_STATUS_ORDER.map((status) => ({
    value: status as TestFilter,
    label: FIELD_TEST_STATUS_META[status].label,
  })),
];

const PUNCH_STATUS_FILTERS: Array<{ value: PunchFilter; label: string }> = [
  { value: 'all', label: 'All' },
  ...PUNCH_STATUS_ORDER.map((status) => ({
    value: status as PunchFilter,
    label: PUNCH_STATUS_META[status].label,
  })),
];

function splitPortKey(portKey: string): ['input' | 'output', string] {
  const separator = portKey.indexOf(':');
  if (separator < 0) return ['input', portKey];
  const direction = portKey.slice(0, separator) === 'output' ? 'output' : 'input';
  return [direction, portKey.slice(separator + 1)];
}

function firstPortKey(device?: { inputs: { id: string }[]; outputs: { id: string }[] } | null): string {
  if (!device) return '';
  const output = device.outputs[0];
  if (output) return `output:${output.id}`;
  const input = device.inputs[0];
  if (input) return `input:${input.id}`;
  return '';
}

function makeInitialTargetDraft(
  sheets: CanvasSheet[],
  activeSheetId: string,
  selectedDeviceId?: string | null,
  selectedCableId?: string | null
): TargetDraft {
  const fallbackSheetId =
    sheets.find((sheet) => sheet.id === activeSheetId)?.id || sheets[0]?.id || '';

  if (selectedCableId) {
    const owner = sheets.find((sheet) => sheet.cables.some((cable) => cable.id === selectedCableId));
    if (owner) {
      return {
        sheetId: owner.id,
        targetType: 'cable',
        deviceId: '',
        cableId: selectedCableId,
        portKey: '',
      };
    }
  }

  if (selectedDeviceId) {
    const owner = sheets.find((sheet) => sheet.devices.some((device) => device.id === selectedDeviceId));
    if (owner) {
      return {
        sheetId: owner.id,
        targetType: 'device',
        deviceId: selectedDeviceId,
        cableId: '',
        portKey: '',
      };
    }
  }

  return {
    sheetId: fallbackSheetId,
    targetType: 'sheet',
    deviceId: '',
    cableId: '',
    portKey: '',
  };
}

function targetToDraft(
  target: FieldTestTarget,
  sheets: CanvasSheet[]
): TargetDraft {
  const normalized = normalizeFieldTarget(target);
  let portKey = '';
  if (normalized.targetType === 'port' && normalized.deviceId) {
    const owner = sheets.find((sheet) => sheet.devices.some((device) => device.id === normalized.deviceId));
    const device = owner?.devices.find((item) => item.id === normalized.deviceId);
    const direction =
      normalized.portDirection ||
      (device?.outputs.some((port) => port.id === normalized.portId)
        ? 'output'
        : device?.inputs.some((port) => port.id === normalized.portId)
        ? 'input'
        : 'input');
    portKey = `${direction}:${normalized.portId || ''}`;
  }
  const sheetId =
    sheets.find((sheet) => sheet.id === normalized.sheetId)?.id || sheets[0]?.id || '';
  return {
    sheetId,
    targetType: normalized.targetType,
    deviceId: normalized.deviceId || '',
    cableId: normalized.cableId || '',
    portKey,
  };
}

function validateTargetDraft(draft: TargetDraft, sheets: CanvasSheet[]): string | null {
  const sheet = sheets.find((item) => item.id === draft.sheetId);
  if (!sheet) return 'Choose a drawing sheet for this item.';
  if (draft.targetType === 'sheet') return null;
  if (draft.targetType === 'device') {
    return sheet.devices.some((device) => device.id === draft.deviceId)
      ? null
      : 'Choose a device on this sheet.';
  }
  if (draft.targetType === 'cable') {
    return sheet.cables.some((cable) => cable.id === draft.cableId)
      ? null
      : 'Choose a cable on this sheet.';
  }
  const device = sheet.devices.find((item) => item.id === draft.deviceId);
  if (!device) return 'Choose a device for this port.';
  const ports = [...device.inputs, ...device.outputs];
  if (ports.length === 0) return 'The selected device has no input or output ports.';
  const [, portId] = splitPortKey(draft.portKey);
  if (!portId || !ports.some((port) => port.id === portId)) return 'Choose an input or output port.';
  return null;
}

function buildTargetFromDraft(draft: TargetDraft, sheets: CanvasSheet[]): FieldTestTarget {
  const raw: FieldTestTarget = {
    sheetId: draft.sheetId,
    targetType: draft.targetType,
  };
  if (draft.targetType === 'device' || draft.targetType === 'port') {
    raw.deviceId = draft.deviceId;
  }
  if (draft.targetType === 'cable') {
    raw.cableId = draft.cableId;
  }
  if (draft.targetType === 'port') {
    const [direction, portId] = splitPortKey(draft.portKey);
    raw.portDirection = direction;
    raw.portId = portId;
  }
  const normalized = normalizeFieldTarget(raw);
  if (normalized.targetType !== 'sheet' && !validateTargetDraft(draft, sheets)) {
    normalized.targetLabel = resolveFieldTargetLabel(normalized, sheets);
  }
  return normalized;
}

const TargetPicker: React.FC<{
  draft: TargetDraft;
  onChange: (next: TargetDraft) => void;
  sheets: CanvasSheet[];
  idPrefix: string;
}> = ({ draft, onChange, sheets, idPrefix }) => {
  const sheet = sheets.find((item) => item.id === draft.sheetId);
  const devices = sheet?.devices || [];
  const cables = sheet?.cables || [];
  const device = devices.find((item) => item.id === draft.deviceId);

  const sheetOptions: SelectOption[] = sheets.map((item) => ({
    value: item.id,
    label: item.sheetNumber ? `${item.sheetNumber} · ${item.name}` : item.name || 'Sheet',
  }));
  const deviceOptions: SelectOption[] = devices.map((item) => ({
    value: item.id,
    label: item.deviceTag || item.customName || item.model || 'Device',
    description: `${item.manufacturer} ${item.model}`.trim(),
  }));
  const cableOptions: SelectOption[] = cables.map((item) => ({
    value: item.id,
    label: item.cableIdTag || 'Cable',
    description: `${item.signalCategory} · ${item.cableType}`,
  }));
  const portOptions: SelectOption[] = device
    ? [
        ...device.outputs.map((port) => ({
          value: `output:${port.id}`,
          label: `OUT · ${port.name}`,
          description: port.connectorType,
        })),
        ...device.inputs.map((port) => ({
          value: `input:${port.id}`,
          label: `IN · ${port.name}`,
          description: port.connectorType,
        })),
      ]
    : [];

  const handleTargetType = (nextType: FieldTestTargetType) => {
    if (nextType === draft.targetType) return;
    const nextDevices = devices;
    const nextDeviceId =
      nextType === 'device' || nextType === 'port'
        ? nextDevices.some((item) => item.id === draft.deviceId)
          ? draft.deviceId
          : nextDevices[0]?.id || ''
        : '';
    const nextCableId =
      nextType === 'cable'
        ? cables.some((item) => item.id === draft.cableId)
          ? draft.cableId
          : cables[0]?.id || ''
        : '';
    const nextDevice = nextDevices.find((item) => item.id === nextDeviceId);
    onChange({
      sheetId: draft.sheetId,
      targetType: nextType,
      deviceId: nextDeviceId,
      cableId: nextCableId,
      portKey: nextType === 'port' ? firstPortKey(nextDevice) : '',
    });
  };

  const handleSheet = (sheetId: string) => {
    const nextSheet = sheets.find((item) => item.id === sheetId);
    const nextDevices = nextSheet?.devices || [];
    const nextDeviceId =
      draft.targetType === 'device' || draft.targetType === 'port'
        ? nextDevices[0]?.id || ''
        : '';
    const nextDevice = nextDevices.find((item) => item.id === nextDeviceId);
    onChange({
      sheetId,
      targetType: draft.targetType,
      deviceId: nextDeviceId,
      cableId: draft.targetType === 'cable' ? nextSheet?.cables[0]?.id || '' : '',
      portKey: draft.targetType === 'port' ? firstPortKey(nextDevice) : '',
    });
  };

  const handleDevice = (deviceId: string) => {
    const nextDevice = devices.find((item) => item.id === deviceId);
    onChange({
      ...draft,
      deviceId,
      portKey: draft.targetType === 'port' ? firstPortKey(nextDevice) : '',
    });
  };

  const targetValid = !validateTargetDraft(draft, sheets);
  const previewLabel = targetValid
    ? resolveFieldTargetLabel(buildTargetFromDraft(draft, sheets), sheets)
    : null;

  return (
    <div className="space-y-2 rounded-lg border border-border/80 bg-surface-secondary/40 p-2.5">
      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-muted">
        <MapPin className="w-3 h-3 text-sky-400" />
        Link to device, cable, or port
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1 min-w-0">
          <span className="text-[10px] text-muted block">Sheet</span>
          <AppSelect
            value={draft.sheetId}
            onChange={handleSheet}
            options={sheetOptions}
            ariaLabel="Target sheet"
            size="xs"
            placeholder="Select sheet"
          />
        </div>
        <div className="space-y-1 min-w-0">
          <span className="text-[10px] text-muted block">Target type</span>
          <AppSelect
            value={draft.targetType}
            onChange={(value) => handleTargetType(value as FieldTestTargetType)}
            options={TARGET_TYPE_OPTIONS}
            ariaLabel="Target type"
            size="xs"
          />
        </div>
      </div>

      {(draft.targetType === 'device' || draft.targetType === 'port') && (
        <div className="space-y-1">
          <span className="text-[10px] text-muted block">Device</span>
          <AppSelect
            value={draft.deviceId}
            onChange={handleDevice}
            options={deviceOptions}
            ariaLabel="Target device"
            size="xs"
            placeholder={devices.length === 0 ? 'No devices on this sheet' : 'Select device'}
            isDisabled={devices.length === 0}
          />
        </div>
      )}

      {draft.targetType === 'cable' && (
        <div className="space-y-1">
          <span className="text-[10px] text-muted block">Cable</span>
          <AppSelect
            value={draft.cableId}
            onChange={(cableId) => onChange({ ...draft, cableId })}
            options={cableOptions}
            ariaLabel="Target cable"
            size="xs"
            placeholder={cables.length === 0 ? 'No cables on this sheet' : 'Select cable'}
            isDisabled={cables.length === 0}
          />
        </div>
      )}

      {draft.targetType === 'port' && (
        <div className="space-y-1">
          <span className="text-[10px] text-muted block">Input / Output port</span>
          <AppSelect
            value={draft.portKey}
            onChange={(portKey) => onChange({ ...draft, portKey })}
            options={portOptions}
            ariaLabel="Target port"
            size="xs"
            placeholder={
              !device
                ? 'Select a device first'
                : portOptions.length === 0
                ? 'This device has no ports'
                : 'Select port'
            }
            isDisabled={!device || portOptions.length === 0}
          />
        </div>
      )}

      {previewLabel && (
        <div className="text-[10px] text-muted truncate">
          Target: <span className="text-foreground/85">{previewLabel}</span>
        </div>
      )}
    </div>
  );
};

export const FieldTestPlanModal: React.FC<FieldTestPlanModalProps> = ({
  isOpen,
  onClose,
  sheets,
  activeSheetId,
  metadata,
  canEdit,
  author,
  selectedDeviceId = null,
  selectedCableId = null,
  onChangePlan,
  onNavigateToTarget,
}) => {
  const plan = useMemo(() => getFieldTestPlan(metadata), [metadata]);
  const planSummary = useMemo(() => getFieldTestPlanSummary(plan), [plan]);

  const [tab, setTab] = useState<PlanTab>('tests');
  const [testFilter, setTestFilter] = useState<TestFilter>('all');
  const [punchFilter, setPunchFilter] = useState<PunchFilter>('all');
  const [search, setSearch] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const [actualDrafts, setActualDrafts] = useState<Record<string, string>>({});
  const [resolutionDrafts, setResolutionDrafts] = useState<Record<string, string>>({});

  const [editingTestId, setEditingTestId] = useState<string | null>(null);
  const [testTitle, setTestTitle] = useState('');
  const [testCategory, setTestCategory] = useState<FieldTestCategory>('functional');
  const [testExpected, setTestExpected] = useState('');
  const [testTargetDraft, setTestTargetDraft] = useState<TargetDraft>(() =>
    makeInitialTargetDraft(sheets, activeSheetId, selectedDeviceId, selectedCableId)
  );
  const [testFormError, setTestFormError] = useState<string | null>(null);

  const [editingPunchId, setEditingPunchId] = useState<string | null>(null);
  const [punchTitle, setPunchTitle] = useState('');
  const [punchDescription, setPunchDescription] = useState('');
  const [punchSeverity, setPunchSeverity] = useState<PunchSeverity>('medium');
  const [punchAssignedTo, setPunchAssignedTo] = useState('');
  const [punchDueDate, setPunchDueDate] = useState('');
  const [punchTargetDraft, setPunchTargetDraft] = useState<TargetDraft>(() =>
    makeInitialTargetDraft(sheets, activeSheetId, selectedDeviceId, selectedCableId)
  );
  const [punchFormError, setPunchFormError] = useState<string | null>(null);

  const resetTestForm = () => {
    setEditingTestId(null);
    setTestTitle('');
    setTestCategory('functional');
    setTestExpected('');
    setTestFormError(null);
    setTestTargetDraft(
      makeInitialTargetDraft(sheets, activeSheetId, selectedDeviceId, selectedCableId)
    );
  };

  const resetPunchForm = () => {
    setEditingPunchId(null);
    setPunchTitle('');
    setPunchDescription('');
    setPunchSeverity('medium');
    setPunchAssignedTo('');
    setPunchDueDate('');
    setPunchFormError(null);
    setPunchTargetDraft(
      makeInitialTargetDraft(sheets, activeSheetId, selectedDeviceId, selectedCableId)
    );
  };

  useEffect(() => {
    if (!isOpen) return;
    setTab('tests');
    setTestFilter('all');
    setPunchFilter('all');
    setSearch('');
    setNotice(null);
    setConfirmDeleteKey(null);
    setActualDrafts({});
    setResolutionDrafts({});
    setEditingTestId(null);
    setTestTitle('');
    setTestCategory('functional');
    setTestExpected('');
    setTestFormError(null);
    setTestTargetDraft(
      makeInitialTargetDraft(sheets, activeSheetId, selectedDeviceId, selectedCableId)
    );
    setEditingPunchId(null);
    setPunchTitle('');
    setPunchDescription('');
    setPunchSeverity('medium');
    setPunchAssignedTo('');
    setPunchDueDate('');
    setPunchFormError(null);
    setPunchTargetDraft(
      makeInitialTargetDraft(sheets, activeSheetId, selectedDeviceId, selectedCableId)
    );
    // Reset the workspace only when a new field test session opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  const query = search.trim().toLowerCase();

  const filteredTests = useMemo(() => {
    return sortFieldTests(plan.tests).filter((test) => {
      if (testFilter !== 'all' && test.status !== testFilter) return false;
      if (!query) return true;
      const haystack = [
        test.title,
        test.description,
        test.expectedResult,
        test.actualResult,
        test.testedBy,
        resolveFieldTargetLabel(test.target, sheets),
        resolveFieldTargetSheetLabel(test.target, sheets),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(query);
    });
  }, [plan.tests, testFilter, query, sheets]);

  const filteredPunchItems = useMemo(() => {
    return sortPunchItems(plan.punchItems).filter((item) => {
      if (punchFilter !== 'all' && item.status !== punchFilter) return false;
      if (!query) return true;
      const haystack = [
        item.title,
        item.description,
        item.assignedTo,
        item.resolutionNote,
        item.resolvedBy,
        resolveFieldTargetLabel(item.target, sheets),
        resolveFieldTargetSheetLabel(item.target, sheets),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(query);
    });
  }, [plan.punchItems, punchFilter, query, sheets]);

  const testFilterCount = (value: TestFilter): number =>
    value === 'all'
      ? plan.tests.length
      : plan.tests.filter((test) => test.status === value).length;

  const punchFilterCount = (value: PunchFilter): number =>
    value === 'all'
      ? plan.punchItems.length
      : plan.punchItems.filter((item) => item.status === value).length;

  const commitPlan = (next: FieldTestPlan, now: Date = new Date()) => {
    onChangePlan({ ...next, updatedAt: now.toISOString() });
  };

  const handleGenerateStandardTests = () => {
    if (!canEdit) return;
    const now = new Date();
    const generated = generateStandardFieldTests(sheets, plan.tests, now);
    if (generated.length === 0) {
      setNotice('All standard device and cable tests are already in the plan.');
      return;
    }
    commitPlan({ ...plan, tests: [...plan.tests, ...generated] }, now);
    setTab('tests');
    setTestFilter('all');
    setNotice(
      `Added ${generated.length} standard field test${generated.length === 1 ? '' : 's'} for devices and cables.`
    );
  };

  const handleSubmitTest = () => {
    if (!canEdit) return;
    const title = testTitle.trim();
    if (!title) {
      setTestFormError('Enter a test title.');
      return;
    }
    const targetError = validateTargetDraft(testTargetDraft, sheets);
    if (targetError) {
      setTestFormError(targetError);
      return;
    }
    const now = new Date();
    const target = buildTargetFromDraft(testTargetDraft, sheets);
    if (editingTestId) {
      const existing = plan.tests.find((test) => test.id === editingTestId);
      if (!existing) {
        setTestFormError('This test no longer exists.');
        return;
      }
      const updated = updateFieldTestCase(
        existing,
        {
          title,
          category: testCategory,
          expectedResult: testExpected,
          target,
        },
        now
      );
      commitPlan(upsertFieldTestCase(plan, updated, now), now);
      setNotice('Field test updated.');
    } else {
      const created = createFieldTestCase({
        title,
        category: testCategory,
        expectedResult: testExpected,
        target,
        now,
      });
      commitPlan(upsertFieldTestCase(plan, created, now), now);
      setTab('tests');
      setTestFilter('all');
      setNotice('Field test added to the plan.');
    }
    resetTestForm();
  };

  const handleEditTest = (test: FieldTestCase) => {
    setTab('tests');
    setEditingTestId(test.id);
    setTestTitle(test.title);
    setTestCategory(test.category);
    setTestExpected(test.expectedResult || '');
    setTestTargetDraft(targetToDraft(test.target, sheets));
    setTestFormError(null);
    setConfirmDeleteKey(null);
  };

  const handleDeleteTest = (testId: string) => {
    if (!canEdit) return;
    const key = `test:${testId}`;
    if (confirmDeleteKey !== key) {
      setConfirmDeleteKey(key);
      return;
    }
    const now = new Date();
    commitPlan(removeFieldTestCase(plan, testId, now), now);
    setConfirmDeleteKey(null);
    if (editingTestId === testId) resetTestForm();
    setNotice('Field test removed.');
  };

  const handleSetTestStatus = (test: FieldTestCase, status: FieldTestStatus) => {
    if (!canEdit) return;
    const now = new Date();
    const pendingActual = actualDrafts[test.id];
    const baseTest =
      pendingActual !== undefined
        ? { ...test, actualResult: pendingActual.trim() || undefined, updatedAt: now.toISOString() }
        : test;
    const updated = setFieldTestStatus(baseTest, status, author, undefined, now);
    commitPlan(upsertFieldTestCase(plan, updated, now), now);
    // Keep the updated card visible so a failed test can immediately create a punch item.
    if (testFilter !== 'all' && testFilter !== status) setTestFilter(status);
    if (pendingActual !== undefined) {
      setActualDrafts((prev) => {
        const next = { ...prev };
        delete next[test.id];
        return next;
      });
    }
    setConfirmDeleteKey(null);
  };

  const handleCommitActualResult = (test: FieldTestCase, value: string) => {
    if (!canEdit) return;
    if ((test.actualResult || '') === value) {
      setActualDrafts((prev) => {
        const next = { ...prev };
        delete next[test.id];
        return next;
      });
      return;
    }
    const now = new Date();
    const updated = updateFieldTestCase(test, { actualResult: value }, now);
    commitPlan(upsertFieldTestCase(plan, updated, now), now);
    setActualDrafts((prev) => {
      const next = { ...prev };
      delete next[test.id];
      return next;
    });
  };

  const handleTestEvidence = (test: FieldTestCase, evidence: CommissioningEvidence[]) => {
    if (!canEdit) return;
    const now = new Date();
    const updated: FieldTestCase = {
      ...test,
      evidence: evidence.length > 0 ? evidence : undefined,
      updatedAt: now.toISOString(),
    };
    commitPlan(upsertFieldTestCase(plan, updated, now), now);
  };

  const handleCreatePunchFromTest = (test: FieldTestCase) => {
    if (!canEdit) return;
    const now = new Date();
    const punch = createPunchItemFromTest(test, author, now);
    commitPlan(upsertPunchListItem(plan, punch, now), now);
    setTab('punch');
    setPunchFilter('open');
    setConfirmDeleteKey(null);
    setNotice('Punch item created from the failed test and assigned for follow-up.');
  };

  const handleSubmitPunch = () => {
    if (!canEdit) return;
    const title = punchTitle.trim();
    if (!title) {
      setPunchFormError('Enter a punch item title.');
      return;
    }
    const targetError = validateTargetDraft(punchTargetDraft, sheets);
    if (targetError) {
      setPunchFormError(targetError);
      return;
    }
    const now = new Date();
    const target = buildTargetFromDraft(punchTargetDraft, sheets);
    if (editingPunchId) {
      const existing = plan.punchItems.find((item) => item.id === editingPunchId);
      if (!existing) {
        setPunchFormError('This punch item no longer exists.');
        return;
      }
      const updated = updatePunchItem(
        existing,
        {
          title,
          description: punchDescription,
          severity: punchSeverity,
          target,
          assignedTo: punchAssignedTo,
          dueDate: punchDueDate,
        },
        now
      );
      commitPlan(upsertPunchListItem(plan, updated, now), now);
      setNotice('Punch item updated.');
    } else {
      const created = createPunchItem({
        title,
        description: punchDescription,
        severity: punchSeverity,
        target,
        assignedTo: punchAssignedTo,
        dueDate: punchDueDate,
        createdBy: author,
        now,
      });
      commitPlan(upsertPunchListItem(plan, created, now), now);
      setTab('punch');
      setPunchFilter('all');
      setNotice('Punch item added to the list.');
    }
    resetPunchForm();
  };

  const handleEditPunch = (item: PunchListItem) => {
    setTab('punch');
    setEditingPunchId(item.id);
    setPunchTitle(item.title);
    setPunchDescription(item.description || '');
    setPunchSeverity(item.severity);
    setPunchAssignedTo(item.assignedTo || '');
    setPunchDueDate(item.dueDate || '');
    setPunchTargetDraft(targetToDraft(item.target, sheets));
    setPunchFormError(null);
    setConfirmDeleteKey(null);
  };

  const handleDeletePunch = (itemId: string) => {
    if (!canEdit) return;
    const key = `punch:${itemId}`;
    if (confirmDeleteKey !== key) {
      setConfirmDeleteKey(key);
      return;
    }
    const now = new Date();
    commitPlan(removePunchListItem(plan, itemId, now), now);
    setConfirmDeleteKey(null);
    if (editingPunchId === itemId) resetPunchForm();
    setNotice('Punch item removed.');
  };

  const handleStartPunch = (item: PunchListItem) => {
    if (!canEdit) return;
    const now = new Date();
    commitPlan(upsertPunchListItem(plan, startPunchItem(item, now), now), now);
    // Keep the item visible so the technician can record the resolution note right away.
    if (punchFilter === 'open') setPunchFilter('in-progress');
    setConfirmDeleteKey(null);
  };

  const handleResolvePunch = (item: PunchListItem) => {
    if (!canEdit) return;
    const note = resolutionDrafts[item.id] ?? '';
    if (!note.trim()) return;
    const now = new Date();
    const resolved = resolvePunchItem(item, note, author, now);
    commitPlan(upsertPunchListItem(plan, resolved, now), now);
    setResolutionDrafts((prev) => {
      const next = { ...prev };
      delete next[item.id];
      return next;
    });
    setConfirmDeleteKey(null);
  };

  const handleReopenPunch = (item: PunchListItem) => {
    if (!canEdit) return;
    const now = new Date();
    commitPlan(upsertPunchListItem(plan, reopenPunchItem(item, now), now), now);
    if (punchFilter === 'resolved') setPunchFilter('open');
    setConfirmDeleteKey(null);
  };

  const handlePunchEvidence = (item: PunchListItem, evidence: CommissioningEvidence[]) => {
    if (!canEdit) return;
    const now = new Date();
    const updated: PunchListItem = {
      ...item,
      evidence: evidence.length > 0 ? evidence : undefined,
      updatedAt: now.toISOString(),
    };
    commitPlan(upsertPunchListItem(plan, updated, now), now);
  };

  const testCategoryOptions: SelectOption[] = FIELD_TEST_CATEGORIES.map((category) => ({
    value: category,
    label: FIELD_TEST_CATEGORY_LABELS[category],
  }));
  const severityOptions: SelectOption[] = PUNCH_SEVERITIES.map((severity) => ({
    value: severity,
    label: PUNCH_SEVERITY_META[severity].label,
  }));

  return (
    <AppModal
      isOpen={isOpen}
      onClose={onClose}
      title="Field Test Plan & Punch List"
      subtitle="Plan commissioning tests, record pass/fail results, attach photos, and track punch items tied to devices and ports"
      icon={<ClipboardList className="w-4 h-4 text-sky-400" />}
      maxWidthClass="max-w-5xl"
      bodyClassName="p-4 sm:p-5"
      footer={
        <>
          <span className="text-[11px] text-muted flex items-center gap-1.5 min-w-0">
            {!canEdit ? (
              <>
                <Lock className="w-3 h-3 shrink-0 text-amber-300" />
                <span>Viewer mode: field test plan and punch list are read-only.</span>
              </>
            ) : (
              <span className="truncate">
                {planSummary.totalTests} test{planSummary.totalTests === 1 ? '' : 's'} ·{' '}
                {planSummary.activePunch} open punch item
                {planSummary.activePunch === 1 ? '' : 's'}
                {plan.updatedAt ? ` · Updated ${formatFieldDate(plan.updatedAt)}` : ''}
              </span>
            )}
          </span>
          <Button size="sm" variant="secondary" onPress={onClose} className="shrink-0">
            Close
          </Button>
        </>
      }
    >
      <div className="space-y-4 text-xs">
        {/* Summary */}
        <section className="rounded-xl border border-border bg-background/55 p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setTab('tests');
                  setSearch('');
                }}
                aria-pressed={tab === 'tests'}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition cursor-pointer ${
                  tab === 'tests'
                    ? 'border-sky-400/60 bg-sky-400/10 text-sky-200'
                    : 'border-border bg-background/40 text-muted hover:text-foreground'
                }`}
              >
                <ClipboardList className="w-3.5 h-3.5" />
                Test Plan
                <span className="font-mono opacity-80">{planSummary.totalTests}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('punch');
                  setSearch('');
                }}
                aria-pressed={tab === 'punch'}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition cursor-pointer ${
                  tab === 'punch'
                    ? 'border-amber-400/60 bg-amber-400/10 text-amber-200'
                    : 'border-border bg-background/40 text-muted hover:text-foreground'
                }`}
              >
                <Wrench className="w-3.5 h-3.5" />
                Punch List
                <span className="font-mono opacity-80">
                  {planSummary.activePunch}/{planSummary.totalPunch}
                </span>
              </button>
            </div>
            <span className="inline-flex items-center gap-2">
              {canEdit && (
                <Button
                  size="sm"
                  variant="secondary"
                  onPress={handleGenerateStandardTests}
                  aria-label="Generate standard field tests"
                  className="h-7 px-2.5 text-[11px] rounded-lg border border-border gap-1.5 whitespace-nowrap"
                >
                  <RefreshCw className="w-3 h-3 text-sky-400" />
                  Generate Standard Tests
                </Button>
              )}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className="rounded-lg border border-border bg-surface-secondary/40 p-2.5">
              <div className="text-[10px] text-muted">Test Completion</div>
              <div className="font-mono text-base font-bold text-sky-300 tabular-nums mt-0.5">
                {planSummary.completionPercent}%
              </div>
              <div className="text-[10px] text-muted">
                {planSummary.passed}/{planSummary.totalTests} passed
                {planSummary.blocked > 0 ? ` · ${planSummary.blocked} blocked` : ''}
              </div>
            </div>
            <div className="rounded-lg border border-border bg-surface-secondary/40 p-2.5">
              <div className="text-[10px] text-muted">Incomplete Tests</div>
              <div
                className={`font-mono text-base font-bold tabular-nums mt-0.5 ${
                  planSummary.incompleteTests > 0 ? 'text-amber-300' : 'text-emerald-300'
                }`}
              >
                {planSummary.incompleteTests}
              </div>
              <div className="text-[10px] text-muted">
                {planSummary.failed} failed · {planSummary.blocked} blocked · {planSummary.planned} planned
              </div>
            </div>
            <div className="rounded-lg border border-border bg-surface-secondary/40 p-2.5">
              <div className="text-[10px] text-muted">Open Punch Items</div>
              <div
                className={`font-mono text-base font-bold tabular-nums mt-0.5 ${
                  planSummary.activePunch > 0 ? 'text-amber-300' : 'text-emerald-300'
                }`}
              >
                {planSummary.activePunch}
              </div>
              <div className="text-[10px] text-muted">
                {planSummary.resolvedPunch} resolved
                {planSummary.criticalOpenPunch > 0
                  ? ` · ${planSummary.criticalOpenPunch} critical`
                  : ''}
              </div>
            </div>
            <div className="rounded-lg border border-border bg-surface-secondary/40 p-2.5">
              <div className="text-[10px] text-muted">Sign-Off Readiness</div>
              <div
                className={`font-mono text-base font-bold tabular-nums mt-0.5 ${
                  planSummary.blockers === 0 ? 'text-emerald-300' : 'text-amber-300'
                }`}
              >
                {planSummary.blockers === 0 ? 'Ready' : `${planSummary.blockers} blocker${planSummary.blockers === 1 ? '' : 's'}`}
              </div>
              <div className="text-[10px] text-muted">Open punch + incomplete tests</div>
            </div>
          </div>

          {notice && (
            <p
              role="status"
              className="text-[11px] text-sky-200 bg-sky-500/10 border border-sky-500/35 rounded-lg px-2.5 py-1.5"
            >
              {notice}
            </p>
          )}
        </section>

        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_320px] gap-4">
          {/* List column */}
          <section className="min-w-0 space-y-2.5 order-2 lg:order-1">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex flex-wrap items-center gap-1">
                {(tab === 'tests' ? TEST_STATUS_FILTERS : PUNCH_STATUS_FILTERS).map((item) => {
                  const active =
                    tab === 'tests' ? testFilter === item.value : punchFilter === item.value;
                  return (
                    <button
                      key={item.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        if (tab === 'tests') setTestFilter(item.value as TestFilter);
                        else setPunchFilter(item.value as PunchFilter);
                      }}
                      className={`rounded-md border px-2 py-1 text-[10px] font-medium transition cursor-pointer ${
                        active
                          ? 'border-sky-400/60 bg-sky-400/10 text-sky-200'
                          : 'border-border bg-background/40 text-muted hover:text-foreground'
                      }`}
                    >
                      {item.label}{' '}
                      <span className="font-mono opacity-80">
                        {tab === 'tests'
                          ? testFilterCount(item.value as TestFilter)
                          : punchFilterCount(item.value as PunchFilter)}
                      </span>
                    </button>
                  );
                })}
              </div>
              <div className="relative flex-1 min-w-[160px]">
                <Search className="w-3.5 h-3.5 text-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  aria-label="Search field test plan"
                  placeholder={
                    tab === 'tests'
                      ? 'Search tests, targets, readings…'
                      : 'Search punch items, assignees…'
                  }
                  className="w-full h-8 rounded-lg border border-border bg-field-background pl-8 pr-2.5 text-xs text-foreground placeholder:text-muted focus:outline-none focus:border-sky-500/60"
                />
              </div>
            </div>

            {tab === 'tests' ? (
              filteredTests.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border p-8 text-center text-muted space-y-1">
                  <ClipboardList className="w-5 h-5 mx-auto opacity-60" />
                  <p className="text-xs">
                    {plan.tests.length === 0
                      ? 'No field tests planned yet.'
                      : 'No tests match this filter.'}
                  </p>
                  <p className="text-[11px]">
                    {canEdit
                      ? 'Generate standard tests for every device and cable, or add a test tied to a sheet, device, cable, or port.'
                      : 'Tests added by the project team will appear here.'}
                  </p>
                </div>
              ) : (
                <ul className="space-y-2.5 lg:max-h-[430px] lg:overflow-y-auto pr-1">
                  {filteredTests.map((test) => {
                    const statusMeta = FIELD_TEST_STATUS_META[test.status];
                    const sheetRef = resolveFieldTargetSheetLabel(test.target, sheets);
                    const targetLabel = resolveFieldTargetLabel(test.target, sheets);
                    const targetSummary =
                      test.target.targetType === 'sheet'
                        ? sheetRef
                        : `${sheetRef} · ${targetLabel}`;
                    const linkedPunch = getPunchItemsForTest(plan, test.id);
                    const activeLinkedPunch = linkedPunch.find((item) => item.status !== 'resolved');
                    const deleteKey = `test:${test.id}`;
                    const armedDelete = confirmDeleteKey === deleteKey;
                    return (
                      <li
                        key={test.id}
                        data-field-test={test.id}
                        className="rounded-xl border border-border bg-background/55 p-3 space-y-2"
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`inline-flex items-center rounded-full border px-1.5 py-0.5 text-[9.5px] font-mono uppercase ${statusMeta.bgClass} ${statusMeta.borderClass} ${statusMeta.textClass}`}
                          >
                            {statusMeta.label}
                          </span>
                          <span className="inline-flex items-center rounded-full border border-border bg-surface-secondary/50 px-1.5 py-0.5 text-[9.5px] font-mono text-muted">
                            {FIELD_TEST_CATEGORY_LABELS[test.category] || test.category}
                          </span>
                          <button
                            type="button"
                            onClick={() => onNavigateToTarget(test.target)}
                            className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-secondary/50 px-2 py-0.5 text-[10px] text-muted hover:text-foreground cursor-pointer max-w-full"
                            aria-label={`Open ${targetSummary} on the schematic`}
                            title="Open this target on the sheet"
                          >
                            <MapPin className="w-2.5 h-2.5 shrink-0" />
                            <span className="truncate">{targetSummary}</span>
                          </button>
                          {canEdit && (
                            <div className="ml-auto flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleEditTest(test)}
                                aria-label={`Edit field test ${test.title}`}
                                title="Edit test"
                                className="h-6 w-6 inline-flex items-center justify-center rounded-md border border-border text-muted hover:text-foreground hover:bg-default/50 cursor-pointer"
                              >
                                <Pencil className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteTest(test.id)}
                                aria-label={
                                  armedDelete
                                    ? `Confirm delete field test ${test.title}`
                                    : `Delete field test ${test.title}`
                                }
                                title={armedDelete ? 'Click again to confirm delete' : 'Delete test'}
                                className={`h-6 inline-flex items-center justify-center rounded-md border px-1.5 text-[10px] cursor-pointer ${
                                  armedDelete
                                    ? 'border-rose-500/60 bg-rose-500/15 text-rose-200 font-semibold'
                                    : 'border-border text-muted hover:text-rose-300 hover:bg-default/50 w-6'
                                }`}
                              >
                                {armedDelete ? 'Confirm?' : <Trash2 className="w-3 h-3" />}
                              </button>
                            </div>
                          )}
                        </div>

                        <div>
                          <div className="text-xs font-semibold text-foreground break-words">
                            {test.title}
                          </div>
                          {test.description && (
                            <div className="text-[10.5px] text-muted mt-0.5 break-words">
                              {test.description}
                            </div>
                          )}
                        </div>

                        {test.expectedResult && (
                          <div className="text-[11px] text-foreground/85 break-words">
                            <span className="text-muted">Expected:</span> {test.expectedResult}
                          </div>
                        )}

                        {canEdit ? (
                          <div className="space-y-1">
                            <Label
                              htmlFor={`ft-actual-${test.id}`}
                              className="text-[10px] text-muted"
                            >
                              Actual result / reading
                            </Label>
                            <TextArea
                              id={`ft-actual-${test.id}`}
                              aria-label={`Actual result for ${test.title}`}
                              rows={2}
                              fullWidth
                              placeholder="Record observed reading, signal status, or deviation..."
                              value={actualDrafts[test.id] ?? test.actualResult ?? ''}
                              onChange={(event) =>
                                setActualDrafts((prev) => ({
                                  ...prev,
                                  [test.id]: event.target.value,
                                }))
                              }
                              onBlur={(event) => handleCommitActualResult(test, event.target.value)}
                              className="px-2.5 py-1.5 text-[11px]"
                            />
                          </div>
                        ) : (
                          <div className="text-[11px] text-foreground/85 break-words">
                            <span className="text-muted">Actual:</span>{' '}
                            {test.actualResult || 'Not recorded yet'}
                          </div>
                        )}

                        {(test.testedBy || test.testedAt) && (
                          <div className="text-[10px] text-muted">
                            Result by {test.testedBy || '—'}
                            {test.testedAt ? ` · ${formatFieldDate(test.testedAt)}` : ''}
                          </div>
                        )}

                        {canEdit && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            {test.status !== 'passed' && (
                              <Button
                                size="sm"
                                variant="secondary"
                                onPress={() => handleSetTestStatus(test, 'passed')}
                                className="h-6 px-2 text-[10px] rounded-md border border-emerald-500/35 text-emerald-300 gap-1"
                              >
                                <CheckCircle2 className="w-3 h-3" />
                                Pass
                              </Button>
                            )}
                            {test.status !== 'failed' && (
                              <Button
                                size="sm"
                                variant="secondary"
                                onPress={() => handleSetTestStatus(test, 'failed')}
                                className="h-6 px-2 text-[10px] rounded-md border border-rose-500/35 text-rose-300 gap-1"
                              >
                                <AlertTriangle className="w-3 h-3" />
                                Fail
                              </Button>
                            )}
                            {test.status !== 'blocked' && (
                              <Button
                                size="sm"
                                variant="secondary"
                                onPress={() => handleSetTestStatus(test, 'blocked')}
                                className="h-6 px-2 text-[10px] rounded-md border border-amber-500/35 text-amber-300 gap-1"
                              >
                                <Clock className="w-3 h-3" />
                                Block
                              </Button>
                            )}
                            {test.status !== 'planned' && (
                              <Button
                                size="sm"
                                variant="ghost"
                                onPress={() => handleSetTestStatus(test, 'planned')}
                                className="h-6 px-2 text-[10px] rounded-md gap-1 text-muted"
                              >
                                <RotateCcw className="w-3 h-3" />
                                Reset
                              </Button>
                            )}
                          </div>
                        )}

                        {test.status === 'failed' && (
                          <div className="rounded-lg border border-rose-500/35 bg-rose-500/10 p-2 space-y-1.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-[10.5px] text-rose-200">
                                Failed test: create or review the linked punch item.
                              </span>
                              {canEdit && !activeLinkedPunch && (
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  onPress={() => handleCreatePunchFromTest(test)}
                                  className="h-6 px-2 text-[10px] rounded-md border border-rose-400/40 text-rose-100 gap-1 shrink-0"
                                >
                                  <Wrench className="w-3 h-3" />
                                  Create punch item
                                </Button>
                              )}
                            </div>
                            {linkedPunch.length > 0 && (
                              <div className="flex flex-wrap gap-1.5">
                                {linkedPunch.map((item) => (
                                  <button
                                    key={item.id}
                                    type="button"
                                    onClick={() => {
                                      setTab('punch');
                                      setPunchFilter('all');
                                      setSearch('');
                                    }}
                                    className="inline-flex items-center gap-1 rounded-full border border-border bg-background/60 px-2 py-0.5 text-[10px] text-muted hover:text-foreground cursor-pointer max-w-full"
                                    title="Open the linked punch list item"
                                  >
                                    <Wrench className="w-2.5 h-2.5 shrink-0" />
                                    <span className="truncate">
                                      {PUNCH_STATUS_META[item.status].label} · {item.title}
                                    </span>
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        )}

                        <div className="pt-0.5">
                          <CommissioningEvidenceSection
                            evidence={test.evidence || []}
                            status={test.status === 'failed' ? 'fault' : 'planned'}
                            capturedBy={test.testedBy || author}
                            onChange={(evidence) => handleTestEvidence(test, evidence)}
                            readOnly={!canEdit}
                            compact
                          />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )
            ) : filteredPunchItems.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border p-8 text-center text-muted space-y-1">
                <Wrench className="w-5 h-5 mx-auto opacity-60" />
                <p className="text-xs">
                  {plan.punchItems.length === 0
                    ? 'No punch items yet.'
                    : 'No punch items match this filter.'}
                </p>
                <p className="text-[11px]">
                  {canEdit
                    ? 'Add an issue tied to a sheet, device, cable, or port, or create one from a failed test.'
                    : 'Punch items added by the project team will appear here.'}
                </p>
              </div>
            ) : (
              <ul className="space-y-2.5 lg:max-h-[430px] lg:overflow-y-auto pr-1">
                {filteredPunchItems.map((item) => {
                  const severityMeta = PUNCH_SEVERITY_META[item.severity];
                  const statusMeta = PUNCH_STATUS_META[item.status];
                  const sheetRef = resolveFieldTargetSheetLabel(item.target, sheets);
                  const targetLabel = resolveFieldTargetLabel(item.target, sheets);
                  const targetSummary =
                    item.target.targetType === 'sheet'
                      ? sheetRef
                      : `${sheetRef} · ${targetLabel}`;
                  const sourceTest = item.sourceTestId
                    ? plan.tests.find((test) => test.id === item.sourceTestId)
                    : undefined;
                  const deleteKey = `punch:${item.id}`;
                  const armedDelete = confirmDeleteKey === deleteKey;
                  const resolutionDraft = resolutionDrafts[item.id] ?? '';
                  return (
                    <li
                      key={item.id}
                      data-punch-item={item.id}
                      className="rounded-xl border border-border bg-background/55 p-3 space-y-2"
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`inline-flex items-center rounded-full border px-1.5 py-0.5 text-[9.5px] font-mono uppercase ${severityMeta.bgClass} ${severityMeta.borderClass} ${severityMeta.textClass}`}
                        >
                          {severityMeta.label}
                        </span>
                        <span
                          className={`inline-flex items-center rounded-full border px-1.5 py-0.5 text-[9.5px] font-mono uppercase ${statusMeta.bgClass} ${statusMeta.borderClass} ${statusMeta.textClass}`}
                        >
                          {statusMeta.label}
                        </span>
                        <button
                          type="button"
                          onClick={() => onNavigateToTarget(item.target)}
                          className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-secondary/50 px-2 py-0.5 text-[10px] text-muted hover:text-foreground cursor-pointer max-w-full"
                          aria-label={`Open ${targetSummary} on the schematic`}
                          title="Open this target on the sheet"
                        >
                          <MapPin className="w-2.5 h-2.5 shrink-0" />
                          <span className="truncate">{targetSummary}</span>
                        </button>
                        {canEdit && (
                          <div className="ml-auto flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleEditPunch(item)}
                              aria-label={`Edit punch item ${item.title}`}
                              title="Edit punch item"
                              className="h-6 w-6 inline-flex items-center justify-center rounded-md border border-border text-muted hover:text-foreground hover:bg-default/50 cursor-pointer"
                            >
                              <Pencil className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeletePunch(item.id)}
                              aria-label={
                                armedDelete
                                  ? `Confirm delete punch item ${item.title}`
                                  : `Delete punch item ${item.title}`
                              }
                              title={armedDelete ? 'Click again to confirm delete' : 'Delete punch item'}
                              className={`h-6 inline-flex items-center justify-center rounded-md border px-1.5 text-[10px] cursor-pointer ${
                                armedDelete
                                  ? 'border-rose-500/60 bg-rose-500/15 text-rose-200 font-semibold'
                                  : 'border-border text-muted hover:text-rose-300 hover:bg-default/50 w-6'
                              }`}
                            >
                              {armedDelete ? 'Confirm?' : <Trash2 className="w-3 h-3" />}
                            </button>
                          </div>
                        )}
                      </div>

                      <div>
                        <div className="text-xs font-semibold text-foreground break-words">
                          {item.title}
                        </div>
                        {item.description && (
                          <div className="text-[11px] text-foreground/85 mt-0.5 whitespace-pre-wrap break-words">
                            {item.description}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-muted">
                        <span>Assigned: {item.assignedTo || 'Unassigned'}</span>
                        {item.dueDate && <span>Due: {item.dueDate}</span>}
                        {sourceTest && (
                          <button
                            type="button"
                            onClick={() => {
                              setTab('tests');
                              setTestFilter('all');
                              setSearch('');
                            }}
                            className="underline decoration-dotted hover:text-foreground cursor-pointer"
                          >
                            From failed test: {sourceTest.title}
                          </button>
                        )}
                      </div>

                      {item.status === 'resolved' ? (
                        <div className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 p-2 space-y-1">
                          <div className="text-[11px] text-emerald-100 whitespace-pre-wrap break-words">
                            <span className="text-emerald-300/80">Resolution:</span>{' '}
                            {item.resolutionNote || 'Resolved'}
                          </div>
                          <div className="text-[10px] text-muted">
                            Resolved by {item.resolvedBy || '—'}
                            {item.resolvedAt ? ` · ${formatFieldDate(item.resolvedAt)}` : ''}
                          </div>
                          {canEdit && (
                            <Button
                              size="sm"
                              variant="secondary"
                              onPress={() => handleReopenPunch(item)}
                              className="h-6 px-2 text-[10px] rounded-md border border-border gap-1"
                            >
                              <RotateCcw className="w-3 h-3" />
                              Reopen
                            </Button>
                          )}
                        </div>
                      ) : canEdit ? (
                        <div className="space-y-1.5">
                          <Label
                            htmlFor={`pi-resolution-${item.id}`}
                            className="text-[10px] text-muted"
                          >
                            Resolution note (required to resolve)
                          </Label>
                          <TextArea
                            id={`pi-resolution-${item.id}`}
                            aria-label={`Resolution note for ${item.title}`}
                            rows={2}
                            fullWidth
                            placeholder="Describe the fix, replacement, or retest result..."
                            value={resolutionDraft}
                            onChange={(event) =>
                              setResolutionDrafts((prev) => ({
                                ...prev,
                                [item.id]: event.target.value,
                              }))
                            }
                            className="px-2.5 py-1.5 text-[11px]"
                          />
                          <div className="flex flex-wrap items-center gap-1.5">
                            {item.status === 'open' && (
                              <Button
                                size="sm"
                                variant="secondary"
                                onPress={() => handleStartPunch(item)}
                                className="h-6 px-2 text-[10px] rounded-md border border-sky-500/35 text-sky-300 gap-1"
                              >
                                <Wrench className="w-3 h-3" />
                                Start Work
                              </Button>
                            )}
                            <Button
                              size="sm"
                              variant="secondary"
                              isDisabled={!resolutionDraft.trim()}
                              onPress={() => handleResolvePunch(item)}
                              className="h-6 px-2 text-[10px] rounded-md border border-emerald-500/35 text-emerald-300 gap-1"
                            >
                              <CheckCircle2 className="w-3 h-3" />
                              Resolve
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <div className="text-[11px] text-muted">Resolution note not recorded yet.</div>
                      )}

                      <div className="pt-0.5">
                        <CommissioningEvidenceSection
                          evidence={item.evidence || []}
                          status={item.status === 'resolved' ? 'verified' : 'fault'}
                          capturedBy={item.assignedTo || author}
                          onChange={(evidence) => handlePunchEvidence(item, evidence)}
                          readOnly={!canEdit}
                          compact
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Form column */}
          {canEdit && (
            <aside className="order-1 lg:order-2 lg:sticky lg:top-0 h-fit rounded-xl border border-border bg-background/55 p-3 space-y-2.5">
              {tab === 'tests' ? (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                      <ClipboardList className="w-3.5 h-3.5 text-sky-400" />
                      {editingTestId ? 'Edit Field Test' : 'Add Field Test'}
                    </h3>
                    {editingTestId && (
                      <button
                        type="button"
                        onClick={resetTestForm}
                        className="text-[10px] text-muted hover:text-foreground underline cursor-pointer"
                      >
                        Cancel edit
                      </button>
                    )}
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="ft-test-title" className="text-[10px] text-muted">
                      Test title
                    </Label>
                    <Input
                      id="ft-test-title"
                      aria-label="Field test title"
                      type="text"
                      fullWidth
                      placeholder="e.g. Verify HDMI signal at display"
                      value={testTitle}
                      onChange={(event) => setTestTitle(event.target.value)}
                      className="h-8 px-2.5 text-xs"
                    />
                  </div>

                  <div className="space-y-1">
                    <span className="text-[10px] text-muted block">Category</span>
                    <AppSelect
                      value={testCategory}
                      onChange={(value) => setTestCategory(value as FieldTestCategory)}
                      options={testCategoryOptions}
                      ariaLabel="Field test category"
                      size="xs"
                    />
                  </div>

                  <TargetPicker
                    draft={testTargetDraft}
                    onChange={setTestTargetDraft}
                    sheets={sheets}
                    idPrefix="ft-test-target"
                  />

                  <div className="space-y-1">
                    <Label htmlFor="ft-test-expected" className="text-[10px] text-muted">
                      Expected result
                    </Label>
                    <TextArea
                      id="ft-test-expected"
                      aria-label="Expected test result"
                      rows={2}
                      fullWidth
                      placeholder="e.g. 1080p60 signal locks, continuity under 1 ohm, relay switches"
                      value={testExpected}
                      onChange={(event) => setTestExpected(event.target.value)}
                      className="px-2.5 py-1.5 text-[11px]"
                    />
                  </div>

                  {testFormError && (
                    <p role="alert" className="text-[11px] text-amber-300">
                      {testFormError}
                    </p>
                  )}

                  <Button
                    size="sm"
                    variant="primary"
                    onPress={handleSubmitTest}
                    className="w-full h-8 text-[11px] gap-1.5"
                  >
                    <ClipboardList className="w-3.5 h-3.5" />
                    {editingTestId ? 'Update Test' : 'Add Test to Plan'}
                  </Button>
                  <p className="text-[10px] text-muted leading-relaxed">
                    Record results with Pass / Fail / Block on the test card. Failed tests can create
                    linked punch items.
                  </p>
                </>
              ) : (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                      <Wrench className="w-3.5 h-3.5 text-amber-400" />
                      {editingPunchId ? 'Edit Punch Item' : 'Add Punch Item'}
                    </h3>
                    {editingPunchId && (
                      <button
                        type="button"
                        onClick={resetPunchForm}
                        className="text-[10px] text-muted hover:text-foreground underline cursor-pointer"
                      >
                        Cancel edit
                      </button>
                    )}
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="ft-punch-title" className="text-[10px] text-muted">
                      Punch item title
                    </Label>
                    <Input
                      id="ft-punch-title"
                      aria-label="Punch item title"
                      type="text"
                      fullWidth
                      placeholder="e.g. Re-terminate HDMI at display"
                      value={punchTitle}
                      onChange={(event) => setPunchTitle(event.target.value)}
                      className="h-8 px-2.5 text-xs"
                    />
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="ft-punch-description" className="text-[10px] text-muted">
                      Issue description
                    </Label>
                    <TextArea
                      id="ft-punch-description"
                      aria-label="Punch item description"
                      rows={2}
                      fullWidth
                      placeholder="Describe the defect, missing part, or required rework..."
                      value={punchDescription}
                      onChange={(event) => setPunchDescription(event.target.value)}
                      className="px-2.5 py-1.5 text-[11px]"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1 min-w-0">
                      <span className="text-[10px] text-muted block">Severity</span>
                      <AppSelect
                        value={punchSeverity}
                        onChange={(value) => setPunchSeverity(value as PunchSeverity)}
                        options={severityOptions}
                        ariaLabel="Punch item severity"
                        size="xs"
                      />
                    </div>
                    <div className="space-y-1 min-w-0">
                      <Label htmlFor="ft-punch-due" className="text-[10px] text-muted">
                        Due date
                      </Label>
                      <Input
                        id="ft-punch-due"
                        aria-label="Punch item due date"
                        type="date"
                        fullWidth
                        value={punchDueDate}
                        onChange={(event) => setPunchDueDate(event.target.value)}
                        className="h-7 px-2 text-[11px] font-mono"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="ft-punch-assignee" className="text-[10px] text-muted">
                      Assigned to
                    </Label>
                    <Input
                      id="ft-punch-assignee"
                      aria-label="Punch item assignee"
                      type="text"
                      fullWidth
                      placeholder="e.g. Alex M. / AV Field Crew"
                      value={punchAssignedTo}
                      onChange={(event) => setPunchAssignedTo(event.target.value)}
                      className="h-8 px-2.5 text-xs"
                    />
                  </div>

                  <TargetPicker
                    draft={punchTargetDraft}
                    onChange={setPunchTargetDraft}
                    sheets={sheets}
                    idPrefix="ft-punch-target"
                  />

                  {punchFormError && (
                    <p role="alert" className="text-[11px] text-amber-300">
                      {punchFormError}
                    </p>
                  )}

                  <Button
                    size="sm"
                    variant="primary"
                    onPress={handleSubmitPunch}
                    className="w-full h-8 text-[11px] gap-1.5"
                  >
                    <Wrench className="w-3.5 h-3.5" />
                    {editingPunchId ? 'Update Punch Item' : 'Add Punch Item'}
                  </Button>
                  <p className="text-[10px] text-muted leading-relaxed">
                    Punch items stay open until a resolution note is recorded. Attach photos before
                    or after resolving.
                  </p>
                </>
              )}
            </aside>
          )}
        </div>

        {!canEdit && (
          <div className="flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
            <Lock className="w-3.5 h-3.5 shrink-0" />
            Viewer mode is read-only. You can review tests, punch items, and evidence photos, and
            jump to targets on the schematic.
          </div>
        )}
      </div>
    </AppModal>
  );
};
