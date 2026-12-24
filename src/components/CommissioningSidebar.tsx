import React, { useMemo, useState, useEffect } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  FileDown,
  FileUp,
  Lock,
  RotateCcw,
  Tag,
  CheckCheck,
  Cpu,
  Cable as CableIcon,
  PanelLeftClose,
} from 'lucide-react';
import {
  Button,
  SearchField,
  ToggleButton,
  ToggleButtonGroup,
} from '@heroui/react';
import { CanvasSheet } from '../types/cad';
import {
  CABLE_STATUS_META,
  DEVICE_STATUS_META,
  computeCommissioningStats,
  getCableCommissioningStatus,
  getDeviceCommissioningStatus,
  getProjectDevices,
  getUniqueProjectCables,
} from '../utils/commissioning';
import { ESCAPE_PRIORITY, useEscapeDismiss } from '../hooks/useEscapeDismiss';

export type CommissioningFilter = 'all' | 'remaining' | 'faults' | 'verified';
export type CommissioningEntityTab = 'cables' | 'devices';

interface CommissioningSidebarProps {
  sheets: CanvasSheet[];
  activeSheetId: string;
  selectedCableId: string | null;
  selectedDeviceId: string | null;
  entityTab: CommissioningEntityTab;
  onChangeEntityTab: (tab: CommissioningEntityTab) => void;
  onFocusCable: (cableId: string, sheetId: string) => void;
  onFocusDevice: (deviceId: string, sheetId: string) => void;
  onMarkCurrentSheetPulled: () => void;
  onResetCommissioningProgress: () => void;
  onOpenWireLabelStudio: (preselectedCableId?: string) => void;
  onOpenAsBuiltReport: () => void;
  onOpenFieldTestPlan: () => void;
  onOpenCommissioningImport: () => void;
  fieldTestIssueCount?: number;
  onCollapse?: () => void;
}

export const CommissioningSidebar: React.FC<CommissioningSidebarProps> = ({
  sheets,
  activeSheetId,
  selectedCableId,
  selectedDeviceId,
  entityTab,
  onChangeEntityTab,
  onFocusCable,
  onFocusDevice,
  onMarkCurrentSheetPulled,
  onResetCommissioningProgress,
  onOpenWireLabelStudio,
  onOpenAsBuiltReport,
  onOpenFieldTestPlan,
  onOpenCommissioningImport,
  fieldTestIssueCount = 0,
  onCollapse,
}) => {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<CommissioningFilter>('all');
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    if (!confirmReset) return;
    const t = window.setTimeout(() => setConfirmReset(false), 4000);
    return () => window.clearTimeout(t);
  }, [confirmReset]);

  useEscapeDismiss(
    confirmReset,
    () => setConfirmReset(false),
    ESCAPE_PRIORITY.POPOVER_INLINE_CANCEL
  );

  const stats = useMemo(() => computeCommissioningStats(sheets), [sheets]);
  const uniqueCables = useMemo(() => getUniqueProjectCables(sheets), [sheets]);
  const allDevices = useMemo(() => getProjectDevices(sheets), [sheets]);
  const activeSheet = sheets.find((s) => s.id === activeSheetId) || sheets[0];

  const filteredCables = useMemo(() => {
    const q = search.trim().toLowerCase();
    return uniqueCables.filter((entry) => {
      const status = getCableCommissioningStatus(entry.cable);
      if (filter === 'remaining' && status === 'verified') return false;
      if (filter === 'faults' && status !== 'fault') return false;
      if (filter === 'verified' && status !== 'verified') return false;

      if (!q) return true;
      const fromName =
        entry.fromDevice?.deviceTag || entry.fromDevice?.customName || entry.fromDevice?.model || '';
      const toName =
        entry.toDevice?.deviceTag || entry.toDevice?.customName || entry.toDevice?.model || '';
      return (
        entry.cable.cableIdTag.toLowerCase().includes(q) ||
        fromName.toLowerCase().includes(q) ||
        toName.toLowerCase().includes(q) ||
        entry.cable.signalCategory.toLowerCase().includes(q) ||
        (entry.cable.commissioning?.faultNote || '').toLowerCase().includes(q) ||
        (entry.cable.commissioning?.signalTestNote || '').toLowerCase().includes(q)
      );
    });
  }, [uniqueCables, search, filter]);

  const filteredDevices = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allDevices.filter((entry) => {
      const status = getDeviceCommissioningStatus(entry.device);
      if (filter === 'remaining' && status === 'verified') return false;
      if (filter === 'faults' && status !== 'fault') return false;
      if (filter === 'verified' && status !== 'verified') return false;

      if (!q) return true;
      const d = entry.device;
      return (
        (d.deviceTag || '').toLowerCase().includes(q) ||
        (d.customName || '').toLowerCase().includes(q) ||
        d.model.toLowerCase().includes(q) ||
        d.manufacturer.toLowerCase().includes(q) ||
        (d.location || '').toLowerCase().includes(q) ||
        (d.commissioning?.serialNumber || '').toLowerCase().includes(q) ||
        (d.commissioning?.macAddress || '').toLowerCase().includes(q) ||
        (d.commissioning?.notes || '').toLowerCase().includes(q)
      );
    });
  }, [allDevices, search, filter]);

  const handleResetClick = () => {
    if (!confirmReset) {
      setConfirmReset(true);
      return;
    }
    setConfirmReset(false);
    onResetCommissioningProgress();
  };

  const currentSheetUnpulledCount = useMemo(() => {
    if (!activeSheet) return 0;
    return activeSheet.cables.filter((c) => getCableCommissioningStatus(c) === 'unpulled').length;
  }, [activeSheet]);

  return (
    <aside
      aria-label="Commissioning Progress and Punch-List Navigator"
      className="w-72 bg-surface border-r border-border flex flex-col shrink-0 select-none overflow-hidden"
    >
      {/* Top Progress Header */}
      <div className="p-3.5 border-b border-border space-y-2.5 bg-surface-secondary/50 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <ClipboardCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            <h2 className="text-xs font-semibold text-foreground truncate">
              Field Commissioning
            </h2>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="inline-flex items-center gap-1 text-[10px] font-mono text-amber-300 shrink-0">
              <Lock className="w-3 h-3" />
              <span>Locked</span>
            </span>
            {onCollapse && (
              <Button
                isIconOnly
                size="sm"
                variant="ghost"
                onPress={onCollapse}
                aria-label="Collapse Commissioning Checklist"
                className="h-6 w-6 min-w-6 rounded-md text-muted hover:text-foreground"
              >
                <PanelLeftClose className="w-3.5 h-3.5" />
              </Button>
            )}
          </div>
        </div>

        {/* Overall Completion Bar */}
        <div className="space-y-1.5">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[11px] text-muted">Project Verification</span>
            <span
              data-testid="commissioning-overall-pct"
              className="font-mono text-xs font-semibold text-foreground tabular-nums"
            >
              {stats.completionPercent}%
            </span>
          </div>
          <div className="h-1.5 w-full bg-background rounded-full overflow-hidden border border-border/80">
            <div
              className="h-full bg-emerald-500 transition-all duration-150"
              style={{ width: `${stats.completionPercent}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-muted">
            <span data-testid="commissioning-cable-count">
              Cables <strong className="text-foreground">{stats.verifiedCables}/{stats.totalCables}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span data-testid="commissioning-device-count">
              Devices <strong className="text-foreground">{stats.verifiedDevices}/{stats.totalDevices}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span className={stats.faultItems > 0 ? 'text-rose-400 font-semibold' : 'text-emerald-400'}>
              {stats.faultItems} Fault{stats.faultItems === 1 ? '' : 's'}
            </span>
          </div>
        </div>
      </div>

      {/* Entity Toggle + Search + Segmented Status Filters */}
      <div className="p-3 border-b border-border space-y-2.5 shrink-0 bg-background/40">
        <ToggleButtonGroup
          aria-label="Commissioning Entity Type"
          selectionMode="single"
          disallowEmptySelection
          size="sm"
          selectedKeys={new Set([entityTab])}
          onSelectionChange={(keys) => {
            const first = Array.from(keys)[0] as CommissioningEntityTab | undefined;
            if (first) onChangeEntityTab(first);
          }}
          className="w-full !grid grid-cols-2 gap-0.5 bg-background p-0.5 rounded-lg border border-border"
        >
          <ToggleButton
            id="cables"
            className="w-full h-7 px-2 text-[11px] font-medium rounded-md gap-1.5 justify-center whitespace-nowrap data-[selected]:bg-surface-tertiary data-[selected]:text-sky-300"
          >
            <CableIcon className="w-3.5 h-3.5 shrink-0" />
            <span className="font-mono tabular-nums">Cables ({stats.totalCables})</span>
          </ToggleButton>
          <ToggleButton
            id="devices"
            className="w-full h-7 px-2 text-[11px] font-medium rounded-md gap-1.5 justify-center whitespace-nowrap data-[selected]:bg-surface-tertiary data-[selected]:text-sky-300"
          >
            <Cpu className="w-3.5 h-3.5 shrink-0" />
            <span className="font-mono tabular-nums">Devices ({stats.totalDevices})</span>
          </ToggleButton>
        </ToggleButtonGroup>

        <SearchField
          aria-label="Search commissioning items"
          value={search}
          onChange={setSearch}
          className="w-full"
        >
          <SearchField.Group className="h-8 bg-field-background border border-field-border rounded-lg px-2 gap-1.5">
            <SearchField.SearchIcon className="w-3.5 h-3.5 text-muted shrink-0" />
            <SearchField.Input
              placeholder={
                entityTab === 'cables'
                  ? 'Filter Cable ID, device, fault...'
                  : 'Filter Tag, model, S/N, MAC...'
              }
              className="text-xs bg-transparent text-foreground placeholder:text-field-placeholder"
            />
            <SearchField.ClearButton className="w-4 h-4" />
          </SearchField.Group>
        </SearchField>

        <ToggleButtonGroup
          aria-label="Commissioning Status Filter"
          selectionMode="single"
          disallowEmptySelection
          size="sm"
          selectedKeys={new Set([filter])}
          onSelectionChange={(keys) => {
            const first = Array.from(keys)[0] as CommissioningFilter | undefined;
            if (first) setFilter(first);
          }}
          className="w-full !grid grid-cols-4 gap-0.5 bg-background p-0.5 rounded-lg border border-border"
        >
          <ToggleButton
            id="all"
            className="w-full h-6 px-1 text-[10.5px] rounded-md justify-center whitespace-nowrap data-[selected]:bg-surface-tertiary data-[selected]:text-foreground"
          >
            All
          </ToggleButton>
          <ToggleButton
            id="remaining"
            className="w-full h-6 px-1 text-[10.5px] rounded-md justify-center whitespace-nowrap data-[selected]:bg-surface-tertiary data-[selected]:text-sky-300"
          >
            Remaining
          </ToggleButton>
          <ToggleButton
            id="faults"
            className="w-full h-6 px-1 text-[10.5px] rounded-md justify-center whitespace-nowrap data-[selected]:bg-rose-500/20 data-[selected]:text-rose-300"
          >
            Faults
          </ToggleButton>
          <ToggleButton
            id="verified"
            className="w-full h-6 px-1 text-[10.5px] rounded-md justify-center whitespace-nowrap data-[selected]:bg-emerald-500/20 data-[selected]:text-emerald-300"
          >
            Verified
          </ToggleButton>
        </ToggleButtonGroup>
      </div>

      {/* Scrollable Punch-List Rows */}
      <div className="flex-1 overflow-y-auto divide-y divide-separator/70">
        {entityTab === 'cables' ? (
          filteredCables.length === 0 ? (
            <div className="p-6 text-center space-y-1.5">
              {filter === 'faults' ? (
                <>
                  <CheckCircle2 className="w-6 h-6 text-emerald-400 mx-auto" />
                  <p className="text-xs font-medium text-foreground">
                    0 open cable faults
                  </p>
                  <p className="text-[11px] text-muted">
                    Ready for client sign-off.
                  </p>
                </>
              ) : (
                <p className="text-xs text-muted">No cables match the current filter.</p>
              )}
            </div>
          ) : (
            filteredCables.map((entry) => {
              const status = getCableCommissioningStatus(entry.cable);
              const meta = CABLE_STATUS_META[status];
              const isSelected = selectedCableId === entry.cable.id;
              const fromTag =
                entry.fromDevice?.deviceTag || entry.fromDevice?.model || 'Src';
              const toTag =
                entry.toDevice?.deviceTag || entry.toDevice?.model || 'Dst';

              return (
                <button
                  key={entry.cable.id}
                  type="button"
                  onClick={() => onFocusCable(entry.cable.id, entry.primarySheetId)}
                  aria-label={`Inspect cable ${entry.cable.cableIdTag}, status ${meta.label}`}
                  className={`w-full text-left px-3.5 py-2.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-sky-400 ${
                    isSelected
                      ? 'bg-accent/15 text-foreground'
                      : 'hover:bg-surface-secondary/70 text-foreground/90'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-foreground truncate">
                      {entry.cable.cableIdTag}
                    </span>
                    <span className={`inline-flex items-center gap-1 font-mono text-[10px] font-semibold shrink-0 ${meta.textClass}`}>
                      {status === 'verified' && <CheckCircle2 className="w-3 h-3" />}
                      {status === 'fault' && <AlertTriangle className="w-3 h-3" />}
                      <span>{meta.shortLabel}</span>
                    </span>
                  </div>
                  <div className="mt-0.5 flex items-center justify-between gap-2 text-[10.5px] text-muted">
                    <span className="truncate font-mono">
                      {fromTag} → {toTag}
                    </span>
                    <span className="font-mono text-[10px] shrink-0 tabular-nums">
                      {entry.sheetNumbers.join('/')}
                    </span>
                  </div>
                  {status === 'fault' && entry.cable.commissioning?.faultNote && (
                    <p className="mt-1 text-[10.5px] text-rose-300/90 truncate">
                      {entry.cable.commissioning.faultNote}
                    </p>
                  )}
                </button>
              );
            })
          )
        ) : filteredDevices.length === 0 ? (
          <div className="p-6 text-center space-y-1.5">
            {filter === 'faults' ? (
              <>
                <CheckCircle2 className="w-6 h-6 text-emerald-400 mx-auto" />
                <p className="text-xs font-medium text-foreground">
                  0 open device faults
                </p>
                <p className="text-[11px] text-muted">
                  All devices nominal.
                </p>
              </>
            ) : (
              <p className="text-xs text-muted">No devices match the current filter.</p>
            )}
          </div>
        ) : (
          filteredDevices.map((entry) => {
            const d = entry.device;
            const status = getDeviceCommissioningStatus(d);
            const meta = DEVICE_STATUS_META[status];
            const isSelected = selectedDeviceId === d.id;
            const tag = d.deviceTag || d.customName || d.model;
            const hasSn = Boolean(d.commissioning?.serialNumber?.trim());
            const hasMac = Boolean(d.commissioning?.macAddress?.trim());

            return (
              <button
                key={d.id}
                type="button"
                onClick={() => onFocusDevice(d.id, entry.sheetId)}
                aria-label={`Inspect device ${tag}, status ${meta.label}`}
                className={`w-full text-left px-3.5 py-2.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-sky-400 ${
                  isSelected
                    ? 'bg-accent/15 text-foreground'
                    : 'hover:bg-surface-secondary/70 text-foreground/90'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold text-foreground truncate">
                    {tag}
                  </span>
                  <span className={`inline-flex items-center gap-1 font-mono text-[10px] font-semibold shrink-0 ${meta.textClass}`}>
                    {status === 'verified' && <CheckCircle2 className="w-3 h-3" />}
                    {status === 'fault' && <AlertTriangle className="w-3 h-3" />}
                    <span>{meta.shortLabel}</span>
                  </span>
                </div>
                <div className="mt-0.5 flex items-center justify-between gap-2 text-[10.5px] text-muted">
                  <span className="truncate">
                    {d.manufacturer} {d.model}
                  </span>
                  <span className="font-mono text-[10px] shrink-0">{entry.sheetNumber}</span>
                </div>
                {(hasSn || hasMac) && (
                  <div className="mt-1 flex items-center gap-2 text-[10px] font-mono text-sky-300/90">
                    {hasSn && <span>S/N Logged</span>}
                    {hasSn && hasMac && <span aria-hidden="true" className="text-muted">·</span>}
                    {hasMac && <span>MAC Logged</span>}
                  </div>
                )}
              </button>
            );
          })
        )}
      </div>

      {/* Bulk Field Actions & Deliverable Triggers */}
      <div className="p-3 border-t border-border bg-surface-secondary/60 space-y-2 shrink-0">
        <div className="flex items-center gap-1.5">
          <Button
            size="sm"
            variant="secondary"
            onPress={onMarkCurrentSheetPulled}
            isDisabled={currentSheetUnpulledCount === 0}
            aria-label="Mark current sheet cables as pulled"
            className="flex-1 h-7 px-2 text-[11px] rounded-lg border border-border whitespace-nowrap gap-1"
          >
            <CheckCheck className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <span className="truncate">
              Mark {activeSheet?.sheetNumber} Pulled
            </span>
          </Button>
          <Button
            size="sm"
            variant={confirmReset ? 'danger' : 'ghost'}
            onPress={handleResetClick}
            aria-label={confirmReset ? 'Confirm Reset Progress' : 'Reset Commissioning Progress'}
            className={`h-7 px-2 text-[11px] rounded-lg border whitespace-nowrap shrink-0 gap-1 ${
              confirmReset
                ? 'border-rose-500/60 font-semibold'
                : 'border-border text-muted hover:text-rose-300'
            }`}
          >
            <RotateCcw className="w-3 h-3 shrink-0" />
            <span>{confirmReset ? 'Confirm?' : 'Reset'}</span>
          </Button>
        </div>

        <Button
          size="sm"
          variant="secondary"
          onPress={onOpenFieldTestPlan}
          aria-label="Open Field Test Plan and Punch List"
          className="w-full h-8 px-2 text-[11px] font-medium rounded-lg border border-border whitespace-nowrap gap-1.5"
        >
          <ClipboardList className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <span>Field Tests &amp; Punch List</span>
          {fieldTestIssueCount > 0 && (
            <span className="ml-auto min-w-5 h-4 px-1 rounded-full bg-amber-500/20 border border-amber-500/40 text-amber-200 text-[10px] font-mono flex items-center justify-center">
              {fieldTestIssueCount}
            </span>
          )}
        </Button>

        <Button
          size="sm"
          variant="secondary"
          onPress={onOpenCommissioningImport}
          aria-label="Import commissioning test data from a spreadsheet"
          className="w-full h-8 px-2 text-[11px] font-medium rounded-lg border border-border whitespace-nowrap gap-1.5"
        >
          <FileUp className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span>Import Test Data</span>
        </Button>

        <div className="grid grid-cols-2 gap-1.5">
          <Button
            size="sm"
            variant="secondary"
            onPress={() => onOpenWireLabelStudio(selectedCableId || undefined)}
            className="h-8 px-2 text-[11px] font-medium rounded-lg border border-border whitespace-nowrap gap-1.5"
          >
            <Tag className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <span>Wire Labels</span>
          </Button>
          <Button
            size="sm"
            variant="primary"
            onPress={onOpenAsBuiltReport}
            className="h-8 px-2 text-[11px] font-medium rounded-lg whitespace-nowrap gap-1.5"
          >
            <FileDown className="w-3.5 h-3.5 shrink-0" />
            <span>As-Built PDF</span>
          </Button>
        </div>
      </div>
    </aside>
  );
};
