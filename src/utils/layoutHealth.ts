import {
  CableConnection,
  CanvasSheet,
  EuroblockDisplayMode,
  LocationGroup,
  PlacedDevice,
} from '../types/cad';
import {
  autoSpaceSheetDevices,
  getDeviceLayout,
  GRID_SIZE,
  WORKSPACE_SAFE_BOUNDS,
} from './cadLayout';
import { buildWiredPortMap } from './euroblock';
import { arrangeDevicesByLocation } from './locationGroups';
import { WorkspaceBounds } from './pdfPageSizes';
import {
  computeSheetCableRoutes,
  computeZoneOverlapPenalty,
  countUnlikeCollinearOverlap,
  getCableStubLength,
  isPathWithinBounds,
  ObstacleBox,
  pathCollidesWithAnyDevice,
  Point,
  RoutedSegment,
  ZoneObstacleBox,
} from './routing';

export interface LayoutCheckItem {
  id: string;
  severity: 'error' | 'warning';
  title: string;
  detail: string;
  cableId?: string;
  deviceId?: string;
}

export interface SheetLayoutReport {
  outOfBoundsDevices: string[];
  outOfBoundsCables: string[];
  overlappingZones: Array<{ aName: string; bName: string }>;
  zoneOverlapCables: string[];
  unlikeOverlapCables: string[];
  deviceCollisionCables: string[];
  crossingCount: number;
  issueCount: number;
  issues: LayoutCheckItem[];
}

export interface AutoCleanResult {
  devices: PlacedDevice[];
  locationGroups: LocationGroup[];
  cables: CableConnection[];
  modeUsed: 'by-location' | 'signal-flow';
  beforeReport: SheetLayoutReport;
  afterReport: SheetLayoutReport;
}

function buildZoneObstacles(
  zones: LocationGroup[],
  devices: PlacedDevice[]
): ZoneObstacleBox[] {
  return zones.map((z) => {
    const zName = z.name.trim().toLowerCase();
    const memberDeviceIds = devices
      .filter((d) => {
        const loc = (d.location || '').trim().toLowerCase();
        return zName.length > 0 && (loc === zName || loc.startsWith(`${zName} `) || loc.startsWith(`${zName}/`) || loc.startsWith(`${zName}-`) || loc.startsWith(`${zName}—`));
      })
      .map((d) => d.id);
    return {
      id: z.id,
      x: z.x,
      y: z.y,
      width: z.width,
      height: z.height,
      memberDeviceIds,
    };
  });
}

/**
 * Inspects a schematic sheet against CAD layout rules:
 * - Devices & cables stay within the 0.75" PDF printable margins
 * - Location zones do not overlap each other
 * - Cross-zone cables do not slice across foreign zones or header bands
 * - Distinct-category cables never overlap collinearly
 * - Cables never collide with intermediate device bodies
 * - Perpendicular wire crossings count
 */
export function computeSheetLayoutReport(
  sheet: Pick<CanvasSheet, 'devices' | 'cables' | 'locationGroups'>,
  euroblockMode: EuroblockDisplayMode = 'wired',
  bounds: WorkspaceBounds = WORKSPACE_SAFE_BOUNDS
): SheetLayoutReport {
  const devices = sheet.devices || [];
  const cables = sheet.cables || [];
  const zones = sheet.locationGroups || [];
  const wiredMap = buildWiredPortMap(cables);

  const outOfBoundsDevices: string[] = [];
  const outOfBoundsCables: string[] = [];
  const overlappingZones: Array<{ aName: string; bName: string }> = [];
  const zoneOverlapCables: string[] = [];
  const unlikeOverlapCables: string[] = [];
  const deviceCollisionCables: string[] = [];
  const issues: LayoutCheckItem[] = [];

  const obstacles: ObstacleBox[] = devices.map((d) => {
    const lay = getDeviceLayout(d, { wiredPortIds: wiredMap.get(d.id), euroblockMode });
    const leftEdge = d.x - lay.maxLeftOutset;
    const rightEdge = d.x + lay.deviceWidth + lay.maxRightOutset;
    const topEdge = d.y;
    const bottomEdge = d.y + lay.totalHeight;
    if (
      leftEdge < bounds.minX ||
      rightEdge > bounds.maxX ||
      topEdge < bounds.minY ||
      bottomEdge > bounds.maxY
    ) {
      outOfBoundsDevices.push(d.id);
      issues.push({
        id: `layout-oob-dev-${d.id}`,
        severity: 'warning',
        title: `Device outside 0.75" margin: ${d.deviceTag}`,
        detail: `${d.model} extends past the printable sheet safe area.`,
        deviceId: d.id,
      });
    }
    return {
      id: d.id,
      x: d.x,
      y: d.y,
      width: lay.deviceWidth,
      height: lay.totalHeight,
    };
  });

  for (let i = 0; i < zones.length; i++) {
    for (let j = i + 1; j < zones.length; j++) {
      const a = zones[i];
      const b = zones[j];
      const overlaps =
        a.x < b.x + b.width &&
        a.x + a.width > b.x &&
        a.y < b.y + b.height &&
        a.y + a.height > b.y;
      if (overlaps) {
        overlappingZones.push({ aName: a.name, bName: b.name });
        issues.push({
          id: `layout-zone-overlap-${a.id}-${b.id}`,
          severity: 'error',
          title: `Overlapping location zones`,
          detail: `"${a.name}" and "${b.name}" overlap each other.`,
        });
      }
    }
  }

  const devById = new Map(devices.map((d) => [d.id, d]));
  const zoneBoxes = buildZoneObstacles(zones, devices);
  const getPortCoords = (deviceId: string, portId: string, isOutput: boolean): Point | null => {
    const dev = devById.get(deviceId);
    if (!dev) return null;
    const lay = getDeviceLayout(dev, { wiredPortIds: wiredMap.get(dev.id), euroblockMode });
    const list = isOutput ? lay.outputPositions : lay.signalInputPositions;
    const entry = list.find((p) => p.port.id === portId);
    if (entry) {
      return {
        x: isOutput ? dev.x + lay.deviceWidth + entry.outsetX : dev.x - entry.outsetX,
        y: dev.y + entry.y,
      };
    }
    if (lay.powerPortPosition && lay.powerPortPosition.port.id === portId) {
      return {
        x: isOutput
          ? dev.x + lay.deviceWidth + lay.powerPortPosition.outsetX
          : dev.x - lay.powerPortPosition.outsetX,
        y: dev.y + lay.powerPortPosition.y,
      };
    }
    return null;
  };

  const routed = computeSheetCableRoutes(cables, obstacles, getPortCoords, undefined, zoneBoxes, bounds);
  const seenSegs: RoutedSegment[] = [];

  for (const cable of cables) {
    const entry = routed.cableRouteMap.get(cable.id);
    if (!entry || entry.points.length < 2) continue;

    if (!isPathWithinBounds(entry.points, bounds)) {
      outOfBoundsCables.push(cable.id);
      issues.push({
        id: `layout-oob-cab-${cable.id}`,
        severity: 'warning',
        title: `Cable outside 0.75" margin: ${cable.cableIdTag}`,
        detail: `Routed path crosses into the non-printable border margin.`,
        cableId: cable.id,
      });
    }

    if (pathCollidesWithAnyDevice(entry.points, obstacles, cable.fromDeviceId, cable.toDeviceId)) {
      deviceCollisionCables.push(cable.id);
      issues.push({
        id: `layout-coll-cab-${cable.id}`,
        severity: 'error',
        title: `Cable crosses device body: ${cable.cableIdTag}`,
        detail: `Routed path intersects another device on the sheet.`,
        cableId: cable.id,
      });
    }

    if (countUnlikeCollinearOverlap(entry.points, seenSegs, cable.signalCategory) > 0) {
      unlikeOverlapCables.push(cable.id);
      issues.push({
        id: `layout-unlike-cab-${cable.id}`,
        severity: 'error',
        title: `Unlike cables overlapping: ${cable.cableIdTag}`,
        detail: `Runs collinearly on top of a different signal category cable.`,
        cableId: cable.id,
      });
    }

    if (
      zoneBoxes.length > 0 &&
      computeZoneOverlapPenalty(entry.points, zoneBoxes, cable.fromDeviceId, cable.toDeviceId) >= 1000
    ) {
      zoneOverlapCables.push(cable.id);
      issues.push({
        id: `layout-zone-cab-${cable.id}`,
        severity: 'warning',
        title: `Cable crosses foreign zone: ${cable.cableIdTag}`,
        detail: `Passes through a location zone boundary it does not belong to.`,
        cableId: cable.id,
      });
    }

    for (let i = 0; i < entry.points.length - 1; i++) {
      const a = entry.points[i];
      const b = entry.points[i + 1];
      if (Math.abs(a.y - b.y) < 0.5 && Math.abs(a.x - b.x) > 0.5) {
        seenSegs.push({
          cableId: cable.id,
          signalCategory: cable.signalCategory,
          fromDeviceId: cable.fromDeviceId,
          toDeviceId: cable.toDeviceId,
          type: 'horizontal',
          coord: a.y,
          spanMin: Math.min(a.x, b.x),
          spanMax: Math.max(a.x, b.x),
        });
      } else if (Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) > 0.5) {
        seenSegs.push({
          cableId: cable.id,
          signalCategory: cable.signalCategory,
          fromDeviceId: cable.fromDeviceId,
          toDeviceId: cable.toDeviceId,
          type: 'vertical',
          coord: a.x,
          spanMin: Math.min(a.y, b.y),
          spanMax: Math.max(a.y, b.y),
        });
      }
    }
  }

  let crossingCount = 0;
  for (let i = 0; i < seenSegs.length; i++) {
    for (let j = i + 1; j < seenSegs.length; j++) {
      const a = seenSegs[i];
      const b = seenSegs[j];
      if (a.cableId === b.cableId || a.type === b.type) continue;
      const h = a.type === 'horizontal' ? a : b;
      const v = a.type === 'horizontal' ? b : a;
      if (
        v.coord > h.spanMin + 0.5 &&
        v.coord < h.spanMax - 0.5 &&
        h.coord > v.spanMin + 0.5 &&
        h.coord < v.spanMax - 0.5
      ) {
        crossingCount++;
      }
    }
  }

  return {
    outOfBoundsDevices,
    outOfBoundsCables,
    overlappingZones,
    zoneOverlapCables,
    unlikeOverlapCables,
    deviceCollisionCables,
    crossingCount,
    issueCount: issues.length,
    issues,
  };
}

interface CachedPortOffset {
  localX: number;
  localY: number;
}

interface CachedDeviceGeometry {
  x: number;
  y: number;
  width: number;
  height: number;
  outPorts: Map<string, CachedPortOffset>;
  inPorts: Map<string, CachedPortOffset>;
}

interface ApproxCable {
  id: string;
  fromDeviceId: string;
  fromPortId: string;
  toDeviceId: string;
  toPortId: string;
  stubLength: number;
}

interface ApproxSegment {
  cableId: string;
  type: 'h' | 'v';
  coord: number;
  min: number;
  max: number;
}

interface VerticalShiftGroup {
  zoneIds: Set<string>;
  deviceIds: Set<string>;
}

function snapLayoutValue(value: number): number {
  return Math.round(value / GRID_SIZE) * GRID_SIZE;
}

function buildCachedDeviceGeometry(
  devices: PlacedDevice[],
  wiredMap: Map<string, Set<string>>,
  euroblockMode: EuroblockDisplayMode
): Map<string, CachedDeviceGeometry> {
  const cache = new Map<string, CachedDeviceGeometry>();
  for (const d of devices) {
    const lay = getDeviceLayout(d, { wiredPortIds: wiredMap.get(d.id), euroblockMode });
    const outPorts = new Map<string, CachedPortOffset>();
    const inPorts = new Map<string, CachedPortOffset>();
    for (const entry of lay.outputPositions) {
      outPorts.set(entry.port.id, {
        localX: lay.deviceWidth + entry.outsetX,
        localY: entry.y,
      });
    }
    for (const entry of lay.signalInputPositions) {
      inPorts.set(entry.port.id, { localX: -entry.outsetX, localY: entry.y });
    }
    if (lay.powerPortPosition) {
      const p = lay.powerPortPosition;
      if (!outPorts.has(p.port.id)) {
        outPorts.set(p.port.id, {
          localX: lay.deviceWidth + p.outsetX,
          localY: p.y,
        });
      }
      if (!inPorts.has(p.port.id)) {
        inPorts.set(p.port.id, { localX: -p.outsetX, localY: p.y });
      }
    }
    cache.set(d.id, {
      x: d.x,
      y: d.y,
      width: lay.deviceWidth,
      height: lay.totalHeight,
      outPorts,
      inPorts,
    });
  }
  return cache;
}

function buildApproxCables(cables: CableConnection[]): ApproxCable[] {
  const result: ApproxCable[] = [];
  for (const c of cables) {
    if (c.lineStyle && c.lineStyle !== 'orthogonal') continue;
    result.push({
      id: c.id,
      fromDeviceId: c.fromDeviceId,
      fromPortId: c.fromPortId,
      toDeviceId: c.toDeviceId,
      toPortId: c.toPortId,
      stubLength: getCableStubLength(c.cableIdTag),
    });
  }
  return result;
}

function estimateCrossingsForShift(
  cables: ApproxCable[],
  geometry: Map<string, CachedDeviceGeometry>,
  movedDeviceIds: Set<string>,
  dy: number
): number {
  const segments: ApproxSegment[] = [];
  const shiftOf = (deviceId: string): number => (movedDeviceIds.has(deviceId) ? dy : 0);

  const portPoint = (
    deviceId: string,
    portId: string,
    isOutput: boolean
  ): { x: number; y: number } | null => {
    const g = geometry.get(deviceId);
    if (!g) return null;
    const offset = (isOutput ? g.outPorts : g.inPorts).get(portId);
    if (!offset) return null;
    return {
      x: snapLayoutValue(g.x + offset.localX),
      y: snapLayoutValue(g.y + shiftOf(deviceId) + offset.localY),
    };
  };

  const pushSeg = (cableId: string, ax: number, ay: number, bx: number, by: number) => {
    if (Math.abs(ay - by) < 0.5 && Math.abs(ax - bx) > 0.5) {
      segments.push({ cableId, type: 'h', coord: ay, min: Math.min(ax, bx), max: Math.max(ax, bx) });
    } else if (Math.abs(ax - bx) < 0.5 && Math.abs(ay - by) > 0.5) {
      segments.push({ cableId, type: 'v', coord: ax, min: Math.min(ay, by), max: Math.max(ay, by) });
    }
  };

  for (const c of cables) {
    const p1 = portPoint(c.fromDeviceId, c.fromPortId, true);
    const p2 = portPoint(c.toDeviceId, c.toPortId, false);
    if (!p1 || !p2) continue;
    const { x: x1, y: y1 } = p1;
    const { x: x4, y: y4 } = p2;

    if (x1 < x4) {
      if (y1 === y4) {
        pushSeg(c.id, x1, y1, x4, y4);
      } else {
        const trunkX = snapLayoutValue((x1 + x4) / 2);
        pushSeg(c.id, x1, y1, trunkX, y1);
        pushSeg(c.id, trunkX, y1, trunkX, y4);
        pushSeg(c.id, trunkX, y4, x4, y4);
      }
    } else {
      const exitX = x1 + Math.max(100, c.stubLength);
      const enterX = x4 - Math.max(100, c.stubLength);
      const bypassY = snapLayoutValue(Math.min(y1, y4) - 160);
      pushSeg(c.id, x1, y1, exitX, y1);
      pushSeg(c.id, exitX, y1, exitX, bypassY);
      pushSeg(c.id, exitX, bypassY, enterX, bypassY);
      pushSeg(c.id, enterX, bypassY, enterX, y4);
      pushSeg(c.id, enterX, y4, x4, y4);
    }
  }

  let crossings = 0;
  for (let i = 0; i < segments.length; i++) {
    for (let j = i + 1; j < segments.length; j++) {
      const a = segments[i];
      const b = segments[j];
      if (a.cableId === b.cableId || a.type === b.type) continue;
      const h = a.type === 'h' ? a : b;
      const v = a.type === 'h' ? b : a;
      if (
        v.coord > h.min + 0.5 &&
        v.coord < h.max - 0.5 &&
        h.coord > v.min + 0.5 &&
        h.coord < v.max - 0.5
      ) {
        crossings++;
      }
    }
  }
  return crossings;
}

function rangesOverlapX(
  ax: number,
  aw: number,
  bx: number,
  bw: number
): boolean {
  return ax < bx + bw && ax + aw > bx;
}

function buildVerticalShiftGroups(
  devices: PlacedDevice[],
  zones: LocationGroup[],
  geometry: Map<string, CachedDeviceGeometry>
): VerticalShiftGroup[] {
  const groups: VerticalShiftGroup[] = [];

  if (zones.length > 0) {
    const parent = zones.map((_, i) => i);
    const find = (i: number): number => {
      while (parent[i] !== i) {
        parent[i] = parent[parent[i]];
        i = parent[i];
      }
      return i;
    };
    const union = (a: number, b: number) => {
      const ra = find(a);
      const rb = find(b);
      if (ra !== rb) parent[rb] = ra;
    };
    for (let i = 0; i < zones.length; i++) {
      for (let j = i + 1; j < zones.length; j++) {
        if (rangesOverlapX(zones[i].x, zones[i].width, zones[j].x, zones[j].width)) {
          union(i, j);
        }
      }
    }
    const zoneGroups = new Map<number, LocationGroup[]>();
    zones.forEach((z, i) => {
      const root = find(i);
      const arr = zoneGroups.get(root);
      if (arr) arr.push(z);
      else zoneGroups.set(root, [z]);
    });
    for (const groupZones of zoneGroups.values()) {
      const zoneIds = new Set(groupZones.map((z) => z.id));
      const deviceIds = new Set<string>();
      for (const d of devices) {
        const g = geometry.get(d.id);
        if (!g) continue;
        const cx = d.x + g.width / 2;
        const cy = d.y + g.height / 2;
        if (
          groupZones.some(
            (z) => cx >= z.x && cx <= z.x + z.width && cy >= z.y && cy <= z.y + z.height
          )
        ) {
          deviceIds.add(d.id);
        }
      }
      if (deviceIds.size > 0) groups.push({ zoneIds, deviceIds });
    }
    return groups;
  }

  const parent = devices.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };
  for (let i = 0; i < devices.length; i++) {
    const gi = geometry.get(devices[i].id);
    if (!gi) continue;
    for (let j = i + 1; j < devices.length; j++) {
      const gj = geometry.get(devices[j].id);
      if (!gj) continue;
      if (rangesOverlapX(gi.x, gi.width, gj.x, gj.width)) union(i, j);
    }
  }
  const deviceGroups = new Map<number, Set<string>>();
  devices.forEach((d, i) => {
    if (!geometry.has(d.id)) return;
    const root = find(i);
    const set = deviceGroups.get(root) || new Set<string>();
    set.add(d.id);
    deviceGroups.set(root, set);
  });
  for (const deviceIds of deviceGroups.values()) {
    groups.push({ zoneIds: new Set(), deviceIds });
  }
  return groups;
}

/**
 * Greedy crossing-aware vertical refinement for arranged layout columns.
 * Uses a fast orthogonal approximation to explore grid shifts, keeping the
 * layout close to its original position when crossing counts tie.
 */
function refineLayoutForCrossings(
  devices: PlacedDevice[],
  cables: CableConnection[],
  zones: LocationGroup[],
  euroblockMode: EuroblockDisplayMode,
  bounds: WorkspaceBounds
): { devices: PlacedDevice[]; locationGroups: LocationGroup[] } | null {
  if (devices.length === 0 || cables.length < 2) return null;
  const wiredMap = buildWiredPortMap(cables);
  const approxCables = buildApproxCables(cables);
  if (approxCables.length < 2) return null;

  const workDevices = devices.map((d) => ({ ...d }));
  const workZones = zones.map((z) => ({ ...z }));
  const geometry = buildCachedDeviceGeometry(workDevices, wiredMap, euroblockMode);
  let didShift = false;

  const shiftGroup = (group: VerticalShiftGroup, dy: number) => {
    for (const d of workDevices) {
      if (!group.deviceIds.has(d.id)) continue;
      d.y += dy;
      const g = geometry.get(d.id);
      if (g) g.y += dy;
    }
    for (const z of workZones) {
      if (group.zoneIds.has(z.id)) z.y += dy;
    }
  };

  const canShiftGroup = (group: VerticalShiftGroup, dy: number): boolean => {
    for (const d of workDevices) {
      if (!group.deviceIds.has(d.id)) continue;
      const g = geometry.get(d.id);
      if (!g) continue;
      const ny = d.y + dy;
      if (ny < bounds.minY || ny + g.height > bounds.maxY) return false;
      for (const other of workDevices) {
        if (group.deviceIds.has(other.id)) continue;
        const og = geometry.get(other.id);
        if (!og) continue;
        if (
          d.x < og.x + og.width &&
          d.x + g.width > og.x &&
          ny < og.y + og.height &&
          ny + g.height > og.y
        ) {
          return false;
        }
      }
    }
    for (const z of workZones) {
      if (!group.zoneIds.has(z.id)) continue;
      const ny = z.y + dy;
      if (ny < bounds.minY || ny + z.height > bounds.maxY) return false;
      for (const other of workZones) {
        if (group.zoneIds.has(other.id)) continue;
        if (
          z.x < other.x + other.width &&
          z.x + z.width > other.x &&
          ny < other.y + other.height &&
          ny + z.height > other.y
        ) {
          return false;
        }
      }
    }
    return true;
  };

  const getGroupYRange = (group: VerticalShiftGroup): { minY: number; maxY: number } => {
    let minY = Infinity;
    let maxY = -Infinity;
    for (const z of workZones) {
      if (!group.zoneIds.has(z.id)) continue;
      minY = Math.min(minY, z.y);
      maxY = Math.max(maxY, z.y + z.height);
    }
    for (const d of workDevices) {
      if (!group.deviceIds.has(d.id)) continue;
      const g = geometry.get(d.id);
      if (!g) continue;
      minY = Math.min(minY, d.y);
      maxY = Math.max(maxY, d.y + g.height);
    }
    return { minY, maxY };
  };

  for (let pass = 0; pass < 2; pass++) {
    let passShifted = false;
    const groups = buildVerticalShiftGroups(workDevices, workZones, geometry);
    for (const group of groups) {
      const baseline = estimateCrossingsForShift(approxCables, geometry, group.deviceIds, 0);
      if (baseline === 0) continue;
      const { minY, maxY } = getGroupYRange(group);
      if (!Number.isFinite(minY) || !Number.isFinite(maxY)) continue;
      const minDy = bounds.minY - minY;
      const maxDy = bounds.maxY - maxY;
      const first = Math.ceil(minDy / GRID_SIZE) * GRID_SIZE;
      const last = Math.floor(maxDy / GRID_SIZE) * GRID_SIZE;
      let bestDy = 0;
      let bestEstimate = baseline;
      for (let dy = first; dy <= last; dy += GRID_SIZE) {
        if (dy === 0) continue;
        if (!canShiftGroup(group, dy)) continue;
        const estimate = estimateCrossingsForShift(approxCables, geometry, group.deviceIds, dy);
        if (
          estimate < bestEstimate ||
          (estimate === bestEstimate && Math.abs(dy) < Math.abs(bestDy))
        ) {
          bestEstimate = estimate;
          bestDy = dy;
        }
      }
      if (bestDy !== 0 && bestEstimate < baseline) {
        shiftGroup(group, bestDy);
        didShift = true;
        passShifted = true;
      }
    }
    if (!passShifted) break;
  }

  if (!didShift) return null;
  return { devices: workDevices, locationGroups: workZones };
}

/**
 * One-click Auto-Clean Layout:
 * - Organizes devices left-to-right (Inputs -> Center In/Out -> Outputs) with connected-port ordering
 * - Groups named locations into non-overlapping zones inside the 0.75" printable margin
 * - Clears manual waypoints only on cables flagged with layout issues so healthy custom bends stay intact
 * - Aligns zone/device columns vertically to reduce crossings when no manual bends are present
 * - Returns before & after layout health reports for immediate user feedback
 */
export function autoCleanSheetLayout(
  sheet: Pick<CanvasSheet, 'devices' | 'cables' | 'locationGroups'>,
  euroblockMode: EuroblockDisplayMode = 'wired',
  bounds: WorkspaceBounds = WORKSPACE_SAFE_BOUNDS
): AutoCleanResult {
  const beforeReport = computeSheetLayoutReport(sheet, euroblockMode, bounds);
  const flaggedCableIds = new Set([
    ...beforeReport.outOfBoundsCables,
    ...beforeReport.deviceCollisionCables,
    ...beforeReport.unlikeOverlapCables,
    ...beforeReport.zoneOverlapCables,
  ]);

  const cleanedCables = sheet.cables.map((c) =>
    flaggedCableIds.has(c.id) && c.waypoints && c.waypoints.length > 0
      ? { ...c, waypoints: [] }
      : c
  );

  const hasNamedLocations = sheet.devices.some((d) => Boolean(d.location?.trim()));
  let devices: PlacedDevice[];
  let locationGroups: LocationGroup[];
  let modeUsed: 'by-location' | 'signal-flow';

  if (hasNamedLocations) {
    const arranged = arrangeDevicesByLocation(
      sheet.devices,
      cleanedCables,
      sheet.locationGroups || [],
      euroblockMode,
      bounds
    );
    devices = arranged.devices;
    locationGroups = arranged.locationGroups;
    modeUsed = 'by-location';
  } else {
    devices = autoSpaceSheetDevices(sheet.devices, cleanedCables, euroblockMode, bounds);
    locationGroups = sheet.locationGroups || [];
    modeUsed = 'signal-flow';
  }

  let afterReport = computeSheetLayoutReport(
    { devices, cables: cleanedCables, locationGroups },
    euroblockMode,
    bounds
  );

  const hasRemainingManualWaypoints = cleanedCables.some(
    (c) => c.waypoints && c.waypoints.length > 0
  );
  if (
    !hasRemainingManualWaypoints &&
    afterReport.crossingCount > 0 &&
    afterReport.issueCount === 0
  ) {
    const refined = refineLayoutForCrossings(
      devices,
      cleanedCables,
      locationGroups,
      euroblockMode,
      bounds
    );
    if (refined) {
      const refinedReport = computeSheetLayoutReport(
        { devices: refined.devices, cables: cleanedCables, locationGroups: refined.locationGroups },
        euroblockMode,
        bounds
      );
      const existingIssueIds = new Set(afterReport.issues.map((i) => i.id));
      const addsIssue = refinedReport.issues.some((i) => !existingIssueIds.has(i.id));
      if (!addsIssue && refinedReport.crossingCount < afterReport.crossingCount) {
        devices = refined.devices;
        locationGroups = refined.locationGroups;
        afterReport = refinedReport;
      }
    }
  }

  return {
    devices,
    locationGroups,
    cables: cleanedCables,
    modeUsed,
    beforeReport,
    afterReport,
  };
}
