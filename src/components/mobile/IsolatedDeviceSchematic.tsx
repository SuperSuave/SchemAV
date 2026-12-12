import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Maximize2, Minus, Plus } from 'lucide-react';
import {
  CableConnection,
  EuroblockDisplayMode,
  PlacedDevice,
} from '../../types/cad';
import { DeviceNode } from '../DeviceNode';
import { getDeviceLayout } from '../../utils/cadLayout';
import { CABLE_STATUS_META } from '../../utils/commissioning';
import {
  FieldDeviceRecord,
  getDevicePrimaryTag,
  PortConnectionSummary,
} from '../../utils/mobileField';

interface IsolatedDeviceSchematicProps {
  record: FieldDeviceRecord;
  euroblockMode: EuroblockDisplayMode;
  onChangeEuroblockMode: (mode: EuroblockDisplayMode) => void;
  onTogglePortExpand: (portId: string, isOutput: boolean) => void;
  onSelectCable: (cable: CableConnection) => void;
  onHopToDevice: (deviceId: string) => void;
  highlightedCableIds?: Set<string>;
}

const STUB_MARGIN_X = 250; // Space on left and right for stubbed cables, ID tags, and neighbor callouts
const WORLD_ORIGIN_X = 260; // Exact 20px multiple
const WORLD_ORIGIN_Y = 40; // Exact 20px multiple

export const IsolatedDeviceSchematic: React.FC<IsolatedDeviceSchematicProps> = ({
  record,
  euroblockMode,
  onChangeEuroblockMode,
  onTogglePortExpand,
  onSelectCable,
  onHopToDevice,
  highlightedCableIds,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [scale, setScale] = useState(0.85);
  const [offset, setOffset] = useState({ x: 0, y: 0 });

  // Pointer gesture refs for smooth single-finger pan & two-finger pinch-to-zoom
  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStartRef = useRef<{
    dist: number;
    scale: number;
    midX: number;
    midY: number;
    offsetX: number;
    offsetY: number;
  } | null>(null);
  const panStartRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    offsetX: number;
    offsetY: number;
  } | null>(null);

  const normalizedDevice: PlacedDevice = useMemo(
    () => ({
      ...record.device,
      x: WORLD_ORIGIN_X,
      y: WORLD_ORIGIN_Y,
    }),
    [record.device]
  );

  const layout = useMemo(
    () =>
      getDeviceLayout(normalizedDevice, {
        wiredPortIds: record.wiredPortIds,
        euroblockMode,
      }),
    [normalizedDevice, record.wiredPortIds, euroblockMode]
  );

  const hasLeftCables = record.inboundCables.length > 0;
  const hasRightCables = record.outboundCables.length > 0;

  const worldLeft = hasLeftCables ? 12 : WORLD_ORIGIN_X - layout.maxLeftOutset - 28;
  const worldRight = hasRightCables
    ? WORLD_ORIGIN_X + layout.deviceWidth + STUB_MARGIN_X + 12
    : WORLD_ORIGIN_X + layout.deviceWidth + layout.maxRightOutset + 28;
  const worldWidth = worldRight - worldLeft;
  const worldHeight = WORLD_ORIGIN_Y + layout.totalHeight + 60;

  const fitToViewport = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const padX = 16;
    const padY = 20;
    const availW = Math.max(200, rect.width - padX * 2);
    const availH = Math.max(200, rect.height - padY * 2 - 56); // Leave room for bottom floating controls

    const fitScale = Math.min(availW / worldWidth, availH / worldHeight, 1.2);
    const clampedScale = Math.max(0.38, Math.min(1.25, fitScale));

    const centeredX = (rect.width - worldWidth * clampedScale) / 2 - worldLeft * clampedScale;
    const centeredY = Math.max(
      14,
      (rect.height - 56 - worldHeight * clampedScale) / 2
    );

    setScale(clampedScale);
    setOffset({ x: centeredX, y: centeredY });
  }, [worldLeft, worldWidth, worldHeight]);

  // Auto-fit when switching isolated device or viewport size
  useEffect(() => {
    const raf = window.requestAnimationFrame(fitToViewport);
    return () => window.cancelAnimationFrame(raf);
  }, [record.device.id, fitToViewport]);

  // Build stubbed cable geometries aligned precisely to DeviceNode terminal pins
  const stubbedWires = useMemo(() => {
    const wires: {
      conn: PortConnectionSummary;
      side: 'left' | 'right';
      pinX: number;
      pinY: number;
      endX: number;
      endY: number;
    }[] = [];

    const allLeftEntries = [
      ...layout.signalInputPositions,
      ...(layout.powerPortPosition ? [layout.powerPortPosition] : []),
    ];

    for (const entry of allLeftEntries) {
      const conns = record.cablesByPortId.get(entry.port.id) ?? [];
      if (conns.length === 0) continue;
      const pinX = WORLD_ORIGIN_X - entry.outsetX;
      const pinY = WORLD_ORIGIN_Y + entry.y;

      conns.forEach((conn, idx) => {
        const fanOffset = conns.length > 1 ? (idx - (conns.length - 1) / 2) * 24 : 0;
        wires.push({
          conn,
          side: 'left',
          pinX,
          pinY,
          endX: 16,
          endY: pinY + fanOffset,
        });
      });
    }

    for (const entry of layout.outputPositions) {
      const conns = record.cablesByPortId.get(entry.port.id) ?? [];
      if (conns.length === 0) continue;
      const pinX = WORLD_ORIGIN_X + layout.deviceWidth + entry.outsetX;
      const pinY = WORLD_ORIGIN_Y + entry.y;

      conns.forEach((conn, idx) => {
        const fanOffset = conns.length > 1 ? (idx - (conns.length - 1) / 2) * 24 : 0;
        wires.push({
          conn,
          side: 'right',
          pinX,
          pinY,
          endX: WORLD_ORIGIN_X + layout.deviceWidth + STUB_MARGIN_X,
          endY: pinY + fanOffset,
        });
      });
    }

    return wires;
  }, [layout, record.cablesByPortId]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // Allow taps on buttons / interactive tags inside the canvas to fire cleanly
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, [data-interactive="true"]')) {
      return;
    }

    e.currentTarget.setPointerCapture(e.pointerId);
    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activePointersRef.current.size === 1) {
      pinchStartRef.current = null;
      panStartRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        offsetX: offset.x,
        offsetY: offset.y,
      };
    } else if (activePointersRef.current.size === 2) {
      panStartRef.current = null;
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const midX = (pts[0].x + pts[1].x) / 2;
      const midY = (pts[0].y + pts[1].y) / 2;
      pinchStartRef.current = {
        dist: Math.max(10, dist),
        scale,
        midX,
        midY,
        offsetX: offset.x,
        offsetY: offset.y,
      };
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!activePointersRef.current.has(e.pointerId)) return;
    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activePointersRef.current.size === 2 && pinchStartRef.current) {
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const midX = (pts[0].x + pts[1].x) / 2;
      const midY = (pts[0].y + pts[1].y) / 2;
      const start = pinchStartRef.current;
      const nextScale = Math.max(0.35, Math.min(2.2, start.scale * (dist / start.dist)));

      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const localMidX = start.midX - rect.left;
      const localMidY = start.midY - rect.top;
      const ratio = nextScale / start.scale;

      setScale(nextScale);
      setOffset({
        x: localMidX - (localMidX - start.offsetX) * ratio + (midX - start.midX),
        y: localMidY - (localMidY - start.offsetY) * ratio + (midY - start.midY),
      });
    } else if (
      activePointersRef.current.size === 1 &&
      panStartRef.current &&
      panStartRef.current.pointerId === e.pointerId
    ) {
      const dx = e.clientX - panStartRef.current.startX;
      const dy = e.clientY - panStartRef.current.startY;
      setOffset({
        x: panStartRef.current.offsetX + dx,
        y: panStartRef.current.offsetY + dy,
      });
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    activePointersRef.current.delete(e.pointerId);
    if (activePointersRef.current.size < 2) {
      pinchStartRef.current = null;
    }
    if (panStartRef.current?.pointerId === e.pointerId) {
      panStartRef.current = null;
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 0.9;
    const nextScale = Math.max(0.35, Math.min(2.2, scale * factor));
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const cx = e.clientX - rect.left;
    const cy = e.clientY - rect.top;
    const ratio = nextScale / scale;
    setScale(nextScale);
    setOffset({
      x: cx - (cx - offset.x) * ratio,
      y: cy - (cy - offset.y) * ratio,
    });
  };

  const zoomBy = (factor: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    const nextScale = Math.max(0.35, Math.min(2.2, scale * factor));
    if (!rect) {
      setScale(nextScale);
      return;
    }
    const cx = rect.width / 2;
    const cy = (rect.height - 56) / 2;
    const ratio = nextScale / scale;
    setScale(nextScale);
    setOffset({
      x: cx - (cx - offset.x) * ratio,
      y: cy - (cy - offset.y) * ratio,
    });
  };

  const noop = () => {};

  return (
    <div
      ref={containerRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onWheel={handleWheel}
      className="relative flex-1 w-full h-full overflow-hidden bg-background touch-none select-none cursor-grab active:cursor-grabbing"
      style={{
        backgroundImage:
          'radial-gradient(circle, rgba(148, 163, 184, 0.16) 1px, transparent 1px)',
        backgroundSize: `${Math.max(12, 20 * scale)}px ${Math.max(12, 20 * scale)}px`,
        backgroundPosition: `${offset.x}px ${offset.y}px`,
      }}
    >
      {/* Hint strip at top of isolated canvas */}
      <div className="absolute top-2.5 left-3 right-3 z-20 pointer-events-none flex items-center justify-between gap-2 text-[11px] text-muted">
        <span className="bg-surface/85 backdrop-blur-sm border border-border px-2.5 py-1 rounded-lg truncate">
          Tap CS-X tabs to expand pinouts · Tap cable tags to commission · Tap neighbor flags to hop
        </span>
      </div>

      {/* Transformed World Plane */}
      <div
        className="absolute top-0 left-0 origin-top-left"
        style={{
          transform: `translate3d(${offset.x}px, ${offset.y}px, 0) scale(${scale})`,
          width: `${worldRight + 40}px`,
          height: `${worldHeight}px`,
        }}
      >
        {/* Stubbed Cable SVG Layer */}
        <svg
          width={worldRight + 40}
          height={worldHeight}
          className="absolute inset-0 overflow-visible pointer-events-none"
        >
          {stubbedWires.map(({ conn, side, pinX, pinY, endX, endY }) => {
            const statusMeta = CABLE_STATUS_META[conn.status];
            const isHighlighted = Boolean(highlightedCableIds?.has(conn.cable.id));
            const wireStroke =
              conn.status === 'fault'
                ? '#ef4444'
                : conn.status === 'verified'
                ? '#10b981'
                : conn.cable.color;

            const midX = side === 'left' ? pinX - 24 : pinX + 24;
            const pathD =
              Math.abs(pinY - endY) < 1
                ? `M ${pinX} ${pinY} L ${endX} ${endY}`
                : `M ${pinX} ${pinY} L ${midX} ${pinY} L ${midX} ${endY} L ${endX} ${endY}`;

            return (
              <g key={`${conn.cable.id}-${conn.localPortId}`}>
                {isHighlighted && (
                  <path
                    d={pathD}
                    fill="none"
                    stroke="#38bdf8"
                    strokeWidth={7}
                    strokeOpacity={0.3}
                    strokeLinecap="round"
                  />
                )}
                <path
                  d={pathD}
                  fill="none"
                  stroke={wireStroke}
                  strokeWidth={isHighlighted ? 3 : 2.25}
                  strokeDasharray={statusMeta.dashed ? '6 4' : undefined}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {/* Directional arrowhead at device pin */}
                {side === 'left' ? (
                  <polygon
                    points={`${pinX - 2},${pinY} ${pinX - 9},${pinY - 3.5} ${pinX - 9},${pinY + 3.5}`}
                    fill={wireStroke}
                  />
                ) : (
                  <polygon
                    points={`${endX},${endY} ${endX - 7},${endY - 3.5} ${endX - 7},${endY + 3.5}`}
                    fill={wireStroke}
                  />
                )}
              </g>
            );
          })}
        </svg>

        {/* Interactive Cable ID & Far-End Hop Flags */}
        {stubbedWires.map(({ conn, side, pinX, endX, endY }) => {
          const statusMeta = CABLE_STATUS_META[conn.status];
          const isHighlighted = Boolean(highlightedCableIds?.has(conn.cable.id));
          const remoteTag = conn.remoteDevice ? getDevicePrimaryTag(conn.remoteDevice) : 'EXT';
          const tagCenterX = side === 'left' ? (pinX + endX + 86) / 2 : (pinX + endX - 86) / 2;

          return (
            <React.Fragment key={`overlay-${conn.cable.id}-${conn.localPortId}`}>
              {/* Tappable Cable ID Tag -> Opens Commissioning Sheet */}
              <button
                type="button"
                data-interactive="true"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectCable(conn.cable);
                }}
                style={{
                  position: 'absolute',
                  left: `${tagCenterX}px`,
                  top: `${endY}px`,
                  transform: 'translate(-50%, -50%)',
                }}
                className={`px-2 py-0.5 rounded-md border font-mono text-[10px] font-bold tracking-tight whitespace-nowrap shadow-md transition-colors cursor-pointer ${
                  isHighlighted
                    ? 'bg-sky-500/25 border-sky-400 text-sky-100'
                    : conn.status === 'fault'
                    ? 'bg-rose-950/95 border-rose-500 text-rose-200'
                    : conn.status === 'verified'
                    ? 'bg-emerald-950/95 border-emerald-500/80 text-emerald-200'
                    : 'bg-slate-950/95 border-slate-700 text-slate-100 hover:border-sky-400'
                }`}
                title={`${conn.cable.cableIdTag} · ${statusMeta.label}`}
              >
                {conn.cable.cableIdTag}
              </button>

              {/* Tappable Neighbor Device Flag -> Hops to Connected Device */}
              <button
                type="button"
                data-interactive="true"
                disabled={!conn.remoteDevice}
                onClick={(e) => {
                  e.stopPropagation();
                  if (conn.remoteDevice) onHopToDevice(conn.remoteDevice.id);
                }}
                style={{
                  position: 'absolute',
                  left: side === 'left' ? `${endX}px` : `${endX - 96}px`,
                  top: `${endY}px`,
                  transform: 'translateY(-50%)',
                  width: '96px',
                }}
                className="px-2 py-1 rounded-lg bg-surface/95 border border-border hover:border-sky-400 text-left shadow-md transition-colors cursor-pointer disabled:opacity-60"
                title={`Jump to ${remoteTag} (${conn.remotePortName})`}
              >
                <div className="flex items-center justify-between gap-1 font-mono text-[10px] font-bold text-sky-300 truncate">
                  <span className="truncate">
                    {side === 'left' ? `← ${remoteTag}` : `${remoteTag} →`}
                  </span>
                </div>
                <div className="text-[9px] text-muted truncate leading-tight">
                  {conn.isCrossSheet && conn.remoteDeviceSheetNumber
                    ? `${conn.remoteDeviceSheetNumber} · ${conn.remotePortName}`
                    : conn.remotePortName}
                </div>
              </button>
            </React.Fragment>
          );
        })}

        {/* Actual SchemAV DeviceNode with live CS-X Euroblock expansion */}
        <DeviceNode
          device={normalizedDevice}
          wiredPortIds={record.wiredPortIds}
          euroblockMode={euroblockMode}
          onTogglePortExpand={onTogglePortExpand}
          isSelected={false}
          isTraced={false}
          hasErrors={record.deviceStatus === 'fault' || record.faultCableCount > 0}
          isSimulating={false}
          onSelect={noop}
          onStartDrag={noop}
          onPortMouseDown={noop}
          onPortMouseEnter={noop}
          onPortMouseLeave={noop}
          hoveredPortId={null}
          onDelete={noop}
          onEdit={noop}
          onTraceSignal={noop}
          workspaceMode="commission"
        />
      </div>

      {/* Bottom Floating Thumb Controls */}
      <div className="absolute bottom-3 left-3 right-3 z-20 flex items-center justify-between gap-2 pointer-events-none">
        {/* CS-X Mode Segmented Control */}
        {record.csxPortCount > 0 ? (
          <div className="pointer-events-auto inline-flex items-center p-1 rounded-xl bg-surface/92 backdrop-blur-md border border-border shadow-lg">
            {(
              [
                { id: 'wired', label: 'CS-X Auto' },
                { id: 'expanded', label: 'All' },
                { id: 'collapsed', label: 'Compact' },
              ] as { id: EuroblockDisplayMode; label: string }[]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChangeEuroblockMode(opt.id)}
                className={`min-h-[36px] px-2.5 rounded-lg text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  euroblockMode === opt.id
                    ? 'bg-accent/25 text-sky-300'
                    : 'text-muted hover:text-foreground'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        ) : (
          <div />
        )}

        {/* Zoom Controls */}
        <div className="pointer-events-auto inline-flex items-center gap-1 p-1 rounded-xl bg-surface/92 backdrop-blur-md border border-border shadow-lg">
          <button
            type="button"
            onClick={() => zoomBy(0.84)}
            aria-label="Zoom out"
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-muted hover:text-foreground hover:bg-default/60 cursor-pointer"
          >
            <Minus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={fitToViewport}
            aria-label="Fit schematic to screen"
            className="min-h-[38px] px-2.5 flex items-center justify-center gap-1 rounded-lg text-[11px] font-mono tabular-nums text-foreground hover:bg-default/60 cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5 text-sky-400" />
            <span>{Math.round(scale * 100)}%</span>
          </button>
          <button
            type="button"
            onClick={() => zoomBy(1.18)}
            aria-label="Zoom in"
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-muted hover:text-foreground hover:bg-default/60 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
