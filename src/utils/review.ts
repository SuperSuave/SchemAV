import {
  AnnotationKind,
  AnnotationPin,
  AnnotationReply,
  AnnotationStatus,
  AnnotationTargetType,
  CanvasSheet,
  RedlineMarkup,
  RedlineShape,
} from '../types/cad';

export interface ReviewPoint {
  x: number;
  y: number;
}

export interface CreateReviewAnnotationInput {
  sheet?: CanvasSheet;
  targetType?: AnnotationTargetType;
  targetId?: string;
  targetLabel?: string;
  comment: string;
  author?: string;
  x?: number;
  y?: number;
  now?: Date;
  id?: string;
  kind?: AnnotationKind;
  redline?: RedlineMarkup;
}

export interface ReviewSummary {
  total: number;
  open: number;
  resolved: number;
  approved: number;
  redlines: number;
  openRedlines: number;
  threadsWithReplies: number;
  sheetsWithOpen: number;
}

export const DEFAULT_REVIEW_AUTHOR = 'AV Engineer';
export const DEFAULT_REDLINE_COLOR = '#ef4444';
export const REDLINE_COLORS = ['#ef4444', '#f59e0b', '#38bdf8', '#a855f7'];

let reviewIdSequence = 0;

export function nextReviewId(prefix = 'pin'): string {
  reviewIdSequence = (reviewIdSequence + 1) % 46656;
  return `${prefix}-${Date.now()}-${reviewIdSequence.toString(36)}`;
}

export function reviewDate(now: Date = new Date()): string {
  return now.toISOString().split('T')[0];
}

function snap20(value: number): number {
  return Math.round(value / 20) * 20;
}

export function getAnnotationKind(pin: AnnotationPin): AnnotationKind {
  return pin.kind === 'redline' && pin.redline ? 'redline' : 'pin';
}

export function getAnnotationTargetType(pin: AnnotationPin): AnnotationTargetType {
  return pin.targetType || 'sheet';
}

export function getAnnotationTargetLabel(pin: AnnotationPin, sheet?: CanvasSheet): string {
  const targetType = getAnnotationTargetType(pin);
  if (targetType === 'sheet') return 'Sheet';
  const fallbackLabel =
    pin.targetLabel?.trim() || (targetType === 'device' ? 'Device' : 'Cable');
  if (!sheet || !pin.targetId) return fallbackLabel;
  if (targetType === 'device') {
    const device = (sheet.devices || []).find((entry) => entry.id === pin.targetId);
    if (device) {
      return device.deviceTag?.trim() || device.customName?.trim() || device.model || device.id;
    }
    return 'Removed device';
  }
  const cable = (sheet.cables || []).find((entry) => entry.id === pin.targetId);
  if (cable) return cable.cableIdTag?.trim() || cable.id;
  return 'Removed cable';
}

/**
 * Finds a sensible fallback position near a linked device or cable.
 * Canvas recomputes linked device anchors from the current layout, so this
 * position is mainly for stored data, navigation, and missing targets.
 */
export function getTargetAnchor(
  sheet: CanvasSheet,
  targetType: AnnotationTargetType,
  targetId?: string,
  fallback: ReviewPoint = { x: 180, y: 180 }
): ReviewPoint {
  if (targetType === 'device' && targetId) {
    const device = (sheet.devices || []).find((entry) => entry.id === targetId);
    if (device) {
      return {
        x: snap20(device.x) + (device.width || 260) + 24,
        y: snap20(device.y) - 16,
      };
    }
  }
  if (targetType === 'cable' && targetId) {
    const cable = (sheet.cables || []).find((entry) => entry.id === targetId);
    if (cable) {
      const device = (sheet.devices || []).find(
        (entry) => entry.id === cable.fromDeviceId || entry.id === cable.toDeviceId
      );
      if (device) {
        return {
          x: snap20(device.x) + (device.width || 260) + 24,
          y: snap20(device.y) - 16,
        };
      }
      if (cable.waypoints?.length) return { ...cable.waypoints[0] };
    }
  }
  return { ...fallback };
}

/**
 * Resolves the marker position for a comment pin. Device-linked pins follow
 * their device; cable-linked pins use the provided routed midpoint.
 */
export function resolveAnnotationPosition(
  pin: AnnotationPin,
  sheet?: Pick<CanvasSheet, 'devices'>,
  options?: {
    cablePoint?: ReviewPoint | null;
    deviceWidth?: number;
  }
): ReviewPoint {
  const targetType = getAnnotationTargetType(pin);
  if (targetType === 'device' && pin.targetId && sheet) {
    const device = (sheet.devices || []).find((entry) => entry.id === pin.targetId);
    if (device) {
      return {
        x: snap20(device.x) + (options?.deviceWidth ?? device.width ?? 260) + 24,
        y: snap20(device.y) - 16,
      };
    }
  }
  if (targetType === 'cable' && options?.cablePoint) {
    return { x: options.cablePoint.x, y: options.cablePoint.y };
  }
  return { x: pin.x, y: pin.y };
}

export function getRedlineShapeLabel(shape: RedlineShape): string {
  if (shape === 'rectangle') return 'Box';
  if (shape === 'arrow') return 'Arrow';
  return 'Freehand';
}

export function createRedlinePoints(
  shape: RedlineShape,
  start: ReviewPoint,
  end: ReviewPoint,
  freehandPoints?: ReviewPoint[]
): ReviewPoint[] {
  if (shape === 'rectangle') {
    return [
      { x: Math.min(start.x, end.x), y: Math.min(start.y, end.y) },
      { x: Math.max(start.x, end.x), y: Math.max(start.y, end.y) },
    ];
  }
  if (shape === 'freehand') {
    if (freehandPoints && freehandPoints.length >= 2) {
      return freehandPoints.map((point) => ({ x: point.x, y: point.y }));
    }
    return [{ ...start }, { ...end }];
  }
  return [{ ...start }, { ...end }];
}

export function getRedlineBounds(points: ReviewPoint[]): {
  x: number;
  y: number;
  width: number;
  height: number;
} {
  if (points.length === 0) return { x: 0, y: 0, width: 0, height: 0 };
  let minX = points[0].x;
  let minY = points[0].y;
  let maxX = points[0].x;
  let maxY = points[0].y;
  for (const point of points) {
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

export function makeRedlineMarkup(
  shape: RedlineShape,
  points: ReviewPoint[],
  color: string = DEFAULT_REDLINE_COLOR
): RedlineMarkup {
  return {
    shape,
    points: createRedlinePoints(
      shape,
      points[0] || { x: 0, y: 0 },
      points[points.length - 1] || { x: 0, y: 0 },
      shape === 'freehand' ? points : undefined
    ),
    color: color || DEFAULT_REDLINE_COLOR,
    strokeWidth: 6,
  };
}

export function isRedlineLargeEnough(
  shape: RedlineShape,
  start: ReviewPoint,
  end: ReviewPoint,
  freehandPoints?: ReviewPoint[]
): boolean {
  if (shape === 'freehand') {
    const points = freehandPoints || [start, end];
    if (points.length < 2) return false;
    let length = 0;
    for (let i = 1; i < points.length; i++) {
      length += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    }
    return length >= 24;
  }
  const bounds = getRedlineBounds(createRedlinePoints(shape, start, end, freehandPoints));
  return Math.hypot(bounds.width, bounds.height) >= 24;
}

export function buildFreehandPath(points: ReviewPoint[]): string {
  if (points.length === 0) return '';
  const [first, ...rest] = points;
  return [`M ${first.x} ${first.y}`, ...rest.map((point) => `L ${point.x} ${point.y}`)].join(' ');
}

export function getArrowHeadPoints(start: ReviewPoint, end: ReviewPoint, headSize = 22): string {
  const angle = Math.atan2(end.y - start.y, end.x - start.x);
  const back = headSize;
  const spread = Math.PI / 7;
  const left = {
    x: end.x - back * Math.cos(angle - spread),
    y: end.y - back * Math.sin(angle - spread),
  };
  const right = {
    x: end.x - back * Math.cos(angle + spread),
    y: end.y - back * Math.sin(angle + spread),
  };
  return `${end.x},${end.y} ${left.x},${left.y} ${right.x},${right.y}`;
}

export function createReviewAnnotation(
  input: CreateReviewAnnotationInput
): AnnotationPin {
  const now = input.now || new Date();
  const date = reviewDate(now);
  const redline = input.redline
    ? {
        ...input.redline,
        points: input.redline.points.map((point) => ({ x: point.x, y: point.y })),
      }
    : undefined;
  const kind: AnnotationKind = input.kind || (redline ? 'redline' : 'pin');
  const targetType: AnnotationTargetType = input.targetType || 'sheet';
  const targetId = targetType === 'sheet' ? undefined : input.targetId;
  const resolvedLabel =
    input.targetLabel?.trim() ||
    (input.sheet && targetId
      ? getAnnotationTargetLabel(
          {
            id: 'label-lookup',
            x: 0,
            y: 0,
            author: '',
            comment: '',
            status: 'open',
            createdAt: date,
            targetType,
            targetId,
          },
          input.sheet
        )
      : undefined);
  const fallback = getTargetAnchor(
    input.sheet || {
      id: '',
      name: '',
      sheetNumber: '',
      description: '',
      devices: [],
      cables: [],
      annotations: [],
    },
    targetType,
    targetId
  );
  let x = input.x ?? fallback.x;
  let y = input.y ?? fallback.y;
  if (redline && input.x === undefined && input.y === undefined && redline.points.length > 0) {
    const bounds = getRedlineBounds(redline.points);
    x = bounds.x;
    y = bounds.y;
  }
  const defaultComment =
    redline && redline.points.length > 0
      ? `${getRedlineShapeLabel(redline.shape)} redline`
      : 'Review comment';
  return {
    id: input.id || nextReviewId('pin'),
    x,
    y,
    author: input.author?.trim() || DEFAULT_REVIEW_AUTHOR,
    comment: input.comment.trim() || defaultComment,
    status: 'open',
    createdAt: date,
    updatedAt: now.toISOString(),
    kind,
    ...(targetType !== 'sheet' ? { targetType, targetId } : {}),
    ...(resolvedLabel ? { targetLabel: resolvedLabel } : {}),
    ...(redline ? { redline } : {}),
  };
}

export function createAnnotationReply(
  author: string,
  comment: string,
  now: Date = new Date()
): AnnotationReply {
  return {
    id: nextReviewId('reply'),
    author: author.trim() || DEFAULT_REVIEW_AUTHOR,
    comment: comment.trim(),
    createdAt: reviewDate(now),
  };
}

export function appendAnnotationReply(
  pin: AnnotationPin,
  reply: AnnotationReply
): AnnotationPin {
  if (!reply.comment.trim()) return pin;
  // Replies merge additively; keep the thread's status timestamp so a later
  // reply cannot block a teammate's status transition during team sync.
  return {
    ...pin,
    replies: [...(pin.replies || []), reply],
  };
}

export function applyAnnotationStatus(
  pin: AnnotationPin,
  status: AnnotationStatus,
  actor: string,
  now: Date = new Date()
): AnnotationPin {
  const date = reviewDate(now);
  const timestamp = now.toISOString();
  const reviewer = actor.trim() || DEFAULT_REVIEW_AUTHOR;
  if (status === 'open') {
    return {
      ...pin,
      status,
      resolvedBy: undefined,
      resolvedAt: undefined,
      approvedBy: undefined,
      approvedAt: undefined,
      updatedAt: timestamp,
    };
  }
  if (status === 'resolved') {
    return {
      ...pin,
      status,
      resolvedBy: reviewer,
      resolvedAt: date,
      approvedBy: undefined,
      approvedAt: undefined,
      updatedAt: timestamp,
    };
  }
  return {
    ...pin,
    status: 'approved',
    resolvedBy: pin.resolvedBy || reviewer,
    resolvedAt: pin.resolvedAt || date,
    approvedBy: reviewer,
    approvedAt: date,
    updatedAt: timestamp,
  };
}

export function summarizeReview(sheets: CanvasSheet[]): ReviewSummary {
  const summary: ReviewSummary = {
    total: 0,
    open: 0,
    resolved: 0,
    approved: 0,
    redlines: 0,
    openRedlines: 0,
    threadsWithReplies: 0,
    sheetsWithOpen: 0,
  };
  for (const sheet of sheets) {
    const annotations = sheet.annotations || [];
    let sheetHasOpen = false;
    for (const pin of annotations) {
      summary.total += 1;
      if (pin.status === 'open') {
        summary.open += 1;
        sheetHasOpen = true;
      } else if (pin.status === 'resolved') summary.resolved += 1;
      else if (pin.status === 'approved') summary.approved += 1;
      if (getAnnotationKind(pin) === 'redline') {
        summary.redlines += 1;
        if (pin.status === 'open') summary.openRedlines += 1;
      }
      if (pin.replies && pin.replies.length > 0) summary.threadsWithReplies += 1;
    }
    if (sheetHasOpen) summary.sheetsWithOpen += 1;
  }
  return summary;
}

export function isReviewReadyForApproval(sheets: CanvasSheet[]): boolean {
  return summarizeReview(sheets).open === 0;
}

function replyKey(reply: AnnotationReply): string {
  return reply.id || `${reply.author}|${reply.createdAt}|${reply.comment}`;
}

function annotationStatusRank(status: AnnotationStatus): number {
  if (status === 'approved') return 3;
  if (status === 'resolved') return 2;
  return 1;
}

/**
 * Merges review threads from a teammate into the local list without losing
 * local pins, replies, or redlines. Newer/higher review status wins.
 */
export function mergeAnnotationLists(
  currentPins: AnnotationPin[],
  incomingPins: AnnotationPin[]
): { merged: AnnotationPin[]; added: number; updated: number } {
  const merged: AnnotationPin[] = JSON.parse(JSON.stringify(currentPins || []));
  const indexById = new Map(merged.map((pin, index) => [pin.id, index]));
  let added = 0;
  let updated = 0;

  for (const incoming of incomingPins || []) {
    const existingIdx = indexById.get(incoming.id);
    if (existingIdx === undefined) {
      merged.push(JSON.parse(JSON.stringify(incoming)));
      indexById.set(incoming.id, merged.length - 1);
      added += 1;
      continue;
    }

    const existing = merged[existingIdx];
    const next: AnnotationPin = { ...existing };
    let changed = false;

    if (incoming.status !== existing.status) {
      const existingVersion = existing.updatedAt || existing.createdAt || '';
      const incomingVersion = incoming.updatedAt || incoming.createdAt || '';
      const incomingIsNewer = incomingVersion > existingVersion;
      const incomingIsOlder = incomingVersion < existingVersion;
      const shouldAdoptStatus = incomingIsNewer
        ? true
        : incomingIsOlder
        ? false
        : annotationStatusRank(incoming.status) > annotationStatusRank(existing.status);

      if (shouldAdoptStatus) {
        next.status = incoming.status;
        if (incoming.status === 'open') {
          next.resolvedBy = undefined;
          next.resolvedAt = undefined;
          next.approvedBy = undefined;
          next.approvedAt = undefined;
        } else if (incoming.status === 'resolved') {
          next.resolvedBy = incoming.resolvedBy || existing.resolvedBy;
          next.resolvedAt = incoming.resolvedAt || existing.resolvedAt;
          next.approvedBy = undefined;
          next.approvedAt = undefined;
        } else {
          next.resolvedBy = incoming.resolvedBy || existing.resolvedBy;
          next.resolvedAt = incoming.resolvedAt || existing.resolvedAt;
          next.approvedBy = incoming.approvedBy || existing.approvedBy;
          next.approvedAt = incoming.approvedAt || existing.approvedAt;
        }
        changed = true;
      }
    }

    if (
      incoming.comment.trim().length > 0 &&
      incoming.comment !== existing.comment
    ) {
      next.comment = incoming.comment;
      changed = true;
    }

    if (!existing.targetType && incoming.targetType) {
      next.targetType = incoming.targetType;
      next.targetId = incoming.targetId;
      next.targetLabel = incoming.targetLabel;
      changed = true;
    } else if (
      existing.targetType === incoming.targetType &&
      existing.targetId === incoming.targetId &&
      !existing.targetLabel &&
      incoming.targetLabel
    ) {
      next.targetLabel = incoming.targetLabel;
      changed = true;
    }

    if (incoming.redline && !existing.redline) {
      next.kind = 'redline';
      next.redline = JSON.parse(JSON.stringify(incoming.redline));
      changed = true;
    }

    if (incoming.replies && incoming.replies.length > 0) {
      const existingReplies = existing.replies || [];
      const seen = new Set(existingReplies.map(replyKey));
      const extraReplies: AnnotationReply[] = [];
      for (const reply of incoming.replies) {
        const key = replyKey(reply);
        if (seen.has(key) || !reply.comment.trim()) continue;
        seen.add(key);
        extraReplies.push(JSON.parse(JSON.stringify(reply)));
      }
      if (extraReplies.length > 0) {
        next.replies = [...existingReplies, ...extraReplies];
        changed = true;
      }
    }

    if (changed) {
      next.updatedAt =
        incoming.updatedAt && (!existing.updatedAt || incoming.updatedAt > existing.updatedAt)
          ? incoming.updatedAt
          : existing.updatedAt || incoming.updatedAt;
      merged[existingIdx] = next;
      updated += 1;
    }
  }

  return { merged, added, updated };
}
