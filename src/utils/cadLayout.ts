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

export const GRID_SIZE = 20;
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

  // Total distinct cable types in this raceway corridor
  const allCorridorTypes = new Set([
    ...leftSideTypes,
    ...rightSideTypes,
    ...connectedCategories,
  ]);

  // Take into account the number of cable types on each side of the device:
  // Each distinct cable type that exists on either facing side or connects between them
  // requires its own dedicated parallel trunk lane so cables never overlap or behave strangely.
  const effectiveTypesCount = Math.max(
    1,
    allCorridorTypes.size,
    leftSideTypes.size,
    rightSideTypes.size,
    connectedCables.length
  );

  // Layout components of the horizontal gap:
  // - BASE_HORIZONTAL_BADGE_CLEARANCE = 200px (100px source stub + 100px destination stub)
  // - CABLE_LANE_WIDTH = 20px per distinct cable type / parallel raceway lane
  // - 40px buffer (2 grid squares) to ensure clean separation between badges and vertical trunks
  const rawGap =
    BASE_HORIZONTAL_BADGE_CLEARANCE +
    effectiveTypesCount * CABLE_LANE_WIDTH +
    40;

  return Math.ceil(rawGap / GRID_SIZE) * GRID_SIZE; // Always snapped to 20px CAD grid (min 220px)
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
  initialPos?: { x: number; y: number }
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

  // Keep devices strictly within canvas bounds
  snapX = Math.max(60, Math.min(3200 - targetLayout.deviceWidth - 60, snapX));
  snapY = Math.max(20, Math.min(2400 - targetLayout.totalHeight - 20, snapY));

  return {
    x: Math.round(snapX / GRID_SIZE) * GRID_SIZE,
    y: Math.round(snapY / GRID_SIZE) * GRID_SIZE,
  };
}

/**
 * Automatically adjusts all device positions on a sheet so that:
 * 1. Vertically stacked devices maintain at least a single 20px grid space.
 * 2. Horizontally adjacent devices maintain the required raceway corridor based on cable counts/types.
 */
export function autoSpaceSheetDevices(
  devices: PlacedDevice[],
  cables: CableConnection[] = [],
  euroblockMode: EuroblockDisplayMode = 'wired'
): PlacedDevice[] {
  if (devices.length <= 1) return devices;

  const wiredMap = new Map<string, Set<string>>();
  for (const c of cables) {
    if (!wiredMap.has(c.fromDeviceId)) wiredMap.set(c.fromDeviceId, new Set());
    if (!wiredMap.has(c.toDeviceId)) wiredMap.set(c.toDeviceId, new Set());
    wiredMap.get(c.fromDeviceId)!.add(c.fromPortId);
    wiredMap.get(c.toDeviceId)!.add(c.toPortId);
  }

  // Group devices into horizontal columns (within 100px X of each other)
  const sortedByX = [...devices].sort((a, b) => a.x - b.x);
  const columns: PlacedDevice[][] = [];

  for (const dev of sortedByX) {
    let placed = false;
    for (const col of columns) {
      if (Math.abs(col[0].x - dev.x) < 100) {
        col.push(dev);
        placed = true;
        break;
      }
    }
    if (!placed) {
      columns.push([dev]);
    }
  }

  // Adjust each column vertically (enforcing 20px single space gap between blocks)
  let currentX = Math.round(columns[0][0].x / GRID_SIZE) * GRID_SIZE;
  const updatedDevices: PlacedDevice[] = [];

  for (let cIdx = 0; cIdx < columns.length; cIdx++) {
    const col = columns[cIdx];
    col.sort((a, b) => a.y - b.y);

    let currentY = Math.round(col[0].y / GRID_SIZE) * GRID_SIZE;

    // Find the max width of this column
    let maxColWidth = 0;

    for (let rIdx = 0; rIdx < col.length; rIdx++) {
      const dev = col[rIdx];
      const layout = getDeviceLayout(dev, {
        wiredPortIds: wiredMap.get(dev.id),
        euroblockMode,
      });
      maxColWidth = Math.max(maxColWidth, layout.deviceWidth);

      if (rIdx > 0) {
        currentY = Math.max(currentY, currentY + MIN_VERTICAL_DEVICE_GAP);
      }

      updatedDevices.push({
        ...dev,
        x: currentX,
        y: currentY,
      });

      currentY += layout.totalHeight + MIN_VERTICAL_DEVICE_GAP;
    }

    // Determine required gap to the next column
    if (cIdx < columns.length - 1) {
      const nextCol = columns[cIdx + 1];
      let maxReqGap = BASE_HORIZONTAL_BADGE_CLEARANCE + 40; // minimum 240px

      for (const devA of col) {
        for (const devB of nextCol) {
          const req = calculateRequiredHorizontalGap(devA, devB, cables);
          maxReqGap = Math.max(maxReqGap, req);
        }
      }

      currentX += maxColWidth + maxReqGap;
    }
  }

  return updatedDevices;
}
