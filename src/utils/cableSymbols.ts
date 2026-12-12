import {
  CableConnection,
  CableSymbolCategory,
  CableSymbolVariant,
  CanvasSymbol,
  TextBoxBorderStyle,
} from '../types/cad';
import { Point } from './routing';

export interface SymbolPreset {
  id: string;
  category: CableSymbolCategory;
  variant: CableSymbolVariant;
  name: string;
  shortName: string;
  standardCode: string;
  description: string;
  defaultText: string;
  defaultSubtext?: string;
  defaultOffsetX: number;
  defaultOffsetY: number;
  defaultBorderStyle?: TextBoxBorderStyle;
  defaultColor?: string;
  defaultWidth?: number;
}

export const SYMBOL_PRESETS: SymbolPreset[] = [
  // --- TEXT BOXES ---
  {
    id: 'preset-textbox-callout',
    category: 'textbox',
    variant: 'textbox-callout',
    name: 'Cable Callout Text Box',
    shortName: 'Callout Box',
    standardCode: 'TXT-01',
    description: 'Leader-linked engineering note box attached directly to a cable run.',
    defaultText: 'VERIFY CONDUIT ROUTING',
    defaultSubtext: 'Field Note',
    defaultOffsetX: 0,
    defaultOffsetY: -44,
    defaultBorderStyle: 'solid',
    defaultWidth: 156,
  },
  {
    id: 'preset-textbox-inline',
    category: 'textbox',
    variant: 'textbox-inline',
    name: 'Inline Cable Text Box',
    shortName: 'Inline Box',
    standardCode: 'TXT-02',
    description: 'Compact inline text box centered directly on the cable path.',
    defaultText: 'PLENUM CMP',
    defaultOffsetX: 0,
    defaultOffsetY: 0,
    defaultBorderStyle: 'solid',
    defaultWidth: 108,
  },
  {
    id: 'preset-textbox-note',
    category: 'textbox',
    variant: 'textbox-note',
    name: 'Dashed Spec Note Box',
    shortName: 'Spec Note',
    standardCode: 'TXT-03',
    description: 'Dashed specification callout for pull lengths, VLANs, or termination notes.',
    defaultText: 'VLAN 20 · DANTE PRI',
    defaultSubtext: '1Gbps PoE+',
    defaultOffsetX: 0,
    defaultOffsetY: 42,
    defaultBorderStyle: 'dashed',
    defaultWidth: 164,
  },

  // --- AVIXA STANDARD SCHEMATIC SYMBOLS ---
  {
    id: 'preset-avixa-signal-flag',
    category: 'avixa',
    variant: 'avixa-signal-flag',
    name: 'AVIXA Signal Flow Flag',
    shortName: 'Signal Flag',
    standardCode: 'AVIXA-SF',
    description: 'Directional signal pennant indicating format, resolution, or audio bus.',
    defaultText: '4K60 4:4:4',
    defaultSubtext: 'HDMI 2.0',
    defaultOffsetX: 0,
    defaultOffsetY: -28,
  },
  {
    id: 'preset-avixa-conduit',
    category: 'avixa',
    variant: 'avixa-conduit-callout',
    name: 'Conduit / Raceway Collar',
    shortName: 'Conduit',
    standardCode: 'AVIXA-CND',
    description: 'Oval raceway collar wrapping cable with conduit size & pathway callout.',
    defaultText: '1" EMT',
    defaultSubtext: 'CONDUIT C-01',
    defaultOffsetX: 0,
    defaultOffsetY: -36,
  },
  {
    id: 'preset-avixa-shield-ground',
    category: 'avixa',
    variant: 'avixa-shield-ground',
    name: 'Shield / Drain Ground',
    shortName: 'Shield GND',
    standardCode: 'AVIXA-GND',
    description: 'Shielded cable collar with chassis ground termination at single end.',
    defaultText: 'SHLD GND',
    defaultSubtext: 'RACK END ONLY',
    defaultOffsetX: 0,
    defaultOffsetY: 0,
  },
  {
    id: 'preset-avixa-wall-plate',
    category: 'avixa',
    variant: 'avixa-wall-plate',
    name: 'Wall Plate / Floor Box',
    shortName: 'Wall Plate',
    standardCode: 'AVIXA-WP',
    description: 'Architectural plate / floor box boundary marker crossing the cable.',
    defaultText: 'WP-01',
    defaultSubtext: 'LECTERN BOX',
    defaultOffsetX: 0,
    defaultOffsetY: 0,
  },
  {
    id: 'preset-avixa-rack-boundary',
    category: 'avixa',
    variant: 'avixa-rack-boundary',
    name: 'Patch Panel / Rack Pass',
    shortName: 'Patch Bay',
    standardCode: 'AVIXA-PP',
    description: 'Inline patch bay / rack termination diamond with jack assignment.',
    defaultText: 'PP-01 / J04',
    defaultSubtext: 'RACK 01',
    defaultOffsetX: 0,
    defaultOffsetY: 0,
  },
  {
    id: 'preset-avixa-inline-pad',
    category: 'avixa',
    variant: 'avixa-inline-pad',
    name: 'Inline Pad / Isolator',
    shortName: 'Pad / Iso',
    standardCode: 'AVIXA-ISO',
    description: 'Inline attenuator pad, ground-lift isolator, or balun block on cable.',
    defaultText: '-20dB PAD',
    defaultSubtext: '1:1 ISO',
    defaultOffsetX: 0,
    defaultOffsetY: 0,
  },
  {
    id: 'preset-avixa-bulkhead',
    category: 'avixa',
    variant: 'avixa-bulkhead',
    name: 'Inline Bulkhead Coupler',
    shortName: 'Bulkhead',
    standardCode: 'AVIXA-BH',
    description: 'Mating chevron pass-through coupler / rack bulkhead connector.',
    defaultText: 'BH-01',
    defaultSubtext: 'RJ45 COUP',
    defaultOffsetX: 0,
    defaultOffsetY: 0,
  },
  {
    id: 'preset-avixa-bundle-slash',
    category: 'avixa',
    variant: 'avixa-bundle-slash',
    name: 'Conductor / Bundle Tick',
    shortName: 'Bundle Tick',
    standardCode: 'AVIXA-QTY',
    description: 'CAD diagonal slash tick indicating conductor count or cable bundle quantity.',
    defaultText: '2× CAT6A',
    defaultSubtext: 'SHIELDED',
    defaultOffsetX: 0,
    defaultOffsetY: 0,
  },

  // --- PAGE REFERENCE SYMBOLS ---
  {
    id: 'preset-pageref-out',
    category: 'page-ref',
    variant: 'page-ref-out',
    name: 'Outgoing Page Reference',
    shortName: 'To Sheet →',
    standardCode: 'REF-OUT',
    description: 'Off-page continuation pentagon pointing to a destination drawing sheet.',
    defaultText: 'AV-102',
    defaultSubtext: 'TO SHEET',
    defaultOffsetX: 0,
    defaultOffsetY: 0,
  },
  {
    id: 'preset-pageref-in',
    category: 'page-ref',
    variant: 'page-ref-in',
    name: 'Incoming Page Reference',
    shortName: '← From Sheet',
    standardCode: 'REF-IN',
    description: 'Off-page origin pentagon referencing a source signal from another sheet.',
    defaultText: 'AV-101',
    defaultSubtext: 'FROM SHEET',
    defaultOffsetX: 0,
    defaultOffsetY: 0,
  },
  {
    id: 'preset-pageref-bi',
    category: 'page-ref',
    variant: 'page-ref-bi',
    name: 'Bidirectional Page Ref',
    shortName: '↔ Bi-Dir Ref',
    standardCode: 'REF-BI',
    description: 'Double-pointed off-page reference for bidirectional network/control links.',
    defaultText: 'AV-102',
    defaultSubtext: 'BI-DIR',
    defaultOffsetX: 0,
    defaultOffsetY: 0,
  },
  {
    id: 'preset-pageref-detail',
    category: 'page-ref',
    variant: 'page-ref-detail',
    name: 'Detail Bubble Reference',
    shortName: 'Detail Ref',
    standardCode: 'REF-DTL',
    description: 'Classic CAD split-circle callout bubble (Detail ID over Sheet Number).',
    defaultText: 'AV-102',
    defaultSubtext: 'D-01',
    defaultOffsetX: 0,
    defaultOffsetY: -36,
  },
];

export function getPresetByVariant(variant: CableSymbolVariant): SymbolPreset {
  return SYMBOL_PRESETS.find((p) => p.variant === variant) || SYMBOL_PRESETS[0];
}

export interface PolylinePointResult {
  point: Point;
  t: number;
  segmentIndex: number;
  orientation: 'horizontal' | 'vertical';
  angleDeg: number;
  distance: number;
}

/**
 * Samples a curved cubic bezier path into a dense polyline so curved cables support
 * accurate point projection and symbol sliding just like orthogonal and direct cables.
 */
export function getPolylineSamplePoints(
  cable: CableConnection,
  rawPoints: Point[]
): Point[] {
  if (!rawPoints || rawPoints.length < 2) return rawPoints || [];

  if (cable.lineStyle === 'curved' && rawPoints.length === 2) {
    const p1 = rawPoints[0];
    const p2 = rawPoints[1];
    const dx = Math.abs(p2.x - p1.x);
    const ctrlOffset = Math.max(dx * 0.45, 80);
    const c1 = { x: p1.x + ctrlOffset, y: p1.y };
    const c2 = { x: p2.x - ctrlOffset, y: p2.y };
    const steps = 20;
    const sampled: Point[] = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const mt = 1 - t;
      sampled.push({
        x:
          mt * mt * mt * p1.x +
          3 * mt * mt * t * c1.x +
          3 * mt * t * t * c2.x +
          t * t * t * p2.x,
        y:
          mt * mt * mt * p1.y +
          3 * mt * mt * t * c1.y +
          3 * mt * t * t * c2.y +
          t * t * t * p2.y,
      });
    }
    return sampled;
  }

  return rawPoints;
}

/**
 * Computes the total Euclidean length of a polyline.
 */
export function getPolylineLength(points: Point[]): number {
  if (!points || points.length < 2) return 0;
  let total = 0;
  for (let i = 0; i < points.length - 1; i++) {
    total += Math.hypot(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y);
  }
  return total;
}

/**
 * Evaluates a point and local segment orientation at normalized arc-length parameter t in [0, 1].
 */
export function evaluatePointAlongPolyline(
  points: Point[],
  rawT: number
): Omit<PolylinePointResult, 'distance'> {
  if (!points || points.length === 0) {
    return {
      point: { x: 0, y: 0 },
      t: 0,
      segmentIndex: 0,
      orientation: 'horizontal',
      angleDeg: 0,
    };
  }
  if (points.length === 1) {
    return {
      point: { ...points[0] },
      t: 0,
      segmentIndex: 0,
      orientation: 'horizontal',
      angleDeg: 0,
    };
  }

  const t = Math.max(0, Math.min(1, Number.isFinite(rawT) ? rawT : 0.5));
  const totalLen = getPolylineLength(points);
  if (totalLen < 1e-6) {
    return {
      point: { ...points[0] },
      t,
      segmentIndex: 0,
      orientation: 'horizontal',
      angleDeg: 0,
    };
  }

  const targetDist = t * totalLen;
  let accumulated = 0;

  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const segLen = Math.hypot(b.x - a.x, b.y - a.y);
    if (segLen < 1e-6) continue;

    if (accumulated + segLen >= targetDist || i === points.length - 2) {
      const localT = Math.max(0, Math.min(1, (targetDist - accumulated) / segLen));
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const orientation: 'horizontal' | 'vertical' =
        Math.abs(dy) > Math.abs(dx) ? 'vertical' : 'horizontal';
      const angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
      return {
        point: {
          x: a.x + dx * localT,
          y: a.y + dy * localT,
        },
        t,
        segmentIndex: i,
        orientation,
        angleDeg,
      };
    }

    accumulated += segLen;
  }

  const last = points[points.length - 1];
  return {
    point: { ...last },
    t: 1,
    segmentIndex: points.length - 2,
    orientation: 'horizontal',
    angleDeg: 0,
  };
}

/**
 * Projects an arbitrary canvas point onto a polyline and returns the closest point,
 * normalized arc-length t in [0, 1], perpendicular distance, and segment orientation.
 */
export function projectPointOntoPolyline(
  target: Point,
  points: Point[],
  clampEdgeMargin: number = 0.04
): PolylinePointResult {
  if (!points || points.length === 0) {
    return {
      point: { x: target.x, y: target.y },
      t: 0.5,
      segmentIndex: 0,
      orientation: 'horizontal',
      angleDeg: 0,
      distance: Infinity,
    };
  }
  if (points.length === 1) {
    return {
      point: { ...points[0] },
      t: 0.5,
      segmentIndex: 0,
      orientation: 'horizontal',
      angleDeg: 0,
      distance: Math.hypot(target.x - points[0].x, target.y - points[0].y),
    };
  }

  const totalLen = getPolylineLength(points);
  if (totalLen < 1e-6) {
    return {
      point: { ...points[0] },
      t: 0.5,
      segmentIndex: 0,
      orientation: 'horizontal',
      angleDeg: 0,
      distance: Math.hypot(target.x - points[0].x, target.y - points[0].y),
    };
  }

  let bestDist = Infinity;
  let bestPoint: Point = { ...points[0] };
  let bestArcLen = 0;
  let bestSegIdx = 0;
  let bestOrientation: 'horizontal' | 'vertical' = 'horizontal';
  let bestAngleDeg = 0;

  let accumulated = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const segLenSq = dx * dx + dy * dy;
    const segLen = Math.sqrt(segLenSq);

    if (segLen < 1e-6) continue;

    let localT = ((target.x - a.x) * dx + (target.y - a.y) * dy) / segLenSq;
    localT = Math.max(0, Math.min(1, localT));

    const projX = a.x + dx * localT;
    const projY = a.y + dy * localT;
    const dist = Math.hypot(target.x - projX, target.y - projY);

    if (dist < bestDist) {
      bestDist = dist;
      bestPoint = { x: projX, y: projY };
      bestArcLen = accumulated + localT * segLen;
      bestSegIdx = i;
      bestOrientation = Math.abs(dy) > Math.abs(dx) ? 'vertical' : 'horizontal';
      bestAngleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
    }

    accumulated += segLen;
  }

  const rawT = bestArcLen / totalLen;
  const minT = Math.max(0, Math.min(0.45, clampEdgeMargin));
  const maxT = 1 - minT;
  const clampedT = Math.max(minT, Math.min(maxT, rawT));

  // If clamped, re-evaluate point at clampedT so symbol stays away from port terminals
  if (Math.abs(clampedT - rawT) > 1e-4) {
    const evalRes = evaluatePointAlongPolyline(points, clampedT);
    return {
      ...evalRes,
      distance: bestDist,
    };
  }

  return {
    point: bestPoint,
    t: Math.round(clampedT * 1000) / 1000,
    segmentIndex: bestSegIdx,
    orientation: bestOrientation,
    angleDeg: bestAngleDeg,
    distance: bestDist,
  };
}

export interface NearestCableMatch {
  cableId: string;
  projection: PolylinePointResult;
}

/**
 * Finds the nearest cable to a canvas point within maxDistance pixels.
 */
export function findNearestCableForPoint(
  target: Point,
  cablePolylines: Map<string, Point[]>,
  maxDistance: number = 48
): NearestCableMatch | null {
  let best: NearestCableMatch | null = null;

  cablePolylines.forEach((pts, cableId) => {
    if (!pts || pts.length < 2) return;
    const proj = projectPointOntoPolyline(target, pts);
    if (proj.distance <= maxDistance && (!best || proj.distance < best.projection.distance)) {
      best = { cableId, projection: proj };
    }
  });

  return best;
}

export interface ResolvedSymbolGeometry {
  /** Anchor point directly on the cable (or equal to symbol center if unattached) */
  anchor: Point;
  /** Visual center of the symbol body (anchor + offset) */
  position: Point;
  /** Whether the symbol is actively attached to a routed cable */
  isAttached: boolean;
  /** Orientation of the cable segment at anchor ('horizontal' or 'vertical') */
  orientation: 'horizontal' | 'vertical';
  /** Stroke/accent color resolved from symbol override or attached cable */
  resolvedColor: string;
  /** Attached cable tag if attached */
  attachedCableTag?: string;
}

/**
 * Computes exact rendered geometry for a CanvasSymbol, dynamically following its
 * attached cable's routed polyline whenever devices or bends move.
 */
export function resolveSymbolWorldPosition(
  symbol: CanvasSymbol,
  cables: CableConnection[],
  cablePolylines: Map<string, Point[]>
): ResolvedSymbolGeometry {
  const defaultColor = symbol.color || '#38bdf8';

  if (symbol.attachedCableId) {
    const cable = cables.find((c) => c.id === symbol.attachedCableId);
    const pts = cablePolylines.get(symbol.attachedCableId);

    if (cable && pts && pts.length >= 2) {
      const t = symbol.cablePositionT ?? 0.5;
      const evalRes = evaluatePointAlongPolyline(pts, t);
      const offsetX = symbol.offsetX ?? 0;
      const offsetY = symbol.offsetY ?? 0;
      const inheritColor = symbol.inheritCableColor !== false;

      return {
        anchor: evalRes.point,
        position: {
          x: evalRes.point.x + offsetX,
          y: evalRes.point.y + offsetY,
        },
        isAttached: true,
        orientation: evalRes.orientation,
        resolvedColor: inheritColor ? cable.color || defaultColor : defaultColor,
        attachedCableTag: cable.cableIdTag,
      };
    }
  }

  return {
    anchor: { x: symbol.x, y: symbol.y },
    position: { x: symbol.x, y: symbol.y },
    isAttached: false,
    orientation: 'horizontal',
    resolvedColor: defaultColor,
  };
}

/**
 * Creates a new CanvasSymbol from a preset, optionally attached to a cable at position t.
 */
export function createSymbolFromPreset(
  preset: SymbolPreset,
  options: {
    x: number;
    y: number;
    attachedCableId?: string | null;
    cablePositionT?: number;
    targetSheetNumber?: string;
    targetSheetId?: string;
  }
): CanvasSymbol {
  const isAttached = Boolean(options.attachedCableId);
  return {
    id: `sym-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
    category: preset.category,
    variant: preset.variant,
    text:
      preset.category === 'page-ref' && options.targetSheetNumber
        ? options.targetSheetNumber
        : preset.defaultText,
    subtext: preset.defaultSubtext,
    attachedCableId: options.attachedCableId ?? null,
    cablePositionT: isAttached ? options.cablePositionT ?? 0.5 : undefined,
    offsetX: isAttached ? preset.defaultOffsetX : 0,
    offsetY: isAttached ? preset.defaultOffsetY : 0,
    x: Math.round(options.x / 10) * 10,
    y: Math.round(options.y / 10) * 10,
    targetSheetId: options.targetSheetId,
    sheetZone: preset.category === 'page-ref' ? 'A1' : undefined,
    color: preset.defaultColor || '#38bdf8',
    inheritCableColor: true,
    borderStyle: preset.defaultBorderStyle || 'solid',
    fontSize: 9,
    width: preset.defaultWidth,
  };
}

/**
 * Returns whether a symbol variant typically renders with a leader line when offset from the cable.
 */
export function supportsLeaderLine(variant: CableSymbolVariant): boolean {
  return (
    variant === 'textbox-callout' ||
    variant === 'textbox-note' ||
    variant === 'textbox-inline' ||
    variant === 'avixa-conduit-callout' ||
    variant === 'avixa-signal-flag' ||
    variant === 'page-ref-out' ||
    variant === 'page-ref-in' ||
    variant === 'page-ref-bi' ||
    variant === 'page-ref-detail'
  );
}
