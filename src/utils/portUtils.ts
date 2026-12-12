import {
  CableConnection,
  PlacedDevice,
  PortDefinition,
} from '../types/cad';
import { checkPortCompatibility, isPowerPort } from './validation';

export type PortSide = 'left' | 'right';
export type PortDirection = PortDefinition['direction'];

export interface DevicePortEntry {
  port: PortDefinition;
  side: PortSide;
  isOutputSide: boolean;
}

/**
 * Returns every port on a device along with the visual edge it occupies
 * ('left' for `device.inputs`, 'right' for `device.outputs`).
 */
export function getDeviceAllPorts(
  device: Pick<PlacedDevice, 'inputs' | 'outputs'>
): DevicePortEntry[] {
  return [
    ...device.inputs.map((port) => ({
      port,
      side: 'left' as const,
      isOutputSide: false,
    })),
    ...device.outputs.map((port) => ({
      port,
      side: 'right' as const,
      isOutputSide: true,
    })),
  ];
}

/**
 * Finds a port on a device regardless of whether it currently lives on the
 * left (`inputs`) or right (`outputs`) side.
 */
export function findPortWithSide(
  device: Pick<PlacedDevice, 'inputs' | 'outputs'> | undefined | null,
  portId: string
): DevicePortEntry | null {
  if (!device) return null;
  const inMatch = device.inputs.find((p) => p.id === portId);
  if (inMatch) {
    return { port: inMatch, side: 'left', isOutputSide: false };
  }
  const outMatch = device.outputs.find((p) => p.id === portId);
  if (outMatch) {
    return { port: outMatch, side: 'right', isOutputSide: true };
  }
  return null;
}

/**
 * Resolves the visual side ('left' | 'right') of a port on a device.
 */
export function getPortSideOnDevice(
  device: Pick<PlacedDevice, 'inputs' | 'outputs'> | undefined | null,
  portId: string
): PortSide | null {
  return findPortWithSide(device, portId)?.side ?? null;
}

/**
 * Determines whether a target port on another device can legally connect to
 * the port where wiring started.
 *
 * - If EITHER port is `bidirectional`, ports on BOTH the left and right edges
 *   are eligible candidates (subject to electrical/connector compatibility).
 * - If neither port is bidirectional, electrical `output <-> input` pairing is
 *   enforced regardless of which visual side each port sits on.
 */
export function isTargetPortCandidate(
  startPort: PortDefinition,
  candidatePort: PortDefinition
): boolean {
  return checkPortCompatibility(startPort, candidatePort);
}

/**
 * Canonicalizes cable endpoints (`from` -> `to`) when wiring between two ports,
 * supporting both traditional Output -> Input wiring and Bidirectional (I/O)
 * connections on the same or opposite device edges.
 */
export function resolveCableEndpoints(params: {
  startDeviceId: string;
  startPort: PortDefinition;
  startIsOutputSide: boolean;
  targetDeviceId: string;
  targetPort: PortDefinition;
  targetIsOutputSide: boolean;
}): {
  fromDeviceId: string;
  fromPortId: string;
  toDeviceId: string;
  toPortId: string;
  signalCategory: PortDefinition['signalCategory'];
  connectorType: PortDefinition['connectorType'];
} {
  const {
    startDeviceId,
    startPort,
    startIsOutputSide,
    targetDeviceId,
    targetPort,
    targetIsOutputSide,
  } = params;

  const startDir = startPort.direction;
  const targetDir = targetPort.direction;

  let startIsFrom: boolean;

  if (startDir === 'output' && targetDir !== 'output') {
    startIsFrom = true;
  } else if (targetDir === 'output' && startDir !== 'output') {
    startIsFrom = false;
  } else if (startDir === 'bidirectional' && targetDir === 'input') {
    startIsFrom = true;
  } else if (startDir === 'input' && targetDir === 'bidirectional') {
    startIsFrom = false;
  } else {
    // Both bidirectional (or fallback): prefer right-side -> left-side when opposite sides,
    // otherwise preserve the user's drag direction (start -> target).
    if (startIsOutputSide !== targetIsOutputSide) {
      startIsFrom = startIsOutputSide;
    } else {
      startIsFrom = true;
    }
  }

  const fromPort = startIsFrom ? startPort : targetPort;
  const toPort = startIsFrom ? targetPort : startPort;

  // For USB-C Alt-Mode links between a 'usb' port and a 'video' port, keep 'usb'
  // if both are USB-C so cable tags/colors stay consistent with USB-C AV cabling.
  const signalCategory =
    fromPort.connectorType === 'USB-C' && toPort.connectorType === 'USB-C'
      ? fromPort.signalCategory === 'usb' || toPort.signalCategory === 'usb'
        ? 'usb'
        : fromPort.signalCategory
      : fromPort.signalCategory;

  return {
    fromDeviceId: startIsFrom ? startDeviceId : targetDeviceId,
    fromPortId: startIsFrom ? startPort.id : targetPort.id,
    toDeviceId: startIsFrom ? targetDeviceId : startDeviceId,
    toPortId: startIsFrom ? targetPort.id : startPort.id,
    signalCategory,
    connectorType: fromPort.connectorType,
  };
}

/**
 * Returns true when either endpoint of a cable is a bidirectional (I/O) port.
 */
export function isCableBidirectional(
  cable: Pick<CableConnection, 'fromDeviceId' | 'fromPortId' | 'toDeviceId' | 'toPortId'>,
  devices: Pick<PlacedDevice, 'id' | 'inputs' | 'outputs'>[]
): boolean {
  const fromDev = devices.find((d) => d.id === cable.fromDeviceId);
  const toDev = devices.find((d) => d.id === cable.toDeviceId);
  const fromPort = findPortWithSide(fromDev, cable.fromPortId)?.port;
  const toPort = findPortWithSide(toDev, cable.toPortId)?.port;
  return (
    fromPort?.direction === 'bidirectional' || toPort?.direction === 'bidirectional'
  );
}

/**
 * Updates the electrical direction ('input' | 'output' | 'bidirectional') of a
 * port on a device without mutating the original object.
 */
export function setPortDirectionOnDevice<T extends Pick<PlacedDevice, 'inputs' | 'outputs'>>(
  device: T,
  portId: string,
  direction: PortDirection
): T {
  return {
    ...device,
    inputs: device.inputs.map((p) => (p.id === portId ? { ...p, direction } : p)),
    outputs: device.outputs.map((p) => (p.id === portId ? { ...p, direction } : p)),
  };
}

/**
 * Moves a port between the left (`inputs`) and right (`outputs`) visual edges of
 * a device while preserving its port ID so all attached cables stay connected.
 *
 * Power inlets remain on the left edge only when moved explicitly, and strict
 * directional ports preserve their explicit direction (or keep bidirectional).
 */
export function movePortSideOnDevice<T extends Pick<PlacedDevice, 'inputs' | 'outputs'>>(
  device: T,
  portId: string,
  targetSide: PortSide
): T {
  const found = findPortWithSide(device, portId);
  if (!found || found.side === targetSide) return device;

  // Keep AC/DC mains power inlets on the left edge unless non-power
  if (targetSide === 'right' && isPowerPort(found.port) && found.port.direction === 'input') {
    return device;
  }

  if (targetSide === 'left') {
    return {
      ...device,
      outputs: device.outputs.filter((p) => p.id !== portId),
      inputs: [...device.inputs, found.port],
    };
  }

  return {
    ...device,
    inputs: device.inputs.filter((p) => p.id !== portId),
    outputs: [...device.outputs, found.port],
  };
}

/**
 * Returns true if a connector type naturally defaults to bidirectional I/O
 * when newly selected by a user (e.g., USB-C data/AV).
 */
export function isNaturallyBidirectionalConnector(
  connectorType: PortDefinition['connectorType'],
  signalCategory: PortDefinition['signalCategory']
): boolean {
  if (signalCategory === 'power') return false;
  return (
    connectorType === 'USB-C' ||
    (connectorType === 'RJ45' && (signalCategory === 'network' || signalCategory === 'control'))
  );
}
