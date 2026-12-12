import React from 'react';
import { CableSymbolVariant, CanvasSymbol } from '../types/cad';
import { ResolvedSymbolGeometry, supportsLeaderLine } from '../utils/cableSymbols';

interface CableSymbolSvgProps {
  symbol: CanvasSymbol;
  geometry: ResolvedSymbolGeometry;
  isSelected: boolean;
  targetSheetNumber?: string;
  onSelect: (e: React.MouseEvent) => void;
  onStartDragBody: (e: React.MouseEvent) => void;
  onStartDragAnchor: (e: React.MouseEvent) => void;
  onNavigateTargetSheet?: (sheetId: string) => void;
}

/**
 * Wraps multi-line text into clean lines for SVG rendering inside CAD text boxes.
 */
function wrapTextLines(text: string, maxCharsPerLine: number): string[] {
  const safeText = text || 'TEXT';
  const paragraphs = safeText.split('\n');
  const lines: string[] = [];

  for (const para of paragraphs) {
    if (para.length <= maxCharsPerLine) {
      lines.push(para);
      continue;
    }
    const words = para.split(/\s+/);
    let current = '';
    for (const word of words) {
      if (!current) {
        current = word;
      } else if ((current + ' ' + word).length <= maxCharsPerLine) {
        current += ' ' + word;
      } else {
        lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
  }

  return lines.length > 0 ? lines : ['TEXT'];
}

export const CableSymbolSvg: React.FC<CableSymbolSvgProps> = ({
  symbol,
  geometry,
  isSelected,
  targetSheetNumber,
  onSelect,
  onStartDragBody,
  onStartDragAnchor,
  onNavigateTargetSheet,
}) => {
  const { anchor, position, isAttached, orientation, resolvedColor } = geometry;
  const strokeColor = isSelected ? '#38bdf8' : resolvedColor;
  const dx = position.x - anchor.x;
  const dy = position.y - anchor.y;
  const hasOffset = Math.hypot(dx, dy) > 8;
  const showLeader = isAttached && hasOffset && supportsLeaderLine(symbol.variant);
  const flipScale = symbol.flipped ? -1 : 1;

  const displaySheetText =
    symbol.category === 'page-ref' && targetSheetNumber
      ? targetSheetNumber
      : symbol.text || 'REF';

  const handleDoubleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (symbol.category === 'page-ref' && symbol.targetSheetId && onNavigateTargetSheet) {
      onNavigateTargetSheet(symbol.targetSheetId);
    }
  };

  const renderAnchorOverlay = () => {
    if (!isAttached) return null;

    // Conduit collar always wraps directly around the cable anchor point
    if (symbol.variant === 'avixa-conduit-callout') {
      const collarRx = orientation === 'vertical' ? 12 : 5.5;
      const collarRy = orientation === 'vertical' ? 5.5 : 12;
      return (
        <g
          transform={`translate(${anchor.x}, ${anchor.y})`}
          className="cursor-ew-resize"
          onMouseDown={onStartDragAnchor}
          onClick={onSelect}
        >
          <circle cx="0" cy="0" r="14" fill="transparent" />
          <ellipse
            cx="0"
            cy="0"
            rx={collarRx}
            ry={collarRy}
            fill="none"
            stroke={strokeColor}
            strokeWidth={isSelected ? '2' : '1.6'}
            strokeDasharray="3, 2"
          />
          <circle
            cx="0"
            cy="0"
            r="3"
            fill="#0b0f19"
            stroke={strokeColor}
            strokeWidth="1.5"
          />
          <title>Drag conduit collar along cable</title>
        </g>
      );
    }

    if (!showLeader) return null;

    return (
      <g
        transform={`translate(${anchor.x}, ${anchor.y})`}
        className="cursor-move"
        onMouseDown={onStartDragAnchor}
        onClick={onSelect}
      >
        <circle cx="0" cy="0" r="11" fill="transparent" />
        <circle
          cx="0"
          cy="0"
          r={isSelected ? '5' : '3.5'}
          fill="#0b0f19"
          stroke={strokeColor}
          strokeWidth="1.8"
        />
        <circle cx="0" cy="0" r="1.6" fill={strokeColor} pointerEvents="none" />
        <title>Drag anchor point along cable</title>
      </g>
    );
  };

  const renderSymbolBody = () => {
    const fontSize = symbol.fontSize || 9;

    // --- 1. TEXT BOXES ---
    if (
      symbol.variant === 'textbox-callout' ||
      symbol.variant === 'textbox-inline' ||
      symbol.variant === 'textbox-note'
    ) {
      const boxWidth = Math.max(
        76,
        symbol.width ||
          Math.min(220, Math.max(symbol.text.length * (fontSize * 0.66) + 22, 110))
      );
      const maxChars = Math.max(10, Math.floor((boxWidth - 16) / (fontSize * 0.62)));
      const lines = wrapTextLines(symbol.text, maxChars);
      const hasSub = Boolean(symbol.subtext && symbol.subtext.trim().length > 0);
      const lineH = fontSize + 4;
      const topPad = hasSub ? 19 : 9;
      const bottomPad = 8;
      const boxHeight = Math.max(26, topPad + lines.length * lineH + bottomPad);
      const borderStyle = symbol.borderStyle || (symbol.variant === 'textbox-note' ? 'dashed' : 'solid');
      const dashArray = borderStyle === 'dashed' ? '4, 3' : undefined;
      const strokeOpacity = borderStyle === 'none' && !isSelected ? 0 : 1;

      return (
        <g>
          {isSelected && (
            <rect
              x={-boxWidth / 2 - 3}
              y={-boxHeight / 2 - 3}
              width={boxWidth + 6}
              height={boxHeight + 6}
              rx="5"
              fill="none"
              stroke="#38bdf8"
              strokeWidth="1.2"
              strokeDasharray="3, 2"
              strokeOpacity="0.8"
            />
          )}
          <rect
            x={-boxWidth / 2}
            y={-boxHeight / 2}
            width={boxWidth}
            height={boxHeight}
            rx="3.5"
            fill="#0b0f19"
            fillOpacity={borderStyle === 'none' ? '0.88' : '0.96'}
            stroke={strokeColor}
            strokeWidth={isSelected ? '1.8' : '1.3'}
            strokeDasharray={dashArray}
            strokeOpacity={strokeOpacity}
          />
          {hasSub && (
            <>
              <rect
                x={-boxWidth / 2 + 1}
                y={-boxHeight / 2 + 1}
                width={boxWidth - 2}
                height="12"
                rx="2.5"
                fill={resolvedColor}
                fillOpacity="0.16"
              />
              <text
                x="0"
                y={-boxHeight / 2 + 9.5}
                textAnchor="middle"
                fill={strokeColor}
                fontSize="7"
                fontFamily="monospace"
                fontWeight="700"
                letterSpacing="0.06em"
              >
                {symbol.subtext!.toUpperCase().slice(0, maxChars + 4)}
              </text>
            </>
          )}
          {lines.map((line, i) => (
            <text
              key={i}
              x="0"
              y={-boxHeight / 2 + topPad + i * lineH + fontSize * 0.78}
              textAnchor="middle"
              fill="#f8fafc"
              fontSize={fontSize}
              fontFamily="monospace"
              fontWeight="600"
            >
              {line}
            </text>
          ))}
        </g>
      );
    }

    // --- 2. AVIXA STANDARD SCHEMATIC SYMBOLS ---
    switch (symbol.variant) {
      case 'avixa-signal-flag': {
        const label = symbol.text || 'HDMI 4K60';
        const sub = symbol.subtext || '';
        const w = Math.max(74, Math.max(label.length, sub.length) * 6.2 + 24);
        const h = sub ? 26 : 18;
        const tip = 9;
        const halfW = w / 2;
        const halfH = h / 2;

        return (
          <g>
            <g transform={`scale(${flipScale}, 1)`}>
              <polygon
                points={`${-halfW},${-halfH} ${halfW - tip},${-halfH} ${halfW},0 ${halfW - tip},${halfH} ${-halfW},${halfH}`}
                fill="#0b0f19"
                stroke={strokeColor}
                strokeWidth={isSelected ? '1.8' : '1.4'}
              />
              {/* Accent vertical bar on tail edge */}
              <line
                x1={-halfW + 3.5}
                y1={-halfH + 3}
                x2={-halfW + 3.5}
                y2={halfH - 3}
                stroke={resolvedColor}
                strokeWidth="2"
              />
            </g>
            <text
              x={flipScale > 0 ? -2 : 2}
              y={sub ? -1.5 : 3}
              textAnchor="middle"
              fill="#f8fafc"
              fontSize="8.5"
              fontFamily="monospace"
              fontWeight="700"
            >
              {label}
            </text>
            {sub && (
              <text
                x={flipScale > 0 ? -2 : 2}
                y="8.5"
                textAnchor="middle"
                fill="#94a3b8"
                fontSize="6.8"
                fontFamily="monospace"
                fontWeight="600"
              >
                {sub}
              </text>
            )}
          </g>
        );
      }

      case 'avixa-conduit-callout': {
        const label = symbol.text || '1" EMT';
        const sub = symbol.subtext || 'CONDUIT';
        const w = Math.max(80, Math.max(label.length, sub.length) * 6.2 + 20);
        const h = sub ? 26 : 18;
        return (
          <g>
            <rect
              x={-w / 2}
              y={-h / 2}
              width={w}
              height={h}
              rx={h / 2}
              fill="#0b0f19"
              stroke={strokeColor}
              strokeWidth={isSelected ? '1.8' : '1.4'}
            />
            <text
              x="0"
              y={sub ? -1.5 : 3}
              textAnchor="middle"
              fill="#f8fafc"
              fontSize="8.5"
              fontFamily="monospace"
              fontWeight="700"
            >
              {label}
            </text>
            {sub && (
              <text
                x="0"
                y="8.5"
                textAnchor="middle"
                fill="#94a3b8"
                fontSize="6.5"
                fontFamily="monospace"
                fontWeight="600"
              >
                {sub}
              </text>
            )}
          </g>
        );
      }

      case 'avixa-shield-ground': {
        const label = symbol.text || 'SHLD GND';
        const isVert = orientation === 'vertical' && isAttached;
        return (
          <g>
            {/* Shield collar wrapping the wire */}
            <ellipse
              cx="0"
              cy="0"
              rx={isVert ? 11 : 5}
              ry={isVert ? 5 : 11}
              fill="#0b0f19"
              fillOpacity="0.4"
              stroke={strokeColor}
              strokeWidth={isSelected ? '2' : '1.5'}
            />
            {/* Ground stem down (or right if vertical wire) */}
            {isVert ? (
              <g>
                <line x1="11" y1="0" x2="24" y2="0" stroke={strokeColor} strokeWidth="1.5" />
                <line x1="24" y1="-8" x2="24" y2="8" stroke={strokeColor} strokeWidth="1.6" />
                <line x1="28" y1="-5" x2="28" y2="5" stroke={strokeColor} strokeWidth="1.5" />
                <line x1="32" y1="-2" x2="32" y2="2" stroke={strokeColor} strokeWidth="1.4" />
                <rect
                  x="36"
                  y="-8"
                  width={Math.max(46, label.length * 5.8 + 10)}
                  height="16"
                  rx="2.5"
                  fill="#0b0f19"
                  stroke={isSelected ? '#38bdf8' : '#334155'}
                  strokeWidth="1"
                />
                <text
                  x={36 + Math.max(46, label.length * 5.8 + 10) / 2}
                  y="3"
                  textAnchor="middle"
                  fill="#e2e8f0"
                  fontSize="7.5"
                  fontFamily="monospace"
                  fontWeight="700"
                >
                  {label}
                </text>
              </g>
            ) : (
              <g>
                <line x1="0" y1="11" x2="0" y2="22" stroke={strokeColor} strokeWidth="1.5" />
                <line x1="-9" y1="22" x2="9" y2="22" stroke={strokeColor} strokeWidth="1.6" />
                <line x1="-6" y1="26" x2="6" y2="26" stroke={strokeColor} strokeWidth="1.5" />
                <line x1="-2.5" y1="30" x2="2.5" y2="30" stroke={strokeColor} strokeWidth="1.4" />
                <rect
                  x={-Math.max(54, label.length * 5.8 + 10) / 2}
                  y="-29"
                  width={Math.max(54, label.length * 5.8 + 10)}
                  height="15"
                  rx="2.5"
                  fill="#0b0f19"
                  stroke={isSelected ? '#38bdf8' : '#334155'}
                  strokeWidth="1"
                />
                <text
                  x="0"
                  y="-19"
                  textAnchor="middle"
                  fill="#e2e8f0"
                  fontSize="7.5"
                  fontFamily="monospace"
                  fontWeight="700"
                >
                  {label}
                </text>
              </g>
            )}
          </g>
        );
      }

      case 'avixa-wall-plate': {
        const label = symbol.text || 'WP-01';
        const sub = symbol.subtext || '';
        const boxW = Math.max(52, Math.max(label.length, sub.length) * 5.8 + 14);
        const boxH = sub ? 24 : 15;
        return (
          <g>
            {/* Vertical architectural wall-plate boundary line */}
            <line
              x1="0"
              y1="-20"
              x2="0"
              y2="20"
              stroke={strokeColor}
              strokeWidth="2.2"
              strokeDasharray="4, 2"
            />
            {/* Top & bottom plate mounting screws / ticks */}
            <rect
              x="-5"
              y="-14"
              width="10"
              height="28"
              rx="2"
              fill="#0b0f19"
              stroke={strokeColor}
              strokeWidth={isSelected ? '1.8' : '1.4'}
            />
            <circle cx="0" cy="-9" r="1.6" fill={strokeColor} />
            <circle cx="0" cy="9" r="1.6" fill={strokeColor} />
            <circle cx="0" cy="0" r="2.8" fill={resolvedColor} />
            {/* Label callout above plate */}
            <rect
              x={-boxW / 2}
              y={-18 - boxH}
              width={boxW}
              height={boxH}
              rx="3"
              fill="#0b0f19"
              stroke={strokeColor}
              strokeWidth={isSelected ? '1.6' : '1.1'}
            />
            <text
              x="0"
              y={sub ? -18 - boxH + 10 : -18 - boxH + 10.5}
              textAnchor="middle"
              fill="#f8fafc"
              fontSize="8"
              fontFamily="monospace"
              fontWeight="700"
            >
              {label}
            </text>
            {sub && (
              <text
                x="0"
                y={-18 - boxH + 19.5}
                textAnchor="middle"
                fill="#94a3b8"
                fontSize="6.4"
                fontFamily="monospace"
              >
                {sub}
              </text>
            )}
          </g>
        );
      }

      case 'avixa-rack-boundary': {
        const label = symbol.text || 'PP-01 / J04';
        const sub = symbol.subtext || '';
        const boxW = Math.max(66, Math.max(label.length, sub.length) * 5.8 + 14);
        const boxH = sub ? 24 : 15;
        return (
          <g>
            {/* Standard AVIXA patch-bay diamond terminal */}
            <polygon
              points="0,-11 11,0 0,11 -11,0"
              fill="#0b0f19"
              stroke={strokeColor}
              strokeWidth={isSelected ? '2' : '1.5'}
            />
            <circle cx="0" cy="0" r="3" fill={resolvedColor} />
            {/* Patch assignment tag */}
            <rect
              x={-boxW / 2}
              y={-15 - boxH}
              width={boxW}
              height={boxH}
              rx="3"
              fill="#0b0f19"
              stroke={strokeColor}
              strokeWidth={isSelected ? '1.6' : '1.1'}
            />
            <text
              x="0"
              y={-15 - boxH + 10}
              textAnchor="middle"
              fill="#f8fafc"
              fontSize="7.8"
              fontFamily="monospace"
              fontWeight="700"
            >
              {label}
            </text>
            {sub && (
              <text
                x="0"
                y={-15 - boxH + 19.5}
                textAnchor="middle"
                fill="#94a3b8"
                fontSize="6.4"
                fontFamily="monospace"
              >
                {sub}
              </text>
            )}
          </g>
        );
      }

      case 'avixa-inline-pad': {
        const label = symbol.text || '-20dB PAD';
        const w = Math.max(58, label.length * 5.8 + 16);
        return (
          <g>
            <rect
              x={-w / 2}
              y="-13"
              width={w}
              height="26"
              rx="3"
              fill="#0b0f19"
              stroke={strokeColor}
              strokeWidth={isSelected ? '1.8' : '1.4'}
            />
            {/* Mini schematic attenuator/resistor zig-zag glyph at top */}
            <path
              d="M -14 -5 L -9 -5 L -7 -8 L -3 -2 L 1 -8 L 5 -2 L 8 -5 L 14 -5"
              fill="none"
              stroke={resolvedColor}
              strokeWidth="1.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <text
              x="0"
              y="8"
              textAnchor="middle"
              fill="#f8fafc"
              fontSize="7.8"
              fontFamily="monospace"
              fontWeight="700"
            >
              {label}
            </text>
          </g>
        );
      }

      case 'avixa-bulkhead': {
        const label = symbol.text || 'BH-01';
        const boxW = Math.max(46, label.length * 5.8 + 12);
        return (
          <g>
            {/* Background mask over cable */}
            <rect x="-12" y="-10" width="24" height="20" fill="#0b0f19" rx="2" />
            {/* Mating chevron coupler symbol (>>|<<) */}
            <polyline
              points="-10,-7 -3,0 -10,7"
              fill="none"
              stroke={strokeColor}
              strokeWidth={isSelected ? '2' : '1.6'}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <line x1="0" y1="-9" x2="0" y2="9" stroke={strokeColor} strokeWidth="1.4" />
            <polyline
              points="10,-7 3,0 10,7"
              fill="none"
              stroke={strokeColor}
              strokeWidth={isSelected ? '2' : '1.6'}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {/* Bulkhead tag above */}
            <rect
              x={-boxW / 2}
              y="-27"
              width={boxW}
              height="14"
              rx="2.5"
              fill="#0b0f19"
              stroke={strokeColor}
              strokeWidth="1"
            />
            <text
              x="0"
              y="-17.5"
              textAnchor="middle"
              fill="#f8fafc"
              fontSize="7.5"
              fontFamily="monospace"
              fontWeight="700"
            >
              {label}
            </text>
          </g>
        );
      }

      case 'avixa-bundle-slash': {
        const label = symbol.text || '2× CAT6A';
        const boxW = Math.max(54, label.length * 5.8 + 12);
        return (
          <g>
            {/* CAD diagonal conductor slash tick */}
            <circle cx="0" cy="0" r="10" fill="transparent" />
            <line
              x1="-7"
              y1="10"
              x2="7"
              y2="-10"
              stroke={strokeColor}
              strokeWidth={isSelected ? '2.4' : '2'}
              strokeLinecap="round"
            />
            <rect
              x={-boxW / 2}
              y="-28"
              width={boxW}
              height="15"
              rx="2.5"
              fill="#0b0f19"
              stroke={strokeColor}
              strokeWidth={isSelected ? '1.6' : '1.1'}
            />
            <text
              x="0"
              y="-18"
              textAnchor="middle"
              fill="#f8fafc"
              fontSize="7.8"
              fontFamily="monospace"
              fontWeight="700"
            >
              {label}
            </text>
          </g>
        );
      }

      // --- 3. PAGE REFERENCE / OFF-PAGE CONNECTOR SYMBOLS ---
      case 'page-ref-out': {
        const zone = symbol.sheetZone ? ` · ${symbol.sheetZone}` : '';
        const textMain = `${displaySheetText}${zone}`;
        const w = Math.max(66, textMain.length * 6.2 + 24);
        const h = 22;
        const tip = 10;
        const halfW = w / 2;
        const halfH = h / 2;

        return (
          <g>
            <g transform={`scale(${flipScale}, 1)`}>
              <polygon
                points={`${-halfW},${-halfH} ${halfW - tip},${-halfH} ${halfW},0 ${halfW - tip},${halfH} ${-halfW},${halfH}`}
                fill="#090d16"
                stroke={strokeColor}
                strokeWidth={isSelected ? '2' : '1.6'}
              />
              {/* Inner direction arrow notch */}
              <polyline
                points={`${halfW - tip - 5},-4 ${halfW - tip - 1},0 ${halfW - tip - 5},4`}
                fill="none"
                stroke="#38bdf8"
                strokeWidth="1.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </g>
            <text
              x={flipScale > 0 ? -5 : 5}
              y="3"
              textAnchor="middle"
              fill="#38bdf8"
              fontSize="8.5"
              fontFamily="monospace"
              fontWeight="700"
            >
              {textMain}
            </text>
            {symbol.subtext && (
              <text
                x="0"
                y={-halfH - 4}
                textAnchor="middle"
                fill="#94a3b8"
                fontSize="6.5"
                fontFamily="monospace"
                fontWeight="600"
              >
                {symbol.subtext}
              </text>
            )}
          </g>
        );
      }

      case 'page-ref-in': {
        const zone = symbol.sheetZone ? ` · ${symbol.sheetZone}` : '';
        const textMain = `${displaySheetText}${zone}`;
        const w = Math.max(66, textMain.length * 6.2 + 24);
        const h = 22;
        const tip = 10;
        const halfW = w / 2;
        const halfH = h / 2;

        return (
          <g>
            <g transform={`scale(${flipScale}, 1)`}>
              <polygon
                points={`${-halfW},${-halfH} ${halfW - tip},${-halfH} ${halfW},0 ${halfW - tip},${halfH} ${-halfW},${halfH} ${-halfW + 6},0`}
                fill="#090d16"
                stroke={strokeColor}
                strokeWidth={isSelected ? '2' : '1.6'}
              />
            </g>
            <text
              x={flipScale > 0 ? -1 : 1}
              y="3"
              textAnchor="middle"
              fill="#38bdf8"
              fontSize="8.5"
              fontFamily="monospace"
              fontWeight="700"
            >
              {textMain}
            </text>
            {symbol.subtext && (
              <text
                x="0"
                y={-halfH - 4}
                textAnchor="middle"
                fill="#94a3b8"
                fontSize="6.5"
                fontFamily="monospace"
                fontWeight="600"
              >
                {symbol.subtext}
              </text>
            )}
          </g>
        );
      }

      case 'page-ref-bi': {
        const zone = symbol.sheetZone ? ` · ${symbol.sheetZone}` : '';
        const textMain = `${displaySheetText}${zone}`;
        const w = Math.max(76, textMain.length * 6.2 + 30);
        const h = 22;
        const tip = 9;
        const halfW = w / 2;
        const halfH = h / 2;

        return (
          <g>
            <polygon
              points={`${-halfW},0 ${-halfW + tip},${-halfH} ${halfW - tip},${-halfH} ${halfW},0 ${halfW - tip},${halfH} ${-halfW + tip},${halfH}`}
              fill="#090d16"
              stroke={strokeColor}
              strokeWidth={isSelected ? '2' : '1.6'}
            />
            <text
              x="0"
              y="3"
              textAnchor="middle"
              fill="#38bdf8"
              fontSize="8.5"
              fontFamily="monospace"
              fontWeight="700"
            >
              {textMain}
            </text>
            {symbol.subtext && (
              <text
                x="0"
                y={-halfH - 4}
                textAnchor="middle"
                fill="#94a3b8"
                fontSize="6.5"
                fontFamily="monospace"
                fontWeight="600"
              >
                {symbol.subtext}
              </text>
            )}
          </g>
        );
      }

      case 'page-ref-detail': {
        const detailId = symbol.subtext || 'D-01';
        const sheetNum = displaySheetText || 'AV-102';
        const r = 19;
        return (
          <g>
            <circle
              cx="0"
              cy="0"
              r={r}
              fill="#090d16"
              stroke={strokeColor}
              strokeWidth={isSelected ? '2' : '1.6'}
            />
            <line x1={-r + 2} y1="0" x2={r - 2} y2="0" stroke={strokeColor} strokeWidth="1.2" />
            <text
              x="0"
              y="-4.5"
              textAnchor="middle"
              fill="#f8fafc"
              fontSize="7.5"
              fontFamily="monospace"
              fontWeight="700"
            >
              {detailId.slice(0, 7)}
            </text>
            <text
              x="0"
              y="10.5"
              textAnchor="middle"
              fill="#38bdf8"
              fontSize="7.5"
              fontFamily="monospace"
              fontWeight="700"
            >
              {sheetNum.slice(0, 7)}
            </text>
          </g>
        );
      }
    }
  };

  return (
    <g
      data-testid={`canvas-symbol-${symbol.id}`}
      data-symbol-variant={symbol.variant}
      data-symbol-attached={isAttached ? 'true' : 'false'}
      className="pointer-events-auto"
    >
      {/* Crisp CAD Leader Line connecting cable anchor to offset symbol */}
      {showLeader && (
        <line
          x1={anchor.x}
          y1={anchor.y}
          x2={position.x}
          y2={position.y}
          stroke={strokeColor}
          strokeWidth={isSelected ? '1.6' : '1.2'}
          strokeDasharray={symbol.variant === 'textbox-note' ? '3, 2' : undefined}
          strokeOpacity="0.9"
          pointerEvents="none"
        />
      )}

      {/* Anchor collar / dot on the cable */}
      {renderAnchorOverlay()}

      {/* Interactive Symbol Body */}
      <g
        transform={`translate(${position.x}, ${position.y})`}
        className="cursor-move"
        onMouseDown={onStartDragBody}
        onClick={onSelect}
        onDoubleClick={handleDoubleClick}
      >
        {renderSymbolBody()}
        <title>
          {symbol.category === 'page-ref' && symbol.targetSheetId
            ? `${displaySheetText} (Drag to reposition · Double-click to jump to sheet)`
            : `${symbol.text} (Click to edit · Drag to reposition)`}
        </title>
      </g>
    </g>
  );
};

/**
 * Compact 36x22 vector preview icon used in the Library Sidebar & Inspector.
 */
export const SymbolPreviewIcon: React.FC<{ variant: CableSymbolVariant; color?: string }> = ({
  variant,
  color = '#38bdf8',
}) => {
  switch (variant) {
    case 'textbox-callout':
      return (
        <svg viewBox="0 0 40 24" className="w-10 h-6 shrink-0" aria-hidden="true">
          <line x1="2" y1="20" x2="38" y2="20" stroke="#475569" strokeWidth="1.5" />
          <circle cx="20" cy="20" r="2.2" fill={color} />
          <line x1="20" y1="18" x2="20" y2="14" stroke={color} strokeWidth="1.2" />
          <rect x="6" y="2" width="28" height="12" rx="2" fill="#0b0f19" stroke={color} strokeWidth="1.3" />
          <line x1="11" y1="8" x2="29" y2="8" stroke="#e2e8f0" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
    case 'textbox-inline':
      return (
        <svg viewBox="0 0 40 24" className="w-10 h-6 shrink-0" aria-hidden="true">
          <line x1="2" y1="12" x2="38" y2="12" stroke="#475569" strokeWidth="1.5" />
          <rect x="7" y="5" width="26" height="14" rx="2" fill="#0b0f19" stroke={color} strokeWidth="1.3" />
          <line x1="12" y1="12" x2="28" y2="12" stroke="#e2e8f0" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
    case 'textbox-note':
      return (
        <svg viewBox="0 0 40 24" className="w-10 h-6 shrink-0" aria-hidden="true">
          <line x1="2" y1="4" x2="38" y2="4" stroke="#475569" strokeWidth="1.5" />
          <circle cx="20" cy="4" r="2" fill={color} />
          <line x1="20" y1="6" x2="20" y2="10" stroke={color} strokeWidth="1.2" strokeDasharray="2,1.5" />
          <rect x="6" y="10" width="28" height="12" rx="2" fill="#0b0f19" stroke={color} strokeWidth="1.3" strokeDasharray="3,2" />
          <line x1="11" y1="16" x2="29" y2="16" stroke="#e2e8f0" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      );
    case 'avixa-signal-flag':
      return (
        <svg viewBox="0 0 40 24" className="w-10 h-6 shrink-0" aria-hidden="true">
          <polygon points="5,5 29,5 35,12 29,19 5,19" fill="#0b0f19" stroke={color} strokeWidth="1.4" />
          <line x1="8.5" y1="8" x2="8.5" y2="16" stroke={color} strokeWidth="1.8" />
          <line x1="13" y1="12" x2="26" y2="12" stroke="#e2e8f0" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      );
    case 'avixa-conduit-callout':
      return (
        <svg viewBox="0 0 40 24" className="w-10 h-6 shrink-0" aria-hidden="true">
          <line x1="2" y1="18" x2="38" y2="18" stroke="#475569" strokeWidth="1.5" />
          <ellipse cx="20" cy="18" rx="3.5" ry="5.5" fill="none" stroke={color} strokeWidth="1.3" />
          <line x1="20" y1="12.5" x2="20" y2="9" stroke={color} strokeWidth="1.2" />
          <rect x="8" y="2" width="24" height="8" rx="4" fill="#0b0f19" stroke={color} strokeWidth="1.2" />
        </svg>
      );
    case 'avixa-shield-ground':
      return (
        <svg viewBox="0 0 40 24" className="w-10 h-6 shrink-0" aria-hidden="true">
          <line x1="2" y1="9" x2="38" y2="9" stroke="#475569" strokeWidth="1.5" />
          <ellipse cx="20" cy="9" rx="3.5" ry="6" fill="none" stroke={color} strokeWidth="1.4" />
          <line x1="20" y1="15" x2="20" y2="19" stroke={color} strokeWidth="1.3" />
          <line x1="14" y1="19" x2="26" y2="19" stroke={color} strokeWidth="1.4" />
          <line x1="16.5" y1="21.5" x2="23.5" y2="21.5" stroke={color} strokeWidth="1.3" />
        </svg>
      );
    case 'avixa-wall-plate':
      return (
        <svg viewBox="0 0 40 24" className="w-10 h-6 shrink-0" aria-hidden="true">
          <line x1="2" y1="12" x2="38" y2="12" stroke="#475569" strokeWidth="1.5" />
          <line x1="20" y1="1" x2="20" y2="23" stroke={color} strokeWidth="1.6" strokeDasharray="3,2" />
          <rect x="16" y="4" width="8" height="16" rx="1.5" fill="#0b0f19" stroke={color} strokeWidth="1.3" />
          <circle cx="20" cy="12" r="2" fill={color} />
        </svg>
      );
    case 'avixa-rack-boundary':
      return (
        <svg viewBox="0 0 40 24" className="w-10 h-6 shrink-0" aria-hidden="true">
          <line x1="2" y1="12" x2="38" y2="12" stroke="#475569" strokeWidth="1.5" />
          <polygon points="20,4 28,12 20,20 12,12" fill="#0b0f19" stroke={color} strokeWidth="1.4" />
          <circle cx="20" cy="12" r="2.2" fill={color} />
        </svg>
      );
    case 'avixa-inline-pad':
      return (
        <svg viewBox="0 0 40 24" className="w-10 h-6 shrink-0" aria-hidden="true">
          <line x1="2" y1="12" x2="38" y2="12" stroke="#475569" strokeWidth="1.5" />
          <rect x="9" y="5" width="22" height="14" rx="2" fill="#0b0f19" stroke={color} strokeWidth="1.3" />
          <path d="M 13 12 L 16 9 L 19 15 L 22 9 L 25 15 L 27 12" fill="none" stroke={color} strokeWidth="1.2" />
        </svg>
      );
    case 'avixa-bulkhead':
      return (
        <svg viewBox="0 0 40 24" className="w-10 h-6 shrink-0" aria-hidden="true">
          <line x1="2" y1="12" x2="38" y2="12" stroke="#475569" strokeWidth="1.5" />
          <rect x="12" y="5" width="16" height="14" fill="#0b0f19" />
          <polyline points="13,7 18,12 13,17" fill="none" stroke={color} strokeWidth="1.5" />
          <line x1="20" y1="5" x2="20" y2="19" stroke={color} strokeWidth="1.3" />
          <polyline points="27,7 22,12 27,17" fill="none" stroke={color} strokeWidth="1.5" />
        </svg>
      );
    case 'avixa-bundle-slash':
      return (
        <svg viewBox="0 0 40 24" className="w-10 h-6 shrink-0" aria-hidden="true">
          <line x1="2" y1="14" x2="38" y2="14" stroke="#475569" strokeWidth="1.6" />
          <line x1="16" y1="20" x2="24" y2="7" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
          <text x="27" y="10" fill="#e2e8f0" fontSize="8" fontFamily="monospace" fontWeight="700">2×</text>
        </svg>
      );
    case 'page-ref-out':
      return (
        <svg viewBox="0 0 40 24" className="w-10 h-6 shrink-0" aria-hidden="true">
          <line x1="2" y1="12" x2="9" y2="12" stroke="#475569" strokeWidth="1.5" />
          <polygon points="8,5 29,5 36,12 29,19 8,19" fill="#090d16" stroke={color} strokeWidth="1.5" />
          <polyline points="25,9 29,12 25,15" fill="none" stroke={color} strokeWidth="1.4" />
        </svg>
      );
    case 'page-ref-in':
      return (
        <svg viewBox="0 0 40 24" className="w-10 h-6 shrink-0" aria-hidden="true">
          <line x1="31" y1="12" x2="38" y2="12" stroke="#475569" strokeWidth="1.5" />
          <polygon points="4,5 26,5 33,12 26,19 4,19 9,12" fill="#090d16" stroke={color} strokeWidth="1.5" />
        </svg>
      );
    case 'page-ref-bi':
      return (
        <svg viewBox="0 0 40 24" className="w-10 h-6 shrink-0" aria-hidden="true">
          <polygon points="4,12 10,5 30,5 36,12 30,19 10,19" fill="#090d16" stroke={color} strokeWidth="1.5" />
        </svg>
      );
    case 'page-ref-detail':
      return (
        <svg viewBox="0 0 40 24" className="w-10 h-6 shrink-0" aria-hidden="true">
          <circle cx="20" cy="12" r="9.5" fill="#090d16" stroke={color} strokeWidth="1.5" />
          <line x1="11.5" y1="12" x2="28.5" y2="12" stroke={color} strokeWidth="1.2" />
        </svg>
      );
  }
};
