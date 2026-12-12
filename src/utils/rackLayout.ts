import { PlacedDevice, RackAccessory, RackAccessoryType, EquipmentCategory } from '../types/cad';

export type RackItemWidth = 'full' | 'half' | 'quarter';
export type RackViewMode = 'standard' | 'compact' | 'fit';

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
  category?: EquipmentCategory;
  accessoryType?: RackAccessoryType;
  powerWatts: number;
  deviceRef?: PlacedDevice;
  accessoryRef?: RackAccessory;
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
  cableManagerCount: number;
  conflictSlotCount: number;
  outOfBoundsCount: number;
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
 * Return the 0..3 quarter-columns covered by a given width & horizontal slot index.
 */
export function getCoveredColumns(
  rackWidth: RackItemWidth = 'full',
  horizontalPos = 0
): number[] {
  if (rackWidth === 'half') {
    return horizontalPos % 2 === 1 ? [2, 3] : [0, 1];
  }
  if (rackWidth === 'quarter') {
    const slot = ((horizontalPos % 4) + 4) % 4;
    return [slot];
  }
  return [0, 1, 2, 3];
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
  return ((horizontalPos % 4) + 4) % 4;
}

/**
 * Compute per-U slot matrix, occupied rows, column-level conflicts, and out-of-bounds items.
 */
export function computeSlotOccupancy(
  items: MountedRackItem[],
  rackHeight: number
): RackOccupancyResult {
  const slotMatrix = new Map<number, (string | null)[]>();
  const conflicts = new Set<number>();
  const outOfBoundsIds = new Set<string>();

  for (const item of items) {
    const coveredCols = getCoveredColumns(item.rackWidth, item.rackHorizontalPosition);
    const uEnd = item.uStart + item.uHeight - 1;

    if (item.uStart < 1 || uEnd > rackHeight) {
      outOfBoundsIds.add(item.id);
    }

    for (let u = item.uStart; u <= uEnd; u++) {
      if (u < 1 || u > rackHeight) continue;
      const rowCols = slotMatrix.get(u) ?? [null, null, null, null];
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
 * would collide with any existing items (optionally excluding excludeItemId).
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

  const targetCols = new Set(getCoveredColumns(rackWidth, horizontalPos));

  for (const item of items) {
    if (excludeItemId && item.id === excludeItemId) continue;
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
 * Supports ganging half-width and quarter-width units alongside existing partial-width gear.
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
      ? [normalizeHorizontalPosition('half', preferredHorizPos), preferredHorizPos % 2 === 1 ? 0 : 1]
      : (() => {
          const pref = normalizeHorizontalPosition('quarter', preferredHorizPos);
          return [pref, (pref + 1) % 4, (pref + 2) % 4, (pref + 3) % 4];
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
 * positions and respecting explicit rackUnitPosition / location U## labels.
 */
export function computeInitialPlacements(
  devices: PlacedDevice[],
  maxHeight: number,
  accList: RackAccessory[],
  existingPlacements?: Record<string, number>,
  onlyAddIds?: Set<string>
): Record<string, number> {
  const placements: Record<string, number> = {};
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
      category: dev.category,
      powerWatts: dev.powerConsumptionWatts || 0,
      deviceRef: dev,
    });
  };

  // Preserve existing placements for devices still present
  if (existingPlacements) {
    for (const dev of devices) {
      const prevU = existingPlacements[dev.id];
      const ru = getDeviceRackUnits(dev);
      if (prevU && ru > 0) {
        const clamped = Math.min(Math.max(1, maxHeight - ru + 1), Math.max(1, prevU));
        pushPlaced(dev, clamped, ru);
      }
    }
  }

  const unplaced: Array<{ dev: PlacedDevice; ru: number }> = [];

  // Pass 1: Explicit rackUnitPosition or U## in location
  for (const dev of devices) {
    if (placements[dev.id] !== undefined) continue;
    if (onlyAddIds && !onlyAddIds.has(dev.id)) continue;
    const ru = getDeviceRackUnits(dev);
    if (ru <= 0) continue;

    if (dev.rackUnitPosition && dev.rackUnitPosition > 0) {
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
 * Automatically gangs partial-width (1/2 and 1/4) devices cleanly on shared U slots
 * and positions accessories into remaining free slots without collisions.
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

  const rackDevices = devices
    .filter((d) => getDeviceRackUnits(d) > 0)
    .sort((a, b) => {
      const pa = priorityOrder[a.category] ?? 5;
      const pb = priorityOrder[b.category] ?? 5;
      if (pa !== pb) return pa - pb;
      // Within same priority, heavier/taller devices lower
      return getDeviceRackUnits(b) - getDeviceRackUnits(a);
    });

  const workingItems: MountedRackItem[] = [];
  const devicePlacements: Record<string, { uStart: number; horizontalPos: number }> = {};

  for (const dev of rackDevices) {
    const ru = getDeviceRackUnits(dev);
    const width: RackItemWidth = dev.rackWidth || 'full';
    const prefPos = dev.rackHorizontalPosition || 0;
    const free = findNextFreeSlot(workingItems, rackHeight, ru, width, prefPos);

    if (free) {
      devicePlacements[dev.id] = { uStart: free.uStart, horizontalPos: free.horizontalPos };
      workingItems.push({
        id: dev.id,
        kind: 'device',
        name: dev.customName || dev.productName || dev.model,
        subtitle: dev.manufacturer,
        uStart: free.uStart,
        uHeight: ru,
        rackWidth: width,
        rackHorizontalPosition: free.horizontalPos,
        category: dev.category,
        powerWatts: dev.powerConsumptionWatts || 0,
        deviceRef: dev,
      });
    }
  }

  // Place existing accessories into remaining collision-free slots
  // Put vented blanks first, then shelves, then cable managers, then solid blanks
  const accOrder: Record<RackAccessoryType, number> = {
    'blank-vented': 1,
    shelf: 2,
    'cable-manager': 3,
    'blank-solid': 4,
  };

  const sortedAccessories = [...accessories].sort(
    (a, b) => (accOrder[a.type] ?? 5) - (accOrder[b.type] ?? 5)
  );

  const placedAccessories: RackAccessory[] = [];
  for (const acc of sortedAccessories) {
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
 * Compute real engineering rack metrics (RU utilization, power draw, thermal load BTU/hr, 120V amps).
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
  let cableManagerCount = 0;

  for (const item of mountedItems) {
    if (item.kind === 'device') {
      hardwareCount += 1;
      totalWatts += Math.max(0, item.powerWatts || 0);
    } else if (item.accessoryType === 'blank-vented') {
      ventedBlankCount += 1;
    } else if (item.accessoryType === 'blank-solid') {
      solidBlankCount += 1;
    } else if (item.accessoryType === 'shelf') {
      shelfCount += 1;
    } else if (item.accessoryType === 'cable-manager') {
      cableManagerCount += 1;
    }
  }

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
    cableManagerCount,
    conflictSlotCount: occupancy.conflictingSlots.size,
    outOfBoundsCount: occupancy.outOfBoundsIds.size,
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
 * Compute CSS horizontal positioning for full, half, and quarter-width units inside the 19" bay.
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
  return { left: '3px', right: '3px' };
}
