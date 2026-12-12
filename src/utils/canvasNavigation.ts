import { ToolMode } from '../components/Toolbar';

export interface ViewportPoint {
  x: number;
  y: number;
}

export interface ViewportState {
  zoom: number;
  pan: ViewportPoint;
}

export interface WorldRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface WheelInput {
  deltaX: number;
  deltaY: number;
  deltaMode: number;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  cursorX: number;
  cursorY: number;
}

export type WheelNavigationResult =
  | { type: 'pan'; pan: ViewportPoint }
  | { type: 'zoom'; zoom: number; pan: ViewportPoint }
  | { type: 'noop' };

export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 2.5;
export const DEVICE_DRAG_THRESHOLD_PX = 5;

export function clampZoom(zoom: number): number {
  const clamped = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
  return Number(clamped.toFixed(4));
}

export function normalizeWheelDelta(delta: number, deltaMode: number): number {
  if (deltaMode === 1) return delta * 16; // DOM_DELTA_LINE
  if (deltaMode === 2) return delta * 400; // DOM_DELTA_PAGE
  return delta; // DOM_DELTA_PIXEL
}

/**
 * Zoom around a specific screen-space anchor point so the world coordinate under
 * the cursor (or viewport center) stays visually stationary. Preserves sub-pixel
 * precision during continuous gestures to eliminate rounding jitter.
 */
export function zoomAroundAnchor(
  current: ViewportState,
  targetZoom: number,
  anchorX: number,
  anchorY: number
): ViewportState {
  const nextZoom = clampZoom(targetZoom);
  if (nextZoom === current.zoom) {
    return current;
  }

  const worldX = (anchorX - current.pan.x) / current.zoom;
  const worldY = (anchorY - current.pan.y) / current.zoom;

  return {
    zoom: nextZoom,
    pan: {
      x: anchorX - worldX * nextZoom,
      y: anchorY - worldY * nextZoom,
    },
  };
}

/**
 * Unified trackpad + mouse wheel gesture interpreter (Figma / Miro model):
 * - Two-finger scroll / mouse wheel (no Ctrl/Cmd) -> pans smoothly with sub-pixel precision.
 * - Shift + vertical scroll (on 1D mouse wheels) -> pans horizontally.
 * - Trackpad pinch (ctrlKey) or Cmd/Ctrl + scroll -> zooms smoothly toward cursor.
 */
export function resolveWheelNavigation(
  input: WheelInput,
  current: ViewportState
): WheelNavigationResult {
  const dx = normalizeWheelDelta(input.deltaX, input.deltaMode);
  const dy = normalizeWheelDelta(input.deltaY, input.deltaMode);

  if (dx === 0 && dy === 0) {
    return { type: 'noop' };
  }

  // Trackpad pinch gestures in browsers always set ctrlKey=true with deltaMode=0.
  const isPinchZoom = input.ctrlKey && input.deltaMode === 0;
  const isModifierZoom = input.ctrlKey || input.metaKey;

  if (isModifierZoom) {
    const effectiveDelta = isPinchZoom
      ? Math.max(-60, Math.min(60, dy))
      : Math.max(-180, Math.min(180, dy));
    const sensitivity = isPinchZoom ? 0.01 : 0.0014;
    const factor = Math.exp(-effectiveDelta * sensitivity);
    const next = zoomAroundAnchor(current, current.zoom * factor, input.cursorX, input.cursorY);
    if (next.zoom === current.zoom) return { type: 'noop' };
    return { type: 'zoom', zoom: next.zoom, pan: next.pan };
  }

  // Shift + vertical wheel on a 1D scroll wheel pans horizontally
  if (input.shiftKey && dx === 0) {
    return {
      type: 'pan',
      pan: {
        x: current.pan.x - dy,
        y: current.pan.y,
      },
    };
  }

  // Natural 2D trackpad pan (preserves fractional deltas for smooth inertia)
  return {
    type: 'pan',
    pan: {
      x: current.pan.x - dx,
      y: current.pan.y - dy,
    },
  };
}

/**
 * Compute GPU tile transform offset for the repeating CAD dotted grid so panning
 * translates the grid via GPU `translate3d` without repainting `background-position`.
 */
export function computeGridTileOffset(panX: number, panY: number, zoom: number): ViewportPoint {
  const majorStep = 100 * zoom;
  if (majorStep <= 0) return { x: 0, y: 0 };
  return {
    x: ((panX % majorStep) + majorStep) % majorStep,
    y: ((panY % majorStep) + majorStep) % majorStep,
  };
}

/**
 * Determines whether a pointer press on the canvas surface should initiate panning
 * instead of item selection, dragging, or wiring.
 */
export function shouldStartCanvasPan(input: {
  button: number;
  altKey: boolean;
  currentTool: ToolMode;
}): boolean {
  if (input.button === 1) return true; // Middle-click drag pans from any tool
  if (input.button === 0 && input.currentTool === 'pan') return true;
  if (input.button === 0 && input.altKey) return true; // Option / Alt + left-drag
  return false;
}

/**
 * True whenever the canvas should display a grab surface and block item interactions.
 */
export function isPanSurfaceLocked(
  currentTool: ToolMode,
  isOptionHeld: boolean,
  isPanning: boolean
): boolean {
  return currentTool === 'pan' || isOptionHeld || isPanning;
}

/**
 * True once pointer movement exceeds the accidental-nudge drag threshold.
 */
export function hasExceededDragThreshold(
  start: ViewportPoint,
  current: ViewportPoint,
  thresholdPx: number = DEVICE_DRAG_THRESHOLD_PX
): boolean {
  return Math.hypot(current.x - start.x, current.y - start.y) >= thresholdPx;
}

/**
 * Computes zoom and pan to center and frame all placed items cleanly in the viewport.
 */
export function computeFitToContentViewport(
  rects: WorldRect[],
  viewportWidth: number,
  viewportHeight: number,
  padding: number = 72
): ViewportState {
  if (rects.length === 0 || viewportWidth <= 0 || viewportHeight <= 0) {
    return { zoom: 0.75, pan: { x: 24, y: 24 } };
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const r of rects) {
    if (r.x < minX) minX = r.x;
    if (r.y < minY) minY = r.y;
    if (r.x + r.width > maxX) maxX = r.x + r.width;
    if (r.y + r.height > maxY) maxY = r.y + r.height;
  }

  const contentW = Math.max(120, maxX - minX);
  const contentH = Math.max(120, maxY - minY);
  const availW = Math.max(160, viewportWidth - padding * 2);
  const availH = Math.max(160, viewportHeight - padding * 2);

  const rawZoom = Math.min(availW / contentW, availH / contentH);
  // Cap auto-fit zoom at 1.15 so small sheets stay crisp rather than oversized
  const zoom = clampZoom(Math.min(1.15, rawZoom));

  const centerX = (minX + maxX) / 2;
  const centerY = (minY + maxY) / 2;

  return {
    zoom,
    pan: {
      x: Math.round(viewportWidth / 2 - centerX * zoom),
      y: Math.round(viewportHeight / 2 - centerY * zoom),
    },
  };
}
