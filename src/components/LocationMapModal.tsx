import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Cable as CableIcon,
  Check,
  CheckCircle2,
  Download,
  Info,
  Link2,
  Map as MapIcon,
  Plus,
  RefreshCw,
  Ruler,
  Settings,
  Trash2,
} from 'lucide-react';
import {
  Button,
  Chip,
  Input,
  Label,
  Separator,
  TextArea,
  ToggleButton,
  ToggleButtonGroup,
} from '@heroui/react';
import {
  CanvasSheet,
  EuroblockDisplayMode,
  LocationRouteLink,
  LocationRouteType,
  LocationZoneKind,
  MeasurementSystem,
  PhysicalLayout,
  ProjectMetadata,
} from '../types/cad';
import {
  CableLengthUpdate,
  MAP_CARD_HEIGHT,
  MAP_CARD_WIDTH,
  LOCATION_ROUTE_TYPES,
  LOCATION_ROUTE_TYPE_LABELS,
  analyzePhysicalLayout,
  buildCableLengthUpdates,
  computeMapCanvasHeight,
  computeMapCanvasWidth,
  createRouteLink,
  findRouteLinkBetween,
  getDefaultIncludedCableIds,
  getLocationKindLabel,
  normalizePhysicalLayout,
} from '../utils/physicalLayout';
import {
  DEFAULT_LENGTH_ESTIMATE_SETTINGS,
  formatLength,
  formatOtherSystem,
  fromMeters,
  getSystemLabel,
  getUnitLabel,
  toMeters,
  useMeasurementSystem,
} from '../utils/measurementUnits';
import { exportLocationMapReportPdf } from '../utils/locationMapPdf';
import { renderLocationKindIcon } from './LocationZoneLayer';
import { AppModal, AppSelect } from './ui/HeroHelpers';
import { useNumericDraft } from '../hooks/useNumericDraft';
import { ESCAPE_PRIORITY, useEscapeDismiss } from '../hooks/useEscapeDismiss';

interface LocationMapModalProps {
  isOpen: boolean;
  onClose: () => void;
  sheets: CanvasSheet[];
  metadata: ProjectMetadata;
  euroblockMode: EuroblockDisplayMode;
  onUpdatePhysicalLayout: (layout: PhysicalLayout) => void;
  onApplyLengthUpdates: (updates: CableLengthUpdate[], system: MeasurementSystem) => void;
}

type SideTab = 'inspect' | 'rules';
type BottomTab = 'cables' | 'routes';

const KIND_STYLES: Record<
  LocationZoneKind,
  { cardSelected: string; iconBox: string; dot: string }
> = {
  rack: {
    cardSelected: 'border-sky-400 ring-2 ring-sky-400/30',
    iconBox: 'border-sky-500/40 bg-sky-500/15 text-sky-300',
    dot: 'bg-sky-400',
  },
  room: {
    cardSelected: 'border-blue-400 ring-2 ring-blue-400/30',
    iconBox: 'border-blue-500/40 bg-blue-500/15 text-blue-300',
    dot: 'bg-blue-400',
  },
  lectern: {
    cardSelected: 'border-amber-400 ring-2 ring-amber-400/30',
    iconBox: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
    dot: 'bg-amber-400',
  },
  ceiling: {
    cardSelected: 'border-violet-400 ring-2 ring-violet-400/30',
    iconBox: 'border-violet-500/40 bg-violet-500/15 text-violet-300',
    dot: 'bg-violet-400',
  },
  wall: {
    cardSelected: 'border-emerald-400 ring-2 ring-emerald-400/30',
    iconBox: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
    dot: 'bg-emerald-400',
  },
  custom: {
    cardSelected: 'border-slate-400 ring-2 ring-slate-400/30',
    iconBox: 'border-slate-500/40 bg-slate-500/15 text-slate-300',
    dot: 'bg-slate-400',
  },
};

function formatEditable(value: number, decimals: number): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = Number(value.toFixed(decimals));
  return String(rounded);
}

interface CommitNumberInputProps {
  id: string;
  label: string;
  value: number;
  onCommit: (next: number) => void;
  unit?: string;
  min?: number;
  max?: number;
  step?: number;
  decimals?: number;
  hint?: string;
  ariaLabel?: string;
}

/** Numeric field that keeps local text while typing, commits only edited values, and never rewrites on focus/blur alone. */
const CommitNumberInput: React.FC<CommitNumberInputProps> = ({
  id,
  label,
  value,
  onCommit,
  unit,
  min = 0,
  max = 100000,
  step = 1,
  decimals = 1,
  hint,
  ariaLabel,
}) => {
  const draft = useNumericDraft<number>({
    value,
    format: (next) => formatEditable(Number(next), decimals),
    parse: (raw) => {
      const parsed = Number(raw.trim());
      return Number.isFinite(parsed) ? parsed : null;
    },
    onCommit,
    clamp: (next) => Math.min(max, Math.max(min, next)),
    resetKey: decimals,
  });

  return (
    <div className="space-y-1">
      <Label htmlFor={id} className="text-[11px] font-medium text-muted">
        {label}
      </Label>
      <div className="relative">
        <Input
          id={id}
          aria-label={ariaLabel || label}
          type="number"
          inputMode="decimal"
          min={min}
          max={max}
          step={step}
          value={draft.text}
          onFocus={draft.onFocus}
          onBlur={draft.onBlur}
          onChange={(e) => draft.onChange(e.target.value)}
          className={`w-full h-8 px-2.5 font-mono text-xs tabular-nums ${unit ? 'pr-9' : ''}`}
        />
        {unit && (
          <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-mono text-muted pointer-events-none">
            {unit}
          </span>
        )}
      </div>
      {hint && <p className="text-[10px] text-muted leading-snug">{hint}</p>}
    </div>
  );
};

export const LocationMapModal: React.FC<LocationMapModalProps> = ({
  isOpen,
  onClose,
  sheets,
  metadata,
  euroblockMode,
  onUpdatePhysicalLayout,
  onApplyLengthUpdates,
}) => {
  const [system, setSystem] = useMeasurementSystem();
  const [selectedLocationKey, setSelectedLocationKey] = useState<string | null>(null);
  const [selectedLinkId, setSelectedLinkId] = useState<string | null>(null);
  const [sideTab, setSideTab] = useState<SideTab>('inspect');
  const [bottomTab, setBottomTab] = useState<BottomTab>('cables');
  const [isConnecting, setIsConnecting] = useState(false);
  const [connectStartKey, setConnectStartKey] = useState<string | null>(null);
  const [includedOverrides, setIncludedOverrides] = useState<Record<string, boolean>>({});
  const [toast, setToast] = useState<string | null>(null);
  const [dragPreview, setDragPreview] = useState<{ key: string; x: number; y: number } | null>(
    null
  );

  const dragRef = useRef<{
    key: string;
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    x: number;
    y: number;
    moved: boolean;
  } | null>(null);

  const layout = useMemo(
    () => normalizePhysicalLayout(metadata.physicalLayout),
    [metadata.physicalLayout]
  );

  const analysis = useMemo(
    () => analyzePhysicalLayout(sheets, layout, euroblockMode),
    [sheets, layout, euroblockMode]
  );

  const defaultIncludedIds = useMemo(
    () => getDefaultIncludedCableIds(analysis),
    [analysis]
  );

  const selectedLink = useMemo(
    () => (selectedLinkId ? analysis.links.find((link) => link.id === selectedLinkId) || null : null),
    [analysis.links, selectedLinkId]
  );
  const selectedLinkSummary = useMemo(
    () =>
      selectedLinkId
        ? analysis.routeSummaries.find((summary) => summary.link.id === selectedLinkId) || null
        : null,
    [analysis.routeSummaries, selectedLinkId]
  );
  const selectedLocation = useMemo(
    () => (selectedLocationKey ? analysis.locationByKey.get(selectedLocationKey) || null : null),
    [analysis.locationByKey, selectedLocationKey]
  );

  const nodesWithPreview = useMemo(
    () =>
      analysis.nodes.map((node) =>
        dragPreview && dragPreview.key === node.key
          ? { ...node, x: dragPreview.x, y: dragPreview.y }
          : node
      ),
    [analysis.nodes, dragPreview]
  );

  const canvasHeight = useMemo(() => computeMapCanvasHeight(nodesWithPreview), [nodesWithPreview]);
  const canvasWidth = useMemo(() => computeMapCanvasWidth(nodesWithPreview), [nodesWithPreview]);
  const nodeByKey = useMemo(
    () => new Map(nodesWithPreview.map((node) => [node.key, node])),
    [nodesWithPreview]
  );

  const locationCableStats = useMemo(() => {
    const stats = new Map<string, { total: number; unrouted: number }>();
    for (const row of analysis.cableRows) {
      const keys = new Set<string>();
      if (row.fromLocationKey) keys.add(row.fromLocationKey);
      if (row.toLocationKey) keys.add(row.toLocationKey);
      for (const key of keys) {
        const entry = stats.get(key) || { total: 0, unrouted: 0 };
        entry.total += 1;
        if (row.estimate.status === 'unrouted') entry.unrouted += 1;
        stats.set(key, entry);
      }
    }
    return stats;
  }, [analysis.cableRows]);

  const effectiveIncludedIds = useMemo(() => {
    const ids = new Set<string>();
    for (const row of analysis.cableRows) {
      if (row.estimate.status !== 'estimated') continue;
      const override = includedOverrides[row.cable.id];
      const included =
        override !== undefined ? override : defaultIncludedIds.has(row.cable.id);
      if (included) ids.add(row.cable.id);
    }
    return ids;
  }, [analysis.cableRows, defaultIncludedIds, includedOverrides]);

  const pendingUpdates = useMemo(
    () => buildCableLengthUpdates(analysis, effectiveIncludedIds),
    [analysis, effectiveIncludedIds]
  );

  const hasOverrides = Object.keys(includedOverrides).length > 0;

  // Reset transient UI state whenever the modal opens.
  useEffect(() => {
    if (!isOpen) return;
    setSelectedLocationKey(null);
    setSelectedLinkId(null);
    setSideTab('inspect');
    setBottomTab('cables');
    setIsConnecting(false);
    setConnectStartKey(null);
    setIncludedOverrides({});
    setToast(null);
    setDragPreview(null);
    dragRef.current = null;
  }, [isOpen]);

  // Clear selections that no longer exist after locations/routes change.
  useEffect(() => {
    if (selectedLocationKey && !analysis.locationByKey.has(selectedLocationKey)) {
      setSelectedLocationKey(null);
    }
    if (selectedLinkId && !analysis.links.some((link) => link.id === selectedLinkId)) {
      setSelectedLinkId(null);
    }
    if (connectStartKey && !analysis.locationByKey.has(connectStartKey)) {
      setConnectStartKey(null);
    }
  }, [analysis, selectedLocationKey, selectedLinkId, connectStartKey]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const cancelConnect = useCallback(() => {
    setIsConnecting(false);
    setConnectStartKey(null);
  }, []);

  useEscapeDismiss(isOpen && isConnecting, cancelConnect, ESCAPE_PRIORITY.INLINE_CANCEL);

  const updateLayout = useCallback(
    (next: PhysicalLayout) => {
      onUpdatePhysicalLayout(normalizePhysicalLayout(next));
    },
    [onUpdatePhysicalLayout]
  );

  const startConnect = useCallback((fromKey?: string | null) => {
    setIsConnecting(true);
    setConnectStartKey(fromKey || null);
    setSelectedLinkId(null);
    if (fromKey) {
      setSelectedLocationKey(fromKey);
    }
    setSideTab('inspect');
  }, []);

  const selectLink = useCallback((linkId: string) => {
    setSelectedLinkId(linkId);
    setSelectedLocationKey(null);
    setIsConnecting(false);
    setConnectStartKey(null);
    setSideTab('inspect');
  }, []);

  const handleCardActivate = useCallback(
    (key: string) => {
      if (isConnecting) {
        if (!connectStartKey) {
          setConnectStartKey(key);
          setSelectedLocationKey(key);
          setSelectedLinkId(null);
          return;
        }
        if (connectStartKey === key) return;

        const existing = findRouteLinkBetween(layout.links, connectStartKey, key);
        if (existing) {
          setIsConnecting(false);
          setConnectStartKey(null);
          selectLink(existing.id);
          setBottomTab('routes');
          setToast('That route already exists. Adjust its distance in the inspector.');
          return;
        }

        const nextLink: LocationRouteLink = createRouteLink(connectStartKey, key, {
          horizontalMeters: toMeters(10, system),
          verticalMeters: 0,
          routeType: 'cable-tray',
        });
        updateLayout({ ...layout, links: [...layout.links, nextLink] });
        setIsConnecting(false);
        setConnectStartKey(null);
        setSelectedLocationKey(null);
        setSelectedLinkId(nextLink.id);
        setSideTab('inspect');
        setBottomTab('routes');
        setToast('Route added. Enter the measured horizontal and vertical distances.');
        return;
      }

      setSelectedLocationKey(key);
      setSelectedLinkId(null);
      setSideTab('inspect');
    },
    [
      isConnecting,
      connectStartKey,
      layout,
      system,
      updateLayout,
      selectLink,
    ]
  );

  const handleCardPointerDown = (e: React.PointerEvent<HTMLDivElement>, key: string) => {
    if (e.button !== 0) return;
    const node = nodeByKey.get(key);
    if (!node) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      key,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: node.x,
      originY: node.y,
      x: node.x,
      y: node.y,
      moved: false,
    };
    setDragPreview({ key, x: node.x, y: node.y });
  };

  const handleCardPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    drag.moved = true;
    const maxX = Math.max(8, canvasWidth - MAP_CARD_WIDTH - 12);
    const maxY = Math.max(8, canvasHeight - MAP_CARD_HEIGHT - 12);
    const nextX = Math.min(maxX, Math.max(12, drag.originX + dx));
    const nextY = Math.min(maxY, Math.max(12, drag.originY + dy));
    drag.x = nextX;
    drag.y = nextY;
    setDragPreview({ key: drag.key, x: nextX, y: nextY });
  };

  const finishCardPointer = (e: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragRef.current = null;
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setDragPreview(null);
    if (cancelled) return;

    if (drag.moved) {
      const movedNodes = analysis.nodes.map((node) => ({
        key: node.key,
        x: node.key === drag.key ? drag.x : node.x,
        y: node.key === drag.key ? drag.y : node.y,
      }));
      updateLayout({ ...layout, nodes: movedNodes });
    } else {
      handleCardActivate(drag.key);
    }
  };

  const handleSelectLink = (linkId: string) => {
    selectLink(linkId);
  };

  const handleUpdateSelectedLink = (updates: Partial<LocationRouteLink>) => {
    if (!selectedLink) return;
    updateLayout({
      ...layout,
      links: layout.links.map((link) =>
        link.id === selectedLink.id ? { ...link, ...updates } : link
      ),
    });
  };

  const handleDeleteLink = (linkId: string) => {
    updateLayout({ ...layout, links: layout.links.filter((link) => link.id !== linkId) });
    if (selectedLinkId === linkId) setSelectedLinkId(null);
    setToast('Route removed. Cables that used it may now need another route.');
  };

  const handleUpdateSettings = (updates: Partial<PhysicalLayout['settings']>) => {
    updateLayout({
      ...layout,
      settings: { ...layout.settings, ...updates },
    });
  };

  const handleResetRules = () => {
    updateLayout({
      ...layout,
      settings: { ...DEFAULT_LENGTH_ESTIMATE_SETTINGS },
    });
    setToast('Length rules reset to defaults.');
  };

  const handleAutoArrange = () => {
    updateLayout({ ...layout, nodes: [] });
    setDragPreview(null);
    setToast('Cards arranged in a clean starting grid. Drag them to match the job.');
  };

  const toggleCableIncluded = (cableId: string, included: boolean) => {
    setIncludedOverrides((prev) => ({ ...prev, [cableId]: included }));
  };

  const resetIncludedPicks = () => {
    setIncludedOverrides({});
  };

  const handleApplyEstimates = () => {
    if (pendingUpdates.length === 0) return;
    onApplyLengthUpdates(pendingUpdates, system);
    setIncludedOverrides({});
    setToast(
      `Applied ${pendingUpdates.length} estimated length${pendingUpdates.length === 1 ? '' : 's'} to the cable schedule in ${getUnitLabel(system)}.`
    );
  };

  const handleExportPdf = () => {
    try {
      exportLocationMapReportPdf({
        sheets,
        metadata: { ...metadata, physicalLayout: layout },
        layout,
        euroblockMode,
        system,
      });
      setToast('Location map and route report PDF exported.');
    } catch {
      setToast('Could not export the PDF. Check the browser download settings.');
    }
  };

  const unitLabel = getUnitLabel(system);
  const estimatedSelectedCount = pendingUpdates.length;

  // ---------------------------------------------------------------------------
  // MAP CANVAS
  // ---------------------------------------------------------------------------
  const renderMap = () => {
    if (analysis.locations.length === 0) {
      return (
        <div className="flex-1 min-h-[300px] flex items-center justify-center p-8 bg-[#08111f]">
          <div className="max-w-md text-center space-y-3">
            <div className="mx-auto w-12 h-12 rounded-2xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-300">
              <MapIcon className="w-6 h-6" />
            </div>
            <h3 className="text-sm font-semibold text-foreground">No locations in this project yet</h3>
            <p className="text-xs text-muted leading-relaxed">
              Draw a Location Zone on a schematic sheet, or assign a Location to a device in its
              inspector. SchemAV then creates one large card for each location here.
            </p>
          </div>
        </div>
      );
    }

    return (
      <div
        className="flex-1 min-h-[300px] overflow-auto bg-[#08111f]"
        data-testid="location-map-canvas"
      >
        <div
          className="relative"
          style={{
            width: canvasWidth,
            height: canvasHeight,
            backgroundImage:
              'radial-gradient(circle, rgba(148,163,184,0.18) 1px, transparent 1.2px)',
            backgroundSize: '24px 24px',
          }}
        >
          {/* Route lines sit behind cards */}
          <svg
            className="absolute inset-0 z-0 pointer-events-none"
            width={canvasWidth}
            height={canvasHeight}
            aria-hidden="true"
          >
            {analysis.links.map((link) => {
              const from = nodeByKey.get(link.fromLocationKey);
              const to = nodeByKey.get(link.toLocationKey);
              if (!from || !to) return null;
              const x1 = from.x + MAP_CARD_WIDTH / 2;
              const y1 = from.y + MAP_CARD_HEIGHT / 2;
              const x2 = to.x + MAP_CARD_WIDTH / 2;
              const y2 = to.y + MAP_CARD_HEIGHT / 2;
              const total = Math.max(0, link.horizontalMeters) + Math.max(0, link.verticalMeters);
              const isSelected = link.id === selectedLinkId;
              return (
                <g key={link.id}>
                  <line
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke="transparent"
                    strokeWidth={18}
                    className="pointer-events-auto cursor-pointer"
                    onClick={() => handleSelectLink(link.id)}
                  />
                  <line
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke={isSelected ? '#38bdf8' : total <= 0 ? '#f59e0b' : '#64748b'}
                    strokeWidth={isSelected ? 3.2 : 2}
                    strokeDasharray={total <= 0 ? '7 5' : undefined}
                    strokeLinecap="round"
                  />
                </g>
              );
            })}
          </svg>

          {/* Route distance labels */}
          {analysis.links.map((link) => {
            const from = nodeByKey.get(link.fromLocationKey);
            const to = nodeByKey.get(link.toLocationKey);
            if (!from || !to) return null;
            const midX = (from.x + to.x + MAP_CARD_WIDTH) / 2;
            const midY = (from.y + to.y + MAP_CARD_HEIGHT) / 2;
            const total = Math.max(0, link.horizontalMeters) + Math.max(0, link.verticalMeters);
            const isSelected = link.id === selectedLinkId;
            return (
              <button
                key={`label-${link.id}`}
                type="button"
                onClick={() => handleSelectLink(link.id)}
                title={`${formatLength(link.horizontalMeters, system)} horizontal + ${formatLength(link.verticalMeters, system)} vertical`}
                className={`absolute z-10 -translate-x-1/2 -translate-y-1/2 px-2 py-1 rounded-md border text-[10px] font-mono tabular-nums whitespace-nowrap shadow-lg transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-sky-500 text-slate-950 border-sky-300 font-bold'
                    : total <= 0
                    ? 'bg-amber-950/90 text-amber-300 border-amber-500/50 hover:border-amber-400'
                    : 'bg-slate-900/95 text-sky-300 border-slate-600/80 hover:border-sky-400'
                }`}
                style={{ left: midX, top: midY }}
              >
                {total <= 0 ? 'Set route distance' : formatLength(total, system)}
              </button>
            );
          })}

          {/* Draggable location cards */}
          {nodesWithPreview.map((node) => {
            const style = KIND_STYLES[node.kind] || KIND_STYLES.custom;
            const isSelected = selectedLocationKey === node.key;
            const isConnectStart = isConnecting && connectStartKey === node.key;
            const stats = locationCableStats.get(node.key) || { total: 0, unrouted: 0 };
            const tags = node.devices
              .slice(0, 3)
              .map((entry) => entry.device.deviceTag || entry.device.customName || entry.device.model)
              .join(' · ');
            const moreCount = Math.max(0, node.devices.length - 3);

            return (
              <div
                key={node.key}
                role="button"
                tabIndex={0}
                aria-label={`Location ${node.name}`}
                aria-pressed={isSelected}
                data-testid={`location-card-${node.key}`}
                onPointerDown={(e) => handleCardPointerDown(e, node.key)}
                onPointerMove={handleCardPointerMove}
                onPointerUp={(e) => finishCardPointer(e, false)}
                onPointerCancel={(e) => finishCardPointer(e, true)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handleCardActivate(node.key);
                  }
                }}
                style={{
                  left: node.x,
                  top: node.y,
                  width: MAP_CARD_WIDTH,
                  height: MAP_CARD_HEIGHT,
                }}
                className={`absolute z-20 rounded-xl border-2 bg-surface/95 p-3 text-left shadow-xl backdrop-blur-sm select-none touch-none cursor-grab active:cursor-grabbing outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                  isConnectStart
                    ? 'border-sky-400 ring-2 ring-sky-400/40'
                    : isSelected
                    ? style.cardSelected
                    : 'border-border hover:border-slate-500'
                }`}
              >
                <div className="flex items-start justify-between gap-1.5 pointer-events-none">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`w-7 h-7 rounded-lg border flex items-center justify-center shrink-0 ${style.iconBox}`}
                    >
                      {renderLocationKindIcon(node.kind, 'w-3.5 h-3.5')}
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-foreground truncate">
                        {node.name}
                      </div>
                      <div className="text-[9.5px] text-muted truncate">
                        {getLocationKindLabel(node.kind)}
                      </div>
                    </div>
                  </div>
                  {isConnectStart && (
                    <span className="text-[9px] font-mono uppercase tracking-wide px-1.5 py-0.5 rounded bg-sky-500 text-slate-950 font-bold shrink-0">
                      Start
                    </span>
                  )}
                </div>

                <div className="mt-2 flex items-center gap-1.5 text-[10px] text-muted pointer-events-none">
                  <span className="font-mono text-foreground/90">
                    {node.devices.length} device{node.devices.length === 1 ? '' : 's'}
                  </span>
                  <span>·</span>
                  <span className="truncate">{node.sheetNumbers.join(', ') || 'No sheet'}</span>
                </div>

                <div className="mt-1 text-[10px] text-muted/90 truncate pointer-events-none">
                  {tags || 'No devices assigned'}
                  {moreCount > 0 ? ` · +${moreCount}` : ''}
                </div>

                <div className="mt-1.5 flex items-center gap-2 pointer-events-none">
                  {stats.total > 0 ? (
                    <span className="text-[9.5px] font-mono text-sky-300">
                      {stats.total} cable{stats.total === 1 ? '' : 's'}
                    </span>
                  ) : (
                    <span className="text-[9.5px] font-mono text-muted/70">No cables</span>
                  )}
                  {stats.unrouted > 0 && (
                    <span className="text-[9.5px] font-mono text-amber-300 inline-flex items-center gap-0.5">
                      <AlertTriangle className="w-2.5 h-2.5" />
                      {stats.unrouted} need route
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  // ---------------------------------------------------------------------------
  // RIGHT SIDEBAR: INSPECTOR / RULES
  // ---------------------------------------------------------------------------
  const renderInspector = () => {
    if (selectedLink && selectedLinkSummary) {
      return (
        <div className="p-4 space-y-4" data-testid="route-inspector">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-sky-300">
              <Link2 className="w-3.5 h-3.5" />
              <span>Route Inspector</span>
            </div>
            <Button
              size="sm"
              variant="danger-soft"
              onPress={() => handleDeleteLink(selectedLink.id)}
              className="h-7 px-2 text-[10.5px] gap-1"
            >
              <Trash2 className="w-3 h-3" />
              <span>Remove</span>
            </Button>
          </div>

          <div className="p-3 rounded-xl bg-background/70 border border-border space-y-2">
            <div className="flex items-center gap-2 text-xs font-medium text-foreground">
              <span className="truncate">{selectedLinkSummary.fromName}</span>
              <ArrowRight className="w-3.5 h-3.5 text-muted shrink-0" />
              <span className="truncate">{selectedLinkSummary.toName}</span>
            </div>
            <div className="flex items-center justify-between text-[11px] font-mono">
              <span className="text-muted">Route length</span>
              <span className="text-sky-300 font-bold tabular-nums">
                {formatLength(selectedLinkSummary.totalMeters, system)}
              </span>
            </div>
            <div className="flex items-center justify-between text-[10px] text-muted">
              <span>Used by {selectedLinkSummary.cableCount} cable{selectedLinkSummary.cableCount === 1 ? '' : 's'}</span>
              <span>{formatOtherSystem(selectedLinkSummary.totalMeters, system)}</span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <CommitNumberInput
              id="route-horizontal"
              label="Horizontal run"
              value={fromMeters(selectedLink.horizontalMeters, system)}
              onCommit={(next) =>
                handleUpdateSelectedLink({ horizontalMeters: toMeters(next, system) })
              }
              unit={unitLabel}
              min={0}
              step={system === 'imperial' ? 5 : 1}
              hint="Typed distance along the route."
            />
            <CommitNumberInput
              id="route-vertical"
              label="Vertical drop / rise"
              value={fromMeters(selectedLink.verticalMeters, system)}
              onCommit={(next) =>
                handleUpdateSelectedLink({ verticalMeters: toMeters(next, system) })
              }
              unit={unitLabel}
              min={0}
              step={system === 'imperial' ? 1 : 0.5}
              hint="Floor-to-ceiling or rack drop."
            />
          </div>

          <div className="space-y-1">
            <Label className="text-[11px] font-medium text-muted">Route type</Label>
            <AppSelect
              ariaLabel="Route type"
              value={selectedLink.routeType || 'cable-tray'}
              onChange={(value) =>
                handleUpdateSelectedLink({ routeType: value as LocationRouteType })
              }
              options={LOCATION_ROUTE_TYPES.map((type) => ({
                value: type,
                label: LOCATION_ROUTE_TYPE_LABELS[type],
              }))}
            />
          </div>

          <div className="space-y-1">
            <Label htmlFor="route-notes" className="text-[11px] font-medium text-muted">
              Route notes (optional)
            </Label>
            <TextArea
              id="route-notes"
              aria-label="Route notes"
              rows={2}
              fullWidth
              value={selectedLink.notes || ''}
              onChange={(e) => handleUpdateSelectedLink({ notes: e.target.value })}
              placeholder="e.g. J-hook path above ceiling, penetrate wall at grid B4"
              className="px-2.5 py-2 text-xs"
            />
          </div>

          <div className="p-3 rounded-lg bg-sky-500/8 border border-sky-500/20 text-[10.5px] text-muted leading-relaxed">
            <Info className="w-3.5 h-3.5 text-sky-400 inline mr-1 -mt-0.5" />
            Cables use the shortest chain of routes between two locations. When a route is part of
            a chain, its length is added once for each cable that uses it.
          </div>
        </div>
      );
    }

    if (selectedLocation) {
      const stats = locationCableStats.get(selectedLocation.key) || { total: 0, unrouted: 0 };
      const connections = analysis.routeSummaries.filter(
        (summary) =>
          summary.link.fromLocationKey === selectedLocation.key ||
          summary.link.toLocationKey === selectedLocation.key
      );
      const unroutedHere = analysis.cableRows.filter(
        (row) =>
          row.estimate.status === 'unrouted' &&
          (row.fromLocationKey === selectedLocation.key ||
            row.toLocationKey === selectedLocation.key)
      );

      return (
        <div className="p-4 space-y-4" data-testid="location-inspector">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-muted">
                Location
              </div>
              <div className="text-sm font-semibold text-foreground truncate mt-0.5">
                {selectedLocation.name}
              </div>
              <div className="text-[10.5px] text-muted">
                {getLocationKindLabel(selectedLocation.kind)} ·{' '}
                {selectedLocation.sheetNumbers.join(', ') || 'No sheet'}
              </div>
            </div>
            <Chip size="sm" variant="soft" className="font-mono text-[10px] h-5 shrink-0">
              {selectedLocation.devices.length} device{selectedLocation.devices.length === 1 ? '' : 's'}
            </Chip>
          </div>

          <Button
            size="sm"
            variant="primary"
            fullWidth
            onPress={() => startConnect(selectedLocation.key)}
            className="h-8 gap-1.5 text-xs"
          >
            <Link2 className="w-3.5 h-3.5" />
            <span>Draw route from this location</span>
          </Button>

          {unroutedHere.length > 0 && (
            <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-[10.5px] text-amber-200 leading-snug">
              <AlertTriangle className="w-3.5 h-3.5 inline mr-1 -mt-0.5" />
              {unroutedHere.length} cable{unroutedHere.length === 1 ? '' : 's'} from this location
              still need a route.
            </div>
          )}

          <div className="space-y-1.5">
            <div className="text-[10.5px] font-semibold uppercase tracking-wider text-muted">
              Devices in this location
            </div>
            {selectedLocation.devices.length === 0 ? (
              <div className="text-[11px] text-muted italic">
                No devices enclosed yet. Move a device inside this zone or assign its location.
              </div>
            ) : (
              <div className="max-h-36 overflow-y-auto rounded-lg border border-border divide-y divide-separator bg-background/50">
                {selectedLocation.devices.map((entry) => (
                  <div
                    key={`${entry.sheetId}:${entry.device.id}`}
                    className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px]"
                  >
                    <span className="font-mono text-foreground truncate">
                      {entry.device.deviceTag || entry.device.customName || entry.device.model}
                    </span>
                    <span className="text-[10px] text-muted shrink-0">
                      {entry.sheetNumber}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="text-[10.5px] font-semibold uppercase tracking-wider text-muted">
              Route connections ({connections.length})
            </div>
            {connections.length === 0 ? (
              <div className="text-[11px] text-muted leading-relaxed">
                No routes yet. Select <strong className="text-foreground">Draw route</strong>, then
                click another location card to connect them.
              </div>
            ) : (
              <div className="space-y-1.5">
                {connections.map((summary) => {
                  const otherKey =
                    summary.link.fromLocationKey === selectedLocation.key
                      ? summary.link.toLocationKey
                      : summary.link.fromLocationKey;
                  return (
                    <button
                      key={summary.link.id}
                      type="button"
                      onClick={() => handleSelectLink(summary.link.id)}
                      className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border border-border bg-background/60 hover:border-sky-500/50 hover:bg-surface-secondary text-left transition-colors cursor-pointer"
                    >
                      <span className="min-w-0">
                        <span className="block text-[11px] text-foreground truncate">
                          {analysis.locationByKey.get(otherKey)?.name || otherKey}
                        </span>
                        <span className="block text-[9.5px] text-muted">
                          {summary.link.routeType
                            ? LOCATION_ROUTE_TYPE_LABELS[summary.link.routeType]
                            : 'Route'}
                        </span>
                      </span>
                      <span className="text-[11px] font-mono text-sky-300 tabular-nums shrink-0">
                        {formatLength(summary.totalMeters, system)}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="text-[10.5px] text-muted leading-relaxed border-t border-separator pt-3">
            {stats.total} cable{stats.total === 1 ? '' : 's'} touch this location. To rename or
            move the zone itself, edit it on the schematic sheet.
          </div>
        </div>
      );
    }

    return (
      <div className="p-4 space-y-4" data-testid="location-map-guide">
        <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-muted">
          <MapIcon className="w-3.5 h-3.5 text-sky-400" />
          <span>How to use the map</span>
        </div>

        <ol className="space-y-2.5 text-[11px] text-muted leading-relaxed">
          <li className="flex gap-2">
            <span className="w-4 h-4 rounded-full bg-sky-500/15 border border-sky-500/30 text-sky-300 text-[9.5px] font-mono font-bold flex items-center justify-center shrink-0 mt-0.5">1</span>
            <span><strong className="text-foreground">Arrange the cards.</strong> Drag them into a rough order that matches the room. Card positions are only for reading, not for scale.</span>
          </li>
          <li className="flex gap-2">
            <span className="w-4 h-4 rounded-full bg-sky-500/15 border border-sky-500/30 text-sky-300 text-[9.5px] font-mono font-bold flex items-center justify-center shrink-0 mt-0.5">2</span>
            <span><strong className="text-foreground">Draw routes.</strong> Click Add Route, then pick two cards. Enter the measured horizontal run and vertical drop for that link.</span>
          </li>
          <li className="flex gap-2">
            <span className="w-4 h-4 rounded-full bg-sky-500/15 border border-sky-500/30 text-sky-300 text-[9.5px] font-mono font-bold flex items-center justify-center shrink-0 mt-0.5">3</span>
            <span><strong className="text-foreground">Review estimates.</strong> The Cables tab below shows each route-based length. Check the rows you want, then click Apply Estimates.</span>
          </li>
        </ol>

        {analysis.unroutedPairs.length > 0 && (
          <div className="space-y-2">
            <div className="text-[10.5px] font-semibold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>Unrouted location pairs</span>
            </div>
            {analysis.unroutedPairs.map((pair) => (
              <div
                key={`${pair.fromKey}|${pair.toKey}`}
                className="p-2.5 rounded-lg border border-amber-500/30 bg-amber-500/8 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="text-[10.5px] text-foreground truncate">
                    {pair.fromName} <ArrowRight className="w-3 h-3 inline text-muted" /> {pair.toName}
                  </div>
                  <div className="text-[9.5px] text-amber-300/90 font-mono">
                    {pair.count} cable{pair.count === 1 ? '' : 's'} need a route
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  onPress={() => startConnect(pair.fromKey)}
                  className="h-7 px-2 text-[10.5px] shrink-0"
                >
                  Add Route
                </Button>
              </div>
            ))}
          </div>
        )}

        <div className="p-3 rounded-xl bg-background/60 border border-border space-y-1.5">
          <div className="text-[10.5px] font-semibold text-foreground">Current project</div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[10.5px]">
            <span className="text-muted">Locations</span>
            <span className="font-mono text-right text-foreground">{analysis.stats.locationCount}</span>
            <span className="text-muted">Route links</span>
            <span className="font-mono text-right text-foreground">{analysis.stats.routeCount}</span>
            <span className="text-muted">Cables estimateable</span>
            <span className="font-mono text-right text-emerald-300">
              {analysis.stats.estimatedCableCount} / {analysis.stats.cableCount}
            </span>
            <span className="text-muted">Cables needing a route</span>
            <span className={`font-mono text-right ${analysis.stats.unroutedCableCount > 0 ? 'text-amber-300' : 'text-foreground'}`}>
              {analysis.stats.unroutedCableCount}
            </span>
          </div>
        </div>

        <div className="text-[10.5px] text-muted leading-relaxed">
          Nothing on the schematic moves when you edit this map. It only reads the drawing's
          location zones and device location labels.
        </div>
      </div>
    );
  };

  const renderRules = () => (
    <div className="p-4 space-y-4" data-testid="length-rules">
      <div>
        <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-sky-300">
          <Settings className="w-3.5 h-3.5" />
          <span>Length Rules</span>
        </div>
        <p className="text-[10.5px] text-muted mt-1 leading-relaxed">
          These project-wide rules turn route distances into planned cable lengths.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <CommitNumberInput
          id="rule-same-location"
          label="Same-location run"
          value={fromMeters(analysis.settings.sameLocationMeters, system)}
          onCommit={(next) => handleUpdateSettings({ sameLocationMeters: toMeters(next, system) })}
          unit={unitLabel}
          min={0}
          step={system === 'imperial' ? 1 : 0.5}
          hint="Both ends inside one location."
        />
        <CommitNumberInput
          id="rule-endpoint-loop"
          label="Service loop (each end)"
          value={fromMeters(analysis.settings.endpointLoopMeters, system)}
          onCommit={(next) => handleUpdateSettings({ endpointLoopMeters: toMeters(next, system) })}
          unit={unitLabel}
          min={0}
          step={system === 'imperial' ? 1 : 0.5}
          hint="Added twice, once per cable end."
        />
        <CommitNumberInput
          id="rule-slack"
          label="Extra allowance"
          value={analysis.settings.slackPercent}
          onCommit={(next) => handleUpdateSettings({ slackPercent: next })}
          unit="%"
          min={0}
          max={100}
          step={1}
          hint="Applied after adding the loops."
        />
        <CommitNumberInput
          id="rule-rounding"
          label="Round up to"
          value={fromMeters(analysis.settings.roundingIncrementMeters, system)}
          onCommit={(next) => handleUpdateSettings({ roundingIncrementMeters: toMeters(next, system) })}
          unit={unitLabel}
          min={0}
          step={system === 'imperial' ? 1 : 0.5}
          hint="Use 0 to turn rounding off."
        />
      </div>

      <div className="p-3 rounded-xl bg-background/70 border border-border space-y-2">
        <div className="text-[10.5px] font-semibold uppercase tracking-wider text-muted">
          Estimate formula
        </div>
        <div className="font-mono text-[10.5px] text-foreground/90 space-y-1 leading-relaxed">
          <div>1. Base = route run + drop (or same-location run)</div>
          <div>2. Add 2 × service loop</div>
          <div>3. Add {analysis.settings.slackPercent}% extra allowance</div>
          <div>
            4.{' '}
            {analysis.settings.roundingIncrementMeters > 0
              ? `Round up to ${formatLength(analysis.settings.roundingIncrementMeters, system)}`
              : 'Keep exact result (no rounding)'}
          </div>
        </div>
        <div className="text-[10px] text-muted leading-snug">
          Example: 30 ft run + 10 ft drop + 10 ft loops + 5 ft allowance = 55 ft.
        </div>
      </div>

      <div className="flex items-start gap-2 text-[10.5px] text-muted leading-relaxed">
        <Info className="w-3.5 h-3.5 text-sky-400 shrink-0 mt-0.5" />
        <span>
          Project data is stored in meters and shown as {getSystemLabel(system).toLowerCase()}.
          Switching units changes the display only; it does not change the calculated lengths.
        </span>
      </div>

      <Button
        size="sm"
        variant="secondary"
        fullWidth
        onPress={handleResetRules}
        className="h-8 text-xs gap-1.5"
      >
        <RefreshCw className="w-3.5 h-3.5" />
        <span>Reset Rules to Defaults</span>
      </Button>
    </div>
  );

  // ---------------------------------------------------------------------------
  // BOTTOM TABLES
  // ---------------------------------------------------------------------------
  const renderCableTable = () => (
    <div className="flex-1 min-h-0 overflow-auto" data-testid="cable-estimate-table">
      <table className="w-full text-left text-xs border-collapse">
        <thead className="bg-background sticky top-0 z-10 border-b border-border text-[10px] text-muted uppercase tracking-wider">
          <tr>
            <th className="py-2 pl-4 pr-2 w-10">Use</th>
            <th className="py-2 px-2">Cable ID</th>
            <th className="py-2 px-2">Locations</th>
            <th className="py-2 px-2">Route</th>
            <th className="py-2 px-2 text-right">Current ({unitLabel})</th>
            <th className="py-2 px-2 text-right">Estimate ({unitLabel})</th>
            <th className="py-2 pr-4 pl-2 text-right">Change</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-separator">
          {analysis.cableRows.length === 0 ? (
            <tr>
              <td colSpan={7} className="py-8 text-center text-muted text-[11px]">
                No cables in this project yet. Wire devices on the schematic, then return here to
                estimate cable lengths.
              </td>
            </tr>
          ) : (
            analysis.cableRows.map((row) => {
              const isEstimateable = row.estimate.status === 'estimated';
              const checked = isEstimateable && effectiveIncludedIds.has(row.cable.id);
              const sourceLabel =
                row.currentSource === 'estimated'
                  ? 'Auto'
                  : row.currentSource === 'manual'
                  ? 'Manual'
                  : 'Not set';
              const sourceClass =
                row.currentSource === 'estimated'
                  ? 'text-emerald-300 border-emerald-500/30 bg-emerald-500/10'
                  : row.currentSource === 'manual'
                  ? 'text-amber-300 border-amber-500/30 bg-amber-500/10'
                  : 'text-muted border-border bg-background';

              return (
                <tr
                  key={row.cable.id}
                  className={`transition-colors ${
                    checked ? 'bg-sky-500/6' : 'hover:bg-surface-secondary/60'
                  }`}
                >
                  <td className="py-2 pl-4 pr-2 align-middle">
                    <input
                      type="checkbox"
                      aria-label={`Include ${row.cable.cableIdTag} in estimate apply`}
                      checked={checked}
                      disabled={!isEstimateable}
                      onChange={(e) => toggleCableIncluded(row.cable.id, e.target.checked)}
                      className="w-3.5 h-3.5 accent-sky-500 cursor-pointer disabled:cursor-not-allowed disabled:opacity-30"
                    />
                  </td>
                  <td className="py-2 px-2 align-middle">
                    <div className="flex items-center gap-1.5">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: row.cable.color }}
                      />
                      <span className="font-mono font-semibold text-foreground whitespace-nowrap">
                        {row.cable.cableIdTag}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 mt-0.5">
                      <span className="text-[9.5px] uppercase font-mono text-muted">
                        {row.cable.signalCategory}
                      </span>
                      <span className={`text-[9px] font-mono px-1 rounded border ${sourceClass}`}>
                        {sourceLabel}
                      </span>
                    </div>
                  </td>
                  <td className="py-2 px-2 align-middle">
                    <div className="text-[11px] text-foreground/90 truncate max-w-[210px]">
                      {row.fromLocationName}
                    </div>
                    <div className="text-[10px] text-muted flex items-center gap-1 truncate max-w-[210px]">
                      <ArrowRight className="w-2.5 h-2.5 shrink-0" />
                      {row.toLocationName}
                    </div>
                  </td>
                  <td className="py-2 px-2 align-middle">
                    {row.estimate.status === 'estimated' ? (
                      <>
                        <div className="text-[10.5px] text-foreground/90 truncate max-w-[230px]">
                          {row.routeLabel}
                        </div>
                        <div className="text-[9.5px] text-muted font-mono">
                          {row.estimate.sameLocation
                            ? 'Same location'
                            : `H ${formatLength(row.estimate.routeHorizontalMeters, system)} + D ${formatLength(row.estimate.routeVerticalMeters, system)}`}
                        </div>
                      </>
                    ) : (
                      <span className="text-[10.5px] text-amber-300 inline-flex items-center gap-1">
                        <AlertTriangle className="w-3 h-3 shrink-0" />
                        {row.estimate.status === 'unrouted'
                          ? 'Route needed — add a link between these locations'
                          : 'Missing endpoint device'}
                      </span>
                    )}
                  </td>
                  <td className="py-2 px-2 align-middle text-right font-mono tabular-nums text-foreground/85 whitespace-nowrap">
                    {formatLength(row.currentMeters, system)}
                  </td>
                  <td className="py-2 px-2 align-middle text-right font-mono tabular-nums whitespace-nowrap">
                    {row.estimate.status === 'estimated' && row.estimate.plannedMeters !== null ? (
                      <span className="text-sky-300 font-bold">
                        {formatLength(row.estimate.plannedMeters, system)}
                      </span>
                    ) : (
                      <span className="text-muted">—</span>
                    )}
                  </td>
                  <td className="py-2 pr-4 pl-2 align-middle text-right font-mono tabular-nums whitespace-nowrap">
                    {row.deltaMeters === null ? (
                      <span className="text-muted">—</span>
                    ) : Math.abs(row.deltaMeters) <= 0.001 ? (
                      <span className="text-emerald-400">No change</span>
                    ) : (
                      <span className={row.deltaMeters > 0 ? 'text-amber-300' : 'text-emerald-400'}>
                        {row.deltaMeters > 0 ? '+' : ''}
                        {formatLength(row.deltaMeters, system)}
                      </span>
                    )}
                  </td>
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );

  const renderRouteTable = () => (
    <div className="flex-1 min-h-0 overflow-auto" data-testid="route-summary-table">
      <table className="w-full text-left text-xs border-collapse">
        <thead className="bg-background sticky top-0 z-10 border-b border-border text-[10px] text-muted uppercase tracking-wider">
          <tr>
            <th className="py-2 pl-4 pr-2">From</th>
            <th className="py-2 px-2">To</th>
            <th className="py-2 px-2">Route type</th>
            <th className="py-2 px-2 text-right">Horizontal</th>
            <th className="py-2 px-2 text-right">Vertical</th>
            <th className="py-2 px-2 text-right">Total</th>
            <th className="py-2 px-2 text-right">Cables</th>
            <th className="py-2 pr-4 pl-2 text-right">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-separator">
          {analysis.routeSummaries.length === 0 ? (
            <tr>
              <td colSpan={8} className="py-8 text-center text-muted text-[11px]">
                No routes yet. Click Add Route in the toolbar, then pick two location cards.
              </td>
            </tr>
          ) : (
            analysis.routeSummaries.map((summary) => {
              const isSelected = summary.link.id === selectedLinkId;
              return (
                <tr
                  key={summary.link.id}
                  onClick={() => handleSelectLink(summary.link.id)}
                  className={`cursor-pointer transition-colors ${
                    isSelected ? 'bg-sky-500/10' : 'hover:bg-surface-secondary/60'
                  }`}
                >
                  <td className="py-2 pl-4 pr-2 font-medium text-foreground">{summary.fromName}</td>
                  <td className="py-2 px-2 text-foreground/90">{summary.toName}</td>
                  <td className="py-2 px-2 text-[10.5px] text-muted">
                    {summary.link.routeType
                      ? LOCATION_ROUTE_TYPE_LABELS[summary.link.routeType]
                      : 'Not specified'}
                    {summary.link.notes && (
                      <div className="text-[9.5px] text-muted/80 truncate max-w-[180px]">
                        {summary.link.notes}
                      </div>
                    )}
                  </td>
                  <td className="py-2 px-2 text-right font-mono tabular-nums text-foreground/85">
                    {formatLength(summary.link.horizontalMeters, system)}
                  </td>
                  <td className="py-2 px-2 text-right font-mono tabular-nums text-foreground/85">
                    {formatLength(summary.link.verticalMeters, system)}
                  </td>
                  <td className="py-2 px-2 text-right font-mono tabular-nums text-sky-300 font-semibold">
                    {formatLength(summary.totalMeters, system)}
                  </td>
                  <td className="py-2 px-2 text-right font-mono tabular-nums text-foreground/85">
                    {summary.cableCount}
                  </td>
                  <td className="py-2 pr-4 pl-2 text-right">
                    <Button
                      isIconOnly
                      size="sm"
                      variant="ghost"
                      aria-label={`Delete route from ${summary.fromName} to ${summary.toName}`}
                      onPress={() => handleDeleteLink(summary.link.id)}
                      className="h-6 w-6 min-w-6 text-muted hover:text-rose-400"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </td>
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );

  return (
    <AppModal
      isOpen={isOpen}
      onClose={onClose}
      title="Location Map & Route Lengths"
      subtitle="Group locations, draw cable routes, and calculate planned lengths from distances you enter."
      icon={<MapIcon className="w-4 h-4" />}
      maxWidthClass="max-w-[1440px]"
      dialogClassName="h-[91vh] max-h-[940px]"
      bodyClassName="p-0 flex flex-col overflow-hidden"
      footer={
        <>
          <div className="text-[11px] text-muted min-w-0 truncate">
            {analysis.stats.routeCount} route{analysis.stats.routeCount === 1 ? '' : 's'} ·{' '}
            {analysis.stats.estimatedCableCount}/{analysis.stats.cableCount} cables estimateable ·{' '}
            <span className={analysis.stats.unroutedCableCount > 0 ? 'text-amber-300' : ''}>
              {analysis.stats.unroutedCableCount} need route
            </span>{' '}
            · Units: {getSystemLabel(system)}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button size="sm" variant="ghost" onPress={onClose}>
              Close
            </Button>
            <Button
              size="sm"
              variant="primary"
              onPress={handleApplyEstimates}
              isDisabled={estimatedSelectedCount === 0}
              className="gap-1.5 whitespace-nowrap"
              data-testid="apply-length-estimates"
            >
              <Check className="w-3.5 h-3.5" />
              <span>
                Apply Estimates ({estimatedSelectedCount})
              </span>
            </Button>
          </div>
        </>
      }
    >
      {/* Toolbar */}
      <div className="px-4 py-2.5 border-b border-border bg-background/50 flex flex-wrap items-center gap-2 shrink-0">
        <div className="flex items-center gap-1.5">
          <Ruler className="w-3.5 h-3.5 text-sky-400" />
          <ToggleButtonGroup
            aria-label="Measurement units"
            selectionMode="single"
            disallowEmptySelection
            size="sm"
            selectedKeys={new Set([system])}
            onSelectionChange={(keys) => {
              const first = Array.from(keys)[0] as MeasurementSystem | undefined;
              if (first === 'imperial' || first === 'metric') setSystem(first);
            }}
            className="bg-background p-0.5 rounded-lg border border-border"
          >
            <ToggleButton
              id="imperial"
              className="h-7 px-2.5 text-[11px] font-mono rounded-md data-[selected]:bg-accent/20 data-[selected]:text-sky-300"
            >
              Feet (Imperial)
            </ToggleButton>
            <ToggleButton
              id="metric"
              className="h-7 px-2.5 text-[11px] font-mono rounded-md data-[selected]:bg-accent/20 data-[selected]:text-sky-300"
            >
              Meters (Metric)
            </ToggleButton>
          </ToggleButtonGroup>
        </div>

        <Separator orientation="vertical" className="h-5 hidden sm:block" />

        <Button
          size="sm"
          variant={isConnecting ? 'primary' : 'secondary'}
          onPress={() => (isConnecting ? cancelConnect() : startConnect(selectedLocationKey))}
          className="gap-1.5 h-7 text-[11px]"
          data-testid="add-route-button"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{isConnecting ? 'Cancel Route' : 'Add Route'}</span>
        </Button>

        <Button
          size="sm"
          variant="secondary"
          onPress={handleAutoArrange}
          isDisabled={analysis.locations.length === 0}
          className="gap-1.5 h-7 text-[11px]"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Auto Arrange</span>
        </Button>

        <span className="hidden xl:inline text-[10.5px] text-muted ml-1">
          Not to scale · drag cards to rearrange · unit choice applies across SchemAV
        </span>

        <div className="ml-auto flex items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            onPress={handleExportPdf}
            isDisabled={analysis.locations.length === 0}
            className="gap-1.5 h-7 text-[11px]"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export PDF</span>
          </Button>
        </div>
      </div>

      {/* Connection mode banner */}
      {isConnecting && (
        <div className="px-4 py-2 bg-accent/15 border-b border-accent/30 flex items-center justify-between gap-3 text-xs shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Link2 className="w-3.5 h-3.5 text-sky-300 shrink-0" />
            <span className="text-foreground truncate">
              {connectStartKey ? (
                <>
                  Route from{' '}
                  <strong>{analysis.locationByKey.get(connectStartKey)?.name || 'location'}</strong>.
                  Now select the second location card.
                </>
              ) : (
                'Select the first location card for this route.'
              )}
            </span>
          </div>
          <Button size="sm" variant="ghost" onPress={cancelConnect} className="h-7 text-[11px] shrink-0">
            Cancel
          </Button>
        </div>
      )}

      {/* Workspace: map + inspector */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        <div className="flex flex-col flex-1 min-w-0 min-h-0 overflow-hidden">
          {renderMap()}
        </div>

        <aside className="w-full lg:w-[350px] shrink-0 border-t lg:border-t-0 lg:border-l border-border bg-surface flex flex-col min-h-0 max-h-[46%] lg:max-h-none">
          <div className="grid grid-cols-2 gap-1 p-1.5 border-b border-border bg-background/40 shrink-0">
            <button
              type="button"
              onClick={() => setSideTab('inspect')}
              className={`h-7 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                sideTab === 'inspect'
                  ? 'bg-surface-tertiary text-sky-300 shadow-sm'
                  : 'text-muted hover:text-foreground'
              }`}
            >
              Inspector
            </button>
            <button
              type="button"
              onClick={() => setSideTab('rules')}
              className={`h-7 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                sideTab === 'rules'
                  ? 'bg-surface-tertiary text-sky-300 shadow-sm'
                  : 'text-muted hover:text-foreground'
              }`}
            >
              Length Rules
            </button>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto">
            {sideTab === 'rules' ? renderRules() : renderInspector()}
          </div>
        </aside>
      </div>

      {/* Bottom tables */}
      <div className="h-[230px] shrink-0 border-t border-border bg-surface flex flex-col min-h-0">
        <div className="flex items-center justify-between gap-2 px-3 border-b border-border bg-background/40 shrink-0">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setBottomTab('cables')}
              className={`h-9 px-3 text-[11px] font-medium border-b-2 transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                bottomTab === 'cables'
                  ? 'border-sky-400 text-sky-300'
                  : 'border-transparent text-muted hover:text-foreground'
              }`}
            >
              <CableIcon className="w-3.5 h-3.5" />
              <span>Cables &amp; Estimates ({analysis.cableRows.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setBottomTab('routes')}
              className={`h-9 px-3 text-[11px] font-medium border-b-2 transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                bottomTab === 'routes'
                  ? 'border-sky-400 text-sky-300'
                  : 'border-transparent text-muted hover:text-foreground'
              }`}
            >
              <Link2 className="w-3.5 h-3.5" />
              <span>Routes ({analysis.routeSummaries.length})</span>
            </button>
          </div>
          <div className="flex items-center gap-3 text-[10.5px] text-muted shrink-0">
            {bottomTab === 'cables' && (
              <>
                <span className="hidden md:inline">
                  Checked rows are written to the cable schedule and BOM when applied.
                </span>
                {hasOverrides && (
                  <button
                    type="button"
                    onClick={resetIncludedPicks}
                    className="text-sky-400 hover:text-sky-300 cursor-pointer whitespace-nowrap"
                  >
                    Reset picks
                  </button>
                )}
              </>
            )}
            {bottomTab === 'routes' && (
              <span className="hidden md:inline">
                Click a route row to edit its distances in the inspector.
              </span>
            )}
          </div>
        </div>
        {bottomTab === 'cables' ? renderCableTable() : renderRouteTable()}
      </div>

      {/* Inline toast */}
      {toast && (
        <div
          data-testid="location-map-toast"
          className="fixed left-1/2 bottom-7 -translate-x-1/2 z-[140] max-w-[90vw] px-3.5 py-2 rounded-xl border border-sky-500/40 bg-slate-900/95 text-slate-100 text-xs shadow-2xl flex items-center gap-2"
        >
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span>{toast}</span>
        </div>
      )}
    </AppModal>
  );
};
