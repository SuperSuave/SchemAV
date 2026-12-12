import React from 'react';
import { Minus, Plus, Maximize2 } from 'lucide-react';
import { Button } from '@heroui/react';

interface CanvasZoomControlProps {
  zoom: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onZoomReset: () => void;
  onFitToView?: () => void;
}

export const CanvasZoomControl: React.FC<CanvasZoomControlProps> = ({
  zoom,
  onZoomIn,
  onZoomOut,
  onZoomReset,
  onFitToView,
}) => {
  return (
    <div
      data-canvas-hud="true"
      aria-label="Canvas Zoom Controls"
      className="absolute bottom-3 right-3 z-30 flex items-center bg-surface/95 backdrop-blur-md rounded-lg border border-border p-0.5 shadow-lg select-none"
    >
      <Button
        isIconOnly
        size="sm"
        variant="ghost"
        onPress={onZoomOut}
        aria-label="Zoom Out"
        className="h-7 w-7 min-w-7 rounded-md text-muted hover:text-foreground"
      >
        <Minus className="w-3.5 h-3.5" />
      </Button>

      <button
        type="button"
        onClick={onZoomReset}
        aria-label="Reset Zoom to 100%"
        title="Click to reset zoom to 100%"
        className="px-2 h-7 text-[11px] font-mono tabular-nums text-foreground/90 hover:text-sky-300 transition-colors min-w-[46px] text-center rounded-md cursor-pointer focus-visible:outline-2 focus-visible:outline-focus"
      >
        {Math.round(zoom * 100)}%
      </button>

      <Button
        isIconOnly
        size="sm"
        variant="ghost"
        onPress={onZoomIn}
        aria-label="Zoom In"
        className="h-7 w-7 min-w-7 rounded-md text-muted hover:text-foreground"
      >
        <Plus className="w-3.5 h-3.5" />
      </Button>

      <div aria-hidden="true" className="w-px h-4 bg-border mx-0.5" />

      <Button
        isIconOnly
        size="sm"
        variant="ghost"
        onPress={onFitToView || onZoomReset}
        aria-label="Fit Schematic to View"
        className="h-7 w-7 min-w-7 rounded-md text-muted hover:text-foreground"
      >
        <Maximize2 className="w-3.5 h-3.5" />
      </Button>
    </div>
  );
};
