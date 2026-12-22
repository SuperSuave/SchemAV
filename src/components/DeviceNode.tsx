import React from 'react';
import {
  EuroblockDisplayMode,
  PlacedDevice,
  PortDefinition,
  SignalCategory,
  WorkspaceMode,
} from '../types/cad';
import {
  DEVICE_STATUS_META,
  getDeviceCommissioningStatus,
} from '../utils/commissioning';
import {
  getDeviceLayout,
  HEADER_HEIGHT,
  FOOTER_HEIGHT,
  PORT_ROW_HEIGHT,
  CONNECTOR_TAB_OUTSET,
  EUROBLOCK_BREAKOUT_OUTSET,
  calculateDeviceHeight,
  PortLayoutEntry,
} from '../utils/cadLayout';
import {
  getCleanPortLabel,
  getConductorStrokeColor,
  getShortConnectorTag,
  isEuroblockPort,
  isNoConnectPin,
} from '../utils/euroblock';
import { isSpeakerDevice, isAmplifierDevice, getSpeakerTapWatts } from '../utils/constantVoltage';
import {
  Activity,
  Trash2,
  Edit3,
  MapPin,
  Globe,
  Zap,
  Link2,
  SlidersHorizontal,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';

export { HEADER_HEIGHT, FOOTER_HEIGHT, PORT_ROW_HEIGHT, calculateDeviceHeight };

interface DeviceNodeProps {
  device: PlacedDevice;
  wiredPortIds?: Set<string>;
  euroblockMode?: EuroblockDisplayMode;
  onTogglePortExpand?: (portId: string, isOutput: boolean) => void;
  onEditPortPinout?: (port: PortDefinition, isOutput: boolean) => void;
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
  /** Port briefly highlighted after navigating from Quick Find. */
  highlightedPortId?: string;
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
  workspaceMode?: WorkspaceMode;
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

const PIN_ROW_H = 14;

export const DeviceNode: React.FC<DeviceNodeProps> = ({
  device,
  wiredPortIds,
  euroblockMode = 'wired',
  onTogglePortExpand,
  onEditPortPinout,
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
  highlightedPortId,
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
  workspaceMode = 'design',
}) => {
  const isCommissionMode = workspaceMode === 'commission';
  const commStatus = getDeviceCommissioningStatus(device);
  const commMeta = DEVICE_STATUS_META[commStatus];
  const hasSerialLogged = Boolean(device.commissioning?.serialNumber?.trim());
  const hasMacLogged = Boolean(device.commissioning?.macAddress?.trim());

  const layout = getDeviceLayout(device, { wiredPortIds, euroblockMode });
  const devX = Math.round(device.x / 20) * 20;
  const devY = Math.round(device.y / 20) * 20;

  const primaryTag = device.deviceTag || device.customName || device.model;
  const rawFunctionalTitle = device.deviceTag
    ? device.customName || device.productName || device.model
    : device.productName || device.model;
  const functionalTitle = rawFunctionalTitle !== primaryTag ? rawFunctionalTitle : '';
  const modelMeta = [
    device.manufacturer,
    device.model && device.model !== primaryTag && device.model !== functionalTitle
      ? device.model
      : null,
    device.modelNumber && device.modelNumber !== device.model ? device.modelNumber : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const renderTerminalPin = (
    port: PortDefinition,
    isOutput: boolean,
    outsetX: number,
    isHovered: boolean,
    isValidTarget: boolean,
    catColor: string,
    titleText: string
  ) => {
    const posStyle: React.CSSProperties = isOutput
      ? {
          position: 'absolute',
          right: `-${outsetX}px`,
          top: '50%',
          transform: 'translate(50%, -50%)',
          width: '12px',
          height: '12px',
        }
      : {
          position: 'absolute',
          left: `-${outsetX}px`,
          top: '50%',
          transform: 'translate(-50%, -50%)',
          width: '12px',
          height: '12px',
        };

    return (
      <div
        style={posStyle}
        title={titleText}
        className={`${isCommissionMode ? 'cursor-default' : 'cursor-crosshair'} transition-transform shrink-0 flex items-center justify-center z-20 rounded-full ${
          !isCommissionMode && isHovered
            ? 'scale-125 ring-2 ring-sky-400 ring-offset-1 ring-offset-slate-950 shadow-[0_0_10px_rgba(56,189,248,0.7)]'
            : !isCommissionMode && isValidTarget
            ? 'scale-110 ring-2 ring-emerald-400/80 ring-offset-1 ring-offset-slate-950 shadow-[0_0_8px_#10b981] animate-pulse'
            : !isCommissionMode
            ? 'hover:scale-115'
            : ''
        }`}
      >
        <svg
          width="12"
          height="12"
          viewBox="0 0 12 12"
          className="overflow-visible pointer-events-none rounded-full"
        >
          {port.direction === 'bidirectional' ? (
            <>
              <rect
                x="1.8"
                y="1.8"
                width="8.4"
                height="8.4"
                rx="1.5"
                transform="rotate(45 6 6)"
                fill={isHovered ? catColor : isValidTarget ? '#064e3b' : '#090d16'}
                stroke={isHovered ? '#38bdf8' : isValidTarget ? '#34d399' : catColor}
                strokeWidth={isHovered || isValidTarget ? '1.8' : '1.5'}
              />
              <circle
                cx="6"
                cy="6"
                r="1.7"
                fill={isHovered ? '#ffffff' : isValidTarget ? '#34d399' : catColor}
              />
            </>
          ) : (
            <>
              <circle
                cx="6"
                cy="6"
                r="4.5"
                fill={isHovered ? catColor : isValidTarget ? '#064e3b' : '#090d16'}
                stroke={isHovered ? '#38bdf8' : isValidTarget ? '#34d399' : catColor}
                strokeWidth={isHovered || isValidTarget ? '1.8' : '1.5'}
              />
              <circle
                cx="6"
                cy="6"
                r="1.8"
                fill={isHovered ? '#ffffff' : isValidTarget ? '#34d399' : catColor}
              />
            </>
          )}
        </svg>
      </div>
    );
  };

  const renderExpandedEuroblockPort = (entry: PortLayoutEntry, isOutput: boolean) => {
    const { port, y, pins } = entry;
    if (!pins || pins.length === 0) return null;

    const isHovered = hoveredPortId === port.id;
    const isSearchHighlighted = highlightedPortId === port.id;
    const catColor = getSignalColor(port.signalCategory);
    const isCompatibleTarget = Boolean(validTargetPortIds?.has(`${device.id}:${port.id}`));
    const isValidTarget = Boolean(isWiringActive && !isAnyPortHovered && isCompatibleTarget);
    const isDimmed = Boolean(isWiringActive && !isCompatibleTarget);
    const cleanLabel = getCleanPortLabel(port);
    const csTag = getShortConnectorTag(port);

    const pinCount = pins.length;
    const pinRowH = pinCount <= 2 ? 17 : PIN_ROW_H;
    const pinBoxH = pinCount * pinRowH;
    const svgTopPad = 10; // Room for wire color label above pin 1
    const svgH = pinBoxH + svgTopPad * 2;
    const wireLen = 36; // Extends from pin-number strip (±16px) to jacket capsule (±52px..±56px)
    const jacketX = isOutput ? wireLen : 44 - wireLen; // Inside 44px SVG breakout zone
    const connectedIndices = pins
      .map((p, idx) => (!isNoConnectPin(p) ? idx : -1))
      .filter((idx) => idx >= 0);
    const firstPinY =
      connectedIndices.length > 0
        ? svgTopPad + connectedIndices[0] * pinRowH + pinRowH / 2
        : svgTopPad + pinRowH / 2;
    const lastPinY =
      connectedIndices.length > 0
        ? svgTopPad + connectedIndices[connectedIndices.length - 1] * pinRowH + pinRowH / 2
        : svgTopPad + (pinCount - 1) * pinRowH + pinRowH / 2;
    const midY = svgTopPad + pinBoxH / 2;

    return (
      <div
        key={port.id}
        data-port-id={port.id}
        data-port-expanded="true"
        data-search-highlighted={isSearchHighlighted ? 'true' : undefined}
        onMouseDown={(e) => {
          e.stopPropagation();
          onPortMouseDown(port, isOutput, e);
        }}
        onMouseUp={(e) => {
          e.stopPropagation();
          onPortMouseUp && onPortMouseUp(port, isOutput, e);
        }}
        onMouseEnter={(e) => onPortMouseEnter(port, isOutput, e)}
        onMouseLeave={() => onPortMouseLeave(port, isOutput)}
        style={{
          position: 'absolute',
          top: `${y}px`,
          transform: 'translateY(-50%)',
          height: `${pinBoxH}px`,
          ...(isOutput ? { right: '0px' } : { left: '0px' }),
          width: '49%',
        }}
        className={`select-none transition-opacity group/port cursor-pointer ${
          isDimmed ? 'opacity-20 pointer-events-none' : 'opacity-100'
        } ${
          isSearchHighlighted
            ? 'bg-sky-500/15 rounded-md ring-2 ring-sky-400/80'
            : ''
        }`}
      >
        {/* 1. INSIDE DEVICE: Crestron-style inner bracket + signal label + pin functions */}
        <div
          className={`h-full flex items-stretch ${
            isOutput ? 'justify-end pl-1' : 'justify-start pr-1'
          }`}
        >
          {/* Bracketed Inner Signal + Pin Function Block */}
          <div
            className={`relative h-full flex items-center ${
              isOutput
                ? 'flex-row border-y border-l rounded-l-[2px] pl-1.5'
                : 'flex-row-reverse border-y border-r rounded-r-[2px] pr-1.5'
            } ${
              isHovered
                ? 'border-sky-400/90 bg-sky-500/8'
                : isValidTarget
                ? 'border-emerald-400/90 bg-emerald-500/10'
                : 'border-slate-600/80 bg-slate-900/45'
            }`}
            style={{
              width: '100%',
            }}
          >
            {/* Port Signal Name + CS-X collapse button */}
            <div
              className={`flex-1 min-w-0 flex flex-col justify-center gap-0.5 ${
                isOutput ? 'items-start pr-1' : 'items-end pl-1 text-right'
              }`}
            >
              <span
                className={`font-mono text-[8.5px] font-semibold leading-tight break-words line-clamp-2 ${
                  isHovered
                    ? 'text-sky-300'
                    : isValidTarget
                    ? 'text-emerald-300'
                    : 'text-slate-100'
                }`}
                title={`${cleanLabel} (${csTag})`}
              >
                {cleanLabel}
              </span>
              <div className="flex items-center gap-1">
                {onTogglePortExpand ? (
                  <button
                    type="button"
                    aria-label={`Collapse ${cleanLabel} ${csTag}`}
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      onTogglePortExpand(port.id, isOutput);
                    }}
                    title={`Collapse ${csTag} captive screw block`}
                    className="font-mono text-[7.5px] font-bold px-1 py-0 rounded border border-slate-600/80 bg-slate-950/90 text-slate-300 hover:border-sky-400 hover:text-sky-300 transition-colors leading-tight"
                  >
                    {csTag}
                  </button>
                ) : (
                  <span className="font-mono text-[7.5px] font-semibold text-slate-400">
                    {csTag}
                  </span>
                )}
                {!isCommissionMode && onEditPortPinout && (
                  <button
                    type="button"
                    aria-label={`Edit pinout for ${cleanLabel} ${csTag}`}
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      onEditPortPinout(port, isOutput);
                    }}
                    title={`Customize ${cleanLabel} pin labels & wire colors`}
                    className="p-0.5 text-slate-400 hover:text-sky-300 hover:bg-slate-800 rounded transition-colors cursor-pointer"
                  >
                    <SlidersHorizontal className="w-2.5 h-2.5" />
                  </button>
                )}
                {!isCommissionMode && onCrossSheetLink && (
                  <button
                    type="button"
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      onCrossSheetLink(port, isOutput);
                    }}
                    title="Link this port to another drawing sheet"
                    className="opacity-0 group-hover/port:opacity-100 p-0.5 text-slate-400 hover:text-sky-400 hover:bg-slate-800 rounded transition-opacity"
                  >
                    <Link2 className="w-2.5 h-2.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Pin Function Column aligned flush inside the device wall */}
            <div
              className={`shrink-0 flex flex-col justify-between h-full ${
                isOutput ? 'items-end pr-1.5' : 'items-start pl-1.5'
              }`}
            >
              {pins.map((pin) => (
                <div
                  key={pin.pinNumber}
                  style={{ height: `${pinRowH}px` }}
                  className="flex items-center font-mono text-[8px] font-medium text-slate-300 leading-none whitespace-nowrap"
                >
                  {pin.label}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* 2. BORDER PIN-NUMBER STRIP (1..N, protruding 16px outside the device wall) */}
        <div
          style={{
            position: 'absolute',
            top: 0,
            height: `${pinBoxH}px`,
            width: '16px',
            ...(isOutput ? { right: '-16px' } : { left: '-16px' }),
          }}
          className={`flex flex-col bg-slate-950 border ${
            isHovered
              ? 'border-sky-400'
              : isValidTarget
              ? 'border-emerald-400'
              : 'border-slate-500/90'
          } z-10`}
        >
          {pins.map((pin, idx) => (
            <div
              key={pin.pinNumber}
              style={{ height: `${pinRowH}px` }}
              className={`flex items-center justify-center font-mono text-[8px] font-bold tabular-nums text-slate-200 leading-none ${
                idx > 0 ? 'border-t border-slate-700/80' : ''
              }`}
            >
              {pin.pinNumber}
            </div>
          ))}
        </div>

        {/* 3. OUTSIDE CONDUCTOR FANOUT + COLOR CODES + SHIELD/JACKET CAPSULE (±16px to ±60px) */}
        <svg
          width="44"
          height={svgH}
          viewBox={`0 0 44 ${svgH}`}
          style={{
            position: 'absolute',
            top: `-${svgTopPad}px`,
            ...(isOutput ? { right: `-${EUROBLOCK_BREAKOUT_OUTSET}px` } : { left: `-${EUROBLOCK_BREAKOUT_OUTSET}px` }),
          }}
          className="overflow-visible pointer-events-none z-10"
        >
          {pins.map((pin, idx) => {
            const py = svgTopPad + idx * pinRowH + pinRowH / 2;
            if (isNoConnectPin(pin)) {
              return (
                <text
                  key={pin.pinNumber}
                  x={isOutput ? 10 : 34}
                  y={py + 2.5}
                  textAnchor="middle"
                  fill="#64748b"
                  fontSize="6.5"
                  fontFamily="var(--font-mono, monospace)"
                  fontWeight="600"
                >
                  NC
                </text>
              );
            }
            const strokeCol = getConductorStrokeColor(pin.wireColor);
            const xStart = isOutput ? 0 : 44;
            const xEnd = jacketX;
            const labelX = isOutput ? 17 : 27;

            return (
              <g key={pin.pinNumber}>
                <line
                  x1={xStart}
                  y1={py}
                  x2={xEnd}
                  y2={py}
                  stroke={isHovered ? '#38bdf8' : strokeCol}
                  strokeWidth="1.35"
                />
                {pin.wireColor && (
                  <text
                    x={labelX}
                    y={py - 2.5}
                    textAnchor="middle"
                    fill={isHovered ? '#bae6fd' : strokeCol}
                    fontSize="7"
                    fontFamily="var(--font-mono, monospace)"
                    fontWeight="600"
                    letterSpacing="0.02em"
                  >
                    {pin.wireColor}
                  </text>
                )}
              </g>
            );
          })}

          {/* Cable Jacket / Shield Oval Capsule (Crestron-style conductor bundle) */}
          {connectedIndices.length > 0 && (
            <>
              <rect
                x={jacketX - 3.5}
                y={firstPinY - 4}
                width="7"
                height={Math.max(12, lastPinY - firstPinY + 8)}
                rx="3.5"
                fill="#090d16"
                stroke={isHovered ? '#38bdf8' : catColor}
                strokeWidth="1.35"
              />

              {/* Single Cable Exit Stub from Jacket Capsule to Exact ±60px Grid Anchor */}
              <line
                x1={isOutput ? jacketX + 3.5 : jacketX - 3.5}
                y1={midY}
                x2={isOutput ? 44 : 0}
                y2={midY}
                stroke={isHovered ? '#38bdf8' : catColor}
                strokeWidth="1.8"
              />
            </>
          )}
        </svg>

        {/* 4. INTERACTIVE TERMINAL PIN AT EXACT ±60px CAD GRID LINE */}
        {renderTerminalPin(
          port,
          isOutput,
          EUROBLOCK_BREAKOUT_OUTSET,
          isHovered,
          isValidTarget,
          catColor,
          `${cleanLabel} (${csTag} Captive Screw · ${pinCount} Pins)`
        )}
      </div>
    );
  };

  const renderCompactPort = (
    entry: PortLayoutEntry,
    isOutput: boolean,
    isPower: boolean = false
  ) => {
    const { port, y } = entry;
    const isHovered = hoveredPortId === port.id;
    const catColor = getSignalColor(port.signalCategory);
    const isCompatibleTarget = Boolean(validTargetPortIds?.has(`${device.id}:${port.id}`));
    const isValidTarget = Boolean(isWiringActive && !isAnyPortHovered && isCompatibleTarget);
    const isDimmed = Boolean(isWiringActive && !isCompatibleTarget);
    const cleanLabel = getCleanPortLabel(port);
    const connectorTag = getShortConnectorTag(port);
    const isEuroblock = isEuroblockPort(port);

    const isBidirectional = port.direction === 'bidirectional';
    const dirLabel =
      port.direction === 'bidirectional'
        ? 'Bidirectional I/O'
        : port.direction === 'output'
        ? 'Output'
        : 'Input';
    const isSearchHighlighted = highlightedPortId === port.id;

    return (
      <div
        key={port.id}
        data-port-id={port.id}
        data-port-side={isOutput ? 'right' : 'left'}
        data-port-direction={port.direction}
        data-port-expanded="false"
        data-search-highlighted={isSearchHighlighted ? 'true' : undefined}
        onMouseDown={(e) => {
          e.stopPropagation();
          onPortMouseDown(port, isOutput, e);
        }}
        onMouseUp={(e) => {
          e.stopPropagation();
          onPortMouseUp && onPortMouseUp(port, isOutput, e);
        }}
        onMouseEnter={(e) => onPortMouseEnter(port, isOutput, e)}
        onMouseLeave={() => onPortMouseLeave(port, isOutput)}
        style={{
          position: 'absolute',
          top: `${y}px`,
          transform: 'translateY(-50%)',
          height: '20px',
          ...(isOutput ? { right: '0px' } : { left: '0px' }),
          width: '49%',
        }}
        className={`flex items-center gap-1.5 text-[10px] select-none transition-opacity group/port cursor-pointer ${
          isOutput ? 'justify-end pr-2.5 text-right' : 'justify-start pl-2.5 text-left'
        } ${isDimmed ? 'opacity-20 pointer-events-none' : 'opacity-100'} ${
          isSearchHighlighted
            ? 'bg-sky-500/20 rounded-sm ring-1 ring-sky-400/80'
            : ''
        }`}
      >
        {/* External Border Connector Tab (Crestron-style RJ45 / HDMI / HD15 / CS-5 box on outer edge) */}
        {isEuroblock && onTogglePortExpand ? (
          <button
            type="button"
            aria-label={`Expand ${cleanLabel} ${connectorTag}`}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onTogglePortExpand(port.id, isOutput);
            }}
            style={{
              position: 'absolute',
              ...(isOutput ? { right: '-36px' } : { left: '-36px' }),
              top: '50%',
              transform: 'translateY(-50%)',
              width: '36px',
              height: '14px',
            }}
            title={`Click to expand ${connectorTag} captive screw conductors`}
            className={`flex items-center justify-center font-mono text-[7.5px] font-bold tracking-tight bg-slate-950 border transition-colors z-10 cursor-pointer ${
              isOutput ? 'rounded-r-[2px]' : 'rounded-l-[2px]'
            } ${
              isHovered
                ? 'border-sky-400 text-sky-300'
                : 'border-slate-500/90 text-slate-200 hover:border-sky-400 hover:text-sky-300 hover:bg-slate-900'
            }`}
          >
            {connectorTag}
          </button>
        ) : (
          <div
            style={{
              position: 'absolute',
              ...(isOutput ? { right: '-36px' } : { left: '-36px' }),
              top: '50%',
              transform: 'translateY(-50%)',
              width: '36px',
              height: '14px',
              borderColor: isHovered ? '#38bdf8' : isValidTarget ? '#34d399' : undefined,
            }}
            className={`flex items-center justify-center font-mono text-[7.5px] font-bold tracking-tight bg-slate-950 border border-slate-600/90 text-slate-300 z-10 pointer-events-none ${
              isOutput ? 'rounded-r-[2px]' : 'rounded-l-[2px]'
            }`}
          >
            {connectorTag}
          </div>
        )}

        {/* Short 4px lead from connector tab outer edge (±36px) to exact ±40px CAD pin */}
        <div
          style={{
            position: 'absolute',
            ...(isOutput ? { right: '-40px' } : { left: '-40px' }),
            top: '50%',
            width: '4px',
            height: '1.5px',
            backgroundColor: isHovered ? '#38bdf8' : catColor,
            transform: 'translateY(-50%)',
          }}
          className="pointer-events-none z-10"
        />

        {/* Interactive Port Terminal Pin locked strictly to ±40px CAD grid line */}
        {renderTerminalPin(
          port,
          isOutput,
          CONNECTOR_TAB_OUTSET,
          isHovered,
          isValidTarget,
          isPower ? '#94a3b8' : catColor,
          `${cleanLabel} (${connectorTag}) · ${dirLabel} · ${isPower ? 'Mains Power Inlet' : port.signalCategory}`
        )}

        {/* Clean Inner Signal Name (Zero redundant connector suffixes) */}
        <div
          className={`min-w-0 leading-none flex items-center gap-1 ${
            isOutput ? 'justify-end' : 'justify-start'
          }`}
        >
          {isOutput && !isCommissionMode && onCrossSheetLink && (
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

          {isOutput && isValidTarget && (
            <span className="text-[7px] px-1 py-0.2 bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 rounded font-semibold">
              VALID
            </span>
          )}

          {isOutput && isBidirectional && (
            <span
              className="font-mono text-[8.5px] font-bold text-cyan-400 shrink-0 leading-none"
              title="Bidirectional I/O port (can send & receive)"
            >
              ↔
            </span>
          )}

          {isPower && <Zap className="w-2.5 h-2.5 text-amber-400 shrink-0" />}

          <span
            className={`font-mono text-[9.5px] truncate transition-colors ${
              isPower
                ? isHovered
                  ? 'text-sky-300 font-bold'
                  : 'text-amber-300 font-semibold group-hover/port:text-sky-300'
                : isHovered
                ? 'text-sky-300 font-semibold'
                : isValidTarget
                ? 'text-emerald-300 font-semibold'
                : 'text-slate-100 group-hover/port:text-sky-300'
            }`}
            title={`${cleanLabel} (${connectorTag} · ${dirLabel})`}
          >
            {cleanLabel}
          </span>

          {!isOutput && isBidirectional && (
            <span
              className="font-mono text-[8.5px] font-bold text-cyan-400 shrink-0 leading-none"
              title="Bidirectional I/O port (can send & receive)"
            >
              ↔
            </span>
          )}

          {!isOutput && isValidTarget && (
            <span className="text-[7px] px-1 py-0.2 bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 rounded font-semibold">
              VALID
            </span>
          )}

          {!isOutput && !isCommissionMode && onCrossSheetLink && (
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
  };

  return (
    <div
      data-device-id={device.id}
      data-device-tag={device.deviceTag || ''}
      data-commission-status={isCommissionMode ? commStatus : undefined}
      style={{
        transform: `translate(${devX}px, ${devY}px)`,
        width: `${layout.deviceWidth}px`,
        height: `${layout.totalHeight}px`,
      }}
      onClick={onSelect}
      className={`absolute select-none rounded-sm bg-surface border-[1.5px] transition-shadow ${
        isCommissionMode ? 'cursor-pointer' : 'cursor-default'
      } overflow-visible ${
        isSelected
          ? 'border-sky-400 ring-2 ring-sky-400/40 shadow-xl shadow-sky-500/10 z-20'
          : isTraced
          ? 'border-emerald-400 ring-2 ring-emerald-400/40 shadow-xl shadow-emerald-500/10 z-15'
          : isCommissionMode
          ? commStatus === 'verified'
            ? 'border-emerald-400/90 shadow-xl shadow-black/50 z-10'
            : commStatus === 'fault'
            ? 'border-rose-500 ring-1 ring-rose-500/40 shadow-xl shadow-black/50 z-10'
            : commStatus === 'configured'
            ? 'border-cyan-400/80 shadow-xl shadow-black/50 z-10'
            : commStatus === 'powered'
            ? 'border-indigo-400/80 shadow-xl shadow-black/50 z-10'
            : commStatus === 'mounted'
            ? 'border-sky-400/80 shadow-xl shadow-black/50 z-10'
            : 'border-slate-500/90 hover:border-slate-300 shadow-xl shadow-black/50 z-10'
          : hasErrors
          ? 'border-rose-500 ring-1 ring-rose-500/40 z-10'
          : 'border-slate-500/90 hover:border-slate-300 shadow-xl shadow-black/50 z-10'
      }`}
    >
      {/* Commissioning Corner Status Strip (never color-only: explicit icon + stage text + S/N & MAC indicators) */}
      {isCommissionMode && (
        <div
          data-testid={`device-commission-strip-${device.id}`}
          className="absolute -top-[18px] right-0 flex items-center gap-1 z-30 pointer-events-none"
        >
          {hasSerialLogged && (
            <span
              className="h-[17px] px-1.5 flex items-center rounded-t-[3px] border border-b-0 border-sky-500/50 bg-[#090d16] font-mono text-[8px] font-bold tracking-wide text-sky-300"
              title={`Serial Logged: ${device.commissioning?.serialNumber}`}
            >
              S/N
            </span>
          )}
          {hasMacLogged && (
            <span
              className="h-[17px] px-1.5 flex items-center rounded-t-[3px] border border-b-0 border-cyan-500/50 bg-[#090d16] font-mono text-[8px] font-bold tracking-wide text-cyan-300"
              title={`MAC Logged: ${device.commissioning?.macAddress}`}
            >
              MAC
            </span>
          )}
          <span
            className={`h-[17px] px-1.5 flex items-center gap-1 rounded-t-[3px] border border-b-0 font-mono text-[8px] font-bold tracking-wider uppercase ${commMeta.bgClass} ${commMeta.textClass} ${commMeta.borderClass}`}
            style={{ backgroundColor: '#090d16' }}
          >
            {commStatus === 'verified' ? (
              <CheckCircle2 className="w-2.5 h-2.5 text-emerald-400 shrink-0" />
            ) : commStatus === 'fault' ? (
              <AlertTriangle className="w-2.5 h-2.5 text-rose-400 shrink-0" />
            ) : (
              <span
                className="w-1.5 h-1.5 rounded-full shrink-0"
                style={{ backgroundColor: commMeta.accentHex }}
              />
            )}
            <span>{commMeta.shortLabel}</span>
          </span>
        </div>
      )}

      {/* 1. STANDARDIZED 3-LINE SCHEMATIC HEADER BAR (EXACT 60px = 3 CAD grid squares) */}
      <div
        onMouseDown={onStartDrag}
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          height: `${HEADER_HEIGHT}px`,
        }}
        className={`px-2.5 py-1 bg-surface-secondary rounded-t-sm border-b-[1.5px] border-slate-600/90 flex flex-col justify-between ${
          isCommissionMode ? 'cursor-pointer' : 'cursor-move'
        } group shrink-0 overflow-hidden`}
      >
        {/* Row 1: Bold Reference Designator + Live Status / 70V Load / Action Buttons */}
        <div className="flex items-center justify-between w-full gap-1.5 min-h-[18px]">
          <div className="flex items-center gap-1.5 min-w-0">
            {!isCommissionMode && (hasErrors || isSimulating || isTraced) && (
              <div
                className={`w-2 h-2 rounded-full shrink-0 ${
                  hasErrors
                    ? 'bg-rose-500'
                    : isSimulating
                    ? 'bg-emerald-400 shadow-[0_0_8px_#34d399]'
                    : 'bg-emerald-400'
                }`}
              />
            )}
            <h4
              className="font-mono text-[12px] font-bold text-slate-50 truncate tracking-wide leading-none"
              title={primaryTag}
            >
              {primaryTag}
            </h4>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {/* Hover actions */}
            <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
              <button
                type="button"
                aria-label={`Trace signal chain for ${primaryTag}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onTraceSignal();
                }}
                title="Trace Signal Chain"
                className="p-0.5 text-slate-400 hover:text-emerald-400 hover:bg-slate-800 rounded"
              >
                <Activity className="w-3 h-3" />
              </button>
              {!isCommissionMode && (
                <button
                  type="button"
                  aria-label={`Edit properties for ${primaryTag}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onEdit();
                  }}
                  title="Edit Properties"
                  className="p-0.5 text-slate-400 hover:text-sky-400 hover:bg-slate-800 rounded"
                >
                  <Edit3 className="w-3 h-3" />
                </button>
              )}
              {!isCommissionMode && (
                <button
                  type="button"
                  aria-label={`Delete ${primaryTag}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onDelete();
                  }}
                  title="Delete Device"
                  className="p-0.5 text-slate-400 hover:text-rose-400 hover:bg-slate-800 rounded"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              )}
            </div>

            {device.rackUnits ? (
              <span className="font-mono text-[8.5px] text-slate-400 tabular-nums shrink-0">
                {device.rackUnits}RU
              </span>
            ) : null}
          </div>
        </div>

        {/* Row 2: Functional Device Name */}
        <div className="w-full min-w-0 flex items-center justify-between gap-1.5">
          <span
            className="text-[10px] font-medium text-slate-200 truncate leading-tight"
            title={functionalTitle}
          >
            {functionalTitle}
          </span>

          {/* Speaker Tap or 70V Amp Load Readout */}
          {isSpeakerDevice(device) ? (() => {
            const currentTap = getSpeakerTapWatts(device);
            const hasDiffRec = recommendedTapWatts !== undefined && recommendedTapWatts !== currentTap;
            return (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenSmartTap?.();
                }}
                className={`font-mono text-[8px] px-1 py-0 rounded font-semibold shrink-0 transition-colors ${
                  is70vOverloaded
                    ? 'bg-amber-500/30 text-amber-200 border border-amber-500/60'
                    : hasDiffRec
                    ? 'bg-sky-500/20 text-sky-200 border border-sky-400/50 hover:bg-sky-500/30'
                    : 'bg-amber-500/15 text-amber-300 border border-amber-500/30 hover:bg-amber-500/30'
                }`}
                title="Open 70V Smart Tap Calculator"
              >
                {hasDiffRec ? `Tap ${currentTap}W->${recommendedTapWatts}W` : `Tap ${currentTap}W`}
              </button>
            );
          })() : !isSpeakerDevice(device) && isAmplifierDevice(device) && amp70vLoadSummary && amp70vLoadSummary.length > 0 ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenSmartTap?.();
              }}
              className={`font-mono text-[8px] px-1 py-0 rounded font-semibold shrink-0 transition-colors ${
                amp70vLoadSummary.some((z) => z.isOverloaded)
                  ? 'bg-amber-500/30 text-amber-200 border border-amber-500/60'
                  : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/30'
              }`}
              title={`70V Output Load: ${amp70vLoadSummary.map((z) => `${z.channelName}: ${z.totalWatts}W / ${z.maxWatts}W (${z.pct}%)`).join(', ')}`}
            >
              70V {amp70vLoadSummary[0].totalWatts}W/{amp70vLoadSummary[0].maxWatts}W
            </button>
          ) : null}
        </div>

        {/* Row 3: Manufacturer · Model · Part Number */}
        <div className="w-full min-w-0">
          <span
            className="block font-mono text-[8.5px] text-slate-400 truncate leading-tight"
            title={modelMeta}
          >
            {modelMeta}
          </span>
        </div>
      </div>

      {/* Subtle center divider line on tall grouped devices for clean I/O column separation */}
      {layout.groupHeaders.length > 0 && (
        <div
          style={{
            position: 'absolute',
            top: `${HEADER_HEIGHT + 8}px`,
            bottom: `${FOOTER_HEIGHT + 8}px`,
            left: '50%',
            width: '1px',
          }}
          className="bg-slate-800/70 pointer-events-none"
        />
      )}

      {/* 2. SECTION GROUP DIVIDERS (clean visual grouping on tall devices) */}
      {layout.groupHeaders.map((grp) => (
        <div
          key={`${grp.side}-${grp.label}-${grp.y}`}
          style={{
            position: 'absolute',
            top: `${grp.y}px`,
            transform: 'translateY(-50%)',
            height: '20px',
            ...(grp.side === 'left' ? { left: '0px' } : { right: '0px' }),
            width: '49%',
          }}
          className={`flex items-center px-2.5 pointer-events-none ${
            grp.side === 'right' ? 'justify-end' : 'justify-start'
          }`}
        >
          <span
            className={`font-mono text-[7.5px] font-bold tracking-[0.08em] text-sky-400/80 border-b border-slate-700/90 pb-0.5 w-full truncate ${
              grp.side === 'right' ? 'text-right' : 'text-left'
            }`}
          >
            {grp.label}
          </span>
        </div>
      ))}

      {/* 3. LEFT COLUMN: SIGNAL INPUT PORTS */}
      {layout.signalInputPositions.map((entry) =>
        entry.isExpanded
          ? renderExpandedEuroblockPort(entry, false)
          : renderCompactPort(entry, false, false)
      )}

      {/* 4. LOWER-LEFT DEDICATED POWER INLET */}
      {layout.powerPortPosition &&
        (layout.powerPortPosition.isExpanded
          ? renderExpandedEuroblockPort(layout.powerPortPosition, false)
          : renderCompactPort(layout.powerPortPosition, false, true))}

      {/* 5. RIGHT COLUMN: OUTPUT & CONTROL PORTS */}
      {layout.outputPositions.map((entry) =>
        entry.isExpanded
          ? renderExpandedEuroblockPort(entry, true)
          : renderCompactPort(entry, true, false)
      )}

      {/* 6. DEVICE INFO FOOTER BAR (EXACT 20px = 1 CAD grid square) */}
      <div
        style={{
          position: 'absolute',
          top: `${layout.footerTop}px`,
          left: 0,
          right: 0,
          height: `${FOOTER_HEIGHT}px`,
        }}
        className="px-2.5 bg-slate-950/95 rounded-b-sm border-t border-slate-700/80 flex items-center justify-between text-[8.5px] text-slate-400 shrink-0 font-mono"
      >
        {/* Physical Location */}
        <div
          className="flex items-center gap-1 min-w-0 pr-1 text-amber-300/90 truncate"
          title={`Device Location: ${device.location || 'Unassigned'}`}
        >
          <MapPin className="w-2.5 h-2.5 text-amber-400 shrink-0" />
          <span className="truncate">{device.location || 'Unassigned'}</span>
        </div>

        {/* Network IP or Host */}
        <div className="flex items-center gap-1.5 shrink-0 ml-auto">
          {device.ipAddress ? (
            <div
              className="flex items-center gap-1 text-emerald-400 truncate tabular-nums"
              title={`IP Address: ${device.ipAddress}`}
            >
              <Globe className="w-2.5 h-2.5 text-emerald-400 shrink-0" />
              <span className="truncate">IP: {device.ipAddress}</span>
            </div>
          ) : device.hostname ? (
            <span className="text-slate-400 truncate" title={`Host: ${device.hostname}`}>
              {device.hostname}
            </span>
          ) : null}
        </div>
      </div>
    </div>
  );
};
