import {
  CableConnection,
  DeviceTemplate,
  EuroblockDisplayMode,
  LocationGroup,
  PlacedDevice,
  PortDefinition,
  SignalCategory,
} from '../types/cad';
import {
  calculateDeviceHeight,
  calculateRequiredHorizontalGap,
  getDeviceLayout,
  GRID_SIZE,
} from './cadLayout';
import { generateSmartCableTag } from './cableLabeling';
import {
  findConstantVoltageZones,
  getAmpChannelRatedWatts,
  getSpeakerAvailableTaps,
  is70vSpeakerPort,
  isAmplifierDevice,
  isSpeakerDevice,
  MAX_SAFE_LOAD_RATIO,
} from './constantVoltage';
import {
  findBestEnclosingZone,
  mergeLocationWithRackSuffix,
} from './locationGroups';
import { isPowerPort } from './validation';

export type SpeakerBatchLayoutMode = 'balanced-columns' | 'single-column' | 'single-row';
export type SpeakerAmpFeedMode = 'amp-direct' | 'tail-of-chain';

export interface SpeakerBatchConfig {
  count: number;
  layoutMode: SpeakerBatchLayoutMode;
  maxPerColumn: number;
  labelPrefix: string;
  startNumber: number;
  locationOverride: string;
  daisyChain: boolean;
  wireToAmp: boolean;
  ampDeviceId: string;
  ampPortId: string;
  ampFeedMode: SpeakerAmpFeedMode;
  speakerTapWatts: number;
}

export interface ResolvedSpeakerPorts {
  inputPort: PortDefinition | null;
  loopOutPort: PortDefinition | null;
  supportsDaisyChain: boolean;
}

export interface AmpTailSpeakerInfo {
  device: PlacedDevice;
  loopOutPort: PortDefinition;
}

export interface CompatibleAmpChannel {
  ampDevice: PlacedDevice;
  ampDisplayName: string;
  port: PortDefinition;
  ratedWatts: number;
  maxSafeWatts: number;
  voltageMode: '70v' | '100v';
  existingSpeakerCount: number;
  existingLoadWatts: number;
  tailSpeaker: AmpTailSpeakerInfo | null;
}

export interface CompatibleAmplifierOption {
  device: PlacedDevice;
  displayName: string;
  channels: CompatibleAmpChannel[];
}

export interface GridCellPlacement {
  index: number;
  col: number;
  row: number;
}

export interface BalancedGridResult {
  columns: number;
  maxRows: number;
  columnSizes: number[];
  cells: GridCellPlacement[];
}

export interface ChannelLoadPreview {
  ratedWatts: number;
  maxSafeWatts: number;
  existingSpeakerCount: number;
  existingLoadWatts: number;
  newSpeakerCount: number;
  newBatchWatts: number;
  combinedSpeakerCount: number;
  combinedLoadWatts: number;
  loadPercentage: number;
  headroomWatts: number;
  status: 'safe' | 'near-limit' | 'overload' | 'clip';
  recommendedSafeTap: number | null;
  voltageMode: '70v' | '100v';
}

export interface SpeakerBatchPlacementResult {
  devices: PlacedDevice[];
  cables: CableConnection[];
  cableTags: string[];
  grid: BalancedGridResult;
}

export const SPEAKER_BATCH_MIN_COUNT = 2;
export const SPEAKER_BATCH_MAX_COUNT = 32;
export const SPEAKER_BATCH_VERTICAL_GAP = 40; // 2 CAD grid squares for crisp vertical jumper routing
export const SPEAKER_BATCH_HORIZONTAL_GAP = 260; // Snapped 20px CAD corridor matching cadLayout.ts

function snapToGrid(value: number): number {
  return Math.round(value / GRID_SIZE) * GRID_SIZE;
}

function roundTenth(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * Checks whether a library DeviceTemplate represents a loudspeaker.
 */
export function isSpeakerTemplate(template: DeviceTemplate): boolean {
  if (template.category === 'speaker') return true;
  const text = `${template.id || ''} ${template.modelNumber || ''} ${template.model || ''} ${template.productName || ''}`.toLowerCase();
  if (
    text.includes('speaker') ||
    text.includes('sonic-70v') ||
    text.includes('ceiling-speaker') ||
    text.includes('loudspeaker')
  ) {
    return true;
  }
  return template.inputs.some(
    (p) => p.signalCategory === 'audio-speaker' || p.voltageOrLevel === 'speaker-70v'
  );
}

/**
 * Resolves the speaker's audio input port and optional loop-through output port.
 */
export function resolveSpeakerPorts(
  deviceOrTemplate: Pick<DeviceTemplate, 'inputs' | 'outputs'>
): ResolvedSpeakerPorts {
  const inputPort =
    deviceOrTemplate.inputs.find(
      (p) => p.signalCategory === 'audio-speaker' || p.voltageOrLevel === 'speaker-70v'
    ) ||
    deviceOrTemplate.inputs.find((p) => !isPowerPort(p)) ||
    null;

  const loopOutPort =
    deviceOrTemplate.outputs.find(
      (p) =>
        p.signalCategory === 'audio-speaker' ||
        p.voltageOrLevel === 'speaker-70v' ||
        (p.signalCategory === 'audio-line' && /loop|thru|through|chain/i.test(p.name))
    ) || null;

  return {
    inputPort,
    loopOutPort,
    supportsDaisyChain: Boolean(inputPort && loopOutPort),
  };
}

/**
 * Computes available transformer tap wattages for a speaker template.
 */
export function getTemplateAvailableTaps(
  template: DeviceTemplate,
  voltageMode: '70v' | '100v' = template.speakerVoltageMode || '70v'
): number[] {
  const pseudoDevice: PlacedDevice = {
    id: 'preview-speaker',
    templateId: template.id,
    model: template.model,
    productName: template.productName,
    modelNumber: template.modelNumber,
    manufacturer: template.manufacturer,
    category: template.category,
    x: 0,
    y: 0,
    width: template.width || 260,
    height: template.height || 120,
    inputs: template.inputs,
    outputs: template.outputs,
    speakerTapWatts: template.speakerTapWatts,
    speakerVoltageMode: voltageMode,
    availableTaps: template.availableTaps,
    notes: template.notes,
  };
  return getSpeakerAvailableTaps(pseudoDevice, voltageMode);
}

/**
 * Lists all compatible amplifiers and their speaker output channels on the active sheet,
 * enriched with existing connected load and open daisy-chain tail speaker info.
 */
export function getCompatibleAmplifiers(
  devices: PlacedDevice[],
  cables: CableConnection[]
): CompatibleAmplifierOption[] {
  const zones = findConstantVoltageZones(devices, cables);
  const zoneByKey = new Map(zones.map((z) => [`${z.ampDeviceId}:${z.ampPortId}`, z]));
  const options: CompatibleAmplifierOption[] = [];

  for (const dev of devices) {
    if (!isAmplifierDevice(dev)) continue;

    const speakerOutputs = dev.outputs.filter(
      (p) =>
        p.direction === 'output' &&
        (is70vSpeakerPort(p) || (p.signalCategory === 'audio-speaker' && dev.category === 'amplifier'))
    );

    if (speakerOutputs.length === 0) continue;

    const ampDisplayName = dev.customName || dev.deviceTag || dev.productName || dev.model;
    const channels: CompatibleAmpChannel[] = speakerOutputs.map((port) => {
      const ratedWatts = getAmpChannelRatedWatts(dev, port);
      const maxSafeWatts = Math.round(ratedWatts * MAX_SAFE_LOAD_RATIO);
      const zone = zoneByKey.get(`${dev.id}:${port.id}`);
      const voltageMode: '70v' | '100v' =
        zone?.voltageMode || (port.name.toLowerCase().includes('100v') ? '100v' : '70v');

      let tailSpeaker: AmpTailSpeakerInfo | null = null;
      if (zone && zone.speakers.length > 0) {
        // Prefer the last speaker in the BFS chain that still has an unwired loop-thru output port
        for (let i = zone.speakers.length - 1; i >= 0; i--) {
          const spk = zone.speakers[i].device;
          const { loopOutPort } = resolveSpeakerPorts(spk);
          if (!loopOutPort) continue;
          const isLoopUsed = cables.some(
            (c) =>
              (c.fromDeviceId === spk.id && c.fromPortId === loopOutPort.id) ||
              (c.toDeviceId === spk.id && c.toPortId === loopOutPort.id)
          );
          if (!isLoopUsed) {
            tailSpeaker = { device: spk, loopOutPort };
            break;
          }
        }
      }

      return {
        ampDevice: dev,
        ampDisplayName,
        port,
        ratedWatts,
        maxSafeWatts,
        voltageMode,
        existingSpeakerCount: zone?.speakerCount || 0,
        existingLoadWatts: roundTenth(zone?.totalTapWatts || 0),
        tailSpeaker,
      };
    });

    options.push({
      device: dev,
      displayName: ampDisplayName,
      channels,
    });
  }

  return options;
}

/**
 * Computes balanced vertical-first columns (or single column / single row).
 * In `balanced-columns` mode, stacks vertically up to `maxPerColumn`, then splits evenly
 * across equal-height columns (e.g. 6 -> 3+3, 8 -> 4+4, 9 -> 3+3+3, 12 -> 4+4+4).
 */
export function computeBalancedGrid(
  rawCount: number,
  layoutMode: SpeakerBatchLayoutMode = 'balanced-columns',
  rawMaxPerColumn: number = 4
): BalancedGridResult {
  const count = Math.max(SPEAKER_BATCH_MIN_COUNT, Math.min(SPEAKER_BATCH_MAX_COUNT, Math.round(rawCount)));
  const maxPerColumn = Math.max(2, Math.min(8, Math.round(rawMaxPerColumn)));

  let columnSizes: number[];

  if (layoutMode === 'single-column') {
    columnSizes = [count];
  } else if (layoutMode === 'single-row') {
    columnSizes = Array.from({ length: count }, () => 1);
  } else {
    const columns = Math.max(1, Math.ceil(count / maxPerColumn));
    const baseRows = Math.floor(count / columns);
    const remainder = count % columns;
    columnSizes = Array.from({ length: columns }, (_, c) => baseRows + (c < remainder ? 1 : 0));
  }

  const cells: GridCellPlacement[] = [];
  let index = 0;
  for (let col = 0; col < columnSizes.length; col++) {
    for (let row = 0; row < columnSizes[col]; row++) {
      cells.push({ index, col, row });
      index++;
    }
  }

  return {
    columns: columnSizes.length,
    maxRows: Math.max(...columnSizes),
    columnSizes,
    cells,
  };
}

/**
 * Suggests the next available numeric index for a speaker prefix (e.g. SPK-01..SPK-04 -> 5).
 */
export function suggestStartingSpeakerNumber(
  existingDevices: PlacedDevice[],
  prefix: string = 'SPK'
): number {
  const cleanPrefix = prefix.trim().toUpperCase();
  if (!cleanPrefix) {
    const existingSpeakers = existingDevices.filter(isSpeakerDevice).length;
    return existingSpeakers + 1;
  }

  const escaped = cleanPrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const matcher = new RegExp(`^${escaped}[-\\s_]?(\\d+)$`, 'i');
  let highest = 0;

  for (const dev of existingDevices) {
    const candidates = [dev.deviceTag, dev.customName].filter(Boolean) as string[];
    for (const candidate of candidates) {
      const m = candidate.trim().match(matcher);
      if (m) {
        const num = parseInt(m[1], 10);
        if (num > highest) highest = num;
      }
    }
  }

  return highest + 1;
}

/**
 * Formats a sequential speaker tag (e.g. prefix "SPK", index 1 -> "SPK-01").
 */
export function formatSpeakerTag(prefix: string, sequenceNumber: number): string {
  const clean = prefix.trim();
  if (!clean) return '';
  const padded = String(Math.max(1, sequenceNumber)).padStart(2, '0');
  return clean.endsWith('-') || clean.endsWith('_') || clean.endsWith(' ')
    ? `${clean}${padded}`
    : `${clean}-${padded}`;
}

/**
 * Evaluates live amplifier channel power load combining existing speakers + the new batch.
 */
export function computeChannelLoadPreview(
  channel: CompatibleAmpChannel,
  newSpeakerCount: number,
  tapWatts: number,
  availableTaps: number[]
): ChannelLoadPreview {
  const newBatchWatts = roundTenth(newSpeakerCount * tapWatts);
  const combinedLoadWatts = roundTenth(channel.existingLoadWatts + newBatchWatts);
  const loadPercentage =
    channel.ratedWatts > 0 ? roundTenth((combinedLoadWatts / channel.ratedWatts) * 100) : 0;
  const headroomWatts = roundTenth(channel.maxSafeWatts - combinedLoadWatts);

  let status: ChannelLoadPreview['status'] = 'safe';
  if (combinedLoadWatts > channel.ratedWatts) {
    status = 'clip';
  } else if (combinedLoadWatts > channel.maxSafeWatts) {
    status = 'overload';
  } else if (loadPercentage >= 70) {
    status = 'near-limit';
  }

  const sortedTaps = [...availableTaps].sort((a, b) => a - b);
  let recommendedSafeTap: number | null = null;
  for (const tap of sortedTaps) {
    if (channel.existingLoadWatts + newSpeakerCount * tap <= channel.maxSafeWatts + 0.001) {
      recommendedSafeTap = tap;
    }
  }

  return {
    ratedWatts: channel.ratedWatts,
    maxSafeWatts: channel.maxSafeWatts,
    existingSpeakerCount: channel.existingSpeakerCount,
    existingLoadWatts: channel.existingLoadWatts,
    newSpeakerCount,
    newBatchWatts,
    combinedSpeakerCount: channel.existingSpeakerCount + newSpeakerCount,
    combinedLoadWatts,
    loadPercentage,
    headroomWatts,
    status,
    recommendedSafeTap,
    voltageMode: channel.voltageMode,
  };
}

interface BoxRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

function rectsOverlapWithPadding(a: BoxRect, b: BoxRect, padX: number, padY: number): boolean {
  return (
    a.x < b.x + b.width + padX &&
    a.x + a.width + padX > b.x &&
    a.y < b.y + b.height + padY &&
    a.y + a.height + padY > b.y
  );
}

/**
 * Finds an overlap-free anchor (x, y) on the 20px CAD grid for the entire speaker batch cluster.
 */
function findOverlapFreeClusterAnchor(
  preferredX: number,
  preferredY: number,
  clusterWidth: number,
  clusterHeight: number,
  existingDevices: PlacedDevice[],
  euroblockMode: EuroblockDisplayMode
): { x: number; y: number } {
  const baseX = Math.max(40, snapToGrid(preferredX));
  const baseY = Math.max(40, snapToGrid(preferredY));

  if (existingDevices.length === 0) {
    return { x: baseX, y: baseY };
  }

  const existingRects: BoxRect[] = existingDevices.map((d) => {
    const layout = getDeviceLayout(d, { euroblockMode });
    return { x: d.x, y: d.y, width: layout.deviceWidth, height: layout.totalHeight };
  });

  const collides = (candX: number, candY: number): boolean => {
    const cand: BoxRect = { x: candX, y: candY, width: clusterWidth, height: clusterHeight };
    return existingRects.some((r) => rectsOverlapWithPadding(cand, r, 60, 20));
  };

  if (!collides(baseX, baseY)) {
    return { x: baseX, y: baseY };
  }

  // First try stepping cleanly downward in the same signal column
  for (let step = 1; step <= 25; step++) {
    const candY = baseY + step * 80;
    if (!collides(baseX, candY)) {
      return { x: baseX, y: candY };
    }
  }

  // Fallback: shift rightward past existing devices
  const maxRight = Math.max(...existingRects.map((r) => r.x + r.width));
  return {
    x: snapToGrid(maxRight + SPEAKER_BATCH_HORIZONTAL_GAP),
    y: baseY,
  };
}

export interface BuildSpeakerBatchParams {
  template: DeviceTemplate;
  config: SpeakerBatchConfig;
  existingDevices: PlacedDevice[];
  existingCables: CableConnection[];
  locationGroups?: LocationGroup[];
  showLocationZones?: boolean;
  viewportAnchor: { x: number; y: number };
  activeColorStandard: Record<SignalCategory, string>;
  routingStyle: 'orthogonal' | 'curved' | 'direct';
  euroblockMode?: EuroblockDisplayMode;
  idSeed?: number;
}

/**
 * Pure planner that creates all PlacedDevice and CableConnection records for a speaker batch.
 */
export function buildSpeakerBatchPlacement(
  params: BuildSpeakerBatchParams
): SpeakerBatchPlacementResult {
  const {
    template,
    config,
    existingDevices,
    existingCables,
    locationGroups = [],
    showLocationZones = false,
    viewportAnchor,
    activeColorStandard,
    routingStyle,
    euroblockMode = 'wired',
    idSeed = Date.now(),
  } = params;

  const grid = computeBalancedGrid(config.count, config.layoutMode, config.maxPerColumn);
  const { inputPort, loopOutPort, supportsDaisyChain } = resolveSpeakerPorts(template);

  const shouldDaisyChain = config.daisyChain && supportsDaisyChain;
  const compatibleAmps = getCompatibleAmplifiers(existingDevices, existingCables);
  const selectedAmpOption = config.wireToAmp
    ? compatibleAmps.find((a) => a.device.id === config.ampDeviceId) || null
    : null;
  const selectedChannel = selectedAmpOption
    ? selectedAmpOption.channels.find((ch) => ch.port.id === config.ampPortId) ||
      selectedAmpOption.channels[0] ||
      null
    : null;

  const shouldWireToAmp = Boolean(config.wireToAmp && selectedChannel && inputPort);
  const useTailFeed = Boolean(
    shouldWireToAmp &&
      shouldDaisyChain &&
      config.ampFeedMode === 'tail-of-chain' &&
      selectedChannel?.tailSpeaker
  );

  // Measure actual rendered height when wired (accounts for expanded Euroblock connectors)
  const wiredPortIds = new Set<string>();
  if (inputPort && (shouldWireToAmp || shouldDaisyChain)) wiredPortIds.add(inputPort.id);
  if (loopOutPort && shouldDaisyChain) wiredPortIds.add(loopOutPort.id);

  const deviceWidth = snapToGrid(template.width || 260);
  const deviceHeight = calculateDeviceHeight(
    { inputs: template.inputs, outputs: template.outputs },
    { wiredPortIds, euroblockMode }
  );

  const horizontalGap = SPEAKER_BATCH_HORIZONTAL_GAP;
  const verticalGap = SPEAKER_BATCH_VERTICAL_GAP;
  const colPitch = deviceWidth + horizontalGap;
  const rowPitch = deviceHeight + verticalGap;
  const clusterWidth = grid.columns * deviceWidth + Math.max(0, grid.columns - 1) * horizontalGap;
  const clusterHeight = grid.maxRows * deviceHeight + Math.max(0, grid.maxRows - 1) * verticalGap;

  // Choose smart preferred anchor: right of tail speaker, right of amplifier, or viewport center
  let preferredX = viewportAnchor.x;
  let preferredY = viewportAnchor.y;

  if (useTailFeed && selectedChannel?.tailSpeaker) {
    const tail = selectedChannel.tailSpeaker.device;
    const tailLayout = getDeviceLayout(tail, { euroblockMode });
    preferredX = tail.x + tailLayout.deviceWidth + horizontalGap;
    preferredY = tail.y;
  } else if (shouldWireToAmp && selectedChannel) {
    const amp = selectedChannel.ampDevice;
    const ampLayout = getDeviceLayout(amp, { euroblockMode });
    const dummySpeaker: PlacedDevice = {
      id: 'dummy-spk',
      templateId: template.id,
      model: template.model,
      manufacturer: template.manufacturer,
      category: template.category,
      x: amp.x + ampLayout.deviceWidth + horizontalGap,
      y: amp.y,
      width: deviceWidth,
      height: deviceHeight,
      inputs: template.inputs,
      outputs: template.outputs,
    };
    const ampGap = Math.max(
      horizontalGap,
      calculateRequiredHorizontalGap(amp, dummySpeaker, existingCables)
    );
    preferredX = amp.x + ampLayout.deviceWidth + ampGap;
    preferredY = amp.y;
  }

  const anchor = findOverlapFreeClusterAnchor(
    preferredX,
    preferredY,
    clusterWidth,
    clusterHeight,
    existingDevices,
    euroblockMode
  );

  const voltageMode: '70v' | '100v' =
    selectedChannel?.voltageMode || template.speakerVoltageMode || '70v';
  const availableTaps = getTemplateAvailableTaps(template, voltageMode);
  const maxTap = availableTaps[availableTaps.length - 1] || template.speakerTapWatts || 7.5;
  const clampedTap = Math.min(config.speakerTapWatts || maxTap, maxTap);

  const newDevices: PlacedDevice[] = grid.cells.map((cell) => {
    const seqNum = Math.max(1, config.startNumber) + cell.index;
    const formattedTag = formatSpeakerTag(config.labelPrefix, seqNum);
    const x = snapToGrid(anchor.x + cell.col * colPitch);
    const y = snapToGrid(anchor.y + cell.row * rowPitch);

    const dev: PlacedDevice = {
      id: `dev-${idSeed}-${cell.index}-${Math.random().toString(36).substring(2, 6)}`,
      templateId: template.id,
      deviceTag: formattedTag || template.deviceTag,
      customName: formattedTag
        ? `${formattedTag} · ${template.productName || template.model}`
        : undefined,
      model: template.model,
      productName: template.productName,
      modelNumber: template.modelNumber,
      manufacturer: template.manufacturer,
      category: template.category,
      rackUnits: template.rackUnits,
      x,
      y,
      width: deviceWidth,
      height: deviceHeight,
      inputs: template.inputs.map((p) => ({ ...p })),
      outputs: template.outputs.map((p) => ({ ...p })),
      hostname: template.hostname,
      ipAddress: template.ipAddress,
      location: config.locationOverride.trim() || template.location,
      rackWidth: template.rackWidth || 'full',
      rackDepthInches: template.rackDepthInches,
      rackHorizontalPosition: template.rackHorizontalPosition || 0,
      rackScrewCount: template.rackScrewCount,
      speakerTapWatts: clampedTap,
      speakerVoltageMode: voltageMode,
      availableTaps: [...availableTaps],
      amplifierChannelWatts: template.amplifierChannelWatts,
      poeBudgetWatts: template.poeBudgetWatts,
      powerConsumptionWatts: template.powerConsumptionWatts,
      notes: template.notes,
    };

    // Inherit enclosing visible Location Zone when no manual location override was supplied
    if (!config.locationOverride.trim() && showLocationZones && locationGroups.length > 0) {
      const dropZone = findBestEnclosingZone(dev, locationGroups, undefined, euroblockMode);
      if (dropZone && dropZone.autoAssignOnDrop !== false) {
        dev.location = mergeLocationWithRackSuffix(dropZone.name, dev.location);
      }
    }

    return dev;
  });

  const newCables: CableConnection[] = [];
  const runningCables: CableConnection[] = [...existingCables];
  const sigCategory: SignalCategory = inputPort?.signalCategory || 'audio-speaker';
  const cableColor = activeColorStandard[sigCategory] || activeColorStandard['audio-speaker'] || '#F97316';
  const connectorLabel = inputPort?.connectorType || 'Euroblock';

  const appendCable = (
    fromDevice: PlacedDevice,
    fromPortId: string,
    toDevice: PlacedDevice,
    toPortId: string,
    cableIndex: number
  ) => {
    const tag = generateSmartCableTag(sigCategory, fromDevice, toDevice, runningCables);
    const cable: CableConnection = {
      id: `cable-${idSeed}-${cableIndex}-${Math.random().toString(36).substring(2, 6)}`,
      cableIdTag: tag,
      fromDeviceId: fromDevice.id,
      fromPortId,
      toDeviceId: toDevice.id,
      toPortId,
      color: cableColor,
      signalCategory: sigCategory,
      cableType: `${connectorLabel} Speaker Cable`,
      lineStyle: routingStyle,
      lengthMeters: 5.0,
    };
    newCables.push(cable);
    runningCables.push(cable);
  };

  let cableIdx = 0;

  // 1. Optional Amplifier Feed (to first speaker in chain, or parallel to every speaker if not daisy-chaining)
  if (shouldWireToAmp && selectedChannel && inputPort) {
    if (shouldDaisyChain) {
      if (useTailFeed && selectedChannel.tailSpeaker) {
        appendCable(
          selectedChannel.tailSpeaker.device,
          selectedChannel.tailSpeaker.loopOutPort.id,
          newDevices[0],
          inputPort.id,
          cableIdx++
        );
      } else {
        appendCable(
          selectedChannel.ampDevice,
          selectedChannel.port.id,
          newDevices[0],
          inputPort.id,
          cableIdx++
        );
      }
    } else {
      // Parallel / star wiring directly from selected amp output to each speaker
      for (const spk of newDevices) {
        appendCable(
          selectedChannel.ampDevice,
          selectedChannel.port.id,
          spk,
          inputPort.id,
          cableIdx++
        );
      }
    }
  }

  // 2. Daisy-Chain Jumpers (Speaker i LOOP THRU -> Speaker i+1 TAP IN)
  if (shouldDaisyChain && inputPort && loopOutPort) {
    for (let i = 0; i < newDevices.length - 1; i++) {
      appendCable(newDevices[i], loopOutPort.id, newDevices[i + 1], inputPort.id, cableIdx++);
    }
  }

  return {
    devices: newDevices,
    cables: newCables,
    cableTags: newCables.map((c) => c.cableIdTag),
    grid,
  };
}
