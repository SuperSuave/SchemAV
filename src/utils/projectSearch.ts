import type { CanvasSheet, PlacedDevice, PortDefinition } from '../types/cad';

export type ProjectSearchResultType = 'sheet' | 'device' | 'port';
export type ProjectSearchFilter = ProjectSearchResultType | 'all';

export interface ProjectSearchResult {
  /** Stable result key for keyboard/active-row tracking. */
  id: string;
  type: ProjectSearchResultType;
  title: string;
  subtitle: string;
  sheetId: string;
  sheetNumber: string;
  sheetName: string;
  deviceId?: string;
  deviceTag?: string;
  portId?: string;
  portDirection?: PortDefinition['direction'];
  portConnector?: string;
  portSignalCategory?: string;
  score: number;
  matchedField?: string;
}

export interface SearchIndexField {
  key: string;
  label: string;
  /** Lowercased, diacritic-free, space-collapsed value. */
  value: string;
  /** Alphanumeric-only form so "sw01" also finds "SW-01". */
  compact: string;
  weight: number;
  /** When false, inner-word substrings are ignored (used for tags and sheet numbers). */
  allowInnerSubstring: boolean;
  /** True for device metadata copied onto a port entry (used to ignore numeric-only noise). */
  inheritedFromDevice: boolean;
}

export interface SearchIndexEntry {
  type: ProjectSearchResultType;
  order: number;
  fields: SearchIndexField[];
  /** Fast substring pre-check across every searchable field. */
  haystack: string;
  compactHaystack: string;
  result: Omit<ProjectSearchResult, 'score' | 'matchedField'>;
}

export interface ProjectSearchStats {
  sheets: number;
  devices: number;
  ports: number;
}

export interface ProjectSearchIndex {
  entries: SearchIndexEntry[];
  stats: ProjectSearchStats;
}

export interface ProjectSearchOptions {
  type?: ProjectSearchFilter;
  limit?: number;
}

export interface ProjectSearchResponse {
  results: ProjectSearchResult[];
  counts: Record<ProjectSearchResultType, number>;
  /** All matching entries across every type (or all indexed items for an empty query). */
  totalMatches: number;
  /** Matching entries for the selected type filter (or first tab's pool for an empty query). */
  filteredMatches: number;
  limited: boolean;
  stats: ProjectSearchStats;
  query: string;
}

const TYPE_ORDER: Record<ProjectSearchResultType, number> = {
  sheet: 0,
  device: 1,
  port: 2,
};

const TYPE_BIAS: Record<ProjectSearchResultType, number> = {
  sheet: 20,
  device: 12,
  port: 0,
};

const DEFAULT_LIMIT = 80;

export interface ProjectSearchIndexCache {
  sheets: CanvasSheet[] | null;
  index: ProjectSearchIndex | null;
}

/**
 * Reuses a previously built index while the sheets array keeps the same identity.
 * Opening Quick Find again without project edits is then instant even on very large projects.
 */
export function getCachedProjectSearchIndex(
  cache: ProjectSearchIndexCache,
  sheets: CanvasSheet[]
): ProjectSearchIndex {
  if (cache.index && cache.sheets === sheets) return cache.index;
  const index = buildProjectSearchIndex(sheets);
  cache.sheets = sheets;
  cache.index = index;
  return index;
}

function normalizeValue(input?: string | null): string {
  if (!input) return '';
  return input
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function compactValue(value: string): string {
  return value.replace(/[^a-z0-9]+/g, '');
}

function pushField(
  fields: SearchIndexField[],
  key: string,
  label: string,
  raw: string | undefined | null,
  weight: number,
  allowInnerSubstring = true,
  inheritedFromDevice = false
): void {
  const value = normalizeValue(raw);
  if (!value) return;
  fields.push({
    key,
    label,
    value,
    compact: compactValue(value),
    weight,
    allowInnerSubstring,
    inheritedFromDevice,
  });
}

function uniqueJoin(parts: Array<string | undefined | null>, separator = ' · '): string {
  const seen = new Set<string>();
  const clean: string[] = [];
  for (const part of parts) {
    const text = (part || '').trim();
    if (!text || seen.has(text)) continue;
    seen.add(text);
    clean.push(text);
  }
  return clean.join(separator);
}

function plural(count: number, singular: string): string {
  return `${count} ${singular}${count === 1 ? '' : 's'}`;
}

function createIndexEntry(
  type: ProjectSearchResultType,
  order: number,
  fields: SearchIndexField[],
  result: Omit<ProjectSearchResult, 'score' | 'matchedField'>
): SearchIndexEntry {
  return {
    type,
    order,
    fields,
    haystack: fields.map((field) => field.value).join('\u0001'),
    compactHaystack: fields.map((field) => field.compact).filter(Boolean).join('\u0001'),
    result,
  };
}

function addDeviceSearchFields(fields: SearchIndexField[], device: PlacedDevice): void {
  pushField(fields, 'deviceTag', 'Device tag', device.deviceTag, 140, false);
  pushField(fields, 'customName', 'Device name', device.customName, 96);
  pushField(fields, 'productName', 'Product name', device.productName, 88);
  pushField(fields, 'model', 'Model', device.model, 86);
  pushField(fields, 'modelNumber', 'Model number', device.modelNumber, 80);
  pushField(fields, 'manufacturer', 'Manufacturer', device.manufacturer, 55);
  pushField(fields, 'hostname', 'Hostname', device.hostname, 64);
  pushField(fields, 'ipAddress', 'IP address', device.ipAddress, 64);
  pushField(fields, 'location', 'Location', device.location, 30);
  pushField(fields, 'notes', 'Notes', device.notes, 16);
}

/**
 * Build a searchable index for sheets, placed devices, and every device port.
 * Build this once per project revision and reuse it while the user types.
 */
export function buildProjectSearchIndex(sheets: CanvasSheet[]): ProjectSearchIndex {
  const entries: SearchIndexEntry[] = [];
  let order = 0;
  let deviceCount = 0;
  let portCount = 0;

  for (const sheet of sheets) {
    const sheetNumber = (sheet.sheetNumber || '').trim();
    const sheetName = (sheet.name || '').trim();
    const sheetDescription = (sheet.description || '').trim();

    const sheetFields: SearchIndexField[] = [];
    pushField(sheetFields, 'sheetNumber', 'Sheet number', sheetNumber, 120, false);
    pushField(sheetFields, 'name', 'Sheet name', sheetName, 100);
    pushField(sheetFields, 'description', 'Sheet description', sheetDescription, 28);

    const cableCount = new Set((sheet.cables || []).map((c) => c.id)).size;
    entries.push(
      createIndexEntry('sheet', order++, sheetFields, {
        id: `sheet:${sheet.id}`,
        type: 'sheet',
        title: sheetName || sheetNumber || 'Untitled sheet',
        subtitle: sheetDescription || `${plural(sheet.devices.length, 'device')} · ${plural(cableCount, 'cable')}`,
        sheetId: sheet.id,
        sheetNumber: sheetNumber || '—',
        sheetName: sheetName || sheetNumber || 'Untitled sheet',
      })
    );

    for (const device of sheet.devices) {
      deviceCount++;
      const deviceTag = (device.deviceTag || '').trim();
      const customName = (device.customName || '').trim();
      const productName = (device.productName || '').trim();
      const model = (device.model || '').trim();
      const modelNumber = (device.modelNumber || '').trim();
      const manufacturer = (device.manufacturer || '').trim();
      const displayName = customName || productName || model || deviceTag || 'Unnamed device';
      const deviceContextLabel = deviceTag && displayName !== deviceTag
        ? `${deviceTag} · ${displayName}`
        : displayName;

      const deviceFields: SearchIndexField[] = [];
      addDeviceSearchFields(deviceFields, device);

      entries.push(
        createIndexEntry('device', order++, deviceFields, {
          id: `device:${sheet.id}:${device.id}`,
          type: 'device',
          title: displayName,
          subtitle: uniqueJoin([manufacturer, modelNumber || model]) || 'Device',
          sheetId: sheet.id,
          sheetNumber: sheetNumber || '—',
          sheetName: sheetName || sheetNumber || 'Untitled sheet',
          deviceId: device.id,
          deviceTag: deviceTag || undefined,
        })
      );

      const seenPortIds = new Set<string>();
      const ports: PortDefinition[] = [];
      for (const port of [...(device.inputs || []), ...(device.outputs || [])]) {
        if (!port || !port.id || seenPortIds.has(port.id)) continue;
        seenPortIds.add(port.id);
        ports.push(port);
      }

      for (const port of ports) {
        portCount++;
        const portName = (port.name || '').trim();
        const connector = (port.connectorLabel || port.connectorType || '').trim();
        const directionLabel =
          port.direction === 'bidirectional'
            ? 'Bidirectional'
            : port.direction === 'output'
            ? 'Output'
            : 'Input';

        const portFields: SearchIndexField[] = [];
        pushField(portFields, 'name', 'Port', portName, 112);
        pushField(portFields, 'connectorLabel', 'Connector', port.connectorLabel, 74);
        pushField(portFields, 'connectorType', 'Connector', port.connectorType, 72);
        pushField(portFields, 'signalCategory', 'Signal type', port.signalCategory, 52);
        pushField(portFields, 'direction', 'Direction', directionLabel, 28);
        pushField(portFields, 'description', 'Port description', port.description, 30);
        pushField(portFields, 'portGroup', 'Port group', port.portGroup, 26);
        pushField(portFields, 'format', 'Format', port.maxBandwidthOrFormat, 24);
        // Device tag is the only inherited field: it lets "SW-01 HDMI" narrow to ports on SW-01
        // without pulling every port into unrelated device-name/manufacturer searches.
        pushField(portFields, 'deviceTag', 'Device tag', deviceTag, 140, false, true);

        entries.push(
          createIndexEntry('port', order++, portFields, {
            id: `port:${sheet.id}:${device.id}:${port.id}`,
            type: 'port',
            title: portName || connector || port.id,
            subtitle: uniqueJoin([directionLabel, deviceContextLabel]) || 'Port',
            sheetId: sheet.id,
            sheetNumber: sheetNumber || '—',
            sheetName: sheetName || sheetNumber || 'Untitled sheet',
            deviceId: device.id,
            deviceTag: deviceTag || undefined,
            portId: port.id,
            portDirection: port.direction,
            portConnector: connector || undefined,
            portSignalCategory: port.signalCategory,
          })
        );
      }
    }
  }

  return {
    entries,
    stats: { sheets: sheets.length, devices: deviceCount, ports: portCount },
  };
}

function scoreFieldMatch(field: SearchIndexField, token: string, tokenCompact: string): number {
  let best = 0;
  const value = field.value;

  if (value === token) {
    best = field.weight * 10 + 500;
  } else if (value.startsWith(token)) {
    best = field.weight * 6 + 140;
  } else {
    const index = value.indexOf(token);
    if (index > 0) {
      const startsWord = /[^a-z0-9]/.test(value[index - 1]);
      if (startsWord) {
        best = field.weight * 4.5 + 70;
      } else if (field.allowInnerSubstring) {
        best = field.weight * 2.2;
      }
    }
  }

  // Punctuation-insensitive fallback for tags/sheet numbers ("sw01" -> "SW-01").
  // Prefix-only so "SW-01" does not also pull in unrelated tags like "NSW-01".
  if (tokenCompact && field.compact) {
    if (field.compact === tokenCompact) {
      best = Math.max(best, field.weight * 8 + 280);
    } else if (field.compact.startsWith(tokenCompact)) {
      best = Math.max(best, field.weight * 5 + 90);
    }
  }

  return best;
}

function scoreEntry(
  entry: SearchIndexEntry,
  tokens: string[],
  tokenCompacts: string[],
  queryNormalized: string,
  queryCompact: string
): { score: number; matchedField: string } | null {
  let total = 0;
  let bestTokenScore = 0;
  let bestFieldLabel = '';

  const tagMatchesWholeQuery =
    entry.type === 'port' &&
    queryCompact.length > 1 &&
    entry.fields.some(
      (field) => field.key === 'deviceTag' && field.compact === queryCompact
    );

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    const tokenCompact = tokenCompacts[i];
    let tokenBest = 0;
    let tokenFieldLabel = '';

    const isNumericToken = /^\d+$/.test(token);
    for (const field of entry.fields) {
      // A bare number like "1" in "SW-01 AUD IN 1" should match port fields, not every
      // port that inherits a device tag containing the digit 1. Spaced tag searches
      // such as "sw 01" still match because the whole query equals the tag.
      if (
        isNumericToken &&
        entry.type === 'port' &&
        field.inheritedFromDevice &&
        !tagMatchesWholeQuery
      ) {
        continue;
      }
      const score = scoreFieldMatch(field, token, tokenCompact);
      if (score > tokenBest) {
        tokenBest = score;
        tokenFieldLabel = field.label;
      }
    }

    if (tokenBest <= 0) return null;
    total += tokenBest;
    if (tokenBest > bestTokenScore) {
      bestTokenScore = tokenBest;
      bestFieldLabel = tokenFieldLabel;
    }
  }

  if (tokens.length > 1) {
    let phraseBonus = 0;
    for (const field of entry.fields) {
      if (field.value === queryNormalized) {
        phraseBonus = Math.max(phraseBonus, field.weight * 2 + 180);
      } else if (queryCompact.length > 2 && field.compact === queryCompact) {
        phraseBonus = Math.max(phraseBonus, field.weight * 1.5 + 90);
      }
    }
    total += phraseBonus;
  }

  return { score: total + TYPE_BIAS[entry.type], matchedField: bestFieldLabel };
}

function buildResponse(
  index: ProjectSearchIndex,
  query: string,
  results: ProjectSearchResult[],
  counts: Record<ProjectSearchResultType, number>,
  totalMatches: number,
  filteredMatches: number
): ProjectSearchResponse {
  return {
    results,
    counts,
    totalMatches,
    filteredMatches,
    limited: filteredMatches > results.length,
    stats: index.stats,
    query,
  };
}

/**
 * Search the prebuilt project index. Matching is case-insensitive, ignores
 * punctuation inside tags ("sw01" finds "SW-01"), and requires every token in
 * a multi-word query to match the same sheet, device, or port.
 */
export function searchProjectIndex(
  index: ProjectSearchIndex,
  rawQuery: string,
  options: ProjectSearchOptions = {}
): ProjectSearchResponse {
  const typeFilter: ProjectSearchFilter = options.type ?? 'all';
  const limit = Math.max(1, Math.floor(options.limit ?? DEFAULT_LIMIT));
  const queryNormalized = normalizeValue(rawQuery);
  const tokens = queryNormalized ? queryNormalized.split(' ').filter(Boolean) : [];

  if (tokens.length === 0) {
    const counts: Record<ProjectSearchResultType, number> = {
      sheet: index.stats.sheets,
      device: index.stats.devices,
      port: index.stats.ports,
    };
    // Empty query: "All" defaults to sheets so Ctrl+K is also a fast sheet switcher.
    const allowedType: ProjectSearchResultType = typeFilter === 'all' ? 'sheet' : typeFilter;
    const pool = index.entries.filter((entry) => entry.type === allowedType);
    const results = pool.slice(0, limit).map((entry) => ({ ...entry.result, score: 0 }));
    return buildResponse(
      index,
      '',
      results,
      counts,
      counts.sheet + counts.device + counts.port,
      pool.length
    );
  }

  const tokenCompacts = tokens.map((token) => compactValue(token));
  const queryCompact = compactValue(queryNormalized);
  const counts: Record<ProjectSearchResultType, number> = { sheet: 0, device: 0, port: 0 };
  const matched: Array<{ entry: SearchIndexEntry; score: number; matchedField: string }> = [];

  for (const entry of index.entries) {
    // Reject entries that lack any query token before doing detailed field scoring.
    let hasAllTokens = true;
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      const tokenCompact = tokenCompacts[i];
      const found =
        entry.haystack.includes(token) ||
        (tokenCompact.length > 0 && entry.compactHaystack.includes(tokenCompact));
      if (!found) {
        hasAllTokens = false;
        break;
      }
    }
    if (!hasAllTokens) continue;

    const scored = scoreEntry(entry, tokens, tokenCompacts, queryNormalized, queryCompact);
    if (!scored) continue;
    counts[entry.type]++;
    matched.push({ entry, score: scored.score, matchedField: scored.matchedField });
  }

  matched.sort(
    (a, b) =>
      b.score - a.score ||
      TYPE_ORDER[a.entry.type] - TYPE_ORDER[b.entry.type] ||
      a.entry.order - b.entry.order
  );

  const filtered =
    typeFilter === 'all'
      ? matched
      : matched.filter((item) => item.entry.type === typeFilter);

  const results = filtered.slice(0, limit).map((item) => ({
    ...item.entry.result,
    score: Math.round(item.score * 100) / 100,
    matchedField: item.matchedField,
  }));

  return buildResponse(index, queryNormalized, results, counts, matched.length, filtered.length);
}
