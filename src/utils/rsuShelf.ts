import {
  ExtronRsuModel,
  PlacedDevice,
  RackAccessory,
  RackWidthFraction,
  RsuShelfRow,
} from '../types/cad';

export interface ExtronRsuSpec {
  model: ExtronRsuModel;
  shortName: string;
  fullName: string;
  partNumber: string;
  rackUnits: 1;
  heightInches: 1.73;
  heightCm: 4.4;
  usableWidthInches: 17.5;
  usableWidthCm: 44.5;
  totalWidthInches: 19;
  totalWidthCm: 48.25;
  depthInches: 9.5 | 6.5 | 3.5;
  depthCm: 24.1 | 16.5 | 8.9;
  nominalDepthLabel: string;
  supportsRearRow: boolean;
  description: string;
}

/**
 * Official Extron Universal 1U Rack Shelf specifications per Extron 68-195-01 Rev. G.
 * All three shelves share 1U (1.73") height, 17.5" usable width (8 × 1/8-rack bays),
 * 19" ear-to-ear width, and accept 1/8, 1/4, and 1/2 rack-width devices.
 */
export const EXTRON_RSU_SPECS: Record<ExtronRsuModel, ExtronRsuSpec> = {
  'RSU-129': {
    model: 'RSU-129',
    shortName: 'RSU 129 (9")',
    fullName: 'Extron RSU 129 — 9" Deep Universal Rack Shelf',
    partNumber: '60-190-01',
    rackUnits: 1,
    heightInches: 1.73,
    heightCm: 4.4,
    usableWidthInches: 17.5,
    usableWidthCm: 44.5,
    totalWidthInches: 19,
    totalWidthCm: 48.25,
    depthInches: 9.5,
    depthCm: 24.1,
    nominalDepthLabel: '9.5" (24.1 cm)',
    supportsRearRow: true,
    description: 'Deep 1U shelf supporting front & rear tandem 1/8–1/2 rack devices + false fronts',
  },
  'RSU-126': {
    model: 'RSU-126',
    shortName: 'RSU 126 (6")',
    fullName: 'Extron RSU 126 — 6" Deep Universal Rack Shelf',
    partNumber: '60-604-01',
    rackUnits: 1,
    heightInches: 1.73,
    heightCm: 4.4,
    usableWidthInches: 17.5,
    usableWidthCm: 44.5,
    totalWidthInches: 19,
    totalWidthCm: 48.25,
    depthInches: 6.5,
    depthCm: 16.5,
    nominalDepthLabel: '6.5" (16.5 cm)',
    supportsRearRow: true,
    description: 'Standard 6" 1U shelf for 1/4 & 1/2 Extron gear (IPCP Pro 250 xi, DTP DA, VoiceLift)',
  },
  'RSU-123': {
    model: 'RSU-123',
    shortName: 'RSU 123 (3")',
    fullName: 'Extron RSU 123 — 3" Deep Universal Rack Shelf',
    partNumber: '60-190-20',
    rackUnits: 1,
    heightInches: 1.73,
    heightCm: 4.4,
    usableWidthInches: 17.5,
    usableWidthCm: 44.5,
    totalWidthInches: 19,
    totalWidthCm: 48.25,
    depthInches: 3.5,
    depthCm: 8.9,
    nominalDepthLabel: '3.5" (8.9 cm)',
    supportsRearRow: false,
    description: 'Shallow 3" 1U shelf for compact 1/8 & 1/4 distribution amps and DTP extenders',
  },
};

export const RSU_MODEL_ORDER: ExtronRsuModel[] = ['RSU-129', 'RSU-126', 'RSU-123'];

export const TOTAL_RSU_BAYS = 8;

export interface FalseFrontSegment {
  startBay: number; // 0..7
  spanEighths: 4 | 2 | 1;
  label: '1/2' | '1/4' | '1/8';
}

export interface FalseFrontCounts {
  half: number;
  quarter: number;
  eighth: number;
}

export interface RsuMountedEntry {
  device: PlacedDevice;
  name: string;
  deviceTag?: string;
  width: RackWidthFraction;
  spanEighths: number;
  startBay: number; // 0..7
  endBay: number; // inclusive 0..7
  row: RsuShelfRow;
  depthInches: number;
  powerWatts: number;
  hasConflict: boolean;
}

export type RsuWarningCode =
  | 'rear-cable-routing'
  | 'rear-unsupported-on-shallow'
  | 'device-depth-exceeds-shelf'
  | 'combined-depth-exceeds-shelf'
  | 'bay-overlap';

export interface RsuValidationWarning {
  code: RsuWarningCode;
  severity: 'error' | 'warning';
  message: string;
}

export interface RsuShelfLayout {
  shelf: RackAccessory;
  spec: ExtronRsuSpec;
  includeFalseFronts: boolean;
  entries: RsuMountedEntry[];
  frontEntries: RsuMountedEntry[];
  rearEntries: RsuMountedEntry[];
  frontBays: (string | null)[]; // length 8
  rearBays: (string | null)[]; // length 8
  frontUsedEighths: number;
  rearUsedEighths: number;
  falseFronts: FalseFrontSegment[];
  falseFrontCounts: FalseFrontCounts;
  warnings: RsuValidationWarning[];
  hasConflict: boolean;
}

/**
 * Convert a RackWidthFraction into integer 1/8-rack bay units (1..8).
 */
export function getWidthInEighths(rackWidth: RackWidthFraction = 'full'): number {
  switch (rackWidth) {
    case 'eighth':
      return 1;
    case 'quarter':
      return 2;
    case 'half':
      return 4;
    case 'full':
    default:
      return 8;
  }
}

/**
 * Human-readable short fraction badge for UI display.
 */
export function formatRackWidthShort(rackWidth: RackWidthFraction = 'full'): string {
  switch (rackWidth) {
    case 'eighth':
      return '1/8W';
    case 'quarter':
      return '1/4W';
    case 'half':
      return '1/2W';
    case 'full':
    default:
      return '19"';
  }
}

/**
 * Human-readable full label for width dropdowns & specs.
 */
export function formatRackWidthLabel(rackWidth: RackWidthFraction = 'full'): string {
  switch (rackWidth) {
    case 'eighth':
      return '1/8 Rack (1 bay)';
    case 'quarter':
      return '1/4 Rack (2 bays)';
    case 'half':
      return '1/2 Rack (4 bays)';
    case 'full':
    default:
      return 'Full (19")';
  }
}

/**
 * True if a device can be physically mounted onto a 1U Extron RSU shelf.
 */
export function canMountOnRsuShelf(
  rackWidth: RackWidthFraction = 'full',
  uHeight = 1
): boolean {
  return uHeight === 1 && rackWidth !== 'full';
}

/**
 * Resolve the official ExtronRsuSpec for a RackAccessory (defaults to RSU-129).
 */
export function getRsuSpec(accessory: Pick<RackAccessory, 'rsuModel'>): ExtronRsuSpec {
  const model: ExtronRsuModel =
    accessory.rsuModel && EXTRON_RSU_SPECS[accessory.rsuModel]
      ? accessory.rsuModel
      : 'RSU-129';
  return EXTRON_RSU_SPECS[model];
}

/**
 * Build a ready-to-insert Extron RSU RackAccessory at the given U slot.
 */
export function createRsuShelfAccessory(
  model: ExtronRsuModel,
  uStart: number,
  options?: { id?: string; includeFalseFronts?: boolean; notes?: string }
): RackAccessory {
  const spec = EXTRON_RSU_SPECS[model];
  return {
    id:
      options?.id ??
      `acc-rsu-${model.toLowerCase()}-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`,
    name: spec.shortName,
    type: 'rsu-shelf',
    rackUnits: 1,
    uStart,
    rsuModel: model,
    rsuDepthInches: spec.depthInches,
    rsuPartNumber: spec.partNumber,
    includeFalseFronts: options?.includeFalseFronts ?? true,
    notes: options?.notes ?? `${spec.partNumber} · ${spec.nominalDepthLabel} deep`,
  };
}

/**
 * Clamp a starting 1/8-rack bay index so a device of `rackWidth` stays inside bays [0..7].
 */
export function clampRsuBay(bay: number, rackWidth: RackWidthFraction): number {
  const span = getWidthInEighths(rackWidth);
  const maxStart = Math.max(0, TOTAL_RSU_BAYS - span);
  if (!Number.isFinite(bay)) return 0;
  return Math.min(maxStart, Math.max(0, Math.round(bay)));
}

/**
 * Decompose empty contiguous spans on an 8-bay front row into Extron False Front Faceplate Kits
 * (1/2 = 4 bays, 1/4 = 2 bays, 1/8 = 1 bay) per Extron 68-195-01 Step 2.
 */
export function computeFalseFrontPanels(frontBays: (string | null)[]): {
  segments: FalseFrontSegment[];
  counts: FalseFrontCounts;
} {
  const segments: FalseFrontSegment[] = [];
  const counts: FalseFrontCounts = { half: 0, quarter: 0, eighth: 0 };

  let i = 0;
  while (i < TOTAL_RSU_BAYS) {
    if (frontBays[i] !== null) {
      i += 1;
      continue;
    }

    // Measure contiguous empty run starting at i
    let runEnd = i;
    while (runEnd < TOTAL_RSU_BAYS && frontBays[runEnd] === null) {
      runEnd += 1;
    }

    let cursor = i;
    let remaining = runEnd - i;
    while (remaining > 0) {
      if (remaining >= 4) {
        segments.push({ startBay: cursor, spanEighths: 4, label: '1/2' });
        counts.half += 1;
        cursor += 4;
        remaining -= 4;
      } else if (remaining >= 2) {
        segments.push({ startBay: cursor, spanEighths: 2, label: '1/4' });
        counts.quarter += 1;
        cursor += 2;
        remaining -= 2;
      } else {
        segments.push({ startBay: cursor, spanEighths: 1, label: '1/8' });
        counts.eighth += 1;
        cursor += 1;
        remaining -= 1;
      }
    }

    i = runEnd;
  }

  return { segments, counts };
}

/**
 * Format false front faceplate kit counts into a concise BOM label, e.g. "1× 1/2 · 1× 1/4".
 */
export function formatFalseFrontSummary(counts: FalseFrontCounts): string {
  const parts: string[] = [];
  if (counts.half > 0) parts.push(`${counts.half}× 1/2`);
  if (counts.quarter > 0) parts.push(`${counts.quarter}× 1/4`);
  if (counts.eighth > 0) parts.push(`${counts.eighth}× 1/8`);
  return parts.length > 0 ? parts.join(' · ') : 'None needed (8/8 filled)';
}

/**
 * Default estimated depth in inches for a fractional device when rackDepthInches is omitted.
 */
export function getEstimatedDeviceDepthInches(dev: Pick<PlacedDevice, 'rackDepthInches' | 'rackWidth'>): number {
  if (typeof dev.rackDepthInches === 'number' && dev.rackDepthInches > 0) {
    return dev.rackDepthInches;
  }
  if (dev.rackWidth === 'eighth') return 3;
  if (dev.rackWidth === 'quarter') return 6;
  return 6;
}

/**
 * Compute full bay occupancy, false front plate breakdown, and Extron 68-195-01 installation
 * compliance warnings for a single Extron RSU shelf.
 */
export function computeRsuShelfLayout(
  shelf: RackAccessory,
  shelfDevices: PlacedDevice[],
  templatePowerMap?: Map<string, number>
): RsuShelfLayout {
  const spec = getRsuSpec(shelf);
  const includeFalseFronts = shelf.includeFalseFronts ?? true;

  const frontBays: (string | null)[] = Array(TOTAL_RSU_BAYS).fill(null);
  const rearBays: (string | null)[] = Array(TOTAL_RSU_BAYS).fill(null);
  const frontDepthAtBay: number[] = Array(TOTAL_RSU_BAYS).fill(0);
  const rearDepthAtBay: number[] = Array(TOTAL_RSU_BAYS).fill(0);
  const conflictingDeviceIds = new Set<string>();
  const warnings: RsuValidationWarning[] = [];

  const entries: RsuMountedEntry[] = [];

  for (const dev of shelfDevices) {
    const width: RackWidthFraction =
      dev.rackWidth && dev.rackWidth !== 'full' ? dev.rackWidth : 'quarter';
    const spanEighths = getWidthInEighths(width);
    const startBay = clampRsuBay(dev.rackShelfBay ?? 0, width);
    const endBay = startBay + spanEighths - 1;
    const row: RsuShelfRow = dev.rackShelfRow === 'rear' ? 'rear' : 'front';
    const depthInches = getEstimatedDeviceDepthInches({
      rackDepthInches: dev.rackDepthInches,
      rackWidth: width,
    });
    const powerWatts =
      typeof dev.powerConsumptionWatts === 'number'
        ? dev.powerConsumptionWatts
        : templatePowerMap?.get(dev.templateId) ?? 0;

    const targetBays = row === 'rear' ? rearBays : frontBays;
    const depthTracker = row === 'rear' ? rearDepthAtBay : frontDepthAtBay;

    for (let b = startBay; b <= endBay; b++) {
      if (targetBays[b] !== null && targetBays[b] !== dev.id) {
        conflictingDeviceIds.add(dev.id);
        conflictingDeviceIds.add(targetBays[b]!);
      } else {
        targetBays[b] = dev.id;
      }
      depthTracker[b] = Math.max(depthTracker[b], depthInches);
    }

    entries.push({
      device: dev,
      name: dev.customName || dev.productName || dev.model,
      deviceTag: dev.deviceTag,
      width,
      spanEighths,
      startBay,
      endBay,
      row,
      depthInches,
      powerWatts,
      hasConflict: false,
    });
  }

  // Mark entry-level conflicts
  for (const entry of entries) {
    entry.hasConflict = conflictingDeviceIds.has(entry.device.id);
  }

  const frontEntries = entries
    .filter((e) => e.row === 'front')
    .sort((a, b) => a.startBay - b.startBay);
  const rearEntries = entries
    .filter((e) => e.row === 'rear')
    .sort((a, b) => a.startBay - b.startBay);

  const frontUsedEighths = frontBays.filter((id) => id !== null).length;
  const rearUsedEighths = rearBays.filter((id) => id !== null).length;

  // Validation 1: Bay overlap inside shelf
  if (conflictingDeviceIds.size > 0) {
    warnings.push({
      code: 'bay-overlap',
      severity: 'error',
      message: 'Two or more shelf-mounted units overlap the same 1/8-rack bay.',
    });
  }

  // Validation 2: Rear mounting on 3" shallow shelf (RSU-123)
  if (rearEntries.length > 0 && !spec.supportsRearRow) {
    warnings.push({
      code: 'rear-unsupported-on-shallow',
      severity: 'error',
      message: `${spec.shortName} (${spec.nominalDepthLabel}) supports front-row mounting only. Switch to RSU 126 or RSU 129 for tandem rear mounting.`,
    });
  }

  // Validation 3: Extron 68-195-01 Cable Routing Clearance Rule
  // "When mounting products one behind the other, leave at least one rear mounting location empty for cable routing."
  if (frontEntries.length > 0 && rearEntries.length > 0 && rearUsedEighths >= TOTAL_RSU_BAYS) {
    warnings.push({
      code: 'rear-cable-routing',
      severity: 'warning',
      message:
        'Extron 68-195-01: Leave at least one rear 1/8 bay open for cable routing when mounting devices one behind the other.',
    });
  }

  // Validation 4: Single-device depth exceeds shelf depth
  const tooDeepDevices = entries.filter((e) => e.depthInches > spec.depthInches);
  if (tooDeepDevices.length > 0) {
    const names = tooDeepDevices.map((e) => `${e.name} (${e.depthInches}")`).join(', ');
    warnings.push({
      code: 'device-depth-exceeds-shelf',
      severity: 'warning',
      message: `${names} exceeds ${spec.shortName} shelf depth (${spec.depthInches}"). Upgrade to a deeper RSU shelf.`,
    });
  }

  // Validation 5: Front + rear tandem combined depth exceeds shelf depth in any shared bay
  let maxCombinedDepth = 0;
  for (let b = 0; b < TOTAL_RSU_BAYS; b++) {
    if (frontDepthAtBay[b] > 0 && rearDepthAtBay[b] > 0) {
      maxCombinedDepth = Math.max(maxCombinedDepth, frontDepthAtBay[b] + rearDepthAtBay[b]);
    }
  }
  if (spec.supportsRearRow && maxCombinedDepth > spec.depthInches) {
    warnings.push({
      code: 'combined-depth-exceeds-shelf',
      severity: 'warning',
      message: `Front + rear tandem depth (${maxCombinedDepth}") exceeds ${spec.shortName} depth (${spec.depthInches}"). Use RSU 129 (9.5") or offset rear bay.`,
    });
  }

  const falseFrontResult = includeFalseFronts
    ? computeFalseFrontPanels(frontBays)
    : { segments: [], counts: { half: 0, quarter: 0, eighth: 0 } };

  return {
    shelf,
    spec,
    includeFalseFronts,
    entries,
    frontEntries,
    rearEntries,
    frontBays,
    rearBays,
    frontUsedEighths,
    rearUsedEighths,
    falseFronts: falseFrontResult.segments,
    falseFrontCounts: falseFrontResult.counts,
    warnings,
    hasConflict: conflictingDeviceIds.size > 0,
  };
}

/**
 * Find a collision-free bay (0..7) on an RSU shelf for a fractional device.
 * Respects preferredRow and preferredBay when open; optionally avoids filling
 * the final 8th rear bay if front devices exist (Extron cable routing clearance).
 */
export function findFreeRsuBay(
  layout: RsuShelfLayout,
  rackWidth: RackWidthFraction,
  options?: {
    preferredRow?: RsuShelfRow;
    preferredBay?: number;
    excludeDeviceId?: string;
    enforceRearCableClearance?: boolean;
  }
): { row: RsuShelfRow; bay: number } | null {
  if (rackWidth === 'full') return null;

  const span = getWidthInEighths(rackWidth);
  const maxStart = TOTAL_RSU_BAYS - span;
  const preferredRow: RsuShelfRow =
    options?.preferredRow === 'rear' && layout.spec.supportsRearRow ? 'rear' : 'front';
  const rowsToCheck: RsuShelfRow[] = layout.spec.supportsRearRow
    ? preferredRow === 'rear'
      ? ['rear', 'front']
      : ['front', 'rear']
    : ['front'];

  const excludeId = options?.excludeDeviceId;
  const enforceRearGap = options?.enforceRearCableClearance ?? true;

  for (const row of rowsToCheck) {
    const bays = row === 'rear' ? layout.rearBays : layout.frontBays;
    const existingRearUsedExcludingSelf =
      row === 'rear'
        ? layout.rearBays.filter((id) => id !== null && id !== excludeId).length
        : 0;
    const hasFrontDevices = layout.frontBays.some((id) => id !== null && id !== excludeId);

    // If rear row + front devices exist, ensure at least 1 rear 1/8 bay remains empty
    if (
      row === 'rear' &&
      enforceRearGap &&
      hasFrontDevices &&
      existingRearUsedExcludingSelf + span >= TOTAL_RSU_BAYS
    ) {
      continue;
    }

    const candidates: number[] = [];
    if (options?.preferredBay !== undefined) {
      const clampedPref = clampRsuBay(options.preferredBay, rackWidth);
      candidates.push(clampedPref);
    }
    for (let b = 0; b <= maxStart; b++) {
      if (!candidates.includes(b)) candidates.push(b);
    }

    for (const startBay of candidates) {
      let open = true;
      for (let b = startBay; b < startBay + span; b++) {
        if (bays[b] !== null && bays[b] !== excludeId) {
          open = false;
          break;
        }
      }
      if (open) {
        return { row, bay: startBay };
      }
    }
  }

  return null;
}

/**
 * Format human-readable bay range label (1-indexed for engineers), e.g. "Bay 1" or "Bays 1–2".
 */
export function formatRsuBayRange(startBay: number, rackWidth: RackWidthFraction): string {
  const span = getWidthInEighths(rackWidth);
  const first = startBay + 1;
  const last = startBay + span;
  return span === 1 ? `Bay ${first}` : `Bays ${first}–${last}`;
}
