import {
  PlacedDevice,
  PortDefinition,
  CableConnection,
  EuroblockDisplayMode,
  EuroblockPin,
} from '../types/cad';
import { isPowerPort } from './validation';
import {
  getEuroblockPins,
  getExpandedEuroblockRowSpan,
  shouldExpandEuroblock,
} from './euroblock';

import {
  DEFAULT_PDF_PAGE_CONFIG,
  MM_PER_INCH,
  WorkspaceBounds,
  computePdfSheetMetrics,
  resolvePdfPageDimensions,
} from './pdfPageSizes';

export const GRID_SIZE = 20;
export const WORKSPACE_PX_PER_INCH = 100; // 1 major grid square (100px) = 1 inch; 1 minor grid square (20px) = 0.2 inches

const defaultSheetDims = resolvePdfPageDimensions(DEFAULT_PDF_PAGE_CONFIG);
const defaultSheetMetrics = computePdfSheetMetrics(
  defaultSheetDims.widthMm,
  defaultSheetDims.heightMm
);

export const DEFAULT_WORKSPACE_SHEET_NAME = defaultSheetDims.name; // ARCH E1
export const DEFAULT_WORKSPACE_WIDTH_IN = defaultSheetDims.widthIn; // 42"
export const DEFAULT_WORKSPACE_HEIGHT_IN = defaultSheetDims.heightIn; // 30"
export const DEFAULT_WORKSPACE_TITLE_BLOCK_LABEL = defaultSheetDims.titleBlockLabel;
export const DEFAULT_WORKSPACE_WIDTH = Math.round(DEFAULT_WORKSPACE_WIDTH_IN * WORKSPACE_PX_PER_INCH); // 4200px
export const DEFAULT_WORKSPACE_HEIGHT = Math.round(DEFAULT_WORKSPACE_HEIGHT_IN * WORKSPACE_PX_PER_INCH); // 3000px
export const DEFAULT_WORKSPACE_PRINT_MARGIN_IN = Number(
  (defaultSheetMetrics.margin / MM_PER_INCH).toFixed(2)
); // ~0.75"
export const DEFAULT_WORKSPACE_PRINT_MARGIN_PX = Math.round(
  DEFAULT_WORKSPACE_PRINT_MARGIN_IN * WORKSPACE_PX_PER_INCH
); // 75px
/** Grid-snapped inward printable margin (>= 0.75" PDF margin) */
export const DEFAULT_WORKSPACE_MARGIN_GRID =
  Math.ceil(DEFAULT_WORKSPACE_PRINT_MARGIN_PX / GRID_SIZE) * GRID_SIZE; // 80px

/** Safe printable interior on the workspace sheet (strictly inside the 0.75" PDF margin) */
export const WORKSPACE_SAFE_BOUNDS = {
  minX: DEFAULT_WORKSPACE_MARGIN_GRID, // 80px
  minY: DEFAULT_WORKSPACE_MARGIN_GRID, // 80px
  maxX: DEFAULT_WORKSPACE_WIDTH - DEFAULT_WORKSPACE_MARGIN_GRID, // 4120px
  maxY: DEFAULT_WORKSPACE_HEIGHT - DEFAULT_WORKSPACE_MARGIN_GRID, // 2920px
} as const;

export const HEADER_HEIGHT = 60; // Exactly 3 squares high (y: 0 to 60) for Device Tag, Product Name & Make/Model
export const PORT_ROW_HEIGHT = 20; // Exactly 1 square per port row
export const SPACE_BEFORE_FOOTER = 20; // Exactly 1 square empty space between bottom port and footer
export const FOOTER_HEIGHT = 20; // Exactly 1 square high

// External border connector & CS-X breakout horizontal outsets (exact 20px CAD grid multiples)
export const CONNECTOR_TAB_OUTSET = 40; // 2 grid squares for external border connector tabs (HDMI, RJ45, CS-5)
export const EUROBLOCK_BREAKOUT_OUTSET = 60; // 3 grid squares for expanded CS-X pin box + conductors + jacket capsule

// Standards for CAD component spacing:
export const MIN_VERTICAL_DEVICE_GAP = 20; // Exactly 1 grid space (20px) minimum between devices vertically
export const BASE_HORIZONTAL_BADGE_CLEARANCE = 200; // 100px source stub + 100px destination stub (20px gap + 60px badge + 20px buffer)
export const CABLE_LANE_WIDTH = 20; // 1 grid space (20px) per distinct cable type / raceway lane

export interface DeviceLayoutOptions {
  wiredPortIds?: Set<string>;
  euroblockMode?: EuroblockDisplayMode;
}

export interface PortLayoutEntry {
  port: PortDefinition;
  y: number; // Exact center anchor Y (always a multiple of 20px)
  topY: number; // Visual top of this port's allocated vertical band
  bandHeight: number; // Total allocated vertical band height (20px for standard, 60px/100px for expanded CS-X)
  rowSpan: number; // Integer number of 20px rows consumed
  isExpanded: boolean;
  pins: EuroblockPin[] | null;
  outsetX: number; // Horizontal distance outside device wall to the cable connection pin (40px or 60px)
}

export interface PortGroupHeaderEntry {
  label: string;
  y: number; // Center Y of the 20px group divider band
  side: 'left' | 'right';
}

export interface DeviceLayout {
  totalPortRows: number;
  totalHeight: number;
  deviceWidth: number;
  maxLeftOutset: number;
  maxRightOutset: number;
  // Relative coordinates inside the device (y relative to device.y)
  signalInputPositions: PortLayoutEntry[];
  outputPositions: PortLayoutEntry[];
  groupHeaders: PortGroupHeaderEntry[];
  powerPortPosition: PortLayoutEntry | null;
  footerTop: number;
}

function layoutPortColumn(
  ports: PortDefinition[],
  side: 'left' | 'right',
  options: DeviceLayoutOptions
): {
  entries: PortLayoutEntry[];
  headers: PortGroupHeaderEntry[];
  rowsUsed: number;
  maxOutset: number;
} {
  const wiredPortIds = options.wiredPortIds;
  const mode = options.euroblockMode ?? 'wired';
  const hasAnyGroup = ports.some((p) => Boolean(p.portGroup));

  const entries: PortLayoutEntry[] = [];
  const headers: PortGroupHeaderEntry[] = [];
  let cursorRow = 1; // Row 1 center is HEADER_HEIGHT + 20
  let lastGroup: string | undefined = undefined;
  let maxOutset = ports.length > 0 ? CONNECTOR_TAB_OUTSET : 0;

  for (const port of ports) {
    if (hasAnyGroup && port.portGroup && port.portGroup !== lastGroup) {
      headers.push({
        label: port.portGroup,
        y: HEADER_HEIGHT + cursorRow * PORT_ROW_HEIGHT,
        side,
      });
      lastGroup = port.portGroup;
      cursorRow += 1;
    }

    const isWired = Boolean(wiredPortIds?.has(port.id));
    const pins = getEuroblockPins(port);
    const expanded = Boolean(pins && shouldExpandEuroblock(port, isWired, mode));
    const rowSpan = expanded && pins ? getExpandedEuroblockRowSpan(pins.length) : 1;
    const centerRow = cursorRow + Math.floor(rowSpan / 2);
    const y = HEADER_HEIGHT + centerRow * PORT_ROW_HEIGHT;
    const bandHeight = rowSpan * PORT_ROW_HEIGHT;
    const topY = y - bandHeight / 2;
    const outsetX = expanded ? EUROBLOCK_BREAKOUT_OUTSET : CONNECTOR_TAB_OUTSET;

    maxOutset = Math.max(maxOutset, outsetX);

    entries.push({
      port,
      y,
      topY,
      bandHeight,
      rowSpan,
      isExpanded: expanded,
      pins,
      outsetX,
    });

    cursorRow += rowSpan;
  }

  const rowsUsed = cursorRow - 1;
  return { entries, headers, rowsUsed, maxOutset };
}

/**
 * Computes deterministic, grid-snapped layout for any device:
 * - Header: exactly 3 squares high (60px)
 * - Section group dividers: 1 square (20px) whenever portGroup changes
 * - Compact port: 1 square (20px), outer pin at ±40px
 * - Expanded CS-X Euroblock: odd grid span (3 or 5 squares), center anchor strictly on 20px grid, outer pin at ±60px
 * - Power in port: lower-left corner with 1 square gap below last signal input
 * - Square space of 20px before footer
 * - Footer: 20px high
 * - Total height: always an exact 20px CAD grid multiple
 */
export function getDeviceLayout(
  device: PlacedDevice | { inputs: PortDefinition[]; outputs: PortDefinition[]; width?: number },
  options: DeviceLayoutOptions = {}
): DeviceLayout {
  const powerPort = device.inputs.find(isPowerPort);
  const signalInputs = device.inputs.filter((p) => !isPowerPort(p));
  const outputs = device.outputs;

  const leftCol = layoutPortColumn(signalInputs, 'left', options);
  const rightCol = layoutPortColumn(outputs, 'right', options);

  // Power port has exactly a single 20px gap row between the last signal input and the power inlet
  const powerPins = powerPort ? getEuroblockPins(powerPort) : null;
  const powerIsWired = Boolean(powerPort && options.wiredPortIds?.has(powerPort.id));
  const powerExpanded = Boolean(
    powerPort &&
      powerPins &&
      shouldExpandEuroblock(powerPort, powerIsWired, options.euroblockMode ?? 'wired')
  );
  const powerRowSpan = powerExpanded && powerPins ? getExpandedEuroblockRowSpan(powerPins.length) : 1;
  const powerStartRow = powerPort ? (leftCol.rowsUsed > 0 ? leftCol.rowsUsed + 2 : 1) : 0;
  const powerCenterRow = powerPort ? powerStartRow + Math.floor(powerRowSpan / 2) : 0;
  const powerEndRow = powerPort ? powerStartRow + powerRowSpan - 1 : 0;
  const totalPortRows = Math.max(leftCol.rowsUsed, rightCol.rowsUsed, powerEndRow, 2);

  const powerPortPosition: PortLayoutEntry | null = powerPort
    ? {
        port: powerPort,
        y: HEADER_HEIGHT + powerCenterRow * PORT_ROW_HEIGHT,
        topY:
          HEADER_HEIGHT +
          powerCenterRow * PORT_ROW_HEIGHT -
          (powerRowSpan * PORT_ROW_HEIGHT) / 2,
        bandHeight: powerRowSpan * PORT_ROW_HEIGHT,
        rowSpan: powerRowSpan,
        isExpanded: powerExpanded,
        pins: powerPins,
        outsetX: powerExpanded ? EUROBLOCK_BREAKOUT_OUTSET : CONNECTOR_TAB_OUTSET,
      }
    : null;

  // Bottom-most row center is at HEADER_HEIGHT + totalPortRows * 20.
  // One square space of 20px before the footer starts:
  const footerTop = HEADER_HEIGHT + (totalPortRows + 1) * PORT_ROW_HEIGHT;
  const totalHeight = footerTop + FOOTER_HEIGHT;

  const deviceWidth = Math.round((device.width || 260) / GRID_SIZE) * GRID_SIZE;
  const maxLeftOutset = Math.max(leftCol.maxOutset, powerPortPosition ? powerPortPosition.outsetX : 0);
  const maxRightOutset = rightCol.maxOutset;

  return {
    totalPortRows,
    totalHeight,
    deviceWidth,
    maxLeftOutset,
    maxRightOutset,
    signalInputPositions: leftCol.entries,
    outputPositions: rightCol.entries,
    groupHeaders: [...leftCol.headers, ...rightCol.headers],
    powerPortPosition,
    footerTop,
  };
}

export function calculateDeviceHeight(
  device: PlacedDevice | { inputs: PortDefinition[]; outputs: PortDefinition[] },
  options: DeviceLayoutOptions = {}
): number {
  return getDeviceLayout(device, options).totalHeight;
}

/**
 * Calculates the minimum required horizontal distance between two blocks
 * taking into account the number of cable types on each side and connections between them.
 * Ensures that port label badges and raceway lanes NEVER overlap or cause strange routing.
 */
export function calculateRequiredHorizontalGap(
  devA: PlacedDevice,
  devB: PlacedDevice,
  cables: CableConnection[] = []
): number {
  // Determine which device is to the left and which is to the right
  const leftDev = devA.x <= devB.x ? devA : devB;
  const rightDev = devA.x <= devB.x ? devB : devA;

  // Signal categories / cable types on the facing edges:
  // Outputs of left device face rightward towards rightDev
  const leftSideTypes = new Set(leftDev.outputs.map((p) => p.signalCategory));
  // Inputs of right device face leftward towards leftDev
  const rightSideTypes = new Set(rightDev.inputs.map((p) => p.signalCategory));

  // Find all cables connected between devA and devB (in either direction)
  const connectedCables = cables.filter(
    (c) =>
      (c.fromDeviceId === devA.id && c.toDeviceId === devB.id) ||
      (c.fromDeviceId === devB.id && c.toDeviceId === devA.id)
  );
  const connectedCategories = new Set(connectedCables.map((c) => c.signalCategory));

  // Distinct cable types in this raceway corridor.
  // Because like cables may share/overlap a trunk lane, only distinct signal categories
  // require separate parallel 20px vertical raceway lanes.
  const allCorridorTypes = new Set([
    ...leftSideTypes,
    ...rightSideTypes,
    ...connectedCategories,
  ]);

  const effectiveTypesCount = Math.max(
    1,
    allCorridorTypes.size,
    leftSideTypes.size,
    rightSideTypes.size
  );

  // Layout components of the horizontal gap:
  // - BASE_HORIZONTAL_BADGE_CLEARANCE = 200px (100px source stub + 100px destination stub)
  // - CABLE_LANE_WIDTH = 20px per distinct cable type / parallel raceway lane
  // - 40px buffer (2 grid squares) to ensure clean separation between badges and vertical trunks
  const rawGap =
    BASE_HORIZONTAL_BADGE_CLEARANCE +
    effectiveTypesCount * CABLE_LANE_WIDTH +
    40;

  return Math.ceil(rawGap / GRID_SIZE) * GRID_SIZE; // Always snapped to 20px CAD grid (min 260px)
}

export type SignalFlowTier = 0 | 1 | 2;

/**
 * Classifies a device into left-to-right AV signal-flow tiers:
 * - 0 (Left):   Inputs / Sources (computers, video players, cameras, mics, TX)
 * - 1 (Center): In/Out & Infrastructure (network switches, AV controllers, DSPs, switchers/scalers, amps, power)
 * - 2 (Right):  Outputs / Destinations (speakers, displays, projectors, monitors)
 */
export function getDeviceSignalFlowTier(
  device: Pick<PlacedDevice, 'category' | 'inputs' | 'outputs'>
): SignalFlowTier {
  // Explicit category rules take priority (so daisy-chained speakers remain on the right, etc.)
  if (device.category === 'video-source' || device.category === 'audio-source') {
    return 0;
  }
  if (device.category === 'display' || device.category === 'speaker') {
    return 2;
  }
  if (
    device.category === 'network' ||
    device.category === 'control' ||
    device.category === 'video-switch' ||
    device.category === 'dsp' ||
    device.category === 'amplifier' ||
    device.category === 'power'
  ) {
    return 1;
  }

  // Fallback for generic/conferencing equipment: inspect non-power signal port directions
  const signalInCount = device.inputs.filter((p) => !isPowerPort(p)).length;
  const signalOutCount = device.outputs.filter((p) => !isPowerPort(p)).length;

  if (signalInCount === 0 && signalOutCount > 0) return 0;
  if (signalOutCount === 0 && signalInCount > 0) return 2;
  return 1;
}

/**
 * Constrains a device's placement coordinates during dragging or dropping:
 * 1. Enforces a single-space minimum (20px) between vertically adjacent devices in the same column.
 * 2. Enforces horizontal raceway corridor clearance based on cable types between horizontally adjacent blocks.
 * 3. Keeps devices snapped to the 20px CAD grid and inside sheet boundary margins.
 */
export function constrainDevicePosition(
  targetDevId: string,
  candidateX: number,
  candidateY: number,
  targetLayout: DeviceLayout,
  allDevices: PlacedDevice[],
  cables: CableConnection[] = [],
  initialPos?: { x: number; y: number },
  bounds: WorkspaceBounds = WORKSPACE_SAFE_BOUNDS
): { x: number; y: number } {
  let snapX = Math.round(candidateX / GRID_SIZE) * GRID_SIZE;
  let snapY = Math.round(candidateY / GRID_SIZE) * GRID_SIZE;

  // Filter other devices (excluding the one currently being dragged)
  const otherDevices = allDevices.filter((d) => d.id !== targetDevId);

  const thisDev = allDevices.find((d) => d.id === targetDevId) || {
    id: targetDevId,
    x: snapX,
    y: snapY,
    width: targetLayout.deviceWidth,
    height: targetLayout.totalHeight,
    inputs: [],
    outputs: [],
  };

  const wiredMap = new Map<string, Set<string>>();
  for (const c of cables) {
    if (!wiredMap.has(c.fromDeviceId)) wiredMap.set(c.fromDeviceId, new Set());
    if (!wiredMap.has(c.toDeviceId)) wiredMap.set(c.toDeviceId, new Set());
    wiredMap.get(c.fromDeviceId)!.add(c.fromPortId);
    wiredMap.get(c.toDeviceId)!.add(c.toPortId);
  }

  for (const other of otherDevices) {
    const otherLayout = getDeviceLayout(other, {
      wiredPortIds: wiredMap.get(other.id),
    });

    // 1. Vertical Separation Constraint (Single 20px space minimum when sharing column)
    const sharesColumn =
      snapX < other.x + otherLayout.deviceWidth &&
      snapX + targetLayout.deviceWidth > other.x;

    if (sharesColumn) {
      // Forbidden vertical interval: overlapping or within 20px single space gap
      const isTooCloseVertically =
        snapY < other.y + otherLayout.totalHeight + MIN_VERTICAL_DEVICE_GAP &&
        snapY + targetLayout.totalHeight + MIN_VERTICAL_DEVICE_GAP > other.y;

      if (isTooCloseVertically) {
        const wasAbove = initialPos
          ? initialPos.y + targetLayout.totalHeight <= other.y
          : candidateY + targetLayout.totalHeight / 2 < other.y + otherLayout.totalHeight / 2;

        if (wasAbove) {
          // Clamp directly above with 1 grid space (20px) minimum
          snapY = Math.min(snapY, other.y - targetLayout.totalHeight - MIN_VERTICAL_DEVICE_GAP);
        } else {
          // Clamp directly below with 1 grid space (20px) minimum
          snapY = Math.max(snapY, other.y + otherLayout.totalHeight + MIN_VERTICAL_DEVICE_GAP);
        }
      }
    }

    // 2. Horizontal Separation Constraint (Enforcing raceway corridor based on cable types between facing blocks)
    // ONLY check when blocks are actually horizontally adjacent (sharing vertical span)
    const sharesVerticalSpan =
      snapY < other.y + otherLayout.totalHeight &&
      snapY + targetLayout.totalHeight > other.y;

    if (sharesVerticalSpan) {
      const requiredGap = calculateRequiredHorizontalGap(thisDev as PlacedDevice, other, cables);

      const isCollidingHorizontally =
        snapX < other.x + otherLayout.deviceWidth + requiredGap &&
        snapX + targetLayout.deviceWidth + requiredGap > other.x;

      if (isCollidingHorizontally) {
        const wasLeft = initialPos
          ? initialPos.x + targetLayout.deviceWidth <= other.x
          : candidateX + targetLayout.deviceWidth / 2 < other.x + otherLayout.deviceWidth / 2;

        if (wasLeft) {
          // Smooth boundary clamp: cannot penetrate the required raceway corridor on the left
          snapX = Math.min(snapX, other.x - targetLayout.deviceWidth - requiredGap);
        } else {
          // Smooth boundary clamp: cannot penetrate the required raceway corridor on the right
          snapX = Math.max(snapX, other.x + otherLayout.deviceWidth + requiredGap);
        }
      }
    }
  }

  // Keep devices and connector tabs strictly inside the active sheet PDF printable margin
  const minDevX = bounds.minX + targetLayout.maxLeftOutset;
  const maxDevX = Math.max(
    minDevX,
    bounds.maxX - targetLayout.deviceWidth - targetLayout.maxRightOutset
  );
  const minDevY = bounds.minY;
  const maxDevY = Math.max(minDevY, bounds.maxY - targetLayout.totalHeight);
  snapX = Math.max(minDevX, Math.min(maxDevX, snapX));
  snapY = Math.max(minDevY, Math.min(maxDevY, snapY));

  return {
    x: Math.round(snapX / GRID_SIZE) * GRID_SIZE,
    y: Math.round(snapY / GRID_SIZE) * GRID_SIZE,
  };
}

/**
 * Computes topological depth within a set of devices based on intra-sheet cables.
 */
function computeAutoLayoutDepths(
  devices: PlacedDevice[],
  cables: CableConnection[]
): Map<string, number> {
  const deviceIds = new Set(devices.map((d) => d.id));
  const outgoing = new Map<string, Set<string>>();
  const inDegree = new Map<string, number>();

  for (const dev of devices) {
    outgoing.set(dev.id, new Set());
    inDegree.set(dev.id, 0);
  }

  for (const c of cables) {
    if (c.isCrossSheet) continue;
    if (!deviceIds.has(c.fromDeviceId) || !deviceIds.has(c.toDeviceId)) continue;
    if (c.fromDeviceId === c.toDeviceId) continue;
    const targets = outgoing.get(c.fromDeviceId)!;
    if (!targets.has(c.toDeviceId)) {
      targets.add(c.toDeviceId);
      inDegree.set(c.toDeviceId, (inDegree.get(c.toDeviceId) || 0) + 1);
    }
  }

  const depths = new Map<string, number>();
  const queue: string[] = [];

  for (const dev of devices) {
    if ((inDegree.get(dev.id) || 0) === 0) {
      depths.set(dev.id, 0);
      queue.push(dev.id);
    }
  }

  let guard = 0;
  const maxGuard = devices.length * devices.length + 10;
  while (queue.length > 0 && guard++ < maxGuard) {
    const cur = queue.shift()!;
    const curDepth = depths.get(cur) ?? 0;
    const targets = outgoing.get(cur);
    if (!targets) continue;
    for (const next of targets) {
      const candidate = curDepth + 1;
      if (candidate > (depths.get(next) ?? -1)) {
        depths.set(next, candidate);
      }
      const nextIn = (inDegree.get(next) || 1) - 1;
      inDegree.set(next, nextIn);
      if (nextIn === 0) queue.push(next);
    }
  }

  for (const dev of devices) {
    if (!depths.has(dev.id)) {
      depths.set(dev.id, 0);
    }
  }
  return depths;
}

/**
 * Returns the vertical offset (relative to device top Y) of a specific port on a device layout.
 */
export function getDevicePortLocalY(
  device: PlacedDevice,
  portId: string,
  wiredPortIds?: Set<string>,
  euroblockMode: EuroblockDisplayMode = 'wired'
): number {
  const layout = getDeviceLayout(device, { wiredPortIds, euroblockMode });
  if (layout.powerPortPosition && layout.powerPortPosition.port.id === portId) {
    return layout.powerPortPosition.y;
  }
  const inMatch = layout.signalInputPositions.find((p) => p.port.id === portId);
  if (inMatch) return inMatch.y;
  const outMatch = layout.outputPositions.find((p) => p.port.id === portId);
  if (outMatch) return outMatch.y;
  return layout.totalHeight / 2;
}

export interface DevicePortCoordinateEntry {
  left?: { x: number; y: number };
  right?: { x: number; y: number };
}

export function getDevicePortCoordinateKey(deviceId: string, portId: string): string {
  return `${deviceId}\u0000${portId}`;
}

/**
 * Builds every device layout once for a sheet so obstacles, port hit-testing, and cable routing
 * share the same geometry (including wired Euroblock expansion).
 */
export function buildDeviceLayoutMap(
  devices: PlacedDevice[],
  options: {
    wiredPortMap?: Map<string, Set<string>>;
    euroblockMode?: EuroblockDisplayMode;
  } = {}
): Map<string, DeviceLayout> {
  const { wiredPortMap, euroblockMode = 'wired' } = options;
  const map = new Map<string, DeviceLayout>();
  for (const device of devices) {
    map.set(
      device.id,
      getDeviceLayout(device, {
        wiredPortIds: wiredPortMap?.get(device.id),
        euroblockMode,
      })
    );
  }
  return map;
}

/**
 * Precomputes absolute grid-locked port centers per device and side.
 * Gives cable render/routing O(1) lookups instead of rescanning every device and port.
 */
export function buildDevicePortCoordinateIndex(
  devices: PlacedDevice[],
  layoutByDeviceId: Map<string, DeviceLayout>
): Map<string, DevicePortCoordinateEntry> {
  const map = new Map<string, DevicePortCoordinateEntry>();
  for (const device of devices) {
    const layout = layoutByDeviceId.get(device.id);
    if (!layout) continue;
    const devX = Math.round(device.x / 20) * 20;
    const devY = Math.round(device.y / 20) * 20;

    for (const entry of layout.outputPositions) {
      const key = getDevicePortCoordinateKey(device.id, entry.port.id);
      const existing = map.get(key) || {};
      existing.right = {
        x: devX + layout.deviceWidth + entry.outsetX,
        y: devY + entry.y,
      };
      map.set(key, existing);
    }
    if (layout.powerPortPosition) {
      const key = getDevicePortCoordinateKey(device.id, layout.powerPortPosition.port.id);
      const existing = map.get(key) || {};
      existing.left = {
        x: devX - layout.powerPortPosition.outsetX,
        y: devY + layout.powerPortPosition.y,
      };
      map.set(key, existing);
    }
    for (const entry of layout.signalInputPositions) {
      const key = getDevicePortCoordinateKey(device.id, entry.port.id);
      const existing = map.get(key) || {};
      existing.left = {
        x: devX - entry.outsetX,
        y: devY + entry.y,
      };
      map.set(key, existing);
    }
  }
  return map;
}

/**
 * Orders devices inside a vertical column so each device's connected ports line up
 * vertically with the actual port heights on already-placed neighbor devices (barycenter ordering).
 * Minimizes cable crossings and vertical climbs without changing column membership.
 */
export function orderColumnByConnectedPorts(
  col: PlacedDevice[],
  cables: CableConnection[],
  referenceById: Map<string, PlacedDevice>,
  wiredMap: Map<string, Set<string>>,
  euroblockMode: EuroblockDisplayMode = 'wired'
): PlacedDevice[] {
  if (col.length <= 1 || referenceById.size === 0 || cables.length === 0) {
    return [...col];
  }

  const colIds = new Set(col.map((d) => d.id));
  const scores = new Map<string, { sum: number; count: number; minRefY: number }>();

  for (const c of cables) {
    const fromInCol = colIds.has(c.fromDeviceId);
    const toInCol = colIds.has(c.toDeviceId);
    if (fromInCol === toInCol) continue;

    const devId = fromInCol ? c.fromDeviceId : c.toDeviceId;
    const devPortId = fromInCol ? c.fromPortId : c.toPortId;
    const refId = fromInCol ? c.toDeviceId : c.fromDeviceId;
    const refPortId = fromInCol ? c.toPortId : c.fromPortId;

    const dev = col.find((d) => d.id === devId);
    const ref = referenceById.get(refId);
    if (!dev || !ref) continue;

    const refPortY =
      ref.y + getDevicePortLocalY(ref, refPortId, wiredMap.get(ref.id), euroblockMode);
    const devLocalY = getDevicePortLocalY(dev, devPortId, wiredMap.get(dev.id), euroblockMode);
    const idealTopY = refPortY - devLocalY;

    const entry = scores.get(devId);
    if (entry) {
      entry.sum += idealTopY;
      entry.count += 1;
      entry.minRefY = Math.min(entry.minRefY, refPortY);
    } else {
      scores.set(devId, { sum: idealTopY, count: 1, minRefY: refPortY });
    }
  }

  if (scores.size === 0) return [...col];

  const originalIndex = new Map(col.map((d, i) => [d.id, i]));
  return [...col].sort((a, b) => {
    const sa = scores.get(a.id);
    const sb = scores.get(b.id);
    if (sa && sb) {
      const avgA = sa.sum / sa.count;
      const avgB = sb.sum / sb.count;
      if (Math.abs(avgA - avgB) > 1) return avgA - avgB;
      if (Math.abs(sa.minRefY - sb.minRefY) > 1) return sa.minRefY - sb.minRefY;
    } else if (sa && !sb) {
      return -1;
    } else if (!sa && sb) {
      return 1;
    }
    return (originalIndex.get(a.id) ?? 0) - (originalIndex.get(b.id) ?? 0);
  });
}

/**
 * Computes a grid-snapped starting Y coordinate for a vertical column so its connected
 * ports align as closely as possible horizontally with already-placed neighbor ports,
 * strictly clamped inside [minY, maxY].
 */
export function computeAlignedColumnStartY(
  col: PlacedDevice[],
  cables: CableConnection[],
  referenceById: Map<string, PlacedDevice>,
  wiredMap: Map<string, Set<string>>,
  euroblockMode: EuroblockDisplayMode,
  minY: number,
  maxY: number,
  fallbackStartY: number,
  passThroughYs: number[] = []
): number {
  if (col.length === 0) return minY;

  const colHeights = col.map((dev) =>
    getDeviceLayout(dev, { wiredPortIds: wiredMap.get(dev.id), euroblockMode }).totalHeight
  );
  const totalColH =
    colHeights.reduce((sum, h) => sum + h, 0) +
    Math.max(0, col.length - 1) * MIN_VERTICAL_DEVICE_GAP;
  const maxAllowedStart = Math.max(minY, maxY - totalColH);

  const relTopById = new Map<string, number>();
  let relY = 0;
  for (let i = 0; i < col.length; i++) {
    relTopById.set(col[i].id, relY);
    relY += colHeights[i] + MIN_VERTICAL_DEVICE_GAP;
  }

  let shiftSum = 0;
  let shiftCount = 0;
  for (const c of cables) {
    const fromInCol = relTopById.has(c.fromDeviceId);
    const toInCol = relTopById.has(c.toDeviceId);
    if (fromInCol === toInCol) continue;

    const devId = fromInCol ? c.fromDeviceId : c.toDeviceId;
    const devPortId = fromInCol ? c.fromPortId : c.toPortId;
    const refId = fromInCol ? c.toDeviceId : c.fromDeviceId;
    const refPortId = fromInCol ? c.toPortId : c.fromPortId;

    const dev = col.find((d) => d.id === devId);
    const ref = referenceById.get(refId);
    if (!dev || !ref) continue;

    const refPortY =
      ref.y + getDevicePortLocalY(ref, refPortId, wiredMap.get(ref.id), euroblockMode);
    const devRelPortY =
      (relTopById.get(devId) ?? 0) +
      getDevicePortLocalY(dev, devPortId, wiredMap.get(dev.id), euroblockMode);

    shiftSum += refPortY - devRelPortY;
    shiftCount += 1;
  }

  const target = shiftCount > 0 ? shiftSum / shiftCount : fallbackStartY;
  const clamped = Math.max(minY, Math.min(maxAllowedStart, target));
  const idealStart = Math.round(clamped / GRID_SIZE) * GRID_SIZE;

  if (passThroughYs.length === 0) {
    return idealStart;
  }

  const countBlockedRays = (startY: number) => {
    let blocked = 0;
    for (const ry of passThroughYs) {
      let curY = startY;
      for (let i = 0; i < col.length; i++) {
        const top = curY;
        const bottom = curY + colHeights[i];
        if (ry >= top - 10 && ry <= bottom + 10) {
          blocked++;
          break;
        }
        curY += colHeights[i] + MIN_VERTICAL_DEVICE_GAP;
      }
    }
    return blocked;
  };

  if (countBlockedRays(idealStart) === 0) {
    return idealStart;
  }

  const gridMin = Math.ceil(minY / GRID_SIZE) * GRID_SIZE;
  const gridMax = Math.floor(maxAllowedStart / GRID_SIZE) * GRID_SIZE;
  let bestStart = idealStart;
  let bestScore = countBlockedRays(idealStart) * 10000;

  for (let cand = gridMin; cand <= gridMax; cand += GRID_SIZE) {
    const score = countBlockedRays(cand) * 10000 + Math.abs(cand - idealStart);
    if (score < bestScore) {
      bestScore = score;
      bestStart = cand;
    }
  }

  return bestStart;
}


/**
 * Automatically lays out all devices on a sheet following AV signal flow:
 * - Left column(s):   Inputs / Sources (computers, video players, cameras, mics, etc.)
 * - Center column(s): In/Out & Infrastructure (switches, controllers, DSPs, switchers/scalers, amps)
 * - Right column(s):  Outputs / Destinations (speakers, displays, projectors)
 * Enforces 20px vertical spacing, distinct-cable-type raceway corridors, and keeps
 * every device strictly inside the 0.75" PDF printable margin.
 */
export function autoSpaceSheetDevices(
  devices: PlacedDevice[],
  cables: CableConnection[] = [],
  euroblockMode: EuroblockDisplayMode = 'wired',
  bounds: WorkspaceBounds = WORKSPACE_SAFE_BOUNDS
): PlacedDevice[] {
  if (devices.length === 0) return devices;

  const wiredMap = new Map<string, Set<string>>();
  for (const c of cables) {
    if (!wiredMap.has(c.fromDeviceId)) wiredMap.set(c.fromDeviceId, new Set());
    if (!wiredMap.has(c.toDeviceId)) wiredMap.set(c.toDeviceId, new Set());
    wiredMap.get(c.fromDeviceId)!.add(c.fromPortId);
    wiredMap.get(c.toDeviceId)!.add(c.toPortId);
  }

  const depths = computeAutoLayoutDepths(devices, cables);
  const maxUsableHeight = bounds.maxY - bounds.minY;

  // Group into primary signal-flow tiers: 0 = Inputs, 1 = Center In/Out, 2 = Outputs
  const tierBuckets: PlacedDevice[][] = [[], [], []];
  for (const dev of devices) {
    tierBuckets[getDeviceSignalFlowTier(dev)].push(dev);
  }

  // Build ordered columns respecting tiers left-to-right and wrapping tall tiers into sub-columns
  const columns: PlacedDevice[][] = [];
  for (let tier = 0; tier < 3; tier++) {
    const items = tierBuckets[tier];
    if (items.length === 0) continue;

    // Within center tier (in/out), split by topological depth when devices feed into each other
    // (e.g., Video Switcher -> Amplifier). Within source/output tiers, keep sorted cleanly by Y.
    items.sort((a, b) => {
      if (tier === 1) {
        const da = depths.get(a.id) ?? 0;
        const db = depths.get(b.id) ?? 0;
        if (da !== db) return da - db;
      }
      return a.y - b.y || a.x - b.x;
    });

    if (tier === 1) {
      // Group center infrastructure by distinct depth stage so wired chains flow left-to-right
      const stageMap = new Map<number, PlacedDevice[]>();
      for (const dev of items) {
        const d = depths.get(dev.id) ?? 0;
        const arr = stageMap.get(d);
        if (arr) arr.push(dev);
        else stageMap.set(d, [dev]);
      }
      const stages = Array.from(stageMap.keys()).sort((a, b) => a - b);
      for (const st of stages) {
        const stageItems = stageMap.get(st)!;
        stageItems.sort((a, b) => a.y - b.y);
        let col: PlacedDevice[] = [];
        let colH = 0;
        for (const dev of stageItems) {
          const lay = getDeviceLayout(dev, { wiredPortIds: wiredMap.get(dev.id), euroblockMode });
          if (col.length > 0 && colH + MIN_VERTICAL_DEVICE_GAP + lay.totalHeight > maxUsableHeight) {
            columns.push(col);
            col = [dev];
            colH = lay.totalHeight;
          } else {
            colH += (col.length > 0 ? MIN_VERTICAL_DEVICE_GAP : 0) + lay.totalHeight;
            col.push(dev);
          }
        }
        if (col.length > 0) columns.push(col);
      }
    } else {
      let col: PlacedDevice[] = [];
      let colH = 0;
      for (const dev of items) {
        const lay = getDeviceLayout(dev, { wiredPortIds: wiredMap.get(dev.id), euroblockMode });
        if (col.length > 0 && colH + MIN_VERTICAL_DEVICE_GAP + lay.totalHeight > maxUsableHeight) {
          columns.push(col);
          col = [dev];
          colH = lay.totalHeight;
        } else {
          colH += (col.length > 0 ? MIN_VERTICAL_DEVICE_GAP : 0) + lay.totalHeight;
          col.push(dev);
        }
      }
      if (col.length > 0) columns.push(col);
    }
  }

  // First compute column widths, left/right port outsets, and inter-column raceway gaps
  const colMetrics = columns.map((col) => {
    let maxW = 0;
    let maxLeftOutset = 0;
    let maxRightOutset = 0;
    for (const dev of col) {
      const lay = getDeviceLayout(dev, { wiredPortIds: wiredMap.get(dev.id), euroblockMode });
      maxW = Math.max(maxW, lay.deviceWidth);
      maxLeftOutset = Math.max(maxLeftOutset, lay.maxLeftOutset);
      maxRightOutset = Math.max(maxRightOutset, lay.maxRightOutset);
    }
    return { maxW, maxLeftOutset, maxRightOutset };
  });

  const colGaps: number[] = [];
  for (let cIdx = 0; cIdx < columns.length - 1; cIdx++) {
    let maxReqGap = BASE_HORIZONTAL_BADGE_CLEARANCE + 40; // minimum 240px
    for (const devA of columns[cIdx]) {
      for (const devB of columns[cIdx + 1]) {
        const req = calculateRequiredHorizontalGap(devA, devB, cables);
        maxReqGap = Math.max(maxReqGap, req);
      }
    }
    colGaps.push(maxReqGap);
  }

  // Lay out columns left-to-right starting inside the active sheet PDF printable margin
  const firstLeftPad = bounds.minX + Math.max(40, colMetrics[0].maxLeftOutset);
  let currentX = Math.ceil(firstLeftPad / GRID_SIZE) * GRID_SIZE;
  const updatedById = new Map<string, PlacedDevice>();

  // If total width exceeds printable right margin, gently tighten inter-column gaps down to badge clearance floor
  const totalWidthNeeded =
    colMetrics.reduce((s, m) => s + m.maxW, 0) + colGaps.reduce((s, g) => s + g, 0);
  const maxRightEdge =
    bounds.maxX -
    Math.max(40, colMetrics[colMetrics.length - 1].maxRightOutset);
  const availableWidth = Math.max(200, maxRightEdge - currentX);
  if (columns.length > 1 && totalWidthNeeded > availableWidth) {
    const excess = totalWidthNeeded - availableWidth;
    const minGapFloor = BASE_HORIZONTAL_BADGE_CLEARANCE + 20;
    const reducibleTotal = colGaps.reduce((s, g) => s + Math.max(0, g - minGapFloor), 0);
    if (reducibleTotal > 0) {
      const ratio = Math.min(1, excess / reducibleTotal);
      for (let i = 0; i < colGaps.length; i++) {
        const reducible = Math.max(0, colGaps[i] - minGapFloor);
        colGaps[i] = Math.floor((colGaps[i] - reducible * ratio) / GRID_SIZE) * GRID_SIZE;
      }
    }
  }

  const colXs: number[] = [];
  for (let cIdx = 0; cIdx < columns.length; cIdx++) {
    const metrics = colMetrics[cIdx];
    const clampedColX = Math.max(
      bounds.minX + metrics.maxLeftOutset,
      Math.min(bounds.maxX - metrics.maxW - metrics.maxRightOutset, currentX)
    );
    const snappedColX = Math.round(clampedColX / GRID_SIZE) * GRID_SIZE;
    colXs.push(snappedColX);
    if (cIdx < columns.length - 1) {
      currentX = snappedColX + metrics.maxW + colGaps[cIdx];
    }
  }

  // Pick the column with the highest cable fan-out as the vertical ordering anchor
  // (e.g., the main video switcher / matrix / DSP hub).
  const degByDev = new Map<string, number>();
  for (const c of cables) {
    degByDev.set(c.fromDeviceId, (degByDev.get(c.fromDeviceId) || 0) + 1);
    degByDev.set(c.toDeviceId, (degByDev.get(c.toDeviceId) || 0) + 1);
  }
  let anchorIdx = 0;
  let bestAnchorDeg = -1;
  for (let i = 0; i < columns.length; i++) {
    const colDeg = columns[i].reduce((s, d) => s + (degByDev.get(d.id) || 0), 0);
    if (colDeg > bestAnchorDeg) {
      bestAnchorDeg = colDeg;
      anchorIdx = i;
    }
  }

  const placeColumnAtY = (cIdx: number, col: PlacedDevice[], startY: number) => {
    const colX = colXs[cIdx];
    let curY = startY;
    for (const dev of col) {
      const layout = getDeviceLayout(dev, {
        wiredPortIds: wiredMap.get(dev.id),
        euroblockMode,
      });
      const clampedY = Math.max(
        bounds.minY,
        Math.min(bounds.maxY - layout.totalHeight, curY)
      );
      updatedById.set(dev.id, {
        ...dev,
        x: colX,
        y: Math.round(clampedY / GRID_SIZE) * GRID_SIZE,
      });
      curY += layout.totalHeight + MIN_VERTICAL_DEVICE_GAP;
    }
  };

  const defaultStartYForCol = (col: PlacedDevice[]): number => {
    const totalColH =
      col.reduce((sum, dev) => {
        const lay = getDeviceLayout(dev, { wiredPortIds: wiredMap.get(dev.id), euroblockMode });
        return sum + lay.totalHeight;
      }, 0) +
      Math.max(0, col.length - 1) * MIN_VERTICAL_DEVICE_GAP;
    if (totalColH < maxUsableHeight) {
      return Math.max(
        bounds.minY,
        Math.round(
          (bounds.minY + Math.min(80, (maxUsableHeight - totalColH) * 0.15)) /
            GRID_SIZE
        ) * GRID_SIZE
      );
    }
    return bounds.minY;
  };

  // Place anchor column first, then sweep outward (left & right) ordering each column
  // by the actual port Y positions of its already-placed connected neighbors.
  placeColumnAtY(anchorIdx, columns[anchorIdx], defaultStartYForCol(columns[anchorIdx]));

  for (let cIdx = anchorIdx + 1; cIdx < columns.length; cIdx++) {
    const ordered = orderColumnByConnectedPorts(
      columns[cIdx],
      cables,
      updatedById,
      wiredMap,
      euroblockMode
    );
    columns[cIdx] = ordered;
    const alignedY = computeAlignedColumnStartY(
      ordered,
      cables,
      updatedById,
      wiredMap,
      euroblockMode,
      bounds.minY,
      bounds.maxY,
      defaultStartYForCol(ordered)
    );
    placeColumnAtY(cIdx, ordered, alignedY);
  }

  for (let cIdx = anchorIdx - 1; cIdx >= 0; cIdx--) {
    const ordered = orderColumnByConnectedPorts(
      columns[cIdx],
      cables,
      updatedById,
      wiredMap,
      euroblockMode
    );
    columns[cIdx] = ordered;
    const alignedY = computeAlignedColumnStartY(
      ordered,
      cables,
      updatedById,
      wiredMap,
      euroblockMode,
      bounds.minY,
      bounds.maxY,
      defaultStartYForCol(ordered)
    );
    placeColumnAtY(cIdx, ordered, alignedY);
  }

  return devices.map((d) => updatedById.get(d.id) || d);
}
