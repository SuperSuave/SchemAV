import React from 'react';
import { EuroblockPin, PortDefinition } from '../types/cad';
import {
  applyColorSchemeToPins,
  EUROBLOCK_COLOR_SCHEMES,
  EUROBLOCK_PINOUT_PRESETS,
  getCleanPortLabel,
  getConductorStrokeColor,
  getEuroblockPins,
  isNoConnectPin,
  resizeEuroblockPins,
  WIRE_COLOR_OPTIONS,
} from '../utils/euroblock';
import { Button, Input, Label } from '@heroui/react';
import { Plus, Minus } from 'lucide-react';

interface EuroblockPinoutEditorProps {
  port: PortDefinition;
  onChange: (updatedPort: PortDefinition) => void;
  compact?: boolean;
}

const POLE_COUNTS = [2, 3, 4, 5, 6, 8];

export const EuroblockPinoutEditor: React.FC<EuroblockPinoutEditorProps> = ({
  port,
  onChange,
  compact = false,
}) => {
  const pins: EuroblockPin[] = getEuroblockPins(port) || [
    { pinNumber: 1, label: '+', wireColor: 'RED' },
    { pinNumber: 2, label: '-', wireColor: 'BLK' },
    { pinNumber: 3, label: 'GND', wireColor: 'SH' },
  ];

  const updatePins = (nextPins: EuroblockPin[]) => {
    onChange({
      ...port,
      connectorType: 'Euroblock',
      euroblockPins: nextPins.map((p, idx) => ({ ...p, pinNumber: idx + 1 })),
    });
  };

  const handlePinFieldChange = (idx: number, field: 'label' | 'wireColor', value: string) => {
    const next = pins.map((p, i) => (i === idx ? { ...p, [field]: value } : p));
    updatePins(next);
  };

  const handleResize = (count: number) => {
    updatePins(resizeEuroblockPins(pins, count));
  };

  const handleApplyPreset = (presetId: string) => {
    const preset = EUROBLOCK_PINOUT_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    updatePins(preset.pins.map((p) => ({ ...p })));
  };

  const cleanLabel = getCleanPortLabel(port);
  const pinRowH = pins.length <= 2 ? 17 : 14;
  const previewBoxH = pins.length * pinRowH;
  const connectedIndices = pins
    .map((pin, idx) => (!isNoConnectPin(pin) ? idx : -1))
    .filter((idx) => idx >= 0);
  const firstConnY =
    connectedIndices.length > 0 ? 10 + connectedIndices[0] * pinRowH + pinRowH / 2 : 10 + pinRowH / 2;
  const lastConnY =
    connectedIndices.length > 0
      ? 10 + connectedIndices[connectedIndices.length - 1] * pinRowH + pinRowH / 2
      : 10 + (pins.length - 1) * pinRowH + pinRowH / 2;
  const midY = 10 + previewBoxH / 2;

  return (
    <div className="space-y-3 rounded-lg border border-border bg-background/80 p-3">
      {/* Row 1: Port Name & CS-X Pole Count */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
        <div className="sm:col-span-5 space-y-1">
          <Label className="text-[10px] font-mono uppercase tracking-wider text-muted">
            Port Label
          </Label>
          <Input
            type="text"
            aria-label="Euroblock Port Label"
            value={port.name}
            onChange={(e) => onChange({ ...port, name: e.target.value })}
            placeholder="e.g. COM 1, eBUS, FIXED OUT"
            className="w-full h-8 px-2.5 text-xs font-mono"
          />
        </div>

        <div className="sm:col-span-7 space-y-1">
          <div className="flex items-center justify-between">
            <Label className="text-[10px] font-mono uppercase tracking-wider text-muted">
              Captive Screw Slots (CS-{pins.length})
            </Label>
            <div className="flex items-center gap-1">
              <Button
                isIconOnly
                size="sm"
                variant="secondary"
                isDisabled={pins.length <= 2}
                onPress={() => handleResize(pins.length - 1)}
                aria-label="Remove Euroblock pin"
                className="h-6 w-6 min-w-6"
              >
                <Minus className="w-3 h-3" />
              </Button>
              <Button
                isIconOnly
                size="sm"
                variant="secondary"
                isDisabled={pins.length >= 8}
                onPress={() => handleResize(pins.length + 1)}
                aria-label="Add Euroblock pin"
                className="h-6 w-6 min-w-6"
              >
                <Plus className="w-3 h-3" />
              </Button>
            </div>
          </div>

          <div className="flex items-center gap-1 flex-wrap">
            {POLE_COUNTS.map((cnt) => (
              <button
                key={cnt}
                type="button"
                aria-label={`Set CS-${cnt}`}
                onClick={() => handleResize(cnt)}
                className={`h-7 px-2 rounded border font-mono text-[11px] font-semibold transition-colors cursor-pointer ${
                  pins.length === cnt
                    ? 'bg-sky-500/20 border-sky-400 text-sky-300'
                    : 'bg-surface border-border text-muted hover:text-foreground hover:border-slate-500'
                }`}
              >
                CS-{cnt}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Row 2: Quick Pinout Preset + Wire Color Scheme Buttons */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
        <div className="sm:col-span-6 space-y-1">
          <Label className="text-[10px] font-mono uppercase tracking-wider text-muted">
            Load Hardware Pinout Preset
          </Label>
          <select
            aria-label="Load Hardware Pinout Preset"
            defaultValue=""
            onChange={(e) => {
              if (e.target.value) {
                handleApplyPreset(e.target.value);
                e.target.value = '';
              }
            }}
            className="w-full h-8 px-2 rounded-md border border-border bg-surface text-xs text-foreground font-mono focus:outline-none focus:border-sky-400"
          >
            <option value="">Choose Extron / Crestron preset...</option>
            {EUROBLOCK_PINOUT_PRESETS.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.label}
              </option>
            ))}
          </select>
        </div>

        <div className="sm:col-span-6 space-y-1">
          <Label className="text-[10px] font-mono uppercase tracking-wider text-muted">
            Apply Wire Color Scheme
          </Label>
          <div className="flex items-center gap-1 flex-wrap">
            {EUROBLOCK_COLOR_SCHEMES.map((scheme) => (
              <button
                key={scheme.id}
                type="button"
                title={scheme.name}
                aria-label={`Apply ${scheme.shortLabel} Wire Colors`}
                onClick={() => updatePins(applyColorSchemeToPins(pins, scheme.id))}
                className="h-8 px-2 rounded-md border border-border bg-surface hover:border-sky-400 hover:text-sky-300 text-[11px] font-medium text-foreground/90 transition-colors whitespace-nowrap cursor-pointer"
              >
                {scheme.shortLabel}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Row 3: Per-Pin Label & Wire Color Matrix + Live Visual Preview */}
      <div className={`grid grid-cols-1 ${compact ? '' : 'md:grid-cols-12'} gap-3 pt-1`}>
        <div className={compact ? 'space-y-1.5' : 'md:col-span-7 space-y-1.5'}>
          <div className="grid grid-cols-12 gap-1.5 px-1 text-[10px] font-mono uppercase tracking-wider text-muted">
            <span className="col-span-1 text-center">#</span>
            <span className="col-span-4">Pin Label</span>
            <span className="col-span-7">Wire Color</span>
          </div>

          {pins.map((pin, idx) => {
            const stroke = getConductorStrokeColor(pin.wireColor);
            const isNc = isNoConnectPin(pin);
            return (
              <div
                key={pin.pinNumber}
                className="grid grid-cols-12 gap-1.5 items-center bg-surface border border-border/80 rounded-md px-1.5 py-1"
              >
                <span className="col-span-1 text-center font-mono text-xs font-bold tabular-nums text-slate-200">
                  {pin.pinNumber}
                </span>

                <div className="col-span-4">
                  <Input
                    type="text"
                    aria-label={`Pin ${pin.pinNumber} Label`}
                    value={pin.label}
                    onChange={(e) => handlePinFieldChange(idx, 'label', e.target.value)}
                    placeholder={`Pin ${pin.pinNumber}`}
                    className="w-full h-7 px-2 text-xs font-mono"
                  />
                </div>

                <div className="col-span-7 flex items-center gap-1.5">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0 border border-slate-600"
                    style={{
                      backgroundColor: isNc ? 'transparent' : stroke,
                      borderStyle: isNc ? 'dashed' : 'solid',
                    }}
                  />
                  <select
                    aria-label={`Pin ${pin.pinNumber} Wire Color`}
                    value={pin.wireColor ?? ''}
                    onChange={(e) => handlePinFieldChange(idx, 'wireColor', e.target.value)}
                    className="w-full h-7 px-1.5 rounded border border-border bg-background text-[11px] font-mono text-foreground focus:outline-none focus:border-sky-400"
                  >
                    {WIRE_COLOR_OPTIONS.map((opt) => (
                      <option key={opt.code || 'none'} value={opt.code}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            );
          })}
        </div>

        {/* Live Schematic Preview */}
        {!compact && (
          <div className="md:col-span-5 flex flex-col justify-center items-center rounded-lg border border-border/80 bg-[#090d16] p-3 min-h-[120px]">
            <span className="text-[9px] font-mono uppercase tracking-wider text-muted mb-2 self-start">
              Live Schematic Preview
            </span>
            <div className="flex items-center select-none my-auto">
              {/* Inner Bracket + Pin Functions */}
              <div
                style={{ height: `${previewBoxH}px` }}
                className="flex items-center border-y border-l border-slate-600/90 bg-slate-900/60 rounded-l-[2px] pl-2 pr-1.5 gap-3 min-w-[110px]"
              >
                <div className="flex flex-col justify-center min-w-0">
                  <span className="font-mono text-[9px] font-semibold text-slate-100 leading-tight truncate max-w-[72px]">
                    {cleanLabel || 'PORT'}
                  </span>
                  <span className="font-mono text-[7.5px] font-bold text-sky-300 mt-0.5">
                    CS-{pins.length}
                  </span>
                </div>
                <div className="flex flex-col justify-between h-full items-end ml-auto">
                  {pins.map((pin) => (
                    <span
                      key={pin.pinNumber}
                      style={{ height: `${pinRowH}px` }}
                      className="flex items-center font-mono text-[8.5px] text-slate-300 leading-none whitespace-nowrap"
                    >
                      {pin.label || '—'}
                    </span>
                  ))}
                </div>
              </div>

              {/* Pin Numbers 1..N */}
              <div
                style={{ height: `${previewBoxH}px`, width: '16px' }}
                className="flex flex-col bg-slate-950 border border-slate-500"
              >
                {pins.map((pin, idx) => (
                  <div
                    key={pin.pinNumber}
                    style={{ height: `${pinRowH}px` }}
                    className={`flex items-center justify-center font-mono text-[8px] font-bold text-slate-200 leading-none ${
                      idx > 0 ? 'border-t border-slate-700' : ''
                    }`}
                  >
                    {pin.pinNumber}
                  </div>
                ))}
              </div>

              {/* Conductors + Jacket Capsule */}
              <svg
                width="54"
                height={previewBoxH + 20}
                viewBox={`0 0 54 ${previewBoxH + 20}`}
                className="overflow-visible"
              >
                {pins.map((pin, idx) => {
                  const py = 10 + idx * pinRowH + pinRowH / 2;
                  const isNc = isNoConnectPin(pin);
                  if (isNc) {
                    return (
                      <text
                        key={pin.pinNumber}
                        x="10"
                        y={py + 2.5}
                        fill="#64748b"
                        fontSize="6.5"
                        fontFamily="monospace"
                        fontWeight="600"
                      >
                        NC
                      </text>
                    );
                  }
                  const strokeCol = getConductorStrokeColor(pin.wireColor);
                  return (
                    <g key={pin.pinNumber}>
                      <line x1="0" y1={py} x2="38" y2={py} stroke={strokeCol} strokeWidth="1.5" />
                      {pin.wireColor && (
                        <text
                          x="18"
                          y={py - 2.5}
                          textAnchor="middle"
                          fill={strokeCol}
                          fontSize="7"
                          fontFamily="monospace"
                          fontWeight="700"
                        >
                          {pin.wireColor}
                        </text>
                      )}
                    </g>
                  );
                })}
                {connectedIndices.length > 0 && (
                  <>
                    <rect
                      x="34.5"
                      y={firstConnY - 4}
                      width="7"
                      height={Math.max(12, lastConnY - firstConnY + 8)}
                      rx="3.5"
                      fill="#090d16"
                      stroke="#38bdf8"
                      strokeWidth="1.4"
                    />
                    <line x1="41.5" y1={midY} x2="54" y2={midY} stroke="#38bdf8" strokeWidth="1.8" />
                  </>
                )}
              </svg>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
