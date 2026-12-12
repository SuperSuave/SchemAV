import React from 'react';
import {
  CableConnection,
  CableSymbolVariant,
  CanvasSheet,
  CanvasSymbol,
  TextBoxBorderStyle,
} from '../types/cad';
import { SYMBOL_PRESETS } from '../utils/cableSymbols';
import {
  Trash2,
  Link2,
  Unlink,
  ExternalLink,
  FlipHorizontal2,
  Type,
  Compass,
  FileSymlink,
  X,
} from 'lucide-react';
import {
  Button,
  Card,
  Chip,
  Input,
  Label,
  Surface,
  TextArea,
  ToggleButton,
  ToggleButtonGroup,
} from '@heroui/react';
import { AppSelect } from './ui/HeroHelpers';

interface SymbolInspectorPanelProps {
  symbol: CanvasSymbol;
  cables: CableConnection[];
  sheets: CanvasSheet[];
  onUpdateSymbol: (id: string, updates: Partial<CanvasSymbol>) => void;
  onDeleteSymbol: (id: string) => void;
  onClose: () => void;
  onNavigateToSheet?: (sheetId: string) => void;
}

const SWATCH_COLORS = [
  '#38bdf8',
  '#EAB308',
  '#EF4444',
  '#3B82F6',
  '#A855F7',
  '#F97316',
  '#10B981',
  '#94A3B8',
];

export const SymbolInspectorPanel: React.FC<SymbolInspectorPanelProps> = ({
  symbol,
  cables,
  sheets,
  onUpdateSymbol,
  onDeleteSymbol,
  onClose,
  onNavigateToSheet,
}) => {
  const categoryLabel =
    symbol.category === 'textbox'
      ? 'Text Box'
      : symbol.category === 'avixa'
      ? 'AVIXA Symbol'
      : 'Page Reference';

  const CategoryIcon =
    symbol.category === 'textbox'
      ? Type
      : symbol.category === 'avixa'
      ? Compass
      : FileSymlink;

  const sameCategoryPresets = SYMBOL_PRESETS.filter((p) => p.category === symbol.category);
  const attachedCable = symbol.attachedCableId
    ? cables.find((c) => c.id === symbol.attachedCableId)
    : null;

  const cableOptions = [
    { value: '__none__', label: 'Unattached (Free Canvas)' },
    ...cables.map((c) => ({
      value: c.id,
      label: `${c.cableIdTag} · ${c.cableType || c.signalCategory}`,
    })),
  ];

  const sheetOptions = [
    { value: '__custom__', label: 'Custom Sheet Label' },
    ...sheets.map((s) => ({
      value: s.id,
      label: `${s.sheetNumber} — ${s.name}`,
    })),
  ];

  const variantOptions = sameCategoryPresets.map((p) => ({
    value: p.variant,
    label: `${p.name} (${p.standardCode})`,
  }));

  const posPct = Math.round((symbol.cablePositionT ?? 0.5) * 100);

  return (
    <Surface
      data-testid="symbol-inspector-panel"
      data-canvas-hud="true"
      className="absolute top-4 right-4 bg-surface/95 border border-border rounded-xl p-3.5 shadow-2xl w-80 max-h-[calc(100%-2rem)] overflow-y-auto z-35 text-xs backdrop-blur-md"
    >
      {/* Header */}
      <div className="flex items-center justify-between pb-2.5 mb-3 border-b border-separator gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <CategoryIcon className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          <span className="font-semibold text-foreground truncate">{categoryLabel}</span>
          {attachedCable && (
            <Chip size="sm" variant="soft" color="accent" className="text-[9.5px] font-mono h-5 px-1.5">
              {attachedCable.cableIdTag}
            </Chip>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <Button
            isIconOnly
            size="sm"
            variant="danger-soft"
            onPress={() => onDeleteSymbol(symbol.id)}
            aria-label={`Delete ${categoryLabel}`}
            className="h-7 w-7 min-w-7"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </Button>
          <Button
            isIconOnly
            size="sm"
            variant="ghost"
            onPress={onClose}
            aria-label="Close Symbol Inspector"
            className="h-7 w-7 min-w-7 text-muted"
          >
            <X className="w-3.5 h-3.5" />
          </Button>
        </div>
      </div>

      <div className="space-y-3">
        {/* Symbol Variant Selector */}
        <div>
          <Label className="text-[10px] text-muted uppercase tracking-wider font-mono block mb-1">
            Symbol Type
          </Label>
          <AppSelect
            ariaLabel="Symbol Variant"
            value={symbol.variant}
            onChange={(val) => {
              const nextVariant = val as CableSymbolVariant;
              const preset = SYMBOL_PRESETS.find((p) => p.variant === nextVariant);
              onUpdateSymbol(symbol.id, {
                variant: nextVariant,
                offsetX: symbol.attachedCableId && preset ? preset.defaultOffsetX : symbol.offsetX,
                offsetY: symbol.attachedCableId && preset ? preset.defaultOffsetY : symbol.offsetY,
              });
            }}
            options={variantOptions}
            size="xs"
          />
        </div>

        {/* Text / Label Content */}
        <div>
          <Label className="text-[10px] text-muted uppercase tracking-wider font-mono block mb-1">
            {symbol.category === 'textbox'
              ? 'Text Box Content'
              : symbol.category === 'page-ref'
              ? 'Sheet Number / Ref Label'
              : 'Primary Callout Label'}
          </Label>
          {symbol.category === 'textbox' ? (
            <TextArea
              aria-label="Symbol Text Content"
              value={symbol.text}
              onChange={(e) => onUpdateSymbol(symbol.id, { text: e.target.value })}
              rows={2}
              placeholder="Enter engineering note or callout..."
              className="w-full text-xs font-mono"
            />
          ) : (
            <Input
              type="text"
              aria-label="Symbol Primary Label"
              value={symbol.text}
              onChange={(e) => onUpdateSymbol(symbol.id, { text: e.target.value })}
              placeholder={symbol.category === 'page-ref' ? 'e.g. AV-102' : 'e.g. 1" EMT'}
              className="w-full h-8 text-xs px-2.5 font-mono"
            />
          )}
        </div>

        {/* Secondary Label / Header / Detail ID */}
        <div className="grid grid-cols-2 gap-2">
          <div className={symbol.category === 'page-ref' ? '' : 'col-span-2'}>
            <Label className="text-[10px] text-muted uppercase tracking-wider font-mono block mb-1">
              {symbol.category === 'textbox'
                ? 'Header / Kicker (Optional)'
                : symbol.variant === 'page-ref-detail'
                ? 'Detail ID (Top Half)'
                : 'Sublabel (Optional)'}
            </Label>
            <Input
              type="text"
              aria-label="Symbol Sublabel"
              value={symbol.subtext || ''}
              onChange={(e) => onUpdateSymbol(symbol.id, { subtext: e.target.value })}
              placeholder={
                symbol.variant === 'page-ref-detail'
                  ? 'D-01'
                  : symbol.category === 'page-ref'
                  ? 'TO SHEET'
                  : 'e.g. Field Note'
              }
              className="w-full h-7 text-xs px-2 font-mono"
            />
          </div>

          {symbol.category === 'page-ref' && (
            <div>
              <Label className="text-[10px] text-muted uppercase tracking-wider font-mono block mb-1">
                Grid Zone
              </Label>
              <Input
                type="text"
                aria-label="Drawing Grid Zone"
                value={symbol.sheetZone || ''}
                onChange={(e) => onUpdateSymbol(symbol.id, { sheetZone: e.target.value })}
                placeholder="e.g. C4"
                className="w-full h-7 text-xs px-2 font-mono uppercase"
              />
            </div>
          )}
        </div>

        {/* Page Reference Sheet Linker */}
        {symbol.category === 'page-ref' && (
          <Card className="p-2.5 bg-background/80 border border-border space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-muted font-mono">
                Linked Drawing Sheet
              </span>
              {symbol.targetSheetId && onNavigateToSheet && (
                <Button
                  size="sm"
                  variant="ghost"
                  onPress={() => onNavigateToSheet(symbol.targetSheetId!)}
                  className="h-5 px-1.5 text-[10px] text-sky-400 gap-1"
                >
                  <ExternalLink className="w-3 h-3" />
                  <span>Jump</span>
                </Button>
              )}
            </div>
            <AppSelect
              ariaLabel="Target Project Sheet"
              value={symbol.targetSheetId || '__custom__'}
              onChange={(val) => {
                if (val === '__custom__') {
                  onUpdateSymbol(symbol.id, { targetSheetId: undefined });
                } else {
                  const target = sheets.find((s) => s.id === val);
                  onUpdateSymbol(symbol.id, {
                    targetSheetId: val,
                    text: target ? target.sheetNumber : symbol.text,
                  });
                }
              }}
              options={sheetOptions}
              size="xs"
            />
          </Card>
        )}

        {/* Cable Attachment Controls */}
        <Card className="p-2.5 bg-background/80 border border-border space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-muted font-mono flex items-center gap-1.5">
              {attachedCable ? (
                <Link2 className="w-3 h-3 text-sky-400" />
              ) : (
                <Unlink className="w-3 h-3 text-muted" />
              )}
              <span>Cable Attachment</span>
            </span>
            {attachedCable && (
              <Button
                size="sm"
                variant="ghost"
                onPress={() =>
                  onUpdateSymbol(symbol.id, {
                    attachedCableId: null,
                    offsetX: 0,
                    offsetY: 0,
                  })
                }
                className="h-5 px-1.5 text-[10px] text-muted hover:text-amber-300"
              >
                Detach
              </Button>
            )}
          </div>

          <AppSelect
            ariaLabel="Attached Cable"
            value={symbol.attachedCableId || '__none__'}
            onChange={(val) => {
              if (val === '__none__') {
                onUpdateSymbol(symbol.id, {
                  attachedCableId: null,
                  offsetX: 0,
                  offsetY: 0,
                });
              } else {
                const preset = SYMBOL_PRESETS.find((p) => p.variant === symbol.variant);
                onUpdateSymbol(symbol.id, {
                  attachedCableId: val,
                  cablePositionT: symbol.cablePositionT ?? 0.5,
                  offsetX: symbol.offsetX ?? preset?.defaultOffsetX ?? 0,
                  offsetY: symbol.offsetY ?? preset?.defaultOffsetY ?? 0,
                });
              }
            }}
            options={cableOptions}
            size="xs"
          />

          {attachedCable && (
            <>
              <div>
                <div className="flex items-center justify-between text-[10px] font-mono text-muted mb-1">
                  <span>Position Along Cable</span>
                  <span className="text-sky-400 tabular-nums">{posPct}%</span>
                </div>
                <input
                  type="range"
                  aria-label="Position along cable"
                  min={5}
                  max={95}
                  step={1}
                  value={posPct}
                  onChange={(e) =>
                    onUpdateSymbol(symbol.id, {
                      cablePositionT: Number(e.target.value) / 100,
                    })
                  }
                  className="w-full accent-sky-400 cursor-pointer h-1.5"
                />
              </div>

              {/* Quick Placement Offset */}
              <div className="flex items-center justify-between gap-1 pt-1 border-t border-separator">
                <span className="text-[10px] text-muted">Placement:</span>
                <div className="flex items-center gap-1">
                  <Button
                    size="sm"
                    variant={(symbol.offsetY ?? 0) < -10 ? 'primary' : 'secondary'}
                    onPress={() => onUpdateSymbol(symbol.id, { offsetX: 0, offsetY: -42 })}
                    className="h-6 px-2 text-[10px]"
                  >
                    Above
                  </Button>
                  <Button
                    size="sm"
                    variant={Math.abs(symbol.offsetY ?? 0) <= 10 ? 'primary' : 'secondary'}
                    onPress={() => onUpdateSymbol(symbol.id, { offsetX: 0, offsetY: 0 })}
                    className="h-6 px-2 text-[10px]"
                  >
                    Inline
                  </Button>
                  <Button
                    size="sm"
                    variant={(symbol.offsetY ?? 0) > 10 ? 'primary' : 'secondary'}
                    onPress={() => onUpdateSymbol(symbol.id, { offsetX: 0, offsetY: 42 })}
                    className="h-6 px-2 text-[10px]"
                  >
                    Below
                  </Button>
                </div>
              </div>
            </>
          )}
        </Card>

        {/* Text Box Border Style & Width */}
        {symbol.category === 'textbox' && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label className="text-[10px] text-muted uppercase tracking-wider font-mono">
                Border Style
              </Label>
              <ToggleButtonGroup
                selectionMode="single"
                disallowEmptySelection
                size="sm"
                selectedKeys={new Set([symbol.borderStyle || 'solid'])}
                onSelectionChange={(keys) => {
                  const style = Array.from(keys)[0] as TextBoxBorderStyle | undefined;
                  if (style) onUpdateSymbol(symbol.id, { borderStyle: style });
                }}
              >
                <ToggleButton id="solid" className="h-6 px-2 text-[10px]">
                  Solid
                </ToggleButton>
                <ToggleButton id="dashed" className="h-6 px-2 text-[10px]">
                  Dashed
                </ToggleButton>
                <ToggleButton id="none" className="h-6 px-2 text-[10px]">
                  None
                </ToggleButton>
              </ToggleButtonGroup>
            </div>
          </div>
        )}

        {/* Direction Flip for Flags & Page Refs */}
        {(symbol.variant === 'avixa-signal-flag' ||
          symbol.variant === 'page-ref-out' ||
          symbol.variant === 'page-ref-in') && (
          <div className="flex items-center justify-between">
            <span className="text-[10px] text-muted uppercase tracking-wider font-mono">
              Arrow Direction
            </span>
            <Button
              size="sm"
              variant="secondary"
              onPress={() => onUpdateSymbol(symbol.id, { flipped: !symbol.flipped })}
              className="h-6 px-2 text-[10px] gap-1"
            >
              <FlipHorizontal2 className="w-3 h-3" />
              <span>{symbol.flipped ? 'Pointing Left' : 'Pointing Right'}</span>
            </Button>
          </div>
        )}

        {/* Color & Cable Color Inheritance */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <Label className="text-[10px] text-muted uppercase tracking-wider font-mono">
              Symbol Color
            </Label>
            {attachedCable && (
              <Button
                size="sm"
                variant={symbol.inheritCableColor !== false ? 'primary' : 'secondary'}
                onPress={() =>
                  onUpdateSymbol(symbol.id, {
                    inheritCableColor: symbol.inheritCableColor === false,
                  })
                }
                className="h-5 px-2 text-[9.5px]"
              >
                {symbol.inheritCableColor !== false ? 'Match Cable ✓' : 'Match Cable'}
              </Button>
            )}
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            {SWATCH_COLORS.map((hex) => {
              const isActive = symbol.inheritCableColor === false && symbol.color === hex;
              return (
                <button
                  key={hex}
                  type="button"
                  aria-label={`Set symbol color ${hex}`}
                  onClick={() =>
                    onUpdateSymbol(symbol.id, { color: hex, inheritCableColor: false })
                  }
                  style={{ backgroundColor: hex }}
                  className={`w-5 h-5 rounded-full border-2 transition-transform cursor-pointer ${
                    isActive
                      ? 'border-white scale-110 shadow-sm'
                      : 'border-transparent hover:scale-105'
                  }`}
                />
              );
            })}
          </div>
        </div>
      </div>
    </Surface>
  );
};
