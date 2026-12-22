import {
  CableConnection,
  EuroblockDisplayMode,
  PlacedDevice,
  PortDefinition,
  SignalCategory,
  ValidationIssue,
} from '../types/cad';
import type { LayoutCheckItem } from './layoutHealth';
import {
  calculateRequiredHorizontalGap,
  getDeviceLayout,
  MIN_VERTICAL_DEVICE_GAP,
} from './cadLayout';
import { buildWiredPortMap } from './euroblock';
import { generateSmartCableTag } from './cableLabeling';
import { resolveCableEndpoints } from './portUtils';
import {
  checkPortCompatibility,
  isPowerPort,
  validateAllCables,
  validateCable,
} from './validation';

export interface SheetBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface CableFixUpdate {
  cableId: string;
  updates: Partial<CableConnection>;
}

export interface DeviceFixUpdate {
  deviceId: string;
  updates: Partial<PlacedDevice>;
}

export interface ValidationFixAction {
  label: string;
  summary: string;
  cableUpdates: CableFixUpdate[];
  deviceUpdates: DeviceFixUpdate[];
}

export interface IssueFixPlan {
  primary: ValidationFixAction;
  similar?: ValidationFixAction;
}

export interface ValidationFixContext {
  /** All project devices (needed for cross-sheet and preflight fixes). */
  devices: PlacedDevice[];
  /** All project cables, unique by id. */
  cables: CableConnection[];
  /** Devices on the active sheet (spacing fixes fall back to `devices`). */
  sheetDevices?: PlacedDevice[];
  /** Cables on the active sheet (spacing fixes fall back to `cables`). */
  sheetCables?: CableConnection[];
  euroblockMode?: EuroblockDisplayMode;
  bounds?: SheetBounds;
}

export interface AutoWireChainOptions {
  devices: PlacedDevice[];
  cables: CableConnection[];
  colorForCategory: (category: SignalCategory) => string;
  lengthUnit?: CableConnection['lengthUnit'];
  lineStyle?: CableConnection['lineStyle'];
  lengthMeters?: number;
  /** Limit pairing to these devices (for example, the current selection). */
  scopeDeviceIds?: string[];
  /** Deterministic IDs for tests or callers that need their own numbering. */
  createId?: (index: number) => string;
}

export interface AutoWirePair {
  cableId: string;
  cableIdTag: string;
  fromDeviceId: string;
  fromPortId: string;
  toDeviceId: string;
  toPortId: string;
  signalCategory: SignalCategory;
}

export interface AutoWireChainPlan {
  additions: CableConnection[];
  pairs: AutoWirePair[];
}

const PORT_FIX_ISSUE_PATTERN =
  /^(?:err-dir-(?:out-out|in-in)-|err-spk-to-line-|err-line-to-mic-|warn-mic-to-line-|err-70v-to-8ohm-|warn-hdmi-sdi-|warn-hdbaset-|err-dante-analog-|err-ac-to-dc-|warn-category-mismatch-)/;

function getAllPorts(device: PlacedDevice): PortDefinition[] {
  const seen = new Set<string>();
  const ports: PortDefinition[] = [];
  for (const port of [...device.inputs, ...device.outputs]) {
    if (seen.has(port.id)) continue;
    seen.add(port.id);
    ports.push(port);
  }
  return ports;
}

function findPort(device: PlacedDevice, portId: string): PortDefinition | undefined {
  return device.inputs.find((p) => p.id === portId) || device.outputs.find((p) => p.id === portId);
}

function portKey(deviceId: string, portId: string): string {
  return `${deviceId}::${portId}`;
}

function deviceLabel(device: PlacedDevice): string {
  return device.customName?.trim() || device.deviceTag?.trim() || device.model || device.id;
}

function cableLabel(cable: CableConnection): string {
  return cable.cableIdTag?.trim() || cable.id;
}

function formatList(items: string[], max = 3): string {
  if (items.length <= max) return items.join(', ');
  return `${items.slice(0, max).join(', ')} +${items.length - max} more`;
}

function areSimilarDevices(a: PlacedDevice, b: PlacedDevice): boolean {
  if (a.id === b.id) return true;
  if (a.templateId && a.templateId === b.templateId) return true;
  return Boolean(
    a.model &&
      a.model.trim().toLowerCase() === b.model.trim().toLowerCase() &&
      a.manufacturer.trim().toLowerCase() === b.manufacturer.trim().toLowerCase()
  );
}

function electricalIssueKind(issueId: string, cableId: string): string {
  const suffix = `-${cableId}`;
  return issueId.endsWith(suffix) ? issueId.slice(0, -suffix.length) : issueId;
}

function occupiedPortKeys(
  cables: CableConnection[],
  excludeCableId?: string,
  reserved?: ReadonlySet<string>
): Set<string> {
  const occupied = new Set<string>(reserved ?? []);
  for (const cable of cables) {
    if (excludeCableId && cable.id === excludeCableId) continue;
    occupied.add(portKey(cable.fromDeviceId, cable.fromPortId));
    occupied.add(portKey(cable.toDeviceId, cable.toPortId));
  }
  return occupied;
}

function signalCategoryForPair(
  fromPort: PortDefinition,
  toPort: PortDefinition,
  preferred: SignalCategory
): SignalCategory {
  if (fromPort.signalCategory === toPort.signalCategory) return fromPort.signalCategory;
  const pair = new Set([fromPort.signalCategory, toPort.signalCategory]);
  if (
    pair.has('network') &&
    pair.has('dante') &&
    (preferred === 'network' || preferred === 'dante')
  ) {
    return preferred;
  }
  if (
    pair.has('usb') &&
    pair.has('video') &&
    fromPort.connectorType === 'USB-C' &&
    toPort.connectorType === 'USB-C' &&
    (preferred === 'usb' || preferred === 'video')
  ) {
    return preferred;
  }
  return fromPort.signalCategory;
}

interface PortMatchResult {
  update: CableFixUpdate;
  cableTag: string;
  fromLabel: string;
  toLabel: string;
}

interface PortPairCandidate {
  fromDevice: PlacedDevice;
  fromPort: PortDefinition;
  toDevice: PlacedDevice;
  toPort: PortDefinition;
  score: number;
  updates: Partial<CableConnection>;
}

function findPortMatchForCable(
  cable: CableConnection,
  devices: PlacedDevice[],
  cables: CableConnection[],
  reserved?: ReadonlySet<string>
): PortMatchResult | null {
  const fromDev = devices.find((d) => d.id === cable.fromDeviceId);
  const toDev = devices.find((d) => d.id === cable.toDeviceId);
  if (!fromDev || !toDev) return null;

  const occupied = occupiedPortKeys(cables, cable.id, reserved);
  const fromPorts = getAllPorts(fromDev);
  const toPorts = getAllPorts(toDev);
  const fromOriginalIndex = Math.max(0, fromPorts.findIndex((p) => p.id === cable.fromPortId));
  const toOriginalIndex = Math.max(0, toPorts.findIndex((p) => p.id === cable.toPortId));
  const candidates: PortPairCandidate[] = [];

  const evaluate = (
    srcDevice: PlacedDevice,
    srcPort: PortDefinition,
    sinkDevice: PlacedDevice,
    sinkPort: PortDefinition,
    swapped: boolean
  ) => {
    if (srcDevice.id === sinkDevice.id) return;
    // Cross-sheet links carry sheet ids, terminal points, and termination data per end;
    // swapping the endpoints would desynchronize those fields, so only port swaps are safe.
    if (swapped && (cable.isCrossSheet || (cable.fromSheetId && cable.toSheetId && cable.fromSheetId !== cable.toSheetId))) {
      return;
    }
    if (!checkPortCompatibility(srcPort, sinkPort)) return;
    if (occupied.has(portKey(srcDevice.id, srcPort.id))) return;
    if (occupied.has(portKey(sinkDevice.id, sinkPort.id))) return;
    if (
      !swapped &&
      srcDevice.id === cable.fromDeviceId &&
      srcPort.id === cable.fromPortId &&
      sinkDevice.id === cable.toDeviceId &&
      sinkPort.id === cable.toPortId
    ) {
      return;
    }

    const nextCategory = signalCategoryForPair(srcPort, sinkPort, cable.signalCategory);
    const updates: Partial<CableConnection> = {
      fromDeviceId: srcDevice.id,
      fromPortId: srcPort.id,
      toDeviceId: sinkDevice.id,
      toPortId: sinkPort.id,
    };
    if (nextCategory !== cable.signalCategory) {
      updates.signalCategory = nextCategory;
      updates.cableType = `${srcPort.connectorType} Cable`;
      // Old cable model, length estimate, and termination details belong to the old signal family.
      updates.cableModelId = undefined;
      updates.cableModelName = undefined;
      updates.cableManufacturer = undefined;
      updates.cablePartNumber = undefined;
      updates.lengthEstimate = undefined;
      updates.fromTerminationDetailId = undefined;
      updates.toTerminationDetailId = undefined;
    }

    const testCable: CableConnection = { ...cable, ...updates };
    if (validateCable(testCable, devices).length > 0) return;

    let score = swapped ? 0 : 100;
    if (!swapped) {
      if (srcDevice.id === cable.fromDeviceId && srcPort.id === cable.fromPortId) score += 40;
      if (sinkDevice.id === cable.toDeviceId && sinkPort.id === cable.toPortId) score += 40;
    } else {
      // After swapping endpoints, the original "from" port becomes the new sink.
      if (sinkDevice.id === cable.fromDeviceId && sinkPort.id === cable.fromPortId) score += 35;
      if (srcDevice.id === cable.toDeviceId && srcPort.id === cable.toPortId) score += 35;
    }
    if (nextCategory === cable.signalCategory) score += 8;

    const srcIndex = getAllPorts(srcDevice).findIndex((p) => p.id === srcPort.id);
    const sinkIndex = getAllPorts(sinkDevice).findIndex((p) => p.id === sinkPort.id);
    if (srcDevice.id === fromDev.id) score -= Math.abs(srcIndex - fromOriginalIndex) * 0.05;
    if (sinkDevice.id === toDev.id) score -= Math.abs(sinkIndex - toOriginalIndex) * 0.05;

    candidates.push({
      fromDevice: srcDevice,
      fromPort: srcPort,
      toDevice: sinkDevice,
      toPort: sinkPort,
      score,
      updates,
    });
  };

  // Original orientation: replace one or both ends on their current devices.
  for (const srcPort of fromPorts) {
    if (srcPort.direction === 'input') continue;
    for (const sinkPort of toPorts) {
      if (sinkPort.direction === 'output') continue;
      evaluate(fromDev, srcPort, toDev, sinkPort, false);
    }
  }

  // Swapped orientation: reverse the cable so an output on the old target feeds an input on the old source.
  for (const srcPort of toPorts) {
    if (srcPort.direction === 'input') continue;
    for (const sinkPort of fromPorts) {
      if (sinkPort.direction === 'output') continue;
      evaluate(toDev, srcPort, fromDev, sinkPort, true);
    }
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.score - a.score);
  const best = candidates[0];
  return {
    update: { cableId: cable.id, updates: best.updates },
    cableTag: cableLabel(cable),
    fromLabel: `${deviceLabel(best.fromDevice)} ${best.fromPort.name}`,
    toLabel: `${deviceLabel(best.toDevice)} ${best.toPort.name}`,
  };
}

function addUpdateEndpointsToSet(set: Set<string>, updates: Partial<CableConnection>): void {
  if (updates.fromDeviceId && updates.fromPortId) {
    set.add(portKey(updates.fromDeviceId, updates.fromPortId));
  }
  if (updates.toDeviceId && updates.toPortId) {
    set.add(portKey(updates.toDeviceId, updates.toPortId));
  }
}

function mergeCableUpdates(updates: CableFixUpdate[]): CableFixUpdate[] {
  const byCable = new Map<string, Partial<CableConnection>>();
  for (const update of updates) {
    const existing = byCable.get(update.cableId);
    byCable.set(update.cableId, existing ? { ...existing, ...update.updates } : { ...update.updates });
  }
  return Array.from(byCable.entries()).map(([cableId, merged]) => ({
    cableId,
    updates: merged,
  }));
}

function buildElectricalFixPlan(
  issue: ValidationIssue,
  devices: PlacedDevice[],
  cables: CableConnection[]
): IssueFixPlan | null {
  const cable = cables.find((c) => c.id === issue.cableId);
  if (!cable) return null;

  const primaryResult = findPortMatchForCable(cable, devices, cables);
  if (!primaryResult) return null;

  const primary: ValidationFixAction = {
    label: 'Match Ports',
    summary: `Reconnected ${primaryResult.cableTag}: ${primaryResult.fromLabel} → ${primaryResult.toLabel}.`,
    cableUpdates: [primaryResult.update],
    deviceUpdates: [],
  };

  const kind = electricalIssueKind(issue.id, cable.id);
  const primaryDevices = [cable.fromDeviceId, cable.toDeviceId]
    .map((id) => devices.find((d) => d.id === id))
    .filter((d): d is PlacedDevice => Boolean(d));
  const reserved = new Set<string>();
  addUpdateEndpointsToSet(reserved, primaryResult.update.updates);

  const similarResults: PortMatchResult[] = [];
  for (const other of cables) {
    if (other.id === cable.id) continue;
    const otherFrom = devices.find((d) => d.id === other.fromDeviceId);
    const otherTo = devices.find((d) => d.id === other.toDeviceId);
    if (!otherFrom || !otherTo) continue;

    const matchesKind = validateCable(other, devices).some(
      (otherIssue) => electricalIssueKind(otherIssue.id, other.id) === kind
    );
    if (!matchesKind) continue;

    const similarDevice = [otherFrom, otherTo].some((candidate) =>
      primaryDevices.some((primaryDevice) => areSimilarDevices(primaryDevice, candidate))
    );
    if (!similarDevice) continue;

    const result = findPortMatchForCable(other, devices, cables, reserved);
    if (!result) continue;
    similarResults.push(result);
    addUpdateEndpointsToSet(reserved, result.update.updates);
  }

  if (similarResults.length === 0) return { primary };

  const allResults = [primaryResult, ...similarResults];
  const tags = allResults.map((result) => result.cableTag);
  const similar: ValidationFixAction = {
    label: `Fix All (${allResults.length})`,
    summary: `Matched ports on ${allResults.length} cables (${formatList(tags)}).`,
    cableUpdates: mergeCableUpdates(allResults.map((result) => result.update)),
    deviceUpdates: [],
  };
  return { primary, similar };
}

interface SwitchEndpoint {
  cable: CableConnection;
  side: 'from' | 'to';
  port: PortDefinition;
}

interface SwitchPortFixResult {
  updates: CableFixUpdate[];
  details: string[];
}

function buildSwitchPortFixForDevice(
  sw: PlacedDevice,
  devices: PlacedDevice[],
  cables: CableConnection[],
  explicitPortId?: string
): SwitchPortFixResult | null {
  const swPorts = getAllPorts(sw);
  const dataPorts = swPorts.filter((p) => !isPowerPort(p));
  if (dataPorts.length < 2) return null;

  const endpoints: SwitchEndpoint[] = [];
  for (const cable of cables) {
    if (cable.fromDeviceId === sw.id) {
      const port = swPorts.find((p) => p.id === cable.fromPortId);
      if (port && !isPowerPort(port)) endpoints.push({ cable, side: 'from', port });
    }
    if (cable.toDeviceId === sw.id) {
      const port = swPorts.find((p) => p.id === cable.toPortId);
      if (port && !isPowerPort(port)) endpoints.push({ cable, side: 'to', port });
    }
  }

  const byPort = new Map<string, SwitchEndpoint[]>();
  for (const endpoint of endpoints) {
    const group = byPort.get(endpoint.port.id);
    if (group) group.push(endpoint);
    else byPort.set(endpoint.port.id, [endpoint]);
  }

  const portOrder = new Map(dataPorts.map((port, index) => [port.id, index]));
  const duplicateGroups = Array.from(byPort.entries())
    .filter(([portId, group]) => group.length > 1 && (!explicitPortId || portId === explicitPortId))
    .sort((a, b) => (portOrder.get(a[0]) ?? 0) - (portOrder.get(b[0]) ?? 0))
    .map(([, group]) => group);
  if (duplicateGroups.length === 0) return null;

  const occupied = new Set(dataPorts.map((p) => p.id).filter((id) => byPort.has(id)));
  const updates: CableFixUpdate[] = [];
  const details: string[] = [];

  for (const group of duplicateGroups) {
    // Keep the first cable on the occupied port and move the extra connections.
    for (let i = 1; i < group.length; i++) {
      const endpoint = group[i];
      const otherDeviceId =
        endpoint.side === 'from' ? endpoint.cable.toDeviceId : endpoint.cable.fromDeviceId;
      const otherPortId =
        endpoint.side === 'from' ? endpoint.cable.toPortId : endpoint.cable.fromPortId;
      const otherDevice = devices.find((d) => d.id === otherDeviceId);
      const otherPort = otherDevice ? findPort(otherDevice, otherPortId) : undefined;
      if (!otherDevice || !otherPort) continue;

      const candidates = dataPorts
        .map((port, index) => ({
          port,
          index,
          score:
            (port.connectorType === endpoint.port.connectorType ? 10 : 0) +
            (port.signalCategory === endpoint.port.signalCategory ? 8 : 0) +
            (port.direction === endpoint.port.direction ? 2 : 0),
        }))
        .filter(({ port }) => !occupied.has(port.id))
        .sort((a, b) => b.score - a.score || a.index - b.index);

      for (const candidate of candidates) {
        const compatible =
          endpoint.side === 'from'
            ? checkPortCompatibility(candidate.port, otherPort)
            : checkPortCompatibility(otherPort, candidate.port);
        if (!compatible) continue;

        const updatedFields: Partial<CableConnection> =
          endpoint.side === 'from'
            ? { fromPortId: candidate.port.id }
            : { toPortId: candidate.port.id };
        const testCable: CableConnection = { ...endpoint.cable, ...updatedFields };
        if (validateCable(testCable, devices).length > 0) continue;

        occupied.add(candidate.port.id);
        updates.push({ cableId: endpoint.cable.id, updates: updatedFields });
        const tag = cableLabel(endpoint.cable);
        details.push(`${tag} → ${candidate.port.name}`);
        break;
      }
    }
  }

  if (updates.length === 0) return null;
  return { updates, details };
}

function buildSwitchIssueFixPlan(
  issue: ValidationIssue,
  devices: PlacedDevice[],
  cables: CableConnection[]
): IssueFixPlan | null {
  const sw = devices.find((d) => d.id === issue.fromDeviceId);
  if (!sw) return null;

  const namedPort = getAllPorts(sw).find((p) => p.name === issue.fromPortName);
  const primaryResult = namedPort
    ? buildSwitchPortFixForDevice(sw, devices, cables, namedPort.id)
    : buildSwitchPortFixForDevice(sw, devices, cables);
  if (!primaryResult) return null;

  const movedCount = primaryResult.updates.length;
  const primary: ValidationFixAction = {
    label: movedCount === 1 ? 'Move to Free Port' : 'Move to Free Ports',
    summary: `Moved ${movedCount} extra cable${movedCount === 1 ? '' : 's'} off ${deviceLabel(sw)} to free ports (${formatList(primaryResult.details)}).`,
    cableUpdates: primaryResult.updates,
    deviceUpdates: [],
  };

  const similarUpdates: CableFixUpdate[] = [...primaryResult.updates];
  const similarDetails: string[] = [...primaryResult.details];
  let fixedSwitches = 1;

  for (const other of devices) {
    if (other.id === sw.id) continue;
    if (other.category !== 'network') continue;
    if (!areSimilarDevices(sw, other)) continue;
    if (getAllPorts(other).filter((p) => !isPowerPort(p)).length < 2) continue;

    const result = buildSwitchPortFixForDevice(other, devices, cables);
    if (!result) continue;
    similarUpdates.push(...result.updates);
    similarDetails.push(...result.details);
    fixedSwitches++;
  }

  if (fixedSwitches === 1) return { primary };

  const mergedUpdates = mergeCableUpdates(similarUpdates);
  const similar: ValidationFixAction = {
    label: `Fix All (${fixedSwitches})`,
    summary: `Moved extra cables to free ports on ${fixedSwitches} similar switches (${formatList(similarDetails, 4)}).`,
    cableUpdates: mergedUpdates,
    deviceUpdates: [],
  };
  return { primary, similar };
}

function ipKey(device: PlacedDevice): string {
  return (device.commissioning?.verifiedIp || device.ipAddress || '').trim().toLowerCase();
}

function nextFreeIpv4(startIp: string, used: ReadonlySet<string>): string | null {
  const match = startIp.trim().match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!match) return null;
  const octets = match.slice(1).map((part) => Number(part));
  if (octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  const prefix = `${octets[0]}.${octets[1]}.${octets[2]}`;
  const startHost = octets[3];
  for (let step = 1; step < 254; step++) {
    const host = ((startHost - 1 + step) % 254) + 1;
    const candidate = `${prefix}.${host}`;
    if (!used.has(candidate)) return candidate;
  }
  return null;
}

function buildDuplicateIpFix(
  issue: ValidationIssue,
  devices: PlacedDevice[]
): ValidationFixAction | null {
  const first = devices.find((d) => d.id === issue.fromDeviceId);
  const key = first ? ipKey(first) : '';
  if (!key) return null;
  const group = devices.filter((d) => ipKey(d) === key);
  if (group.length < 2) return null;

  const used = new Set<string>();
  for (const device of devices) {
    const ip = device.ipAddress?.trim();
    if (ip) used.add(ip.toLowerCase());
    const verified = device.commissioning?.verifiedIp?.trim();
    if (verified) used.add(verified.toLowerCase());
  }

  const updates: DeviceFixUpdate[] = [];
  const details: string[] = [];
  for (const device of group.slice(1)) {
    const current = device.commissioning?.verifiedIp || device.ipAddress || key;
    const nextIp = nextFreeIpv4(current, used);
    if (!nextIp) continue;
    used.add(nextIp);
    const nextUpdates: Partial<PlacedDevice> = { ipAddress: nextIp };
    if (device.commissioning?.verifiedIp) {
      nextUpdates.commissioning = { ...device.commissioning, verifiedIp: nextIp };
    }
    updates.push({ deviceId: device.id, updates: nextUpdates });
    details.push(`${deviceLabel(device)} → ${nextIp}`);
  }

  if (updates.length === 0) return null;
  const count = updates.length;
  return {
    label: count === 1 ? 'Assign Free IP' : `Assign ${count} Free IPs`,
    summary: `Assigned ${count === 1 ? 'a free IP address' : 'free IP addresses'}: ${formatList(details)}.`,
    cableUpdates: [],
    deviceUpdates: updates,
  };
}

function buildDuplicateHostnameFix(
  issue: ValidationIssue,
  devices: PlacedDevice[]
): ValidationFixAction | null {
  const first = devices.find((d) => d.id === issue.fromDeviceId);
  const base = first?.hostname?.trim() || '';
  const key = base.toLowerCase();
  if (!key) return null;
  const group = devices.filter((d) => (d.hostname || '').trim().toLowerCase() === key);
  if (group.length < 2) return null;

  const used = new Set<string>();
  for (const device of devices) {
    const hostname = (device.hostname || '').trim().toLowerCase();
    if (hostname) used.add(hostname);
  }

  const updates: DeviceFixUpdate[] = [];
  const details: string[] = [];
  for (const device of group.slice(1)) {
    let nextHostname = '';
    for (let suffix = 2; suffix < 1000; suffix++) {
      const dot = base.indexOf('.');
      nextHostname =
        dot > 0 ? `${base.slice(0, dot)}-${suffix}${base.slice(dot)}` : `${base}-${suffix}`;
      if (!used.has(nextHostname.toLowerCase())) break;
    }
    if (!nextHostname || used.has(nextHostname.toLowerCase())) continue;
    used.add(nextHostname.toLowerCase());
    updates.push({ deviceId: device.id, updates: { hostname: nextHostname } });
    details.push(`${deviceLabel(device)} → ${nextHostname}`);
  }

  if (updates.length === 0) return null;
  const count = updates.length;
  return {
    label: count === 1 ? 'Assign Unique Name' : `Assign ${count} Unique Names`,
    summary: `Renamed duplicate ${count === 1 ? 'hostname' : 'hostnames'}: ${formatList(details)}.`,
    cableUpdates: [],
    deviceUpdates: updates,
  };
}

function countSpacingWarningsForSheet(
  ctx: ValidationFixContext,
  sheetDevices: PlacedDevice[],
  sheetCables: CableConnection[]
): number {
  const sheetIds = new Set(sheetDevices.map((entry) => entry.id));
  const mergedDevices = [
    ...ctx.devices.filter((entry) => !sheetIds.has(entry.id)),
    ...sheetDevices,
  ];
  return validateAllCables(
    mergedDevices,
    sheetCables,
    sheetDevices,
    ctx.euroblockMode
  ).filter(
    (entry) =>
      entry.id.startsWith('warn-clearance-') ||
      entry.id.startsWith('warn-v-clearance-')
  ).length;
}

function buildSpacingFix(
  issue: ValidationIssue,
  ctx: ValidationFixContext
): ValidationFixAction | null {
  const sheetDevices = ctx.sheetDevices ?? ctx.devices;
  const sheetCables = ctx.sheetCables ?? ctx.cables;
  const devA = sheetDevices.find((d) => d.id === issue.fromDeviceId);
  const devB = sheetDevices.find((d) => d.id === issue.toDeviceId);
  if (!devA || !devB) return null;

  const wiredMap = buildWiredPortMap(sheetCables);
  const aLayout = getDeviceLayout(devA, {
    wiredPortIds: wiredMap.get(devA.id),
    euroblockMode: ctx.euroblockMode,
  });
  const bLayout = getDeviceLayout(devB, {
    wiredPortIds: wiredMap.get(devB.id),
    euroblockMode: ctx.euroblockMode,
  });
  const bounds = ctx.bounds;

  const moveDevice = (device: PlacedDevice, updates: Partial<PlacedDevice>): PlacedDevice[] =>
    sheetDevices.map((entry) =>
      entry.id === device.id ? { ...entry, ...updates } : entry
    );
  const countSpacingIssues = (candidateSheetDevices: PlacedDevice[]): number =>
    countSpacingWarningsForSheet(ctx, candidateSheetDevices, sheetCables);
  const beforeCount = countSpacingIssues(sheetDevices);
  const candidates: Array<{ action: ValidationFixAction; afterCount: number }> = [];

  if (issue.id.startsWith('warn-v-clearance-')) {
    const top = devA.y <= devB.y ? devA : devB;
    const bottom = top === devA ? devB : devA;
    const topLayout = top === devA ? aLayout : bLayout;
    const bottomLayout = top === devA ? bLayout : aLayout;
    const gap = MIN_VERTICAL_DEVICE_GAP;

    const moveBottomY = Math.ceil(top.y + topLayout.totalHeight + gap);
    if (
      (!bounds || moveBottomY + bottomLayout.totalHeight <= bounds.maxY) &&
      moveBottomY !== bottom.y
    ) {
      const nextDevices = moveDevice(bottom, { y: moveBottomY });
      candidates.push({
        action: {
          label: 'Fix Spacing',
          summary: `Moved ${deviceLabel(bottom)} down to clear ${deviceLabel(top)}.`,
          cableUpdates: [],
          deviceUpdates: [{ deviceId: bottom.id, updates: { y: moveBottomY } }],
        },
        afterCount: countSpacingIssues(nextDevices),
      });
    }

    const moveTopY = Math.floor(bottom.y - gap - topLayout.totalHeight);
    if ((!bounds || moveTopY >= bounds.minY) && moveTopY !== top.y) {
      const nextDevices = moveDevice(top, { y: moveTopY });
      candidates.push({
        action: {
          label: 'Fix Spacing',
          summary: `Moved ${deviceLabel(top)} up to clear ${deviceLabel(bottom)}.`,
          cableUpdates: [],
          deviceUpdates: [{ deviceId: top.id, updates: { y: moveTopY } }],
        },
        afterCount: countSpacingIssues(nextDevices),
      });
    }
  } else if (issue.id.startsWith('warn-clearance-')) {
    const left = devA.x <= devB.x ? devA : devB;
    const right = left === devA ? devB : devA;
    const leftLayout = left === devA ? aLayout : bLayout;
    const rightLayout = left === devA ? bLayout : aLayout;
    const requiredGap = calculateRequiredHorizontalGap(left, right, sheetCables);

    const moveRightX = Math.ceil(left.x + leftLayout.deviceWidth + requiredGap);
    if (
      (!bounds ||
        moveRightX + rightLayout.deviceWidth + rightLayout.maxRightOutset <= bounds.maxX) &&
      moveRightX !== right.x
    ) {
      const nextDevices = moveDevice(right, { x: moveRightX });
      candidates.push({
        action: {
          label: 'Fix Spacing',
          summary: `Moved ${deviceLabel(right)} right to clear ${deviceLabel(left)} (${requiredGap}px gap).`,
          cableUpdates: [],
          deviceUpdates: [{ deviceId: right.id, updates: { x: moveRightX } }],
        },
        afterCount: countSpacingIssues(nextDevices),
      });
    }

    const moveLeftX = Math.floor(right.x - requiredGap - leftLayout.deviceWidth);
    if (
      (!bounds || moveLeftX - leftLayout.maxLeftOutset >= bounds.minX) &&
      moveLeftX !== left.x
    ) {
      const nextDevices = moveDevice(left, { x: moveLeftX });
      candidates.push({
        action: {
          label: 'Fix Spacing',
          summary: `Moved ${deviceLabel(left)} left to clear ${deviceLabel(right)} (${requiredGap}px gap).`,
          cableUpdates: [],
          deviceUpdates: [{ deviceId: left.id, updates: { x: moveLeftX } }],
        },
        afterCount: countSpacingIssues(nextDevices),
      });
    }
  }

  // Prefer the move that removes the warning without pushing the problem onto a neighbor.
  candidates.sort((a, b) => a.afterCount - b.afterCount);
  const best = candidates[0];
  if (!best || best.afterCount >= beforeCount) return null;
  return best.action;
}

/**
 * Builds one-click fix actions for a validation issue. Returns null when the issue
 * needs a human decision (for example PoE budget, video bandwidth, or cabinet power).
 */
export function buildValidationFixPlan(
  issue: ValidationIssue,
  ctx: ValidationFixContext
): IssueFixPlan | null {
  if (issue.zoneId) return null;

  if (
    !issue.category &&
    issue.cableId &&
    PORT_FIX_ISSUE_PATTERN.test(issue.id)
  ) {
    return buildElectricalFixPlan(issue, ctx.devices, ctx.cables);
  }

  if (issue.ruleId === 'switch-ports' && issue.id.startsWith('preflight-switch-port-')) {
    return buildSwitchIssueFixPlan(issue, ctx.devices, ctx.cables);
  }

  if (issue.ruleId === 'duplicate-ip') {
    const primary = buildDuplicateIpFix(issue, ctx.devices);
    return primary ? { primary } : null;
  }

  if (issue.ruleId === 'duplicate-hostname') {
    const primary = buildDuplicateHostnameFix(issue, ctx.devices);
    return primary ? { primary } : null;
  }

  if (
    !issue.category &&
    (issue.id.startsWith('warn-clearance-') || issue.id.startsWith('warn-v-clearance-'))
  ) {
    const primary = buildSpacingFix(issue, ctx);
    return primary ? { primary } : null;
  }

  return null;
}

/**
 * Builds a fix for sheet layout issues that have a simple deterministic move.
 * Margin/collision cable issues are handled by Auto-Clean Layout.
 */
export function buildLayoutFixPlan(
  item: LayoutCheckItem,
  ctx: ValidationFixContext
): ValidationFixAction | null {
  if (!item.id.startsWith('layout-oob-dev-')) return null;
  const bounds = ctx.bounds;
  if (!bounds) return null;

  const sheetDevices = ctx.sheetDevices ?? ctx.devices;
  const sheetCables = ctx.sheetCables ?? ctx.cables;
  const deviceId = item.deviceId ?? item.id.slice('layout-oob-dev-'.length);
  const device = sheetDevices.find((d) => d.id === deviceId);
  if (!device) return null;

  const wiredMap = buildWiredPortMap(sheetCables);
  const layout = getDeviceLayout(device, {
    wiredPortIds: wiredMap.get(device.id),
    euroblockMode: ctx.euroblockMode,
  });
  const minX = bounds.minX + layout.maxLeftOutset;
  const maxX = bounds.maxX - layout.deviceWidth - layout.maxRightOutset;
  const minY = bounds.minY;
  const maxY = bounds.maxY - layout.totalHeight;
  if (maxX < minX || maxY < minY) return null;
  const clamp = (value: number, min: number, max: number): number => {
    const rounded = Math.round(Math.min(max, Math.max(min, value)));
    if (rounded < min) return Math.ceil(min);
    if (rounded > max) return Math.floor(max);
    return rounded;
  };
  const nextX = clamp(device.x, minX, maxX);
  const nextY = clamp(device.y, minY, maxY);
  if (nextX === device.x && nextY === device.y) return null;

  const leftX = clamp(minX, minX, maxX);
  const rightX = clamp(maxX, minX, maxX);
  const topY = clamp(minY, minY, maxY);
  const bottomY = clamp(maxY, minY, maxY);
  const candidatePositions = [
    { x: nextX, y: nextY },
    { x: nextX, y: topY },
    { x: nextX, y: bottomY },
    { x: leftX, y: nextY },
    { x: rightX, y: nextY },
    { x: leftX, y: topY },
    { x: rightX, y: topY },
    { x: leftX, y: bottomY },
    { x: rightX, y: bottomY },
  ];
  const beforeCount = countSpacingWarningsForSheet(ctx, sheetDevices, sheetCables);
  const seenPositions = new Set<string>();
  let chosen: { x: number; y: number } | null = null;
  for (const position of candidatePositions) {
    const key = `${position.x},${position.y}`;
    if (seenPositions.has(key)) continue;
    seenPositions.add(key);
    if (position.x === device.x && position.y === device.y) continue;
    const nextDevices = sheetDevices.map((entry) =>
      entry.id === device.id ? { ...entry, x: position.x, y: position.y } : entry
    );
    const afterCount = countSpacingWarningsForSheet(ctx, nextDevices, sheetCables);
    if (afterCount <= beforeCount) {
      chosen = position;
      break;
    }
  }
  if (!chosen) return null;
  return {
    label: 'Move Inside Margin',
    summary: `Moved ${deviceLabel(device)} inside the sheet margin.`,
    cableUpdates: [],
    deviceUpdates: [{ deviceId: device.id, updates: { x: chosen.x, y: chosen.y } }],
  };
}

function sourcePortCandidates(device: PlacedDevice): PortDefinition[] {
  const seen = new Set<string>();
  const result: PortDefinition[] = [];
  const add = (ports: PortDefinition[], predicate: (port: PortDefinition) => boolean) => {
    for (const port of ports) {
      if (seen.has(port.id) || isPowerPort(port) || port.signalCategory === 'power') continue;
      if (!predicate(port)) continue;
      seen.add(port.id);
      result.push(port);
    }
  };
  add(device.outputs, (p) => p.direction === 'output' || p.direction === 'bidirectional');
  add(device.inputs, (p) => p.direction === 'bidirectional');
  return result;
}

function sinkPortCandidates(device: PlacedDevice): PortDefinition[] {
  const seen = new Set<string>();
  const result: PortDefinition[] = [];
  const add = (ports: PortDefinition[], predicate: (port: PortDefinition) => boolean) => {
    for (const port of ports) {
      if (seen.has(port.id) || isPowerPort(port) || port.signalCategory === 'power') continue;
      if (!predicate(port)) continue;
      seen.add(port.id);
      result.push(port);
    }
  };
  add(device.inputs, (p) => p.direction === 'input' || p.direction === 'bidirectional');
  add(device.outputs, (p) => p.direction === 'bidirectional');
  return result;
}

/**
 * Plans a left-to-right chain of cables between compatible open output and input ports.
 * Every port is used at most once and each cable is validated before it is returned.
 */
export function planAutoWireChain(options: AutoWireChainOptions): AutoWireChainPlan {
  const {
    devices,
    cables,
    colorForCategory,
    lengthUnit = 'meters',
    lineStyle = 'orthogonal',
    lengthMeters = 5.0,
    scopeDeviceIds,
    createId,
  } = options;

  const scopeSet =
    scopeDeviceIds && scopeDeviceIds.length > 0 ? new Set(scopeDeviceIds) : null;
  const ordered = devices
    .map((device, index) => ({ device, index }))
    .filter(({ device }) => !scopeSet || scopeSet.has(device.id))
    .sort(
      (a, b) =>
        a.device.x - b.device.x || a.device.y - b.device.y || a.index - b.index
    )
    .map((entry) => entry.device);

  const usedPorts = new Set<string>();
  const usedIds = new Set<string>();
  const tagCables: CableConnection[] = [];
  for (const cable of cables) {
    usedPorts.add(portKey(cable.fromDeviceId, cable.fromPortId));
    usedPorts.add(portKey(cable.toDeviceId, cable.toPortId));
    usedIds.add(cable.id);
    tagCables.push(cable);
  }

  let idIndex = 1;
  const nextId = (): string => {
    let id = '';
    do {
      id = createId ? createId(idIndex) : `cable-auto-${Date.now()}-${idIndex}`;
      idIndex++;
    } while (usedIds.has(id));
    usedIds.add(id);
    return id;
  };

  const additions: CableConnection[] = [];
  const pairs: AutoWirePair[] = [];

  for (let i = 0; i < ordered.length; i++) {
    const fromDevice = ordered[i];
    for (const sourcePort of sourcePortCandidates(fromDevice)) {
      if (usedPorts.has(portKey(fromDevice.id, sourcePort.id))) continue;
      let matched = false;

      for (let j = i + 1; j < ordered.length && !matched; j++) {
        const toDevice = ordered[j];
        for (const targetPort of sinkPortCandidates(toDevice)) {
          if (usedPorts.has(portKey(toDevice.id, targetPort.id))) continue;
          if (!checkPortCompatibility(sourcePort, targetPort)) continue;

          const resolved = resolveCableEndpoints({
            startDeviceId: fromDevice.id,
            startPort: sourcePort,
            startIsOutputSide: true,
            targetDeviceId: toDevice.id,
            targetPort,
            targetIsOutputSide: false,
          });

          const previewCable: CableConnection = {
            id: 'cable-auto-preview',
            cableIdTag: 'AUTO-PREVIEW',
            fromDeviceId: resolved.fromDeviceId,
            fromPortId: resolved.fromPortId,
            toDeviceId: resolved.toDeviceId,
            toPortId: resolved.toPortId,
            color: colorForCategory(resolved.signalCategory),
            signalCategory: resolved.signalCategory,
            cableType: `${resolved.connectorType} Cable`,
            lineStyle,
            lengthMeters,
            lengthUnit,
          };
          if (validateCable(previewCable, devices).length > 0) continue;

          const resolvedFrom =
            devices.find((d) => d.id === resolved.fromDeviceId) ?? fromDevice;
          const resolvedTo = devices.find((d) => d.id === resolved.toDeviceId) ?? toDevice;
          const cableIdTag = generateSmartCableTag(
            resolved.signalCategory,
            resolvedFrom,
            resolvedTo,
            tagCables
          );
          const newCable: CableConnection = {
            ...previewCable,
            id: nextId(),
            cableIdTag,
          };
          usedPorts.add(portKey(newCable.fromDeviceId, newCable.fromPortId));
          usedPorts.add(portKey(newCable.toDeviceId, newCable.toPortId));
          additions.push(newCable);
          pairs.push({
            cableId: newCable.id,
            cableIdTag: newCable.cableIdTag,
            fromDeviceId: newCable.fromDeviceId,
            fromPortId: newCable.fromPortId,
            toDeviceId: newCable.toDeviceId,
            toPortId: newCable.toPortId,
            signalCategory: newCable.signalCategory,
          });
          tagCables.push(newCable);
          matched = true;
          break;
        }
      }
    }
  }

  return { additions, pairs };
}
