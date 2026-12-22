import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cpu,
  GitCompareArrows,
  List,
  Network,
  SlidersHorizontal,
  Wrench,
} from 'lucide-react';
import {
  CableConnection,
  EuroblockDisplayMode,
  EuroblockPin,
  PortDefinition,
  SignalCategory,
} from '../../types/cad';
import {
  CABLE_STATUS_META,
  DEVICE_STATUS_META,
} from '../../utils/commissioning';
import { formatLength, getMeasurementSystem } from '../../utils/measurementUnits';
import {
  getCleanPortLabel,
  getConductorStrokeColor,
  getEuroblockPins,
  getShortConnectorTag,
  isEuroblockPort,
  isNoConnectPin,
  shouldExpandEuroblock,
} from '../../utils/euroblock';
import {
  FieldDeviceRecord,
  getDevicePrimaryTag,
  PortConnectionSummary,
  SIGNAL_CATEGORY_LABELS,
} from '../../utils/mobileField';
import {
  COLLAR_COLOR_META,
  resolvePortTerminationDetail,
} from '../../data/terminationDetails';
import type { TerminationContextCable } from '../TerminationLibraryModal';
import { IsolatedDeviceSchematic } from './IsolatedDeviceSchematic';

type DeviceDetailMode = 'io' | 'schematic';
type PortDirectionFilter = 'all' | 'in' | 'out';

interface IsolatedDeviceViewProps {
  record: FieldDeviceRecord;
  breadcrumbRecords: FieldDeviceRecord[];
  euroblockMode: EuroblockDisplayMode;
  activeColorStandard: Record<SignalCategory, string>;
  highlightedCableIds?: Set<string>;
  showBackButton: boolean;
  onBack: () => void;
  onHopToDevice: (deviceId: string) => void;
  onJumpBreadcrumb: (deviceId: string) => void;
  onTogglePortExpand: (deviceId: string, portId: string, isOutput: boolean) => void;
  onSetAllDeviceCsxExpanded: (deviceId: string, expanded: boolean) => void;
  onChangeEuroblockMode: (mode: EuroblockDisplayMode) => void;
  onOpenCableCommissioning: (cable: CableConnection) => void;
  onOpenDeviceCommissioning: (record: FieldDeviceRecord) => void;
  onOpenTerminationDetail: (detailId: string, context: TerminationContextCable) => void;
}

const EuroblockPinStrip: React.FC<{
  pins: EuroblockPin[];
  connectorTag: string;
  remoteComparison?: {
    remoteTag: string;
    remotePortName: string;
    remoteConnectorTag: string;
    remotePins: EuroblockPin[];
  };
}> = ({ pins, connectorTag, remoteComparison }) => {
  const [showCompare, setShowCompare] = useState(false);

  return (
    <div className="mt-2.5 pt-2.5 border-t border-separator space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-muted">
          Captive Screw Terminal · {connectorTag} ({pins.length} pins)
        </span>
        {remoteComparison && (
          <button
            type="button"
            onClick={() => setShowCompare((prev) => !prev)}
            className={`min-h-[34px] px-2.5 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              showCompare
                ? 'bg-sky-500/20 border-sky-500/50 text-sky-300'
                : 'bg-background border-border text-muted hover:text-foreground'
            }`}
          >
            <GitCompareArrows className="w-3.5 h-3.5 shrink-0" />
            <span>{showCompare ? 'Hide Far End' : `Compare ${remoteComparison.remoteTag}`}</span>
          </button>
        )}
      </div>

      {/* Local Pinout Visual Strip */}
      <div className="rounded-xl bg-background border border-border overflow-hidden divide-y divide-separator/70">
        {pins.map((pin) => {
          const isNc = isNoConnectPin(pin);
          const stroke = getConductorStrokeColor(pin.wireColor);
          const colorCode = (pin.wireColor || '—').trim().toUpperCase();
          const isShield = colorCode === 'SH' || colorCode === 'SHD' || colorCode === 'SHIELD';

          return (
            <div
              key={pin.pinNumber}
              className={`grid grid-cols-[32px_minmax(64px,1fr)_1fr_48px] items-center gap-2 px-2.5 py-2 ${
                isNc ? 'opacity-45' : ''
              }`}
            >
              {/* Captive screw slot number */}
              <div className="w-6 h-6 rounded-md bg-surface-secondary border border-border flex items-center justify-center font-mono text-[11px] font-bold tabular-nums text-foreground">
                {pin.pinNumber}
              </div>

              {/* Silkscreen terminal label */}
              <div className="font-mono text-xs font-semibold text-foreground truncate">
                {pin.label}
              </div>

              {/* Visual conductor wire trace */}
              <div className="flex items-center">
                <svg
                  viewBox="0 0 120 12"
                  className="w-full h-3 overflow-visible"
                  aria-hidden="true"
                >
                  {isNc ? (
                    <line
                      x1="0"
                      y1="6"
                      x2="120"
                      y2="6"
                      stroke="#475569"
                      strokeWidth="1.5"
                      strokeDasharray="4 4"
                    />
                  ) : isShield ? (
                    <>
                      <line
                        x1="0"
                        y1="6"
                        x2="120"
                        y2="6"
                        stroke={stroke}
                        strokeWidth="2.5"
                        strokeDasharray="6 3"
                      />
                      <circle cx="6" cy="6" r="2.5" fill={stroke} />
                    </>
                  ) : (
                    <>
                      <line
                        x1="0"
                        y1="6"
                        x2="120"
                        y2="6"
                        stroke={stroke}
                        strokeWidth="2.75"
                        strokeLinecap="round"
                      />
                      <circle cx="6" cy="6" r="2.5" fill={stroke} />
                    </>
                  )}
                </svg>
              </div>

              {/* Wire color code */}
              <div
                className="font-mono text-[11px] font-bold text-right tabular-nums tracking-tight"
                style={{ color: isNc ? '#64748b' : stroke }}
              >
                {colorCode}
              </div>
            </div>
          );
        })}
      </div>

      {/* Optional Far-End CS-X Comparison */}
      {showCompare && remoteComparison && (
        <div className="rounded-xl bg-surface-secondary/70 border border-sky-500/30 p-2.5 space-y-2">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="font-mono font-semibold text-sky-300 truncate">
              Far End: {remoteComparison.remoteTag} · {remoteComparison.remotePortName}
            </span>
            <span className="font-mono text-muted shrink-0">
              {remoteComparison.remoteConnectorTag}
            </span>
          </div>
          <div className="rounded-lg bg-background/80 border border-border overflow-hidden divide-y divide-separator/60">
            {remoteComparison.remotePins.map((rPin) => {
              const isNc = isNoConnectPin(rPin);
              const stroke = getConductorStrokeColor(rPin.wireColor);
              const colorCode = (rPin.wireColor || '—').trim().toUpperCase();
              return (
                <div
                  key={rPin.pinNumber}
                  className={`grid grid-cols-[28px_1fr_48px] items-center gap-2 px-2.5 py-1.5 text-xs ${
                    isNc ? 'opacity-45' : ''
                  }`}
                >
                  <span className="font-mono text-[11px] font-bold tabular-nums text-muted">
                    #{rPin.pinNumber}
                  </span>
                  <span className="font-mono font-semibold text-foreground truncate">
                    {rPin.label}
                  </span>
                  <span
                    className="font-mono text-[11px] font-bold text-right tabular-nums"
                    style={{ color: isNc ? '#64748b' : stroke }}
                  >
                    {colorCode}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

export const IsolatedDeviceView: React.FC<IsolatedDeviceViewProps> = ({
  record,
  breadcrumbRecords,
  euroblockMode,
  activeColorStandard,
  highlightedCableIds,
  showBackButton,
  onBack,
  onHopToDevice,
  onJumpBreadcrumb,
  onTogglePortExpand,
  onSetAllDeviceCsxExpanded,
  onChangeEuroblockMode,
  onOpenCableCommissioning,
  onOpenDeviceCommissioning,
  onOpenTerminationDetail,
}) => {
  const [detailMode, setDetailMode] = useState<DeviceDetailMode>('io');
  const [directionFilter, setDirectionFilter] = useState<PortDirectionFilter>('all');
  const [showUnusedPorts, setShowUnusedPorts] = useState(false);
  const [specsExpanded, setSpecsExpanded] = useState(false);

  // Collapse unused ports whenever switching to a different device
  useEffect(() => {
    setShowUnusedPorts(false);
  }, [record.device.id]);

  const dev = record.device;
  const deviceStatusMeta = DEVICE_STATUS_META[record.deviceStatus];

  const allPortRows = useMemo(() => {
    const items: {
      port: PortDefinition;
      isOutput: boolean;
      connections: PortConnectionSummary[];
      isEuroblock: boolean;
      pins: EuroblockPin[] | null;
      isExpanded: boolean;
    }[] = [];

    for (const port of dev.inputs) {
      const connections = record.cablesByPortId.get(port.id) ?? [];
      const isEb = isEuroblockPort(port);
      const pins = isEb ? getEuroblockPins(port) : null;
      const expanded = Boolean(
        pins && shouldExpandEuroblock(port, connections.length > 0, euroblockMode)
      );
      items.push({
        port,
        isOutput: false,
        connections,
        isEuroblock: Boolean(isEb && pins?.length),
        pins,
        isExpanded: expanded,
      });
    }

    for (const port of dev.outputs) {
      const connections = record.cablesByPortId.get(port.id) ?? [];
      const isEb = isEuroblockPort(port);
      const pins = isEb ? getEuroblockPins(port) : null;
      const expanded = Boolean(
        pins && shouldExpandEuroblock(port, connections.length > 0, euroblockMode)
      );
      items.push({
        port,
        isOutput: true,
        connections,
        isEuroblock: Boolean(isEb && pins?.length),
        pins,
        isExpanded: expanded,
      });
    }

    return items;
  }, [dev.inputs, dev.outputs, record.cablesByPortId, euroblockMode]);

  const { wiredPorts, unusedPorts, wiredAllCount, wiredInCount, wiredOutCount } = useMemo(() => {
    const allWired = allPortRows.filter((item) => item.connections.length > 0);
    const matchesDir = (item: (typeof allPortRows)[number]) => {
      if (directionFilter === 'in' && item.isOutput) return false;
      if (directionFilter === 'out' && !item.isOutput) return false;
      return true;
    };

    return {
      wiredPorts: allPortRows.filter((item) => item.connections.length > 0 && matchesDir(item)),
      unusedPorts: allPortRows.filter((item) => item.connections.length === 0 && matchesDir(item)),
      wiredAllCount: allWired.length,
      wiredInCount: allWired.filter((i) => !i.isOutput).length,
      wiredOutCount: allWired.filter((i) => i.isOutput).length,
    };
  }, [allPortRows, directionFilter]);

  const visibleCsxPorts = useMemo(
    () =>
      (showUnusedPorts ? [...wiredPorts, ...unusedPorts] : wiredPorts).filter(
        (p) => p.isEuroblock
      ),
    [wiredPorts, unusedPorts, showUnusedPorts]
  );

  const anyCsxCollapsed = useMemo(
    () =>
      (visibleCsxPorts.length > 0 ? visibleCsxPorts : allPortRows.filter((p) => p.isEuroblock)).some(
        (p) => !p.isExpanded
      ),
    [visibleCsxPorts, allPortRows]
  );

  const effectiveLocation = dev.commissioning?.installedLocation || dev.location;
  const effectiveIp = dev.commissioning?.verifiedIp || dev.ipAddress;

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-background text-foreground">
      {/* Compact Sticky Device Header (52px) */}
      <header className="h-[52px] px-3 bg-surface/95 backdrop-blur-md border-b border-border flex items-center justify-between gap-2 shrink-0 z-20">
        <div className="flex items-center gap-1.5 min-w-0">
          {showBackButton && (
            <button
              type="button"
              onClick={onBack}
              aria-label={breadcrumbRecords.length > 1 ? 'Step back to previous device' : 'Back to device list'}
              className={`min-h-[44px] min-w-[44px] -ml-1.5 flex items-center justify-center rounded-xl text-muted hover:text-foreground hover:bg-default/60 transition-colors cursor-pointer shrink-0 ${
                breadcrumbRecords.length <= 1 ? 'lg:hidden' : ''
              }`}
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
          )}
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <h1 className="font-mono text-sm font-bold text-foreground truncate">
                {record.primaryTag}
              </h1>
              <span className="text-muted/60 text-xs" aria-hidden="true">
                ·
              </span>
              <span className="font-mono text-[11px] text-muted shrink-0">
                {record.sheetNumber}
              </span>
            </div>
            <p className="text-[11px] text-muted truncate leading-tight">
              {dev.manufacturer} {dev.model}
            </p>
          </div>
        </div>

        {/* Segmented Toggle: I/O & Pinouts vs Isolated Schematic */}
        <div
          role="tablist"
          aria-label="Isolated device view mode"
          className="inline-flex items-center p-1 rounded-xl bg-background border border-border shrink-0"
        >
          <button
            type="button"
            role="tab"
            aria-selected={detailMode === 'io'}
            onClick={() => setDetailMode('io')}
            className={`min-h-[34px] px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              detailMode === 'io'
                ? 'bg-accent/20 text-sky-300'
                : 'text-muted hover:text-foreground'
            }`}
          >
            <List className="w-3.5 h-3.5 shrink-0" />
            <span>I/O</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={detailMode === 'schematic'}
            onClick={() => setDetailMode('schematic')}
            className={`min-h-[34px] px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              detailMode === 'schematic'
                ? 'bg-accent/20 text-sky-300'
                : 'text-muted hover:text-foreground'
            }`}
          >
            <Cpu className="w-3.5 h-3.5 shrink-0" />
            <span>Schematic</span>
          </button>
        </div>
      </header>

      {/* Signal-Chain Hop Breadcrumb Trail (visible when hopping across connected devices) */}
      {breadcrumbRecords.length > 1 && (
        <div className="px-3 py-1.5 bg-surface-secondary/70 border-b border-border flex items-center gap-1 overflow-x-auto text-[11px] shrink-0">
          {breadcrumbRecords.map((crumb, idx) => {
            const isCurrent = idx === breadcrumbRecords.length - 1;
            return (
              <React.Fragment key={`${crumb.device.id}-${idx}`}>
                {idx > 0 && <ChevronRight className="w-3.5 h-3.5 text-muted/60 shrink-0" />}
                <button
                  type="button"
                  disabled={isCurrent}
                  onClick={() => onJumpBreadcrumb(crumb.device.id)}
                  className={`px-2 py-1 rounded-md font-mono whitespace-nowrap transition-colors ${
                    isCurrent
                      ? 'text-foreground font-semibold'
                      : 'text-sky-300 hover:bg-default/60 cursor-pointer'
                  }`}
                >
                  {crumb.primaryTag}
                </button>
              </React.Fragment>
            );
          })}
        </div>
      )}

      {/* Mode B: Isolated SVG Schematic View */}
      {detailMode === 'schematic' ? (
        <IsolatedDeviceSchematic
          record={record}
          euroblockMode={euroblockMode}
          onChangeEuroblockMode={onChangeEuroblockMode}
          onTogglePortExpand={(portId, isOutput) =>
            onTogglePortExpand(dev.id, portId, isOutput)
          }
          onSelectCable={onOpenCableCommissioning}
          onHopToDevice={onHopToDevice}
          highlightedCableIds={highlightedCableIds}
        />
      ) : (
        /* Mode A: Structured I/O & CS-X Pinout Inspector */
        <div className="flex-1 overflow-y-auto px-3.5 py-3.5 space-y-3.5">
          {/* Compact Device Identity & Commissioning Card */}
          <section className="rounded-2xl bg-surface border border-border overflow-hidden">
            <div className="px-3.5 py-3 flex items-center justify-between gap-3">
              <div className="min-w-0 space-y-0.5">
                <div className="text-sm font-semibold text-foreground truncate">
                  {record.displayTitle}
                </div>
                <div className="text-xs text-muted flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                  <span>{effectiveLocation || 'No location'}</span>
                  {dev.rackUnits ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{dev.rackUnits}U</span>
                    </>
                  ) : null}
                  {effectiveIp ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{effectiveIp}</span>
                    </>
                  ) : null}
                </div>
              </div>

              {/* Live Device Status Action Button */}
              <button
                type="button"
                onClick={() => onOpenDeviceCommissioning(record)}
                className={`min-h-[40px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${deviceStatusMeta.bgClass} ${deviceStatusMeta.borderClass} ${deviceStatusMeta.textClass}`}
              >
                {record.deviceStatus === 'verified' && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
                {record.deviceStatus === 'fault' && <AlertTriangle className="w-3.5 h-3.5 shrink-0" />}
                <span>{deviceStatusMeta.shortLabel}</span>
              </button>
            </div>

            {/* Quiet Summary Row + Specs Drawer Toggle */}
            <div className="px-3.5 py-2 border-t border-separator bg-background/40 flex items-center justify-between gap-2 text-xs text-muted">
              <div className="flex items-center gap-1.5 font-mono tabular-nums truncate">
                <span>{record.inboundCables.length} in</span>
                <span aria-hidden="true">/</span>
                <span>{record.outboundCables.length} out</span>
                <span aria-hidden="true">·</span>
                <span
                  className={
                    record.faultCableCount > 0
                      ? 'text-rose-300 font-semibold'
                      : record.allCables.length > 0 &&
                        record.verifiedCableCount === record.allCables.length
                      ? 'text-emerald-300 font-semibold'
                      : 'text-muted'
                  }
                >
                  {record.faultCableCount > 0
                    ? `${record.faultCableCount} fault`
                    : `${record.verifiedCableCount}/${record.allCables.length} verified`}
                </span>
              </div>

              <button
                type="button"
                onClick={() => setSpecsExpanded((prev) => !prev)}
                className="min-h-[32px] px-2 -mr-1.5 rounded-lg text-xs font-medium text-sky-300 hover:bg-default/60 inline-flex items-center gap-1 cursor-pointer shrink-0"
              >
                <span>{specsExpanded ? 'Hide Details' : 'Field Specs'}</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform duration-150 ${
                    specsExpanded ? 'rotate-180' : ''
                  }`}
                />
              </button>
            </div>

            {specsExpanded && (
              <div className="px-3.5 py-3 border-t border-separator bg-background/60 space-y-2.5 text-xs">
                <div className="grid grid-cols-2 gap-x-3 gap-y-2">
                  <div>
                    <div className="text-[11px] text-muted">Serial Number</div>
                    <div className="font-mono text-foreground truncate">
                      {dev.commissioning?.serialNumber || '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-muted">MAC Address</div>
                    <div className="font-mono text-foreground truncate">
                      {dev.commissioning?.macAddress || '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-muted">Hostname</div>
                    <div className="font-mono text-foreground truncate">
                      {dev.hostname || '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-muted">Firmware</div>
                    <div className="font-mono text-foreground truncate">
                      {dev.commissioning?.firmwareVersion || '—'}
                    </div>
                  </div>
                </div>
                {(dev.commissioning?.notes || dev.notes) && (
                  <div className="pt-1 border-t border-separator/70 text-muted leading-relaxed">
                    {dev.commissioning?.notes || dev.notes}
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => onOpenDeviceCommissioning(record)}
                  className="w-full min-h-[40px] rounded-xl border border-border bg-surface hover:bg-surface-secondary text-xs font-medium text-sky-300 flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>Edit Device Commissioning &amp; Asset Info</span>
                </button>
              </div>
            )}
          </section>

          {/* Port Direction Filters & One-Tap CS-X Expand/Collapse */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center p-1 rounded-xl bg-surface border border-border">
              {(
                [
                  { id: 'all', label: `All (${wiredAllCount})` },
                  { id: 'in', label: `In (${wiredInCount})` },
                  { id: 'out', label: `Out (${wiredOutCount})` },
                ] as { id: PortDirectionFilter; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setDirectionFilter(tab.id)}
                  className={`min-h-[36px] px-2.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer tabular-nums ${
                    directionFilter === tab.id
                      ? 'bg-accent/20 text-sky-300'
                      : 'text-muted hover:text-foreground'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {record.csxPortCount > 0 && (
              <button
                type="button"
                onClick={() => onSetAllDeviceCsxExpanded(dev.id, anyCsxCollapsed)}
                className="min-h-[40px] px-3 rounded-xl border border-border bg-surface hover:bg-surface-secondary text-xs font-medium text-sky-300 whitespace-nowrap transition-colors cursor-pointer"
              >
                {anyCsxCollapsed
                  ? `Expand CS-X (${visibleCsxPorts.length || record.csxPortCount})`
                  : 'Collapse CS-X'}
              </button>
            )}
          </div>

          {/* Wired Ports + Collapsed Unused Ports Accordion */}
          {(() => {
            const renderPortCard = (
              { port, isOutput, connections, isEuroblock, pins, isExpanded }: (typeof allPortRows)[number],
              isUnused: boolean
            ) => {
              const sigColor =
                activeColorStandard[port.signalCategory] || '#38bdf8';
                const connectorTag = getShortConnectorTag(port);
                const cleanName = getCleanPortLabel(port);
                const hasHighlightedCable = connections.some((c) =>
                  highlightedCableIds?.has(c.cable.id)
                );

                // Find first far-end Euroblock connection for optional pinout comparison
                const firstRemoteEbConn = connections.find(
                  (c) => c.remoteDevice && c.remotePort && isEuroblockPort(c.remotePort)
                );
                const remotePins = firstRemoteEbConn?.remotePort
                  ? getEuroblockPins(firstRemoteEbConn.remotePort)
                  : null;
                const remoteComparison =
                  firstRemoteEbConn && firstRemoteEbConn.remoteDevice && firstRemoteEbConn.remotePort && remotePins
                    ? {
                        remoteTag: getDevicePrimaryTag(firstRemoteEbConn.remoteDevice),
                        remotePortName: getCleanPortLabel(firstRemoteEbConn.remotePort),
                        remoteConnectorTag: getShortConnectorTag(firstRemoteEbConn.remotePort),
                        remotePins,
                      }
                    : undefined;

                return (
                  <article
                    key={port.id}
                    className={`rounded-2xl border p-3.5 transition-colors ${
                      hasHighlightedCable
                        ? 'border-sky-400/80 bg-sky-500/5'
                        : isUnused
                        ? 'border-border/75 bg-surface/65'
                        : 'border-border bg-surface'
                    }`}
                  >
                    {/* Port Header Line */}
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`inline-flex items-center gap-0.5 font-mono text-[10px] font-bold uppercase tracking-wide shrink-0 ${
                              isOutput ? 'text-sky-300' : 'text-emerald-300'
                            }`}
                          >
                            {isOutput ? (
                              <ArrowUpRight className="w-3.5 h-3.5" />
                            ) : (
                              <ArrowDownLeft className="w-3.5 h-3.5" />
                            )}
                            {isOutput ? 'OUT' : 'IN'}
                          </span>
                          <h3 className="text-sm font-semibold text-foreground truncate">
                            {cleanName}
                          </h3>
                        </div>

                        {/* Clean unboxed metadata row */}
                        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted">
                          <span className="inline-flex items-center gap-1.5">
                            <span
                              className="w-2 h-2 rounded-xs shrink-0"
                              style={{ backgroundColor: sigColor }}
                              aria-hidden="true"
                            />
                            <span>{SIGNAL_CATEGORY_LABELS[port.signalCategory]}</span>
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono text-foreground/90">{connectorTag}</span>
                          {port.maxBandwidthOrFormat && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="truncate">{port.maxBandwidthOrFormat}</span>
                            </>
                          )}
                        </div>
                      </div>

                      {/* Expandable CS-X Trigger Button */}
                      {isEuroblock && pins && (
                        <button
                          type="button"
                          onClick={() => onTogglePortExpand(dev.id, port.id, isOutput)}
                          aria-expanded={isExpanded}
                          className={`min-h-[40px] px-2.5 rounded-xl border text-xs font-mono font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 ${
                            isExpanded
                              ? 'bg-sky-500/20 border-sky-500/50 text-sky-300'
                              : 'bg-background border-border text-foreground hover:border-sky-500/50'
                          }`}
                        >
                          <span>{connectorTag}</span>
                          <ChevronDown
                            className={`w-3.5 h-3.5 transition-transform duration-150 ${
                              isExpanded ? 'rotate-180' : ''
                            }`}
                          />
                        </button>
                      )}
                    </div>

                    {/* Routed Cable Connection(s) */}
                    {connections.length > 0 ? (
                      <div className="mt-3 space-y-2">
                        {connections.map((conn) => {
                          const statusMeta = CABLE_STATUS_META[conn.status];
                          const isMatch = Boolean(highlightedCableIds?.has(conn.cable.id));
                          const remoteTag = conn.remoteDevice
                            ? getDevicePrimaryTag(conn.remoteDevice)
                            : 'External';

                          return (
                            <div
                              key={`${conn.cable.id}-${conn.direction}`}
                              className={`rounded-xl bg-background border p-2.5 space-y-2 ${
                                isMatch ? 'border-sky-400/70' : 'border-border/90'
                              }`}
                            >
                              {/* Top Cable ID + Status Action */}
                              <div className="flex items-center justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2">
                                    <span
                                      className="w-2.5 h-2.5 rounded-xs shrink-0"
                                      style={{ backgroundColor: conn.cable.color }}
                                      aria-hidden="true"
                                    />
                                    <span className="font-mono text-sm font-bold text-foreground tabular-nums truncate">
                                      {conn.cable.cableIdTag}
                                    </span>
                                  </div>
                                  <div className="text-[11px] text-muted truncate mt-0.5">
                                    {conn.cable.cableModelName || conn.cable.cableType}
                                    {conn.cable.lengthMeters
                                      ? ` · ${formatLength(conn.cable.lengthMeters, getMeasurementSystem())}`
                                      : ''}
                                  </div>
                                </div>

                                <button
                                  type="button"
                                  onClick={() => onOpenCableCommissioning(conn.cable)}
                                  className={`min-h-[40px] px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${statusMeta.bgClass} ${statusMeta.borderClass} ${statusMeta.textClass}`}
                                >
                                  {conn.status === 'verified' && (
                                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                  )}
                                  {conn.status === 'fault' && (
                                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                  )}
                                  <span>{statusMeta.shortLabel}</span>
                                </button>
                              </div>

                              {/* Tap-to-Hop Remote Device Button */}
                              <button
                                type="button"
                                disabled={!conn.remoteDevice}
                                onClick={() => {
                                  if (conn.remoteDevice) onHopToDevice(conn.remoteDevice.id);
                                }}
                                className="w-full min-h-[44px] px-2.5 py-2 rounded-lg bg-surface-secondary/70 hover:bg-surface-tertiary border border-border/70 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer disabled:opacity-50"
                              >
                                <div className="min-w-0 flex items-center gap-2">
                                  <Network className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                                  <div className="min-w-0">
                                    <div className="text-xs font-medium text-foreground truncate">
                                      <span className="text-muted mr-1">
                                        {conn.direction === 'in' ? 'From' : 'To'}
                                      </span>
                                      <span className="font-mono font-semibold text-sky-300">
                                        {remoteTag}
                                      </span>
                                      <span className="text-muted mx-1.5" aria-hidden="true">
                                        ·
                                      </span>
                                      <span>{conn.remotePortName}</span>
                                    </div>
                                    {conn.isCrossSheet && conn.remoteDeviceSheetNumber && (
                                      <div className="text-[11px] font-mono text-amber-300/90 mt-0.5">
                                        Cross-sheet · {conn.remoteDeviceSheetNumber}
                                      </div>
                                    )}
                                  </div>
                                </div>
                                <ChevronRight className="w-4 h-4 text-muted shrink-0" />
                              </button>

                              {/* Contextual Termination Detail Quick Link */}
                              {(() => {
                                const { detail: termDetail, isExplicit: isExplicitTerm } =
                                  resolvePortTerminationDetail(port, conn.cable, conn.direction);
                                if (!termDetail) return null;
                                const collarMeta = COLLAR_COLOR_META[termDetail.collarColor];
                                return (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onOpenTerminationDetail(termDetail.id, {
                                        cable: conn.cable,
                                        direction: conn.direction,
                                        deviceTag: record.primaryTag,
                                        portName: cleanName,
                                        isExplicit: isExplicitTerm,
                                      })
                                    }
                                    className="w-full min-h-[40px] px-2.5 py-1.5 rounded-lg bg-surface hover:bg-surface-secondary border border-border/80 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer"
                                  >
                                    <div className="min-w-0 flex items-center gap-2">
                                      <Wrench className="w-3.5 h-3.5 text-muted shrink-0" />
                                      <span
                                        className="w-2 h-2 rounded-xs border border-white/20 shrink-0"
                                        style={{ backgroundColor: collarMeta.hex }}
                                        aria-hidden="true"
                                      />
                                      <div className="min-w-0 text-xs truncate">
                                        <span className="font-mono font-bold text-sky-300 tabular-nums">
                                          Detail #{termDetail.code}
                                        </span>
                                        <span className="text-muted mx-1.5" aria-hidden="true">
                                          ·
                                        </span>
                                        <span className="text-foreground/90">
                                          {termDetail.shortTitle}
                                        </span>
                                      </div>
                                    </div>
                                    <span className="font-mono text-[10px] text-muted shrink-0">
                                      {isExplicitTerm ? 'Assigned' : termDetail.sheetRef}
                                    </span>
                                  </button>
                                );
                              })()}
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="mt-2 text-xs text-muted/75">
                        Open port · No cable terminated
                      </div>
                    )}

                    {/* Expanded CS-X Euroblock Pinout Strip */}
                    {isEuroblock && pins && isExpanded && (
                      <EuroblockPinStrip
                        pins={pins}
                        connectorTag={connectorTag}
                        remoteComparison={remoteComparison}
                      />
                    )}
                  </article>
              );
            };

            const unusedLabel =
              directionFilter === 'in'
                ? 'Unused Inputs'
                : directionFilter === 'out'
                ? 'Unused Outputs'
                : 'Unused Ports';

            return (
              <div className="space-y-2.5 pb-6">
                {wiredPorts.length > 0 ? (
                  wiredPorts.map((item) => renderPortCard(item, false))
                ) : (
                  <div className="py-7 px-4 text-center rounded-2xl bg-surface border border-border space-y-1">
                    <p className="text-sm font-medium text-foreground">
                      {directionFilter === 'in'
                        ? 'No wired inputs'
                        : directionFilter === 'out'
                        ? 'No wired outputs'
                        : 'No wired ports on this device'}
                    </p>
                    <p className="text-xs text-muted">
                      {unusedPorts.length > 0
                        ? `Expand ${unusedLabel} below to inspect ${unusedPorts.length} available ${
                            unusedPorts.length === 1 ? 'terminal' : 'terminals'
                          }.`
                        : 'No ports are defined for this direction.'}
                    </p>
                  </div>
                )}

                {unusedPorts.length > 0 && (
                  <section className="pt-1 space-y-2">
                    <button
                      type="button"
                      onClick={() => setShowUnusedPorts((prev) => !prev)}
                      aria-expanded={showUnusedPorts}
                      className="w-full min-h-[48px] px-3.5 py-2.5 rounded-2xl bg-surface/75 hover:bg-surface-secondary/75 border border-border flex items-center justify-between gap-3 text-left transition-colors cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-foreground flex items-center gap-2">
                          <span>{unusedLabel}</span>
                          <span className="font-mono text-[11px] text-muted tabular-nums">
                            {unusedPorts.length}
                          </span>
                        </div>
                        <div className="text-[11px] text-muted truncate">
                          {showUnusedPorts
                            ? 'Showing spare / open terminals'
                            : 'Tap to inspect spare ports & pinouts'}
                        </div>
                      </div>
                      <ChevronDown
                        className={`w-4 h-4 text-muted shrink-0 transition-transform duration-150 ${
                          showUnusedPorts ? 'rotate-180' : ''
                        }`}
                      />
                    </button>

                    {showUnusedPorts && (
                      <div className="space-y-2">
                        {unusedPorts.map((item) => renderPortCard(item, true))}
                      </div>
                    )}
                  </section>
                )}
              </div>
            );
          })()}
        </div>
      )}
    </div>
  );
};
