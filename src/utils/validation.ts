import { CableConnection, EuroblockDisplayMode, PlacedDevice, PortDefinition, ValidationIssue } from '../types/cad';
import {
  getDeviceLayout,
  calculateRequiredHorizontalGap,
  MIN_VERTICAL_DEVICE_GAP,
} from './cadLayout';
import { buildWiredPortMap } from './euroblock';
import { findConstantVoltageZones } from './constantVoltage';

export function validateCable(
  cable: CableConnection,
  devices: PlacedDevice[]
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  const fromDev = devices.find((d) => d.id === cable.fromDeviceId);
  const toDev = devices.find((d) => d.id === cable.toDeviceId);

  if (!fromDev || !toDev) return issues;

  const allFromPorts = [...fromDev.inputs, ...fromDev.outputs];
  const allToPorts = [...toDev.inputs, ...toDev.outputs];

  const fromPort = allFromPorts.find((p) => p.id === cable.fromPortId);
  const toPort = allToPorts.find((p) => p.id === cable.toPortId);

  if (!fromPort || !toPort) return issues;

  // 1. DIRECTIONAL VALIDATION
  if (fromPort.direction === 'output' && toPort.direction === 'output') {
    issues.push({
      id: `err-dir-out-out-${cable.id}`,
      cableId: cable.id,
      severity: 'error',
      title: 'Output to Output Driver Contention',
      message: `Connecting output "${fromDev.model} - ${fromPort.name}" directly to output "${toDev.model} - ${toPort.name}" violates electrical safety and may damage output stages.`,
      recommendation: 'Re-route this cable from an Output port to an Input port.',
      fromDeviceId: fromDev.id,
      fromPortName: fromPort.name,
      toDeviceId: toDev.id,
      toPortName: toPort.name,
    });
  } else if (fromPort.direction === 'input' && toPort.direction === 'input') {
    issues.push({
      id: `err-dir-in-in-${cable.id}`,
      cableId: cable.id,
      severity: 'error',
      title: 'Input to Input Dead Connection',
      message: `Both "${fromPort.name}" and "${toPort.name}" are inputs. No active signal generator exists in this link.`,
      recommendation: 'Connect from an upstream device Output to this Input.',
      fromDeviceId: fromDev.id,
      fromPortName: fromPort.name,
      toDeviceId: toDev.id,
      toPortName: toPort.name,
    });
  }

  // 2. SIGNAL CATEGORY & VOLTAGE LEVEL COMPATIBILITY
  // Speaker level into sensitive mic or line input: DANGER
  if (
    fromPort.signalCategory === 'audio-speaker' &&
    (toPort.signalCategory === 'audio-line' || toPort.signalCategory === 'audio-mic')
  ) {
    issues.push({
      id: `err-spk-to-line-${cable.id}`,
      cableId: cable.id,
      severity: 'error',
      title: 'Dangerous Overload: High-Z Speaker into Line/Mic Input',
      message: `Amplified speaker signal (~70V/100V or High Wattage) connected into sensitive ${toPort.name} will immediately overdrive and destroy the input electronics!`,
      recommendation: 'Use a high-voltage DI box / speaker-level attenuator before feeding line-level inputs.',
      fromDeviceId: fromDev.id,
      fromPortName: fromPort.name,
      toDeviceId: toDev.id,
      toPortName: toPort.name,
    });
  }

  // Line into Mic input: severe clipping / damage risk
  if (
    fromPort.signalCategory === 'audio-line' &&
    toPort.signalCategory === 'audio-mic' &&
    toPort.voltageOrLevel === 'mic'
  ) {
    issues.push({
      id: `err-line-to-mic-${cable.id}`,
      cableId: cable.id,
      severity: 'warning',
      title: 'Gain Structure Mismatch: Line Level into Mic Input',
      message: `Nominal line level (+4dBu / -10dBV) exceeds mic preamplifier ceiling (-60 to -40dBu), resulting in harsh distortion and digital clipping.`,
      recommendation: 'Engage a -20dB pad or route to a dedicated Line Input.',
      fromDeviceId: fromDev.id,
      fromPortName: fromPort.name,
      toDeviceId: toDev.id,
      toPortName: toPort.name,
    });
  }

  // Mic level into Line input: insufficient gain
  if (
    fromPort.signalCategory === 'audio-mic' &&
    toPort.signalCategory === 'audio-line' &&
    toPort.voltageOrLevel === 'line'
  ) {
    issues.push({
      id: `warn-mic-to-line-${cable.id}`,
      cableId: cable.id,
      severity: 'warning',
      title: 'Low Signal Level: Mic into Line Input',
      message: `Microphone signal is ~50dB below line level threshold. Signal-to-noise ratio will suffer without a microphone preamplifier.`,
      recommendation: 'Connect microphone into a preamplifier or DSP Mic In channel with phantom power if needed.',
      fromDeviceId: fromDev.id,
      fromPortName: fromPort.name,
      toDeviceId: toDev.id,
      toPortName: toPort.name,
    });
  }

  // 70V speaker out into Low-Z 8-ohm speaker
  if (
    fromPort.voltageOrLevel === 'speaker-70v' &&
    toPort.voltageOrLevel === 'speaker-8ohm'
  ) {
    issues.push({
      id: `err-70v-to-8ohm-${cable.id}`,
      cableId: cable.id,
      severity: 'error',
      title: 'Constant Voltage Mismatch: 70V into 8Ω Load',
      message: `Connecting a 70V commercial distributed amplifier into a direct 8-ohm low-impedance driver will draw excessive current and trigger amp thermal shutdown or blow voice coils.`,
      recommendation: 'Select 70V transformer tap on loudspeaker or switch amplifier to low-Z mode.',
      fromDeviceId: fromDev.id,
      fromPortName: fromPort.name,
      toDeviceId: toDev.id,
      toPortName: toPort.name,
    });
  }

  // Video HDMI into SDI or vice-versa without converter
  if (
    fromPort.signalCategory === 'video' &&
    toPort.signalCategory === 'video' &&
    fromPort.connectorType !== toPort.connectorType
  ) {
    if (
      (fromPort.connectorType === 'HDMI' && toPort.connectorType === 'SDI') ||
      (fromPort.connectorType === 'SDI' && toPort.connectorType === 'HDMI')
    ) {
      issues.push({
        id: `warn-hdmi-sdi-${cable.id}`,
        cableId: cable.id,
        severity: 'warning',
        title: 'Format Cross-Conversion Required',
        message: `Connecting ${fromPort.connectorType} directly to ${toPort.connectorType} requires an inline bidirectional cross-converter (e.g. Micro Converter HDMI/SDI).`,
        recommendation: 'Insert an active HDMI to SDI / SDI to HDMI converter.',
        fromDeviceId: fromDev.id,
        fromPortName: fromPort.name,
        toDeviceId: toDev.id,
        toPortName: toPort.name,
      });
    }

    if (
      (fromPort.connectorType === 'HDMI' && toPort.connectorType === 'HDBaseT') ||
      (fromPort.connectorType === 'HDBaseT' && toPort.connectorType === 'HDMI')
    ) {
      issues.push({
        id: `warn-hdbaset-${cable.id}`,
        cableId: cable.id,
        severity: 'warning',
        title: 'HDBaseT Modulation Mismatch',
        message: `HDBaseT uses category cable modulation (PAM16) and cannot plug directly into standard HDMI without an HDBaseT Transmitter / Receiver.`,
        recommendation: 'Ensure an HDBaseT Tx or Rx endpoint is in line.',
        fromDeviceId: fromDev.id,
        fromPortName: fromPort.name,
        toDeviceId: toDev.id,
        toPortName: toPort.name,
      });
    }
  }

  // Dante to analog without network DAC
  if (
    fromPort.signalCategory === 'dante' &&
    (toPort.signalCategory === 'audio-line' || toPort.signalCategory === 'audio-mic')
  ) {
    issues.push({
      id: `err-dante-analog-${cable.id}`,
      cableId: cable.id,
      severity: 'error',
      title: 'Network Audio Packet Stream to Analog Wire Mismatch',
      message: `Dante is an IP Ethernet protocol (Audinate AES67/PTP) and cannot be wired into an analog Euroblock/XLR terminal directly.`,
      recommendation: 'Route Dante RJ45 to network switch or use an AVIO Dante-to-Analog output breakout adapter.',
      fromDeviceId: fromDev.id,
      fromPortName: fromPort.name,
      toDeviceId: toDev.id,
      toPortName: toPort.name,
    });
  }

  // AC Mains into DC low voltage (check both connector type and voltage level in either direction)
  const isFromAc = fromPort.connectorType === 'IEC-AC' || fromPort.voltageOrLevel === 'line-ac';
  const isToAc = toPort.connectorType === 'IEC-AC' || toPort.voltageOrLevel === 'line-ac';
  const isFromDc = fromPort.connectorType === 'DC-Barrel' || fromPort.voltageOrLevel === 'low-voltage';
  const isToDc = toPort.connectorType === 'DC-Barrel' || toPort.voltageOrLevel === 'low-voltage';
  if ((isFromAc && isToDc) || (isToAc && isFromDc)) {
    issues.push({
      id: `err-ac-to-dc-${cable.id}`,
      cableId: cable.id,
      severity: 'error',
      title: 'Hazardous Voltage Mismatch: 120V/240V AC to Low Voltage DC',
      message: `Raw AC mains power connected to low voltage DC barrel jack presents high electrical fire risk and device destruction.`,
      recommendation: 'Use appropriate step-down DC power supply adapter.',
      fromDeviceId: fromDev.id,
      fromPortName: fromPort.name,
      toDeviceId: toDev.id,
      toPortName: toPort.name,
    });
  }

  // General category mismatch check
  if (
    fromPort.signalCategory !== toPort.signalCategory &&
    !issues.length
  ) {
    // Only warn if they aren't compatible pairs like network & dante
    const isNetworkDante =
      (fromPort.signalCategory === 'network' && toPort.signalCategory === 'dante') ||
      (fromPort.signalCategory === 'dante' && toPort.signalCategory === 'network');

    const isUsbVideo =
      (fromPort.signalCategory === 'usb' && toPort.signalCategory === 'video') ||
      (fromPort.signalCategory === 'video' && toPort.signalCategory === 'usb');

    if (!isNetworkDante && !isUsbVideo) {
      issues.push({
        id: `warn-category-mismatch-${cable.id}`,
        cableId: cable.id,
        severity: 'warning',
        title: 'Mismatched Signal Domains',
        message: `Signal category mismatch: from "${fromPort.signalCategory}" to "${toPort.signalCategory}". Check if a dedicated interface box or media converter is required.`,
        recommendation: 'Verify signal interface protocol.',
        fromDeviceId: fromDev.id,
        fromPortName: fromPort.name,
        toDeviceId: toDev.id,
        toPortName: toPort.name,
      });
    }
  }

  return issues;
}

export function validateAllCables(
  devices: PlacedDevice[],
  cables: CableConnection[],
  sheetDevices?: PlacedDevice[],
  euroblockMode: EuroblockDisplayMode = 'wired'
): ValidationIssue[] {
  const allIssues: ValidationIssue[] = [];
  for (const cable of cables) {
    const issues = validateCable(cable, devices);
    allIssues.push(...issues);
  }

  // 3. LAYOUT & RACEWAY CLEARANCE VALIDATION (strictly scoped to current sheet devices)
  const layoutDevices = sheetDevices ?? devices;
  const layoutDeviceMap = new Map(layoutDevices.map((d) => [d.id, d]));
  const wiredPortMap = buildWiredPortMap(cables);

  // Check horizontal spacing between connected blocks on the same sheet
  const checkedPairs = new Set<string>();
  for (const cable of cables) {
    if (cable.isCrossSheet) continue;
    const fromDev = layoutDeviceMap.get(cable.fromDeviceId);
    const toDev = layoutDeviceMap.get(cable.toDeviceId);
    if (!fromDev || !toDev) continue;

    const pairKey = [fromDev.id, toDev.id].sort().join('<->');
    if (checkedPairs.has(pairKey)) continue;
    checkedPairs.add(pairKey);

    const leftDev = fromDev.x <= toDev.x ? fromDev : toDev;
    const rightDev = fromDev.x <= toDev.x ? toDev : fromDev;
    const leftLayout = getDeviceLayout(leftDev, {
      wiredPortIds: wiredPortMap.get(leftDev.id),
      euroblockMode,
    });
    const actualGap = rightDev.x - (leftDev.x + leftLayout.deviceWidth);
    const requiredGap = calculateRequiredHorizontalGap(leftDev, rightDev, cables);

    if (actualGap > 0 && actualGap < requiredGap) {
      allIssues.push({
        id: `warn-clearance-${leftDev.id}-${rightDev.id}`,
        cableId: cable.id,
        severity: 'warning',
        title: 'Tight Horizontal Block Spacing',
        message: `Clearance between "${leftDev.model}" and "${rightDev.model}" is ${actualGap}px, but ${requiredGap}px is recommended for the raceway lanes and port labels.`,
        recommendation: `Increase horizontal spacing to at least ${requiredGap}px to avoid cable/badge overlap.`,
        fromDeviceId: leftDev.id,
        fromPortName: '',
        toDeviceId: rightDev.id,
        toPortName: '',
      });
    }
  }

  // Check vertical 1-space clearance & overlaps between blocks sharing a column on the same sheet
  for (let i = 0; i < layoutDevices.length; i++) {
    for (let j = i + 1; j < layoutDevices.length; j++) {
      const devA = layoutDevices[i];
      const devB = layoutDevices[j];
      const aLayout = getDeviceLayout(devA, {
        wiredPortIds: wiredPortMap.get(devA.id),
        euroblockMode,
      });
      const bLayout = getDeviceLayout(devB, {
        wiredPortIds: wiredPortMap.get(devB.id),
        euroblockMode,
      });

      const sharesColumn =
        devA.x < devB.x + bLayout.deviceWidth &&
        devA.x + aLayout.deviceWidth > devB.x;

      if (sharesColumn) {
        const topDev = devA.y <= devB.y ? devA : devB;
        const bottomDev = devA.y <= devB.y ? devB : devA;
        const topLayout = devA.y <= devB.y ? aLayout : bLayout;
        const actualVGap = bottomDev.y - (topDev.y + topLayout.totalHeight);

        if (actualVGap < MIN_VERTICAL_DEVICE_GAP) {
          const isOverlap = actualVGap < 0;
          allIssues.push({
            id: `warn-v-clearance-${devA.id}-${devB.id}`,
            cableId: '',
            severity: 'warning',
            title: isOverlap
              ? 'Overlapping Device Blocks'
              : 'Vertical Spacing Below Minimum (1 Space)',
            message: isOverlap
              ? `"${topDev.model}" and "${bottomDev.model}" overlap vertically by ${Math.abs(actualVGap)}px.`
              : `"${topDev.model}" and "${bottomDev.model}" have only ${actualVGap}px vertical space (minimum 1 space / 20px required).`,
            recommendation:
              'Maintain at least 1 grid square (20px) vertical space between stacked blocks.',
            fromDeviceId: topDev.id,
            fromPortName: '',
            toDeviceId: bottomDev.id,
            toPortName: '',
          });
        }
      }
    }
  }

  // 4. 70V / 100V CONSTANT-VOLTAGE AMPLIFIER LOAD VALIDATION (80% CAPACITY RULE)
  const cvZones = findConstantVoltageZones(devices, cables);
  cvZones.forEach((zone) => {
    if (zone.isCriticalClip) {
      // Over 100% capacity: Catastrophic overload / thermal tripping
      const firstCableId = zone.speakers[0]?.cableId || 'cv-zone-' + zone.id;
      allIssues.push({
        id: `err-70v-overload-${zone.id}`,
        cableId: firstCableId,
        severity: 'error',
        title: `70V/100V Amp Overload Clip (${zone.loadPercentage}% Load > 100% Max)`,
        message: `Amplifier channel "${zone.ampDeviceName} [${zone.ampPortName}]" rated at ${zone.ampChannelRatedWatts}W is overloaded by ${zone.speakerCount} speakers drawing ${zone.totalTapWatts}W. Continuous load exceeds 100% capacity, causing extreme distortion and thermal shutdown.`,
        recommendation: `Auto-optimize smart taps to ${zone.recommendedSmartTapWatts}W each to bring total load down to ${zone.recommendedSmartTapWatts * zone.speakerCount}W (within safe 80% capacity).`,
        fromDeviceId: zone.ampDeviceId,
        fromPortName: zone.ampPortName,
        toDeviceId: zone.speakers[0]?.device.id || zone.ampDeviceId,
        toPortName: zone.speakers[0]?.portId || '',
        zoneId: zone.id,
      });
    } else if (zone.isOverloaded) {
      // Between 80% and 100%: 20% Headroom rule violation
      const firstCableId = zone.speakers[0]?.cableId || 'cv-zone-' + zone.id;
      allIssues.push({
        id: `warn-70v-headroom-${zone.id}`,
        cableId: firstCableId,
        severity: 'warning',
        title: `70V/100V Headroom Violation (${zone.loadPercentage}% Load > 80% Safe Limit)`,
        message: `Amplifier channel "${zone.ampDeviceName} [${zone.ampPortName}]" has ${zone.totalTapWatts}W connected load across ${zone.speakerCount} speakers (${zone.loadPercentage}% of ${zone.ampChannelRatedWatts}W). Commercial 70V/100V design standards require preserving 20% headroom (maximum 80% / ${zone.maxSafeCapacityWatts}W continuous load) for insertion loss and dynamic transients.`,
        recommendation: `Auto-optimize taps to ${zone.recommendedSmartTapWatts}W each (total ${zone.recommendedSmartTapWatts * zone.speakerCount}W = ${Math.round(((zone.recommendedSmartTapWatts * zone.speakerCount) / zone.ampChannelRatedWatts) * 100)}% load) to restore required 20% headroom.`,
        fromDeviceId: zone.ampDeviceId,
        fromPortName: zone.ampPortName,
        toDeviceId: zone.speakers[0]?.device.id || zone.ampDeviceId,
        toPortName: zone.speakers[0]?.portId || '',
        zoneId: zone.id,
      });
    }
  });

  return allIssues;
}

/**
 * Traces the end-to-end signal flow path starting from a given device or port.
 * Returns sets of active device IDs and cable IDs.
 */
export function traceSignalPath(
  startDeviceId: string,
  startPortId: string | null,
  devices: PlacedDevice[],
  cables: CableConnection[]
): { deviceIds: Set<string>; cableIds: Set<string>; issuesOnPath: ValidationIssue[] } {
  const visitedDevices = new Set<string>();
  const visitedCables = new Set<string>();
  const queue: string[] = [startDeviceId];
  visitedDevices.add(startDeviceId);

  // BFS downstream and upstream
  while (queue.length > 0) {
    const currentDevId = queue.shift()!;

    // Find all cables connected to this device
    const connectedCables = cables.filter(
      (c) => c.fromDeviceId === currentDevId || c.toDeviceId === currentDevId
    );

    for (const cable of connectedCables) {
      if (!visitedCables.has(cable.id)) {
        visitedCables.add(cable.id);
        const nextDevId =
          cable.fromDeviceId === currentDevId ? cable.toDeviceId : cable.fromDeviceId;
        if (!visitedDevices.has(nextDevId)) {
          visitedDevices.add(nextDevId);
          queue.push(nextDevId);
        }
      }
    }
  }

  const allIssues = validateAllCables(devices, cables);
  const issuesOnPath = allIssues.filter((i) => visitedCables.has(i.cableId));

  return {
    deviceIds: visitedDevices,
    cableIds: visitedCables,
    issuesOnPath,
  };
}

/**
 * Identifies if a port is an electrical power inlet / outlet.
 */
export function isPowerPort(port: PortDefinition): boolean {
  return (
    port.signalCategory === 'power' ||
    port.connectorType === 'IEC-AC' ||
    port.connectorType === 'DC-Barrel'
  );
}

/**
 * Checks whether a source port and target candidate port are compatible matching port types
 * (e.g. HDMI out only connects to HDMI in, Dante to Dante/Network, etc.).
 */
export function checkPortCompatibility(
  fromPort: PortDefinition,
  toPort: PortDefinition
): boolean {
  // Direction check: must connect Output to Input (or Bidirectional)
  if (fromPort.direction === 'output' && toPort.direction === 'output') return false;
  if (fromPort.direction === 'input' && toPort.direction === 'input') return false;

  // Power ports (IEC-AC / DC): block hazardous AC mains <-> DC low-voltage mismatches
  if (isPowerPort(fromPort) || isPowerPort(toPort)) {
    if (!isPowerPort(fromPort) || !isPowerPort(toPort)) return false;
    const isFromAc = fromPort.connectorType === 'IEC-AC' || fromPort.voltageOrLevel === 'line-ac';
    const isToAc = toPort.connectorType === 'IEC-AC' || toPort.voltageOrLevel === 'line-ac';
    const isFromDc = fromPort.connectorType === 'DC-Barrel' || fromPort.voltageOrLevel === 'low-voltage';
    const isToDc = toPort.connectorType === 'DC-Barrel' || toPort.voltageOrLevel === 'low-voltage';
    if ((isFromAc && isToDc) || (isToAc && isFromDc)) return false;
    return true;
  }

  // Dangerous speaker overload prevention
  if (
    fromPort.signalCategory === 'audio-speaker' &&
    (toPort.signalCategory === 'audio-line' || toPort.signalCategory === 'audio-mic')
  ) {
    return false;
  }
  if (
    toPort.signalCategory === 'audio-speaker' &&
    (fromPort.signalCategory === 'audio-line' || fromPort.signalCategory === 'audio-mic')
  ) {
    return false;
  }

  // Strict video digital connectors:
  if (fromPort.connectorType === 'HDMI' || toPort.connectorType === 'HDMI') {
    return fromPort.connectorType === 'HDMI' && toPort.connectorType === 'HDMI';
  }
  if (fromPort.connectorType === 'SDI' || toPort.connectorType === 'SDI') {
    return fromPort.connectorType === 'SDI' && toPort.connectorType === 'SDI';
  }
  if (fromPort.connectorType === 'DisplayPort' || toPort.connectorType === 'DisplayPort') {
    return fromPort.connectorType === 'DisplayPort' && toPort.connectorType === 'DisplayPort';
  }
  if (fromPort.connectorType === 'HD15' || toPort.connectorType === 'HD15') {
    return fromPort.connectorType === 'HD15' && toPort.connectorType === 'HD15';
  }

  // HDBaseT <-> HDBaseT or HDBaseT <-> RJ45 video (DTP / Digital Link)
  if (fromPort.connectorType === 'HDBaseT' || toPort.connectorType === 'HDBaseT') {
    const other = fromPort.connectorType === 'HDBaseT' ? toPort : fromPort;
    return (
      other.connectorType === 'HDBaseT' ||
      (other.connectorType === 'RJ45' && other.signalCategory === 'video')
    );
  }

  // USB ports (USB-C, USB-A, USB-B can interconnect via standard USB cables;
  // USB-C also supports DisplayPort Alt-Mode video <-> USB-C AV data links)
  if (fromPort.signalCategory === 'usb' || toPort.signalCategory === 'usb') {
    if (fromPort.signalCategory === 'usb' && toPort.signalCategory === 'usb') {
      return true;
    }
    const isUsbCAltModeVideo =
      fromPort.connectorType === 'USB-C' &&
      toPort.connectorType === 'USB-C' &&
      ((fromPort.signalCategory === 'usb' && toPort.signalCategory === 'video') ||
        (fromPort.signalCategory === 'video' && toPort.signalCategory === 'usb'));
    return isUsbCAltModeVideo;
  }

  // Speakon to Speakon only (speaker level)
  if (fromPort.connectorType === 'Speakon' || toPort.connectorType === 'Speakon') {
    return fromPort.connectorType === 'Speakon' && toPort.connectorType === 'Speakon';
  }

  // RS-232 to RS-232 or RS-232 <-> Euroblock control (captive screw COM ports)
  if (fromPort.connectorType === 'RS-232' || toPort.connectorType === 'RS-232') {
    const other = fromPort.connectorType === 'RS-232' ? toPort : fromPort;
    return (
      other.connectorType === 'RS-232' ||
      (other.connectorType === 'Euroblock' && other.signalCategory === 'control')
    );
  }

  // RJ45: Video (DTP/Digital Link), Network, Dante, and IP Control
  if (fromPort.connectorType === 'RJ45' || toPort.connectorType === 'RJ45') {
    if (fromPort.connectorType !== toPort.connectorType) return false;
    // RJ45 video only connects to RJ45 video (HDBaseT case already handled above)
    if (fromPort.signalCategory === 'video' || toPort.signalCategory === 'video') {
      return fromPort.signalCategory === 'video' && toPort.signalCategory === 'video';
    }
    const ipCategories = new Set(['network', 'dante', 'control']);
    return ipCategories.has(fromPort.signalCategory) && ipCategories.has(toPort.signalCategory);
  }

  // Balanced Analog Audio (XLR <-> XLR, Euroblock <-> Euroblock, and XLR <-> Euroblock)
  const isBalancedAudioConnector = (c: PortDefinition['connectorType']) =>
    c === 'XLR' || c === 'Euroblock';
  const isAnalogMicOrLine = (s: PortDefinition['signalCategory']) =>
    s === 'audio-mic' || s === 'audio-line';

  if (
    isBalancedAudioConnector(fromPort.connectorType) &&
    isBalancedAudioConnector(toPort.connectorType) &&
    isAnalogMicOrLine(fromPort.signalCategory) &&
    isAnalogMicOrLine(toPort.signalCategory)
  ) {
    // Don't feed line level directly into a mic-only input without pad
    if (
      (fromPort.voltageOrLevel === 'line' || fromPort.signalCategory === 'audio-line') &&
      toPort.voltageOrLevel === 'mic'
    ) {
      return false;
    }
    return true;
  }

  // Euroblock speaker or control
  if (fromPort.connectorType === 'Euroblock' || toPort.connectorType === 'Euroblock') {
    if (fromPort.connectorType !== toPort.connectorType) return false;
    if (fromPort.signalCategory === 'audio-speaker' || toPort.signalCategory === 'audio-speaker') {
      return fromPort.signalCategory === 'audio-speaker' && toPort.signalCategory === 'audio-speaker';
    }
    return fromPort.signalCategory === toPort.signalCategory;
  }

  // Fallback: exact connector and category match
  return (
    fromPort.connectorType === toPort.connectorType &&
    fromPort.signalCategory === toPort.signalCategory
  );
}
