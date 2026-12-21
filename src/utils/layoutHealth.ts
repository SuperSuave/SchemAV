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
  WORKSPACE_SAFE_BOUNDS,
} from './cadLayout';
import { buildWiredPortMap } from './euroblock';
import { arrangeDevicesByLocation } from './locationGroups';
import { WorkspaceBounds } from './pdfPageSizes';
import {
  computeSheetCableRoutes,
  computeZoneOverlapPenalty,
  countUnlikeCollinearOverlap,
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

/**
 * One-click Auto-Clean Layout:
 * - Organizes devices left-to-right (Inputs -> Center In/Out -> Outputs) with connected-port ordering
 * - Groups named locations into non-overlapping zones inside the 0.75" printable margin
 * - Clears manual waypoints only on cables flagged with layout issues so healthy custom bends stay intact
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

  const afterReport = computeSheetLayoutReport(
    { devices, cables: cleanedCables, locationGroups },
    euroblockMode,
    bounds
  );

  return {
    devices,
    locationGroups,
    cables: cleanedCables,
    modeUsed,
    beforeReport,
    afterReport,
  };
}
