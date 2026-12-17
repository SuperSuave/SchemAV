import React, { useMemo } from 'react';
import {
  COLLAR_COLOR_META,
  TerminationDetailSpec,
  TerminationPinSpec,
} from '../data/terminationDetails';
import {
  getRawTerminationSvg,
  prepareTerminationSvg,
} from '../utils/terminationSvgUtils';

interface TerminationDetailSvgProps {
  detail: TerminationDetailSpec;
  cableIdTag?: string;
  theme?: 'dark' | 'blueprint';
  className?: string;
  showTitleBanner?: boolean;
}

interface Palette {
  bg: string;
  frameStroke: string;
  ink: string;
  inkMuted: string;
  dimLine: string;
  housingFill: string;
  housingStroke: string;
  screwFill: string;
  jacketFill: string;
  jacketStroke: string;
  labelFill: string;
  labelStroke: string;
  labelInk: string;
  shieldClearFill: string;
  shieldClearStroke: string;
  bannerBg: string;
  bannerText: string;
}

function getPalette(theme: 'dark' | 'blueprint'): Palette {
  if (theme === 'blueprint') {
    return {
      bg: '#ffffff',
      frameStroke: '#0f172a',
      ink: '#0f172a',
      inkMuted: '#475569',
      dimLine: '#64748b',
      housingFill: '#f1f5f9',
      housingStroke: '#0f172a',
      screwFill: '#e2e8f0',
      jacketFill: '#cbd5e1',
      jacketStroke: '#1e293b',
      labelFill: '#ffffff',
      labelStroke: '#0f172a',
      labelInk: '#0f172a',
      shieldClearFill: 'rgba(148, 163, 184, 0.22)',
      shieldClearStroke: '#475569',
      bannerBg: '#f8fafc',
      bannerText: '#0f172a',
    };
  }
  return {
    bg: '#0b1120',
    frameStroke: '#253349',
    ink: '#f1f5f9',
    inkMuted: '#94a3b8',
    dimLine: '#64748b',
    housingFill: '#141e33',
    housingStroke: '#94a3b8',
    screwFill: '#1e293b',
    jacketFill: '#1e293b',
    jacketStroke: '#64748b',
    labelFill: '#f8fafc',
    labelStroke: '#334155',
    labelInk: '#0f172a',
    shieldClearFill: 'rgba(148, 163, 184, 0.16)',
    shieldClearStroke: '#94a3b8',
    bannerBg: '#0f172a',
    bannerText: '#e2e8f0',
  };
}

function getWireHex(code: string, theme: 'dark' | 'blueprint'): string {
  const c = code.trim().toUpperCase();
  if (c === 'RED') return theme === 'blueprint' ? '#dc2626' : '#f87171';
  if (c === 'BLK') return theme === 'blueprint' ? '#0f172a' : '#cbd5e1';
  if (c === 'WHT') return theme === 'blueprint' ? '#475569' : '#f8fafc';
  if (c === 'GRN') return theme === 'blueprint' ? '#16a34a' : '#4ade80';
  if (c === 'GRN/WHT') return theme === 'blueprint' ? '#22c55e' : '#86efac';
  if (c === 'BLU') return theme === 'blueprint' ? '#2563eb' : '#60a5fa';
  if (c === 'BLU/WHT') return theme === 'blueprint' ? '#3b82f6' : '#93c5fd';
  if (c === 'ORG') return theme === 'blueprint' ? '#ea580c' : '#fb923c';
  if (c === 'ORG/WHT') return theme === 'blueprint' ? '#f97316' : '#fdba74';
  if (c === 'BRN') return theme === 'blueprint' ? '#92400e' : '#d97706';
  if (c === 'BRN/WHT') return theme === 'blueprint' ? '#b45309' : '#f59e0b';
  if (c === 'SH' || c === 'SHIELD') return '#94a3b8';
  return '#64748b';
}

function renderCableJacketWithLabel(
  xStart: number,
  yCenter: number,
  length: number,
  collarHex: string,
  collarStroke: string,
  cableLabel: string,
  p: Palette,
  collarWidth = 18
) {
  const jacketH = 14;
  const labelW = Math.min(82, Math.max(54, length - collarWidth - 26));
  const labelX = xStart + collarWidth + 16;
  const displayTag = cableLabel.length > 13 ? cableLabel.slice(0, 12) + '…' : cableLabel;

  return (
    <g>
      {/* Colored heat shrink collar tubing */}
      <rect
        x={xStart}
        y={yCenter - jacketH / 2 - 1.5}
        width={collarWidth}
        height={jacketH + 3}
        rx={2}
        fill={collarHex}
        stroke={collarStroke}
        strokeWidth={1.1}
      />
      {/* Main cable jacket */}
      <rect
        x={xStart + collarWidth}
        y={yCenter - jacketH / 2}
        width={length - collarWidth}
        height={jacketH}
        rx={1}
        fill={p.jacketFill}
        stroke={p.jacketStroke}
        strokeWidth={1.1}
      />
      {/* Repeating self-laminating wrap label */}
      <rect
        x={labelX}
        y={yCenter - jacketH / 2 - 0.5}
        width={labelW}
        height={jacketH + 1}
        rx={1.5}
        fill={p.labelFill}
        stroke={p.labelStroke}
        strokeWidth={0.9}
      />
      <text
        x={labelX + labelW / 2}
        y={yCenter - 1.5}
        textAnchor="middle"
        fontSize="5.4"
        fontWeight="700"
        fontFamily="JetBrains Mono, monospace"
        fill={p.labelInk}
      >
        {displayTag}
      </text>
      <text
        x={labelX + labelW / 2}
        y={yCenter + 4.8}
        textAnchor="middle"
        fontSize="5.4"
        fontWeight="700"
        fontFamily="JetBrains Mono, monospace"
        fill={p.labelInk}
      >
        {displayTag}
      </text>
    </g>
  );
}

function renderPhoenixDiagram(
  detail: TerminationDetailSpec,
  cableLabel: string,
  p: Palette,
  theme: 'dark' | 'blueprint'
) {
  const pins = detail.pins;
  const count = pins.length;
  const collar = COLLAR_COLOR_META[detail.collarColor];
  const rowH = count >= 5 ? 22 : count === 4 ? 24 : 26;
  const housingH = count * rowH + 8;
  const housingX = 76;
  const housingW = 34;
  const startY = Math.round((168 - housingH) / 2);

  const pinY = (idx: number) => startY + 4 + idx * rowH + rowH / 2;

  // Compute jacket Y centers (1 jacket or 2 jackets for dualCable)
  const jacketX = 238;
  const jacketLen = 148;
  const topGroupIndices = pins
    .map((pin, idx) => ((pin.cableGroup ?? 0) === 0 ? idx : -1))
    .filter((i) => i >= 0);
  const botGroupIndices = pins
    .map((pin, idx) => (pin.cableGroup === 1 ? idx : -1))
    .filter((i) => i >= 0);

  const jacket0Y = detail.dualCable
    ? (pinY(topGroupIndices[0] ?? 0) + pinY(topGroupIndices[Math.min(1, topGroupIndices.length - 1)] ?? 1)) / 2
    : startY + housingH / 2;
  const jacket1Y =
    detail.dualCable && botGroupIndices.length > 0
      ? (pinY(botGroupIndices[0]) + pinY(botGroupIndices[botGroupIndices.length - 1])) / 2
      : jacket0Y;

  // Group brackets on left (e.g. R / L or 1 / 2)
  const groupBrackets: { label: string; y1: number; y2: number }[] = [];
  let gIdx = 0;
  while (gIdx < count) {
    const gl = pins[gIdx].groupLabel;
    if (gl) {
      let end = gIdx;
      while (end + 1 < count && pins[end + 1].groupLabel === gl) end++;
      groupBrackets.push({ label: gl, y1: pinY(gIdx) - 7, y2: pinY(end) + 7 });
      gIdx = end + 1;
    } else {
      gIdx++;
    }
  }

  return (
    <g>
      {/* Left Group Brackets (R / L or 1 / 2) */}
      {groupBrackets.map((gb, i) => (
        <g key={`gb-${i}`}>
          <path
            d={`M 38 ${gb.y1} L 31 ${gb.y1} L 31 ${gb.y2} L 38 ${gb.y2}`}
            fill="none"
            stroke={p.inkMuted}
            strokeWidth={1.1}
          />
          <text
            x={23}
            y={(gb.y1 + gb.y2) / 2 + 3.5}
            textAnchor="middle"
            fontSize="10"
            fontWeight="700"
            fontFamily="JetBrains Mono, monospace"
            fill={p.ink}
          >
            {gb.label}
          </text>
        </g>
      ))}

      {/* Euroblock / Phoenix Captive-Screw Housing */}
      <rect
        x={housingX}
        y={startY}
        width={housingW}
        height={housingH}
        rx={3}
        fill={p.housingFill}
        stroke={p.housingStroke}
        strokeWidth={1.5}
      />

      {/* Individual Terminal Slots, Screw Heads & Conductors */}
      {pins.map((pin: TerminationPinSpec, idx: number) => {
        const y = pinY(idx);
        const wireHex = getWireHex(pin.wireColor, theme);
        const targetJacketY = detail.dualCable && pin.cableGroup === 1 ? jacket1Y : jacket0Y;

        return (
          <g key={`pin-${idx}`}>
            {/* Terminal label left of housing */}
            <text
              x={housingX - 7}
              y={y + 3.5}
              textAnchor="end"
              fontSize={pin.terminal.length > 3 ? '7.5' : '9.5'}
              fontWeight="700"
              fontFamily="JetBrains Mono, monospace"
              fill={p.ink}
            >
              {pin.terminal}
            </text>

            {/* Screw head circle + slot */}
            <circle
              cx={housingX + 15}
              cy={y}
              r={6.5}
              fill={p.screwFill}
              stroke={p.housingStroke}
              strokeWidth={1.1}
            />
            <line
              x1={housingX + 15}
              y1={y - 5.5}
              x2={housingX + 15}
              y2={y + 5.5}
              stroke={p.housingStroke}
              strokeWidth={1}
              transform={`rotate(${idx % 2 === 0 ? -18 : 22} ${housingX + 15} ${y})`}
            />

            {/* Terminal cage entry notch */}
            <rect
              x={housingX + housingW - 6}
              y={y - 4.5}
              width={6}
              height={9}
              fill={p.bg}
              stroke={p.housingStroke}
              strokeWidth={0.9}
            />

            {/* Jumper loop for unbalanced inputs (104, 106, 125) */}
            {typeof pin.jumperToIndex === 'number' ? (
              <g>
                <path
                  d={`M ${housingX + housingW} ${y} C ${housingX + housingW + 28} ${y}, ${
                    housingX + housingW + 28
                  } ${pinY(pin.jumperToIndex)}, ${housingX + housingW} ${pinY(pin.jumperToIndex)}`}
                  fill="none"
                  stroke={wireHex}
                  strokeWidth={2}
                  strokeDasharray="4 2"
                />
                <text
                  x={housingX + housingW + 30}
                  y={(y + pinY(pin.jumperToIndex)) / 2 + 2.5}
                  fontSize="6.5"
                  fontWeight="600"
                  fontFamily="JetBrains Mono, monospace"
                  fill={p.inkMuted}
                >
                  SHIELD JUMPER
                </text>
              </g>
            ) : pin.isNc ? (
              <g>
                <text
                  x={housingX + housingW + 8}
                  y={y + 3}
                  fontSize="7.5"
                  fontWeight="700"
                  fontFamily="JetBrains Mono, monospace"
                  fill={p.inkMuted}
                >
                  N/C
                </text>
                {pin.liftedShield && (
                  <g>
                    {/* Lifted shield folded back onto jacket with wire tie */}
                    <path
                      d={`M ${jacketX} ${targetJacketY - 3} Q ${jacketX - 18} ${
                        targetJacketY - 12
                      } ${jacketX + 12} ${targetJacketY - 12} L ${jacketX + 42} ${targetJacketY - 12}`}
                      fill="none"
                      stroke="#94a3b8"
                      strokeWidth={1.8}
                      strokeDasharray="3 2"
                    />
                    {/* Wire tie strap */}
                    <rect
                      x={jacketX + 26}
                      y={targetJacketY - 14.5}
                      width={3.5}
                      height={22}
                      rx={1}
                      fill="#f59e0b"
                    />
                    <text
                      x={jacketX + 35}
                      y={targetJacketY - 16}
                      fontSize="6.2"
                      fontWeight="700"
                      fontFamily="JetBrains Mono, monospace"
                      fill="#fbbf24"
                    >
                      SHIELD LIFTED · WIRE TIE
                    </text>
                  </g>
                )}
              </g>
            ) : (
              <g>
                {/* Clear heat shrink sleeve on shield/drain */}
                {pin.isShield && (
                  <rect
                    x={housingX + housingW + 3}
                    y={y - 3.5}
                    width={40}
                    height={7}
                    rx={2}
                    fill={p.shieldClearFill}
                    stroke={p.shieldClearStroke}
                    strokeWidth={0.7}
                  />
                )}
                {/* Insulated conductor path from terminal into collar */}
                <path
                  d={`M ${housingX + housingW} ${y} C ${housingX + housingW + 58} ${y}, ${
                    jacketX - 46
                  } ${targetJacketY}, ${jacketX} ${targetJacketY}`}
                  fill="none"
                  stroke={wireHex}
                  strokeWidth={pin.isShield ? 2 : 2.6}
                  strokeDasharray={pin.isShield ? '5 2.5' : undefined}
                  strokeLinecap="round"
                />
                {/* Second shield wire into shared G on dual-cable 109 */}
                {detail.dualCable && pin.isShield && detail.shieldMode === 'tied' && (
                  <path
                    d={`M ${housingX + housingW} ${y} C ${housingX + housingW + 58} ${y}, ${
                      jacketX - 46
                    } ${jacket1Y}, ${jacketX} ${jacket1Y}`}
                    fill="none"
                    stroke={wireHex}
                    strokeWidth={1.8}
                    strokeDasharray="5 2.5"
                    strokeLinecap="round"
                  />
                )}
                {/* Wire color label */}
                <text
                  x={housingX + housingW + 10}
                  y={y - 4.5}
                  fontSize="6.8"
                  fontWeight="700"
                  fontFamily="JetBrains Mono, monospace"
                  fill={wireHex}
                >
                  {pin.wireLabel}
                </text>
              </g>
            )}
          </g>
        );
      })}

      {/* Jacket(s), Collar Tubing, and Repeating Cable ID Label */}
      {renderCableJacketWithLabel(
        jacketX,
        jacket0Y,
        jacketLen,
        collar.hex,
        collar.strokeHex,
        cableLabel,
        p
      )}
      {detail.dualCable &&
        renderCableJacketWithLabel(
          jacketX,
          jacket1Y,
          jacketLen,
          collar.hex,
          collar.strokeHex,
          cableLabel,
          p
        )}

      {/* Dimension & Collar Callouts */}
      <g fontFamily="JetBrains Mono, monospace" fontSize="6.3" fill={p.inkMuted}>
        {/* 3/16" clear shrink / strip length callout */}
        {detail.stripSpecs.clearShrink && (
          <>
            <line
              x1={housingX + housingW}
              y1={startY + housingH + 8}
              x2={housingX + housingW + 24}
              y2={startY + housingH + 8}
              stroke={p.dimLine}
              strokeWidth={0.8}
            />
            <line
              x1={housingX + housingW}
              y1={startY + housingH + 4}
              x2={housingX + housingW}
              y2={startY + housingH + 11}
              stroke={p.dimLine}
              strokeWidth={0.8}
            />
            <line
              x1={housingX + housingW + 24}
              y1={startY + housingH + 4}
              x2={housingX + housingW + 24}
              y2={startY + housingH + 11}
              stroke={p.dimLine}
              strokeWidth={0.8}
            />
            <text x={housingX + housingW + 12} y={startY + housingH + 18} textAnchor="middle">
              {detail.stripSpecs.clearShrink}
            </text>
          </>
        )}

        {/* 1/4" collar tubing label above jacket */}
        <line
          x1={jacketX + 9}
          y1={jacket0Y - 10}
          x2={jacketX + 18}
          y2={20}
          stroke={p.dimLine}
          strokeWidth={0.8}
        />
        <text x={jacketX + 22} y={18} fontWeight="700" fill={collar.strokeHex}>
          {detail.stripSpecs.collarLength} {collar.shortLabel.toUpperCase()}
        </text>

        {/* Special eBUS drain tie callout (128) */}
        {detail.id === '128' && (
          <text x={housingX + housingW + 10} y={18} fontWeight="700" fill="#fbbf24">
            TIE DRAIN WIRES TO GROUND (G)
          </text>
        )}
      </g>
    </g>
  );
}

function renderJackDiagram(
  detail: TerminationDetailSpec,
  cableLabel: string,
  p: Palette,
  theme: 'dark' | 'blueprint'
) {
  const collar = COLLAR_COLOR_META[detail.collarColor];
  const isTrs = detail.geometry === 'trs';
  const isRca = detail.geometry === 'rca';
  const isLifted = detail.shieldMode === 'lifted';
  const cy = 96;
  const redHex = getWireHex('RED', theme);
  const blkHex = getWireHex('BLK', theme);
  const shHex = getWireHex('SH', theme);

  return (
    <g>
      {/* Plug Tip / Ring / Sleeve Profile */}
      {isRca ? (
        <g>
          {/* RCA Pin + Skirt */}
          <rect x={28} y={cy - 4} width={28} height={8} rx={3} fill={p.screwFill} stroke={p.housingStroke} strokeWidth={1.3} />
          <rect x={44} y={cy - 14} width={28} height={28} rx={2} fill={p.housingFill} stroke={p.housingStroke} strokeWidth={1.4} />
          <rect x={72} y={cy - 11} width={62} height={22} rx={2} fill={p.housingFill} stroke={p.housingStroke} strokeWidth={1.3} />
        </g>
      ) : (
        <g>
          {/* TRS / TS Shaft */}
          <path
            d={`M 24 ${cy} L 34 ${cy - 6} L 46 ${cy - 6} L 46 ${cy + 6} L 34 ${cy + 6} Z`}
            fill={p.screwFill}
            stroke={p.housingStroke}
            strokeWidth={1.3}
          />
          {/* Black insulator band 1 (Tip) */}
          <rect x={46} y={cy - 6} width={4} height={12} fill="#0f172a" />
          {/* Ring (TRS) or Sleeve continuation (TS) */}
          <rect
            x={50}
            y={cy - 6}
            width={isTrs ? 18 : 34}
            height={12}
            fill={p.screwFill}
            stroke={p.housingStroke}
            strokeWidth={1.2}
          />
          {isTrs && (
            <>
              <rect x={68} y={cy - 6} width={4} height={12} fill="#0f172a" />
              <rect x={72} y={cy - 6} width={16} height={12} fill={p.screwFill} stroke={p.housingStroke} strokeWidth={1.2} />
            </>
          )}
          {/* Knurled Shoulder & Solder Barrel */}
          <rect x={88} y={cy - 13} width={16} height={26} rx={1.5} fill={p.housingFill} stroke={p.housingStroke} strokeWidth={1.3} />
          <rect x={104} y={cy - 11} width={42} height={22} rx={1.5} fill={p.housingFill} stroke={p.housingStroke} strokeWidth={1.2} />
        </g>
      )}

      {/* Solder Lugs inside barrel */}
      {/* Tip Lug (RED) */}
      <circle cx={116} cy={cy - 6} r={3} fill={redHex} />
      <path
        d={`M 116 ${cy - 6} C 168 ${cy - 6}, 190 ${cy - 3}, 236 ${cy - 2}`}
        fill="none"
        stroke={redHex}
        strokeWidth={2.5}
      />
      <text x={116} y={cy - 26} textAnchor="middle" fontSize="6.8" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill={redHex}>
        RED (TIP)
      </text>
      <line x1={116} y1={cy - 22} x2={116} y2={cy - 9} stroke={p.dimLine} strokeWidth={0.8} />

      {/* Ring Lug (BLACK) on TRS */}
      {isTrs && (
        <>
          <circle cx={130} cy={cy + 2} r={3} fill={blkHex} />
          <path
            d={`M 130 ${cy + 2} C 174 ${cy + 2}, 195 ${cy + 1}, 236 ${cy + 1}`}
            fill="none"
            stroke={blkHex}
            strokeWidth={2.3}
          />
          <text x={132} y={cy + 36} textAnchor="middle" fontSize="6.8" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill={blkHex}>
            BLACK (RING)
          </text>
          <line x1={130} y1={cy + 6} x2={130} y2={cy + 27} stroke={p.dimLine} strokeWidth={0.8} />
        </>
      )}

      {/* Sleeve / Shield Lug */}
      {!isLifted ? (
        <>
          <circle cx={142} cy={cy + 8} r={3} fill={shHex} />
          <path
            d={`M 142 ${cy + 8} C 176 ${cy + 10}, 198 ${cy + 5}, 236 ${cy + 4}`}
            fill="none"
            stroke={shHex}
            strokeWidth={2}
            strokeDasharray="4 2"
          />
          <text x={196} y={cy + 26} textAnchor="middle" fontSize="6.5" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill={shHex}>
            SHIELD (SLEEVE)
          </text>
        </>
      ) : (
        <g>
          <path
            d={`M 236 ${cy + 5} L 204 ${cy + 15}`}
            fill="none"
            stroke="#fbbf24"
            strokeWidth={1.8}
            strokeDasharray="3 2"
          />
          <text x={202} y={cy + 28} textAnchor="middle" fontSize="6.4" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#fbbf24">
            SHIELD LIFTED (INSULATE)
          </text>
        </g>
      )}

      {/* Jacket + Collar + Cable ID Label */}
      {renderCableJacketWithLabel(236, cy, 150, collar.hex, collar.strokeHex, cableLabel, p)}

      {/* Collar callout */}
      <line x1={245} y1={cy - 9} x2={256} y2={30} stroke={p.dimLine} strokeWidth={0.8} />
      <text x={260} y={28} fontSize="6.3" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill={collar.strokeHex}>
        {detail.stripSpecs.collarLength} {collar.shortLabel.toUpperCase()}
      </text>
    </g>
  );
}

function renderXlrDiagram(
  detail: TerminationDetailSpec,
  cableLabel: string,
  p: Palette,
  theme: 'dark' | 'blueprint'
) {
  const collar = COLLAR_COLOR_META[detail.collarColor];
  const isMale = detail.geometry === 'xlr-m';
  const isLifted = detail.shieldMode === 'lifted';
  const cy = 94;
  const redHex = getWireHex('RED', theme);
  const blkHex = getWireHex('BLK', theme);
  const shHex = getWireHex('SH', theme);

  // Pin face center
  const fx = 58;
  const fy = cy;
  // Male front view: Pin 2 left, Pin 1 right, Pin 3 bottom. Female front view: Pin 1 left, Pin 2 right, Pin 3 bottom.
  const pin1Pos = isMale ? { x: fx + 11, y: fy - 5 } : { x: fx - 11, y: fy - 5 };
  const pin2Pos = isMale ? { x: fx - 11, y: fy - 5 } : { x: fx + 11, y: fy - 5 };
  const pin3Pos = { x: fx, y: fy + 11 };

  return (
    <g>
      {/* XLR Front Pin Face Circle */}
      <circle cx={fx} cy={fy} r={24} fill={p.housingFill} stroke={p.housingStroke} strokeWidth={1.6} />
      <circle cx={fx} cy={fy} r={19} fill="none" stroke={p.dimLine} strokeWidth={0.9} />
      <text x={fx} y={fy - 30} textAnchor="middle" fontSize="6.5" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill={p.inkMuted}>
        {isMale ? 'MALE FRONT' : 'FEMALE FRONT'}
      </text>

      {/* Pin 1, 2, 3 Sockets/Pins */}
      {[
        { num: '1', pos: pin1Pos, color: isLifted ? '#64748b' : shHex },
        { num: '2', pos: pin2Pos, color: redHex },
        { num: '3', pos: pin3Pos, color: blkHex },
      ].map((pin) => (
        <g key={pin.num}>
          <circle
            cx={pin.pos.x}
            cy={pin.pos.y}
            r={4.5}
            fill={isMale ? pin.color : p.bg}
            stroke={pin.color}
            strokeWidth={1.4}
          />
          <text
            x={pin.pos.x}
            y={pin.pos.y + 2.5}
            textAnchor="middle"
            fontSize="6.5"
            fontWeight="700"
            fontFamily="JetBrains Mono, monospace"
            fill={isMale ? '#0f172a' : p.ink}
          >
            {pin.num}
          </text>
        </g>
      ))}

      {/* Cutaway XLR Solder Cup Barrel */}
      <rect x={108} y={cy - 18} width={44} height={36} rx={3} fill={p.housingFill} stroke={p.housingStroke} strokeWidth={1.4} />
      <text x={130} y={cy - 24} textAnchor="middle" fontSize="6.2" fontFamily="JetBrains Mono, monospace" fill={p.inkMuted}>
        SOLDER CUPS
      </text>

      {/* Pin 2 RED */}
      <circle cx={142} cy={cy - 10} r={3} fill={redHex} />
      <path d={`M 142 ${cy - 10} C 180 ${cy - 10}, 200 ${cy - 4}, 238 ${cy - 3}`} fill="none" stroke={redHex} strokeWidth={2.4} />
      <text x={182} y={cy - 18} textAnchor="middle" fontSize="6.5" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill={redHex}>
        RED (PIN 2)
      </text>

      {/* Pin 3 BLACK */}
      <circle cx={142} cy={cy + 10} r={3} fill={blkHex} />
      <path d={`M 142 ${cy + 10} C 180 ${cy + 10}, 200 ${cy + 4}, 238 ${cy + 3}`} fill="none" stroke={blkHex} strokeWidth={2.3} />
      <text x={182} y={cy + 24} textAnchor="middle" fontSize="6.5" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill={blkHex}>
        BLACK (PIN 3)
      </text>

      {/* Pin 1 SHIELD (Tied or Leave Loose) */}
      <circle cx={142} cy={cy} r={3} fill={isLifted ? 'none' : shHex} stroke={shHex} strokeWidth={1.2} />
      {!isLifted ? (
        <>
          <path d={`M 142 ${cy} L 238 ${cy}`} fill="none" stroke={shHex} strokeWidth={2} strokeDasharray="4 2" />
          <text x={190} y={cy - 4} textAnchor="middle" fontSize="6" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill={shHex}>
            SHIELD (PIN 1)
          </text>
        </>
      ) : (
        <>
          <path d={`M 238 ${cy} L 194 ${cy}`} fill="none" stroke="#fbbf24" strokeWidth={1.8} strokeDasharray="3 2" />
          <rect x={188} y={cy - 3} width={12} height={6} rx={2} fill={p.shieldClearFill} stroke="#fbbf24" strokeWidth={0.9} />
          <text x={188} y={cy + 38} textAnchor="middle" fontSize="6.2" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#fbbf24">
            PIN 1 SHIELD: LEAVE LOOSE IN CONNECTOR
          </text>
        </>
      )}

      {/* Jacket + Collar + Cable ID Label */}
      {renderCableJacketWithLabel(238, cy, 148, collar.hex, collar.strokeHex, cableLabel, p)}

      <line x1={247} y1={cy - 10} x2={258} y2={26} stroke={p.dimLine} strokeWidth={0.8} />
      <text x={262} y={24} fontSize="6.3" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill={collar.strokeHex}>
        {detail.stripSpecs.collarLength} {collar.shortLabel.toUpperCase()}
      </text>
    </g>
  );
}

function renderDb9Diagram(
  detail: TerminationDetailSpec,
  cableLabel: string,
  p: Palette,
  theme: 'dark' | 'blueprint'
) {
  const collar = COLLAR_COLOR_META[detail.collarColor];
  const cy = 94;
  const redHex = getWireHex('RED', theme);
  const blkHex = getWireHex('BLK', theme);
  const shHex = getWireHex('SH', theme);

  const renderFace = (cx: number, title: string, reverse: boolean) => {
    const topNums = reverse ? [5, 4, 3, 2, 1] : [1, 2, 3, 4, 5];
    const botNums = reverse ? [9, 8, 7, 6] : [6, 7, 8, 9];
    return (
      <g>
        <text x={cx} y={cy - 30} textAnchor="middle" fontSize="6.2" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill={p.inkMuted}>
          {title}
        </text>
        <path
          d={`M ${cx - 26} ${cy - 22} L ${cx + 26} ${cy - 22} L ${cx + 22} ${cy + 22} L ${cx - 22} ${cy + 22} Z`}
          fill={p.housingFill}
          stroke={p.housingStroke}
          strokeWidth={1.3}
        />
        {topNums.map((n, i) => {
          const px = cx - 18 + i * 9;
          const py = cy - 8;
          const color = n === 2 ? redHex : n === 3 ? blkHex : n === 5 ? shHex : p.dimLine;
          return (
            <g key={`t-${n}`}>
              <circle cx={px} cy={py} r={3} fill={n === 2 || n === 3 || n === 5 ? color : p.bg} stroke={color} strokeWidth={1} />
              <text x={px} y={py - 5} textAnchor="middle" fontSize="5.2" fontFamily="JetBrains Mono, monospace" fill={p.ink}>
                {n}
              </text>
            </g>
          );
        })}
        {botNums.map((n, i) => {
          const px = cx - 13.5 + i * 9;
          const py = cy + 9;
          return (
            <g key={`b-${n}`}>
              <circle cx={px} cy={py} r={2.8} fill={p.bg} stroke={p.dimLine} strokeWidth={0.9} />
              <text x={px} y={py + 9.5} textAnchor="middle" fontSize="5.2" fontFamily="JetBrains Mono, monospace" fill={p.inkMuted}>
                {n}
              </text>
            </g>
          );
        })}
      </g>
    );
  };

  return (
    <g>
      {renderFace(46, 'MALE FRONT', false)}
      {renderFace(110, 'FEMALE FRONT', true)}

      {/* Breakout wiring into jacket */}
      <g fontFamily="JetBrains Mono, monospace" fontSize="6.5" fontWeight="700">
        {/* RX Pin 2 RED */}
        <path d={`M 148 ${cy - 18} C 188 ${cy - 18}, 206 ${cy - 4}, 238 ${cy - 3}`} fill="none" stroke={redHex} strokeWidth={2.3} />
        <text x={150} y={cy - 22} fill={redHex}>RX (PIN 2) RED</text>

        {/* TX Pin 3 BLACK */}
        <path d={`M 148 ${cy} L 238 ${cy}`} fill="none" stroke={blkHex} strokeWidth={2.2} />
        <text x={150} y={cy - 4} fill={blkHex}>TX (PIN 3) BLACK</text>

        {/* GND Pin 5 SHIELD */}
        <path d={`M 148 ${cy + 18} C 188 ${cy + 18}, 206 ${cy + 4}, 238 ${cy + 3}`} fill="none" stroke={shHex} strokeWidth={2} strokeDasharray="4 2" />
        <text x={150} y={cy + 30} fill={shHex}>GND (PIN 5) SHIELD</text>
      </g>

      {renderCableJacketWithLabel(238, cy, 148, collar.hex, collar.strokeHex, cableLabel, p)}
      <line x1={247} y1={cy - 10} x2={258} y2={24} stroke={p.dimLine} strokeWidth={0.8} />
      <text x={262} y={22} fontSize="6.3" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill={collar.strokeHex}>
        {detail.stripSpecs.collarLength} {collar.shortLabel.toUpperCase()}
      </text>
    </g>
  );
}

function renderRj45Diagram(
  detail: TerminationDetailSpec,
  cableLabel: string,
  p: Palette,
  theme: 'dark' | 'blueprint'
) {
  const isKeystone = detail.geometry === 'rj45-keystone';
  const isShielded = Boolean(detail.isShieldedRj45);
  const collar = COLLAR_COLOR_META[detail.collarColor];
  const cy = 88;
  const pins = detail.pins;

  return (
    <g>
      {/* Left: T568B 8-Pin Color Table */}
      <g fontFamily="JetBrains Mono, monospace" fontSize="6.4" fontWeight="700">
        <text x={14} y={24} fontSize="6.5" fill={p.inkMuted}>
          {isKeystone ? 'T568B KEYSTONE ORDER' : 'T568B (VIEW FROM BOTTOM)'}
        </text>
        {pins.map((pin, idx) => {
          const y = 37 + idx * 14.5;
          const hex = getWireHex(pin.wireColor, theme);
          const isStriped = pin.wireColor.includes('/');
          return (
            <g key={pin.terminal}>
              <rect
                x={14}
                y={y - 6}
                width={10}
                height={7}
                rx={1.5}
                fill={hex}
                stroke={isStriped ? '#ffffff' : 'none'}
                strokeWidth={isStriped ? 0.9 : 0}
                strokeDasharray={isStriped ? '2 1.5' : undefined}
              />
              <text x={28} y={y} fill={p.ink}>
                {pin.wireLabel}
              </text>
            </g>
          );
        })}
      </g>

      {/* Connector Body (RJ45 Plug vs Keystone Jack) */}
      {isKeystone ? (
        <g>
          <rect
            x={142}
            y={cy - 28}
            width={58}
            height={56}
            rx={3}
            fill={p.housingFill}
            stroke={isShielded ? '#38bdf8' : p.housingStroke}
            strokeWidth={isShielded ? 1.8 : 1.4}
          />
          {/* IDC punch-down slots */}
          {[0, 1, 2, 3].map((slot) => (
            <g key={slot}>
              <rect x={150 + slot * 11} y={cy - 22} width={6} height={14} rx={1} fill={p.screwFill} stroke={p.housingStroke} strokeWidth={0.8} />
              <rect x={150 + slot * 11} y={cy + 8} width={6} height={14} rx={1} fill={p.screwFill} stroke={p.housingStroke} strokeWidth={0.8} />
            </g>
          ))}
          <text x={171} y={cy + 3} textAnchor="middle" fontSize="6.2" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill={p.inkMuted}>
            IDC 568B
          </text>
          {isShielded && (
            <>
              {/* Folded braid + metal grounding tie */}
              <rect x={200} y={cy - 11} width={18} height={22} rx={1.5} fill="#475569" stroke="#38bdf8" strokeWidth={1.1} />
              <text x={209} y={cy - 20} textAnchor="middle" fontSize="5.8" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#38bdf8">
                BRAID + TIE
              </text>
              <text x={144} y={148} fontSize="6" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#fbbf24">
                FOLD BRAID OVER JACKET · REMOVE FOIL · TRIM AT TIE
              </text>
            </>
          )}
        </g>
      ) : (
        <g>
          {/* RJ45 Modular Plug Body */}
          <rect
            x={142}
            y={cy - 24}
            width={62}
            height={48}
            rx={3}
            fill={p.housingFill}
            stroke={isShielded ? '#38bdf8' : p.housingStroke}
            strokeWidth={isShielded ? 1.8 : 1.4}
          />
          {/* 8 Gold Contact Blades */}
          {pins.map((pin, idx) => (
            <rect
              key={`blade-${pin.terminal}`}
              x={145}
              y={cy - 20 + idx * 5.2}
              width={14}
              height={3.2}
              rx={0.5}
              fill="#eab308"
            />
          ))}
          {/* Guide bar dashed line */}
          <line x1={168} y1={cy - 22} x2={168} y2={cy + 22} stroke={p.dimLine} strokeWidth={1} strokeDasharray="3 2" />
          {/* 8 Color Conductors entering plug */}
          {pins.map((pin, idx) => {
            const y = cy - 18.4 + idx * 5.2;
            return (
              <line
                key={`w-${pin.terminal}`}
                x1={159}
                y1={y}
                x2={204}
                y2={cy + (idx - 3.5) * 1.8}
                stroke={getWireHex(pin.wireColor, theme)}
                strokeWidth={1.6}
              />
            );
          })}
          {/* Shielded XTP/DTP Crimp Wing & Folded Drain */}
          {isShielded && (
            <>
              <rect x={204} y={cy - 13} width={16} height={26} rx={1.5} fill="#334155" stroke="#38bdf8" strokeWidth={1.2} />
              <path d={`M 216 ${cy - 10} L 208 ${cy - 18} L 194 ${cy - 18}`} fill="none" stroke="#fbbf24" strokeWidth={1.6} strokeDasharray="3 1.5" />
              <text x={144} y={144} fontSize="6" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#fbbf24">
                FOLD BACK DRAIN · CRIMP WING TIPS OVER DRAIN
              </text>
            </>
          )}
          <text x={144} y={156} fontSize="6" fontFamily="JetBrains Mono, monospace" fill={p.inkMuted}>
            JACKET ENDS INSIDE CONNECTOR ({detail.stripSpecs.jacketStrip}) · 3:1 STRAIN RELIEF
          </text>
        </g>
      )}

      {/* Cable Jacket + 3:1 Heat Shrink Strain Relief + Live Repeating Label */}
      {renderCableJacketWithLabel(
        isShielded ? 220 : 204,
        cy,
        isShielded ? 166 : 182,
        collar.hex,
        collar.strokeHex,
        cableLabel,
        p,
        24
      )}

      <text x={242} y={26} fontSize="6.2" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill={p.inkMuted}>
        {detail.stripSpecs.labelOffset} SELF-LAMINATING LABEL
      </text>
    </g>
  );
}

export const TerminationDetailSvg: React.FC<TerminationDetailSvgProps> = ({
  detail,
  cableIdTag,
  theme = 'dark',
  className = '',
  showTitleBanner = true,
}) => {
  const rawCuratedSvg = getRawTerminationSvg(detail.id);
  const preparedCuratedSvg = useMemo(() => {
    if (!rawCuratedSvg) return null;
    return prepareTerminationSvg(rawCuratedSvg, {
      detailId: detail.id,
      cableIdTag,
      theme,
      showTitleBanner,
    });
  }, [rawCuratedSvg, detail.id, cableIdTag, theme, showTitleBanner]);

  if (preparedCuratedSvg) {
    return (
      <div
        role="img"
        aria-label={`Termination Detail ${detail.code}: ${detail.title}`}
        data-termination-detail={detail.code}
        data-termination-theme={theme}
        className={`w-full block select-none ${
          theme === 'blueprint' ? 'bg-white' : 'bg-[#0b1120]'
        } ${className}`}
        dangerouslySetInnerHTML={{ __html: preparedCuratedSvg }}
      />
    );
  }

  const p = getPalette(theme);
  const labelText = cableIdTag?.trim() || 'CABLE #';
  const viewH = showTitleBanner ? 204 : 172;

  return (
    <svg
      viewBox={`0 0 400 ${viewH}`}
      className={`w-full h-auto block select-none ${className}`}
      role="img"
      aria-label={`Termination Detail ${detail.code}: ${detail.title}`}
    >
      {/* Card Canvas Background */}
      <rect
        x={0.75}
        y={0.75}
        width={398.5}
        height={viewH - 1.5}
        rx={8}
        fill={p.bg}
        stroke={p.frameStroke}
        strokeWidth={1.2}
      />

      {/* Geometry Body */}
      {detail.geometry === 'phoenix' && renderPhoenixDiagram(detail, labelText, p, theme)}
      {(detail.geometry === 'trs' ||
        detail.geometry === 'ts' ||
        detail.geometry === 'rca') &&
        renderJackDiagram(detail, labelText, p, theme)}
      {(detail.geometry === 'xlr-m' || detail.geometry === 'xlr-f') &&
        renderXlrDiagram(detail, labelText, p, theme)}
      {detail.geometry === 'db9' && renderDb9Diagram(detail, labelText, p, theme)}
      {(detail.geometry === 'rj45-plug' || detail.geometry === 'rj45-keystone') &&
        renderRj45Diagram(detail, labelText, p, theme)}

      {/* C-01 / C-02 CAD Detail Callout Title Bar */}
      {showTitleBanner && (
        <g>
          <rect
            x={10}
            y={172}
            width={380}
            height={22}
            rx={11}
            fill={p.bannerBg}
            stroke={p.frameStroke}
            strokeWidth={1.1}
          />
          {/* Left Detail Number Circle/Pill */}
          <rect
            x={13}
            y={175}
            width={32}
            height={16}
            rx={8}
            fill={COLLAR_COLOR_META[detail.collarColor].hex}
            stroke={COLLAR_COLOR_META[detail.collarColor].strokeHex}
            strokeWidth={0.9}
          />
          <text
            x={29}
            y={185.8}
            textAnchor="middle"
            fontSize="7.8"
            fontWeight="700"
            fontFamily="JetBrains Mono, monospace"
            fill="#f8fafc"
          >
            {detail.code}
          </text>

          {/* Center Title */}
          <text
            x={200}
            y={185.8}
            textAnchor="middle"
            fontSize="7.4"
            fontWeight="700"
            fontFamily="Plus Jakarta Sans, sans-serif"
            fill={p.bannerText}
          >
            {detail.title}
          </text>

          {/* Right Detail Number */}
          <rect
            x={355}
            y={175}
            width={32}
            height={16}
            rx={8}
            fill={COLLAR_COLOR_META[detail.collarColor].hex}
            stroke={COLLAR_COLOR_META[detail.collarColor].strokeHex}
            strokeWidth={0.9}
          />
          <text
            x={371}
            y={185.8}
            textAnchor="middle"
            fontSize="7.8"
            fontWeight="700"
            fontFamily="JetBrains Mono, monospace"
            fill="#f8fafc"
          >
            {detail.code}
          </text>
        </g>
      )}
    </svg>
  );
};

export const TerminationLegendSvg: React.FC<{ theme?: 'dark' | 'blueprint'; className?: string }> = ({
  theme = 'dark',
  className = '',
}) => {
  const p = getPalette(theme);
  const cy = 78;

  return (
    <svg
      viewBox="0 0 420 144"
      className={`w-full h-auto block select-none ${className}`}
      role="img"
      aria-label="Workmanship Legend: strip lengths, clear heat shrink on drain, colored collar tubing, and 1 inch repeating self-laminating label"
    >
      <rect
        x={0.75}
        y={0.75}
        width={418.5}
        height={142.5}
        rx={8}
        fill={p.bg}
        stroke={p.frameStroke}
        strokeWidth={1.2}
      />

      {/* Bare 1/8" conductors */}
      <line x1={38} y1={cy - 10} x2={56} y2={cy - 10} stroke="#f59e0b" strokeWidth={2.2} />
      <line x1={38} y1={cy + 10} x2={56} y2={cy + 10} stroke="#f59e0b" strokeWidth={2.2} />

      {/* Insulated conductors */}
      <path d={`M 56 ${cy - 10} L 128 ${cy - 4}`} stroke="#f87171" strokeWidth={2.6} />
      <path d={`M 56 ${cy + 10} L 128 ${cy + 4}`} stroke="#cbd5e1" strokeWidth={2.5} />

      {/* Clear heat shrink over drain/shield */}
      <rect x={42} y={cy - 3.5} width={54} height={7} rx={2} fill={p.shieldClearFill} stroke={p.shieldClearStroke} strokeWidth={0.9} />
      <line x1={38} y1={cy} x2={128} y2={cy} stroke="#94a3b8" strokeWidth={1.8} strokeDasharray="4 2" />

      {/* Jacket + Colored Collar + 1" Repeating Label */}
      {renderCableJacketWithLabel(128, cy, 246, '#0284c7', '#38bdf8', 'CABLE #', p, 24)}

      {/* Callout lines & dimension text */}
      <g fontFamily="JetBrains Mono, monospace" fontSize="6.4" fill={p.ink}>
        {/* 3/16" bare */}
        <line x1={38} y1={cy + 20} x2={56} y2={cy + 20} stroke={p.dimLine} strokeWidth={0.9} />
        <text x={47} y={cy + 30} textAnchor="middle" fill={p.inkMuted}>3/16&quot;</text>

        {/* Clear shrink */}
        <line x1={56} y1={cy + 36} x2={96} y2={cy + 36} stroke={p.dimLine} strokeWidth={0.9} />
        <text x={76} y={cy + 46} textAnchor="middle" fill={p.inkMuted}>CLEAR SLEEVE</text>

        {/* Top-left callout: Clear heat shrink on drain */}
        <line x1={70} y1={cy - 4} x2={70} y2={24} stroke={p.dimLine} strokeWidth={0.8} />
        <text x={14} y={20} fontWeight="700">CLEAR HEAT SHRINK ON</text>
        <text x={14} y={29} fontWeight="700">SHIELD / DRAIN WIRE</text>

        {/* Top-center callout: Colored heat shrink collar */}
        <line x1={140} y1={cy - 10} x2={166} y2={28} stroke={p.dimLine} strokeWidth={0.8} />
        <text x={170} y={24} fontWeight="700" fill="#38bdf8">1&quot; HEAT SHRINK COLLAR</text>
        <text x={170} y={33} fontWeight="700" fill="#38bdf8">(1/4&quot; OVERHANG PAST JACKET)</text>

        {/* 1/4" label gap dimension */}
        <line x1={152} y1={cy - 20} x2={176} y2={cy - 20} stroke={p.dimLine} strokeWidth={0.9} />
        <text x={164} y={cy - 24} textAnchor="middle" fill={p.inkMuted}>1/4&quot; GAP</text>

        {/* Bottom-right callout: Self-laminating repeating wire label */}
        <line x1={208} y1={cy + 9} x2={228} y2={114} stroke={p.dimLine} strokeWidth={0.8} />
        <text x={232} y={113} fontWeight="700">SELF-LAMINATING WIRE LABEL</text>
        <text x={232} y={122} fill={p.inkMuted}>REPEATING TEXT · 1/4&quot; BEHIND COLLAR</text>
        <text x={232} y={131} fill={p.inkMuted}>BLUE: AUDIO · PURPLE: CTRL · BLK: RJ45</text>
      </g>
    </svg>
  );
};
