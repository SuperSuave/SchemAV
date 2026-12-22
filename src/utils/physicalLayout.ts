import {
  CableConnection,
  CableLengthEstimate,
  CanvasSheet,
  EuroblockDisplayMode,
  LengthEstimateSettings,
  LengthSource,
  LocationRouteLink,
  LocationRouteType,
  LocationZoneKind,
  MeasurementSystem,
  PhysicalLayout,
  PhysicalLocationNode,
  PlacedDevice,
} from '../types/cad';
import {
  DEFAULT_LENGTH_ESTIMATE_SETTINGS,
  METERS_PER_FOOT,
  getCableLengthUnit,
} from './measurementUnits';
import {
  LOCATION_ZONE_KIND_LABELS,
  getEnclosedDevices,
  inferLocationZoneKind,
  normalizeBaseLocation,
} from './locationGroups';
import { buildWiredPortMap } from './euroblock';
import { getUniqueProjectCables } from './commissioning';

export const MAP_CARD_WIDTH = 224;
export const MAP_CARD_HEIGHT = 120;
export const MAP_CANVAS_WIDTH = 1000;
export const MAP_CANVAS_MIN_HEIGHT = 660;
export const MAP_AUTO_PADDING_X = 44;
export const MAP_AUTO_PADDING_Y = 44;
export const MAP_AUTO_GAP_X = 64;
export const MAP_AUTO_GAP_Y = 64;
export const MAP_AUTO_COLUMNS = 3;

/** Default new route: 30 ft horizontal run, no vertical drop. */
export const DEFAULT_ROUTE_HORIZONTAL_METERS = 30 * METERS_PER_FOOT;
/** Default new route: 10 ft horizontal run. */
export const DEFAULT_ROUTE_SHORT_HORIZONTAL_METERS = 10 * METERS_PER_FOOT;

export const LOCATION_ROUTE_TYPE_LABELS: Record<LocationRouteType, string> = {
  'cable-tray': 'Cable tray / J-hook',
  conduit: 'Conduit',
  'floor-box': 'Floor box / under-floor',
  'wall-chase': 'Wall chase',
  'free-air': 'Free air / exposed',
  other: 'Other',
};

export const LOCATION_ROUTE_TYPES = Object.keys(
  LOCATION_ROUTE_TYPE_LABELS
) as LocationRouteType[];

export interface LocationDeviceRef {
  sheetId: string;
  sheetNumber: string;
  sheetName: string;
  device: PlacedDevice;
}

export interface ProjectLocation {
  key: string;
  name: string;
  kind: LocationZoneKind;
  source: 'zone' | 'location' | 'unassigned';
  sheetIds: string[];
  sheetNumbers: string[];
  devices: LocationDeviceRef[];
  deviceIds: string[];
}

export interface LocationDerivation {
  locations: ProjectLocation[];
  locationByKey: Map<string, ProjectLocation>;
  deviceLocationKeyById: Map<string, string>;
}

export interface LocationMapNode extends ProjectLocation {
  x: number;
  y: number;
}

export interface LocationRouteSummary {
  link: LocationRouteLink;
  fromName: string;
  toName: string;
  totalMeters: number;
  cableCount: number;
}

export interface CableLocationEstimateRow {
  cable: CableConnection;
  fromDevice?: PlacedDevice;
  toDevice?: PlacedDevice;
  fromLocationKey?: string;
  toLocationKey?: string;
  fromLocationName: string;
  toLocationName: string;
  estimate: CableLengthEstimate;
  routeLabel: string;
  currentMeters: number;
  /** "unset" means no explicit source yet; the stored length is still eligible for estimates. */
  currentSource: LengthSource | 'unset';
  deltaMeters: number | null;
  needsUpdate: boolean;
}

export interface UnroutedLocationPair {
  fromKey: string;
  toKey: string;
  fromName: string;
  toName: string;
  count: number;
}

export interface PhysicalLayoutAnalysis {
  locations: ProjectLocation[];
  nodes: LocationMapNode[];
  links: LocationRouteLink[];
  settings: LengthEstimateSettings;
  locationByKey: Map<string, ProjectLocation>;
  cableRows: CableLocationEstimateRow[];
  routeSummaries: LocationRouteSummary[];
  unroutedPairs: UnroutedLocationPair[];
  stats: {
    locationCount: number;
    routeCount: number;
    cableCount: number;
    estimatedCableCount: number;
    unroutedCableCount: number;
    unresolvedCableCount: number;
    pendingUpdateCount: number;
    unroutedPairCount: number;
  };
}

export interface CableLengthUpdate {
  cableId: string;
  plannedMeters: number;
  estimate: CableLengthEstimate;
}

export interface RoutePathResult {
  locationKeys: string[];
  linkIds: string[];
  links: LocationRouteLink[];
}

/**
 * Builds a stable key from a zone name or device location label.
 * Rack-unit suffixes are stripped so "AV Rack 01 / U14" and "AV Rack 01" match.
 */
export function makeLocationKey(label?: string | null): string | null {
  const base = normalizeBaseLocation(label || undefined);
  if (!base) return null;
  return `loc:${base.replace(/\s+/g, ' ').trim().toLowerCase()}`;
}

export function getLocationKindLabel(kind: LocationZoneKind): string {
  return LOCATION_ZONE_KIND_LABELS[kind] || 'Location';
}

function normalizeLengthSettings(
  settings?: Partial<LengthEstimateSettings> | null
): LengthEstimateSettings {
  const defaults = DEFAULT_LENGTH_ESTIMATE_SETTINGS;
  const safeNumber = (value: unknown, fallback: number, min: number, max: number) => {
    if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
    return Math.min(max, Math.max(min, value));
  };
  return {
    sameLocationMeters: safeNumber(
      settings?.sameLocationMeters,
      defaults.sameLocationMeters,
      0,
      10000
    ),
    endpointLoopMeters: safeNumber(
      settings?.endpointLoopMeters,
      defaults.endpointLoopMeters,
      0,
      1000
    ),
    slackPercent: safeNumber(settings?.slackPercent, defaults.slackPercent, 0, 100),
    roundingIncrementMeters: safeNumber(
      settings?.roundingIncrementMeters,
      defaults.roundingIncrementMeters,
      0,
      10000
    ),
  };
}

export function createDefaultPhysicalLayout(): PhysicalLayout {
  return {
    nodes: [],
    links: [],
    settings: { ...DEFAULT_LENGTH_ESTIMATE_SETTINGS },
  };
}

/** Cleans stored layout data and removes invalid or duplicate entries. */
export function normalizePhysicalLayout(layout?: PhysicalLayout | null): PhysicalLayout {
  if (!layout || typeof layout !== 'object') {
    return createDefaultPhysicalLayout();
  }

  const nodes: PhysicalLocationNode[] = [];
  const seenNodeKeys = new Set<string>();
  if (Array.isArray(layout.nodes)) {
    for (const node of layout.nodes) {
      if (
        !node ||
        typeof node.key !== 'string' ||
        !node.key.trim() ||
        !Number.isFinite(node.x) ||
        !Number.isFinite(node.y)
      ) {
        continue;
      }
      if (seenNodeKeys.has(node.key)) continue;
      seenNodeKeys.add(node.key);
      nodes.push({ key: node.key, x: Math.max(0, node.x), y: Math.max(0, node.y) });
    }
  }

  const links: LocationRouteLink[] = [];
  const seenLinkIds = new Set<string>();
  const seenPairs = new Set<string>();
  if (Array.isArray(layout.links)) {
    for (const raw of layout.links) {
      if (
        !raw ||
        typeof raw.fromLocationKey !== 'string' ||
        typeof raw.toLocationKey !== 'string' ||
        raw.fromLocationKey === raw.toLocationKey
      ) {
        continue;
      }
      const from = raw.fromLocationKey;
      const to = raw.toLocationKey;
      const pairKey = from < to ? `${from}|${to}` : `${to}|${from}`;
      if (seenPairs.has(pairKey)) continue;

      const id =
        typeof raw.id === 'string' && raw.id.trim()
          ? raw.id.trim()
          : `route-${from}-${to}`.replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 90);
      if (seenLinkIds.has(id)) continue;
      seenLinkIds.add(id);
      seenPairs.add(pairKey);

      const routeType =
        raw.routeType && LOCATION_ROUTE_TYPES.includes(raw.routeType)
          ? raw.routeType
          : undefined;

      links.push({
        id,
        fromLocationKey: from,
        toLocationKey: to,
        horizontalMeters:
          Number.isFinite(raw.horizontalMeters) && raw.horizontalMeters > 0
            ? raw.horizontalMeters
            : 0,
        verticalMeters:
          Number.isFinite(raw.verticalMeters) && raw.verticalMeters > 0
            ? raw.verticalMeters
            : 0,
        routeType,
        notes: typeof raw.notes === 'string' ? raw.notes : undefined,
      });
    }
  }

  return {
    nodes,
    links,
    settings: normalizeLengthSettings(layout.settings),
  };
}

interface WorkingLocation extends ProjectLocation {
  firstSeenIndex: number;
}

/**
 * Derives physical locations from:
 * 1. Location zones on every sheet (with their enclosed devices),
 * 2. Device location labels for devices outside a zone,
 * 3. A per-sheet "Unassigned" bucket for devices with no location.
 *
 * Locations with the same normalized name merge across sheets.
 */
export function deriveProjectLocations(
  sheets: CanvasSheet[],
  euroblockMode: EuroblockDisplayMode = 'wired'
): LocationDerivation {
  const locationMap = new Map<string, WorkingLocation>();
  const deviceLocationKeyById = new Map<string, string>();
  let firstSeenCounter = 0;

  const addLocation = (
    key: string,
    name: string,
    kind: LocationZoneKind,
    source: ProjectLocation['source'],
    sheet: CanvasSheet
  ): WorkingLocation => {
    const sheetNumber = sheet.sheetNumber || sheet.name || 'Sheet';
    let loc = locationMap.get(key);
    if (!loc) {
      loc = {
        key,
        name,
        kind,
        source,
        sheetIds: [],
        sheetNumbers: [],
        devices: [],
        deviceIds: [],
        firstSeenIndex: firstSeenCounter++,
      };
      locationMap.set(key, loc);
    } else if (loc.source !== 'zone' && source === 'zone') {
      // Explicit zone metadata is stronger than an inferred device-location label.
      loc.name = name;
      loc.kind = kind;
      loc.source = 'zone';
    }

    if (!loc.sheetIds.includes(sheet.id)) {
      loc.sheetIds.push(sheet.id);
    }
    if (sheetNumber && !loc.sheetNumbers.includes(sheetNumber)) {
      loc.sheetNumbers.push(sheetNumber);
    }
    return loc;
  };

  const addDeviceToLocation = (
    loc: WorkingLocation,
    sheet: CanvasSheet,
    device: PlacedDevice
  ) => {
    if (loc.deviceIds.includes(device.id)) return;
    loc.deviceIds.push(device.id);
    loc.devices.push({
      sheetId: sheet.id,
      sheetNumber: sheet.sheetNumber || sheet.name || 'Sheet',
      sheetName: sheet.name || 'Sheet',
      device,
    });
  };

  for (const sheet of sheets) {
    const devices = sheet.devices || [];
    const zones = sheet.locationGroups || [];

    // Pass 1: explicit zones, including empty zones so routes can be prepared early.
    if (zones.length > 0) {
      const wiredMap = buildWiredPortMap(sheet.cables || []);
      for (const zone of zones) {
        const rawName = (zone.name || '').trim() || 'Location Zone';
        const key =
          makeLocationKey(rawName) || `zone:${sheet.id}:${zone.id}`;
        const loc = addLocation(key, rawName, zone.kind, 'zone', sheet);
        const enclosed = getEnclosedDevices(
          zone,
          devices,
          zones,
          wiredMap,
          euroblockMode
        );
        for (const device of enclosed) {
          deviceLocationKeyById.set(device.id, loc.key);
          addDeviceToLocation(loc, sheet, device);
        }
      }
    }

    // Pass 2: devices outside zones use their location label, else Unassigned.
    for (const device of devices) {
      if (deviceLocationKeyById.has(device.id)) continue;
      const baseName = normalizeBaseLocation(device.location);
      let loc: WorkingLocation;
      if (baseName) {
        const key = makeLocationKey(baseName) || `loc:${baseName.toLowerCase()}`;
        loc = addLocation(
          key,
          baseName,
          inferLocationZoneKind(baseName),
          'location',
          sheet
        );
      } else {
        const sheetLabel = sheet.sheetNumber || sheet.name || 'Sheet';
        const key = `unassigned:${sheet.id}`;
        loc = addLocation(
          key,
          `Unassigned (${sheetLabel})`,
          'custom',
          'unassigned',
          sheet
        );
      }
      deviceLocationKeyById.set(device.id, loc.key);
      addDeviceToLocation(loc, sheet, device);
    }
  }

  const locations: ProjectLocation[] = Array.from(locationMap.values())
    .sort((a, b) => a.firstSeenIndex - b.firstSeenIndex)
    .map(({ firstSeenIndex: _firstSeenIndex, ...loc }) => loc);

  return {
    locations,
    locationByKey: new Map(locations.map((loc) => [loc.key, loc])),
    deviceLocationKeyById,
  };
}

/** False layout grid used only for readability; it never implies physical scale. */
export function getAutoNodePosition(index: number): { x: number; y: number } {
  const col = index % MAP_AUTO_COLUMNS;
  const row = Math.floor(index / MAP_AUTO_COLUMNS);
  return {
    x: MAP_AUTO_PADDING_X + col * (MAP_CARD_WIDTH + MAP_AUTO_GAP_X),
    y: MAP_AUTO_PADDING_Y + row * (MAP_CARD_HEIGHT + MAP_AUTO_GAP_Y),
  };
}

/** Applies saved card positions or assigns a readable starting grid position. */
export function resolveMapNodes(
  locations: ProjectLocation[],
  savedNodes: PhysicalLocationNode[]
): LocationMapNode[] {
  const savedByKey = new Map(savedNodes.map((node) => [node.key, node]));
  return locations.map((loc, index) => {
    const saved = savedByKey.get(loc.key);
    const fallback = getAutoNodePosition(index);
    return {
      ...loc,
      x: saved ? Math.max(0, saved.x) : fallback.x,
      y: saved ? Math.max(0, saved.y) : fallback.y,
    };
  });
}

export function computeMapCanvasHeight(nodes: Array<{ y: number }>): number {
  if (nodes.length === 0) return MAP_CANVAS_MIN_HEIGHT;
  const maxBottom = Math.max(...nodes.map((node) => node.y + MAP_CARD_HEIGHT + 48));
  return Math.max(MAP_CANVAS_MIN_HEIGHT, Math.ceil(maxBottom));
}

export function computeMapCanvasWidth(nodes: Array<{ x: number }>): number {
  if (nodes.length === 0) return MAP_CANVAS_WIDTH;
  const maxRight = Math.max(...nodes.map((node) => node.x + MAP_CARD_WIDTH + 48));
  return Math.max(MAP_CANVAS_WIDTH, Math.ceil(maxRight));
}

/** Creates a new route link with sensible starting values. */
export function createRouteLink(
  fromLocationKey: string,
  toLocationKey: string,
  options: {
    id?: string;
    horizontalMeters?: number;
    verticalMeters?: number;
    routeType?: LocationRouteType;
    notes?: string;
  } = {}
): LocationRouteLink {
  return {
    id:
      options.id ||
      `route-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    fromLocationKey,
    toLocationKey,
    horizontalMeters:
      options.horizontalMeters ?? DEFAULT_ROUTE_HORIZONTAL_METERS,
    verticalMeters: options.verticalMeters ?? 0,
    routeType: options.routeType ?? 'cable-tray',
    notes: options.notes,
  };
}

/** Finds an existing route link between two locations, in either direction. */
export function findRouteLinkBetween(
  links: LocationRouteLink[],
  a: string,
  b: string
): LocationRouteLink | undefined {
  return links.find(
    (link) =>
      (link.fromLocationKey === a && link.toLocationKey === b) ||
      (link.fromLocationKey === b && link.toLocationKey === a)
  );
}

/**
 * Finds the shortest route path between two locations using total link length
 * (horizontal run + vertical drop) as the cost. Links are bidirectional.
 */
export function findShortestRoute(
  fromKey: string,
  toKey: string,
  links: LocationRouteLink[],
  allowedKeys?: Set<string>
): RoutePathResult | null {
  if (!fromKey || !toKey) return null;
  if (fromKey === toKey) {
    return { locationKeys: [fromKey], linkIds: [], links: [] };
  }
  if (allowedKeys && (!allowedKeys.has(fromKey) || !allowedKeys.has(toKey))) {
    return null;
  }

  interface Edge {
    to: string;
    link: LocationRouteLink;
    weight: number;
  }

  const adjacency = new Map<string, Edge[]>();
  const nodeOrder: string[] = [];
  const registerNode = (key: string) => {
    if (!adjacency.has(key)) {
      adjacency.set(key, []);
      nodeOrder.push(key);
    }
  };

  for (const link of links) {
    const a = link.fromLocationKey;
    const b = link.toLocationKey;
    if (!a || !b || a === b) continue;
    if (allowedKeys && (!allowedKeys.has(a) || !allowedKeys.has(b))) continue;
    registerNode(a);
    registerNode(b);
    const weight =
      Math.max(0, link.horizontalMeters) + Math.max(0, link.verticalMeters);
    // A route with no measured distance is incomplete and cannot be used in a
    // length estimate until the user enters horizontal or vertical distance.
    if (weight <= 1e-9) continue;
    adjacency.get(a)!.push({ to: b, link, weight });
    adjacency.get(b)!.push({ to: a, link, weight });
  }

  if (!adjacency.has(fromKey) || !adjacency.has(toKey)) return null;

  const dist = new Map<string, number>();
  const previous = new Map<string, { from: string; link: LocationRouteLink }>();
  const visited = new Set<string>();
  dist.set(fromKey, 0);

  while (true) {
    let current: string | null = null;
    let best = Infinity;
    for (const key of nodeOrder) {
      if (visited.has(key)) continue;
      const d = dist.get(key);
      if (d !== undefined && d < best - 1e-12) {
        best = d;
        current = key;
      }
    }
    if (current === null) break;
    if (current === toKey) break;
    visited.add(current);

    for (const edge of adjacency.get(current) || []) {
      if (visited.has(edge.to)) continue;
      const alt = best + edge.weight;
      const existing = dist.get(edge.to);
      if (existing === undefined || alt < existing - 1e-12) {
        dist.set(edge.to, alt);
        previous.set(edge.to, { from: current, link: edge.link });
      }
    }
  }

  if (!dist.has(toKey)) return null;

  const locationKeys: string[] = [toKey];
  const routeLinks: LocationRouteLink[] = [];
  let cursor = toKey;
  while (cursor !== fromKey) {
    const step = previous.get(cursor);
    if (!step) return null;
    routeLinks.unshift(step.link);
    locationKeys.unshift(step.from);
    cursor = step.from;
  }

  return {
    locationKeys,
    linkIds: routeLinks.map((link) => link.id),
    links: routeLinks,
  };
}

function emptyEstimate(
  status: 'unrouted' | 'unresolved',
  settings: LengthEstimateSettings
): CableLengthEstimate {
  return {
    status,
    sameLocation: false,
    routeLocationKeys: [],
    routeLinkIds: [],
    routeHorizontalMeters: 0,
    routeVerticalMeters: 0,
    baseMeters: 0,
    endpointLoopTotalMeters: 0,
    subtotalMeters: 0,
    slackPercent: settings.slackPercent,
    slackMeters: 0,
    rawMeters: 0,
    roundingIncrementMeters: settings.roundingIncrementMeters,
    plannedMeters: null,
  };
}

function roundMeters(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/**
 * Calculates a planned cable length from routes and length rules.
 *
 * Formula:
 *   subtotal = base route length + (2 x endpoint loop)
 *   raw      = subtotal x (1 + slack%)
 *   planned  = raw rounded up to the rounding step (when enabled)
 */
export function computeCableEstimate(params: {
  fromLocationKey?: string | null;
  toLocationKey?: string | null;
  links: LocationRouteLink[];
  settings?: Partial<LengthEstimateSettings> | null;
  allowedLocationKeys?: Set<string>;
}): CableLengthEstimate {
  const settings = normalizeLengthSettings(params.settings);
  const fromKey = params.fromLocationKey || '';
  const toKey = params.toLocationKey || '';

  if (!fromKey || !toKey) {
    return emptyEstimate('unresolved', settings);
  }
  if (
    params.allowedLocationKeys &&
    (!params.allowedLocationKeys.has(fromKey) ||
      !params.allowedLocationKeys.has(toKey))
  ) {
    return emptyEstimate('unresolved', settings);
  }

  const sameLocation = fromKey === toKey;
  let routeLocationKeys: string[];
  let routeLinkIds: string[];
  let routeHorizontal = 0;
  let routeVertical = 0;

  if (sameLocation) {
    routeLocationKeys = [fromKey];
    routeLinkIds = [];
  } else {
    const path = findShortestRoute(
      fromKey,
      toKey,
      params.links,
      params.allowedLocationKeys
    );
    if (!path) {
      return emptyEstimate('unrouted', settings);
    }
    routeLocationKeys = path.locationKeys;
    routeLinkIds = path.linkIds;
    for (const link of path.links) {
      routeHorizontal += Math.max(0, link.horizontalMeters);
      routeVertical += Math.max(0, link.verticalMeters);
    }
    if (routeHorizontal + routeVertical <= 1e-9) {
      return emptyEstimate('unrouted', settings);
    }
  }

  const baseMeters = sameLocation
    ? settings.sameLocationMeters
    : routeHorizontal + routeVertical;
  const endpointLoopTotalMeters = settings.endpointLoopMeters * 2;
  const subtotalMeters = baseMeters + endpointLoopTotalMeters;
  const slackMeters = subtotalMeters * (settings.slackPercent / 100);
  const rawMeters = subtotalMeters + slackMeters;
  const increment = settings.roundingIncrementMeters;
  const plannedMeters =
    increment > 0
      ? Math.ceil((rawMeters - 1e-9) / increment) * increment
      : rawMeters;

  return {
    status: 'estimated',
    sameLocation,
    routeLocationKeys,
    routeLinkIds,
    routeHorizontalMeters: roundMeters(routeHorizontal),
    routeVerticalMeters: roundMeters(routeVertical),
    baseMeters: roundMeters(baseMeters),
    endpointLoopTotalMeters: roundMeters(endpointLoopTotalMeters),
    subtotalMeters: roundMeters(subtotalMeters),
    slackPercent: settings.slackPercent,
    slackMeters: roundMeters(slackMeters),
    rawMeters: roundMeters(rawMeters),
    roundingIncrementMeters: settings.roundingIncrementMeters,
    plannedMeters: roundMeters(plannedMeters),
  };
}

function deterministicEstimateEqual(
  stored: CableLengthEstimate | undefined,
  fresh: CableLengthEstimate,
  currentMeters: number
): boolean {
  if (!stored || stored.status !== 'estimated') return false;
  if (!Number.isFinite(stored.plannedMeters) || stored.plannedMeters === null) return false;
  if (Math.abs(stored.plannedMeters - currentMeters) > 0.001) return false;
  // Property order is deterministic for freshly computed estimates, and JSON
  // preserved it through save/load. Any route, rule, or breakdown change
  // therefore marks the stored estimate as stale.
  return JSON.stringify(stored) === JSON.stringify(fresh);
}

function routeLabelForEstimate(
  estimate: CableLengthEstimate,
  locationByKey: Map<string, ProjectLocation>
): string {
  if (estimate.status === 'unresolved') return 'Unresolved endpoint';
  if (estimate.status === 'unrouted') return 'Route needed';
  return estimate.routeLocationKeys
    .map((key) => locationByKey.get(key)?.name || key)
    .join(' → ');
}

/**
 * Full project analysis used by the Location Map, length estimates, and PDF export.
 */
export function analyzePhysicalLayout(
  sheets: CanvasSheet[],
  layoutInput: PhysicalLayout | undefined | null,
  euroblockMode: EuroblockDisplayMode = 'wired'
): PhysicalLayoutAnalysis {
  const layout = normalizePhysicalLayout(layoutInput);
  const derivation = deriveProjectLocations(sheets, euroblockMode);
  const { locations, locationByKey, deviceLocationKeyById } = derivation;
  const allowedLocationKeys = new Set(locations.map((loc) => loc.key));

  const links = layout.links.filter(
    (link) =>
      allowedLocationKeys.has(link.fromLocationKey) &&
      allowedLocationKeys.has(link.toLocationKey)
  );
  const nodes = resolveMapNodes(locations, layout.nodes);

  const uniqueCables = getUniqueProjectCables(sheets);
  const cableRows: CableLocationEstimateRow[] = uniqueCables.map((entry) => {
    const fromDevice = entry.fromDevice;
    const toDevice = entry.toDevice;
    const fromLocationKey = fromDevice
      ? deviceLocationKeyById.get(fromDevice.id)
      : undefined;
    const toLocationKey = toDevice
      ? deviceLocationKeyById.get(toDevice.id)
      : undefined;

    const fromLoc = fromLocationKey ? locationByKey.get(fromLocationKey) : undefined;
    const toLoc = toLocationKey ? locationByKey.get(toLocationKey) : undefined;
    const fromLocationName = fromLoc
      ? fromLoc.name
      : fromDevice
      ? 'Unassigned'
      : 'Unknown device';
    const toLocationName = toLoc ? toLoc.name : toDevice ? 'Unassigned' : 'Unknown device';

    const estimate = computeCableEstimate({
      fromLocationKey,
      toLocationKey,
      links,
      settings: layout.settings,
      allowedLocationKeys,
    });

    const currentMeters =
      typeof entry.cable.lengthMeters === 'number' && Number.isFinite(entry.cable.lengthMeters)
        ? Math.max(0, entry.cable.lengthMeters)
        : 5.0;
    const currentSource: LengthSource | 'unset' =
      entry.cable.lengthSource === 'estimated'
        ? 'estimated'
        : entry.cable.lengthSource === 'manual'
        ? 'manual'
        : 'unset';
    const deltaMeters =
      estimate.plannedMeters !== null
        ? roundMeters(estimate.plannedMeters - currentMeters)
        : null;
    const needsUpdate =
      estimate.status === 'estimated' &&
      (currentSource !== 'estimated' ||
        !deterministicEstimateEqual(entry.cable.lengthEstimate, estimate, currentMeters) ||
        (deltaMeters !== null && Math.abs(deltaMeters) > 0.001));

    return {
      cable: entry.cable,
      fromDevice,
      toDevice,
      fromLocationKey,
      toLocationKey,
      fromLocationName,
      toLocationName,
      estimate,
      routeLabel: routeLabelForEstimate(estimate, locationByKey),
      currentMeters,
      currentSource,
      deltaMeters,
      needsUpdate,
    };
  });

  const routeSummaries: LocationRouteSummary[] = links.map((link) => ({
    link,
    fromName: locationByKey.get(link.fromLocationKey)?.name || link.fromLocationKey,
    toName: locationByKey.get(link.toLocationKey)?.name || link.toLocationKey,
    totalMeters: Math.max(0, link.horizontalMeters) + Math.max(0, link.verticalMeters),
    cableCount: cableRows.filter((row) =>
      row.estimate.routeLinkIds.includes(link.id)
    ).length,
  }));

  const unroutedMap = new Map<string, UnroutedLocationPair>();
  for (const row of cableRows) {
    if (row.estimate.status !== 'unrouted') continue;
    if (!row.fromLocationKey || !row.toLocationKey) continue;
    const pairKey = [row.fromLocationKey, row.toLocationKey].sort().join('|');
    const existing = unroutedMap.get(pairKey);
    if (existing) {
      existing.count += 1;
    } else {
      unroutedMap.set(pairKey, {
        fromKey: row.fromLocationKey,
        toKey: row.toLocationKey,
        fromName: row.fromLocationName,
        toName: row.toLocationName,
        count: 1,
      });
    }
  }

  const estimatedCableCount = cableRows.filter(
    (row) => row.estimate.status === 'estimated'
  ).length;
  const unroutedCableCount = cableRows.filter(
    (row) => row.estimate.status === 'unrouted'
  ).length;
  const unresolvedCableCount = cableRows.filter(
    (row) => row.estimate.status === 'unresolved'
  ).length;
  const pendingUpdateCount = getDefaultIncludedCableIds({ cableRows }).size;

  return {
    locations,
    nodes,
    links,
    settings: layout.settings,
    locationByKey,
    cableRows,
    routeSummaries,
    unroutedPairs: Array.from(unroutedMap.values()),
    stats: {
      locationCount: locations.length,
      routeCount: links.length,
      cableCount: cableRows.length,
      estimatedCableCount,
      unroutedCableCount,
      unresolvedCableCount,
      pendingUpdateCount,
      unroutedPairCount: unroutedMap.size,
    },
  };
}

/**
 * Cables checked by default in the Apply Estimates table:
 * - Routeable cable estimates,
 * - Not explicitly marked manual,
 * - New, changed, or still missing an applied estimate.
 */
export function getDefaultIncludedCableIds(
  analysis: Pick<PhysicalLayoutAnalysis, 'cableRows'>
): Set<string> {
  const ids = new Set<string>();
  for (const row of analysis.cableRows) {
    if (row.estimate.status !== 'estimated') continue;
    if (row.currentSource === 'manual') continue;
    if (row.needsUpdate) ids.add(row.cable.id);
  }
  return ids;
}

/** Builds the update payload for the rows the user chose to apply. */
export function buildCableLengthUpdates(
  analysis: Pick<PhysicalLayoutAnalysis, 'cableRows'>,
  includedCableIds: Set<string>
): CableLengthUpdate[] {
  const updates: CableLengthUpdate[] = [];
  for (const row of analysis.cableRows) {
    if (!includedCableIds.has(row.cable.id)) continue;
    if (row.estimate.status !== 'estimated' || row.estimate.plannedMeters === null) {
      continue;
    }
    updates.push({
      cableId: row.cable.id,
      plannedMeters: row.estimate.plannedMeters,
      estimate: { ...row.estimate },
    });
  }
  return updates;
}

/**
 * Writes applied estimates to every copy of each cable (including cross-sheet copies).
 */
export function applyCableLengthUpdates(
  sheets: CanvasSheet[],
  updates: CableLengthUpdate[],
  _unitSystem?: MeasurementSystem
): CanvasSheet[] {
  if (updates.length === 0) return sheets;
  const updateById = new Map(updates.map((update) => [update.cableId, update]));
  let anyChanged = false;

  const nextSheets = sheets.map((sheet) => {
    let sheetChanged = false;
    const nextCables = sheet.cables.map((cable) => {
      const update = updateById.get(cable.id);
      if (!update) return cable;
      sheetChanged = true;
      return {
        ...cable,
        lengthMeters: update.plannedMeters,
        lengthSource: 'estimated' as const,
        lengthEstimate: { ...update.estimate },
        // Keep the cable-level field in sync for legacy consumers and mobile forms.
        lengthUnit: _unitSystem
          ? getCableLengthUnit(_unitSystem)
          : cable.lengthUnit,
      };
    });
    if (sheetChanged) {
      anyChanged = true;
      return { ...sheet, cables: nextCables };
    }
    return sheet;
  });

  return anyChanged ? nextSheets : sheets;
}
