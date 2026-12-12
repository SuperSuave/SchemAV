import React, { useEffect, useRef, useState, useMemo } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Box,
  ChevronDown,
  ChevronUp,
  Minimize2,
  Sliders,
  Trash2,
  Wind,
} from 'lucide-react';
import { EquipmentCategory, RackAccessoryType } from '../types/cad';
import {
  DropSpanPreview,
  MountedRackItem,
  RackMetricsSummary,
  RackOccupancyResult,
  RackViewMode,
  computeFitRowHeight,
  getDropSpanPreview,
  getHorizontalSlotStyle,
} from '../utils/rackLayout';

export interface DragPayload {
  source: 'mounted' | 'staged';
  id: string;
  uHeight: number;
  rackWidth: 'full' | 'half' | 'quarter';
  horizontalPos: number;
}

interface RackCabinetViewProps {
  rackHeight: number;
  mountedItems: MountedRackItem[];
  occupancy: RackOccupancyResult;
  metrics: RackMetricsSummary;
  viewMode: RackViewMode;
  onChangeViewMode: (mode: RackViewMode) => void;
  selectedItemId: string | null;
  onSelectItem: (id: string | null) => void;
  targetSlotU: number | null;
  onSelectTargetSlotU: (u: number | null) => void;
  activeDrag: DragPayload | null;
  onStartDragMounted: (item: MountedRackItem) => void;
  onEndDrag: () => void;
  onDropAtSlot: (payload: DragPayload, targetU: number) => void;
  onMoveItem: (itemId: string, delta: number) => void;
  onUnmountDevice: (deviceId: string) => void;
  onDeleteAccessory: (accId: string) => void;
  onQuickAddAccessory: (type: RackAccessoryType, ru: number, label: string, targetU: number) => void;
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

export const RackCabinetView: React.FC<RackCabinetViewProps> = ({
  rackHeight,
  mountedItems,
  occupancy,
  metrics,
  viewMode,
  onChangeViewMode,
  selectedItemId,
  onSelectItem,
  targetSlotU,
  onSelectTargetSlotU,
  activeDrag,
  onStartDragMounted,
  onEndDrag,
  onDropAtSlot,
  onMoveItem,
  onUnmountDevice,
  onDeleteAccessory,
  onQuickAddAccessory,
  scrollToURequest,
}) => {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const slotRowRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const [viewportHeight, setViewportHeight] = useState<number>(620);
  const [dragOverU, setDragOverU] = useState<number | null>(null);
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
    if (viewMode === 'standard') return 38;
    if (viewMode === 'compact') return 24;
    return computeFitRowHeight(viewportHeight, rackHeight);
  }, [viewMode, viewportHeight, rackHeight]);

  const isUltraDense = uRowHeight < 20;
  const isSingleLine = uRowHeight < 32;

  // Compute multi-U drop span preview when dragging
  const dropPreview: DropSpanPreview | null = useMemo(() => {
    if (!activeDrag || dragOverU === null) return null;
    return getDropSpanPreview(
      dragOverU,
      activeDrag.uHeight,
      rackHeight,
      activeDrag.rackWidth,
      activeDrag.horizontalPos,
      mountedItems,
      activeDrag.source === 'mounted' ? activeDrag.id : undefined
    );
  }, [activeDrag, dragOverU, rackHeight, mountedItems]);

  // Visible in-bounds items (out-of-bounds items are surfaced in the warning banner so nothing clips silently)
  const visibleItems = useMemo(
    () => mountedItems.filter((item) => !occupancy.outOfBoundsIds.has(item.id)),
    [mountedItems, occupancy.outOfBoundsIds]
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
        className="flex-1 min-h-0 overflow-y-auto overflow-x-auto px-4 sm:px-6 py-5 flex flex-col items-center"
      >
        {/* Rack Cabinet Frame: MUST use shrink-0 so flex-col never squashes or clips tall racks */}
        <div
          data-testid="rack-cabinet-frame"
          className="w-full max-w-[560px] shrink-0 bg-[#0d1320] border-2 border-slate-700 rounded-lg shadow-2xl flex flex-col overflow-hidden"
        >
          {/* Cabinet Top Roof with Exhaust Canopy */}
          <div className="bg-slate-900 border-b-2 border-slate-700 px-4 py-2 flex items-center justify-between shrink-0">
            <div className="flex items-center gap-1.5 text-[10px] font-mono text-slate-400">
              <Wind className="w-3 h-3 text-sky-400" />
              <span>TOP EXHAUST CANOPY</span>
            </div>
            <div className="hidden sm:flex items-center gap-1 opacity-60" aria-hidden="true">
              {Array.from({ length: 12 }).map((_, i) => (
                <div key={i} className="w-1.5 h-2 bg-slate-700 rounded-xs" />
              ))}
            </div>
            <span className="text-[10px] font-mono tabular-nums text-slate-400">
              19&quot; EIA-310-E · {rackHeight}U
            </span>
          </div>

          {/* Main Rack Rails & Equipment Bay — exact zero-padding vertical alignment */}
          <div className="flex bg-[#070b12] relative">
            {/* Left EIA Rack Rail */}
            <div
              aria-hidden="true"
              className="w-11 bg-slate-900/95 border-r-2 border-slate-700 flex flex-col text-[10px] font-mono tabular-nums text-slate-400 select-none shrink-0"
            >
              {slotNumbersTopDown.map((u) => {
                const hasConflict = occupancy.conflictingSlots.has(u);
                const isOccupied = occupancy.occupiedSlots.has(u);
                const isTargeted = targetSlotU === u;

                return (
                  <div
                    key={u}
                    style={{ height: `${uRowHeight}px` }}
                    className={`box-border flex items-center justify-between px-1.5 border-b border-slate-800/60 transition-colors ${
                      hasConflict
                        ? 'bg-amber-950/60 text-amber-300 font-bold'
                        : isTargeted
                        ? 'bg-sky-950/60 text-sky-300 font-semibold'
                        : isOccupied
                        ? 'text-slate-200 font-medium'
                        : 'text-slate-500'
                    }`}
                  >
                    <span className={isUltraDense ? 'text-[8.5px] leading-none' : 'leading-none'}>
                      {u}
                    </span>
                    {!isUltraDense && (
                      <div className="flex flex-col justify-between h-3.5 items-center">
                        <div className="w-1 h-1 rounded-full bg-slate-700" />
                        <div className="w-1 h-1 rounded-full bg-slate-700" />
                        <div className="w-1 h-1 rounded-full bg-slate-700" />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Center 19" Equipment Bay */}
            <div
              data-testid="rack-equipment-bay"
              className="flex-1 bg-[#070b12] relative"
              style={{ height: `${rackHeight * uRowHeight}px` }}
              onDragOver={(e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                  setDragOverU(null);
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
                      if (dragOverU !== u) setDragOverU(u);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      const payload = parseDropPayload(e);
                      if (payload) {
                        onDropAtSlot(payload, u);
                      }
                      setDragOverU(null);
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
                      {isTargeted ? `Target U${u} — pick panel or device` : `Empty U${u}`}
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
                          className="px-1.5 py-0.5 rounded bg-sky-950/80 hover:bg-sky-900 border border-sky-500/30 text-sky-200 text-[9px] font-sans font-medium cursor-pointer"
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
                          title={`Insert 1U Shelf at U${u}`}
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

              {/* Mounted Equipment & Accessories */}
              {visibleItems.map((item) => {
                const bottomPx = (item.uStart - 1) * uRowHeight + 1;
                const heightPx = Math.max(10, item.uHeight * uRowHeight - 2);
                const isSelected = selectedItemId === item.id;
                const hasConflict = Array.from(
                  { length: item.uHeight },
                  (_, idx) => item.uStart + idx
                ).some((u) => occupancy.conflictingSlots.has(u));

                const isDevice = item.kind === 'device';
                const isBlankSolid = item.accessoryType === 'blank-solid';
                const isBlankVented = item.accessoryType === 'blank-vented';
                const isShelf = item.accessoryType === 'shelf';
                const isCableManager = item.accessoryType === 'cable-manager';

                const hStyle = getHorizontalSlotStyle(item.rackWidth, item.rackHorizontalPosition);
                const catStyle = item.category ? CATEGORY_ACCENTS[item.category] : null;

                const showLeftScrew =
                  !isUltraDense &&
                  (item.rackWidth === 'full' ||
                    (item.rackWidth === 'half' && item.rackHorizontalPosition === 0) ||
                    (item.rackWidth === 'quarter' && item.rackHorizontalPosition === 0));
                const showRightScrew =
                  !isUltraDense &&
                  (item.rackWidth === 'full' ||
                    (item.rackWidth === 'half' && item.rackHorizontalPosition === 1) ||
                    (item.rackWidth === 'quarter' && item.rackHorizontalPosition === 3));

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
                      };
                      e.dataTransfer.setData('application/x-schemav-rack', JSON.stringify(payload));
                      e.dataTransfer.setData('text/plain', item.id);
                      onStartDragMounted(item);
                    }}
                    onDragEnd={() => {
                      setDragOverU(null);
                      onEndDrag();
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      // Compute which U within this multi-U item the pointer is hovering over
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
                      item.powerWatts > 0 ? ` · ${item.powerWatts}W` : ''
                    })`}
                    className={`rounded-xs border flex items-center justify-between px-1.5 cursor-grab active:cursor-grabbing shadow-md select-none transition-colors group outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${chassisSurfaceClass} ${
                      isSelected ? 'ring-2 ring-sky-400 border-sky-400 z-20' : 'z-10'
                    }`}
                  >
                    {/* Left Ear Mounting Screw */}
                    {showLeftScrew ? (
                      <div
                        aria-hidden="true"
                        className="flex flex-col justify-around h-full py-1 shrink-0 mr-1.5"
                      >
                        <div className="w-2 h-2 rounded-full bg-slate-300 border border-slate-950 flex items-center justify-center shadow-xs">
                          <div className="w-1 h-0.5 bg-slate-700" />
                        </div>
                        {item.uHeight > 1 && (
                          <div className="w-2 h-2 rounded-full bg-slate-300 border border-slate-950 flex items-center justify-center shadow-xs">
                            <div className="w-1 h-0.5 bg-slate-700" />
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="w-1 shrink-0" />
                    )}

                    {/* Hardware Faceplate Identity & Industrial Detail */}
                    <div className="flex items-center gap-2 min-w-0 flex-1 overflow-hidden">
                      {/* Category LED or Accessory Glyph */}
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

                      {/* Faceplate Text Stack */}
                      <div className="min-w-0 flex-1 overflow-hidden">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {isDevice && item.deviceTag && !isUltraDense && (
                            <span className="text-[9.5px] font-mono font-semibold text-sky-300 shrink-0">
                              {item.deviceTag}
                            </span>
                          )}
                          <span
                            className={`font-semibold truncate leading-tight ${
                              isUltraDense ? 'text-[9.5px]' : 'text-[11px]'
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
                            {item.name}
                          </span>
                          <span className="text-[9px] font-mono tabular-nums text-slate-400 shrink-0">
                            {uRangeLabel}
                          </span>
                          {isDevice && item.rackWidth !== 'full' && !isUltraDense && (
                            <span className="text-[8.5px] font-mono text-sky-300 shrink-0">
                              {item.rackWidth === 'half' ? '½W' : '¼W'}
                            </span>
                          )}
                        </div>

                        {/* Secondary Detail Row — Only shown in Standard mode (or multi-U compact) so text NEVER clips */}
                        {(!isSingleLine || item.uHeight >= 2) && !isUltraDense && (
                          <div className="flex items-center gap-2 mt-0.5 min-w-0">
                            {isBlankVented ? (
                              <div className="flex items-center gap-1 opacity-70" aria-hidden="true">
                                {Array.from({ length: 14 }).map((_, vi) => (
                                  <div
                                    key={vi}
                                    className="w-1.5 h-1 bg-sky-400/45 rounded-full"
                                  />
                                ))}
                              </div>
                            ) : isCableManager ? (
                              <div className="flex items-center gap-0.5 opacity-60" aria-hidden="true">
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

                    {/* Quick Re-ordering Controls on Hover or Selection */}
                    {!isUltraDense && (
                      <div
                        className={`flex items-center gap-0.5 shrink-0 ml-1 transition-opacity ${
                          isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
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

                    {/* Right Ear Mounting Screw */}
                    {showRightScrew ? (
                      <div
                        aria-hidden="true"
                        className="flex flex-col justify-around h-full py-1 shrink-0 ml-1.5"
                      >
                        <div className="w-2 h-2 rounded-full bg-slate-300 border border-slate-950 flex items-center justify-center shadow-xs">
                          <div className="w-1 h-0.5 bg-slate-700" />
                        </div>
                        {item.uHeight > 1 && (
                          <div className="w-2 h-2 rounded-full bg-slate-300 border border-slate-950 flex items-center justify-center shadow-xs">
                            <div className="w-1 h-0.5 bg-slate-700" />
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="w-1 shrink-0" />
                    )}
                  </div>
                );
              })}
            </div>

            {/* Right EIA Rack Rail */}
            <div
              aria-hidden="true"
              className="w-11 bg-slate-900/95 border-l-2 border-slate-700 flex flex-col text-[10px] font-mono tabular-nums text-slate-400 select-none shrink-0"
            >
              {slotNumbersTopDown.map((u) => {
                const hasConflict = occupancy.conflictingSlots.has(u);
                const isOccupied = occupancy.occupiedSlots.has(u);
                const isTargeted = targetSlotU === u;

                return (
                  <div
                    key={u}
                    style={{ height: `${uRowHeight}px` }}
                    className={`box-border flex items-center justify-between px-1.5 border-b border-slate-800/60 transition-colors ${
                      hasConflict
                        ? 'bg-amber-950/60 text-amber-300 font-bold'
                        : isTargeted
                        ? 'bg-sky-950/60 text-sky-300 font-semibold'
                        : isOccupied
                        ? 'text-slate-200 font-medium'
                        : 'text-slate-500'
                    }`}
                  >
                    {!isUltraDense && (
                      <div className="flex flex-col justify-between h-3.5 items-center">
                        <div className="w-1 h-1 rounded-full bg-slate-700" />
                        <div className="w-1 h-1 rounded-full bg-slate-700" />
                        <div className="w-1 h-1 rounded-full bg-slate-700" />
                      </div>
                    )}
                    <span className={isUltraDense ? 'text-[8.5px] leading-none ml-auto' : 'leading-none'}>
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
            className="bg-slate-900 border-t-2 border-slate-700 px-4 py-2 flex items-center justify-between shrink-0"
          >
            <span className="text-[10px] font-mono text-slate-400">
              HEAVY-DUTY BASE / CASTER LEVELLERS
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
