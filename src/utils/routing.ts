import { CableConnection, SignalCategory } from '../types/cad';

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
      // First segment connects to fromDeviceId port; last segment connects to toDeviceId port
      const isOriginPortStub = i === 0 && obs.id === fromDeviceId;
      const isTargetPortStub = i === pts.length - 2 && obs.id === toDeviceId;
      if (isOriginPortStub || isTargetPortStub) continue;

      const obsLeft = snap(obs.x);
      const obsRight = snap(obs.x + obs.width);
      const obsTop = snap(obs.y);
      const obsBottom = snap(obs.y + obs.height);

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

    if (y1 === y4 && fromDirection === 'right' && toDirection === 'left' && x1 < x4 && !directPathBlocked) {
      points = [
        { x: x1, y: y1 },
        { x: x4, y: y4 },
      ];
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

      // Build ordered trunk candidates: like-cable affinities FIRST so cables travel bundled together!
      const trunkCandidates: number[] = [];
      const addCandidate = (c: number) => {
        const snapped = snap(c);
        if (snapped >= minTrunk && snapped <= maxTrunk && !trunkCandidates.includes(snapped)) {
          trunkCandidates.push(snapped);
        }
      };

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
            y1 > obs.top - 5 &&
            y1 < obs.bottom + 5 &&
            x1 < obs.right + 15 &&
            candidate >= obs.left - 15;
          const enterCollides =
            y4 > obs.top - 5 &&
            y4 < obs.bottom + 5 &&
            candidate <= obs.right + 15 &&
            x4 > obs.left - 15;
          return trunkCollides || exitCollides || enterCollides;
        });
        if (blockedByObstacle) return false;

        // 2. Different signal category overlap:
        // Cables of DIFFERENT signal categories (e.g. control/RS-232 vs video)
        // MUST NEVER overlap in vertical trunk if their Y spans overlap!
        const yMin = Math.min(y1, y4);
        const yMax = Math.max(y1, y4);
        const blockedByCategoryConflict = existingSegments.some((seg) => {
          if (seg.type !== 'vertical') return false;
          if (snap(seg.coord) !== candidate) return false;
          if (signalCategory && seg.signalCategory && seg.signalCategory !== signalCategory) {
            const overlap = Math.min(seg.spanMax, yMax) - Math.max(seg.spanMin, yMin);
            return overlap > 5;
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

          // 1. Avoid overlapping segments (collinear overlap)
          const overlapA = countCollinearOverlap(ptsA, existingSegments);
          const overlapB = countCollinearOverlap(ptsB, existingSegments);
          if (overlapA !== overlapB) {
            return overlapA - overlapB;
          }

          // 2. PRIMARY GOAL: Minimal hops over other cables
          const hopsA = countPathHops(ptsA, existingSegments);
          const hopsB = countPathHops(ptsB, existingSegments);
          if (hopsA !== hopsB) {
            return hopsA - hopsB;
          }

          // 3. When hops are equal: prefer like-cable trunk affinity (bundle like cables)
          const likeA = likeTrunkCandidates.includes(a);
          const likeB = likeTrunkCandidates.includes(b);
          if (likeA && !likeB) return -1;
          if (!likeA && likeB) return 1;

          // 4. When hops and like-affinity are equal: prefer dedicated raceway lane (preferredTrunk)
          const distA = Math.abs(a - preferredTrunk);
          const distB = Math.abs(b - preferredTrunk);
          if (distA !== distB) {
            return distA - distB;
          }

          // 5. Tie-breaker: closer to corridor midpoint
          return Math.abs(a - midX) - Math.abs(b - midX);
        });

        chosenTrunk = validCandidates[0];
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

          const defaultBypassShift = 30 + Math.abs(effectiveLaneOffset);
          const rawBypassYAbove = snap(intermediateObs.top - defaultBypassShift);
          const rawBypassYBelow = snap(intermediateObs.bottom + defaultBypassShift);

          const bypassYAbove = findLikeHorizontalBypassAffinity(
            x1,
            x4,
            rawBypassYAbove,
            true,
            signalCategory,
            fromDeviceId,
            toDeviceId,
            existingSegments
          );
          const bypassYBelow = findLikeHorizontalBypassAffinity(
            x1,
            x4,
            rawBypassYBelow,
            false,
            signalCategory,
            fromDeviceId,
            toDeviceId,
            existingSegments
          );

          const pointsAbove = [
            { x: x1, y: y1 },
            { x: detourExitX, y: y1 },
            { x: detourExitX, y: bypassYAbove },
            { x: detourEnterX, y: bypassYAbove },
            { x: detourEnterX, y: y4 },
            { x: x4, y: y4 },
          ];
          const pointsBelow = [
            { x: x1, y: y1 },
            { x: detourExitX, y: y1 },
            { x: detourExitX, y: bypassYBelow },
            { x: detourEnterX, y: bypassYBelow },
            { x: detourEnterX, y: y4 },
            { x: x4, y: y4 },
          ];

          const hopsAbove = countPathHops(pointsAbove, existingSegments);
          const hopsBelow = countPathHops(pointsBelow, existingSegments);

          const collidesAbove = pathCollidesWithAnyDevice(pointsAbove, obstacles, fromDeviceId, toDeviceId);
          const collidesBelow = pathCollidesWithAnyDevice(pointsBelow, obstacles, fromDeviceId, toDeviceId);

          if (!collidesAbove && collidesBelow) {
            routeAbove = true;
          } else if (collidesAbove && !collidesBelow) {
            routeAbove = false;
          } else if (existingDetour) {
            routeAbove = existingDetour.routeAbove;
            bypassY = existingDetour.bypassY;
            detourExitX = existingDetour.exitX;
            detourEnterX = existingDetour.enterX;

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
          bypassY = routeAbove ? bypassYAbove : bypassYBelow;

          points = [
            { x: x1, y: y1 },
            { x: detourExitX, y: y1 },
            { x: detourExitX, y: bypassY },
            { x: detourEnterX, y: bypassY },
            { x: detourEnterX, y: y4 },
            { x: x4, y: y4 },
          ];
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

      // Add outer perimeter corridors
      const defaultBypassShift = 40 + laneShift;
      const rawBypassYBottom = snap(bottomLimit + defaultBypassShift);
      const rawBypassYTop = snap(topLimit - defaultBypassShift);
      if (y4 >= y1) {
        if (!corridorYCandidates.includes(rawBypassYBottom)) corridorYCandidates.push(rawBypassYBottom);
        if (!corridorYCandidates.includes(rawBypassYTop)) corridorYCandidates.push(rawBypassYTop);
      } else {
        if (!corridorYCandidates.includes(rawBypassYTop)) corridorYCandidates.push(rawBypassYTop);
        if (!corridorYCandidates.includes(rawBypassYBottom)) corridorYCandidates.push(rawBypassYBottom);
      }

      // Generate and evaluate candidate paths
      interface CandidatePath {
        points: Point[];
        collides: boolean;
        hops: number;
        length: number;
        hasLikeHorizontal: boolean;
      }
      const candidates: CandidatePath[] = [];

      for (const cY of corridorYCandidates) {
        for (const eX of exitTrunkCandidates) {
          for (const entX of enterTrunkCandidates) {
            const pts = [
              { x: x1, y: y1 },
              { x: eX, y: y1 },
              { x: eX, y: cY },
              { x: entX, y: cY },
              { x: entX, y: y4 },
              { x: x4, y: y4 },
            ];

            const collides = pathCollidesWithAnyDevice(pts, obstacles, fromDeviceId, toDeviceId);
            const hops = countPathHops(pts, existingSegments);
            let len = 0;
            for (let i = 0; i < pts.length - 1; i++) {
              len += Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
            }

            candidates.push({
              points: pts,
              collides,
              hops,
              length: len,
              hasLikeHorizontal: likeCorridors.includes(cY),
            });
          }
        }
      }

      // Filter and rank candidates:
      // STRICT REQUIREMENT 1: Must NOT collide with any device!
      const nonColliding = candidates.filter((c) => !c.collides);
      const pool = nonColliding.length > 0 ? nonColliding : candidates;

      pool.sort((a, b) => {
        // 1. Collision status (non-colliding first)
        if (a.collides !== b.collides) {
          return a.collides ? 1 : -1;
        }
        // 2. Prefer existing like-cable horizontal corridor (bundle together on same horizontal!)
        if (a.hasLikeHorizontal !== b.hasLikeHorizontal) {
          return a.hasLikeHorizontal ? -1 : 1;
        }
        // 3. Minimal hops over other cables
        if (a.hops !== b.hops) {
          return a.hops - b.hops;
        }
        // 4. Shorter path length
        return a.length - b.length;
      });

      points = pool[0]?.points || [
        { x: x1, y: y1 },
        { x: baseExitX, y: y1 },
        { x: baseExitX, y: rawBypassYBottom },
        { x: baseEnterX, y: rawBypassYBottom },
        { x: baseEnterX, y: y4 },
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
  getPortSide?: (deviceId: string, portId: string) => 'left' | 'right' | null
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
    const orthoLaneOffset = cable.signalCategory === 'video' ? 0 : laneOffset;

    let pathResult: { pathD: string; midPoint: Point; points?: Point[]; lengthEstimate: number };

    if (lineStyle === 'orthogonal') {
      pathResult = generateSmartOrthogonalPath(p1, p2, {
        obstacles,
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

  // Pass 2: Minimal Hops Refinement
  // Re-evaluate orthogonal cables against all other routed cables to prefer minimal hops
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

      if (currentHops === 0) return;

      const stubLength = getCableStubLength(cable.cableIdTag);
      const catBase = CATEGORY_LANE_OFFSETS[cable.signalCategory] ?? 0;
      const orthoLaneOffset = cable.signalCategory === 'video' ? 0 : catBase;

      const refinedResult = generateSmartOrthogonalPath(p1, p2, {
        obstacles,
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
      });

      const refinedPoints = refinedResult.points || [p1, p2];
      const refinedHops = countPathHops(refinedPoints, otherSegments);

      if (refinedHops < currentHops) {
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
