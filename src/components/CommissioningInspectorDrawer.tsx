import React, { useMemo } from 'react';
import {
  AlertTriangle,
  Cable as CableIcon,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Ruler,
  Tag,
  Wand2,
  X,
} from 'lucide-react';
import {
  Button,
  Input,
  Label,
  Separator,
  TextArea,
  ToggleButton,
  ToggleButtonGroup,
} from '@heroui/react';
import {
  CableCommissioningRecord,
  CableCommissioningStatus,
  CableConnection,
  CanvasSheet,
  ContinuityTestResult,
  DeviceCommissioningRecord,
  DeviceCommissioningStatus,
  PlacedDevice,
} from '../types/cad';
import {
  CABLE_STATUS_META,
  DEVICE_STATUS_META,
  computeLengthVariance,
  formatMacAddress,
  getAdjacentQueueTarget,
  getCableCommissioningStatus,
  getDeviceCommissioningStatus,
  getUniqueProjectCables,
  getUnverifiedQueue,
  isValidMacAddress,
  mergeCableCommissioning,
  mergeDeviceCommissioning,
} from '../utils/commissioning';
import { formatLength, useMeasurementSystem } from '../utils/measurementUnits';
import { LengthInput } from './LengthInput';
import { CommissioningEvidenceSection } from './CommissioningEvidenceSection';

interface CommissioningInspectorDrawerProps {
  sheets: CanvasSheet[];
  selectedCable: CableConnection | null;
  selectedDevice: PlacedDevice | null;
  onClose: () => void;
  onUpdateCableCommissioning: (
    cableId: string,
    commissioning: CableCommissioningRecord
  ) => void;
  onUpdateDeviceCommissioning: (
    deviceId: string,
    commissioning: DeviceCommissioningRecord
  ) => void;
  onFocusCable: (cableId: string, sheetId: string) => void;
  onFocusDevice: (deviceId: string, sheetId: string) => void;
  onOpenWireLabelStudio: (cableId?: string) => void;
}

const CABLE_STAGES: CableCommissioningStatus[] = [
  'unpulled',
  'pulled',
  'terminated',
  'tested',
  'verified',
];

const DEVICE_STAGES: DeviceCommissioningStatus[] = [
  'pending',
  'mounted',
  'powered',
  'configured',
  'verified',
];

export const CommissioningInspectorDrawer: React.FC<CommissioningInspectorDrawerProps> = ({
  sheets,
  selectedCable,
  selectedDevice,
  onClose,
  onUpdateCableCommissioning,
  onUpdateDeviceCommissioning,
  onFocusCable,
  onFocusDevice,
  onOpenWireLabelStudio,
}) => {
  const [measurementSystem, setMeasurementSystem] = useMeasurementSystem();
  const lengthUnit: 'meters' | 'feet' = measurementSystem === 'imperial' ? 'feet' : 'meters';

  const allProjectCables = useMemo(() => getUniqueProjectCables(sheets), [sheets]);
  const allDevices = useMemo(() => sheets.flatMap((s) => s.devices), [sheets]);

  const unverifiedQueue = useMemo(() => {
    if (selectedCable) return getUnverifiedQueue(sheets, 'cable');
    if (selectedDevice) return getUnverifiedQueue(sheets, 'device');
    return [];
  }, [sheets, selectedCable, selectedDevice]);

  if (!selectedCable && !selectedDevice) {
    return null;
  }

  const handleStep = (direction: 'prev' | 'next') => {
    const currentId = selectedCable ? selectedCable.id : selectedDevice ? selectedDevice.id : null;
    const target = getAdjacentQueueTarget(unverifiedQueue, currentId, direction);
    if (!target) return;
    if (target.type === 'cable') {
      onFocusCable(target.id, target.sheetId);
    } else {
      onFocusDevice(target.id, target.sheetId);
    }
  };

  // =========================================================================
  // CABLE COMMISSIONING INSPECTOR
  // =========================================================================
  if (selectedCable) {
    const comm = selectedCable.commissioning;
    const status = getCableCommissioningStatus(selectedCable);
    const statusMeta = CABLE_STATUS_META[status];
    const entry = allProjectCables.find((c) => c.cable.id === selectedCable.id);

    const plannedM = selectedCable.lengthMeters ?? 5.0;
    const actualM = comm?.measuredLengthMeters;
    const variance = computeLengthVariance(plannedM, actualM);

    const updateCableField = (partial: Partial<CableCommissioningRecord>) => {
      onUpdateCableCommissioning(
        selectedCable.id,
        mergeCableCommissioning(selectedCable.commissioning, partial)
      );
    };

    return (
      <aside
        aria-label="Cable Commissioning Inspector"
        data-testid="commissioning-inspector-drawer"
        className="w-[380px] bg-surface border-l border-border flex flex-col shrink-0 z-30 select-none overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-border bg-surface-secondary/60 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <CableIcon className="w-4 h-4 text-sky-400 shrink-0" />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="font-mono text-sm font-bold text-foreground truncate">
                  {selectedCable.cableIdTag}
                </h3>
                <span className={`font-mono text-[11px] font-semibold ${statusMeta.textClass}`}>
                  {statusMeta.label}
                </span>
              </div>
              <p className="text-[11px] text-muted truncate font-mono">
                {entry?.fromDevice?.deviceTag || entry?.fromDevice?.model || 'Src'}:
                {entry?.fromPortName || ''} →{' '}
                {entry?.toDevice?.deviceTag || entry?.toDevice?.model || 'Dst'}:
                {entry?.toPortName || ''}
              </p>
            </div>
          </div>
          <Button
            isIconOnly
            size="sm"
            variant="ghost"
            onPress={onClose}
            aria-label="Close commissioning inspector"
            className="h-7 w-7 min-w-7 rounded-md text-muted hover:text-foreground shrink-0"
          >
            <X className="w-4 h-4" />
          </Button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-5 text-xs">
          {/* Stage Stepper + Fault Flag */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-muted">Commissioning Stage</span>
              {comm?.updatedAt && (
                <span className="text-[10px] font-mono tabular-nums text-muted">
                  Updated {comm.updatedAt}
                </span>
              )}
            </div>

            <div className="grid grid-cols-5 gap-1">
              {CABLE_STAGES.map((stage) => {
                const m = CABLE_STATUS_META[stage];
                const isActive = status === stage;
                return (
                  <button
                    key={stage}
                    type="button"
                    onClick={() => updateCableField({ status: stage })}
                    aria-pressed={isActive}
                    className={`h-8 px-1 rounded-md border text-[10.5px] font-medium transition-colors cursor-pointer whitespace-nowrap truncate ${
                      isActive
                        ? `${m.bgClass} ${m.borderClass} ${m.textClass} font-semibold`
                        : 'bg-background border-border text-muted hover:text-foreground hover:border-slate-500'
                    }`}
                  >
                    {m.shortLabel}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() =>
                updateCableField({
                  status: status === 'fault' ? 'unpulled' : 'fault',
                })
              }
              aria-pressed={status === 'fault'}
              className={`w-full h-8 px-3 rounded-lg border flex items-center justify-center gap-1.5 text-xs font-medium transition-colors cursor-pointer ${
                status === 'fault'
                  ? 'bg-rose-500/20 border-rose-500/70 text-rose-200 font-semibold'
                  : 'bg-background border-border text-muted hover:text-rose-300 hover:border-rose-500/40'
              }`}
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>
                {status === 'fault' ? 'Flagged: Fault / Re-Term (Click to Clear)' : 'Flag Fault / Re-Term'}
              </span>
            </button>
          </div>

          <CommissioningEvidenceSection
            evidence={comm?.evidence || []}
            status={status}
            capturedBy={comm?.testedBy}
            onChange={(evidence) =>
              updateCableField({ evidence: evidence.length > 0 ? evidence : undefined })
            }
          />

          <Separator />

          {/* Planned vs Actual Measured Length */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-muted">
                <Ruler className="w-3.5 h-3.5 text-sky-400" />
                <span>Measured Length &amp; Variance</span>
              </div>
              <ToggleButtonGroup
                aria-label="Measured length units"
                selectionMode="single"
                disallowEmptySelection
                size="sm"
                selectedKeys={new Set([lengthUnit])}
                onSelectionChange={(keys) => {
                  const first = Array.from(keys)[0] as 'meters' | 'feet' | undefined;
                  if (first) setMeasurementSystem(first === 'feet' ? 'imperial' : 'metric');
                }}
                className="bg-background p-0.5 rounded-md border border-border"
              >
                <ToggleButton
                  id="meters"
                  className="h-6 px-2 text-[10.5px] font-mono rounded data-[selected]:bg-accent/20 data-[selected]:text-sky-300"
                >
                  m
                </ToggleButton>
                <ToggleButton
                  id="feet"
                  className="h-6 px-2 text-[10.5px] font-mono rounded data-[selected]:bg-accent/20 data-[selected]:text-sky-300"
                >
                  ft
                </ToggleButton>
              </ToggleButtonGroup>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1 min-w-0">
                <span className="text-[11px] text-muted block">Planned Length</span>
                <div className="h-8 px-2.5 rounded-lg bg-background/70 border border-border flex items-center font-mono text-xs text-muted tabular-nums">
                  {formatLength(plannedM, measurementSystem)}
                </div>
              </div>
              <div className="space-y-1 min-w-0">
                <Label htmlFor="comm-actual-length" className="text-[11px] text-muted">
                  Actual Measured ({lengthUnit === 'meters' ? 'm' : 'ft'})
                </Label>
                <LengthInput
                  id="comm-actual-length"
                  ariaLabel="Actual Measured Length"
                  valueMeters={actualM}
                  system={measurementSystem}
                  minMeters={0}
                  step={lengthUnit === 'meters' ? 0.1 : 1}
                  placeholder={lengthUnit === 'meters' ? 'e.g. 12.5' : 'e.g. 42'}
                  onCommitMeters={(meters) => updateCableField({ measuredLengthMeters: meters })}
                  onClear={() => updateCableField({ measuredLengthMeters: undefined })}
                  className="w-full min-w-0 h-8 px-2.5 font-mono text-xs tabular-nums"
                />
              </div>
            </div>

            <div className="flex items-center justify-between text-[11px] font-mono tabular-nums pt-0.5">
              <span className="text-muted">Planned vs. Actual Delta:</span>
              {variance ? (
                <span
                  data-testid="commissioning-length-variance"
                  className={`font-semibold ${
                    variance.isOverrun
                      ? 'text-amber-300'
                      : variance.isUnderrun
                      ? 'text-emerald-400'
                      : 'text-sky-300'
                  }`}
                >
                  {lengthUnit === 'meters' ? variance.formattedMeters : variance.formattedFeet}
                </span>
              ) : (
                <span className="text-muted">Enter actual pull length</span>
              )}
            </div>
          </div>

          <Separator />

          {/* Continuity Test & Technician */}
          <div className="space-y-3">
            <div className="space-y-1.5">
              <span className="text-[11px] font-semibold text-muted block">
                Continuity Test Result
              </span>
              <ToggleButtonGroup
                aria-label="Continuity Test Result"
                selectionMode="single"
                disallowEmptySelection
                size="sm"
                selectedKeys={new Set([comm?.continuityResult || 'not-tested'])}
                onSelectionChange={(keys) => {
                  const first = Array.from(keys)[0] as ContinuityTestResult | undefined;
                  if (first) {
                    const extra: Partial<CableCommissioningRecord> = { continuityResult: first };
                    if (first === 'fail') {
                      extra.status = 'fault';
                    }
                    updateCableField(extra);
                  }
                }}
                className="w-full !grid grid-cols-3 gap-0.5 bg-background p-0.5 rounded-lg border border-border"
              >
                <ToggleButton
                  id="not-tested"
                  className="w-full h-7 px-2 text-[11px] rounded-md justify-center whitespace-nowrap data-[selected]:bg-surface-tertiary data-[selected]:text-foreground"
                >
                  Not Tested
                </ToggleButton>
                <ToggleButton
                  id="pass"
                  className="w-full h-7 px-2 text-[11px] rounded-md justify-center whitespace-nowrap data-[selected]:bg-emerald-500/20 data-[selected]:text-emerald-300"
                >
                  Pass
                </ToggleButton>
                <ToggleButton
                  id="fail"
                  className="w-full h-7 px-2 text-[11px] rounded-md justify-center whitespace-nowrap data-[selected]:bg-rose-500/20 data-[selected]:text-rose-300"
                >
                  Fail
                </ToggleButton>
              </ToggleButtonGroup>
            </div>

            <div className="space-y-1">
              <Label htmlFor="comm-cable-tech" className="text-[11px] text-muted">
                Technician Initials
              </Label>
              <Input
                id="comm-cable-tech"
                aria-label="Technician Initials"
                type="text"
                fullWidth
                placeholder="e.g. AM / CTS-I"
                value={comm?.testedBy || ''}
                onChange={(e) => updateCableField({ testedBy: e.target.value })}
                className="h-8 px-2.5 text-xs font-mono"
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="comm-signal-notes" className="text-[11px] text-muted">
                Signal Test Notes
              </Label>
              <TextArea
                id="comm-signal-notes"
                aria-label="Signal Test Notes"
                rows={2}
                fullWidth
                placeholder="e.g. 4K60 4:4:4 EDID locked, 1kHz tone -10dBu clean..."
                value={comm?.signalTestNote || ''}
                onChange={(e) => updateCableField({ signalTestNote: e.target.value })}
                className="px-2.5 py-2 text-xs"
              />
            </div>

            <div className="space-y-1">
              <Label
                htmlFor="comm-fault-notes"
                className={`text-[11px] ${status === 'fault' ? 'text-rose-300 font-semibold' : 'text-muted'}`}
              >
                Fault / Punch-List Notes
              </Label>
              <TextArea
                id="comm-fault-notes"
                aria-label="Fault and Punch-List Notes"
                rows={2}
                fullWidth
                placeholder="Describe open fault, polarity swap, or re-termination action..."
                value={comm?.faultNote || ''}
                onChange={(e) => updateCableField({ faultNote: e.target.value })}
                className={`px-2.5 py-2 text-xs ${
                  status === 'fault' ? 'border-rose-500/60' : ''
                }`}
              />
            </div>
          </div>

          <Separator />

          {/* Mini Wrap-Around Cable ID Preview + Wire-Label Studio Shortcut */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-muted">
                Wrap-Around Label Preview (AVIXA F501.01)
              </span>
              <span className="font-mono text-[10px] text-muted">8 pt · Auto (5×)</span>
            </div>

            <div className="flex items-center gap-3 p-3 rounded-lg bg-background/80 border border-border">
              {/* Compact True-to-Scale SVG Wrap Label Thumbnail */}
              <svg
                width="74"
                height="96"
                viewBox="0 0 74 96"
                role="img"
                aria-label={`Wrap-around wire label preview for ${selectedCable.cableIdTag}`}
                className="shrink-0"
              >
                {/* Clear overlaminate tail */}
                <rect
                  x="2"
                  y="34"
                  width="70"
                  height="60"
                  rx="2"
                  fill="#1e293b"
                  fillOpacity="0.45"
                  stroke="#475569"
                  strokeWidth="1"
                />
                <text
                  x="37"
                  y="68"
                  textAnchor="middle"
                  fill="#64748b"
                  fontSize="6.5"
                  fontFamily="JetBrains Mono, monospace"
                >
                  CLEAR WRAP
                </text>
                {/* White printable window */}
                <rect
                  x="2"
                  y="2"
                  width="70"
                  height="32"
                  rx="2"
                  fill="#ffffff"
                  stroke="#94a3b8"
                  strokeWidth="1"
                />
                {/* Dashed laminate boundary */}
                <line
                  x1="2"
                  y1="34"
                  x2="72"
                  y2="34"
                  stroke="#38bdf8"
                  strokeWidth="1"
                  strokeDasharray="3 2"
                />
                {/* 5x Stacked Cable ID Only (8 pt Auto-Repeat) */}
                {[7.5, 13.5, 19.5, 25.5, 31.5].map((ly) => (
                  <text
                    key={ly}
                    x="37"
                    y={ly}
                    textAnchor="middle"
                    fill="#0f172a"
                    fontSize="6.2"
                    fontWeight="700"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {selectedCable.cableIdTag}
                  </text>
                ))}
              </svg>

              <div className="flex-1 min-w-0 space-y-2">
                <p className="text-[11px] text-muted leading-snug">
                  Prints <strong className="text-foreground">Cable ID only</strong> — PanTher LS8EQ
                  auto-repeats a single line to fill (8 pt = 5×, 10 pt = 3×; 2× both ends).
                </p>
                <Button
                  size="sm"
                  variant="secondary"
                  onPress={() => onOpenWireLabelStudio(selectedCable.id)}
                  className="h-7 px-2.5 text-[11px] rounded-md border border-border gap-1.5 whitespace-nowrap"
                >
                  <Tag className="w-3 h-3 text-sky-400" />
                  <span>Open Wire-Label Studio</span>
                </Button>
              </div>
            </div>
          </div>
        </div>

        {/* Prev / Next Unverified Footer */}
        <div className="px-4 py-2.5 border-t border-border bg-surface-secondary/60 flex items-center justify-between gap-2 shrink-0">
          <Button
            size="sm"
            variant="secondary"
            onPress={() => handleStep('prev')}
            isDisabled={unverifiedQueue.length === 0}
            className="h-7 px-2.5 text-[11px] rounded-md border border-border gap-1 whitespace-nowrap"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            <span>Prev Unverified</span>
          </Button>
          <span className="font-mono text-[10.5px] text-muted tabular-nums">
            {unverifiedQueue.length} left
          </span>
          <Button
            size="sm"
            variant="secondary"
            onPress={() => handleStep('next')}
            isDisabled={unverifiedQueue.length === 0}
            className="h-7 px-2.5 text-[11px] rounded-md border border-border gap-1 whitespace-nowrap"
          >
            <span>Next Unverified</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </Button>
        </div>
      </aside>
    );
  }

  // =========================================================================
  // DEVICE COMMISSIONING INSPECTOR
  // =========================================================================
  const dev = selectedDevice!;
  const comm = dev.commissioning;
  const status = getDeviceCommissioningStatus(dev);
  const statusMeta = DEVICE_STATUS_META[status];
  const devTag = dev.deviceTag || dev.customName || dev.model;

  const connectedCables = allProjectCables.filter(
    (entry) => entry.cable.fromDeviceId === dev.id || entry.cable.toDeviceId === dev.id
  );

  const updateDeviceField = (partial: Partial<DeviceCommissioningRecord>) => {
    onUpdateDeviceCommissioning(
      dev.id,
      mergeDeviceCommissioning(dev.commissioning, partial)
    );
  };

  const macValue = comm?.macAddress || '';
  const macLooksValid = !macValue || isValidMacAddress(macValue);

  return (
    <aside
      aria-label="Device Commissioning Inspector"
      data-testid="commissioning-inspector-drawer"
      className="w-[380px] bg-surface border-l border-border flex flex-col shrink-0 z-30 select-none overflow-hidden"
    >
      {/* Header */}
      <div className="px-4 py-3 border-b border-border bg-surface-secondary/60 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Cpu className="w-4 h-4 text-sky-400 shrink-0" />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="font-mono text-sm font-bold text-foreground truncate">{devTag}</h3>
              <span className={`font-mono text-[11px] font-semibold ${statusMeta.textClass}`}>
                {statusMeta.label}
              </span>
            </div>
            <p className="text-[11px] text-muted truncate">
              {dev.manufacturer} {dev.model}
            </p>
          </div>
        </div>
        <Button
          isIconOnly
          size="sm"
          variant="ghost"
          onPress={onClose}
          aria-label="Close commissioning inspector"
          className="h-7 w-7 min-w-7 rounded-md text-muted hover:text-foreground shrink-0"
        >
          <X className="w-4 h-4" />
        </Button>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-5 text-xs">
        {/* Device Install Stage Stepper */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-muted">Hardware Install Stage</span>
            {comm?.updatedAt && (
              <span className="text-[10px] font-mono tabular-nums text-muted">
                Updated {comm.updatedAt}
              </span>
            )}
          </div>

          <div className="grid grid-cols-5 gap-1">
            {DEVICE_STAGES.map((stage) => {
              const m = DEVICE_STATUS_META[stage];
              const isActive = status === stage;
              return (
                <button
                  key={stage}
                  type="button"
                  onClick={() => updateDeviceField({ status: stage })}
                  aria-pressed={isActive}
                  className={`h-8 px-1 rounded-md border text-[10.5px] font-medium transition-colors cursor-pointer whitespace-nowrap truncate ${
                    isActive
                      ? `${m.bgClass} ${m.borderClass} ${m.textClass} font-semibold`
                      : 'bg-background border-border text-muted hover:text-foreground hover:border-slate-500'
                  }`}
                >
                  {m.shortLabel}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() =>
              updateDeviceField({
                status: status === 'fault' ? 'pending' : 'fault',
              })
            }
            aria-pressed={status === 'fault'}
            className={`w-full h-8 px-3 rounded-lg border flex items-center justify-center gap-1.5 text-xs font-medium transition-colors cursor-pointer ${
              status === 'fault'
                ? 'bg-rose-500/20 border-rose-500/70 text-rose-200 font-semibold'
                : 'bg-background border-border text-muted hover:text-rose-300 hover:border-rose-500/40'
            }`}
          >
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>
              {status === 'fault' ? 'Flagged: Hardware Fault (Click to Clear)' : 'Flag Device Fault'}
            </span>
          </button>
        </div>

        <CommissioningEvidenceSection
          evidence={comm?.evidence || []}
          status={status}
          capturedBy={comm?.verifiedBy}
          onChange={(evidence) =>
            updateDeviceField({ evidence: evidence.length > 0 ? evidence : undefined })
          }
        />

        <Separator />

        {/* Asset Identification Fields */}
        <div className="space-y-3">
          <span className="text-[11px] font-semibold text-muted block">
            As-Built Asset &amp; Network Record
          </span>

          <div className="space-y-1">
            <Label htmlFor="comm-dev-serial" className="text-[11px] text-muted">
              Serial Number
            </Label>
            <Input
              id="comm-dev-serial"
              aria-label="Serial Number"
              type="text"
              fullWidth
              placeholder="e.g. A1234567890"
              value={comm?.serialNumber || ''}
              onChange={(e) => updateDeviceField({ serialNumber: e.target.value })}
              className="h-8 px-2.5 text-xs font-mono"
            />
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <Label htmlFor="comm-dev-mac" className="text-[11px] text-muted">
                MAC Address
              </Label>
              {!macLooksValid && (
                <span className="text-[10px] font-mono text-amber-300">
                  12 hex chars (AA:BB:CC:DD:EE:FF)
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              <Input
                id="comm-dev-mac"
                aria-label="MAC Address"
                type="text"
                fullWidth
                placeholder="00:1A:2B:3C:4D:5E"
                value={macValue}
                onChange={(e) => updateDeviceField({ macAddress: e.target.value })}
                onBlur={(e) => {
                  const formatted = formatMacAddress(e.target.value);
                  if (formatted && formatted !== e.target.value) {
                    updateDeviceField({ macAddress: formatted });
                  }
                }}
                className="h-8 px-2.5 text-xs font-mono uppercase"
              />
              <Button
                size="sm"
                variant="secondary"
                onPress={() => {
                  const formatted = formatMacAddress(macValue);
                  if (formatted) updateDeviceField({ macAddress: formatted });
                }}
                aria-label="Auto-format MAC address"
                className="h-8 px-2 text-[11px] rounded-lg border border-border shrink-0 gap-1 whitespace-nowrap"
              >
                <Wand2 className="w-3 h-3 text-sky-400" />
                <span>Format</span>
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <Label htmlFor="comm-dev-fw" className="text-[11px] text-muted">
                Firmware Version
              </Label>
              <Input
                id="comm-dev-fw"
                aria-label="Firmware Version"
                type="text"
                fullWidth
                placeholder="e.g. v3.12.04"
                value={comm?.firmwareVersion || ''}
                onChange={(e) => updateDeviceField({ firmwareVersion: e.target.value })}
                className="h-8 px-2.5 text-xs font-mono"
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="comm-dev-ip" className="text-[11px] text-muted">
                Verified IP / Hostname
              </Label>
              <Input
                id="comm-dev-ip"
                aria-label="Verified IP or Hostname"
                type="text"
                fullWidth
                placeholder={dev.ipAddress || dev.hostname || '10.10.20.15'}
                value={comm?.verifiedIp || ''}
                onChange={(e) => updateDeviceField({ verifiedIp: e.target.value })}
                className="h-8 px-2.5 text-xs font-mono tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <Label htmlFor="comm-dev-loc" className="text-[11px] text-muted">
                Installed Location
              </Label>
              <Input
                id="comm-dev-loc"
                aria-label="Installed Location"
                type="text"
                fullWidth
                placeholder={dev.location || 'Rack 01 / U14'}
                value={comm?.installedLocation || ''}
                onChange={(e) => updateDeviceField({ installedLocation: e.target.value })}
                className="h-8 px-2.5 text-xs"
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="comm-dev-tech" className="text-[11px] text-muted">
                Technician / Initials
              </Label>
              <Input
                id="comm-dev-tech"
                aria-label="Device Technician"
                type="text"
                fullWidth
                placeholder="e.g. AM"
                value={comm?.verifiedBy || ''}
                onChange={(e) => updateDeviceField({ verifiedBy: e.target.value })}
                className="h-8 px-2.5 text-xs font-mono"
              />
            </div>
          </div>

          <div className="space-y-1">
            <Label htmlFor="comm-dev-notes" className="text-[11px] text-muted">
              Commissioning &amp; Remediation Notes
            </Label>
            <TextArea
              id="comm-dev-notes"
              aria-label="Device Commissioning Notes"
              rows={2}
              fullWidth
              placeholder="DSP file loaded, PoE+ wattage verified, EDID table saved..."
              value={comm?.notes || ''}
              onChange={(e) => updateDeviceField({ notes: e.target.value })}
              className="px-2.5 py-2 text-xs"
            />
          </div>
        </div>

        <Separator />

        {/* Clickable Connected Cables List */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-muted">
              Terminating Cables ({connectedCables.length})
            </span>
          </div>

          {connectedCables.length === 0 ? (
            <p className="text-[11px] text-muted">No cables currently wired to this device.</p>
          ) : (
            <div className="border border-border rounded-lg divide-y divide-separator bg-background/60 overflow-hidden">
              {connectedCables.map((entry) => {
                const cStatus = getCableCommissioningStatus(entry.cable);
                const cMeta = CABLE_STATUS_META[cStatus];
                const isOrigin = entry.cable.fromDeviceId === dev.id;
                const peerDev = allDevices.find(
                  (d) => d.id === (isOrigin ? entry.cable.toDeviceId : entry.cable.fromDeviceId)
                );
                const peerTag = peerDev?.deviceTag || peerDev?.model || 'Peer';
                const localPort = isOrigin ? entry.fromPortName : entry.toPortName;

                return (
                  <button
                    key={entry.cable.id}
                    type="button"
                    onClick={() => onFocusCable(entry.cable.id, entry.primarySheetId)}
                    className="w-full px-3 py-2 text-left hover:bg-surface-secondary/80 transition-colors cursor-pointer flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="font-mono text-[11px] font-semibold text-foreground truncate">
                        {entry.cable.cableIdTag}
                      </div>
                      <div className="font-mono text-[10px] text-muted truncate">
                        {localPort} {isOrigin ? '→' : '←'} {peerTag}
                      </div>
                    </div>
                    <span className={`font-mono text-[10px] font-semibold shrink-0 inline-flex items-center gap-1 ${cMeta.textClass}`}>
                      {cStatus === 'verified' && <CheckCircle2 className="w-3 h-3" />}
                      {cStatus === 'fault' && <AlertTriangle className="w-3 h-3" />}
                      <span>{cMeta.shortLabel}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Prev / Next Unverified Footer */}
      <div className="px-4 py-2.5 border-t border-border bg-surface-secondary/60 flex items-center justify-between gap-2 shrink-0">
        <Button
          size="sm"
          variant="secondary"
          onPress={() => handleStep('prev')}
          isDisabled={unverifiedQueue.length === 0}
          className="h-7 px-2.5 text-[11px] rounded-md border border-border gap-1 whitespace-nowrap"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          <span>Prev Unverified</span>
        </Button>
        <span className="font-mono text-[10.5px] text-muted tabular-nums">
          {unverifiedQueue.length} left
        </span>
        <Button
          size="sm"
          variant="secondary"
          onPress={() => handleStep('next')}
          isDisabled={unverifiedQueue.length === 0}
          className="h-7 px-2.5 text-[11px] rounded-md border border-border gap-1 whitespace-nowrap"
        >
          <span>Next Unverified</span>
          <ChevronRight className="w-3.5 h-3.5" />
        </Button>
      </div>
    </aside>
  );
};
