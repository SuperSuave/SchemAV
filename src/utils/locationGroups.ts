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
  calculateRequiredHorizontalGap,
  getDeviceLayout,
} from './cadLayout';
import { buildWiredPortMap } from './euroblock';

export const LOCATION_ZONE_MIN_WIDTH = 240;
export const LOCATION_ZONE_MIN_HEIGHT = 160;
export const LOCATION_ZONE_HEADER_HEIGHT = 28;
export const LOCATION_ZONE_PAD_X = 40;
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
export function computeBoundingRectForDevices(
  devices: PlacedDevice[],
  wiredMap?: Map<string, Set<string>>,
  euroblockMode: EuroblockDisplayMode = 'wired'
): { x: number; y: number; width: number; height: number } | null {
  if (devices.length === 0) return null;

  let minLeft = Infinity;
  let minTop = Infinity;
  let maxRight = -Infinity;
  let maxBottom = -Infinity;

  for (const dev of devices) {
    const rect = getDeviceBoundingRect(dev, wiredMap?.get(dev.id), euroblockMode);
    if (rect.leftWithOutset < minLeft) minLeft = rect.leftWithOutset;
    if (rect.y < minTop) minTop = rect.y;
    if (rect.rightWithOutset > maxRight) maxRight = rect.rightWithOutset;
    if (rect.y + rect.height > maxBottom) maxBottom = rect.y + rect.height;
  }

  const x = Math.max(20, floorToCadGrid(minLeft - LOCATION_ZONE_PAD_X));
  const y = Math.max(20, floorToCadGrid(minTop - LOCATION_ZONE_PAD_TOP));
  const rawRight = ceilToCadGrid(maxRight + LOCATION_ZONE_PAD_X);
  const rawBottom = ceilToCadGrid(maxBottom + LOCATION_ZONE_PAD_BOTTOM);

  return {
    x,
    y,
    width: Math.max(LOCATION_ZONE_MIN_WIDTH, rawRight - x),
    height: Math.max(LOCATION_ZONE_MIN_HEIGHT, rawBottom - y),
  };
}

export function fitZoneToDevices(
  zone: LocationGroup,
  devices: PlacedDevice[],
  wiredMap?: Map<string, Set<string>>,
  euroblockMode: EuroblockDisplayMode = 'wired'
): LocationGroup {
  const bounds = computeBoundingRectForDevices(devices, wiredMap, euroblockMode);
  if (!bounds) return zone;
  return {
    ...zone,
    ...bounds,
  };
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
}): LocationGroup {
  const cleanName = params.name.trim() || 'Location Zone';
  return {
    id: `loc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: cleanName,
    subtitle: params.subtitle,
    kind: params.kind ?? inferLocationZoneKind(cleanName),
    x: snapToCadGrid(Math.max(20, params.x)),
    y: snapToCadGrid(Math.max(20, params.y)),
    width: Math.max(LOCATION_ZONE_MIN_WIDTH, snapToCadGrid(params.width)),
    height: Math.max(LOCATION_ZONE_MIN_HEIGHT, snapToCadGrid(params.height)),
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
  euroblockMode: EuroblockDisplayMode = 'wired'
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
        avgDepth: 0,
        avgX: 0,
      });
    }
  }

  const buckets = Array.from(bucketMap.values());
  for (const bucket of buckets) {
    const count = bucket.items.length;
    bucket.avgDepth =
      bucket.items.reduce((acc, d) => acc + (depths.get(d.id) ?? 0), 0) / count;
    bucket.avgX = bucket.items.reduce((acc, d) => acc + d.x, 0) / count;
  }

  // Sort buckets left-to-right by signal flow stage, then original X position
  buckets.sort((a, b) => {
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

  const START_X = 120;
  const START_Y = 120;
  const MAX_COL_HEIGHT = 1120;
  const ZONE_INTER_GAP = 100; // Extra separation between adjacent dashed frames

  let cursorX = START_X;
  let prevBucketDevices: PlacedDevice[] = [];

  for (let bIdx = 0; bIdx < buckets.length; bIdx++) {
    const bucket = buckets[bIdx];

    // Calculate horizontal corridor clearance needed from previous bucket
    if (bIdx > 0 && prevBucketDevices.length > 0) {
      let maxCorridorGap = BASE_HORIZONTAL_BADGE_CLEARANCE + 40;
      for (const prevDev of prevBucketDevices) {
        for (const nextDev of bucket.items) {
          const req = calculateRequiredHorizontalGap(prevDev, nextDev, cables);
          if (req > maxCorridorGap) maxCorridorGap = req;
        }
      }
      const corridorGap = Math.max(maxCorridorGap, BASE_HORIZONTAL_BADGE_CLEARANCE + ZONE_INTER_GAP);
      cursorX = ceilToCadGrid(cursorX + corridorGap);
    }

    // Order devices inside this location bucket by signal flow depth, then original Y
    const orderedItems = [...bucket.items].sort((a, b) => {
      const da = depths.get(a.id) ?? 0;
      const db = depths.get(b.id) ?? 0;
      if (Math.abs(da - db) > 0.25) return da - db;
      return a.y - b.y;
    });

    // Partition into sub-columns if a location has many devices (e.g. large AV Rack)
    const subCols: PlacedDevice[][] = [[]];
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
        currentSubColHeight += layout.totalHeight + MIN_VERTICAL_DEVICE_GAP;
      }
    }

    const placedBucketDevices: PlacedDevice[] = [];
    let subColX = cursorX;
    let bucketMaxRight = cursorX;

    for (let sIdx = 0; sIdx < subCols.length; sIdx++) {
      const col = subCols[sIdx];

      if (sIdx > 0) {
        const prevSub = subCols[sIdx - 1];
        let subGap = BASE_HORIZONTAL_BADGE_CLEARANCE + 40;
        for (const a of prevSub) {
          for (const b of col) {
            const req = calculateRequiredHorizontalGap(a, b, cables);
            if (req > subGap) subGap = req;
          }
        }
        subColX = ceilToCadGrid(bucketMaxRight + subGap);
      }

      let curY = START_Y;
      let colMaxWidth = 0;

      for (const dev of col) {
        const layout = getDeviceLayout(dev, {
          wiredPortIds: wiredMap.get(dev.id),
          euroblockMode,
        });
        const placed: PlacedDevice = {
          ...dev,
          x: snapToCadGrid(subColX),
          y: snapToCadGrid(curY),
        };
        placedBucketDevices.push(placed);
        updatedDeviceMap.set(placed.id, placed);

        if (layout.deviceWidth > colMaxWidth) colMaxWidth = layout.deviceWidth;
        curY += layout.totalHeight + MIN_VERTICAL_DEVICE_GAP;
      }

      bucketMaxRight = Math.max(bucketMaxRight, subColX + colMaxWidth);
    }

    cursorX = bucketMaxRight;
    prevBucketDevices = placedBucketDevices;

    // Wrap named location buckets in a tightly fitted AVIXA LocationGroup
    if (bucket.displayName) {
      handledZoneKeys.add(bucket.key);
      const bounds = computeBoundingRectForDevices(placedBucketDevices, wiredMap, euroblockMode);
      if (bounds) {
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
            })
          );
        }
      }
    }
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
}): {
  zones: LocationGroup[];
  devices: PlacedDevice[];
  cables: CableConnection[];
} {
  const { zoneId, zones, devices, cables, moveMembers, euroblockMode = 'wired' } = params;
  const target = zones.find((z) => z.id === zoneId);
  if (!target || target.locked) {
    return { zones, devices, cables };
  }

  const snappedDx = snapToCadGrid(params.dx);
  const snappedDy = snapToCadGrid(params.dy);
  if (snappedDx === 0 && snappedDy === 0) {
    return { zones, devices, cables };
  }

  // Clamp delta so zone never crosses negative canvas origin
  const clampedDx = Math.max(20 - target.x, snappedDx);
  const clampedDy = Math.max(20 - target.y, snappedDy);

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
          x: Math.max(60, snapToCadGrid(d.x + clampedDx)),
          y: Math.max(20, snapToCadGrid(d.y + clampedDy)),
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
