import { useEffect, useState, useCallback } from 'react';
import {
  CableCommissioningStatus,
  CableConnection,
  CanvasSheet,
  DeviceCommissioningStatus,
  PlacedDevice,
  PortDefinition,
  SignalCategory,
} from '../types/cad';
import {
  getCableCommissioningStatus,
  getDeviceCommissioningStatus,
  getUniqueProjectCables,
  ProjectCableEntry,
} from './commissioning';
import { getEuroblockPins, isEuroblockPort } from './euroblock';

export type ViewPreference = 'auto' | 'field' | 'canvas';
export type MobileGroupMode = 'all' | 'signal' | 'cluster' | 'location';

const VIEW_PREF_STORAGE_KEY = 'schemav_view_preference_v1';

/**
 * Detects handheld phone viewports reliably even on 1440p+ high-DPI phones:
 * 1. CSS logical width <= 767px (phones in portrait use ~375-440 CSS px regardless of 3x/4x DPR).
 * 2. Touch device in landscape orientation: coarse pointer AND short CSS height <= 540px
 *    (catches sideways phones at ~844-932px wide without triggering on laptops or monitors).
 */
export function detectHandheldViewport(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  const narrowPortrait = window.matchMedia('(max-width: 767px)').matches;
  const touchLandscapePhone = window.matchMedia(
    '(pointer: coarse) and (max-height: 540px)'
  ).matches;
  return narrowPortrait || touchLandscapePhone;
}

export function useViewportMode() {
  const [isHandheld, setIsHandheld] = useState<boolean>(() => detectHandheldViewport());
  const [viewPreference, setViewPreferenceState] = useState<ViewPreference>(() => {
    if (typeof window === 'undefined') return 'auto';
    try {
      const saved = window.sessionStorage.getItem(VIEW_PREF_STORAGE_KEY);
      if (saved === 'field' || saved === 'canvas' || saved === 'auto') {
        return saved;
      }
    } catch {
      // Ignore storage failures in restricted contexts
    }
    return 'auto';
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;

    const mqPortrait = window.matchMedia('(max-width: 767px)');
    const mqTouchLandscape = window.matchMedia('(pointer: coarse) and (max-height: 540px)');

    const update = () => {
      setIsHandheld(mqPortrait.matches || mqTouchLandscape.matches);
    };

    update();
    mqPortrait.addEventListener('change', update);
    mqTouchLandscape.addEventListener('change', update);
    window.addEventListener('resize', update);

    return () => {
      mqPortrait.removeEventListener('change', update);
      mqTouchLandscape.removeEventListener('change', update);
      window.removeEventListener('resize', update);
    };
  }, []);

  const setViewPreference = useCallback((pref: ViewPreference) => {
    setViewPreferenceState(pref);
    try {
      window.sessionStorage.setItem(VIEW_PREF_STORAGE_KEY, pref);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const isFieldViewActive =
    viewPreference === 'field' || (viewPreference === 'auto' && isHandheld);

  const openFieldView = useCallback(() => setViewPreference('field'), [setViewPreference]);
  const openCanvasView = useCallback(() => setViewPreference('canvas'), [setViewPreference]);
  const resetAutoView = useCallback(() => setViewPreference('auto'), [setViewPreference]);

  return {
    isHandheld,
    viewPreference,
    isFieldViewActive,
    openFieldView,
    openCanvasView,
    resetAutoView,
  };
}

export const SIGNAL_CATEGORY_ORDER: SignalCategory[] = [
  'video',
  'audio-line',
  'audio-mic',
  'audio-speaker',
  'dante',
  'network',
  'control',
  'usb',
  'power',
];

export const SIGNAL_CATEGORY_LABELS: Record<SignalCategory, string> = {
  video: 'Video',
  'audio-line': 'Line Audio',
  'audio-mic': 'Mic Audio',
  'audio-speaker': 'Speaker / 70V',
  dante: 'Dante Audio',
  network: 'Network / PoE',
  control: 'Control / RS-232',
  usb: 'USB / Conferencing',
  power: 'Power',
};

export interface PortConnectionSummary {
  cable: CableConnection;
  direction: 'in' | 'out';
  localPortId: string;
  remoteDevice?: PlacedDevice;
  remoteDeviceSheetId?: string;
  remoteDeviceSheetNumber?: string;
  remotePort?: PortDefinition;
  remotePortName: string;
  isCrossSheet: boolean;
  status: CableCommissioningStatus;
}

export interface FieldDeviceRecord {
  device: PlacedDevice;
  sheetId: string;
  sheetNumber: string;
  sheetName: string;
  primaryTag: string;
  displayTitle: string;
  inboundCables: PortConnectionSummary[];
  outboundCables: PortConnectionSummary[];
  allCables: PortConnectionSummary[];
  cablesByPortId: Map<string, PortConnectionSummary[]>;
  signalCategories: SignalCategory[];
  csxPortCount: number;
  wiredCsxPortCount: number;
  wiredPortIds: Set<string>;
  verifiedCableCount: number;
  faultCableCount: number;
  pendingCableCount: number;
  deviceStatus: DeviceCommissioningStatus;
  needsAction: boolean;
}

export interface FieldProjectIndex {
  devices: FieldDeviceRecord[];
  deviceById: Map<string, FieldDeviceRecord>;
  allDevicesById: Map<string, FieldDeviceRecord>;
  cables: ProjectCableEntry[];
  cableById: Map<string, ProjectCableEntry>;
}

export function getDevicePrimaryTag(device: PlacedDevice): string {
  return device.deviceTag?.trim() || device.customName?.trim() || device.model;
}

export function getDeviceDisplayTitle(device: PlacedDevice): string {
  if (device.deviceTag?.trim()) {
    return device.customName?.trim() || device.productName || device.model;
  }
  return device.productName || device.model;
}

export function buildFieldProjectIndex(
  sheets: CanvasSheet[],
  scopeSheetId?: string
): FieldProjectIndex {
  // Always build project-wide device metadata first so cross-sheet endpoints resolve cleanly
  const deviceSheetLookup = new Map<
    string,
    { device: PlacedDevice; sheetId: string; sheetNumber: string; sheetName: string }
  >();

  for (const sheet of sheets) {
    for (const dev of sheet.devices) {
      deviceSheetLookup.set(dev.id, {
        device: dev,
        sheetId: sheet.id,
        sheetNumber: sheet.sheetNumber,
        sheetName: sheet.name,
      });
    }
  }

  // Deduplicated project cables across all sheets (so cross-sheet links work even when viewing one sheet)
  const allUniqueCables = getUniqueProjectCables(sheets);
  const scopedUniqueCables = scopeSheetId
    ? getUniqueProjectCables(sheets, scopeSheetId)
    : allUniqueCables;

  const cableById = new Map<string, ProjectCableEntry>();
  for (const entry of allUniqueCables) {
    cableById.set(entry.cable.id, entry);
  }

  // Build connection lists per device ID
  const inboundMap = new Map<string, PortConnectionSummary[]>();
  const outboundMap = new Map<string, PortConnectionSummary[]>();

  for (const entry of allUniqueCables) {
    const cable = entry.cable;
    const status = getCableCommissioningStatus(cable);
    const fromInfo = deviceSheetLookup.get(cable.fromDeviceId);
    const toInfo = deviceSheetLookup.get(cable.toDeviceId);

    const fromPort = fromInfo?.device
      ? [...fromInfo.device.outputs, ...fromInfo.device.inputs].find(
          (p) => p.id === cable.fromPortId
        )
      : undefined;
    const toPort = toInfo?.device
      ? [...toInfo.device.inputs, ...toInfo.device.outputs].find((p) => p.id === cable.toPortId)
      : undefined;

    const isCrossSheet = Boolean(
      cable.isCrossSheet ||
        (fromInfo && toInfo && fromInfo.sheetId !== toInfo.sheetId)
    );

    if (fromInfo) {
      const list = outboundMap.get(cable.fromDeviceId) ?? [];
      list.push({
        cable,
        direction: 'out',
        localPortId: cable.fromPortId,
        remoteDevice: toInfo?.device,
        remoteDeviceSheetId: toInfo?.sheetId,
        remoteDeviceSheetNumber: toInfo?.sheetNumber,
        remotePort: toPort,
        remotePortName: toPort?.name || cable.toPortId,
        isCrossSheet,
        status,
      });
      outboundMap.set(cable.fromDeviceId, list);
    }

    if (toInfo) {
      const list = inboundMap.get(cable.toDeviceId) ?? [];
      list.push({
        cable,
        direction: 'in',
        localPortId: cable.toPortId,
        remoteDevice: fromInfo?.device,
        remoteDeviceSheetId: fromInfo?.sheetId,
        remoteDeviceSheetNumber: fromInfo?.sheetNumber,
        remotePort: fromPort,
        remotePortName: fromPort?.name || cable.fromPortId,
        isCrossSheet,
        status,
      });
      inboundMap.set(cable.toDeviceId, list);
    }
  }

  const allRecords: FieldDeviceRecord[] = [];
  const allDevicesById = new Map<string, FieldDeviceRecord>();

  for (const sheet of sheets) {
    for (const dev of sheet.devices) {
      const inboundCables = inboundMap.get(dev.id) ?? [];
      const outboundCables = outboundMap.get(dev.id) ?? [];
      const allCables = [...inboundCables, ...outboundCables];

      const cablesByPortId = new Map<string, PortConnectionSummary[]>();
      const wiredPortIds = new Set<string>();
      const sigSet = new Set<SignalCategory>();

      for (const conn of allCables) {
        wiredPortIds.add(conn.localPortId);
        sigSet.add(conn.cable.signalCategory);
        const existing = cablesByPortId.get(conn.localPortId) ?? [];
        existing.push(conn);
        cablesByPortId.set(conn.localPortId, existing);
      }

      const allPorts = [...dev.inputs, ...dev.outputs];
      let csxPortCount = 0;
      let wiredCsxPortCount = 0;
      for (const port of allPorts) {
        if (isEuroblockPort(port) && getEuroblockPins(port)?.length) {
          csxPortCount++;
          if (wiredPortIds.has(port.id)) wiredCsxPortCount++;
        }
      }

      const verifiedCableCount = allCables.filter((c) => c.status === 'verified').length;
      const faultCableCount = allCables.filter((c) => c.status === 'fault').length;
      const pendingCableCount = allCables.filter(
        (c) => c.status !== 'verified' && c.status !== 'fault'
      ).length;
      const deviceStatus = getDeviceCommissioningStatus(dev);
      const needsAction =
        deviceStatus === 'fault' ||
        deviceStatus !== 'verified' ||
        faultCableCount > 0 ||
        pendingCableCount > 0;

      const record: FieldDeviceRecord = {
        device: dev,
        sheetId: sheet.id,
        sheetNumber: sheet.sheetNumber,
        sheetName: sheet.name,
        primaryTag: getDevicePrimaryTag(dev),
        displayTitle: getDeviceDisplayTitle(dev),
        inboundCables,
        outboundCables,
        allCables,
        cablesByPortId,
        signalCategories: SIGNAL_CATEGORY_ORDER.filter((cat) => sigSet.has(cat)),
        csxPortCount,
        wiredCsxPortCount,
        wiredPortIds,
        verifiedCableCount,
        faultCableCount,
        pendingCableCount,
        deviceStatus,
        needsAction,
      };

      allRecords.push(record);
      allDevicesById.set(dev.id, record);
    }
  }

  const scopedDevices = scopeSheetId
    ? allRecords.filter((r) => r.sheetId === scopeSheetId)
    : allRecords;
  const deviceById = new Map(scopedDevices.map((r) => [r.device.id, r]));

  return {
    devices: scopedDevices,
    deviceById,
    allDevicesById,
    cables: scopedUniqueCables,
    cableById,
  };
}

export interface DeviceGroupSection {
  id: string;
  title: string;
  subtitle: string;
  accentColor?: string;
  signalCategory?: SignalCategory;
  devices: FieldDeviceRecord[];
  uniqueCableCount: number;
}

function normalizeLocationGroup(location?: string): string {
  const trimmed = (location || '').trim();
  if (!trimmed) return 'Unassigned Location';
  // Collapse rack unit suffixes like "Rack 01 / U14" or "Main Rack - U10" into "Rack 01" / "Main Rack"
  const rackPrefix = trimmed.split(/\s*[\/|-]\s*U\d+/i)[0]?.trim();
  return rackPrefix || trimmed;
}

export function buildDeviceGroups(
  records: FieldDeviceRecord[],
  groupBy: MobileGroupMode,
  colorMapping: Record<SignalCategory, string>
): DeviceGroupSection[] {
  if (records.length === 0) return [];

  if (groupBy === 'all') {
    const cableIds = new Set<string>();
    for (const r of records) {
      for (const c of r.allCables) cableIds.add(c.cable.id);
    }
    const sorted = [...records].sort((a, b) =>
      a.primaryTag.localeCompare(b.primaryTag, undefined, { numeric: true })
    );
    return [
      {
        id: 'all',
        title: 'All Workspace Devices',
        subtitle: `${sorted.length} ${sorted.length === 1 ? 'device' : 'devices'} · ${cableIds.size} ${
          cableIds.size === 1 ? 'cable' : 'cables'
        }`,
        devices: sorted,
        uniqueCableCount: cableIds.size,
      },
    ];
  }

  if (groupBy === 'signal') {
    const sections: DeviceGroupSection[] = [];
    for (const cat of SIGNAL_CATEGORY_ORDER) {
      const matching = records.filter((r) => r.signalCategories.includes(cat));
      if (matching.length === 0) continue;

      const cableIds = new Set<string>();
      for (const r of matching) {
        for (const c of r.allCables) {
          if (c.cable.signalCategory === cat) cableIds.add(c.cable.id);
        }
      }

      matching.sort((a, b) =>
        a.primaryTag.localeCompare(b.primaryTag, undefined, { numeric: true })
      );

      sections.push({
        id: `signal-${cat}`,
        title: SIGNAL_CATEGORY_LABELS[cat],
        subtitle: `${matching.length} ${matching.length === 1 ? 'device' : 'devices'} · ${
          cableIds.size
        } ${cableIds.size === 1 ? 'run' : 'runs'}`,
        accentColor: colorMapping[cat] || '#38bdf8',
        signalCategory: cat,
        devices: matching,
        uniqueCableCount: cableIds.size,
      });
    }

    const unwired = records.filter((r) => r.allCables.length === 0);
    if (unwired.length > 0) {
      sections.push({
        id: 'signal-unwired',
        title: 'Unwired Devices',
        subtitle: `${unwired.length} ${unwired.length === 1 ? 'device' : 'devices'} · 0 runs`,
        accentColor: '#64748b',
        devices: unwired,
        uniqueCableCount: 0,
      });
    }

    return sections;
  }

  if (groupBy === 'cluster') {
    const scopedIds = new Set(records.map((r) => r.device.id));
    const recordMap = new Map(records.map((r) => [r.device.id, r]));
    const adj = new Map<string, Set<string>>();
    for (const r of records) {
      adj.set(r.device.id, new Set());
    }

    for (const r of records) {
      for (const c of r.allCables) {
        const otherId =
          c.cable.fromDeviceId === r.device.id ? c.cable.toDeviceId : c.cable.fromDeviceId;
        if (scopedIds.has(otherId) && otherId !== r.device.id) {
          adj.get(r.device.id)!.add(otherId);
          adj.get(otherId)!.add(r.device.id);
        }
      }
    }

    const visited = new Set<string>();
    const connectedClusters: FieldDeviceRecord[][] = [];
    const isolatedUnwired: FieldDeviceRecord[] = [];

    for (const r of records) {
      if (visited.has(r.device.id)) continue;
      const queue = [r.device.id];
      const component: FieldDeviceRecord[] = [];
      visited.add(r.device.id);

      while (queue.length > 0) {
        const cur = queue.shift()!;
        const curRec = recordMap.get(cur);
        if (curRec) component.push(curRec);
        for (const neighbor of adj.get(cur) ?? []) {
          if (!visited.has(neighbor)) {
            visited.add(neighbor);
            queue.push(neighbor);
          }
        }
      }

      if (component.length === 1 && component[0].allCables.length === 0) {
        isolatedUnwired.push(component[0]);
      } else {
        // Order cluster devices roughly left-to-right (sources -> processors -> outputs)
        component.sort((a, b) => a.device.x - b.device.x || a.device.y - b.device.y);
        connectedClusters.push(component);
      }
    }

    connectedClusters.sort((a, b) => b.length - a.length);

    const sections: DeviceGroupSection[] = connectedClusters.map((cluster, idx) => {
      const cableIds = new Set<string>();
      const sigCounts = new Map<SignalCategory, number>();
      for (const rec of cluster) {
        for (const c of rec.allCables) {
          cableIds.add(c.cable.id);
          sigCounts.set(
            c.cable.signalCategory,
            (sigCounts.get(c.cable.signalCategory) ?? 0) + 1
          );
        }
      }

      let dominantSig: SignalCategory | undefined;
      let maxSigCount = 0;
      sigCounts.forEach((cnt, cat) => {
        if (cnt > maxSigCount) {
          maxSigCount = cnt;
          dominantSig = cat;
        }
      });

      const previewTags = cluster
        .slice(0, 3)
        .map((d) => d.primaryTag)
        .join(' · ');
      const extraCount = cluster.length > 3 ? ` +${cluster.length - 3}` : '';

      return {
        id: `cluster-${idx + 1}`,
        title: `Signal Chain ${idx + 1}`,
        subtitle: `${previewTags}${extraCount} · ${cableIds.size} ${
          cableIds.size === 1 ? 'cable' : 'cables'
        }`,
        accentColor: dominantSig ? colorMapping[dominantSig] : '#38bdf8',
        devices: cluster,
        uniqueCableCount: cableIds.size,
      };
    });

    if (isolatedUnwired.length > 0) {
      sections.push({
        id: 'cluster-unwired',
        title: 'Standalone / Unwired',
        subtitle: `${isolatedUnwired.length} ${
          isolatedUnwired.length === 1 ? 'device' : 'devices'
        } · 0 cables`,
        accentColor: '#64748b',
        devices: isolatedUnwired,
        uniqueCableCount: 0,
      });
    }

    return sections;
  }

  // Group by physical location / rack
  const locMap = new Map<string, FieldDeviceRecord[]>();
  for (const r of records) {
    const key = normalizeLocationGroup(r.device.commissioning?.installedLocation || r.device.location);
    const list = locMap.get(key) ?? [];
    list.push(r);
    locMap.set(key, list);
  }

  const locEntries = Array.from(locMap.entries()).sort(([a], [b]) => {
    if (a === 'Unassigned Location') return 1;
    if (b === 'Unassigned Location') return -1;
    return a.localeCompare(b, undefined, { numeric: true });
  });

  return locEntries.map(([locName, devs]) => {
    devs.sort((a, b) => {
      const uA = a.device.rackUnitPosition ?? 999;
      const uB = b.device.rackUnitPosition ?? 999;
      if (uA !== uB) return uA - uB;
      return a.primaryTag.localeCompare(b.primaryTag, undefined, { numeric: true });
    });

    const cableIds = new Set<string>();
    for (const d of devs) {
      for (const c of d.allCables) cableIds.add(c.cable.id);
    }

    return {
      id: `loc-${locName}`,
      title: locName,
      subtitle: `${devs.length} ${devs.length === 1 ? 'device' : 'devices'} · ${cableIds.size} ${
        cableIds.size === 1 ? 'cable' : 'cables'
      }`,
      devices: devs,
      uniqueCableCount: cableIds.size,
    };
  });
}

export interface DeviceSearchResult {
  devices: FieldDeviceRecord[];
  matchedCableIds: Set<string>;
}

export function filterFieldDevices(
  records: FieldDeviceRecord[],
  rawQuery: string,
  needsActionOnly: boolean
): DeviceSearchResult {
  const q = rawQuery.trim().toLowerCase();
  const matchedCableIds = new Set<string>();

  const filtered = records.filter((rec) => {
    if (needsActionOnly) {
      const hasPendingOrFault =
        rec.deviceStatus === 'fault' ||
        rec.faultCableCount > 0 ||
        rec.deviceStatus === 'pending' ||
        rec.pendingCableCount > 0;
      if (!hasPendingOrFault) return false;
    }

    if (!q) return true;

    const dev = rec.device;
    const directMatch =
      rec.primaryTag.toLowerCase().includes(q) ||
      rec.displayTitle.toLowerCase().includes(q) ||
      dev.model.toLowerCase().includes(q) ||
      dev.manufacturer.toLowerCase().includes(q) ||
      (dev.modelNumber || '').toLowerCase().includes(q) ||
      (dev.location || '').toLowerCase().includes(q) ||
      (dev.ipAddress || '').toLowerCase().includes(q) ||
      (dev.hostname || '').toLowerCase().includes(q) ||
      (dev.commissioning?.serialNumber || '').toLowerCase().includes(q) ||
      rec.sheetNumber.toLowerCase().includes(q);

    let cableMatch = false;
    for (const conn of rec.allCables) {
      const c = conn.cable;
      if (
        c.cableIdTag.toLowerCase().includes(q) ||
        c.cableType.toLowerCase().includes(q) ||
        (c.cableModelName || '').toLowerCase().includes(q) ||
        SIGNAL_CATEGORY_LABELS[c.signalCategory].toLowerCase().includes(q)
      ) {
        cableMatch = true;
        matchedCableIds.add(c.id);
      }
    }

    return directMatch || cableMatch;
  });

  return { devices: filtered, matchedCableIds };
}
