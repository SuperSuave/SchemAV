import React, { useState, useEffect, useMemo } from 'react';
import { CanvasSheet, PlacedDevice, RackAccessory, RackAccessoryType } from '../types/cad';
import {
  X,
  Server,
  ArrowUp,
  ArrowDown,
  Trash2,
  Plus,
  Wind,
  Box,
  Sliders,
  Sparkles,
  AlertTriangle,
  CheckCircle2,
  Layers,
  HelpCircle,
  Move,
  Maximize2,
  Minimize2,
  RefreshCw,
  Check,
} from 'lucide-react';

interface RackElevationModalProps {
  isOpen: boolean;
  onClose: () => void;
  sheets: CanvasSheet[];
  activeSheetId?: string;
  onUpdateDevices?: (devices: PlacedDevice[]) => void;
  onUpdateDeviceAcrossSheets?: (device: PlacedDevice) => void;
}

interface MountedItem {
  id: string;
  kind: 'device' | 'accessory';
  name: string;
  subtitle: string;
  uStart: number;
  uHeight: number;
  category?: string;
  accessoryType?: RackAccessoryType;
  deviceRef?: PlacedDevice;
  accessoryRef?: RackAccessory;
}

const STANDARD_RACK_HEIGHTS = [12, 16, 18, 21, 24, 32, 36, 42, 48];

export const RackElevationModal: React.FC<RackElevationModalProps> = ({
  isOpen,
  onClose,
  sheets,
  activeSheetId,
  onUpdateDevices,
  onUpdateDeviceAcrossSheets,
}) => {
  // 1. Rack Height state (stored in localStorage)
  const [rackHeight, setRackHeight] = useState<number>(() => {
    const saved = localStorage.getItem('av_rack_height');
    return saved ? Math.min(54, Math.max(4, parseInt(saved, 10))) : 24;
  });

  // Save rack height changes
  const handleSetRackHeight = (newH: number) => {
    const clamped = Math.min(54, Math.max(4, newH));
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
    // Default initial blanks/shelves if empty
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

  // Persist accessories
  useEffect(() => {
    localStorage.setItem('av_rack_accessories', JSON.stringify(accessories));
  }, [accessories]);

  // 3. Device Placements map (deviceId -> uStart)
  const allDevices = useMemo(() => {
    return sheets.flatMap((s) => s.devices);
  }, [sheets]);

  const [devicePlacements, setDevicePlacements] = useState<Record<string, number>>(() => {
    const initial: Record<string, number> = {};
    let cursor = 1;

    allDevices.forEach((dev) => {
      const ru = dev.rackUnits || (dev.location?.includes('Rack') ? 1 : 0);
      if (ru > 0) {
        if (dev.rackUnitPosition && dev.rackUnitPosition > 0) {
          initial[dev.id] = dev.rackUnitPosition;
        } else {
          // Check if location has e.g. "U12"
          const match = dev.location?.match(/U(\d{1,2})/i);
          if (match) {
            initial[dev.id] = parseInt(match[1], 10);
          } else {
            initial[dev.id] = cursor;
            cursor += ru;
          }
        }
      }
    });

    return initial;
  });

  // Sync back to devices when placements change
  const saveDevicePlacement = (deviceId: string, newUStart: number | null) => {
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
      const updated = {
        ...dev,
        rackUnitPosition: newUStart === null ? undefined : newUStart,
        location:
          newUStart === null
            ? 'Unassigned'
            : `AV Rack 01 / U${String(newUStart).padStart(2, '0')}`,
      };
      if (onUpdateDeviceAcrossSheets) {
        onUpdateDeviceAcrossSheets(updated);
      } else if (onUpdateDevices) {
        onUpdateDevices(
          sheets
            .find((s) => s.devices.some((d) => d.id === deviceId))
            ?.devices.map((d) => (d.id === deviceId ? updated : d)) || [updated]
        );
      }
    }
  };

  // Update a device's horizontal rack width fraction and slot index
  const saveDeviceWidthProps = (
    deviceId: string,
    rackWidth: 'full' | 'half' | 'quarter',
    rackHorizontalPosition: number
  ) => {
    const dev = allDevices.find((d) => d.id === deviceId);
    if (dev) {
      const updated = {
        ...dev,
        rackWidth,
        rackHorizontalPosition,
      };
      if (onUpdateDeviceAcrossSheets) {
        onUpdateDeviceAcrossSheets(updated);
      } else if (onUpdateDevices) {
        onUpdateDevices(
          sheets
            .find((s) => s.devices.some((d) => d.id === deviceId))
            ?.devices.map((d) => (d.id === deviceId ? updated : d)) || [updated]
        );
      }
    }
  };

  // Active right sidebar tab: 'accessories' | 'staging' | 'guidelines'
  const [activeTab, setActiveTab] = useState<'accessories' | 'staging' | 'guidelines'>('accessories');

  // Selected item in the rack
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);

  // Compact vs Standard view scale
  const [isCompactView, setIsCompactView] = useState(false);
  const uRowHeight = isCompactView ? 20 : 26;

  // Drag and Drop state
  const [draggedItemId, setDraggedItemId] = useState<string | null>(null);
  const [dragOverU, setDragOverU] = useState<number | null>(null);

  // Compute mounted items
  const mountedItems: MountedItem[] = useMemo(() => {
    const list: MountedItem[] = [];

    // Hardware devices
    allDevices.forEach((dev) => {
      const uStart = devicePlacements[dev.id];
      const ru = dev.rackUnits || (dev.location?.includes('Rack') ? 1 : 0);
      if (uStart && ru > 0) {
        list.push({
          id: dev.id,
          kind: 'device',
          name: dev.customName || dev.productName || dev.model,
          subtitle: `${dev.manufacturer} (${ru}RU)`,
          uStart,
          uHeight: ru,
          category: dev.category,
          deviceRef: dev,
        });
      }
    });

    // Accessories
    accessories.forEach((acc) => {
      list.push({
        id: acc.id,
        kind: 'accessory',
        name: acc.name,
        subtitle: acc.notes || `${acc.rackUnits}RU Accessory`,
        uStart: acc.uStart,
        uHeight: acc.rackUnits,
        accessoryType: acc.type,
        accessoryRef: acc,
      });
    });

    return list.sort((a, b) => b.uStart - a.uStart);
  }, [allDevices, devicePlacements, accessories]);

  // Unassigned hardware devices that have rack mount sizes
  const unassignedDevices = useMemo(() => {
    return allDevices.filter((dev) => {
      const isPlaced = Boolean(devicePlacements[dev.id]);
      const ru = dev.rackUnits || (dev.location?.includes('Rack') ? 1 : 0);
      return !isPlaced && ru > 0;
    });
  }, [allDevices, devicePlacements]);

  // Helper to determine horizontal style positions for full, half, and quarter-space units
  const getHorizontalStyle = (rackWidth?: 'full' | 'half' | 'quarter', horizontalPos = 0) => {
    if (rackWidth === 'half') {
      if (horizontalPos === 1) {
        return { left: 'calc(50% + 4px)', right: '4px' };
      }
      return { left: '4px', right: 'calc(50% + 4px)' };
    }
    if (rackWidth === 'quarter') {
      const slot = horizontalPos % 4;
      switch (slot) {
        case 0:
          return { left: '4px', right: 'calc(75% + 6px)' };
        case 1:
          return { left: 'calc(25% + 4px)', right: 'calc(50% + 5px)' };
        case 2:
          return { left: 'calc(50% + 4px)', right: 'calc(25% + 5px)' };
        case 3:
        default:
          return { left: 'calc(75% + 4px)', right: '4px' };
      }
    }
    return { left: '4px', right: '4px' };
  };

  // Calculate used RU slots and identify overlaps cleanly with support for ganged horizontal columns
  const { occupiedSlots, conflictingSlots, totalUsedRu } = useMemo(() => {
    // Map of row number -> array of columns [col0_itemId, col1_itemId, col2_itemId, col3_itemId]
    const slotMatrix = new Map<number, (string | null)[]>();
    const conflicts = new Set<number>();

    mountedItems.forEach((item) => {
      const isDev = item.kind === 'device';
      const devWidth = isDev ? (item.deviceRef?.rackWidth || 'full') : 'full';
      const devPos = isDev ? (item.deviceRef?.rackHorizontalPosition || 0) : 0;

      // Determine columns covered (0 to 3)
      let coveredCols: number[] = [0, 1, 2, 3];
      if (devWidth === 'half') {
        coveredCols = devPos === 1 ? [2, 3] : [0, 1];
      } else if (devWidth === 'quarter') {
        coveredCols = [devPos % 4];
      }

      for (let u = item.uStart; u < item.uStart + item.uHeight; u++) {
        if (u <= rackHeight) {
          const rowCols = slotMatrix.get(u) || [null, null, null, null];
          
          coveredCols.forEach((col) => {
            if (rowCols[col] !== null) {
              // Collision in this column!
              conflicts.add(u);
            } else {
              rowCols[col] = item.id;
            }
          });

          slotMatrix.set(u, rowCols);
        }
      }
    });

    const occupiedRows = new Set<number>();
    slotMatrix.forEach((cols, u) => {
      if (cols.some((id) => id !== null)) {
        occupiedRows.add(u);
      }
    });

    return {
      occupiedSlots: occupiedRows,
      conflictingSlots: conflicts,
      totalUsedRu: occupiedRows.size,
    };
  }, [mountedItems, rackHeight]);

  // Helper to find the lowest available contiguous free slots
  const findNextFreeSlot = (ruNeeded: number): number => {
    for (let u = 1; u <= rackHeight - ruNeeded + 1; u++) {
      let isFree = true;
      for (let check = u; check < u + ruNeeded; check++) {
        if (occupiedSlots.has(check)) {
          isFree = false;
          break;
        }
      }
      if (isFree) return u;
    }
    return 1;
  };

  // Re-order handlers
  const handleMoveItem = (itemId: string, delta: number) => {
    const item = mountedItems.find((i) => i.id === itemId);
    if (!item) return;

    const newU = Math.min(rackHeight - item.uHeight + 1, Math.max(1, item.uStart + delta));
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

    const clampedU = Math.min(rackHeight - item.uHeight + 1, Math.max(1, targetU));
    if (item.kind === 'device') {
      saveDevicePlacement(item.id, clampedU);
    } else {
      setAccessories((prev) =>
        prev.map((a) => (a.id === item.id ? { ...a, uStart: clampedU } : a))
      );
    }
  };

  // Add accessory
  const handleAddAccessory = (type: RackAccessoryType, ru: number, label: string) => {
    const freeU = findNextFreeSlot(ru);
    const newAcc: RackAccessory = {
      id: `acc-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`,
      name: label,
      type,
      rackUnits: ru,
      uStart: freeU,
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
  };

  // Remove accessory
  const handleDeleteAccessory = (accId: string) => {
    setAccessories((prev) => prev.filter((a) => a.id !== accId));
    if (selectedItemId === accId) setSelectedItemId(null);
  };

  // Unmount hardware device
  const handleUnmountDevice = (deviceId: string) => {
    saveDevicePlacement(deviceId, null);
    if (selectedItemId === deviceId) setSelectedItemId(null);
  };

  // Mount device from unassigned list
  const handleMountDevice = (dev: PlacedDevice) => {
    const ru = dev.rackUnits || 1;
    const freeU = findNextFreeSlot(ru);
    saveDevicePlacement(dev.id, freeU);
    setSelectedItemId(dev.id);
  };

  // Auto-Arrange according to AVIXA Standard Best Practices
  const handleAutoArrangeAvixa = () => {
    // 1. Heavy power amplifiers and power conditioners at bottom (U1+)
    // 2. Audio DSP & switches in lower-middle
    // 3. Video matrix switchers in center
    // 4. Vented blanks between heat-generating processors
    // 5. Network switches and patch panels at top
    const priorityOrder: Record<string, number> = {
      power: 1,
      amplifier: 2,
      speaker: 3,
      dsp: 4,
      'audio-source': 5,
      'video-switch': 6,
      'video-source': 7,
      conferencing: 8,
      control: 9,
      network: 10,
    };

    const sortedDevices = [...allDevices]
      .filter((d) => (d.rackUnits || 0) > 0)
      .sort((a, b) => {
        const pa = priorityOrder[a.category] || 5;
        const pb = priorityOrder[b.category] || 5;
        return pa - pb;
      });

    const newPlacements: Record<string, number> = {};
    let currentU = 1;

    sortedDevices.forEach((dev) => {
      const ru = dev.rackUnits || 1;
      if (currentU + ru - 1 <= rackHeight) {
        newPlacements[dev.id] = currentU;
        currentU += ru;
      }
    });

    setDevicePlacements(newPlacements);

    // Reposition any existing accessories in upper slots
    let accCursor = Math.min(rackHeight, currentU);
    setAccessories((prev) =>
      prev.map((acc) => {
        const u = Math.min(rackHeight - acc.rackUnits + 1, accCursor);
        accCursor = Math.min(rackHeight, accCursor + acc.rackUnits);
        return { ...acc, uStart: u };
      })
    );
  };

  // Clear all placements back to staging
  const handleClearRack = () => {
    setDevicePlacements({});
    setAccessories([]);
    setSelectedItemId(null);
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 bg-slate-950/85 backdrop-blur-xs flex items-center justify-center z-50 p-3 md:p-6 select-none animate-in fade-in duration-150">
      <div className="bg-slate-900 border border-slate-700/80 rounded-xl max-w-6xl w-full max-h-[92vh] flex flex-col shadow-2xl text-slate-200 overflow-hidden">
        {/* Header Bar */}
        <div className="px-5 py-3 border-b border-slate-800 flex items-center justify-between bg-slate-950/80 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="p-1.5 bg-violet-500/10 border border-violet-500/30 rounded-lg text-violet-400">
              <Server className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-slate-100">
                  19-Inch EIA Equipment Rack Elevation
                </h3>
                <span className="text-[10px] px-2 py-0.5 rounded-full font-mono font-semibold bg-violet-500/20 text-violet-300 border border-violet-500/30">
                  {rackHeight}U Headend Cabinet
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                Designate rack height, manually re-arrange equipment slots, and insert blanks or shelves
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {/* Rack Height Controls */}
            <div className="flex items-center gap-1.5 bg-slate-900 border border-slate-800 rounded-lg px-2 py-1 text-xs">
              <span className="text-[10px] text-slate-400 font-mono">HEIGHT:</span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => handleSetRackHeight(rackHeight - 1)}
                  disabled={rackHeight <= 4}
                  className="w-5 h-5 flex items-center justify-center rounded bg-slate-800 hover:bg-slate-700 text-slate-300 disabled:opacity-40"
                  title="Decrease 1U"
                >
                  -
                </button>
                <input
                  type="number"
                  min={4}
                  max={54}
                  value={rackHeight}
                  onChange={(e) => handleSetRackHeight(parseInt(e.target.value, 10) || 24)}
                  className="w-9 text-center bg-slate-950 border border-slate-700 rounded text-slate-100 font-mono text-xs font-semibold py-0.5"
                />
                <button
                  type="button"
                  onClick={() => handleSetRackHeight(rackHeight + 1)}
                  disabled={rackHeight >= 54}
                  className="w-5 h-5 flex items-center justify-center rounded bg-slate-800 hover:bg-slate-700 text-slate-300 disabled:opacity-40"
                  title="Increase 1U"
                >
                  +
                </button>
              </div>

              {/* Standard Height Quick Presets */}
              <div className="hidden sm:flex items-center gap-1 ml-1 border-l border-slate-800 pl-1.5">
                {STANDARD_RACK_HEIGHTS.map((h) => (
                  <button
                    key={h}
                    type="button"
                    onClick={() => handleSetRackHeight(h)}
                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono transition-colors ${
                      rackHeight === h
                        ? 'bg-violet-600 text-white font-semibold'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
                    }`}
                  >
                    {h}U
                  </button>
                ))}
              </div>
            </div>

            {/* View scale toggle */}
            <button
              onClick={() => setIsCompactView(!isCompactView)}
              className="p-1.5 text-slate-400 hover:text-slate-200 hover:bg-slate-800 rounded border border-slate-800"
              title={isCompactView ? 'Switch to Standard Detail' : 'Switch to Compact View'}
            >
              {isCompactView ? <Maximize2 className="w-3.5 h-3.5" /> : <Minimize2 className="w-3.5 h-3.5" />}
            </button>

            <button
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-slate-200 hover:bg-slate-800 rounded border border-slate-800"
              title="Close Rack Elevation"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Conflict Warning Banner if any overlaps occur */}
        {conflictingSlots.size > 0 && (
          <div className="px-5 py-2 bg-amber-500/10 border-b border-amber-500/30 flex items-center justify-between text-xs text-amber-300 shrink-0">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
              <span>
                <strong>Slot Overlap Warning:</strong> Multiple items are occupying U slots{' '}
                {Array.from(conflictingSlots).map((u) => `${u}U`).join(', ')}. Use the Move buttons or Auto-Arrange to separate them.
              </span>
            </div>
            <button
              onClick={handleAutoArrangeAvixa}
              className="px-2.5 py-1 bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold rounded text-[11px] shrink-0"
            >
              Auto-Resolve Slots
            </button>
          </div>
        )}

        {/* Content Body: Split into Interactive Rack Bay (Left) and Toolbox / Staging (Right) */}
        <div className="flex-1 overflow-hidden flex flex-col md:flex-row">
          {/* LEFT: 19-INCH EIA RACK CABINET BAY */}
          <div className="flex-1 bg-slate-950 p-4 overflow-y-auto flex flex-col items-center border-r border-slate-800">
            {/* Rack Cabinet Frame */}
            <div className="w-full max-w-lg bg-slate-925 border-2 border-slate-700 rounded-lg shadow-2xl flex flex-col overflow-hidden">
              {/* Cabinet Top Roof with Airflow Exhaust Grille */}
              <div className="bg-slate-900 border-b-2 border-slate-700 px-4 py-2 flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-[10px] font-mono text-slate-400">
                  <Wind className="w-3 h-3 text-sky-400" />
                  <span>TOP EXHAUST CANOPY</span>
                </div>
                {/* Visual fan grille pattern */}
                <div className="flex items-center gap-1 opacity-60">
                  {Array.from({ length: 12 }).map((_, i) => (
                    <div key={i} className="w-1.5 h-2 bg-slate-700 rounded-xs" />
                  ))}
                </div>
                <span className="text-[10px] font-mono text-slate-400">19" EIA-310-E</span>
              </div>

              {/* Main Rack Rails Area */}
              <div className="flex bg-slate-950 relative">
                {/* Left EIA Rack Rail with U labels & 3-hole pattern */}
                <div className="w-10 bg-slate-900/90 border-r-2 border-slate-700 flex flex-col py-1 text-[9.5px] font-mono text-slate-400 select-none shrink-0">
                  {Array.from({ length: rackHeight }, (_, i) => rackHeight - i).map((u) => {
                    const hasConflict = conflictingSlots.has(u);
                    const isOccupied = occupiedSlots.has(u);

                    return (
                      <div
                        key={u}
                        style={{ height: `${uRowHeight}px` }}
                        className={`flex items-center justify-between px-1.5 border-b border-slate-800/40 transition-colors ${
                          hasConflict
                            ? 'bg-amber-950/40 text-amber-300 font-bold'
                            : isOccupied
                            ? 'text-slate-200 font-semibold'
                            : 'text-slate-500'
                        }`}
                      >
                        <span>{u}</span>
                        {/* 3-hole EIA pattern representation */}
                        <div className="flex flex-col justify-between h-4 items-center">
                          <div className="w-1 h-1 rounded-full bg-slate-700" />
                          <div className="w-1 h-1 rounded-full bg-slate-700" />
                          <div className="w-1 h-1 rounded-full bg-slate-700" />
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* 19" Equipment Bay (Grid slots & Mounted Equipment) */}
                <div
                  className="flex-1 bg-slate-950 relative flex flex-col justify-end"
                  style={{ minHeight: `${rackHeight * uRowHeight}px` }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                  }}
                >
                  {/* Visual 1U grid slot rows */}
                  {Array.from({ length: rackHeight }, (_, i) => rackHeight - i).map((u) => {
                    const isDragTarget = dragOverU === u;
                    const hasConflict = conflictingSlots.has(u);

                    return (
                      <div
                        key={u}
                        style={{ height: `${uRowHeight}px` }}
                        onDragOver={() => setDragOverU(u)}
                        onDragLeave={() => setDragOverU(null)}
                        onDrop={(e) => {
                          e.preventDefault();
                          const rawData = e.dataTransfer.getData('text/plain');
                          if (rawData) {
                            handleSetItemU(rawData, u);
                          }
                          setDragOverU(null);
                        }}
                        className={`w-full border-b border-slate-850 flex items-center justify-between px-2 text-[9px] font-mono group transition-colors ${
                          isDragTarget
                            ? 'bg-sky-500/20 border-sky-400'
                            : hasConflict
                            ? 'bg-amber-950/25 border-amber-600/50'
                            : 'hover:bg-slate-900/50'
                        }`}
                      >
                        <span className="opacity-0 group-hover:opacity-60 text-slate-500 text-[8.5px]">
                          Slot U{u}
                        </span>
                        <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                          <button
                            type="button"
                            onClick={() => handleAddAccessory('blank-solid', 1, '1U Solid Blank Panel')}
                            className="px-1 py-0.2 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-[8.5px]"
                            title={`Insert 1U Blank Panel at U${u}`}
                          >
                            +Blank
                          </button>
                        </div>
                      </div>
                    );
                  })}

                  {/* Mounted Equipment & Accessories (Absolute layered cards) */}
                  {mountedItems.map((item) => {
                    const bottomPx = (item.uStart - 1) * uRowHeight;
                    const heightPx = item.uHeight * uRowHeight;
                    const isSelected = selectedItemId === item.id;
                    const hasConflict = conflictingSlots.has(item.uStart);

                    // Category styling
                    const isDevice = item.kind === 'device';
                    const isBlankSolid = item.accessoryType === 'blank-solid';
                    const isBlankVented = item.accessoryType === 'blank-vented';
                    const isShelf = item.accessoryType === 'shelf';
                    const isCableManager = item.accessoryType === 'cable-manager';

                    const dWidth = isDevice ? (item.deviceRef?.rackWidth || 'full') : 'full';
                    const dPos = isDevice ? (item.deviceRef?.rackHorizontalPosition || 0) : 0;
                    const hStyle = getHorizontalStyle(dWidth, dPos);

                    const showLeftScrew = dWidth === 'full' || (dWidth === 'half' && dPos === 0) || (dWidth === 'quarter' && dPos === 0);
                    const showRightScrew = dWidth === 'full' || (dWidth === 'half' && dPos === 1) || (dWidth === 'quarter' && dPos === 3);

                    return (
                      <div
                        key={item.id}
                        draggable
                        onDragStart={(e) => {
                          setDraggedItemId(item.id);
                          e.dataTransfer.setData('text/plain', item.id);
                        }}
                        onDragEnd={() => setDraggedItemId(null)}
                        onClick={() => setSelectedItemId(item.id)}
                        style={{
                          position: 'absolute',
                          bottom: `${bottomPx}px`,
                          height: `${heightPx - 1}px`,
                          ...hStyle,
                        }}
                        className={`rounded-xs flex items-center justify-between px-2 cursor-pointer shadow-md select-none transition-all group z-10 ${
                          isSelected
                            ? 'ring-2 ring-sky-400 border-sky-400 shadow-sky-500/20 z-20'
                            : hasConflict
                            ? 'border border-amber-500 ring-1 ring-amber-500/40 bg-slate-900'
                            : isBlankSolid
                            ? 'bg-slate-925 border border-slate-750 hover:border-slate-600'
                            : isBlankVented
                            ? 'bg-slate-900 border border-sky-500/30 hover:border-sky-400/50'
                            : isShelf
                            ? 'bg-slate-900 border border-amber-500/30 hover:border-amber-400/50'
                            : isCableManager
                            ? 'bg-slate-925 border border-purple-500/30 hover:border-purple-400/50'
                            : 'bg-slate-850 border border-slate-700 hover:border-slate-500'
                        }`}
                      >
                        {/* Left Ear Mounting Screw */}
                        {showLeftScrew ? (
                          <div className="flex flex-col justify-around h-full py-1 shrink-0 mr-1.5">
                            <div className="w-2 h-2 rounded-full bg-slate-300 border border-slate-950 flex items-center justify-center shadow-xs" title="Rack Rail Screw">
                              <div className="w-1 h-0.5 bg-slate-700" />
                            </div>
                            {item.uHeight > 1 && (
                              <div className="w-2 h-2 rounded-full bg-slate-300 border border-slate-950 flex items-center justify-center shadow-xs">
                                <div className="w-1 h-0.5 bg-slate-700" />
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="w-2 shrink-0" />
                        )}

                        {/* Equipment / Accessory Faceplate Graphic */}
                        <div className="flex items-center gap-2 min-w-0 px-2 flex-1">
                          {/* Faceplate Status LED or Accessory Icon */}
                          {isDevice ? (
                            <div className="w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_6px_#34d399] shrink-0" />
                          ) : isBlankVented ? (
                            <Wind className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                          ) : isShelf ? (
                            <Box className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                          ) : isCableManager ? (
                            <Sliders className="w-3.5 h-3.5 text-purple-400 shrink-0" />
                          ) : (
                            <div className="w-2 h-2 rounded-xs bg-slate-600 shrink-0" />
                          )}

                          {/* Item Identity */}
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`text-[11px] font-semibold truncate leading-tight ${
                                  isDevice
                                    ? 'text-slate-100'
                                    : isBlankVented
                                    ? 'text-sky-200'
                                    : isShelf
                                    ? 'text-amber-200'
                                    : 'text-slate-300'
                                }`}
                                title={item.name}
                              >
                                {item.name}
                              </span>
                              <span className="text-[9px] font-mono px-1 rounded bg-slate-950 text-slate-400 shrink-0">
                                U{item.uStart}
                                {item.uHeight > 1 && `–U${item.uStart + item.uHeight - 1}`}
                              </span>
                              {isDevice && dWidth !== 'full' && (
                                <span className="text-[8px] font-mono px-1 rounded bg-sky-950 text-sky-300 shrink-0 font-semibold">
                                  {dWidth === 'half' ? '1/2' : '1/4'} W
                                </span>
                              )}
                            </div>

                            {/* Second row: Subtitle / Perforation vents */}
                            {isBlankVented ? (
                              <div className="flex items-center gap-1 opacity-75 mt-0.5">
                                {Array.from({ length: 8 }).map((_, vi) => (
                                  <div key={vi} className="w-1 h-1 bg-sky-400/40 rounded-full" />
                                ))}
                              </div>
                            ) : (
                              <span className="text-[9.5px] text-slate-400 truncate block leading-none">
                                {item.subtitle}
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Quick Re-ordering Controls on Hover */}
                        <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleMoveItem(item.id, 1);
                            }}
                            disabled={item.uStart + item.uHeight > rackHeight}
                            className="p-0.5 rounded bg-slate-900 hover:bg-slate-750 text-slate-300 hover:text-white disabled:opacity-30"
                            title="Move Up 1U"
                          >
                            <ArrowUp className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleMoveItem(item.id, -1);
                            }}
                            disabled={item.uStart <= 1}
                            className="p-0.5 rounded bg-slate-900 hover:bg-slate-750 text-slate-300 hover:text-white disabled:opacity-30"
                            title="Move Down 1U"
                          >
                            <ArrowDown className="w-3 h-3" />
                          </button>
                          {isDevice ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                  e.stopPropagation();
                                  handleUnmountDevice(item.id);
                              }}
                              className="p-0.5 rounded bg-slate-900 hover:bg-amber-950/60 text-amber-400"
                              title="Unmount to Staging"
                            >
                              <Minimize2 className="w-3 h-3" />
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteAccessory(item.id);
                              }}
                              className="p-0.5 rounded bg-slate-900 hover:bg-rose-950/60 text-rose-400"
                              title="Delete Accessory"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>

                        {/* Right Ear Mounting Screw */}
                        {showRightScrew ? (
                          <div className="flex flex-col justify-around h-full py-1 shrink-0 ml-1.5">
                            <div className="w-2 h-2 rounded-full bg-slate-300 border border-slate-950 flex items-center justify-center shadow-xs" title="Rack Rail Screw">
                              <div className="w-1 h-0.5 bg-slate-700" />
                            </div>
                            {item.uHeight > 1 && (
                              <div className="w-2 h-2 rounded-full bg-slate-300 border border-slate-950 flex items-center justify-center shadow-xs">
                                <div className="w-1 h-0.5 bg-slate-700" />
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="w-2 shrink-0" />
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Right EIA Rack Rail with U labels */}
                <div className="w-10 bg-slate-900/90 border-l-2 border-slate-700 flex flex-col py-1 text-[9.5px] font-mono text-slate-400 select-none shrink-0">
                  {Array.from({ length: rackHeight }, (_, i) => rackHeight - i).map((u) => {
                    const hasConflict = conflictingSlots.has(u);
                    const isOccupied = occupiedSlots.has(u);

                    return (
                      <div
                        key={u}
                        style={{ height: `${uRowHeight}px` }}
                        className={`flex items-center justify-between px-1.5 border-b border-slate-800/40 transition-colors ${
                          hasConflict
                            ? 'bg-amber-950/40 text-amber-300 font-bold'
                            : isOccupied
                            ? 'text-slate-200 font-semibold'
                            : 'text-slate-500'
                        }`}
                      >
                        {/* 3-hole pattern */}
                        <div className="flex flex-col justify-between h-4 items-center">
                          <div className="w-1 h-1 rounded-full bg-slate-700" />
                          <div className="w-1 h-1 rounded-full bg-slate-700" />
                          <div className="w-1 h-1 rounded-full bg-slate-700" />
                        </div>
                        <span>{u}</span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Cabinet Bottom Base with Heavy-Duty Casters */}
              <div className="bg-slate-900 border-t-2 border-slate-700 px-4 py-2 flex items-center justify-between">
                <span className="text-[10px] font-mono text-slate-400">HEAVY-DUTY BASE / CASTER LEVELLERS</span>
                <div className="flex items-center gap-2">
                  <div className="w-4 h-2 bg-slate-700 rounded-xs" />
                  <div className="w-4 h-2 bg-slate-700 rounded-xs" />
                </div>
              </div>
            </div>
          </div>

          {/* RIGHT: TOOLBOX, STAGING & METRICS SIDEBAR */}
          <div className="w-full md:w-80 bg-slate-900/70 border-t md:border-t-0 md:border-l border-slate-800 flex flex-col overflow-hidden shrink-0">
            {/* Sidebar Tabs */}
            <div className="flex border-b border-slate-800 bg-slate-950/50 p-1">
              <button
                type="button"
                onClick={() => setActiveTab('accessories')}
                className={`flex-1 py-1.5 text-xs font-medium rounded transition-colors flex items-center justify-center gap-1.5 ${
                  activeTab === 'accessories'
                    ? 'bg-slate-800 text-sky-400 font-semibold shadow-xs'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Plus className="w-3.5 h-3.5" />
                Blanks & Shelves
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('staging')}
                className={`flex-1 py-1.5 text-xs font-medium rounded transition-colors flex items-center justify-center gap-1.5 ${
                  activeTab === 'staging'
                    ? 'bg-slate-800 text-sky-400 font-semibold shadow-xs'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                Staging ({unassignedDevices.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('guidelines')}
                className={`flex-1 py-1.5 text-xs font-medium rounded transition-colors flex items-center justify-center gap-1.5 ${
                  activeTab === 'guidelines'
                    ? 'bg-slate-800 text-sky-400 font-semibold shadow-xs'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <HelpCircle className="w-3.5 h-3.5" />
                Metrics
              </button>
            </div>

            {/* Sidebar Tab Content */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
              {/* TAB 1: BLANKS, SHELVES & CABLE MANAGERS */}
              {activeTab === 'accessories' && (
                <div className="space-y-4">
                  {/* Selected Item Quick Inspector */}
                  {selectedItemId && (() => {
                    const selItem = mountedItems.find((i) => i.id === selectedItemId);
                    if (!selItem) return null;

                    return (
                      <div className="bg-slate-950 p-3 rounded-lg border border-sky-500/40 space-y-2 shadow-md">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-mono uppercase text-sky-400 font-semibold">
                            Selected {selItem.kind === 'device' ? 'Hardware' : 'Accessory'}
                          </span>
                          <span className="text-[10px] font-mono text-slate-400">
                            Slot U{selItem.uStart} ({selItem.uHeight}RU)
                          </span>
                        </div>
                        <h4 className="font-semibold text-slate-100 text-xs truncate">{selItem.name}</h4>
                        <div className="flex items-center gap-2 pt-1">
                          <span className="text-[10px] text-slate-400">Move to U:</span>
                          <select
                            value={selItem.uStart}
                            onChange={(e) => handleSetItemU(selItem.id, parseInt(e.target.value, 10))}
                            className="bg-slate-900 border border-slate-700 text-slate-200 rounded px-2 py-0.5 text-xs font-mono"
                          >
                            {Array.from({ length: rackHeight - selItem.uHeight + 1 }, (_, i) => i + 1).map((u) => (
                              <option key={u} value={u}>
                                U{u} {occupiedSlots.has(u) && u !== selItem.uStart ? '(occupied)' : ''}
                              </option>
                            ))}
                          </select>
                          <div className="flex items-center gap-1 ml-auto">
                            <button
                              type="button"
                              onClick={() => handleMoveItem(selItem.id, 1)}
                              disabled={selItem.uStart + selItem.uHeight > rackHeight}
                              className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
                              title="Move Up 1U"
                            >
                              <ArrowUp className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleMoveItem(selItem.id, -1)}
                              disabled={selItem.uStart <= 1}
                              className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
                              title="Move Down 1U"
                            >
                              <ArrowDown className="w-3 h-3" />
                            </button>
                          </div>
                        </div>

                        {selItem.kind === 'device' && (
                          <div className="space-y-2 pt-2 border-t border-slate-800/60">
                            <div className="flex items-center justify-between">
                              <span className="text-[10px] text-slate-400">Rack Width:</span>
                              <select
                                value={selItem.deviceRef?.rackWidth || 'full'}
                                onChange={(e) =>
                                  saveDeviceWidthProps(
                                    selItem.id,
                                    e.target.value as 'full' | 'half' | 'quarter',
                                    0 // reset slot index to 0 when width changes
                                  )
                                }
                                className="bg-slate-900 border border-slate-700 text-slate-200 rounded px-2 py-0.5 text-xs font-semibold"
                              >
                                <option value="full">Full Width (19")</option>
                                <option value="half">1/2 Width Shelf (ganged)</option>
                                <option value="quarter">1/4 Width Shelf (RSU)</option>
                              </select>
                            </div>

                            {selItem.deviceRef?.rackWidth && selItem.deviceRef.rackWidth !== 'full' && (
                              <div className="flex items-center justify-between">
                                <span className="text-[10px] text-slate-400">Horizontal Position:</span>
                                <select
                                  value={selItem.deviceRef?.rackHorizontalPosition || 0}
                                  onChange={(e) =>
                                    saveDeviceWidthProps(
                                      selItem.id,
                                      selItem.deviceRef?.rackWidth || 'half',
                                      parseInt(e.target.value, 10)
                                    )
                                  }
                                  className="bg-slate-900 border border-slate-700 text-slate-200 rounded px-2 py-0.5 text-xs font-mono"
                                >
                                  {selItem.deviceRef.rackWidth === 'half' ? (
                                    <>
                                      <option value="0">Slot 1 (Left Half)</option>
                                      <option value="1">Slot 2 (Right Half)</option>
                                    </>
                                  ) : (
                                    <>
                                      <option value="0">Slot 1 (Far Left)</option>
                                      <option value="1">Slot 2 (Mid Left)</option>
                                      <option value="2">Slot 3 (Mid Right)</option>
                                      <option value="3">Slot 4 (Far Right)</option>
                                    </>
                                  )}
                                </select>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {/* Add Blank Panels Palette */}
                  <div>
                    <span className="text-[10px] font-mono uppercase text-slate-400 font-semibold block mb-2">
                      Blank Filler Panels
                    </span>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => handleAddAccessory('blank-solid', 1, '1U Solid Blank Panel')}
                        className="p-2.5 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 hover:border-slate-700 text-left transition-colors group"
                      >
                        <div className="flex items-center justify-between mb-1">
                          <span className="font-semibold text-slate-200">1U Solid</span>
                          <span className="text-[9.5px] font-mono text-slate-500">1RU</span>
                        </div>
                        <p className="text-[10px] text-slate-400">Matte black dust cover</p>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleAddAccessory('blank-solid', 2, '2U Solid Blank Panel')}
                        className="p-2.5 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 hover:border-slate-700 text-left transition-colors group"
                      >
                        <div className="flex items-center justify-between mb-1">
                          <span className="font-semibold text-slate-200">2U Solid</span>
                          <span className="text-[9.5px] font-mono text-slate-500">2RU</span>
                        </div>
                        <p className="text-[10px] text-slate-400">Large area blank</p>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleAddAccessory('blank-vented', 1, '1U Vented Airflow Panel')}
                        className="p-2.5 rounded-lg bg-slate-950 hover:bg-slate-800 border border-sky-500/20 hover:border-sky-500/40 text-left transition-colors group"
                      >
                        <div className="flex items-center justify-between mb-1">
                          <span className="font-semibold text-sky-300 flex items-center gap-1">
                            <Wind className="w-3 h-3" /> 1U Vented
                          </span>
                          <span className="text-[9.5px] font-mono text-slate-500">1RU</span>
                        </div>
                        <p className="text-[10px] text-slate-400">Passive airflow slot</p>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleAddAccessory('blank-vented', 2, '2U Vented Airflow Panel')}
                        className="p-2.5 rounded-lg bg-slate-950 hover:bg-slate-800 border border-sky-500/20 hover:border-sky-500/40 text-left transition-colors group"
                      >
                        <div className="flex items-center justify-between mb-1">
                          <span className="font-semibold text-sky-300 flex items-center gap-1">
                            <Wind className="w-3 h-3" /> 2U Vented
                          </span>
                          <span className="text-[9.5px] font-mono text-slate-500">2RU</span>
                        </div>
                        <p className="text-[10px] text-slate-400">High CFM thermal vent</p>
                      </button>
                    </div>
                  </div>

                  {/* Add Equipment Shelves Palette */}
                  <div>
                    <span className="text-[10px] font-mono uppercase text-slate-400 font-semibold block mb-2">
                      Equipment Shelves
                    </span>
                    <div className="space-y-2">
                      <button
                        type="button"
                        onClick={() => handleAddAccessory('shelf', 1, '1U Cantilever Utility Shelf')}
                        className="w-full p-2.5 rounded-lg bg-slate-950 hover:bg-slate-800 border border-amber-500/20 hover:border-amber-500/40 text-left transition-colors flex items-center justify-between"
                      >
                        <div>
                          <div className="flex items-center gap-1.5">
                            <Box className="w-3.5 h-3.5 text-amber-400" />
                            <span className="font-semibold text-slate-200">1U Cantilever Shelf</span>
                          </div>
                          <p className="text-[10px] text-slate-400 mt-0.5">
                            For non-rack devices (Apple TV, Mini PC, ClickShare, modems)
                          </p>
                        </div>
                        <span className="text-[10px] font-mono text-slate-500 shrink-0">1RU</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleAddAccessory('shelf', 2, '2U Heavy-Duty Clamping Shelf')}
                        className="w-full p-2.5 rounded-lg bg-slate-950 hover:bg-slate-800 border border-amber-500/20 hover:border-amber-500/40 text-left transition-colors flex items-center justify-between"
                      >
                        <div>
                          <div className="flex items-center gap-1.5">
                            <Box className="w-3.5 h-3.5 text-amber-400" />
                            <span className="font-semibold text-slate-200">2U Heavy-Duty Shelf</span>
                          </div>
                          <p className="text-[10px] text-slate-400 mt-0.5">
                            Vented base with clamping tie-down bars
                          </p>
                        </div>
                        <span className="text-[10px] font-mono text-slate-500 shrink-0">2RU</span>
                      </button>
                    </div>
                  </div>

                  {/* Add Cable Management Palette */}
                  <div>
                    <span className="text-[10px] font-mono uppercase text-slate-400 font-semibold block mb-2">
                      Cable Management
                    </span>
                    <button
                      type="button"
                      onClick={() => handleAddAccessory('cable-manager', 1, '1U Brush Cable Pass-Through')}
                      className="w-full p-2.5 rounded-lg bg-slate-950 hover:bg-slate-800 border border-purple-500/20 hover:border-purple-500/40 text-left transition-colors flex items-center justify-between"
                    >
                      <div>
                        <div className="flex items-center gap-1.5">
                          <Sliders className="w-3.5 h-3.5 text-purple-400" />
                          <span className="font-semibold text-slate-200">1U Brush Cable Manager</span>
                        </div>
                        <p className="text-[10px] text-slate-400 mt-0.5">
                          High-density bristle pass-through for patch cords
                        </p>
                      </div>
                      <span className="text-[10px] font-mono text-slate-500 shrink-0">1RU</span>
                    </button>
                  </div>

                  {/* Preset Automation Actions */}
                  <div className="pt-2 border-t border-slate-800 space-y-2">
                    <span className="text-[10px] font-mono uppercase text-slate-400 font-semibold block">
                      Arrangement Presets
                    </span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={handleAutoArrangeAvixa}
                        className="flex-1 py-1.5 px-2 bg-violet-600 hover:bg-violet-500 text-white rounded font-medium flex items-center justify-center gap-1.5 text-xs"
                        title="Arrange Power/Amps at bottom, Video in middle, and Network at top"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        AVIXA Layout
                      </button>
                      <button
                        type="button"
                        onClick={handleClearRack}
                        className="py-1.5 px-3 bg-slate-800 hover:bg-slate-750 text-slate-300 rounded font-medium text-xs"
                        title="Unmount all devices back to staging"
                      >
                        Clear
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: STAGING / UNASSIGNED HARDWARE */}
              {activeTab === 'staging' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-mono uppercase text-slate-400 font-semibold">
                      Unmounted Equipment
                    </span>
                    <span className="text-[10px] font-mono text-slate-400">
                      {unassignedDevices.length} items
                    </span>
                  </div>

                  {unassignedDevices.length === 0 ? (
                    <div className="p-6 bg-slate-950 rounded-lg border border-slate-800 text-center text-slate-400 space-y-2">
                      <CheckCircle2 className="w-6 h-6 text-emerald-400 mx-auto" />
                      <p className="font-medium text-xs text-slate-200">All Equipment Mounted</p>
                      <p className="text-[11px] text-slate-500">
                        Every hardware device in this project with a rack height is mounted in the rack cabinet.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {unassignedDevices.map((dev) => (
                        <div
                          key={dev.id}
                          className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 hover:border-slate-700 space-y-1.5 transition-colors"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-slate-100 truncate">
                              {dev.customName || dev.productName || dev.model}
                            </span>
                            <span className="text-[9.5px] font-mono px-1 rounded bg-slate-900 text-violet-300 border border-violet-500/30">
                              {dev.rackUnits || 1}RU
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-[10px] text-slate-400">
                            <span>{dev.manufacturer}</span>
                            <span className="capitalize">{dev.category}</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleMountDevice(dev)}
                            className="w-full py-1 mt-1 bg-slate-800 hover:bg-slate-700 text-sky-400 hover:text-sky-300 rounded text-[11px] font-medium flex items-center justify-center gap-1"
                          >
                            <Plus className="w-3 h-3" /> Mount in Free Slot
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* TAB 3: RACK METRICS & BEST PRACTICES */}
              {activeTab === 'guidelines' && (
                <div className="space-y-4">
                  {/* Capacity Bar */}
                  <div className="bg-slate-950 p-3 rounded-lg border border-slate-800 space-y-2">
                    <span className="text-[10px] text-slate-400 uppercase font-mono block">
                      Rack Space Capacity
                    </span>
                    <div className="flex items-center justify-between font-mono">
                      <span className="text-slate-300">Space Used:</span>
                      <strong className="text-slate-100">
                        {totalUsedRu} / {rackHeight} RU
                      </strong>
                    </div>
                    <div className="w-full bg-slate-800 rounded-full h-2 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${
                          totalUsedRu > rackHeight
                            ? 'bg-rose-500'
                            : totalUsedRu / rackHeight > 0.85
                            ? 'bg-amber-500'
                            : 'bg-violet-500'
                        }`}
                        style={{ width: `${Math.min(100, (totalUsedRu / rackHeight) * 100)}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[10px] text-slate-400">
                      <span>{Math.round((totalUsedRu / rackHeight) * 100)}% occupied</span>
                      <span>{Math.max(0, rackHeight - totalUsedRu)} RU available</span>
                    </div>
                  </div>

                  {/* Summary Breakdown */}
                  <div className="bg-slate-950 p-3 rounded-lg border border-slate-800 space-y-2 font-mono text-[11px]">
                    <span className="text-[10px] text-slate-400 uppercase block font-sans font-semibold">
                      Inventory Breakdown
                    </span>
                    <div className="flex justify-between text-slate-300">
                      <span>Hardware Gear:</span>
                      <span className="text-slate-100">
                        {mountedItems.filter((i) => i.kind === 'device').length} units
                      </span>
                    </div>
                    <div className="flex justify-between text-slate-300">
                      <span>Blank Panels:</span>
                      <span className="text-slate-100">
                        {accessories.filter((a) => a.type.startsWith('blank')).length} panels
                      </span>
                    </div>
                    <div className="flex justify-between text-slate-300">
                      <span>Shelves / Organizers:</span>
                      <span className="text-slate-100">
                        {accessories.filter((a) => a.type === 'shelf' || a.type === 'cable-manager').length} items
                      </span>
                    </div>
                  </div>

                  {/* AVIXA Rack Standards Checklist */}
                  <div className="bg-slate-950 p-3 rounded-lg border border-slate-800 space-y-2">
                    <h5 className="font-semibold text-slate-200 uppercase text-[10px] font-mono">
                      AVIXA F502.01 Rack Standards
                    </h5>
                    <ul className="space-y-1.5 text-slate-400 text-[11px] list-disc list-inside">
                      <li>Heavy amplifiers & power distribution placed in bottom 6U for stability.</li>
                      <li>High-heat matrix switchers & DSP processors separated with 1U vented blanks.</li>
                      <li>Dedicated rack shelves with tie-down anchors for non-rack utility devices.</li>
                      <li>Horizontal cable management strips placed adjacent to high-density patch panels.</li>
                    </ul>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Footer Bar */}
        <div className="px-5 py-3 border-t border-slate-800 flex items-center justify-between bg-slate-950/80 shrink-0">
          <div className="flex items-center gap-3 text-xs text-slate-400">
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-400" />
              Active Hardware ({mountedItems.filter((i) => i.kind === 'device').length})
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-sky-400" />
              Airflow Vented Panels ({accessories.filter((a) => a.type === 'blank-vented').length})
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-amber-400" />
              Shelves ({accessories.filter((a) => a.type === 'shelf').length})
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="px-4 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-xs font-semibold transition-colors"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
