import React from 'react';
import {
  MousePointer,
  GitCommit,
  Activity,
  MessageSquarePlus,
  Hand,
  CornerDownRight,
  Spline,
  Radio,
  Minus,
  Plus,
  Maximize2,
  Play,
  Square,
  Palette,
  Grid,
  LayoutGrid,
  Trash2,
} from 'lucide-react';
import {
  Button,
  Separator,
  ToggleButton,
  ToggleButtonGroup,
} from '@heroui/react';
import { CABLE_COLOR_STANDARDS } from '../data/defaultComponents';
import { AppSelect } from './ui/HeroHelpers';

export type ToolMode = 'select' | 'wire' | 'tracer' | 'annotate' | 'pan';

interface ToolbarProps {
  currentTool: ToolMode;
  onSelectTool: (tool: ToolMode) => void;
  routingStyle: 'orthogonal' | 'curved' | 'direct' | 'wireless';
  onChangeRoutingStyle: (style: 'orthogonal' | 'curved' | 'direct' | 'wireless') => void;
  selectedColorStandardId: string;
  onChangeColorStandard: (standardId: string) => void;
  isSimulatingSignal: boolean;
  onToggleSignalSimulation: () => void;
  zoom: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onZoomReset: () => void;
  snapToGrid: boolean;
  onToggleSnapToGrid: () => void;
  selectedElementCount: number;
  onDeleteSelected: () => void;
  onClearSheet: () => void;
  onAutoSpaceLayout?: () => void;
}

export const Toolbar: React.FC<ToolbarProps> = ({
  currentTool,
  onSelectTool,
  routingStyle,
  onChangeRoutingStyle,
  selectedColorStandardId,
  onChangeColorStandard,
  isSimulatingSignal,
  onToggleSignalSimulation,
  zoom,
  onZoomIn,
  onZoomOut,
  onZoomReset,
  snapToGrid,
  onToggleSnapToGrid,
  selectedElementCount,
  onDeleteSelected,
  onAutoSpaceLayout,
}) => {
  const colorStandardOptions = CABLE_COLOR_STANDARDS.map((std) => ({
    value: std.id,
    label: std.name,
  }));

  return (
    <aside className="h-11 bg-surface/95 border-b border-border px-3 flex items-center justify-between gap-2 text-xs text-foreground z-20 shrink-0 select-none">
      {/* Left: Primary CAD Tools, Routing Style & Color Standard */}
      <div className="flex items-center gap-2 min-w-0">
        <ToggleButtonGroup
          aria-label="CAD Drawing Tool"
          selectionMode="single"
          disallowEmptySelection
          size="sm"
          selectedKeys={new Set([currentTool])}
          onSelectionChange={(keys) => {
            const first = Array.from(keys)[0];
            if (first) onSelectTool(first as ToolMode);
          }}
          className="bg-background p-0.5 rounded-lg border border-border"
        >
          <ToggleButton
            id="select"
            aria-label="Select and Move Devices (V)"
            className="h-7 px-2 text-[11px] rounded-md gap-1 whitespace-nowrap data-[selected]:bg-accent/20 data-[selected]:text-sky-300"
          >
            <MousePointer className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Select</span>
          </ToggleButton>

          <ToggleButton
            id="wire"
            aria-label="Cable Wiring Tool (W)"
            className="h-7 px-2 text-[11px] rounded-md gap-1 whitespace-nowrap data-[selected]:bg-accent/20 data-[selected]:text-sky-300"
          >
            <GitCommit className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Wire</span>
          </ToggleButton>

          <ToggleButton
            id="tracer"
            aria-label="Live Signal Path Tracer (T)"
            className="h-7 px-2 text-[11px] rounded-md gap-1 whitespace-nowrap data-[selected]:bg-emerald-500/20 data-[selected]:text-emerald-300"
          >
            <Activity className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Trace Path</span>
          </ToggleButton>

          <ToggleButton
            id="annotate"
            aria-label="Add Engineering Review Note (C)"
            className="h-7 px-2 text-[11px] rounded-md gap-1 whitespace-nowrap data-[selected]:bg-amber-500/20 data-[selected]:text-amber-300"
          >
            <MessageSquarePlus className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Note</span>
          </ToggleButton>

          <ToggleButton
            id="pan"
            aria-label="Pan Viewport (Space + Drag)"
            className="h-7 px-2 text-[11px] rounded-md gap-1 whitespace-nowrap data-[selected]:bg-accent/20 data-[selected]:text-sky-300"
          >
            <Hand className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Pan</span>
          </ToggleButton>
        </ToggleButtonGroup>

        <Separator orientation="vertical" className="hidden lg:block h-5" />

        {/* Cable Routing Style */}
        <div className="hidden lg:flex items-center gap-1.5">
          <span className="text-[11px] text-muted whitespace-nowrap">Routing:</span>
          <ToggleButtonGroup
            aria-label="Cable Routing Style"
            selectionMode="single"
            disallowEmptySelection
            size="sm"
            selectedKeys={new Set([routingStyle])}
            onSelectionChange={(keys) => {
              const first = Array.from(keys)[0];
              if (first) {
                onChangeRoutingStyle(first as 'orthogonal' | 'curved' | 'direct' | 'wireless');
              }
            }}
            className="bg-background p-0.5 rounded-lg border border-border"
          >
            <ToggleButton
              id="orthogonal"
              aria-label="Manhattan Orthogonal (90-degree right angles)"
              className="h-7 px-2 text-[11px] rounded-md gap-1 whitespace-nowrap data-[selected]:bg-surface-tertiary data-[selected]:text-sky-300"
            >
              <CornerDownRight className="w-3 h-3" />
              <span>Orthogonal</span>
            </ToggleButton>
            <ToggleButton
              id="curved"
              aria-label="Curved Bezier Cables"
              className="h-7 px-2 text-[11px] rounded-md gap-1 whitespace-nowrap data-[selected]:bg-surface-tertiary data-[selected]:text-sky-300"
            >
              <Spline className="w-3 h-3" />
              <span>Curved</span>
            </ToggleButton>
            <ToggleButton
              id="wireless"
              aria-label="Wireless Signal Reference Arrow Tags"
              className="h-7 px-2 text-[11px] rounded-md gap-1 whitespace-nowrap data-[selected]:bg-surface-tertiary data-[selected]:text-sky-300"
            >
              <Radio className="w-3 h-3" />
              <span>Wireless</span>
            </ToggleButton>
          </ToggleButtonGroup>
        </div>

        <Separator orientation="vertical" className="hidden xl:block h-5" />

        {/* Cable Color Standards Preset */}
        <div className="hidden xl:flex items-center gap-1.5">
          <Palette className="w-3.5 h-3.5 text-muted shrink-0" />
          <span className="text-[11px] text-muted whitespace-nowrap">Color Standard:</span>
          <div className="w-52">
            <AppSelect
              ariaLabel="Cable Color Standard"
              value={selectedColorStandardId}
              onChange={onChangeColorStandard}
              options={colorStandardOptions}
              size="xs"
            />
          </div>
        </div>
      </div>

      {/* Right: Simulation, Grid Snap, Auto-Space, Zoom & Delete */}
      <div className="flex items-center gap-1.5 shrink-0">
        <ToggleButton
          size="sm"
          isSelected={isSimulatingSignal}
          onChange={onToggleSignalSimulation}
          aria-label="Simulate Real-Time Signal Flow Waves"
          className={`h-7 px-2.5 text-[11px] font-medium rounded-lg border whitespace-nowrap gap-1.5 ${
            isSimulatingSignal
              ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40 animate-pulse'
              : 'bg-background text-muted border-border hover:text-foreground'
          }`}
        >
          {isSimulatingSignal ? (
            <>
              <Square className="w-3 h-3 fill-emerald-400 text-emerald-400" />
              <span>Signal Active</span>
            </>
          ) : (
            <>
              <Play className="w-3 h-3 fill-current" />
              <span>Simulate Flow</span>
            </>
          )}
        </ToggleButton>

        <ToggleButton
          isIconOnly
          size="sm"
          isSelected={snapToGrid}
          onChange={onToggleSnapToGrid}
          aria-label="Toggle Grid Snapping (20px)"
          className={`h-7 w-7 min-w-7 rounded-lg border ${
            snapToGrid
              ? 'bg-accent/20 border-accent/40 text-sky-300'
              : 'bg-background border-border text-muted hover:text-foreground'
          }`}
        >
          <Grid className="w-3.5 h-3.5" />
        </ToggleButton>

        {onAutoSpaceLayout && (
          <Button
            size="sm"
            variant="secondary"
            onPress={onAutoSpaceLayout}
            aria-label="Auto-Space Layout to CAD standards"
            className="h-7 px-2 text-[11px] rounded-lg border border-border bg-background hover:bg-surface-tertiary text-muted hover:text-sky-300 gap-1 whitespace-nowrap"
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">Auto-Space</span>
          </Button>
        )}

        {/* Zoom Controls */}
        <div className="flex items-center bg-background rounded-lg border border-border p-0.5">
          <Button
            isIconOnly
            size="sm"
            variant="ghost"
            onPress={onZoomOut}
            aria-label="Zoom Out"
            className="h-6 w-6 min-w-6 rounded-md text-muted hover:text-foreground"
          >
            <Minus className="w-3 h-3" />
          </Button>
          <span className="px-1.5 text-[11px] font-mono tabular-nums text-foreground/90 w-11 text-center select-none">
            {Math.round(zoom * 100)}%
          </span>
          <Button
            isIconOnly
            size="sm"
            variant="ghost"
            onPress={onZoomIn}
            aria-label="Zoom In"
            className="h-6 w-6 min-w-6 rounded-md text-muted hover:text-foreground"
          >
            <Plus className="w-3 h-3" />
          </Button>
          <Button
            isIconOnly
            size="sm"
            variant="ghost"
            onPress={onZoomReset}
            aria-label="Reset Zoom to 100%"
            className="h-6 w-6 min-w-6 rounded-md text-muted hover:text-foreground border-l border-border ml-0.5 pl-0.5"
          >
            <Maximize2 className="w-3 h-3" />
          </Button>
        </div>

        {/* Delete selection */}
        {selectedElementCount > 0 && (
          <Button
            size="sm"
            variant="danger-soft"
            onPress={onDeleteSelected}
            aria-label="Delete Selected Device or Cable"
            className="h-7 px-2 text-[11px] rounded-lg border border-rose-500/30 gap-1 whitespace-nowrap"
          >
            <Trash2 className="w-3 h-3" />
            <span>Delete</span>
          </Button>
        )}
      </div>
    </aside>
  );
};
