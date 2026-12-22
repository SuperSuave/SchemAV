import { CableConnection, SignalCategory } from '../types/cad';
import { WORKSPACE_SAFE_BOUNDS } from './cadLayout';

export interface Point {
  x: number;
  y: number;
}

export interface ObstacleBox {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ZoneObstacleBox extends ObstacleBox {
  /** IDs of devices enclosed inside this Location Boundary Zone */
  memberDeviceIds?: string[];
}

export interface RoutingBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface RoutedSegment {
  cableId: string;
  signalCategory: SignalCategory;
  fromDeviceId?: string;
  toDeviceId?: string;
  type: 'vertical' | 'horizontal';
  coord: number; // x for vertical, y for horizontal
  spanMin: number; // minY for vertical, minX for horizontal
  spanMax: number; // maxY for vertical, maxX for horizontal
}

export interface SmartRoutingOptions {
  obstacles?: ObstacleBox[];
  zones?: ZoneObstacleBox[];
  fromDeviceId?: string;
  toDeviceId?: string;
  laneOffset?: number;
  radius?: number;
  fromDirection?: 'left' | 'right';
  toDirection?: 'left' | 'right';
  stubLength?: number;
  signalCategory?: SignalCategory;
  waypoints?: Point[];
  existingSegments?: RoutedSegment[];
  bounds?: RoutingBounds;
}

export const GRID_STEP = 20;
export const LABEL_OFFSET = 20; // Exactly 1 grid square (20px) from port to label

/**
 * Standard CAD raceway lane offsets by signal category.
 * Different cable types route in separated parallel lanes and NEVER overlap.
 */
export const CATEGORY_LANE_OFFSETS: Record<SignalCategory, number> = {
  'video': 0,
  'audio-line': 40,
  'audio-mic': 80,
  'audio-speaker': 120,
  'dante': -40,
  'network': -80,
  'control': 160,
  'power': 200,
  'usb': -120,
};

export function snap(val: number): number {
  return Math.round(val / GRID_STEP) * GRID_STEP;
}

/**
 * Builds an orthogonal path through user manual bend nodes (waypoints),
 * while STRICTLY preserving the mandatory horizontal entry and exit stubs
 * so that cable ID label badges NEVER detach or float off the cable.
 */
export function buildOrthogonalThroughWaypoints(
  p1: Point,
  p2: Point,
  waypoints: Point[],
  stubExitX: number,
  stubEnterX: number
): Point[] {
  const x1 = snap(p1.x);
  const y1 = snap(p1.y);
  const x4 = snap(p2.x);
  const y4 = snap(p2.y);

  const stubExit: Point = { x: snap(stubExitX), y: y1 };
  const stubEnter: Point = { x: snap(stubEnterX), y: y4 };

  const userNodes: Point[] = waypoints.map((w) => ({ x: snap(w.x), y: snap(w.y) }));

  // Mandatory straight horizontal exit stub at source port
  const pts: Point[] = [{ x: x1, y: y1 }, stubExit];

  if (userNodes.length === 0) {
    if (stubExit.x !== stubEnter.x && stubExit.y !== stubEnter.y) {
      const midTrunkX = snap((stubExit.x + stubEnter.x) / 2);
      pts.push({ x: midTrunkX, y: y1 });
      pts.push({ x: midTrunkX, y: y4 });
    }
    pts.push(stubEnter);
    pts.push({ x: x4, y: y4 });
    return pts;
  }

  // Connect from stubExit to the first waypoint
  const firstWp = userNodes[0];
  if (stubExit.x !== firstWp.x || stubExit.y !== firstWp.y) {
    if (stubExit.x !== firstWp.x && stubExit.y !== firstWp.y) {
      pts.push({ x: firstWp.x, y: y1 });
    }
    pts.push(firstWp);
  }

  // Connect orthogonally between user waypoints
  for (let i = 0; i < userNodes.length - 1; i++) {
    const curr = userNodes[i];
    const next = userNodes[i + 1];
    if (curr.x === next.x || curr.y === next.y) {
      pts.push(next);
    } else {
      pts.push({ x: next.x, y: curr.y });
      pts.push(next);
    }
  }

  // Connect from last waypoint to stubEnter, entering horizontally at y4
  const lastWp = userNodes[userNodes.length - 1];
  if (lastWp.x !== stubEnter.x || lastWp.y !== stubEnter.y) {
    if (lastWp.y !== y4 && lastWp.x !== stubEnter.x) {
      pts.push({ x: lastWp.x, y: y4 });
    }
    pts.push(stubEnter);
  }

  // Mandatory straight horizontal enter stub at destination port
  pts.push({ x: x4, y: y4 });
  return pts;
}

/**
 * Calculates label badge width snapped to whole 20px grid squares (60px, 80px).
 */
export function getCableBadgeWidth(tag: string): number {
  return Math.ceil(Math.max(50, tag.length * 6 + 12) / GRID_STEP) * GRID_STEP;
}

/**
 * Symmetrical stub length:
 * Port -> [LABEL_OFFSET (20px)] -> [Badge (W)] -> [LABEL_OFFSET (20px)] -> Bend point!
 * The distance from label to bend matches the distance from port to label!
 */
export function getCableStubLength(tag: string): number {
  const badgeW = getCableBadgeWidth(tag);
  return Math.max(100, LABEL_OFFSET + badgeW + LABEL_OFFSET);
}

/**
 * Checks if an orthogonal line segment intersects an axis-aligned obstacle box.
 */
function lineIntersectsBox(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  box: { left: number; right: number; top: number; bottom: number }
): boolean {
  if (Math.abs(ay - by) < 0.01) {
    const y = ay;
    if (y < box.top || y > box.bottom) return false;
    const minX = Math.min(ax, bx);
    const maxX = Math.max(ax, bx);
    return minX < box.right && maxX > box.left;
  }
  if (Math.abs(ax - bx) < 0.01) {
    const x = ax;
    if (x < box.left || x > box.right) return false;
    const minY = Math.min(ay, by);
    const maxY = Math.max(ay, by);
    return minY < box.bottom && maxY > box.top;
  }
  return false;
}

/**
 * Extracts orthogonal routed segments from points to allow subsequent cables to follow like cables.
 */
export function extractRoutedSegments(
  cableId: string,
  signalCategory: SignalCategory,
  points: Point[],
  fromDeviceId?: string,
  toDeviceId?: string
): RoutedSegment[] {
  const segments: RoutedSegment[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const ptA = points[i];
    const ptB = points[i + 1];
    if (Math.abs(ptA.x - ptB.x) < 0.1 && Math.abs(ptA.y - ptB.y) >= 10) {
      segments.push({
        cableId,
        signalCategory,
        fromDeviceId,
        toDeviceId,
        type: 'vertical',
        coord: snap(ptA.x),
        spanMin: Math.min(ptA.y, ptB.y),
        spanMax: Math.max(ptA.y, ptB.y),
      });
    } else if (Math.abs(ptA.y - ptB.y) < 0.1 && Math.abs(ptA.x - ptB.x) >= 10) {
      segments.push({
        cableId,
        signalCategory,
        fromDeviceId,
        toDeviceId,
        type: 'horizontal',
        coord: snap(ptA.y),
        spanMin: Math.min(ptA.x, ptB.x),
        spanMax: Math.max(ptA.x, ptB.x),
      });
    }
  }
  return segments;
}

/**
 * Counts the number of orthogonal crossings (jumper hops) between a proposed set of path points
 * and existing routed segments of other cables.
 */
export function countPathHops(
  points: Point[],
  existingSegments: RoutedSegment[] = [],
  ignoreCableId?: string
): number {
  if (!points || points.length < 2 || !existingSegments || existingSegments.length === 0) {
    return 0;
  }

  let hops = 0;

  for (let i = 0; i < points.length - 1; i++) {
    const ptA = points[i];
    const ptB = points[i + 1];

    const isHorizontal = Math.abs(ptA.y - ptB.y) < 0.1;
    const isVertical = Math.abs(ptA.x - ptB.x) < 0.1;

    if (isHorizontal) {
      const y = snap(ptA.y);
      const minX = Math.min(ptA.x, ptB.x);
      const maxX = Math.max(ptA.x, ptB.x);

      for (const seg of existingSegments) {
        if (ignoreCableId && seg.cableId === ignoreCableId) continue;
        if (seg.type === 'vertical') {
          const vx = snap(seg.coord);
          // Crossing margin away from endpoints and corners, matching buildPathWithJumpArcs
          if (vx > minX + 8 && vx < maxX - 8 && y > seg.spanMin + 8 && y < seg.spanMax - 8) {
            hops++;
          }
        }
      }
    } else if (isVertical) {
      const x = snap(ptA.x);
      const minY = Math.min(ptA.y, ptB.y);
      const maxY = Math.max(ptA.y, ptB.y);

      for (const seg of existingSegments) {
        if (ignoreCableId && seg.cableId === ignoreCableId) continue;
        if (seg.type === 'horizontal') {
          const hy = snap(seg.coord);
          // Crossing condition: other cable's horizontal segment crossing this vertical segment
          if (x > seg.spanMin + 8 && x < seg.spanMax - 8 && hy > minY + 8 && hy < maxY - 8) {
            hops++;
          }
        }
      }
    }
  }

  return hops;
}

/**
 * Counts the number of collinear overlapping segments between a proposed set of path points
 * and existing routed segments of other cables.
 */
export function countCollinearOverlap(
  points: Point[],
  existingSegments: RoutedSegment[] = [],
  ignoreCableId?: string
): number {
  if (!points || points.length < 2 || !existingSegments || existingSegments.length === 0) {
    return 0;
  }

  let overlaps = 0;

  for (let i = 0; i < points.length - 1; i++) {
    const ptA = points[i];
    const ptB = points[i + 1];

    const isHorizontal = Math.abs(ptA.y - ptB.y) < 0.1;
    const isVertical = Math.abs(ptA.x - ptB.x) < 0.1;

    if (isHorizontal) {
      const y = snap(ptA.y);
      const minX = Math.min(ptA.x, ptB.x);
      const maxX = Math.max(ptA.x, ptB.x);

      for (const seg of existingSegments) {
        if (ignoreCableId && seg.cableId === ignoreCableId) continue;
        if (seg.type === 'horizontal' && snap(seg.coord) === y) {
          const overlap = Math.min(maxX, seg.spanMax) - Math.max(minX, seg.spanMin);
          if (overlap > 10) overlaps++;
        }
      }
    } else if (isVertical) {
      const x = snap(ptA.x);
      const minY = Math.min(ptA.y, ptB.y);
      const maxY = Math.max(ptA.y, ptB.y);

      for (const seg of existingSegments) {
        if (ignoreCableId && seg.cableId === ignoreCableId) continue;
        if (seg.type === 'vertical' && snap(seg.coord) === x) {
          const overlap = Math.min(maxY, seg.spanMax) - Math.max(minY, seg.spanMin);
          if (overlap > 10) overlaps++;
        }
      }
    }
  }

  return overlaps;
}

/**
 * Counts collinear overlaps STRICTLY between segments of DIFFERENT signal categories.
 * Like cables (same signalCategory) are allowed to share/bundle on the same axis.
 */
export function countUnlikeCollinearOverlap(
  points: Point[],
  existingSegments: RoutedSegment[] = [],
  signalCategory?: SignalCategory,
  ignoreCableId?: string
): number {
  if (!points || points.length < 2 || !existingSegments || existingSegments.length === 0) {
    return 0;
  }

  let overlaps = 0;

  for (let i = 0; i < points.length - 1; i++) {
    const ptA = points[i];
    const ptB = points[i + 1];

    const isHorizontal = Math.abs(ptA.y - ptB.y) < 0.1;
    const isVertical = Math.abs(ptA.x - ptB.x) < 0.1;

    if (isHorizontal) {
      const y = snap(ptA.y);
      const minX = Math.min(ptA.x, ptB.x);
      const maxX = Math.max(ptA.x, ptB.x);

      for (const seg of existingSegments) {
        if (ignoreCableId && seg.cableId === ignoreCableId) continue;
        // Same category = like cable = allowed to overlap
        if (signalCategory && seg.signalCategory && seg.signalCategory === signalCategory) continue;
        if (seg.type === 'horizontal' && snap(seg.coord) === y) {
          const overlap = Math.min(maxX, seg.spanMax) - Math.max(minX, seg.spanMin);
          if (overlap > 10) overlaps++;
        }
      }
    } else if (isVertical) {
      const x = snap(ptA.x);
      const minY = Math.min(ptA.y, ptB.y);
      const maxY = Math.max(ptA.y, ptB.y);

      for (const seg of existingSegments) {
        if (ignoreCableId && seg.cableId === ignoreCableId) continue;
        // Same category = like cable = allowed to overlap
        if (signalCategory && seg.signalCategory && seg.signalCategory === signalCategory) continue;
        if (seg.type === 'vertical' && snap(seg.coord) === x) {
          const overlap = Math.min(maxY, seg.spanMax) - Math.max(minY, seg.spanMin);
          if (overlap > 10) overlaps++;
        }
      }
    }
  }

  return overlaps;
}

function clampToGridBounds(val: number, min: number, max: number): number {
  const safeMin = Math.ceil(min / GRID_STEP) * GRID_STEP;
  const safeMax = Math.floor(max / GRID_STEP) * GRID_STEP;
  if (safeMin > safeMax) return snap((min + max) / 2);
  return Math.max(safeMin, Math.min(safeMax, snap(val)));
}

export function isPathWithinBounds(points: Point[], bounds: RoutingBounds): boolean {
  for (const pt of points) {
    if (
      pt.x < bounds.minX - 0.5 ||
      pt.x > bounds.maxX + 0.5 ||
      pt.y < bounds.minY - 0.5 ||
      pt.y > bounds.maxY + 0.5
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Checks whether a horizontal bypass Y coordinate has any collinear overlap with an unlike cable.
 */
function hasUnlikeHorizontalOverlap(
  y: number,
  xMin: number,
  xMax: number,
  signalCategory: SignalCategory | undefined,
  existingSegments: RoutedSegment[]
): boolean {
  const snappedY = snap(y);
  return existingSegments.some((seg) => {
    if (seg.type !== 'horizontal') return false;
    if (signalCategory && seg.signalCategory && seg.signalCategory === signalCategory) return false;
    if (snap(seg.coord) !== snappedY) return false;
    return Math.min(xMax, seg.spanMax) - Math.max(xMin, seg.spanMin) > 10;
  });
}

/**
 * Steps a horizontal bypass Y outward (or inward if hitting printable bounds) so
 * unlike cables never overlap on the same horizontal line.
 */
function nudgeBypassYClearOfUnlike(
  preferredY: number,
  direction: -1 | 1,
  xMin: number,
  xMax: number,
  signalCategory: SignalCategory | undefined,
  existingSegments: RoutedSegment[],
  bounds: RoutingBounds
): number {
  const clampedStart = clampToGridBounds(preferredY, bounds.minY, bounds.maxY);
  if (!hasUnlikeHorizontalOverlap(clampedStart, xMin, xMax, signalCategory, existingSegments)) {
    return clampedStart;
  }
  for (let step = 1; step <= 16; step++) {
    const outward = clampedStart + direction * step * GRID_STEP;
    if (
      outward >= bounds.minY &&
      outward <= bounds.maxY &&
      !hasUnlikeHorizontalOverlap(outward, xMin, xMax, signalCategory, existingSegments)
    ) {
      return snap(outward);
    }
    const inward = clampedStart - direction * step * GRID_STEP;
    if (
      inward >= bounds.minY &&
      inward <= bounds.maxY &&
      !hasUnlikeHorizontalOverlap(inward, xMin, xMax, signalCategory, existingSegments)
    ) {
      return snap(inward);
    }
  }
  return clampedStart;
}

/**
 * Look in the vertical axis for nearby vertical segments of like cables.
 * Returns sorted trunk candidate X coordinates that run parallel alongside existing like cables,
 * avoiding already-occupied coordinates in this Y span.
 */
export function findLikeVerticalTrunkAffinities(
  minTrunk: number,
  maxTrunk: number,
  yMin: number,
  yMax: number,
  signalCategory?: SignalCategory,
  fromDeviceId?: string,
  toDeviceId?: string,
  existingSegments: RoutedSegment[] = []
): number[] {
  if (existingSegments.length === 0) return [];

  // Filter vertical segments that belong to like cables
  const likeVerticals = existingSegments.filter((seg) => {
    if (seg.type !== 'vertical') return false;
    // Cables of different signal categories (e.g. control/RS-232 vs video) are NEVER like cables!
    if (signalCategory && seg.signalCategory && seg.signalCategory !== signalCategory) {
      return false;
    }
    const isCategoryMatch = signalCategory && seg.signalCategory === signalCategory;
    const isFromMatch = fromDeviceId && seg.fromDeviceId === fromDeviceId;
    const isToMatch = toDeviceId && seg.toDeviceId === toDeviceId;
    if (!isCategoryMatch && !isFromMatch && !isToMatch) return false;

    // Must be in or near the vertical corridor
    const inCorridor = seg.coord >= minTrunk - 40 && seg.coord <= maxTrunk + 40;
    return inCorridor;
  });

  if (likeVerticals.length === 0) return [];

  // Sort by likeness score: same source device + same category highest
  likeVerticals.sort((a, b) => {
    let aScore = 0;
    if (fromDeviceId && a.fromDeviceId === fromDeviceId) aScore += 10;
    if (toDeviceId && a.toDeviceId === toDeviceId) aScore += 6;
    if (signalCategory && a.signalCategory === signalCategory) aScore += 4;
    if (a.coord >= minTrunk && a.coord <= maxTrunk) aScore += 5;

    let bScore = 0;
    if (fromDeviceId && b.fromDeviceId === fromDeviceId) bScore += 10;
    if (toDeviceId && b.toDeviceId === toDeviceId) bScore += 6;
    if (signalCategory && b.signalCategory === signalCategory) bScore += 4;
    if (b.coord >= minTrunk && b.coord <= maxTrunk) bScore += 5;

    return bScore - aScore;
  });

  const candidates: number[] = [];
  const seenX = new Set<number>();

  // Collect all currently occupied vertical coordinates with overlapping Y
  const occupiedXInSpan = new Set<number>();
  for (const seg of existingSegments) {
    if (seg.type === 'vertical') {
      const yOverlap = Math.min(seg.spanMax, yMax) - Math.max(seg.spanMin, yMin);
      if (yOverlap > 5) {
        occupiedXInSpan.add(snap(seg.coord));
      }
    }
  }

  for (const seg of likeVerticals) {
    const baseX = snap(seg.coord);

    // 1. TOP PRIORITY: Like cables occupy the EXACT SAME vertical axis!
    // Collinear vertical trunk line: all like cables follow along this vertical raceway axis.
    if (baseX >= minTrunk && baseX <= maxTrunk && !seenX.has(baseX)) {
      seenX.add(baseX);
      candidates.push(baseX);
    }

    // 2. Parallel adjacent lanes within the valid trunk corridor (strictly >= minTrunk and <= maxTrunk)
    for (const delta of [20, -20, 40, -40, 60, -60]) {
      const candX = snap(baseX + delta);
      if (candX >= minTrunk && candX <= maxTrunk && !seenX.has(candX)) {
        seenX.add(candX);
        if (!occupiedXInSpan.has(candX)) {
          candidates.push(candX);
        }
      }
    }
  }

  return candidates;
}

/**
 * Checks whether a proposed polyline path collides with any device's physical bounding box.
 * Ports at origin and destination endpoints are exempted.
 */
export function pathCollidesWithAnyDevice(
  pts: Point[],
  allObstacles: ObstacleBox[],
  fromDeviceId?: string,
  toDeviceId?: string
): boolean {
  if (!pts || pts.length < 2 || !allObstacles || allObstacles.length === 0) return false;

  for (let i = 0; i < pts.length - 1; i++) {
    const pA = pts[i];
    const pB = pts[i + 1];

    const minX = Math.min(pA.x, pB.x);
    const maxX = Math.max(pA.x, pB.x);
    const minY = Math.min(pA.y, pB.y);
    const maxY = Math.max(pA.y, pB.y);

    const isH = Math.abs(pA.y - pB.y) < 0.1;
    const isV = Math.abs(pA.x - pB.x) < 0.1;

    for (const obs of allObstacles) {
      const obsLeft = snap(obs.x);
      const obsRight = snap(obs.x + obs.width);
      const obsTop = snap(obs.y);
      const obsBottom = snap(obs.y + obs.height);

      // First segment connects to fromDeviceId port; last segment connects to toDeviceId port.
      // Allow the stub on its own port side, but NEVER allow it to pass straight through its own device body!
      const isOriginPortStub = i === 0 && obs.id === fromDeviceId;
      const isTargetPortStub = i === pts.length - 2 && obs.id === toDeviceId;
      if (isOriginPortStub) {
        const cutsBody =
          isH &&
          ((pA.x <= obsLeft && pB.x > obsLeft + 2) || (pA.x >= obsRight && pB.x < obsRight - 2));
        if (!cutsBody) continue;
        return true;
      }
      if (isTargetPortStub) {
        const cutsBody =
          isH &&
          ((pB.x <= obsLeft && pA.x > obsLeft + 2) || (pB.x >= obsRight && pA.x < obsRight - 2));
        if (!cutsBody) continue;
        return true;
      }

      const SIDE_CLEARANCE = 15; // Clearance from device sides (left/right edges & port terminals)
      const VERTICAL_CLEARANCE = 2; // Clearance from device top/bottom borders

      if (isH) {
        const y = pA.y;
        if (y > obsTop - VERTICAL_CLEARANCE && y < obsBottom + VERTICAL_CLEARANCE) {
          if (maxX > obsLeft - SIDE_CLEARANCE && minX < obsRight + SIDE_CLEARANCE) {
            return true;
          }
        }
      } else if (isV) {
        const x = pA.x;
        if (x >= obsLeft - SIDE_CLEARANCE && x <= obsRight + SIDE_CLEARANCE) {
          if (maxY > obsTop + 2 && minY < obsBottom - 2) {
            return true;
          }
        }
      }
    }
  }

  return false;
}

/** Vertical margin above a zone top edge to clear its floating h-7 header tab */
const ZONE_HEADER_CLEARANCE = 20;

/**
 * Scores how severely an orthogonal cable path overlaps Location Boundary Zones:
 * - Foreign zone (contains neither endpoint): +1000 per offending segment
 * - Source/dest zone (cross-zone cable): +500 for any vertical segment or non-endpoint
 *   horizontal segment that stays inside the zone or runs along its border / header tab.
 * - Intra-zone cables (both endpoints inside the same zone): 0 penalty for that zone.
 */
export function computeZoneOverlapPenalty(
  points: Point[],
  zones: ZoneObstacleBox[] = [],
  fromDeviceId?: string,
  toDeviceId?: string
): number {
  if (!points || points.length < 2 || !zones || zones.length === 0) return 0;

  let penalty = 0;

  for (const z of zones) {
    const members = z.memberDeviceIds || [];
    const fromIn = Boolean(fromDeviceId && members.includes(fromDeviceId));
    const toIn = Boolean(toDeviceId && members.includes(toDeviceId));

    // Intra-zone cable lives naturally inside its own enclosure
    if (fromIn && toIn) continue;

    const left = z.x;
    const right = z.x + z.width;
    const top = z.y - ZONE_HEADER_CLEARANCE;
    const bottom = z.y + z.height;
    const isForeign = !fromIn && !toIn;

    for (let i = 0; i < points.length - 1; i++) {
      const pA = points[i];
      const pB = points[i + 1];
      const minX = Math.min(pA.x, pB.x);
      const maxX = Math.max(pA.x, pB.x);
      const minY = Math.min(pA.y, pB.y);
      const maxY = Math.max(pA.y, pB.y);
      const isH = Math.abs(pA.y - pB.y) < 0.1;
      const isV = Math.abs(pA.x - pB.x) < 0.1;

      if (isForeign) {
        if (isH) {
          const y = pA.y;
          if (y >= top && y <= bottom && maxX > left && minX < right) {
            penalty += 1000;
          }
        } else if (isV) {
          const x = pA.x;
          if (x >= left && x <= right && maxY > top && minY < bottom) {
            penalty += 1000;
          }
        }
      } else {
        // Cross-zone cable: only the mandatory horizontal exit stub (i === 0) or
        // horizontal enter stub (i === points.length - 2) may pass straight out of/into the zone.
        const isExitStub = i === 0 && fromIn && isH;
        const isEnterStub = i === points.length - 2 && toIn && isH;

        if (isV) {
          const x = pA.x;
          if (x >= left && x <= right && maxY > top && minY < bottom) {
            penalty += 500;
          }
        } else if (isH && !isExitStub && !isEnterStub) {
          const y = pA.y;
          if (y >= top && y <= bottom && maxX > left && minX < right) {
            penalty += 500;
          }
        } else if (isH && (isExitStub || isEnterStub)) {
          // Even an exit/enter stub shouldn't run inside the top header band
          const y = pA.y;
          if (y >= top && y <= z.y + 4 && maxX > left && minX < right) {
            penalty += 500;
          }
        }
      }
    }
  }

  return penalty;
}

interface ForwardPathScore {
  collides: boolean;
  outOfBounds: boolean;
  zonePenalty: number;
  unlikeOverlap: number;
  hops: number;
  length: number;
  bends: number;
}

function simplifyOrthogonalPoints(points: Point[]): Point[] {
  const deduped: Point[] = [];
  for (const p of points) {
    const prev = deduped[deduped.length - 1];
    if (!prev || prev.x !== p.x || prev.y !== p.y) deduped.push(p);
  }
  let changed = true;
  while (changed && deduped.length > 2) {
    changed = false;
    for (let i = 1; i < deduped.length - 1; i++) {
      const a = deduped[i - 1];
      const b = deduped[i];
      const c = deduped[i + 1];
      const collinear =
        (a.x === b.x && b.x === c.x) || (a.y === b.y && b.y === c.y);
      if (collinear) {
        deduped.splice(i, 1);
        changed = true;
        break;
      }
    }
  }
  return deduped;
}

function scoreForwardPath(
  points: Point[],
  options: {
    obstacles: ObstacleBox[];
    zones: ZoneObstacleBox[];
    fromDeviceId: string;
    toDeviceId: string;
    signalCategory?: SignalCategory;
    existingSegments: RoutedSegment[];
    bounds: RoutingBounds;
  }
): ForwardPathScore {
  let length = 0;
  for (let i = 0; i < points.length - 1; i++) {
    length += Math.abs(points[i + 1].x - points[i].x) + Math.abs(points[i + 1].y - points[i].y);
  }
  return {
    collides: pathCollidesWithAnyDevice(
      points,
      options.obstacles,
      options.fromDeviceId,
      options.toDeviceId
    ),
    outOfBounds: !isPathWithinBounds(points, options.bounds),
    zonePenalty: computeZoneOverlapPenalty(
      points,
      options.zones,
      options.fromDeviceId,
      options.toDeviceId
    ),
    unlikeOverlap: countUnlikeCollinearOverlap(
      points,
      options.existingSegments,
      options.signalCategory
    ),
    hops: countPathHops(points, options.existingSegments),
    length,
    bends: Math.max(0, points.length - 2),
  };
}

function isBetterForwardScore(a: ForwardPathScore, b: ForwardPathScore): boolean {
  if (a.collides !== b.collides) return !a.collides;
  if (a.outOfBounds !== b.outOfBounds) return !a.outOfBounds;
  if (a.unlikeOverlap !== b.unlikeOverlap) return a.unlikeOverlap < b.unlikeOverlap;
  if (a.zonePenalty !== b.zonePenalty) return a.zonePenalty < b.zonePenalty;
  if (a.hops !== b.hops) return a.hops < b.hops;
  if (a.length !== b.length) return a.length < b.length;
  return a.bends < b.bends;
}

/**
 * Builds forward orthogonal detours that stay out of foreign location zones when
 * the direct S-pattern would slice through a zone between the endpoints.
 */
function findZoneAvoidingForwardPath(options: {
  x1: number;
  y1: number;
  x4: number;
  y4: number;
  stubLength: number;
  zones: ZoneObstacleBox[];
  obstacles: ObstacleBox[];
  fromDeviceId: string;
  toDeviceId: string;
  signalCategory?: SignalCategory;
  existingSegments: RoutedSegment[];
  bounds: RoutingBounds;
  currentPoints: Point[];
}): Point[] | null {
  const {
    x1,
    y1,
    x4,
    y4,
    stubLength,
    zones,
    obstacles,
    fromDeviceId,
    toDeviceId,
    signalCategory,
    existingSegments,
    bounds,
    currentPoints,
  } = options;

  const minBoundX = snap(bounds.minX + GRID_STEP);
  const maxBoundX = snap(bounds.maxX - GRID_STEP);
  const minX = snap(x1 + Math.max(GRID_STEP, stubLength));
  const maxX = snap(x4 - Math.max(GRID_STEP, stubLength));
  if (minX > maxX) return null;

  const corridorMinX = Math.min(x1, x4) - GRID_STEP;
  const corridorMaxX = Math.max(x1, x4) + GRID_STEP;
  const relevantZones = zones.filter(
    (z) =>
      z.memberDeviceIds?.includes(fromDeviceId) ||
      z.memberDeviceIds?.includes(toDeviceId) ||
      (z.x + z.width > corridorMinX && z.x < corridorMaxX)
  );
  if (relevantZones.length === 0) return null;
  const relevantObstacles = obstacles.filter(
    (obs) =>
      obs.id !== fromDeviceId &&
      obs.id !== toDeviceId &&
      obs.x + obs.width > corridorMinX &&
      obs.x < corridorMaxX
  );

  const xCandidates = new Set<number>();
  const priorityX = new Set<number>();
  const addX = (value: number, priority = false) => {
    const x = snap(value);
    if (x >= minX && x <= maxX && x >= minBoundX && x <= maxBoundX) {
      xCandidates.add(x);
      if (priority) priorityX.add(x);
    }
  };

  for (const z of relevantZones) {
    addX(z.x - 20, true);
    addX(z.x - 40);
    addX(z.x + z.width + 20, true);
    addX(z.x + z.width + 40);
  }
  const zoneXs = [
    ...new Set(relevantZones.flatMap((z) => [snap(z.x), snap(z.x + z.width)])),
  ].sort((a, b) => a - b);
  for (let i = 0; i < zoneXs.length - 1; i++) {
    const gap = zoneXs[i + 1] - zoneXs[i];
    if (gap >= 40) {
      addX((zoneXs[i] + zoneXs[i + 1]) / 2, true);
      if (gap >= 120) {
        addX(zoneXs[i] + 40, true);
        addX(zoneXs[i + 1] - 40, true);
      }
    }
  }
  for (const obs of relevantObstacles) {
    addX(obs.x - 20);
    addX(obs.x + obs.width + 20);
  }
  addX(minX);
  addX(maxX);

  const yCandidates = new Set<number>();
  const priorityY = new Set<number>();
  const addY = (value: number, priority = false) => {
    const y = snap(value);
    if (y >= bounds.minY + GRID_STEP && y <= bounds.maxY - GRID_STEP) {
      yCandidates.add(y);
      if (priority) priorityY.add(y);
    }
  };
  for (const z of relevantZones) {
    addY(z.y - ZONE_HEADER_CLEARANCE - 20, true);
    addY(z.y + z.height + 20, true);
  }
  for (const obs of relevantObstacles) {
    addY(obs.y - 20);
    addY(obs.y + obs.height + 20);
  }
  addY(bounds.minY + 40, true);
  addY(bounds.maxY - 40, true);

  const sampleBounded = (
    values: number[],
    maxCount: number,
    priority: Set<number> = new Set()
  ): number[] => {
    const sorted = [...values].sort((a, b) => a - b);
    if (sorted.length <= maxCount) return sorted;
    const kept = new Set<number>();
    for (const value of priority) {
      if (kept.size >= maxCount) break;
      if (sorted.includes(value)) kept.add(value);
    }
    for (let i = 0; kept.size < maxCount && i < maxCount * 4; i++) {
      const idx = Math.round((i * (sorted.length - 1)) / Math.max(1, maxCount * 4 - 1));
      kept.add(sorted[idx]);
    }
    for (const value of sorted) {
      if (kept.size >= maxCount) break;
      kept.add(value);
    }
    return [...kept].sort((a, b) => a - b);
  };
  const sortedXs = sampleBounded([...xCandidates], 10, priorityX);
  const sortedYs = sampleBounded([...yCandidates], 10, priorityY);

  const scorable = { obstacles, zones, fromDeviceId, toDeviceId, signalCategory, existingSegments, bounds };
  const p1 = { x: x1, y: y1 };
  const p2 = { x: x4, y: y4 };
  let bestPoints = currentPoints;
  let bestScore = scoreForwardPath(currentPoints, scorable);
  let perfectFound = false;

  const consider = (rawPoints: Point[]) => {
    const points = simplifyOrthogonalPoints(rawPoints);
    if (points.length < 2) return;
    const zonePenalty = computeZoneOverlapPenalty(
      points,
      relevantZones,
      fromDeviceId,
      toDeviceId
    );
    if (bestScore.unlikeOverlap === 0 && zonePenalty > bestScore.zonePenalty) return;
    const unlikeOverlap = countUnlikeCollinearOverlap(points, existingSegments, signalCategory);
    if (unlikeOverlap > bestScore.unlikeOverlap) return;
    if (unlikeOverlap === bestScore.unlikeOverlap && zonePenalty > bestScore.zonePenalty) return;
    if (pathCollidesWithAnyDevice(points, relevantObstacles, fromDeviceId, toDeviceId)) return;
    if (!isPathWithinBounds(points, bounds)) return;
    let length = 0;
    for (let i = 0; i < points.length - 1; i++) {
      length += Math.abs(points[i + 1].x - points[i].x) + Math.abs(points[i + 1].y - points[i].y);
    }
    const score: ForwardPathScore = {
      collides: false,
      outOfBounds: false,
      zonePenalty,
      unlikeOverlap,
      hops: countPathHops(points, existingSegments),
      length,
      bends: Math.max(0, points.length - 2),
    };
    if (isBetterForwardScore(score, bestScore)) {
      bestPoints = points;
      bestScore = score;
      if (zonePenalty === 0 && unlikeOverlap === 0 && score.hops === 0) {
        perfectFound = true;
      }
    }
  };

  for (const x of sortedXs) {
    consider([p1, { x, y: y1 }, { x, y: y4 }, p2]);
    if (perfectFound) break;
  }
  if (bestScore.zonePenalty === 0 && bestScore.unlikeOverlap === 0 && bestScore.hops === 0) {
    return bestPoints === currentPoints ? null : bestPoints;
  }
  for (const exitX of sortedXs) {
    for (const enterX of sortedXs) {
      if (enterX < exitX + GRID_STEP) continue;
      for (const bypassY of sortedYs) {
        if (bypassY === y1 && bypassY === y4) continue;
        consider([
          p1,
          { x: exitX, y: y1 },
          { x: exitX, y: bypassY },
          { x: enterX, y: bypassY },
          { x: enterX, y: y4 },
          p2,
        ]);
        if (perfectFound) break;
      }
      if (perfectFound) break;
    }
    if (perfectFound) break;
  }

  return bestPoints === currentPoints ? null : bestPoints;
}

/**
 * Returns all existing horizontal raceway bypass Y coordinates for like cables.
 */
export function findLikeHorizontalBypassAffinities(
  xMin: number,
  xMax: number,
  signalCategory?: SignalCategory,
  fromDeviceId?: string,
  toDeviceId?: string,
  existingSegments: RoutedSegment[] = []
): number[] {
  if (existingSegments.length === 0) return [];
  const likeHorizontals = existingSegments.filter((seg) => {
    if (seg.type !== 'horizontal') return false;
    if (signalCategory && seg.signalCategory && seg.signalCategory !== signalCategory) {
      return false;
    }
    const isCategoryMatch = signalCategory && seg.signalCategory === signalCategory;
    const isFromMatch = fromDeviceId && seg.fromDeviceId === fromDeviceId;
    const isToMatch = toDeviceId && seg.toDeviceId === toDeviceId;
    return isCategoryMatch || isFromMatch || isToMatch;
  });

  const coords: number[] = [];
  for (const s of likeHorizontals) {
    const y = snap(s.coord);
    if (!coords.includes(y)) coords.push(y);
  }
  return coords;
}

/**
 * Look in the horizontal axis for nearby horizontal segments of like cables.
 * Returns a preferred bypass Y coordinate running parallel alongside existing like cables,
 * sharing the exact same coordinate whenever possible so like cables travel bundled together!
 */
export function findLikeHorizontalBypassAffinity(
  xMin: number,
  xMax: number,
  defaultBypassY: number,
  routeAbove: boolean,
  signalCategory?: SignalCategory,
  fromDeviceId?: string,
  toDeviceId?: string,
  existingSegments: RoutedSegment[] = []
): number {
  const affinities = findLikeHorizontalBypassAffinities(
    xMin,
    xMax,
    signalCategory,
    fromDeviceId,
    toDeviceId,
    existingSegments
  );
  // Like cables occupy the EXACT SAME horizontal raceway axis (collinear horizontal bundle)!
  if (affinities.length > 0) {
    return affinities[0];
  }
  return defaultBypassY;
}

/**
 * Check if an existing like cable already established a detour route around an obstacle.
 */
export function findExistingLikeDetour(
  obs: { left: number; right: number; top: number; bottom: number },
  signalCategory?: SignalCategory,
  fromDeviceId?: string,
  toDeviceId?: string,
  existingSegments: RoutedSegment[] = []
): { exitX: number; bypassY: number; enterX: number; routeAbove: boolean } | null {
  if (existingSegments.length === 0) return null;

  // Look for like horizontal segments that bypass this obstacle
  const bypassHorizontals = existingSegments.filter((seg) => {
    if (seg.type !== 'horizontal') return false;
    if (signalCategory && seg.signalCategory && seg.signalCategory !== signalCategory) {
      return false;
    }
    const isCategoryMatch = signalCategory && seg.signalCategory === signalCategory;
    const isFromMatch = fromDeviceId && seg.fromDeviceId === fromDeviceId;
    const isToMatch = toDeviceId && seg.toDeviceId === toDeviceId;
    if (!isCategoryMatch && !isFromMatch && !isToMatch) return false;

    // Spans across the obstacle
    return seg.spanMin <= obs.left + 40 && seg.spanMax >= obs.right - 40;
  });

  if (bypassHorizontals.length === 0) return null;

  // Determine whether existing like cables bypass above or below
  const avgY = bypassHorizontals.reduce((sum, s) => sum + s.coord, 0) / bypassHorizontals.length;
  const isAbove = avgY < obs.top;

  // Collect existing like vertical segments near the obstacle's exit and entry
  const likeVerticals = existingSegments.filter((seg) => {
    if (seg.type !== 'vertical') return false;
    if (signalCategory && seg.signalCategory && seg.signalCategory !== signalCategory) {
      return false;
    }
    return (
      (signalCategory && seg.signalCategory === signalCategory) ||
      (fromDeviceId && seg.fromDeviceId === fromDeviceId) ||
      (toDeviceId && seg.toDeviceId === toDeviceId)
    );
  });

  const exitVerts = likeVerticals.filter((s) => s.coord <= obs.left + 20 && s.coord >= obs.left - 200);
  const enterVerts = likeVerticals.filter((s) => s.coord >= obs.right - 20 && s.coord <= obs.right + 200);

  const bestExitX =
    exitVerts.length > 0
      ? snap(Math.min(obs.left - 20, Math.max(...exitVerts.map((s) => s.coord))))
      : snap(obs.left - 40);

  const bestEnterX =
    enterVerts.length > 0
      ? snap(Math.max(obs.right + 20, Math.min(...enterVerts.map((s) => s.coord))))
      : snap(obs.right + 40);

  const yCoords = bypassHorizontals.map((s) => snap(s.coord));
  const bestBypassY = isAbove
    ? snap(Math.min(...yCoords) - 20)
    : snap(Math.max(...yCoords) + 20);

  return {
    exitX: bestExitX,
    bypassY: bestBypassY,
    enterX: bestEnterX,
    routeAbove: isAbove,
  };
}

/**
 * Generates an orthogonal (Manhattan) path locked to 20px CAD grid lines,
 * with mandatory straight stubs so NO bend happens until AFTER the label badge,
 * matching the distance from the port to the label.
 */
export function generateSmartOrthogonalPath(
  p1: Point,
  p2: Point,
  options: SmartRoutingOptions = {}
): { pathD: string; midPoint: Point; points: Point[]; lengthEstimate: number } {
  const {
    obstacles = [],
    zones = [],
    fromDeviceId = '',
    toDeviceId = '',
    laneOffset = 0,
    radius = 0, // Clean 90-degree CAD corners
    fromDirection = 'right',
    toDirection = 'left',
    stubLength = 100, // 5 grid squares (20px gap + 60px badge + 20px gap to bend)
    signalCategory,
    waypoints = [],
    existingSegments = [],
    bounds = WORKSPACE_SAFE_BOUNDS,
  } = options;

  const x1 = snap(p1.x);
  const y1 = snap(p1.y);
  const x4 = snap(p2.x);
  const y4 = snap(p2.y);

  // Dedicated raceway lane offset per signal category & port ensures cables never overlap
  const effectiveLaneOffset =
    laneOffset !== 0
      ? laneOffset
      : signalCategory
      ? CATEGORY_LANE_OFFSETS[signalCategory] ?? 0
      : 0;

  // Minimum required straight exit stubs:
  // Port -> [20px] -> [Label Badge] -> [20px] -> BEND POINT!
  // Labels are ALWAYS securely on these horizontal stubs!
  const stubExitX = fromDirection === 'right' ? x1 + stubLength : x1 - stubLength;
  const stubEnterX = toDirection === 'left' ? x4 - stubLength : x4 + stubLength;

  let points: Point[] = [];

  // If user defined manual waypoints / bend nodes, route strictly through them while preserving label stubs
  if (waypoints && waypoints.length > 0) {
    const effectiveStub = Math.max(100, stubLength);
    const safeStubExitX =
      fromDirection === 'right' && toDirection === 'left' && x1 < x4
        ? snap(Math.min(x1 + effectiveStub, x1 + Math.max(20, Math.floor((x4 - x1) / 3))))
        : stubExitX;
    const safeStubEnterX =
      fromDirection === 'right' && toDirection === 'left' && x1 < x4
        ? snap(Math.max(x4 - effectiveStub, x4 - Math.max(20, Math.floor((x4 - x1) / 3))))
        : stubEnterX;
    points = buildOrthogonalThroughWaypoints(p1, p2, waypoints, safeStubExitX, safeStubEnterX);
  } else {
    // Filter out origin and destination devices from obstacles
    const relevantObstacles = obstacles
      .filter((o) => o.id !== fromDeviceId && o.id !== toDeviceId)
      .map((o) => ({
        left: snap(o.x),
        right: snap(o.x + o.width),
        top: snap(o.y),
        bottom: snap(o.y + o.height),
      }));

    // Case 0: Straight horizontal line when at the exact same Y and target is ahead
    // STRICTLY check that NO obstacle blocks the straight line between x1 and x4!
    const directPathBlocked = relevantObstacles.some((obs) => {
      return (
        obs.left < x4 - 10 &&
        obs.right > x1 + 10 &&
        y1 > obs.top - 5 &&
        y1 < obs.bottom + 5
      );
    });

    const directPoints = [
      { x: x1, y: y1 },
      { x: x4, y: y4 },
    ];
    const directPathZoneBlocked =
      zones.length > 0 &&
      computeZoneOverlapPenalty(directPoints, zones, fromDeviceId, toDeviceId) > 0;

    if (
      y1 === y4 &&
      fromDirection === 'right' &&
      toDirection === 'left' &&
      x1 < x4 &&
      !directPathBlocked &&
      !directPathZoneBlocked
    ) {
      points = directPoints;
    } else if (fromDirection === 'right' && toDirection === 'left' && x1 < x4) {
      // Case 1: Forward Routing (destination is to the right of source)
      // This MUST ALWAYS do a clean S-pattern (or forward obstacle detour), NEVER looping backwards on itself!
      const totalSpan = x4 - x1;

      // Determine corridor bounds between x1 and x4 so turns do not collide with labels:
      // Minimum stub required so no bend or crossing happens inside or right against the label badge:
      // Port -> [20px] -> [Badge (60px)] -> [20px gap to bend/raceway] = 100px minimum clearance from port!
      const minStubClearance = Math.max(100, stubLength);
      const idealStubClearance = minStubClearance;
      let minTrunk: number;
      let maxTrunk: number;

      if (totalSpan >= idealStubClearance * 2 + 40) {
        minTrunk = snap(x1 + idealStubClearance);
        maxTrunk = snap(x4 - idealStubClearance);
      } else if (totalSpan >= minStubClearance * 2) {
        // Standard corridor (e.g. totalSpan = 200px): allow lanes from 420 to 460
        // so multiple signal categories (video vs control) have separate raceway lanes without overlapping!
        minTrunk = snap(x1 + minStubClearance);
        maxTrunk = snap(x4 - minStubClearance);
      } else if (totalSpan >= minStubClearance + 40) {
        minTrunk = snap(x1 + minStubClearance);
        maxTrunk = snap(x4 - 40);
        if (minTrunk > maxTrunk) {
          minTrunk = snap((x1 + x4) / 2);
          maxTrunk = minTrunk;
        }
      } else {
        const midTrunk = snap((x1 + x4) / 2);
        minTrunk = midTrunk;
        maxTrunk = midTrunk;
      }

      if (minTrunk > maxTrunk) {
        minTrunk = snap((x1 + x4) / 2);
        maxTrunk = minTrunk;
      }

      const midX = snap((x1 + x4) / 2);
      const corridorWidth = Math.max(0, maxTrunk - minTrunk);
      // Adaptive lane pitch: allow cables to pack closer together (e.g. 10px pitch)
      // when corridor space between minTrunk and maxTrunk is tight (< 40px),
      // while preserving standard 20px pitch when space permits.
      const lanePitch = corridorWidth < 40 && corridorWidth >= 10 ? 10 : 20;
      const numLanes = Math.max(1, Math.floor(corridorWidth / lanePitch) + 1);
      const midLane = Math.floor(numLanes / 2);
      const laneStep = Math.round(effectiveLaneOffset / 20);
      const assignedLane = ((midLane + laneStep) % numLanes + numLanes) % numLanes;
      const preferredTrunk = snap(minTrunk + assignedLane * lanePitch);

      // Look in the vertical axis for nearby vertical segments of like cables to follow along with
      const likeTrunkCandidates = findLikeVerticalTrunkAffinities(
        minTrunk,
        maxTrunk,
        Math.min(y1, y4),
        Math.max(y1, y4),
        signalCategory,
        fromDeviceId,
        toDeviceId,
        existingSegments
      );

      // Build exact like-cable vertical trunk set so cables snap onto the EXACT same
      // vertical raceway axis before falling back to adjacent ±20/40/60px parallel lanes.
      const exactLikeTrunks = new Set<number>();
      if (signalCategory) {
        for (const seg of existingSegments) {
          if (seg.type !== 'vertical') continue;
          if (seg.signalCategory !== signalCategory) continue;
          const sx = snap(seg.coord);
          if (sx >= minTrunk && sx <= maxTrunk) {
            const yOverlap = Math.min(seg.spanMax, Math.max(y1, y4)) - Math.max(seg.spanMin, Math.min(y1, y4));
            if (yOverlap >= 0) {
              exactLikeTrunks.add(sx);
            }
          }
        }
      }

      // Build ordered trunk candidates: like-cable affinities FIRST so cables travel bundled together!
      const trunkCandidates: number[] = [];
      const addCandidate = (c: number) => {
        const snapped = snap(c);
        if (snapped >= minTrunk && snapped <= maxTrunk && !trunkCandidates.includes(snapped)) {
          trunkCandidates.push(snapped);
        }
      };

      for (const cand of exactLikeTrunks) {
        addCandidate(cand);
      }
      for (const cand of likeTrunkCandidates) {
        addCandidate(cand);
      }
      addCandidate(preferredTrunk);
      for (let delta = lanePitch; delta <= corridorWidth; delta += lanePitch) {
        addCandidate(preferredTrunk + delta);
        addCandidate(preferredTrunk - delta);
      }
      for (let c = minTrunk; c <= maxTrunk; c += lanePitch) {
        addCandidate(c);
      }
      addCandidate(maxTrunk);

      // Filter candidates that are blocked by device obstacles or different-category overlap
      const validCandidates = trunkCandidates.filter((candidate) => {
        // 1. Device obstacles
        const testPts = [
          { x: x1, y: y1 },
          { x: candidate, y: y1 },
          { x: candidate, y: y4 },
          { x: x4, y: y4 },
        ];
        if (pathCollidesWithAnyDevice(testPts, obstacles, fromDeviceId, toDeviceId)) return false;

        const blockedByObstacle = relevantObstacles.some((obs) => {
          const trunkCollides =
            candidate >= obs.left - 15 &&
            candidate <= obs.right + 15 &&
            Math.min(y1, y4) < obs.bottom - 2 &&
            Math.max(y1, y4) > obs.top + 2;
          const exitCollides =
            y1 > obs.top + 2 &&
            y1 < obs.bottom - 2 &&
            x1 < obs.right + 15 &&
            candidate >= obs.left - 15;
          const enterCollides =
            y4 > obs.top + 2 &&
            y4 < obs.bottom - 2 &&
            candidate <= obs.right + 15 &&
            x4 > obs.left - 15;
          return trunkCollides || exitCollides || enterCollides;
        });
        if (blockedByObstacle) return false;

        // 2. STRICT RULE: Cables of DIFFERENT signal categories
        // MUST NEVER overlap on vertical trunks OR horizontal segments!
        const yMin = Math.min(y1, y4);
        const yMax = Math.max(y1, y4);
        const blockedByCategoryConflict = existingSegments.some((seg) => {
          if (signalCategory && seg.signalCategory && seg.signalCategory === signalCategory) {
            return false;
          }
          if (seg.type === 'vertical') {
            if (snap(seg.coord) !== candidate) return false;
            const overlap = Math.min(seg.spanMax, yMax) - Math.max(seg.spanMin, yMin);
            return overlap > 5;
          }
          if (seg.type === 'horizontal') {
            const sy = snap(seg.coord);
            if (sy === y1) {
              const overlap = Math.min(seg.spanMax, candidate) - Math.max(seg.spanMin, x1);
              if (overlap > 10) return true;
            }
            if (sy === y4) {
              const overlap = Math.min(seg.spanMax, x4) - Math.max(seg.spanMin, candidate);
              if (overlap > 10) return true;
            }
          }
          return false;
        });
        if (blockedByCategoryConflict) return false;

        return true;
      });

      let chosenTrunk: number | null = null;
      if (validCandidates.length > 0) {
        // Rank candidates to strictly PREFER MINIMAL HOPS over other cables!
        validCandidates.sort((a, b) => {
          const ptsA = [
            { x: x1, y: y1 },
            { x: a, y: y1 },
            { x: a, y: y4 },
            { x: x4, y: y4 },
          ];
          const ptsB = [
            { x: x1, y: y1 },
            { x: b, y: y1 },
            { x: b, y: y4 },
            { x: x4, y: y4 },
          ];

          // 1. STRICT RULE: Only like cables may overlap! Avoid ANY unlike-category collinear overlap.
          const unlikeA = countUnlikeCollinearOverlap(ptsA, existingSegments, signalCategory);
          const unlikeB = countUnlikeCollinearOverlap(ptsB, existingSegments, signalCategory);
          if (unlikeA !== unlikeB) {
            return unlikeA - unlikeB;
          }

          // 2. Avoid overlapping Location Boundary Zones (keep trunks in open corridors)
          if (zones.length > 0) {
            const zPenA = computeZoneOverlapPenalty(ptsA, zones, fromDeviceId, toDeviceId);
            const zPenB = computeZoneOverlapPenalty(ptsB, zones, fromDeviceId, toDeviceId);
            if (zPenA !== zPenB) {
              return zPenA - zPenB;
            }
          }

          // 3. PRIMARY GOAL: Minimal hops over other cables
          const hopsA = countPathHops(ptsA, existingSegments);
          const hopsB = countPathHops(ptsB, existingSegments);
          if (hopsA !== hopsB) {
            return hopsA - hopsB;
          }

          // 4. When hops are equal: prefer EXACT same vertical trunk axis of a like cable
          //    (avoids running 20px parallel and grazing the neighboring cable's label badge!)
          const exactLikeA = exactLikeTrunks.has(a);
          const exactLikeB = exactLikeTrunks.has(b);
          if (exactLikeA && !exactLikeB) return -1;
          if (!exactLikeA && exactLikeB) return 1;

          // 5. Next best: adjacent parallel like-cable trunk affinity
          const likeA = likeTrunkCandidates.includes(a);
          const likeB = likeTrunkCandidates.includes(b);
          if (likeA && !likeB) return -1;
          if (!likeA && likeB) return 1;

          // 6. When hops and like-affinity are equal: prefer dedicated raceway lane (preferredTrunk)
          const distA = Math.abs(a - preferredTrunk);
          const distB = Math.abs(b - preferredTrunk);
          if (distA !== distB) {
            return distA - distB;
          }

          // 7. Tie-breaker: closer to corridor midpoint
          return Math.abs(a - midX) - Math.abs(b - midX);
        });

        chosenTrunk = validCandidates[0];

        // Safety net for tight manually-placed or compressed inter-zone gaps (< 80px):
        // If every 100px-stub candidate still runs on a zone border or inside a zone,
        // prefer a strictly lower-zone-penalty lane in [x1 + 60, x4 - 60] (keeping stubs as long as possible).
        if (zones.length > 0) {
          const bestPts = [
            { x: x1, y: y1 },
            { x: chosenTrunk, y: y1 },
            { x: chosenTrunk, y: y4 },
            { x: x4, y: y4 },
          ];
          const bestZonePen = computeZoneOverlapPenalty(bestPts, zones, fromDeviceId, toDeviceId);
          if (bestZonePen > 0) {
            const relaxedMinStub = 60;
            const relMin = snap(x1 + relaxedMinStub);
            const relMax = snap(x4 - relaxedMinStub);
            if (relMin <= relMax) {
              const relaxedCandidates: Array<{ x: number; zPen: number; hops: number; stub: number }> = [];
              const yMin = Math.min(y1, y4);
              const yMax = Math.max(y1, y4);
              for (let c = relMin; c <= relMax; c += GRID_STEP) {
                if (c >= minTrunk && c <= maxTrunk) continue;
                const testPts = [
                  { x: x1, y: y1 },
                  { x: c, y: y1 },
                  { x: c, y: y4 },
                  { x: x4, y: y4 },
                ];
                if (pathCollidesWithAnyDevice(testPts, obstacles, fromDeviceId, toDeviceId)) continue;
                const blockedByObstacle = relevantObstacles.some((obs) => {
                  const trunkCollides =
                    c >= obs.left - 15 &&
                    c <= obs.right + 15 &&
                    yMin < obs.bottom - 2 &&
                    yMax > obs.top + 2;
                  const exitCollides =
                    y1 > obs.top + 2 &&
                    y1 < obs.bottom - 2 &&
                    x1 < obs.right + 15 &&
                    c >= obs.left - 15;
                  const enterCollides =
                    y4 > obs.top + 2 &&
                    y4 < obs.bottom - 2 &&
                    c <= obs.right + 15 &&
                    x4 > obs.left - 15;
                  return trunkCollides || exitCollides || enterCollides;
                });
                if (blockedByObstacle) continue;
                if (countUnlikeCollinearOverlap(testPts, existingSegments, signalCategory) > 0) continue;
                const zPen = computeZoneOverlapPenalty(testPts, zones, fromDeviceId, toDeviceId);
                if (zPen >= bestZonePen) continue;
                relaxedCandidates.push({
                  x: c,
                  zPen,
                  hops: countPathHops(testPts, existingSegments),
                  stub: Math.min(c - x1, x4 - c),
                });
              }
              if (relaxedCandidates.length > 0) {
                relaxedCandidates.sort((a, b) => {
                  if (a.zPen !== b.zPen) return a.zPen - b.zPen;
                  if (a.hops !== b.hops) return a.hops - b.hops;
                  if (a.stub !== b.stub) return b.stub - a.stub;
                  return Math.abs(a.x - midX) - Math.abs(b.x - midX);
                });
                chosenTrunk = relaxedCandidates[0].x;
              }
            }
          }
        }
      }

      if (chosenTrunk !== null) {
        // PURE 2-BEND S-PATTERN (Horizontal -> Vertical -> Horizontal)
        points = [
          { x: x1, y: y1 },
          { x: chosenTrunk, y: y1 },
          { x: chosenTrunk, y: y4 },
          { x: x4, y: y4 },
        ];
      } else {
        // Forward detour around intermediate obstacle(s) placed between x1 and x4
        // STRICTLY moves forward from left to right (x1 < exitX < enterX < x4), NEVER backwards!
        const blockingObstacles = relevantObstacles.filter((obs) => {
          const overlapsX = obs.right > x1 + 20 && obs.left < x4 - 20;
          const yRangeMin = Math.min(y1, y4);
          const yRangeMax = Math.max(y1, y4);
          const overlapsY = yRangeMax > obs.top + 5 && yRangeMin < obs.bottom - 5;
          return overlapsX && overlapsY;
        });

        const intermediateObs =
          blockingObstacles.length > 0
            ? {
                left: Math.min(...blockingObstacles.map((o) => o.left)),
                right: Math.max(...blockingObstacles.map((o) => o.right)),
                top: Math.min(...blockingObstacles.map((o) => o.top)),
                bottom: Math.max(...blockingObstacles.map((o) => o.bottom)),
              }
            : relevantObstacles.find((obs) => {
                return (
                  obs.left < x4 - 10 &&
                  obs.right > x1 + 10 &&
                  Math.min(y1, y4) < obs.bottom - 5 &&
                  Math.max(y1, y4) > obs.top + 5
                );
              });

        if (intermediateObs) {
          // Check if an existing like cable already established a detour route around this obstacle
          const existingDetour = findExistingLikeDetour(
            intermediateObs,
            signalCategory,
            fromDeviceId,
            toDeviceId,
            existingSegments
          );

          let routeAbove: boolean;
          let bypassY: number;
          let detourExitX = snap(
            intermediateObs.left - 20 >= x1 + 20
              ? Math.min(intermediateObs.left - 20, Math.max(x1 + 20, (x1 + intermediateObs.left) / 2))
              : (x1 + intermediateObs.left) / 2
          );
          let detourEnterX = snap(
            intermediateObs.right + 20 <= x4 - 20
              ? Math.max(intermediateObs.right + 20, Math.min(x4 - 20, (intermediateObs.right + x4) / 2))
              : (intermediateObs.right + x4) / 2
          );

          if (detourExitX >= detourEnterX) {
            detourExitX = snap((x1 + x4) / 2 - 20);
            detourEnterX = snap((x1 + x4) / 2 + 20);
          }

          const rawBypassShift = Math.min(120, 40 + Math.abs(effectiveLaneOffset));
          // Expand vertically past any stacked sibling obstacles occupying the same X corridor
          let expandedTop = intermediateObs.top;
          let expandedBottom = intermediateObs.bottom;
          for (let pass = 0; pass < relevantObstacles.length; pass++) {
            let expanded = false;
            const testAbove = expandedTop - rawBypassShift;
            const testBelow = expandedBottom + rawBypassShift;
            for (const obs of relevantObstacles) {
              if (obs.right <= detourExitX - 2 || obs.left >= detourEnterX + 2) continue;
              if (testAbove > obs.top - 2 && testAbove < obs.bottom + 2) {
                if (obs.top < expandedTop) {
                  expandedTop = obs.top;
                  expanded = true;
                }
              }
              if (testBelow > obs.top - 2 && testBelow < obs.bottom + 2) {
                if (obs.bottom > expandedBottom) {
                  expandedBottom = obs.bottom;
                  expanded = true;
                }
              }
            }
            if (!expanded) break;
          }
          const rawBypassYAbove = clampToGridBounds(expandedTop - rawBypassShift, bounds.minY, bounds.maxY);
          const rawBypassYBelow = clampToGridBounds(expandedBottom + rawBypassShift, bounds.minY, bounds.maxY);

          const isHorizontalBypassClear = (y: number, minX: number, maxX: number) =>
            !relevantObstacles.some(
              (obs) =>
                obs.right > minX + 2 &&
                obs.left < maxX - 2 &&
                y > obs.top - 2 &&
                y < obs.bottom + 2
            );

          const findSafeLikeBypassY = (
            rawY: number,
            isAbove: boolean
          ): number => {
            const candidates = findLikeHorizontalBypassAffinities(
              detourExitX,
              detourEnterX,
              signalCategory,
              fromDeviceId,
              toDeviceId,
              existingSegments
            );
            for (const cand of candidates) {
              const clamped = clampToGridBounds(cand, bounds.minY, bounds.maxY);
              if (isAbove ? clamped >= expandedTop - 2 : clamped <= expandedBottom + 2) continue;
              if (Math.abs(clamped - rawY) > 160) continue;
              if (isHorizontalBypassClear(clamped, detourExitX, detourEnterX)) {
                return clamped;
              }
            }
            return rawY;
          };

          const likeBypassYAbove = findSafeLikeBypassY(rawBypassYAbove, true);
          const likeBypassYBelow = findSafeLikeBypassY(rawBypassYBelow, false);

          const bypassYAbove = nudgeBypassYClearOfUnlike(
            likeBypassYAbove,
            -1,
            detourExitX,
            detourEnterX,
            signalCategory,
            existingSegments,
            bounds
          );
          const bypassYBelow = nudgeBypassYClearOfUnlike(
            likeBypassYBelow,
            1,
            detourExitX,
            detourEnterX,
            signalCategory,
            existingSegments,
            bounds
          );

          detourExitX = clampToGridBounds(detourExitX, bounds.minX, bounds.maxX);
          detourEnterX = clampToGridBounds(detourEnterX, bounds.minX, bounds.maxX);

          // Shift vertical detour legs clear of any obstacles occupying the same X column
          // (e.g. stacked devices directly above/below the target port line).
          const shiftLegClearOfObstacles = (
            initialX: number,
            legY1: number,
            legY2: number,
            minAllowedX: number,
            maxAllowedX: number,
            preferRight: boolean
          ): number => {
            const yMin = Math.min(legY1, legY2);
            const yMax = Math.max(legY1, legY2);
            const hitsAt = (cx: number) =>
              relevantObstacles.filter(
                (obs) => cx > obs.left - 2 && cx < obs.right + 2 && yMax > obs.top + 2 && yMin < obs.bottom - 2
              );
            if (hitsAt(initialX).length === 0) return initialX;
            const candidates: number[] = [];
            for (const obs of hitsAt(initialX)) {
              candidates.push(snap(obs.right + 20), snap(obs.left - 20));
            }
            // Also try walking outward in 20px steps inside [minAllowedX, maxAllowedX]
            for (let step = 20; step <= 400; step += 20) {
              candidates.push(preferRight ? initialX + step : initialX - step);
              candidates.push(preferRight ? initialX - step : initialX + step);
            }
            for (const cand of candidates) {
              if (cand < minAllowedX || cand > maxAllowedX) continue;
              if (hitsAt(cand).length === 0) return cand;
            }
            return initialX;
          };

          const exitXAbove = shiftLegClearOfObstacles(detourExitX, y1, bypassYAbove, x1 + 20, detourEnterX - 20, false);
          const enterXAbove = shiftLegClearOfObstacles(detourEnterX, bypassYAbove, y4, exitXAbove + 20, x4 - 20, true);
          const exitXBelow = shiftLegClearOfObstacles(detourExitX, y1, bypassYBelow, x1 + 20, detourEnterX - 20, false);
          const enterXBelow = shiftLegClearOfObstacles(detourEnterX, bypassYBelow, y4, exitXBelow + 20, x4 - 20, true);

          const pointsAbove = [
            { x: x1, y: y1 },
            { x: exitXAbove, y: y1 },
            { x: exitXAbove, y: bypassYAbove },
            { x: enterXAbove, y: bypassYAbove },
            { x: enterXAbove, y: y4 },
            { x: x4, y: y4 },
          ];
          const pointsBelow = [
            { x: x1, y: y1 },
            { x: exitXBelow, y: y1 },
            { x: exitXBelow, y: bypassYBelow },
            { x: enterXBelow, y: bypassYBelow },
            { x: enterXBelow, y: y4 },
            { x: x4, y: y4 },
          ];

          const hopsAbove = countPathHops(pointsAbove, existingSegments);
          const hopsBelow = countPathHops(pointsBelow, existingSegments);
          const unlikeAbove = countUnlikeCollinearOverlap(pointsAbove, existingSegments, signalCategory);
          const unlikeBelow = countUnlikeCollinearOverlap(pointsBelow, existingSegments, signalCategory);
          const zPenAbove = computeZoneOverlapPenalty(pointsAbove, zones, fromDeviceId, toDeviceId);
          const zPenBelow = computeZoneOverlapPenalty(pointsBelow, zones, fromDeviceId, toDeviceId);

          const collidesAbove = pathCollidesWithAnyDevice(pointsAbove, obstacles, fromDeviceId, toDeviceId);
          const collidesBelow = pathCollidesWithAnyDevice(pointsBelow, obstacles, fromDeviceId, toDeviceId);

          if (!collidesAbove && collidesBelow) {
            routeAbove = true;
          } else if (collidesAbove && !collidesBelow) {
            routeAbove = false;
          } else if (zPenAbove !== zPenBelow) {
            routeAbove = zPenAbove < zPenBelow;
          } else if (unlikeAbove !== unlikeBelow) {
            routeAbove = unlikeAbove < unlikeBelow;
          } else if (existingDetour) {
            const clampedDetourY = clampToGridBounds(existingDetour.bypassY, bounds.minY, bounds.maxY);
            const clampedExitX = clampToGridBounds(existingDetour.exitX, bounds.minX, bounds.maxX);
            const clampedEnterX = clampToGridBounds(existingDetour.enterX, bounds.minX, bounds.maxX);
            routeAbove = existingDetour.routeAbove;
            bypassY = clampedDetourY;
            detourExitX = clampedExitX;
            detourEnterX = clampedEnterX;

            const establishedHops = routeAbove ? hopsAbove : hopsBelow;
            const altHops = routeAbove ? hopsBelow : hopsAbove;
            if (altHops < establishedHops) {
              routeAbove = !routeAbove;
              bypassY = routeAbove ? bypassYAbove : bypassYBelow;
            }
          } else {
            if (hopsAbove < hopsBelow) {
              routeAbove = true;
            } else if (hopsBelow < hopsAbove) {
              routeAbove = false;
            } else {
              const distAbove = Math.abs(y1 - intermediateObs.top) + Math.abs(y4 - intermediateObs.top);
              const distBelow = Math.abs(y1 - intermediateObs.bottom) + Math.abs(y4 - intermediateObs.bottom);
              routeAbove = distAbove <= distBelow;
            }
          }
          points = routeAbove ? pointsAbove : pointsBelow;
        } else {
          // Direct guaranteed S-pattern fallback if no intermediate obstacle was identified
          const fallbackTrunk = snap((minTrunk + maxTrunk) / 2);
          points = [
            { x: x1, y: y1 },
            { x: fallbackTrunk, y: y1 },
            { x: fallbackTrunk, y: y4 },
            { x: x4, y: y4 },
          ];
        }
      }

      // If the direct forward path still slices a foreign location zone, look for a
      // clean bypass route around the zone while keeping label-stub clearance.
      if (zones.length > 0) {
        const currentZonePenalty = computeZoneOverlapPenalty(
          points,
          zones,
          fromDeviceId,
          toDeviceId
        );
        if (currentZonePenalty > 0) {
          const zoneAvoiding = findZoneAvoidingForwardPath({
            x1,
            y1,
            x4,
            y4,
            stubLength,
            zones,
            obstacles,
            fromDeviceId,
            toDeviceId,
            signalCategory,
            existingSegments,
            bounds,
            currentPoints: points,
          });
          if (zoneAvoiding) points = zoneAvoiding;
        }
      }
    } else {
      // Case 2: Wrap-around routing (destination is to the left of source, or stacked on the same vertical axis)
      const laneShift = Math.abs(effectiveLaneOffset);

      const exitStub = Math.max(100, stubLength);
      const enterStub = Math.max(100, stubLength);

      const fromDevObs = obstacles.find((o) => o.id === fromDeviceId);
      const toDevObs = obstacles.find((o) => o.id === toDeviceId);

      const allDeviceTops = obstacles.map((o) => snap(o.y));
      const allDeviceBottoms = obstacles.map((o) => snap(o.y + o.height));
      const allDeviceLefts = obstacles.map((o) => snap(o.x));
      const allDeviceRights = obstacles.map((o) => snap(o.x + o.width));

      const topLimit = Math.min(...allDeviceTops, y1, y4);
      const bottomLimit = Math.max(...allDeviceBottoms, y1, y4);
      const leftLimit = Math.min(...allDeviceLefts, x1, x4);
      const rightLimit = Math.max(...allDeviceRights, x1, x4);

      // Default exit and enter trunks
      let baseExitX = snap(fromDirection === 'right' ? x1 + exitStub + laneShift : x1 - exitStub - laneShift);
      let baseEnterX = snap(toDirection === 'left' ? x4 - enterStub - laneShift : x4 + enterStub + laneShift);

      if (fromDirection === 'right' && fromDevObs) {
        baseExitX = Math.max(baseExitX, snap(fromDevObs.x + fromDevObs.width + 20 + laneShift));
      } else if (fromDirection === 'left' && fromDevObs) {
        baseExitX = Math.min(baseExitX, snap(fromDevObs.x - 20 - laneShift));
      }

      if (toDirection === 'left' && toDevObs) {
        baseEnterX = Math.min(baseEnterX, snap(toDevObs.x - 20 - laneShift));
      } else if (toDirection === 'right' && toDevObs) {
        baseEnterX = Math.max(baseEnterX, snap(toDevObs.x + toDevObs.width + 20 + laneShift));
      }

      // Collect vertical corridor candidates between horizontally placed blocks
      const sortedLefts = [...new Set(allDeviceLefts)].sort((a, b) => a - b);
      const sortedRights = [...new Set(allDeviceRights)].sort((a, b) => a - b);
      const verticalCorridors: number[] = [];
      for (const r of sortedRights) {
        const nextLefts = sortedLefts.filter((l) => l >= r);
        for (const l of nextLefts) {
          const gap = l - r;
          if (gap >= 40) {
            const midX = snap((r + l) / 2);
            if (!verticalCorridors.includes(midX)) verticalCorridors.push(midX);
          }
        }
      }

      // Collect candidate exit trunks
      const exitTrunkCandidates: number[] = [baseExitX];
      for (const obs of obstacles) {
        if (obs.id === fromDeviceId) continue;
        if (baseExitX >= obs.x - 20 && baseExitX <= obs.x + obs.width + 20) {
          const clearRight = snap(obs.x + obs.width + 20 + laneShift);
          const clearLeft = snap(obs.x - 20 - laneShift);
          if (fromDirection === 'right' && clearRight > x1 + 20 && !exitTrunkCandidates.includes(clearRight)) {
            exitTrunkCandidates.push(clearRight);
          }
          if (fromDirection === 'left' && clearLeft < x1 - 20 && !exitTrunkCandidates.includes(clearLeft)) {
            exitTrunkCandidates.push(clearLeft);
          }
        }
      }
      for (const vX of verticalCorridors) {
        if (fromDirection === 'right' && vX >= x1 + 20 && !exitTrunkCandidates.includes(vX)) {
          exitTrunkCandidates.push(vX);
        } else if (fromDirection === 'left' && vX <= x1 - 20 && !exitTrunkCandidates.includes(vX)) {
          exitTrunkCandidates.push(vX);
        }
      }
      if (fromDirection === 'right') {
        const outerRight = snap(rightLimit + 40 + laneShift);
        if (!exitTrunkCandidates.includes(outerRight)) exitTrunkCandidates.push(outerRight);
      } else {
        const outerLeft = snap(leftLimit - 40 - laneShift);
        if (!exitTrunkCandidates.includes(outerLeft)) exitTrunkCandidates.push(outerLeft);
      }

      // Collect candidate enter trunks
      const enterTrunkCandidates: number[] = [baseEnterX];
      for (const obs of obstacles) {
        if (obs.id === toDeviceId) continue;
        if (baseEnterX >= obs.x - 20 && baseEnterX <= obs.x + obs.width + 20) {
          const clearLeft = snap(obs.x - 20 - laneShift);
          const clearRight = snap(obs.x + obs.width + 20 + laneShift);
          if (toDirection === 'left' && clearLeft < x4 - 20 && !enterTrunkCandidates.includes(clearLeft)) {
            enterTrunkCandidates.push(clearLeft);
          }
          if (toDirection === 'right' && clearRight > x4 + 20 && !enterTrunkCandidates.includes(clearRight)) {
            enterTrunkCandidates.push(clearRight);
          }
        }
      }
      for (const vX of verticalCorridors) {
        if (toDirection === 'left' && vX <= x4 - 20 && !enterTrunkCandidates.includes(vX)) {
          enterTrunkCandidates.push(vX);
        } else if (toDirection === 'right' && vX >= x4 + 20 && !enterTrunkCandidates.includes(vX)) {
          enterTrunkCandidates.push(vX);
        }
      }
      if (toDirection === 'left') {
        const outerLeft = snap(leftLimit - 40 - laneShift);
        if (!enterTrunkCandidates.includes(outerLeft)) enterTrunkCandidates.push(outerLeft);
      } else {
        const outerRight = snap(rightLimit + 40 + laneShift);
        if (!enterTrunkCandidates.includes(outerRight)) enterTrunkCandidates.push(outerRight);
      }

      // Collect candidate horizontal corridors
      const corridorYCandidates: number[] = [];

      // 1. TOP PRIORITY: Existing like-cable horizontal corridors so like cables travel bundled on the same horizontal!
      const likeCorridors = findLikeHorizontalBypassAffinities(
        Math.min(x1, x4),
        Math.max(x1, x4),
        signalCategory,
        fromDeviceId,
        toDeviceId,
        existingSegments
      );
      for (const y of likeCorridors) {
        if (!corridorYCandidates.includes(y)) corridorYCandidates.push(y);
      }

      // 2. Inter-device horizontal gaps between vertically stacked blocks
      const sortedTops = [...new Set(allDeviceTops)].sort((a, b) => a - b);
      const sortedBottoms = [...new Set(allDeviceBottoms)].sort((a, b) => a - b);
      for (const b of sortedBottoms) {
        // Find next device top above or equal to b
        const nextTops = sortedTops.filter((t) => t >= b);
        for (const t of nextTops) {
          const gap = t - b;
          if (gap >= 20) {
            const midGap = snap((b + t) / 2);
            if (!corridorYCandidates.includes(midGap)) corridorYCandidates.push(midGap);
          }
        }
      }

      // Order gap candidates towards destination flow
      if (y4 > y1) {
        // Destination is below: sort corridor candidates ascending from y1 towards y4 and below
        corridorYCandidates.sort((a, b) => {
          const aLike = likeCorridors.includes(a);
          const bLike = likeCorridors.includes(b);
          if (aLike && !bLike) return -1;
          if (!aLike && bLike) return 1;
          const aBetween = a >= y1 - 20 && a <= y4 + 40;
          const bBetween = b >= y1 - 20 && b <= y4 + 40;
          if (aBetween && !bBetween) return -1;
          if (!aBetween && bBetween) return 1;
          return a - b;
        });
      } else {
        // Destination is above: sort corridor candidates descending from y1 towards y4 and above
        corridorYCandidates.sort((a, b) => {
          const aLike = likeCorridors.includes(a);
          const bLike = likeCorridors.includes(b);
          if (aLike && !bLike) return -1;
          if (!aLike && bLike) return 1;
          const aBetween = a <= y1 + 20 && a >= y4 - 40;
          const bBetween = b <= y1 + 20 && b >= y4 - 40;
          if (aBetween && !bBetween) return -1;
          if (!aBetween && bBetween) return 1;
          return b - a;
        });
      }

      // Add outer perimeter corridors clamped strictly inside the 0.75" PDF printable margin
      const clampedOuterLeft = clampToGridBounds(leftLimit - 40 - Math.min(laneShift, 80), bounds.minX, bounds.maxX);
      const clampedOuterRight = clampToGridBounds(rightLimit + 40 + Math.min(laneShift, 80), bounds.minX, bounds.maxX);
      if (fromDirection === 'right') {
        if (!exitTrunkCandidates.includes(clampedOuterRight)) exitTrunkCandidates.push(clampedOuterRight);
      } else {
        if (!exitTrunkCandidates.includes(clampedOuterLeft)) exitTrunkCandidates.push(clampedOuterLeft);
      }
      if (toDirection === 'left') {
        if (!enterTrunkCandidates.includes(clampedOuterLeft)) enterTrunkCandidates.push(clampedOuterLeft);
      } else {
        if (!enterTrunkCandidates.includes(clampedOuterRight)) enterTrunkCandidates.push(clampedOuterRight);
      }

      // Filter exit/enter trunk candidates to stay strictly inside the 0.75" PDF printable margin
      const safeExitTrunks = exitTrunkCandidates
        .map((x) => clampToGridBounds(x, bounds.minX, bounds.maxX))
        .filter((v, idx, arr) => arr.indexOf(v) === idx);
      const safeEnterTrunks = enterTrunkCandidates
        .map((x) => clampToGridBounds(x, bounds.minX, bounds.maxX))
        .filter((v, idx, arr) => arr.indexOf(v) === idx);

      // Provide adjacent inner-margin vertical lanes if unlike cables or zones occupy the primary outer lane
      for (const baseX of [...safeExitTrunks.slice(0, 2)]) {
        for (const step of [20, -20, 40, -40]) {
          const altX = clampToGridBounds(baseX + step, bounds.minX, bounds.maxX);
          if (!safeExitTrunks.includes(altX)) safeExitTrunks.push(altX);
        }
      }
      for (const baseX of [...safeEnterTrunks.slice(0, 2)]) {
        for (const step of [20, -20, 40, -40]) {
          const altX = clampToGridBounds(baseX + step, bounds.minX, bounds.maxX);
          if (!safeEnterTrunks.includes(altX)) safeEnterTrunks.push(altX);
        }
      }

      // Provide compact local lanes just past the label stub so nearby wrap-around cables stay tight
      for (const offset of [0, 20, 40, 60]) {
        const localExit = clampToGridBounds(
          fromDirection === 'right' ? x1 + exitStub + offset : x1 - exitStub - offset,
          bounds.minX,
          bounds.maxX
        );
        const localEnter = clampToGridBounds(
          toDirection === 'left' ? x4 - enterStub - offset : x4 + enterStub + offset,
          bounds.minX,
          bounds.maxX
        );
        if (!safeExitTrunks.includes(localExit)) safeExitTrunks.push(localExit);
        if (!safeEnterTrunks.includes(localEnter)) safeEnterTrunks.push(localEnter);
      }

      // Add explicit outer, endpoint-zone, and inter-zone vertical corridors so wrap-around cables route outside zones
      if (zones.length > 0) {
        const minZoneLeft = Math.min(...zones.map((z) => z.x));
        const maxZoneRight = Math.max(...zones.map((z) => z.x + z.width));
        const fromZone = fromDeviceId
          ? zones.find((z) => z.memberDeviceIds?.includes(fromDeviceId))
          : undefined;
        const toZone = toDeviceId
          ? zones.find((z) => z.memberDeviceIds?.includes(toDeviceId))
          : undefined;
        for (const offset of [20, 40, 60, 80, 100]) {
          const zLeftLane = clampToGridBounds(minZoneLeft - offset, bounds.minX, bounds.maxX);
          const zRightLane = clampToGridBounds(maxZoneRight + offset, bounds.minX, bounds.maxX);
          if (!safeExitTrunks.includes(zRightLane) && fromDirection === 'right') safeExitTrunks.push(zRightLane);
          if (!safeExitTrunks.includes(zLeftLane) && fromDirection === 'left') safeExitTrunks.push(zLeftLane);
          if (!safeEnterTrunks.includes(zLeftLane) && toDirection === 'left') safeEnterTrunks.push(zLeftLane);
          if (!safeEnterTrunks.includes(zRightLane) && toDirection === 'right') safeEnterTrunks.push(zRightLane);
          if (fromZone) {
            const fLane = clampToGridBounds(
              fromDirection === 'right' ? fromZone.x + fromZone.width + offset : fromZone.x - offset,
              bounds.minX,
              bounds.maxX
            );
            if (!safeExitTrunks.includes(fLane)) safeExitTrunks.push(fLane);
          }
          if (toZone) {
            const tLane = clampToGridBounds(
              toDirection === 'left' ? toZone.x - offset : toZone.x + toZone.width + offset,
              bounds.minX,
              bounds.maxX
            );
            if (!safeEnterTrunks.includes(tLane)) safeEnterTrunks.push(tLane);
          }
        }
        // Inter-zone vertical gaps (strictly respect exit/enter port directions!)
        const zRights = [...new Set(zones.map((z) => snap(z.x + z.width)))].sort((a, b) => a - b);
        const zLefts = [...new Set(zones.map((z) => snap(z.x)))].sort((a, b) => a - b);
        for (const zr of zRights) {
          for (const zl of zLefts) {
            if (zl - zr >= 40) {
              const midZ = clampToGridBounds((zr + zl) / 2, bounds.minX, bounds.maxX);
              if (
                ((fromDirection === 'right' && midZ >= x1 + 20) ||
                  (fromDirection === 'left' && midZ <= x1 - 20)) &&
                !safeExitTrunks.includes(midZ)
              ) {
                safeExitTrunks.push(midZ);
              }
              if (
                ((toDirection === 'left' && midZ <= x4 - 20) ||
                  (toDirection === 'right' && midZ >= x4 + 20)) &&
                !safeEnterTrunks.includes(midZ)
              ) {
                safeEnterTrunks.push(midZ);
              }
            }
          }
        }
      }

      // Preserve minimum label-badge stub clearance on Case 2 exit/enter bends whenever clear candidates exist
      const stubSafeExits = safeExitTrunks.filter((x) =>
        fromDirection === 'right' ? x >= x1 + exitStub : x <= x1 - exitStub
      );
      const stubSafeEnters = safeEnterTrunks.filter((x) =>
        toDirection === 'left' ? x <= x4 - enterStub : x >= x4 + enterStub
      );
      const finalExitTrunks = stubSafeExits.length > 0 ? stubSafeExits : safeExitTrunks;
      const finalEnterTrunks = stubSafeEnters.length > 0 ? stubSafeEnters : safeEnterTrunks;

      // Add outer horizontal perimeter corridors clamped strictly inside the 0.75" PDF printable margin
      const cappedBypassShift = Math.min(100, 40 + laneShift);
      const rawBypassYBottom = clampToGridBounds(bottomLimit + cappedBypassShift, bounds.minY, bounds.maxY);
      const rawBypassYTop = clampToGridBounds(topLimit - cappedBypassShift, bounds.minY, bounds.maxY);
      if (y4 >= y1) {
        if (!corridorYCandidates.includes(rawBypassYBottom)) corridorYCandidates.push(rawBypassYBottom);
        if (!corridorYCandidates.includes(rawBypassYTop)) corridorYCandidates.push(rawBypassYTop);
      } else {
        if (!corridorYCandidates.includes(rawBypassYTop)) corridorYCandidates.push(rawBypassYTop);
        if (!corridorYCandidates.includes(rawBypassYBottom)) corridorYCandidates.push(rawBypassYBottom);
      }

      // Clamp all horizontal corridor candidates inside printable margin and add adjacent unlike-avoiding lanes
      const safeCorridorYs = corridorYCandidates
        .map((y) => clampToGridBounds(y, bounds.minY, bounds.maxY))
        .filter((v, idx, arr) => arr.indexOf(v) === idx);
      // Local horizontal wrap-around lanes directly above/below the source and destination devices
      for (const devObs of [fromDevObs, toDevObs]) {
        if (!devObs) continue;
        for (const offset of [20, 40, 60]) {
          const aboveDev = clampToGridBounds(snap(devObs.y) - offset, bounds.minY, bounds.maxY);
          const belowDev = clampToGridBounds(snap(devObs.y + devObs.height) + offset, bounds.minY, bounds.maxY);
          if (!safeCorridorYs.includes(aboveDev)) safeCorridorYs.push(aboveDev);
          if (!safeCorridorYs.includes(belowDev)) safeCorridorYs.push(belowDev);
        }
      }
      for (const baseY of [rawBypassYTop, rawBypassYBottom]) {
        for (const step of [20, -20, 40, -40]) {
          const altY = clampToGridBounds(baseY + step, bounds.minY, bounds.maxY);
          if (!safeCorridorYs.includes(altY)) safeCorridorYs.push(altY);
        }
      }

      // Add explicit perimeter lanes clear of all Location Boundary Zones & their top header tabs
      if (zones.length > 0) {
        const minZoneTop = Math.min(...zones.map((z) => z.y - ZONE_HEADER_CLEARANCE));
        const maxZoneBottom = Math.max(...zones.map((z) => z.y + z.height));
        for (const offset of [20, 40, 60, 80, 100]) {
          const aboveZoneY = clampToGridBounds(minZoneTop - offset, bounds.minY, bounds.maxY);
          const belowZoneY = clampToGridBounds(maxZoneBottom + offset, bounds.minY, bounds.maxY);
          if (!safeCorridorYs.includes(aboveZoneY)) safeCorridorYs.push(aboveZoneY);
          if (!safeCorridorYs.includes(belowZoneY)) safeCorridorYs.push(belowZoneY);
        }
        // Per-zone clearance lanes allow wrap-around cables to tuck cleanly beneath/above flush-edge zones
        for (const z of zones) {
          for (const offset of [20, 40]) {
            const zAbove = clampToGridBounds(z.y - ZONE_HEADER_CLEARANCE - offset, bounds.minY, bounds.maxY);
            const zBelow = clampToGridBounds(z.y + z.height + offset, bounds.minY, bounds.maxY);
            if (!safeCorridorYs.includes(zAbove)) safeCorridorYs.push(zAbove);
            if (!safeCorridorYs.includes(zBelow)) safeCorridorYs.push(zBelow);
          }
        }
        // Always offer the inner sheet margin lanes (y = 80, 100, ... and bottom) as escape corridors
        for (const step of [0, 20, 40, 60, 80]) {
          const topMarginLane = clampToGridBounds(bounds.minY + step, bounds.minY, bounds.maxY);
          const botMarginLane = clampToGridBounds(bounds.maxY - step, bounds.minY, bounds.maxY);
          if (!safeCorridorYs.includes(topMarginLane)) safeCorridorYs.push(topMarginLane);
          if (!safeCorridorYs.includes(botMarginLane)) safeCorridorYs.push(botMarginLane);
        }
      }

      // Generate and evaluate candidate paths
      interface CandidatePath {
        points: Point[];
        collides: boolean;
        outOfBounds: boolean;
        zonePenalty: number;
        unlikeOverlap: number;
        hops: number;
        length: number;
        hasLikeHorizontal: boolean;
      }
      const candidates: CandidatePath[] = [];

      for (const cY of safeCorridorYs) {
        for (const eX of finalExitTrunks) {
          for (const entX of finalEnterTrunks) {
            const pts = [
              { x: x1, y: y1 },
              { x: eX, y: y1 },
              { x: eX, y: cY },
              { x: entX, y: cY },
              { x: entX, y: y4 },
              { x: x4, y: y4 },
            ];

            const collides = pathCollidesWithAnyDevice(pts, obstacles, fromDeviceId, toDeviceId);
            const outOfBounds = !isPathWithinBounds(pts, bounds);
            const zonePenalty = computeZoneOverlapPenalty(pts, zones, fromDeviceId, toDeviceId);
            const unlikeOverlap = countUnlikeCollinearOverlap(pts, existingSegments, signalCategory);
            const hops = countPathHops(pts, existingSegments);
            let len = 0;
            for (let i = 0; i < pts.length - 1; i++) {
              len += Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
            }

            candidates.push({
              points: pts,
              collides,
              outOfBounds,
              zonePenalty,
              unlikeOverlap,
              hops,
              length: len,
              hasLikeHorizontal: likeCorridors.includes(cY),
            });
          }
        }
      }

      candidates.sort((a, b) => {
        // 1. Must NOT collide with any device
        if (a.collides !== b.collides) return a.collides ? 1 : -1;
        // 2. Must stay strictly inside the 0.75" PDF printable margin
        if (a.outOfBounds !== b.outOfBounds) return a.outOfBounds ? 1 : -1;
        // 3. Avoid crossing through / along Location Boundary Zones & their header tabs
        if (a.zonePenalty !== b.zonePenalty) return a.zonePenalty - b.zonePenalty;
        // 4. STRICT RULE: Only like cables overlap (zero unlike-category collinear overlap)
        if (a.unlikeOverlap !== b.unlikeOverlap) return a.unlikeOverlap - b.unlikeOverlap;
        // 5. Prefer existing like-cable horizontal corridor (bundle like cables together)
        if (a.hasLikeHorizontal !== b.hasLikeHorizontal) return a.hasLikeHorizontal ? -1 : 1;
        // 6. Minimal hops over other cables
        if (a.hops !== b.hops) return a.hops - b.hops;
        // 7. Shorter clean path length
        return a.length - b.length;
      });

      const safeFallbackExitX = clampToGridBounds(baseExitX, bounds.minX, bounds.maxX);
      const safeFallbackEnterX = clampToGridBounds(baseEnterX, bounds.minX, bounds.maxX);
      points = candidates[0]?.points || [
        { x: x1, y: y1 },
        { x: safeFallbackExitX, y: y1 },
        { x: safeFallbackExitX, y: rawBypassYBottom },
        { x: safeFallbackEnterX, y: rawBypassYBottom },
        { x: safeFallbackEnterX, y: y4 },
        { x: x4, y: y4 },
      ];
    }
  }

  // Simplify collinear points along the grid
  const simplified: Point[] = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const prev = simplified[simplified.length - 1];
    const curr = points[i];
    const next = points[i + 1];

    const isCollinearX = Math.abs(prev.x - curr.x) < 0.1 && Math.abs(curr.x - next.x) < 0.1;
    const isCollinearY = Math.abs(prev.y - curr.y) < 0.1 && Math.abs(curr.y - next.y) < 0.1;

    if (!isCollinearX && !isCollinearY) {
      simplified.push(curr);
    }
  }
  simplified.push(points[points.length - 1]);

  // Construct SVG path (clean orthogonal CAD path)
  let d = `M ${simplified[0].x} ${simplified[0].y}`;
  for (let i = 1; i < simplified.length - 1; i++) {
    const prev = simplified[i - 1];
    const curr = simplified[i];
    const next = simplified[i + 1];

    const v1 = { x: curr.x - prev.x, y: curr.y - prev.y };
    const v2 = { x: next.x - curr.x, y: next.y - curr.y };

    const len1 = Math.hypot(v1.x, v1.y);
    const len2 = Math.hypot(v2.x, v2.y);

    const actualRadius = Math.min(radius, len1 / 2, len2 / 2);

    if (actualRadius > 1) {
      const u1 = { x: v1.x / len1, y: v1.y / len1 };
      const u2 = { x: v2.x / len2, y: v2.y / len2 };

      const cornerStart = {
        x: curr.x - u1.x * actualRadius,
        y: curr.y - u1.y * actualRadius,
      };
      const cornerEnd = {
        x: curr.x + u2.x * actualRadius,
        y: curr.y + u2.y * actualRadius,
      };

      d += ` L ${cornerStart.x} ${cornerStart.y} Q ${curr.x} ${curr.y} ${cornerEnd.x} ${cornerEnd.y}`;
    } else {
      d += ` L ${curr.x} ${curr.y}`;
    }
  }

  const last = simplified[simplified.length - 1];
  d += ` L ${last.x} ${last.y}`;

  // Place midpoint along the longest horizontal segment so label badges sit cleanly on straight horizontal wire
  let longestHIdx = 0;
  let maxHLen = -1;
  for (let i = 0; i < simplified.length - 1; i++) {
    if (Math.abs(simplified[i].y - simplified[i + 1].y) < 0.1) {
      const len = Math.abs(simplified[i + 1].x - simplified[i].x);
      if (len > maxHLen) {
        maxHLen = len;
        longestHIdx = i;
      }
    }
  }

  const midPoint = maxHLen > 0
    ? {
        x: snap((simplified[longestHIdx].x + simplified[longestHIdx + 1].x) / 2),
        y: simplified[longestHIdx].y,
      }
    : {
        x: snap((simplified[0].x + simplified[simplified.length - 1].x) / 2),
        y: snap((simplified[0].y + simplified[simplified.length - 1].y) / 2),
      };

  let totalPx = 0;
  for (let i = 1; i < simplified.length; i++) {
    totalPx += Math.hypot(simplified[i].x - simplified[i - 1].x, simplified[i].y - simplified[i - 1].y);
  }
  const lengthEstimate = Math.max(1.5, Math.round((totalPx / 35) * 10) / 10);

  return { pathD: d, midPoint, points: simplified, lengthEstimate };
}

export interface VerticalSegment {
  cableId: string;
  x: number;
  yMin: number;
  yMax: number;
}

export function extractVerticalSegments(cableId: string, points: Point[]): VerticalSegment[] {
  const segments: VerticalSegment[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const ptA = points[i];
    const ptB = points[i + 1];
    if (Math.abs(ptA.x - ptB.x) < 0.1 && Math.abs(ptA.y - ptB.y) >= 6) {
      segments.push({
        cableId,
        x: ptA.x,
        yMin: Math.min(ptA.y, ptB.y),
        yMax: Math.max(ptA.y, ptB.y),
      });
    }
  }
  return segments;
}

export type OrthogonalPathPrimitive =
  | { type: 'line'; from: Point; to: Point }
  | {
      type: 'arc';
      center: Point;
      radius: number;
      from: Point;
      to: Point;
      isLtoR: boolean;
    };

/**
 * Finds all x-coordinates where a horizontal segment crosses another cable's
 * vertical segment, respecting corner margins and minimum arc spacing.
 */
export function findHorizontalJumpCrossings(
  ptA: Point,
  ptB: Point,
  allVerticalSegments: VerticalSegment[],
  currentCableId: string,
  arcRadius = 5
): number[] {
  if (Math.abs(ptA.y - ptB.y) >= 0.1) return [];

  const y = ptA.y;
  const minX = Math.min(ptA.x, ptB.x);
  const maxX = Math.max(ptA.x, ptB.x);
  const isLtoR = ptA.x < ptB.x;

  const crossings: number[] = [];
  for (const v of allVerticalSegments) {
    if (v.cableId === currentCableId) continue;
    // Require strict crossing margin away from endpoints and corners
    if (v.x > minX + 8 && v.x < maxX - 8 && y > v.yMin + 8 && y < v.yMax - 8) {
      crossings.push(v.x);
    }
  }

  if (isLtoR) {
    crossings.sort((a, b) => a - b);
  } else {
    crossings.sort((a, b) => b - a);
  }

  const cleanCrossings: number[] = [];
  for (const cx of crossings) {
    if (cleanCrossings.length === 0) {
      cleanCrossings.push(cx);
    } else {
      const prevCx = cleanCrossings[cleanCrossings.length - 1];
      if (Math.abs(cx - prevCx) >= arcRadius * 2 + 2) {
        cleanCrossings.push(cx);
      }
    }
  }

  return cleanCrossings;
}

/**
 * Decomposes an orthogonal polyline into line segments and upward semicircular
 * jump-arc primitives at every horizontal-over-vertical cable crossover.
 * Used for exact vector rendering parity between SVG (Canvas) and PDF export.
 */
export function buildOrthogonalHopPrimitives(
  points: Point[],
  allVerticalSegments: VerticalSegment[],
  currentCableId: string,
  arcRadius = 5
): OrthogonalPathPrimitive[] {
  if (!points || points.length < 2) return [];

  const primitives: OrthogonalPathPrimitive[] = [];

  for (let i = 0; i < points.length - 1; i++) {
    const ptA = points[i];
    const ptB = points[i + 1];
    const isHorizontal = Math.abs(ptA.y - ptB.y) < 0.1;

    if (!isHorizontal) {
      primitives.push({ type: 'line', from: ptA, to: ptB });
      continue;
    }

    const y = ptA.y;
    const isLtoR = ptA.x < ptB.x;
    const cleanCrossings = findHorizontalJumpCrossings(
      ptA,
      ptB,
      allVerticalSegments,
      currentCableId,
      arcRadius
    );

    let cursor: Point = ptA;
    for (const cx of cleanCrossings) {
      const arcStart: Point = { x: isLtoR ? cx - arcRadius : cx + arcRadius, y };
      const arcEnd: Point = { x: isLtoR ? cx + arcRadius : cx - arcRadius, y };

      if (Math.hypot(arcStart.x - cursor.x, arcStart.y - cursor.y) > 0.01) {
        primitives.push({ type: 'line', from: cursor, to: arcStart });
      }
      primitives.push({
        type: 'arc',
        center: { x: cx, y },
        radius: arcRadius,
        from: arcStart,
        to: arcEnd,
        isLtoR,
      });
      cursor = arcEnd;
    }

    if (Math.hypot(ptB.x - cursor.x, ptB.y - cursor.y) > 0.01) {
      primitives.push({ type: 'line', from: cursor, to: ptB });
    }
  }

  return primitives;
}

/**
 * Builds an SVG path string from orthogonal points, inserting a small jumper arc (radius R = 5px)
 * whenever a horizontal segment crosses a vertical segment of another cable.
 */
export function buildPathWithJumpArcs(
  points: Point[],
  allVerticalSegments: VerticalSegment[],
  currentCableId: string,
  arcRadius = 5
): string {
  if (!points || points.length < 2) return '';

  let d = `M ${points[0].x} ${points[0].y}`;
  const primitives = buildOrthogonalHopPrimitives(
    points,
    allVerticalSegments,
    currentCableId,
    arcRadius
  );

  for (const prim of primitives) {
    if (prim.type === 'line') {
      d += ` L ${prim.to.x} ${prim.to.y}`;
    } else {
      // Upward semicircle jumper in SVG Y-down coordinates (sweep 0 for L->R, 1 for R->L)
      const sweep = prim.isLtoR ? 0 : 1;
      d += ` A ${prim.radius} ${prim.radius} 0 0 ${sweep} ${prim.to.x} ${prim.to.y}`;
    }
  }

  return d;
}

export function generateOrthogonalPath(
  p1: Point,
  p2: Point,
  fromDirection: 'left' | 'right' = 'right',
  toDirection: 'left' | 'right' = 'left',
  radius = 0
): { pathD: string; midPoint: Point; lengthEstimate: number } {
  return generateSmartOrthogonalPath(p1, p2, {
    fromDirection,
    toDirection,
    radius,
  });
}

export function generateCurvedPath(
  p1: Point,
  p2: Point,
  laneOffset = 0
): {
  pathD: string;
  midPoint: Point;
  lengthEstimate: number;
} {
  // Straight stubs of 100px before curving
  const s1x = p1.x + 100;
  const s2x = p2.x - 100;

  const dx = Math.abs(s2x - s1x);
  const offset = Math.max(40, dx * 0.45);

  const c1x = s1x + offset + laneOffset;
  const c1y = p1.y + laneOffset * 0.5;
  const c2x = s2x - offset + laneOffset;
  const c2y = p2.y + laneOffset * 0.5;

  const pathD = `M ${p1.x} ${p1.y} L ${s1x} ${p1.y} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${s2x} ${p2.y} L ${p2.x} ${p2.y}`;
  const midPoint = {
    x: snap((p1.x + p2.x) / 2),
    y: snap((p1.y + p2.y) / 2),
  };

  const straightDist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
  const lengthEstimate = Math.max(1.5, Math.round(((straightDist * 1.15) / 35) * 10) / 10);

  return { pathD, midPoint, lengthEstimate };
}

/**
 * Samples the exact curved cable path (100px straight stubs + cubic Bezier)
 * into polyline points for PDF vector rendering and hit/symbol projection parity.
 */
export function sampleCurvedPathPoints(
  p1: Point,
  p2: Point,
  laneOffset = 0,
  steps = 20
): Point[] {
  const s1x = p1.x + 100;
  const s2x = p2.x - 100;
  const dx = Math.abs(s2x - s1x);
  const offset = Math.max(40, dx * 0.45);

  const c1x = s1x + offset + laneOffset;
  const c1y = p1.y + laneOffset * 0.5;
  const c2x = s2x - offset + laneOffset;
  const c2y = p2.y + laneOffset * 0.5;

  const pts: Point[] = [p1, { x: s1x, y: p1.y }];
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    const bx =
      mt * mt * mt * s1x +
      3 * mt * mt * t * c1x +
      3 * mt * t * t * c2x +
      t * t * t * s2x;
    const by =
      mt * mt * mt * p1.y +
      3 * mt * mt * t * c1y +
      3 * mt * t * t * c2y +
      t * t * t * p2.y;
    pts.push({ x: bx, y: by });
  }
  pts.push(p2);
  return pts;
}

export function generateDirectPath(
  p1: Point,
  p2: Point
): {
  pathD: string;
  midPoint: Point;
  lengthEstimate: number;
} {
  const pathD = `M ${p1.x} ${p1.y} L ${p2.x} ${p2.y}`;
  const midPoint = {
    x: snap((p1.x + p2.x) / 2),
    y: snap((p1.y + p2.y) / 2),
  };
  const straightDist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
  const lengthEstimate = Math.max(1.5, Math.round((straightDist / 35) * 10) / 10);

  return { pathD, midPoint, lengthEstimate };
}

export interface SheetCableRouteEntry {
  pathResult: { pathD: string; midPoint: Point; points?: Point[]; lengthEstimate: number };
  p1: Point;
  p2: Point;
  points: Point[];
  laneOffset: number;
  fromDirection: 'left' | 'right';
  toDirection: 'left' | 'right';
}

export interface SheetCableRoutingResult {
  cableRouteMap: Map<string, SheetCableRouteEntry>;
  allVerticalSegments: VerticalSegment[];
  allRoutedSegments: RoutedSegment[];
}

/**
 * Shared two-pass sheet cable routing engine used by BOTH the interactive
 * workspace Canvas and the PDF exporter so routes and crossover jump arcs
 * are guaranteed 100% identical.
 */
export function computeSheetCableRoutes(
  cables: CableConnection[],
  obstacles: ObstacleBox[],
  getPortCoordinates: (deviceId: string, portId: string, isOutput: boolean) => Point | null,
  getPortSide?: (deviceId: string, portId: string) => 'left' | 'right' | null,
  zones: ZoneObstacleBox[] = [],
  bounds: { minX: number; minY: number; maxX: number; maxY: number } = WORKSPACE_SAFE_BOUNDS
): SheetCableRoutingResult {
  const routeMap = new Map<string, SheetCableRouteEntry>();
  const vSegs: VerticalSegment[] = [];
  let routedSegs: RoutedSegment[] = [];

  // Track cables leaving from the same device and same device-pair to guarantee non-overlapping parallel lanes
  const devOutCounts = new Map<string, number>();
  const pairCounts = new Map<string, number>();

  cables.forEach((cable) => {
    const p1 = getPortCoordinates(cable.fromDeviceId, cable.fromPortId, true);
    const p2 = getPortCoordinates(cable.toDeviceId, cable.toPortId, false);
    if (!p1 || !p2) return;

    const fromDirection: 'left' | 'right' =
      getPortSide?.(cable.fromDeviceId, cable.fromPortId) ?? 'right';
    const toDirection: 'left' | 'right' =
      getPortSide?.(cable.toDeviceId, cable.toPortId) ?? 'left';

    const lineStyle = cable.lineStyle || 'orthogonal';
    const stubLength = getCableStubLength(cable.cableIdTag);

    // 1. Category base offset (different signal categories route in separated parallel corridors)
    const catBase = CATEGORY_LANE_OFFSETS[cable.signalCategory] ?? 0;

    // 2. Intra-device / port-level sub-lane offset (only separate cables traveling in the same vertical direction)
    const vDir = p2.y < p1.y - 10 ? 'up' : p2.y > p1.y + 10 ? 'down' : 'flat';
    const devDirKey = `${cable.fromDeviceId}-${vDir}`;
    const outIdx = devOutCounts.get(devDirKey) || 0;
    devOutCounts.set(devDirKey, outIdx + 1);

    const pairKey = `${cable.fromDeviceId}->${cable.toDeviceId}`;
    const pairIdx = pairCounts.get(pairKey) || 0;
    pairCounts.set(pairKey, pairIdx + 1);

    const subOffset = (outIdx + pairIdx) * 20;
    const laneOffset = catBase >= 0 ? catBase + subOffset : catBase - subOffset;
    // For orthogonal routing, keep lane offset keyed strictly by signal category so like cables
    // share/bundle smoothly while distinct cable types remain cleanly separated inside the margin.
    const orthoLaneOffset = catBase;

    let pathResult: { pathD: string; midPoint: Point; points?: Point[]; lengthEstimate: number };

    if (lineStyle === 'orthogonal') {
      pathResult = generateSmartOrthogonalPath(p1, p2, {
        obstacles,
        zones,
        fromDeviceId: cable.fromDeviceId,
        toDeviceId: cable.toDeviceId,
        laneOffset: orthoLaneOffset,
        signalCategory: cable.signalCategory,
        waypoints: cable.waypoints,
        radius: 0,
        fromDirection,
        toDirection,
        stubLength,
        existingSegments: routedSegs,
        bounds,
      });
    } else if (lineStyle === 'curved') {
      pathResult = generateCurvedPath(p1, p2, laneOffset);
    } else if (lineStyle === 'wireless') {
      const p1StubX = fromDirection === 'right' ? p1.x + 20 : p1.x - 20;
      const p2StubX = toDirection === 'left' ? p2.x - 20 : p2.x + 20;
      pathResult = {
        pathD: `M ${p1.x} ${p1.y} L ${p1StubX} ${p1.y} M ${p2StubX} ${p2.y} L ${p2.x} ${p2.y}`,
        midPoint: { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 },
        points: [p1, { x: p1StubX, y: p1.y }, { x: p2StubX, y: p2.y }, p2],
        lengthEstimate: 0,
      };
    } else {
      pathResult = generateDirectPath(p1, p2);
    }

    const points = pathResult.points || [p1, p2];
    routeMap.set(cable.id, {
      pathResult,
      p1,
      p2,
      points,
      laneOffset,
      fromDirection,
      toDirection,
    });

    if (lineStyle === 'orthogonal' && points.length >= 2) {
      vSegs.push(...extractVerticalSegments(cable.id, points));
      routedSegs.push(
        ...extractRoutedSegments(
          cable.id,
          cable.signalCategory,
          points,
          cable.fromDeviceId,
          cable.toDeviceId
        )
      );
    }
  });

  // Pass 2: Minimal Hops, Margin, Zone, and Unlike-Overlap Refinement
  if (cables.length > 1) {
    cables.forEach((cable) => {
      const lineStyle = cable.lineStyle || 'orthogonal';
      if (lineStyle !== 'orthogonal') return;
      if (cable.waypoints && cable.waypoints.length > 0) return;

      const p1 = getPortCoordinates(cable.fromDeviceId, cable.fromPortId, true);
      const p2 = getPortCoordinates(cable.toDeviceId, cable.toPortId, false);
      if (!p1 || !p2) return;

      const currentEntry = routeMap.get(cable.id);
      if (!currentEntry) return;

      const otherSegments = routedSegs.filter((s) => s.cableId !== cable.id);
      const currentHops = countPathHops(currentEntry.points, otherSegments);
      const currentZonePen = computeZoneOverlapPenalty(
        currentEntry.points,
        zones,
        cable.fromDeviceId,
        cable.toDeviceId
      );
      const currentInBounds = isPathWithinBounds(currentEntry.points, bounds);
      const currentUnlike = countUnlikeCollinearOverlap(
        currentEntry.points,
        otherSegments,
        cable.signalCategory
      );

      if (currentHops === 0 && currentZonePen === 0 && currentInBounds && currentUnlike === 0) {
        return;
      }

      const stubLength = getCableStubLength(cable.cableIdTag);
      const catBase = CATEGORY_LANE_OFFSETS[cable.signalCategory] ?? 0;
      const orthoLaneOffset = catBase;

      const refinedResult = generateSmartOrthogonalPath(p1, p2, {
        obstacles,
        zones,
        fromDeviceId: cable.fromDeviceId,
        toDeviceId: cable.toDeviceId,
        laneOffset: orthoLaneOffset,
        signalCategory: cable.signalCategory,
        waypoints: cable.waypoints,
        radius: 0,
        fromDirection: currentEntry.fromDirection,
        toDirection: currentEntry.toDirection,
        stubLength,
        existingSegments: otherSegments,
        bounds,
      });

      const refinedPoints = refinedResult.points || [p1, p2];
      const refinedHops = countPathHops(refinedPoints, otherSegments);
      const refinedUnlike = countUnlikeCollinearOverlap(
        refinedPoints,
        otherSegments,
        cable.signalCategory
      );
      const refinedZonePen = computeZoneOverlapPenalty(
        refinedPoints,
        zones,
        cable.fromDeviceId,
        cable.toDeviceId
      );
      const refinedInBounds = isPathWithinBounds(refinedPoints, bounds);

      const improvesBounds = !currentInBounds && refinedInBounds;
      const improvesZones = refinedInBounds && refinedZonePen < currentZonePen;
      const improvesUnlike =
        refinedInBounds && refinedZonePen <= currentZonePen && refinedUnlike < currentUnlike;
      const improvesHops =
        refinedInBounds &&
        refinedZonePen <= currentZonePen &&
        refinedUnlike <= currentUnlike &&
        refinedHops < currentHops;

      if (improvesBounds || improvesZones || improvesUnlike || improvesHops) {
        routeMap.set(cable.id, {
          pathResult: refinedResult,
          p1,
          p2,
          points: refinedPoints,
          laneOffset: currentEntry.laneOffset,
          fromDirection: currentEntry.fromDirection,
          toDirection: currentEntry.toDirection,
        });
        routedSegs = [
          ...otherSegments,
          ...extractRoutedSegments(
            cable.id,
            cable.signalCategory,
            refinedPoints,
            cable.fromDeviceId,
            cable.toDeviceId
          ),
        ];
      }
    });
  }

  // Rebuild final vertical segments from finalized routes to ensure jump arcs match perfectly
  const finalVSegs: VerticalSegment[] = [];
  routeMap.forEach((entry, cableId) => {
    const c = cables.find((cb) => cb.id === cableId);
    const lineStyle = c?.lineStyle || 'orthogonal';
    if (c && lineStyle === 'orthogonal' && entry.points.length >= 2) {
      finalVSegs.push(...extractVerticalSegments(cableId, entry.points));
    }
  });

  return {
    cableRouteMap: routeMap,
    allVerticalSegments: finalVSegs,
    allRoutedSegments: routedSegs,
  };
}

export interface CableBadgePlacement {
  x: number; // left edge in canvas px
  y: number; // vertical center in canvas px
  width: number; // in canvas px
  height: number; // 18 in canvas px
  label: string;
  role: 'single' | 'source' | 'destination';
  wirelessArrow?: 'source' | 'destination';
}

/**
 * Computes workspace-exact cable ID badge placement(s) in canvas coordinates:
 * - Standard runs: dual endpoint badges on source (p1.x + 20) & destination (p2.x - 20 - W) stubs
 * - Short runs / tight S-patterns (<260px same-Y or <180px horizontal): single centered badge
 * - Wireless runs: always dual endpoint badges with directional arrow flags
 */
export function computeIntraSheetCableBadges(
  cable: Pick<CableConnection, 'cableIdTag' | 'lineStyle'>,
  p1: Point,
  p2: Point,
  midPoint: Point,
  fromDirection: 'left' | 'right' = 'right',
  toDirection: 'left' | 'right' = 'left'
): CableBadgePlacement[] {
  const badgeWidth = getCableBadgeWidth(cable.cableIdTag);
  const badgeHeight = 18;
  const lineStyle = cable.lineStyle || 'orthogonal';
  const isFacingForward = fromDirection === 'right' && toDirection === 'left';
  const isSameHorizontal = isFacingForward && Math.abs(p1.y - p2.y) < 2 && p2.x > p1.x;
  const horizontalDist = p2.x - p1.x;
  const isShortCable =
    isFacingForward &&
    lineStyle !== 'wireless' &&
    ((isSameHorizontal && horizontalDist < 260) ||
      (p2.x > p1.x && horizontalDist < 180));

  if (isShortCable) {
    const cx = isSameHorizontal ? (p1.x + p2.x) / 2 : midPoint.x;
    const cy = isSameHorizontal ? p1.y : midPoint.y;
    return [
      {
        x: cx - badgeWidth / 2,
        y: cy,
        width: badgeWidth,
        height: badgeHeight,
        label: cable.cableIdTag,
        role: 'single',
      },
    ];
  }

  const sourceBadgeX =
    fromDirection === 'right' ? p1.x + LABEL_OFFSET : p1.x - LABEL_OFFSET - badgeWidth;
  const destBadgeX =
    toDirection === 'left' ? p2.x - LABEL_OFFSET - badgeWidth : p2.x + LABEL_OFFSET;

  return [
    {
      x: sourceBadgeX,
      y: p1.y,
      width: badgeWidth,
      height: badgeHeight,
      label: cable.cableIdTag,
      role: 'source',
      wirelessArrow: lineStyle === 'wireless' ? 'source' : undefined,
    },
    {
      x: destBadgeX,
      y: p2.y,
      width: badgeWidth,
      height: badgeHeight,
      label: cable.cableIdTag,
      role: 'destination',
      wirelessArrow: lineStyle === 'wireless' ? 'destination' : undefined,
    },
  ];
}

interface RectBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

function rectsOverlap(a: RectBox, b: RectBox): boolean {
  return a.x1 < b.x2 && a.x2 > b.x1 && a.y1 < b.y2 && a.y2 > b.y1;
}

/**
 * Resolves collision-free intra-sheet cable badge placements across an entire sheet.
 * Leaves clean badges at their exact default stub coordinates, and only slides badges
 * horizontally along their own cable stub when they straddle a location zone border,
 * zone header tab, perpendicular neighboring wire, device body, or another badge.
 */
export function resolveSheetBadgePlacements(params: {
  cables: CableConnection[];
  cableRouteMap: Map<string, SheetCableRouteEntry>;
  allRoutedSegments?: RoutedSegment[];
  obstacles?: ObstacleBox[];
  zones?: ZoneObstacleBox[];
}): Map<string, CableBadgePlacement[]> {
  const {
    cables,
    cableRouteMap,
    allRoutedSegments = [],
    obstacles = [],
    zones = [],
  } = params;

  const result = new Map<string, CableBadgePlacement[]>();
  const placedRects: RectBox[] = [];
  const ZONE_BORDER_PAD = 8;

  const getBadgeRect = (b: CableBadgePlacement, xOverride?: number): RectBox => {
    const bx = xOverride ?? b.x;
    const extraRight =
      b.wirelessArrow === 'destination' ? 20 : b.wirelessArrow === 'source' ? 2 : 0;
    return {
      x1: bx,
      y1: b.y - b.height / 2,
      x2: bx + b.width + extraRight,
      y2: b.y + b.height / 2,
    };
  };

  const scoreBadgeX = (
    badge: CableBadgePlacement,
    cableId: string,
    candidateX: number,
    defaultX: number
  ): number => {
    const rect = getBadgeRect(badge, candidateX);
    let score = 0;

    // 1. Avoid overlapping already-placed cable badges
    for (const pr of placedRects) {
      if (rectsOverlap(rect, pr)) score += 10000;
    }

    // 2. Avoid overlapping device bodies
    for (const obs of obstacles) {
      const obsRect: RectBox = {
        x1: obs.x,
        y1: obs.y,
        x2: obs.x + obs.width,
        y2: obs.y + obs.height,
      };
      if (rectsOverlap(rect, obsRect)) score += 10000;
    }

    // 3. Avoid foreign wires cutting behind the badge text
    for (const seg of allRoutedSegments) {
      if (seg.cableId === cableId) continue;
      if (seg.type === 'vertical') {
        if (
          seg.coord > rect.x1 - 2 &&
          seg.coord < rect.x2 + 2 &&
          seg.spanMax > rect.y1 - 1 &&
          seg.spanMin < rect.y2 + 1
        ) {
          score += 2000;
        }
      } else {
        if (
          seg.coord > rect.y1 - 1 &&
          seg.coord < rect.y2 + 1 &&
          seg.spanMax > rect.x1 - 1 &&
          seg.spanMin < rect.x2 + 1
        ) {
          score += 2000;
        }
      }
    }

    // 4. Avoid straddling location zone vertical borders, horizontal borders, or top header tabs
    for (const z of zones) {
      const left = z.x;
      const right = z.x + z.width;
      const top = z.y;
      const bottom = z.y + z.height;
      const inYBand = rect.y2 > top - 2 && rect.y1 < bottom + 2;
      if (inYBand) {
        if (rect.x1 < left && rect.x2 > left) {
          score += 900;
        } else if (rect.x1 < left + ZONE_BORDER_PAD - 2 && rect.x2 > left - ZONE_BORDER_PAD + 2) {
          score += 120;
        }
        if (rect.x1 < right && rect.x2 > right) {
          score += 900;
        } else if (rect.x1 < right + ZONE_BORDER_PAD - 2 && rect.x2 > right - ZONE_BORDER_PAD + 2) {
          score += 120;
        }
      }
      // Header tab band above top border
      const hdrRect: RectBox = {
        x1: left - 4,
        y1: top - ZONE_HEADER_CLEARANCE,
        x2: right + 4,
        y2: top + 6,
      };
      if (rectsOverlap(rect, hdrRect)) {
        score += 900;
      }
      // Bottom dashed border
      const botRect: RectBox = {
        x1: left - 2,
        y1: bottom - 4,
        x2: right + 2,
        y2: bottom + 4,
      };
      if (rectsOverlap(rect, botRect)) {
        score += 900;
      }
    }

    // Tie-break strictly by closest horizontal slide distance from default placement
    return score + Math.abs(candidateX - defaultX) * 0.1;
  };

  // Precompute outermost wired port X per device edge so standard ports (40px outset)
  // align vertically with any expanded captive screw breakout (60px outset) on the same side.
  const obsById = new Map(obstacles.map((o) => [o.id, o]));
  const edgeAnchorMap = new Map<string, number>();
  const recordEdgeAnchor = (deviceId: string, side: 'left' | 'right', portX: number) => {
    const obs = obsById.get(deviceId);
    if (!obs) return;
    const edgeX = side === 'left' ? obs.x : obs.x + obs.width;
    if (Math.abs(portX - edgeX) > 100) return;
    const key = `${deviceId}:${side}`;
    const prev = edgeAnchorMap.get(key);
    if (prev === undefined) {
      edgeAnchorMap.set(key, portX);
    } else if (side === 'left' && portX < prev) {
      edgeAnchorMap.set(key, portX);
    } else if (side === 'right' && portX > prev) {
      edgeAnchorMap.set(key, portX);
    }
  };

  for (const cable of cables) {
    if (cable.lineStyle === 'wireless') continue;
    const route = cableRouteMap.get(cable.id);
    if (!route) continue;
    const preview = computeIntraSheetCableBadges(
      cable,
      route.p1,
      route.p2,
      route.pathResult.midPoint,
      route.fromDirection,
      route.toDirection
    );
    if (preview.some((b) => b.role === 'single')) continue;
    if (cable.fromDeviceId) {
      recordEdgeAnchor(cable.fromDeviceId, route.fromDirection, route.p1.x);
    }
    if (cable.toDeviceId) {
      recordEdgeAnchor(cable.toDeviceId, route.toDirection, route.p2.x);
    }
  }

  for (const cable of cables) {
    const route = cableRouteMap.get(cable.id);
    if (!route) continue;

    const rawBaseBadges = computeIntraSheetCableBadges(
      cable,
      route.p1,
      route.p2,
      route.pathResult.midPoint,
      route.fromDirection,
      route.toDirection
    );

    // Align non-short endpoint badges vertically with the outermost port/breakout on that device edge
    const baseBadges: CableBadgePlacement[] =
      cable.lineStyle === 'wireless'
        ? rawBaseBadges
        : rawBaseBadges.map((b) => {
            if (b.role === 'source' && cable.fromDeviceId) {
              const anchorX = edgeAnchorMap.get(`${cable.fromDeviceId}:${route.fromDirection}`);
              if (anchorX !== undefined) {
                const alignedX =
                  route.fromDirection === 'right'
                    ? Math.max(b.x, anchorX + LABEL_OFFSET)
                    : Math.min(b.x, anchorX - LABEL_OFFSET - b.width);
                if (alignedX !== b.x) return { ...b, x: alignedX };
              }
            } else if (b.role === 'destination' && cable.toDeviceId) {
              const anchorX = edgeAnchorMap.get(`${cable.toDeviceId}:${route.toDirection}`);
              if (anchorX !== undefined) {
                const alignedX =
                  route.toDirection === 'left'
                    ? Math.min(b.x, anchorX - LABEL_OFFSET - b.width)
                    : Math.max(b.x, anchorX + LABEL_OFFSET);
                if (alignedX !== b.x) return { ...b, x: alignedX };
              }
            }
            return b;
          });

    const pts = route.points;
    const adjusted: CableBadgePlacement[] = baseBadges.map((badge) => {
      // Short/centered badges stay as-is unless colliding; endpoint badges slide on their stub
      const defaultScore = scoreBadgeX(badge, cable.id, badge.x, badge.x);
      if (defaultScore === 0) {
        placedRects.push(getBadgeRect(badge));
        return badge;
      }

      // Determine the exact horizontal stub interval containing this badge,
      // enforcing a hard LABEL_OFFSET (20px) minimum clearance from the port dot / breakout apex.
      const extraRight =
        badge.wirelessArrow === 'destination' ? 20 : badge.wirelessArrow === 'source' ? 2 : 0;
      const effWidth = badge.width + extraRight;
      let segMinX = badge.x;
      let segMaxX = badge.x + effWidth;

      if (badge.role === 'source' && pts.length >= 2 && Math.abs(pts[0].y - pts[1].y) < 1) {
        segMinX = Math.min(pts[0].x, pts[1].x);
        segMaxX = Math.max(pts[0].x, pts[1].x);
        if (route.fromDirection === 'right') {
          segMinX = Math.max(segMinX, route.p1.x + LABEL_OFFSET);
        } else {
          segMaxX = Math.min(segMaxX, route.p1.x - LABEL_OFFSET);
        }
      } else if (
        badge.role === 'destination' &&
        pts.length >= 2 &&
        Math.abs(pts[pts.length - 1].y - pts[pts.length - 2].y) < 1
      ) {
        const a = pts[pts.length - 2];
        const b = pts[pts.length - 1];
        segMinX = Math.min(a.x, b.x);
        segMaxX = Math.max(a.x, b.x);
        if (route.toDirection === 'left') {
          segMaxX = Math.min(segMaxX, route.p2.x - LABEL_OFFSET);
        } else {
          segMinX = Math.max(segMinX, route.p2.x + LABEL_OFFSET);
        }
      } else if (badge.role === 'single') {
        for (let i = 0; i < pts.length - 1; i++) {
          const a = pts[i];
          const b = pts[i + 1];
          if (Math.abs(a.y - b.y) < 1 && Math.abs(a.y - badge.y) < 1) {
            const lo = Math.min(a.x, b.x);
            const hi = Math.max(a.x, b.x);
            if (badge.x >= lo - 10 && badge.x + effWidth <= hi + 10) {
              segMinX = lo;
              segMaxX = hi;
              break;
            }
          }
        }
      }

      const maxAllowedX = segMaxX - effWidth;
      if (maxAllowedX < segMinX) {
        placedRects.push(getBadgeRect(badge));
        return badge;
      }

      const candidates = new Set<number>([badge.x]);
      // High-value candidates just outside, flush, or inside each zone vertical border
      for (const z of zones) {
        const left = z.x;
        const right = z.x + z.width;
        candidates.add(Math.round(left - effWidth - ZONE_BORDER_PAD));
        candidates.add(Math.round(left - effWidth));
        candidates.add(Math.round(left));
        candidates.add(Math.round(left + ZONE_BORDER_PAD));
        candidates.add(Math.round(right + ZONE_BORDER_PAD));
        candidates.add(Math.round(right));
        candidates.add(Math.round(right - effWidth));
        candidates.add(Math.round(right - effWidth - ZONE_BORDER_PAD));
      }
      // Candidates sliding around vertical foreign wire crossings
      for (const seg of allRoutedSegments) {
        if (seg.cableId === cable.id || seg.type !== 'vertical') continue;
        candidates.add(Math.round(seg.coord - effWidth - 8));
        candidates.add(Math.round(seg.coord + 8));
      }
      // Uniform step sweep across the valid stub segment
      for (let x = Math.ceil(segMinX / 10) * 10; x <= maxAllowedX; x += 10) {
        candidates.add(x);
      }

      let bestX = badge.x;
      let bestScore = defaultScore;
      for (const candX of candidates) {
        if (candX < segMinX || candX > maxAllowedX) continue;
        const s = scoreBadgeX(badge, cable.id, candX, badge.x);
        if (s < bestScore) {
          bestScore = s;
          bestX = candX;
        }
      }

      const chosen = bestX === badge.x ? badge : { ...badge, x: bestX };
      placedRects.push(getBadgeRect(chosen));
      return chosen;
    });

    result.set(cable.id, adjusted);
  }

  return result;
}

export interface CrossSheetBadgeLayout {
  wireStartX: number;
  wireEndX: number;
  pillX: number;
  pillWidth: number;
  chevX: number;
  chevWidth: number;
  overlap: number;
  height: number;
  y: number;
  minX: number;
  maxX: number;
}

/**
 * Computes workspace-exact outgoing / incoming cross-sheet off-page link geometry
 * (12px wire stub + Cable ID pill + overlapping pointed sheet-reference chevron).
 */
export function computeCrossSheetBadgeLayout(
  tagText: string,
  anchor: Point,
  isOutgoing: boolean
): CrossSheetBadgeLayout {
  const tagWidth = Math.max(34, tagText.length * 6.2 + 8);
  const pillWidth = tagWidth + 12;
  const chevWidth = 34;
  const overlap = 8;
  const wireStubLen = 12;
  const height = 16;

  if (isOutgoing) {
    const pillX = anchor.x + wireStubLen;
    const chevX = pillX + pillWidth - overlap;
    return {
      wireStartX: anchor.x,
      wireEndX: pillX,
      pillX,
      pillWidth,
      chevX,
      chevWidth,
      overlap,
      height,
      y: anchor.y,
      minX: anchor.x,
      maxX: chevX + chevWidth,
    };
  }

  const totalWidth = chevWidth - overlap + pillWidth + wireStubLen;
  const chevX = anchor.x - totalWidth;
  const pillX = chevX + chevWidth - overlap;
  const wireStartX = pillX + pillWidth;
  return {
    wireStartX,
    wireEndX: anchor.x,
    pillX,
    pillWidth,
    chevX,
    chevWidth,
    overlap,
    height,
    y: anchor.y,
    minX: chevX,
    maxX: anchor.x,
  };
}
