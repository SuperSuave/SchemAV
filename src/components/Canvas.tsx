import React, { useRef, useState, useEffect, useMemo } from 'react';
import {
  PlacedDevice,
  CableConnection,
  PortDefinition,
  AnnotationPin,
  ValidationIssue,
  DeviceTemplate,
  SignalCategory,
  CanvasSheet,
  ProjectMetadata,
} from '../types/cad';
import { DeviceNode } from './DeviceNode';
import { CrossSheetLinkModal } from './CrossSheetLinkModal';
import { ToolMode } from './Toolbar';
import {
  generateSmartOrthogonalPath,
  generateOrthogonalPath,
  generateCurvedPath,
  generateDirectPath,
  getCableBadgeWidth,
  getCableStubLength,
  extractVerticalSegments,
  extractRoutedSegments,
  countPathHops,
  buildPathWithJumpArcs,
  CATEGORY_LANE_OFFSETS,
  VerticalSegment,
  RoutedSegment,
  Point,
} from '../utils/routing';
import { validateCable, checkPortCompatibility, isPowerPort } from '../utils/validation';
import {
  getDeviceLayout,
  constrainDevicePosition,
  calculateRequiredHorizontalGap,
  MIN_VERTICAL_DEVICE_GAP,
} from '../utils/cadLayout';
import {
  generateSmartCableTag,
  addConverterHopToTag,
  subtractConverterHopFromTag,
  toggleTagTier,
  toggleStereoChannel,
} from '../utils/cableLabeling';
import {
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Trash2,
  Palette,
  MessageSquare,
  Check,
  Edit2,
  AlignLeft,
  AlignStartVertical,
  Layers,
  X,
  Zap,
  Link2,
  ExternalLink,
  Ruler,
  Cable as CableIcon,
  Sparkles,
  FolderGit2,
} from 'lucide-react';
import {
  findConstantVoltageZones,
  findZoneForSpeaker,
  findZonesForAmplifier,
  optimizeZoneTaps,
  is70vSpeakerPort,
  isSpeakerDevice,
  isAmplifierDevice,
  getSpeakerAvailableTaps,
  getSpeakerMaxTap,
  STANDARD_70V_TAPS,
  STANDARD_100V_TAPS,
} from '../utils/constantVoltage';
import { CableModelLibraryModal } from './CableModelLibraryModal';
import {
  CableModel,
  getAllCableModels,
  METERS_TO_FEET,
  FEET_TO_METERS,
  metersToFeet,
  feetToMeters,
} from '../data/cableLibrary';

interface CanvasProps {
  devices: PlacedDevice[];
  cables: CableConnection[];
  annotations: AnnotationPin[];
  currentTool: ToolMode;
  routingStyle: 'orthogonal' | 'curved' | 'direct' | 'wireless';
  activeColorStandard: Record<SignalCategory, string>;
  isSimulatingSignal: boolean;
  tracedDeviceIds: Set<string>;
  tracedCableIds: Set<string>;
  validationIssues: ValidationIssue[];
  zoom: number;
  pan: { x: number; y: number };
  snapToGrid: boolean;
  onUpdateDevices: (devices: PlacedDevice[]) => void;
  onUpdateCables: (cables: CableConnection[]) => void;
  onUpdateAnnotations: (annotations: AnnotationPin[]) => void;
  onPanChange: (pan: { x: number; y: number }) => void;
  onZoomChange?: (zoom: number, pan?: { x: number; y: number }) => void;
  onSelectElement: (type: 'device' | 'cable' | null, id: string | null, isMulti?: boolean) => void;
  selectedDeviceId: string | null;
  selectedDeviceIds?: Set<string>;
  onSelectMultipleDevices?: (ids: string[], isAppend?: boolean) => void;
  selectedCableId: string | null;
  onAddDeviceFromTemplate: (template: DeviceTemplate, x: number, y: number) => void;
  sheets?: CanvasSheet[];
  currentSheetId?: string;
  onNavigateToSheet?: (sheetId: string) => void;
  allProjectDevices?: PlacedDevice[];
  onCreateCrossSheetCable?: (
    targetSheetId: string,
    targetDeviceId: string,
    targetPortId: string,
    sourceDeviceId: string,
    sourcePortId: string,
    cableTag: string,
    cableType: string,
    signalCategory: SignalCategory
  ) => void;
  onOpenSmartTap?: () => void;
  metadata?: ProjectMetadata;
  onOpenProjectMetadata?: () => void;
  onOpenSheetManager?: () => void;
}

export const Canvas: React.FC<CanvasProps> = ({
  devices,
  cables,
  annotations,
  currentTool,
  routingStyle,
  activeColorStandard,
  isSimulatingSignal,
  tracedDeviceIds,
  tracedCableIds,
  validationIssues,
  zoom,
  pan,
  snapToGrid,
  onUpdateDevices,
  onUpdateCables,
  onUpdateAnnotations,
  onPanChange,
  onSelectElement,
  selectedDeviceId,
  selectedDeviceIds,
  onSelectMultipleDevices,
  selectedCableId,
  onAddDeviceFromTemplate,
  sheets = [],
  currentSheetId = '',
  onNavigateToSheet,
  onCreateCrossSheetCable,
  onOpenSmartTap,
  onZoomChange,
  metadata,
  onOpenProjectMetadata,
  onOpenSheetManager,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);

  // Mouse wheel scrolling to zoom (centered at mouse cursor)
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const handleWheel = (e: WheelEvent) => {
      // Prevent browser default scroll/zoom behavior
      e.preventDefault();

      const rect = container.getBoundingClientRect();
      const mouseX = e.clientX - rect.left;
      const mouseY = e.clientY - rect.top;

      // Coordinate in canvas world space under mouse before zoom
      const canvasX = (mouseX - pan.x) / zoom;
      const canvasY = (mouseY - pan.y) / zoom;

      // Smooth geometric scaling: scrolling up zooms in, scrolling down zooms out
      const zoomFactor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
      const nextZoom = Math.min(2.5, Math.max(0.3, Number((zoom * zoomFactor).toFixed(3))));

      if (nextZoom === zoom) return;

      // Calculate new pan so (canvasX, canvasY) stays under the mouse pointer
      const newPanX = Math.round(mouseX - canvasX * nextZoom);
      const newPanY = Math.round(mouseY - canvasY * nextZoom);

      if (onZoomChange) {
        onZoomChange(nextZoom, { x: newPanX, y: newPanY });
      } else {
        onPanChange({ x: newPanX, y: newPanY });
      }
    };

    container.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      container.removeEventListener('wheel', handleWheel);
    };
  }, [zoom, pan, onZoomChange, onPanChange]);

  // Live 70V/100V constant-voltage zones for automatic smart tap calculations
  const constantVoltageZones = useMemo(() => {
    return findConstantVoltageZones(devices, cables);
  }, [devices, cables]);

  // All devices across all project sheets for cross-sheet resolution
  const allProjectDevices = useMemo(() => {
    return sheets.flatMap((s) => s.devices);
  }, [sheets]);

  // Current drawing sheet for title block and header sync
  const currentSheet = useMemo(() => {
    return sheets.find((s) => s.id === currentSheetId) || sheets[0];
  }, [sheets, currentSheetId]);

  // Cross-sheet link modal state
  const [crossSheetModal, setCrossSheetModal] = useState<{
    isOpen: boolean;
    sourceDeviceId: string;
    sourcePort: PortDefinition;
    isOutput: boolean;
  } | null>(null);

  // Unified selection set for single or multi-device selection
  const selectedIds = useMemo(() => {
    if (selectedDeviceIds && selectedDeviceIds.size > 0) {
      return selectedDeviceIds;
    }
    if (selectedDeviceId) {
      return new Set([selectedDeviceId]);
    }
    return new Set<string>();
  }, [selectedDeviceIds, selectedDeviceId]);

  // Multi-device synchronized dragging state
  const [activeDraggingIds, setActiveDraggingIds] = useState<string[]>([]);
  const [dragStartMouse, setDragStartMouse] = useState<Point>({ x: 0, y: 0 });
  const [initialDevicePositions, setInitialDevicePositions] = useState<Map<string, Point>>(new Map());

  // Canvas marquee drag-selection box state
  const [selectionBox, setSelectionBox] = useState<{
    start: Point;
    current: Point;
    isAppend: boolean;
  } | null>(null);

  // Panning canvas state
  const [isPanning, setIsPanning] = useState(false);
  const [panStart, setPanStart] = useState<Point>({ x: 0, y: 0 });

  // Wiring state
  const [wiringStart, setWiringStart] = useState<{
    deviceId: string;
    port: PortDefinition;
    isOutput: boolean;
    startPoint: Point;
  } | null>(null);
  const [currentMousePos, setCurrentMousePos] = useState<Point>({ x: 0, y: 0 });
  const [hoveredTargetPort, setHoveredTargetPort] = useState<{
    deviceId: string;
    port: PortDefinition;
    isOutput: boolean;
  } | null>(null);
  const hasDraggedWireRef = useRef(false);

  // Manual cable bend waypoint dragging
  const [draggingWaypoint, setDraggingWaypoint] = useState<{
    cableId: string;
    index: number;
  } | null>(null);

  // Set of port IDs and device-scoped keys that can legally connect with the actively dragged wire
  const validTargetPortIds = useMemo(() => {
    if (!wiringStart) return new Set<string>();
    const validSet = new Set<string>();

    devices.forEach((dev) => {
      // Don't connect to same device ports
      if (dev.id === wiringStart.deviceId) return;
      const candidatePorts = wiringStart.isOutput ? dev.inputs : dev.outputs;
      candidatePorts.forEach((p) => {
        if (checkPortCompatibility(wiringStart.port, p)) {
          validSet.add(`${dev.id}:${p.id}`);
          validSet.add(p.id);
        }
      });
    });

    return validSet;
  }, [wiringStart, devices]);

  // Active validation preview for in-progress wire
  const [wirePreviewValidation, setWirePreviewValidation] = useState<ValidationIssue[] | null>(null);

  // Active annotation creation
  const [pendingAnnotationPos, setPendingAnnotationPos] = useState<Point | null>(null);
  const [annotationText, setAnnotationText] = useState('');

  // Editing device modal / popover
  const [editingDevice, setEditingDevice] = useState<PlacedDevice | null>(null);

  // Cable inspector length unit & library modal state
  const [cableLengthUnit, setCableLengthUnit] = useState<'meters' | 'feet'>('meters');
  const [isCableLibraryOpen, setIsCableLibraryOpen] = useState(false);

  // Coordinate transformation from screen to canvas coordinates
  const getCanvasCoords = (clientX: number, clientY: number): Point => {
    if (!containerRef.current) return { x: 0, y: 0 };
    const rect = containerRef.current.getBoundingClientRect();
    const rawX = (clientX - rect.left - pan.x) / zoom;
    const rawY = (clientY - rect.top - pan.y) / zoom;

    if (snapToGrid) {
      return {
        x: Math.round(rawX / 20) * 20,
        y: Math.round(rawY / 20) * 20,
      };
    }
    return { x: rawX, y: rawY };
  };

  // Get absolute port center coordinates on canvas locked to 20px CAD grid
  const getPortCoordinates = (
    deviceId: string,
    portId: string,
    isOutput: boolean
  ): Point | null => {
    const dev = devices.find((d) => d.id === deviceId);
    if (!dev) return null;

    const layout = getDeviceLayout(dev);
    const devX = Math.round(dev.x / 20) * 20;
    const devY = Math.round(dev.y / 20) * 20;

    if (isOutput) {
      const match = layout.outputPositions.find((p) => p.port.id === portId);
      if (!match) return null;
      return {
        x: devX + layout.deviceWidth,
        y: devY + match.y,
      };
    } else {
      if (layout.powerPortPosition && layout.powerPortPosition.port.id === portId) {
        return {
          x: devX,
          y: devY + layout.powerPortPosition.y,
        };
      }
      const match = layout.signalInputPositions.find((p) => p.port.id === portId);
      if (!match) return null;
      return {
        x: devX,
        y: devY + match.y,
      };
    }
  };

  // Obstacle boxes for CAD smart routing (exact device physical boundaries)
  const obstacles = useMemo(() => {
    return devices.map((d) => {
      const layout = getDeviceLayout(d);
      const devX = Math.round(d.x / 20) * 20;
      const devY = Math.round(d.y / 20) * 20;
      return {
        id: d.id,
        x: devX,
        y: devY,
        width: layout.deviceWidth,
        height: layout.totalHeight,
      };
    });
  }, [devices]);

  // Handle Canvas Mouse Down (Panning, marquee selection, placing annotation)
  const handleCanvasMouseDown = (e: React.MouseEvent) => {
    // Middle click or Pan tool
    if (e.button === 1 || currentTool === 'pan') {
      setIsPanning(true);
      setPanStart({ x: e.clientX - pan.x, y: e.clientY - pan.y });
      return;
    }

    if (e.button === 0) {
      const isCanvasBackground =
        e.target === containerRef.current ||
        (e.target as HTMLElement).tagName === 'svg' ||
        (e.target as HTMLElement).id === 'cad-canvas-bg';

      if (isCanvasBackground) {
        if (currentTool === 'annotate') {
          const coords = getCanvasCoords(e.clientX, e.clientY);
          setPendingAnnotationPos(coords);
        } else if (currentTool === 'select') {
          // Start marquee box drag-selection
          const coords = getCanvasCoords(e.clientX, e.clientY);
          setSelectionBox({
            start: coords,
            current: coords,
            isAppend: e.shiftKey || e.metaKey || e.ctrlKey,
          });
        } else {
          onSelectElement(null, null);
        }

        if (wiringStart) {
          setWiringStart(null);
          setWirePreviewValidation(null);
        }
      }
    }
  };

  // Handle Mouse Move
  const handleMouseMove = (e: React.MouseEvent) => {
    if (isPanning) {
      onPanChange({
        x: e.clientX - panStart.x,
        y: e.clientY - panStart.y,
      });
      return;
    }

    const coords = getCanvasCoords(e.clientX, e.clientY);
    setCurrentMousePos(coords);

    // Calculate unrounded continuous canvas mouse coordinates for precise hit testing
    const containerRect = containerRef.current?.getBoundingClientRect();
    const rawMouseX = containerRect ? (e.clientX - containerRect.left - pan.x) / zoom : coords.x;
    const rawMouseY = containerRect ? (e.clientY - containerRect.top - pan.y) / zoom : coords.y;

    // 0. Dragging manual cable bend node
    if (draggingWaypoint) {
      const snapX = snapToGrid ? Math.round(coords.x / 20) * 20 : coords.x;
      const snapY = snapToGrid ? Math.round(coords.y / 20) * 20 : coords.y;
      onUpdateCables(
        cables.map((c) => {
          if (c.id !== draggingWaypoint.cableId) return c;
          const wps = [...(c.waypoints || [])];
          wps[draggingWaypoint.index] = { x: snapX, y: snapY };
          return { ...c, waypoints: wps };
        })
      );
      return;
    }

    // 1. Dragging selection marquee box
    if (selectionBox) {
      setSelectionBox((prev) => (prev ? { ...prev, current: coords } : null));
      return;
    }

    // 2. Proximity port snapping while dragging wire
    if (wiringStart) {
      if (Math.hypot(rawMouseX - wiringStart.startPoint.x, rawMouseY - wiringStart.startPoint.y) > 6) {
        hasDraggedWireRef.current = true;
      }
      let bestTarget: { deviceId: string; port: PortDefinition; isOutput: boolean } | null = null;
      let minScore = Infinity;

      for (const d of devices) {
        if (d.id === wiringStart.deviceId) continue;
        const layout = getDeviceLayout(d);
        const devX = Math.round(d.x / 20) * 20;
        const devY = Math.round(d.y / 20) * 20;

        // Candidate ports based on wiring direction
        if (wiringStart.isOutput) {
          // Wire originates from an OUTPUT: candidate targets are INPUT ports (signal + power)
          const inputCandidates = [...layout.signalInputPositions];
          if (layout.powerPortPosition) {
            inputCandidates.push(layout.powerPortPosition);
          }

          for (const inp of inputCandidates) {
            const pinX = devX;
            const pinY = devY + inp.y;

            // Check if mouse is inside this port row's area (pin + text label on left side of device)
            const inHorizontalSpan =
              rawMouseX >= devX - 16 && rawMouseX <= devX + layout.deviceWidth * 0.55;
            const inVerticalSpan = rawMouseY >= pinY - 10 && rawMouseY <= pinY + 10;
            const distToPin = Math.hypot(rawMouseX - pinX, rawMouseY - pinY);

            let score = Infinity;
            if (inHorizontalSpan && inVerticalSpan) {
              // Direct hit on the port's row/label: distance from the horizontal center line of the row
              score = Math.abs(rawMouseY - pinY);
            } else if (distToPin < 24) {
              // Proximity circle around terminal pin outside the device
              score = 10 + distToPin;
            } else if (inHorizontalSpan && Math.abs(rawMouseY - pinY) <= 14) {
              // Slight buffer at top/bottom of row
              score = 20 + Math.abs(rawMouseY - pinY);
            }

            if (score < minScore) {
              minScore = score;
              bestTarget = { deviceId: d.id, port: inp.port, isOutput: false };
            }
          }
        } else {
          // Wire originates from an INPUT: candidate targets are OUTPUT ports
          for (const out of layout.outputPositions) {
            const pinX = devX + layout.deviceWidth;
            const pinY = devY + out.y;

            // Check if mouse is inside this port row's area (pin + text label on right side of device)
            const inHorizontalSpan =
              rawMouseX >= devX + layout.deviceWidth * 0.45 &&
              rawMouseX <= devX + layout.deviceWidth + 16;
            const inVerticalSpan = rawMouseY >= pinY - 10 && rawMouseY <= pinY + 10;
            const distToPin = Math.hypot(rawMouseX - pinX, rawMouseY - pinY);

            let score = Infinity;
            if (inHorizontalSpan && inVerticalSpan) {
              score = Math.abs(rawMouseY - pinY);
            } else if (distToPin < 24) {
              score = 10 + distToPin;
            } else if (inHorizontalSpan && Math.abs(rawMouseY - pinY) <= 14) {
              score = 20 + Math.abs(rawMouseY - pinY);
            }

            if (score < minScore) {
              minScore = score;
              bestTarget = { deviceId: d.id, port: out.port, isOutput: true };
            }
          }
        }
      }

      if (bestTarget) {
        if (!hoveredTargetPort || hoveredTargetPort.port.id !== bestTarget.port.id) {
          handlePortMouseEnter(bestTarget.port, bestTarget.isOutput, bestTarget.deviceId);
        }
      } else if (hoveredTargetPort) {
        handlePortMouseLeave();
      }
    }

    // 3. Synchronized dragging of all selected devices
    if (activeDraggingIds.length > 0) {
      const deltaX = coords.x - dragStartMouse.x;
      const deltaY = coords.y - dragStartMouse.y;
      const snapDeltaX = snapToGrid ? Math.round(deltaX / 20) * 20 : deltaX;
      const snapDeltaY = snapToGrid ? Math.round(deltaY / 20) * 20 : deltaY;

      // When dragging multiple devices, they move together as a unit and only constrain against stationary devices
      const staticDevices = devices.filter((dev) => !activeDraggingIds.includes(dev.id));

      const updated = devices.map((d) => {
        const init = initialDevicePositions.get(d.id);
        if (!init) return d;
        const rawX = snapToGrid ? Math.round((init.x + snapDeltaX) / 20) * 20 : init.x + snapDeltaX;
        const rawY = snapToGrid ? Math.round((init.y + snapDeltaY) / 20) * 20 : init.y + snapDeltaY;

        const lay = getDeviceLayout(d);
        // Enforce 1-space (20px) minimum vertical separation and cable-lane-aware horizontal clearance
        const constrained = constrainDevicePosition(
          d.id,
          rawX,
          rawY,
          lay,
          staticDevices,
          cables,
          init
        );

        return {
          ...d,
          x: constrained.x,
          y: constrained.y,
        };
      });
      onUpdateDevices(updated);
      return;
    }
  };

  // Handle Mouse Up
  const handleMouseUp = () => {
    if (isPanning) {
      setIsPanning(false);
    }

    if (draggingWaypoint) {
      setDraggingWaypoint(null);
    }

    // Finalize marquee selection box
    if (selectionBox) {
      const minX = Math.min(selectionBox.start.x, selectionBox.current.x);
      const maxX = Math.max(selectionBox.start.x, selectionBox.current.x);
      const minY = Math.min(selectionBox.start.y, selectionBox.current.y);
      const maxY = Math.max(selectionBox.start.y, selectionBox.current.y);
      const isDrag = Math.abs(maxX - minX) > 6 || Math.abs(maxY - minY) > 6;

      if (isDrag) {
        // Enclose all devices intersecting the selection rectangle
        const enclosedIds = devices
          .filter((d) => {
            const layout = getDeviceLayout(d);
            const devRight = d.x + layout.deviceWidth;
            const devBottom = d.y + layout.totalHeight;
            return !(d.x > maxX || devRight < minX || d.y > maxY || devBottom < minY);
          })
          .map((d) => d.id);

        if (onSelectMultipleDevices) {
          onSelectMultipleDevices(enclosedIds, selectionBox.isAppend);
        } else {
          enclosedIds.forEach((id) => onSelectElement('device', id, true));
        }
      } else {
        // Simple click in empty space clears selection
        onSelectElement(null, null);
      }

      setSelectionBox(null);
    }

    // Finalize device dragging
    if (activeDraggingIds.length > 0) {
      setActiveDraggingIds([]);
      setInitialDevicePositions(new Map());
    }

    // Complete wiring on mouse release over target port (Request 4: click & hold & release binds!)
    if (wiringStart) {
      if (hasDraggedWireRef.current) {
        if (
          hoveredTargetPort &&
          (hoveredTargetPort.deviceId !== wiringStart.deviceId ||
            hoveredTargetPort.port.id !== wiringStart.port.id)
        ) {
          handleCompleteWire(
            hoveredTargetPort.port,
            hoveredTargetPort.isOutput,
            hoveredTargetPort.deviceId
          );
        } else {
          setWiringStart(null);
          setWirePreviewValidation(null);
        }
      }
      // If user did not drag (just clicked in place), keep wiringStart active for click-to-connect!
    }
  };

  // Start dragging a device (supports dragging all selected devices together)
  const handleStartDeviceDrag = (deviceId: string, e: React.MouseEvent) => {
    e.stopPropagation();

    // If Shift/Cmd/Ctrl is pressed, toggle selection
    if (e.shiftKey || e.metaKey || e.ctrlKey) {
      onSelectElement('device', deviceId, true);
      return;
    }

    const coords = getCanvasCoords(e.clientX, e.clientY);
    let idsToDrag: string[] = [];

    if (selectedIds.has(deviceId)) {
      // Keep multi-selection active and drag all selected devices together
      idsToDrag = Array.from(selectedIds);
    } else {
      // Select only this single device and drag it
      onSelectElement('device', deviceId, false);
      idsToDrag = [deviceId];
    }

    setActiveDraggingIds(idsToDrag);
    setDragStartMouse(coords);

    const posMap = new Map<string, Point>();
    devices.forEach((d) => {
      if (idsToDrag.includes(d.id)) {
        posMap.set(d.id, { x: d.x, y: d.y });
      }
    });
    setInitialDevicePositions(posMap);
  };

  // Start wiring from a port
  const handlePortMouseDown = (
    port: PortDefinition,
    isOutput: boolean,
    deviceId: string,
    e: React.MouseEvent
  ) => {
    e.stopPropagation();
    const portCoords = getPortCoordinates(deviceId, port.id, isOutput);
    if (!portCoords) return;

    hasDraggedWireRef.current = false;
    setWiringStart({
      deviceId,
      port,
      isOutput,
      startPoint: portCoords,
    });
    onSelectElement(null, null);
  };

  // Releasing mouse on a port during wiring binds the connection immediately
  const handlePortMouseUp = (
    port: PortDefinition,
    isOutput: boolean,
    deviceId: string,
    e: React.MouseEvent
  ) => {
    e.stopPropagation();
    if (wiringStart) {
      handleCompleteWire(port, isOutput, deviceId);
    }
  };

  // Hovering on a port during wiring
  const handlePortMouseEnter = (
    port: PortDefinition,
    isOutput: boolean,
    deviceId: string
  ) => {
    setHoveredTargetPort({ deviceId, port, isOutput });

    if (wiringStart) {
      const fromDevId = wiringStart.isOutput ? wiringStart.deviceId : deviceId;
      const toDevId = wiringStart.isOutput ? deviceId : wiringStart.deviceId;
      const fromDev = devices.find((d) => d.id === fromDevId) || null;
      const toDev = devices.find((d) => d.id === toDevId) || null;
      const previewTag = generateSmartCableTag(wiringStart.port.signalCategory, fromDev, toDev, cables);

      // Create hypothetical cable and validate
      const mockCable: CableConnection = {
        id: 'mock-preview',
        cableIdTag: previewTag,
        fromDeviceId: fromDevId,
        fromPortId: wiringStart.isOutput ? wiringStart.port.id : port.id,
        toDeviceId: toDevId,
        toPortId: wiringStart.isOutput ? port.id : wiringStart.port.id,
        color: activeColorStandard[wiringStart.port.signalCategory] || '#EAB308',
        signalCategory: wiringStart.port.signalCategory,
        cableType: 'Standard',
        lineStyle: routingStyle,
      };

      const issues = validateCable(mockCable, devices);
      setWirePreviewValidation(issues);
    }
  };

  const handlePortMouseLeave = () => {
    setHoveredTargetPort(null);
    setWirePreviewValidation(null);
  };

  // Complete wiring on mouse click/release on target port
  const handleCompleteWire = (
    targetPort: PortDefinition,
    isTargetOutput: boolean,
    targetDeviceId: string
  ) => {
    if (!wiringStart) return;

    // Check not connecting to self same port
    if (wiringStart.deviceId === targetDeviceId && wiringStart.port.id === targetPort.id) {
      setWiringStart(null);
      return;
    }

    const fromDevId = wiringStart.isOutput ? wiringStart.deviceId : targetDeviceId;
    const fromPId = wiringStart.isOutput ? wiringStart.port.id : targetPort.id;
    const toDevId = wiringStart.isOutput ? targetDeviceId : wiringStart.deviceId;
    const toPId = wiringStart.isOutput ? targetPort.id : wiringStart.port.id;

    // Default color from standard
    const sigCategory = wiringStart.port.signalCategory;
    const defaultColor = activeColorStandard[sigCategory] || '#EAB308';

    // Generate smart Cable ID tag according to user AV standard (V100X, V200X, U100X, C100X, A100X, M100X)
    const fromDev = devices.find((d) => d.id === fromDevId) || null;
    const toDev = devices.find((d) => d.id === toDevId) || null;
    const tag = generateSmartCableTag(sigCategory, fromDev, toDev, cables);

    const newCable: CableConnection = {
      id: `cable-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      cableIdTag: tag,
      fromDeviceId: fromDevId,
      fromPortId: fromPId,
      toDeviceId: toDevId,
      toPortId: toPId,
      color: defaultColor,
      signalCategory: sigCategory,
      cableType: `${wiringStart.port.connectorType} Cable`,
      lineStyle: routingStyle,
      lengthMeters: 5.0,
    };

    onUpdateCables([...cables, newCable]);
    onSelectElement('cable', newCable.id);
    setWiringStart(null);
    setHoveredTargetPort(null);
    setWirePreviewValidation(null);
  };

  // HTML5 Drag and Drop from Sidebar
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const rawData = e.dataTransfer.getData('application/json');
    if (!rawData) return;

    try {
      const template: DeviceTemplate = JSON.parse(rawData);
      const coords = getCanvasCoords(e.clientX, e.clientY);
      onAddDeviceFromTemplate(template, coords.x, coords.y);
    } catch (err) {
      console.error('Failed to drop device template', err);
    }
  };

  // Selected cable inspector properties
  const selectedCable = cables.find((c) => c.id === selectedCableId);

  // Precompute orthogonal routes and vertical segments for all intra-sheet cables to enable crossover jump arcs
  const { cableRouteMap, allVerticalSegments, allRoutedSegments } = useMemo(() => {
    const routeMap = new Map<
      string,
      {
        pathResult: { pathD: string; midPoint: Point; points?: Point[]; lengthEstimate: number };
        p1: Point;
        p2: Point;
        points: Point[];
      }
    >();
    const vSegs: VerticalSegment[] = [];
    let routedSegs: RoutedSegment[] = [];

    // Track cables leaving from the same device and same device-pair to guarantee non-overlapping parallel lanes
    const devOutCounts = new Map<string, number>();
    const pairCounts = new Map<string, number>();

    cables.forEach((cable) => {
      const p1 = getPortCoordinates(cable.fromDeviceId, cable.fromPortId, true);
      const p2 = getPortCoordinates(cable.toDeviceId, cable.toPortId, false);
      if (!p1 || !p2) return;

      const stubLength = getCableStubLength(cable.cableIdTag);

      // Dedicated raceway lane separation:
      // 1. Category base offset (different signal categories route in separated parallel corridors)
      const catBase = CATEGORY_LANE_OFFSETS[cable.signalCategory] ?? 0;

      // 2. Intra-device / port-level sub-lane offset:
      // Cables branching in opposite vertical directions (one up, one down) share the same vertical space!
      // Only separate cables that travel in the same vertical direction.
      const vDir = p2.y < p1.y - 10 ? 'up' : p2.y > p1.y + 10 ? 'down' : 'flat';
      const devDirKey = `${cable.fromDeviceId}-${vDir}`;
      const outIdx = devOutCounts.get(devDirKey) || 0;
      devOutCounts.set(devDirKey, outIdx + 1);

      const pairKey = `${cable.fromDeviceId}->${cable.toDeviceId}`;
      const pairIdx = pairCounts.get(pairKey) || 0;
      pairCounts.set(pairKey, pairIdx + 1);

      const subOffset = (outIdx + pairIdx) * 20;
      const laneOffset = catBase >= 0 ? catBase + subOffset : catBase - subOffset;
      const orthoLaneOffset = cable.signalCategory === 'video' ? 0 : laneOffset;

      let pathResult: { pathD: string; midPoint: Point; points?: Point[]; lengthEstimate: number };

      if (cable.lineStyle === 'orthogonal') {
        pathResult = generateSmartOrthogonalPath(p1, p2, {
          obstacles,
          fromDeviceId: cable.fromDeviceId,
          toDeviceId: cable.toDeviceId,
          laneOffset: orthoLaneOffset,
          signalCategory: cable.signalCategory,
          waypoints: cable.waypoints,
          radius: 0,
          stubLength,
          existingSegments: routedSegs,
        });
      } else if (cable.lineStyle === 'curved') {
        pathResult = generateCurvedPath(p1, p2, laneOffset);
      } else if (cable.lineStyle === 'wireless') {
        pathResult = {
          pathD: `M ${p1.x} ${p1.y} L ${p1.x + 20} ${p1.y} M ${p2.x - 20} ${p2.y} L ${p2.x} ${p2.y}`,
          midPoint: { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 },
          points: [p1, { x: p1.x + 20, y: p1.y }, { x: p2.x - 20, y: p2.y }, p2],
          lengthEstimate: 0,
        };
      } else {
        pathResult = generateDirectPath(p1, p2);
      }

      const points = pathResult.points || [p1, p2];
      routeMap.set(cable.id, { pathResult, p1, p2, points });

      if (cable.lineStyle === 'orthogonal' && points.length >= 2) {
        vSegs.push(...extractVerticalSegments(cable.id, points));
        routedSegs.push(
          ...extractRoutedSegments(
            cable.id,
            cable.signalCategory,
            points,
            cable.fromDeviceId,
            cable.toDeviceId
          )
        );
      }
    });

    // Pass 2: Minimal Hops Refinement
    // Re-evaluate orthogonal cables against all other routed cables to prefer minimal hops
    if (cables.length > 1) {
      cables.forEach((cable) => {
        if (cable.lineStyle !== 'orthogonal') return;
        if (cable.waypoints && cable.waypoints.length > 0) return;

        const p1 = getPortCoordinates(cable.fromDeviceId, cable.fromPortId, true);
        const p2 = getPortCoordinates(cable.toDeviceId, cable.toPortId, false);
        if (!p1 || !p2) return;

        const currentEntry = routeMap.get(cable.id);
        if (!currentEntry) return;

        const otherSegments = routedSegs.filter((s) => s.cableId !== cable.id);
        const currentHops = countPathHops(currentEntry.points, otherSegments);

        // If current path already has 0 hops, it's already optimal
        if (currentHops === 0) return;

        const stubLength = getCableStubLength(cable.cableIdTag);
        const catBase = CATEGORY_LANE_OFFSETS[cable.signalCategory] ?? 0;
        const orthoLaneOffset = cable.signalCategory === 'video' ? 0 : catBase;

        const refinedResult = generateSmartOrthogonalPath(p1, p2, {
          obstacles,
          fromDeviceId: cable.fromDeviceId,
          toDeviceId: cable.toDeviceId,
          laneOffset: orthoLaneOffset,
          signalCategory: cable.signalCategory,
          waypoints: cable.waypoints,
          radius: 0,
          stubLength,
          existingSegments: otherSegments,
        });

        const refinedPoints = refinedResult.points || [p1, p2];
        const refinedHops = countPathHops(refinedPoints, otherSegments);

        if (refinedHops < currentHops) {
          routeMap.set(cable.id, {
            pathResult: refinedResult,
            p1,
            p2,
            points: refinedPoints,
          });
          routedSegs = [
            ...otherSegments,
            ...extractRoutedSegments(
              cable.id,
              cable.signalCategory,
              refinedPoints,
              cable.fromDeviceId,
              cable.toDeviceId
            ),
          ];
        }
      });
    }

    // Rebuild final vertical segments from finalized routes to ensure jump arcs match perfectly
    const finalVSegs: VerticalSegment[] = [];
    routeMap.forEach((entry, cableId) => {
      const c = cables.find((cb) => cb.id === cableId);
      if (c && c.lineStyle === 'orthogonal' && entry.points.length >= 2) {
        finalVSegs.push(...extractVerticalSegments(cableId, entry.points));
      }
    });

    return { cableRouteMap: routeMap, allVerticalSegments: finalVSegs, allRoutedSegments: routedSegs };
  }, [cables, devices, obstacles]);

  return (
    <div
      ref={containerRef}
      onMouseDown={handleCanvasMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
      className={`flex-1 relative overflow-hidden bg-slate-950 select-none ${
        currentTool === 'pan' || isPanning
          ? 'cursor-grab active:cursor-grabbing'
          : currentTool === 'wire'
          ? 'cursor-crosshair'
          : currentTool === 'annotate'
          ? 'cursor-cell'
          : 'cursor-default'
      }`}
    >
      {/* Precision CAD Dotted Grid Background */}
      <div
        id="cad-canvas-bg"
        className="absolute inset-0 pointer-events-none"
        style={{
          backgroundImage: `
            radial-gradient(circle, rgba(148, 163, 184, 0.40) 1.5px, transparent 1.5px),
            radial-gradient(circle, rgba(148, 163, 184, 0.20) 1px, transparent 1px)
          `,
          backgroundSize: `${100 * zoom}px ${100 * zoom}px, ${20 * zoom}px ${20 * zoom}px`,
          backgroundPosition: `${pan.x}px ${pan.y}px, ${pan.x}px ${pan.y}px`,
        }}
      />

      {/* Main World Container with Pan & Zoom Transform */}
      <div
        className="absolute origin-top-left"
        style={{
          transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
        }}
      >
        {/* Visual CAD Page Sheet Border */}
        <div
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            width: '3200px',
            height: '2400px',
            border: '2.5px solid rgba(148, 163, 184, 0.25)', // Professional grey grid line
            boxShadow: '0 0 35px rgba(0, 0, 0, 0.75)',
            backgroundColor: 'rgba(11, 15, 25, 0.15)', // Active drawing space sheet background
            pointerEvents: 'none',
          }}
          className="z-0"
        >
          {/* Subtle watermarks/labels on the sheet borders */}
          <div className="absolute top-4 left-4 font-mono text-[9px] text-slate-500/40 uppercase tracking-widest select-none">
            Active Layout Workspace
          </div>
          <div className="absolute bottom-4 left-4 font-mono text-[8px] text-slate-500/30 uppercase tracking-widest select-none">
            Origin (0,0)
          </div>

          {/* AV Engineering Title Block (AVIXA / ANSI Standard Title Block) */}
          {metadata && (
            <div
              className="absolute bottom-6 right-6 w-[520px] bg-slate-950/95 border-2 border-slate-700/80 rounded-lg shadow-2xl p-4 pointer-events-auto select-none text-slate-100 font-mono text-xs z-10 hover:border-sky-500/60 transition-all group"
            >
              <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-800">
                <div className="flex items-center gap-2.5">
                  <div className="w-7 h-7 rounded bg-sky-500/10 border border-sky-400/30 flex items-center justify-center text-sky-400 font-bold text-xs tracking-wider">
                    AV
                  </div>
                  <div>
                    <span className="font-bold text-sky-400 text-xs tracking-wider uppercase block">
                      {metadata.company || 'APEX AV ENGINEERING'}
                    </span>
                    <div className="text-[10px] text-slate-300 font-sans truncate max-w-[280px]">
                      {metadata.name}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  {onOpenProjectMetadata && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenProjectMetadata();
                      }}
                      className="px-2.5 py-1 bg-slate-800 hover:bg-sky-600 text-slate-200 hover:text-white rounded text-[10px] flex items-center gap-1 transition-colors border border-slate-700 hover:border-sky-500 font-sans font-medium"
                      title="Set Project Details & Revision History"
                    >
                      <FolderGit2 className="w-3 h-3 text-sky-400" />
                      <span>Edit Revs</span>
                    </button>
                  )}
                  {onOpenSheetManager && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenSheetManager();
                      }}
                      className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white rounded text-[10px] flex items-center gap-1 transition-colors border border-slate-700 font-sans font-medium"
                      title="Manage Drawing Sheets"
                    >
                      <Layers className="w-3 h-3 text-sky-400" />
                      <span>Sheet</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Title Block Grid */}
              <div className="grid grid-cols-3 gap-2 text-[11px] bg-slate-900/90 p-2.5 rounded border border-slate-800/80">
                <div className="col-span-2 border-r border-slate-800 pr-2.5 space-y-1.5">
                  <div>
                    <span className="text-[9px] text-slate-500 block uppercase">Client / Organization</span>
                    <span className="text-slate-200 font-sans text-xs truncate block font-medium">
                      {metadata.client || 'N/A'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[9px] text-slate-500 block uppercase">Facility / Site Location</span>
                    <span className="text-slate-300 font-sans text-[11px] truncate block">
                      {metadata.location || 'N/A'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[9px] text-slate-500 block uppercase">Drawing Sheet Title</span>
                    <span className="text-sky-300 font-sans text-xs font-semibold truncate block">
                      {currentSheet?.name || 'Schematic Diagram'}
                    </span>
                  </div>
                </div>

                <div className="pl-1.5 space-y-1.5 flex flex-col justify-between">
                  <div>
                    <span className="text-[9px] text-slate-500 block uppercase">Drawing No.</span>
                    <span className="text-sky-400 font-bold text-sm block">
                      {currentSheet?.sheetNumber || 'AV-101'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[9px] text-slate-500 block uppercase">Revision</span>
                    <span className="text-amber-300 font-bold text-xs block">
                      {metadata.revision || 'Rev A'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[9px] text-slate-500 block uppercase">Date / Eng</span>
                    <span className="text-slate-400 text-[10px] block truncate">
                      {metadata.date} • {metadata.engineer || 'Lead Eng'}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* SVG Plane for Cables, Wires, and Signal Waves */}
        <svg
          className="absolute inset-0 pointer-events-none overflow-visible"
          style={{ width: '6000px', height: '4500px' }}
        >
          <defs>
            <linearGradient id="signalPulse" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.2" />
              <stop offset="50%" stopColor="#38bdf8" stopOpacity="1" />
              <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.2" />
            </linearGradient>

            <filter id="glow" x="-20%" y="-20%" width="140%" height="140%">
              <feGaussianBlur stdDeviation="3" result="blur" />
              <feComposite in="SourceGraphic" in2="blur" operator="over" />
            </filter>
          </defs>

          {/* Layer 1: Cable Paths & Wires (rendered in the background so no wire can ever draw over a label) */}
          {cables.map((cable) => {
            const p1 = getPortCoordinates(cable.fromDeviceId, cable.fromPortId, true);
            const p2 = getPortCoordinates(cable.toDeviceId, cable.toPortId, false);

            // Case 2: Outgoing Cross-Sheet Link (wire stub line)
            if (p1 && !p2) {
              const isSelected = selectedCableId === cable.id;
              const isTraced = tracedCableIds.has(cable.id);
              const cableColor = isTraced ? '#10b981' : cable.color;

              const tagText = cable.cableIdTag;
              const tagWidth = Math.max(34, tagText.length * 6.2 + 8);
              const pillWidth = tagWidth + 12;
              const chevWidth = 34;
              const overlap = 8;
              const wireStubLen = 12;

              const pillX = p1.x + wireStubLen;
              const totalWidth = wireStubLen + (pillWidth - overlap) + chevWidth;

              return (
                <g
                  key={`wire-out-${cable.id}`}
                  className="pointer-events-auto cursor-pointer group"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectElement('cable', cable.id);
                  }}
                >
                  {/* Invisible wide stroke for easy clicking */}
                  <line
                    x1={p1.x}
                    y1={p1.y}
                    x2={p1.x + totalWidth}
                    y2={p1.y}
                    stroke="transparent"
                    strokeWidth="16"
                  />
                  {/* Wire stub line from out port to off-page terminal */}
                  <line
                    x1={p1.x}
                    y1={p1.y}
                    x2={pillX}
                    y2={p1.y}
                    stroke={cableColor}
                    strokeWidth={isSelected ? '2.5' : '2'}
                  />
                </g>
              );
            }

            // Case 3: Incoming Cross-Sheet Link (wire stub line)
            if (!p1 && p2) {
              const isSelected = selectedCableId === cable.id;
              const isTraced = tracedCableIds.has(cable.id);
              const cableColor = isTraced ? '#10b981' : cable.color;

              const tagText = cable.cableIdTag;
              const tagWidth = Math.max(34, tagText.length * 6.2 + 8);
              const pillWidth = tagWidth + 12;
              const chevWidth = 34;
              const overlap = 8;
              const wireStubLen = 12;

              const totalWidth = (chevWidth - overlap) + pillWidth + wireStubLen;
              const chevX = p2.x - totalWidth;
              const pillX = chevX + chevWidth - overlap;
              const wireStartX = pillX + pillWidth;

              return (
                <g
                  key={`wire-in-${cable.id}`}
                  className="pointer-events-auto cursor-pointer group"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectElement('cable', cable.id);
                  }}
                >
                  {/* Invisible wide stroke for easy clicking */}
                  <line
                    x1={chevX}
                    y1={p2.y}
                    x2={p2.x}
                    y2={p2.y}
                    stroke="transparent"
                    strokeWidth="16"
                  />
                  {/* Wire stub line entering into destination port */}
                  <line
                    x1={wireStartX}
                    y1={p2.y}
                    x2={p2.x}
                    y2={p2.y}
                    stroke={cableColor}
                    strokeWidth={isSelected ? '2.5' : '2'}
                  />
                </g>
              );
            }

            // If neither port is on this sheet, skip
            if (!p1 || !p2) return null;

            // Case 1: Standard Intra-Sheet Cable
            const routeData = cableRouteMap.get(cable.id);
            if (!routeData) return null;

            const { pathResult, points } = routeData;
            const isSelected = selectedCableId === cable.id;
            const isTraced = tracedCableIds.has(cable.id);
            const cableIssues = validationIssues.filter((i) => i.cableId === cable.id);
            const hasError = cableIssues.some((i) => i.severity === 'error');

            const cablePathD =
              cable.lineStyle === 'orthogonal'
                ? buildPathWithJumpArcs(points, allVerticalSegments, cable.id)
                : pathResult.pathD;

            const cableColor = isTraced
              ? '#10b981'
              : hasError
              ? '#ef4444'
              : cable.color;

            if (cable.lineStyle === 'wireless') {
              const ctrlY = Math.min(p1.y, p2.y) - 35;
              const dashedWirelessPath = `M ${p1.x + 20} ${p1.y} Q ${(p1.x + p2.x) / 2} ${ctrlY} ${p2.x - 20} ${p2.y}`;

              return (
                <g
                  key={`line-${cable.id}`}
                  className="pointer-events-auto cursor-pointer group"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectElement('cable', cable.id);
                  }}
                >
                  {/* Invisible hit targets around stubs */}
                  <line x1={p1.x} y1={p1.y} x2={p1.x + 20} y2={p1.y} stroke="transparent" strokeWidth="16" />
                  <line x1={p2.x - 20} y1={p2.y} x2={p2.x} y2={p2.y} stroke="transparent" strokeWidth="16" />

                  {/* Wire stubs entering ports */}
                  <line
                    x1={p1.x}
                    y1={p1.y}
                    x2={p1.x + 20}
                    y2={p1.y}
                    stroke={cableColor}
                    strokeWidth={isSelected ? '2.5' : '2'}
                  />
                  <line
                    x1={p2.x - 20}
                    y1={p2.y}
                    x2={p2.x}
                    y2={p2.y}
                    stroke={cableColor}
                    strokeWidth={isSelected ? '2.5' : '2'}
                  />

                  {/* Wireless connection trajectory when selected or traced */}
                  {(isSelected || isTraced) && (
                    <path
                      d={dashedWirelessPath}
                      fill="none"
                      stroke={cableColor}
                      strokeWidth="1.5"
                      strokeDasharray="4 4"
                      strokeOpacity="0.75"
                    />
                  )}
                </g>
              );
            }

            return (
              <g
                key={`line-${cable.id}`}
                className="pointer-events-auto cursor-pointer group"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectElement('cable', cable.id);
                }}
              >
                {/* Wide invisible path for easy clicking / hover */}
                <path
                  d={cablePathD}
                  fill="none"
                  stroke="transparent"
                  strokeWidth="16"
                />

                {/* Outer shadow / selection glow */}
                {isSelected && (
                  <path
                    d={cablePathD}
                    fill="none"
                    stroke="#38bdf8"
                    strokeWidth="6"
                    strokeOpacity="0.5"
                    filter="url(#glow)"
                  />
                )}

                {/* Signal path tracing glow */}
                {isTraced && (
                  <path
                    d={cablePathD}
                    fill="none"
                    stroke="#10b981"
                    strokeWidth="5"
                    strokeOpacity="0.6"
                    filter="url(#glow)"
                  />
                )}

                {/* Base Cable Line */}
                <path
                  d={cablePathD}
                  fill="none"
                  stroke={cableColor}
                  strokeWidth={isSelected ? '2.5' : '2'}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="transition-colors"
                />

                {/* Live Signal Flow Animation Pulse (traveling dashes) */}
                {(isSimulatingSignal || isTraced) && !hasError && (
                  <path
                    d={cablePathD}
                    fill="none"
                    stroke="#ffffff"
                    strokeWidth="2.5"
                    strokeDasharray="6, 12"
                    className="animate-signal-flow"
                    strokeOpacity="0.85"
                  />
                )}
              </g>
            );
          })}

          {/* Layer 2: All Cable Labels, Cross-Sheet Badges & Waypoints (strictly on top of all wires so cables NEVER overlap labels) */}
          {cables.map((cable) => {
            const p1 = getPortCoordinates(cable.fromDeviceId, cable.fromPortId, true);
            const p2 = getPortCoordinates(cable.toDeviceId, cable.toPortId, false);

            // Case 2: Outgoing Cross-Sheet Link Badges
            if (p1 && !p2) {
              const destDev = allProjectDevices.find((d) => d.id === cable.toDeviceId);
              const destSheet = sheets.find(
                (s) => s.devices.some((d) => d.id === cable.toDeviceId) || s.id === cable.toSheetId
              );
              const destPort = destDev
                ? [...destDev.inputs, ...destDev.outputs].find((p) => p.id === cable.toPortId)
                : null;

              const isSelected = selectedCableId === cable.id;
              const isTraced = tracedCableIds.has(cable.id);
              const cableColor = isTraced ? '#10b981' : cable.color;

              const sheetLabel = destSheet?.sheetNumber || 'DEST';
              const devLabel = destDev ? (destDev.customName || destDev.model) : 'Device';
              const portLabel = destPort ? destPort.name : 'In';

              const tagText = cable.cableIdTag;
              const tagWidth = Math.max(34, tagText.length * 6.2 + 8);
              const pillWidth = tagWidth + 12;
              const chevWidth = 34;
              const overlap = 8;
              const wireStubLen = 12;

              const pillX = p1.x + wireStubLen;
              const chevX = pillX + pillWidth - overlap;

              return (
                <g key={`label-out-${cable.id}`} className="pointer-events-auto">
                  {/* Cable ID Tag Badge Pill */}
                  <g
                    transform={`translate(${pillX}, ${p1.y})`}
                    className="cursor-pointer"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectElement('cable', cable.id);
                    }}
                  >
                    <rect
                      x="0"
                      y="-8"
                      width={pillWidth}
                      height="16"
                      rx="3"
                      fill="#0b0f19"
                      stroke={isSelected ? '#38bdf8' : cableColor}
                      strokeWidth="1.2"
                      className="shadow-sm"
                    />
                    <text
                      x={(pillWidth - overlap) / 2}
                      y="3"
                      textAnchor="middle"
                      fill="#f8fafc"
                      fontSize="8"
                      fontFamily="monospace"
                      fontWeight="600"
                    >
                      {tagText}
                    </text>
                  </g>

                  {/* Compact link arrow chevron overlapping the right of the label pill */}
                  <g
                    transform={`translate(${chevX}, ${p1.y})`}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (destSheet && onNavigateToSheet) {
                        onNavigateToSheet(destSheet.id);
                      }
                    }}
                    className="cursor-pointer hover:opacity-95"
                  >
                    <title>{`Jump to Sheet ${sheetLabel} (${devLabel} - ${portLabel})`}</title>
                    <polygon
                      points="0,-8 26,-8 34,0 26,8 0,8"
                      fill="#090d16"
                      stroke={isSelected ? '#38bdf8' : cableColor}
                      strokeWidth="1.4"
                      className="group-hover:stroke-sky-400 group-hover:fill-slate-900 transition-colors"
                    />
                    <text
                      x="16"
                      y="2.5"
                      textAnchor="middle"
                      fill="#38bdf8"
                      fontSize="7.5"
                      fontFamily="monospace"
                      fontWeight="700"
                    >
                      {sheetLabel}
                    </text>
                  </g>
                </g>
              );
            }

            // Case 3: Incoming Cross-Sheet Link Badges
            if (!p1 && p2) {
              const srcDev = allProjectDevices.find((d) => d.id === cable.fromDeviceId);
              const srcSheet = sheets.find(
                (s) => s.devices.some((d) => d.id === cable.fromDeviceId) || s.id === cable.fromSheetId
              );
              const srcPort = srcDev
                ? [...srcDev.inputs, ...srcDev.outputs].find((p) => p.id === cable.fromPortId)
                : null;

              const isSelected = selectedCableId === cable.id;
              const isTraced = tracedCableIds.has(cable.id);
              const cableColor = isTraced ? '#10b981' : cable.color;

              const sheetLabel = srcSheet?.sheetNumber || 'SRC';
              const devLabel = srcDev ? (srcDev.customName || srcDev.model) : 'Device';
              const portLabel = srcPort ? srcPort.name : 'Out';

              const tagText = cable.cableIdTag;
              const tagWidth = Math.max(34, tagText.length * 6.2 + 8);
              const pillWidth = tagWidth + 12;
              const chevWidth = 34;
              const overlap = 8;
              const wireStubLen = 12;

              const totalWidth = chevWidth + (pillWidth - overlap) + wireStubLen;
              // Chevron/page on the LEFT side, label pill on the RIGHT side near input port
              const chevX = p2.x - totalWidth;
              const pillX = chevX + chevWidth - overlap;

              return (
                <g key={`label-in-${cable.id}`} className="pointer-events-auto">
                  {/* Cable ID Tag Badge Pill on the RIGHT side near input port */}
                  <g
                    transform={`translate(${pillX}, ${p2.y})`}
                    className="cursor-pointer"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectElement('cable', cable.id);
                    }}
                  >
                    <rect
                      x="0"
                      y="-8"
                      width={pillWidth}
                      height="16"
                      rx="3"
                      fill="#0b0f19"
                      stroke={isSelected ? '#38bdf8' : cableColor}
                      strokeWidth="1.2"
                      className="shadow-sm"
                    />
                    <text
                      x={pillWidth / 2}
                      y="3"
                      textAnchor="middle"
                      fill="#f8fafc"
                      fontSize="8"
                      fontFamily="monospace"
                      fontWeight="600"
                    >
                      {tagText}
                    </text>
                  </g>

                  {/* Incoming link arrow chevron on the LEFT side pointing right towards pill/port - Layered ON TOP of the label pill */}
                  <g
                    transform={`translate(${chevX}, ${p2.y})`}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (srcSheet && onNavigateToSheet) {
                        onNavigateToSheet(srcSheet.id);
                      }
                    }}
                    className="cursor-pointer hover:opacity-95"
                  >
                    <title>{`Jump to Sheet ${sheetLabel} (${devLabel} - ${portLabel})`}</title>
                    <polygon
                      points="0,-8 26,-8 34,0 26,8 0,8"
                      fill="#090d16"
                      stroke={isSelected ? '#38bdf8' : cableColor}
                      strokeWidth="1.4"
                      className="group-hover:stroke-sky-400 group-hover:fill-slate-900 transition-colors"
                    />
                    <text
                      x="16"
                      y="2.5"
                      textAnchor="middle"
                      fill="#38bdf8"
                      fontSize="7.5"
                      fontFamily="monospace"
                      fontWeight="700"
                    >
                      {sheetLabel}
                    </text>
                  </g>
                </g>
              );
            }

            if (!p1 || !p2) return null;

            // Case 1: Standard Intra-Sheet Cable Labels & Waypoint Handles
            const routeData = cableRouteMap.get(cable.id);
            if (!routeData) return null;

            const { pathResult } = routeData;
            const isSelected = selectedCableId === cable.id;
            const isTraced = tracedCableIds.has(cable.id);
            const cableIssues = validationIssues.filter((i) => i.cableId === cable.id);
            const hasError = cableIssues.some((i) => i.severity === 'error');
            const hasWarning = cableIssues.some((i) => i.severity === 'warning');

            const badgeWidth = getCableBadgeWidth(cable.cableIdTag);
            const cableColor = isTraced
              ? '#10b981'
              : hasError
              ? '#ef4444'
              : cable.color;

            // Short runs or tight S-patterns (<180px) where two badges would collide: use a single badge (except wireless which always shows both port arrows)
            const isSameHorizontal = Math.abs(p1.y - p2.y) < 2 && p2.x > p1.x;
            const horizontalDist = p2.x - p1.x;
            const isShortCable =
              cable.lineStyle !== 'wireless' &&
              ((isSameHorizontal && horizontalDist < 260) ||
              (p2.x > p1.x && horizontalDist < 180));

            return (
              <g key={`labels-${cable.id}`} className="pointer-events-auto">
                {/* Cable Tag Label Badge(s) */}
                {isShortCable ? (
                  /* Single Centered Badge for Short Runs / Tight S-Patterns */
                  <g
                    transform={
                      isSameHorizontal
                        ? `translate(${(p1.x + p2.x) / 2 - badgeWidth / 2}, ${p1.y})`
                        : `translate(${pathResult.midPoint.x - badgeWidth / 2}, ${pathResult.midPoint.y})`
                    }
                    className="cursor-pointer"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectElement('cable', cable.id);
                    }}
                  >
                    <rect
                      x="0"
                      y="-9"
                      width={badgeWidth}
                      height="18"
                      rx="3"
                      fill="#0b0f19"
                      stroke={isSelected ? '#38bdf8' : cableColor}
                      strokeWidth="1.5"
                      className="shadow-sm"
                    />
                    <text
                      x={badgeWidth / 2}
                      y="3.5"
                      textAnchor="middle"
                      fill="#f8fafc"
                      fontSize="8"
                      fontFamily="monospace"
                      fontWeight="600"
                    >
                      {cable.cableIdTag}
                    </text>
                  </g>
                ) : (
                  <>
                    {/* Cable Tag Label Badge at SOURCE / OUT PORT */}
                    <g
                      transform={`translate(${p1.x + 20}, ${p1.y})`}
                      className="cursor-pointer"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectElement('cable', cable.id);
                      }}
                    >
                      {/* Label pill background and border */}
                      <rect
                        x="0"
                        y="-9"
                        width={badgeWidth}
                        height="18"
                        rx="3"
                        fill="#0b0f19"
                        stroke={isSelected ? '#38bdf8' : cableColor}
                        strokeWidth="1.5"
                        className="shadow-sm"
                      />
                      <text
                        x={cable.lineStyle === 'wireless' ? (badgeWidth - 5) / 2 : badgeWidth / 2}
                        y="3.5"
                        textAnchor="middle"
                        fill="#f8fafc"
                        fontSize="8"
                        fontFamily="monospace"
                        fontWeight="600"
                      >
                        {cable.cableIdTag}
                      </text>

                      {/* Arrow portion rendered ON TOP of the label pill */}
                      {cable.lineStyle === 'wireless' && (
                        <g pointerEvents="none">
                          <path
                            d={`M ${badgeWidth - 8} -9 L ${badgeWidth + 2} 0 L ${badgeWidth - 8} 9 Z`}
                            fill={isSelected ? '#38bdf8' : cableColor}
                            stroke={isSelected ? '#38bdf8' : cableColor}
                            strokeWidth="1.5"
                            strokeLinejoin="round"
                          />
                        </g>
                      )}
                    </g>

                    {/* Cable Tag Label Badge at DESTINATION / IN PORT */}
                    <g
                      transform={`translate(${p2.x - 20 - badgeWidth}, ${p2.y})`}
                      className="cursor-pointer"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectElement('cable', cable.id);
                      }}
                    >
                      {/* Label pill background and border */}
                      <rect
                        x="0"
                        y="-9"
                        width={badgeWidth}
                        height="18"
                        rx="3"
                        fill="#0b0f19"
                        stroke={isSelected ? '#38bdf8' : cableColor}
                        strokeWidth="1.5"
                        className="shadow-sm"
                      />
                      <text
                        x={cable.lineStyle === 'wireless' ? (badgeWidth - 8) / 2 : badgeWidth / 2}
                        y="3.5"
                        textAnchor="middle"
                        fill="#f8fafc"
                        fontSize="8"
                        fontFamily="monospace"
                        fontWeight="600"
                      >
                        {cable.cableIdTag}
                      </text>

                      {/* Arrow portion rendered ON TOP of the label pill pointing directly into the port */}
                      {cable.lineStyle === 'wireless' && (
                        <g pointerEvents="none">
                          <path
                            d={`M ${badgeWidth - 8} -9 L ${badgeWidth + 20} 0 L ${badgeWidth - 8} 9 Z`}
                            fill={isSelected ? '#38bdf8' : cableColor}
                            stroke={isSelected ? '#38bdf8' : cableColor}
                            strokeWidth="1.5"
                            strokeLinejoin="round"
                          />
                        </g>
                      )}
                    </g>
                  </>
                )}

                {/* Manual Cable Bend Waypoint Nodes (Request 7) */}
                {isSelected && (
                  <g className="cursor-default">
                    {/* Draggable manual bend waypoint handles */}
                    {(cable.waypoints || []).map((wp, wpIdx) => (
                      <g key={`wp-${wpIdx}`} transform={`translate(${wp.x}, ${wp.y})`}>
                        <circle
                          cx="0"
                          cy="0"
                          r="7"
                          fill="#0284c7"
                          stroke="#ffffff"
                          strokeWidth="2"
                          className="cursor-move hover:scale-125 transition-transform drop-shadow-md"
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            setDraggingWaypoint({ cableId: cable.id, index: wpIdx });
                          }}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            const currentWps = cable.waypoints || [];
                            onUpdateCables(
                              cables.map((c) =>
                                c.id === cable.id
                                  ? { ...c, waypoints: currentWps.filter((_, idx) => idx !== wpIdx) }
                                  : c
                              )
                            );
                          }}
                        >
                          <title>Drag node to adjust bend path (Right-click to remove)</title>
                        </circle>
                        <circle cx="0" cy="0" r="2.5" fill="#ffffff" pointerEvents="none" />
                      </g>
                    ))}

                    {/* Quick "+" handle at cable midpoint to add a new manual bend node */}
                    <g
                      transform={`translate(${pathResult.midPoint.x}, ${pathResult.midPoint.y})`}
                      onClick={(e) => {
                        e.stopPropagation();
                        const currentWps = cable.waypoints || [];
                        const newWp = {
                          x: Math.round(pathResult.midPoint.x / 20) * 20,
                          y: Math.round(pathResult.midPoint.y / 20) * 20,
                        };
                        onUpdateCables(
                          cables.map((c) =>
                            c.id === cable.id
                              ? { ...c, waypoints: [...currentWps, newWp] }
                              : c
                          )
                        );
                      }}
                      className="cursor-pointer group/node"
                    >
                      <circle
                        cx="0"
                        cy="0"
                        r="6.5"
                        fill="#0b0f19"
                        stroke="#38bdf8"
                        strokeWidth="1.5"
                        className="group-hover/node:scale-125 group-hover/node:fill-sky-900 transition-transform shadow-md"
                      />
                      <text
                        x="0"
                        y="3"
                        textAnchor="middle"
                        fill="#38bdf8"
                        fontSize="9"
                        fontWeight="bold"
                        className="pointer-events-none"
                      >
                        +
                      </text>
                      <title>Click to add manual routing bend node</title>
                    </g>
                  </g>
                )}

                {/* Warning / Error Indicator Icon on Cable */}
                {(hasError || hasWarning) && (
                  <g
                    transform={`translate(${
                      p1 ? p1.x + 20 + badgeWidth : pathResult.midPoint.x
                    }, ${
                      p1 ? p1.y - 10 : pathResult.midPoint.y - 14
                    })`}
                    className="cursor-help"
                  >
                    <circle
                      cx="0"
                      cy="0"
                      r="6"
                      fill={hasError ? '#ef4444' : '#f59e0b'}
                      stroke="#0f172a"
                      strokeWidth="1.5"
                    />
                    <text
                      x="0"
                      y="3"
                      textAnchor="middle"
                      fill="#ffffff"
                      fontSize="9"
                      fontWeight="bold"
                    >
                      !
                    </text>
                    <title>
                      {cableIssues.map((i) => `${i.title}: ${i.message}`).join('\n')}
                    </title>
                  </g>
                )}
              </g>
            );
          })}

          {/* Interactive In-Progress Wire being dragged */}
          {wiringStart && (
            <g>
              {(() => {
                let p2 = currentMousePos;
                if (hoveredTargetPort) {
                  const targetCoords = getPortCoordinates(
                    hoveredTargetPort.deviceId,
                    hoveredTargetPort.port.id,
                    hoveredTargetPort.isOutput
                  );
                  if (targetCoords) p2 = targetCoords;
                }

                const pathResult =
                  routingStyle === 'orthogonal'
                    ? generateSmartOrthogonalPath(wiringStart.startPoint, p2, {
                        obstacles,
                        fromDeviceId: wiringStart.deviceId,
                        toDeviceId: hoveredTargetPort?.deviceId,
                        signalCategory: wiringStart.port.signalCategory,
                        radius: 0,
                        stubLength: 100,
                        existingSegments: allRoutedSegments,
                      })
                    : routingStyle === 'curved' || routingStyle === 'wireless'
                    ? generateCurvedPath(wiringStart.startPoint, p2)
                    : generateDirectPath(wiringStart.startPoint, p2);

                const hasPreviewError =
                  wirePreviewValidation?.some((i) => i.severity === 'error') || false;
                const hasPreviewWarning =
                  wirePreviewValidation?.some((i) => i.severity === 'warning') || false;

                const wireColor = hasPreviewError
                  ? '#ef4444'
                  : hasPreviewWarning
                  ? '#f59e0b'
                  : '#38bdf8';

                return (
                  <>
                    <path
                      d={pathResult.pathD}
                      fill="none"
                      stroke={wireColor}
                      strokeWidth="2.5"
                      strokeDasharray="4, 4"
                    />
                    <circle cx={p2.x} cy={p2.y} r="5" fill={wireColor} />
                  </>
                );
              })()}
            </g>
          )}

          {/* Dynamic CAD Spacing & Raceway Clearance Guides while Dragging Blocks */}
          {activeDraggingIds.length === 1 && (() => {
            const draggedDev = devices.find((d) => d.id === activeDraggingIds[0]);
            if (!draggedDev) return null;
            const dLay = getDeviceLayout(draggedDev);

            return (
              <g className="pointer-events-none">
                {devices
                  .filter((other) => other.id !== draggedDev.id)
                  .map((other) => {
                    const otherLay = getDeviceLayout(other);

                    // 1. Vertical 1-Space (20px) Clearance Guide
                    const sharesCol =
                      draggedDev.x < other.x + otherLay.deviceWidth &&
                      draggedDev.x + dLay.deviceWidth > other.x;

                    let vGuide = null;
                    if (sharesCol) {
                      const isAbove = draggedDev.y + dLay.totalHeight <= other.y;
                      const isBelow = draggedDev.y >= other.y + otherLay.totalHeight;
                      const gapY = isAbove
                        ? other.y - (draggedDev.y + dLay.totalHeight)
                        : draggedDev.y - (other.y + otherLay.totalHeight);

                      if (Math.abs(gapY - MIN_VERTICAL_DEVICE_GAP) <= 10) {
                        const midGapY = isAbove
                          ? other.y - 10
                          : other.y + otherLay.totalHeight + 10;
                        const minX = Math.max(draggedDev.x, other.x);
                        const maxX = Math.min(
                          draggedDev.x + dLay.deviceWidth,
                          other.x + otherLay.deviceWidth
                        );

                        vGuide = (
                          <g key={`v-guide-${other.id}`}>
                            {/* Horizontal guide dashed line */}
                            <line
                              x1={minX - 10}
                              y1={midGapY}
                              x2={maxX + 10}
                              y2={midGapY}
                              stroke="#38bdf8"
                              strokeWidth="1.5"
                              strokeDasharray="4, 4"
                              strokeOpacity="0.8"
                            />
                            {/* 1 Space (20px) Badge */}
                            <g transform={`translate(${(minX + maxX) / 2}, ${midGapY})`}>
                              <rect
                                x="-42"
                                y="-8"
                                width="84"
                                height="16"
                                rx="3"
                                fill="#0369a1"
                                stroke="#38bdf8"
                                strokeWidth="1"
                              />
                              <text
                                x="0"
                                y="3.5"
                                textAnchor="middle"
                                fill="#ffffff"
                                fontSize="8"
                                fontWeight="600"
                                fontFamily="monospace"
                              >
                                1 Space (20px)
                              </text>
                            </g>
                          </g>
                        );
                      }
                    }

                    // 2. Horizontal Raceway Clearance Guide (accounting for cable types)
                    const isLeft = draggedDev.x + dLay.deviceWidth <= other.x;
                    const isRight = draggedDev.x >= other.x + otherLay.deviceWidth;
                    const sharesY =
                      draggedDev.y < other.y + otherLay.totalHeight &&
                      draggedDev.y + dLay.totalHeight > other.y;

                    const hasCables = cables.some(
                      (c) =>
                        (c.fromDeviceId === draggedDev.id && c.toDeviceId === other.id) ||
                        (c.fromDeviceId === other.id && c.toDeviceId === draggedDev.id)
                    );

                    let hGuide = null;
                    if ((isLeft || isRight) && (sharesY || hasCables)) {
                      const leftDev = isLeft ? draggedDev : other;
                      const rightDev = isLeft ? other : draggedDev;
                      const leftLay = isLeft ? dLay : otherLay;
                      const rightLay = isLeft ? otherLay : dLay;

                      const actualGap = rightDev.x - (leftDev.x + leftLay.deviceWidth);
                      const requiredGap = calculateRequiredHorizontalGap(leftDev, rightDev, cables);

                      if (Math.abs(actualGap - requiredGap) <= 40) {
                        const corridorLeft = leftDev.x + leftLay.deviceWidth;
                        const corridorRight = rightDev.x;
                        const midCorridorX = (corridorLeft + corridorRight) / 2;
                        const guideY =
                          Math.max(leftDev.y, rightDev.y) +
                          Math.min(leftLay.totalHeight, rightLay.totalHeight) / 2;

                        const connCables = cables.filter(
                          (c) =>
                            (c.fromDeviceId === leftDev.id && c.toDeviceId === rightDev.id) ||
                            (c.fromDeviceId === rightDev.id && c.toDeviceId === leftDev.id)
                        );
                        const uniqueCats = new Set(connCables.map((c) => c.signalCategory));
                        const typesCount = Math.max(1, uniqueCats.size, connCables.length);

                        hGuide = (
                          <g key={`h-guide-${other.id}`}>
                            {/* Shaded raceway corridor band */}
                            <rect
                              x={corridorLeft}
                              y={Math.min(leftDev.y, rightDev.y)}
                              width={actualGap}
                              height={
                                Math.max(
                                  leftDev.y + leftLay.totalHeight,
                                  rightDev.y + rightLay.totalHeight
                                ) - Math.min(leftDev.y, rightDev.y)
                              }
                              fill="#0284c7"
                              fillOpacity="0.08"
                              stroke="#0284c7"
                              strokeWidth="1"
                              strokeDasharray="4, 4"
                              strokeOpacity="0.4"
                            />
                            {/* Horizontal dimension line */}
                            <line
                              x1={corridorLeft}
                              y1={guideY}
                              x2={corridorRight}
                              y2={guideY}
                              stroke="#38bdf8"
                              strokeWidth="1.5"
                              strokeDasharray="3, 3"
                            />
                            {/* Dimension arrow heads */}
                            <path
                              d={`M ${corridorLeft + 6} ${guideY - 3} L ${corridorLeft} ${guideY} L ${corridorLeft + 6} ${guideY + 3}`}
                              stroke="#38bdf8"
                              strokeWidth="1.5"
                              fill="none"
                            />
                            <path
                              d={`M ${corridorRight - 6} ${guideY - 3} L ${corridorRight} ${guideY} L ${corridorRight - 6} ${guideY + 3}`}
                              stroke="#38bdf8"
                              strokeWidth="1.5"
                              fill="none"
                            />
                            {/* Raceway Badge with cable types count */}
                            <g transform={`translate(${midCorridorX}, ${guideY})`}>
                              <rect
                                x="-55"
                                y="-9"
                                width="110"
                                height="18"
                                rx="3"
                                fill="#0f172a"
                                stroke="#38bdf8"
                                strokeWidth="1.2"
                              />
                              <text
                                x="0"
                                y="3"
                                textAnchor="middle"
                                fill="#38bdf8"
                                fontSize="7.5"
                                fontWeight="600"
                                fontFamily="monospace"
                              >
                                {`${requiredGap}px (${typesCount} Cable Type${typesCount > 1 ? 's' : ''})`}
                              </text>
                            </g>
                          </g>
                        );
                      }
                    }

                    return (
                      <React.Fragment key={`guides-${other.id}`}>
                        {vGuide}
                        {hGuide}
                      </React.Fragment>
                    );
                  })}
              </g>
            );
          })()}
        </svg>

        {/* Render Placed Hardware Devices */}
        {devices.map((device) => {
          const isSelected = selectedIds.has(device.id);
          const isTraced = tracedDeviceIds.has(device.id);
          const deviceIssues = validationIssues.filter(
            (i) => i.fromDeviceId === device.id || i.toDeviceId === device.id
          );
          const hasErrors = deviceIssues.some((i) => i.severity === 'error');

          // Compute 70V / 100V constant-voltage circuit intelligence
          const isSpeaker = isSpeakerDevice(device);
          const isAmp = isAmplifierDevice(device);
          const speakerZone = isSpeaker
            ? constantVoltageZones.find((z) => z.speakers.some((s) => s.device.id === device.id))
            : null;
          const ampZones = isAmp
            ? constantVoltageZones.filter((z) => z.ampDeviceId === device.id)
            : [];
          const amp70vSummary = ampZones.map((z) => ({
            channelName: z.ampPortName,
            totalWatts: z.totalTapWatts,
            maxWatts: z.maxSafeCapacityWatts,
            pct: z.loadPercentage,
            isOverloaded: z.isOverloaded,
          }));

          return (
            <DeviceNode
              key={device.id}
              device={device}
              isSelected={isSelected}
              isTraced={isTraced}
              hasErrors={hasErrors}
              isSimulating={isSimulatingSignal}
              isWiringActive={Boolean(wiringStart)}
              validTargetPortIds={validTargetPortIds}
              isAnyPortHovered={Boolean(hoveredTargetPort)}
              is70vOverloaded={Boolean(speakerZone?.isOverloaded)}
              amp70vLoadSummary={!isSpeaker && amp70vSummary.length > 0 ? amp70vSummary : undefined}
              recommendedTapWatts={speakerZone?.recommendedSmartTapWatts}
              onOpenSmartTap={onOpenSmartTap}
              onSelect={(e) => {
                e.stopPropagation();
                onSelectElement('device', device.id, e.shiftKey || e.metaKey || e.ctrlKey);
              }}
              onStartDrag={(e) => handleStartDeviceDrag(device.id, e)}
              onPortMouseDown={(port, isOutput, e) => {
                if (wiringStart) {
                  handleCompleteWire(port, isOutput, device.id);
                } else {
                  handlePortMouseDown(port, isOutput, device.id, e);
                }
              }}
              onPortMouseUp={(port, isOutput, e) => {
                handlePortMouseUp(port, isOutput, device.id, e);
              }}
              onPortMouseEnter={(port, isOutput) => {
                handlePortMouseEnter(port, isOutput, device.id);
              }}
              onPortMouseLeave={handlePortMouseLeave}
              hoveredPortId={
                hoveredTargetPort?.deviceId === device.id
                  ? hoveredTargetPort.port.id
                  : null
              }
              onDelete={() => {
                onUpdateDevices(devices.filter((d) => d.id !== device.id));
                onUpdateCables(
                  cables.filter(
                    (c) => c.fromDeviceId !== device.id && c.toDeviceId !== device.id
                  )
                );
                onSelectElement(null, null);
              }}
              onEdit={() => setEditingDevice(device)}
              onTraceSignal={() => {
                onSelectElement('device', device.id);
              }}
              onCrossSheetLink={(port, isOutput) => {
                setCrossSheetModal({
                  isOpen: true,
                  sourceDeviceId: device.id,
                  sourcePort: port,
                  isOutput,
                });
              }}
            />
          );
        })}

        {/* Marquee Drag-Selection Box */}
        {selectionBox && (
          <div
            className="absolute border border-sky-400 border-dashed bg-sky-500/15 pointer-events-none z-50 rounded-xs shadow-sm shadow-sky-500/20"
            style={{
              left: `${Math.min(selectionBox.start.x, selectionBox.current.x)}px`,
              top: `${Math.min(selectionBox.start.y, selectionBox.current.y)}px`,
              width: `${Math.abs(selectionBox.current.x - selectionBox.start.x)}px`,
              height: `${Math.abs(selectionBox.current.y - selectionBox.start.y)}px`,
            }}
          />
        )}

        {/* Render Review Annotation Pins */}
        {annotations.map((pin, idx) => (
          <div
            key={pin.id}
            style={{ transform: `translate(${pin.x}px, ${pin.y}px)` }}
            className="absolute z-25 group"
          >
            <div
              className={`w-6 h-6 rounded-full flex items-center justify-center font-bold text-[10px] text-white shadow-lg cursor-pointer ${
                pin.status === 'approved'
                  ? 'bg-emerald-600 ring-2 ring-emerald-400'
                  : 'bg-amber-600 ring-2 ring-amber-400'
              }`}
            >
              {idx + 1}
            </div>

            {/* Hover Tooltip Card */}
            <div className="hidden group-hover:block absolute left-7 top-0 w-64 bg-slate-900 border border-slate-700 rounded p-2.5 shadow-xl text-xs z-30">
              <div className="flex items-center justify-between mb-1">
                <span className="font-semibold text-slate-200">{pin.author}</span>
                <span className="text-[10px] text-slate-400">{pin.createdAt}</span>
              </div>
              <p className="text-slate-300 text-[11px] mb-2">{pin.comment}</p>
              <div className="flex items-center justify-between text-[10px]">
                <span className="capitalize text-amber-400 font-mono">{pin.status}</span>
                <button
                  onClick={() => {
                    onUpdateAnnotations(annotations.filter((a) => a.id !== pin.id));
                  }}
                  className="text-rose-400 hover:text-rose-300"
                >
                  Delete
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Floating Real-Time Wire Compatibility HUD during Connection */}
      {wiringStart && hoveredTargetPort && (
        <div className="absolute bottom-5 left-1/2 -translate-x-1/2 bg-slate-900/95 border border-slate-700 rounded-lg px-4 py-2.5 shadow-2xl z-40 text-xs flex items-center gap-3 select-none backdrop-blur-md">
          {wirePreviewValidation && wirePreviewValidation.length > 0 ? (
            wirePreviewValidation[0].severity === 'error' ? (
              <div className="flex items-center gap-2 text-rose-400">
                <XCircle className="w-4 h-4 shrink-0" />
                <div>
                  <div className="font-semibold">{wirePreviewValidation[0].title}</div>
                  <div className="text-[11px] text-slate-300">
                    {wirePreviewValidation[0].recommendation}
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2 text-amber-400">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <div>
                  <div className="font-semibold">{wirePreviewValidation[0].title}</div>
                  <div className="text-[11px] text-slate-300">
                    {wirePreviewValidation[0].recommendation}
                  </div>
                </div>
              </div>
            )
          ) : (
            <div className="flex items-center gap-2 text-emerald-400">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <div>
                <div className="font-semibold">Signal Flow Compatible</div>
                <div className="text-[11px] text-slate-300">
                  {wiringStart.port.signalCategory} ({wiringStart.port.connectorType}) →{' '}
                  {hoveredTargetPort.port.connectorType}
                </div>
              </div>
            </div>
          )}

          <span className="text-[10px] text-slate-400 pl-3 border-l border-slate-800">
            Click to drop cable
          </span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setCrossSheetModal({
                isOpen: true,
                sourceDeviceId: wiringStart.deviceId,
                sourcePort: wiringStart.port,
                isOutput: wiringStart.isOutput,
              });
              setWiringStart(null);
            }}
            className="ml-2 px-2 py-0.5 bg-sky-600/80 hover:bg-sky-500 text-white rounded text-[10px] font-medium flex items-center gap-1 shadow-xs cursor-pointer border border-sky-400/40"
          >
            <Link2 className="w-3 h-3" />
            Link to Other Sheet
          </button>
        </div>
      )}

      {/* Floating Bottom Wire Helper when Dragging in Open Canvas */}
      {wiringStart && !hoveredTargetPort && (
        <div className="absolute bottom-6 left-1/2 -translate-x-1/2 bg-slate-900/95 border border-sky-500/50 px-4 py-2 rounded-xl shadow-2xl flex items-center gap-3 z-40 backdrop-blur-md text-xs select-none">
          <div className="flex items-center gap-2 text-sky-300">
            <Zap className="w-4 h-4 text-sky-400 animate-pulse" />
            <span>
              Wiring from <strong>{wiringStart.port.name}</strong> ({wiringStart.port.connectorType})
            </span>
          </div>
          <div className="h-4 w-px bg-slate-800" />
          <button
            type="button"
            onClick={() => {
              setCrossSheetModal({
                isOpen: true,
                sourceDeviceId: wiringStart.deviceId,
                sourcePort: wiringStart.port,
                isOutput: wiringStart.isOutput,
              });
              setWiringStart(null);
            }}
            className="flex items-center gap-1.5 px-2.5 py-1 bg-sky-600 hover:bg-sky-500 text-white rounded-lg font-medium shadow-md transition-all cursor-pointer"
          >
            <Link2 className="w-3.5 h-3.5" />
            Connect to Another Sheet...
          </button>
          <button
            type="button"
            onClick={() => setWiringStart(null)}
            className="text-slate-400 hover:text-slate-200 text-[11px]"
          >
            Cancel
          </button>
        </div>
      )}

      {/* Floating Multi-Device Selection Action Bar */}
      {selectedIds.size > 1 && (
        <div className="absolute top-4 left-1/2 -translate-x-1/2 bg-slate-900/95 border border-slate-700 px-3.5 py-1.5 rounded-lg shadow-2xl flex items-center gap-3 z-40 backdrop-blur-md text-xs select-none">
          <span className="font-semibold text-sky-400 flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5" />
            {selectedIds.size} devices selected
          </span>
          <div className="h-4 w-px bg-slate-800" />
          <button
            onClick={() => {
              const selectedDevs = devices.filter((d) => selectedIds.has(d.id));
              if (selectedDevs.length === 0) return;
              const minX = Math.min(...selectedDevs.map((d) => d.x));
              const snapX = Math.round(minX / 20) * 20;
              onUpdateDevices(
                devices.map((d) => (selectedIds.has(d.id) ? { ...d, x: snapX } : d))
              );
            }}
            className="flex items-center gap-1 px-2 py-1 hover:bg-slate-800 rounded text-slate-300 hover:text-white"
            title="Align Left (Snap to 20px CAD grid)"
          >
            <AlignLeft className="w-3.5 h-3.5" /> Align Left
          </button>
          <button
            onClick={() => {
              const selectedDevs = devices.filter((d) => selectedIds.has(d.id));
              if (selectedDevs.length === 0) return;
              const minY = Math.min(...selectedDevs.map((d) => d.y));
              const snapY = Math.round(minY / 20) * 20;
              onUpdateDevices(
                devices.map((d) => (selectedIds.has(d.id) ? { ...d, y: snapY } : d))
              );
            }}
            className="flex items-center gap-1 px-2 py-1 hover:bg-slate-800 rounded text-slate-300 hover:text-white"
            title="Align Top (Snap to 20px CAD grid)"
          >
            <AlignStartVertical className="w-3.5 h-3.5" /> Align Top
          </button>
          <div className="h-4 w-px bg-slate-800" />
          <button
            onClick={() => {
              onUpdateDevices(devices.filter((d) => !selectedIds.has(d.id)));
              onUpdateCables(
                cables.filter(
                  (c) => !selectedIds.has(c.fromDeviceId) && !selectedIds.has(c.toDeviceId)
                )
              );
              onSelectElement(null, null);
            }}
            className="flex items-center gap-1 px-2 py-1 hover:bg-rose-950/50 text-rose-400 hover:text-rose-300 rounded"
            title="Delete Selected Devices"
          >
            <Trash2 className="w-3.5 h-3.5" /> Delete
          </button>
        </div>
      )}

      {/* Floating 70V Smart Tap Quick Inspector Panel when a 70V Speaker or Amp is Selected */}
      {(() => {
        if (selectedCable || selectedIds.size !== 1) return null;
        const selDev = devices.find((d) => selectedIds.has(d.id));
        if (!selDev) return null;

        const isSpk =
          selDev.category === 'speaker' ||
          selDev.inputs.some((p) => p.voltageOrLevel === 'speaker-70v');
        const isAmp =
          !isSpk &&
          (selDev.category === 'amplifier' ||
            selDev.outputs.some((p) => is70vSpeakerPort(p)));

        if (!isSpk && !isAmp) return null;

        if (isSpk) {
          const zone = constantVoltageZones.find((z) =>
            z.speakers.some((s) => s.device.id === selDev.id)
          );
          if (!zone) return null;

          const availableTaps = getSpeakerAvailableTaps(selDev, zone.voltageMode);

          return (
            <div className="absolute top-4 right-4 bg-slate-900/95 border border-slate-800 rounded-lg p-3 shadow-xl w-76 z-35 text-xs backdrop-blur-md">
              <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-800">
                <div className="flex items-center gap-1.5 font-semibold text-slate-100">
                  <Zap className="w-3.5 h-3.5 text-amber-400" />
                  <span>70V Smart Tap Calculator</span>
                </div>
                <span
                  className={`text-[10px] px-1.5 py-0.5 rounded font-mono font-bold ${
                    zone.isOverloaded
                      ? 'bg-amber-950/80 text-amber-300 border border-amber-700/60'
                      : 'bg-emerald-950/80 text-emerald-300 border border-emerald-700/60'
                  }`}
                >
                  {zone.isOverloaded ? '>80% OVERLOAD' : '80% SAFE'}
                </span>
              </div>

              <div className="space-y-2">
                <div>
                  <div className="text-[10px] text-slate-400 font-mono">FEEDING AMPLIFIER</div>
                  <div className="text-slate-200 font-medium font-mono text-[11px] truncate">
                    {zone.ampDeviceName} [{zone.ampPortName}]
                  </div>
                  <div className="text-[10px] text-slate-400 font-mono">
                    Rating: {zone.ampChannelRatedWatts}W • 80% Safe Cap: <strong className="text-emerald-400">{zone.maxSafeCapacityWatts}W</strong>
                  </div>
                </div>

                <div className="p-2 bg-slate-950/60 rounded border border-slate-800 space-y-1">
                  <div className="flex items-center justify-between text-[10px] font-mono">
                    <span className="text-slate-400">Circuit Speakers:</span>
                    <strong className="text-slate-200">{zone.speakerCount} hooked together</strong>
                  </div>
                  <div className="flex items-center justify-between text-[10px] font-mono">
                    <span className="text-slate-400">Total Line Load:</span>
                    <strong className={zone.isOverloaded ? 'text-amber-400' : 'text-slate-200'}>
                      {zone.totalTapWatts}W ({zone.loadPercentage}%)
                    </strong>
                  </div>
                  <div className="flex items-center justify-between text-[10px] font-mono">
                    <span className="text-slate-400">Safe Headroom:</span>
                    <strong className={zone.headroomWatts >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                      {zone.headroomWatts}W
                    </strong>
                  </div>

                  {/* Load bar with 80% safe threshold */}
                  <div className="relative h-2 bg-slate-900 rounded-full overflow-hidden mt-1 border border-slate-800">
                    <div
                      className="absolute top-0 bottom-0 w-0.5 bg-amber-400 z-10"
                      style={{ left: '80%' }}
                    />
                    <div
                      className={`h-full ${zone.isOverloaded ? 'bg-amber-500' : 'bg-emerald-500'}`}
                      style={{ width: `${Math.min(100, zone.loadPercentage)}%` }}
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[10px] text-slate-400 font-mono">TAP SETTING ({selDev.speakerTapWatts || availableTaps[availableTaps.length - 1]}W)</span>
                    <span className="text-[10px] text-emerald-400 font-mono">Auto: {zone.recommendedSmartTapWatts}W</span>
                  </div>
                  <div className="flex items-center gap-1 flex-wrap">
                    {availableTaps.map((tap) => {
                      const currentTap = selDev.speakerTapWatts !== undefined ? selDev.speakerTapWatts : availableTaps[availableTaps.length - 1];
                      const isCurrent = currentTap === tap;
                      const isSafe = tap * zone.speakerCount <= zone.maxSafeCapacityWatts;
                      const maxAllowed = getSpeakerMaxTap(selDev, zone.voltageMode);
                      const safeTap = Math.min(tap, maxAllowed);
                      return (
                        <button
                          key={tap}
                          onClick={() => {
                            const updated = devices.map((d) => (d.id === selDev.id ? { ...d, speakerTapWatts: safeTap } : d));
                            onUpdateDevices(updated);
                          }}
                          className={`px-1.5 py-0.5 rounded text-[10px] font-mono transition-colors cursor-pointer ${
                            isCurrent
                              ? 'bg-amber-500 text-slate-950 font-bold'
                              : isSafe
                              ? 'bg-slate-800 hover:bg-slate-700 text-slate-300'
                              : 'bg-rose-950/40 text-rose-300 border border-rose-800/40'
                          }`}
                        >
                          {tap}W
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="pt-1 flex flex-col gap-1.5">
                  <button
                    onClick={() => {
                      const optimizations = optimizeZoneTaps(zone);
                      const optMap = new Map(optimizations.map((o) => [o.speakerId, o.newTapWatts]));
                      const updated = devices.map((d) =>
                        optMap.has(d.id) ? { ...d, speakerTapWatts: optMap.get(d.id) } : d
                      );
                      onUpdateDevices(updated);
                    }}
                    className="w-full py-1.5 bg-sky-600 hover:bg-sky-500 text-white rounded text-xs font-semibold flex items-center justify-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                    title={`Auto-adjust all ${zone.speakerCount} speakers to ${zone.recommendedSmartTapWatts}W so total load remains strictly under 80% capacity`}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Auto-Calculate All ({zone.recommendedSmartTapWatts}W)</span>
                  </button>

                  {onOpenSmartTap && (
                    <button
                      onClick={onOpenSmartTap}
                      className="w-full py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded text-[11px] font-mono flex items-center justify-center gap-1 border border-slate-700 transition-colors cursor-pointer"
                    >
                      <span>Open Smart Tap Calculator</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        }

        if (isAmp) {
          const ampZones = constantVoltageZones.filter((z) => z.ampDeviceId === selDev.id);
          if (ampZones.length === 0) return null;

          return (
            <div className="absolute top-4 right-4 bg-slate-900/95 border border-slate-800 rounded-lg p-3 shadow-xl w-76 z-35 text-xs backdrop-blur-md">
              <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-800">
                <div className="flex items-center gap-1.5 font-semibold text-slate-100">
                  <Zap className="w-3.5 h-3.5 text-amber-400" />
                  <span>70V Amplifier Channels</span>
                </div>
                <span className="text-[10px] px-1.5 py-0.5 rounded font-mono bg-slate-800 text-slate-300">
                  80% Max Cap Rule
                </span>
              </div>

              <div className="space-y-2">
                {ampZones.map((z) => (
                  <div key={z.id} className="p-2 bg-slate-950/60 rounded border border-slate-800 space-y-1">
                    <div className="flex items-center justify-between font-mono text-[10px]">
                      <span className="text-sky-400 font-semibold">{z.ampPortName}</span>
                      <span className={z.isOverloaded ? 'text-amber-400 font-bold' : 'text-emerald-400 font-semibold'}>
                        {z.isOverloaded ? '⚠️ Over 80%' : '✓ Safe'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
                      <span>{z.speakerCount} speakers connected</span>
                      <span>{z.totalTapWatts}W / {z.maxSafeCapacityWatts}W ({z.loadPercentage}%)</span>
                    </div>
                    {/* Bar */}
                    <div className="relative h-2 bg-slate-900 rounded-full overflow-hidden border border-slate-800">
                      <div className="absolute top-0 bottom-0 w-0.5 bg-amber-400 z-10" style={{ left: '80%' }} />
                      <div
                        className={`h-full ${z.isOverloaded ? 'bg-amber-500' : 'bg-emerald-500'}`}
                        style={{ width: `${Math.min(100, z.loadPercentage)}%` }}
                      />
                    </div>
                    <button
                      onClick={() => {
                        const optimizations = optimizeZoneTaps(z);
                        const optMap = new Map(optimizations.map((o) => [o.speakerId, o.newTapWatts]));
                        const updated = devices.map((d) =>
                          optMap.has(d.id) ? { ...d, speakerTapWatts: optMap.get(d.id) } : d
                        );
                        onUpdateDevices(updated);
                      }}
                      className="w-full mt-1 py-1 bg-sky-600/30 hover:bg-sky-600/50 text-sky-200 border border-sky-500/40 rounded text-[10px] font-semibold flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>Auto-Calculate ({z.recommendedSmartTapWatts}W taps)</span>
                    </button>
                  </div>
                ))}

                {onOpenSmartTap && (
                  <button
                    onClick={onOpenSmartTap}
                    className="w-full py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded text-[11px] font-mono flex items-center justify-center gap-1 border border-slate-700 transition-colors cursor-pointer"
                  >
                    <span>Open Smart Tap Calculator</span>
                  </button>
                )}
              </div>
            </div>
          );
        }

        return null;
      })()}

      {/* Floating Selected Cable Inspector Panel */}
      {selectedCable && (
        <div className="absolute top-4 right-4 bg-slate-900/95 border border-slate-800 rounded-lg p-3 shadow-xl w-72 z-35 text-xs backdrop-blur-md">
          <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-800">
            <span className="font-semibold text-slate-100 font-mono">
              {selectedCable.cableIdTag}
            </span>
            <button
              onClick={() => {
                onUpdateCables(cables.filter((c) => c.id !== selectedCable.id));
                onSelectElement(null, null);
              }}
              className="text-rose-400 hover:text-rose-300 p-1"
              title="Delete Cable"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="space-y-2.5">
            {/* Cable ID Tag */}
            <div>
              <label className="text-[10px] text-slate-400 block mb-1">CABLE ID TAG</label>
              <input
                type="text"
                value={selectedCable.cableIdTag}
                onChange={(e) => {
                  const updated = cables.map((c) =>
                    c.id === selectedCable.id ? { ...c, cableIdTag: e.target.value } : c
                  );
                  onUpdateCables(updated);
                }}
                className="w-full bg-slate-950 text-slate-200 text-xs px-2 py-1 rounded border border-slate-800 font-mono"
              />
            </div>

            {/* Quick AV CAD Labeling Tools */}
            <div className="p-2 bg-slate-950/80 rounded border border-slate-800 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[9.5px] font-semibold text-slate-400">AV CAD TOOLS</span>
                <span className="text-[9px] font-mono text-sky-400">{selectedCable.cableIdTag}</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const newTag = addConverterHopToTag(selectedCable.cableIdTag);
                    onUpdateCables(
                      cables.map((c) => (c.id === selectedCable.id ? { ...c, cableIdTag: newTag } : c))
                    );
                  }}
                  className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-sky-300 hover:text-sky-200 rounded text-[10px] font-mono flex items-center justify-center gap-1 border border-slate-700/60"
                  title="Add +100 Converter / Daisy Hop (e.g. V1001 -> V1101, A2001 -> A2101)"
                >
                  +100 Hop
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const newTag = subtractConverterHopFromTag(selectedCable.cableIdTag);
                    onUpdateCables(
                      cables.map((c) => (c.id === selectedCable.id ? { ...c, cableIdTag: newTag } : c))
                    );
                  }}
                  className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded text-[10px] font-mono flex items-center justify-center gap-1 border border-slate-700/60"
                  title="Remove -100 Hop (e.g. V1101 -> V1001)"
                >
                  -100 Hop
                </button>
              </div>

              {/* Stereo Split Options */}
              <div className="flex items-center justify-between pt-1 border-t border-slate-800/80">
                <span className="text-[9.5px] text-slate-400">Stereo:</span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      const newTag = toggleStereoChannel(selectedCable.cableIdTag, 'MONO');
                      onUpdateCables(
                        cables.map((c) => (c.id === selectedCable.id ? { ...c, cableIdTag: newTag } : c))
                      );
                    }}
                    className={`px-1.5 py-0.5 rounded text-[9.5px] ${
                      !selectedCable.cableIdTag.endsWith('-L') && !selectedCable.cableIdTag.endsWith('-R')
                        ? 'bg-sky-500/30 text-sky-300 font-semibold border border-sky-400/40'
                        : 'bg-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Mono
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const newTag = toggleStereoChannel(selectedCable.cableIdTag, 'L');
                      onUpdateCables(
                        cables.map((c) => (c.id === selectedCable.id ? { ...c, cableIdTag: newTag } : c))
                      );
                    }}
                    className={`px-1.5 py-0.5 rounded text-[9.5px] ${
                      selectedCable.cableIdTag.endsWith('-L')
                        ? 'bg-sky-500/30 text-sky-300 font-semibold border border-sky-400/40'
                        : 'bg-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                    title="Left Channel (-L)"
                  >
                    Left (-L)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const newTag = toggleStereoChannel(selectedCable.cableIdTag, 'R');
                      onUpdateCables(
                        cables.map((c) => (c.id === selectedCable.id ? { ...c, cableIdTag: newTag } : c))
                      );
                    }}
                    className={`px-1.5 py-0.5 rounded text-[9.5px] ${
                      selectedCable.cableIdTag.endsWith('-R')
                        ? 'bg-sky-500/30 text-sky-300 font-semibold border border-sky-400/40'
                        : 'bg-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                    title="Right Channel (-R)"
                  >
                    Right (-R)
                  </button>
                </div>
              </div>

              {/* Toggle Input vs Output */}
              <div className="flex items-center justify-between pt-1 border-t border-slate-800/80">
                <span className="text-[9.5px] text-slate-400">Direction:</span>
                <button
                  type="button"
                  onClick={() => {
                    const newTag = toggleTagTier(selectedCable.cableIdTag);
                    onUpdateCables(
                      cables.map((c) => (c.id === selectedCable.id ? { ...c, cableIdTag: newTag } : c))
                    );
                  }}
                  className="px-2 py-0.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded text-[9.5px] font-mono border border-slate-700/60"
                  title="Toggle Input (1000s) ↔ Output (2000s)"
                >
                  In (100X) ↔ Out (200X)
                </button>
              </div>
            </div>

            {/* Cable Color Swatches */}
            <div>
              <label className="text-[10px] text-slate-400 block mb-1">CABLE COLOR</label>
              <div className="flex items-center gap-1.5 flex-wrap">
                {[
                  '#EAB308', // Yellow Video
                  '#EF4444', // Red Dante
                  '#3B82F6', // Blue Net
                  '#A855F7', // Purple Audio
                  '#F97316', // Orange Spk
                  '#10B981', // Green Ctrl
                  '#06B6D4', // Cyan
                  '#64748B', // Slate
                ].map((color) => (
                  <button
                    key={color}
                    onClick={() => {
                      const updated = cables.map((c) =>
                        c.id === selectedCable.id ? { ...c, color, isCustomColor: true } : c
                      );
                      onUpdateCables(updated);
                    }}
                    style={{ backgroundColor: color }}
                    className={`w-5 h-5 rounded-full border transition-transform ${
                      selectedCable.color === color
                        ? 'border-white scale-110 shadow-sm'
                        : 'border-transparent hover:scale-105'
                    }`}
                  />
                ))}
              </div>
            </div>

            {/* Cable Specification & Model Library */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[10px] text-slate-400 font-medium">CABLE MODEL &amp; SPEC</label>
                <button
                  type="button"
                  onClick={() => setIsCableLibraryOpen(true)}
                  className="text-[10px] text-sky-400 hover:text-sky-300 flex items-center gap-1 font-medium transition-colors"
                >
                  <CableIcon className="w-3 h-3" />
                  <span>Choose Model...</span>
                </button>
              </div>

              {/* Active Model Badge if assigned */}
              {selectedCable.cableModelName ? (
                <div className="mb-1.5 p-2 bg-sky-950/40 border border-sky-800/40 rounded flex items-start justify-between gap-1.5">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[11px] font-semibold text-slate-100 font-mono">
                        {selectedCable.cableModelName}
                      </span>
                      {selectedCable.cableManufacturer && (
                        <span className="text-[9px] bg-slate-800 text-sky-300 px-1 py-0.2 rounded font-mono">
                          {selectedCable.cableManufacturer}
                        </span>
                      )}
                      {selectedCable.cablePartNumber && (
                        <span className="text-[9px] text-slate-400 font-mono">
                          #{selectedCable.cablePartNumber}
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] text-slate-400 truncate mt-0.5">
                      {selectedCable.cableType}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const updated = cables.map((c) =>
                        c.id === selectedCable.id
                          ? {
                              ...c,
                              cableModelId: undefined,
                              cableModelName: undefined,
                              cableManufacturer: undefined,
                              cablePartNumber: undefined,
                            }
                          : c
                      );
                      onUpdateCables(updated);
                    }}
                    className="text-slate-500 hover:text-rose-400 text-[10px] p-0.5"
                    title="Clear selected model"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ) : null}

              {/* Freeform Specification Input */}
              <input
                type="text"
                value={selectedCable.cableType || ''}
                onChange={(e) => {
                  const updated = cables.map((c) =>
                    c.id === selectedCable.id ? { ...c, cableType: e.target.value } : c
                  );
                  onUpdateCables(updated);
                }}
                placeholder="e.g. Belden 2183P Cat6A Shielded"
                className="w-full bg-slate-950 text-slate-200 text-xs px-2 py-1 rounded border border-slate-800 focus:border-sky-500"
              />

              {/* Quick Pick Models based on cable signal category */}
              <div className="mt-1 flex items-center gap-1 flex-wrap">
                <span className="text-[9px] text-slate-500">Quick:</span>
                {getAllCableModels()
                  .filter((m) => m.signalCategory === selectedCable.signalCategory)
                  .slice(0, 3)
                  .map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        const updated = cables.map((c) =>
                          c.id === selectedCable.id
                            ? {
                                ...c,
                                cableModelId: m.id,
                                cableModelName: m.model,
                                cableManufacturer: m.manufacturer,
                                cablePartNumber: m.partNumber,
                                cableType: m.fullName,
                                color: m.defaultColorHex || c.color,
                              }
                            : c
                        );
                        onUpdateCables(updated);
                      }}
                      className="px-1.5 py-0.5 bg-slate-800/80 hover:bg-slate-700 text-slate-300 rounded text-[9.5px] font-mono border border-slate-700/50 truncate max-w-[105px]"
                      title={`${m.manufacturer} ${m.model} - ${m.description}`}
                    >
                      {m.model}
                    </button>
                  ))}
              </div>
            </div>

            {/* Routing Style Override */}
            <div>
              <label className="text-[10px] text-slate-400 block mb-1">LINE STYLE</label>
              <div className="flex bg-slate-950 p-0.5 rounded border border-slate-800 text-[11px]">
                {(['orthogonal', 'curved', 'direct', 'wireless'] as const).map((style) => (
                  <button
                    key={style}
                    onClick={() => {
                      const updated = cables.map((c) =>
                        c.id === selectedCable.id ? { ...c, lineStyle: style } : c
                      );
                      onUpdateCables(updated);
                    }}
                    className={`flex-1 py-0.5 rounded capitalize ${
                      selectedCable.lineStyle === style
                        ? 'bg-slate-800 text-sky-400 font-medium'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {style}
                  </button>
                ))}
              </div>
            </div>

            {/* Cable Length & Unit Controller (Imperial & Metric) */}
            <div className="p-2.5 bg-slate-950/90 rounded-lg border border-slate-800/90 shadow-inner space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-slate-300">
                  <Ruler className="w-3.5 h-3.5 text-sky-400" />
                  <span className="text-[10px] font-semibold tracking-wider uppercase text-slate-300">
                    Run Length
                  </span>
                </div>

                {/* Imperial vs Metric Toggle */}
                <div className="flex bg-slate-900 p-0.5 rounded border border-slate-700/80 text-[10px]">
                  <button
                    type="button"
                    onClick={() => setCableLengthUnit('meters')}
                    className={`px-2 py-0.5 rounded transition-all font-mono font-medium ${
                      cableLengthUnit === 'meters'
                        ? 'bg-sky-500/25 text-sky-300 border border-sky-400/40 shadow-xs'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Metric (m)
                  </button>
                  <button
                    type="button"
                    onClick={() => setCableLengthUnit('feet')}
                    className={`px-2 py-0.5 rounded transition-all font-mono font-medium ${
                      cableLengthUnit === 'feet'
                        ? 'bg-sky-500/25 text-sky-300 border border-sky-400/40 shadow-xs'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Imperial (ft)
                  </button>
                </div>
              </div>

              {/* Direct Numeric Input with Fine-Tune Steppers */}
              {(() => {
                const currentMeters = selectedCable.lengthMeters ?? 5.0;
                const currentFeet = Math.round(currentMeters * METERS_TO_FEET * 10) / 10;
                const displayValue = cableLengthUnit === 'meters' ? currentMeters : currentFeet;

                const handleSetLength = (newVal: number) => {
                  const safeVal = Math.max(0.5, newVal);
                  const updatedMeters =
                    cableLengthUnit === 'meters'
                      ? Math.round(safeVal * 10) / 10
                      : Math.round(safeVal * FEET_TO_METERS * 10) / 10;

                  onUpdateCables(
                    cables.map((c) =>
                      c.id === selectedCable.id
                        ? { ...c, lengthMeters: updatedMeters, lengthUnit: cableLengthUnit }
                        : c
                    )
                  );
                };

                return (
                  <div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          const step = cableLengthUnit === 'meters' ? 1 : 5;
                          handleSetLength(displayValue - step);
                        }}
                        className="w-7 h-7 bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-700 rounded flex items-center justify-center font-mono font-bold text-xs transition-colors shrink-0"
                        title={cableLengthUnit === 'meters' ? '-1 meter' : '-5 feet'}
                      >
                        -
                      </button>

                      <div className="relative flex-1">
                        <input
                          type="number"
                          step={cableLengthUnit === 'meters' ? '0.5' : '1'}
                          min="0.5"
                          value={displayValue}
                          onChange={(e) => {
                            const val = parseFloat(e.target.value);
                            if (!isNaN(val) && val > 0) {
                              handleSetLength(val);
                            }
                          }}
                          className="w-full bg-slate-900 text-slate-100 font-mono text-xs font-semibold pl-2.5 pr-8 py-1 rounded border border-slate-700/80 focus:border-sky-500 focus:outline-hidden"
                        />
                        <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] font-mono text-slate-400 uppercase pointer-events-none">
                          {cableLengthUnit === 'meters' ? 'm' : 'ft'}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          const step = cableLengthUnit === 'meters' ? 1 : 5;
                          handleSetLength(displayValue + step);
                        }}
                        className="w-7 h-7 bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-700 rounded flex items-center justify-center font-mono font-bold text-xs transition-colors shrink-0"
                        title={cableLengthUnit === 'meters' ? '+1 meter' : '+5 feet'}
                      >
                        +
                      </button>
                    </div>

                    {/* Dual Readout Conversion Subtitle */}
                    <div className="flex items-center justify-between text-[10px] font-mono text-slate-400 mt-1 px-0.5">
                      <span>Equiv:</span>
                      <span className="text-sky-400">
                        {cableLengthUnit === 'meters'
                          ? `≈ ${currentFeet} ft`
                          : `≈ ${currentMeters} m`}
                      </span>
                    </div>

                    {/* Quick Preset Buttons */}
                    <div className="mt-2 pt-1.5 border-t border-slate-800/80">
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-[9px] text-slate-500">Quick Presets:</span>
                        <button
                          type="button"
                          onClick={() => {
                            // Calculate measured CAD route distance
                            const p1 = getPortCoordinates(selectedCable.fromDeviceId, selectedCable.fromPortId, true);
                            const p2 = getPortCoordinates(selectedCable.toDeviceId, selectedCable.toPortId, false);
                            if (p1 && p2) {
                              const dx = Math.abs(p2.x - p1.x);
                              const dy = Math.abs(p2.y - p1.y);
                              // 20px grid block ≈ 0.5 meter (100px = 2.5m) + 2m service loop
                              const measuredMeters = Math.max(2, Math.round(((dx + dy) / 40 + 2) * 10) / 10);
                              onUpdateCables(
                                cables.map((c) =>
                                  c.id === selectedCable.id
                                    ? { ...c, lengthMeters: measuredMeters }
                                    : c
                                )
                              );
                            }
                          }}
                          className="text-[9px] text-sky-400 hover:text-sky-300 underline font-mono"
                          title="Measure physical CAD schematic distance + service loop"
                        >
                          Auto CAD Measure
                        </button>
                      </div>

                      <div className="grid grid-cols-5 gap-1">
                        {cableLengthUnit === 'meters'
                          ? [2, 5, 10, 15, 25].map((val) => (
                              <button
                                key={val}
                                type="button"
                                onClick={() => handleSetLength(val)}
                                className={`py-0.5 rounded text-[9.5px] font-mono text-center border transition-colors ${
                                  currentMeters === val
                                    ? 'bg-sky-500/25 border-sky-400/50 text-sky-300 font-bold'
                                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200 hover:bg-slate-800'
                                }`}
                              >
                                {val}m
                              </button>
                            ))
                          : [10, 15, 25, 50, 100].map((val) => (
                              <button
                                key={val}
                                type="button"
                                onClick={() => handleSetLength(val)}
                                className={`py-0.5 rounded text-[9.5px] font-mono text-center border transition-colors ${
                                  currentFeet === val
                                    ? 'bg-sky-500/25 border-sky-400/50 text-sky-300 font-bold'
                                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200 hover:bg-slate-800'
                                }`}
                              >
                                {val}ft
                              </button>
                            ))}
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* Manual Cable Routing Bend Nodes (Request 7) */}
            <div className="pt-2 border-t border-slate-800">
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-[10px] text-slate-400 font-semibold uppercase tracking-wider">
                  Manual Bend Nodes
                </span>
                <span className="text-[10px] font-mono text-sky-400">
                  {(selectedCable.waypoints || []).length} active
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const p1 = getPortCoordinates(selectedCable.fromDeviceId, selectedCable.fromPortId, true);
                    const p2 = getPortCoordinates(selectedCable.toDeviceId, selectedCable.toPortId, false);
                    const midX = p1 && p2 ? Math.round(((p1.x + p2.x) / 2) / 20) * 20 : 300;
                    const midY = p1 && p2 ? Math.round(((p1.y + p2.y) / 2) / 20) * 20 : 300;
                    const currentWaypoints = selectedCable.waypoints || [];
                    onUpdateCables(
                      cables.map((c) =>
                        c.id === selectedCable.id
                          ? { ...c, waypoints: [...currentWaypoints, { x: midX, y: midY }] }
                          : c
                      )
                    );
                  }}
                  className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-sky-300 hover:text-sky-200 rounded text-[10px] font-mono border border-slate-700/60 flex items-center justify-center gap-1"
                  title="Add a manual bend waypoint node to this cable"
                >
                  + Add Bend Node
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onUpdateCables(
                      cables.map((c) =>
                        c.id === selectedCable.id ? { ...c, waypoints: [] } : c
                      )
                    );
                  }}
                  disabled={!(selectedCable.waypoints && selectedCable.waypoints.length > 0)}
                  className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 disabled:opacity-40 disabled:cursor-not-allowed rounded text-[10px] font-mono border border-slate-700/60 flex items-center justify-center gap-1"
                  title="Remove all manual nodes and restore smart CAD auto-routing"
                >
                  Reset Auto-Route
                </button>
              </div>

              {/* List of active nodes with delete buttons */}
              {(selectedCable.waypoints || []).length > 0 && (
                <div className="mt-2 space-y-1 max-h-24 overflow-y-auto">
                  {(selectedCable.waypoints || []).map((wp, idx) => (
                    <div
                      key={`node-list-${idx}`}
                      className="flex items-center justify-between px-1.5 py-0.5 bg-slate-900 rounded text-[9px] font-mono text-slate-300 border border-slate-800"
                    >
                      <span>Node #{idx + 1}: ({wp.x}, {wp.y})</span>
                      <button
                        type="button"
                        onClick={() => {
                          const cur = selectedCable.waypoints || [];
                          onUpdateCables(
                            cables.map((c) =>
                              c.id === selectedCable.id
                                ? { ...c, waypoints: cur.filter((_, i) => i !== idx) }
                                : c
                            )
                          );
                        }}
                        className="text-rose-400 hover:text-rose-300 hover:bg-rose-950/40 px-1 rounded transition-colors"
                        title="Delete this node"
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <p className="text-[9px] text-slate-500 mt-1 leading-normal">
                Drag blue nodes on canvas (Right-click node to delete). Labels remain locked to ports.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Pending Annotation Modal */}
      {pendingAnnotationPos && (
        <div className="absolute inset-0 bg-slate-950/60 flex items-center justify-center z-50 p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-lg p-4 w-96 shadow-2xl">
            <h3 className="text-xs font-semibold text-slate-100 mb-2">
              Add Engineering Review Pin
            </h3>
            <textarea
              value={annotationText}
              onChange={(e) => setAnnotationText(e.target.value)}
              placeholder="e.g. Verify conduit bend radius or confirm EDID emulation mode..."
              rows={3}
              className="w-full bg-slate-950 text-slate-200 text-xs p-2 rounded border border-slate-800 mb-3 focus:outline-hidden focus:border-sky-500"
              autoFocus
            />
            <div className="flex items-center justify-end gap-2">
              <button
                onClick={() => setPendingAnnotationPos(null)}
                className="px-3 py-1 text-xs text-slate-400 hover:text-slate-200"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  if (annotationText.trim()) {
                    const newPin: AnnotationPin = {
                      id: `pin-${Date.now()}`,
                      x: pendingAnnotationPos.x,
                      y: pendingAnnotationPos.y,
                      author: 'AV Engineer',
                      comment: annotationText.trim(),
                      status: 'open',
                      createdAt: new Date().toISOString().split('T')[0],
                    };
                    onUpdateAnnotations([...annotations, newPin]);
                  }
                  setPendingAnnotationPos(null);
                  setAnnotationText('');
                }}
                className="px-3 py-1 bg-sky-600 hover:bg-sky-500 text-white rounded text-xs font-medium"
              >
                Place Pin
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Device Name / Properties Modal */}
      {editingDevice && (
        <div className="absolute inset-0 bg-slate-950/60 flex items-center justify-center z-50 p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-lg p-5 w-full max-w-md shadow-2xl text-slate-200">
            <h3 className="text-xs font-semibold text-slate-100 mb-3 uppercase tracking-wider">
              Edit Device Properties &amp; Network
            </h3>
            <div className="space-y-3 mb-4">
              <div>
                <label className="text-[10px] text-slate-400 block mb-1">
                  CUSTOM DISPLAY NAME
                </label>
                <input
                  type="text"
                  value={editingDevice.customName || editingDevice.productName || editingDevice.model}
                  onChange={(e) =>
                    setEditingDevice({ ...editingDevice, customName: e.target.value })
                  }
                  className="w-full bg-slate-950 text-slate-200 text-xs px-2.5 py-1.5 rounded border border-slate-800 focus:border-sky-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="text-[10px] text-slate-400 block mb-1">
                    PRODUCT NAME
                  </label>
                  <input
                    type="text"
                    value={editingDevice.productName || ''}
                    placeholder="e.g. Core 110f DSP"
                    onChange={(e) =>
                      setEditingDevice({ ...editingDevice, productName: e.target.value })
                    }
                    className="w-full bg-slate-950 text-slate-200 text-xs px-2.5 py-1.5 rounded border border-slate-800"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-400 block mb-1">
                    MODEL / SKU NUMBER
                  </label>
                  <input
                    type="text"
                    value={editingDevice.modelNumber || editingDevice.model || ''}
                    placeholder="e.g. QSC-CORE-110F"
                    onChange={(e) =>
                      setEditingDevice({ ...editingDevice, modelNumber: e.target.value, model: e.target.value })
                    }
                    className="w-full bg-slate-950 text-slate-200 text-xs px-2.5 py-1.5 rounded border border-slate-800 font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="text-[10px] text-slate-400 block mb-1">
                    NETWORK HOSTNAME
                  </label>
                  <input
                    type="text"
                    value={editingDevice.hostname || ''}
                    placeholder="e.g. dsp-01.av.local"
                    onChange={(e) =>
                      setEditingDevice({ ...editingDevice, hostname: e.target.value })
                    }
                    className="w-full bg-slate-950 text-slate-200 text-xs px-2.5 py-1.5 rounded border border-slate-800 font-mono text-[11px]"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-400 block mb-1">
                    IP ADDRESS
                  </label>
                  <input
                    type="text"
                    value={editingDevice.ipAddress || ''}
                    placeholder="e.g. 192.168.10.50"
                    onChange={(e) =>
                      setEditingDevice({ ...editingDevice, ipAddress: e.target.value })
                    }
                    className="w-full bg-slate-950 text-slate-200 text-xs px-2.5 py-1.5 rounded border border-slate-800 font-mono text-[11px]"
                  />
                </div>
              </div>

              <div>
                <label className="text-[10px] text-slate-400 block mb-1">
                  LOCATION / MOUNTING POSITION
                </label>
                <input
                  type="text"
                  value={editingDevice.location || ''}
                  placeholder="e.g. AV Rack 01 / U14, Conference Table, Ceiling Grid, Wall Plate"
                  onChange={(e) =>
                    setEditingDevice({ ...editingDevice, location: e.target.value })
                  }
                  className="w-full bg-slate-950 text-slate-200 text-xs px-2.5 py-1.5 rounded border border-slate-800 focus:border-sky-500 font-mono text-[11px]"
                />
              </div>

              {/* 70V / 100V Smart Tap Configuration for Speakers */}
              {(editingDevice.category === 'speaker' ||
                editingDevice.inputs.some((p) => p.voltageOrLevel === 'speaker-70v')) && (() => {
                const speakerZone = constantVoltageZones.find((z) =>
                  z.speakers.some((s) => s.device.id === editingDevice.id)
                );
                const tapList = getSpeakerAvailableTaps(editingDevice, editingDevice.speakerVoltageMode || '70v');

                return (
                  <div className="p-3 bg-amber-950/30 border border-amber-800/40 rounded-lg space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-semibold text-amber-300 uppercase tracking-wider flex items-center gap-1.5">
                        <Zap className="w-3.5 h-3.5 text-amber-400" /> 70V / 100V Transformer Tap &amp; Load Calculator
                      </span>
                      <select
                        value={editingDevice.speakerVoltageMode || '70v'}
                        onChange={(e) =>
                          setEditingDevice({
                            ...editingDevice,
                            speakerVoltageMode: e.target.value as '70v' | '100v',
                          })
                        }
                        className="bg-slate-900 text-slate-300 font-mono text-[10px] px-2 py-0.5 rounded border border-slate-700"
                      >
                        <option value="70v">70.7V (US)</option>
                        <option value="100v">100V (EU)</option>
                      </select>
                    </div>

                    {speakerZone && (
                      <div className="p-2 bg-slate-950/70 rounded border border-slate-800 text-[11px] font-mono space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="text-slate-400">Feeding Amplifier:</span>
                          <span className="text-slate-200 font-medium">
                            {speakerZone.ampDeviceName} [{speakerZone.ampPortName}]
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-slate-400">Circuit Speakers:</span>
                          <span className="text-slate-200">{speakerZone.speakerCount} hooked together</span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-slate-400">Total Hooked Load:</span>
                          <span className={speakerZone.isOverloaded ? 'text-amber-400 font-bold' : 'text-slate-200'}>
                            {speakerZone.totalTapWatts}W / {speakerZone.maxSafeCapacityWatts}W 80% Safe Cap ({speakerZone.loadPercentage}%)
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-slate-400">Status:</span>
                          <span className={speakerZone.isOverloaded ? 'text-amber-400 font-bold' : 'text-emerald-400 font-medium'}>
                            {speakerZone.isOverloaded ? '⚠️ Over 80% Max Cap Limit' : '✓ Safe 20% Headroom Compliant'}
                          </span>
                        </div>
                      </div>
                    )}

                    <div className="flex items-center justify-between">
                      <label className="text-[10px] text-slate-400 font-mono">Current Tap Setting:</label>
                      {speakerZone && (
                        <span className="text-[10px] font-mono text-emerald-400">
                          Smart Target: <strong>{speakerZone.recommendedSmartTapWatts}W</strong>
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap">
                      {tapList.map((tap) => {
                        const currentTap = editingDevice.speakerTapWatts !== undefined ? editingDevice.speakerTapWatts : tapList[tapList.length - 1];
                        const isCurrent = currentTap === tap;
                        const isSafe = speakerZone ? tap * speakerZone.speakerCount <= speakerZone.maxSafeCapacityWatts : true;
                        const maxAllowed = getSpeakerMaxTap(editingDevice, editingDevice.speakerVoltageMode || '70v');
                        const safeTap = Math.min(tap, maxAllowed);

                        return (
                          <button
                            key={tap}
                            type="button"
                            onClick={() => setEditingDevice({ ...editingDevice, speakerTapWatts: safeTap })}
                            className={`px-2 py-1 rounded text-[10px] font-mono transition-colors flex items-center gap-1 cursor-pointer ${
                              isCurrent
                                ? 'bg-amber-500 text-slate-950 font-bold'
                                : isSafe
                                ? 'bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-700'
                                : 'bg-rose-950/40 text-rose-300 border border-rose-800/40 hover:bg-rose-900/40'
                            }`}
                          >
                            <span>{tap}W</span>
                            {!isSafe && <span className="text-[9px]">⚠️</span>}
                          </button>
                        );
                      })}
                    </div>

                    {speakerZone && (
                      <div className="pt-1 flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingDevice({ ...editingDevice, speakerTapWatts: speakerZone.recommendedSmartTapWatts })}
                          className="flex-1 py-1.5 bg-sky-600 hover:bg-sky-500 text-white rounded text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          <span>Apply Smart Tap ({speakerZone.recommendedSmartTapWatts}W)</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            const optimizations = optimizeZoneTaps(speakerZone);
                            const optMap = new Map(optimizations.map((o) => [o.speakerId, o.newTapWatts]));
                            const updated = devices.map((d) =>
                              optMap.has(d.id) ? { ...d, speakerTapWatts: optMap.get(d.id) } : d
                            );
                            onUpdateDevices(updated);
                            setEditingDevice({ ...editingDevice, speakerTapWatts: speakerZone.recommendedSmartTapWatts });
                          }}
                          className="flex-1 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <span>Auto-Balance All {speakerZone.speakerCount} Speakers</span>
                        </button>
                      </div>
                    )}

                    <p className="text-[9.5px] text-slate-400">
                      80% Continuous Capacity Rule: Ensures total tapped load does not exceed 80% of amplifier channel output to preserve 20% dynamic headroom.
                    </p>
                  </div>
                );
              })()}

              {/* 70V / 100V Amplifier Channel Rating */}
              {(editingDevice.category === 'amplifier' ||
                editingDevice.outputs.some((p) => p.voltageOrLevel === 'speaker-70v')) && (() => {
                const ampZones = constantVoltageZones.filter((z) => z.ampDeviceId === editingDevice.id);

                return (
                  <div className="p-3 bg-amber-950/30 border border-amber-800/40 rounded-lg space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-semibold text-amber-300 uppercase tracking-wider flex items-center gap-1.5">
                        <Zap className="w-3.5 h-3.5 text-amber-400" /> 70V Output Channel Rating &amp; Load
                      </span>
                      <span className="text-[10px] font-mono text-emerald-400 font-semibold">
                        80% Safe Cap: {Math.round((editingDevice.amplifierChannelWatts || 600) * 0.8)}W
                      </span>
                    </div>

                    <div className="flex items-center gap-3">
                      <label className="text-[10px] text-slate-400 font-mono">Rated Channel Power:</label>
                      <input
                        type="number"
                        step="50"
                        min="10"
                        value={editingDevice.amplifierChannelWatts || 600}
                        onChange={(e) =>
                          setEditingDevice({
                            ...editingDevice,
                            amplifierChannelWatts: parseFloat(e.target.value) || 600,
                          })
                        }
                        className="w-24 bg-slate-900 text-slate-100 font-mono text-xs px-2.5 py-1 rounded border border-slate-700"
                      />
                      <span className="text-[10px] font-mono text-slate-400">Watts Continuous (per channel)</span>
                    </div>

                    {ampZones.length > 0 && (
                      <div className="space-y-1.5 pt-1">
                        <div className="text-[10px] text-slate-400 font-mono">CONNECTED 70V SPEAKER LINES:</div>
                        {ampZones.map((z) => (
                          <div key={z.id} className="p-2 bg-slate-950/70 rounded border border-slate-800 font-mono text-[11px] space-y-1">
                            <div className="flex items-center justify-between">
                              <span className="text-sky-400 font-semibold">{z.ampPortName}</span>
                              <span className={z.isOverloaded ? 'text-amber-400 font-bold' : 'text-emerald-400'}>
                                {z.isOverloaded ? '⚠️ Over 80% Safe Limit' : '✓ Headroom Compliant'}
                              </span>
                            </div>
                            <div className="flex items-center justify-between text-slate-400 text-[10px]">
                              <span>{z.speakerCount} speakers connected</span>
                              <span>{z.totalTapWatts}W / {z.maxSafeCapacityWatts}W ({z.loadPercentage}%)</span>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                const optimizations = optimizeZoneTaps(z);
                                const optMap = new Map(optimizations.map((o) => [o.speakerId, o.newTapWatts]));
                                const updated = devices.map((d) =>
                                  optMap.has(d.id) ? { ...d, speakerTapWatts: optMap.get(d.id) } : d
                                );
                                onUpdateDevices(updated);
                              }}
                              className="w-full mt-1 py-1 bg-sky-600/30 hover:bg-sky-600/50 text-sky-200 border border-sky-500/40 rounded text-[10px] font-semibold flex items-center justify-center gap-1 cursor-pointer"
                            >
                              <Sparkles className="w-3 h-3" />
                              <span>Auto-Calculate All Speakers on {z.ampPortName} ({z.recommendedSmartTapWatts}W taps)</span>
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })()}

              <div>
                <label className="text-[10px] text-slate-400 block mb-1">ENGINEERING NOTES</label>
                <textarea
                  value={editingDevice.notes || ''}
                  onChange={(e) =>
                    setEditingDevice({ ...editingDevice, notes: e.target.value })
                  }
                  rows={2}
                  className="w-full bg-slate-950 text-slate-200 text-xs p-2 rounded border border-slate-800"
                />
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                onClick={() => setEditingDevice(null)}
                className="px-3 py-1.5 text-xs text-slate-400 hover:text-slate-200"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  onUpdateDevices(
                    devices.map((d) => (d.id === editingDevice.id ? editingDevice : d))
                  );
                  setEditingDevice(null);
                }}
                className="px-3.5 py-1.5 bg-sky-600 hover:bg-sky-500 text-white rounded text-xs font-medium"
              >
                Save Changes
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Cable Model Library Browser Modal */}
      {isCableLibraryOpen && (
        <CableModelLibraryModal
          isOpen={isCableLibraryOpen}
          onClose={() => setIsCableLibraryOpen(false)}
          initialCategory={selectedCable?.signalCategory}
          selectedModelId={selectedCable?.cableModelId}
          onSelectModel={(model) => {
            if (selectedCable) {
              const updated = cables.map((c) =>
                c.id === selectedCable.id
                  ? {
                      ...c,
                      cableModelId: model.id,
                      cableModelName: model.model,
                      cableManufacturer: model.manufacturer,
                      cablePartNumber: model.partNumber,
                      cableType: model.fullName,
                      color: model.defaultColorHex || c.color,
                    }
                  : c
              );
              onUpdateCables(updated);
            }
          }}
        />
      )}

      {/* Cross-Sheet Link / Off-Page Connector Modal */}
      {crossSheetModal?.isOpen && (
        <CrossSheetLinkModal
          isOpen={crossSheetModal.isOpen}
          onClose={() => setCrossSheetModal(null)}
          sheets={sheets}
          currentSheetId={currentSheetId}
          sourceDeviceId={crossSheetModal.sourceDeviceId}
          sourcePort={crossSheetModal.sourcePort}
          isOutput={crossSheetModal.isOutput}
          existingCables={cables}
          onConnect={(targetSheetId, targetDeviceId, targetPortId, cableTag, cableType) => {
            if (onCreateCrossSheetCable) {
              onCreateCrossSheetCable(
                targetSheetId,
                targetDeviceId,
                targetPortId,
                crossSheetModal.sourceDeviceId,
                crossSheetModal.sourcePort.id,
                cableTag,
                cableType,
                crossSheetModal.sourcePort.signalCategory
              );
            }
            setCrossSheetModal(null);
          }}
        />
      )}
    </div>
  );
};
