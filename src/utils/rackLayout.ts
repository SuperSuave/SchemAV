import {
  PlacedDevice,
  RackAccessory,
  RackAccessoryType,
  EquipmentCategory,
  RackWidthFraction,
  RsuShelfRow,
} from '../types/cad';
import { FalseFrontCounts, RsuShelfLayout } from './rsuShelf';

export type RackItemWidth = RackWidthFraction;
export type RackViewMode = 'standard' | 'compact' | 'fit';
export type RackElevationFace = 'front' | 'rear';

export interface MountedRackItem {
  id: string;
  kind: 'device' | 'accessory';
  name: string;
  subtitle: string;
  deviceTag?: string;
  uStart: number;
  uHeight: number;
  rackWidth: RackItemWidth;
  rackHorizontalPosition: number;
  rackDepthInches?: number;
  /** When set on a device, this device is bolted onto the matching Extron RSU shelf accessory */
  rackShelfId?: string;
  /** 0..7 starting 1/8-rack bay index inside parent RSU shelf */
  rackShelfBay?: number;
  /** 'front' | 'rear' row inside parent RSU shelf */
  rackShelfRow?: RsuShelfRow;
  category?: EquipmentCategory;
  accessoryType?: RackAccessoryType;
  powerWatts: number;
  /** Effective #10-32 rack rail screws for this item (0 when shelf-mounted) */
  rackScrewCount?: number;
  /** Explicit user or template #10-32 override (undefined = automatic EIA default) */
  rackScrewCountOverride?: number;
  deviceRef?: PlacedDevice;
  accessoryRef?: RackAccessory;
  /** Computed RSU shelf layout (attached to rsu-shelf accessories) */
  rsuLayout?: RsuShelfLayout;
}

export interface RackRailEarConfig {
  left: boolean;
  right: boolean;
  leftScrews: number;
  rightScrews: number;
  totalScrews: number;
}

export interface RackOccupancyResult {
  occupiedSlots: Set<number>;
  conflictingSlots: Set<number>;
  outOfBoundsIds: Set<string>;
  slotMatrix: Map<number, (string | null)[]>;
  totalUsedRu: number;
}

export interface DropSpanPreview {
  startU: number;
  endU: number;
  uHeight: number;
  rackWidth: RackItemWidth;
  horizontalPos: number;
  hasConflict: boolean;
  /** Set when hovering a fractional 1U device over an Extron RSU shelf bay */
  targetRsuShelfId?: string;
  targetRsuBay?: number;
  targetRsuRow?: RsuShelfRow;
}

export interface RackMetricsSummary {
  usedRu: number;
  freeRu: number;
  utilizationPct: number;
  totalWatts: number;
  btuPerHour: number;
  amps120v: number;
  hardwareCount: number;
  blankCount: number;
  ventedBlankCount: number;
  solidBlankCount: number;
  shelfCount: number;
  rsuShelfCount: number;
  falseFrontCounts: FalseFrontCounts;
  cableManagerCount: number;
  conflictSlotCount: number;
  outOfBoundsCount: number;
  /** Total #10-32 rack rail machine screws across mounted hardware, RSU shelves, and accessories */
  screw1032Count: number;
  screw1032Hardware: number;
  screw1032Rsu: number;
  screw1032Accessories: number;
  /** Total #4-40 x 3/16" screws used on Extron RSU shelves (2 per device + 2 per false front) */
  screw440Count: number;
  screw440Devices: number;
  screw440FalseFronts: number;
}

export const STANDARD_RACK_HEIGHTS = [12, 16, 18, 21, 24, 32, 36, 42, 48] as const;

export const MIN_RACK_HEIGHT = 4;
export const MAX_RACK_HEIGHT = 54;

/**
 * Clamp a rack height value to valid EIA bounds [4U..54U].
 */
export function clampRackHeight(height: number): number {
  if (!Number.isFinite(height)) return 24;
  return Math.min(MAX_RACK_HEIGHT, Math.max(MIN_RACK_HEIGHT, Math.round(height)));
}

/**
 * Determine how many rack units a PlacedDevice occupies (0 = non-rackmount).
 */
export function getDeviceRackUnits(dev: PlacedDevice): number {
  if (typeof dev.rackUnits === 'number') {
    return Math.max(0, Math.round(dev.rackUnits));
  }
  return dev.location?.toLowerCase().includes('rack') ? 1 : 0;
}

/**
 * Return the 0..7 eighth-rack columns covered by a given width & horizontal slot index.
 * Preserves legacy slot indices:
 *  - full:    0 -> [0..7]
 *  - half:    0 -> [0..3], 1 -> [4..7]
 *  - quarter: 0 -> [0,1], 1 -> [2,3], 2 -> [4,5], 3 -> [6,7]
 *  - eighth:  0..7 -> [slot]
 */
export function getCoveredColumns(
  rackWidth: RackItemWidth = 'full',
  horizontalPos = 0
): number[] {
  if (rackWidth === 'half') {
    return horizontalPos % 2 === 1 ? [4, 5, 6, 7] : [0, 1, 2, 3];
  }
  if (rackWidth === 'quarter') {
    const slot = ((horizontalPos % 4) + 4) % 4;
    return [slot * 2, slot * 2 + 1];
  }
  if (rackWidth === 'eighth') {
    const slot = ((horizontalPos % 8) + 8) % 8;
    return [slot];
  }
  return [0, 1, 2, 3, 4, 5, 6, 7];
}

/**
 * Normalize a horizontal position index to the valid range for the given rack width.
 */
export function normalizeHorizontalPosition(
  rackWidth: RackItemWidth,
  horizontalPos = 0
): number {
  if (rackWidth === 'full') return 0;
  if (rackWidth === 'half') return horizontalPos % 2 === 1 ? 1 : 0;
  if (rackWidth === 'quarter') return ((horizontalPos % 4) + 4) % 4;
  return ((horizontalPos % 8) + 8) % 8;
}

/**
 * Compute standard EIA-310-E #10-32 rack rail screw count for a rackmount item.
 *  - Devices bolted to an Extron RSU shelf use 0 #10-32 screws (fastened with 2x #4-40 to the shelf).
 *  - Extron RSU shelves use 4 #10-32 screws (2 per 19" ear, per Extron 68-195-01 Fig. 2).
 *  - Full-width 1U-2U hardware & accessories use 4; 3U uses 6; 4U+ uses 8.
 *  - Standalone fractional units touching only one rail use half (2 for 1U-2U, 3 for 3U, 4 for 4U+);
 *    interior units touching neither rail use 0.
 */
export function getDefaultRackScrewCount(params: {
  kind: 'device' | 'accessory';
  uHeight: number;
  rackWidth?: RackItemWidth;
  horizontalPos?: number;
  accessoryType?: RackAccessoryType;
  isShelfMounted?: boolean;
}): number {
  if (params.isShelfMounted) return 0;
  if (params.accessoryType === 'rsu-shelf') return 4;

  const width: RackItemWidth = params.kind === 'accessory' ? 'full' : params.rackWidth || 'full';
  let boltedSides = 2;
  if (width !== 'full') {
    const cols = getCoveredColumns(width, params.horizontalPos ?? 0);
    const touchesLeft = cols.includes(0);
    const touchesRight = cols.includes(7);
    boltedSides = (touchesLeft ? 1 : 0) + (touchesRight ? 1 : 0);
  }
  if (boltedSides === 0) return 0;

  const u = Math.max(1, Math.round(params.uHeight || 1));
  const perSide = u <= 2 ? 2 : u === 3 ? 3 : 4;
  return boltedSides * perSide;
}

/**
 * Return the effective #10-32 rack rail screw count for a mounted item,
 * honoring explicit device/accessory overrides while enforcing 0 #10-32 on RSU shelf-mounted devices.
 */
export function getItemRackScrewCount(
  item: Pick<
    MountedRackItem,
    | 'kind'
    | 'uHeight'
    | 'rackWidth'
    | 'rackHorizontalPosition'
    | 'accessoryType'
    | 'rackShelfId'
    | 'rackScrewCount'
    | 'rackScrewCountOverride'
    | 'deviceRef'
    | 'accessoryRef'
  >,
  activeRsuShelfIds?: Set<string>
): number {
  const isShelfMounted =
    item.kind === 'device' &&
    Boolean(item.rackShelfId) &&
    (!activeRsuShelfIds || activeRsuShelfIds.has(item.rackShelfId!));

  if (isShelfMounted) return 0;

  const explicitOverride =
    typeof item.rackScrewCountOverride === 'number'
      ? item.rackScrewCountOverride
      : item.kind === 'device'
      ? item.deviceRef?.rackScrewCount
      : item.accessoryRef?.rackScrewCount;

  if (
    typeof explicitOverride === 'number' &&
    Number.isFinite(explicitOverride) &&
    explicitOverride >= 0
  ) {
    return Math.round(explicitOverride);
  }

  if (
    typeof item.rackScrewCount === 'number' &&
    Number.isFinite(item.rackScrewCount) &&
    item.rackScrewCount >= 0
  ) {
    return Math.round(item.rackScrewCount);
  }

  return getDefaultRackScrewCount({
    kind: item.kind,
    uHeight: item.uHeight,
    rackWidth: item.rackWidth,
    horizontalPos: item.rackHorizontalPosition,
    accessoryType: item.accessoryType,
    isShelfMounted: false,
  });
}

/**
 * Determine which EIA rails (Left / Right) receive protruding mounting ears and how many
 * #10-32 screw heads render on each wing so visual hardware matches the fastener BOM 1:1.
 */
export function getItemRailEars(
  item: Pick<
    MountedRackItem,
    | 'kind'
    | 'uHeight'
    | 'rackWidth'
    | 'rackHorizontalPosition'
    | 'accessoryType'
    | 'rackShelfId'
    | 'rackScrewCount'
    | 'rackScrewCountOverride'
    | 'deviceRef'
    | 'accessoryRef'
  >,
  activeRsuShelfIds?: Set<string>
): RackRailEarConfig {
  const totalScrews = getItemRackScrewCount(item, activeRsuShelfIds);
  if (totalScrews <= 0) {
    return { left: false, right: false, leftScrews: 0, rightScrews: 0, totalScrews: 0 };
  }

  const width: RackItemWidth = item.kind === 'accessory' ? 'full' : item.rackWidth || 'full';
  let left = true;
  let right = true;
  if (width !== 'full') {
    const cols = getCoveredColumns(width, item.rackHorizontalPosition ?? 0);
    left = cols.includes(0);
    right = cols.includes(7);
  }

  if (left && right) {
    const leftScrews = Math.ceil(totalScrews / 2);
    const rightScrews = Math.floor(totalScrews / 2);
    return { left: true, right: true, leftScrews, rightScrews, totalScrews };
  }
  if (left) {
    return { left: true, right: false, leftScrews: totalScrews, rightScrews: 0, totalScrews };
  }
  if (right) {
    return { left: false, right: true, leftScrews: 0, rightScrews: totalScrews, totalScrews };
  }
  return { left: false, right: false, leftScrews: 0, rightScrews: 0, totalScrews: 0 };
}

/**
 * Compute per-U 8-column slot matrix, occupied rows, column-level conflicts, and out-of-bounds items.
 * Devices bolted to an existing RSU shelf share the parent shelf's U slot without colliding against it;
 * intra-shelf bay overlaps are surfaced on the parent shelf's U slot.
 */
export function computeSlotOccupancy(
  items: MountedRackItem[],
  rackHeight: number
): RackOccupancyResult {
  const slotMatrix = new Map<number, (string | null)[]>();
  const conflicts = new Set<number>();
  const outOfBoundsIds = new Set<string>();

  const existingRsuShelfIds = new Set(
    items
      .filter((i) => i.kind === 'accessory' && i.accessoryType === 'rsu-shelf')
      .map((i) => i.id)
  );

  for (const item of items) {
    // Shelf-mounted devices occupy bays inside their parent RSU shelf (not separate EIA rails)
    if (item.kind === 'device' && item.rackShelfId && existingRsuShelfIds.has(item.rackShelfId)) {
      continue;
    }

    const coveredCols = getCoveredColumns(item.rackWidth, item.rackHorizontalPosition);
    const uEnd = item.uStart + item.uHeight - 1;

    if (item.uStart < 1 || uEnd > rackHeight) {
      outOfBoundsIds.add(item.id);
    }

    // Surface intra-shelf bay conflicts on the shelf's U slot
    if (item.accessoryType === 'rsu-shelf' && item.rsuLayout?.hasConflict) {
      if (item.uStart >= 1 && item.uStart <= rackHeight) {
        conflicts.add(item.uStart);
      }
    }

    for (let u = item.uStart; u <= uEnd; u++) {
      if (u < 1 || u > rackHeight) continue;
      const rowCols = slotMatrix.get(u) ?? [null, null, null, null, null, null, null, null];
      for (const col of coveredCols) {
        if (rowCols[col] !== null && rowCols[col] !== item.id) {
          conflicts.add(u);
        } else {
          rowCols[col] = item.id;
        }
      }
      slotMatrix.set(u, rowCols);
    }
  }

  const occupiedSlots = new Set<number>();
  slotMatrix.forEach((cols, u) => {
    if (cols.some((id) => id !== null)) {
      occupiedSlots.add(u);
    }
  });

  return {
    occupiedSlots,
    conflictingSlots: conflicts,
    outOfBoundsIds,
    slotMatrix,
    totalUsedRu: occupiedSlots.size,
  };
}

/**
 * Check whether placing an item at (uStart, uHeight, rackWidth, horizontalPos)
 * would collide with any existing rack-rail items (optionally excluding excludeItemId).
 */
export function hasSlotCollision(
  uStart: number,
  uHeight: number,
  rackWidth: RackItemWidth,
  horizontalPos: number,
  rackHeight: number,
  items: MountedRackItem[],
  excludeItemId?: string
): boolean {
  const uEnd = uStart + uHeight - 1;
  if (uStart < 1 || uEnd > rackHeight) return true;

  const existingRsuShelfIds = new Set(
    items
      .filter((i) => i.kind === 'accessory' && i.accessoryType === 'rsu-shelf')
      .map((i) => i.id)
  );

  const targetCols = new Set(getCoveredColumns(rackWidth, horizontalPos));

  for (const item of items) {
    if (excludeItemId && item.id === excludeItemId) continue;
    if (item.kind === 'device' && item.rackShelfId && existingRsuShelfIds.has(item.rackShelfId)) {
      continue;
    }

    const itemEnd = item.uStart + item.uHeight - 1;
    const overlapsU = uStart <= itemEnd && uEnd >= item.uStart;
    if (!overlapsU) continue;

    const itemCols = getCoveredColumns(item.rackWidth, item.rackHorizontalPosition);
    if (itemCols.some((c) => targetCols.has(c))) {
      return true;
    }
  }
  return false;
}

/**
 * Find the lowest available contiguous non-overlapping slot (uStart + horizontalPos).
 * Supports ganging 1/2, 1/4, and 1/8 width units alongside existing partial-width gear.
 */
export function findNextFreeSlot(
  items: MountedRackItem[],
  rackHeight: number,
  uHeight: number,
  rackWidth: RackItemWidth = 'full',
  preferredHorizPos = 0,
  excludeItemId?: string
): { uStart: number; horizontalPos: number } | null {
  const safeHeight = Math.max(1, uHeight);
  const maxStart = rackHeight - safeHeight + 1;
  if (maxStart < 1) return null;

  const candidatePositions =
    rackWidth === 'full'
      ? [0]
      : rackWidth === 'half'
      ? [
          normalizeHorizontalPosition('half', preferredHorizPos),
          preferredHorizPos % 2 === 1 ? 0 : 1,
        ]
      : rackWidth === 'quarter'
      ? (() => {
          const pref = normalizeHorizontalPosition('quarter', preferredHorizPos);
          return [pref, (pref + 1) % 4, (pref + 2) % 4, (pref + 3) % 4];
        })()
      : (() => {
          const pref = normalizeHorizontalPosition('eighth', preferredHorizPos);
          return Array.from({ length: 8 }, (_, idx) => (pref + idx) % 8);
        })();

  for (let u = 1; u <= maxStart; u++) {
    for (const hPos of candidatePositions) {
      if (!hasSlotCollision(u, safeHeight, rackWidth, hPos, rackHeight, items, excludeItemId)) {
        return { uStart: u, horizontalPos: hPos };
      }
    }
  }

  return null;
}

/**
 * Compute initial rack placements for all rackmount devices, preserving existing
 * positions and respecting explicit rackShelfId, rackUnitPosition, or location U## labels.
 */
export function computeInitialPlacements(
  devices: PlacedDevice[],
  maxHeight: number,
  accList: RackAccessory[],
  existingPlacements?: Record<string, number>,
  onlyAddIds?: Set<string>
): Record<string, number> {
  const placements: Record<string, number> = {};
  const shelfById = new Map<string, RackAccessory>();
  accList.forEach((acc) => {
    if (acc.type === 'rsu-shelf') {
      shelfById.set(acc.id, acc);
    }
  });

  const workingItems: MountedRackItem[] = accList.map((acc) => ({
    id: acc.id,
    kind: 'accessory',
    name: acc.name,
    subtitle: acc.notes || '',
    uStart: acc.uStart,
    uHeight: acc.rackUnits,
    rackWidth: 'full',
    rackHorizontalPosition: 0,
    accessoryType: acc.type,
    powerWatts: 0,
    accessoryRef: acc,
  }));

  const pushPlaced = (dev: PlacedDevice, u: number, ru: number) => {
    placements[dev.id] = u;
    workingItems.push({
      id: dev.id,
      kind: 'device',
      name: dev.customName || dev.productName || dev.model,
      subtitle: dev.manufacturer,
      uStart: u,
      uHeight: ru,
      rackWidth: dev.rackWidth || 'full',
      rackHorizontalPosition: dev.rackHorizontalPosition || 0,
      rackShelfId: dev.rackShelfId && shelfById.has(dev.rackShelfId) ? dev.rackShelfId : undefined,
      rackShelfBay: dev.rackShelfBay,
      rackShelfRow: dev.rackShelfRow,
      category: dev.category,
      powerWatts: dev.powerConsumptionWatts || 0,
      deviceRef: dev,
    });
  };

  // Preserve existing placements for devices still present (syncing shelf-mounted devices to parent shelf U)
  if (existingPlacements) {
    for (const dev of devices) {
      const prevU = existingPlacements[dev.id];
      const ru = getDeviceRackUnits(dev);
      if (ru <= 0) continue;
      if (dev.rackShelfId && shelfById.has(dev.rackShelfId)) {
        const shelfU = shelfById.get(dev.rackShelfId)!.uStart;
        const clamped = Math.min(Math.max(1, maxHeight), Math.max(1, shelfU));
        pushPlaced(dev, clamped, ru);
      } else if (prevU) {
        const clamped = Math.min(Math.max(1, maxHeight - ru + 1), Math.max(1, prevU));
        pushPlaced(dev, clamped, ru);
      }
    }
  }

  const unplaced: Array<{ dev: PlacedDevice; ru: number }> = [];

  // Pass 1: Explicit rackShelfId, rackUnitPosition, or U## in location
  for (const dev of devices) {
    if (placements[dev.id] !== undefined) continue;
    if (onlyAddIds && !onlyAddIds.has(dev.id)) continue;
    const ru = getDeviceRackUnits(dev);
    if (ru <= 0) continue;

    if (dev.rackShelfId && shelfById.has(dev.rackShelfId)) {
      const shelfU = shelfById.get(dev.rackShelfId)!.uStart;
      const clamped = Math.min(Math.max(1, maxHeight), Math.max(1, shelfU));
      pushPlaced(dev, clamped, ru);
    } else if (dev.rackUnitPosition && dev.rackUnitPosition > 0) {
      const u = Math.min(Math.max(1, maxHeight - ru + 1), Math.max(1, dev.rackUnitPosition));
      pushPlaced(dev, u, ru);
    } else {
      const match = dev.location?.match(/\bU(\d{1,2})\b/i);
      if (match) {
        const u = Math.min(Math.max(1, maxHeight - ru + 1), Math.max(1, parseInt(match[1], 10)));
        pushPlaced(dev, u, ru);
      } else {
        unplaced.push({ dev, ru });
      }
    }
  }

  // Pass 2: Place remaining rackmount devices into the first collision-free range
  for (const { dev, ru } of unplaced) {
    const free = findNextFreeSlot(
      workingItems,
      maxHeight,
      ru,
      dev.rackWidth || 'full',
      dev.rackHorizontalPosition || 0
    );
    if (free) {
      pushPlaced(dev, free.uStart, ru);
    }
  }

  return placements;
}

/**
 * Compute clamped multi-U drop span preview when dragging an item over targetU.
 */
export function getDropSpanPreview(
  targetU: number,
  uHeight: number,
  rackHeight: number,
  rackWidth: RackItemWidth,
  horizontalPos: number,
  mountedItems: MountedRackItem[],
  draggingItemId?: string
): DropSpanPreview {
  const safeHeight = Math.max(1, uHeight);
  const startU = Math.min(Math.max(1, rackHeight - safeHeight + 1), Math.max(1, targetU));
  const endU = Math.min(rackHeight, startU + safeHeight - 1);
  const conflict = hasSlotCollision(
    startU,
    safeHeight,
    rackWidth,
    horizontalPos,
    rackHeight,
    mountedItems,
    draggingItemId
  );

  return {
    startU,
    endU,
    uHeight: safeHeight,
    rackWidth,
    horizontalPos,
    hasConflict: conflict,
  };
}

/**
 * AVIXA F502.01 auto-arrangement:
 * Places heavy power/amplifiers at the bottom (U1+), DSP/audio lower-mid,
 * video switchers mid-rack, control/conferencing upper-mid, and network switches at top.
 * Preserves Extron RSU shelves together with their shelf-mounted devices,
 * automatically gangs standalone partial-width (1/2, 1/4, 1/8) devices cleanly on shared U slots,
 * and positions remaining accessories into free slots without collisions.
 */
export function autoArrangeAvixa(
  devices: PlacedDevice[],
  accessories: RackAccessory[],
  rackHeight: number
): {
  devicePlacements: Record<string, { uStart: number; horizontalPos: number }>;
  accessories: RackAccessory[];
} {
  const priorityOrder: Record<string, number> = {
    power: 1,
    amplifier: 2,
    speaker: 3,
    dsp: 4,
    'audio-source': 5,
    'video-switch': 6,
    'video-source': 7,
    conferencing: 8,
    control: 9,
    network: 10,
  };

  const rsuShelves = accessories.filter((a) => a.type === 'rsu-shelf');
  const rsuShelfIds = new Set(rsuShelves.map((s) => s.id));
  const otherAccessories = accessories.filter((a) => a.type !== 'rsu-shelf');

  // Group shelf-mounted devices by parent RSU shelf
  const devicesByShelf = new Map<string, PlacedDevice[]>();
  const standaloneDevices: PlacedDevice[] = [];

  for (const dev of devices) {
    if (getDeviceRackUnits(dev) <= 0) continue;
    if (dev.rackShelfId && rsuShelfIds.has(dev.rackShelfId)) {
      const list = devicesByShelf.get(dev.rackShelfId) ?? [];
      list.push(dev);
      devicesByShelf.set(dev.rackShelfId, list);
    } else {
      standaloneDevices.push(dev);
    }
  }

  // Build unified placement queue: standalone devices + populated RSU shelves sorted by AVIXA priority
  type QueueEntry =
    | { kind: 'device'; priority: number; uHeight: number; dev: PlacedDevice }
    | { kind: 'rsu-shelf'; priority: number; uHeight: number; shelf: RackAccessory; children: PlacedDevice[] };

  const queue: QueueEntry[] = standaloneDevices.map((dev) => ({
    kind: 'device',
    priority: priorityOrder[dev.category] ?? 5,
    uHeight: getDeviceRackUnits(dev),
    dev,
  }));

  for (const shelf of rsuShelves) {
    const children = devicesByShelf.get(shelf.id) ?? [];
    // Populated RSU shelves inherit the lowest priority of their hosted devices (or mid-rack 7.5 if empty)
    const shelfPriority =
      children.length > 0
        ? Math.min(...children.map((d) => priorityOrder[d.category] ?? 7))
        : 7.5;
    queue.push({
      kind: 'rsu-shelf',
      priority: shelfPriority,
      uHeight: shelf.rackUnits,
      shelf,
      children,
    });
  }

  queue.sort((a, b) => {
    if (a.priority !== b.priority) return a.priority - b.priority;
    return b.uHeight - a.uHeight;
  });

  const workingItems: MountedRackItem[] = [];
  const devicePlacements: Record<string, { uStart: number; horizontalPos: number }> = {};
  const placedAccessories: RackAccessory[] = [];

  for (const entry of queue) {
    if (entry.kind === 'device') {
      const { dev, uHeight } = entry;
      const width: RackItemWidth = dev.rackWidth || 'full';
      const prefPos = dev.rackHorizontalPosition || 0;
      const free = findNextFreeSlot(workingItems, rackHeight, uHeight, width, prefPos);
      if (free) {
        devicePlacements[dev.id] = { uStart: free.uStart, horizontalPos: free.horizontalPos };
        workingItems.push({
          id: dev.id,
          kind: 'device',
          name: dev.customName || dev.productName || dev.model,
          subtitle: dev.manufacturer,
          uStart: free.uStart,
          uHeight,
          rackWidth: width,
          rackHorizontalPosition: free.horizontalPos,
          category: dev.category,
          powerWatts: dev.powerConsumptionWatts || 0,
          deviceRef: dev,
        });
      }
    } else {
      const { shelf, children } = entry;
      const free = findNextFreeSlot(workingItems, rackHeight, shelf.rackUnits, 'full', 0);
      if (free) {
        const updatedShelf = { ...shelf, uStart: free.uStart };
        placedAccessories.push(updatedShelf);
        workingItems.push({
          id: shelf.id,
          kind: 'accessory',
          name: shelf.name,
          subtitle: shelf.notes || '',
          uStart: free.uStart,
          uHeight: shelf.rackUnits,
          rackWidth: 'full',
          rackHorizontalPosition: 0,
          accessoryType: 'rsu-shelf',
          powerWatts: 0,
          accessoryRef: updatedShelf,
        });
        for (const child of children) {
          devicePlacements[child.id] = {
            uStart: free.uStart,
            horizontalPos: child.rackHorizontalPosition || 0,
          };
        }
      }
    }
  }

  // Place remaining non-RSU accessories into collision-free slots
  const accOrder: Record<RackAccessoryType, number> = {
    'blank-vented': 1,
    'rsu-shelf': 2,
    shelf: 3,
    'cable-manager': 4,
    'blank-solid': 5,
  };

  const sortedOtherAccessories = [...otherAccessories].sort(
    (a, b) => (accOrder[a.type] ?? 5) - (accOrder[b.type] ?? 5)
  );

  for (const acc of sortedOtherAccessories) {
    const free = findNextFreeSlot(workingItems, rackHeight, acc.rackUnits, 'full', 0);
    if (free) {
      const updated = { ...acc, uStart: free.uStart };
      placedAccessories.push(updated);
      workingItems.push({
        id: acc.id,
        kind: 'accessory',
        name: acc.name,
        subtitle: acc.notes || '',
        uStart: free.uStart,
        uHeight: acc.rackUnits,
        rackWidth: 'full',
        rackHorizontalPosition: 0,
        accessoryType: acc.type,
        powerWatts: 0,
        accessoryRef: updated,
      });
    }
  }

  return { devicePlacements, accessories: placedAccessories };
}

/**
 * Compute real engineering rack metrics (RU utilization, power draw, thermal load BTU/hr,
 * 120V amps, RSU shelves, and auto-calculated Extron False Front Faceplate kit totals).
 */
export function computeRackMetrics(
  mountedItems: MountedRackItem[],
  rackHeight: number,
  occupancy: RackOccupancyResult
): RackMetricsSummary {
  const usedRu = occupancy.totalUsedRu;
  const freeRu = Math.max(0, rackHeight - usedRu);
  const utilizationPct = rackHeight > 0 ? Math.round((usedRu / rackHeight) * 100) : 0;

  let totalWatts = 0;
  let hardwareCount = 0;
  let ventedBlankCount = 0;
  let solidBlankCount = 0;
  let shelfCount = 0;
  let rsuShelfCount = 0;
  let cableManagerCount = 0;
  let screw1032Hardware = 0;
  let screw1032Rsu = 0;
  let screw1032Accessories = 0;
  let screw440Devices = 0;
  let screw440FalseFronts = 0;
  const falseFrontCounts: FalseFrontCounts = { half: 0, quarter: 0, eighth: 0 };

  const activeRsuShelfIds = new Set(
    mountedItems
      .filter((i) => i.kind === 'accessory' && i.accessoryType === 'rsu-shelf')
      .map((i) => i.id)
  );

  for (const item of mountedItems) {
    const screws1032 = getItemRackScrewCount(item, activeRsuShelfIds);
    if (item.kind === 'device') {
      hardwareCount += 1;
      totalWatts += Math.max(0, item.powerWatts || 0);
      screw1032Hardware += screws1032;
    } else if (item.accessoryType === 'blank-vented') {
      ventedBlankCount += 1;
      screw1032Accessories += screws1032;
    } else if (item.accessoryType === 'blank-solid') {
      solidBlankCount += 1;
      screw1032Accessories += screws1032;
    } else if (item.accessoryType === 'shelf') {
      shelfCount += 1;
      screw1032Accessories += screws1032;
    } else if (item.accessoryType === 'rsu-shelf') {
      shelfCount += 1;
      rsuShelfCount += 1;
      screw1032Rsu += screws1032;
      if (item.rsuLayout) {
        falseFrontCounts.half += item.rsuLayout.falseFrontCounts.half;
        falseFrontCounts.quarter += item.rsuLayout.falseFrontCounts.quarter;
        falseFrontCounts.eighth += item.rsuLayout.falseFrontCounts.eighth;
        // Extron 68-195-01 Steps 1 & 2: 2x #4-40 x 3/16" screws per shelf-mounted device and per false front
        screw440Devices += item.rsuLayout.entries.length * 2;
        if (item.rsuLayout.includeFalseFronts) {
          screw440FalseFronts += item.rsuLayout.falseFronts.length * 2;
        }
      }
    } else if (item.accessoryType === 'cable-manager') {
      cableManagerCount += 1;
      screw1032Accessories += screws1032;
    }
  }

  const screw1032Count = screw1032Hardware + screw1032Rsu + screw1032Accessories;
  const screw440Count = screw440Devices + screw440FalseFronts;
  const btuPerHour = Math.round(totalWatts * 3.412);
  const amps120v = Number((totalWatts / 120).toFixed(2));

  return {
    usedRu,
    freeRu,
    utilizationPct,
    totalWatts: Math.round(totalWatts),
    btuPerHour,
    amps120v,
    hardwareCount,
    blankCount: ventedBlankCount + solidBlankCount,
    ventedBlankCount,
    solidBlankCount,
    shelfCount,
    rsuShelfCount,
    falseFrontCounts,
    cableManagerCount,
    conflictSlotCount: occupancy.conflictingSlots.size,
    outOfBoundsCount: occupancy.outOfBoundsIds.size,
    screw1032Count,
    screw1032Hardware,
    screw1032Rsu,
    screw1032Accessories,
    screw440Count,
    screw440Devices,
    screw440FalseFronts,
  };
}

/**
 * Compute pixel-per-U row height for Fit-to-View mode so the entire rack cabinet
 * (canopy + all U slots + caster base + container padding) fits cleanly inside the viewport.
 */
export function computeFitRowHeight(availableHeightPx: number, rackHeight: number): number {
  if (rackHeight <= 0 || availableHeightPx <= 0) return 24;
  // Reserve ~112px for top canopy (~36px), bottom base (~36px), cabinet border (4px), and vertical padding (36px)
  const usableForSlots = Math.max(120, availableHeightPx - 112);
  const exact = Math.floor(usableForSlots / rackHeight);
  return Math.min(40, Math.max(11, exact));
}

/**
 * Compute CSS horizontal positioning for full, 1/2, 1/4, and 1/8-width units inside the 19" bay.
 */
export function getHorizontalSlotStyle(
  rackWidth: RackItemWidth = 'full',
  horizontalPos = 0
): { left: string; right: string } {
  if (rackWidth === 'half') {
    if (horizontalPos % 2 === 1) {
      return { left: 'calc(50% + 2px)', right: '3px' };
    }
    return { left: '3px', right: 'calc(50% + 2px)' };
  }
  if (rackWidth === 'quarter') {
    const slot = ((horizontalPos % 4) + 4) % 4;
    switch (slot) {
      case 0:
        return { left: '3px', right: 'calc(75% + 2px)' };
      case 1:
        return { left: 'calc(25% + 2px)', right: 'calc(50% + 2px)' };
      case 2:
        return { left: 'calc(50% + 2px)', right: 'calc(25% + 2px)' };
      case 3:
      default:
        return { left: 'calc(75% + 2px)', right: '3px' };
    }
  }
  if (rackWidth === 'eighth') {
    const slot = ((horizontalPos % 8) + 8) % 8;
    const leftPct = slot * 12.5;
    const rightPct = (7 - slot) * 12.5;
    return {
      left: slot === 0 ? '3px' : `calc(${leftPct}% + 1.5px)`,
      right: slot === 7 ? '3px' : `calc(${rightPct}% + 1.5px)`,
    };
  }
  return { left: '3px', right: '3px' };
}
