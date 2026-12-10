import React from 'react';
import { PlacedDevice, PortDefinition, SignalCategory } from '../types/cad';
import { getDeviceLayout, HEADER_HEIGHT, FOOTER_HEIGHT, PORT_ROW_HEIGHT, calculateDeviceHeight } from '../utils/cadLayout';
import { isSpeakerDevice, isAmplifierDevice, getSpeakerTapWatts } from '../utils/constantVoltage';
import {
  Activity,
  Trash2,
  Edit3,
  MapPin,
  Globe,
  Zap,
  Link2,
} from 'lucide-react';

export { HEADER_HEIGHT, FOOTER_HEIGHT, PORT_ROW_HEIGHT, calculateDeviceHeight };

interface DeviceNodeProps {
  device: PlacedDevice;
  isSelected: boolean;
  isTraced: boolean;
  hasErrors: boolean;
  isSimulating: boolean;
  onSelect: (e: React.MouseEvent) => void;
  onStartDrag: (e: React.MouseEvent) => void;
  onPortMouseDown: (port: PortDefinition, isOutput: boolean, e: React.MouseEvent) => void;
  onPortMouseUp?: (port: PortDefinition, isOutput: boolean, e: React.MouseEvent) => void;
  onPortMouseEnter: (port: PortDefinition, isOutput: boolean, e: React.MouseEvent) => void;
  onPortMouseLeave: (port: PortDefinition, isOutput: boolean) => void;
  hoveredPortId: string | null;
  onDelete: () => void;
  onEdit: () => void;
  onTraceSignal: () => void;
  isWiringActive?: boolean;
  validTargetPortIds?: Set<string>;
  isAnyPortHovered?: boolean;
  onCrossSheetLink?: (port: PortDefinition, isOutput: boolean) => void;
  is70vOverloaded?: boolean;
  amp70vLoadSummary?: { channelName: string; totalWatts: number; maxWatts: number; pct: number; isOverloaded: boolean }[];
  recommendedTapWatts?: number;
  onOpenSmartTap?: () => void;
}

export const getSignalColor = (cat: SignalCategory): string => {
  switch (cat) {
    case 'video':
      return '#EAB308'; // Amber/Yellow
    case 'audio-line':
      return '#A855F7'; // Purple
    case 'audio-mic':
      return '#EC4899'; // Pink
    case 'audio-speaker':
      return '#F97316'; // Orange
    case 'dante':
      return '#EF4444'; // Red
    case 'network':
      return '#3B82F6'; // Blue
    case 'control':
      return '#10B981'; // Green
    case 'usb':
      return '#06B6D4'; // Cyan
    case 'power':
      return '#64748B'; // Slate
    default:
      return '#94A3B8';
  }
};

export const DeviceNode: React.FC<DeviceNodeProps> = ({
  device,
  isSelected,
  isTraced,
  hasErrors,
  isSimulating,
  onSelect,
  onStartDrag,
  onPortMouseDown,
  onPortMouseUp,
  onPortMouseEnter,
  onPortMouseLeave,
  hoveredPortId,
  onDelete,
  onEdit,
  onTraceSignal,
  isWiringActive = false,
  validTargetPortIds,
  isAnyPortHovered = false,
  onCrossSheetLink,
  is70vOverloaded = false,
  amp70vLoadSummary,
  recommendedTapWatts,
  onOpenSmartTap,
}) => {
  const layout = getDeviceLayout(device);
  const devX = Math.round(device.x / 20) * 20;
  const devY = Math.round(device.y / 20) * 20;

  const displayName = device.customName || device.productName || device.model;
  const displayModel = device.modelNumber || device.model;

  return (
    <div
      style={{
        transform: `translate(${devX}px, ${devY}px)`,
        width: `${layout.deviceWidth}px`,
        height: `${layout.totalHeight}px`,
      }}
      onClick={onSelect}
      className={`absolute select-none rounded-md bg-surface border transition-shadow cursor-default overflow-visible ${
        isSelected
          ? 'border-sky-400 ring-2 ring-sky-400/40 shadow-xl shadow-sky-500/10 z-20'
          : isTraced
          ? 'border-emerald-400 ring-2 ring-emerald-400/40 shadow-xl shadow-emerald-500/10 z-15'
          : hasErrors
          ? 'border-rose-500 ring-1 ring-rose-500/40 z-10'
          : 'border-border hover:border-slate-500 shadow-xl shadow-black/50 z-10'
      }`}
    >
      {/* 1. EXPANDED DEVICE HEADER BAR - EXACT 40px (2 * 20px grid units: y = 0 to 40) */}
      <div
        onMouseDown={onStartDrag}
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          height: `${HEADER_HEIGHT}px`,
        }}
        className="px-2.5 bg-surface-secondary rounded-t-md border-b border-separator flex flex-col justify-center cursor-move group shrink-0 overflow-hidden"
      >
        {/* Row 1: Status LED + Product Name + Action Buttons */}
        <div className="flex items-center justify-between w-full h-5">
          <div className="flex items-center gap-1.5 min-w-0 pr-1">
            <div
              className={`w-2 h-2 rounded-full shrink-0 ${
                hasErrors
                  ? 'bg-rose-500 animate-pulse'
                  : isSimulating
                  ? 'bg-emerald-400 shadow-[0_0_8px_#34d399]'
                  : isTraced
                  ? 'bg-emerald-400'
                  : 'bg-emerald-500/80'
              }`}
            />
            <h4
              className="text-[11px] font-semibold text-slate-100 truncate tracking-tight"
              title={displayName}
            >
              {displayName}
            </h4>
          </div>

          {/* Action buttons on hover */}
          <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
            <button
              onClick={(e) => {
                e.stopPropagation();
                onTraceSignal();
              }}
              title="Trace Signal Chain"
              className="p-0.5 text-slate-400 hover:text-emerald-400 hover:bg-slate-800 rounded"
            >
              <Activity className="w-3 h-3" />
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation();
                onEdit();
              }}
              title="Edit Properties"
              className="p-0.5 text-slate-400 hover:text-sky-400 hover:bg-slate-800 rounded"
            >
              <Edit3 className="w-3 h-3" />
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation();
                onDelete();
              }}
              title="Delete Device"
              className="p-0.5 text-slate-400 hover:text-rose-400 hover:bg-slate-800 rounded"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          </div>
        </div>

        {/* Row 2: Manufacturer first, then Model number - aligned precisely below the text above with zero outline */}
        <div className="flex items-center justify-between w-full h-4">
          <div className="flex items-center gap-1.5 min-w-0 pr-1">
            {/* Invisible spacer matching the w-2 h-2 LED above for exact typographic alignment */}
            <div className="w-2 h-2 shrink-0 invisible" aria-hidden="true" />
            <div className="flex items-center gap-1.5 min-w-0 text-[10px] leading-tight">
              <span className="font-semibold text-slate-300 truncate shrink-0 max-w-[110px]" title={device.manufacturer}>
                {device.manufacturer}
              </span>
              {displayModel && (
                <span className="text-slate-400 truncate" title={displayModel}>
                  {displayModel}
                </span>
              )}
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {/* Speaker Tap Badge: Strictly for speakers only - displays current tap and what it should be set to */}
            {isSpeakerDevice(device) ? (() => {
              const currentTap = getSpeakerTapWatts(device);
              const hasDiffRec = recommendedTapWatts !== undefined && recommendedTapWatts !== currentTap;
              return (
                <span
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenSmartTap?.();
                  }}
                  className={`font-mono text-[8px] px-1.5 py-0.2 rounded font-semibold cursor-pointer transition-colors ${
                    is70vOverloaded
                      ? 'bg-amber-500/30 text-amber-200 border border-amber-500/60 animate-pulse'
                      : hasDiffRec
                      ? 'bg-sky-500/20 text-sky-200 border border-sky-400/50 hover:bg-sky-500/30'
                      : 'bg-amber-500/20 text-amber-300 border border-amber-500/30 hover:bg-amber-500/35'
                  }`}
                  title={
                    is70vOverloaded
                      ? `⚠️ 70V/100V Overload (>80% of amplifier capacity)! Set tap to ${recommendedTapWatts}W. Click to open Smart Tap Calculator.`
                      : recommendedTapWatts !== undefined
                      ? `70V Transformer Tap: ${currentTap}W (Recommended: ${recommendedTapWatts}W to preserve 20% headroom). Click to open Smart Tap Calculator.`
                      : `70V Transformer Tap: ${currentTap}W. Click to open Smart Tap Calculator.`
                  }
                >
                  {is70vOverloaded ? '⚠️ ' : ''}
                  {hasDiffRec ? `Tap: ${currentTap}W (Set: ${recommendedTapWatts}W)` : `Tap: ${currentTap}W`}
                </span>
              );
            })() : null}

            {/* Amplifier Output Load Bar: Strictly for amplifiers only */}
            {!isSpeakerDevice(device) && isAmplifierDevice(device) && amp70vLoadSummary && amp70vLoadSummary.length > 0 ? (
              <span
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenSmartTap?.();
                }}
                className={`font-mono text-[8px] px-1 py-0.2 rounded font-semibold cursor-pointer transition-colors ${
                  amp70vLoadSummary.some((z) => z.isOverloaded)
                    ? 'bg-amber-500/30 text-amber-200 border border-amber-500/60 animate-pulse'
                    : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/35'
                }`}
                title={`70V Output Load: ${amp70vLoadSummary.map((z) => `${z.channelName}: ${z.totalWatts}W / ${z.maxWatts}W 80% Safe Cap (${z.pct}%)`).join(', ')}. Click to open Smart Tap Calculator.`}
              >
                {amp70vLoadSummary.some((z) => z.isOverloaded) ? '⚠️ ' : '⚡ '}
                70V: {amp70vLoadSummary[0].totalWatts}W/{amp70vLoadSummary[0].maxWatts}W ({amp70vLoadSummary[0].pct}%)
              </span>
            ) : null}
            {device.rackUnits ? (
              <span className="font-mono text-[8.5px] text-slate-400 shrink-0 pr-1">
                {device.rackUnits}RU
              </span>
            ) : null}
          </div>
        </div>
      </div>

      {/* 2. PORTS TERMINALS - ABSOLUTE POSITIONED ON 20px GRID LINES */}
      {/* Left Column: Signal Input Ports */}
      {layout.signalInputPositions.map(({ port, y }) => {
        const isHovered = hoveredPortId === port.id;
        const catColor = getSignalColor(port.signalCategory);
        const isCompatibleTarget = Boolean(
          validTargetPortIds?.has(`${device.id}:${port.id}`) || validTargetPortIds?.has(port.id)
        );
        const isValidTarget = Boolean(isWiringActive && !isAnyPortHovered && isCompatibleTarget);
        const isDimmed = Boolean(isWiringActive && !isCompatibleTarget);

        return (
          <div
            key={port.id}
            onMouseDown={(e) => {
              e.stopPropagation();
              onPortMouseDown(port, false, e);
            }}
            onMouseUp={(e) => {
              e.stopPropagation();
              onPortMouseUp && onPortMouseUp(port, false, e);
            }}
            onMouseEnter={(e) => onPortMouseEnter(port, false, e)}
            onMouseLeave={() => onPortMouseLeave(port, false)}
            style={{
              position: 'absolute',
              top: `${y}px`,
              transform: 'translateY(-50%)',
              height: '20px',
              left: '0px',
              width: '50%',
            }}
            className={`flex items-center gap-1.5 text-[10px] pl-2.5 select-none transition-opacity group/port cursor-pointer ${
              isDimmed ? 'opacity-20 pointer-events-none' : 'opacity-100'
            }`}
          >
            {/* Port Terminal Pin (Left edge locked to grid line) */}
            <div
              style={{
                position: 'absolute',
                left: '0px',
                top: '50%',
                transform: 'translate(-50%, -50%)',
                width: '14px',
                height: '14px',
              }}
              title={`${port.name} (${port.connectorType}) - ${port.signalCategory}`}
              className={`cursor-crosshair transition-all shrink-0 flex items-center justify-center z-10 rounded-full ${
                isHovered
                  ? 'scale-125 ring-2 ring-sky-400 ring-offset-1 ring-offset-slate-950 shadow-[0_0_12px_rgba(56,189,248,0.7)]'
                  : isValidTarget
                  ? 'scale-110 ring-2 ring-emerald-400/80 ring-offset-1 ring-offset-slate-950 shadow-[0_0_8px_#10b981] animate-pulse'
                  : 'hover:scale-110'
              }`}
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 14 14"
                className="overflow-visible pointer-events-none rounded-full"
              >
                <circle
                  cx="7"
                  cy="7"
                  r="5.5"
                  fill={isHovered ? catColor : isValidTarget ? '#064e3b' : '#0f172a'}
                  stroke={isHovered ? '#38bdf8' : isValidTarget ? '#34d399' : catColor}
                  strokeWidth={isHovered ? '2' : isValidTarget ? '2' : '1.8'}
                />
                <circle
                  cx="7"
                  cy="7"
                  r="2.2"
                  fill={isHovered ? '#ffffff' : isValidTarget ? '#34d399' : catColor}
                />
              </svg>
            </div>

            <div className="min-w-0 leading-none flex items-center gap-1">
              <span
                className={`font-mono text-[9.5px] truncate transition-colors ${
                  isHovered
                    ? 'text-sky-300 font-semibold'
                    : isValidTarget
                    ? 'text-emerald-300 font-semibold'
                    : 'text-slate-200 group-hover/port:text-sky-300'
                }`}
              >
                {port.name}
              </span>
              <span className="text-[7.5px] text-slate-400 font-mono uppercase tracking-tight">
                {port.connectorType}
              </span>
              {isValidTarget && (
                <span className="text-[7px] px-1 py-0.2 bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 rounded font-semibold">
                  VALID
                </span>
              )}
              {onCrossSheetLink && (
                <button
                  type="button"
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    onCrossSheetLink(port, false);
                  }}
                  title="Link this port to another drawing sheet"
                  className="opacity-0 group-hover/port:opacity-100 p-0.5 text-slate-400 hover:text-sky-400 hover:bg-slate-800 rounded transition-opacity"
                >
                  <Link2 className="w-2.5 h-2.5" />
                </button>
              )}
            </div>
          </div>
        );
      })}

      {/* Lower Left Hand Corner: Dedicated POWER IN Port */}
      {layout.powerPortPosition && (() => {
        const { port: powerPort, y } = layout.powerPortPosition;
        const isHovered = hoveredPortId === powerPort.id;
        const catColor = getSignalColor(powerPort.signalCategory);
        const isCompatibleTarget = Boolean(
          validTargetPortIds?.has(`${device.id}:${powerPort.id}`) || validTargetPortIds?.has(powerPort.id)
        );
        const isValidTarget = Boolean(isWiringActive && !isAnyPortHovered && isCompatibleTarget);
        const isDimmed = Boolean(isWiringActive && !isCompatibleTarget);

        return (
          <div
            key={powerPort.id}
            onMouseDown={(e) => {
              e.stopPropagation();
              onPortMouseDown(powerPort, false, e);
            }}
            onMouseUp={(e) => {
              e.stopPropagation();
              onPortMouseUp && onPortMouseUp(powerPort, false, e);
            }}
            onMouseEnter={(e) => onPortMouseEnter(powerPort, false, e)}
            onMouseLeave={() => onPortMouseLeave(powerPort, false)}
            style={{
              position: 'absolute',
              top: `${y}px`,
              transform: 'translateY(-50%)',
              height: '20px',
              left: '0px',
              width: '50%',
            }}
            className={`flex items-center gap-1.5 text-[10px] pl-2.5 select-none transition-opacity group/port cursor-pointer ${
              isDimmed ? 'opacity-20 pointer-events-none' : 'opacity-100'
            }`}
          >
            {/* Power Terminal Pin */}
            <div
              style={{
                position: 'absolute',
                left: '0px',
                top: '50%',
                transform: 'translate(-50%, -50%)',
                width: '14px',
                height: '14px',
              }}
              title={`${powerPort.name} (${powerPort.connectorType}) - Mains Power Inlet`}
              className={`cursor-crosshair transition-all shrink-0 flex items-center justify-center z-10 rounded-full ${
                isHovered
                  ? 'scale-125 ring-2 ring-sky-400 ring-offset-1 ring-offset-slate-950 shadow-[0_0_12px_rgba(56,189,248,0.7)]'
                  : isValidTarget
                  ? 'scale-110 ring-2 ring-emerald-400/80 ring-offset-1 ring-offset-slate-950 shadow-[0_0_8px_#10b981] animate-pulse'
                  : 'hover:scale-110'
              }`}
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 14 14"
                className="overflow-visible pointer-events-none rounded-full"
              >
                <circle
                  cx="7"
                  cy="7"
                  r="5.5"
                  fill={isHovered ? catColor : isValidTarget ? '#064e3b' : '#0f172a'}
                  stroke={isHovered ? '#38bdf8' : isValidTarget ? '#34d399' : '#94a3b8'}
                  strokeWidth={isHovered ? '2' : isValidTarget ? '2' : '1.8'}
                />
                <circle
                  cx="7"
                  cy="7"
                  r="2.2"
                  fill={isHovered ? '#ffffff' : isValidTarget ? '#34d399' : '#94a3b8'}
                />
              </svg>
            </div>

            <div className="min-w-0 leading-none flex items-center gap-1 text-slate-300">
              <Zap className="w-2.5 h-2.5 text-amber-400 shrink-0" />
              <span
                className={`font-mono text-[9px] font-semibold transition-colors ${
                  isHovered ? 'text-sky-300 font-bold' : 'text-amber-300 group-hover/port:text-sky-300'
                } truncate`}
              >
                {powerPort.name}
              </span>
              <span className="text-[7.5px] text-slate-400 font-mono">
                {powerPort.connectorType}
              </span>
            </div>
          </div>
        );
      })()}

      {/* Right Column: Output Ports */}
      {layout.outputPositions.map(({ port, y }) => {
        const isHovered = hoveredPortId === port.id;
        const catColor = getSignalColor(port.signalCategory);
        const isCompatibleTarget = Boolean(
          validTargetPortIds?.has(`${device.id}:${port.id}`) || validTargetPortIds?.has(port.id)
        );
        const isValidTarget = Boolean(isWiringActive && !isAnyPortHovered && isCompatibleTarget);
        const isDimmed = Boolean(isWiringActive && !isCompatibleTarget);

        return (
          <div
            key={port.id}
            onMouseDown={(e) => {
              e.stopPropagation();
              onPortMouseDown(port, true, e);
            }}
            onMouseUp={(e) => {
              e.stopPropagation();
              onPortMouseUp && onPortMouseUp(port, true, e);
            }}
            onMouseEnter={(e) => onPortMouseEnter(port, true, e)}
            onMouseLeave={() => onPortMouseLeave(port, true)}
            style={{
              position: 'absolute',
              top: `${y}px`,
              transform: 'translateY(-50%)',
              height: '20px',
              right: '0px',
              width: '50%',
            }}
            className={`flex items-center justify-end gap-1.5 text-[10px] pr-2.5 text-right select-none transition-opacity group/port cursor-pointer ${
              isDimmed ? 'opacity-20 pointer-events-none' : 'opacity-100'
            }`}
          >
            <div className="min-w-0 leading-none flex items-center justify-end gap-1">
              {onCrossSheetLink && (
                <button
                  type="button"
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    onCrossSheetLink(port, true);
                  }}
                  title="Link this port to another drawing sheet"
                  className="opacity-0 group-hover/port:opacity-100 p-0.5 text-slate-400 hover:text-sky-400 hover:bg-slate-800 rounded transition-opacity"
                >
                  <Link2 className="w-2.5 h-2.5" />
                </button>
              )}
              {isValidTarget && (
                <span className="text-[7px] px-1 py-0.2 bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 rounded font-semibold">
                  VALID
                </span>
              )}
              <span className="text-[7.5px] text-slate-400 font-mono uppercase tracking-tight">
                {port.connectorType}
              </span>
              <span
                className={`font-mono text-[9.5px] truncate transition-colors ${
                  isHovered
                    ? 'text-sky-300 font-semibold'
                    : isValidTarget
                    ? 'text-emerald-300 font-semibold'
                    : 'text-slate-200 group-hover/port:text-sky-300'
                }`}
              >
                {port.name}
              </span>
            </div>

            {/* Port Terminal Pin (Right edge locked to grid line) */}
            <div
              style={{
                position: 'absolute',
                right: '0px',
                top: '50%',
                transform: 'translate(50%, -50%)',
                width: '14px',
                height: '14px',
              }}
              title={`${port.name} (${port.connectorType}) - Output Port`}
              className={`cursor-crosshair transition-all shrink-0 flex items-center justify-center z-10 rounded-full ${
                isHovered
                  ? 'scale-125 ring-2 ring-sky-400 ring-offset-1 ring-offset-slate-950 shadow-[0_0_12px_rgba(56,189,248,0.7)]'
                  : isValidTarget
                  ? 'scale-110 ring-2 ring-emerald-400/80 ring-offset-1 ring-offset-slate-950 shadow-[0_0_8px_#10b981] animate-pulse'
                  : 'hover:scale-110'
              }`}
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 14 14"
                className="overflow-visible pointer-events-none rounded-full"
              >
                <circle
                  cx="7"
                  cy="7"
                  r="5.5"
                  fill={isHovered ? catColor : isValidTarget ? '#064e3b' : '#0f172a'}
                  stroke={isHovered ? '#38bdf8' : isValidTarget ? '#34d399' : catColor}
                  strokeWidth={isHovered ? '2' : isValidTarget ? '2' : '1.8'}
                />
                <circle
                  cx="7"
                  cy="7"
                  r="2.2"
                  fill={isHovered ? '#ffffff' : isValidTarget ? '#34d399' : catColor}
                />
              </svg>
            </div>
          </div>
        );
      })}

      {/* 3. DEVICE INFO FOOTER BAR - EXACT 20px (1 * 20px grid unit, starts AFTER bottom port with a square space) */}
      <div
        style={{
          position: 'absolute',
          top: `${layout.footerTop}px`,
          left: 0,
          right: 0,
          height: `${FOOTER_HEIGHT}px`,
        }}
        className="px-2.5 bg-slate-950/95 rounded-b border-t border-slate-800/80 flex items-center justify-between text-[9px] text-slate-400 shrink-0 font-mono"
      >
        {/* Device Location */}
        <div
          className="flex items-center gap-1 min-w-0 pr-1 text-amber-300/90 truncate"
          title={`Device Location: ${device.location || 'Unassigned'}`}
        >
          <MapPin className="w-2.5 h-2.5 text-amber-400 shrink-0" />
          <span className="truncate">{device.location || 'No Location'}</span>
        </div>

        {/* Network IP or Host */}
        <div className="flex items-center gap-1.5 shrink-0 ml-auto">
          {device.ipAddress ? (
            <div
              className="flex items-center gap-0.5 text-emerald-400 truncate"
              title={`IP Address: ${device.ipAddress}`}
            >
              <Globe className="w-2.5 h-2.5 text-emerald-400 shrink-0" />
              <span className="truncate">{device.ipAddress}</span>
            </div>
          ) : device.hostname ? (
            <span className="text-slate-400 truncate" title={`Host: ${device.hostname}`}>
              {device.hostname}
            </span>
          ) : (
            <span className="text-slate-500 text-[8px] uppercase">
              {device.category}
            </span>
          )}
        </div>
      </div>
    </div>
  );
};
