import {
  CableConnection,
  DeviceTemplate,
  PlacedDevice,
  PortDefinition,
  PreflightRuleId,
  PreflightSettings,
  ValidationIssue,
} from '../types/cad';
import { formatMacAddress, isValidMacAddress } from './commissioning';
import { formatLength } from './measurementUnits';
import { normalizeBaseLocation } from './locationGroups';

export interface PreflightRuleDefinition {
  id: PreflightRuleId;
  label: string;
  description: string;
  defaultSeverity: 'error' | 'warning';
}

export const PREFLIGHT_RULES: PreflightRuleDefinition[] = [
  {
    id: 'duplicate-ip',
    label: 'Duplicate IP addresses',
    description: 'Flags two or more devices that use the same IP address.',
    defaultSeverity: 'error',
  },
  {
    id: 'duplicate-hostname',
    label: 'Duplicate hostnames',
    description: 'Flags two or more devices that use the same network hostname.',
    defaultSeverity: 'warning',
  },
  {
    id: 'duplicate-mac',
    label: 'Duplicate MAC addresses',
    description: 'Flags commissioned devices that share the same MAC address.',
    defaultSeverity: 'error',
  },
  {
    id: 'switch-ports',
    label: 'Switch port capacity',
    description:
      'Checks connected switch cables against the rated port count and flags ports used by more than one cable.',
    defaultSeverity: 'error',
  },
  {
    id: 'poe-budget',
    label: 'PoE power budget',
    description:
      'Totals PoE device load per switch against its PoE budget and warns above 80% use.',
    defaultSeverity: 'error',
  },
  {
    id: 'video-bandwidth',
    label: 'Video bandwidth',
    description:
      'Compares the source video format with the destination port capability.',
    defaultSeverity: 'warning',
  },
  {
    id: 'video-distance',
    label: 'Video cable distance',
    description:
      'Flags HDMI, HDBaseT/DTP, and SDI runs beyond common distance limits.',
    defaultSeverity: 'warning',
  },
  {
    id: 'rack-power',
    label: 'Rack circuit power load',
    description:
      'Totals rack device power against a 20 A / 120 V circuit and warns above the 80% continuous limit.',
    defaultSeverity: 'warning',
  },
];

export const RACK_CIRCUIT_VOLTAGE = 120;
export const RACK_CIRCUIT_AMPS = 20;
export const RACK_CIRCUIT_WATTS = RACK_CIRCUIT_VOLTAGE * RACK_CIRCUIT_AMPS;
export const RACK_CIRCUIT_WARN_WATTS = RACK_CIRCUIT_WATTS * 0.8;
export const DEFAULT_POE_DEVICE_WATTS = 15.4;

export interface RunPreflightChecksParams {
  devices: PlacedDevice[];
  cables: CableConnection[];
  templates?: DeviceTemplate[];
}

export interface PreflightRunResult {
  issues: ValidationIssue[];
}

function slug(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'item'
  );
}

function deviceName(device: PlacedDevice): string {
  return device.deviceTag || device.customName || device.model || 'Device';
}

function getAllPorts(device: PlacedDevice): PortDefinition[] {
  return [...device.inputs, ...device.outputs];
}

function isPowerPort(port: PortDefinition): boolean {
  return (
    port.signalCategory === 'power' ||
    port.connectorType === 'IEC-AC' ||
    port.connectorType === 'DC-Barrel'
  );
}

function isPoePort(port: PortDefinition): boolean {
  return (
    port.voltageOrLevel === 'poe' ||
    (port.connectorType === 'RJ45' && /\bpoe(?:\+|\+\+)?\b/i.test(port.name))
  );
}

function describeLength(meters: number): string {
  return `${formatLength(meters, 'imperial')} (${formatLength(meters, 'metric')})`;
}

function describeWatts(watts: number): string {
  const rounded = Math.round(watts * 10) / 10;
  return `${(Number.isInteger(rounded) ? rounded : rounded.toFixed(1)).toLocaleString('en-US')} W`;
}

function parsePoeBudgetFromText(text?: string): number | undefined {
  if (!text) return undefined;
  const match =
    text.match(/(\d+(?:\.\d+)?)\s*W\s*(?:PoE\+?\s*)?budget/i) ||
    text.match(/budget\s*(?:of\s*)?(\d+(?:\.\d+)?)\s*W/i);
  if (!match) return undefined;
  const value = Number(match[1]);
  return Number.isFinite(value) && value > 0 ? value : undefined;
}

function getTemplatePort(
  template: DeviceTemplate | undefined,
  portId: string
): PortDefinition | undefined {
  if (!template) return undefined;
  return [...template.inputs, ...template.outputs].find((port) => port.id === portId);
}

function getDevicePowerWatts(
  device: PlacedDevice,
  template: DeviceTemplate | undefined
): number | undefined {
  if (typeof device.powerConsumptionWatts === 'number') {
    return Math.max(0, device.powerConsumptionWatts);
  }
  if (typeof template?.powerConsumptionWatts === 'number') {
    return Math.max(0, template.powerConsumptionWatts);
  }
  return undefined;
}

function getPortFormat(
  device: PlacedDevice,
  port: PortDefinition,
  templatesById: Map<string, DeviceTemplate>
): string | undefined {
  if (port.maxBandwidthOrFormat && port.maxBandwidthOrFormat.trim()) {
    return port.maxBandwidthOrFormat.trim();
  }
  const template = templatesById.get(device.templateId);
  return getTemplatePort(template, port.id)?.maxBandwidthOrFormat?.trim() || undefined;
}

function getRatedSwitchPorts(device: PlacedDevice, template?: DeviceTemplate): number | null {
  const text = [
    device.productName,
    device.model,
    device.notes,
    template?.productName,
    template?.model,
    template?.notes,
  ]
    .filter(Boolean)
    .join(' ');
  const match = text.match(/\b(\d{1,3})\s*[- ]?port\b/i);
  if (!match) return null;
  const count = Number(match[1]);
  return Number.isFinite(count) && count > 0 ? count : null;
}

/**
 * Estimate an uncompressed video bitrate in Mbps from a port format label.
 * Supports common labels such as "4K60 4:4:4", "1080p60", "3G-SDI", "12G-SDI",
 * and explicit "1Gbps" / "10Gbps" strings.
 */
export function parseBandwidthMbps(label?: string | null): number | null {
  if (!label) return null;
  const text = label.trim();
  if (!text) return null;

  const sdi = text.match(/(\d+)\s*G[- ]?SDI/i);
  if (sdi) return Number(sdi[1]) * 1000;
  if (/HD[- ]?SDI/i.test(text)) return 1500;
  if (/\bSDI\b/i.test(text)) return 3000;

  const gbps = text.match(/(\d+(?:\.\d+)?)\s*G(?:bps|b\/s)?\b/i);
  if (gbps) return Number(gbps[1]) * 1000;
  const mbps = text.match(/(\d+(?:\.\d+)?)\s*M(?:bps|b\/s)?\b/i);
  if (mbps) return Number(mbps[1]);

  const resolution =
    /8K|4320p/i.test(text)
      ? { width: 7680, height: 4320 }
      : /4K|2160p/i.test(text)
      ? { width: 3840, height: 2160 }
      : /1440p|QHD/i.test(text)
      ? { width: 2560, height: 1440 }
      : /1080p|FHD|Full HD/i.test(text)
      ? { width: 1920, height: 1080 }
      : /720p/i.test(text)
      ? { width: 1280, height: 720 }
      : null;
  if (!resolution) return null;

  const refreshMatch =
    text.match(/(?:4K|8K|2K)\s*(\d{2,3})\b/i) ||
    text.match(/p\s*(\d{2,3})\b/i) ||
    text.match(/@\s*(\d{2,3})\b/i);
  const refresh = refreshMatch ? Number(refreshMatch[1]) : 60;
  const bitsPerPixel = /4:2:0/.test(text) ? 12 : /4:2:2/.test(text) ? 16 : 24;
  const mbpsValue = (resolution.width * resolution.height * refresh * 1.05 * bitsPerPixel) / 1e6;
  return Math.round(mbpsValue * 10) / 10;
}

function formatBandwidth(mbps: number): string {
  return mbps >= 1000 ? `${(mbps / 1000).toFixed(1)} Gbps` : `${Math.round(mbps)} Mbps`;
}

function is4kVideo(label: string | undefined, mbps: number | null): boolean {
  if (label && /8K|4320p|4K|2160p/i.test(label)) return true;
  if (mbps !== null && mbps >= 5000) return true;
  if (label || mbps !== null) return false;
  // Unknown format: treat as 4K so the check stays conservative.
  return true;
}

function makeDuplicateIssues(
  devices: PlacedDevice[],
  getKey: (device: PlacedDevice) => string | undefined,
  build: (key: string, group: PlacedDevice[]) => ValidationIssue
): ValidationIssue[] {
  const groups = new Map<string, PlacedDevice[]>();
  for (const device of devices) {
    const raw = getKey(device);
    if (!raw) continue;
    const key = raw.trim().toLowerCase();
    if (!key) continue;
    const list = groups.get(key);
    if (list) list.push(device);
    else groups.set(key, [device]);
  }
  const issues: ValidationIssue[] = [];
  for (const [key, group] of groups) {
    if (group.length > 1) issues.push(build(key, group));
  }
  return issues;
}

export function runPreflightChecks({
  devices,
  cables,
  templates = [],
}: RunPreflightChecksParams): PreflightRunResult {
  const issues: ValidationIssue[] = [];
  const uniqueDevices = Array.from(new Map(devices.map((d) => [d.id, d])).values());
  const uniqueCables = Array.from(new Map(cables.map((c) => [c.id, c])).values());
  const deviceById = new Map(uniqueDevices.map((d) => [d.id, d]));
  const templatesById = new Map(templates.map((t) => [t.id, t]));

  // -------------------------------------------------------------------------
  // 1. Duplicate IP addresses
  // -------------------------------------------------------------------------
  issues.push(
    ...makeDuplicateIssues(
      uniqueDevices,
      (device) => device.commissioning?.verifiedIp || device.ipAddress,
      (key, group) => {
        const displayIp = (group[0].commissioning?.verifiedIp || group[0].ipAddress || key).trim();
        const names = group.map(deviceName).join(', ');
        return {
          id: `preflight-dup-ip-${slug(key)}`,
          cableId: '',
          severity: 'error',
          ruleId: 'duplicate-ip',
          category: 'preflight',
          title: 'Duplicate IP Address',
          message: `IP address ${displayIp} is assigned to ${group.length} devices: ${names}. Duplicate addresses cause network conflicts.`,
          recommendation: 'Assign a unique static IP address to each device.',
          fromDeviceId: group[0].id,
          fromPortName: '',
          toDeviceId: group[1].id,
          toPortName: '',
        };
      }
    )
  );

  // -------------------------------------------------------------------------
  // 2. Duplicate hostnames
  // -------------------------------------------------------------------------
  issues.push(
    ...makeDuplicateIssues(
      uniqueDevices,
      (device) => device.hostname,
      (key, group) => {
        const names = group.map(deviceName).join(', ');
        return {
          id: `preflight-dup-hostname-${slug(key)}`,
          cableId: '',
          severity: 'warning',
          ruleId: 'duplicate-hostname',
          category: 'preflight',
          title: 'Duplicate Hostname',
          message: `Hostname "${group[0].hostname}" is assigned to ${group.length} devices: ${names}. Name resolution may send traffic to the wrong device.`,
          recommendation: 'Give each device a unique hostname.',
          fromDeviceId: group[0].id,
          fromPortName: '',
          toDeviceId: group[1].id,
          toPortName: '',
        };
      }
    )
  );

  // -------------------------------------------------------------------------
  // 3. Duplicate MAC addresses
  // -------------------------------------------------------------------------
  issues.push(
    ...makeDuplicateIssues(
      uniqueDevices,
      (device) => {
        const mac = device.commissioning?.macAddress?.trim();
        if (!mac) return undefined;
        const formatted = formatMacAddress(mac);
        return isValidMacAddress(formatted)
          ? formatted.replace(/[^0-9a-f]/gi, '').toUpperCase()
          : undefined;
      },
      (key, group) => {
        const names = group.map(deviceName).join(', ');
        const rawMac = group[0].commissioning?.macAddress || key;
        return {
          id: `preflight-dup-mac-${slug(key)}`,
          cableId: '',
          severity: 'error',
          ruleId: 'duplicate-mac',
          category: 'preflight',
          title: 'Duplicate MAC Address',
          message: `MAC address ${formatMacAddress(rawMac)} is recorded on ${group.length} devices: ${names}. Two devices on the same network cannot share a MAC address.`,
          recommendation: 'Correct the commissioning MAC record or replace the cloned network interface.',
          fromDeviceId: group[0].id,
          fromPortName: '',
          toDeviceId: group[1].id,
          toPortName: '',
        };
      }
    )
  );

  // -------------------------------------------------------------------------
  // 4. Switch port capacity and duplicate port use
  // -------------------------------------------------------------------------
  const switches = uniqueDevices.filter((device) => {
    if (device.category !== 'network') return false;
    const dataPorts = getAllPorts(device).filter((port) => !isPowerPort(port));
    return dataPorts.length >= 2;
  });

  for (const sw of switches) {
    const swName = deviceName(sw);
    const template = templatesById.get(sw.templateId);
    const swPorts = getAllPorts(sw);
    const dataPorts = swPorts.filter((port) => !isPowerPort(port));
    const rj45Ports = dataPorts.filter((port) => port.connectorType === 'RJ45');
    const ratedPorts = getRatedSwitchPorts(sw, template);
    // Count all defined data ports (RJ45 + fiber/SFP) so a switch is never
    // flagged for using ports that it actually exposes.
    const portCapacity = Math.max(ratedPorts || 0, dataPorts.length) || rj45Ports.length;
    if (portCapacity <= 0) continue;

    interface SwitchEndpoint {
      cable: CableConnection;
      port: PortDefinition;
      portId: string;
    }
    const endpoints: SwitchEndpoint[] = [];
    for (const cable of uniqueCables) {
      const sides: Array<{ deviceId: string; portId: string }> = [];
      if (cable.fromDeviceId === sw.id) {
        sides.push({ deviceId: cable.fromDeviceId, portId: cable.fromPortId });
      }
      if (cable.toDeviceId === sw.id) {
        sides.push({ deviceId: cable.toDeviceId, portId: cable.toPortId });
      }
      for (const side of sides) {
        const port = swPorts.find((p) => p.id === side.portId);
        if (!port || isPowerPort(port)) continue;
        endpoints.push({ cable, port, portId: side.portId });
      }
    }

    if (endpoints.length > portCapacity) {
      const first = endpoints[0];
      issues.push({
        id: `preflight-switch-capacity-${sw.id}`,
        cableId: first.cable.id,
        severity: 'error',
        ruleId: 'switch-ports',
        category: 'preflight',
        title: 'Switch Port Capacity Exceeded',
        message: `${swName} has ${endpoints.length} cable connections but only ${portCapacity} rated switch ports.`,
        recommendation: 'Move connections to free ports, add another switch, or use an uplink to expand capacity.',
        fromDeviceId: sw.id,
        fromPortName: first.port.name,
        toDeviceId: sw.id,
        toPortName: '',
      });
    }

    const endpointsByPort = new Map<string, SwitchEndpoint[]>();
    for (const endpoint of endpoints) {
      const list = endpointsByPort.get(endpoint.portId);
      if (list) list.push(endpoint);
      else endpointsByPort.set(endpoint.portId, [endpoint]);
    }
    for (const [portId, group] of endpointsByPort) {
      if (group.length <= 1) continue;
      const port = group[0].port;
      const cableTags = Array.from(new Set(group.map((entry) => entry.cable.cableIdTag))).join(', ');
      issues.push({
        id: `preflight-switch-port-${sw.id}-${slug(portId)}`,
        cableId: group[0].cable.id,
        severity: 'error',
        ruleId: 'switch-ports',
        category: 'preflight',
        title: 'Switch Port Used by Multiple Cables',
        message: `Port "${port.name}" on ${swName} has ${group.length} cables connected (${cableTags}). A switch port accepts only one connection.`,
        recommendation: 'Move extra cables to free switch ports.',
        fromDeviceId: sw.id,
        fromPortName: port.name,
        toDeviceId: sw.id,
        toPortName: '',
      });
    }
  }

  // -------------------------------------------------------------------------
  // 5. PoE power budget per switch / injector
  // -------------------------------------------------------------------------
  const poeSources = uniqueDevices.filter((device) => {
    const template = templatesById.get(device.templateId);
    const budget =
      device.poeBudgetWatts ??
      template?.poeBudgetWatts ??
      parsePoeBudgetFromText(device.notes) ??
      parsePoeBudgetFromText(template?.notes);
    return typeof budget === 'number' && budget > 0;
  });

  for (const source of poeSources) {
    const template = templatesById.get(source.templateId);
    const budget =
      source.poeBudgetWatts ??
      template?.poeBudgetWatts ??
      parsePoeBudgetFromText(source.notes) ??
      parsePoeBudgetFromText(template?.notes);
    if (!budget || budget <= 0) continue;

    const sourcePorts = getAllPorts(source);
    const poweredDevices = new Map<string, PlacedDevice>();
    for (const cable of uniqueCables) {
      const sourceSides: Array<{ portId: string; otherDeviceId: string }> = [];
      if (cable.fromDeviceId === source.id) {
        sourceSides.push({
          portId: cable.fromPortId,
          otherDeviceId: cable.toDeviceId,
        });
      }
      if (cable.toDeviceId === source.id) {
        sourceSides.push({
          portId: cable.toPortId,
          otherDeviceId: cable.fromDeviceId,
        });
      }
      for (const side of sourceSides) {
        const sourcePort = sourcePorts.find((port) => port.id === side.portId);
        if (!sourcePort || !isPoePort(sourcePort)) continue;
        const otherDevice = deviceById.get(side.otherDeviceId);
        if (!otherDevice || otherDevice.id === source.id) continue;
        // A PoE-capable switch port supplies power regardless of how the
        // powered device labels its own LAN port.
        if (otherDevice.category === 'network') continue;
        poweredDevices.set(otherDevice.id, otherDevice);
      }
    }

    if (poweredDevices.size === 0) continue;
    let loadWatts = 0;
    for (const powered of poweredDevices.values()) {
      const power = getDevicePowerWatts(powered, templatesById.get(powered.templateId));
      loadWatts += typeof power === 'number' ? power : DEFAULT_POE_DEVICE_WATTS;
    }
    const percent = Math.round((loadWatts / budget) * 100);
    const sourceName = deviceName(source);
    const id = `preflight-poe-${source.id}`;
    if (loadWatts > budget + 0.01) {
      issues.push({
        id,
        cableId: '',
        severity: 'error',
        ruleId: 'poe-budget',
        category: 'preflight',
        title: `PoE Budget Exceeded on ${sourceName}`,
        message: `${sourceName} supplies ${describeWatts(loadWatts)} to ${poweredDevices.size} PoE device${poweredDevices.size === 1 ? '' : 's'}, above its ${describeWatts(budget)} budget (${percent}%).`,
        recommendation:
          'Disconnect PoE loads, add a PoE switch or injector, or power some devices locally.',
        fromDeviceId: source.id,
        fromPortName: '',
        toDeviceId: source.id,
        toPortName: '',
      });
    } else if (loadWatts > budget * 0.8) {
      issues.push({
        id,
        cableId: '',
        severity: 'warning',
        ruleId: 'poe-budget',
        category: 'preflight',
        title: `PoE Budget Above 80% on ${sourceName}`,
        message: `${sourceName} supplies ${describeWatts(loadWatts)} to ${poweredDevices.size} PoE device${poweredDevices.size === 1 ? '' : 's'} (${percent}% of its ${describeWatts(budget)} budget). Startup and cable losses need headroom.`,
        recommendation: 'Keep PoE load at or below 80% of the switch budget, or add another PoE source.',
        fromDeviceId: source.id,
        fromPortName: '',
        toDeviceId: source.id,
        toPortName: '',
      });
    }
  }

  // -------------------------------------------------------------------------
  // 6 & 7. Video bandwidth and video cable distance
  // -------------------------------------------------------------------------
  for (const cable of uniqueCables) {
    const fromDev = deviceById.get(cable.fromDeviceId);
    const toDev = deviceById.get(cable.toDeviceId);
    if (!fromDev || !toDev) continue;
    const fromPort = getAllPorts(fromDev).find((port) => port.id === cable.fromPortId);
    const toPort = getAllPorts(toDev).find((port) => port.id === cable.toPortId);
    if (!fromPort || !toPort) continue;

    const isVideo =
      cable.signalCategory === 'video' ||
      fromPort.signalCategory === 'video' ||
      toPort.signalCategory === 'video';
    if (!isVideo) continue;

    let srcDev = fromDev;
    let srcPort = fromPort;
    let sinkDev = toDev;
    let sinkPort = toPort;
    if (
      (fromPort.direction === 'input' && toPort.direction === 'output') ||
      (fromPort.direction === 'input' && toPort.direction === 'bidirectional')
    ) {
      srcDev = toDev;
      srcPort = toPort;
      sinkDev = fromDev;
      sinkPort = fromPort;
    }

    const srcFormat = getPortFormat(srcDev, srcPort, templatesById);
    const sinkFormat = getPortFormat(sinkDev, sinkPort, templatesById);
    const srcMbps = parseBandwidthMbps(srcFormat);
    const sinkMbps = parseBandwidthMbps(sinkFormat);

    if (srcMbps !== null && sinkMbps !== null && srcMbps > sinkMbps * 1.08) {
      issues.push({
        id: `preflight-video-bw-${cable.id}`,
        cableId: cable.id,
        severity: 'warning',
        ruleId: 'video-bandwidth',
        category: 'preflight',
        title: 'Video Bandwidth Exceeds Sink Capability',
        message: `Cable ${cable.cableIdTag} sends ${srcFormat} from ${deviceName(srcDev)} ${srcPort.name} (${formatBandwidth(srcMbps)}) to ${deviceName(sinkDev)} ${sinkPort.name}, which supports ${sinkFormat} (${formatBandwidth(sinkMbps)}). The image may blank or downscale.`,
        recommendation:
          'Lower the source format or route the signal through a scaler rated for the source bandwidth.',
        fromDeviceId: srcDev.id,
        fromPortName: srcPort.name,
        toDeviceId: sinkDev.id,
        toPortName: sinkPort.name,
      });
    }

    if (cable.lineStyle === 'wireless') continue;
    const lengthMeters =
      typeof cable.lengthMeters === 'number' && Number.isFinite(cable.lengthMeters)
        ? Math.max(0, cable.lengthMeters)
        : null;
    if (lengthMeters === null) continue;

    const connectors = [srcPort.connectorType, sinkPort.connectorType];
    const hasConnector = (connector: PortDefinition['connectorType']) =>
      connectors.includes(connector);
    if (hasConnector('Fiber')) continue;

    const is4k = is4kVideo(srcFormat, srcMbps);
    let limitMeters: number | null = null;
    let mediumLabel = '';
    let recommendation = '';
    if (
      hasConnector('HDBaseT') ||
      (srcPort.connectorType === 'RJ45' && sinkPort.connectorType === 'RJ45')
    ) {
      limitMeters = is4k ? 70 : 100;
      mediumLabel = is4k ? 'HDBaseT / DTP category cable (4K)' : 'HDBaseT / DTP category cable (1080p)';
      recommendation =
        'Keep 4K runs within 230 ft (70 m) and 1080p runs within 328 ft (100 m), or use a fiber extender.';
    } else if (hasConnector('HDMI')) {
      limitMeters = is4k ? 4.6 : 15.2;
      mediumLabel = is4k ? 'passive HDMI (4K)' : 'passive HDMI (1080p)';
      recommendation = 'Use an active optical HDMI cable or an HDBaseT / AV-over-IP extender.';
    } else if (hasConnector('SDI')) {
      limitMeters = is4k ? 70 : 91.44;
      mediumLabel = 'SDI coax';
      recommendation = 'Use fiber extension or an SDI equalizer / reclocker rated for this run.';
    }

    if (limitMeters !== null && lengthMeters > limitMeters + 0.01) {
      const formatText = srcFormat || 'video';
      issues.push({
        id: `preflight-video-distance-${cable.id}`,
        cableId: cable.id,
        severity: 'warning',
        ruleId: 'video-distance',
        category: 'preflight',
        title: 'Video Cable Exceeds Recommended Distance',
        message: `Cable ${cable.cableIdTag} (${deviceName(srcDev)} → ${deviceName(sinkDev)}, ${formatText}) runs ${describeLength(lengthMeters)}, above the ${describeLength(limitMeters)} guideline for ${mediumLabel}. Long runs can cause dropouts or no image.`,
        recommendation,
        fromDeviceId: srcDev.id,
        fromPortName: srcPort.name,
        toDeviceId: sinkDev.id,
        toPortName: sinkPort.name,
      });
    }
  }

  // -------------------------------------------------------------------------
  // 8. Rack circuit power load
  // -------------------------------------------------------------------------
  interface RackGroup {
    name: string;
    devices: PlacedDevice[];
  }
  const rackGroups = new Map<string, RackGroup>();
  for (const device of uniqueDevices) {
    const base = normalizeBaseLocation(device.location);
    if (!base) continue;
    const isRackMounted =
      /rack/i.test(base) ||
      device.rackUnitPosition !== undefined ||
      device.rackShelfId !== undefined ||
      ((device.rackUnits || 0) > 0 && /rack/i.test(device.location || ''));
    if (!isRackMounted) continue;
    const key = base.toLowerCase();
    const group = rackGroups.get(key);
    if (group) group.devices.push(device);
    else rackGroups.set(key, { name: base, devices: [device] });
  }

  for (const [key, group] of rackGroups) {
    let totalWatts = 0;
    let heaviest: PlacedDevice | null = null;
    let heaviestWatts = -1;
    for (const device of group.devices) {
      const watts =
        getDevicePowerWatts(device, templatesById.get(device.templateId)) || 0;
      totalWatts += watts;
      if (watts > heaviestWatts) {
        heaviest = device;
        heaviestWatts = watts;
      }
    }
    if (!heaviest || totalWatts <= RACK_CIRCUIT_WARN_WATTS) continue;
    const isOverload = totalWatts > RACK_CIRCUIT_WATTS;
    const percent = Math.round((totalWatts / RACK_CIRCUIT_WATTS) * 100);
    issues.push({
      id: `preflight-rack-power-${slug(key)}`,
      cableId: '',
      severity: isOverload ? 'error' : 'warning',
      ruleId: 'rack-power',
      category: 'preflight',
      title: isOverload ? 'Rack Circuit Overload' : 'Rack Circuit Load Above 80%',
      message: `Rack "${group.name}" has ${describeWatts(totalWatts)} connected across ${group.devices.length} devices — ${percent}% of a ${RACK_CIRCUIT_AMPS} A / ${RACK_CIRCUIT_VOLTAGE} V circuit (${RACK_CIRCUIT_WATTS.toLocaleString('en-US')} W). The 80% continuous limit is ${RACK_CIRCUIT_WARN_WATTS.toLocaleString('en-US')} W.`,
      recommendation:
        'Split the load across another circuit or move high-power devices to a separate rack circuit.',
      fromDeviceId: heaviest.id,
      fromPortName: '',
      toDeviceId: heaviest.id,
      toPortName: '',
    });
  }

  return { issues };
}

/** Returns rules disabled with a written reason. Blank reasons do not disable a rule. */
export function getDisabledPreflightRuleIds(
  settings: PreflightSettings | null | undefined
): Set<PreflightRuleId> {
  const disabled = new Set<PreflightRuleId>();
  const rules = settings?.disabledRules;
  if (!rules) return disabled;
  for (const rule of PREFLIGHT_RULES) {
    const exception = rules[rule.id];
    if (exception && exception.reason.trim().length > 0) {
      disabled.add(rule.id);
    }
  }
  return disabled;
}

export function setPreflightRuleDisabled(
  settings: PreflightSettings | undefined,
  ruleId: PreflightRuleId,
  reason: string
): PreflightSettings {
  const trimmed = reason.trim();
  if (!trimmed) return settings || {};
  return {
    ...(settings || {}),
    disabledRules: {
      ...(settings?.disabledRules || {}),
      [ruleId]: {
        reason: trimmed,
        disabledAt: new Date().toISOString(),
      },
    },
  };
}

export function clearPreflightRuleDisabled(
  settings: PreflightSettings | undefined,
  ruleId: PreflightRuleId
): PreflightSettings {
  if (!settings?.disabledRules || !(ruleId in settings.disabledRules)) {
    return settings || {};
  }
  const nextDisabled = { ...settings.disabledRules };
  delete nextDisabled[ruleId];
  return { ...settings, disabledRules: nextDisabled };
}
