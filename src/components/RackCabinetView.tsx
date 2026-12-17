import React, { useEffect, useRef, useState, useMemo } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Box,
  ChevronDown,
  ChevronUp,
  Layers,
  Minimize2,
  Sliders,
  Trash2,
  Wind,
} from 'lucide-react';
import {
  EquipmentCategory,
  ExtronRsuModel,
  RackAccessoryType,
  RackWidthFraction,
  RsuShelfRow,
} from '../types/cad';
import {
  DropSpanPreview,
  MountedRackItem,
  RackElevationFace,
  RackMetricsSummary,
  RackOccupancyResult,
  RackViewMode,
  computeFitRowHeight,
  getDropSpanPreview,
  getHorizontalSlotStyle,
  getItemRailEars,
} from '../utils/rackLayout';
import {
  TOTAL_RSU_BAYS,
  canMountOnRsuShelf,
  clampRsuBay,
  formatRackWidthShort,
  formatRsuBayRange,
  getWidthInEighths,
} from '../utils/rsuShelf';

export interface DragPayload {
  source: 'mounted' | 'staged';
  id: string;
  uHeight: number;
  rackWidth: RackWidthFraction;
  horizontalPos: number;
  isAccessory?: boolean;
  currentShelfId?: string;
}

interface RackCabinetViewProps {
  rackHeight: number;
  mountedItems: MountedRackItem[];
  occupancy: RackOccupancyResult;
  metrics: RackMetricsSummary;
  viewMode: RackViewMode;
  onChangeViewMode: (mode: RackViewMode) => void;
  elevationFace: RackElevationFace;
  onChangeElevationFace: (face: RackElevationFace) => void;
  selectedItemId: string | null;
  onSelectItem: (id: string | null) => void;
  targetSlotU: number | null;
  onSelectTargetSlotU: (u: number | null) => void;
  activeDrag: DragPayload | null;
  onStartDragMounted: (item: MountedRackItem) => void;
  onEndDrag: () => void;
  onDropAtSlot: (payload: DragPayload, targetU: number) => void;
  onDropOnRsuShelf: (
    payload: DragPayload,
    shelfId: string,
    bay: number,
    row: RsuShelfRow
  ) => void;
  onMoveItem: (itemId: string, delta: number) => void;
  onUnmountDevice: (deviceId: string) => void;
  onDeleteAccessory: (accId: string) => void;
  onQuickAddAccessory: (type: RackAccessoryType, ru: number, label: string, targetU: number) => void;
  onQuickAddRsuShelf: (model: ExtronRsuModel, targetU: number) => void;
  scrollToURequest: { u: number; nonce: number } | null;
}

const CATEGORY_ACCENTS: Record<
  EquipmentCategory,
  { bar: string; led: string; label: string }
> = {
  power: { bar: 'bg-rose-500', led: 'bg-rose-400', label: 'PWR' },
  amplifier: { bar: 'bg-amber-500', led: 'bg-amber-400', label: 'AMP' },
  speaker: { bar: 'bg-orange-400', led: 'bg-orange-400', label: 'SPK' },
  dsp: { bar: 'bg-emerald-500', led: 'bg-emerald-400', label: 'DSP' },
  'audio-source': { bar: 'bg-teal-400', led: 'bg-teal-400', label: 'AUD' },
  'video-switch': { bar: 'bg-sky-500', led: 'bg-sky-400', label: 'VID' },
  'video-source': { bar: 'bg-blue-400', led: 'bg-blue-400', label: 'SRC' },
  display: { bar: 'bg-indigo-400', led: 'bg-indigo-400', label: 'DSP' },
  conferencing: { bar: 'bg-fuchsia-400', led: 'bg-fuchsia-400', label: 'UC' },
  control: { bar: 'bg-violet-500', led: 'bg-violet-400', label: 'CTRL' },
  network: { bar: 'bg-cyan-400', led: 'bg-cyan-400', label: 'NET' },
};

type EarTone =
  | 'device'
  | 'rsu'
  | 'blank-solid'
  | 'blank-vented'
  | 'shelf'
  | 'cable-manager'
  | 'selected'
  | 'conflict';

interface RackEarFlangeProps {
  side: 'left' | 'right';
  screwCount: number;
  uHeight: number;
  isUltraDense: boolean;
  isSingleLine: boolean;
  tone: EarTone;
  onClick?: (e: React.MouseEvent) => void;
  ariaLabel?: string;
  title?: string;
  testId?: string;
}

const EAR_SURFACE_CLASS: Record<EarTone, string> = {
  device: 'bg-gradient-to-b from-[#253247] via-[#1c2638] to-[#141c2b] border-slate-500/90',
  rsu: 'bg-gradient-to-b from-[#1e293b] via-[#111827] to-[#0b101b] border-slate-500/90',
  'blank-solid': 'bg-gradient-to-b from-[#1a2232] to-[#0f1623] border-slate-600/90',
  'blank-vented': 'bg-gradient-to-b from-[#13263b] to-[#0c1826] border-sky-500/55',
  shelf: 'bg-gradient-to-b from-[#2a2417] to-[#1a160e] border-amber-500/55',
  'cable-manager': 'bg-gradient-to-b from-[#241d3c] to-[#161226] border-violet-500/55',
  selected: 'bg-gradient-to-b from-[#1d3a59] to-[#10253b] border-sky-400',
  conflict: 'bg-gradient-to-b from-[#332210] to-[#21150a] border-amber-400',
};

/**
 * Machined #10-32 truss-head rack screw SVG (crisp metallic washer + Phillips head).
 */
const RackScrewHead: React.FC<{ compact: boolean }> = ({ compact }) => {
  const size = compact ? 6 : 7.5;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 10 10"
      aria-hidden="true"
      className="shrink-0 drop-shadow-[0_1px_1px_rgba(0,0,0,0.9)]"
    >
      {/* Black nylon protective washer */}
      <circle cx="5" cy="5" r="4.6" fill="#06090f" />
      {/* Machined steel truss head */}
      <circle cx="5" cy="5" r="3.6" fill="#cbd5e1" stroke="#475569" strokeWidth="0.7" />
      {/* Subtle metallic top specular highlight */}
      <circle cx="4.2" cy="4.0" r="1.4" fill="#f1f5f9" opacity="0.55" />
      {/* Phillips drive cross */}
      <path
        d="M5 2.7 V7.3 M2.7 5 H7.3"
        stroke="#1e293b"
        strokeWidth="1.05"
        strokeLinecap="round"
      />
    </svg>
  );
};

/**
 * Stamped steel 19" EIA rack ear wing extending outward from the chassis onto the Left or Right EIA rail,
 * aligning its #10-32 screw heads directly over the rail's tapped mounting holes.
 */
const RackEarFlange: React.FC<RackEarFlangeProps> = ({
  side,
  screwCount,
  uHeight,
  isUltraDense,
  isSingleLine,
  tone,
  onClick,
  ariaLabel,
  title,
  testId,
}) => {
  if (screwCount <= 0) return null;

  const isLeft = side === 'left';
  const maxVisualScrews = isUltraDense ? 1 : Math.min(8, Math.max(2, uHeight * 2));
  const visibleScrews = Math.min(maxVisualScrews, Math.max(1, screwCount));
  const earWidthPx = isUltraDense ? 13 : 23;
  const surfaceClass = EAR_SURFACE_CLASS[tone];

  // Center the screw track 7px from the ear's outer edge -> dead-center over the EIA rail's tapped holes
  const screwOffsetStyle = isUltraDense
    ? { left: '50%', transform: 'translateX(-50%)' }
    : isLeft
    ? { left: '3.5px' }
    : { right: '3.5px' };

  const paddingClass = isUltraDense
    ? 'py-0 justify-center'
    : visibleScrews === 1
    ? 'py-0 justify-center'
    : isSingleLine
    ? 'py-[2px] justify-between'
    : 'py-[4px] justify-between';

  const flangeClasses = `absolute top-[-1px] bottom-[-1px] border-y ${
    isLeft ? 'border-l rounded-l-[2px]' : 'border-r rounded-r-[2px]'
  } ${surfaceClass} shadow-[0_1px_2px_rgba(0,0,0,0.65)] transition-colors select-none ${
    onClick ? 'cursor-pointer hover:brightness-115' : 'pointer-events-none'
  }`;

  const positionStyle: React.CSSProperties = isLeft
    ? { right: '100%', width: `${earWidthPx}px` }
    : { left: '100%', width: `${earWidthPx}px` };

  const innerContent = (
    <>
      {/* Subtle vertical stamped bend seam where ear meets chassis */}
      <span
        aria-hidden="true"
        className={`absolute inset-y-0 w-[1px] bg-slate-950/70 ${isLeft ? 'right-0' : 'left-0'}`}
      />
      {/* Vertically aligned #10-32 screw heads */}
      <span
        style={screwOffsetStyle}
        className={`absolute inset-y-0 flex flex-col items-center ${paddingClass}`}
      >
        {Array.from({ length: visibleScrews }).map((_, idx) =>
          isUltraDense ? (
            <span
              key={idx}
              aria-hidden="true"
              className="w-1.5 h-1.5 rounded-full bg-slate-300 border border-slate-950"
            />
          ) : (
            <RackScrewHead key={idx} compact={isSingleLine} />
          )
        )}
      </span>
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        data-testid={testId}
        onClick={onClick}
        aria-label={ariaLabel}
        title={title}
        style={positionStyle}
        className={flangeClasses}
      >
        {innerContent}
      </button>
    );
  }

  return (
    <div
      aria-hidden="true"
      data-testid={testId}
      style={positionStyle}
      className={flangeClasses}
    >
      {innerContent}
    </div>
  );
};

export const RackCabinetView: React.FC<RackCabinetViewProps> = ({
  rackHeight,
  mountedItems,
  occupancy,
  metrics,
  viewMode,
  onChangeViewMode,
  elevationFace,
  onChangeElevationFace,
  selectedItemId,
  onSelectItem,
  targetSlotU,
  onSelectTargetSlotU,
  activeDrag,
  onStartDragMounted,
  onEndDrag,
  onDropAtSlot,
  onDropOnRsuShelf,
  onMoveItem,
  onUnmountDevice,
  onDeleteAccessory,
  onQuickAddAccessory,
  onQuickAddRsuShelf,
  scrollToURequest,
}) => {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const slotRowRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const [viewportHeight, setViewportHeight] = useState<number>(620);
  const [dragOverU, setDragOverU] = useState<number | null>(null);
  const [dragOverRsu, setDragOverRsu] = useState<{
    shelfId: string;
    bay: number;
    hasConflict: boolean;
  } | null>(null);
  const [flashSlotU, setFlashSlotU] = useState<number | null>(null);

  // Measure the scrollable viewport height for accurate Fit-to-View scaling
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;

    const updateHeight = () => {
      if (el.clientHeight > 0) {
        setViewportHeight(el.clientHeight);
      }
    };
    updateHeight();

    const observer = new ResizeObserver(updateHeight);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Auto-scroll to lower occupied section of the rack on initial open so RSU & core gear are immediately visible
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el || viewMode === 'fit') return;
    const raf = window.requestAnimationFrame(() => {
      if (el.scrollHeight > el.clientHeight) {
        el.scrollTop = el.scrollHeight;
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, []);

  // Scroll smoothly to a requested U slot (e.g., clicking a conflict badge)
  useEffect(() => {
    if (!scrollToURequest) return;
    const rowEl = slotRowRefs.current.get(scrollToURequest.u);
    if (rowEl) {
      rowEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setFlashSlotU(scrollToURequest.u);
      const timer = window.setTimeout(() => setFlashSlotU(null), 1400);
      return () => window.clearTimeout(timer);
    }
  }, [scrollToURequest]);

  // Determine exact per-U row height based on selected view mode
  const uRowHeight = useMemo(() => {
    if (viewMode === 'standard') return 42;
    if (viewMode === 'compact') return 26;
    return computeFitRowHeight(viewportHeight, rackHeight);
  }, [viewMode, viewportHeight, rackHeight]);

  const isUltraDense = uRowHeight < 20;
  const isSingleLine = uRowHeight < 34;

  // Set of active RSU shelf IDs so shelf-mounted devices render inside their shelf instead of duplicating on rail
  const activeRsuShelfIds = useMemo(
    () =>
      new Set(
        mountedItems
          .filter((i) => i.kind === 'accessory' && i.accessoryType === 'rsu-shelf')
          .map((i) => i.id)
      ),
    [mountedItems]
  );

  // Compute multi-U drop span preview when dragging onto rack slots (suppressed when snapping inside an RSU shelf)
  const dropPreview: DropSpanPreview | null = useMemo(() => {
    if (!activeDrag || dragOverU === null || dragOverRsu !== null) return null;
    return getDropSpanPreview(
      dragOverU,
      activeDrag.uHeight,
      rackHeight,
      activeDrag.rackWidth,
      activeDrag.horizontalPos,
      mountedItems,
      activeDrag.source === 'mounted' ? activeDrag.id : undefined
    );
  }, [activeDrag, dragOverU, dragOverRsu, rackHeight, mountedItems]);

  // Visible in-bounds rack-level items (shelf-mounted devices are rendered inside their parent RSU shelf)
  const visibleItems = useMemo(
    () =>
      mountedItems.filter((item) => {
        if (occupancy.outOfBoundsIds.has(item.id)) return false;
        if (
          item.kind === 'device' &&
          item.rackShelfId &&
          activeRsuShelfIds.has(item.rackShelfId)
        ) {
          return false;
        }
        return true;
      }),
    [mountedItems, occupancy.outOfBoundsIds, activeRsuShelfIds]
  );

  // Visible RSU shelves indexed by U slot for CAD left-margin shelf callout leaders
  const visibleRsuShelves = useMemo(
    () =>
      visibleItems.filter(
        (item) => item.accessoryType === 'rsu-shelf' && Boolean(item.rsuLayout)
      ),
    [visibleItems]
  );

  const rsuShelfUSlotsSet = useMemo(
    () => new Set(visibleRsuShelves.map((s) => s.uStart)),
    [visibleRsuShelves]
  );

  const slotNumbersTopDown = useMemo(
    () => Array.from({ length: rackHeight }, (_, i) => rackHeight - i),
    [rackHeight]
  );

  const scrollToTop = () => {
    scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const scrollToBottom = () => {
    const el = scrollContainerRef.current;
    if (el) {
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    }
  };

  const parseDropPayload = (e: React.DragEvent): DragPayload | null => {
    if (activeDrag) return activeDrag;
    try {
      const json = e.dataTransfer.getData('application/x-schemav-rack');
      if (json) return JSON.parse(json) as DragPayload;
      const rawId = e.dataTransfer.getData('text/plain');
      if (rawId) {
        const existing = mountedItems.find((i) => i.id === rawId);
        if (existing) {
          return {
            source: 'mounted',
            id: existing.id,
            uHeight: existing.uHeight,
            rackWidth: existing.rackWidth,
            horizontalPos: existing.rackHorizontalPosition,
            isAccessory: existing.kind === 'accessory',
            currentShelfId: existing.rackShelfId,
          };
        }
      }
    } catch {
      // Ignore malformed drag data
    }
    return null;
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#080c14] border-r border-separator overflow-hidden">
      {/* Sticky Top Control Bar for the Rack Bay */}
      <div className="shrink-0 px-4 py-2 border-b border-separator bg-surface/80 flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap">
          {/* View Scale Segmented Control */}
          <div
            role="group"
            aria-label="Rack elevation zoom scale"
            className="flex items-center gap-0.5 p-0.5 bg-background border border-border rounded-lg shrink-0"
          >
            {(
              [
                { id: 'standard', label: 'Standard' },
                { id: 'compact', label: 'Compact' },
                { id: 'fit', label: 'Fit All' },
              ] as const
            ).map((mode) => {
              const active = viewMode === mode.id;
              return (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => onChangeViewMode(mode.id)}
                  aria-pressed={active}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-accent text-accent-foreground shadow-xs'
                      : 'text-muted hover:text-foreground'
                  }`}
                >
                  {mode.label}
                </button>
              );
            })}
          </div>

          {/* Front / Rear Elevation Face Toggle (for Tandem 9"/6" RSU Shelving) */}
          <div
            role="group"
            aria-label="Rack elevation face"
            className="flex items-center gap-0.5 p-0.5 bg-background border border-border rounded-lg shrink-0"
          >
            {(
              [
                { id: 'front', label: 'Front' },
                { id: 'rear', label: 'Rear' },
              ] as const
            ).map((face) => {
              const active = elevationFace === face.id;
              return (
                <button
                  key={face.id}
                  type="button"
                  onClick={() => onChangeElevationFace(face.id)}
                  aria-pressed={active}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-sky-600 text-white shadow-xs'
                      : 'text-muted hover:text-foreground'
                  }`}
                >
                  {face.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Clean Unboxed Telemetry & Quick Scroll Controls */}
        <div className="flex items-center gap-3 text-[11px] font-mono tabular-nums text-muted">
          <div className="flex items-center gap-1.5 whitespace-nowrap">
            <span className="text-foreground font-semibold">
              {metrics.usedRu}/{rackHeight} RU
            </span>
            <span aria-hidden="true">·</span>
            <span>{metrics.freeRu} free</span>
            {metrics.totalWatts > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-sky-300">{metrics.totalWatts} W</span>
              </>
            )}
          </div>

          {viewMode !== 'fit' && (
            <div className="flex items-center gap-1 border-l border-separator pl-2.5">
              <button
                type="button"
                onClick={scrollToTop}
                className="inline-flex items-center gap-0.5 px-2 py-1 rounded-md text-[10.5px] font-sans font-medium text-muted hover:text-foreground hover:bg-surface-secondary transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                title={`Jump to top of rack (U${rackHeight})`}
              >
                <ChevronUp className="w-3 h-3" />
                Top U{rackHeight}
              </button>
              <button
                type="button"
                onClick={scrollToBottom}
                className="inline-flex items-center gap-0.5 px-2 py-1 rounded-md text-[10.5px] font-sans font-medium text-muted hover:text-foreground hover:bg-surface-secondary transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                title="Jump to bottom of rack (U1)"
              >
                <ChevronDown className="w-3 h-3" />
                Base U1
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Scrollable 19-Inch EIA Rack Bay */}
      <div
        ref={scrollContainerRef}
        data-testid="rack-scroll-viewport"
        className={`flex-1 min-h-0 overflow-y-auto overflow-x-auto py-5 flex flex-col items-center ${
          visibleRsuShelves.length > 0 ? 'pl-[92px] pr-4 sm:pr-6' : 'px-4 sm:px-6'
        }`}
      >
        {/* Rack Cabinet Frame: MUST use shrink-0 so flex-col never squashes or clips tall racks */}
        <div
          data-testid="rack-cabinet-frame"
          className="w-full max-w-[600px] shrink-0 bg-[#0d1320] border-2 border-slate-700 rounded-lg shadow-2xl flex flex-col overflow-visible relative"
        >
          {/* Cabinet Top Roof with Exhaust Canopy */}
          <div className="bg-slate-900 border-b-2 border-slate-700 px-4 py-2 flex items-center justify-between shrink-0 rounded-t-[6px]">
            <div className="flex items-center gap-1.5 text-[10px] font-mono text-slate-400">
              <Wind className="w-3 h-3 text-sky-400" />
              <span>
                {elevationFace === 'rear' ? 'REAR ELEVATION · CABLING VIEW' : 'FRONT ELEVATION · TOP EXHAUST'}
              </span>
            </div>
            <div className="hidden sm:flex items-center gap-1 opacity-60" aria-hidden="true">
              {Array.from({ length: 10 }).map((_, i) => (
                <div key={i} className="w-1.5 h-2 bg-slate-700 rounded-xs" />
              ))}
            </div>
            <span className="text-[10px] font-mono tabular-nums text-slate-400">
              19&quot; EIA-310-E · {rackHeight}U
            </span>
          </div>

          {/* Main Rack Rails & Equipment Bay — exact zero-padding vertical alignment */}
          <div className="flex bg-[#070b12] relative">
            {/* External CAD Left-Margin Callout Leaders for Extron RSU Shelves (Never crowds the 19" bay) */}
            {visibleRsuShelves.map((shelfItem) => {
              const layout = shelfItem.rsuLayout;
              if (!layout) return null;
              const bottomPx = (shelfItem.uStart - 1) * uRowHeight;
              const isSelected = selectedItemId === shelfItem.id;
              const hasChildSelected = layout.entries.some(
                (e) => e.device.id === selectedItemId
              );
              const hasWarning = layout.warnings.length > 0 || layout.hasConflict;
              const isRearFace = elevationFace === 'rear';

              return (
                <div
                  key={`rsu-callout-${shelfItem.id}`}
                  style={{
                    position: 'absolute',
                    right: 'calc(100% + 2px)',
                    bottom: `${bottomPx}px`,
                    height: `${uRowHeight}px`,
                  }}
                  className="flex items-center justify-end pointer-events-none z-20"
                >
                  <button
                    type="button"
                    data-testid={`rsu-callout-${shelfItem.id}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectTargetSlotU(null);
                      onSelectItem(shelfItem.id);
                    }}
                    aria-label={`Select ${layout.spec.shortName} shelf at U${shelfItem.uStart}`}
                    aria-pressed={isSelected}
                    title={`${layout.spec.fullName} (${layout.spec.partNumber}) · U${shelfItem.uStart} · Click to inspect 8-bay shelf`}
                    className={`pointer-events-auto flex items-center gap-1 px-1.5 rounded-l-[4px] rounded-r-[2px] border text-right transition-colors cursor-pointer select-none ${
                      isUltraDense ? 'py-0 h-[16px]' : isSingleLine ? 'py-0.5' : 'py-1'
                    } ${
                      hasWarning
                        ? 'bg-amber-950/90 border-amber-400/80 text-amber-200 hover:border-amber-300'
                        : isSelected
                        ? 'bg-sky-950 border-sky-400 text-sky-100 ring-1 ring-sky-400/60'
                        : hasChildSelected
                        ? 'bg-slate-900/95 border-sky-500/70 text-sky-200 hover:border-sky-400'
                        : 'bg-[#0c1320]/95 border-slate-700/90 text-slate-200 hover:border-sky-400/70 hover:text-sky-200'
                    }`}
                  >
                    {hasWarning && !isUltraDense && (
                      <AlertTriangle
                        className="w-2.5 h-2.5 text-amber-400 shrink-0"
                        aria-hidden="true"
                      />
                    )}
                    <div className="leading-none text-right whitespace-nowrap">
                      <div
                        className={`font-mono font-bold tracking-tight ${
                          isUltraDense ? 'text-[7.5px]' : 'text-[9px]'
                        } ${hasWarning ? 'text-amber-200' : 'text-sky-300'}`}
                      >
                        {layout.spec.model.replace('-', ' ')}
                      </div>
                      {!isSingleLine && !isUltraDense && (
                        <div className="text-[7.5px] font-mono tabular-nums text-slate-400 mt-0.5">
                          {layout.spec.depthInches}&quot;
                          {layout.rearEntries.length > 0 && !isRearFace
                            ? ` · +${layout.rearEntries.length}R`
                            : ''}
                        </div>
                      )}
                    </div>
                  </button>
                  {/* Crisp CAD leader line connecting callout directly to the EIA rail U slot */}
                  <div
                    aria-hidden="true"
                    className={`w-2.5 h-[1.5px] shrink-0 transition-colors ${
                      hasWarning
                        ? 'bg-amber-400/90'
                        : isSelected
                        ? 'bg-sky-400'
                        : 'bg-sky-500/50'
                    }`}
                  />
                </div>
              );
            })}

            {/* Left EIA Rack Rail (outer 24px = U numbers unobstructed; inner 22px = tapped #10-32 rail holes) */}
            <div
              aria-hidden="true"
              className="w-12 bg-slate-900/95 border-r-2 border-slate-700 flex flex-col text-[10px] font-mono tabular-nums text-slate-400 select-none shrink-0 relative z-0"
            >
              {slotNumbersTopDown.map((u) => {
                const hasConflict = occupancy.conflictingSlots.has(u);
                const isOccupied = occupancy.occupiedSlots.has(u);
                const isTargeted = targetSlotU === u;
                const isRsuRow = rsuShelfUSlotsSet.has(u);

                return (
                  <div
                    key={u}
                    style={{ height: `${uRowHeight}px` }}
                    className={`box-border flex items-center border-b border-slate-800/60 transition-colors ${
                      hasConflict
                        ? 'bg-amber-950/60 text-amber-300 font-bold'
                        : isTargeted
                        ? 'bg-sky-950/60 text-sky-300 font-semibold'
                        : isRsuRow
                        ? 'bg-sky-950/35 text-sky-200 font-semibold'
                        : isOccupied
                        ? 'text-slate-200 font-medium'
                        : 'text-slate-500'
                    }`}
                  >
                    <span
                      className={`w-[24px] pr-1 text-right shrink-0 leading-none ${
                        isUltraDense ? 'text-[8.5px]' : ''
                      }`}
                    >
                      {u}
                    </span>
                    <div
                      className={`flex-1 h-full flex flex-col items-center ${
                        isUltraDense
                          ? 'justify-center'
                          : isSingleLine
                          ? 'justify-between py-[2.5px]'
                          : 'justify-between py-[5px]'
                      }`}
                    >
                      {isUltraDense ? (
                        <div className="w-[3px] h-[3px] rounded-full bg-[#090d14] ring-1 ring-slate-700/80" />
                      ) : (
                        <>
                          <div
                            className={`${
                              isSingleLine ? 'w-[3px] h-[3px]' : 'w-[4px] h-[4px]'
                            } rounded-full bg-[#070b12] ring-1 ring-slate-700/90`}
                          />
                          <div
                            className={`${
                              isSingleLine ? 'w-[3px] h-[3px]' : 'w-[4px] h-[4px]'
                            } rounded-full bg-[#070b12] ring-1 ring-slate-700/90`}
                          />
                          <div
                            className={`${
                              isSingleLine ? 'w-[3px] h-[3px]' : 'w-[4px] h-[4px]'
                            } rounded-full bg-[#070b12] ring-1 ring-slate-700/90`}
                          />
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Center 19" Equipment Bay (overflow-visible so steel rack ears bolt directly onto EIA rails) */}
            <div
              data-testid="rack-equipment-bay"
              className="flex-1 bg-[#070b12] relative overflow-visible z-10"
              style={{ height: `${rackHeight * uRowHeight}px` }}
              onDragOver={(e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                  setDragOverU(null);
                  setDragOverRsu(null);
                }
              }}
            >
              {/* 1U Grid Slot Rows (Top Down: U{rackHeight} -> U1) */}
              {slotNumbersTopDown.map((u) => {
                const hasConflict = occupancy.conflictingSlots.has(u);
                const isOccupied = occupancy.occupiedSlots.has(u);
                const isTargeted = targetSlotU === u;
                const isFlashing = flashSlotU === u;

                return (
                  <div
                    key={u}
                    ref={(el) => {
                      if (el) slotRowRefs.current.set(u, el);
                      else slotRowRefs.current.delete(u);
                    }}
                    data-rack-u={u}
                    style={{ height: `${uRowHeight}px` }}
                    onClick={() => {
                      onSelectItem(null);
                      onSelectTargetSlotU(targetSlotU === u ? null : u);
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragOverRsu(null);
                      if (dragOverU !== u) setDragOverU(u);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      const payload = parseDropPayload(e);
                      if (payload) {
                        onDropAtSlot(payload, u);
                      }
                      setDragOverU(null);
                      setDragOverRsu(null);
                    }}
                    className={`box-border w-full border-b border-slate-800/70 flex items-center justify-between px-2.5 text-[10px] font-mono group transition-colors cursor-pointer ${
                      isFlashing
                        ? 'bg-amber-500/25 ring-1 ring-inset ring-amber-400'
                        : hasConflict
                        ? 'bg-amber-950/30 border-amber-500/40'
                        : isTargeted
                        ? 'bg-sky-500/15 ring-1 ring-inset ring-sky-400/70'
                        : 'hover:bg-slate-900/70'
                    }`}
                  >
                    <span
                      className={`text-[9.5px] tabular-nums transition-opacity ${
                        isTargeted
                          ? 'opacity-90 text-sky-300 font-semibold'
                          : 'opacity-0 group-hover:opacity-70 text-slate-500'
                      }`}
                    >
                      {isTargeted ? `Target U${u} — pick shelf, panel, or device` : `Empty U${u}`}
                    </span>

                    {!isOccupied && !isUltraDense && (
                      <div
                        className={`flex items-center gap-1 transition-opacity ${
                          isTargeted ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onQuickAddRsuShelf('RSU-129', u);
                          }}
                          className="px-1.5 py-0.5 rounded bg-sky-900/80 hover:bg-sky-800 border border-sky-400/40 text-sky-100 text-[9px] font-sans font-medium cursor-pointer"
                          title={`Insert 1U Extron RSU 129 (9" Universal Shelf) at U${u}`}
                        >
                          +RSU
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onQuickAddAccessory('blank-solid', 1, '1U Solid Blank Panel', u);
                          }}
                          className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[9px] font-sans font-medium cursor-pointer"
                          title={`Insert 1U Solid Blank at U${u}`}
                        >
                          +Blank
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onQuickAddAccessory('blank-vented', 1, '1U Vented Airflow Panel', u);
                          }}
                          className="px-1.5 py-0.5 rounded bg-slate-800/90 hover:bg-sky-900 border border-sky-500/30 text-sky-200 text-[9px] font-sans font-medium cursor-pointer"
                          title={`Insert 1U Vented Panel at U${u}`}
                        >
                          +Vent
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onQuickAddAccessory('shelf', 1, '1U Cantilever Utility Shelf', u);
                          }}
                          className="px-1.5 py-0.5 rounded bg-amber-950/70 hover:bg-amber-900/80 border border-amber-500/30 text-amber-200 text-[9px] font-sans font-medium cursor-pointer"
                          title={`Insert 1U Utility Shelf at U${u}`}
                        >
                          +Shelf
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}

              {/* Multi-U Drag & Drop Preview Ghost Overlay */}
              {dropPreview && (
                <div
                  aria-hidden="true"
                  style={{
                    position: 'absolute',
                    bottom: `${(dropPreview.startU - 1) * uRowHeight + 1}px`,
                    height: `${dropPreview.uHeight * uRowHeight - 2}px`,
                    ...getHorizontalSlotStyle(dropPreview.rackWidth, dropPreview.horizontalPos),
                  }}
                  className={`pointer-events-none z-30 rounded-sm border-2 border-dashed flex items-center justify-center font-mono text-[10px] font-semibold transition-all ${
                    dropPreview.hasConflict
                      ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                      : 'bg-sky-500/20 border-sky-400 text-sky-200'
                  }`}
                >
                  <span>
                    {dropPreview.hasConflict ? 'Overlap: ' : 'Drop at '}
                    U{dropPreview.startU}
                    {dropPreview.endU > dropPreview.startU ? `–U${dropPreview.endU}` : ''}
                  </span>
                </div>
              )}

              {/* Mounted Equipment, Extron RSU Shelves & Accessories */}
              {visibleItems.map((item) => {
                const bottomPx = (item.uStart - 1) * uRowHeight + 1;
                const heightPx = Math.max(10, item.uHeight * uRowHeight - 2);
                const isSelected = selectedItemId === item.id;
                const hasConflict = Array.from(
                  { length: item.uHeight },
                  (_, idx) => item.uStart + idx
                ).some((u) => occupancy.conflictingSlots.has(u));

                // --- DEDICATED EXTRON RSU SHELF RENDERER (1/8 RACK WIDTH 8-BAY CHASSIS) ---
                if (item.accessoryType === 'rsu-shelf' && item.rsuLayout) {
                  const layout = item.rsuLayout;
                  const faceEntries =
                    elevationFace === 'rear' ? layout.rearEntries : layout.frontEntries;
                  const hasChildSelected = layout.entries.some(
                    (e) => e.device.id === selectedItemId
                  );
                  const isRearFace = elevationFace === 'rear';
                  const rearDisabled = isRearFace && !layout.spec.supportsRearRow;
                  const isHoveringThisRsu = dragOverRsu?.shelfId === item.id;
                  const draggingSpan = activeDrag ? getWidthInEighths(activeDrag.rackWidth) : 0;

                  const handleRsuDragOver = (e: React.DragEvent<HTMLDivElement>) => {
                    e.preventDefault();
                    e.stopPropagation();

                    const payload = activeDrag;
                    if (
                      payload &&
                      !payload.isAccessory &&
                      canMountOnRsuShelf(payload.rackWidth, payload.uHeight)
                    ) {
                      const trackEl = e.currentTarget.querySelector(
                        '[data-rsu-bay-track]'
                      ) as HTMLElement | null;
                      const rect = (trackEl || e.currentTarget).getBoundingClientRect();
                      const relX = Math.max(0, Math.min(rect.width - 1, e.clientX - rect.left));
                      const rawBay = Math.floor((relX / rect.width) * TOTAL_RSU_BAYS);
                      const clampedBay = clampRsuBay(rawBay, payload.rackWidth);
                      const span = getWidthInEighths(payload.rackWidth);
                      const rowBays = isRearFace ? layout.rearBays : layout.frontBays;

                      let bayConflict = rearDisabled;
                      if (!bayConflict) {
                        for (let b = clampedBay; b < clampedBay + span; b++) {
                          if (rowBays[b] !== null && rowBays[b] !== payload.id) {
                            bayConflict = true;
                            break;
                          }
                        }
                      }

                      if (
                        !dragOverRsu ||
                        dragOverRsu.shelfId !== item.id ||
                        dragOverRsu.bay !== clampedBay ||
                        dragOverRsu.hasConflict !== bayConflict
                      ) {
                        setDragOverRsu({
                          shelfId: item.id,
                          bay: clampedBay,
                          hasConflict: bayConflict,
                        });
                      }
                      setDragOverU(null);
                      return;
                    }

                    // Otherwise standard rack U drag-over (e.g. dragging another full-width item)
                    setDragOverRsu(null);
                    if (dragOverU !== item.uStart) setDragOverU(item.uStart);
                  };

                  const handleRsuDrop = (e: React.DragEvent<HTMLDivElement>) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const payload = parseDropPayload(e);
                    if (
                      payload &&
                      !payload.isAccessory &&
                      canMountOnRsuShelf(payload.rackWidth, payload.uHeight) &&
                      !rearDisabled
                    ) {
                      const targetBay =
                        dragOverRsu?.shelfId === item.id ? dragOverRsu.bay : 0;
                      onDropOnRsuShelf(payload, item.id, targetBay, elevationFace);
                    } else if (payload) {
                      onDropAtSlot(payload, item.uStart);
                    }
                    setDragOverRsu(null);
                    setDragOverU(null);
                  };

                  const rsuEars = getItemRailEars(item, activeRsuShelfIds);
                  const rsuEarTone: EarTone =
                    hasConflict || layout.hasConflict
                      ? 'conflict'
                      : isSelected
                      ? 'selected'
                      : 'rsu';

                  return (
                    <div
                      key={item.id}
                      data-testid={`rack-item-${item.id}`}
                      data-rsu-model={layout.spec.model}
                      draggable
                      onDragStart={(e) => {
                        const payload: DragPayload = {
                          source: 'mounted',
                          id: item.id,
                          uHeight: 1,
                          rackWidth: 'full',
                          horizontalPos: 0,
                          isAccessory: true,
                        };
                        e.dataTransfer.setData(
                          'application/x-schemav-rack',
                          JSON.stringify(payload)
                        );
                        e.dataTransfer.setData('text/plain', item.id);
                        onStartDragMounted(item);
                      }}
                      onDragEnd={() => {
                        setDragOverU(null);
                        setDragOverRsu(null);
                        onEndDrag();
                      }}
                      onDragOver={handleRsuDragOver}
                      onDrop={handleRsuDrop}
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectTargetSlotU(null);
                        onSelectItem(item.id);
                      }}
                      style={{
                        position: 'absolute',
                        bottom: `${bottomPx}px`,
                        height: `${heightPx}px`,
                        left: '3px',
                        right: '3px',
                      }}
                      className={`rounded-[1px] border border-b-[2.5px] flex items-center bg-[#090d16] shadow-md select-none transition-colors group overflow-visible ${
                        hasConflict || layout.hasConflict
                          ? 'border-amber-500 border-b-amber-400 ring-1 ring-amber-500/50'
                          : isSelected
                          ? 'border-sky-400 border-b-sky-300 ring-2 ring-sky-400/90 z-20'
                          : hasChildSelected
                          ? 'border-sky-500/70 border-b-sky-400/80 z-20'
                          : 'border-slate-600/90 border-b-slate-400/80 hover:border-sky-400/70 z-10'
                      }`}
                    >
                      {/* Protruding Left 19" Rack Ear Flange bolted into Left EIA Rail */}
                      {rsuEars.left && (
                        <RackEarFlange
                          side="left"
                          screwCount={rsuEars.leftScrews}
                          uHeight={1}
                          isUltraDense={isUltraDense}
                          isSingleLine={isSingleLine}
                          tone={rsuEarTone}
                          testId={`rack-ear-left-${item.id}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectTargetSlotU(null);
                            onSelectItem(item.id);
                          }}
                          ariaLabel={`Inspect ${layout.spec.shortName} shelf left ear at U${item.uStart}`}
                          title={`${layout.spec.fullName} (${layout.spec.partNumber}) · ${rsuEars.totalScrews}× #10-32 · Click to inspect shelf`}
                        />
                      )}

                      {/* Center 17.5" Usable Interior — Precision 8-Column (1/8-Rack) Bay Track aligned 1:1 with 19" bay */}
                      <div
                        data-rsu-bay-track
                        className="flex-1 h-full px-1 py-[2px] relative flex items-center min-w-0"
                      >
                        {rearDisabled ? (
                          <div className="w-full h-full rounded-[2px] border border-dashed border-slate-700/80 bg-slate-950/70 flex items-center justify-center text-[9.5px] font-mono text-slate-500">
                            RSU 123 (3.5&quot; Deep) — Front-Row Mounting Only
                          </div>
                        ) : (
                          <div className="w-full h-full grid grid-cols-8 gap-[2px] relative">
                            {/* Subtle 8-bay background guide cells */}
                            {Array.from({ length: TOTAL_RSU_BAYS }, (_, bayIdx) => (
                              <div
                                key={bayIdx}
                                style={{ gridColumn: `${bayIdx + 1} / span 1`, gridRow: 1 }}
                                className="h-full rounded-[2px] border border-dashed border-slate-800/80 bg-[#070a11]/90 flex flex-col justify-between items-center py-[2px]"
                              >
                                {!isUltraDense && (
                                  <div className="w-1 h-1 rounded-full bg-slate-800" aria-hidden="true" />
                                )}
                                {!isUltraDense && (
                                  <span className="text-[7.5px] font-mono tabular-nums text-slate-700 leading-none">
                                    {bayIdx + 1}
                                  </span>
                                )}
                              </div>
                            ))}

                            {/* False Front Faceplates on Front Face (Extron 68-195-01 Step 2) */}
                            {!isRearFace &&
                              layout.includeFalseFronts &&
                              layout.falseFronts.map((seg) => (
                                <div
                                  key={`ff-${seg.startBay}`}
                                  style={{
                                    gridColumn: `${seg.startBay + 1} / span ${seg.spanEighths}`,
                                    gridRow: 1,
                                  }}
                                  title={`Extron ${seg.label} Rack False Front Faceplate (Bays ${
                                    seg.startBay + 1
                                  }${seg.spanEighths > 1 ? `–${seg.startBay + seg.spanEighths}` : ''}) · Click to inspect ${layout.spec.shortName}`}
                                  className="h-full rounded-[2px] bg-[#101520] border border-slate-700/80 hover:border-sky-400/50 flex items-center justify-between px-1.5 z-10 cursor-pointer transition-colors"
                                >
                                  {!isUltraDense && (
                                    <span
                                      aria-hidden="true"
                                      className="w-1 h-1 rounded-full bg-slate-600 shrink-0"
                                    />
                                  )}
                                  {!isUltraDense && (
                                    <span className="text-[8px] font-mono tabular-nums text-slate-500 truncate">
                                      {seg.label} Blank
                                    </span>
                                  )}
                                  {!isUltraDense && (
                                    <span
                                      aria-hidden="true"
                                      className="w-1 h-1 rounded-full bg-slate-600 shrink-0"
                                    />
                                  )}
                                </div>
                              ))}

                            {/* Bolted Fractional Devices (1/8, 1/4, 1/2) */}
                            {faceEntries.map((entry) => {
                              const devSelected = selectedItemId === entry.device.id;
                              const catStyle = CATEGORY_ACCENTS[entry.device.category];
                              const isEighth = entry.spanEighths === 1;
                              return (
                                <div
                                  key={entry.device.id}
                                  role="button"
                                  tabIndex={0}
                                  draggable
                                  data-testid={`rack-item-${entry.device.id}`}
                                  aria-label={`${entry.name}, ${formatRackWidthShort(entry.width)}, ${formatRsuBayRange(entry.startBay, entry.width)} on ${layout.spec.shortName} U${item.uStart}`}
                                  aria-pressed={devSelected}
                                  onDragStart={(e) => {
                                    e.stopPropagation();
                                    const payload: DragPayload = {
                                      source: 'mounted',
                                      id: entry.device.id,
                                      uHeight: 1,
                                      rackWidth: entry.width,
                                      horizontalPos: entry.startBay,
                                      currentShelfId: item.id,
                                    };
                                    e.dataTransfer.setData(
                                      'application/x-schemav-rack',
                                      JSON.stringify(payload)
                                    );
                                    e.dataTransfer.setData('text/plain', entry.device.id);
                                    onStartDragMounted({
                                      id: entry.device.id,
                                      kind: 'device',
                                      name: entry.name,
                                      subtitle: entry.device.manufacturer,
                                      deviceTag: entry.deviceTag,
                                      uStart: item.uStart,
                                      uHeight: 1,
                                      rackWidth: entry.width,
                                      rackHorizontalPosition: entry.startBay,
                                      rackShelfId: item.id,
                                      rackShelfBay: entry.startBay,
                                      rackShelfRow: entry.row,
                                      category: entry.device.category,
                                      powerWatts: entry.powerWatts,
                                      deviceRef: entry.device,
                                    });
                                  }}
                                  onDragEnd={() => {
                                    setDragOverU(null);
                                    setDragOverRsu(null);
                                    onEndDrag();
                                  }}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onSelectTargetSlotU(null);
                                    onSelectItem(entry.device.id);
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      onSelectItem(entry.device.id);
                                    }
                                  }}
                                  style={{
                                    gridColumn: `${entry.startBay + 1} / span ${entry.spanEighths}`,
                                    gridRow: 1,
                                  }}
                                  title={`${entry.deviceTag ? `${entry.deviceTag} · ` : ''}${entry.name} (${formatRackWidthShort(entry.width)}, ${entry.depthInches}" deep, ${formatRsuBayRange(entry.startBay, entry.width)}, ${entry.row} row${entry.powerWatts > 0 ? `, ${entry.powerWatts}W` : ''})`}
                                  className={`h-full rounded-[2px] border px-1 flex items-center gap-1 overflow-hidden cursor-grab active:cursor-grabbing z-20 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                                    entry.hasConflict
                                      ? 'bg-amber-950/90 border-amber-400 text-amber-100'
                                      : devSelected
                                      ? 'bg-gradient-to-b from-sky-900 to-slate-900 border-sky-300 ring-1 ring-sky-300 text-white'
                                      : isRearFace
                                      ? 'bg-gradient-to-b from-indigo-950 to-slate-900 border-indigo-400/70 hover:border-indigo-300 text-indigo-100'
                                      : 'bg-gradient-to-b from-[#1f2c42] to-[#141e30] border-slate-500/90 hover:border-sky-400 text-slate-100'
                                  }`}
                                >
                                  <div
                                    aria-hidden="true"
                                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                      catStyle?.led || 'bg-emerald-400'
                                    }`}
                                  />
                                  <div className="min-w-0 flex-1 overflow-hidden">
                                    <div className="flex items-center gap-0.5 min-w-0">
                                      <span
                                        className={`font-semibold truncate leading-tight ${
                                          isUltraDense || isEighth
                                            ? 'text-[8.5px]'
                                            : entry.spanEighths === 2
                                            ? 'text-[9.5px]'
                                            : 'text-[10.5px]'
                                        }`}
                                      >
                                        {isEighth
                                          ? entry.deviceTag || entry.device.model
                                          : entry.device.model}
                                      </span>
                                    </div>
                                    {!isSingleLine && !isUltraDense && !isEighth && (
                                      <div className="text-[8px] font-mono tabular-nums text-slate-400 truncate leading-tight">
                                        {entry.deviceTag ? `${entry.deviceTag} · ` : ''}
                                        <span className="text-sky-300">
                                          {entry.width === 'half' ? '½W' : '¼W'}
                                        </span>
                                        {` · B${entry.startBay + 1}–${entry.startBay + entry.spanEighths}`}
                                      </div>
                                    )}
                                  </div>
                                </div>
                              );
                            })}

                            {/* Live 1/8-Bay Snapped Drop Preview Ghost inside RSU Shelf */}
                            {isHoveringThisRsu && dragOverRsu && draggingSpan > 0 && (
                              <div
                                aria-hidden="true"
                                style={{
                                  gridColumn: `${dragOverRsu.bay + 1} / span ${draggingSpan}`,
                                  gridRow: 1,
                                }}
                                className={`h-full rounded-[2px] border-2 border-dashed z-30 pointer-events-none flex items-center justify-center font-mono text-[8.5px] font-bold ${
                                  dragOverRsu.hasConflict
                                    ? 'bg-amber-500/30 border-amber-400 text-amber-200'
                                    : 'bg-sky-500/30 border-sky-300 text-sky-100'
                                }`}
                              >
                                B{dragOverRsu.bay + 1}
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Hover/Selected Quick Up/Down Floating Controls */}
                      {!isUltraDense && (
                        <div
                          className={`absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-0.5 px-1 py-0.5 rounded bg-slate-950/95 border border-slate-700/90 shadow-lg z-30 transition-opacity ${
                            isSelected
                              ? 'opacity-100'
                              : 'opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onMoveItem(item.id, 1);
                            }}
                            disabled={item.uStart >= rackHeight}
                            aria-label={`Move ${layout.spec.shortName} shelf up 1U`}
                            className="p-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 disabled:opacity-30 cursor-pointer"
                            title="Move Shelf Up 1U"
                          >
                            <ArrowUp className="w-2.5 h-2.5" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onMoveItem(item.id, -1);
                            }}
                            disabled={item.uStart <= 1}
                            aria-label={`Move ${layout.spec.shortName} shelf down 1U`}
                            className="p-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 disabled:opacity-30 cursor-pointer"
                            title="Move Shelf Down 1U"
                          >
                            <ArrowDown className="w-2.5 h-2.5" />
                          </button>
                        </div>
                      )}

                      {/* Protruding Right 19" Rack Ear Flange bolted into Right EIA Rail */}
                      {rsuEars.right && (
                        <RackEarFlange
                          side="right"
                          screwCount={rsuEars.rightScrews}
                          uHeight={1}
                          isUltraDense={isUltraDense}
                          isSingleLine={isSingleLine}
                          tone={rsuEarTone}
                          testId={`rack-ear-right-${item.id}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectTargetSlotU(null);
                            onSelectItem(item.id);
                          }}
                          ariaLabel={`Inspect ${layout.spec.shortName} shelf right ear at U${item.uStart}`}
                          title={`${layout.spec.fullName} (${layout.spec.partNumber}) · ${rsuEars.totalScrews}× #10-32 · Click to inspect shelf`}
                        />
                      )}
                    </div>
                  );
                }

                // --- STANDARD RACKMOUNT DEVICE OR ACCESSORY RENDERER ---
                const isDevice = item.kind === 'device';
                const isBlankSolid = item.accessoryType === 'blank-solid';
                const isBlankVented = item.accessoryType === 'blank-vented';
                const isShelf = item.accessoryType === 'shelf';
                const isCableManager = item.accessoryType === 'cable-manager';

                const hStyle = getHorizontalSlotStyle(item.rackWidth, item.rackHorizontalPosition);
                const catStyle = item.category ? CATEGORY_ACCENTS[item.category] : null;
                const isNarrowStandalone = item.rackWidth === 'eighth';

                const itemEars = getItemRailEars(item, activeRsuShelfIds);
                const itemEarTone: EarTone = hasConflict
                  ? 'conflict'
                  : isSelected
                  ? 'selected'
                  : isBlankSolid
                  ? 'blank-solid'
                  : isBlankVented
                  ? 'blank-vented'
                  : isShelf
                  ? 'shelf'
                  : isCableManager
                  ? 'cable-manager'
                  : 'device';

                const uRangeLabel =
                  item.uHeight > 1
                    ? `U${item.uStart}–U${item.uStart + item.uHeight - 1}`
                    : `U${item.uStart}`;

                const chassisSurfaceClass = hasConflict
                  ? 'bg-[#1c1610] border-amber-500 ring-1 ring-amber-500/50'
                  : isBlankSolid
                  ? 'bg-[#111827] border-slate-700/80 hover:border-slate-500'
                  : isBlankVented
                  ? 'bg-[#0e1b2a] border-sky-500/40 hover:border-sky-400/70'
                  : isShelf
                  ? 'bg-[#1c1912] border-amber-500/40 hover:border-amber-400/70'
                  : isCableManager
                  ? 'bg-[#171327] border-violet-500/40 hover:border-violet-400/70'
                  : 'bg-gradient-to-b from-[#1e293b] to-[#131c2e] border-slate-600/80 hover:border-slate-400';

                return (
                  <div
                    key={item.id}
                    role="button"
                    tabIndex={0}
                    data-testid={`rack-item-${item.id}`}
                    aria-label={`${item.name}, ${uRangeLabel}, ${item.uHeight}U${
                      hasConflict ? ', slot overlap warning' : ''
                    }`}
                    aria-pressed={isSelected}
                    draggable
                    onDragStart={(e) => {
                      const payload: DragPayload = {
                        source: 'mounted',
                        id: item.id,
                        uHeight: item.uHeight,
                        rackWidth: item.rackWidth,
                        horizontalPos: item.rackHorizontalPosition,
                        isAccessory: item.kind === 'accessory',
                      };
                      e.dataTransfer.setData('application/x-schemav-rack', JSON.stringify(payload));
                      e.dataTransfer.setData('text/plain', item.id);
                      onStartDragMounted(item);
                    }}
                    onDragEnd={() => {
                      setDragOverU(null);
                      setDragOverRsu(null);
                      onEndDrag();
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragOverRsu(null);
                      const rect = e.currentTarget.getBoundingClientRect();
                      const relFromBottom = Math.max(0, rect.bottom - e.clientY);
                      const offsetU = Math.min(
                        item.uHeight - 1,
                        Math.floor(relFromBottom / uRowHeight)
                      );
                      const hoveredU = item.uStart + offsetU;
                      if (dragOverU !== hoveredU) setDragOverU(hoveredU);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      const payload = parseDropPayload(e);
                      if (payload) {
                        const targetU = dragOverU ?? item.uStart;
                        onDropAtSlot(payload, targetU);
                      }
                      setDragOverU(null);
                      setDragOverRsu(null);
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectTargetSlotU(null);
                      onSelectItem(item.id);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'ArrowUp') {
                        e.preventDefault();
                        onMoveItem(item.id, 1);
                      } else if (e.key === 'ArrowDown') {
                        e.preventDefault();
                        onMoveItem(item.id, -1);
                      } else if (e.key === 'Delete' || e.key === 'Backspace') {
                        e.preventDefault();
                        if (isDevice) onUnmountDevice(item.id);
                        else onDeleteAccessory(item.id);
                      } else if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectItem(item.id);
                      }
                    }}
                    style={{
                      position: 'absolute',
                      bottom: `${bottomPx}px`,
                      height: `${heightPx}px`,
                      ...hStyle,
                    }}
                    title={`${item.name} (${uRangeLabel}${
                      item.rackWidth !== 'full' ? ` · ${formatRackWidthShort(item.rackWidth)}` : ''
                    }${item.powerWatts > 0 ? ` · ${item.powerWatts}W` : ''}${
                      itemEars.totalScrews > 0 ? ` · ${itemEars.totalScrews}× #10-32` : ''
                    })`}
                    className={`rounded-[1px] border flex items-center justify-between px-2 cursor-grab active:cursor-grabbing shadow-md select-none transition-colors group overflow-visible outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${chassisSurfaceClass} ${
                      isSelected ? 'ring-2 ring-sky-400 border-sky-400 z-20' : 'z-10'
                    }`}
                  >
                    {/* Protruding Left 19" Rack Ear bolted into Left EIA Rail */}
                    {itemEars.left && (
                      <RackEarFlange
                        side="left"
                        screwCount={itemEars.leftScrews}
                        uHeight={item.uHeight}
                        isUltraDense={isUltraDense}
                        isSingleLine={isSingleLine}
                        tone={itemEarTone}
                        testId={`rack-ear-left-${item.id}`}
                      />
                    )}

                    {/* Hardware Faceplate Identity & Industrial Detail */}
                    <div className="flex items-center gap-1.5 min-w-0 flex-1 overflow-hidden">
                      {isDevice ? (
                        <div
                          aria-hidden="true"
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            catStyle?.led || 'bg-emerald-400'
                          }`}
                        />
                      ) : isBlankVented ? (
                        <Wind className="w-3 h-3 text-sky-400 shrink-0" />
                      ) : isShelf ? (
                        <Box className="w-3 h-3 text-amber-400 shrink-0" />
                      ) : isCableManager ? (
                        <Sliders className="w-3 h-3 text-violet-400 shrink-0" />
                      ) : (
                        <div className="w-1.5 h-1.5 rounded-xs bg-slate-500 shrink-0" />
                      )}

                      <div className="min-w-0 flex-1 overflow-hidden">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {isDevice && item.deviceTag && !isUltraDense && !isNarrowStandalone && (
                            <span className="text-[9.5px] font-mono font-semibold text-sky-300 shrink-0">
                              {item.deviceTag}
                            </span>
                          )}
                          <span
                            className={`font-semibold truncate leading-tight ${
                              isUltraDense || isNarrowStandalone ? 'text-[9px]' : 'text-[11px]'
                            } ${
                              isDevice
                                ? 'text-slate-100'
                                : isBlankVented
                                ? 'text-sky-200'
                                : isShelf
                                ? 'text-amber-200'
                                : isCableManager
                                ? 'text-violet-200'
                                : 'text-slate-300'
                            }`}
                          >
                            {isNarrowStandalone ? item.deviceTag || item.name : item.name}
                          </span>
                          {!isNarrowStandalone && (
                            <span className="text-[9px] font-mono tabular-nums text-slate-400 shrink-0">
                              {uRangeLabel}
                            </span>
                          )}
                          {isDevice &&
                            item.rackWidth !== 'full' &&
                            !isUltraDense &&
                            !isNarrowStandalone && (
                              <span className="text-[8.5px] font-mono text-sky-300 shrink-0">
                                {item.rackWidth === 'half'
                                  ? '½W'
                                  : item.rackWidth === 'quarter'
                                  ? '¼W'
                                  : '⅛W'}
                              </span>
                            )}
                        </div>

                        {(!isSingleLine || item.uHeight >= 2) &&
                          !isUltraDense &&
                          !isNarrowStandalone && (
                            <div className="flex items-center gap-2 mt-0.5 min-w-0">
                              {isBlankVented ? (
                                <div
                                  className="flex items-center gap-1 opacity-70"
                                  aria-hidden="true"
                                >
                                  {Array.from({ length: 14 }).map((_, vi) => (
                                    <div
                                      key={vi}
                                      className="w-1.5 h-1 bg-sky-400/45 rounded-full"
                                    />
                                  ))}
                                </div>
                              ) : isCableManager ? (
                                <div
                                  className="flex items-center gap-0.5 opacity-60"
                                  aria-hidden="true"
                                >
                                  {Array.from({ length: 18 }).map((_, bi) => (
                                    <div key={bi} className="w-0.5 h-1.5 bg-violet-400/50" />
                                  ))}
                                </div>
                              ) : (
                                <span className="text-[9.5px] text-slate-400 truncate leading-tight">
                                  {item.subtitle}
                                  {isDevice && item.powerWatts > 0 ? ` · ${item.powerWatts}W` : ''}
                                </span>
                              )}
                            </div>
                          )}
                      </div>
                    </div>

                    {/* Quick Re-ordering Controls on Hover or Selection (Floating overlay so 1/4W & 1/2W faceplates never clip) */}
                    {!isUltraDense && !isNarrowStandalone && (
                      <div
                        className={`absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-0.5 px-1 py-0.5 rounded bg-slate-950/95 border border-slate-700/80 shadow-md z-20 transition-opacity ${
                          isSelected
                            ? 'opacity-100'
                            : 'opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onMoveItem(item.id, 1);
                          }}
                          disabled={item.uStart + item.uHeight > rackHeight}
                          aria-label={`Move ${item.name} up 1U`}
                          className="p-1 rounded bg-slate-900/90 hover:bg-slate-700 text-slate-200 disabled:opacity-30 cursor-pointer"
                          title="Move Up 1U"
                        >
                          <ArrowUp className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onMoveItem(item.id, -1);
                          }}
                          disabled={item.uStart <= 1}
                          aria-label={`Move ${item.name} down 1U`}
                          className="p-1 rounded bg-slate-900/90 hover:bg-slate-700 text-slate-200 disabled:opacity-30 cursor-pointer"
                          title="Move Down 1U"
                        >
                          <ArrowDown className="w-3 h-3" />
                        </button>
                        {isDevice ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onUnmountDevice(item.id);
                            }}
                            aria-label={`Unmount ${item.name} to staging`}
                            className="p-1 rounded bg-slate-900/90 hover:bg-amber-950/80 text-amber-400 cursor-pointer"
                            title="Unmount to Staging"
                          >
                            <Minimize2 className="w-3 h-3" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteAccessory(item.id);
                            }}
                            aria-label={`Remove ${item.name}`}
                            className="p-1 rounded bg-slate-900/90 hover:bg-rose-950/80 text-rose-400 cursor-pointer"
                            title="Delete Accessory"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    )}

                    {/* Protruding Right 19" Rack Ear bolted into Right EIA Rail */}
                    {itemEars.right && (
                      <RackEarFlange
                        side="right"
                        screwCount={itemEars.rightScrews}
                        uHeight={item.uHeight}
                        isUltraDense={isUltraDense}
                        isSingleLine={isSingleLine}
                        tone={itemEarTone}
                        testId={`rack-ear-right-${item.id}`}
                      />
                    )}
                  </div>
                );
              })}
            </div>

            {/* Right EIA Rack Rail (inner 22px = tapped #10-32 rail holes; outer 24px = U numbers unobstructed) */}
            <div
              aria-hidden="true"
              className="w-12 bg-slate-900/95 border-l-2 border-slate-700 flex flex-col text-[10px] font-mono tabular-nums text-slate-400 select-none shrink-0 relative z-0"
            >
              {slotNumbersTopDown.map((u) => {
                const hasConflict = occupancy.conflictingSlots.has(u);
                const isOccupied = occupancy.occupiedSlots.has(u);
                const isTargeted = targetSlotU === u;
                const isRsuRow = rsuShelfUSlotsSet.has(u);

                return (
                  <div
                    key={u}
                    style={{ height: `${uRowHeight}px` }}
                    className={`box-border flex items-center border-b border-slate-800/60 transition-colors ${
                      hasConflict
                        ? 'bg-amber-950/60 text-amber-300 font-bold'
                        : isTargeted
                        ? 'bg-sky-950/60 text-sky-300 font-semibold'
                        : isRsuRow
                        ? 'bg-sky-950/35 text-sky-200 font-semibold'
                        : isOccupied
                        ? 'text-slate-200 font-medium'
                        : 'text-slate-500'
                    }`}
                  >
                    <div
                      className={`flex-1 h-full flex flex-col items-center ${
                        isUltraDense
                          ? 'justify-center'
                          : isSingleLine
                          ? 'justify-between py-[2.5px]'
                          : 'justify-between py-[5px]'
                      }`}
                    >
                      {isUltraDense ? (
                        <div className="w-[3px] h-[3px] rounded-full bg-[#090d14] ring-1 ring-slate-700/80" />
                      ) : (
                        <>
                          <div
                            className={`${
                              isSingleLine ? 'w-[3px] h-[3px]' : 'w-[4px] h-[4px]'
                            } rounded-full bg-[#070b12] ring-1 ring-slate-700/90`}
                          />
                          <div
                            className={`${
                              isSingleLine ? 'w-[3px] h-[3px]' : 'w-[4px] h-[4px]'
                            } rounded-full bg-[#070b12] ring-1 ring-slate-700/90`}
                          />
                          <div
                            className={`${
                              isSingleLine ? 'w-[3px] h-[3px]' : 'w-[4px] h-[4px]'
                            } rounded-full bg-[#070b12] ring-1 ring-slate-700/90`}
                          />
                        </>
                      )}
                    </div>
                    <span
                      className={`w-[24px] pl-1 text-left shrink-0 leading-none ${
                        isUltraDense ? 'text-[8.5px]' : ''
                      }`}
                    >
                      {u}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Cabinet Bottom Base with Heavy-Duty Casters */}
          <div
            data-testid="rack-cabinet-base"
            className="bg-slate-900 border-t-2 border-slate-700 px-4 py-2 flex items-center justify-between shrink-0 rounded-b-[6px]"
          >
            <span className="text-[10px] font-mono text-slate-400 flex items-center gap-1.5">
              <Layers className="w-3 h-3 text-slate-500" />
              HEAVY-DUTY BASE · 1/8 RACK RSU READY
            </span>
            <div className="flex items-center gap-2" aria-hidden="true">
              <div className="w-4 h-2 bg-slate-700 rounded-xs" />
              <div className="w-4 h-2 bg-slate-700 rounded-xs" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
