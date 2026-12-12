import test from 'node:test';
import assert from 'node:assert/strict';
import {
  findPortWithSide,
  getDeviceAllPorts,
  getPortSideOnDevice,
  isCableBidirectional,
  isNaturallyBidirectionalConnector,
  isTargetPortCandidate,
  movePortSideOnDevice,
  resolveCableEndpoints,
  setPortDirectionOnDevice,
} from './portUtils';
import { checkPortCompatibility, validateCable } from './validation';
import { computeIntraSheetCableBadges, computeSheetCableRoutes, ObstacleBox, Point } from './routing';
import { DEFAULT_DEVICE_TEMPLATES } from '../data/defaultComponents';
import { CableConnection, PlacedDevice, PortDefinition } from '../types/cad';

function makeDevice(overrides: Partial<PlacedDevice> & { id: string }): PlacedDevice {
  return {
    templateId: 'test-tpl',
    model: 'Test Device',
    manufacturer: 'TestCo',
    category: 'video-source',
    x: 100,
    y: 100,
    width: 260,
    height: 160,
    inputs: [],
    outputs: [],
    ...overrides,
  };
}

test('PC USB-C bidirectional port connects cleanly to Document Camera USB-C on same side, BYOD Hub USB-C, and USB-C DP Alt-Mode video', () => {
  const pcTpl = DEFAULT_DEVICE_TEMPLATES.find((t) => t.id === 'hp-prodesk-mini');
  const camTpl = DEFAULT_DEVICE_TEMPLATES.find((t) => t.id === 'ipevo-doc-cam');
  const byodTpl = DEFAULT_DEVICE_TEMPLATES.find((t) => t.id === 'byod-table-box');
  assert.ok(pcTpl && camTpl && byodTpl);

  const pcUsbC = pcTpl.outputs.find((p) => p.id === 'out-usb-c')!;
  const camUsbC = camTpl.outputs.find((p) => p.id === 'out-usb')!;
  const byodUsbC = byodTpl.inputs.find((p) => p.id === 'in-usbc')!;

  assert.equal(pcUsbC.direction, 'bidirectional');
  assert.equal(camUsbC.direction, 'bidirectional');
  assert.equal(byodUsbC.direction, 'bidirectional');

  // Same-side right-to-right bidirectional USB-C (PC <-> Doc Cam)
  assert.equal(isTargetPortCandidate(pcUsbC, camUsbC), true);
  assert.equal(checkPortCompatibility(pcUsbC, camUsbC), true);

  // Opposite-side bidirectional USB-C (PC -> BYOD Hub)
  assert.equal(isTargetPortCandidate(pcUsbC, byodUsbC), true);

  // USB-C DP Alt-Mode video input on a display <-> PC USB-C I/O
  const displayUsbCVideoIn: PortDefinition = {
    id: 'in-usbc-vid',
    name: 'USB-C VIDEO IN',
    direction: 'input',
    signalCategory: 'video',
    connectorType: 'USB-C',
  };
  assert.equal(checkPortCompatibility(pcUsbC, displayUsbCVideoIn), true);
  assert.equal(checkPortCompatibility(displayUsbCVideoIn, pcUsbC), true);

  // Hazardous mismatch still blocked: PC USB-C data MUST NOT connect to 5V DC USB-C power inlet
  const camPwrIn = camTpl.inputs.find((p) => p.id === 'in-dc-pwr')!;
  assert.equal(checkPortCompatibility(pcUsbC, camPwrIn), false);
});

test('resolveCableEndpoints canonicalizes output->input, bidirectional->input, and same-side bidirectional wiring', () => {
  const pcUsbC: PortDefinition = {
    id: 'out-usb-c',
    name: 'USB-C I/O',
    direction: 'bidirectional',
    signalCategory: 'usb',
    connectorType: 'USB-C',
  };
  const camUsbC: PortDefinition = {
    id: 'out-usb',
    name: 'USB-C (to PC)',
    direction: 'bidirectional',
    signalCategory: 'usb',
    connectorType: 'USB-C',
  };
  const displayUsbCVideoIn: PortDefinition = {
    id: 'in-usbc-vid',
    name: 'USB-C VIDEO IN',
    direction: 'input',
    signalCategory: 'video',
    connectorType: 'USB-C',
  };

  // Dragging from display USB-C Video IN (left) to PC USB-C I/O (right) should make PC the source (`from`)
  const resolvedToDisplay = resolveCableEndpoints({
    startDeviceId: 'disp-1',
    startPort: displayUsbCVideoIn,
    startIsOutputSide: false,
    targetDeviceId: 'pc-1',
    targetPort: pcUsbC,
    targetIsOutputSide: true,
  });
  assert.equal(resolvedToDisplay.fromDeviceId, 'pc-1');
  assert.equal(resolvedToDisplay.fromPortId, 'out-usb-c');
  assert.equal(resolvedToDisplay.toDeviceId, 'disp-1');
  assert.equal(resolvedToDisplay.toPortId, 'in-usbc-vid');
  assert.equal(resolvedToDisplay.signalCategory, 'usb');

  // Same-side right-to-right bidirectional drag preserves drag order
  const resolvedSameSide = resolveCableEndpoints({
    startDeviceId: 'cam-1',
    startPort: camUsbC,
    startIsOutputSide: true,
    targetDeviceId: 'pc-1',
    targetPort: pcUsbC,
    targetIsOutputSide: true,
  });
  assert.equal(resolvedSameSide.fromDeviceId, 'cam-1');
  assert.equal(resolvedSameSide.toDeviceId, 'pc-1');
});

test('movePortSideOnDevice and setPortDirectionOnDevice keep port IDs intact and block moving power inlets to right edge', () => {
  const pc = makeDevice({
    id: 'pc-1',
    inputs: [
      {
        id: 'in-dc-pwr',
        name: '19.5V DC IN',
        direction: 'input',
        signalCategory: 'power',
        connectorType: 'DC-Barrel',
        voltageOrLevel: 'low-voltage',
      },
    ],
    outputs: [
      {
        id: 'out-usb-c',
        name: 'USB-C I/O',
        direction: 'bidirectional',
        signalCategory: 'usb',
        connectorType: 'USB-C',
      },
    ],
  });

  // Flip USB-C from right to left edge
  const flipped = movePortSideOnDevice(pc, 'out-usb-c', 'left');
  assert.equal(getPortSideOnDevice(flipped, 'out-usb-c'), 'left');
  assert.equal(flipped.outputs.length, 0);
  assert.equal(flipped.inputs.length, 2);
  assert.equal(findPortWithSide(flipped, 'out-usb-c')?.port.id, 'out-usb-c');

  // Change USB-C direction to 'input' while on left edge
  const asInput = setPortDirectionOnDevice(flipped, 'out-usb-c', 'input');
  assert.equal(findPortWithSide(asInput, 'out-usb-c')?.port.direction, 'input');

  // Power inlet stays protected on left edge
  const triedPwrMove = movePortSideOnDevice(asInput, 'in-dc-pwr', 'right');
  assert.equal(getPortSideOnDevice(triedPwrMove, 'in-dc-pwr'), 'left');
  assert.equal(getDeviceAllPorts(triedPwrMove).length, 2);
});

test('computeSheetCableRoutes & computeIntraSheetCableBadges route same-side right->right USB-C cables outward with zero validation errors', () => {
  const pc = makeDevice({
    id: 'pc-1',
    x: 100,
    y: 100,
    outputs: [
      {
        id: 'out-usb-c',
        name: 'USB-C I/O',
        direction: 'bidirectional',
        signalCategory: 'usb',
        connectorType: 'USB-C',
      },
    ],
  });
  const cam = makeDevice({
    id: 'cam-1',
    x: 100,
    y: 340,
    outputs: [
      {
        id: 'out-usb',
        name: 'USB-C (to PC)',
        direction: 'bidirectional',
        signalCategory: 'usb',
        connectorType: 'USB-C',
      },
    ],
  });

  const cable: CableConnection = {
    id: 'c-usbc-1',
    cableIdTag: 'U1001',
    fromDeviceId: 'cam-1',
    fromPortId: 'out-usb',
    toDeviceId: 'pc-1',
    toPortId: 'out-usb-c',
    color: '#06B6D4',
    signalCategory: 'usb',
    cableType: 'USB-C Cable',
    lineStyle: 'orthogonal',
  };

  assert.equal(validateCable(cable, [pc, cam]).length, 0);
  assert.equal(isCableBidirectional(cable, [pc, cam]), true);

  const devices = [pc, cam];
  const obstacles: ObstacleBox[] = devices.map((d) => ({
    id: d.id,
    x: d.x,
    y: d.y,
    width: d.width,
    height: d.height,
  }));

  const getCoords = (devId: string): Point | null => {
    const dev = devices.find((d) => d.id === devId);
    if (!dev) return null;
    return { x: dev.x + dev.width + 40, y: dev.y + 80 };
  };
  const getSide = (devId: string, portId: string) =>
    getPortSideOnDevice(devices.find((d) => d.id === devId), portId);

  const { cableRouteMap } = computeSheetCableRoutes([cable], obstacles, getCoords, getSide);
  const route = cableRouteMap.get(cable.id);
  assert.ok(route, 'Expected routed entry for right-to-right USB-C cable');
  assert.equal(route.fromDirection, 'right');
  assert.equal(route.toDirection, 'right');
  // First stub must exit to the right (points[1].x > points[0].x)
  assert.ok(route.points[1].x > route.points[0].x, 'Source stub should exit rightward');
  // Last stub must enter from the right (second-to-last x > last x)
  const lastIdx = route.points.length - 1;
  assert.ok(
    route.points[lastIdx - 1].x > route.points[lastIdx].x,
    'Destination stub should enter from the right'
  );

  // Badges on right->right cable MUST both be placed to the right of their ports (+20px)
  const badges = computeIntraSheetCableBadges(
    cable,
    route.p1,
    route.p2,
    route.pathResult.midPoint,
    route.fromDirection,
    route.toDirection
  );
  assert.equal(badges.length, 2);
  assert.equal(badges[0].x, route.p1.x + 20);
  assert.equal(badges[1].x, route.p2.x + 20);
});

test('isNaturallyBidirectionalConnector defaults USB-C data/AV to bidirectional while keeping USB-C power unidirectional', () => {
  assert.equal(isNaturallyBidirectionalConnector('USB-C', 'usb'), true);
  assert.equal(isNaturallyBidirectionalConnector('USB-C', 'video'), true);
  assert.equal(isNaturallyBidirectionalConnector('USB-C', 'power'), false);
  assert.equal(isNaturallyBidirectionalConnector('HDMI', 'video'), false);
});
