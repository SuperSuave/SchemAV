import React, { useState, useEffect, useMemo, useRef } from 'react';
import { CanvasSheet, PlacedDevice, RackAccessory, RackAccessoryType } from '../types/cad';
import { DEFAULT_DEVICE_TEMPLATES } from '../data/defaultComponents';
import {
  Server,
  ArrowUp,
  ArrowDown,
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
import { RackCabinetView, DragPayload } from './RackCabinetView';
import {
  MountedRackItem,
  RackItemWidth,
  RackViewMode,
  autoArrangeAvixa,
  clampRackHeight,
  computeInitialPlacements,
  computeRackMetrics,
  computeSlotOccupancy,
  findNextFreeSlot,
  getDeviceRackUnits,
  normalizeHorizontalPosition,
} from '../utils/rackLayout';

interface RackElevationModalProps {
  isOpen: boolean;
  onClose: () => void;
  sheets: CanvasSheet[];
  activeSheetId?: string;
  onUpdateDevices?: (devices: PlacedDevice[]) => void;
  onUpdateDeviceAcrossSheets?: (device: PlacedDevice) => void;
}

const QUICK_RACK_PRESETS = [12, 18, 24, 32, 36, 42, 48] as const;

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

  // 2. Rack Accessories state (Blanks, Shelves, Cable Managers)
  const [accessories, setAccessories] = useState<RackAccessory[]>(() => {
    try {
      const saved = localStorage.getItem('av_rack_accessories');
      if (saved) return JSON.parse(saved);
    } catch (e) {
      console.error('Failed to load rack accessories', e);
    }
    return [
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
  });

  useEffect(() => {
    localStorage.setItem('av_rack_accessories', JSON.stringify(accessories));
  }, [accessories]);

  // Lookup table for template power ratings when placed devices omit explicit wattage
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

  const [devicePlacements, setDevicePlacements] = useState<Record<string, number>>(() =>
    computeInitialPlacements(allDevices, rackHeight, accessories)
  );

  // Keep rack placements synced when devices are added/removed or templates switch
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

  const saveDevicePlacement = (
    deviceId: string,
    newUStart: number | null,
    overrideHorizPos?: number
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
      const updated: PlacedDevice = {
        ...dev,
        rackUnitPosition: newUStart === null ? undefined : newUStart,
        rackHorizontalPosition:
          overrideHorizPos !== undefined ? overrideHorizPos : dev.rackHorizontalPosition,
        location:
          newUStart === null
            ? 'Unassigned'
            : `AV Rack 01 / U${String(newUStart).padStart(2, '0')}`,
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
    persistDeviceUpdate({
      ...dev,
      rackWidth,
      rackHorizontalPosition: normalizeHorizontalPosition(rackWidth, rackHorizontalPosition),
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

    persistDeviceUpdate({
      ...dev,
      rackUnits: clampedRu,
      rackUnitPosition: adjustedU,
    });
  };

  // UI state
  const [activeTab, setActiveTab] = useState<'accessories' | 'staging' | 'guidelines'>('accessories');
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [targetSlotU, setTargetSlotU] = useState<number | null>(null);
  const [viewMode, setViewMode] = useState<RackViewMode>('standard');
  const [activeDrag, setActiveDrag] = useState<DragPayload | null>(null);
  const [scrollToURequest, setScrollToURequest] = useState<{ u: number; nonce: number } | null>(
    null
  );

  // Build unified mounted items list
  const mountedItems: MountedRackItem[] = useMemo(() => {
    const list: MountedRackItem[] = [];

    allDevices.forEach((dev) => {
      const uStart = devicePlacements[dev.id];
      const ru = getDeviceRackUnits(dev);
      if (uStart && ru > 0) {
        const watts =
          typeof dev.powerConsumptionWatts === 'number'
            ? dev.powerConsumptionWatts
            : templatePowerMap.get(dev.templateId) ?? 0;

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
          category: dev.category,
          powerWatts: watts,
          deviceRef: dev,
        });
      }
    });

    accessories.forEach((acc) => {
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
        accessoryRef: acc,
      });
    });

    return list.sort((a, b) => b.uStart - a.uStart);
  }, [allDevices, devicePlacements, accessories, templatePowerMap]);

  // Unassigned rackmount devices
  const unassignedDevices = useMemo(
    () =>
      allDevices.filter((dev) => {
        const isPlaced = Boolean(devicePlacements[dev.id]);
        return !isPlaced && getDeviceRackUnits(dev) > 0;
      }),
    [allDevices, devicePlacements]
  );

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

  const jumpToSlotU = (u: number) => {
    setScrollToURequest({ u, nonce: Date.now() });
  };

  // Re-order handlers
  const handleMoveItem = (itemId: string, delta: number) => {
    const item = mountedItems.find((i) => i.id === itemId);
    if (!item) return;

    const newU = Math.min(Math.max(1, rackHeight - item.uHeight + 1), Math.max(1, item.uStart + delta));
    if (newU === item.uStart) return;

    if (item.kind === 'device') {
      saveDevicePlacement(item.id, newU);
    } else {
      setAccessories((prev) =>
        prev.map((a) => (a.id === item.id ? { ...a, uStart: newU } : a))
      );
    }
  };

  const handleSetItemU = (itemId: string, targetU: number) => {
    const item = mountedItems.find((i) => i.id === itemId);
    if (!item) return;

    const clampedU = Math.min(Math.max(1, rackHeight - item.uHeight + 1), Math.max(1, targetU));
    if (item.kind === 'device') {
      saveDevicePlacement(item.id, clampedU);
    } else {
      setAccessories((prev) =>
        prev.map((a) => (a.id === item.id ? { ...a, uStart: clampedU } : a))
      );
    }
  };

  const handleDropAtSlot = (payload: DragPayload, targetU: number) => {
    const clampedU = Math.min(Math.max(1, rackHeight - payload.uHeight + 1), Math.max(1, targetU));
    if (payload.source === 'staged') {
      saveDevicePlacement(payload.id, clampedU, payload.horizontalPos);
      setSelectedItemId(payload.id);
    } else {
      handleSetItemU(payload.id, clampedU);
      setSelectedItemId(payload.id);
    }
    setTargetSlotU(null);
    setActiveDrag(null);
  };

  // Add accessory at explicit U, currently selected empty slot, or lowest free slot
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
    setAccessories((prev) => prev.filter((a) => a.id !== accId));
    if (selectedItemId === accId) setSelectedItemId(null);
  };

  const handleUnmountDevice = (deviceId: string) => {
    saveDevicePlacement(deviceId, null);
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

    saveDevicePlacement(dev.id, chosenU, chosenH);
    setSelectedItemId(dev.id);
    setTargetSlotU(null);
    jumpToSlotU(chosenU);
  };

  // AVIXA F502.01 Auto-Arrange (collision-free, ganged half/quarter aware)
  const handleAutoArrangeAvixa = () => {
    const arranged = autoArrangeAvixa(allDevices, accessories, rackHeight);

    const nextPlacements: Record<string, number> = {};
    Object.entries(arranged.devicePlacements).forEach(([id, pos]) => {
      nextPlacements[id] = pos.uStart;
    });
    setDevicePlacements(nextPlacements);
    setAccessories(arranged.accessories);

    allDevices.forEach((dev) => {
      if (getDeviceRackUnits(dev) <= 0) return;
      const assigned = arranged.devicePlacements[dev.id];
      persistDeviceUpdate({
        ...dev,
        rackUnitPosition: assigned ? assigned.uStart : undefined,
        rackHorizontalPosition: assigned
          ? assigned.horizontalPos
          : dev.rackHorizontalPosition,
        location: assigned
          ? `AV Rack 01 / U${String(assigned.uStart).padStart(2, '0')}`
          : 'Unassigned',
      });
    });
  };

  const handleClearRack = () => {
    const previouslyPlacedIds = Object.keys(devicePlacements);
    setDevicePlacements({});
    setAccessories([]);
    setSelectedItemId(null);
    setTargetSlotU(null);

    previouslyPlacedIds.forEach((devId) => {
      const dev = allDevices.find((d) => d.id === devId);
      if (dev) {
        persistDeviceUpdate({
          ...dev,
          rackUnitPosition: undefined,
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
        <span>{metrics.ventedBlankCount} vented</span>
        <span aria-hidden="true">·</span>
        <span>{metrics.shelfCount} shelves</span>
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
      subtitle="Scroll, drag, and arrange rackmount gear, ganged shelves, and airflow panels"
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
            })
          }
          onEndDrag={() => setActiveDrag(null)}
          onDropAtSlot={handleDropAtSlot}
          onMoveItem={handleMoveItem}
          onUnmountDevice={handleUnmountDevice}
          onDeleteAccessory={handleDeleteAccessory}
          onQuickAddAccessory={(type, ru, label, u) => handleAddAccessory(type, ru, label, u)}
          scrollToURequest={scrollToURequest}
        />

        {/* RIGHT: PINNED INSPECTOR + TOOLBOX, STAGING & METRICS SIDEBAR */}
        <div className="w-full md:w-[348px] bg-surface/90 border-t md:border-t-0 border-separator flex flex-col min-h-0 overflow-hidden shrink-0">
          {/* Pinned Selected Item Inspector (always visible regardless of active tab) */}
          {selectedItem && (
            <div className="p-3 border-b border-separator bg-surface-secondary/70 shrink-0 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[10.5px] font-mono text-sky-300 tabular-nums">
                    {selectedItem.kind === 'device' ? 'Mounted Hardware' : 'Rack Accessory'} · U
                    {selectedItem.uStart}
                    {selectedItem.uHeight > 1
                      ? `–U${selectedItem.uStart + selectedItem.uHeight - 1}`
                      : ''}{' '}
                    ({selectedItem.uHeight}RU)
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

              {/* Hardware-specific width, horizontal slot, and RU height controls */}
              {selectedItem.kind === 'device' ? (
                <div className="space-y-2 pt-1.5 border-t border-separator/80">
                  <div className="grid grid-cols-2 gap-2">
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
                          { value: 'half', label: '1/2 Rack' },
                          { value: 'quarter', label: '1/4 Rack' },
                        ]}
                      />
                    </div>
                    <div className="space-y-1">
                      <span className="text-[10px] text-muted block">Height (RU)</span>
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
                  </div>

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
                                { value: '0', label: 'Left Half (1–2)' },
                                { value: '1', label: 'Right Half (3–4)' },
                              ]
                            : [
                                { value: '0', label: 'Slot 1 (Far Left)' },
                                { value: '1', label: 'Slot 2 (Mid Left)' },
                                { value: '2', label: 'Slot 3 (Mid Right)' },
                                { value: '3', label: 'Slot 4 (Far Right)' },
                              ]
                        }
                        className="w-44"
                      />
                    </div>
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
                /* Accessory inline label & notes editor */
                <div className="space-y-2 pt-1.5 border-t border-separator/80">
                  <div className="space-y-1">
                    <label
                      htmlFor="rack-acc-name"
                      className="text-[10px] text-muted block"
                    >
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
                    <label
                      htmlFor="rack-acc-notes"
                      className="text-[10px] text-muted block"
                    >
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
                Target Slot: <strong>U{targetSlotU}</strong> — pick a panel or device below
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

          {/* Scrollable Sidebar Tab Content */}
          <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4 text-xs">
            {/* TAB 1: BLANKS, SHELVES & CABLE MANAGERS */}
            {activeTab === 'accessories' && (
              <div className="space-y-4">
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
                    Equipment Shelves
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

            {/* TAB 2: STAGING / UNASSIGNED HARDWARE (Click OR Drag directly onto rack) */}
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
                      Drag any unit directly onto a U slot, or click Mount to place it automatically.
                    </p>
                    {unassignedDevices.map((dev) => {
                      const ru = getDeviceRackUnits(dev) || 1;
                      const width: RackItemWidth = dev.rackWidth || 'full';
                      const hPos = dev.rackHorizontalPosition || 0;
                      const watts =
                        typeof dev.powerConsumptionWatts === 'number'
                          ? dev.powerConsumptionWatts
                          : templatePowerMap.get(dev.templateId) ?? 0;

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
                              {ru}RU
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
                          <Button
                            size="sm"
                            variant="secondary"
                            fullWidth
                            onPress={() => handleMountDevice(dev)}
                            className="h-7 text-[11px]"
                          >
                            <Plus className="w-3 h-3" />
                            {targetSlotU !== null
                              ? `Mount at U${targetSlotU}`
                              : 'Mount in Free Slot'}
                          </Button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* TAB 3: RACK METRICS, POWER / THERMAL & AVIXA GUIDELINES */}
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

                {/* Inventory Breakdown */}
                <Card className="bg-background p-3.5 border border-border space-y-2 font-mono tabular-nums text-[11px]">
                  <span className="text-[11px] text-muted block font-sans font-medium">
                    Inventory Breakdown
                  </span>
                  <div className="flex justify-between text-muted">
                    <span>Mounted Hardware</span>
                    <span className="text-foreground">{metrics.hardwareCount} units</span>
                  </div>
                  <div className="flex justify-between text-muted">
                    <span>Vented Airflow Panels</span>
                    <span className="text-foreground">{metrics.ventedBlankCount} panels</span>
                  </div>
                  <div className="flex justify-between text-muted">
                    <span>Solid Filler Blanks</span>
                    <span className="text-foreground">{metrics.solidBlankCount} panels</span>
                  </div>
                  <div className="flex justify-between text-muted">
                    <span>Shelves &amp; Organizers</span>
                    <span className="text-foreground">
                      {metrics.shelfCount + metrics.cableManagerCount} items
                    </span>
                  </div>
                  <div className="flex justify-between text-muted">
                    <span>Unmounted in Staging</span>
                    <span className="text-foreground">{unassignedDevices.length} units</span>
                  </div>
                </Card>

                {/* AVIXA Rack Standards Checklist */}
                <Card className="bg-background p-3.5 border border-border space-y-2">
                  <h5 className="font-semibold text-foreground text-[11px]">
                    AVIXA F502.01 Rack Guidelines
                  </h5>
                  <ul className="space-y-1.5 text-muted text-[11px] list-disc list-inside leading-relaxed">
                    <li>Place heavy power distribution and amplifiers in the bottom 6U for stability.</li>
                    <li>Separate high-heat matrix switchers and DSPs with 1U vented blanks.</li>
                    <li>Use clamping shelves for non-rackmount utility gear (Apple TV, mini PCs).</li>
                    <li>Position horizontal cable managers adjacent to high-density switches.</li>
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
