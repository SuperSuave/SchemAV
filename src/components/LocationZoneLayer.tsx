import React from 'react';
import {
  LocationGroup,
  LocationZoneBorderStyle,
  LocationZoneKind,
} from '../types/cad';
import {
  Building2,
  Grid2x2,
  Lock,
  MapPin,
  Monitor,
  Presentation,
  Server,
} from 'lucide-react';
import { LOCATION_ZONE_DEFAULT_COLOR } from '../utils/locationGroups';

export type LocationZoneResizeHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

interface LocationZoneLayerProps {
  zones: LocationGroup[];
  memberCountByZoneId: Map<string, number>;
  selectedZoneId: string | null;
  dropTargetZoneId: string | null;
  draftRect: { x: number; y: number; width: number; height: number } | null;
  isCommissionMode: boolean;
  isPanSurfaceLocked: boolean;
  onSelectZone: (zoneId: string) => void;
  onStartDragZone: (e: React.PointerEvent | React.MouseEvent, zone: LocationGroup) => void;
  onStartResizeZone: (
    e: React.PointerEvent | React.MouseEvent,
    zone: LocationGroup,
    handle: LocationZoneResizeHandle
  ) => void;
}

function getStrokeDashArray(style?: LocationZoneBorderStyle): string | undefined {
  switch (style) {
    case 'solid':
      return undefined;
    case 'dotted':
      return '3 5';
    case 'dash-dot':
      return '12 5 3 5';
    case 'dashed':
    default:
      return '10 6';
  }
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '').trim();
  const norm =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const r = parseInt(norm.slice(0, 2), 16);
  const g = parseInt(norm.slice(2, 4), 16);
  const b = parseInt(norm.slice(4, 6), 16);
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) {
    return `rgba(100, 116, 139, ${alpha})`;
  }
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function renderLocationKindIcon(kind: LocationZoneKind, className: string) {
  switch (kind) {
    case 'rack':
      return <Server className={className} />;
    case 'room':
      return <Building2 className={className} />;
    case 'lectern':
      return <Presentation className={className} />;
    case 'ceiling':
      return <Grid2x2 className={className} />;
    case 'wall':
      return <Monitor className={className} />;
    case 'custom':
    default:
      return <MapPin className={className} />;
  }
}

const RESIZE_HANDLES: Array<{
  id: LocationZoneResizeHandle;
  cursor: string;
  getPos: (w: number, h: number) => { left: number; top: number };
}> = [
  { id: 'nw', cursor: 'nwse-resize', getPos: () => ({ left: -5, top: -5 }) },
  { id: 'n', cursor: 'ns-resize', getPos: (w) => ({ left: w / 2 - 5, top: -5 }) },
  { id: 'ne', cursor: 'nesw-resize', getPos: (w) => ({ left: w - 5, top: -5 }) },
  { id: 'e', cursor: 'ew-resize', getPos: (w, h) => ({ left: w - 5, top: h / 2 - 5 }) },
  { id: 'se', cursor: 'nwse-resize', getPos: (w, h) => ({ left: w - 5, top: h - 5 }) },
  { id: 's', cursor: 'ns-resize', getPos: (w, h) => ({ left: w / 2 - 5, top: h - 5 }) },
  { id: 'sw', cursor: 'nesw-resize', getPos: (_, h) => ({ left: -5, top: h - 5 }) },
  { id: 'w', cursor: 'ew-resize', getPos: (_, h) => ({ left: -5, top: h / 2 - 5 }) },
];

export const LocationZoneLayer: React.FC<LocationZoneLayerProps> = ({
  zones,
  memberCountByZoneId,
  selectedZoneId,
  dropTargetZoneId,
  draftRect,
  isCommissionMode,
  isPanSurfaceLocked,
  onSelectZone,
  onStartDragZone,
  onStartResizeZone,
}) => {
  // Sort larger zones behind smaller nested zones so inner zones remain easy to select
  const orderedZones = [...zones].sort((a, b) => b.width * b.height - a.width * a.height);

  return (
    <div
      className="absolute inset-0 pointer-events-none"
      style={{ zIndex: 2 }}
      data-testid="location-zone-layer"
    >
      {orderedZones.map((zone) => {
        const isSelected = selectedZoneId === zone.id;
        const isDropTarget = dropTargetZoneId === zone.id;
        const baseColor = zone.color || LOCATION_ZONE_DEFAULT_COLOR;
        const strokeColor = isDropTarget || isSelected ? '#38bdf8' : baseColor;
        const fillAlpha = isDropTarget ? 0.11 : isSelected ? 0.08 : zone.showFill !== false ? 0.045 : 0;
        const memberCount = memberCountByZoneId.get(zone.id) || 0;
        const dashArray = getStrokeDashArray(zone.borderStyle);
        const canEdit = !isCommissionMode && !isPanSurfaceLocked;

        return (
          <div
            key={zone.id}
            data-testid={`location-zone-${zone.id}`}
            data-location-zone="true"
            style={{
              position: 'absolute',
              left: zone.x,
              top: zone.y,
              width: zone.width,
              height: zone.height,
            }}
            className="pointer-events-none select-none"
          >
            {/* Vector SVG Dashed Architectural Boundary */}
            <svg
              width={zone.width}
              height={zone.height}
              viewBox={`0 0 ${zone.width} ${zone.height}`}
              className="absolute inset-0 overflow-visible pointer-events-none"
            >
              <rect
                x={1}
                y={1}
                width={Math.max(2, zone.width - 2)}
                height={Math.max(2, zone.height - 2)}
                rx={6}
                ry={6}
                fill={fillAlpha > 0 ? hexToRgba(strokeColor, fillAlpha) : 'none'}
                stroke={strokeColor}
                strokeWidth={isDropTarget ? 2.5 : isSelected ? 2 : 1.5}
                strokeDasharray={dashArray}
                strokeOpacity={isDropTarget || isSelected ? 0.95 : 0.72}
              />

              {/* Subtle architectural corner ticks for CAD blueprint authenticity */}
              <g stroke={strokeColor} strokeWidth={2} strokeOpacity={isSelected || isDropTarget ? 1 : 0.8}>
                <path d="M 1 14 L 1 6 Q 1 1 6 1 L 14 1" fill="none" />
                <path
                  d={`M ${zone.width - 14} 1 L ${zone.width - 6} 1 Q ${zone.width - 1} 1 ${zone.width - 1} 6 L ${zone.width - 1} 14`}
                  fill="none"
                />
                <path
                  d={`M 1 ${zone.height - 14} L 1 ${zone.height - 6} Q 1 ${zone.height - 1} 6 ${zone.height - 1} L 14 ${zone.height - 1}`}
                  fill="none"
                />
                <path
                  d={`M ${zone.width - 14} ${zone.height - 1} L ${zone.width - 6} ${zone.height - 1} Q ${zone.width - 1} ${zone.height - 1} ${zone.width - 1} ${zone.height - 6} L ${zone.width - 1} ${zone.height - 14}`}
                  fill="none"
                />
              </g>
            </svg>

            {/* Interactive Perimeter Edge Hit Strips (so clicking the interior empty space still pans/marquees cleanly) */}
            {canEdit && (
              <>
                <div
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    onSelectZone(zone.id);
                    if (!zone.locked) onStartDragZone(e, zone);
                  }}
                  style={{ height: 10 }}
                  className={`absolute -top-1 left-0 right-0 pointer-events-auto ${
                    zone.locked ? 'cursor-pointer' : 'cursor-grab active:cursor-grabbing'
                  }`}
                />
                <div
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    onSelectZone(zone.id);
                    if (!zone.locked) onStartDragZone(e, zone);
                  }}
                  style={{ height: 10 }}
                  className={`absolute -bottom-1 left-0 right-0 pointer-events-auto ${
                    zone.locked ? 'cursor-pointer' : 'cursor-grab active:cursor-grabbing'
                  }`}
                />
                <div
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    onSelectZone(zone.id);
                    if (!zone.locked) onStartDragZone(e, zone);
                  }}
                  style={{ width: 10 }}
                  className={`absolute top-0 bottom-0 -left-1 pointer-events-auto ${
                    zone.locked ? 'cursor-pointer' : 'cursor-grab active:cursor-grabbing'
                  }`}
                />
                <div
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    onSelectZone(zone.id);
                    if (!zone.locked) onStartDragZone(e, zone);
                  }}
                  style={{ width: 10 }}
                  className={`absolute top-0 bottom-0 -right-1 pointer-events-auto ${
                    zone.locked ? 'cursor-pointer' : 'cursor-grab active:cursor-grabbing'
                  }`}
                />
              </>
            )}

            {/* Architectural Top-Left Corner Header Tab */}
            <div
              data-testid={`location-zone-header-${zone.id}`}
              onMouseDown={(e) => {
                if (isPanSurfaceLocked) return;
                e.stopPropagation();
                onSelectZone(zone.id);
                if (!isCommissionMode && !zone.locked) {
                  onStartDragZone(e, zone);
                }
              }}
              style={{
                borderColor: hexToRgba(strokeColor, isSelected || isDropTarget ? 0.9 : 0.55),
                backgroundColor: isSelected || isDropTarget ? 'rgba(15, 23, 42, 0.96)' : 'rgba(15, 23, 42, 0.9)',
              }}
              className={`absolute top-0 left-3 -translate-y-1/2 h-7 px-2.5 rounded-md border flex items-center gap-2 max-w-[calc(100%-24px)] shadow-sm transition-colors ${
                isPanSurfaceLocked
                  ? 'pointer-events-none'
                  : isCommissionMode || zone.locked
                  ? 'pointer-events-auto cursor-pointer'
                  : 'pointer-events-auto cursor-grab active:cursor-grabbing hover:border-sky-400'
              }`}
            >
              <span style={{ color: strokeColor }} className="shrink-0">
                {renderLocationKindIcon(zone.kind, 'w-3.5 h-3.5')}
              </span>
              <span className="text-[11px] font-semibold tracking-tight text-slate-100 whitespace-nowrap truncate">
                {zone.name}
              </span>
              {zone.subtitle && (
                <>
                  <span aria-hidden="true" className="text-slate-600 text-[10px]">
                    ·
                  </span>
                  <span className="text-[10px] font-mono text-slate-400 whitespace-nowrap truncate max-w-[140px]">
                    {zone.subtitle}
                  </span>
                </>
              )}
              <span aria-hidden="true" className="text-slate-600 text-[10px]">
                ·
              </span>
              <span className="text-[10px] font-mono tabular-nums text-slate-400 whitespace-nowrap shrink-0">
                {memberCount} {memberCount === 1 ? 'device' : 'devices'}
              </span>
              {zone.locked && (
                <Lock
                  aria-label="Locked zone"
                  className="w-3 h-3 text-amber-400/90 shrink-0"
                />
              )}
            </div>

            {/* Drop-Target Hint Label */}
            {isDropTarget && (
              <div className="absolute bottom-2.5 right-3 text-[10px] font-mono font-medium text-sky-300 bg-slate-950/90 border border-sky-500/50 rounded px-2 py-0.5 pointer-events-none">
                Drop to assign → {zone.name}
              </div>
            )}

            {/* Empty Zone Drafting Cue (on-screen only) */}
            {memberCount === 0 && !isDropTarget && (
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none px-4">
                <span className="text-[11px] font-mono text-slate-500/75 text-center">
                  Drop devices here to assign to {zone.name}
                </span>
              </div>
            )}

            {/* 8 CAD Resize Handles (visible when selected & unlocked in Design Mode) */}
            {isSelected && canEdit && !zone.locked && (
              <>
                {RESIZE_HANDLES.map((h) => {
                  const pos = h.getPos(zone.width, zone.height);
                  return (
                    <div
                      key={h.id}
                      data-testid={`location-zone-resize-${h.id}`}
                      onMouseDown={(e) => {
                        e.stopPropagation();
                        onStartResizeZone(e, zone, h.id);
                      }}
                      style={{
                        left: pos.left,
                        top: pos.top,
                        cursor: h.cursor,
                      }}
                      className="absolute w-2.5 h-2.5 bg-slate-950 border-2 border-sky-400 rounded-[2px] pointer-events-auto hover:bg-sky-400 transition-colors"
                    />
                  );
                })}
              </>
            )}
          </div>
        );
      })}

      {/* Live Zone Drawing Rubberband Preview */}
      {draftRect && (
        <div
          data-testid="location-zone-draft-preview"
          style={{
            position: 'absolute',
            left: draftRect.x,
            top: draftRect.y,
            width: draftRect.width,
            height: draftRect.height,
          }}
          className="pointer-events-none rounded-md border-2 border-dashed border-sky-400 bg-sky-500/10"
        >
          <div className="absolute -top-6 left-0 bg-slate-950/95 border border-sky-500/60 text-sky-300 text-[10px] font-mono tabular-nums px-2 py-0.5 rounded whitespace-nowrap">
            New Location Zone · {Math.round(draftRect.width)} × {Math.round(draftRect.height)}
          </div>
        </div>
      )}
    </div>
  );
};
