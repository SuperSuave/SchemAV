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
  Radio,
  MapPin,
} from 'lucide-react';
import {
  Alert,
  Button,
  Card,
  Chip,
  ToggleButton,
  ToggleButtonGroup,
} from '@heroui/react';
import { AppModal, AppSelect } from './ui/HeroHelpers';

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
  const [expandedZoneIds, setExpandedZoneIds] = useState<Set<string>>(new Set());
  const [filterScope, setFilterScope] = useState<'all' | 'current'>('all');
  const [lockedSpeakerIds, setLockedSpeakerIds] = useState<Set<string>>(new Set());
  const [simulatedSpeakers, setSimulatedSpeakers] = useState<{ [zoneId: string]: number }>({});
  const targetLoadRatio = MAX_SAFE_LOAD_RATIO;

  const targetSheets =
    filterScope === 'current' ? sheets.filter((s) => s.id === activeSheetId) : sheets;

  const allDevices = targetSheets.flatMap((s) => s.devices);
  const allCables = targetSheets.flatMap((s) => s.cables);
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
        sheets
          .find((s) => s.devices.some((d) => d.id === speakerId))
          ?.devices.map((d) => (d.id === speakerId ? updated : d)) || []
      );
    }
  };

  const handleOptimizeZone = (zone: ConstantVoltageZone) => {
    const optimizations = optimizeZoneTaps(zone, targetLoadRatio);
    optimizations.forEach(({ speakerId, newTapWatts }) => {
      handleUpdateSpeakerTap(speakerId, newTapWatts);
    });
  };

  const handleAutoBalanceMixedZone = (zone: ConstantVoltageZone) => {
    const optimizations = autoBalanceMixedTaps(zone, lockedSpeakerIds, targetLoadRatio);
    optimizations.forEach(({ speakerId, newTapWatts }) => {
      handleUpdateSpeakerTap(speakerId, newTapWatts);
    });
  };

  const handleSetZoneUniformTap = (zone: ConstantVoltageZone, tapWatts: number) => {
    zone.speakers.forEach((s) => {
      handleUpdateSpeakerTap(s.device.id, tapWatts);
    });
  };

  const handleOptimizeAllZones = () => {
    zones.forEach((zone) => {
      const optimizations = optimizeZoneTaps(zone, targetLoadRatio);
      optimizations.forEach(({ speakerId, newTapWatts }) => {
        handleUpdateSpeakerTap(speakerId, newTapWatts);
      });
    });
  };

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
    const link = document.createElement('a');
    link.setAttribute('href', encodeURI(csvContent));
    link.setAttribute(
      'download',
      `70V_Smart_Tap_Schedule_${new Date().toISOString().slice(0, 10)}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const totalOverloadedZones = zones.filter((z) => z.isOverloaded).length;
  const totalSpeakers = zones.reduce((acc, z) => acc + z.speakerCount, 0);
  const totalAmpCapacityWatts = zones.reduce((acc, z) => acc + z.ampChannelRatedWatts, 0);
  const totalConnectedLoadWatts = zones.reduce((acc, z) => acc + z.totalTapWatts, 0);

  return (
    <AppModal
      isOpen={isOpen}
      onClose={onClose}
      title={
        <span className="inline-flex items-center gap-2 flex-wrap">
          <span>70V / 100V Automatic Smart Tap Calculator</span>
          <Chip size="sm" color="success" variant="soft" className="text-[10px] font-mono h-5 px-2">
            80% Max Continuous Rule
          </Chip>
        </span>
      }
      subtitle="Calculates transformer taps off feeding amplifiers so combined speaker load never exceeds 80% capacity"
      icon={<Zap className="w-4 h-4 text-amber-400" />}
      maxWidthClass="max-w-5xl"
      bodyClassName="p-0 flex flex-col overflow-hidden"
      footer={
        <>
          <div className="flex items-center gap-2 text-xs text-muted">
            <Radio className="w-4 h-4 text-amber-400" />
            <span>
              {zones.length} constant-voltage line{zones.length !== 1 ? 's' : ''} monitored across
              project
            </span>
          </div>
          <Button size="sm" variant="secondary" onPress={onClose}>
            Close Calculator
          </Button>
        </>
      }
    >
      {/* Global Toolbar */}
      <div className="px-5 py-3 border-b border-border bg-background/50 flex flex-wrap items-center justify-between gap-3 text-xs shrink-0">
        <div className="flex items-center gap-3 flex-wrap">
          <ToggleButtonGroup
            aria-label="Zone Scope"
            selectionMode="single"
            disallowEmptySelection
            size="sm"
            selectedKeys={new Set([filterScope])}
            onSelectionChange={(keys) => {
              const first = Array.from(keys)[0];
              if (first) setFilterScope(first as 'all' | 'current');
            }}
            className="bg-background p-0.5 rounded-lg border border-border"
          >
            <ToggleButton
              id="all"
              className="h-7 px-3 text-[11px] rounded-md data-[selected]:bg-surface-tertiary data-[selected]:text-sky-300"
            >
              All Sheets ({sheets.length})
            </ToggleButton>
            <ToggleButton
              id="current"
              className="h-7 px-3 text-[11px] rounded-md data-[selected]:bg-surface-tertiary data-[selected]:text-sky-300"
            >
              Current Sheet
            </ToggleButton>
          </ToggleButtonGroup>

          <div className="flex items-center gap-2.5 text-muted text-[11px] font-mono tabular-nums">
            <span>
              Lines: <strong className="text-foreground">{zones.length}</strong>
            </span>
            <span>•</span>
            <span>
              Speakers: <strong className="text-foreground">{totalSpeakers}</strong>
            </span>
            <span>•</span>
            <span>
              Load: <strong className="text-foreground">{totalConnectedLoadWatts}W</strong> /{' '}
              {totalAmpCapacityWatts}W
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {totalOverloadedZones > 0 ? (
            <Chip size="sm" color="warning" variant="soft" className="text-[11px] h-7 px-2.5 gap-1">
              <AlertTriangle className="w-3.5 h-3.5 inline mr-1" />
              {totalOverloadedZones} line(s) &gt;80%
            </Chip>
          ) : zones.length > 0 ? (
            <Chip size="sm" color="success" variant="soft" className="text-[11px] h-7 px-2.5 gap-1">
              <CheckCircle2 className="w-3.5 h-3.5 inline mr-1" />
              All lines safe
            </Chip>
          ) : null}

          <Button
            size="sm"
            variant="secondary"
            isDisabled={zones.length === 0}
            onPress={handleExportCsv}
            className="gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export Schedule</span>
          </Button>

          <Button
            size="sm"
            variant="primary"
            isDisabled={zones.length === 0}
            onPress={handleOptimizeAllZones}
            className="gap-1.5"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Smart Optimize All</span>
          </Button>
        </div>
      </div>

      {/* 80% Rule Info Strip */}
      <div className="px-5 py-2.5 bg-background/70 border-b border-border flex items-center justify-between gap-4 text-[11px] text-muted shrink-0">
        <div className="flex items-center gap-2">
          <Info className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <span>
            <strong className="text-foreground">80% Capacity Rule (NEC / AVIXA):</strong> Combined
            transformer tap wattage on a 70V/100V amp channel must stay ≤80% of rated power to
            prevent core saturation and thermal tripping.
          </span>
        </div>
        <Chip size="sm" color="warning" variant="soft" className="font-mono text-[10px] shrink-0">
          ≤ 80% Cap
        </Chip>
      </div>

      {/* Zones List */}
      <div className="flex-1 overflow-y-auto p-5 space-y-4">
        {zones.length === 0 ? (
          <div className="py-16 text-center text-muted space-y-3">
            <div className="w-12 h-12 rounded-full bg-surface-secondary border border-border mx-auto flex items-center justify-center">
              <Volume2 className="w-6 h-6 text-muted" />
            </div>
            <div className="text-sm font-semibold text-foreground">
              No 70V / 100V amplifier speaker lines detected
            </div>
            <p className="text-xs text-muted max-w-lg mx-auto leading-relaxed">
              Add a 70V amplifier and wire it to 70V ceiling speakers using the{' '}
              <strong>Wire tool (W)</strong>. The Smart Tap Calculator automatically traces the
              circuit and calculates safe transformer taps.
            </p>
          </div>
        ) : (
          zones.map((zone) => {
            const isExpanded = expandedZoneIds.has(zone.id);
            const maxSpeakerAllowed = Math.min(
              ...zone.speakers.map((s) => getSpeakerMaxTap(s.device, zone.voltageMode))
            );
            const standardTaps =
              zone.voltageMode === '100v' ? STANDARD_100V_TAPS : STANDARD_70V_TAPS;
            const availableTaps = standardTaps.filter((t) => t <= maxSpeakerAllowed);
            if (availableTaps.length === 0) availableTaps.push(maxSpeakerAllowed);

            const extraSimulated = simulatedSpeakers[zone.id] || 0;
            const simulatedTotalCount = zone.speakerCount + extraSimulated;
            const simulatedLoadWatts =
              zone.totalTapWatts + extraSimulated * zone.recommendedSmartTapWatts;
            const simulatedPct =
              Math.round((simulatedLoadWatts / zone.ampChannelRatedWatts) * 1000) / 10;

            return (
              <Card
                key={zone.id}
                variant="secondary"
                className={`rounded-xl border overflow-hidden p-0 gap-0 shadow-none ${
                  zone.isCriticalClip
                    ? 'bg-rose-950/20 border-rose-500/60'
                    : zone.isOverloaded
                    ? 'bg-amber-950/20 border-amber-500/50'
                    : 'bg-background/70 border-border'
                }`}
              >
                {/* Zone Header */}
                <div className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="space-y-1.5 flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-foreground font-mono text-xs">
                        {zone.ampDeviceName}
                      </span>
                      <Chip size="sm" color="accent" variant="soft" className="text-[10px] font-mono h-5 px-2">
                        {zone.ampPortName}
                      </Chip>
                      <Chip size="sm" color="warning" variant="soft" className="text-[10px] font-mono uppercase h-5 px-2">
                        {zone.voltageMode.toUpperCase()} Line
                      </Chip>
                      <Chip size="sm" variant="soft" className="text-[10px] font-mono h-5 px-2 tabular-nums">
                        {zone.speakerCount} speaker{zone.speakerCount !== 1 ? 's' : ''}
                      </Chip>
                    </div>

                    <div className="text-muted text-xs flex items-center gap-2.5 font-mono flex-wrap tabular-nums">
                      <span>
                        Amp: <strong className="text-foreground">{zone.ampChannelRatedWatts}W</strong>
                      </span>
                      <span>•</span>
                      <span>
                        80% Cap:{' '}
                        <strong className="text-emerald-400">{zone.maxSafeCapacityWatts}W</strong>
                      </span>
                      <span>•</span>
                      <span>
                        Load:{' '}
                        <strong
                          className={
                            zone.isCriticalClip
                              ? 'text-rose-400'
                              : zone.isOverloaded
                              ? 'text-amber-400'
                              : 'text-emerald-300'
                          }
                        >
                          {zone.totalTapWatts}W ({zone.loadPercentage}%)
                        </strong>
                      </span>
                      <span>•</span>
                      <span>
                        Headroom:{' '}
                        <strong
                          className={zone.headroomWatts >= 0 ? 'text-emerald-400' : 'text-rose-400'}
                        >
                          {zone.headroomWatts >= 0
                            ? `${zone.headroomWatts}W Safe`
                            : `${Math.abs(zone.headroomWatts)}W OVERLOAD`}
                        </strong>
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    <Button
                      size="sm"
                      variant={zone.isOverloaded ? 'primary' : 'secondary'}
                      onPress={() => handleOptimizeZone(zone)}
                      className={`gap-1.5 ${
                        zone.isOverloaded
                          ? 'bg-amber-600 hover:bg-amber-500 text-white animate-pulse'
                          : 'text-sky-300 border border-accent/40'
                      }`}
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Auto-Calc ({zone.recommendedSmartTapWatts}W)</span>
                    </Button>

                    {lockedSpeakerIds.size > 0 && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onPress={() => handleAutoBalanceMixedZone(zone)}
                        className="gap-1.5 text-purple-300 border border-purple-500/40"
                      >
                        <SlidersHorizontal className="w-3.5 h-3.5" />
                        <span>Balance Unlocked</span>
                      </Button>
                    )}

                    <Button
                      isIconOnly
                      size="sm"
                      variant="secondary"
                      onPress={() => toggleZoneExpand(zone.id)}
                      aria-label={isExpanded ? 'Collapse speaker list' : 'Expand speaker list'}
                      className="h-8 w-8 min-w-8"
                    >
                      {isExpanded ? (
                        <ChevronUp className="w-4 h-4" />
                      ) : (
                        <ChevronDown className="w-4 h-4" />
                      )}
                    </Button>
                  </div>
                </div>

                {/* Load Bar Visualization */}
                <div className="px-4 pb-3">
                  <div className="flex items-center justify-between text-[10px] font-mono text-muted mb-1.5 tabular-nums">
                    <span>0W (0%)</span>
                    <span className="text-emerald-400 font-semibold flex items-center gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 inline-block" />
                      80% Safe Limit: {zone.maxSafeCapacityWatts}W
                    </span>
                    <span>100% Cap: {zone.ampChannelRatedWatts}W</span>
                  </div>

                  <div className="relative h-3 bg-background rounded-full overflow-hidden border border-border">
                    <div
                      className="absolute inset-y-0 left-0 bg-emerald-950/35"
                      style={{ width: '80%' }}
                    />
                    <div className="absolute inset-y-0 left-[80%] right-0 bg-rose-950/40" />
                    <div
                      className="absolute top-0 bottom-0 w-0.5 bg-amber-400 z-10"
                      style={{ left: '80%' }}
                    />
                    <div
                      className={`h-full transition-all duration-300 ${
                        zone.isCriticalClip
                          ? 'bg-rose-500'
                          : zone.isOverloaded
                          ? 'bg-amber-500'
                          : 'bg-emerald-500'
                      }`}
                      style={{ width: `${Math.min(100, zone.loadPercentage)}%` }}
                    />
                  </div>

                  <div className="flex items-center justify-between text-[10.5px] mt-1.5 text-muted font-mono tabular-nums flex-wrap gap-2">
                    <span>
                      Headroom:{' '}
                      <strong
                        className={zone.headroomWatts >= 0 ? 'text-emerald-400' : 'text-rose-400'}
                      >
                        {zone.headroomWatts >= 0
                          ? `${zone.headroomWatts}W (${zone.headroomPercentage}%) Remaining`
                          : `${Math.abs(zone.headroomWatts)}W OVER 80% LIMIT`}
                      </strong>
                    </span>
                    <span className="flex items-center gap-2">
                      <span>{zone.lineCurrentAmperes}A</span>
                      <span>•</span>
                      <span>{zone.lineImpedanceOhms}Ω</span>
                      <span>•</span>
                      <span className="text-foreground font-semibold">
                        {zone.recommendedWireGauge}
                      </span>
                    </span>
                  </div>
                </div>

                {/* Uniform Tap Quick Controls */}
                <div className="px-4 py-2.5 border-t border-separator bg-surface-secondary/40 flex items-center justify-between flex-wrap gap-2 text-xs">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[10px] text-muted uppercase font-mono mr-1">
                      Apply to All:
                    </span>
                    {availableTaps.map((tap) => {
                      const hypotheticalTotal = tap * zone.speakerCount;
                      const isSafe = hypotheticalTotal <= zone.maxSafeCapacityWatts;
                      const isCurrentUniform = zone.allTapsUniform && zone.uniformTapWatts === tap;

                      return (
                        <Button
                          key={tap}
                          size="sm"
                          variant={
                            isCurrentUniform ? 'primary' : isSafe ? 'secondary' : 'danger-soft'
                          }
                          onPress={() => handleSetZoneUniformTap(zone, tap)}
                          className="h-6 px-2 text-[11px] font-mono rounded-md min-w-0"
                        >
                          {tap}W{!isSafe ? ' !' : ''}
                        </Button>
                      );
                    })}
                  </div>

                  <div className="flex items-center gap-2.5 font-mono text-[11px]">
                    <span className="text-emerald-400">
                      Recommended: <strong>{zone.recommendedSmartTapWatts}W</strong>
                    </span>
                    <span className="text-muted text-[10px]">
                      (Max {zone.maxSpeakersAtRecommendedTap} spk)
                    </span>
                  </div>
                </div>

                {/* Circuit Expansion Simulator */}
                <div className="px-4 py-2 border-t border-separator bg-background/50 flex items-center justify-between flex-wrap gap-2 text-xs">
                  <div className="flex items-center gap-2 text-[11px] text-muted font-mono flex-wrap">
                    <span>Simulate Expansion:</span>
                    <div className="inline-flex items-center bg-surface rounded-md border border-border p-0.5">
                      <Button
                        isIconOnly
                        size="sm"
                        variant="ghost"
                        isDisabled={extraSimulated <= 0}
                        onPress={() =>
                          setSimulatedSpeakers((prev) => ({
                            ...prev,
                            [zone.id]: Math.max(0, (prev[zone.id] || 0) - 1),
                          }))
                        }
                        aria-label="Remove simulated speaker"
                        className="h-6 w-6 min-w-6"
                      >
                        <Minus className="w-3 h-3" />
                      </Button>
                      <span className="px-2 font-bold text-foreground flex items-center tabular-nums">
                        +{extraSimulated} spk
                      </span>
                      <Button
                        isIconOnly
                        size="sm"
                        variant="ghost"
                        onPress={() =>
                          setSimulatedSpeakers((prev) => ({
                            ...prev,
                            [zone.id]: (prev[zone.id] || 0) + 1,
                          }))
                        }
                        aria-label="Add simulated speaker"
                        className="h-6 w-6 min-w-6"
                      >
                        <Plus className="w-3 h-3" />
                      </Button>
                    </div>

                    {extraSimulated > 0 && (
                      <span className="tabular-nums">
                        → {simulatedTotalCount} spk = {simulatedLoadWatts}W ({simulatedPct}%){' '}
                        {simulatedLoadWatts > zone.maxSafeCapacityWatts ? (
                          <strong className="text-amber-400">Exceeds 80%</strong>
                        ) : (
                          <strong className="text-emerald-400">Safe</strong>
                        )}
                      </span>
                    )}
                  </div>

                  {extraSimulated > 0 && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onPress={() => setSimulatedSpeakers((prev) => ({ ...prev, [zone.id]: 0 }))}
                      className="h-6 px-2 text-[10px] font-mono text-muted"
                    >
                      Reset
                    </Button>
                  )}
                </div>

                {/* Expanded Individual Speaker List */}
                {isExpanded && (
                  <div className="p-4 border-t border-border bg-background/80 space-y-2.5">
                    <div className="text-[11px] font-semibold text-foreground uppercase tracking-wider flex items-center justify-between flex-wrap gap-2">
                      <span>Individual Hooked Speakers ({zone.speakers.length})</span>
                      <span className="text-[10px] text-muted font-normal font-mono">
                        Lock a speaker to keep its custom tap fixed during auto-balance
                      </span>
                    </div>

                    <div className="divide-y divide-separator max-h-64 overflow-y-auto pr-1">
                      {zone.speakers.map((spk, idx) => {
                        const isLocked = lockedSpeakerIds.has(spk.device.id);
                        const tapOpts = getSpeakerAvailableTaps(spk.device, zone.voltageMode).map(
                          (t) => ({ value: String(t), label: `${t} Watts` })
                        );

                        return (
                          <div
                            key={spk.device.id}
                            className="py-2 flex items-center justify-between text-xs hover:bg-surface-secondary/50 px-2 rounded-lg transition-colors gap-3"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span className="text-muted font-mono text-[11px] w-6 shrink-0 tabular-nums">
                                #{idx + 1}
                              </span>
                              <div className="min-w-0">
                                <div className="font-medium text-foreground truncate">
                                  {spk.device.customName ||
                                    spk.device.productName ||
                                    spk.device.model}
                                </div>
                                <div className="text-[10px] text-muted font-mono flex items-center gap-2">
                                  <span>Model: {spk.device.model}</span>
                                  {spk.device.location && (
                                    <span className="text-amber-400 inline-flex items-center gap-0.5">
                                      <MapPin className="w-2.5 h-2.5" />
                                      {spk.device.location}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <ToggleButton
                                isIconOnly
                                size="sm"
                                isSelected={isLocked}
                                onChange={() => toggleSpeakerLock(spk.device.id)}
                                aria-label={isLocked ? 'Unlock speaker tap' : 'Lock speaker tap'}
                                className="h-7 w-7 min-w-7 rounded-md data-[selected]:bg-purple-500/20 data-[selected]:text-purple-300"
                              >
                                {isLocked ? (
                                  <Lock className="w-3.5 h-3.5" />
                                ) : (
                                  <Unlock className="w-3.5 h-3.5" />
                                )}
                              </ToggleButton>

                              <div className="w-28">
                                <AppSelect
                                  ariaLabel={`Tap wattage for speaker ${idx + 1}`}
                                  value={String(spk.tapWatts)}
                                  onChange={(val) =>
                                    handleUpdateSpeakerTap(spk.device.id, parseFloat(val))
                                  }
                                  options={tapOpts}
                                  size="xs"
                                />
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </Card>
            );
          })
        )}
      </div>
    </AppModal>
  );
};
