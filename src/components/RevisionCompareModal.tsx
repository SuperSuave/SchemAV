import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowLeftRight, GitCompareArrows, RotateCcw } from 'lucide-react';
import { Button } from '@heroui/react';
import { AppModal } from './ui/HeroHelpers';
import {
  NamedCheckpoint,
  ProjectSnapshot,
  formatCheckpointTimestamp,
  summarizeCheckpoint,
} from '../utils/projectHistory';
import {
  CableDiff,
  DeviceDiff,
  DiffChangeKind,
  RevisionDiff,
  SheetDiff,
  ZoneDiff,
  compareProjectRevisions,
} from '../utils/revisionDiff';
import { CanvasSheet, EuroblockDisplayMode } from '../types/cad';
import { WorkspaceSheetGeometry } from '../utils/pdfPageSizes';
import { buildWiredPortMap } from '../utils/euroblock';
import { getDeviceLayout } from '../utils/cadLayout';
import { getEnclosedDevices } from '../utils/locationGroups';
import { getPortSideOnDevice } from '../utils/portUtils';
import { Point, computeSheetCableRoutes } from '../utils/routing';

interface RevisionCompareModalProps {
  isOpen: boolean;
  checkpoint: NamedCheckpoint | null;
  currentSnapshot: ProjectSnapshot;
  currentActiveSheetId: string;
  sheetGeometry: WorkspaceSheetGeometry;
  euroblockMode: EuroblockDisplayMode;
  canRestore: boolean;
  onClose: () => void;
  onBackToCheckpoints: () => void;
  onRestoreCheckpoint: (checkpointId: string) => void;
}

interface ChangeStyle {
  stroke: string;
  fill: string;
  badgeBg: string;
  badgeText: string;
}

const CHANGE_STYLES: Record<DiffChangeKind, ChangeStyle> = {
  added: {
    stroke: '#15803d',
    fill: '#dcfce7',
    badgeBg: 'rgba(22, 163, 74, 0.16)',
    badgeText: '#86efac',
  },
  removed: {
    stroke: '#b91c1c',
    fill: '#fee2e2',
    badgeBg: 'rgba(220, 38, 38, 0.16)',
    badgeText: '#fca5a5',
  },
  moved: {
    stroke: '#b45309',
    fill: '#fef3c7',
    badgeBg: 'rgba(217, 119, 6, 0.16)',
    badgeText: '#fcd34d',
  },
  changed: {
    stroke: '#1d4ed8',
    fill: '#dbeafe',
    badgeBg: 'rgba(37, 99, 235, 0.16)',
    badgeText: '#93c5fd',
  },
  unchanged: {
    stroke: '#94a3b8',
    fill: '#ffffff',
    badgeBg: 'rgba(148, 163, 184, 0.12)',
    badgeText: '#cbd5e1',
  },
};

const KIND_LABELS: Record<DiffChangeKind, string> = {
  added: 'Only in checkpoint',
  removed: 'Only in current',
  moved: 'Moved',
  changed: 'Changed',
  unchanged: 'Unchanged',
};

const LEGEND_ITEMS: Array<{ kind: DiffChangeKind; label: string }> = [
  { kind: 'added', label: 'Only in checkpoint (added on restore)' },
  { kind: 'removed', label: 'Only in current (removed on restore)' },
  { kind: 'moved', label: 'Moved' },
  { kind: 'changed', label: 'Changed' },
  { kind: 'unchanged', label: 'Unchanged' },
];

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

function truncateText(text: string, maxChars: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxChars) return trimmed;
  return `${trimmed.slice(0, Math.max(1, maxChars - 1))}…`;
}

function getSheetDisplay(sheetDiff: SheetDiff): CanvasSheet | undefined {
  return sheetDiff.targetSheet || sheetDiff.currentSheet;
}

interface ChangeListItem {
  id: string;
  label: string;
  kind: DiffChangeKind;
  detail?: string;
}

interface ChangeGroupProps {
  title: string;
  items: ChangeListItem[];
  emptyText: string;
}

const ChangeGroup: React.FC<ChangeGroupProps> = ({ title, items, emptyText }) => (
  <div className="rounded-xl border border-border bg-background/50 p-3 space-y-2">
    <div className="flex items-center justify-between gap-2">
      <h3 className="text-[11px] font-semibold text-foreground uppercase tracking-wide">{title}</h3>
      <span className="text-[10px] font-mono text-muted">{items.length}</span>
    </div>
    {items.length === 0 ? (
      <p className="text-[11px] text-muted">{emptyText}</p>
    ) : (
      <ul className="space-y-1.5">
        {items.map((item) => {
          const style = CHANGE_STYLES[item.kind];
          return (
            <li
              key={item.id}
              className="flex items-start justify-between gap-2 rounded-lg border border-border/70 bg-surface-secondary/40 px-2.5 py-1.5"
            >
              <div className="min-w-0">
                <div className="text-[11px] font-medium text-foreground break-words">
                  {item.label}
                </div>
                {item.detail && (
                  <div className="text-[10px] text-muted break-words mt-0.5">{item.detail}</div>
                )}
              </div>
              <span
                className="shrink-0 rounded-full border px-1.5 py-0.5 text-[9px] font-medium"
                style={{
                  color: style.badgeText,
                  backgroundColor: style.badgeBg,
                  borderColor: style.stroke,
                }}
              >
                {KIND_LABELS[item.kind]}
              </span>
            </li>
          );
        })}
      </ul>
    )}
  </div>
);

interface PreviewViewBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

function computePreviewViewBox(
  sheetDiff: SheetDiff | null,
  sheetGeometry: WorkspaceSheetGeometry
): PreviewViewBox {
  const fullSheet = {
    x: 0,
    y: 0,
    width: sheetGeometry.widthPx,
    height: sheetGeometry.heightPx,
  };
  if (!sheetDiff) return fullSheet;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const include = (x: number, y: number, width = 0, height = 0): void => {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x + width);
    maxY = Math.max(maxY, y + height);
  };

  for (const sheet of [sheetDiff.currentSheet, sheetDiff.targetSheet]) {
    if (!sheet) continue;
    for (const device of sheet.devices || []) {
      const x = Math.round(device.x / 20) * 20;
      const y = Math.round(device.y / 20) * 20;
      include(x, y, Math.max(device.width || 0, 260), Math.max(device.height || 0, 160));
    }
    for (const zone of sheet.locationGroups || []) {
      include(zone.x, zone.y, zone.width, zone.height);
    }
    for (const cable of sheet.cables || []) {
      for (const point of cable.waypoints || []) include(point.x, point.y);
      if (cable.fromTerminalPoint) {
        include(cable.fromTerminalPoint.x, cable.fromTerminalPoint.y);
      }
      if (cable.toTerminalPoint) {
        include(cable.toTerminalPoint.x, cable.toTerminalPoint.y);
      }
    }
  }

  if (!Number.isFinite(minX) || !Number.isFinite(minY)) return fullSheet;
  const padding = 240;
  return {
    x: minX - padding,
    y: minY - padding,
    width: Math.max(500, maxX - minX + padding * 2),
    height: Math.max(360, maxY - minY + padding * 2),
  };
}

interface PreviewPanelProps {
  title: string;
  subtitle: string;
  side: 'current' | 'checkpoint';
  sheet: CanvasSheet | undefined;
  sheetDiff: SheetDiff;
  sheetGeometry: WorkspaceSheetGeometry;
  viewBox: PreviewViewBox;
  euroblockMode: EuroblockDisplayMode;
  emptyLabel: string;
}

const PreviewPanel: React.FC<PreviewPanelProps> = ({
  title,
  subtitle,
  side,
  sheet,
  sheetDiff,
  sheetGeometry,
  viewBox,
  euroblockMode,
  emptyLabel,
}) => {
  const deviceDiffs = useMemo(
    () => new Map<string, DeviceDiff>(sheetDiff.devices.map((diff) => [diff.id, diff])),
    [sheetDiff]
  );
  const cableDiffs = useMemo(
    () => new Map<string, CableDiff>(sheetDiff.cables.map((diff) => [diff.id, diff])),
    [sheetDiff]
  );
  const zoneDiffs = useMemo(
    () => new Map<string, ZoneDiff>(sheetDiff.zones.map((diff) => [diff.id, diff])),
    [sheetDiff]
  );

  const previewData = useMemo(() => {
    if (!sheet) return null;
    const devices = sheet.devices || [];
    const cables = sheet.cables || [];
    const zones = sheet.locationGroups || [];
    const wiredPortMap = buildWiredPortMap(cables);
    const deviceById = new Map(devices.map((device) => [device.id, device]));
    const layouts = new Map(
      devices.map((device) => [
        device.id,
        getDeviceLayout(device, {
          wiredPortIds: wiredPortMap.get(device.id),
          euroblockMode,
        }),
      ])
    );

    const getPortCoordinates = (
      deviceId: string,
      portId: string,
      isOutputHint?: boolean
    ): Point | null => {
      const device = deviceById.get(deviceId);
      if (!device) return null;
      const layout = layouts.get(deviceId);
      if (!layout) return null;
      const devX = Math.round(device.x / 20) * 20;
      const devY = Math.round(device.y / 20) * 20;

      const findRight = (): Point | null => {
        const match = layout.outputPositions.find((entry) => entry.port.id === portId);
        if (!match) return null;
        return {
          x: devX + layout.deviceWidth + match.outsetX,
          y: devY + match.y,
        };
      };

      const findLeft = (): Point | null => {
        if (layout.powerPortPosition && layout.powerPortPosition.port.id === portId) {
          return {
            x: devX - layout.powerPortPosition.outsetX,
            y: devY + layout.powerPortPosition.y,
          };
        }
        const match = layout.signalInputPositions.find((entry) => entry.port.id === portId);
        if (!match) return null;
        return {
          x: devX - match.outsetX,
          y: devY + match.y,
        };
      };

      if (isOutputHint === true) return findRight() ?? findLeft();
      if (isOutputHint === false) return findLeft() ?? findRight();
      return findRight() ?? findLeft();
    };

    const getPortSide = (deviceId: string, portId: string): 'left' | 'right' | null =>
      getPortSideOnDevice(deviceById.get(deviceId), portId);

    const obstacles = devices.map((device) => {
      const layout = layouts.get(device.id)!;
      return {
        id: device.id,
        x: Math.round(device.x / 20) * 20,
        y: Math.round(device.y / 20) * 20,
        width: layout.deviceWidth,
        height: layout.totalHeight,
      };
    });

    const routingZones = zones.map((zone) => ({
      id: zone.id,
      x: zone.x,
      y: zone.y,
      width: zone.width,
      height: zone.height,
      memberDeviceIds: getEnclosedDevices(zone, devices, zones, wiredPortMap, euroblockMode).map(
        (device) => device.id
      ),
    }));

    const routing = computeSheetCableRoutes(
      cables,
      obstacles,
      getPortCoordinates,
      getPortSide,
      routingZones,
      sheetGeometry.safeBounds
    );

    // Cross-sheet cables do not get a full route from the routing engine.
    // Draw an off-page stub or direct link when an endpoint or terminal anchor is on this sheet.
    const fallbackRoutes = new Map<string, { pathD: string; midPoint: Point }>();
    for (const cable of cables) {
      if (routing.cableRouteMap.has(cable.id)) continue;
      const fromPort = getPortCoordinates(cable.fromDeviceId, cable.fromPortId, true);
      const toPort = getPortCoordinates(cable.toDeviceId, cable.toPortId, false);
      const fromPoint = fromPort ?? cable.fromTerminalPoint ?? null;
      const toPoint = toPort ?? cable.toTerminalPoint ?? null;
      let start: Point | null = null;
      let end: Point | null = null;
      if (fromPoint && toPoint) {
        start = fromPoint;
        end = toPoint;
      } else if (fromPoint) {
        start = fromPoint;
        end = { x: fromPoint.x + 160, y: fromPoint.y };
      } else if (toPoint) {
        start = { x: toPoint.x - 160, y: toPoint.y };
        end = toPoint;
      }
      if (!start || !end) continue;
      fallbackRoutes.set(cable.id, {
        pathD: `M ${start.x} ${start.y} L ${end.x} ${end.y}`,
        midPoint: { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 },
      });
    }

    return { layouts, routing, fallbackRoutes };
  }, [sheet, euroblockMode, sheetGeometry]);

  const sheetDeviceCount = sheet?.devices?.length || 0;
  const sheetCableCount = sheet?.cables?.length || 0;

  return (
    <div className="min-w-0 flex flex-col gap-2">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span
              className={`text-[11px] font-semibold ${
                side === 'current' ? 'text-sky-300' : 'text-emerald-300'
              }`}
            >
              {title}
            </span>
            <span className="text-[10px] text-muted truncate">{subtitle}</span>
          </div>
        </div>
        {sheet && (
          <span className="shrink-0 text-[10px] font-mono text-muted">
            {sheetDeviceCount} dev · {sheetCableCount} cab
          </span>
        )}
      </div>

      {sheet && previewData ? (
        <div className="overflow-hidden rounded-lg border border-border bg-slate-100">
          <svg
            viewBox={`${viewBox.x} ${viewBox.y} ${viewBox.width} ${viewBox.height}`}
            className="block h-auto w-full select-none"
            role="img"
            aria-label={`${title} preview for ${sheet.name}`}
          >
            <rect
              x={viewBox.x}
              y={viewBox.y}
              width={viewBox.width}
              height={viewBox.height}
              fill="#ffffff"
            />
            <rect
              x={sheetGeometry.safeBounds.minX}
              y={sheetGeometry.safeBounds.minY}
              width={sheetGeometry.safeBounds.maxX - sheetGeometry.safeBounds.minX}
              height={sheetGeometry.safeBounds.maxY - sheetGeometry.safeBounds.minY}
              fill="none"
              stroke="#e2e8f0"
              strokeWidth={3}
              strokeDasharray="14 14"
            />

            {(sheet.locationGroups || []).map((zone) => {
              const diff = zoneDiffs.get(zone.id);
              const kind = diff?.kind || 'unchanged';
              const style = CHANGE_STYLES[kind];
              return (
                <g key={`zone-${zone.id}`}>
                  <rect
                    x={zone.x}
                    y={zone.y}
                    width={zone.width}
                    height={zone.height}
                    rx={18}
                    fill={kind === 'unchanged' ? '#f1f5f9' : style.fill}
                    fillOpacity={kind === 'unchanged' ? 0.45 : 0.5}
                    stroke={style.stroke}
                    strokeWidth={kind === 'unchanged' ? 5 : 10}
                    strokeDasharray="20 14"
                  />
                  <text
                    x={zone.x + 22}
                    y={zone.y + 52}
                    fontSize={42}
                    fontWeight={700}
                    fill={kind === 'unchanged' ? '#475569' : style.stroke}
                  >
                    {truncateText(
                      zone.name || zone.id,
                      Math.max(6, Math.floor((zone.width - 40) / 25))
                    )}
                  </text>
                </g>
              );
            })}

            {/* Ghost outlines show where moved devices sit on the other side. */}
            {(sheet.devices || []).map((device) => {
              const diff = deviceDiffs.get(device.id);
              if (!diff || diff.kind !== 'moved') return null;
              const other = side === 'current' ? diff.target : diff.current;
              if (!other) return null;
              return (
                <rect
                  key={`ghost-${device.id}`}
                  x={other.x}
                  y={other.y}
                  width={other.width || device.width || 260}
                  height={other.height || device.height || 160}
                  rx={18}
                  fill="none"
                  stroke={CHANGE_STYLES.moved.stroke}
                  strokeWidth={8}
                  strokeDasharray="24 18"
                  opacity={0.55}
                />
              );
            })}

            {(sheet.cables || []).map((cable) => {
              const route = previewData.routing.cableRouteMap.get(cable.id);
              const fallback = previewData.fallbackRoutes.get(cable.id);
              const pathD = route?.pathResult?.pathD || fallback?.pathD;
              if (!pathD) return null;
              const diff = cableDiffs.get(cable.id);
              const kind = diff?.kind || 'unchanged';
              const style = CHANGE_STYLES[kind];
              return (
                <path
                  key={`cable-${cable.id}`}
                  d={pathD}
                  fill="none"
                  stroke={kind === 'unchanged' ? '#64748b' : style.stroke}
                  strokeWidth={kind === 'unchanged' ? 9 : 15}
                  strokeOpacity={kind === 'unchanged' ? 0.6 : 1}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              );
            })}

            {(sheet.cables || []).map((cable) => {
              const diff = cableDiffs.get(cable.id);
              if (!diff || diff.kind === 'unchanged') return null;
              const route = previewData.routing.cableRouteMap.get(cable.id);
              const fallback = previewData.fallbackRoutes.get(cable.id);
              const mid = route?.pathResult?.midPoint || fallback?.midPoint;
              if (!mid) return null;
              const style = CHANGE_STYLES[diff.kind];
              const label = truncateText(diff.label, 18);
              const badgeWidth = Math.max(92, label.length * 21 + 36);
              return (
                <g key={`badge-${cable.id}`}>
                  <rect
                    x={mid.x - badgeWidth / 2}
                    y={mid.y - 28}
                    width={badgeWidth}
                    height={56}
                    rx={16}
                    fill="#ffffff"
                    stroke={style.stroke}
                    strokeWidth={6}
                  />
                  <text
                    x={mid.x}
                    y={mid.y + 12}
                    textAnchor="middle"
                    fontSize={34}
                    fontWeight={700}
                    fill={style.stroke}
                  >
                    {label}
                  </text>
                </g>
              );
            })}

            {(sheet.devices || []).map((device) => {
              const diff = deviceDiffs.get(device.id);
              const kind = diff?.kind || 'unchanged';
              const style = CHANGE_STYLES[kind];
              const layout = previewData.layouts.get(device.id);
              const x = Math.round(device.x / 20) * 20;
              const y = Math.round(device.y / 20) * 20;
              const width = layout?.deviceWidth ?? device.width ?? 260;
              const height = layout?.totalHeight ?? device.height ?? 160;
              const cx = x + width / 2;
              const cy = y + height / 2;
              const tagFontSize = Math.min(54, Math.max(34, width / 4.8));
              const maxTagChars = Math.max(
                5,
                Math.floor((width - 20) / (tagFontSize * 0.54))
              );
              const tag = truncateText(
                device.deviceTag || device.customName || device.model || device.id,
                maxTagChars
              );
              return (
                <g key={`device-${device.id}`}>
                  <rect
                    x={x}
                    y={y}
                    width={width}
                    height={height}
                    rx={18}
                    fill={kind === 'unchanged' ? '#ffffff' : style.fill}
                    stroke={kind === 'unchanged' ? '#94a3b8' : style.stroke}
                    strokeWidth={kind === 'unchanged' ? 6 : 12}
                  />
                  <text
                    x={cx}
                    y={cy + tagFontSize * 0.34}
                    textAnchor="middle"
                    fontSize={tagFontSize}
                    fontWeight={700}
                    fill={kind === 'unchanged' ? '#334155' : '#0f172a'}
                  >
                    {tag}
                  </text>
                </g>
              );
            })}

            {sheetDeviceCount === 0 && sheetCableCount === 0 && (sheet.locationGroups || []).length === 0 && (
              <text
                x={viewBox.x + viewBox.width / 2}
                y={viewBox.y + viewBox.height / 2}
                textAnchor="middle"
                fontSize={44}
                fill="#94a3b8"
              >
                Empty sheet
              </text>
            )}
          </svg>
        </div>
      ) : (
        <div className="flex min-h-[260px] items-center justify-center rounded-lg border border-dashed border-border bg-background/40 p-6 text-center text-[11px] text-muted">
          {emptyLabel}
        </div>
      )}
    </div>
  );
};

export const RevisionCompareModal: React.FC<RevisionCompareModalProps> = ({
  isOpen,
  checkpoint,
  currentSnapshot,
  currentActiveSheetId,
  sheetGeometry,
  euroblockMode,
  canRestore,
  onClose,
  onBackToCheckpoints,
  onRestoreCheckpoint,
}) => {
  const diff = useMemo<RevisionDiff | null>(() => {
    if (!checkpoint) return null;
    const target: ProjectSnapshot = {
      metadata: checkpoint.metadata,
      sheets: checkpoint.sheets,
      activeSheetId: checkpoint.activeSheetId,
    };
    return compareProjectRevisions(currentSnapshot, target);
  }, [currentSnapshot, checkpoint]);

  const [selectedSheetId, setSelectedSheetId] = useState('');
  const sheetTabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    if (!isOpen || !checkpoint || !diff) return;
    const firstChanged = diff.sheets.find((sheet) => sheet.hasChanges);
    const activeSheetDiff = diff.sheets.find(
      (sheet) => sheet.sheetId === currentActiveSheetId
    );
    setSelectedSheetId(
      firstChanged?.sheetId || activeSheetDiff?.sheetId || diff.sheets[0]?.sheetId || ''
    );
  }, [isOpen, checkpoint?.id, currentActiveSheetId, diff]);

  if (!isOpen || !checkpoint || !diff) return null;

  const selectedSheetDiff =
    diff.sheets.find((sheet) => sheet.sheetId === selectedSheetId) ||
    diff.sheets.find((sheet) => sheet.hasChanges) ||
    diff.sheets[0] ||
    null;

  const handleSheetTabKeyDown = (
    event: React.KeyboardEvent<HTMLButtonElement>,
    index: number
  ): void => {
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight') nextIndex = (index + 1) % diff.sheets.length;
    else if (event.key === 'ArrowLeft') {
      nextIndex = (index - 1 + diff.sheets.length) % diff.sheets.length;
    } else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = diff.sheets.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    const nextSheet = diff.sheets[nextIndex];
    if (!nextSheet) return;
    setSelectedSheetId(nextSheet.sheetId);
    sheetTabRefs.current[nextIndex]?.focus();
  };

  const summaryChips: Array<{ key: string; text: string; kind: DiffChangeKind }> = [];
  const totals = diff.totals;
  if (totals.addedDevices > 0) {
    summaryChips.push({
      key: 'added-devices',
      text: `${plural(totals.addedDevices, 'device')} only in checkpoint`,
      kind: 'added',
    });
  }
  if (totals.removedDevices > 0) {
    summaryChips.push({
      key: 'removed-devices',
      text: `${plural(totals.removedDevices, 'device')} only in current`,
      kind: 'removed',
    });
  }
  if (totals.movedDevices > 0) {
    summaryChips.push({
      key: 'moved-devices',
      text: `${plural(totals.movedDevices, 'device')} moved`,
      kind: 'moved',
    });
  }
  if (totals.changedDevices > 0) {
    summaryChips.push({
      key: 'changed-devices',
      text: `${plural(totals.changedDevices, 'device')} changed`,
      kind: 'changed',
    });
  }
  if (totals.addedCables > 0) {
    summaryChips.push({
      key: 'added-cables',
      text: `${plural(totals.addedCables, 'cable')} only in checkpoint`,
      kind: 'added',
    });
  }
  if (totals.removedCables > 0) {
    summaryChips.push({
      key: 'removed-cables',
      text: `${plural(totals.removedCables, 'cable')} only in current`,
      kind: 'removed',
    });
  }
  if (totals.changedCables > 0) {
    summaryChips.push({
      key: 'changed-cables',
      text: `${plural(totals.changedCables, 'cable')} changed`,
      kind: 'changed',
    });
  }
  if (totals.changedZones > 0) {
    summaryChips.push({
      key: 'changed-zones',
      text: `${plural(totals.changedZones, 'zone')} differ`,
      kind: 'moved',
    });
  }
  if (totals.metadataChanges > 0) {
    summaryChips.push({
      key: 'changed-metadata',
      text: `${plural(totals.metadataChanges, 'title block field')} changed`,
      kind: 'changed',
    });
  }
  if (totals.projectChanges > 0) {
    summaryChips.push({
      key: 'changed-project',
      text: `${plural(totals.projectChanges, 'project setting')} changed`,
      kind: 'changed',
    });
  }

  const checkpointSummary = summarizeCheckpoint(checkpoint);
  const metadataChanges = diff.metadataChanges;
  const projectChanges = diff.projectChanges;
  const previewViewBox = computePreviewViewBox(selectedSheetDiff, sheetGeometry);
  const renderProjectChangeList = (
    title: string,
    changes: typeof metadataChanges
  ): React.ReactNode => (
    <div className="border-t border-separator pt-2 space-y-1.5">
      <div className="text-[10px] font-semibold uppercase tracking-wide text-muted">{title}</div>
      <ul className="grid grid-cols-1 md:grid-cols-2 gap-1.5">
        {changes.map((change) => (
          <li
            key={change.field}
            className="rounded-md border border-border/70 bg-surface-secondary/40 px-2 py-1 text-[10px] break-words"
          >
            <span className="text-muted">{change.label}: </span>
            <span className="text-rose-300 line-through decoration-rose-400/50">
              {change.current || '—'}
            </span>{' '}
            <span className="text-muted" aria-hidden="true">
              →
            </span>{' '}
            <span className="text-emerald-300">{change.target || '—'}</span>
          </li>
        ))}
      </ul>
    </div>
  );

  return (
    <AppModal
      isOpen={isOpen}
      onClose={onClose}
      title={`Compare Checkpoint: ${checkpoint.name}`}
      subtitle={`Saved ${formatCheckpointTimestamp(checkpoint.createdAt)} · ${checkpointSummary.sheetCount} sheet${
        checkpointSummary.sheetCount === 1 ? '' : 's'
      } · ${checkpointSummary.deviceCount} device${
        checkpointSummary.deviceCount === 1 ? '' : 's'
      } · ${checkpointSummary.cableCount} cable${checkpointSummary.cableCount === 1 ? '' : 's'}`}
      icon={<GitCompareArrows className="w-4 h-4" />}
      maxWidthClass="max-w-7xl"
      dialogClassName="max-h-[93vh]"
      bodyClassName="p-4 sm:p-5"
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              onPress={onBackToCheckpoints}
              className="h-7 px-2.5 text-[11px] gap-1.5"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Checkpoints
            </Button>
            <span className="hidden md:inline text-[10px] text-muted">
              Restore replaces current edits. Undo (Ctrl+Z) can reverse it.
            </span>
          </div>
          <div className="flex items-center gap-2">
            {!canRestore && (
              <span className="text-[10px] text-amber-300">Viewer mode is read-only.</span>
            )}
            <Button size="sm" variant="ghost" onPress={onClose} className="h-7 px-2.5 text-[11px]">
              Close
            </Button>
            <span
              title={
                canRestore
                  ? undefined
                  : 'Viewer mode is read-only. Open Team Workspace to switch to Editor or Owner.'
              }
            >
              <Button
                size="sm"
                variant="primary"
                onPress={() => onRestoreCheckpoint(checkpoint.id)}
                isDisabled={!canRestore}
                className="h-7 px-2.5 text-[11px] gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Restore Checkpoint
              </Button>
            </span>
          </div>
        </div>
      }
    >
      <div className="space-y-4 text-xs">
        {checkpoint.note && (
          <div className="rounded-lg border border-border bg-background/50 px-3 py-2 text-[11px] text-muted break-words">
            <span className="font-semibold text-foreground">Checkpoint note:</span>{' '}
            {checkpoint.note}
          </div>
        )}

        <section className="rounded-xl border border-border bg-background/60 p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[11px]">
              <span className="font-semibold text-sky-300">Current project</span>
              <ArrowLeftRight className="w-3 h-3 text-muted" />
              <span className="font-semibold text-emerald-300">Checkpoint {checkpoint.name}</span>
            </div>
            {diff.hasChanges ? (
              <span className="text-[11px] font-medium text-foreground">
                {plural(diff.totalChangeCount, 'difference')}
              </span>
            ) : (
              <span className="rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                No differences
              </span>
            )}
          </div>

          {summaryChips.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {summaryChips.map((chip) => {
                const style = CHANGE_STYLES[chip.kind];
                return (
                  <span
                    key={chip.key}
                    className="rounded-full border px-2 py-0.5 text-[10px] font-medium"
                    style={{
                      color: style.badgeText,
                      backgroundColor: style.badgeBg,
                      borderColor: style.stroke,
                    }}
                  >
                    {chip.text}
                  </span>
                );
              })}
            </div>
          )}

          {metadataChanges.length > 0 && renderProjectChangeList('Title block changes', metadataChanges)}
          {projectChanges.length > 0 && renderProjectChangeList('Other project changes', projectChanges)}
        </section>

        {diff.sheets.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border p-6 text-center text-[11px] text-muted">
            This project has no sheets to compare.
          </div>
        ) : (
          <>
            <div
              role="tablist"
              aria-label="Compare sheets"
              className="flex gap-1.5 overflow-x-auto pb-1"
            >
              {diff.sheets.map((sheetDiff, index) => {
                const displaySheet = getSheetDisplay(sheetDiff);
                const isSelected = selectedSheetDiff?.sheetId === sheetDiff.sheetId;
                const badgeCount =
                  sheetDiff.changeCount + (sheetDiff.presence !== 'both' ? 1 : 0);
                return (
                  <button
                    key={sheetDiff.sheetId}
                    ref={(node) => {
                      sheetTabRefs.current[index] = node;
                    }}
                    id={`revision-compare-tab-${sheetDiff.sheetId}`}
                    aria-controls="revision-compare-sheet-panel"
                    tabIndex={isSelected ? 0 : -1}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => setSelectedSheetId(sheetDiff.sheetId)}
                    onKeyDown={(event) => handleSheetTabKeyDown(event, index)}
                    className={`shrink-0 rounded-lg border px-2.5 py-1.5 text-left transition ${
                      isSelected
                        ? 'border-sky-400/60 bg-sky-400/10 text-foreground'
                        : 'border-border bg-background/40 text-muted hover:text-foreground hover:border-border'
                    }`}
                  >
                    <span className="block font-mono text-[9px] uppercase tracking-wide opacity-80">
                      {displaySheet?.sheetNumber || 'Sheet'}
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="block max-w-[170px] truncate text-[11px] font-medium">
                        {sheetDiff.sheetName}
                      </span>
                      {badgeCount > 0 && (
                        <span
                          className={`rounded-full px-1.5 py-0.5 text-[9px] font-mono leading-none ${
                            isSelected
                              ? 'bg-sky-400/20 text-sky-200'
                              : 'bg-default text-muted'
                          }`}
                        >
                          {badgeCount}
                        </span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>

            {selectedSheetDiff && (
              <div
                id="revision-compare-sheet-panel"
                role="tabpanel"
                aria-labelledby={`revision-compare-tab-${selectedSheetDiff.sheetId}`}
                className="space-y-4"
              >
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] text-muted">
                  <span className="font-semibold text-foreground">Highlight key:</span>
                  {LEGEND_ITEMS.map((item) => {
                    const style = CHANGE_STYLES[item.kind];
                    return (
                      <span key={item.kind} className="inline-flex items-center gap-1.5">
                        <span
                          className="inline-block h-2.5 w-2.5 rounded-sm border"
                          style={{
                            backgroundColor: item.kind === 'unchanged' ? '#e2e8f0' : style.fill,
                            borderColor: style.stroke,
                          }}
                        />
                        {item.label}
                      </span>
                    );
                  })}
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <PreviewPanel
                    title="Current project"
                    subtitle="Before restore"
                    side="current"
                    sheet={selectedSheetDiff.currentSheet}
                    sheetDiff={selectedSheetDiff}
                    sheetGeometry={sheetGeometry}
                    viewBox={previewViewBox}
                    euroblockMode={euroblockMode}
                    emptyLabel="This sheet is not in the current project. Restore adds it from the checkpoint."
                  />
                  <PreviewPanel
                    title="Checkpoint"
                    subtitle={checkpoint.name}
                    side="checkpoint"
                    sheet={selectedSheetDiff.targetSheet}
                    sheetDiff={selectedSheetDiff}
                    sheetGeometry={sheetGeometry}
                    viewBox={previewViewBox}
                    euroblockMode={euroblockMode}
                    emptyLabel="This sheet is not in this checkpoint. Restore removes it from the current project."
                  />
                </div>

                {selectedSheetDiff.hasChanges ? (
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                      <ChangeGroup
                        title="Devices"
                        items={selectedSheetDiff.devices
                          .filter((diff) => diff.kind !== 'unchanged')
                          .map((diff) => ({
                            id: diff.id,
                            label: diff.label,
                            kind: diff.kind,
                            detail: diff.detail,
                          }))}
                        emptyText="No device changes on this sheet."
                      />
                      <ChangeGroup
                        title="Cables"
                        items={selectedSheetDiff.cables
                          .filter((diff) => diff.kind !== 'unchanged')
                          .map((diff) => ({
                            id: diff.id,
                            label: diff.label,
                            kind: diff.kind,
                            detail: diff.detail,
                          }))}
                        emptyText="No cable changes on this sheet."
                      />
                    </div>
                    {(selectedSheetDiff.zones.some((diff) => diff.kind !== 'unchanged') ||
                      selectedSheetDiff.otherChanges.length > 0) && (
                      <ChangeGroup
                        title="Zones and sheet"
                        items={[
                          ...selectedSheetDiff.zones
                            .filter((diff) => diff.kind !== 'unchanged')
                            .map((diff) => ({
                              id: `zone-${diff.id}`,
                              label: diff.label,
                              kind: diff.kind,
                              detail: diff.detail,
                            })),
                          ...selectedSheetDiff.otherChanges.map((text, index) => ({
                            id: `sheet-change-${index}`,
                            label: text,
                            kind: 'changed' as DiffChangeKind,
                          })),
                        ]}
                        emptyText="No zone or sheet changes."
                      />
                    )}
                  </div>
                ) : (
                  <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 px-3 py-2.5 text-[11px] text-emerald-300">
                    No differences on this sheet. Both previews match.
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </AppModal>
  );
};
