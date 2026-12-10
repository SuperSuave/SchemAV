import React, { useState } from 'react';
import { CanvasSheet, PlacedDevice } from '../types/cad';
import {
  findConstantVoltageZones,
  optimizeZoneTaps,
  autoBalanceMixedTaps,
  ConstantVoltageZone,
  getSpeakerAvailableTaps,
  getSpeakerMaxTap,
  STANDARD_70V_TAPS,
  STANDARD_100V_TAPS,
  MAX_SAFE_LOAD_RATIO,
} from '../utils/constantVoltage';
import {
  X,
  Volume2,
  Zap,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
  ChevronDown,
  ChevronUp,
  Info,
  Download,
  Lock,
  Unlock,
  Plus,
  Minus,
  SlidersHorizontal,
  Layers,
  Radio,
} from 'lucide-react';

interface SmartTapCalculatorModalProps {
  isOpen: boolean;
  onClose: () => void;
  sheets: CanvasSheet[];
  activeSheetId: string;
  onUpdateDevices: (updatedDevices: PlacedDevice[]) => void;
  onUpdateDeviceAcrossSheets?: (updatedDevice: PlacedDevice) => void;
}

export const SmartTapCalculatorModal: React.FC<SmartTapCalculatorModalProps> = ({
  isOpen,
  onClose,
  sheets,
  activeSheetId,
  onUpdateDevices,
  onUpdateDeviceAcrossSheets,
}) => {
  if (!isOpen) return null;

  const [expandedZoneIds, setExpandedZoneIds] = useState<Set<string>>(new Set());
  const [filterScope, setFilterScope] = useState<'all' | 'current'>('all');
  const [lockedSpeakerIds, setLockedSpeakerIds] = useState<Set<string>>(new Set());
  const [simulatedSpeakers, setSimulatedSpeakers] = useState<{ [zoneId: string]: number }>({});
  const [targetLoadRatio, setTargetLoadRatio] = useState<number>(MAX_SAFE_LOAD_RATIO); // 0.80 = 80%

  const targetSheets =
    filterScope === 'current'
      ? sheets.filter((s) => s.id === activeSheetId)
      : sheets;

  const allDevices = targetSheets.flatMap((s) => s.devices);
  const allCables = targetSheets.flatMap((s) => s.cables);

  // Compute live 70V / 100V constant voltage zones across the system
  const zones = findConstantVoltageZones(allDevices, allCables);

  const toggleZoneExpand = (zoneId: string) => {
    setExpandedZoneIds((prev) => {
      const next = new Set(prev);
      if (next.has(zoneId)) next.delete(zoneId);
      else next.add(zoneId);
      return next;
    });
  };

  const toggleSpeakerLock = (speakerId: string) => {
    setLockedSpeakerIds((prev) => {
      const next = new Set(prev);
      if (next.has(speakerId)) next.delete(speakerId);
      else next.add(speakerId);
      return next;
    });
  };

  // Helper to update a speaker's tap setting across sheets
  const handleUpdateSpeakerTap = (speakerId: string, tapWatts: number) => {
    const targetDev = sheets.flatMap((s) => s.devices).find((d) => d.id === speakerId);
    if (!targetDev) return;

    const maxAllowed = getSpeakerMaxTap(targetDev, targetDev.speakerVoltageMode || '70v');
    const safeTap = Math.min(tapWatts, maxAllowed);
    const updated = { ...targetDev, speakerTapWatts: safeTap };
    if (onUpdateDeviceAcrossSheets) {
      onUpdateDeviceAcrossSheets(updated);
    } else {
      onUpdateDevices(
        sheets.find((s) => s.devices.some((d) => d.id === speakerId))?.devices.map((d) =>
          d.id === speakerId ? updated : d
        ) || []
      );
    }
  };

  // Apply smart optimization to a single zone (ensuring load <= 80% of feeding amplifier)
  const handleOptimizeZone = (zone: ConstantVoltageZone) => {
    const optimizations = optimizeZoneTaps(zone, targetLoadRatio);
    optimizations.forEach(({ speakerId, newTapWatts }) => {
      handleUpdateSpeakerTap(speakerId, newTapWatts);
    });
  };

  // Auto-balance mixed zone taps respecting locked speakers
  const handleAutoBalanceMixedZone = (zone: ConstantVoltageZone) => {
    const optimizations = autoBalanceMixedTaps(zone, lockedSpeakerIds, targetLoadRatio);
    optimizations.forEach(({ speakerId, newTapWatts }) => {
      handleUpdateSpeakerTap(speakerId, newTapWatts);
    });
  };

  // Set uniform tap across all speakers in a zone
  const handleSetZoneUniformTap = (zone: ConstantVoltageZone, tapWatts: number) => {
    zone.speakers.forEach((s) => {
      handleUpdateSpeakerTap(s.device.id, tapWatts);
    });
  };

  // Auto-optimize all zones in project to adhere to 80% capacity rule
  const handleOptimizeAllZones = () => {
    zones.forEach((zone) => {
      const optimizations = optimizeZoneTaps(zone, targetLoadRatio);
      optimizations.forEach(({ speakerId, newTapWatts }) => {
        handleUpdateSpeakerTap(speakerId, newTapWatts);
      });
    });
  };

  // Export CSV of 70V / 100V transformer tap schedule
  const handleExportCsv = () => {
    const headers = [
      'Zone ID',
      'Amplifier Model',
      'Amp Port',
      'Amp Rated Power (W)',
      '80% Safe Capacity (W)',
      'Total Load (W)',
      'Load %',
      'Headroom (W)',
      'Status',
      'Speaker Count',
      'Voltage Mode',
      'Line Current (A)',
      'Recommended Wire Gauge',
      'Speaker ID',
      'Speaker Name',
      'Speaker Location',
      'Tap Setting (W)',
    ];

    const rows: string[] = [];

    zones.forEach((zone) => {
      zone.speakers.forEach((spk) => {
        rows.push(
          [
            `"${zone.id}"`,
            `"${zone.ampDeviceName}"`,
            `"${zone.ampPortName}"`,
            zone.ampChannelRatedWatts,
            zone.maxSafeCapacityWatts,
            zone.totalTapWatts,
            `${zone.loadPercentage}%`,
            zone.headroomWatts,
            `"${zone.isOverloaded ? 'OVERLOAD (>80%)' : 'SAFE'}"`,
            zone.speakerCount,
            `"${zone.voltageMode.toUpperCase()}"`,
            zone.lineCurrentAmperes,
            `"${zone.recommendedWireGauge}"`,
            `"${spk.device.id}"`,
            `"${spk.device.customName || spk.device.productName || spk.device.model}"`,
            `"${spk.device.location || ''}"`,
            spk.tapWatts,
          ].join(',')
        );
      });
    });

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `70V_Smart_Tap_Schedule_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const totalOverloadedZones = zones.filter((z) => z.isOverloaded).length;
  const totalSpeakers = zones.reduce((acc, z) => acc + z.speakerCount, 0);
  const totalAmpCapacityWatts = zones.reduce((acc, z) => acc + z.ampChannelRatedWatts, 0);
  const totalConnectedLoadWatts = zones.reduce((acc, z) => acc + z.totalTapWatts, 0);

  return (
    <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center z-50 p-4 select-none">
      <div className="bg-slate-900 border border-slate-800 rounded-xl max-w-5xl w-full max-h-[92vh] flex flex-col shadow-2xl text-slate-200 overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between bg-slate-950/60">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
              <Zap className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm font-semibold text-slate-100">
                  70V / 100V Automatic Smart Tap Calculator
                </h3>
                <span className="text-[10px] px-2 py-0.5 rounded font-mono bg-emerald-950/80 border border-emerald-700/60 text-emerald-300 font-semibold">
                  80% Max Continuous Load Rule
                </span>
                <span className="text-[10px] px-2 py-0.5 rounded font-mono bg-slate-800 text-slate-300 border border-slate-700">
                  NEC &amp; AVIXA Headroom Standard
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                Calculates transformer taps off the feeding amplifier so the aggregated load of all hooked speakers never exceeds 80% capacity.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-200 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Global Toolbar & Rule Banner */}
        <div className="px-5 py-3 border-b border-slate-800 bg-slate-950/40 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-3 flex-wrap">
            <div className="flex bg-slate-950 p-0.5 rounded-lg border border-slate-800">
              <button
                onClick={() => setFilterScope('all')}
                className={`px-3 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                  filterScope === 'all'
                    ? 'bg-slate-800 text-sky-400 font-semibold shadow-xs'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                All Sheets ({sheets.length})
              </button>
              <button
                onClick={() => setFilterScope('current')}
                className={`px-3 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                  filterScope === 'current'
                    ? 'bg-slate-800 text-sky-400 font-semibold shadow-xs'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Current Sheet Only
              </button>
            </div>

            <div className="flex items-center gap-3 text-slate-400 text-[11px] font-mono">
              <span>Lines: <strong className="text-slate-200">{zones.length}</strong></span>
              <span>•</span>
              <span>Hooked Speakers: <strong className="text-slate-200">{totalSpeakers}</strong></span>
              <span>•</span>
              <span>Total Load: <strong className="text-slate-200">{totalConnectedLoadWatts}W</strong> / {totalAmpCapacityWatts}W</span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            {totalOverloadedZones > 0 ? (
              <div className="flex items-center gap-1.5 text-amber-400 bg-amber-950/50 border border-amber-800/60 px-2.5 py-1 rounded-md text-[11px] font-medium">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span>{totalOverloadedZones} line(s) exceed 80% safe capacity</span>
              </div>
            ) : zones.length > 0 ? (
              <div className="flex items-center gap-1.5 text-emerald-400 bg-emerald-950/50 border border-emerald-800/60 px-2.5 py-1 rounded-md text-[11px] font-medium">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>All lines comply with 80% safe continuous capacity</span>
              </div>
            ) : null}

            <button
              onClick={handleExportCsv}
              disabled={zones.length === 0}
              className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-300 rounded text-xs font-medium flex items-center gap-1.5 border border-slate-700 transition-colors cursor-pointer"
              title="Export 70V transformer tap cut-sheet to CSV"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Schedule</span>
            </button>

            <button
              onClick={handleOptimizeAllZones}
              disabled={zones.length === 0}
              className="px-3 py-1.5 bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white rounded text-xs font-semibold flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer"
              title="Automatically calculate and set the maximum safe tap for all speakers hooked up to each amplifier so load <= 80%"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Smart Optimize All Lines</span>
            </button>
          </div>
        </div>

        {/* Informational Guidance Note */}
        <div className="px-5 py-2.5 bg-slate-950/60 border-b border-slate-800/80 flex items-center justify-between text-[11px] text-slate-400">
          <div className="flex items-center gap-2">
            <Info className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span>
              <strong>The 80% Capacity Rule:</strong> In commercial 70.7V and 100V distributed speaker lines, the combined transformer tap wattage of all speakers hooked to a single amp channel must never exceed 80% of rated amplifier power. The remaining 20% headroom protects against transformer core saturation, low-frequency impedance dips, long cable run insertion losses, and amplifier thermal tripping.
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0 ml-4 font-mono text-[10px]">
            <span className="text-slate-400">Safe Target:</span>
            <span className="text-amber-400 font-bold">≤ 80% Continuous Cap</span>
          </div>
        </div>

        {/* Zones List */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {zones.length === 0 ? (
            <div className="py-16 text-center text-slate-500 space-y-3">
              <div className="w-12 h-12 rounded-full bg-slate-800/60 border border-slate-700/60 mx-auto flex items-center justify-center text-slate-400">
                <Volume2 className="w-6 h-6 text-slate-400" />
              </div>
              <div className="text-sm font-semibold text-slate-300">
                No 70V / 100V amplifier speaker lines detected
              </div>
              <p className="text-xs text-slate-400 max-w-lg mx-auto leading-relaxed">
                Add a 70V amplifier (e.g. <em>Dynavector AmpDrive 4x600-70V</em>) and wire it to one or more 70V ceiling speakers using the <strong>Wire tool (W)</strong>. The Smart Tap Calculator will automatically trace the circuit and calculate safe transformer taps.
              </p>
            </div>
          ) : (
            zones.map((zone) => {
              const isExpanded = expandedZoneIds.has(zone.id);
              const maxSpeakerAllowed = Math.min(
                ...zone.speakers.map((s) => getSpeakerMaxTap(s.device, zone.voltageMode))
              );
              const standardTaps = zone.voltageMode === '100v' ? STANDARD_100V_TAPS : STANDARD_70V_TAPS;
              const availableTaps = standardTaps.filter((t) => t <= maxSpeakerAllowed);
              if (availableTaps.length === 0) {
                availableTaps.push(maxSpeakerAllowed);
              }
              const extraSimulated = simulatedSpeakers[zone.id] || 0;
              const simulatedTotalCount = zone.speakerCount + extraSimulated;

              // Calculate hypothetical load if simulated speakers are added at recommended tap
              const simulatedLoadWatts = zone.totalTapWatts + extraSimulated * zone.recommendedSmartTapWatts;
              const simulatedPct = Math.round((simulatedLoadWatts / zone.ampChannelRatedWatts) * 1000) / 10;

              return (
                <div
                  key={zone.id}
                  className={`rounded-xl border transition-all overflow-hidden ${
                    zone.isCriticalClip
                      ? 'bg-rose-950/25 border-rose-600/60 shadow-lg shadow-rose-950/20'
                      : zone.isOverloaded
                      ? 'bg-amber-950/25 border-amber-600/50 shadow-md shadow-amber-950/20'
                      : 'bg-slate-950/60 border-slate-800/90 shadow-sm'
                  }`}
                >
                  {/* Zone Header / Card Summary */}
                  <div className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="space-y-1.5 flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-slate-100 font-mono text-xs tracking-tight">
                          {zone.ampDeviceName}
                        </span>
                        <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-800 text-sky-400 border border-slate-700/80 font-medium">
                          {zone.ampPortName}
                        </span>
                        <span className="text-[10px] uppercase font-mono px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-amber-300 font-bold">
                          {zone.voltageMode.toUpperCase()} Line
                        </span>
                        <span className="text-[11px] text-slate-300 font-mono bg-slate-900/80 px-2 py-0.5 rounded border border-slate-800">
                          <strong>{zone.speakerCount}</strong> speaker{zone.speakerCount !== 1 ? 's' : ''} hooked together
                        </span>
                      </div>

                      <div className="text-slate-400 text-xs flex items-center gap-3 font-mono flex-wrap">
                        <span>
                          Amp Rating: <strong className="text-slate-100 font-bold">{zone.ampChannelRatedWatts}W</strong>
                        </span>
                        <span>•</span>
                        <span>
                          80% Safe Cap: <strong className="text-emerald-400 font-bold">{zone.maxSafeCapacityWatts}W</strong>
                        </span>
                        <span>•</span>
                        <span>
                          Combined Load:{' '}
                          <strong
                            className={
                              zone.isCriticalClip
                                ? 'text-rose-400 font-bold'
                                : zone.isOverloaded
                                ? 'text-amber-400 font-bold'
                                : 'text-emerald-300 font-bold'
                            }
                          >
                            {zone.totalTapWatts}W ({zone.loadPercentage}%)
                          </strong>
                        </span>
                        <span>•</span>
                        <span>
                          Headroom:{' '}
                          <strong
                            className={
                              zone.headroomWatts >= 0 ? 'text-emerald-400' : 'text-rose-400 font-bold'
                            }
                          >
                            {zone.headroomWatts >= 0 ? `${zone.headroomWatts}W Safe` : `${Math.abs(zone.headroomWatts)}W OVERLOAD`}
                          </strong>
                        </span>
                      </div>
                    </div>

                    {/* Actions & Headroom Gauge */}
                    <div className="flex items-center gap-2.5 shrink-0 flex-wrap">
                      <button
                        onClick={() => handleOptimizeZone(zone)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
                          zone.isOverloaded
                            ? 'bg-amber-600 hover:bg-amber-500 text-white shadow-md shadow-amber-600/20 animate-pulse'
                            : 'bg-sky-600/30 hover:bg-sky-600/50 text-sky-200 border border-sky-500/40'
                        }`}
                        title={`Automatically calculate & set taps to ${zone.recommendedSmartTapWatts}W so total load remains strictly under 80% capacity`}
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>Auto-Calculate ({zone.recommendedSmartTapWatts}W taps)</span>
                      </button>

                      {lockedSpeakerIds.size > 0 && (
                        <button
                          onClick={() => handleAutoBalanceMixedZone(zone)}
                          className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-purple-600/30 hover:bg-purple-600/50 text-purple-200 border border-purple-500/40 flex items-center gap-1.5 cursor-pointer"
                          title="Balance remaining unlocked speakers while keeping locked taps fixed"
                        >
                          <SlidersHorizontal className="w-3.5 h-3.5" />
                          <span>Balance Unlocked</span>
                        </button>
                      )}

                      <button
                        onClick={() => toggleZoneExpand(zone.id)}
                        className="p-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg border border-slate-700 transition-colors cursor-pointer"
                        title={isExpanded ? 'Collapse speaker list' : 'Expand individual speaker list'}
                      >
                        {isExpanded ? (
                          <ChevronUp className="w-4 h-4" />
                        ) : (
                          <ChevronDown className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Load Bar Visualization (with prominent 80% safe continuous capacity threshold marker) */}
                  <div className="px-4 pb-3">
                    <div className="flex items-center justify-between text-[10px] font-mono text-slate-400 mb-1.5">
                      <span>0W (0%)</span>
                      <span className="text-emerald-400 font-bold flex items-center gap-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 inline-block" />
                        80% Safe Limit: {zone.maxSafeCapacityWatts}W (20% Headroom)
                      </span>
                      <span className="text-slate-400">
                        100% Full Cap: {zone.ampChannelRatedWatts}W
                      </span>
                    </div>

                    <div className="relative h-3.5 bg-slate-950 rounded-full overflow-hidden border border-slate-800/90 shadow-inner">
                      {/* Safe region background: 0 to 80% */}
                      <div
                        className="absolute inset-y-0 left-0 bg-emerald-950/30"
                        style={{ width: '80%' }}
                      />
                      {/* Warning/Overload region background: 80% to 100% */}
                      <div
                        className="absolute inset-y-0 left-[80%] right-0 bg-rose-950/40"
                      />

                      {/* 80% Safe Threshold Vertical Marker line */}
                      <div
                        className="absolute top-0 bottom-0 w-0.5 bg-amber-400 z-10 shadow-xs"
                        style={{ left: '80%' }}
                        title="80% Continuous Capacity Threshold (NEC / AVIXA Limit)"
                      />

                      {/* Active Load Fill Bar */}
                      <div
                        className={`h-full transition-all duration-300 relative ${
                          zone.isCriticalClip
                            ? 'bg-rose-500 shadow-[0_0_12px_#f43f5e]'
                            : zone.isOverloaded
                            ? 'bg-amber-500 shadow-[0_0_10px_#f59e0b]'
                            : 'bg-emerald-500 shadow-[0_0_8px_#10b981]'
                        }`}
                        style={{
                          width: `${Math.min(100, zone.loadPercentage)}%`,
                        }}
                      />
                    </div>

                    <div className="flex items-center justify-between text-[10.5px] mt-1.5 text-slate-400 font-mono">
                      <span>
                        Headroom Available:{' '}
                        <strong
                          className={
                            zone.headroomWatts >= 0 ? 'text-emerald-400 font-semibold' : 'text-rose-400 font-bold'
                          }
                        >
                          {zone.headroomWatts >= 0
                            ? `${zone.headroomWatts}W (${zone.headroomPercentage}%) Remaining Safe Headroom`
                            : `${Math.abs(zone.headroomWatts)}W (${Math.round(zone.loadPercentage - 80)}%) OVER 80% LIMIT!`}
                        </strong>
                      </span>
                      <span className="flex items-center gap-2">
                        <span>Current: {zone.lineCurrentAmperes}A</span>
                        <span>•</span>
                        <span>Line Z: {zone.lineImpedanceOhms}Ω</span>
                        <span>•</span>
                        <span className="text-slate-300 font-semibold">{zone.recommendedWireGauge}</span>
                      </span>
                    </div>
                  </div>

                  {/* Quick Zone Uniform Tap Chips */}
                  <div className="px-4 py-2.5 border-t border-slate-800/80 bg-slate-950/40 flex items-center justify-between flex-wrap gap-2 text-xs">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[10px] text-slate-400 uppercase font-mono mr-1">
                        Apply Tap to All:
                      </span>
                      {availableTaps.map((tap) => {
                        const hypotheticalTotal = tap * zone.speakerCount;
                        const hypotheticalPct = Math.round((hypotheticalTotal / zone.ampChannelRatedWatts) * 100);
                        const isSafe = hypotheticalTotal <= zone.maxSafeCapacityWatts;
                        const isCurrentUniform = zone.allTapsUniform && zone.uniformTapWatts === tap;

                        return (
                          <button
                            key={tap}
                            onClick={() => handleSetZoneUniformTap(zone, tap)}
                            className={`px-2 py-0.5 rounded text-[11px] font-mono transition-colors flex items-center gap-1 cursor-pointer ${
                              isCurrentUniform
                                ? 'bg-sky-500/30 text-sky-200 border border-sky-400/60 font-bold shadow-xs'
                                : isSafe
                                ? 'bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-700/80'
                                : 'bg-rose-950/40 hover:bg-rose-900/50 text-rose-300 border border-rose-800/50'
                            }`}
                            title={`Set all ${zone.speakerCount} speakers to ${tap}W (${hypotheticalTotal}W combined load = ${hypotheticalPct}% of amp capacity)`}
                          >
                            <span>{tap}W</span>
                            {!isSafe && <span className="text-[9px]">⚠️</span>}
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex items-center gap-3">
                      <span className="text-[11px] font-mono text-emerald-400 font-medium">
                        Smart Tap Recommendation: <strong>{zone.recommendedSmartTapWatts}W</strong>
                      </span>
                      <span className="text-[10px] font-mono text-slate-500">
                        (Max {zone.maxSpeakersAtRecommendedTap} speakers supported at {zone.recommendedSmartTapWatts}W)
                      </span>
                    </div>
                  </div>

                  {/* Simulator Bar: Test Adding Speakers to this single amp channel */}
                  <div className="px-4 py-2 border-t border-slate-800/60 bg-slate-950/60 flex items-center justify-between flex-wrap gap-2 text-xs">
                    <div className="flex items-center gap-2 text-[11px] text-slate-400 font-mono">
                      <span>Simulate Circuit Expansion:</span>
                      <div className="flex items-center gap-1 bg-slate-900 px-1.5 py-0.5 rounded border border-slate-800">
                        <button
                          onClick={() =>
                            setSimulatedSpeakers((prev) => ({
                              ...prev,
                              [zone.id]: Math.max(0, (prev[zone.id] || 0) - 1),
                            }))
                          }
                          disabled={extraSimulated <= 0}
                          className="p-0.5 text-slate-400 hover:text-white disabled:opacity-30 rounded cursor-pointer"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="px-2 font-bold text-slate-200">
                          +{extraSimulated} speakers
                        </span>
                        <button
                          onClick={() =>
                            setSimulatedSpeakers((prev) => ({
                              ...prev,
                              [zone.id]: (prev[zone.id] || 0) + 1,
                            }))
                          }
                          className="p-0.5 text-slate-400 hover:text-white rounded cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>
                      {extraSimulated > 0 && (
                        <span className="text-[11px]">
                          → Projected total: {simulatedTotalCount} speakers = {simulatedLoadWatts}W ({simulatedPct}%)
                          {simulatedLoadWatts > zone.maxSafeCapacityWatts ? (
                            <span className="text-amber-400 ml-1 font-semibold">⚠️ Exceeds 80% Safe Limit!</span>
                          ) : (
                            <span className="text-emerald-400 ml-1 font-semibold">✓ Safe</span>
                          )}
                        </span>
                      )}
                    </div>

                    {extraSimulated > 0 && (
                      <button
                        onClick={() =>
                          setSimulatedSpeakers((prev) => ({ ...prev, [zone.id]: 0 }))
                        }
                        className="text-[10px] text-slate-500 hover:text-slate-300 font-mono underline cursor-pointer"
                      >
                        Reset simulation
                      </button>
                    )}
                  </div>

                  {/* Expanded Individual Speaker List */}
                  {isExpanded && (
                    <div className="p-4 border-t border-slate-800 bg-slate-950/90 space-y-2.5">
                      <div className="text-[11px] font-semibold text-slate-300 uppercase tracking-wider flex items-center justify-between">
                        <span>Individual Hooked Speakers ({zone.speakers.length})</span>
                        <span className="text-[10px] text-slate-400 font-normal font-mono">
                          Lock speaker to preserve its custom tap wattage during auto-balance
                        </span>
                      </div>

                      <div className="divide-y divide-slate-850/80 max-h-64 overflow-y-auto pr-1">
                        {zone.speakers.map((spk, idx) => {
                          const isLocked = lockedSpeakerIds.has(spk.device.id);

                          return (
                            <div
                              key={spk.device.id}
                              className="py-2 flex items-center justify-between text-xs hover:bg-slate-900/60 px-2 rounded-lg transition-colors"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span className="text-slate-500 font-mono text-[11px] w-6 shrink-0">
                                  #{idx + 1}
                                </span>
                                <div className="min-w-0">
                                  <div className="font-medium text-slate-200 truncate">
                                    {spk.device.customName || spk.device.productName || spk.device.model}
                                  </div>
                                  <div className="text-[10px] text-slate-400 font-mono flex items-center gap-2">
                                    <span>Model: {spk.device.model}</span>
                                    {spk.device.location && (
                                      <span className="text-amber-400">
                                        📍 {spk.device.location}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>

                              <div className="flex items-center gap-2.5 shrink-0">
                                <button
                                  onClick={() => toggleSpeakerLock(spk.device.id)}
                                  className={`p-1 rounded transition-colors cursor-pointer ${
                                    isLocked
                                      ? 'text-purple-300 bg-purple-950/60 border border-purple-800/60'
                                      : 'text-slate-500 hover:text-slate-300'
                                  }`}
                                  title={
                                    isLocked
                                      ? 'Locked: Auto-balance will not change this speaker tap'
                                      : 'Click to lock tap setting'
                                  }
                                >
                                  {isLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                                </button>

                                <div className="flex items-center gap-1.5">
                                  <label className="text-[10px] text-slate-400 font-mono">Tap:</label>
                                  <select
                                    value={spk.tapWatts}
                                    onChange={(e) =>
                                      handleUpdateSpeakerTap(spk.device.id, parseFloat(e.target.value))
                                    }
                                    className="bg-slate-900 text-slate-200 font-mono text-xs px-2.5 py-1 rounded-md border border-slate-700 focus:border-sky-500 cursor-pointer"
                                  >
                                    {getSpeakerAvailableTaps(spk.device, zone.voltageMode).map((t) => (
                                      <option key={t} value={t}>
                                        {t} Watts
                                      </option>
                                    ))}
                                  </select>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-slate-800 flex items-center justify-between text-xs text-slate-400 bg-slate-950/80">
          <div className="flex items-center gap-2">
            <Radio className="w-4 h-4 text-amber-400" />
            <span>
              {zones.length} constant-voltage line{zones.length !== 1 ? 's' : ''} monitored across project
            </span>
          </div>
          <button
            onClick={onClose}
            className="px-4 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-xs font-semibold cursor-pointer transition-colors"
          >
            Close Calculator
          </button>
        </div>
      </div>
    </div>
  );
};
