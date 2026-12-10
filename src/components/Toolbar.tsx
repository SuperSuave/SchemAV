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
  RotateCcw,
} from 'lucide-react';
import { CABLE_COLOR_STANDARDS } from '../data/defaultComponents';
import { CableColorStandard } from '../types/cad';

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
  onClearSheet,
  onAutoSpaceLayout,
}) => {
  return (
    <aside className="h-11 bg-slate-900/95 border-b border-slate-800 px-3 flex items-center justify-between text-xs text-slate-300 z-20 shrink-0 select-none">
      {/* Left: Primary CAD Tools */}
      <div className="flex items-center gap-1">
        <div className="flex items-center bg-slate-950 p-0.5 rounded border border-slate-800">
          <button
            onClick={() => onSelectTool('select')}
            title="Select & Move Devices (V)"
            className={`p-1.5 rounded transition-colors flex items-center gap-1 ${
              currentTool === 'select'
                ? 'bg-sky-500/20 text-sky-400 font-medium'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <MousePointer className="w-3.5 h-3.5" />
            <span className="hidden md:inline text-[11px]">Select</span>
          </button>

          <button
            onClick={() => onSelectTool('wire')}
            title="Cable Wiring Tool (W)"
            className={`p-1.5 rounded transition-colors flex items-center gap-1 ${
              currentTool === 'wire'
                ? 'bg-sky-500/20 text-sky-400 font-medium'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <GitCommit className="w-3.5 h-3.5" />
            <span className="hidden md:inline text-[11px]">Wire</span>
          </button>

          <button
            onClick={() => onSelectTool('tracer')}
            title="Live Signal Path Tracer (T)"
            className={`p-1.5 rounded transition-colors flex items-center gap-1 ${
              currentTool === 'tracer'
                ? 'bg-emerald-500/20 text-emerald-400 font-medium'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
            <span className="hidden md:inline text-[11px]">Trace Path</span>
          </button>

          <button
            onClick={() => onSelectTool('annotate')}
            title="Add Engineering Review Note (C)"
            className={`p-1.5 rounded transition-colors flex items-center gap-1 ${
              currentTool === 'annotate'
                ? 'bg-amber-500/20 text-amber-400 font-medium'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <MessageSquarePlus className="w-3.5 h-3.5" />
            <span className="hidden md:inline text-[11px]">Note</span>
          </button>

          <button
            onClick={() => onSelectTool('pan')}
            title="Pan Viewport (Space + Drag)"
            className={`p-1.5 rounded transition-colors flex items-center gap-1 ${
              currentTool === 'pan'
                ? 'bg-sky-500/20 text-sky-400 font-medium'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Hand className="w-3.5 h-3.5" />
            <span className="hidden md:inline text-[11px]">Pan</span>
          </button>
        </div>

        {/* Cable Routing Style */}
        <div className="hidden lg:flex items-center gap-1 ml-2 pl-2 border-l border-slate-800">
          <span className="text-[11px] text-slate-400 mr-1">Routing:</span>
          <div className="flex bg-slate-950 p-0.5 rounded border border-slate-800">
            <button
              onClick={() => onChangeRoutingStyle('orthogonal')}
              className={`p-1 rounded text-[11px] px-2 transition-colors flex items-center gap-1 ${
                routingStyle === 'orthogonal'
                  ? 'bg-slate-800 text-sky-400 font-medium'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              title="Manhattan Orthogonal (90-degree right angles)"
            >
              <CornerDownRight className="w-3 h-3" />
              <span>Orthogonal</span>
            </button>
            <button
              onClick={() => onChangeRoutingStyle('curved')}
              className={`p-1 rounded text-[11px] px-2 transition-colors flex items-center gap-1 ${
                routingStyle === 'curved'
                  ? 'bg-slate-800 text-sky-400 font-medium'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              title="Curved Bezier Cables"
            >
              <Spline className="w-3 h-3" />
              <span>Curved</span>
            </button>
            <button
              onClick={() => onChangeRoutingStyle('wireless')}
              className={`p-1 rounded text-[11px] px-2 transition-colors flex items-center gap-1 ${
                routingStyle === 'wireless'
                  ? 'bg-slate-800 text-sky-400 font-medium'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              title="Wireless / Signal Reference Arrow Pills"
            >
              <Radio className="w-3 h-3" />
              <span>Wireless</span>
            </button>
          </div>
        </div>

        {/* Cable Standards Preset */}
        <div className="hidden xl:flex items-center gap-1.5 ml-2 pl-2 border-l border-slate-800">
          <Palette className="w-3.5 h-3.5 text-slate-400" />
          <span className="text-[11px] text-slate-400">Color Standard:</span>
          <select
            value={selectedColorStandardId}
            onChange={(e) => onChangeColorStandard(e.target.value)}
            className="bg-slate-950 text-slate-300 text-[11px] border border-slate-800 rounded px-2 py-0.5 focus:outline-hidden focus:border-sky-500"
          >
            {CABLE_COLOR_STANDARDS.map((std) => (
              <option key={std.id} value={std.id}>
                {std.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Right: Simulation, Zoom & Controls */}
      <div className="flex items-center gap-2">
        {/* Live Signal Flow Simulation Button */}
        <button
          onClick={onToggleSignalSimulation}
          className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-medium transition-colors border ${
            isSimulatingSignal
              ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40 shadow-xs animate-pulse'
              : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-200 hover:bg-slate-800'
          }`}
          title="Simulate Real-Time Signal Flow Waves & Test Tones"
        >
          {isSimulatingSignal ? (
            <>
              <Square className="w-3 h-3 fill-emerald-400 text-emerald-400" />
              <span>Signal Active</span>
            </>
          ) : (
            <>
              <Play className="w-3 h-3 fill-slate-400 text-slate-400" />
              <span>Simulate Flow</span>
            </>
          )}
        </button>

        {/* Snap to grid */}
        <button
          onClick={onToggleSnapToGrid}
          className={`p-1.5 rounded border transition-colors ${
            snapToGrid
              ? 'bg-sky-500/20 border-sky-500/40 text-sky-400'
              : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
          }`}
          title="Toggle Grid Snapping (20px)"
        >
          <Grid className="w-3.5 h-3.5" />
        </button>

        {/* Auto-Space Layout to CAD standards */}
        {onAutoSpaceLayout && (
          <button
            onClick={onAutoSpaceLayout}
            className="p-1.5 rounded border border-slate-800 bg-slate-950 text-slate-400 hover:text-sky-400 hover:bg-slate-800 transition-colors flex items-center gap-1"
            title="Auto-Space Layout: Enforce 20px vertical space minimum and cable-lane-aware horizontal raceways"
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            <span className="hidden xl:inline text-[11px]">Auto-Space</span>
          </button>
        )}

        {/* Zoom Controls */}
        <div className="flex items-center bg-slate-950 rounded border border-slate-800 p-0.5">
          <button
            onClick={onZoomOut}
            className="p-1 text-slate-400 hover:text-slate-200 rounded"
            title="Zoom Out"
          >
            <Minus className="w-3 h-3" />
          </button>
          <span className="px-2 text-[11px] font-mono tabular-nums text-slate-300 w-12 text-center">
            {Math.round(zoom * 100)}%
          </span>
          <button
            onClick={onZoomIn}
            className="p-1 text-slate-400 hover:text-slate-200 rounded"
            title="Zoom In"
          >
            <Plus className="w-3 h-3" />
          </button>
          <button
            onClick={onZoomReset}
            className="p-1 text-slate-400 hover:text-slate-200 rounded border-l border-slate-800 ml-0.5"
            title="Reset Zoom to 100%"
          >
            <Maximize2 className="w-3 h-3" />
          </button>
        </div>

        {/* Delete selection */}
        {selectedElementCount > 0 && (
          <button
            onClick={onDeleteSelected}
            className="flex items-center gap-1 px-2 py-1 rounded bg-rose-500/15 border border-rose-500/30 text-rose-300 hover:bg-rose-500/25 transition-colors text-[11px]"
            title="Delete Selected Device or Cable (Del/Backspace)"
          >
            <Trash2 className="w-3 h-3" />
            <span>Delete</span>
          </button>
        )}
      </div>
    </aside>
  );
};
