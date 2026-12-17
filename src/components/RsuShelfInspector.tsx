import React from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Layers,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { Button, ButtonGroup } from '@heroui/react';
import {
  ExtronRsuModel,
  PlacedDevice,
  RackAccessory,
  RsuShelfRow,
} from '../types/cad';
import {
  EXTRON_RSU_SPECS,
  RSU_MODEL_ORDER,
  RsuShelfLayout,
  TOTAL_RSU_BAYS,
  canMountOnRsuShelf,
  findFreeRsuBay,
  formatFalseFrontSummary,
  formatRackWidthShort,
  formatRsuBayRange,
} from '../utils/rsuShelf';
import { getDeviceRackUnits } from '../utils/rackLayout';
import { AppSelect } from './ui/HeroHelpers';

export interface TargetRsuBaySelection {
  shelfId: string;
  bay: number;
  row: RsuShelfRow;
}

interface RsuShelfInspectorProps {
  shelf: RackAccessory;
  layout: RsuShelfLayout;
  rackHeight: number;
  occupiedSlots: Set<number>;
  allDevices: PlacedDevice[];
  targetRsuBay: TargetRsuBaySelection | null;
  onSelectTargetRsuBay: (target: TargetRsuBaySelection | null) => void;
  onClose: () => void;
  onSetShelfU: (u: number) => void;
  onMoveShelf: (delta: number) => void;
  onChangeRsuModel: (model: ExtronRsuModel) => void;
  onToggleFalseFronts: (include: boolean) => void;
  onChangeScrewCount?: (count: number | undefined) => void;
  onSelectDevice: (deviceId: string) => void;
  onMountDeviceOnShelf: (deviceId: string, shelfId: string, bay: number, row: RsuShelfRow) => void;
  onDetachDeviceFromShelf: (deviceId: string) => void;
  onDeleteShelf: () => void;
}

export const RsuShelfInspector: React.FC<RsuShelfInspectorProps> = ({
  shelf,
  layout,
  rackHeight,
  occupiedSlots,
  allDevices,
  targetRsuBay,
  onSelectTargetRsuBay,
  onClose,
  onSetShelfU,
  onMoveShelf,
  onChangeRsuModel,
  onToggleFalseFronts,
  onChangeScrewCount,
  onSelectDevice,
  onMountDeviceOnShelf,
  onDetachDeviceFromShelf,
  onDeleteShelf,
}) => {
  const { spec } = layout;
  const screw440Devices = layout.entries.length * 2;
  const screw440FalseFronts = layout.includeFalseFronts ? layout.falseFronts.length * 2 : 0;
  const totalScrew440 = screw440Devices + screw440FalseFronts;
  const effectiveScrew1032 = typeof shelf.rackScrewCount === 'number' ? shelf.rackScrewCount : 4;

  // Compatible 1U fractional devices in the project not currently bolted onto this shelf
  const compatibleCandidates = allDevices.filter((dev) => {
    if (dev.rackShelfId === shelf.id) return false;
    const ru = getDeviceRackUnits(dev);
    const width = dev.rackWidth || 'full';
    return canMountOnRsuShelf(width, ru);
  });

  const activeTarget =
    targetRsuBay && targetRsuBay.shelfId === shelf.id ? targetRsuBay : null;

  const renderPlanRow = (row: RsuShelfRow) => {
    const entries = row === 'rear' ? layout.rearEntries : layout.frontEntries;
    const bays = row === 'rear' ? layout.rearBays : layout.frontBays;
    const isRear = row === 'rear';
    const disabledRear = isRear && !spec.supportsRearRow;

    return (
      <div className="space-y-1">
        <div className="flex items-center justify-between text-[10px] font-mono text-muted">
          <span>
            {isRear ? 'REAR ROW (Behind Front)' : 'FRONT ROW (Rack Face)'}
          </span>
          <span className="tabular-nums">
            {isRear ? `${layout.rearUsedEighths}/8` : `${layout.frontUsedEighths}/8`} bays
          </span>
        </div>

        {disabledRear ? (
          <div className="h-7 rounded border border-dashed border-slate-700/80 bg-slate-950/60 flex items-center justify-center text-[10px] text-slate-500">
            3.5&quot; depth — front-row mounting only
          </div>
        ) : (
          <div
            className="grid grid-cols-8 gap-0.5 p-1 rounded-md bg-[#070b12] border border-slate-700/80 relative"
            aria-label={`Extron ${spec.shortName} ${row} 8-bay grid`}
          >
            {/* Empty 1/8 bay buttons underneath for click-to-target */}
            {Array.from({ length: TOTAL_RSU_BAYS }, (_, bayIdx) => {
              const occupiedBy = bays[bayIdx];
              const isTargeted =
                activeTarget?.row === row && activeTarget?.bay === bayIdx;

              if (occupiedBy !== null) {
                return null;
              }

              // Check if covered by a false front faceplate on front row
              const ffSeg =
                !isRear && layout.includeFalseFronts
                  ? layout.falseFronts.find(
                      (seg) => bayIdx >= seg.startBay && bayIdx < seg.startBay + seg.spanEighths
                    )
                  : undefined;

              return (
                <button
                  key={`${row}-empty-${bayIdx}`}
                  type="button"
                  style={{ gridColumn: `${bayIdx + 1} / span 1`, gridRow: 1 }}
                  onClick={() =>
                    onSelectTargetRsuBay(
                      isTargeted ? null : { shelfId: shelf.id, bay: bayIdx, row }
                    )
                  }
                  aria-label={`Select ${row} bay ${bayIdx + 1} on ${spec.shortName}`}
                  title={
                    ffSeg
                      ? `Bay ${bayIdx + 1} (False Front ${ffSeg.label}) — click to target`
                      : `Bay ${bayIdx + 1} (${isRear ? 'Open rear / cable routing' : 'Open 1/8 bay'}) — click to target`
                  }
                  className={`h-8 rounded-[3px] border text-[9px] font-mono tabular-nums flex flex-col items-center justify-center transition-colors cursor-pointer ${
                    isTargeted
                      ? 'bg-sky-500/25 border-sky-400 text-sky-200 font-semibold'
                      : ffSeg
                      ? 'bg-[#111622] border-slate-700/70 text-slate-500 hover:border-sky-400/60 hover:text-sky-300'
                      : 'bg-slate-950/70 border-dashed border-slate-800 text-slate-600 hover:border-slate-500 hover:text-slate-300'
                  }`}
                >
                  <span>{bayIdx + 1}</span>
                  {ffSeg && !isTargeted && (
                    <span className="text-[7.5px] leading-none text-slate-600">FF</span>
                  )}
                </button>
              );
            })}

            {/* Mounted device blocks spanning their exact 1/8th columns */}
            {entries.map((entry) => (
              <button
                key={`${row}-dev-${entry.device.id}`}
                type="button"
                style={{
                  gridColumn: `${entry.startBay + 1} / span ${entry.spanEighths}`,
                  gridRow: 1,
                }}
                onClick={() => onSelectDevice(entry.device.id)}
                aria-label={`Inspect ${entry.name} (${formatRackWidthShort(entry.width)}, ${formatRsuBayRange(entry.startBay, entry.width)}, ${row})`}
                title={`${entry.name} · ${formatRackWidthShort(entry.width)} · ${entry.depthInches}" deep · ${formatRsuBayRange(entry.startBay, entry.width)} (${row})`}
                className={`h-8 px-1 rounded-[3px] border text-left flex flex-col justify-center overflow-hidden transition-colors cursor-pointer z-10 ${
                  entry.hasConflict
                    ? 'bg-amber-950/90 border-amber-400 text-amber-100'
                    : isRear
                    ? 'bg-indigo-950/85 border-indigo-400/70 hover:border-indigo-300 text-indigo-100'
                    : 'bg-sky-950/85 border-sky-400/70 hover:border-sky-300 text-slate-100'
                }`}
              >
                <span className="text-[9.5px] font-semibold truncate leading-tight">
                  {entry.deviceTag || entry.name}
                </span>
                <span className="text-[8px] font-mono tabular-nums text-sky-300/90 truncate leading-none mt-0.5">
                  {formatRackWidthShort(entry.width)}
                  {entry.spanEighths >= 2 ? ` · ${entry.depthInches}"` : ''}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      data-testid="rsu-shelf-inspector"
      className="p-3 border-b border-separator bg-surface-secondary/75 shrink-0 space-y-2.5"
    >
      {/* Inspector Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[10.5px] font-mono text-sky-300 tabular-nums">
            Extron RSU Shelf · U{shelf.uStart} · {spec.partNumber}
          </div>
          <h4 className="font-semibold text-foreground text-xs truncate mt-0.5">
            {spec.shortName} Universal Shelf
          </h4>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close RSU shelf inspector"
          className="p-1 rounded-md text-muted hover:text-foreground hover:bg-default transition-colors cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Rack Slot Position + Nudge */}
      <div className="flex items-center gap-2">
        <span className="text-[11px] text-muted shrink-0">Slot</span>
        <AppSelect
          ariaLabel="Move RSU shelf to U slot"
          size="xs"
          value={String(shelf.uStart)}
          onChange={(val) => onSetShelfU(parseInt(val, 10))}
          options={Array.from({ length: rackHeight }, (_, i) => i + 1).map((u) => ({
            value: String(u),
            label: `U${u}${occupiedSlots.has(u) && u !== shelf.uStart ? ' (occupied)' : ''}`,
          }))}
          className="flex-1"
        />
        <ButtonGroup size="sm" variant="secondary">
          <Button
            isIconOnly
            size="sm"
            variant="secondary"
            isDisabled={shelf.uStart >= rackHeight}
            onPress={() => onMoveShelf(1)}
            aria-label="Move RSU shelf up 1U"
            className="h-7 w-7 min-w-7 px-0"
          >
            <ArrowUp className="w-3 h-3" />
          </Button>
          <Button
            isIconOnly
            size="sm"
            variant="secondary"
            isDisabled={shelf.uStart <= 1}
            onPress={() => onMoveShelf(-1)}
            aria-label="Move RSU shelf down 1U"
            className="h-7 w-7 min-w-7 px-0"
          >
            <ArrowDown className="w-3 h-3" />
          </Button>
        </ButtonGroup>
      </div>

      {/* Extron RSU Depth Model Selector (RSU 129 / RSU 126 / RSU 123) */}
      <div className="space-y-1">
        <div className="flex items-center justify-between text-[10px] text-muted">
          <span>Shelf Depth Model</span>
          <span className="font-mono tabular-nums text-slate-300">
            17.5&quot; usable · {spec.nominalDepthLabel}
          </span>
        </div>
        <div
          role="group"
          aria-label="Extron RSU shelf depth model"
          className="grid grid-cols-3 gap-1 p-0.5 bg-background border border-border rounded-lg"
        >
          {RSU_MODEL_ORDER.map((modelKey) => {
            const opt = EXTRON_RSU_SPECS[modelKey];
            const active = spec.model === modelKey;
            return (
              <button
                key={modelKey}
                type="button"
                aria-pressed={active}
                onClick={() => onChangeRsuModel(modelKey)}
                className={`py-1 px-1.5 rounded-md text-[10.5px] font-mono tabular-nums transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-sky-600 text-white font-semibold'
                    : 'text-muted hover:text-foreground hover:bg-surface-secondary'
                }`}
              >
                {opt.shortName}
              </button>
            );
          })}
        </div>
      </div>

      {/* Top-Down Interactive 8-Bay Plan View (Matches Extron 68-195-01 Guide) */}
      <div className="space-y-1.5 pt-1 border-t border-separator/70">
        <div className="flex items-center justify-between text-[10.5px]">
          <span className="font-medium text-foreground flex items-center gap-1">
            <Layers className="w-3 h-3 text-sky-400" />
            Top-Down 8-Bay Plan (1/8W Grid)
          </span>
          {activeTarget && (
            <button
              type="button"
              onClick={() => onSelectTargetRsuBay(null)}
              className="text-[10px] font-mono text-sky-300 hover:text-sky-200 cursor-pointer"
            >
              Target: {activeTarget.row === 'rear' ? 'Rear' : 'Front'} Bay {activeTarget.bay + 1} ×
            </button>
          )}
        </div>

        {/* Rear Row first (top of top-down view), then Front Row (bottom / face of rack) */}
        {renderPlanRow('rear')}
        {renderPlanRow('front')}

        {/* Bay index ruler 1..8 */}
        <div
          aria-hidden="true"
          className="grid grid-cols-8 px-1 text-[8.5px] font-mono tabular-nums text-slate-500 text-center"
        >
          {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
            <span key={n}>{n}/8</span>
          ))}
        </div>
      </div>

      {/* False Front Faceplate Kit Toggle & Auto BOM */}
      <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-separator/70 text-[11px]">
        <div className="min-w-0">
          <div className="text-foreground font-medium text-[11px]">False Front Faceplates</div>
          <div className="text-[10px] font-mono tabular-nums text-muted truncate">
            {layout.includeFalseFronts
              ? formatFalseFrontSummary(layout.falseFrontCounts)
              : 'Open bays (RSB basic style)'}
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={layout.includeFalseFronts}
          aria-label="Toggle Extron False Front Faceplate Kits"
          onClick={() => onToggleFalseFronts(!layout.includeFalseFronts)}
          className={`px-2.5 py-1 rounded-md text-[10.5px] font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            layout.includeFalseFronts
              ? 'bg-sky-500/20 border-sky-400/60 text-sky-200'
              : 'bg-background border-border text-muted hover:text-foreground'
          }`}
        >
          {layout.includeFalseFronts ? 'Included' : 'Off'}
        </button>
      </div>

      {/* Extron 68-195-01 Engineering Validation Warnings */}
      {layout.warnings.length > 0 && (
        <div className="space-y-1.5" role="alert">
          {layout.warnings.map((w) => (
            <div
              key={w.code}
              className={`p-2 rounded-md border text-[10.5px] leading-snug flex items-start gap-1.5 ${
                w.severity === 'error'
                  ? 'bg-rose-950/50 border-rose-500/50 text-rose-200'
                  : 'bg-amber-950/50 border-amber-500/50 text-amber-200'
              }`}
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{w.message}</span>
            </div>
          ))}
        </div>
      )}

      {/* Hosted Devices List (Quick Inspect / Detach) */}
      {layout.entries.length > 0 && (
        <div className="space-y-1 pt-1.5 border-t border-separator/70">
          <span className="text-[10px] text-muted block">
            Bolted to This Shelf ({layout.entries.length})
          </span>
          <div className="space-y-1">
            {layout.entries.map((entry) => (
              <div
                key={entry.device.id}
                className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-background/80 border border-border text-[10.5px]"
              >
                <button
                  type="button"
                  onClick={() => onSelectDevice(entry.device.id)}
                  className="min-w-0 flex-1 text-left truncate hover:text-sky-300 transition-colors cursor-pointer"
                >
                  <span className="font-semibold text-foreground">
                    {entry.deviceTag ? `${entry.deviceTag} · ` : ''}
                    {entry.name}
                  </span>
                  <span className="text-muted font-mono tabular-nums ml-1.5">
                    {formatRackWidthShort(entry.width)} · {formatRsuBayRange(entry.startBay, entry.width)}
                    {entry.row === 'rear' ? ' · Rear' : ''}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => onDetachDeviceFromShelf(entry.device.id)}
                  aria-label={`Detach ${entry.name} from RSU shelf`}
                  title="Detach from shelf"
                  className="text-[10px] text-amber-300 hover:text-amber-200 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Detach
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Quick Mount Compatible Fractional Gear onto This Shelf */}
      {compatibleCandidates.length > 0 && (
        <div className="space-y-1 pt-1.5 border-t border-separator/70">
          <span className="text-[10px] text-muted block">
            Add Compatible 1U Fractional Gear
          </span>
          <div className="space-y-1">
            {compatibleCandidates.slice(0, 4).map((dev) => {
              const width = dev.rackWidth || 'quarter';
              const freeSlot = findFreeRsuBay(layout, width, {
                preferredRow: activeTarget?.row ?? 'front',
                preferredBay: activeTarget?.bay,
              });
              return (
                <div
                  key={dev.id}
                  className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-background/60 border border-border/80 text-[10.5px]"
                >
                  <div className="min-w-0 truncate">
                    <span className="text-foreground font-medium">
                      {dev.deviceTag ? `${dev.deviceTag} · ` : ''}
                      {dev.customName || dev.productName || dev.model}
                    </span>
                    <span className="text-muted font-mono ml-1.5">
                      {formatRackWidthShort(width)}
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={!freeSlot}
                    onClick={() => {
                      if (freeSlot) {
                        onMountDeviceOnShelf(dev.id, shelf.id, freeSlot.bay, freeSlot.row);
                      }
                    }}
                    aria-label={`Bolt ${dev.customName || dev.model} onto ${spec.shortName}`}
                    className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded bg-sky-600/80 hover:bg-sky-500 disabled:opacity-40 text-white text-[10px] font-medium whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Plus className="w-2.5 h-2.5" />
                    {freeSlot
                      ? freeSlot.row === 'rear'
                        ? `Rear B${freeSlot.bay + 1}`
                        : `Bay ${freeSlot.bay + 1}`
                      : 'Full'}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Rail Fasteners (#10-32 override) & Delete Shelf */}
      <div className="space-y-2 pt-1.5 border-t border-separator/70">
        {onChangeScrewCount && (
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="text-[10.5px] text-muted shrink-0">#10-32 Rail Screws</span>
            <AppSelect
              ariaLabel="RSU shelf #10-32 rail screw count"
              size="xs"
              value={typeof shelf.rackScrewCount === 'number' ? String(shelf.rackScrewCount) : 'auto'}
              onChange={(val) =>
                onChangeScrewCount(val === 'auto' ? undefined : parseInt(val, 10))
              }
              options={[
                { value: 'auto', label: 'Auto (4× #10-32)' },
                { value: '4', label: '4× #10-32' },
                { value: '2', label: '2× #10-32' },
                { value: '6', label: '6× #10-32' },
                { value: '0', label: '0 (Unbolted)' },
              ]}
              className="w-44"
            />
          </div>
        )}
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-mono tabular-nums text-muted">
            {effectiveScrew1032}× #10-32 rails · {totalScrew440}× #4-40 shelf
          </span>
          <Button
            size="sm"
            variant="ghost"
            onPress={onDeleteShelf}
            className="h-6 px-2 text-[11px] text-rose-400 hover:bg-rose-950/50"
          >
            <Trash2 className="w-3 h-3" />
            Remove Shelf
          </Button>
        </div>
      </div>
    </div>
  );
};
