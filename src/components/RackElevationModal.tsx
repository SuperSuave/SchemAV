import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  CanvasSheet,
  ExtronRsuModel,
  PlacedDevice,
  RackAccessory,
  RackAccessoryType,
  RackWidthFraction,
  RsuShelfRow,
} from '../types/cad';
import { DEFAULT_DEVICE_TEMPLATES } from '../data/defaultComponents';
import {
  Server,
  ArrowUp,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  Trash2,
  Plus,
  Wind,
  Box,
  Sliders,
  Sparkles,
  CheckCircle2,
  Layers,
  Gauge,
  X,
  GripVertical,
  Minimize2,
  Zap,
  Flame,
} from 'lucide-react';
import {
  Alert,
  Button,
  ButtonGroup,
  Card,
  Input,
  Separator,
  Tabs,
} from '@heroui/react';
import { AppModal, AppSelect } from './ui/HeroHelpers';
import { ESCAPE_PRIORITY, useEscapeDismiss } from '../hooks/useEscapeDismiss';
import { RackCabinetView, DragPayload } from './RackCabinetView';
import { RsuShelfInspector, TargetRsuBaySelection } from './RsuShelfInspector';
import {
  MountedRackItem,
  RackElevationFace,
  RackItemWidth,
  RackViewMode,
  autoArrangeAvixa,
  clampRackHeight,
  computeInitialPlacements,
  computeRackMetrics,
  computeSlotOccupancy,
  findNextFreeSlot,
  getDefaultRackScrewCount,
  getDeviceRackUnits,
  getItemRackScrewCount,
  normalizeHorizontalPosition,
} from '../utils/rackLayout';
import {
  EXTRON_RSU_SPECS,
  RSU_MODEL_ORDER,
  RsuShelfLayout,
  canMountOnRsuShelf,
  clampRsuBay,
  computeRsuShelfLayout,
  createRsuShelfAccessory,
  findFreeRsuBay,
  formatFalseFrontSummary,
  formatRackWidthShort,
  formatRsuBayRange,
  getEstimatedDeviceDepthInches,
  getRsuSpec,
  getWidthInEighths,
} from '../utils/rsuShelf';

interface RackElevationModalProps {
  isOpen: boolean;
  onClose: () => void;
  sheets: CanvasSheet[];
  activeSheetId?: string;
  onUpdateDevices?: (devices: PlacedDevice[]) => void;
  onUpdateDeviceAcrossSheets?: (device: PlacedDevice) => void;
}

const QUICK_RACK_PRESETS = [12, 18, 24, 32, 36, 42, 48] as const;

const DEFAULT_INITIAL_ACCESSORIES: RackAccessory[] = [
  createRsuShelfAccessory('RSU-129', 4, {
    id: 'acc-rsu-01',
    includeFalseFronts: true,
    notes: '60-190-01 · 9.5" deep · Hosts IPCP Pro 250 xi (1/4W)',
  }),
  {
    id: 'acc-blank-v01',
    name: '1U Vented Airflow Panel',
    type: 'blank-vented',
    rackUnits: 1,
    uStart: 13,
    notes: 'Thermal buffer between matrix and DSP',
  },
  {
    id: 'acc-shelf-01',
    name: '1U Cantilever Utility Shelf',
    type: 'shelf',
    rackUnits: 1,
    uStart: 17,
    notes: 'Apple TV 4K & ClickShare Receiver',
  },
];

export const RackElevationModal: React.FC<RackElevationModalProps> = ({
  isOpen,
  onClose,
  sheets,
  onUpdateDevices,
  onUpdateDeviceAcrossSheets,
}) => {
  // 1. Rack Height state (stored in localStorage)
  const [rackHeight, setRackHeight] = useState<number>(() => {
    const saved = localStorage.getItem('av_rack_height');
    return saved ? clampRackHeight(parseInt(saved, 10)) : 24;
  });

  const handleSetRackHeight = (newH: number) => {
    const clamped = clampRackHeight(newH);
    setRackHeight(clamped);
    localStorage.setItem('av_rack_height', String(clamped));
  };

  // 2. Rack Accessories state (Blanks, Extron RSU Shelves, Utility Shelves, Cable Managers)
  const [accessories, setAccessories] = useState<RackAccessory[]>(() => {
    try {
      const saved = localStorage.getItem('av_rack_accessories');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) {
      console.error('Failed to load rack accessories', e);
    }
    return DEFAULT_INITIAL_ACCESSORIES;
  });

  useEffect(() => {
    localStorage.setItem('av_rack_accessories', JSON.stringify(accessories));
  }, [accessories]);

  // Lookup table for template power, depth, and #10-32 screw specs when placed devices omit explicit values
  const templateDefaultsMap = useMemo(() => {
    const map = new Map<
      string,
      { powerWatts?: number; depthInches?: number; rackScrewCount?: number }
    >();
    DEFAULT_DEVICE_TEMPLATES.forEach((tpl) => {
      map.set(tpl.id, {
        powerWatts: tpl.powerConsumptionWatts,
        depthInches: tpl.rackDepthInches,
        rackScrewCount: tpl.rackScrewCount,
      });
    });
    return map;
  }, []);

  const templatePowerMap = useMemo(() => {
    const map = new Map<string, number>();
    DEFAULT_DEVICE_TEMPLATES.forEach((tpl) => {
      if (typeof tpl.powerConsumptionWatts === 'number') {
        map.set(tpl.id, tpl.powerConsumptionWatts);
      }
    });
    return map;
  }, []);

  // 3. All devices across project sheets
  const allDevices = useMemo(() => sheets.flatMap((s) => s.devices), [sheets]);

  // Auto-hydrate default Extron RSU 129 shelf if project devices reference 'acc-rsu-01'
  // (handles upgrades where older localStorage lacked the default RSU shelf)
  useEffect(() => {
    const needsDefaultRsu = allDevices.some((d) => d.rackShelfId === 'acc-rsu-01');
    const hasDefaultRsu = accessories.some((a) => a.id === 'acc-rsu-01');
    if (needsDefaultRsu && !hasDefaultRsu) {
      setAccessories((prev) => [
        createRsuShelfAccessory('RSU-129', 4, {
          id: 'acc-rsu-01',
          includeFalseFronts: true,
          notes: '60-190-01 · 9.5" deep · Hosts IPCP Pro 250 xi (1/4W)',
        }),
        ...prev,
      ]);
    }
  }, [allDevices, accessories]);

  const [devicePlacements, setDevicePlacements] = useState<Record<string, number>>(() =>
    computeInitialPlacements(allDevices, rackHeight, accessories)
  );

  // Keep rack placements synced when devices are added/removed or RSU shelves hydrate
  const knownDeviceIdsRef = useRef<Set<string>>(new Set(allDevices.map((d) => d.id)));
  useEffect(() => {
    const currentIds = new Set(allDevices.map((d) => d.id));
    const addedIds = new Set<string>();
    currentIds.forEach((id) => {
      if (!knownDeviceIdsRef.current.has(id)) {
        addedIds.add(id);
      }
    });
    let removedAny = false;
    knownDeviceIdsRef.current.forEach((id) => {
      if (!currentIds.has(id)) {
        removedAny = true;
      }
    });

    if (addedIds.size > 0 || removedAny) {
      setDevicePlacements((prev) =>
        computeInitialPlacements(allDevices, rackHeight, accessories, prev, addedIds)
      );
      knownDeviceIdsRef.current = currentIds;
    }
  }, [allDevices, rackHeight, accessories]);

  const persistDeviceUpdate = (updated: PlacedDevice) => {
    if (onUpdateDeviceAcrossSheets) {
      onUpdateDeviceAcrossSheets(updated);
    } else if (onUpdateDevices) {
      const sheet = sheets.find((s) => s.devices.some((d) => d.id === updated.id));
      onUpdateDevices(
        sheet?.devices.map((d) => (d.id === updated.id ? updated : d)) || [updated]
      );
    }
  };

  // Compute RSU shelf layouts (8-bay front/rear grid, false front breakdown, Extron 68-195-01 warnings)
  const rsuLayoutByShelfId = useMemo(() => {
    const map = new Map<string, RsuShelfLayout>();
    accessories.forEach((acc) => {
      if (acc.type !== 'rsu-shelf') return;
      const hosted = allDevices.filter(
        (d) => d.rackShelfId === acc.id && Boolean(devicePlacements[d.id] || d.rackShelfId)
      );
      map.set(acc.id, computeRsuShelfLayout(acc, hosted, templatePowerMap));
    });
    return map;
  }, [accessories, allDevices, devicePlacements, templatePowerMap]);

  const saveDevicePlacement = (
    deviceId: string,
    newUStart: number | null,
    overrideHorizPos?: number,
    shelfPatch?: {
      rackShelfId?: string;
      rackShelfBay?: number;
      rackShelfRow?: RsuShelfRow;
    }
  ) => {
    setDevicePlacements((prev) => {
      const next = { ...prev };
      if (newUStart === null) {
        delete next[deviceId];
      } else {
        next[deviceId] = newUStart;
      }
      return next;
    });

    const dev = allDevices.find((d) => d.id === deviceId);
    if (dev) {
      const nextShelfId =
        shelfPatch !== undefined ? shelfPatch.rackShelfId : newUStart === null ? undefined : dev.rackShelfId;
      const nextShelfBay =
        shelfPatch !== undefined ? shelfPatch.rackShelfBay : newUStart === null ? undefined : dev.rackShelfBay;
      const nextShelfRow =
        shelfPatch !== undefined ? shelfPatch.rackShelfRow : newUStart === null ? undefined : dev.rackShelfRow;

      const parentShelf = nextShelfId
        ? accessories.find((a) => a.id === nextShelfId && a.type === 'rsu-shelf')
        : undefined;

      const nextLocation =
        newUStart === null
          ? 'Unassigned'
          : parentShelf
          ? `AV Rack 01 / U${String(newUStart).padStart(2, '0')} (${getRsuSpec(parentShelf).model})`
          : `AV Rack 01 / U${String(newUStart).padStart(2, '0')}`;

      const updated: PlacedDevice = {
        ...dev,
        rackUnitPosition: newUStart === null ? undefined : newUStart,
        rackHorizontalPosition:
          overrideHorizPos !== undefined ? overrideHorizPos : dev.rackHorizontalPosition,
        rackShelfId: nextShelfId,
        rackShelfBay: nextShelfId ? nextShelfBay : undefined,
        rackShelfRow: nextShelfId ? nextShelfRow ?? 'front' : undefined,
        location: nextLocation,
      };
      persistDeviceUpdate(updated);
    }
  };

  const saveDeviceWidthProps = (
    deviceId: string,
    rackWidth: RackItemWidth,
    rackHorizontalPosition: number
  ) => {
    const dev = allDevices.find((d) => d.id === deviceId);
    if (!dev) return;

    // If changing to full width while bolted to an RSU shelf, detach from shelf cleanly
    if (rackWidth === 'full' && dev.rackShelfId) {
      const free = findNextFreeSlot(mountedItems, rackHeight, getDeviceRackUnits(dev) || 1, 'full', 0, dev.id);
      const nextU = free ? free.uStart : devicePlacements[dev.id] ?? 1;
      setDevicePlacements((prev) => ({ ...prev, [dev.id]: nextU }));
      persistDeviceUpdate({
        ...dev,
        rackWidth: 'full',
        rackHorizontalPosition: 0,
        rackShelfId: undefined,
        rackShelfBay: undefined,
        rackShelfRow: undefined,
        rackUnitPosition: nextU,
        location: `AV Rack 01 / U${String(nextU).padStart(2, '0')}`,
      });
      return;
    }

    if (dev.rackShelfId) {
      const clampedBay = clampRsuBay(dev.rackShelfBay ?? 0, rackWidth);
      persistDeviceUpdate({
        ...dev,
        rackWidth,
        rackShelfBay: clampedBay,
        rackHorizontalPosition: normalizeHorizontalPosition(rackWidth, rackHorizontalPosition),
      });
      return;
    }

    persistDeviceUpdate({
      ...dev,
      rackWidth,
      rackHorizontalPosition: normalizeHorizontalPosition(rackWidth, rackHorizontalPosition),
    });
  };

  const saveDeviceDepth = (deviceId: string, depthInches: number) => {
    const dev = allDevices.find((d) => d.id === deviceId);
    if (!dev) return;
    persistDeviceUpdate({
      ...dev,
      rackDepthInches: depthInches,
    });
  };

  const saveDeviceScrewCount = (deviceId: string, rackScrewCount: number | undefined) => {
    const dev = allDevices.find((d) => d.id === deviceId);
    if (!dev) return;
    persistDeviceUpdate({
      ...dev,
      rackScrewCount,
    });
  };

  const saveDeviceRackUnits = (deviceId: string, newRu: number) => {
    const dev = allDevices.find((d) => d.id === deviceId);
    if (!dev) return;
    const clampedRu = Math.min(8, Math.max(1, newRu));
    const currentU = devicePlacements[deviceId];
    const adjustedU =
      currentU !== undefined
        ? Math.min(Math.max(1, rackHeight - clampedRu + 1), currentU)
        : undefined;

    if (adjustedU !== undefined && adjustedU !== currentU) {
      setDevicePlacements((prev) => ({ ...prev, [deviceId]: adjustedU }));
    }

    // Multi-U devices cannot sit on a 1U Extron RSU shelf
    const detachShelf = clampedRu > 1 && Boolean(dev.rackShelfId);

    persistDeviceUpdate({
      ...dev,
      rackUnits: clampedRu,
      rackUnitPosition: adjustedU,
      rackShelfId: detachShelf ? undefined : dev.rackShelfId,
      rackShelfBay: detachShelf ? undefined : dev.rackShelfBay,
      rackShelfRow: detachShelf ? undefined : dev.rackShelfRow,
    });
  };

  // UI state
  const [activeTab, setActiveTab] = useState<'accessories' | 'staging' | 'guidelines'>('accessories');
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [targetSlotU, setTargetSlotU] = useState<number | null>(null);
  const [targetRsuBay, setTargetRsuBay] = useState<TargetRsuBaySelection | null>(null);
  const [viewMode, setViewMode] = useState<RackViewMode>('standard');
  const [elevationFace, setElevationFace] = useState<RackElevationFace>('front');
  const [activeDrag, setActiveDrag] = useState<DragPayload | null>(null);
  const [scrollToURequest, setScrollToURequest] = useState<{ u: number; nonce: number } | null>(
    null
  );

  useEscapeDismiss(
    isOpen && Boolean(activeDrag),
    () => setActiveDrag(null),
    ESCAPE_PRIORITY.INLINE_CANCEL
  );

  // Build unified mounted items list
  const mountedItems: MountedRackItem[] = useMemo(() => {
    const list: MountedRackItem[] = [];
    const shelfById = new Map<string, RackAccessory>();
    accessories.forEach((acc) => {
      if (acc.type === 'rsu-shelf') shelfById.set(acc.id, acc);
    });

    allDevices.forEach((dev) => {
      const parentShelf = dev.rackShelfId ? shelfById.get(dev.rackShelfId) : undefined;
      const uStart = parentShelf ? parentShelf.uStart : devicePlacements[dev.id];
      const ru = getDeviceRackUnits(dev);
      if (uStart && ru > 0) {
        const tplDefaults = templateDefaultsMap.get(dev.templateId);
        const watts =
          typeof dev.powerConsumptionWatts === 'number'
            ? dev.powerConsumptionWatts
            : tplDefaults?.powerWatts ?? 0;
        const depthInches =
          typeof dev.rackDepthInches === 'number'
            ? dev.rackDepthInches
            : tplDefaults?.depthInches;
        const screwOverride =
          typeof dev.rackScrewCount === 'number'
            ? dev.rackScrewCount
            : tplDefaults?.rackScrewCount;
        const effectiveScrews = parentShelf
          ? 0
          : getItemRackScrewCount({
              kind: 'device',
              uHeight: ru,
              rackWidth: dev.rackWidth || 'full',
              rackHorizontalPosition: dev.rackHorizontalPosition || 0,
              rackShelfId: undefined,
              rackScrewCountOverride: screwOverride,
              deviceRef: dev,
            });

        list.push({
          id: dev.id,
          kind: 'device',
          name: dev.customName || dev.productName || dev.model,
          subtitle: `${dev.manufacturer} · ${dev.model}`,
          deviceTag: dev.deviceTag,
          uStart,
          uHeight: ru,
          rackWidth: dev.rackWidth || 'full',
          rackHorizontalPosition: dev.rackHorizontalPosition || 0,
          rackDepthInches: depthInches,
          rackShelfId: parentShelf?.id,
          rackShelfBay: parentShelf ? dev.rackShelfBay ?? 0 : undefined,
          rackShelfRow: parentShelf ? dev.rackShelfRow ?? 'front' : undefined,
          category: dev.category,
          powerWatts: watts,
          rackScrewCount: effectiveScrews,
          rackScrewCountOverride: screwOverride,
          deviceRef: dev,
        });
      }
    });

    accessories.forEach((acc) => {
      const effectiveScrews = getItemRackScrewCount({
        kind: 'accessory',
        uHeight: acc.rackUnits,
        rackWidth: 'full',
        rackHorizontalPosition: 0,
        accessoryType: acc.type,
        rackScrewCountOverride: acc.rackScrewCount,
        accessoryRef: acc,
      });
      list.push({
        id: acc.id,
        kind: 'accessory',
        name: acc.name,
        subtitle: acc.notes || `${acc.rackUnits}RU Accessory`,
        uStart: acc.uStart,
        uHeight: acc.rackUnits,
        rackWidth: 'full',
        rackHorizontalPosition: 0,
        accessoryType: acc.type,
        powerWatts: 0,
        rackScrewCount: effectiveScrews,
        rackScrewCountOverride: acc.rackScrewCount,
        accessoryRef: acc,
        rsuLayout: acc.type === 'rsu-shelf' ? rsuLayoutByShelfId.get(acc.id) : undefined,
      });
    });

    return list.sort((a, b) => b.uStart - a.uStart);
  }, [allDevices, devicePlacements, accessories, templateDefaultsMap, rsuLayoutByShelfId]);

  // Unassigned rackmount devices
  const unassignedDevices = useMemo(() => {
    const activeRsuIds = new Set(
      accessories.filter((a) => a.type === 'rsu-shelf').map((a) => a.id)
    );
    return allDevices.filter((dev) => {
      const mountedOnShelf = Boolean(dev.rackShelfId && activeRsuIds.has(dev.rackShelfId));
      const isPlaced = mountedOnShelf || Boolean(devicePlacements[dev.id]);
      return !isPlaced && getDeviceRackUnits(dev) > 0;
    });
  }, [allDevices, devicePlacements, accessories]);

  // Compute slot occupancy, conflicts, out-of-bounds items, and real power/thermal metrics
  const occupancy = useMemo(
    () => computeSlotOccupancy(mountedItems, rackHeight),
    [mountedItems, rackHeight]
  );

  const metrics = useMemo(
    () => computeRackMetrics(mountedItems, rackHeight, occupancy),
    [mountedItems, rackHeight, occupancy]
  );

  const selectedItem = useMemo(
    () => (selectedItemId ? mountedItems.find((i) => i.id === selectedItemId) ?? null : null),
    [mountedItems, selectedItemId]
  );

  const rsuShelves = useMemo(
    () => accessories.filter((a) => a.type === 'rsu-shelf').sort((a, b) => a.uStart - b.uStart),
    [accessories]
  );

  const jumpToSlotU = (u: number) => {
    setScrollToURequest({ u, nonce: Date.now() });
  };

  // Helper: sync all devices bolted onto an RSU shelf when that shelf moves to a new U
  const syncShelfChildrenU = (shelf: RackAccessory, newU: number) => {
    const spec = getRsuSpec(shelf);
    const children = allDevices.filter((d) => d.rackShelfId === shelf.id);
    if (children.length === 0) return;

    setDevicePlacements((prev) => {
      const next = { ...prev };
      children.forEach((child) => {
        next[child.id] = newU;
      });
      return next;
    });

    children.forEach((child) => {
      persistDeviceUpdate({
        ...child,
        rackUnitPosition: newU,
        location: `AV Rack 01 / U${String(newU).padStart(2, '0')} (${spec.model})`,
      });
    });
  };

  // Re-order handlers
  const handleMoveItem = (itemId: string, delta: number) => {
    const item = mountedItems.find((i) => i.id === itemId);
    if (!item) return;

    // If a device is bolted to an RSU shelf, moving up/down moves the whole RSU shelf
    if (item.kind === 'device' && item.rackShelfId) {
      const parentShelf = accessories.find((a) => a.id === item.rackShelfId);
      if (parentShelf) {
        const newU = Math.min(rackHeight, Math.max(1, parentShelf.uStart + delta));
        if (newU === parentShelf.uStart) return;
        setAccessories((prev) =>
          prev.map((a) => (a.id === parentShelf.id ? { ...a, uStart: newU } : a))
        );
        syncShelfChildrenU(parentShelf, newU);
      }
      return;
    }

    const newU = Math.min(Math.max(1, rackHeight - item.uHeight + 1), Math.max(1, item.uStart + delta));
    if (newU === item.uStart) return;

    if (item.kind === 'device') {
      saveDevicePlacement(item.id, newU);
    } else {
      setAccessories((prev) =>
        prev.map((a) => (a.id === item.id ? { ...a, uStart: newU } : a))
      );
      if (item.accessoryType === 'rsu-shelf' && item.accessoryRef) {
        syncShelfChildrenU(item.accessoryRef, newU);
      }
    }
  };

  const handleSetItemU = (itemId: string, targetU: number) => {
    const item = mountedItems.find((i) => i.id === itemId);
    if (!item) return;

    const clampedU = Math.min(Math.max(1, rackHeight - item.uHeight + 1), Math.max(1, targetU));
    if (item.kind === 'device') {
      // Setting a shelf-mounted device to a different U detaches it from the shelf
      if (item.rackShelfId) {
        saveDevicePlacement(item.id, clampedU, item.rackHorizontalPosition, {
          rackShelfId: undefined,
          rackShelfBay: undefined,
          rackShelfRow: undefined,
        });
      } else {
        saveDevicePlacement(item.id, clampedU);
      }
    } else {
      setAccessories((prev) =>
        prev.map((a) => (a.id === item.id ? { ...a, uStart: clampedU } : a))
      );
      if (item.accessoryType === 'rsu-shelf' && item.accessoryRef) {
        syncShelfChildrenU(item.accessoryRef, clampedU);
      }
    }
  };

  const handleDropAtSlot = (payload: DragPayload, targetU: number) => {
    const clampedU = Math.min(Math.max(1, rackHeight - payload.uHeight + 1), Math.max(1, targetU));
    if (payload.source === 'staged') {
      saveDevicePlacement(payload.id, clampedU, payload.horizontalPos, {
        rackShelfId: undefined,
        rackShelfBay: undefined,
        rackShelfRow: undefined,
      });
      setSelectedItemId(payload.id);
    } else {
      handleSetItemU(payload.id, clampedU);
      setSelectedItemId(payload.id);
    }
    setTargetSlotU(null);
    setActiveDrag(null);
  };

  // Bolt a fractional 1U device onto an Extron RSU shelf at exact 1/8-rack bay & front/rear row
  const handleMountDeviceOnShelf = (
    deviceId: string,
    shelfId: string,
    bay: number,
    row: RsuShelfRow = 'front'
  ) => {
    const shelf = accessories.find((a) => a.id === shelfId && a.type === 'rsu-shelf');
    const dev = allDevices.find((d) => d.id === deviceId);
    if (!shelf || !dev) return;

    const width: RackWidthFraction =
      dev.rackWidth && dev.rackWidth !== 'full' ? dev.rackWidth : 'quarter';
    const spec = getRsuSpec(shelf);
    const effectiveRow: RsuShelfRow = row === 'rear' && spec.supportsRearRow ? 'rear' : 'front';
    const clampedBay = clampRsuBay(bay, width);

    saveDevicePlacement(dev.id, shelf.uStart, dev.rackHorizontalPosition, {
      rackShelfId: shelf.id,
      rackShelfBay: clampedBay,
      rackShelfRow: effectiveRow,
    });
    setTargetRsuBay(null);
    setTargetSlotU(null);
    setActiveDrag(null);
  };

  const handleDropOnRsuShelf = (
    payload: DragPayload,
    shelfId: string,
    bay: number,
    row: RsuShelfRow
  ) => {
    handleMountDeviceOnShelf(payload.id, shelfId, bay, row);
    setSelectedItemId(payload.id);
  };

  const handleNudgeDeviceRsuBay = (deviceId: string, deltaBay: number) => {
    const dev = allDevices.find((d) => d.id === deviceId);
    if (!dev || !dev.rackShelfId) return;
    const width: RackWidthFraction =
      dev.rackWidth && dev.rackWidth !== 'full' ? dev.rackWidth : 'quarter';
    const nextBay = clampRsuBay((dev.rackShelfBay ?? 0) + deltaBay, width);
    if (nextBay === (dev.rackShelfBay ?? 0)) return;
    persistDeviceUpdate({
      ...dev,
      rackShelfBay: nextBay,
    });
  };

  const handleSetDeviceRsuRow = (deviceId: string, row: RsuShelfRow) => {
    const dev = allDevices.find((d) => d.id === deviceId);
    if (!dev || !dev.rackShelfId) return;
    persistDeviceUpdate({
      ...dev,
      rackShelfRow: row,
    });
  };

  const handleDetachDeviceFromShelf = (deviceId: string) => {
    const dev = allDevices.find((d) => d.id === deviceId);
    if (!dev) return;
    const width: RackWidthFraction = dev.rackWidth || 'quarter';
    const free = findNextFreeSlot(mountedItems, rackHeight, 1, width, 0, dev.id);
    const nextU = free ? free.uStart : 1;
    const nextH = free ? free.horizontalPos : 0;

    saveDevicePlacement(dev.id, nextU, nextH, {
      rackShelfId: undefined,
      rackShelfBay: undefined,
      rackShelfRow: undefined,
    });
  };

  // 1-click "Place on Extron RSU Shelf" for any standalone fractional 1U device
  const handleWrapDeviceInNewRsu = (deviceId: string, model: ExtronRsuModel = 'RSU-129') => {
    const dev = allDevices.find((d) => d.id === deviceId);
    if (!dev) return;

    const currentU = devicePlacements[dev.id];
    const targetU =
      currentU ??
      findNextFreeSlot(mountedItems, rackHeight, 1, 'full', 0, dev.id)?.uStart ??
      1;
    const newShelf = createRsuShelfAccessory(model, targetU);

    setAccessories((prev) => [...prev, newShelf]);
    setDevicePlacements((prev) => ({ ...prev, [dev.id]: targetU }));
    persistDeviceUpdate({
      ...dev,
      rackUnits: 1,
      rackUnitPosition: targetU,
      rackShelfId: newShelf.id,
      rackShelfBay: 0,
      rackShelfRow: 'front',
      location: `AV Rack 01 / U${String(targetU).padStart(2, '0')} (${model})`,
    });
    setSelectedItemId(newShelf.id);
    jumpToSlotU(targetU);
  };

  // Add Extron RSU shelf at explicit U, currently selected empty slot, or lowest free slot
  const handleAddRsuShelf = (model: ExtronRsuModel, explicitTargetU?: number) => {
    const preferredU = explicitTargetU ?? targetSlotU ?? undefined;
    let chosenU: number;
    if (preferredU !== undefined) {
      chosenU = Math.min(rackHeight, Math.max(1, preferredU));
    } else {
      const free = findNextFreeSlot(mountedItems, rackHeight, 1, 'full', 0);
      chosenU = free ? free.uStart : 1;
    }

    const newShelf = createRsuShelfAccessory(model, chosenU);
    setAccessories((prev) => [...prev, newShelf]);
    setSelectedItemId(newShelf.id);
    setTargetSlotU(null);
    jumpToSlotU(chosenU);
  };

  const handleChangeRsuModel = (shelfId: string, model: ExtronRsuModel) => {
    const spec = EXTRON_RSU_SPECS[model];
    setAccessories((prev) =>
      prev.map((a) =>
        a.id === shelfId
          ? {
              ...a,
              name: spec.shortName,
              rsuModel: model,
              rsuDepthInches: spec.depthInches,
              rsuPartNumber: spec.partNumber,
              notes: `${spec.partNumber} · ${spec.nominalDepthLabel} deep`,
            }
          : a
      )
    );
    // Update location strings on child devices
    allDevices
      .filter((d) => d.rackShelfId === shelfId)
      .forEach((child) => {
        const shelf = accessories.find((a) => a.id === shelfId);
        const u = shelf?.uStart ?? devicePlacements[child.id] ?? 1;
        persistDeviceUpdate({
          ...child,
          location: `AV Rack 01 / U${String(u).padStart(2, '0')} (${model})`,
        });
      });
  };

  const handleToggleRsuFalseFronts = (shelfId: string, include: boolean) => {
    setAccessories((prev) =>
      prev.map((a) => (a.id === shelfId ? { ...a, includeFalseFronts: include } : a))
    );
  };

  // Add standard accessory (blanks, utility shelves, cable managers)
  const handleAddAccessory = (
    type: RackAccessoryType,
    ru: number,
    label: string,
    explicitTargetU?: number
  ) => {
    const preferredU = explicitTargetU ?? targetSlotU ?? undefined;
    let chosenU: number;
    if (preferredU !== undefined) {
      chosenU = Math.min(Math.max(1, rackHeight - ru + 1), Math.max(1, preferredU));
    } else {
      const free = findNextFreeSlot(mountedItems, rackHeight, ru, 'full', 0);
      chosenU = free ? free.uStart : 1;
    }

    const newAcc: RackAccessory = {
      id: `acc-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`,
      name: label,
      type,
      rackUnits: ru,
      uStart: chosenU,
      notes:
        type === 'blank-vented'
          ? 'Thermal airflow vent'
          : type === 'shelf'
          ? 'Non-rackmount utility gear'
          : type === 'cable-manager'
          ? 'Patch cable management'
          : 'Solid dust blank',
    };

    setAccessories((prev) => [...prev, newAcc]);
    setSelectedItemId(newAcc.id);
    setTargetSlotU(null);
    jumpToSlotU(chosenU);
  };

  const handleUpdateAccessory = (accId: string, patch: Partial<RackAccessory>) => {
    setAccessories((prev) => prev.map((a) => (a.id === accId ? { ...a, ...patch } : a)));
  };

  const handleDeleteAccessory = (accId: string) => {
    const targetAcc = accessories.find((a) => a.id === accId);
    // If deleting an RSU shelf, detach its hosted devices safely to Staging
    if (targetAcc?.type === 'rsu-shelf') {
      allDevices
        .filter((d) => d.rackShelfId === accId)
        .forEach((child) => {
          saveDevicePlacement(child.id, null, undefined, {
            rackShelfId: undefined,
            rackShelfBay: undefined,
            rackShelfRow: undefined,
          });
        });
    }

    setAccessories((prev) => prev.filter((a) => a.id !== accId));
    if (selectedItemId === accId) setSelectedItemId(null);
    if (targetRsuBay?.shelfId === accId) setTargetRsuBay(null);
  };

  const handleUnmountDevice = (deviceId: string) => {
    saveDevicePlacement(deviceId, null, undefined, {
      rackShelfId: undefined,
      rackShelfBay: undefined,
      rackShelfRow: undefined,
    });
    if (selectedItemId === deviceId) setSelectedItemId(null);
  };

  const handleMountDevice = (dev: PlacedDevice) => {
    const ru = getDeviceRackUnits(dev) || 1;
    const width: RackItemWidth = dev.rackWidth || 'full';
    const prefPos = dev.rackHorizontalPosition || 0;

    let chosenU: number;
    let chosenH = prefPos;

    if (targetSlotU !== null) {
      chosenU = Math.min(Math.max(1, rackHeight - ru + 1), Math.max(1, targetSlotU));
    } else {
      const free = findNextFreeSlot(mountedItems, rackHeight, ru, width, prefPos);
      if (free) {
        chosenU = free.uStart;
        chosenH = free.horizontalPos;
      } else {
        chosenU = 1;
      }
    }

    saveDevicePlacement(dev.id, chosenU, chosenH, {
      rackShelfId: undefined,
      rackShelfBay: undefined,
      rackShelfRow: undefined,
    });
    setSelectedItemId(dev.id);
    setTargetSlotU(null);
    jumpToSlotU(chosenU);
  };

  // AVIXA F502.01 Auto-Arrange (collision-free, RSU shelf + 1/8 width aware)
  const handleAutoArrangeAvixa = () => {
    const arranged = autoArrangeAvixa(allDevices, accessories, rackHeight);

    const nextPlacements: Record<string, number> = {};
    Object.entries(arranged.devicePlacements).forEach(([id, pos]) => {
      nextPlacements[id] = pos.uStart;
    });
    setDevicePlacements(nextPlacements);
    setAccessories(arranged.accessories);

    const arrangedShelfById = new Map<string, RackAccessory>();
    arranged.accessories.forEach((a) => {
      if (a.type === 'rsu-shelf') arrangedShelfById.set(a.id, a);
    });

    allDevices.forEach((dev) => {
      if (getDeviceRackUnits(dev) <= 0) return;
      const assigned = arranged.devicePlacements[dev.id];
      const parentShelf = dev.rackShelfId ? arrangedShelfById.get(dev.rackShelfId) : undefined;
      persistDeviceUpdate({
        ...dev,
        rackUnitPosition: assigned ? assigned.uStart : undefined,
        rackHorizontalPosition: assigned
          ? assigned.horizontalPos
          : dev.rackHorizontalPosition,
        location: assigned
          ? parentShelf
            ? `AV Rack 01 / U${String(assigned.uStart).padStart(2, '0')} (${getRsuSpec(parentShelf).model})`
            : `AV Rack 01 / U${String(assigned.uStart).padStart(2, '0')}`
          : 'Unassigned',
      });
    });
  };

  const handleClearRack = () => {
    const previouslyPlacedIds = new Set([
      ...Object.keys(devicePlacements),
      ...allDevices.filter((d) => Boolean(d.rackShelfId)).map((d) => d.id),
    ]);
    setDevicePlacements({});
    setAccessories([]);
    setSelectedItemId(null);
    setTargetSlotU(null);
    setTargetRsuBay(null);

    previouslyPlacedIds.forEach((devId) => {
      const dev = allDevices.find((d) => d.id === devId);
      if (dev) {
        persistDeviceUpdate({
          ...dev,
          rackUnitPosition: undefined,
          rackShelfId: undefined,
          rackShelfBay: undefined,
          rackShelfRow: undefined,
          location: 'Unassigned',
        });
      }
    });
  };

  const headerExtra = (
    <div className="flex items-center gap-2">
      {/* Rack Height Stepper + Quick Standard Presets */}
      <div className="flex items-center gap-1.5 bg-background border border-border rounded-lg px-2 py-1 text-xs">
        <span className="text-[10px] text-muted font-mono whitespace-nowrap">Rack Size</span>
        <div className="flex items-center gap-0.5">
          <Button
            isIconOnly
            size="sm"
            variant="secondary"
            isDisabled={rackHeight <= 4}
            onPress={() => handleSetRackHeight(rackHeight - 1)}
            aria-label="Decrease rack height by 1U"
            className="h-6 min-w-6 w-6 px-0 font-mono text-xs rounded-md"
          >
            -
          </Button>
          <Input
            type="number"
            min={4}
            max={54}
            aria-label="Rack height in U"
            value={String(rackHeight)}
            onChange={(e) => handleSetRackHeight(parseInt(e.target.value, 10) || 24)}
            className="w-11 h-6 text-center bg-field-background border border-field-border rounded-md text-foreground font-mono tabular-nums text-xs font-semibold px-1 py-0"
          />
          <Button
            isIconOnly
            size="sm"
            variant="secondary"
            isDisabled={rackHeight >= 54}
            onPress={() => handleSetRackHeight(rackHeight + 1)}
            aria-label="Increase rack height by 1U"
            className="h-6 min-w-6 w-6 px-0 font-mono text-xs rounded-md"
          >
            +
          </Button>
        </div>

        <div className="hidden lg:flex items-center gap-0.5 ml-1 border-l border-separator pl-1.5">
          {QUICK_RACK_PRESETS.map((h) => (
            <Button
              key={h}
              size="sm"
              variant={rackHeight === h ? 'primary' : 'ghost'}
              onPress={() => handleSetRackHeight(h)}
              className="h-6 min-w-0 px-1.5 text-[10px] font-mono tabular-nums rounded-md whitespace-nowrap shrink-0"
            >
              {h}U
            </Button>
          ))}
        </div>
      </div>
    </div>
  );

  const footer = (
    <>
      <div className="flex items-center gap-2 text-xs text-muted font-mono tabular-nums flex-wrap">
        <span className="text-foreground font-medium">
          {metrics.hardwareCount} hardware
        </span>
        <span aria-hidden="true">·</span>
        <span>
          {metrics.rsuShelfCount} RSU {metrics.rsuShelfCount === 1 ? 'shelf' : 'shelves'}
        </span>
        <span aria-hidden="true">·</span>
        <span>{metrics.ventedBlankCount} vented</span>
        <span aria-hidden="true">·</span>
        <span data-testid="rack-footer-screw-count" className="text-slate-200">
          {metrics.screw1032Count}× #10-32
        </span>
        {metrics.totalWatts > 0 && (
          <>
            <span aria-hidden="true">·</span>
            <span className="text-sky-300">
              {metrics.totalWatts} W ({metrics.btuPerHour} BTU/hr)
            </span>
          </>
        )}
      </div>

      <Button size="sm" variant="secondary" onPress={onClose}>
        Done
      </Button>
    </>
  );

  const sortedConflicts = Array.from(occupancy.conflictingSlots).sort((a, b) => b - a);
  const selectedDeviceParentShelf =
    selectedItem?.kind === 'device' && selectedItem.rackShelfId
      ? accessories.find((a) => a.id === selectedItem.rackShelfId && a.type === 'rsu-shelf') ?? null
      : null;
  const selectedDeviceParentSpec = selectedDeviceParentShelf
    ? getRsuSpec(selectedDeviceParentShelf)
    : null;

  return (
    <AppModal
      isOpen={isOpen}
      onClose={onClose}
      maxWidthClass="max-w-6xl"
      dialogClassName="h-[90vh] max-h-[90vh]"
      bodyClassName="p-0 flex flex-col overflow-hidden select-none"
      icon={<Server className="w-4 h-4 text-sky-400" />}
      title={
        <div className="flex items-center gap-2 min-w-0">
          <span className="truncate">19-Inch EIA Equipment Rack Elevation</span>
          <span className="text-xs font-mono tabular-nums text-sky-300 whitespace-nowrap shrink-0">
            · {rackHeight}U Headend Cabinet
          </span>
        </div>
      }
      subtitle="Arrange 19-inch hardware, Extron RSU 1/8–1/2 rack shelving, false fronts, and airflow panels"
      headerExtra={headerExtra}
      footer={footer}
    >
      {/* Conflict Warning Banner (clickable U jump chips + 1-click Auto-Resolve) */}
      {sortedConflicts.length > 0 && (
        <div className="px-4 py-2 border-b border-separator bg-surface-secondary/50 shrink-0">
          <Alert status="warning" className="py-2 px-3 items-center">
            <Alert.Indicator />
            <Alert.Content className="flex-row items-center justify-between gap-3 flex-1 flex-wrap">
              <Alert.Description className="text-xs flex items-center gap-1.5 flex-wrap">
                <strong>Slot Overlap Warning:</strong>
                <span>Multiple items occupy</span>
                {sortedConflicts.map((u) => (
                  <button
                    key={u}
                    type="button"
                    onClick={() => jumpToSlotU(u)}
                    className="px-1.5 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/50 text-amber-200 font-mono text-[10.5px] font-semibold cursor-pointer"
                    title={`Scroll to slot U${u}`}
                  >
                    U{u}
                  </button>
                ))}
                <span>— click a slot to inspect or auto-resolve.</span>
              </Alert.Description>
              <Button
                size="sm"
                variant="primary"
                onPress={handleAutoArrangeAvixa}
                className="shrink-0 h-7 text-[11px] whitespace-nowrap"
              >
                Auto-Resolve Slots
              </Button>
            </Alert.Content>
          </Alert>
        </div>
      )}

      {/* Out-of-Bounds Warning Banner when rack height is smaller than placed items */}
      {occupancy.outOfBoundsIds.size > 0 && (
        <div className="px-4 py-2 border-b border-separator bg-rose-950/30 shrink-0 flex items-center justify-between gap-3">
          <p className="text-xs text-rose-200">
            <strong>{occupancy.outOfBoundsIds.size} item(s)</strong> sit above the current{' '}
            <span className="font-mono">{rackHeight}U</span> cabinet roof. Increase rack height or
            reflow them inside the cabinet.
          </p>
          <Button
            size="sm"
            variant="secondary"
            onPress={handleAutoArrangeAvixa}
            className="shrink-0 h-7 text-[11px] whitespace-nowrap"
          >
            Fit Into {rackHeight}U
          </Button>
        </div>
      )}

      {/* Split Workspace: Scrollable Interactive Rack Bay (Left) + Inspector & Toolbox (Right) */}
      <div className="flex-1 min-h-0 overflow-hidden flex flex-col md:flex-row">
        {/* LEFT: 19-INCH EIA RACK CABINET BAY */}
        <RackCabinetView
          rackHeight={rackHeight}
          mountedItems={mountedItems}
          occupancy={occupancy}
          metrics={metrics}
          viewMode={viewMode}
          onChangeViewMode={setViewMode}
          elevationFace={elevationFace}
          onChangeElevationFace={setElevationFace}
          selectedItemId={selectedItemId}
          onSelectItem={setSelectedItemId}
          targetSlotU={targetSlotU}
          onSelectTargetSlotU={setTargetSlotU}
          activeDrag={activeDrag}
          onStartDragMounted={(item) =>
            setActiveDrag({
              source: 'mounted',
              id: item.id,
              uHeight: item.uHeight,
              rackWidth: item.rackWidth,
              horizontalPos: item.rackHorizontalPosition,
              isAccessory: item.kind === 'accessory',
              currentShelfId: item.rackShelfId,
            })
          }
          onEndDrag={() => setActiveDrag(null)}
          onDropAtSlot={handleDropAtSlot}
          onDropOnRsuShelf={handleDropOnRsuShelf}
          onMoveItem={handleMoveItem}
          onUnmountDevice={handleUnmountDevice}
          onDeleteAccessory={handleDeleteAccessory}
          onQuickAddAccessory={(type, ru, label, u) => handleAddAccessory(type, ru, label, u)}
          onQuickAddRsuShelf={(model, u) => handleAddRsuShelf(model, u)}
          scrollToURequest={scrollToURequest}
        />

        {/* RIGHT: UNIFIED SCROLLABLE INSPECTOR + TOOLBOX, STAGING & METRICS SIDEBAR */}
        <div className="w-full md:w-[376px] bg-surface/90 border-t md:border-t-0 border-separator flex flex-col min-h-0 overflow-y-auto shrink-0">
          {/* Pinned Selected Extron RSU Shelf Inspector */}
          {selectedItem &&
            selectedItem.accessoryType === 'rsu-shelf' &&
            selectedItem.accessoryRef &&
            selectedItem.rsuLayout && (
              <RsuShelfInspector
                shelf={selectedItem.accessoryRef}
                layout={selectedItem.rsuLayout}
                rackHeight={rackHeight}
                occupiedSlots={occupancy.occupiedSlots}
                allDevices={allDevices}
                targetRsuBay={targetRsuBay}
                onSelectTargetRsuBay={setTargetRsuBay}
                onClose={() => setSelectedItemId(null)}
                onSetShelfU={(u) => {
                  handleSetItemU(selectedItem.id, u);
                  jumpToSlotU(u);
                }}
                onMoveShelf={(delta) => handleMoveItem(selectedItem.id, delta)}
                onChangeRsuModel={(model) => handleChangeRsuModel(selectedItem.id, model)}
                onToggleFalseFronts={(include) =>
                  handleToggleRsuFalseFronts(selectedItem.id, include)
                }
                onChangeScrewCount={(count) =>
                  handleUpdateAccessory(selectedItem.id, { rackScrewCount: count })
                }
                onSelectDevice={(devId) => setSelectedItemId(devId)}
                onMountDeviceOnShelf={(devId, shelfId, bay, row) =>
                  handleMountDeviceOnShelf(devId, shelfId, bay, row)
                }
                onDetachDeviceFromShelf={handleDetachDeviceFromShelf}
                onDeleteShelf={() => handleDeleteAccessory(selectedItem.id)}
              />
            )}

          {/* Pinned Selected Device OR Standard Accessory Inspector */}
          {selectedItem && selectedItem.accessoryType !== 'rsu-shelf' && (
            <div className="p-3 border-b border-separator bg-surface-secondary/70 shrink-0 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[10.5px] font-mono text-sky-300 tabular-nums">
                    {selectedItem.kind === 'device' ? 'Mounted Hardware' : 'Rack Accessory'} · U
                    {selectedItem.uStart}
                    {selectedItem.uHeight > 1
                      ? `–U${selectedItem.uStart + selectedItem.uHeight - 1}`
                      : ''}{' '}
                    ({selectedItem.uHeight}RU
                    {selectedItem.kind === 'device'
                      ? ` · ${formatRackWidthShort(selectedItem.rackWidth)}`
                      : ''}
                    )
                  </div>
                  <h4 className="font-semibold text-foreground text-xs truncate mt-0.5">
                    {selectedItem.deviceTag ? `${selectedItem.deviceTag} — ` : ''}
                    {selectedItem.name}
                  </h4>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedItemId(null)}
                  aria-label="Close item inspector"
                  className="p-1 rounded-md text-muted hover:text-foreground hover:bg-default transition-colors cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* U Slot Picker + Quick Nudge */}
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-muted shrink-0">Slot</span>
                <AppSelect
                  ariaLabel="Move rack item to U slot"
                  size="xs"
                  value={String(selectedItem.uStart)}
                  onChange={(val) => {
                    const u = parseInt(val, 10);
                    handleSetItemU(selectedItem.id, u);
                    jumpToSlotU(u);
                  }}
                  options={Array.from(
                    { length: Math.max(1, rackHeight - selectedItem.uHeight + 1) },
                    (_, i) => i + 1
                  ).map((u) => ({
                    value: String(u),
                    label: `U${u}${
                      occupancy.occupiedSlots.has(u) && u !== selectedItem.uStart
                        ? ' (occupied)'
                        : ''
                    }`,
                  }))}
                  className="flex-1"
                />
                <ButtonGroup size="sm" variant="secondary">
                  <Button
                    isIconOnly
                    size="sm"
                    variant="secondary"
                    isDisabled={selectedItem.uStart + selectedItem.uHeight > rackHeight}
                    onPress={() => handleMoveItem(selectedItem.id, 1)}
                    aria-label="Move Up 1U"
                    className="h-7 w-7 min-w-7 px-0"
                  >
                    <ArrowUp className="w-3 h-3" />
                  </Button>
                  <Button
                    isIconOnly
                    size="sm"
                    variant="secondary"
                    isDisabled={selectedItem.uStart <= 1}
                    onPress={() => handleMoveItem(selectedItem.id, -1)}
                    aria-label="Move Down 1U"
                    className="h-7 w-7 min-w-7 px-0"
                  >
                    <ArrowDown className="w-3 h-3" />
                  </Button>
                </ButtonGroup>
              </div>

              {/* Hardware-specific width, depth, RSU shelf bay, and RU height controls */}
              {selectedItem.kind === 'device' ? (
                <div className="space-y-2 pt-1.5 border-t border-separator/80">
                  <div className="grid grid-cols-3 gap-1.5">
                    <div className="space-y-1">
                      <span className="text-[10px] text-muted block">Width</span>
                      <AppSelect
                        ariaLabel="Device rack width"
                        size="xs"
                        value={selectedItem.rackWidth}
                        onChange={(val) =>
                          saveDeviceWidthProps(selectedItem.id, val as RackItemWidth, 0)
                        }
                        options={[
                          { value: 'full', label: 'Full (19")' },
                          { value: 'half', label: '1/2 (4/8)' },
                          { value: 'quarter', label: '1/4 (2/8)' },
                          { value: 'eighth', label: '1/8 (1/8)' },
                        ]}
                      />
                    </div>
                    <div className="space-y-1">
                      <span className="text-[10px] text-muted block">Height</span>
                      <AppSelect
                        ariaLabel="Device rack height in U"
                        size="xs"
                        value={String(selectedItem.uHeight)}
                        onChange={(val) => saveDeviceRackUnits(selectedItem.id, parseInt(val, 10))}
                        options={[1, 2, 3, 4, 5, 6].map((ru) => ({
                          value: String(ru),
                          label: `${ru}U`,
                        }))}
                      />
                    </div>
                    <div className="space-y-1">
                      <span className="text-[10px] text-muted block">Depth</span>
                      <AppSelect
                        ariaLabel="Device chassis depth"
                        size="xs"
                        value={String(
                          getEstimatedDeviceDepthInches({
                            rackDepthInches: selectedItem.rackDepthInches,
                            rackWidth: selectedItem.rackWidth,
                          })
                        )}
                        onChange={(val) => saveDeviceDepth(selectedItem.id, parseFloat(val))}
                        options={[
                          { value: '3', label: '3"' },
                          { value: '6', label: '6"' },
                          { value: '9', label: '9"' },
                          { value: '12', label: '12"+' },
                        ]}
                      />
                    </div>
                  </div>

                  {/* Extron RSU Shelf Mounting Controls (when bolted onto an RSU shelf) */}
                  {selectedDeviceParentShelf && selectedDeviceParentSpec ? (
                    <div className="p-2 rounded-md bg-sky-950/35 border border-sky-500/35 space-y-2">
                      <div className="flex items-center justify-between gap-2 text-[10.5px]">
                        <span className="font-mono text-sky-200 truncate">
                          On {selectedDeviceParentSpec.shortName} · U{selectedDeviceParentShelf.uStart}
                        </span>
                        <button
                          type="button"
                          onClick={() => setSelectedItemId(selectedDeviceParentShelf.id)}
                          className="text-sky-300 hover:text-sky-100 font-medium whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          Inspect Shelf
                        </button>
                      </div>

                      {/* 1/8-Rack Bay Slide Controls */}
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10.5px] text-muted font-mono tabular-nums">
                          {formatRsuBayRange(
                            selectedItem.rackShelfBay ?? 0,
                            selectedItem.rackWidth
                          )}{' '}
                          of 8
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={(selectedItem.rackShelfBay ?? 0) <= 0}
                            onClick={() => handleNudgeDeviceRsuBay(selectedItem.id, -1)}
                            aria-label="Slide device left 1/8 rack bay"
                            className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded bg-background hover:bg-surface-secondary border border-border text-[10px] font-mono text-foreground disabled:opacity-35 cursor-pointer"
                          >
                            <ArrowLeft className="w-2.5 h-2.5" />
                            1/8
                          </button>
                          <button
                            type="button"
                            disabled={
                              (selectedItem.rackShelfBay ?? 0) +
                                getWidthInEighths(selectedItem.rackWidth) >=
                              8
                            }
                            onClick={() => handleNudgeDeviceRsuBay(selectedItem.id, 1)}
                            aria-label="Slide device right 1/8 rack bay"
                            className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded bg-background hover:bg-surface-secondary border border-border text-[10px] font-mono text-foreground disabled:opacity-35 cursor-pointer"
                          >
                            1/8
                            <ArrowRight className="w-2.5 h-2.5" />
                          </button>
                        </div>
                      </div>

                      {/* Front / Rear Row Switcher (on 9" RSU 129 & 6" RSU 126) */}
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] text-muted">Shelf Row</span>
                        <div className="flex items-center gap-1">
                          <div
                            role="group"
                            aria-label="RSU shelf row placement"
                            className="flex items-center gap-0.5 p-0.5 bg-background border border-border rounded-md"
                          >
                            {(['front', 'rear'] as const).map((rowOpt) => {
                              const active = (selectedItem.rackShelfRow ?? 'front') === rowOpt;
                              const disabled =
                                rowOpt === 'rear' && !selectedDeviceParentSpec.supportsRearRow;
                              return (
                                <button
                                  key={rowOpt}
                                  type="button"
                                  disabled={disabled}
                                  aria-pressed={active}
                                  onClick={() => handleSetDeviceRsuRow(selectedItem.id, rowOpt)}
                                  className={`px-2 py-0.5 text-[10px] rounded transition-colors cursor-pointer disabled:opacity-35 ${
                                    active
                                      ? 'bg-sky-600 text-white font-medium'
                                      : 'text-muted hover:text-foreground'
                                  }`}
                                >
                                  {rowOpt === 'front' ? 'Front' : 'Rear'}
                                </button>
                              );
                            })}
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDetachDeviceFromShelf(selectedItem.id)}
                            className="px-1.5 py-0.5 text-[10px] text-amber-300 hover:text-amber-200 cursor-pointer"
                            title="Detach from RSU shelf"
                          >
                            Detach
                          </button>
                        </div>
                      </div>

                      <div className="text-[10px] font-mono tabular-nums text-slate-400 pt-1 border-t border-sky-500/20">
                        Fasteners: 2× #4-40 to shelf · 0× #10-32 rail
                      </div>
                    </div>
                  ) : (
                    <>
                      {/* Standalone horizontal bay selector when NOT bolted to an RSU shelf */}
                      {selectedItem.rackWidth !== 'full' && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10.5px] text-muted shrink-0">Bay Position</span>
                          <AppSelect
                            ariaLabel="Horizontal rack position"
                            size="xs"
                            value={String(selectedItem.rackHorizontalPosition)}
                            onChange={(val) =>
                              saveDeviceWidthProps(
                                selectedItem.id,
                                selectedItem.rackWidth,
                                parseInt(val, 10)
                              )
                            }
                            options={
                              selectedItem.rackWidth === 'half'
                                ? [
                                    { value: '0', label: 'Left Half (Bays 1–4)' },
                                    { value: '1', label: 'Right Half (Bays 5–8)' },
                                  ]
                                : selectedItem.rackWidth === 'quarter'
                                ? [
                                    { value: '0', label: 'Quarter 1 (Bays 1–2)' },
                                    { value: '1', label: 'Quarter 2 (Bays 3–4)' },
                                    { value: '2', label: 'Quarter 3 (Bays 5–6)' },
                                    { value: '3', label: 'Quarter 4 (Bays 7–8)' },
                                  ]
                                : Array.from({ length: 8 }, (_, idx) => ({
                                    value: String(idx),
                                    label: `1/8 Bay ${idx + 1} of 8`,
                                  }))
                            }
                            className="w-44"
                          />
                        </div>
                      )}

                      {/* 1-Click Bolt onto Extron RSU Shelf for 1U fractional hardware */}
                      {canMountOnRsuShelf(selectedItem.rackWidth, selectedItem.uHeight) && (
                        <div className="flex items-center gap-1.5 pt-0.5">
                          {(() => {
                            // Prefer an existing RSU shelf with an open bay
                            for (const shelf of rsuShelves) {
                              const layout = rsuLayoutByShelfId.get(shelf.id);
                              if (!layout) continue;
                              const free = findFreeRsuBay(layout, selectedItem.rackWidth);
                              if (free) {
                                return (
                                  <Button
                                    size="sm"
                                    variant="secondary"
                                    onPress={() =>
                                      handleMountDeviceOnShelf(
                                        selectedItem.id,
                                        shelf.id,
                                        free.bay,
                                        free.row
                                      )
                                    }
                                    className="flex-1 h-7 text-[10.5px] border border-sky-500/40 text-sky-200"
                                  >
                                    <Layers className="w-3 h-3" />
                                    Bolt to {getRsuSpec(shelf).shortName} (U{shelf.uStart})
                                  </Button>
                                );
                              }
                            }
                            return null;
                          })()}
                          <Button
                            size="sm"
                            variant="secondary"
                            onPress={() => handleWrapDeviceInNewRsu(selectedItem.id, 'RSU-129')}
                            className="h-7 px-2.5 text-[10.5px] whitespace-nowrap"
                          >
                            + New RSU
                          </Button>
                        </div>
                      )}
                      {/* Per-Device #10-32 Rack Screw Override (drives both ear screws & BOM count) */}
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10.5px] text-muted shrink-0">#10-32 Screws</span>
                        {(() => {
                          const autoDefault = getDefaultRackScrewCount({
                            kind: 'device',
                            uHeight: selectedItem.uHeight,
                            rackWidth: selectedItem.rackWidth,
                            horizontalPos: selectedItem.rackHorizontalPosition,
                            isShelfMounted: false,
                          });
                          const explicitVal = selectedItem.deviceRef?.rackScrewCount;
                          return (
                            <AppSelect
                              ariaLabel="Device #10-32 rack rail screw count"
                              size="xs"
                              value={typeof explicitVal === 'number' ? String(explicitVal) : 'auto'}
                              onChange={(val) =>
                                saveDeviceScrewCount(
                                  selectedItem.id,
                                  val === 'auto' ? undefined : parseInt(val, 10)
                                )
                              }
                              options={[
                                { value: 'auto', label: `Auto (${autoDefault}× #10-32)` },
                                { value: '4', label: '4× #10-32' },
                                { value: '2', label: '2× #10-32' },
                                { value: '6', label: '6× #10-32' },
                                { value: '8', label: '8× #10-32' },
                                { value: '0', label: '0 (Unbolted / Shelf)' },
                              ]}
                              className="w-44"
                            />
                          );
                        })()}
                      </div>
                    </>
                  )}

                  <div className="flex items-center justify-between pt-1">
                    <span className="text-[10.5px] font-mono tabular-nums text-muted">
                      {selectedItem.powerWatts > 0 ? `Load: ${selectedItem.powerWatts} W` : 'Passive / Unrated'}
                    </span>
                    <Button
                      size="sm"
                      variant="ghost"
                      onPress={() => handleUnmountDevice(selectedItem.id)}
                      className="h-6 px-2 text-[11px] text-amber-300 hover:bg-amber-950/50"
                    >
                      <Minimize2 className="w-3 h-3" />
                      Unmount
                    </Button>
                  </div>
                </div>
              ) : (
                /* Standard Accessory inline label & notes editor */
                <div className="space-y-2 pt-1.5 border-t border-separator/80">
                  <div className="space-y-1">
                    <label htmlFor="rack-acc-name" className="text-[10px] text-muted block">
                      Panel Label
                    </label>
                    <Input
                      id="rack-acc-name"
                      value={selectedItem.accessoryRef?.name || ''}
                      onChange={(e) =>
                        handleUpdateAccessory(selectedItem.id, { name: e.target.value })
                      }
                      className="h-7 text-xs bg-field-background border border-field-border rounded-md px-2 text-foreground w-full"
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="rack-acc-notes" className="text-[10px] text-muted block">
                      Notes / Mounted Gear
                    </label>
                    <Input
                      id="rack-acc-notes"
                      value={selectedItem.accessoryRef?.notes || ''}
                      onChange={(e) =>
                        handleUpdateAccessory(selectedItem.id, { notes: e.target.value })
                      }
                      placeholder="e.g., Apple TV 4K & ClickShare"
                      className="h-7 text-xs bg-field-background border border-field-border rounded-md px-2 text-foreground w-full"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10.5px] text-muted shrink-0">#10-32 Screws</span>
                    {(() => {
                      const autoDefault = getDefaultRackScrewCount({
                        kind: 'accessory',
                        uHeight: selectedItem.uHeight,
                        accessoryType: selectedItem.accessoryType,
                      });
                      const explicitVal = selectedItem.accessoryRef?.rackScrewCount;
                      return (
                        <AppSelect
                          ariaLabel="Accessory #10-32 rack rail screw count"
                          size="xs"
                          value={typeof explicitVal === 'number' ? String(explicitVal) : 'auto'}
                          onChange={(val) =>
                            handleUpdateAccessory(selectedItem.id, {
                              rackScrewCount: val === 'auto' ? undefined : parseInt(val, 10),
                            })
                          }
                          options={[
                            { value: 'auto', label: `Auto (${autoDefault}× #10-32)` },
                            { value: '4', label: '4× #10-32' },
                            { value: '2', label: '2× #10-32' },
                            { value: '6', label: '6× #10-32' },
                            { value: '8', label: '8× #10-32' },
                            { value: '0', label: '0 (Unbolted)' },
                          ]}
                          className="w-44"
                        />
                      );
                    })()}
                  </div>
                  <div className="flex justify-end">
                    <Button
                      size="sm"
                      variant="ghost"
                      onPress={() => handleDeleteAccessory(selectedItem.id)}
                      className="h-6 px-2 text-[11px] text-rose-400 hover:bg-rose-950/50"
                    >
                      <Trash2 className="w-3 h-3" />
                      Remove Panel
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Target Empty Slot Indicator */}
          {targetSlotU !== null && !selectedItem && (
            <div className="px-3.5 py-2 border-b border-separator bg-sky-950/35 shrink-0 flex items-center justify-between gap-2 text-xs">
              <span className="text-sky-200 font-mono text-[11px]">
                Target Slot: <strong>U{targetSlotU}</strong> — pick a shelf, panel, or device below
              </span>
              <button
                type="button"
                onClick={() => setTargetSlotU(null)}
                aria-label="Clear target slot"
                className="text-sky-300/80 hover:text-sky-100 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Sidebar Tabs */}
          <div className="px-3 pt-2.5 pb-2 border-b border-separator bg-surface-secondary/40 shrink-0">
            <Tabs
              selectedKey={activeTab}
              onSelectionChange={(key) =>
                setActiveTab(String(key) as 'accessories' | 'staging' | 'guidelines')
              }
              className="w-full"
            >
              <Tabs.ListContainer>
                <Tabs.List
                  aria-label="Rack toolbox sections"
                  className="w-full grid grid-cols-3 bg-background/80 p-0.5 rounded-lg border border-border"
                >
                  <Tabs.Tab
                    id="accessories"
                    className="text-[11px] font-medium py-1.5 px-1.5 flex items-center justify-center gap-1 rounded-md whitespace-nowrap"
                  >
                    <Plus className="w-3 h-3 shrink-0" />
                    <span>Panels</span>
                    <Tabs.Indicator />
                  </Tabs.Tab>
                  <Tabs.Tab
                    id="staging"
                    className="text-[11px] font-medium py-1.5 px-1.5 flex items-center justify-center gap-1 rounded-md whitespace-nowrap"
                  >
                    <Layers className="w-3 h-3 shrink-0" />
                    <span>Staging ({unassignedDevices.length})</span>
                    <Tabs.Indicator />
                  </Tabs.Tab>
                  <Tabs.Tab
                    id="guidelines"
                    className="text-[11px] font-medium py-1.5 px-1.5 flex items-center justify-center gap-1 rounded-md whitespace-nowrap"
                  >
                    <Gauge className="w-3 h-3 shrink-0" />
                    <span>Metrics</span>
                    <Tabs.Indicator />
                  </Tabs.Tab>
                </Tabs.List>
              </Tabs.ListContainer>
            </Tabs>
          </div>

          {/* Sidebar Tab Content (scrolls cleanly inside unified right sidebar) */}
          <div className="p-4 space-y-4 text-xs shrink-0">
            {/* TAB 1: EXTRON RSU SHELVES, BLANKS & CABLE MANAGERS */}
            {activeTab === 'accessories' && (
              <div className="space-y-4">
                {/* EXTRON RSU UNIVERSAL SHELVING (1/8 RACK WIDTH GRID) */}
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[11px] font-semibold text-sky-300">
                      Extron RSU Shelving (1/8–1/2W)
                    </span>
                    <span className="text-[10px] font-mono text-muted">1U · 8 Bays</span>
                  </div>
                  <div className="space-y-2">
                    {RSU_MODEL_ORDER.map((modelKey) => {
                      const spec = EXTRON_RSU_SPECS[modelKey];
                      return (
                        <Button
                          key={modelKey}
                          variant="secondary"
                          fullWidth
                          onPress={() => handleAddRsuShelf(modelKey)}
                          className="h-auto p-2.5 justify-between text-left rounded-lg border border-sky-500/30 hover:border-sky-400/70 bg-background hover:bg-surface-secondary"
                        >
                          <div className="min-w-0 pr-2">
                            <div className="flex items-center gap-1.5">
                              <Layers className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                              <span className="font-semibold text-foreground text-xs">
                                Extron {spec.shortName}
                              </span>
                            </div>
                            <p className="text-[10.5px] text-muted font-normal mt-0.5 whitespace-normal">
                              {spec.partNumber} · {spec.nominalDepthLabel}
                              {spec.supportsRearRow ? ' · Front + Rear' : ' · Front Only'}
                            </p>
                          </div>
                          <span className="font-mono text-[10px] text-sky-300 shrink-0">1RU</span>
                        </Button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <span className="text-[11px] font-medium text-muted block mb-2">
                    Blank &amp; Airflow Panels
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      variant="secondary"
                      onPress={() => handleAddAccessory('blank-solid', 1, '1U Solid Blank Panel')}
                      className="h-auto p-2.5 flex-col items-stretch text-left justify-start rounded-lg border border-border bg-background hover:bg-surface-secondary"
                    >
                      <div className="flex items-center justify-between w-full mb-0.5">
                        <span className="font-semibold text-foreground text-xs">1U Solid</span>
                        <span className="text-[10px] font-mono text-muted">1RU</span>
                      </div>
                      <p className="text-[10.5px] text-muted font-normal whitespace-normal">
                        Matte black dust cover
                      </p>
                    </Button>

                    <Button
                      variant="secondary"
                      onPress={() => handleAddAccessory('blank-solid', 2, '2U Solid Blank Panel')}
                      className="h-auto p-2.5 flex-col items-stretch text-left justify-start rounded-lg border border-border bg-background hover:bg-surface-secondary"
                    >
                      <div className="flex items-center justify-between w-full mb-0.5">
                        <span className="font-semibold text-foreground text-xs">2U Solid</span>
                        <span className="text-[10px] font-mono text-muted">2RU</span>
                      </div>
                      <p className="text-[10.5px] text-muted font-normal whitespace-normal">
                        Large area filler blank
                      </p>
                    </Button>

                    <Button
                      variant="secondary"
                      onPress={() => handleAddAccessory('blank-vented', 1, '1U Vented Airflow Panel')}
                      className="h-auto p-2.5 flex-col items-stretch text-left justify-start rounded-lg border border-sky-500/25 hover:border-sky-500/50 bg-background hover:bg-surface-secondary"
                    >
                      <div className="flex items-center justify-between w-full mb-0.5">
                        <span className="font-semibold text-sky-300 flex items-center gap-1 text-xs">
                          <Wind className="w-3 h-3" /> 1U Vented
                        </span>
                        <span className="text-[10px] font-mono text-muted">1RU</span>
                      </div>
                      <p className="text-[10.5px] text-muted font-normal whitespace-normal">
                        Passive thermal airflow
                      </p>
                    </Button>

                    <Button
                      variant="secondary"
                      onPress={() => handleAddAccessory('blank-vented', 2, '2U Vented Airflow Panel')}
                      className="h-auto p-2.5 flex-col items-stretch text-left justify-start rounded-lg border border-sky-500/25 hover:border-sky-500/50 bg-background hover:bg-surface-secondary"
                    >
                      <div className="flex items-center justify-between w-full mb-0.5">
                        <span className="font-semibold text-sky-300 flex items-center gap-1 text-xs">
                          <Wind className="w-3 h-3" /> 2U Vented
                        </span>
                        <span className="text-[10px] font-mono text-muted">2RU</span>
                      </div>
                      <p className="text-[10.5px] text-muted font-normal whitespace-normal">
                        High-CFM thermal vent
                      </p>
                    </Button>
                  </div>
                </div>

                <div>
                  <span className="text-[11px] font-medium text-muted block mb-2">
                    Utility Shelves
                  </span>
                  <div className="space-y-2">
                    <Button
                      variant="secondary"
                      fullWidth
                      onPress={() => handleAddAccessory('shelf', 1, '1U Cantilever Utility Shelf')}
                      className="h-auto p-2.5 justify-between text-left rounded-lg border border-amber-500/25 hover:border-amber-500/50 bg-background hover:bg-surface-secondary"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <Box className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                          <span className="font-semibold text-foreground text-xs">
                            1U Cantilever Shelf
                          </span>
                        </div>
                        <p className="text-[10.5px] text-muted font-normal mt-0.5 whitespace-normal">
                          Non-rack gear (Apple TV, Mini PC, ClickShare)
                        </p>
                      </div>
                      <span className="font-mono text-[10px] text-muted shrink-0">1RU</span>
                    </Button>

                    <Button
                      variant="secondary"
                      fullWidth
                      onPress={() => handleAddAccessory('shelf', 2, '2U Heavy-Duty Clamping Shelf')}
                      className="h-auto p-2.5 justify-between text-left rounded-lg border border-amber-500/25 hover:border-amber-500/50 bg-background hover:bg-surface-secondary"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <Box className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                          <span className="font-semibold text-foreground text-xs">
                            2U Heavy-Duty Shelf
                          </span>
                        </div>
                        <p className="text-[10.5px] text-muted font-normal mt-0.5 whitespace-normal">
                          Vented base with clamping tie-down bars
                        </p>
                      </div>
                      <span className="font-mono text-[10px] text-muted shrink-0">2RU</span>
                    </Button>
                  </div>
                </div>

                <div>
                  <span className="text-[11px] font-medium text-muted block mb-2">
                    Cable Management
                  </span>
                  <div className="space-y-2">
                    <Button
                      variant="secondary"
                      fullWidth
                      onPress={() =>
                        handleAddAccessory('cable-manager', 1, '1U Brush Cable Pass-Through')
                      }
                      className="h-auto p-2.5 justify-between text-left rounded-lg border border-violet-500/25 hover:border-violet-500/50 bg-background hover:bg-surface-secondary"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <Sliders className="w-3.5 h-3.5 text-violet-400 shrink-0" />
                          <span className="font-semibold text-foreground text-xs">
                            1U Brush Cable Manager
                          </span>
                        </div>
                        <p className="text-[10.5px] text-muted font-normal mt-0.5 whitespace-normal">
                          High-density bristle pass-through for patch cords
                        </p>
                      </div>
                      <span className="font-mono text-[10px] text-muted shrink-0">1RU</span>
                    </Button>

                    <Button
                      variant="secondary"
                      fullWidth
                      onPress={() =>
                        handleAddAccessory('cable-manager', 2, '2U Horizontal D-Ring Manager')
                      }
                      className="h-auto p-2.5 justify-between text-left rounded-lg border border-violet-500/25 hover:border-violet-500/50 bg-background hover:bg-surface-secondary"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <Sliders className="w-3.5 h-3.5 text-violet-400 shrink-0" />
                          <span className="font-semibold text-foreground text-xs">
                            2U Horizontal D-Ring Bar
                          </span>
                        </div>
                        <p className="text-[10.5px] text-muted font-normal mt-0.5 whitespace-normal">
                          High-capacity horizontal loom routing for switches
                        </p>
                      </div>
                      <span className="font-mono text-[10px] text-muted shrink-0">2RU</span>
                    </Button>
                  </div>
                </div>

                <Separator />

                <div className="space-y-2">
                  <span className="text-[11px] font-medium text-muted block">
                    Arrangement Presets
                  </span>
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant="primary"
                      onPress={handleAutoArrangeAvixa}
                      className="flex-1 whitespace-nowrap"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      AVIXA Layout
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      onPress={handleClearRack}
                      className="whitespace-nowrap"
                    >
                      Clear Rack
                    </Button>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 2: STAGING / UNASSIGNED HARDWARE (Click OR Drag directly onto rack or RSU shelf) */}
            {activeTab === 'staging' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-muted">
                    Unmounted Equipment
                  </span>
                  <span className="font-mono text-[10.5px] tabular-nums text-muted">
                    {unassignedDevices.length} ready
                  </span>
                </div>

                {unassignedDevices.length === 0 ? (
                  <Card className="p-6 bg-background border border-border text-center space-y-2">
                    <CheckCircle2 className="w-6 h-6 text-emerald-400 mx-auto" />
                    <p className="font-medium text-xs text-foreground">All Equipment Mounted</p>
                    <p className="text-[11px] text-muted">
                      Every rackmount device in this project is placed in the cabinet. Unmount any
                      unit to stage it here.
                    </p>
                  </Card>
                ) : (
                  <div className="space-y-2">
                    <p className="text-[10.5px] text-muted">
                      Drag any unit onto a U slot or directly into an Extron RSU shelf 1/8-rack bay.
                    </p>
                    {unassignedDevices.map((dev) => {
                      const ru = getDeviceRackUnits(dev) || 1;
                      const width: RackItemWidth = dev.rackWidth || 'full';
                      const hPos = dev.rackHorizontalPosition || 0;
                      const watts =
                        typeof dev.powerConsumptionWatts === 'number'
                          ? dev.powerConsumptionWatts
                          : templatePowerMap.get(dev.templateId) ?? 0;

                      // Find an RSU shelf with an open bay if this is a fractional 1U unit
                      let openRsuMatch: {
                        shelf: RackAccessory;
                        bay: number;
                        row: RsuShelfRow;
                      } | null = null;
                      if (canMountOnRsuShelf(width, ru)) {
                        for (const shelf of rsuShelves) {
                          const layout = rsuLayoutByShelfId.get(shelf.id);
                          if (!layout) continue;
                          const free = findFreeRsuBay(layout, width, {
                            preferredRow:
                              targetRsuBay?.shelfId === shelf.id ? targetRsuBay.row : 'front',
                            preferredBay:
                              targetRsuBay?.shelfId === shelf.id ? targetRsuBay.bay : undefined,
                          });
                          if (free) {
                            openRsuMatch = { shelf, bay: free.bay, row: free.row };
                            break;
                          }
                        }
                      }

                      return (
                        <div
                          key={dev.id}
                          draggable
                          onDragStart={(e) => {
                            const payload: DragPayload = {
                              source: 'staged',
                              id: dev.id,
                              uHeight: ru,
                              rackWidth: width,
                              horizontalPos: hPos,
                            };
                            e.dataTransfer.setData(
                              'application/x-schemav-rack',
                              JSON.stringify(payload)
                            );
                            e.dataTransfer.setData('text/plain', dev.id);
                            setActiveDrag(payload);
                          }}
                          onDragEnd={() => setActiveDrag(null)}
                          className="p-2.5 rounded-lg bg-background border border-border hover:border-accent/50 space-y-2 transition-colors cursor-grab active:cursor-grabbing"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <GripVertical className="w-3.5 h-3.5 text-muted shrink-0" />
                              <span className="font-semibold text-foreground truncate">
                                {dev.deviceTag ? `${dev.deviceTag} · ` : ''}
                                {dev.customName || dev.productName || dev.model}
                              </span>
                            </div>
                            <span className="text-[10px] font-mono tabular-nums text-sky-300 shrink-0">
                              {ru}RU · {formatRackWidthShort(width)}
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-[10.5px] text-muted pl-5">
                            <span className="truncate">
                              {dev.manufacturer} · {dev.model}
                            </span>
                            {watts > 0 && (
                              <span className="font-mono tabular-nums shrink-0">{watts}W</span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5">
                            {openRsuMatch && (
                              <Button
                                size="sm"
                                variant="primary"
                                onPress={() => {
                                  handleMountDeviceOnShelf(
                                    dev.id,
                                    openRsuMatch!.shelf.id,
                                    openRsuMatch!.bay,
                                    openRsuMatch!.row
                                  );
                                  setSelectedItemId(dev.id);
                                  jumpToSlotU(openRsuMatch!.shelf.uStart);
                                }}
                                className="flex-1 h-7 text-[10.5px] whitespace-nowrap"
                              >
                                <Layers className="w-3 h-3" />
                                RSU U{openRsuMatch.shelf.uStart} (B{openRsuMatch.bay + 1})
                              </Button>
                            )}
                            <Button
                              size="sm"
                              variant="secondary"
                              onPress={() => handleMountDevice(dev)}
                              className={`${openRsuMatch ? '' : 'flex-1'} h-7 text-[10.5px] whitespace-nowrap`}
                            >
                              <Plus className="w-3 h-3" />
                              {targetSlotU !== null ? `U${targetSlotU}` : 'Mount Slot'}
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* TAB 3: RACK METRICS, POWER / THERMAL, EXTRON RSU BOM & AVIXA GUIDELINES */}
            {activeTab === 'guidelines' && (
              <div className="space-y-4">
                {/* Space Capacity */}
                <Card className="bg-background p-3.5 border border-border space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-muted">Rack Space Capacity</span>
                    <strong className="font-mono tabular-nums text-foreground">
                      {metrics.usedRu} / {rackHeight} RU
                    </strong>
                  </div>
                  <div className="w-full bg-surface-secondary rounded-full h-2 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        metrics.usedRu > rackHeight
                          ? 'bg-rose-500'
                          : metrics.utilizationPct > 85
                          ? 'bg-amber-500'
                          : 'bg-sky-500'
                      }`}
                      style={{ width: `${Math.min(100, metrics.utilizationPct)}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[10.5px] font-mono tabular-nums text-muted">
                    <span>{metrics.utilizationPct}% occupied</span>
                    <span>{metrics.freeRu} RU available</span>
                  </div>
                </Card>

                {/* Power & Thermal Budget */}
                <Card className="bg-background p-3.5 border border-border space-y-2.5">
                  <span className="text-[11px] font-medium text-muted block">
                    Power &amp; Thermal Load
                  </span>
                  <div className="grid grid-cols-3 gap-2 font-mono tabular-nums">
                    <div className="p-2 rounded-md bg-surface-secondary/70 border border-separator">
                      <div className="flex items-center gap-1 text-[10px] text-muted font-sans">
                        <Zap className="w-3 h-3 text-sky-400" />
                        Power
                      </div>
                      <div className="text-sm font-semibold text-foreground mt-0.5">
                        {metrics.totalWatts} W
                      </div>
                    </div>
                    <div className="p-2 rounded-md bg-surface-secondary/70 border border-separator">
                      <div className="flex items-center gap-1 text-[10px] text-muted font-sans">
                        <Flame className="w-3 h-3 text-amber-400" />
                        Thermal
                      </div>
                      <div className="text-sm font-semibold text-foreground mt-0.5">
                        {metrics.btuPerHour}
                      </div>
                      <div className="text-[9.5px] text-muted">BTU/hr</div>
                    </div>
                    <div className="p-2 rounded-md bg-surface-secondary/70 border border-separator">
                      <div className="text-[10px] text-muted font-sans">120V AC</div>
                      <div className="text-sm font-semibold text-foreground mt-0.5">
                        {metrics.amps120v} A
                      </div>
                      <div className="text-[9.5px] text-muted">est. draw</div>
                    </div>
                  </div>
                </Card>

                {/* Mounting Fasteners BOM (#10-32 Rack Rail + Extron #4-40 Shelf Screws) */}
                <Card
                  data-testid="metrics-fasteners-card"
                  className="bg-background p-3.5 border border-border space-y-2.5 font-mono tabular-nums text-[11px]"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] text-muted font-sans font-medium">
                      Mounting Fasteners (BOM)
                    </span>
                    <span className="text-[10px] text-slate-400">EIA-310-E</span>
                  </div>

                  <div className="p-2.5 rounded-md bg-surface-secondary/70 border border-separator space-y-1.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-[11px] font-sans font-semibold text-foreground">
                        #10-32 Rack Rail Screws
                      </span>
                      <span
                        data-testid="metrics-screw-1032-total"
                        className="text-base font-bold text-sky-300"
                      >
                        {metrics.screw1032Count}
                      </span>
                    </div>
                    <div className="space-y-1 text-[10.5px] text-muted pt-1 border-t border-separator/70">
                      <div className="flex justify-between">
                        <span>Rack Hardware</span>
                        <span className="text-foreground">{metrics.screw1032Hardware}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Extron RSU Shelves</span>
                        <span className="text-foreground">{metrics.screw1032Rsu}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Panels &amp; Shelves</span>
                        <span className="text-foreground">{metrics.screw1032Accessories}</span>
                      </div>
                    </div>
                  </div>

                  {metrics.rsuShelfCount > 0 && (
                    <div className="p-2.5 rounded-md bg-surface-secondary/50 border border-separator space-y-1.5">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-[11px] font-sans font-medium text-foreground">
                          #4-40 × 3/16&quot; RSU Screws
                        </span>
                        <span
                          data-testid="metrics-screw-440-total"
                          className="text-sm font-semibold text-slate-200"
                        >
                          {metrics.screw440Count}
                        </span>
                      </div>
                      <div className="space-y-1 text-[10.5px] text-muted pt-1 border-t border-separator/70">
                        <div className="flex justify-between">
                          <span>RSU Shelf Devices (2/unit)</span>
                          <span className="text-foreground">{metrics.screw440Devices}</span>
                        </div>
                        <div className="flex justify-between">
                          <span>False Fronts (2/plate)</span>
                          <span className="text-foreground">{metrics.screw440FalseFronts}</span>
                        </div>
                      </div>
                    </div>
                  )}
                </Card>

                {/* Inventory Breakdown + Extron RSU False Front BOM */}
                <Card className="bg-background p-3.5 border border-border space-y-2 font-mono tabular-nums text-[11px]">
                  <span className="text-[11px] text-muted block font-sans font-medium">
                    Inventory &amp; Extron RSU Kit Summary
                  </span>
                  <div className="flex justify-between text-muted">
                    <span>Mounted Hardware</span>
                    <span className="text-foreground">
                      {metrics.hardwareCount} {metrics.hardwareCount === 1 ? 'unit' : 'units'}
                    </span>
                  </div>
                  <div className="flex justify-between text-muted">
                    <span>Extron RSU Shelves</span>
                    <span className="text-sky-300">
                      {metrics.rsuShelfCount} {metrics.rsuShelfCount === 1 ? 'shelf' : 'shelves'}
                    </span>
                  </div>
                  <div className="flex justify-between text-muted gap-2">
                    <span className="shrink-0">False Front Kits</span>
                    <span className="text-foreground text-right">
                      {formatFalseFrontSummary(metrics.falseFrontCounts)}
                    </span>
                  </div>
                  <div className="flex justify-between text-muted">
                    <span>Vented Airflow Panels</span>
                    <span className="text-foreground">
                      {metrics.ventedBlankCount} {metrics.ventedBlankCount === 1 ? 'panel' : 'panels'}
                    </span>
                  </div>
                  <div className="flex justify-between text-muted">
                    <span>Solid Filler Blanks</span>
                    <span className="text-foreground">
                      {metrics.solidBlankCount} {metrics.solidBlankCount === 1 ? 'panel' : 'panels'}
                    </span>
                  </div>
                  <div className="flex justify-between text-muted">
                    <span>Utility Shelves &amp; Organizers</span>
                    <span className="text-foreground">
                      {(() => {
                        const count =
                          metrics.shelfCount - metrics.rsuShelfCount + metrics.cableManagerCount;
                        return `${count} ${count === 1 ? 'item' : 'items'}`;
                      })()}
                    </span>
                  </div>
                  <div className="flex justify-between text-muted">
                    <span>Unmounted in Staging</span>
                    <span className="text-foreground">
                      {unassignedDevices.length}{' '}
                      {unassignedDevices.length === 1 ? 'unit' : 'units'}
                    </span>
                  </div>
                </Card>

                {/* AVIXA & Extron 68-195-01 Rack Standards Checklist */}
                <Card className="bg-background p-3.5 border border-border space-y-2">
                  <h5 className="font-semibold text-foreground text-[11px]">
                    AVIXA F502.01 &amp; Extron RSU Standards
                  </h5>
                  <ul className="space-y-1.5 text-muted text-[11px] list-disc list-inside leading-relaxed">
                    <li>
                      Mount 1/8, 1/4, and 1/2 rack Extron units onto RSU 129 (9.5&quot;), RSU 126
                      (6.5&quot;), or RSU 123 (3.5&quot;) shelves with #4-40 screws.
                    </li>
                    <li>
                      When tandem-mounting front &amp; rear on 9&quot;/6&quot; shelves, leave at
                      least one rear 1/8 bay open for cable routing.
                    </li>
                    <li>
                      Fill unused RSU front bays with 1/8, 1/4, and 1/2 False Front Faceplate Kits.
                    </li>
                    <li>
                      Place heavy power distribution and amplifiers in the bottom 6U for stability.
                    </li>
                  </ul>
                </Card>
              </div>
            )}
          </div>
        </div>
      </div>
    </AppModal>
  );
};
