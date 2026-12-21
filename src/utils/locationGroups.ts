import {
  CableConnection,
  EuroblockDisplayMode,
  LocationGroup,
  LocationZoneBorderStyle,
  LocationZoneKind,
  PlacedDevice,
} from '../types/cad';
import {
  BASE_HORIZONTAL_BADGE_CLEARANCE,
  GRID_SIZE,
  MIN_VERTICAL_DEVICE_GAP,
  WORKSPACE_SAFE_BOUNDS,
  calculateRequiredHorizontalGap,
  computeAlignedColumnStartY,
  getDeviceLayout,
  getDevicePortLocalY,
  getDeviceSignalFlowTier,
  orderColumnByConnectedPorts,
} from './cadLayout';
import { buildWiredPortMap } from './euroblock';
import { WorkspaceBounds } from './pdfPageSizes';
import { getCableBadgeWidth, LABEL_OFFSET } from './routing';

export const LOCATION_ZONE_MIN_WIDTH = 240;
export const LOCATION_ZONE_MIN_HEIGHT = 160;
export const LOCATION_ZONE_HEADER_HEIGHT = 28;
export const LOCATION_ZONE_PAD_X = 40;
/** Horizontal padding on a zone edge that has cross-zone wired cables: 20px port gap + 60px badge + 20px border clearance */
export const LOCATION_ZONE_LABEL_PAD_X = 100;
export const LOCATION_ZONE_PAD_TOP = 60;
export const LOCATION_ZONE_PAD_BOTTOM = 40;
export const LOCATION_ZONE_DEFAULT_COLOR = '#64748b';

export interface LocationZoneSwatch {
  hex: string;
  label: string;
}

export const LOCATION_ZONE_SWATCHES: LocationZoneSwatch[] = [
  { hex: '#64748b', label: 'Architectural Slate' },
  { hex: '#38bdf8', label: 'AV Rack Sky' },
  { hex: '#10b981', label: 'Room Emerald' },
  { hex: '#f59e0b', label: 'Lectern Amber' },
  { hex: '#a855f7', label: 'Plenum Violet' },
  { hex: '#f43f5e', label: 'Critical Rose' },
];

export const LOCATION_ZONE_KIND_LABELS: Record<LocationZoneKind, string> = {
  rack: 'Equipment Rack',
  room: 'Room / Suite',
  lectern: 'Lectern / Table',
  ceiling: 'Ceiling / Plenum',
  wall: 'Wall / Display',
  custom: 'Custom Zone',
};

export function snapToCadGrid(value: number): number {
  return Math.round(value / GRID_SIZE) * GRID_SIZE;
}

export function ceilToCadGrid(value: number): number {
  return Math.ceil(value / GRID_SIZE) * GRID_SIZE;
}

export function floorToCadGrid(value: number): number {
  return Math.floor(value / GRID_SIZE) * GRID_SIZE;
}

/**
 * Extracts a trailing rack-unit suffix such as "/ U03", "/ U14 (Base)", or "- U02".
 */
export function extractRackUnitSuffix(location?: string): string | null {
  if (!location) return null;
  const trimmed = location.trim();
  if (!trimmed) return null;
  const match = trimmed.match(/(\s*[/\-—–]\s*U\d+(?:\s*\([^)]*\))?|\s*\(U\d+\))\s*$/i);
  return match ? match[1].trim() : null;
}

/**
 * Normalizes a device location into its canonical physical enclosure/area name.
 * Strips trailing rack unit specifiers (e.g. "AV Rack 01 / U03" -> "AV Rack 01").
 * Returns null for empty or placeholder values ("Unassigned", "TBD", "N/A").
 */
export function normalizeBaseLocation(location?: string): string | null {
  if (!location) return null;
  const trimmed = location.trim();
  if (!trimmed) return null;

  const withoutRackUnit = trimmed
    .replace(/(\s*[/\-—–]\s*U\d+(?:\s*\([^)]*\))?|\s*\(U\d+\))\s*$/i, '')
    .trim();

  if (!withoutRackUnit) return null;
  const lower = withoutRackUnit.toLowerCase();
  if (lower === 'unassigned' || lower === 'none' || lower === 'n/a' || lower === 'tbd') {
    return null;
  }
  return withoutRackUnit;
}

/**
 * Assigns a new base location name to a device while preserving any existing
 * rack-unit suffix (e.g. "/ U03").
 */
export function mergeLocationWithRackSuffix(
  zoneName: string,
  currentDeviceLocation?: string
): string {
  const cleanZone = zoneName.trim();
  if (!cleanZone) return currentDeviceLocation || '';
  const suffix = extractRackUnitSuffix(currentDeviceLocation);
  if (!suffix) return cleanZone;
  if (suffix.startsWith('/') || suffix.startsWith('-') || suffix.startsWith('—') || suffix.startsWith('–')) {
    return `${cleanZone} ${suffix}`;
  }
  return `${cleanZone} ${suffix}`;
}

/**
 * Infers the most appropriate architectural LocationZoneKind from a location label.
 */
export function inferLocationZoneKind(locationName: string): LocationZoneKind {
  const lower = locationName.toLowerCase();
  if (/\b(rack|idf|mdf|closet|cabinet|credenza|headend|amp room|equipment room)\b/.test(lower)) {
    return 'rack';
  }
  if (/\b(lectern|podium|table|desk|console|floor\s*box|booth|foh)\b/.test(lower)) {
    return 'lectern';
  }
  if (/\b(ceiling|plenum|grid|overhead|soffit|truss|catwalk)\b/.test(lower)) {
    return 'ceiling';
  }
  if (/\b(wall|display|screen|mount|stage|front|rear|side|projection|panel)\b/.test(lower)) {
    return 'wall';
  }
  if (/\b(room|suite|hall|auditorium|sanctuary|lobby|conference|classroom|studio|office)\b/.test(lower)) {
    return 'room';
  }
  return 'custom';
}

export function getDeviceBoundingRect(
  device: PlacedDevice,
  wiredPortIds?: Set<string>,
  euroblockMode: EuroblockDisplayMode = 'wired'
): {
  x: number;
  y: number;
  width: number;
  height: number;
  leftWithOutset: number;
  rightWithOutset: number;
  centerX: number;
  centerY: number;
} {
  const layout = getDeviceLayout(device, { wiredPortIds, euroblockMode });
  const x = snapToCadGrid(device.x);
  const y = snapToCadGrid(device.y);
  const width = layout.deviceWidth;
  const height = layout.totalHeight;
  return {
    x,
    y,
    width,
    height,
    leftWithOutset: x - layout.maxLeftOutset,
    rightWithOutset: x + width + layout.maxRightOutset,
    centerX: x + width / 2,
    centerY: y + height / 2,
  };
}

/**
 * True if the device's center point lies inside the LocationGroup boundary.
 */
export function isDeviceInsideZone(
  device: PlacedDevice,
  zone: LocationGroup,
  wiredPortIds?: Set<string>,
  euroblockMode: EuroblockDisplayMode = 'wired'
): boolean {
  const rect = getDeviceBoundingRect(device, wiredPortIds, euroblockMode);
  return (
    rect.centerX >= zone.x &&
    rect.centerX <= zone.x + zone.width &&
    rect.centerY >= zone.y &&
    rect.centerY <= zone.y + zone.height
  );
}

/**
 * Finds the smallest-area LocationGroup enclosing a device's center point
 * so nested zones (e.g., a Lectern inside a Room) resolve accurately.
 */
export function findBestEnclosingZone(
  device: PlacedDevice,
  zones: LocationGroup[],
  wiredPortIds?: Set<string>,
  euroblockMode: EuroblockDisplayMode = 'wired'
): LocationGroup | null {
  let best: LocationGroup | null = null;
  let bestArea = Infinity;

  for (const zone of zones) {
    if (isDeviceInsideZone(device, zone, wiredPortIds, euroblockMode)) {
      const area = zone.width * zone.height;
      if (area < bestArea) {
        bestArea = area;
        best = zone;
      }
    }
  }

  return best;
}

/**
 * Returns all devices whose primary enclosing zone is the specified zone.
 */
export function getEnclosedDevices(
  zone: LocationGroup,
  devices: PlacedDevice[],
  allZones: LocationGroup[],
  wiredMap?: Map<string, Set<string>>,
  euroblockMode: EuroblockDisplayMode = 'wired'
): PlacedDevice[] {
  const zoneList = allZones.length > 0 ? allZones : [zone];
  return devices.filter((dev) => {
    const best = findBestEnclosingZone(dev, zoneList, wiredMap?.get(dev.id), euroblockMode);
    return best?.id === zone.id;
  });
}

/**
 * Computes a clean, 20px-grid-snapped boundary rectangle around a list of devices,
 * accounting for external connector tabs / CS-X Euroblock outsets and top header clearance.
 */
/**
 * Computes required left/right horizontal zone padding so cross-zone cable ID badges
 * stay strictly inside their own Location Boundary Zone with at least LABEL_OFFSET (20px)
 * from the port dot/breakout apex and 20px clear inside the dashed zone border.
 */
export function computeZoneSideLabelPads(
  zoneDevices: PlacedDevice[],
  cables: CableConnection[] = [],
  allZoneDeviceIds?: Set<string>
): { leftPad: number; rightPad: number } {
  let leftPad = LOCATION_ZONE_PAD_X;
  let rightPad = LOCATION_ZONE_PAD_X;
  if (zoneDevices.length === 0 || cables.length === 0) {
    return { leftPad, rightPad };
  }

  const targetMap = new Map(zoneDevices.map((d) => [d.id, d]));
  const zoneIdSet = allZoneDeviceIds ?? new Set(targetMap.keys());
  const isPortOnRight = (dev: PlacedDevice, portId: string): boolean => {
    if (dev.outputs.some((p) => p.id === portId)) return true;
    const inp = dev.inputs.find((p) => p.id === portId);
    if (inp && inp.direction === 'bidirectional') return true;
    return false;
  };

  for (const c of cables) {
    const fromInZone = zoneIdSet.has(c.fromDeviceId);
    const toInZone = zoneIdSet.has(c.toDeviceId);
    // Only cross-zone cables need label room extending toward the zone's outer border
    if (fromInZone === toInZone) continue;

    const fromDev = targetMap.get(c.fromDeviceId);
    const toDev = targetMap.get(c.toDeviceId);
    if (!fromDev && !toDev) continue;

    const badgeW = getCableBadgeWidth(c.cableIdTag);
    const needed = ceilToCadGrid(LABEL_OFFSET + badgeW + 20);
    if (fromDev) {
      if (isPortOnRight(fromDev, c.fromPortId)) {
        if (needed > rightPad) rightPad = needed;
      } else {
        if (needed > leftPad) leftPad = needed;
      }
    } else if (toDev) {
      if (toDev.outputs.some((p) => p.id === c.toPortId)) {
        if (needed > rightPad) rightPad = needed;
      } else {
        if (needed > leftPad) leftPad = needed;
      }
    }
  }

  return { leftPad, rightPad };
}

export function computeBoundingRectForDevices(
  devices: PlacedDevice[],
  wiredMap?: Map<string, Set<string>>,
  euroblockMode: EuroblockDisplayMode = 'wired',
  sheetBounds: WorkspaceBounds = WORKSPACE_SAFE_BOUNDS,
  labelPads?: { leftPad?: number; rightPad?: number },
  cables?: CableConnection[]
): { x: number; y: number; width: number; height: number } | null {
  if (devices.length === 0) return null;

  const padLeft = labelPads?.leftPad ?? LOCATION_ZONE_PAD_X;
  const padRight = labelPads?.rightPad ?? LOCATION_ZONE_PAD_X;
  const allZoneIds = cables && cables.length > 0 ? new Set(devices.map((d) => d.id)) : undefined;

  let minLeft = Infinity;
  let minTop = Infinity;
  let maxRight = -Infinity;
  let maxBottom = -Infinity;

  for (const dev of devices) {
    const rect = getDeviceBoundingRect(dev, wiredMap?.get(dev.id), euroblockMode);
    let devLeftPad = padLeft;
    let devRightPad = padRight;
    if (cables && cables.length > 0 && allZoneIds) {
      const devPads = computeZoneSideLabelPads([dev], cables, allZoneIds);
      devLeftPad = devPads.leftPad;
      devRightPad = devPads.rightPad;
    }
    if (rect.leftWithOutset - devLeftPad < minLeft) minLeft = rect.leftWithOutset - devLeftPad;
    if (rect.y < minTop) minTop = rect.y;
    if (rect.rightWithOutset + devRightPad > maxRight) maxRight = rect.rightWithOutset + devRightPad;
    if (rect.y + rect.height > maxBottom) maxBottom = rect.y + rect.height;
  }

  const rawX = Math.max(sheetBounds.minX, floorToCadGrid(minLeft));
  const rawY = Math.max(sheetBounds.minY, floorToCadGrid(minTop - LOCATION_ZONE_PAD_TOP));
  const rawRight = Math.min(sheetBounds.maxX, ceilToCadGrid(maxRight));
  const rawBottom = Math.min(sheetBounds.maxY, ceilToCadGrid(maxBottom + LOCATION_ZONE_PAD_BOTTOM));

  const width = Math.max(LOCATION_ZONE_MIN_WIDTH, rawRight - rawX);
  const height = Math.max(LOCATION_ZONE_MIN_HEIGHT, rawBottom - rawY);
  const x = Math.max(sheetBounds.minX, Math.min(sheetBounds.maxX - width, rawX));
  const y = Math.max(sheetBounds.minY, Math.min(sheetBounds.maxY - height, rawY));

  return {
    x,
    y,
    width,
    height,
  };
}

export function fitZoneToDevices(
  zone: LocationGroup,
  devices: PlacedDevice[],
  wiredMap?: Map<string, Set<string>>,
  euroblockMode: EuroblockDisplayMode = 'wired',
  sheetBounds: WorkspaceBounds = WORKSPACE_SAFE_BOUNDS
): LocationGroup {
  const bounds = computeBoundingRectForDevices(devices, wiredMap, euroblockMode, sheetBounds);
  if (!bounds) return zone;
  return {
    ...zone,
    ...bounds,
  };
}

/**
 * Auto-expands unlocked Location Boundary Zones so newly added or assigned devices
 * (including connector tabs / Euroblock outsets and zone padding) fit completely inside.
 * Only ever expands zones (never shrinks existing user-sized boundaries) and stays
 * strictly inside the 0.75" PDF printable margin.
 */
export function expandZonesToFitDevices(
  zones: LocationGroup[],
  devices: PlacedDevice[],
  cables: CableConnection[] = [],
  euroblockMode: EuroblockDisplayMode = 'wired',
  extraDeviceIdsByZoneId?: Map<string, Set<string>>,
  sheetBounds: WorkspaceBounds = WORKSPACE_SAFE_BOUNDS
): LocationGroup[] {
  if (zones.length === 0 || devices.length === 0) return zones;

  const wiredMap = buildWiredPortMap(cables);
  let didChange = false;

  const nextZones = zones.map((zone) => {
    if (zone.locked) return zone;

    const zoneKey = zone.name.trim().toLowerCase();
    const extraIds = extraDeviceIdsByZoneId?.get(zone.id);
    const matchingDevices = devices.filter((d) => {
      if (extraIds?.has(d.id)) return true;
      const base = normalizeBaseLocation(d.location);
      return Boolean(base && base.toLowerCase() === zoneKey);
    });

    if (matchingDevices.length === 0) return zone;

    const required = computeBoundingRectForDevices(
      matchingDevices,
      wiredMap,
      euroblockMode,
      sheetBounds,
      undefined,
      cables
    );
    if (!required) return zone;

    const curRight = zone.x + zone.width;
    const curBottom = zone.y + zone.height;
    const reqRight = required.x + required.width;
    const reqBottom = required.y + required.height;

    const nextX = Math.max(sheetBounds.minX, Math.min(zone.x, required.x));
    const nextY = Math.max(sheetBounds.minY, Math.min(zone.y, required.y));
    const nextRight = Math.min(sheetBounds.maxX, Math.max(curRight, reqRight));
    const nextBottom = Math.min(sheetBounds.maxY, Math.max(curBottom, reqBottom));

    const nextWidth = Math.max(LOCATION_ZONE_MIN_WIDTH, nextRight - nextX);
    const nextHeight = Math.max(LOCATION_ZONE_MIN_HEIGHT, nextBottom - nextY);

    if (
      nextX === zone.x &&
      nextY === zone.y &&
      nextWidth === zone.width &&
      nextHeight === zone.height
    ) {
      return zone;
    }

    didChange = true;
    return {
      ...zone,
      x: nextX,
      y: nextY,
      width: nextWidth,
      height: nextHeight,
    };
  });

  return didChange ? nextZones : zones;
}

export function createLocationGroup(params: {
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  kind?: LocationZoneKind;
  color?: string;
  borderStyle?: LocationZoneBorderStyle;
  subtitle?: string;
  bounds?: WorkspaceBounds;
}): LocationGroup {
  const sheetBounds = params.bounds ?? WORKSPACE_SAFE_BOUNDS;
  const cleanName = params.name.trim() || 'Location Zone';
  const width = Math.max(LOCATION_ZONE_MIN_WIDTH, snapToCadGrid(params.width));
  const height = Math.max(LOCATION_ZONE_MIN_HEIGHT, snapToCadGrid(params.height));
  return {
    id: `loc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: cleanName,
    subtitle: params.subtitle,
    kind: params.kind ?? inferLocationZoneKind(cleanName),
    x: snapToCadGrid(
      Math.max(sheetBounds.minX, Math.min(sheetBounds.maxX - width, params.x))
    ),
    y: snapToCadGrid(
      Math.max(sheetBounds.minY, Math.min(sheetBounds.maxY - height, params.y))
    ),
    width,
    height,
    color: params.color ?? LOCATION_ZONE_DEFAULT_COLOR,
    borderStyle: params.borderStyle ?? 'dashed',
    showFill: true,
    locked: false,
    autoAssignOnDrop: true,
  };
}

export interface GenerateLocationGroupsResult {
  groups: LocationGroup[];
  createdCount: number;
  updatedCount: number;
  scatteredLocations: string[];
}

/**
 * Scans devices on a sheet, normalizes their base location names (collapsing rack U suffixes),
 * and generates or updates tightly fitted AVIXA Location Boundary Zones.
 * Detects if a location's bounding box encompasses unrelated devices from other locations.
 */
export function generateLocationGroupsFromSheet(
  devices: PlacedDevice[],
  cables: CableConnection[],
  existingZones: LocationGroup[] = [],
  euroblockMode: EuroblockDisplayMode = 'wired'
): GenerateLocationGroupsResult {
  const wiredMap = buildWiredPortMap(cables);
  const groupedDevices = new Map<string, { displayName: string; items: PlacedDevice[] }>();

  for (const dev of devices) {
    const base = normalizeBaseLocation(dev.location);
    if (!base) continue;
    const key = base.toLowerCase();
    const existing = groupedDevices.get(key);
    if (existing) {
      existing.items.push(dev);
    } else {
      groupedDevices.set(key, { displayName: base, items: [dev] });
    }
  }

  const existingByKey = new Map<string, LocationGroup>();
  for (const zone of existingZones) {
    existingByKey.set(zone.name.trim().toLowerCase(), zone);
  }

  const resultGroups: LocationGroup[] = [];
  const handledKeys = new Set<string>();
  const scatteredLocations: string[] = [];
  let createdCount = 0;
  let updatedCount = 0;

  for (const [key, entry] of groupedDevices.entries()) {
    handledKeys.add(key);
    const bounds = computeBoundingRectForDevices(entry.items, wiredMap, euroblockMode);
    if (!bounds) continue;

    // Check whether this bounding box accidentally wraps devices from a different location
    const memberIds = new Set(entry.items.map((d) => d.id));
    const hasForeignOverlap = devices.some((other) => {
      if (memberIds.has(other.id)) return false;
      const otherBase = normalizeBaseLocation(other.location);
      if (!otherBase || otherBase.toLowerCase() === key) return false;
      const r = getDeviceBoundingRect(other, wiredMap.get(other.id), euroblockMode);
      return (
        r.centerX >= bounds.x &&
        r.centerX <= bounds.x + bounds.width &&
        r.centerY >= bounds.y &&
        r.centerY <= bounds.y + bounds.height
      );
    });
    if (hasForeignOverlap) {
      scatteredLocations.push(entry.displayName);
    }

    const prev = existingByKey.get(key);
    if (prev) {
      if (prev.locked) {
        resultGroups.push(prev);
      } else {
        resultGroups.push({
          ...prev,
          ...bounds,
        });
        updatedCount += 1;
      }
    } else {
      resultGroups.push(
        createLocationGroup({
          name: entry.displayName,
          ...bounds,
        })
      );
      createdCount += 1;
    }
  }

  // Keep any manually drawn zones that did not match a device location
  for (const zone of existingZones) {
    const key = zone.name.trim().toLowerCase();
    if (!handledKeys.has(key)) {
      resultGroups.push(zone);
    }
  }

  return {
    groups: resultGroups,
    createdCount,
    updatedCount,
    scatteredLocations,
  };
}

/**
 * Computes topological left-to-right signal-flow depth for each device on a sheet.
 */
function computeSignalFlowDepths(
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

  const depth = new Map<string, number>();
  const queue: string[] = [];

  for (const dev of devices) {
    if ((inDegree.get(dev.id) || 0) === 0) {
      depth.set(dev.id, 0);
      queue.push(dev.id);
    }
  }

  // Kahn's topological relaxation (handles cycles gracefully via visited limit)
  const visitedCount = new Map<string, number>();
  while (queue.length > 0) {
    const cur = queue.shift()!;
    const curDepth = depth.get(cur) ?? 0;
    const targets = outgoing.get(cur);
    if (!targets) continue;

    for (const next of targets) {
      const candidate = curDepth + 1;
      if (candidate > (depth.get(next) ?? -1)) {
        depth.set(next, candidate);
      }
      const nextIn = (inDegree.get(next) || 1) - 1;
      inDegree.set(next, nextIn);
      const visits = (visitedCount.get(next) || 0) + 1;
      visitedCount.set(next, visits);
      if (nextIn === 0 || visits === 1) {
        if (nextIn === 0) queue.push(next);
      }
    }
  }

  // Fallback for devices inside cycles or disconnected components: infer depth from relative X
  const maxAssignedDepth = Math.max(0, ...Array.from(depth.values()));
  const minX = Math.min(...devices.map((d) => d.x));
  const maxX = Math.max(...devices.map((d) => d.x));
  const spanX = Math.max(1, maxX - minX);

  for (const dev of devices) {
    if (!depth.has(dev.id)) {
      const normalized = (dev.x - minX) / spanX;
      depth.set(dev.id, normalized * Math.max(1, maxAssignedDepth));
    }
  }

  return depth;
}

export interface ArrangeByLocationResult {
  devices: PlacedDevice[];
  locationGroups: LocationGroup[];
  groupCount: number;
}

/**
 * Clusters co-located devices into clean left-to-right AVIXA Location Boundary Zones
 * while preserving signal-flow stage ordering, 20px vertical spacing, and required
 * horizontal cable raceway corridors.
 */
export function arrangeDevicesByLocation(
  devices: PlacedDevice[],
  cables: CableConnection[],
  existingZones: LocationGroup[] = [],
  euroblockMode: EuroblockDisplayMode = 'wired',
  sheetBounds: WorkspaceBounds = WORKSPACE_SAFE_BOUNDS
): ArrangeByLocationResult {
  if (devices.length === 0) {
    return { devices: [], locationGroups: existingZones, groupCount: 0 };
  }

  const wiredMap = buildWiredPortMap(cables);
  const depths = computeSignalFlowDepths(devices, cables);

  interface LocationBucket {
    key: string;
    displayName: string | null; // null = Unassigned
    items: PlacedDevice[];
    avgTier: number;
    avgDepth: number;
    avgX: number;
  }

  const bucketMap = new Map<string, LocationBucket>();
  for (const dev of devices) {
    const base = normalizeBaseLocation(dev.location);
    const key = base ? base.toLowerCase() : '__unassigned__';
    const existing = bucketMap.get(key);
    if (existing) {
      existing.items.push(dev);
    } else {
      bucketMap.set(key, {
        key,
        displayName: base,
        items: [dev],
        avgTier: 1,
        avgDepth: 0,
        avgX: 0,
      });
    }
  }

  const buckets = Array.from(bucketMap.values());
  for (const bucket of buckets) {
    const count = bucket.items.length;
    bucket.avgTier =
      bucket.items.reduce((acc, d) => acc + getDeviceSignalFlowTier(d), 0) / count;
    bucket.avgDepth =
      bucket.items.reduce((acc, d) => acc + (depths.get(d.id) ?? 0), 0) / count;
    bucket.avgX = bucket.items.reduce((acc, d) => acc + d.x, 0) / count;
  }

  // Sort buckets left-to-right: Inputs (tier 0) -> Core In/Out (tier 1) -> Outputs (tier 2),
  // then by topological signal-flow depth, then original X position
  buckets.sort((a, b) => {
    if (Math.abs(a.avgTier - b.avgTier) > 0.25) {
      return a.avgTier - b.avgTier;
    }
    if (Math.abs(a.avgDepth - b.avgDepth) > 0.15) {
      return a.avgDepth - b.avgDepth;
    }
    return a.avgX - b.avgX;
  });

  const existingByKey = new Map<string, LocationGroup>();
  for (const z of existingZones) {
    existingByKey.set(z.name.trim().toLowerCase(), z);
  }

  const updatedDeviceMap = new Map<string, PlacedDevice>();
  const newZones: LocationGroup[] = [];
  const handledZoneKeys = new Set<string>();

  // Reserve a dedicated perimeter cable raceway gutter inside the active sheet PDF printable margin
  // so wrap-around cables can run cleanly outside Location Boundary Zones and their floating header tabs.
  const sheetSpanW = sheetBounds.maxX - sheetBounds.minX;
  const PERIMETER_RACEWAY_GUTTER = sheetSpanW >= 2400 ? 120 : 60;
  const START_X = sheetBounds.minX + PERIMETER_RACEWAY_GUTTER + LOCATION_ZONE_PAD_X + 40;
  const START_Y = sheetBounds.minY + PERIMETER_RACEWAY_GUTTER + LOCATION_ZONE_PAD_TOP;
  const MAX_COL_HEIGHT = Math.max(
    240,
    sheetBounds.maxY - PERIMETER_RACEWAY_GUTTER - LOCATION_ZONE_PAD_BOTTOM - START_Y
  );
  const ZONE_INTER_GAP = 100; // Preferred separation between adjacent dashed frames
  const MIN_ZONE_INTER_GAP = 80; // Cross-zone labels live inside zones, so 80px leaves 3 clean open trunk lanes

  const degById = new Map<string, number>();
  for (const c of cables) {
    degById.set(c.fromDeviceId, (degById.get(c.fromDeviceId) || 0) + 1);
    degById.set(c.toDeviceId, (degById.get(c.toDeviceId) || 0) + 1);
  }

  interface PreparedBucket {
    bucket: LocationBucket;
    subCols: PlacedDevice[][];
    subColMaxW: number[];
    subColLeftOutsets: number[];
    subColRightOutsets: number[];
    subGaps: number[];
    leftOverhang: number;
    rightOverhang: number;
    estHeight: number;
    anchorSubIdx: number;
  }

  // Pass 1: Partition each bucket into intra-zone depth sub-columns and compute preferred gaps
  const preparedBuckets: PreparedBucket[] = buckets.map((bucket) => {
    const bucketIdSet = new Set(bucket.items.map((d) => d.id));
    const intraCables = cables.filter(
      (c) => bucketIdSet.has(c.fromDeviceId) && bucketIdSet.has(c.toDeviceId) && c.fromDeviceId !== c.toDeviceId
    );
    const intraDepth = new Map<string, number>();
    const hasIntraDepth = intraCables.length > 0 && bucket.items.length >= 2;
    if (hasIntraDepth) {
      const inDeg = new Map<string, number>();
      const outMap = new Map<string, Set<string>>();
      for (const dev of bucket.items) {
        inDeg.set(dev.id, 0);
        outMap.set(dev.id, new Set());
      }
      for (const c of intraCables) {
        const set = outMap.get(c.fromDeviceId);
        if (set && !set.has(c.toDeviceId)) {
          set.add(c.toDeviceId);
          inDeg.set(c.toDeviceId, (inDeg.get(c.toDeviceId) || 0) + 1);
        }
      }
      const q: string[] = [];
      for (const dev of bucket.items) {
        if ((inDeg.get(dev.id) || 0) === 0) {
          intraDepth.set(dev.id, 0);
          q.push(dev.id);
        }
      }
      const visits = new Map<string, number>();
      while (q.length > 0) {
        const cur = q.shift()!;
        const curD = intraDepth.get(cur) ?? 0;
        for (const nxt of outMap.get(cur) || []) {
          if (curD + 1 > (intraDepth.get(nxt) ?? -1)) {
            intraDepth.set(nxt, curD + 1);
          }
          const nextIn = (inDeg.get(nxt) || 1) - 1;
          inDeg.set(nxt, nextIn);
          visits.set(nxt, (visits.get(nxt) || 0) + 1);
          if (nextIn === 0 && (visits.get(nxt) || 0) <= bucket.items.length) {
            q.push(nxt);
          }
        }
      }
      // Devices with no intra-zone cables stay aligned by their global signal-flow tier
      const maxD = Math.max(0, ...Array.from(intraDepth.values()));
      for (const dev of bucket.items) {
        if (!intraDepth.has(dev.id)) {
          const t = getDeviceSignalFlowTier(dev);
          intraDepth.set(dev.id, Math.min(maxD, t === 0 ? 0 : t === 2 ? maxD : Math.max(0, maxD - 1)));
        }
      }
    }

    const orderedItems = [...bucket.items].sort((a, b) => {
      if (hasIntraDepth) {
        const ida = intraDepth.get(a.id) ?? 0;
        const idb = intraDepth.get(b.id) ?? 0;
        if (ida !== idb) return ida - idb;
      }
      const ta = getDeviceSignalFlowTier(a);
      const tb = getDeviceSignalFlowTier(b);
      if (ta !== tb) return ta - tb;
      const da = depths.get(a.id) ?? 0;
      const db = depths.get(b.id) ?? 0;
      if (Math.abs(da - db) > 0.25) return da - db;
      return a.y - b.y;
    });

    const subCols: PlacedDevice[][] = [];
    if (hasIntraDepth) {
      const stageMap = new Map<number, PlacedDevice[]>();
      for (const dev of orderedItems) {
        const d = intraDepth.get(dev.id) ?? 0;
        const arr = stageMap.get(d);
        if (arr) arr.push(dev);
        else stageMap.set(d, [dev]);
      }
      const stages = Array.from(stageMap.keys()).sort((a, b) => a - b);
      for (const st of stages) {
        const stageItems = stageMap.get(st)!;
        let currentCol: PlacedDevice[] = [];
        let currentSubColHeight = 0;
        for (const dev of stageItems) {
          const layout = getDeviceLayout(dev, {
            wiredPortIds: wiredMap.get(dev.id),
            euroblockMode,
          });
          if (
            currentCol.length > 0 &&
            (currentSubColHeight + layout.totalHeight + MIN_VERTICAL_DEVICE_GAP > MAX_COL_HEIGHT ||
              currentCol.length >= 5)
          ) {
            subCols.push(currentCol);
            currentCol = [dev];
            currentSubColHeight = layout.totalHeight;
          } else {
            currentCol.push(dev);
            currentSubColHeight += (currentCol.length > 1 ? MIN_VERTICAL_DEVICE_GAP : 0) + layout.totalHeight;
          }
        }
        if (currentCol.length > 0) subCols.push(currentCol);
      }
    } else {
      subCols.push([]);
      let currentSubColHeight = 0;
      for (const dev of orderedItems) {
        const layout = getDeviceLayout(dev, {
          wiredPortIds: wiredMap.get(dev.id),
          euroblockMode,
        });
        const currentCol = subCols[subCols.length - 1];
        if (
          currentCol.length > 0 &&
          (currentSubColHeight + layout.totalHeight + MIN_VERTICAL_DEVICE_GAP > MAX_COL_HEIGHT ||
            currentCol.length >= 5)
        ) {
          subCols.push([dev]);
          currentSubColHeight = layout.totalHeight;
        } else {
          currentCol.push(dev);
          currentSubColHeight += (currentCol.length > 1 ? MIN_VERTICAL_DEVICE_GAP : 0) + layout.totalHeight;
        }
      }
    }

    const subColMaxW: number[] = [];
    const subColLeftOutsets: number[] = [];
    const subColRightOutsets: number[] = [];
    const subGaps: number[] = [];
    const zoneSidePads = bucket.displayName
      ? {
          leftPad: computeZoneSideLabelPads(subCols[0] ?? [], cables, bucketIdSet).leftPad,
          rightPad: computeZoneSideLabelPads(subCols[subCols.length - 1] ?? [], cables, bucketIdSet).rightPad,
        }
      : { leftPad: 0, rightPad: 0 };
    let leftOverhang = zoneSidePads.leftPad;
    let rightOverhang = zoneSidePads.rightPad;
    let maxSubColH = 0;
    for (let sIdx = 0; sIdx < subCols.length; sIdx++) {
      const col = subCols[sIdx];
      let maxW = 0;
      let maxLO = 0;
      let maxRO = 0;
      let colH = 0;
      for (let dIdx = 0; dIdx < col.length; dIdx++) {
        const dev = col[dIdx];
        const layout = getDeviceLayout(dev, {
          wiredPortIds: wiredMap.get(dev.id),
          euroblockMode,
        });
        if (layout.deviceWidth > maxW) maxW = layout.deviceWidth;
        if (layout.maxLeftOutset > maxLO) maxLO = layout.maxLeftOutset;
        if (layout.maxRightOutset > maxRO) maxRO = layout.maxRightOutset;
        colH += (dIdx > 0 ? MIN_VERTICAL_DEVICE_GAP : 0) + layout.totalHeight;
        if (sIdx === 0) {
          leftOverhang = Math.max(leftOverhang, layout.maxLeftOutset + zoneSidePads.leftPad);
        }
        if (sIdx === subCols.length - 1) {
          rightOverhang = Math.max(rightOverhang, layout.maxRightOutset + zoneSidePads.rightPad);
        }
      }
      if (colH > maxSubColH) maxSubColH = colH;
      subColMaxW.push(maxW);
      subColLeftOutsets.push(maxLO);
      subColRightOutsets.push(maxRO);
    }
    for (let sIdx = 1; sIdx < subCols.length; sIdx++) {
      const prevSub = subCols[sIdx - 1];
      const col = subCols[sIdx];
      let subGap = BASE_HORIZONTAL_BADGE_CLEARANCE + 40;
      for (const a of prevSub) {
        for (const b of col) {
          const req = calculateRequiredHorizontalGap(a, b, cables);
          if (req > subGap) subGap = req;
        }
      }
      const outsetMin = subColRightOutsets[sIdx - 1] + subColLeftOutsets[sIdx] + BASE_HORIZONTAL_BADGE_CLEARANCE;
      subGaps.push(ceilToCadGrid(Math.max(subGap, outsetMin)));
    }
    const estHeight =
      maxSubColH + (bucket.displayName ? LOCATION_ZONE_PAD_TOP + LOCATION_ZONE_PAD_BOTTOM : 0);

    let anchorSubIdx = 0;
    let bestSubDeg = -1;
    for (let i = 0; i < subCols.length; i++) {
      const deg = subCols[i].reduce((s, d) => s + (degById.get(d.id) || 0), 0);
      if (deg > bestSubDeg) {
        bestSubDeg = deg;
        anchorSubIdx = i;
      }
    }

    return {
      bucket,
      subCols,
      subColMaxW,
      subColLeftOutsets,
      subColRightOutsets,
      subGaps,
      leftOverhang,
      rightOverhang,
      estHeight,
      anchorSubIdx,
    };
  });

  // Compute preferred inter-bucket gaps (device-to-device clearance)
  const interBucketGaps: number[] = [];
  const interBucketMinGaps: number[] = [];
  for (let bIdx = 1; bIdx < preparedBuckets.length; bIdx++) {
    const prev = preparedBuckets[bIdx - 1];
    const next = preparedBuckets[bIdx];
    let maxCorridorGap = BASE_HORIZONTAL_BADGE_CLEARANCE + 40;
    for (const prevDev of prev.bucket.items) {
      for (const nextDev of next.bucket.items) {
        const req = calculateRequiredHorizontalGap(prevDev, nextDev, cables);
        if (req > maxCorridorGap) maxCorridorGap = req;
      }
    }
    const minZoneGap =
      (prev.bucket.displayName ? prev.rightOverhang : 0) +
      (next.bucket.displayName ? next.leftOverhang : 0) +
      MIN_ZONE_INTER_GAP;
    const minGap = ceilToCadGrid(Math.max(BASE_HORIZONTAL_BADGE_CLEARANCE, minZoneGap));
    const preferredGap = ceilToCadGrid(
      Math.max(maxCorridorGap, BASE_HORIZONTAL_BADGE_CLEARANCE + ZONE_INTER_GAP, minGap)
    );
    interBucketGaps.push(preferredGap);
    interBucketMinGaps.push(minGap);
  }

  // Compress excess slack proportionally when total width exceeds the perimeter raceway safe span
  const getTotalSpan = () => {
    let total = 0;
    for (let bIdx = 0; bIdx < preparedBuckets.length; bIdx++) {
      const pb = preparedBuckets[bIdx];
      if (bIdx > 0) total += interBucketGaps[bIdx - 1];
      for (let sIdx = 0; sIdx < pb.subColMaxW.length; sIdx++) {
        if (sIdx > 0) total += pb.subGaps[sIdx - 1];
        total += pb.subColMaxW[sIdx];
      }
    }
    return total;
  };

  const firstLeftOverhang = preparedBuckets[0]?.bucket.displayName
    ? preparedBuckets[0].leftOverhang
    : 0;
  const lastRightOverhang = preparedBuckets[preparedBuckets.length - 1]?.bucket.displayName
    ? preparedBuckets[preparedBuckets.length - 1].rightOverhang
    : 0;
  const maxZoneRightPreferred = sheetBounds.maxX - PERIMETER_RACEWAY_GUTTER;
  const maxAllowedDeviceSpan = Math.max(
    0,
    maxZoneRightPreferred - lastRightOverhang - START_X
  );

  const compressGaps = (
    gaps: number[],
    minGaps: number[],
    excess: number
  ): number => {
    if (excess <= 0 || gaps.length === 0) return excess;
    const totalSlack = gaps.reduce((s, g, i) => s + Math.max(0, g - minGaps[i]), 0);
    if (totalSlack <= 0) return excess;
    const ratio = Math.min(1, excess / totalSlack);
    let reduced = 0;
    for (let i = 0; i < gaps.length; i++) {
      const slack = Math.max(0, gaps[i] - minGaps[i]);
      if (slack <= 0) continue;
      const trim = Math.min(slack, Math.ceil((slack * ratio) / GRID_SIZE) * GRID_SIZE);
      gaps[i] -= trim;
      reduced += trim;
    }
    return Math.max(0, excess - reduced);
  };

  let cursorX = START_X;
  let overflow = Math.max(0, getTotalSpan() - maxAllowedDeviceSpan);
  if (overflow > 0) {
    // 1. Trim slack in inter-zone corridors first
    overflow = compressGaps(interBucketGaps, interBucketMinGaps, overflow);
  }
  if (overflow > 0 && sheetSpanW >= 3600) {
    // 2. On wide sheets, gently flex horizontal outer gutters from 120px down to 80px
    //    before squeezing intra-zone cable corridors (preserving full badge/lane separation).
    const minOuterGutter = 80;
    const flexPerSide = Math.max(0, PERIMETER_RACEWAY_GUTTER - minOuterGutter);
    const flexLeft = Math.min(flexPerSide, Math.ceil(Math.min(overflow, flexPerSide) / GRID_SIZE) * GRID_SIZE);
    if (flexLeft > 0) {
      cursorX = snapToCadGrid(cursorX - flexLeft);
      overflow = Math.max(0, overflow - flexLeft);
    }
    const flexRight = Math.min(flexPerSide, overflow);
    if (flexRight > 0) {
      overflow = Math.max(0, overflow - flexRight);
    }
  }
  if (overflow > 0) {
    // 3. Trim slack in intra-zone sub-column gaps, NEVER below real port-to-port 200px + Euroblock outsets
    const flatSubGaps: number[] = [];
    const flatSubMins: number[] = [];
    const flatSubRefs: Array<{ pb: PreparedBucket; sIdx: number }> = [];
    for (const pb of preparedBuckets) {
      for (let sIdx = 0; sIdx < pb.subGaps.length; sIdx++) {
        const leftIds = new Set(pb.subCols[sIdx].map((d) => d.id));
        const rightIds = new Set(pb.subCols[sIdx + 1].map((d) => d.id));
        const cats = new Set<string>();
        for (const c of cables) {
          if (
            (leftIds.has(c.fromDeviceId) && rightIds.has(c.toDeviceId)) ||
            (rightIds.has(c.fromDeviceId) && leftIds.has(c.toDeviceId))
          ) {
            cats.add(c.signalCategory);
          }
        }
        const laneExtra = Math.max(0, cats.size - 1) * 20;
        flatSubGaps.push(pb.subGaps[sIdx]);
        flatSubMins.push(
          ceilToCadGrid(
            pb.subColRightOutsets[sIdx] +
              pb.subColLeftOutsets[sIdx + 1] +
              BASE_HORIZONTAL_BADGE_CLEARANCE +
              laneExtra
          )
        );
        flatSubRefs.push({ pb, sIdx });
      }
    }
    overflow = compressGaps(flatSubGaps, flatSubMins, overflow);
    flatSubRefs.forEach(({ pb, sIdx }, i) => {
      pb.subGaps[sIdx] = flatSubGaps[i];
    });
  }

  // Build horizontal zone columns. When a single horizontal row still overflows the sheet width
  // (e.g., ARCH D landscape with 5 location zones), stack adjacent unconnected zones vertically
  // inside a shared right-side column so internal Euroblock cable corridors stay roomy and non-overlapping.
  const ZONE_VERTICAL_GAP = 80;
  const maxZoneColHeight = Math.max(
    400,
    sheetBounds.maxY - sheetBounds.minY - Math.min(PERIMETER_RACEWAY_GUTTER, 80) * 2
  );
  const zoneColumns: PreparedBucket[][] = preparedBuckets.map((pb) => [pb]);

  const bucketsDirectlyConnected = (a: PreparedBucket, b: PreparedBucket): boolean => {
    const aIds = new Set(a.bucket.items.map((d) => d.id));
    const bIds = new Set(b.bucket.items.map((d) => d.id));
    return cables.some(
      (c) =>
        (aIds.has(c.fromDeviceId) && bIds.has(c.toDeviceId)) ||
        (bIds.has(c.fromDeviceId) && aIds.has(c.toDeviceId))
    );
  };

  const getBucketDeviceSpanW = (pb: PreparedBucket): number => {
    let w = 0;
    for (let sIdx = 0; sIdx < pb.subColMaxW.length; sIdx++) {
      if (sIdx > 0) w += pb.subGaps[sIdx - 1];
      w += pb.subColMaxW[sIdx];
    }
    return w;
  };

  const getZoneColsTotalWidth = (cols: PreparedBucket[][]): number => {
    let total = 0;
    for (let cIdx = 0; cIdx < cols.length; cIdx++) {
      const col = cols[cIdx];
      const maxSpan = Math.max(...col.map((pb) => getBucketDeviceSpanW(pb)));
      if (cIdx > 0) {
        const prevCol = cols[cIdx - 1];
        const prevRO = Math.max(...prevCol.map((pb) => (pb.bucket.displayName ? pb.rightOverhang : 0)));
        const nextLO = Math.max(...col.map((pb) => (pb.bucket.displayName ? pb.leftOverhang : 0)));
        total += ceilToCadGrid(Math.max(BASE_HORIZONTAL_BADGE_CLEARANCE, prevRO + nextLO + MIN_ZONE_INTER_GAP));
      }
      total += maxSpan;
    }
    return total;
  };

  if (overflow > 0 && zoneColumns.length >= 3) {
    // Merge adjacent unconnected single-column buckets from right to left until columns fit comfortably
    const safeSpanLimit = Math.max(
      0,
      sheetBounds.maxX -
        Math.min(PERIMETER_RACEWAY_GUTTER, 80) -
        (sheetBounds.minX + Math.min(PERIMETER_RACEWAY_GUTTER, 80) + firstLeftOverhang) -
        lastRightOverhang
    );
    let merged = true;
    while (merged && zoneColumns.length >= 2 && getZoneColsTotalWidth(zoneColumns) > safeSpanLimit) {
      merged = false;
      for (let i = zoneColumns.length - 1; i >= 1; i--) {
        const rightCol = zoneColumns[i];
        const leftCol = zoneColumns[i - 1];
        // Prefer merging compact single-sub-column zones without direct inter-zone wires between them
        if (leftCol.some((p) => p.subCols.length > 1) || rightCol.some((p) => p.subCols.length > 1)) {
          continue;
        }
        const hasDirectLink = leftCol.some((a) => rightCol.some((b) => bucketsDirectlyConnected(a, b)));
        if (hasDirectLink) continue;
        const combinedH =
          leftCol.reduce((s, p) => s + p.estHeight, 0) +
          rightCol.reduce((s, p) => s + p.estHeight, 0) +
          (leftCol.length + rightCol.length - 1) * ZONE_VERTICAL_GAP;
        if (combinedH <= maxZoneColHeight) {
          zoneColumns.splice(i - 1, 2, [...leftCol, ...rightCol]);
          merged = true;
          break;
        }
      }
    }
    // If we reduced columns, recompute horizontal overflow and keep comfortable outer gutters
    if (zoneColumns.length < preparedBuckets.length) {
      const outerGutter = Math.min(PERIMETER_RACEWAY_GUTTER, 80);
      const colTotalW = getZoneColsTotalWidth(zoneColumns);
      const lastCol = zoneColumns[zoneColumns.length - 1];
      const lastColRO = Math.max(...lastCol.map((pb) => (pb.bucket.displayName ? pb.rightOverhang : 0)));
      const firstCol = zoneColumns[0];
      const firstColLO = Math.max(...firstCol.map((pb) => (pb.bucket.displayName ? pb.leftOverhang : 0)));
      const idealStart = sheetBounds.minX + outerGutter + firstColLO;
      const avail = sheetBounds.maxX - outerGutter - lastColRO - idealStart;
      cursorX = snapToCadGrid(idealStart);
      overflow = Math.max(0, colTotalW - avail);
    }
  }

  // If still overflowing slightly, shift cursorX leftward within the left perimeter gutter (keep >= 40px from safe edge)
  if (overflow > 0) {
    const minStartX = sheetBounds.minX + firstLeftOverhang + 40;
    const shift = Math.min(Math.max(0, cursorX - minStartX), ceilToCadGrid(overflow));
    cursorX = snapToCadGrid(cursorX - shift);
  }

  // Pass 2: Place all zone columns, buckets, and sub-columns with connected-port vertical alignment
  // Cross-zone labels live inside their own zones (padded via computeZoneSideLabelPads), so
  // MIN_ZONE_INTER_GAP (80px) already provides 3 clean open trunk lanes without extra horizontal bloat.
  const stackedExtraGap = 0;
  for (let cIdx = 0; cIdx < zoneColumns.length; cIdx++) {
    const colBuckets = zoneColumns[cIdx];
    if (cIdx > 0) {
      const prevCol = zoneColumns[cIdx - 1];
      let gap: number;
      if (zoneColumns.length === preparedBuckets.length) {
        gap = interBucketGaps[cIdx - 1];
      } else {
        const prevRO = Math.max(...prevCol.map((pb) => (pb.bucket.displayName ? pb.rightOverhang : 0)));
        const nextLO = Math.max(...colBuckets.map((pb) => (pb.bucket.displayName ? pb.leftOverhang : 0)));
        gap = ceilToCadGrid(
          Math.max(
            BASE_HORIZONTAL_BADGE_CLEARANCE,
            prevRO + nextLO + MIN_ZONE_INTER_GAP + stackedExtraGap
          )
        );
      }
      cursorX = ceilToCadGrid(cursorX + gap);
    }

    // Order stacked zones inside a shared column by their connected port Y in already-placed columns
    // so horizontal wires fan out smoothly without crossing each other.
    const orderedColBuckets =
      colBuckets.length > 1
        ? [...colBuckets].sort((a, b) => {
            const avgConnectedY = (pb: PreparedBucket): number => {
              const ids = new Set(pb.bucket.items.map((d) => d.id));
              const ys: number[] = [];
              for (const c of cables) {
                const toHere = ids.has(c.toDeviceId);
                const fromHere = ids.has(c.fromDeviceId);
                if (toHere === fromHere) continue;
                const otherDev = updatedDeviceMap.get(toHere ? c.fromDeviceId : c.toDeviceId);
                if (!otherDev) continue;
                const otherPort = toHere ? c.fromPortId : c.toPortId;
                ys.push(otherDev.y + getDevicePortLocalY(otherDev, otherPort, wiredMap.get(otherDev.id), euroblockMode));
              }
              return ys.length > 0 ? ys.reduce((s, y) => s + y, 0) / ys.length : 1e9;
            };
            return avgConnectedY(a) - avgConnectedY(b);
          })
        : colBuckets;

    let colStackY = START_Y;
    let colMaxRight = cursorX;

    for (let stackIdx = 0; stackIdx < orderedColBuckets.length; stackIdx++) {
      const { bucket, subCols, subColMaxW, subGaps, anchorSubIdx } = orderedColBuckets[stackIdx];

      const subColXs: number[] = [];
      let subColX = cursorX;
      let bucketMaxRight = cursorX;
      for (let sIdx = 0; sIdx < subCols.length; sIdx++) {
        if (sIdx > 0) {
          subColX = ceilToCadGrid(bucketMaxRight + subGaps[sIdx - 1]);
        }
        subColXs.push(subColX);
        bucketMaxRight = Math.max(bucketMaxRight, subColX + subColMaxW[sIdx]);
      }

      const placedBucketDevices: PlacedDevice[] = [];
      const maxBucketBottomY = sheetBounds.maxY - PERIMETER_RACEWAY_GUTTER - LOCATION_ZONE_PAD_BOTTOM;
      const minTopY = stackIdx === 0 ? START_Y : colStackY + (bucket.displayName ? LOCATION_ZONE_PAD_TOP : 0);
      const placeSubCol = (sIdx: number, col: PlacedDevice[], refMap: Map<string, PlacedDevice>) => {
        const orderedCol = orderColumnByConnectedPorts(col, cables, refMap, wiredMap, euroblockMode);
        const colIds = new Set(col.map((d) => d.id));
        const colX = subColXs[sIdx];
        const passThroughYs: number[] = [];
        for (const c of cables) {
          if (colIds.has(c.fromDeviceId) || colIds.has(c.toDeviceId)) continue;
          const fromPlaced = refMap.get(c.fromDeviceId);
          if (!fromPlaced || fromPlaced.x >= colX) continue;
          const toPlaced = refMap.get(c.toDeviceId);
          if (toPlaced && toPlaced.x <= colX) continue;
          passThroughYs.push(
            fromPlaced.y + getDevicePortLocalY(fromPlaced, c.fromPortId, wiredMap.get(fromPlaced.id), euroblockMode)
          );
        }
        const startY =
          stackIdx > 0
            ? snapToCadGrid(minTopY)
            : computeAlignedColumnStartY(
                orderedCol,
                cables,
                refMap,
                wiredMap,
                euroblockMode,
                START_Y,
                maxBucketBottomY,
                START_Y,
                passThroughYs
              );
        let curY = startY;
        for (const dev of orderedCol) {
          const layout = getDeviceLayout(dev, {
            wiredPortIds: wiredMap.get(dev.id),
            euroblockMode,
          });
          const clampedX = Math.max(
            sheetBounds.minX + layout.maxLeftOutset,
            Math.min(
              sheetBounds.maxX - layout.deviceWidth - layout.maxRightOutset - LOCATION_ZONE_PAD_X,
              subColXs[sIdx]
            )
          );
          const clampedY = Math.max(
            sheetBounds.minY,
            Math.min(sheetBounds.maxY - layout.totalHeight - LOCATION_ZONE_PAD_BOTTOM, curY)
          );
          const placed: PlacedDevice = {
            ...dev,
            x: snapToCadGrid(clampedX),
            y: snapToCadGrid(clampedY),
          };
          placedBucketDevices.push(placed);
          updatedDeviceMap.set(placed.id, placed);
          curY = placed.y + layout.totalHeight + MIN_VERTICAL_DEVICE_GAP;
        }
      };

      // Place anchor sub-column first (aligned to previously placed buckets if any),
      // then sweep outward so intra-zone inputs & outputs line up with the anchor's actual ports.
      placeSubCol(anchorSubIdx, subCols[anchorSubIdx], updatedDeviceMap);
      for (let sIdx = anchorSubIdx + 1; sIdx < subCols.length; sIdx++) {
        placeSubCol(sIdx, subCols[sIdx], updatedDeviceMap);
      }
      for (let sIdx = anchorSubIdx - 1; sIdx >= 0; sIdx--) {
        placeSubCol(sIdx, subCols[sIdx], updatedDeviceMap);
      }

      bucketMaxRight = Math.max(
        bucketMaxRight,
        ...placedBucketDevices.map((d) => {
          const lay = getDeviceLayout(d, { wiredPortIds: wiredMap.get(d.id), euroblockMode });
          return d.x + lay.deviceWidth;
        })
      );
      if (bucketMaxRight > colMaxRight) colMaxRight = bucketMaxRight;

      let placedZoneBottom = colStackY;
      // Wrap named location buckets in a tightly fitted AVIXA LocationGroup
      if (bucket.displayName) {
        handledZoneKeys.add(bucket.key);
        const bounds = computeBoundingRectForDevices(
          placedBucketDevices,
          wiredMap,
          euroblockMode,
          sheetBounds,
          undefined,
          cables
        );
        if (bounds) {
          placedZoneBottom = bounds.y + bounds.height;
          const existing = existingByKey.get(bucket.key);
          if (existing) {
            newZones.push({
              ...existing,
              ...bounds,
            });
          } else {
            newZones.push(
              createLocationGroup({
                name: bucket.displayName,
                ...bounds,
                bounds: sheetBounds,
              })
            );
          }
        }
      } else if (placedBucketDevices.length > 0) {
        placedZoneBottom = Math.max(
          ...placedBucketDevices.map((d) => {
            const lay = getDeviceLayout(d, { wiredPortIds: wiredMap.get(d.id), euroblockMode });
            return d.y + lay.totalHeight;
          })
        );
      }
      colStackY = ceilToCadGrid(placedZoneBottom + ZONE_VERTICAL_GAP);
    }

    cursorX = colMaxRight;
  }

  // Preserve any custom empty zones the user manually drew
  for (const z of existingZones) {
    if (!handledZoneKeys.has(z.name.trim().toLowerCase())) {
      newZones.push(z);
    }
  }

  // Preserve original device array ordering while applying updated coordinates
  const arrangedDevices = devices.map((d) => updatedDeviceMap.get(d.id) || d);

  return {
    devices: arrangedDevices,
    locationGroups: newZones,
    groupCount: handledZoneKeys.size,
  };
}

/**
 * Translates a LocationGroup by (dx, dy) snapped to the CAD grid, optionally moving
 * all enclosed devices and intra-zone manual cable waypoints together.
 */
export function translateZoneWithMembers(params: {
  zoneId: string;
  dx: number;
  dy: number;
  zones: LocationGroup[];
  devices: PlacedDevice[];
  cables: CableConnection[];
  moveMembers: boolean;
  euroblockMode?: EuroblockDisplayMode;
  bounds?: WorkspaceBounds;
}): {
  zones: LocationGroup[];
  devices: PlacedDevice[];
  cables: CableConnection[];
} {
  const {
    zoneId,
    zones,
    devices,
    cables,
    moveMembers,
    euroblockMode = 'wired',
    bounds: sheetBounds = WORKSPACE_SAFE_BOUNDS,
  } = params;
  const target = zones.find((z) => z.id === zoneId);
  if (!target || target.locked) {
    return { zones, devices, cables };
  }

  const snappedDx = snapToCadGrid(params.dx);
  const snappedDy = snapToCadGrid(params.dy);
  if (snappedDx === 0 && snappedDy === 0) {
    return { zones, devices, cables };
  }

  // Clamp delta so zone and its members stay strictly inside the active sheet PDF printable margin
  const clampedDx = Math.max(
    sheetBounds.minX - target.x,
    Math.min(sheetBounds.maxX - (target.x + target.width), snappedDx)
  );
  const clampedDy = Math.max(
    sheetBounds.minY - target.y,
    Math.min(sheetBounds.maxY - (target.y + target.height), snappedDy)
  );

  const nextZones = zones.map((z) =>
    z.id === zoneId ? { ...z, x: z.x + clampedDx, y: z.y + clampedDy } : z
  );

  if (!moveMembers) {
    return { zones: nextZones, devices, cables };
  }

  const wiredMap = buildWiredPortMap(cables);
  const members = getEnclosedDevices(target, devices, zones, wiredMap, euroblockMode);
  const memberIds = new Set(members.map((d) => d.id));

  if (memberIds.size === 0) {
    return { zones: nextZones, devices, cables };
  }

  const nextDevices = devices.map((d) =>
    memberIds.has(d.id)
      ? {
          ...d,
          x: Math.max(sheetBounds.minX, snapToCadGrid(d.x + clampedDx)),
          y: Math.max(sheetBounds.minY, snapToCadGrid(d.y + clampedDy)),
        }
      : d
  );

  // Shift manual waypoints for intra-zone cables so bends stay aligned
  const nextCables = cables.map((c) => {
    if (
      c.waypoints &&
      c.waypoints.length > 0 &&
      memberIds.has(c.fromDeviceId) &&
      memberIds.has(c.toDeviceId)
    ) {
      return {
        ...c,
        waypoints: c.waypoints.map((pt) => ({
          x: snapToCadGrid(pt.x + clampedDx),
          y: snapToCadGrid(pt.y + clampedDy),
        })),
      };
    }
    return c;
  });

  return {
    zones: nextZones,
    devices: nextDevices,
    cables: nextCables,
  };
}
