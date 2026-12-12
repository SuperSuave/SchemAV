import { PlacedDevice, CableConnection, PortDefinition } from '../types/cad';

export const STANDARD_70V_TAPS = [0.5, 1.0, 1.87, 2.5, 3.75, 5.0, 7.5, 10.0, 15.0, 30.0, 60.0, 120.0];
export const STANDARD_100V_TAPS = [1.0, 2.0, 3.75, 5.0, 7.5, 10.0, 15.0, 20.0, 30.0, 60.0, 120.0];

// The NEC and AVIXA 20% Headroom / 80% Max Continuous Capacity Rule
// The total load must NEVER equal more than 80% capacity of the amplifier feeding it.
export const MAX_SAFE_LOAD_RATIO = 0.80;

export interface ConnectedSpeakerInfo {
  device: PlacedDevice;
  portId: string;
  tapWatts: number;
  voltageMode: '70v' | '100v';
  cableId?: string;
  isLocked?: boolean;
}

export interface ConstantVoltageZone {
  id: string; // e.g. "zone-dev-amp-70v-out-spk-12"
  ampDeviceId: string;
  ampDeviceName: string;
  ampModel: string;
  ampPortId: string;
  ampPortName: string;
  ampChannelRatedWatts: number;
  maxSafeCapacityWatts: number; // ampChannelRatedWatts * 0.80
  voltageMode: '70v' | '100v';
  speakerCount: number;
  speakers: ConnectedSpeakerInfo[];
  totalTapWatts: number;
  loadPercentage: number; // (totalTapWatts / ampChannelRatedWatts) * 100
  isOverloaded: boolean; // totalTapWatts > maxSafeCapacityWatts (i.e. > 80%)
  isCriticalClip: boolean; // totalTapWatts > ampChannelRatedWatts (i.e. > 100%)
  headroomWatts: number; // maxSafeCapacityWatts - totalTapWatts
  headroomPercentage: number; // 100 - loadPercentage
  recommendedSmartTapWatts: number; // Maximum standard tap wattage where (tap * speakerCount) <= maxSafeCapacityWatts
  maxSpeakersAtRecommendedTap: number; // Math.floor(maxSafeCapacityWatts / recommendedSmartTapWatts)
  allTapsUniform: boolean;
  uniformTapWatts?: number;
  // Electrical engineering specifications
  lineCurrentAmperes: number; // P / V
  lineImpedanceOhms: number; // V^2 / P
  recommendedWireGauge: string; // Recommended minimum gauge based on total current
}

/**
 * Determines the rated power output for a 70V/100V amplifier output channel.
 */
export function getAmpChannelRatedWatts(dev: PlacedDevice, port: PortDefinition): number {
  if (port.amplifierRatedPowerWatts && port.amplifierRatedPowerWatts > 0) {
    return port.amplifierRatedPowerWatts;
  }
  if (dev.amplifierChannelWatts && dev.amplifierChannelWatts > 0) {
    return dev.amplifierChannelWatts;
  }

  // Check explicit wattage stated in port name or description (e.g. "SPK 70V OUT (70W)")
  const portText = `${port.name} ${port.description || ''}`;
  const portWattMatch = portText.match(/(\d+)\s*w\b/i);
  if (portWattMatch) {
    const parsed = parseInt(portWattMatch[1], 10);
    if (parsed > 0) return parsed;
  }

  // Model & notes heuristic inference
  const lowerModel = `${dev.model} ${dev.productName || ''} ${dev.modelNumber || ''} ${dev.notes || ''}`.toLowerCase();
  if (lowerModel.includes('4x600') || lowerModel.includes('600w') || lowerModel.includes('600-70v')) {
    return 600;
  }
  if (lowerModel.includes('4x300') || lowerModel.includes('300w') || lowerModel.includes('300-70v')) {
    return 300;
  }
  if (lowerModel.includes('2x500') || lowerModel.includes('500w')) {
    return 500;
  }
  if (lowerModel.includes('2x250') || lowerModel.includes('250w')) {
    return 250;
  }
  if (lowerModel.includes('120w') || lowerModel.includes('120-70v')) {
    return 120;
  }
  if (lowerModel.includes('70w') || lowerModel.includes('ma 70') || lowerModel.includes('medialink')) {
    return 70;
  }
  if (lowerModel.includes('60w')) {
    return 60;
  }

  // Default professional commercial 70V/100V amp channel rating
  return 300;
}

/**
 * Checks whether a device is an audio speaker.
 * Speakers are never amplifiers, even if they feature loop-through ports.
 */
export function isSpeakerDevice(dev: PlacedDevice): boolean {
  if (dev.category === 'speaker') return true;
  const name = `${dev.modelNumber || ''} ${dev.model || ''} ${dev.productName || ''} ${dev.templateId || ''}`.toLowerCase();
  if (name.includes('speaker') || name.includes('sonic-70v') || name.includes('ceiling-speaker')) {
    return true;
  }
  return dev.inputs.some(
    (p) => p.signalCategory === 'audio-speaker' || p.voltageOrLevel === 'speaker-70v'
  );
}

/**
 * Checks whether a device is an amplifier feeding 70V/100V speaker lines.
 * Strictly excludes speakers to prevent speakers with loop-thru from acting as amps.
 */
export function isAmplifierDevice(dev: PlacedDevice): boolean {
  if (isSpeakerDevice(dev)) return false;
  return (
    dev.category === 'amplifier' ||
    dev.outputs.some((p) => is70vSpeakerPort(p))
  );
}

/**
 * Checks whether a port is a 70V/100V speaker level port.
 */
export function is70vSpeakerPort(port: PortDefinition): boolean {
  return (
    port.signalCategory === 'audio-speaker' &&
    (port.voltageOrLevel === 'speaker-70v' ||
      port.name.toLowerCase().includes('70v') ||
      port.name.toLowerCase().includes('100v'))
  );
}

/**
 * Retrieves the available transformer tap options for a speaker.
 * For SONIC-70V-PAIR, the physical taps are [0.5, 1.0, 1.87, 3.75, 7.5] (max 7.5W).
 */
export function getSpeakerAvailableTaps(
  dev: PlacedDevice,
  voltageMode: '70v' | '100v' = '70v'
): number[] {
  if (dev.availableTaps && dev.availableTaps.length > 0) {
    return [...dev.availableTaps].sort((a, b) => a - b);
  }

  const text = `${dev.modelNumber || ''} ${dev.model || ''} ${dev.productName || ''} ${dev.templateId || ''} ${dev.notes || ''}`.toLowerCase();
  if (text.includes('sonic-70v') || text.includes('7.5w') || text.includes('pendant') || text.includes('ceiling')) {
    return [0.5, 1.0, 1.87, 3.75, 7.5];
  }
  if (text.includes('15w')) {
    return [0.9, 1.87, 3.75, 7.5, 15.0];
  }
  if (text.includes('16w')) {
    return [2.0, 4.0, 8.0, 16.0];
  }
  if (text.includes('30w')) {
    return [1.87, 3.75, 7.5, 15.0, 30.0];
  }
  if (text.includes('60w')) {
    return [3.75, 7.5, 15.0, 30.0, 60.0];
  }

  // Safe standard commercial ceiling speaker taps (never 120W)
  return voltageMode === '100v' ? [1.87, 3.75, 7.5, 15.0, 30.0] : [0.5, 1.0, 1.87, 3.75, 7.5, 15.0, 30.0];
}

/**
 * Gets the maximum rated transformer tap wattage for a speaker.
 */
export function getSpeakerMaxTap(
  dev: PlacedDevice,
  voltageMode: '70v' | '100v' = '70v'
): number {
  const taps = getSpeakerAvailableTaps(dev, voltageMode);
  return taps[taps.length - 1];
}

/**
 * Gets the active transformer tap wattage for a speaker device.
 * Enforces that a speaker's tap NEVER exceeds its available options / max tap.
 */
export function getSpeakerTapWatts(dev: PlacedDevice): number {
  const mode = dev.speakerVoltageMode || '70v';
  const available = getSpeakerAvailableTaps(dev, mode);
  const maxTap = available[available.length - 1];

  if (typeof dev.speakerTapWatts === 'number' && dev.speakerTapWatts > 0) {
    const clamped = Math.min(dev.speakerTapWatts, maxTap);
    const matched = available.find((t) => Math.abs(t - clamped) < 0.05);
    return matched ?? clamped;
  }

  // Default to highest safe tap available on this speaker (e.g. 7.5W on SONIC-70V-PAIR)
  return maxTap;
}

/**
 * Recommends minimum American Wire Gauge (AWG) based on circuit current.
 */
function getRecommendedWireGauge(currentAmps: number): string {
  if (currentAmps > 10) return '12 AWG (Heavy Line Run)';
  if (currentAmps > 5) return '14 AWG Commercial Plenum';
  if (currentAmps > 2.5) return '16 AWG Commercial Class 2';
  return '18 AWG Commercial Class 2';
}

/**
 * Finds all 70V/100V constant-voltage circuits / zones in the current project,
 * grouping all speakers connected to each amplifier output channel together.
 */
export function findConstantVoltageZones(
  devices: PlacedDevice[],
  cables: CableConnection[]
): ConstantVoltageZone[] {
  const zones: ConstantVoltageZone[] = [];
  const processedAmpPorts = new Set<string>();

  // 1. Identify all amplifier 70V/100V output ports
  devices.forEach((dev) => {
    if (!isAmplifierDevice(dev)) return;

    dev.outputs.forEach((port) => {
      const is70vOut =
        port.direction === 'output' &&
        (is70vSpeakerPort(port) || (port.signalCategory === 'audio-speaker' && dev.category === 'amplifier'));

      if (!is70vOut) return;

      const portKey = `${dev.id}:${port.id}`;
      if (processedAmpPorts.has(portKey)) return;
      processedAmpPorts.add(portKey);

      // 2. Trace all speakers hooked up to this amplifier channel
      // BFS traversal from amplifier output through cables (supporting daisy-chain loop-thru, wireless routes, and star home runs)
      const connectedSpeakers: ConnectedSpeakerInfo[] = [];
      const visitedDevIds = new Set<string>([dev.id]);
      const visitedCableIds = new Set<string>();
      const queue: { currentDevId: string; currentPortId?: string }[] = [
        { currentDevId: dev.id, currentPortId: port.id },
      ];

      while (queue.length > 0) {
        const { currentDevId, currentPortId } = queue.shift()!;

        // Find cables originating from or connecting through this device/port
        const matchingCables = cables.filter((c) => {
          if (visitedCableIds.has(c.id)) return false;

          // Match audio-speaker cables OR wireless routes carrying audio/speaker signals
          const isEligibleCable =
            c.signalCategory === 'audio-speaker' ||
            c.signalCategory === 'audio-line' ||
            c.lineStyle === 'wireless' ||
            c.cableType?.toLowerCase().includes('wireless');

          if (!isEligibleCable) return false;

          // From the initial amplifier, match the specific output port (either direction)
          if (currentDevId === dev.id && currentPortId) {
            return (
              (c.fromDeviceId === currentDevId && c.fromPortId === currentPortId) ||
              (c.toDeviceId === currentDevId && c.toPortId === currentPortId)
            );
          }

          // From a speaker or intermediate node, match connections from/to it
          return c.fromDeviceId === currentDevId || c.toDeviceId === currentDevId;
        });

        for (const cable of matchingCables) {
          visitedCableIds.add(cable.id);

          const targetDevId =
            cable.fromDeviceId === currentDevId ? cable.toDeviceId : cable.fromDeviceId;
          const targetPortId =
            cable.fromDeviceId === currentDevId ? cable.toPortId : cable.fromPortId;

          if (visitedDevIds.has(targetDevId)) continue;
          visitedDevIds.add(targetDevId);

          const targetDev = devices.find((d) => d.id === targetDevId);
          if (!targetDev) continue;

          if (isSpeakerDevice(targetDev)) {
            connectedSpeakers.push({
              device: targetDev,
              portId: targetPortId,
              tapWatts: getSpeakerTapWatts(targetDev),
              voltageMode: targetDev.speakerVoltageMode || '70v',
              cableId: cable.id,
            });

            // Enqueue speaker to follow any daisy-chain / loop-thru connections
            queue.push({ currentDevId: targetDev.id });
          } else if (targetDev.category !== 'amplifier') {
            // Intermediate pass-through device (e.g. Wireless Transmitter / Receiver pair, audio distribution)
            queue.push({ currentDevId: targetDev.id });
          }
        }
      }

      // If at least one speaker is connected to this amp channel:
      if (connectedSpeakers.length > 0) {
        const ampRatedWatts = getAmpChannelRatedWatts(dev, port);
        // Load should never equal more than 80% capacity of the amplifier feeding it
        const maxSafeCapacityWatts = Math.round(ampRatedWatts * MAX_SAFE_LOAD_RATIO);
        const totalTapWatts = connectedSpeakers.reduce((acc, s) => acc + s.tapWatts, 0);
        const loadPercentage = Math.round((totalTapWatts / ampRatedWatts) * 1000) / 10;
        const isOverloaded = totalTapWatts > maxSafeCapacityWatts; // > 80% capacity
        const isCriticalClip = totalTapWatts > ampRatedWatts; // > 100% capacity
        const headroomWatts = Math.round((maxSafeCapacityWatts - totalTapWatts) * 10) / 10;
        const headroomPercentage = Math.max(0, Math.round((100 - loadPercentage) * 10) / 10);

        // Determine smart optimal tap for this speaker cluster so total load <= 80%
        // Enforce that tap NEVER exceeds the physical speaker's available taps (e.g. 7.5W max for SONIC-70V-PAIR)!
        const count = connectedSpeakers.length;
        const voltageMode =
          connectedSpeakers[0]?.voltageMode ||
          (port.name.toLowerCase().includes('100v') ? '100v' : '70v');

        const maxSpeakerAllowedTap = Math.min(
          ...connectedSpeakers.map((s) => getSpeakerMaxTap(s.device, voltageMode))
        );

        const standardCandidates = voltageMode === '100v' ? STANDARD_100V_TAPS : STANDARD_70V_TAPS;
        const tapCandidates = standardCandidates.filter((t) => t <= maxSpeakerAllowedTap);
        if (tapCandidates.length === 0) {
          tapCandidates.push(maxSpeakerAllowedTap);
        }

        // Find the maximum standard tap wattage such that (tap * count) <= maxSafeCapacityWatts
        let bestTap = tapCandidates[0];
        for (const t of tapCandidates) {
          if (t * count <= maxSafeCapacityWatts) {
            bestTap = t;
          } else {
            break;
          }
        }
        bestTap = Math.min(bestTap, maxSpeakerAllowedTap);

        // Maximum speakers this amp channel can support if all are set to bestTap
        const maxSpeakersAtRecommendedTap = bestTap > 0 ? Math.floor(maxSafeCapacityWatts / bestTap) : 0;

        // Check if all speaker taps are currently uniform
        const firstTap = connectedSpeakers[0]?.tapWatts;
        const allUniform = connectedSpeakers.every((s) => s.tapWatts === firstTap);

        // Electrical calculations
        const nominalVoltage = voltageMode === '100v' ? 100.0 : 70.7;
        const lineCurrentAmperes = totalTapWatts > 0 ? Math.round((totalTapWatts / nominalVoltage) * 100) / 100 : 0;
        const lineImpedanceOhms = totalTapWatts > 0 ? Math.round((Math.pow(nominalVoltage, 2) / totalTapWatts) * 10) / 10 : 9999;
        const recommendedWireGauge = getRecommendedWireGauge(lineCurrentAmperes);

        zones.push({
          id: `zone-${dev.id}-${port.id}`,
          ampDeviceId: dev.id,
          ampDeviceName: dev.customName || dev.productName || dev.model,
          ampModel: dev.model,
          ampPortId: port.id,
          ampPortName: port.name,
          ampChannelRatedWatts: ampRatedWatts,
          maxSafeCapacityWatts,
          voltageMode,
          speakerCount: count,
          speakers: connectedSpeakers,
          totalTapWatts,
          loadPercentage,
          isOverloaded,
          isCriticalClip,
          headroomWatts,
          headroomPercentage,
          recommendedSmartTapWatts: bestTap,
          maxSpeakersAtRecommendedTap,
          allTapsUniform: allUniform,
          uniformTapWatts: allUniform ? firstTap : undefined,
          lineCurrentAmperes,
          lineImpedanceOhms,
          recommendedWireGauge,
        });
      }
    });
  });

  return zones;
}

/**
 * Finds the specific 70V/100V zone for a given speaker device.
 */
export function findZoneForSpeaker(
  speakerDeviceId: string,
  devices: PlacedDevice[],
  cables: CableConnection[]
): ConstantVoltageZone | null {
  const zones = findConstantVoltageZones(devices, cables);
  return zones.find((z) => z.speakers.some((s) => s.device.id === speakerDeviceId)) || null;
}

/**
 * Finds the specific 70V/100V zone(s) fed by a given amplifier device.
 */
export function findZonesForAmplifier(
  ampDeviceId: string,
  devices: PlacedDevice[],
  cables: CableConnection[]
): ConstantVoltageZone[] {
  const zones = findConstantVoltageZones(devices, cables);
  return zones.filter((z) => z.ampDeviceId === ampDeviceId);
}

/**
 * Calculates optimized tap settings for all speakers on a zone so the total
 * load never equals more than 80% of the feeding amplifier's capacity.
 * Strictly respects each physical speaker's available taps (e.g. 7.5W max for SONIC-70V-PAIR).
 */
export function optimizeZoneTaps(
  zone: ConstantVoltageZone,
  targetRatio: number = MAX_SAFE_LOAD_RATIO
): { speakerId: string; newTapWatts: number }[] {
  const safeCapWatts = zone.ampChannelRatedWatts * targetRatio;
  const count = zone.speakerCount;

  // Max tap allowed across all speakers in this zone
  const maxAllowedTap = Math.min(
    ...zone.speakers.map((s) => getSpeakerMaxTap(s.device, zone.voltageMode))
  );

  const standardCandidates = (zone.voltageMode === '100v' ? STANDARD_100V_TAPS : STANDARD_70V_TAPS)
    .filter((t) => t <= maxAllowedTap);
  if (standardCandidates.length === 0) {
    standardCandidates.push(maxAllowedTap);
  }

  // Find highest standard tap where tap * count <= safeCapWatts
  let bestUniformTap = standardCandidates[0];
  for (const t of standardCandidates) {
    if (t * count <= safeCapWatts) {
      bestUniformTap = t;
    } else {
      break;
    }
  }

  // Map per speaker, picking closest available tap <= bestUniformTap on that specific speaker
  return zone.speakers.map((s) => {
    const spkTaps = getSpeakerAvailableTaps(s.device, zone.voltageMode);
    const validSpkTaps = spkTaps.filter((t) => t <= bestUniformTap);
    const chosenTap = validSpkTaps.length > 0 ? validSpkTaps[validSpkTaps.length - 1] : spkTaps[0];
    return {
      speakerId: s.device.id,
      newTapWatts: chosenTap,
    };
  });
}

/**
 * Auto-balances mixed / customized taps:
 * Given a set of locked speakers whose taps cannot be changed,
 * calculates the maximum safe tap for all unlocked speakers so total load <= 80% capacity.
 * Strictly respects each physical speaker's available taps.
 */
export function autoBalanceMixedTaps(
  zone: ConstantVoltageZone,
  lockedSpeakerIds: Set<string>,
  targetRatio: number = MAX_SAFE_LOAD_RATIO
): { speakerId: string; newTapWatts: number }[] {
  const safeCapWatts = zone.ampChannelRatedWatts * targetRatio;
  
  // Sum locked load
  let lockedLoad = 0;
  const unlockedSpeakers: ConnectedSpeakerInfo[] = [];

  zone.speakers.forEach((s) => {
    if (lockedSpeakerIds.has(s.device.id)) {
      lockedLoad += s.tapWatts;
    } else {
      unlockedSpeakers.push(s);
    }
  });

  if (unlockedSpeakers.length === 0) {
    return [];
  }

  const remainingBudget = Math.max(0, safeCapWatts - lockedLoad);
  const maxAllowedTap = Math.min(
    ...unlockedSpeakers.map((s) => getSpeakerMaxTap(s.device, zone.voltageMode))
  );

  const standardCandidates = (zone.voltageMode === '100v' ? STANDARD_100V_TAPS : STANDARD_70V_TAPS)
    .filter((t) => t <= maxAllowedTap);
  if (standardCandidates.length === 0) {
    standardCandidates.push(maxAllowedTap);
  }

  let bestTap = standardCandidates[0];
  for (const t of standardCandidates) {
    if (t * unlockedSpeakers.length <= remainingBudget) {
      bestTap = t;
    } else {
      break;
    }
  }

  return unlockedSpeakers.map((s) => {
    const spkTaps = getSpeakerAvailableTaps(s.device, zone.voltageMode);
    const validSpkTaps = spkTaps.filter((t) => t <= bestTap);
    const chosenTap = validSpkTaps.length > 0 ? validSpkTaps[validSpkTaps.length - 1] : spkTaps[0];
    return {
      speakerId: s.device.id,
      newTapWatts: chosenTap,
    };
  });
}
