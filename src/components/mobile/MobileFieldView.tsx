import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Cable,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  Cpu,
  FilePlus2,
  FileSpreadsheet,
  FolderOpen,
  Layers,
  LayoutGrid,
  LayoutTemplate,
  MapPin,
  Monitor,
  QrCode,
  Save,
  Search,
  Server,
  SlidersHorizontal,
  Tag,
  Wrench,
  X,
} from 'lucide-react';
import {
  CableCommissioningRecord,
  CableCommissioningStatus,
  CableConnection,
  CanvasSheet,
  DeviceCommissioningRecord,
  EuroblockDisplayMode,
  ProjectMetadata,
  SignalCategory,
} from '../../types/cad';
import {
  CABLE_STATUS_META,
  DEVICE_STATUS_META,
  getCableCommissioningStatus,
} from '../../utils/commissioning';
import {
  buildDeviceGroups,
  buildFieldProjectIndex,
  FieldDeviceRecord,
  filterFieldDevices,
  getDevicePrimaryTag,
  MobileGroupMode,
  SIGNAL_CATEGORY_LABELS,
} from '../../utils/mobileField';
import { IsolatedDeviceView } from './IsolatedDeviceView';
import { CommissioningBottomSheet } from './CommissioningBottomSheet';
import type { TerminationContextCable } from '../TerminationLibraryModal';

type MobileBottomTab = 'devices' | 'cables' | 'sheets';
type CableListFilter = 'all' | 'unpulled' | 'in-progress' | 'verified' | 'fault';

interface MobileFieldViewProps {
  metadata: ProjectMetadata;
  sheets: CanvasSheet[];
  activeSheetId: string;
  euroblockMode: EuroblockDisplayMode;
  activeColorStandard: Record<SignalCategory, string>;
  onSelectSheet: (sheetId: string) => void;
  onChangeEuroblockMode: (mode: EuroblockDisplayMode) => void;
  onTogglePortExpand: (deviceId: string, portId: string, isOutput: boolean) => void;
  onSetAllDeviceCsxExpanded: (deviceId: string, expanded: boolean) => void;
  onUpdateCableCommissioning: (cableId: string, commissioning: CableCommissioningRecord) => void;
  onUpdateDeviceCommissioning: (deviceId: string, commissioning: DeviceCommissioningRecord) => void;
  onSwitchToCanvas: () => void;
  onOpenCableSchedule: () => void;
  onOpenWireLabelStudio: (cableId?: string) => void;
  onOpenBom: () => void;
  onOpenRack: () => void;
  onOpenAsBuiltReport: () => void;
  onOpenFieldTestPlan: () => void;
  onOpenTemplatesModal: () => void;
  onOpenTerminationLibrary: (detailId?: string, context?: TerminationContextCable) => void;
  onNewProject: () => void;
  onOpenProject: () => void;
  onSaveProject: () => void;
  justSaved: boolean;
  onOpenQrLabels?: () => void;
  onOpenImportDevices?: () => void;
  scanFocus?: { deviceId?: string; cableId?: string; nonce: number } | null;
}

export const MobileFieldView: React.FC<MobileFieldViewProps> = ({
  metadata,
  sheets,
  activeSheetId,
  euroblockMode,
  activeColorStandard,
  onSelectSheet,
  onChangeEuroblockMode,
  onTogglePortExpand,
  onSetAllDeviceCsxExpanded,
  onUpdateCableCommissioning,
  onUpdateDeviceCommissioning,
  onSwitchToCanvas,
  onOpenCableSchedule,
  onOpenWireLabelStudio,
  onOpenBom,
  onOpenRack,
  onOpenAsBuiltReport,
  onOpenFieldTestPlan,
  onOpenTemplatesModal,
  onOpenTerminationLibrary,
  onNewProject,
  onOpenProject,
  onSaveProject,
  justSaved,
  onOpenQrLabels,
  onOpenImportDevices,
  scanFocus,
}) => {
  const [activeTab, setActiveTab] = useState<MobileBottomTab>('devices');
  const [scopeAllSheets, setScopeAllSheets] = useState(false);
  const [groupBy, setGroupBy] = useState<MobileGroupMode>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [needsActionOnly, setNeedsActionOnly] = useState(false);
  const [collapsedGroupIds, setCollapsedGroupIds] = useState<Set<string>>(new Set());

  // Cable directory filter state
  const [cableSearch, setCableSearch] = useState('');
  const [cableFilter, setCableFilter] = useState<CableListFilter>('all');

  // Device isolation & signal-chain hop history
  const [isolatedDeviceId, setIsolatedDeviceId] = useState<string | null>(null);
  const [navHistory, setNavHistory] = useState<string[]>([]);

  // Active commissioning bottom sheet target
  const [commissioningCableId, setCommissioningCableId] = useState<string | null>(null);
  const [commissioningDeviceId, setCommissioningDeviceId] = useState<string | null>(null);

  const currentSheet = useMemo(
    () => sheets.find((s) => s.id === activeSheetId) || sheets[0],
    [sheets, activeSheetId]
  );

  const projectIndex = useMemo(
    () => buildFieldProjectIndex(sheets, scopeAllSheets ? undefined : activeSheetId),
    [sheets, scopeAllSheets, activeSheetId]
  );

  // Filter devices by search query (supports device tags, models, IPs, locations, AND Cable IDs)
  const { devices: filteredDevices, matchedCableIds } = useMemo(
    () => filterFieldDevices(projectIndex.devices, searchQuery, needsActionOnly),
    [projectIndex.devices, searchQuery, needsActionOnly]
  );

  const deviceGroups = useMemo(
    () => buildDeviceGroups(filteredDevices, groupBy, activeColorStandard),
    [filteredDevices, groupBy, activeColorStandard]
  );

  // Resolve isolated device (supports hopping to cross-sheet devices seamlessly)
  const isolatedRecord = useMemo(() => {
    if (!isolatedDeviceId) return null;
    return projectIndex.allDevicesById.get(isolatedDeviceId) || null;
  }, [isolatedDeviceId, projectIndex.allDevicesById]);

  const breadcrumbRecords = useMemo(() => {
    return navHistory
      .map((id) => projectIndex.allDevicesById.get(id))
      .filter((r): r is FieldDeviceRecord => Boolean(r));
  }, [navHistory, projectIndex.allDevicesById]);

  // Filtered cables for the Cables tab
  const filteredCables = useMemo(() => {
    const q = cableSearch.trim().toLowerCase();
    return projectIndex.cables.filter((entry) => {
      const status: CableCommissioningStatus = getCableCommissioningStatus(entry.cable);
      if (cableFilter === 'unpulled' && status !== 'unpulled') return false;
      if (
        cableFilter === 'in-progress' &&
        status !== 'pulled' &&
        status !== 'terminated' &&
        status !== 'tested'
      ) {
        return false;
      }
      if (cableFilter === 'verified' && status !== 'verified') return false;
      if (cableFilter === 'fault' && status !== 'fault') return false;

      if (!q) return true;
      const fromTag = entry.fromDevice ? getDevicePrimaryTag(entry.fromDevice) : '';
      const toTag = entry.toDevice ? getDevicePrimaryTag(entry.toDevice) : '';
      return (
        entry.cable.cableIdTag.toLowerCase().includes(q) ||
        entry.cable.cableType.toLowerCase().includes(q) ||
        (entry.cable.cableModelName || '').toLowerCase().includes(q) ||
        fromTag.toLowerCase().includes(q) ||
        toTag.toLowerCase().includes(q) ||
        entry.fromPortName.toLowerCase().includes(q) ||
        entry.toPortName.toLowerCase().includes(q) ||
        SIGNAL_CATEGORY_LABELS[entry.cable.signalCategory].toLowerCase().includes(q)
      );
    });
  }, [projectIndex.cables, cableSearch, cableFilter]);

  const activeCommissionCable: CableConnection | null = useMemo(() => {
    if (!commissioningCableId) return null;
    return projectIndex.cableById.get(commissioningCableId)?.cable || null;
  }, [commissioningCableId, projectIndex.cableById]);

  const activeCommissionDevice: FieldDeviceRecord | null = useMemo(() => {
    if (!commissioningDeviceId) return null;
    return projectIndex.allDevicesById.get(commissioningDeviceId) || null;
  }, [commissioningDeviceId, projectIndex.allDevicesById]);

  // Overall progress metrics for scoped view
  const scopeStats = useMemo(() => {
    const totalCables = projectIndex.cables.length;
    const verifiedCables = projectIndex.cables.filter(
      (c) => getCableCommissioningStatus(c.cable) === 'verified'
    ).length;
    const faultCables = projectIndex.cables.filter(
      (c) => getCableCommissioningStatus(c.cable) === 'fault'
    ).length;
    return {
      totalDevices: projectIndex.devices.length,
      totalCables,
      verifiedCables,
      faultCables,
    };
  }, [projectIndex]);

  const handleOpenDevice = (deviceId: string) => {
    const rec = projectIndex.allDevicesById.get(deviceId);
    if (rec && !scopeAllSheets && rec.sheetId !== activeSheetId) {
      onSelectSheet(rec.sheetId);
    }
    setIsolatedDeviceId(deviceId);
    setNavHistory([deviceId]);
  };

  // Jump to a scanned QR label target (cable or device) and open its field sheet.
  useEffect(() => {
    if (!scanFocus) return;
    if (scanFocus.cableId) {
      const entry = projectIndex.cableById.get(scanFocus.cableId);
      if (entry) {
        if (!scopeAllSheets && entry.primarySheetId !== activeSheetId) {
          onSelectSheet(entry.primarySheetId);
        }
        setScopeAllSheets(false);
        setActiveTab('cables');
        setCommissioningDeviceId(null);
        setIsolatedDeviceId(null);
        setCommissioningCableId(entry.cable.id);
      }
      return;
    }
    if (scanFocus.deviceId) {
      const rec = projectIndex.allDevicesById.get(scanFocus.deviceId);
      if (rec) {
        setScopeAllSheets(false);
        setActiveTab('devices');
        onSelectSheet(rec.sheetId);
        handleOpenDevice(rec.device.id);
        setCommissioningCableId(null);
        setCommissioningDeviceId(rec.device.id);
      }
    }
    // Only react to a new scan target signal.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scanFocus?.nonce]);

  const handleHopToDevice = (deviceId: string) => {
    const rec = projectIndex.allDevicesById.get(deviceId);
    if (rec && rec.sheetId !== activeSheetId && !scopeAllSheets) {
      onSelectSheet(rec.sheetId);
    }
    setIsolatedDeviceId(deviceId);
    setNavHistory((prev) => {
      const existingIdx = prev.indexOf(deviceId);
      if (existingIdx >= 0) return prev.slice(0, existingIdx + 1);
      return [...prev, deviceId];
    });
  };

  const handleJumpBreadcrumb = (deviceId: string) => {
    const idx = navHistory.indexOf(deviceId);
    if (idx < 0) return;
    setNavHistory((prev) => prev.slice(0, idx + 1));
    setIsolatedDeviceId(deviceId);
  };

  const handleBackFromDevice = () => {
    if (navHistory.length > 1) {
      const nextHist = navHistory.slice(0, -1);
      setNavHistory(nextHist);
      setIsolatedDeviceId(nextHist[nextHist.length - 1]);
    } else {
      setIsolatedDeviceId(null);
      setNavHistory([]);
    }
  };

  const toggleGroupCollapse = (groupId: string) => {
    setCollapsedGroupIds((prev) => {
      const next = new Set(prev);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    });
  };

  const renderDeviceRow = (rec: FieldDeviceRecord, highlightSignal?: SignalCategory) => {
    const isSelected = isolatedDeviceId === rec.device.id;
    const devStatusMeta = DEVICE_STATUS_META[rec.deviceStatus];
    const matchingCables = highlightSignal
      ? rec.allCables.filter((c) => c.cable.signalCategory === highlightSignal)
      : rec.allCables;
    const inCount = matchingCables.filter((c) => c.direction === 'in').length;
    const outCount = matchingCables.filter((c) => c.direction === 'out').length;
    const loc = rec.device.commissioning?.installedLocation || rec.device.location;

    return (
      <button
        key={`${highlightSignal || 'all'}-${rec.device.id}`}
        type="button"
        onClick={() => handleOpenDevice(rec.device.id)}
        className={`w-full min-h-[68px] px-3.5 py-3 text-left flex items-center justify-between gap-3 transition-colors cursor-pointer border-b border-separator/80 last:border-b-0 ${
          isSelected
            ? 'bg-accent/12'
            : 'bg-surface hover:bg-surface-secondary/75 active:bg-surface-secondary'
        }`}
      >
        <div className="min-w-0 flex-1 space-y-1">
          {/* Primary line: Tag + Title */}
          <div className="flex items-baseline gap-2 min-w-0">
            <span className="font-mono text-sm font-bold text-foreground shrink-0">
              {rec.primaryTag}
            </span>
            <span className="text-xs font-medium text-foreground/85 truncate">
              {rec.displayTitle}
            </span>
          </div>

          {/* Unboxed metadata line */}
          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-muted">
            <span className="truncate max-w-[180px]">
              {rec.device.manufacturer} {rec.device.model}
            </span>
            {loc && (
              <>
                <span aria-hidden="true">·</span>
                <span className="truncate max-w-[130px]">{loc}</span>
              </>
            )}
            {scopeAllSheets && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono">{rec.sheetNumber}</span>
              </>
            )}
          </div>

          {/* Quiet I/O, CS-X, and commissioning status telemetry line */}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono tabular-nums">
            <span className="text-muted">
              {inCount} in / {outCount} out
            </span>
            {rec.csxPortCount > 0 && (
              <>
                <span className="text-muted/50" aria-hidden="true">
                  ·
                </span>
                <span className="text-sky-300/90">
                  {rec.csxPortCount} CS-X
                </span>
              </>
            )}
            <span className="text-muted/50" aria-hidden="true">
              ·
            </span>
            {rec.faultCableCount > 0 || rec.deviceStatus === 'fault' ? (
              <span className="inline-flex items-center gap-1 text-rose-300 font-semibold">
                <AlertTriangle className="w-3 h-3 shrink-0" />
                <span>
                  {rec.faultCableCount > 0 ? `${rec.faultCableCount} fault` : 'Device fault'}
                </span>
              </span>
            ) : rec.allCables.length > 0 &&
              rec.verifiedCableCount === rec.allCables.length &&
              rec.deviceStatus === 'verified' ? (
              <span className="inline-flex items-center gap-1 text-emerald-300 font-semibold">
                <CheckCircle2 className="w-3 h-3 shrink-0" />
                <span>Verified</span>
              </span>
            ) : (
              <span className={devStatusMeta.textClass}>
                {rec.allCables.length > 0
                  ? `${rec.verifiedCableCount}/${rec.allCables.length} cables`
                  : devStatusMeta.shortLabel}
              </span>
            )}
          </div>
        </div>

        <ChevronRight className="w-4 h-4 text-muted shrink-0" />
      </button>
    );
  };

  // Master Directory Content (Devices / Cables / Sheets)
  const directoryPane = (
    <div className="flex flex-col flex-1 min-h-0 bg-background">
      {/* Compact Sticky Top Bar (52px) */}
      <header className="h-[52px] px-3.5 bg-surface/95 backdrop-blur-md border-b border-border flex items-center justify-between gap-2 shrink-0 z-20">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-md ring-1 ring-border overflow-hidden shrink-0">
            <svg
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 32 32"
              width="28"
              height="28"
              fill="none"
              aria-label="SchemAV Logo"
            >
              <rect width="32" height="32" rx="7" fill="#0F172A" />
              <path
                d="M 21 8 H 11 L 9 10 V 14 L 11 16 H 21 L 23 18 V 22 L 21 24 H 11"
                stroke="#0284C7"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle cx="23" cy="8" r="2" fill="#0F172A" stroke="#00E5FF" strokeWidth="2" />
              <circle cx="9" cy="24" r="2" fill="#0F172A" stroke="#00E5FF" strokeWidth="2" />
            </svg>
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-sm font-semibold text-foreground truncate">
                {metadata.name}
              </span>
            </div>
            <div className="text-[11px] text-muted font-mono tabular-nums truncate">
              {scopeAllSheets
                ? `All ${sheets.length} Sheets`
                : `${currentSheet?.sheetNumber || ''} · ${currentSheet?.name || ''}`}
            </div>
          </div>
        </div>

        {/* Switch to Full CAD Canvas Button */}
        <button
          type="button"
          onClick={onSwitchToCanvas}
          className="min-h-[38px] px-2.5 rounded-xl border border-border bg-background hover:bg-surface-secondary text-xs font-medium text-foreground inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
        >
          <Monitor className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          <span>Canvas</span>
        </button>
      </header>

      {/* Desktop/Tablet Inline Tab Switcher (mobile uses bottom thumb bar) */}
      <div className="hidden lg:flex items-center gap-1 px-3 py-2 border-b border-border bg-surface/60 shrink-0">
        {(
          [
            { id: 'devices', label: 'Devices', count: scopeStats.totalDevices },
            { id: 'cables', label: 'Cables', count: scopeStats.totalCables },
            { id: 'sheets', label: 'Sheets & Tools', count: sheets.length },
          ] as { id: MobileBottomTab; label: string; count: number }[]
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`flex-1 h-9 px-2.5 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === tab.id
                ? 'bg-accent/20 text-sky-300'
                : 'text-muted hover:text-foreground hover:bg-default/50'
            }`}
          >
            <span>{tab.label}</span>
            <span className="font-mono text-[11px] tabular-nums opacity-75">{tab.count}</span>
          </button>
        ))}
      </div>

      {/* TAB 1: DEVICES DIRECTORY */}
      {activeTab === 'devices' && (
        <div className="flex-1 flex flex-col min-h-0">
          {/* Search + Scope + Grouping Controls */}
          <div className="px-3.5 py-3 space-y-2.5 border-b border-border bg-surface/40 shrink-0">
            {/* Search Input */}
            <div className="relative flex items-center gap-2">
              <div className="relative flex-1 min-w-0">
                <Search className="w-4 h-4 text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search tag, model, location, or Cable ID..."
                  aria-label="Search devices or cable IDs"
                  className="w-full h-11 pl-9 pr-9 rounded-xl bg-field-background border border-field-border text-sm text-foreground placeholder:text-field-placeholder focus:outline-none focus:border-focus"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear search"
                    className="w-8 h-8 absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center justify-center rounded-lg text-muted hover:text-foreground cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => setNeedsActionOnly((prev) => !prev)}
                aria-pressed={needsActionOnly}
                title="Show only devices with pending items or faults"
                className={`min-h-[44px] px-3 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  needsActionOnly
                    ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
                    : 'bg-surface border-border text-muted hover:text-foreground'
                }`}
              >
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">Pending</span>
              </button>
            </div>

            {/* Grouping Mode Segmented Bar */}
            <div className="flex items-center justify-between gap-2">
              <div
                role="tablist"
                aria-label="Group devices by"
                className="flex-1 grid grid-cols-4 p-1 rounded-xl bg-background border border-border"
              >
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'signal', label: 'Signal' },
                    { id: 'cluster', label: 'Chains' },
                    { id: 'location', label: 'Location' },
                  ] as { id: MobileGroupMode; label: string }[]
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    role="tab"
                    aria-selected={groupBy === mode.id}
                    onClick={() => {
                      setGroupBy(mode.id);
                      setCollapsedGroupIds(new Set());
                    }}
                    className={`min-h-[34px] px-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                      groupBy === mode.id
                        ? 'bg-accent/20 text-sky-300'
                        : 'text-muted hover:text-foreground'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Scope + Commissioning Summary Line */}
            <div className="flex items-center justify-between gap-2 text-xs text-muted">
              <span className="font-mono tabular-nums truncate">
                {scopeStats.verifiedCables}/{scopeStats.totalCables} cables verified
                {scopeStats.faultCables > 0 ? ` · ${scopeStats.faultCables} fault` : ''}
              </span>

              {sheets.length > 1 && (
                <button
                  type="button"
                  onClick={() => setScopeAllSheets((prev) => !prev)}
                  className="min-h-[30px] px-2 -mr-1.5 rounded-lg text-xs font-medium text-sky-300 hover:bg-default/60 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {scopeAllSheets ? 'Current Sheet Only' : `All Sheets (${sheets.length})`}
                </button>
              )}
            </div>
          </div>

          {/* Scrollable Grouped Device List */}
          <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-3 pb-20 lg:pb-6">
            {searchQuery.trim() && matchedCableIds.size > 0 && (
              <div className="px-3 py-2 rounded-xl bg-sky-500/10 border border-sky-500/30 text-xs text-sky-200">
                Matched <span className="font-mono font-bold tabular-nums">{matchedCableIds.size}</span>{' '}
                {matchedCableIds.size === 1 ? 'cable' : 'cables'} — tap a device below to inspect highlighted ports.
              </div>
            )}

            {deviceGroups.length === 0 ? (
              <div className="py-12 px-4 text-center rounded-2xl bg-surface border border-border space-y-2">
                <p className="text-sm font-semibold text-foreground">No matching devices</p>
                <p className="text-xs text-muted">
                  {searchQuery || needsActionOnly
                    ? 'Try clearing your search or pending filter.'
                    : 'This sheet has no devices placed yet.'}
                </p>
                {(searchQuery || needsActionOnly) && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setNeedsActionOnly(false);
                    }}
                    className="mt-1 min-h-[40px] px-4 rounded-xl bg-accent/20 text-sky-300 text-xs font-medium cursor-pointer"
                  >
                    Reset Filters
                  </button>
                )}
              </div>
            ) : (
              deviceGroups.map((group) => {
                const isCollapsed = collapsedGroupIds.has(group.id);
                const showHeader = groupBy !== 'all';

                return (
                  <section
                    key={group.id}
                    className="rounded-2xl bg-surface border border-border overflow-hidden"
                  >
                    {showHeader && (
                      <button
                        type="button"
                        onClick={() => toggleGroupCollapse(group.id)}
                        aria-expanded={!isCollapsed}
                        className="w-full min-h-[48px] px-3.5 py-2.5 bg-surface-secondary/65 border-b border-border flex items-center justify-between gap-2 text-left cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {group.accentColor ? (
                            <span
                              className="w-2.5 h-2.5 rounded-xs shrink-0"
                              style={{ backgroundColor: group.accentColor }}
                              aria-hidden="true"
                            />
                          ) : groupBy === 'location' ? (
                            <MapPin className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                          ) : null}
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-foreground truncate">
                              {group.title}
                            </div>
                            <div className="text-[11px] font-mono tabular-nums text-muted truncate">
                              {group.subtitle}
                            </div>
                          </div>
                        </div>
                        <ChevronDown
                          className={`w-4 h-4 text-muted shrink-0 transition-transform duration-150 ${
                            isCollapsed ? '-rotate-90' : ''
                          }`}
                        />
                      </button>
                    )}

                    {!isCollapsed && (
                      <div>
                        {group.devices.map((rec) =>
                          renderDeviceRow(rec, group.signalCategory)
                        )}
                      </div>
                    )}
                  </section>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* TAB 2: SEARCHABLE CABLE PULL & COMMISSIONING LIST */}
      {activeTab === 'cables' && (
        <div className="flex-1 flex flex-col min-h-0">
          <div className="px-3.5 py-3 space-y-2.5 border-b border-border bg-surface/40 shrink-0">
            <div className="relative">
              <Search className="w-4 h-4 text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={cableSearch}
                onChange={(e) => setCableSearch(e.target.value)}
                placeholder="Search Cable ID, device, port, or cable model..."
                aria-label="Search cables"
                className="w-full h-11 pl-9 pr-9 rounded-xl bg-field-background border border-field-border text-sm text-foreground placeholder:text-field-placeholder focus:outline-none focus:border-focus"
              />
              {cableSearch && (
                <button
                  type="button"
                  onClick={() => setCableSearch('')}
                  aria-label="Clear cable search"
                  className="w-8 h-8 absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center justify-center rounded-lg text-muted hover:text-foreground cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-1 p-1 rounded-xl bg-background border border-border overflow-x-auto">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'unpulled', label: 'Unpulled' },
                  { id: 'in-progress', label: 'Active' },
                  { id: 'verified', label: 'Verified' },
                  { id: 'fault', label: 'Faults' },
                ] as { id: CableListFilter; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setCableFilter(tab.id)}
                  className={`flex-1 min-h-[34px] px-2 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    cableFilter === tab.id
                      ? 'bg-accent/20 text-sky-300'
                      : 'text-muted hover:text-foreground'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-2.5 pb-20 lg:pb-6">
            {filteredCables.length === 0 ? (
              <div className="py-12 px-4 text-center rounded-2xl bg-surface border border-border space-y-2">
                <p className="text-sm font-semibold text-foreground">No cables match this filter</p>
                <p className="text-xs text-muted">
                  Adjust the status filter or search query to view project cable runs.
                </p>
              </div>
            ) : (
              filteredCables.map((entry) => {
                const status = getCableCommissioningStatus(entry.cable);
                const statusMeta = CABLE_STATUS_META[status];
                const fromTag = entry.fromDevice ? getDevicePrimaryTag(entry.fromDevice) : '—';
                const toTag = entry.toDevice ? getDevicePrimaryTag(entry.toDevice) : '—';

                return (
                  <article
                    key={entry.cable.id}
                    className="rounded-2xl bg-surface border border-border p-3.5 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className="w-2.5 h-2.5 rounded-xs shrink-0"
                            style={{ backgroundColor: entry.cable.color }}
                            aria-hidden="true"
                          />
                          <span className="font-mono text-sm font-bold text-foreground tabular-nums truncate">
                            {entry.cable.cableIdTag}
                          </span>
                        </div>
                        <div className="text-[11px] text-muted mt-0.5 truncate">
                          {SIGNAL_CATEGORY_LABELS[entry.cable.signalCategory]} ·{' '}
                          {entry.cable.cableModelName || entry.cable.cableType}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => setCommissioningCableId(entry.cable.id)}
                        className={`min-h-[40px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${statusMeta.bgClass} ${statusMeta.borderClass} ${statusMeta.textClass}`}
                      >
                        {status === 'verified' && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
                        {status === 'fault' && <AlertTriangle className="w-3.5 h-3.5 shrink-0" />}
                        <span>{statusMeta.shortLabel}</span>
                      </button>
                    </div>

                    {/* Quick-Isolate Endpoint Buttons */}
                    <div className="flex items-center gap-2 text-xs">
                      <button
                        type="button"
                        disabled={!entry.fromDevice}
                        onClick={() => entry.fromDevice && handleOpenDevice(entry.fromDevice.id)}
                        className="flex-1 min-h-[44px] px-2.5 py-1.5 rounded-xl bg-background border border-border hover:border-sky-500/60 text-left min-w-0 cursor-pointer transition-colors disabled:opacity-50"
                      >
                        <div className="font-mono font-semibold text-sky-300 truncate">
                          {fromTag}
                        </div>
                        <div className="text-[11px] text-muted truncate">{entry.fromPortName}</div>
                      </button>

                      <ArrowRight className="w-3.5 h-3.5 text-muted shrink-0" />

                      <button
                        type="button"
                        disabled={!entry.toDevice}
                        onClick={() => entry.toDevice && handleOpenDevice(entry.toDevice.id)}
                        className="flex-1 min-h-[44px] px-2.5 py-1.5 rounded-xl bg-background border border-border hover:border-sky-500/60 text-left min-w-0 cursor-pointer transition-colors disabled:opacity-50"
                      >
                        <div className="font-mono font-semibold text-sky-300 truncate">
                          {toTag}
                        </div>
                        <div className="text-[11px] text-muted truncate">{entry.toPortName}</div>
                      </button>
                    </div>
                  </article>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* TAB 3: SHEETS & FIELD TOOLS */}
      {activeTab === 'sheets' && (
        <div className="flex-1 overflow-y-auto px-3.5 py-3.5 space-y-4 pb-20 lg:pb-6">
          {/* Drawing Sheets */}
          <section className="space-y-2">
            <h2 className="text-xs font-semibold text-muted px-1">Drawing Sheets</h2>
            <div className="rounded-2xl bg-surface border border-border overflow-hidden divide-y divide-separator">
              {sheets.map((sheet) => {
                const isActive = sheet.id === activeSheetId && !scopeAllSheets;
                const verifiedCount = sheet.cables.filter(
                  (c) => getCableCommissioningStatus(c) === 'verified'
                ).length;

                return (
                  <button
                    key={sheet.id}
                    type="button"
                    onClick={() => {
                      onSelectSheet(sheet.id);
                      setScopeAllSheets(false);
                      setActiveTab('devices');
                    }}
                    className={`w-full min-h-[58px] px-3.5 py-3 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                      isActive ? 'bg-accent/15' : 'hover:bg-surface-secondary/70'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold text-sky-300">
                          {sheet.sheetNumber}
                        </span>
                        <span className="text-sm font-medium text-foreground truncate">
                          {sheet.name}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-muted mt-0.5">
                        {sheet.devices.length} devices · {sheet.cables.length} cables ·{' '}
                        {verifiedCount}/{sheet.cables.length} verified
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-muted shrink-0" />
                  </button>
                );
              })}
            </div>
          </section>

          {/* Global CS-X Euroblock Default Mode */}
          <section className="rounded-2xl bg-surface border border-border p-3.5 space-y-2.5">
            <div>
              <h2 className="text-xs font-semibold text-foreground">CS-X Euroblock Breakout Default</h2>
              <p className="text-[11px] text-muted mt-0.5">
                Controls whether captive-screw pinouts open automatically across devices.
              </p>
            </div>
            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-background border border-border">
              {(
                [
                  { id: 'wired', label: 'Wired Only' },
                  { id: 'expanded', label: 'Expand All' },
                  { id: 'collapsed', label: 'Compact' },
                ] as { id: EuroblockDisplayMode; label: string }[]
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChangeEuroblockMode(opt.id)}
                  className={`min-h-[38px] px-2 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    euroblockMode === opt.id
                      ? 'bg-accent/20 text-sky-300'
                      : 'text-muted hover:text-foreground'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </section>

          {/* Project Files (New / Open / Save) */}
          <section className="space-y-2">
            <h2 className="text-xs font-semibold text-muted px-1">Project Files</h2>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={onNewProject}
                className="min-h-[52px] px-2.5 py-2 rounded-2xl bg-surface border border-border hover:bg-surface-secondary/70 flex flex-col items-center justify-center gap-1 text-xs font-medium text-foreground cursor-pointer transition-colors"
              >
                <FilePlus2 className="w-4 h-4 text-sky-400" />
                <span>New</span>
              </button>
              <button
                type="button"
                onClick={onOpenProject}
                className="min-h-[52px] px-2.5 py-2 rounded-2xl bg-surface border border-border hover:bg-surface-secondary/70 flex flex-col items-center justify-center gap-1 text-xs font-medium text-foreground cursor-pointer transition-colors"
              >
                <FolderOpen className="w-4 h-4 text-sky-400" />
                <span>Open</span>
              </button>
              <button
                type="button"
                onClick={onSaveProject}
                className={`min-h-[52px] px-2.5 py-2 rounded-2xl border flex flex-col items-center justify-center gap-1 text-xs font-medium cursor-pointer transition-colors ${
                  justSaved
                    ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-300'
                    : 'bg-surface border-border hover:bg-surface-secondary/70 text-foreground'
                }`}
              >
                <Save className={`w-4 h-4 ${justSaved ? 'text-emerald-400' : 'text-sky-400'}`} />
                <span>{justSaved ? 'Saved' : 'Save'}</span>
              </button>
            </div>
          </section>

          {/* Engineering & Field Utilities */}
          <section className="space-y-2">
            <h2 className="text-xs font-semibold text-muted px-1">Engineering &amp; Field Tools</h2>
            <div className="rounded-2xl bg-surface border border-border overflow-hidden divide-y divide-separator">
              {[
                {
                  label: 'Open Full CAD Schematic Canvas',
                  sub: 'Full 2D multi-device drawing & wiring canvas',
                  icon: Monitor,
                  onClick: onSwitchToCanvas,
                },
                {
                  label: 'Termination Details (101–132)',
                  sub: 'C-01 Audio & C-02 Control connector standards',
                  icon: Wrench,
                  onClick: () => onOpenTerminationLibrary(),
                },
                {
                  label: 'Cable Schedule',
                  sub: 'Pull list, lengths, and terminations',
                  icon: FileSpreadsheet,
                  onClick: onOpenCableSchedule,
                },
                {
                  label: 'Wire-Label Studio',
                  sub: 'Printable AVIXA / TIA-606-C sleeves',
                  icon: Tag,
                  onClick: () => onOpenWireLabelStudio(),
                },
                {
                  label: '19" Rack Elevation',
                  sub: 'Rack unit placement & thermal view',
                  icon: Server,
                  onClick: onOpenRack,
                },
                {
                  label: 'Bill of Materials (BOM)',
                  sub: 'Project equipment counts & specs',
                  icon: SlidersHorizontal,
                  onClick: onOpenBom,
                },
                {
                  label: 'As-Built Sign-Off Report',
                  sub: 'Commissioning report & sign-off PDF',
                  icon: ClipboardCheck,
                  onClick: onOpenAsBuiltReport,
                },
                {
                  label: 'Field Test Plan & Punch List',
                  sub: 'Planned tests, pass/fail results, photos & open issues',
                  icon: ClipboardList,
                  onClick: onOpenFieldTestPlan,
                },
                ...(onOpenQrLabels
                  ? [
                      {
                        label: 'QR Labels & Scan-to-Open',
                        sub: 'Print field QR labels or scan to open an item',
                        icon: QrCode,
                        onClick: onOpenQrLabels,
                      },
                    ]
                  : []),
                ...(onOpenImportDevices
                  ? [
                      {
                        label: 'Import Devices & DXF',
                        sub: 'CSV/XLSX equipment list or DXF drawing',
                        icon: FilePlus2,
                        onClick: onOpenImportDevices,
                      },
                    ]
                  : []),
                {
                  label: 'Switch Project Template',
                  sub: 'Load AV system schematic presets',
                  icon: LayoutTemplate,
                  onClick: onOpenTemplatesModal,
                },
              ].map((tool) => {
                const Icon = tool.icon;
                return (
                  <button
                    key={tool.label}
                    type="button"
                    onClick={tool.onClick}
                    className="w-full min-h-[56px] px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-surface-secondary/70 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Icon className="w-4 h-4 text-sky-400 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-foreground truncate">
                          {tool.label}
                        </div>
                        <div className="text-[11px] text-muted truncate">{tool.sub}</div>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-muted shrink-0" />
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* Fixed Bottom Thumb Tab Bar (56px, mobile/tablet only) */}
      <nav
        aria-label="Mobile field navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 h-[56px] bg-surface/95 backdrop-blur-md border-t border-border grid grid-cols-3 items-center"
      >
        {(
          [
            { id: 'devices', label: 'Devices', icon: Cpu },
            { id: 'cables', label: 'Cables', icon: Cable },
            { id: 'sheets', label: 'Sheets', icon: Layers },
          ] as { id: MobileBottomTab; label: string; icon: typeof Cpu }[]
        ).map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`h-full flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer ${
                isActive ? 'text-sky-400' : 'text-muted hover:text-foreground'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[11px] font-medium tracking-tight">{tab.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );

  return (
    <div className="flex flex-1 h-dvh w-screen overflow-hidden bg-background text-foreground">
      {/* Left Master Directory: Full screen on phone when no device isolated; docked 420px column on desktop/large tablet */}
      <div
        className={`${
          isolatedRecord ? 'hidden lg:flex' : 'flex'
        } w-full lg:w-[420px] xl:w-[440px] lg:border-r lg:border-border flex-col min-h-0 shrink-0`}
      >
        {directoryPane}
      </div>

      {/* Right Detail Panel: Full screen on phone when a device is isolated; live side panel on desktop/large tablet */}
      <div
        className={`${
          isolatedRecord ? 'flex' : 'hidden lg:flex'
        } flex-1 flex-col min-w-0 min-h-0`}
      >
        {isolatedRecord ? (
          <IsolatedDeviceView
            record={isolatedRecord}
            breadcrumbRecords={breadcrumbRecords}
            euroblockMode={euroblockMode}
            activeColorStandard={activeColorStandard}
            highlightedCableIds={matchedCableIds}
            showBackButton={true}
            onBack={handleBackFromDevice}
            onHopToDevice={handleHopToDevice}
            onJumpBreadcrumb={handleJumpBreadcrumb}
            onTogglePortExpand={onTogglePortExpand}
            onSetAllDeviceCsxExpanded={onSetAllDeviceCsxExpanded}
            onChangeEuroblockMode={onChangeEuroblockMode}
            onOpenCableCommissioning={(cable) => {
              setCommissioningDeviceId(null);
              setCommissioningCableId(cable.id);
            }}
            onOpenDeviceCommissioning={(rec) => {
              setCommissioningCableId(null);
              setCommissioningDeviceId(rec.device.id);
            }}
            onOpenTerminationDetail={(detailId, context) =>
              onOpenTerminationLibrary(detailId, context)
            }
          />
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center bg-background">
            <div className="max-w-sm space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-surface border border-border mx-auto flex items-center justify-center text-sky-400">
                <LayoutGrid className="w-6 h-6" />
              </div>
              <h2 className="text-base font-semibold text-foreground">
                Select a device to isolate its I/O
              </h2>
              <p className="text-xs text-muted leading-relaxed">
                Pick any unit from the left list to inspect all inputs, outputs, Cable IDs,
                expandable CS-X Euroblock pinouts, or its isolated schematic view.
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Live Commissioning Slide-Up Bottom Sheet */}
      <CommissioningBottomSheet
        cable={activeCommissionCable}
        deviceRecord={activeCommissionDevice}
        allDevicesById={projectIndex.allDevicesById}
        onClose={() => {
          setCommissioningCableId(null);
          setCommissioningDeviceId(null);
        }}
        onUpdateCableCommissioning={onUpdateCableCommissioning}
        onUpdateDeviceCommissioning={onUpdateDeviceCommissioning}
        onJumpToDevice={(devId) => handleHopToDevice(devId)}
        onOpenWireLabelStudio={onOpenWireLabelStudio}
      />
    </div>
  );
};
