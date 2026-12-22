import React, { useRef, useState, useEffect, useMemo } from 'react';
import {
  PlacedDevice,
  CableConnection,
  PortDefinition,
  AnnotationPin,
  RedlineMarkup,
  RedlineShape,
  CanvasSymbol,
  ValidationIssue,
  DeviceTemplate,
  SignalCategory,
  CanvasSheet,
  ProjectMetadata,
  EuroblockDisplayMode,
  WorkspaceMode,
  LocationGroup,
} from '../types/cad';
import {
  CABLE_STATUS_META,
  getCableCommissioningStatus,
} from '../utils/commissioning';
import { DeviceNode } from './DeviceNode';
import { CrossSheetLinkModal } from './CrossSheetLinkModal';
import { EuroblockPinoutEditor } from './EuroblockPinoutEditor';
import { CableSymbolSvg } from './CableSymbolSvg';
import { SymbolInspectorPanel } from './SymbolInspectorPanel';
import { LocationZoneLayer, LocationZoneResizeHandle } from './LocationZoneLayer';
import { LocationZoneInspectorPanel } from './LocationZoneInspectorPanel';
import {
  LOCATION_ZONE_MIN_HEIGHT,
  LOCATION_ZONE_MIN_WIDTH,
  computeBoundingRectForDevices,
  createLocationGroup,
  expandZonesToFitDevices,
  findBestEnclosingZone,
  fitZoneToDevices,
  getEnclosedDevices,
  mergeLocationWithRackSuffix,
  normalizeBaseLocation,
  snapToCadGrid,
} from '../utils/locationGroups';
import { ToolMode } from './Toolbar';
import {
  SYMBOL_PRESETS,
  SymbolPreset,
  createSymbolFromPreset,
  findNearestCableForPoint,
  getPolylineSamplePoints,
  getPresetByVariant,
  projectPointOntoPolyline,
  resolveSheetSymbolGeometries,
  resolveSymbolWorldPosition,
  supportsLeaderLine,
} from '../utils/cableSymbols';
import {
  generateSmartOrthogonalPath,
  generateCurvedPath,
  generateDirectPath,
  getCableBadgeWidth,
  buildPathWithJumpArcs,
  computeSheetCableRoutes,
  resolveSheetBadgePlacements,
  Point,
} from '../utils/routing';
import { validateCable, checkPortCompatibility, isPowerPort } from '../utils/validation';
import {
  getDeviceAllPorts,
  getPortSideOnDevice,
  isTargetPortCandidate,
  resolveCableEndpoints,
  setPortDirectionOnDevice,
  movePortSideOnDevice,
  isCableBidirectional,
} from '../utils/portUtils';
import {
  getDeviceLayout,
  buildDeviceLayoutMap,
  buildDevicePortCoordinateIndex,
  getDevicePortCoordinateKey,
  constrainDevicePosition,
  calculateRequiredHorizontalGap,
  MIN_VERTICAL_DEVICE_GAP,
  WORKSPACE_PX_PER_INCH,
} from '../utils/cadLayout';
import {
  DEFAULT_PDF_PAGE_CONFIG,
  WorkspaceSheetGeometry,
  computeWorkspaceSheetGeometry,
} from '../utils/pdfPageSizes';
import {
  buildWiredPortMap,
  getCleanPortLabel,
  getShortConnectorTag,
  isEuroblockPort,
  shouldExpandEuroblock,
} from '../utils/euroblock';
import {
  generateSmartCableTag,
  addConverterHopToTag,
  subtractConverterHopFromTag,
  toggleTagTier,
  toggleStereoChannel,
} from '../utils/cableLabeling';
import {
  applyAnnotationStatus,
  buildFreehandPath,
  createReviewAnnotation,
  DEFAULT_REDLINE_COLOR,
  getAnnotationKind,
  getAnnotationTargetLabel,
  getAnnotationTargetType,
  getArrowHeadPoints,
  getRedlineBounds,
  getRedlineShapeLabel,
  isRedlineLargeEnough,
  makeRedlineMarkup,
  REDLINE_COLORS,
  resolveAnnotationPosition,
} from '../utils/review';
import {
  AlertTriangle,
  Highlighter,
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
  ArrowLeftRight,
  FolderGit2,
  SlidersHorizontal,
  Type,
  Compass,
  FileSymlink,
  Shapes,
  BoxSelect,
  MapPin,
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
  Button,
  Card,
  Chip,
  Input,
  Label,
  Separator,
  Surface,
  TextArea,
  ToggleButton,
  ToggleButtonGroup,
} from '@heroui/react';
import { AppModal, AppSelect } from './ui/HeroHelpers';
import { LengthInput } from './LengthInput';
import { ESCAPE_PRIORITY, useEscapeDismiss } from '../hooks/useEscapeDismiss';
import {
  formatOtherSystem,
  fromMeters,
  toMeters,
  useMeasurementSystem,
} from '../utils/measurementUnits';
import {
  CableModel,
  getAllCableModels,
  metersToFeet,
  feetToMeters,
} from '../data/cableLibrary';
import {
  resolveWheelNavigation,
  computeGridTileOffset,
  shouldStartCanvasPan,
  isPanSurfaceLocked,
  hasExceededDragThreshold,
} from '../utils/canvasNavigation';

const RedlineShapeSvg: React.FC<{ redline: RedlineMarkup; preview?: boolean }> = ({
  redline,
  preview = false,
}) => {
  const color = redline.color || DEFAULT_REDLINE_COLOR;
  const strokeWidth = redline.strokeWidth || 6;
  const points = redline.points || [];
  if (points.length === 0) return null;

  if (redline.shape === 'rectangle') {
    const bounds = getRedlineBounds(points);
    return (
      <rect
        x={bounds.x}
        y={bounds.y}
        width={Math.max(bounds.width, 4)}
        height={Math.max(bounds.height, 4)}
        rx={10}
        fill={color}
        fillOpacity={preview ? 0.05 : 0.08}
        stroke={color}
        strokeWidth={strokeWidth}
        strokeDasharray={preview ? '16 10' : undefined}
      />
    );
  }

  if (redline.shape === 'arrow') {
    const start = points[0];
    const end = points[points.length - 1];
    if (!start || !end) return null;
    return (
      <g opacity={preview ? 0.75 : 1}>
        <line
          x1={start.x}
          y1={start.y}
          x2={end.x}
          y2={end.y}
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={preview ? '16 10' : undefined}
        />
        <polygon
          points={getArrowHeadPoints(start, end, Math.max(18, strokeWidth * 3))}
          fill={color}
        />
      </g>
    );
  }

  return (
    <path
      d={buildFreehandPath(points)}
      fill="none"
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeDasharray={preview ? '16 10' : undefined}
      opacity={preview ? 0.75 : 1}
    />
  );
};

const EMPTY_VALIDATION_ISSUES: ValidationIssue[] = [];

interface CanvasProps {
  devices: PlacedDevice[];
  cables: CableConnection[];
  annotations: AnnotationPin[];
  symbols?: CanvasSymbol[];
  locationGroups?: LocationGroup[];
  showLocationZones?: boolean;
  currentTool: ToolMode;
  onSelectTool?: (tool: ToolMode) => void;
  activeSymbolPreset?: SymbolPreset;
  onChangeActiveSymbolPreset?: (preset: SymbolPreset) => void;
  routingStyle: 'orthogonal' | 'curved' | 'direct' | 'wireless';
  euroblockMode?: EuroblockDisplayMode;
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
  onUpdateSymbols?: (symbols: CanvasSymbol[]) => void;
  onUpdateLocationGroups?: (groups: LocationGroup[]) => void;
  onGenerateLocationZones?: () => void;
  onArrangeByLocation?: () => void;
  onPanChange: (pan: { x: number; y: number }) => void;
  onZoomChange?: (zoom: number, pan?: { x: number; y: number }) => void;
  onSelectElement: (
    type: 'device' | 'cable' | 'symbol' | 'location' | null,
    id: string | null,
    isMulti?: boolean
  ) => void;
  selectedDeviceId: string | null;
  selectedDeviceIds?: Set<string>;
  onSelectMultipleDevices?: (ids: string[], isAppend?: boolean) => void;
  selectedCableId: string | null;
  selectedSymbolId?: string | null;
  selectedLocationGroupId?: string | null;
  onAddDeviceFromTemplate: (template: DeviceTemplate, x: number, y: number) => void;
  sheets?: CanvasSheet[];
  currentSheetId?: string;
  /** Briefly highlight a port after jumping to it from Quick Find. */
  searchPortFocus?: { deviceId: string; portId: string } | null;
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
    signalCategory: SignalCategory,
    isSourceOutput?: boolean
  ) => void;
  onOpenSmartTap?: () => void;
  annotationAuthor?: string;
  canEditAnnotations?: boolean;
  metadata?: ProjectMetadata;
  onOpenProjectMetadata?: () => void;
  onOpenSheetManager?: () => void;
  workspaceMode?: WorkspaceMode;
  sheetGeometry?: WorkspaceSheetGeometry;
}

export const Canvas: React.FC<CanvasProps> = ({
  devices,
  cables,
  annotations,
  symbols = [],
  locationGroups = [],
  showLocationZones = true,
  currentTool,
  onSelectTool,
  activeSymbolPreset = SYMBOL_PRESETS[0],
  onChangeActiveSymbolPreset,
  routingStyle,
  euroblockMode = 'wired',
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
  onUpdateSymbols,
  onUpdateLocationGroups,
  onGenerateLocationZones,
  onArrangeByLocation,
  onPanChange,
  onSelectElement,
  selectedDeviceId,
  selectedDeviceIds,
  onSelectMultipleDevices,
  selectedCableId,
  selectedSymbolId = null,
  selectedLocationGroupId = null,
  onAddDeviceFromTemplate,
  sheets = [],
  currentSheetId = '',
  searchPortFocus = null,
  onNavigateToSheet,
  onCreateCrossSheetCable,
  onOpenSmartTap,
  annotationAuthor = 'AV Engineer',
  canEditAnnotations = true,
  onZoomChange,
  metadata,
  onOpenProjectMetadata,
  onOpenSheetManager,
  workspaceMode = 'design',
  sheetGeometry: sheetGeometryProp,
}) => {
  const sheetGeometry = useMemo(
    () => sheetGeometryProp ?? computeWorkspaceSheetGeometry(DEFAULT_PDF_PAGE_CONFIG),
    [sheetGeometryProp]
  );
  const sheetWidthInCeil = Math.max(1, Math.ceil(sheetGeometry.widthIn));
  const sheetHeightInCeil = Math.max(1, Math.ceil(sheetGeometry.heightIn));
  const isCommissionMode = workspaceMode === 'commission';
  const containerRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  // Location Boundary Zone interactive states
  const [draftZone, setDraftZone] = useState<{ start: Point; current: Point } | null>(null);
  const [draggingZone, setDraggingZone] = useState<{
    zoneId: string;
    startCanvas: Point;
    initialZone: LocationGroup;
    moveMembers: boolean;
    memberIds: Set<string>;
    initialDevicePositions: Map<string, Point>;
    initialCableWaypoints: Map<string, Point[]>;
  } | null>(null);
  const [resizingZone, setResizingZone] = useState<{
    zoneId: string;
    handle: LocationZoneResizeHandle;
    startCanvas: Point;
    initialZone: LocationGroup;
  } | null>(null);
  const [dropTargetZoneId, setDropTargetZoneId] = useState<string | null>(null);

  const getCommissionCableOverlay = (cable: CableConnection) => {
    const status = getCableCommissioningStatus(cable);
    const meta = CABLE_STATUS_META[status];
    switch (status) {
      case 'pulled':
        return {
          status,
          stroke: meta.strokeColor,
          dash: undefined as string | undefined,
          label: 'PULLED',
          fill: '#082f49',
          text: '#bae6fd',
        };
      case 'terminated':
        return {
          status,
          stroke: meta.strokeColor,
          dash: undefined as string | undefined,
          label: 'TERM',
          fill: '#1e1b4b',
          text: '#c7d2fe',
        };
      case 'tested':
        return {
          status,
          stroke: meta.strokeColor,
          dash: undefined as string | undefined,
          label: 'TESTED',
          fill: '#083344',
          text: '#a5f3fc',
        };
      case 'verified':
        return {
          status,
          stroke: meta.strokeColor,
          dash: undefined as string | undefined,
          label: '✓ VERIFIED',
          fill: '#064e3b',
          text: '#a7f3d0',
        };
      case 'fault':
        return {
          status,
          stroke: meta.strokeColor,
          dash: undefined as string | undefined,
          label: '! FAULT',
          fill: '#4c0519',
          text: '#fecdd3',
        };
      case 'unpulled':
      default:
        return {
          status: 'unpulled' as const,
          stroke: meta.strokeColor,
          dash: '6 4',
          label: 'UNPULLED',
          fill: '#0f172a',
          text: '#cbd5e1',
        };
    }
  };

  // Live GPU-composited viewport refs (avoids full React re-renders on every pan/wheel frame)
  const viewportRef = useRef<{ x: number; y: number; zoom: number }>({
    x: pan.x,
    y: pan.y,
    zoom,
  });
  const lastCommittedViewportRef = useRef<{ x: number; y: number; zoom: number }>({
    x: pan.x,
    y: pan.y,
    zoom,
  });
  const panStartRef = useRef<Point>({ x: 0, y: 0 });
  const isPanningRef = useRef(false);
  const rafIdRef = useRef<number | null>(null);
  const commitTimerRef = useRef<number | null>(null);
  const lastAppliedGridZoomRef = useRef<number>(zoom);
  const onPanChangeRef = useRef(onPanChange);
  onPanChangeRef.current = onPanChange;
  const onZoomChangeRef = useRef(onZoomChange);
  onZoomChangeRef.current = onZoomChange;

  const applyViewportToDom = () => {
    rafIdRef.current = null;
    const { x, y, zoom: z } = viewportRef.current;

    if (worldRef.current) {
      worldRef.current.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${z})`;
    }
    if (gridRef.current) {
      const majorStep = 100 * z;
      const tile = computeGridTileOffset(x, y, z);
      if (lastAppliedGridZoomRef.current !== z) {
        gridRef.current.style.backgroundSize = `${majorStep}px ${majorStep}px, ${20 * z}px ${20 * z}px`;
        lastAppliedGridZoomRef.current = z;
      }
      gridRef.current.style.transform = `translate3d(${tile.x - majorStep}px, ${tile.y - majorStep}px, 0)`;
    }
    if (containerRef.current) {
      containerRef.current.dataset.panX = String(Math.round(x));
      containerRef.current.dataset.panY = String(Math.round(y));
      containerRef.current.dataset.zoom = String(z);
    }
  };

  const scheduleViewportRender = () => {
    if (rafIdRef.current === null) {
      rafIdRef.current = window.requestAnimationFrame(applyViewportToDom);
    }
  };

  const commitViewportToReact = () => {
    if (commitTimerRef.current !== null) {
      window.clearTimeout(commitTimerRef.current);
      commitTimerRef.current = null;
    }
    const { x, y, zoom: z } = viewportRef.current;
    const roundedPan = { x: Math.round(x), y: Math.round(y) };
    const prev = lastCommittedViewportRef.current;
    if (roundedPan.x === prev.x && roundedPan.y === prev.y && z === prev.zoom) {
      return;
    }
    lastCommittedViewportRef.current = { x: roundedPan.x, y: roundedPan.y, zoom: z };
    if (z !== prev.zoom && onZoomChangeRef.current) {
      onZoomChangeRef.current(z, roundedPan);
    } else {
      onPanChangeRef.current(roundedPan);
    }
  };

  const scheduleViewportCommit = (delayMs: number = 120) => {
    if (commitTimerRef.current !== null) {
      window.clearTimeout(commitTimerRef.current);
    }
    commitTimerRef.current = window.setTimeout(commitViewportToReact, delayMs);
  };

  // Sync external pan/zoom prop updates (Zoom buttons, Fit to View, Focus Device/Cable)
  useEffect(() => {
    const prev = lastCommittedViewportRef.current;
    if (pan.x !== prev.x || pan.y !== prev.y || zoom !== prev.zoom) {
      viewportRef.current = { x: pan.x, y: pan.y, zoom };
      lastCommittedViewportRef.current = { x: pan.x, y: pan.y, zoom };
      applyViewportToDom();
    }
  }, [pan.x, pan.y, zoom]);

  // Cleanup any pending rAF / idle commit on unmount
  useEffect(() => {
    return () => {
      if (rafIdRef.current !== null) window.cancelAnimationFrame(rafIdRef.current);
      if (commitTimerRef.current !== null) window.clearTimeout(commitTimerRef.current);
    };
  }, []);

  // Option / Alt temporary pan modifier state (works from any active tool)
  const [isOptionHeld, setIsOptionHeld] = useState(false);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Alt') {
        const target = e.target as HTMLElement | null;
        if (
          target &&
          (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) ||
            target.isContentEditable ||
            document.querySelector('[role="dialog"]'))
        ) {
          return;
        }
        setIsOptionHeld(true);
      }
    };
    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Alt') {
        setIsOptionHeld(false);
      }
    };
    const resetOption = () => setIsOptionHeld(false);

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', resetOption);
    document.addEventListener('visibilitychange', resetOption);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', resetOption);
      document.removeEventListener('visibilitychange', resetOption);
    };
  }, []);

  // Unified trackpad two-finger pan + pinch-to-zoom (and Cmd/Ctrl + wheel zoom)
  // Mounted ONCE and reads/writes viewportRef directly via rAF for 60/120fps zero-jitter motion
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const handleWheel = (e: WheelEvent) => {
      // Allow scrollable floating inspectors and modals to scroll natively
      const targetEl = e.target as HTMLElement | null;
      if (targetEl?.closest('[data-canvas-hud="true"], [role="dialog"]')) {
        return;
      }

      // Prevent browser default page scroll / pinch zoom
      e.preventDefault();

      const rect = container.getBoundingClientRect();
      const cursorX = e.clientX - rect.left;
      const cursorY = e.clientY - rect.top;
      const cur = viewportRef.current;

      const result = resolveWheelNavigation(
        {
          deltaX: e.deltaX,
          deltaY: e.deltaY,
          deltaMode: e.deltaMode,
          ctrlKey: e.ctrlKey,
          metaKey: e.metaKey,
          shiftKey: e.shiftKey,
          cursorX,
          cursorY,
        },
        { zoom: cur.zoom, pan: { x: cur.x, y: cur.y } }
      );

      if (result.type === 'pan') {
        viewportRef.current = { x: result.pan.x, y: result.pan.y, zoom: cur.zoom };
        scheduleViewportRender();
        scheduleViewportCommit(120);
      } else if (result.type === 'zoom') {
        viewportRef.current = { x: result.pan.x, y: result.pan.y, zoom: result.zoom };
        scheduleViewportRender();
        scheduleViewportCommit(100);
      }
    };

    // Prevent Safari trackpad pinch gestures from page-zooming the whole app
    const handleGestureStart = (e: Event) => {
      e.preventDefault();
    };

    container.addEventListener('wheel', handleWheel, { passive: false });
    container.addEventListener('gesturestart', handleGestureStart, { passive: false });
    return () => {
      container.removeEventListener('wheel', handleWheel);
      container.removeEventListener('gesturestart', handleGestureStart);
    };
  }, []);

  // Live 70V/100V constant-voltage zones for automatic smart tap calculations
  const constantVoltageZones = useMemo(() => {
    return findConstantVoltageZones(devices, cables);
  }, [devices, cables]);

  // All devices across all project sheets for cross-sheet resolution
  const allProjectDevices = useMemo(() => {
    return sheets.flatMap((s) => s.devices);
  }, [sheets]);

  // O(1) project lookups reused by cross-sheet badges, symbols, and search navigation.
  const sheetsById = useMemo(() => new Map(sheets.map((sheet) => [sheet.id, sheet])), [sheets]);
  const sheetByDeviceId = useMemo(() => {
    const map = new Map<string, CanvasSheet>();
    for (const sheet of sheets) {
      for (const device of sheet.devices) {
        if (!map.has(device.id)) map.set(device.id, sheet);
      }
    }
    return map;
  }, [sheets]);
  const allProjectDevicesById = useMemo(() => {
    const map = new Map<string, PlacedDevice>();
    for (const device of allProjectDevices) {
      if (!map.has(device.id)) map.set(device.id, device);
    }
    return map;
  }, [allProjectDevices]);

  // Current drawing sheet for title block and header sync
  const currentSheet = useMemo(() => {
    return sheetsById.get(currentSheetId) || sheets[0];
  }, [sheetsById, sheets, currentSheetId]);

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

  // Multi-device synchronized dragging state (with accidental micro-drag threshold)
  const [pendingDeviceDrag, setPendingDeviceDrag] = useState<{
    idsToDrag: string[];
    startClient: Point;
    startCanvas: Point;
    initialPositions: Map<string, Point>;
  } | null>(null);
  const [activeDraggingIds, setActiveDraggingIds] = useState<string[]>([]);
  const [dragStartMouse, setDragStartMouse] = useState<Point>({ x: 0, y: 0 });
  const [initialDevicePositions, setInitialDevicePositions] = useState<Map<string, Point>>(new Map());
  const didJustDragDeviceRef = useRef(false);

  // Canvas marquee drag-selection box state
  const [selectionBox, setSelectionBox] = useState<{
    start: Point;
    current: Point;
    isAppend: boolean;
  } | null>(null);

  // Panning canvas state
  const [isPanning, setIsPanning] = useState(false);
  const isPanLocked = isPanSurfaceLocked(currentTool, isOptionHeld, isPanning);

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

  // Symbol dragging & cable snap preview state
  const [draggingSymbol, setDraggingSymbol] = useState<{
    id: string;
    mode: 'body' | 'anchor';
    startRawMouse: Point;
    initialOffset: Point;
    initialWorld: Point;
  } | null>(null);
  const [symbolSnapPreview, setSymbolSnapPreview] = useState<{
    cableId: string;
    point: Point;
    t: number;
  } | null>(null);

  // Set of port IDs and device-scoped keys that can legally connect with the actively dragged wire
  const validTargetPortIds = useMemo(() => {
    if (!wiringStart) return new Set<string>();
    const validSet = new Set<string>();

    devices.forEach((dev) => {
      // Don't connect to same device ports
      if (dev.id === wiringStart.deviceId) return;
      getDeviceAllPorts(dev).forEach(({ port }) => {
        if (isTargetPortCandidate(wiringStart.port, port)) {
          validSet.add(`${dev.id}:${port.id}`);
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

  // Redline markup drawing state
  const [redlineShape, setRedlineShape] = useState<RedlineShape>('rectangle');
  const [redlineColor, setRedlineColor] = useState<string>(DEFAULT_REDLINE_COLOR);
  const [draftRedline, setDraftRedline] = useState<{
    start: Point;
    current: Point;
    points: Point[];
  } | null>(null);
  const draftRedlineRef = useRef<{ start: Point; current: Point; points: Point[] } | null>(null);
  const [pendingRedline, setPendingRedline] = useState<{
    shape: RedlineShape;
    points: Point[];
    color: string;
  } | null>(null);
  const [redlineNote, setRedlineNote] = useState('');

  // Editing device modal / popover
  const [editingDevice, setEditingDevice] = useState<PlacedDevice | null>(null);
  const [selectedPropEuroblockKey, setSelectedPropEuroblockKey] = useState<string | null>(null);

  // Direct CS-X Euroblock pinout & wire color editor modal (triggered straight from canvas port)
  const [editingEuroblockPort, setEditingEuroblockPort] = useState<{
    deviceId: string;
    deviceTag: string;
    port: PortDefinition;
    isOutput: boolean;
  } | null>(null);

  // Cable inspector length unit (shared app-wide; starts in imperial feet) & library modal state
  const [measurementSystem, setMeasurementSystem] = useMeasurementSystem();
  const cableLengthUnit: 'meters' | 'feet' =
    measurementSystem === 'imperial' ? 'feet' : 'meters';
  const [isCableLibraryOpen, setIsCableLibraryOpen] = useState(false);

  // Cancel active wiring or in-progress marquee/zone draw on Escape
  useEscapeDismiss(
    Boolean(wiringStart),
    () => {
      setWiringStart(null);
      setHoveredTargetPort(null);
      setWirePreviewValidation(null);
    },
    ESCAPE_PRIORITY.GESTURE
  );

  useEscapeDismiss(
    Boolean(selectionBox || draftZone || draftRedline),
    () => {
      setSelectionBox(null);
      setDraftZone(null);
      draftRedlineRef.current = null;
      setDraftRedline(null);
    },
    ESCAPE_PRIORITY.GESTURE
  );

  // Coordinate transformation from screen to live canvas world coordinates
  const getCanvasCoords = (clientX: number, clientY: number): Point => {
    if (!containerRef.current) return { x: 0, y: 0 };
    const rect = containerRef.current.getBoundingClientRect();
    const cur = viewportRef.current;
    const rawX = (clientX - rect.left - cur.x) / cur.zoom;
    const rawY = (clientY - rect.top - cur.y) / cur.zoom;

    if (snapToGrid) {
      return {
        x: Math.round(rawX / 20) * 20,
        y: Math.round(rawY / 20) * 20,
      };
    }
    return { x: rawX, y: rawY };
  };

  // Map of wired port IDs per device for Auto (Wired) CS-X Euroblock expansion
  const wiredPortMap = useMemo(() => buildWiredPortMap(cables), [cables]);

  const deviceById = useMemo(() => new Map(devices.map((device) => [device.id, device])), [devices]);

  // Validation issue lookup maps avoid an O(cables x issues) filter pass for every cable/device row.
  const issuesByCableId = useMemo(() => {
    const map = new Map<string, ValidationIssue[]>();
    for (const issue of validationIssues) {
      if (!issue.cableId) continue;
      const list = map.get(issue.cableId);
      if (list) {
        list.push(issue);
      } else {
        map.set(issue.cableId, [issue]);
      }
    }
    return map;
  }, [validationIssues]);

  const issuesByDeviceId = useMemo(() => {
    const map = new Map<string, ValidationIssue[]>();
    for (const issue of validationIssues) {
      const ids = new Set<string>();
      if (issue.fromDeviceId) ids.add(issue.fromDeviceId);
      if (issue.toDeviceId) ids.add(issue.toDeviceId);
      for (const id of ids) {
        const list = map.get(id);
        if (list) {
          list.push(issue);
        } else {
          map.set(id, [issue]);
        }
      }
    }
    return map;
  }, [validationIssues]);

  // Device layouts are reused by obstacles, port hit-testing, drag guides, and cable routing.
  const layoutByDeviceId = useMemo(
    () => buildDeviceLayoutMap(devices, { wiredPortMap, euroblockMode }),
    [devices, wiredPortMap, euroblockMode]
  );

  // Precomputed absolute CAD port centers: O(1) lookups during cable render/routing instead of O(devices x ports).
  const portCoordinateIndex = useMemo(
    () => buildDevicePortCoordinateIndex(devices, layoutByDeviceId),
    [devices, layoutByDeviceId]
  );

  const getLayoutForDevice = (dev: PlacedDevice) =>
    layoutByDeviceId.get(dev.id) ??
    getDeviceLayout(dev, {
      wiredPortIds: wiredPortMap.get(dev.id),
      euroblockMode,
    });

  // Get absolute port center coordinates on canvas locked to 20px CAD grid (outer tip of tab or CS-X jacket capsule)
  const getPortCoordinates = (
    deviceId: string,
    portId: string,
    isOutputHint?: boolean
  ): Point | null => {
    const entry = portCoordinateIndex.get(getDevicePortCoordinateKey(deviceId, portId));
    if (!entry) return null;
    if (isOutputHint === true) return entry.right ?? entry.left ?? null;
    if (isOutputHint === false) return entry.left ?? entry.right ?? null;
    return entry.right ?? entry.left ?? null;
  };

  const getPortSide = (deviceId: string, portId: string): 'left' | 'right' | null => {
    const dev = deviceById.get(deviceId);
    return getPortSideOnDevice(dev, portId);
  };

  // Obstacle boxes for CAD smart routing (exact device physical boundaries)
  const obstacles = useMemo(() => {
    return devices.map((d) => {
      const layout =
        layoutByDeviceId.get(d.id) ??
        getDeviceLayout(d, {
          wiredPortIds: wiredPortMap.get(d.id),
          euroblockMode,
        });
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
  }, [devices, layoutByDeviceId, wiredPortMap, euroblockMode]);

  const startCanvasPan = (clientX: number, clientY: number) => {
    const cur = viewportRef.current;
    panStartRef.current = { x: clientX - cur.x, y: clientY - cur.y };
    isPanningRef.current = true;
    setIsPanning(true);
  };

  // Capture-phase Pan interception: guarantees Pan tool, Option/Alt+drag, and middle-click
  // always pan anywhere over the canvas world without selecting, moving, or wiring items.
  // Exception: Alt+dragging a Location Zone header/border moves just the frame without enclosed devices.
  const handleCanvasMouseDownCapture = (e: React.MouseEvent) => {
    const targetEl = e.target as HTMLElement | null;
    if (targetEl?.closest('[data-canvas-hud="true"], [role="dialog"]')) {
      return;
    }

    if (e.button === 0 && currentTool === 'redline' && !isCommissionMode) {
      if (!canEditAnnotations) return;
      e.preventDefault();
      e.stopPropagation();
      const coords = getCanvasCoords(e.clientX, e.clientY);
      setPendingDeviceDrag(null);
      const draft = { start: coords, current: coords, points: [coords] };
      draftRedlineRef.current = draft;
      setDraftRedline(draft);
      if (wiringStart) {
        setWiringStart(null);
        setWirePreviewValidation(null);
      }
      return;
    }

    if (
      e.button === 0 &&
      currentTool !== 'pan' &&
      (e.altKey || isOptionHeld) &&
      targetEl?.closest('[data-location-zone="true"]')
    ) {
      return;
    }

    if (shouldStartCanvasPan({ button: e.button, altKey: e.altKey || isOptionHeld, currentTool })) {
      e.preventDefault();
      e.stopPropagation();
      setPendingDeviceDrag(null);
      startCanvasPan(e.clientX, e.clientY);
    }
  };

  // Start dragging a Location Zone (moves enclosed devices unless Alt/Option is held)
  const handleStartDragLocationZone = (
    e: React.PointerEvent | React.MouseEvent,
    zone: LocationGroup
  ) => {
    if (isCommissionMode || zone.locked) return;
    const coords = getCanvasCoords(e.clientX, e.clientY);
    const moveMembers = !(e.altKey || isOptionHeld);
    const enclosed = moveMembers
      ? getEnclosedDevices(zone, devices, locationGroups, wiredPortMap, euroblockMode)
      : [];
    const memberIds = new Set(enclosed.map((d) => d.id));
    const initialDevicePositions = new Map<string, Point>();
    enclosed.forEach((d) => initialDevicePositions.set(d.id, { x: d.x, y: d.y }));

    const initialCableWaypoints = new Map<string, Point[]>();
    if (moveMembers && memberIds.size > 0) {
      cables.forEach((c) => {
        if (
          c.waypoints &&
          c.waypoints.length > 0 &&
          memberIds.has(c.fromDeviceId) &&
          memberIds.has(c.toDeviceId)
        ) {
          initialCableWaypoints.set(
            c.id,
            c.waypoints.map((pt) => ({ x: pt.x, y: pt.y }))
          );
        }
      });
    }

    setDraggingZone({
      zoneId: zone.id,
      startCanvas: coords,
      initialZone: { ...zone },
      moveMembers,
      memberIds,
      initialDevicePositions,
      initialCableWaypoints,
    });
  };

  // Start resizing a Location Zone from one of its 8 handles
  const handleStartResizeLocationZone = (
    e: React.PointerEvent | React.MouseEvent,
    zone: LocationGroup,
    handle: LocationZoneResizeHandle
  ) => {
    if (isCommissionMode || zone.locked) return;
    const coords = getCanvasCoords(e.clientX, e.clientY);
    setResizingZone({
      zoneId: zone.id,
      handle,
      startCanvas: coords,
      initialZone: { ...zone },
    });
  };

  // Handle Canvas Mouse Down (Panning, marquee selection, drawing location zone, placing annotation)
  const handleCanvasMouseDown = (e: React.MouseEvent) => {
    if (shouldStartCanvasPan({ button: e.button, altKey: e.altKey || isOptionHeld, currentTool })) {
      e.preventDefault();
      startCanvasPan(e.clientX, e.clientY);
      return;
    }

    if (e.button === 0) {
      const targetEl = e.target as HTMLElement;
      const isCanvasBackground =
        e.target === containerRef.current ||
        targetEl.tagName === 'svg' ||
        targetEl.id === 'cad-canvas-bg';

      if (isCanvasBackground) {
        if (isCommissionMode) {
          onSelectElement(null, null);
        } else if (currentTool === 'annotate' && canEditAnnotations) {
          const coords = getCanvasCoords(e.clientX, e.clientY);
          setPendingAnnotationPos(coords);
        } else if (currentTool === 'symbol') {
          const rect = containerRef.current?.getBoundingClientRect();
          const cur = viewportRef.current;
          const rawX = rect ? (e.clientX - rect.left - cur.x) / cur.zoom : 0;
          const rawY = rect ? (e.clientY - rect.top - cur.y) / cur.zoom : 0;
          placeSymbolAtCanvasPoint(activeSymbolPreset, { x: rawX, y: rawY });
        } else if (currentTool === 'zone') {
          const coords = getCanvasCoords(e.clientX, e.clientY);
          const start = {
            x: snapToCadGrid(Math.max(20, coords.x)),
            y: snapToCadGrid(Math.max(20, coords.y)),
          };
          setDraftZone({ start, current: start });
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

  // Handle Mouse Move (supports both React synthetic and global window MouseEvent)
  const handleMouseMove = (e: React.MouseEvent | MouseEvent) => {
    if (isPanningRef.current) {
      viewportRef.current = {
        ...viewportRef.current,
        x: e.clientX - panStartRef.current.x,
        y: e.clientY - panStartRef.current.y,
      };
      scheduleViewportRender();
      return;
    }

    // Fast-path exit when no interactive drag, wiring, or symbol-snap preview is active
    // (eliminates 60Hz idle React re-renders while moving the cursor across the schematic)
    if (
      !wiringStart &&
      !draggingSymbol &&
      !draggingWaypoint &&
      !selectionBox &&
      !draftZone &&
      !draftRedline &&
      !draftRedlineRef.current &&
      !draggingZone &&
      !resizingZone &&
      activeDraggingIds.length === 0 &&
      !pendingDeviceDrag &&
      currentTool !== 'symbol'
    ) {
      return;
    }

    const coords = getCanvasCoords(e.clientX, e.clientY);

    // 00. Live drafting redline markup
    const activeRedlineDraft = draftRedlineRef.current;
    if (activeRedlineDraft) {
      let nextDraft: { start: Point; current: Point; points: Point[] };
      if (redlineShape === 'freehand') {
        const lastPoint = activeRedlineDraft.points[activeRedlineDraft.points.length - 1];
        const minStep = snapToGrid ? 20 : 10;
        const shouldAppend =
          !lastPoint || Math.hypot(coords.x - lastPoint.x, coords.y - lastPoint.y) >= minStep;
        const nextPoints =
          shouldAppend && activeRedlineDraft.points.length < 240
            ? [...activeRedlineDraft.points, coords]
            : activeRedlineDraft.points;
        nextDraft = { ...activeRedlineDraft, current: coords, points: nextPoints };
      } else {
        nextDraft = { ...activeRedlineDraft, current: coords };
      }
      draftRedlineRef.current = nextDraft;
      setDraftRedline(nextDraft);
      return;
    }

    // 00a. Live drafting a new Location Boundary Zone
    if (draftZone) {
      setDraftZone((prev) =>
        prev
          ? {
              ...prev,
              current: {
                x: snapToCadGrid(Math.max(20, coords.x)),
                y: snapToCadGrid(Math.max(20, coords.y)),
              },
            }
          : null
      );
      return;
    }

    // 00b. Dragging an existing Location Zone (with enclosed devices & intra-zone waypoints)
    if (draggingZone && onUpdateLocationGroups) {
      const rawDx = coords.x - draggingZone.startCanvas.x;
      const rawDy = coords.y - draggingZone.startCanvas.y;
      const snappedDx = snapToGrid ? snapToCadGrid(rawDx) : Math.round(rawDx);
      const snappedDy = snapToGrid ? snapToCadGrid(rawDy) : Math.round(rawDy);
      const clampedDx = Math.max(20 - draggingZone.initialZone.x, snappedDx);
      const clampedDy = Math.max(20 - draggingZone.initialZone.y, snappedDy);

      onUpdateLocationGroups(
        locationGroups.map((z) =>
          z.id === draggingZone.zoneId
            ? {
                ...z,
                x: draggingZone.initialZone.x + clampedDx,
                y: draggingZone.initialZone.y + clampedDy,
              }
            : z
        )
      );

      if (draggingZone.moveMembers && draggingZone.memberIds.size > 0) {
        onUpdateDevices(
          devices.map((d) => {
            const init = draggingZone.initialDevicePositions.get(d.id);
            if (!init) return d;
            return {
              ...d,
              x: Math.max(60, snapToCadGrid(init.x + clampedDx)),
              y: Math.max(20, snapToCadGrid(init.y + clampedDy)),
            };
          })
        );

        if (draggingZone.initialCableWaypoints.size > 0) {
          onUpdateCables(
            cables.map((c) => {
              const initWps = draggingZone.initialCableWaypoints.get(c.id);
              if (!initWps) return c;
              return {
                ...c,
                waypoints: initWps.map((pt) => ({
                  x: snapToCadGrid(pt.x + clampedDx),
                  y: snapToCadGrid(pt.y + clampedDy),
                })),
              };
            })
          );
        }
      }
      return;
    }

    // 00c. Resizing a Location Zone via its 8 CAD handles
    if (resizingZone && onUpdateLocationGroups) {
      const dx = snapToCadGrid(coords.x - resizingZone.startCanvas.x);
      const dy = snapToCadGrid(coords.y - resizingZone.startCanvas.y);
      const init = resizingZone.initialZone;
      const h = resizingZone.handle;

      let nextX = init.x;
      let nextY = init.y;
      let nextW = init.width;
      let nextH = init.height;

      if (h.includes('e')) {
        nextW = Math.max(LOCATION_ZONE_MIN_WIDTH, init.width + dx);
      }
      if (h.includes('s')) {
        nextH = Math.max(LOCATION_ZONE_MIN_HEIGHT, init.height + dy);
      }
      if (h.includes('w')) {
        const maxLeftDelta = init.width - LOCATION_ZONE_MIN_WIDTH;
        const appliedDx = Math.min(maxLeftDelta, Math.max(20 - init.x, dx));
        nextX = init.x + appliedDx;
        nextW = init.width - appliedDx;
      }
      if (h.includes('n')) {
        const maxTopDelta = init.height - LOCATION_ZONE_MIN_HEIGHT;
        const appliedDy = Math.min(maxTopDelta, Math.max(20 - init.y, dy));
        nextY = init.y + appliedDy;
        nextH = init.height - appliedDy;
      }

      onUpdateLocationGroups(
        locationGroups.map((z) =>
          z.id === resizingZone.zoneId
            ? {
                ...z,
                x: snapToCadGrid(nextX),
                y: snapToCadGrid(nextY),
                width: Math.max(LOCATION_ZONE_MIN_WIDTH, snapToCadGrid(nextW)),
                height: Math.max(LOCATION_ZONE_MIN_HEIGHT, snapToCadGrid(nextH)),
              }
            : z
        )
      );
      return;
    }

    if (wiringStart) {
      setCurrentMousePos(coords);
    }

    // Calculate unrounded continuous canvas mouse coordinates for precise hit testing
    const containerRect = containerRef.current?.getBoundingClientRect();
    const cur = viewportRef.current;
    const rawMouseX = containerRect ? (e.clientX - containerRect.left - cur.x) / cur.zoom : coords.x;
    const rawMouseY = containerRect ? (e.clientY - containerRect.top - cur.y) / cur.zoom : coords.y;

    // 0a. Dragging cable symbol (body or anchor along cable)
    if (draggingSymbol && onUpdateSymbols) {
      const sym = symbols.find((s) => s.id === draggingSymbol.id);
      if (sym) {
        if (draggingSymbol.mode === 'anchor' && sym.attachedCableId) {
          const pts = cablePolylineMap.get(sym.attachedCableId);
          const nearOther = findNearestCableForPoint({ x: rawMouseX, y: rawMouseY }, cablePolylineMap, 30);
          if (nearOther && nearOther.cableId !== sym.attachedCableId && nearOther.projection.distance < 18) {
            onUpdateSymbols(
              symbols.map((s) =>
                s.id === sym.id
                  ? {
                      ...s,
                      attachedCableId: nearOther.cableId,
                      cablePositionT: nearOther.projection.t,
                      x: Math.round(nearOther.projection.point.x),
                      y: Math.round(nearOther.projection.point.y),
                    }
                  : s
              )
            );
          } else if (pts && pts.length >= 2) {
            const proj = projectPointOntoPolyline({ x: rawMouseX, y: rawMouseY }, pts, 0.05);
            onUpdateSymbols(
              symbols.map((s) =>
                s.id === sym.id
                  ? {
                      ...s,
                      cablePositionT: proj.t,
                      x: Math.round(proj.point.x),
                      y: Math.round(proj.point.y),
                    }
                  : s
              )
            );
          }
        } else if (sym.attachedCableId) {
          const isLeaderVariant =
            supportsLeaderLine(sym.variant) &&
            (sym.variant === 'textbox-callout' ||
              sym.variant === 'textbox-note' ||
              sym.variant === 'avixa-conduit-callout' ||
              sym.variant === 'avixa-signal-flag' ||
              sym.variant === 'page-ref-detail' ||
              Math.hypot(draggingSymbol.initialOffset.x, draggingSymbol.initialOffset.y) > 4);

          if (isLeaderVariant) {
            const nextOffX = Math.round(
              draggingSymbol.initialOffset.x + (rawMouseX - draggingSymbol.startRawMouse.x)
            );
            const nextOffY = Math.round(
              draggingSymbol.initialOffset.y + (rawMouseY - draggingSymbol.startRawMouse.y)
            );
            onUpdateSymbols(
              symbols.map((s) =>
                s.id === sym.id ? { ...s, offsetX: nextOffX, offsetY: nextOffY } : s
              )
            );
          } else {
            // Inline symbol: slide cleanly along its cable (or snap to another cable if dragged right over it)
            const currentPts = cablePolylineMap.get(sym.attachedCableId);
            const nearAny = findNearestCableForPoint({ x: rawMouseX, y: rawMouseY }, cablePolylineMap, 26);
            if (nearAny && nearAny.cableId !== sym.attachedCableId && nearAny.projection.distance < 16) {
              onUpdateSymbols(
                symbols.map((s) =>
                  s.id === sym.id
                    ? {
                        ...s,
                        attachedCableId: nearAny.cableId,
                        cablePositionT: nearAny.projection.t,
                        x: Math.round(nearAny.projection.point.x),
                        y: Math.round(nearAny.projection.point.y),
                      }
                    : s
                )
              );
            } else if (currentPts && currentPts.length >= 2) {
              const proj = projectPointOntoPolyline({ x: rawMouseX, y: rawMouseY }, currentPts, 0.05);
              onUpdateSymbols(
                symbols.map((s) =>
                  s.id === sym.id
                    ? {
                        ...s,
                        cablePositionT: proj.t,
                        x: Math.round(proj.point.x),
                        y: Math.round(proj.point.y),
                      }
                    : s
                )
              );
            }
          }
        } else {
          // Freestanding symbol on canvas
          const nextX = draggingSymbol.initialWorld.x + (rawMouseX - draggingSymbol.startRawMouse.x);
          const nextY = draggingSymbol.initialWorld.y + (rawMouseY - draggingSymbol.startRawMouse.y);
          const finalX = snapToGrid ? Math.round(nextX / 10) * 10 : Math.round(nextX);
          const finalY = snapToGrid ? Math.round(nextY / 10) * 10 : Math.round(nextY);
          onUpdateSymbols(
            symbols.map((s) => (s.id === sym.id ? { ...s, x: finalX, y: finalY } : s))
          );
        }
      }
      return;
    }

    // 0b. Hover snap indicator when Symbol tool is active
    if (currentTool === 'symbol' && !wiringStart && !selectionBox && activeDraggingIds.length === 0) {
      const near = findNearestCableForPoint({ x: rawMouseX, y: rawMouseY }, cablePolylineMap, 48);
      if (near) {
        setSymbolSnapPreview({
          cableId: near.cableId,
          point: near.projection.point,
          t: near.projection.t,
        });
      } else if (symbolSnapPreview) {
        setSymbolSnapPreview(null);
      }
    } else if (symbolSnapPreview && !draggingSymbol) {
      setSymbolSnapPreview(null);
    }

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
        const layout = getLayoutForDevice(d);
        const devX = Math.round(d.x / 20) * 20;
        const devY = Math.round(d.y / 20) * 20;

        // Scan BOTH left-side and right-side candidate ports so bidirectional I/O ports
        // (e.g. USB-C, LAN, RS-232) can cleanly snap across either edge of a device.
        const leftCandidates = [...layout.signalInputPositions];
        if (layout.powerPortPosition) {
          leftCandidates.push(layout.powerPortPosition);
        }

        for (const inp of leftCandidates) {
          if (!isTargetPortCandidate(wiringStart.port, inp.port)) continue;
          const pinX = devX - inp.outsetX;
          const pinY = devY + inp.y;
          const halfBand = Math.max(10, inp.bandHeight / 2);

          const inHorizontalSpan =
            rawMouseX >= pinX - 16 && rawMouseX <= devX + layout.deviceWidth * 0.55;
          const inVerticalSpan = rawMouseY >= pinY - halfBand && rawMouseY <= pinY + halfBand;
          const distToPin = Math.hypot(rawMouseX - pinX, rawMouseY - pinY);

          let score = Infinity;
          if (inHorizontalSpan && inVerticalSpan) {
            score = Math.abs(rawMouseY - pinY);
          } else if (distToPin < 24) {
            score = 10 + distToPin;
          } else if (inHorizontalSpan && Math.abs(rawMouseY - pinY) <= halfBand + 4) {
            score = 20 + Math.abs(rawMouseY - pinY);
          }

          if (score < minScore) {
            minScore = score;
            bestTarget = { deviceId: d.id, port: inp.port, isOutput: false };
          }
        }

        for (const out of layout.outputPositions) {
          if (!isTargetPortCandidate(wiringStart.port, out.port)) continue;
          const pinX = devX + layout.deviceWidth + out.outsetX;
          const pinY = devY + out.y;
          const halfBand = Math.max(10, out.bandHeight / 2);

          const inHorizontalSpan =
            rawMouseX >= devX + layout.deviceWidth * 0.45 &&
            rawMouseX <= pinX + 16;
          const inVerticalSpan = rawMouseY >= pinY - halfBand && rawMouseY <= pinY + halfBand;
          const distToPin = Math.hypot(rawMouseX - pinX, rawMouseY - pinY);

          let score = Infinity;
          if (inHorizontalSpan && inVerticalSpan) {
            score = Math.abs(rawMouseY - pinY);
          } else if (distToPin < 24) {
            score = 10 + distToPin;
          } else if (inHorizontalSpan && Math.abs(rawMouseY - pinY) <= halfBand + 4) {
            score = 20 + Math.abs(rawMouseY - pinY);
          }

          if (score < minScore) {
            minScore = score;
            bestTarget = { deviceId: d.id, port: out.port, isOutput: true };
          }
        }
      }

      if (bestTarget) {
        if (
          !hoveredTargetPort ||
          hoveredTargetPort.deviceId !== bestTarget.deviceId ||
          hoveredTargetPort.port.id !== bestTarget.port.id
        ) {
          handlePortMouseEnter(bestTarget.port, bestTarget.isOutput, bestTarget.deviceId);
        }
      } else if (hoveredTargetPort) {
        handlePortMouseLeave();
      }
    }

    // 3. Synchronized dragging of all selected devices (only after exceeding micro-drag threshold)
    let currentDragIds = activeDraggingIds;
    let currentDragStart = dragStartMouse;
    let currentInitialPositions = initialDevicePositions;

    if (currentDragIds.length === 0 && pendingDeviceDrag) {
      if (
        !hasExceededDragThreshold(pendingDeviceDrag.startClient, {
          x: e.clientX,
          y: e.clientY,
        })
      ) {
        return;
      }
      currentDragIds = pendingDeviceDrag.idsToDrag;
      currentDragStart = pendingDeviceDrag.startCanvas;
      currentInitialPositions = pendingDeviceDrag.initialPositions;
      didJustDragDeviceRef.current = true;
      setActiveDraggingIds(currentDragIds);
      setDragStartMouse(currentDragStart);
      setInitialDevicePositions(currentInitialPositions);
      setPendingDeviceDrag(null);
    }

    if (currentDragIds.length > 0) {
      const deltaX = coords.x - currentDragStart.x;
      const deltaY = coords.y - currentDragStart.y;
      const snapDeltaX = snapToGrid ? Math.round(deltaX / 20) * 20 : deltaX;
      const snapDeltaY = snapToGrid ? Math.round(deltaY / 20) * 20 : deltaY;

      // When dragging multiple devices, they move together as a unit and only constrain against stationary devices
      const staticDevices = devices.filter((dev) => !currentDragIds.includes(dev.id));

      const updated = devices.map((d) => {
        const init = currentInitialPositions.get(d.id);
        if (!init) return d;
        const rawX = snapToGrid ? Math.round((init.x + snapDeltaX) / 20) * 20 : init.x + snapDeltaX;
        const rawY = snapToGrid ? Math.round((init.y + snapDeltaY) / 20) * 20 : init.y + snapDeltaY;

        const lay = getLayoutForDevice(d);
        // Enforce 1-space (20px) minimum vertical separation and cable-lane-aware horizontal clearance
        const constrained = constrainDevicePosition(
          d.id,
          rawX,
          rawY,
          lay,
          staticDevices,
          cables,
          init,
          sheetGeometry.safeBounds
        );

        return {
          ...d,
          x: constrained.x,
          y: constrained.y,
        };
      });
      onUpdateDevices(updated);

      // Highlight hovered Location Zone target while dragging device(s)
      if (showLocationZones && locationGroups.length > 0) {
        const primaryDragged = updated.find((d) => d.id === currentDragIds[0]);
        if (primaryDragged) {
          const hoveredZone = findBestEnclosingZone(
            primaryDragged,
            locationGroups,
            wiredPortMap.get(primaryDragged.id),
            euroblockMode
          );
          const nextDropId =
            hoveredZone && hoveredZone.autoAssignOnDrop !== false ? hoveredZone.id : null;
          if (nextDropId !== dropTargetZoneId) {
            setDropTargetZoneId(nextDropId);
          }
        }
      }
      return;
    }
  };

  // Handle Mouse Up
  const handleMouseUp = () => {
    if (isPanningRef.current) {
      isPanningRef.current = false;
      setIsPanning(false);
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
        applyViewportToDom();
      }
      commitViewportToReact();
    }

    if (draggingWaypoint) {
      setDraggingWaypoint(null);
    }

    if (draggingSymbol) {
      setDraggingSymbol(null);
    }

    if (draggingZone) {
      setDraggingZone(null);
    }

    if (resizingZone) {
      setResizingZone(null);
    }

    // Finalize redline markup drawing
    const finishedRedlineDraft = draftRedlineRef.current;
    if (finishedRedlineDraft) {
      const draft = finishedRedlineDraft;
      draftRedlineRef.current = null;
      setDraftRedline(null);
      if (
        currentTool === 'redline' &&
        canEditAnnotations &&
        isRedlineLargeEnough(redlineShape, draft.start, draft.current, draft.points)
      ) {
        const markup = makeRedlineMarkup(
          redlineShape,
          redlineShape === 'freehand' ? draft.points : [draft.start, draft.current],
          redlineColor
        );
        setPendingRedline({
          shape: markup.shape,
          points: markup.points,
          color: markup.color || redlineColor,
        });
        setRedlineNote('');
      }
    }

    // Finalize manual Location Zone drawing
    if (draftZone && onUpdateLocationGroups) {
      const minX = Math.min(draftZone.start.x, draftZone.current.x);
      const minY = Math.min(draftZone.start.y, draftZone.current.y);
      const width = Math.abs(draftZone.current.x - draftZone.start.x);
      const height = Math.abs(draftZone.current.y - draftZone.start.y);

      const finalWidth = Math.max(LOCATION_ZONE_MIN_WIDTH, width < 24 ? 360 : width);
      const finalHeight = Math.max(LOCATION_ZONE_MIN_HEIGHT, height < 24 ? 260 : height);

      // Infer default name from enclosed devices if they share a location, otherwise auto-number
      const candidateBounds = { x: minX, y: minY, width: finalWidth, height: finalHeight };
      const tempZone = createLocationGroup({
        name: `Location Zone ${locationGroups.length + 1}`,
        ...candidateBounds,
      });
      const enclosed = getEnclosedDevices(
        tempZone,
        devices,
        [...locationGroups, tempZone],
        wiredPortMap,
        euroblockMode
      );
      const sharedLocations = new Set(
        enclosed
          .map((d) => normalizeBaseLocation(d.location))
          .filter((l): l is string => Boolean(l))
      );
      const inferredName =
        sharedLocations.size === 1
          ? Array.from(sharedLocations)[0]
          : `Location Zone ${locationGroups.length + 1}`;
      const newZone = createLocationGroup({
        name: inferredName,
        ...candidateBounds,
      });

      onUpdateLocationGroups([...locationGroups, newZone]);
      onSelectElement('location', newZone.id);
      onSelectTool?.('select');
      setDraftZone(null);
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
            const layout = getLayoutForDevice(d);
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

    // Finalize device dragging (and auto-assign device.location when dropped into a Location Zone)
    if (pendingDeviceDrag) {
      setPendingDeviceDrag(null);
    }
    if (activeDraggingIds.length > 0) {
      if (showLocationZones && locationGroups.length > 0) {
        const draggedSet = new Set(activeDraggingIds);
        let didChangeLocation = false;
        const extraMap = new Map<string, Set<string>>();
        const assignedDevices = devices.map((d) => {
          if (!draggedSet.has(d.id)) return d;
          const zone = findBestEnclosingZone(
            d,
            locationGroups,
            wiredPortMap.get(d.id),
            euroblockMode
          );
          if (zone && zone.autoAssignOnDrop !== false) {
            if (!extraMap.has(zone.id)) extraMap.set(zone.id, new Set());
            extraMap.get(zone.id)!.add(d.id);
            const nextLoc = mergeLocationWithRackSuffix(zone.name, d.location);
            if (nextLoc !== d.location) {
              didChangeLocation = true;
              return { ...d, location: nextLoc };
            }
          }
          return d;
        });
        if (didChangeLocation) {
          onUpdateDevices(assignedDevices);
        }
        if (extraMap.size > 0 && onUpdateLocationGroups) {
          const expandedZones = expandZonesToFitDevices(
            locationGroups,
            didChangeLocation ? assignedDevices : devices,
            cables,
            euroblockMode,
            extraMap,
            sheetGeometry.safeBounds
          );
          if (expandedZones !== locationGroups) {
            onUpdateLocationGroups(expandedZones);
          }
        }
      }
      setDropTargetZoneId(null);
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

  // Global window pointer tracking so drags and panning finish cleanly if pointer leaves canvas
  const latestDragHandlersRef = useRef({
    move: handleMouseMove,
    up: handleMouseUp,
  });
  latestDragHandlersRef.current = {
    move: handleMouseMove,
    up: handleMouseUp,
  };

  const hasActiveWindowDrag =
    isPanning ||
    activeDraggingIds.length > 0 ||
    pendingDeviceDrag !== null ||
    selectionBox !== null ||
    draggingWaypoint !== null ||
    draggingSymbol !== null ||
    draftZone !== null ||
    draftRedline !== null ||
    draggingZone !== null ||
    resizingZone !== null;

  const shouldTrackWindowMouse =
    hasActiveWindowDrag || (currentTool === 'redline' && !isCommissionMode);

  useEffect(() => {
    if (!shouldTrackWindowMouse) return;
    const onWinMove = (ev: MouseEvent) => latestDragHandlersRef.current.move(ev);
    const onWinUp = () => latestDragHandlersRef.current.up();

    // Capture phase guarantees drags finish even when the pointer releases over
    // a device/port handler that stops mouseup propagation.
    window.addEventListener('mousemove', onWinMove, true);
    window.addEventListener('mouseup', onWinUp, true);
    window.addEventListener('blur', onWinUp, true);
    return () => {
      window.removeEventListener('mousemove', onWinMove, true);
      window.removeEventListener('mouseup', onWinUp, true);
      window.removeEventListener('blur', onWinUp, true);
    };
  }, [shouldTrackWindowMouse]);

  // Start dragging a device (supports dragging all selected devices together)
  const handleStartDeviceDrag = (deviceId: string, e: React.MouseEvent) => {
    if (e.button !== 0 || currentTool === 'pan' || e.altKey || isOptionHeld) {
      return;
    }

    e.stopPropagation();
    didJustDragDeviceRef.current = false;

    if (isCommissionMode) {
      onSelectElement('device', deviceId, false);
      return;
    }

    // If Shift/Cmd/Ctrl is pressed, toggle selection
    if (e.shiftKey || e.metaKey || e.ctrlKey) {
      onSelectElement('device', deviceId, true);
      return;
    }

    const coords = getCanvasCoords(e.clientX, e.clientY);
    let idsToDrag: string[] = [];

    if (selectedIds.has(deviceId)) {
      // Keep multi-selection active and prepare to drag all selected devices together
      idsToDrag = Array.from(selectedIds);
    } else {
      // Select only this single device and prepare to drag it
      onSelectElement('device', deviceId, false);
      idsToDrag = [deviceId];
    }

    const posMap = new Map<string, Point>();
    devices.forEach((d) => {
      if (idsToDrag.includes(d.id)) {
        posMap.set(d.id, { x: d.x, y: d.y });
      }
    });

    setPendingDeviceDrag({
      idsToDrag,
      startClient: { x: e.clientX, y: e.clientY },
      startCanvas: coords,
      initialPositions: posMap,
    });
  };

  // Start wiring from a port
  const handlePortMouseDown = (
    port: PortDefinition,
    isOutput: boolean,
    deviceId: string,
    e: React.MouseEvent
  ) => {
    if (e.button !== 0 || currentTool === 'pan' || e.altKey || isOptionHeld) {
      return;
    }

    e.stopPropagation();
    if (isCommissionMode) {
      onSelectElement('device', deviceId, false);
      return;
    }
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
    if (isCommissionMode) return;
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
      const resolved = resolveCableEndpoints({
        startDeviceId: wiringStart.deviceId,
        startPort: wiringStart.port,
        startIsOutputSide: wiringStart.isOutput,
        targetDeviceId: deviceId,
        targetPort: port,
        targetIsOutputSide: isOutput,
      });
      const fromDev = deviceById.get(resolved.fromDeviceId) || null;
      const toDev = deviceById.get(resolved.toDeviceId) || null;
      const previewTag = generateSmartCableTag(resolved.signalCategory, fromDev, toDev, cables);

      // Create hypothetical cable and validate
      const mockCable: CableConnection = {
        id: 'mock-preview',
        cableIdTag: previewTag,
        fromDeviceId: resolved.fromDeviceId,
        fromPortId: resolved.fromPortId,
        toDeviceId: resolved.toDeviceId,
        toPortId: resolved.toPortId,
        color: activeColorStandard[resolved.signalCategory] || '#EAB308',
        signalCategory: resolved.signalCategory,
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

    const resolved = resolveCableEndpoints({
      startDeviceId: wiringStart.deviceId,
      startPort: wiringStart.port,
      startIsOutputSide: wiringStart.isOutput,
      targetDeviceId,
      targetPort,
      targetIsOutputSide: isTargetOutput,
    });

    // Default color from standard
    const sigCategory = resolved.signalCategory;
    const defaultColor = activeColorStandard[sigCategory] || '#EAB308';

    // Generate smart Cable ID tag according to user AV standard (V100X, V200X, U100X, C100X, A100X, M100X)
    const fromDev = deviceById.get(resolved.fromDeviceId) || null;
    const toDev = deviceById.get(resolved.toDeviceId) || null;
    const tag = generateSmartCableTag(sigCategory, fromDev, toDev, cables);

    const newCable: CableConnection = {
      id: `cable-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      cableIdTag: tag,
      fromDeviceId: resolved.fromDeviceId,
      fromPortId: resolved.fromPortId,
      toDeviceId: resolved.toDeviceId,
      toPortId: resolved.toPortId,
      color: defaultColor,
      signalCategory: sigCategory,
      cableType: `${resolved.connectorType} Cable`,
      lineStyle: routingStyle,
      lengthMeters: 5.0,
      lengthUnit: cableLengthUnit,
    };

    onUpdateCables([...cables, newCable]);
    onSelectElement('cable', newCable.id);
    setWiringStart(null);
    setHoveredTargetPort(null);
    setWirePreviewValidation(null);
  };

  // Helper: place a symbol preset at a canvas point (snaps to nearest cable within 48px, or explicit cableId)
  const placeSymbolAtCanvasPoint = (
    preset: SymbolPreset,
    rawPoint: Point,
    explicitCableId?: string
  ) => {
    if (isCommissionMode || !onUpdateSymbols) return;
    let attachedCableId: string | null = null;
    let cablePositionT: number | undefined;
    let anchorPt: Point = rawPoint;

    if (explicitCableId) {
      const pts = cablePolylineMap.get(explicitCableId);
      if (pts && pts.length >= 2) {
        const proj = projectPointOntoPolyline(rawPoint, pts, 0.06);
        attachedCableId = explicitCableId;
        cablePositionT = proj.t;
        anchorPt = proj.point;
      } else {
        attachedCableId = explicitCableId;
        cablePositionT = 0.5;
      }
    } else {
      const near = findNearestCableForPoint(rawPoint, cablePolylineMap, 48);
      if (near) {
        attachedCableId = near.cableId;
        cablePositionT = near.projection.t;
        anchorPt = near.projection.point;
      }
    }

    const otherSheet = sheets.find((s) => s.id !== currentSheetId) || sheets[0];
    const newSym = createSymbolFromPreset(preset, {
      x: anchorPt.x,
      y: anchorPt.y,
      attachedCableId,
      cablePositionT,
      targetSheetNumber: otherSheet?.sheetNumber,
      targetSheetId: otherSheet && otherSheet.id !== currentSheetId ? otherSheet.id : undefined,
    });

    onUpdateSymbols([...symbols, newSym]);
    onSelectElement('symbol', newSym.id);
    setSymbolSnapPreview(null);
  };

  // Helper: quick-attach a symbol to a specific cable from Cable Inspector
  const handleQuickAttachSymbolToCable = (cableId: string, variant: CanvasSymbol['variant']) => {
    if (isCommissionMode || !onUpdateSymbols) return;
    const preset = getPresetByVariant(variant);
    const existingOnCable = symbols.filter((s) => s.attachedCableId === cableId).length;
    const staggeredT = Math.min(
      0.82,
      Math.max(0.18, 0.5 + (existingOnCable % 2 === 0 ? 1 : -1) * Math.ceil(existingOnCable / 2) * 0.14)
    );
    const otherSheet = sheets.find((s) => s.id !== currentSheetId) || sheets[0];
    const newSym = createSymbolFromPreset(preset, {
      x: 400,
      y: 200,
      attachedCableId: cableId,
      cablePositionT: staggeredT,
      targetSheetNumber: otherSheet?.sheetNumber,
      targetSheetId: otherSheet && otherSheet.id !== currentSheetId ? otherSheet.id : undefined,
    });
    onUpdateSymbols([...symbols, newSym]);
    onSelectElement('symbol', newSym.id);
  };

  // HTML5 Drag and Drop from Sidebar (Devices AND Cable Symbols)
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    if (isCommissionMode) {
      e.dataTransfer.dropEffect = 'none';
      return;
    }
    e.dataTransfer.dropEffect = 'copy';

    if (e.dataTransfer.types.includes('application/x-schemav-symbol') && containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      const cur = viewportRef.current;
      const rawX = (e.clientX - rect.left - cur.x) / cur.zoom;
      const rawY = (e.clientY - rect.top - cur.y) / cur.zoom;
      const near = findNearestCableForPoint({ x: rawX, y: rawY }, cablePolylineMap, 52);
      if (near) {
        setSymbolSnapPreview({
          cableId: near.cableId,
          point: near.projection.point,
          t: near.projection.t,
        });
      } else if (symbolSnapPreview) {
        setSymbolSnapPreview(null);
      }
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setSymbolSnapPreview(null);
    if (isCommissionMode) return;

    const symbolRaw = e.dataTransfer.getData('application/x-schemav-symbol');
    if (symbolRaw) {
      try {
        const preset: SymbolPreset = JSON.parse(symbolRaw);
        const rect = containerRef.current?.getBoundingClientRect();
        const cur = viewportRef.current;
        const rawX = rect ? (e.clientX - rect.left - cur.x) / cur.zoom : 300;
        const rawY = rect ? (e.clientY - rect.top - cur.y) / cur.zoom : 200;
        placeSymbolAtCanvasPoint(preset, { x: rawX, y: rawY });
      } catch (err) {
        console.error('Failed to drop symbol preset', err);
      }
      return;
    }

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

  // Selected cable, symbol, & location zone inspector properties
  const selectedCable = cables.find((c) => c.id === selectedCableId);
  const selectedSymbol = symbols.find((s) => s.id === selectedSymbolId);
  const selectedLocationGroup = locationGroups.find((g) => g.id === selectedLocationGroupId) || null;

  // Map each LocationGroup ID to its spatially enclosed devices
  const enclosedDevicesByZoneId = useMemo(() => {
    const map = new Map<string, PlacedDevice[]>();
    locationGroups.forEach((z) => map.set(z.id, []));
    if (locationGroups.length === 0) return map;

    for (const dev of devices) {
      const best = findBestEnclosingZone(
        dev,
        locationGroups,
        wiredPortMap.get(dev.id),
        euroblockMode
      );
      if (best) {
        const list = map.get(best.id);
        if (list) list.push(dev);
      }
    }
    return map;
  }, [locationGroups, devices, wiredPortMap, euroblockMode]);

  const memberCountByZoneId = useMemo(() => {
    const counts = new Map<string, number>();
    enclosedDevicesByZoneId.forEach((list, id) => counts.set(id, list.length));
    return counts;
  }, [enclosedDevicesByZoneId]);

  const draftZoneRect = useMemo(() => {
    if (!draftZone) return null;
    const x = Math.min(draftZone.start.x, draftZone.current.x);
    const y = Math.min(draftZone.start.y, draftZone.current.y);
    const width = Math.max(20, Math.abs(draftZone.current.x - draftZone.start.x));
    const height = Math.max(20, Math.abs(draftZone.current.y - draftZone.start.y));
    return { x, y, width, height };
  }, [draftZone]);

  const routingZones = useMemo(
    () =>
      showLocationZones
        ? locationGroups.map((z) => ({
            id: z.id,
            x: z.x,
            y: z.y,
            width: z.width,
            height: z.height,
            memberDeviceIds: (enclosedDevicesByZoneId.get(z.id) || []).map((d) => d.id),
          }))
        : [],
    [showLocationZones, locationGroups, enclosedDevicesByZoneId]
  );

  // Precompute orthogonal routes and vertical segments via shared two-pass routing engine
  const { cableRouteMap, allVerticalSegments, allRoutedSegments } = useMemo(
    () =>
      computeSheetCableRoutes(
        cables,
        obstacles,
        getPortCoordinates,
        getPortSide,
        routingZones,
        sheetGeometry.safeBounds
      ),
    [cables, devices, obstacles, wiredPortMap, euroblockMode, routingZones, sheetGeometry.safeBounds]
  );

  // Sampled polyline lookup for accurate symbol projection & dynamic cable tracking
  const cablePolylineMap = useMemo(() => {
    const map = new Map<string, Point[]>();
    cables.forEach((cable) => {
      const route = cableRouteMap.get(cable.id);
      if (route && route.points.length >= 2) {
        map.set(cable.id, getPolylineSamplePoints(cable, route.points));
        return;
      }
      // Also support cross-sheet stub lines so symbols can attach to off-page cables too
      const p1 = getPortCoordinates(cable.fromDeviceId, cable.fromPortId, true);
      const p2 = getPortCoordinates(cable.toDeviceId, cable.toPortId, false);
      if (p1 && !p2) {
        map.set(cable.id, [p1, { x: p1.x + 88, y: p1.y }]);
      } else if (!p1 && p2) {
        map.set(cable.id, [{ x: p2.x - 88, y: p2.y }, p2]);
      }
    });
    return map;
  }, [cables, cableRouteMap, devices]);

  // Precompute collision-free badge placements & attached-symbol geometries (shared with PDF export)
  const cableBadgePlacementMap = useMemo(
    () =>
      resolveSheetBadgePlacements({
        cables,
        cableRouteMap,
        allRoutedSegments,
        obstacles,
        zones: routingZones,
      }),
    [cables, cableRouteMap, allRoutedSegments, obstacles, routingZones]
  );

  const resolvedSymbolGeometryMap = useMemo(() => {
    const allBadges = Array.from(cableBadgePlacementMap.values()).flat();
    return resolveSheetSymbolGeometries(symbols, cables, cablePolylineMap, {
      badges: allBadges,
      routedSegments: allRoutedSegments,
      obstacles,
      zones: routingZones,
    });
  }, [symbols, cables, cablePolylineMap, cableBadgePlacementMap, allRoutedSegments, obstacles, routingZones]);

  const liveVp = viewportRef.current;
  const liveMajorGridStep = 100 * liveVp.zoom;
  const liveGridTile = computeGridTileOffset(liveVp.x, liveVp.y, liveVp.zoom);

  const resolvePinPosition = (pin: AnnotationPin): Point => {
    const targetType = getAnnotationTargetType(pin);
    let deviceWidth: number | undefined;
    if (targetType === 'device' && pin.targetId) {
      const device = devices.find((entry) => entry.id === pin.targetId);
      if (device) {
        deviceWidth = getDeviceLayout(device, {
          wiredPortIds: wiredPortMap.get(device.id),
          euroblockMode,
        }).deviceWidth;
      }
    }
    const cablePoint =
      targetType === 'cable' && pin.targetId
        ? cableRouteMap.get(pin.targetId)?.pathResult?.midPoint || null
        : null;
    return resolveAnnotationPosition(pin, { devices }, { deviceWidth, cablePoint });
  };

  return (
    <div
      ref={containerRef}
      data-testid="cad-canvas"
      data-pan-x={Math.round(liveVp.x)}
      data-pan-y={Math.round(liveVp.y)}
      data-zoom={liveVp.zoom}
      data-pan-locked={isPanLocked ? 'true' : 'false'}
      onMouseDownCapture={handleCanvasMouseDownCapture}
      onMouseDown={handleCanvasMouseDown}
      onMouseMove={hasActiveWindowDrag ? undefined : handleMouseMove}
      onMouseUp={hasActiveWindowDrag ? undefined : handleMouseUp}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
      onDragLeave={() => {
        if (symbolSnapPreview) setSymbolSnapPreview(null);
      }}
      className={`flex-1 relative overflow-hidden bg-slate-950 select-none ${
        isPanning
          ? 'cursor-grabbing'
          : isPanLocked
          ? 'cursor-grab'
          : currentTool === 'wire' ||
              currentTool === 'symbol' ||
              currentTool === 'zone' ||
              currentTool === 'redline'
          ? 'cursor-crosshair'
          : currentTool === 'annotate'
          ? 'cursor-cell'
          : 'cursor-default'
      }`}
    >
      {/* Precision CAD Dotted Grid Background (GPU-composited tile translation) */}
      <div
        ref={gridRef}
        id="cad-canvas-bg"
        className="absolute top-0 left-0 -right-[300px] -bottom-[300px] pointer-events-none will-change-transform"
        style={{
          backgroundImage: `
            radial-gradient(circle, rgba(148, 163, 184, 0.40) 1.5px, transparent 1.5px),
            radial-gradient(circle, rgba(148, 163, 184, 0.20) 1px, transparent 1px)
          `,
          backgroundSize: `${liveMajorGridStep}px ${liveMajorGridStep}px, ${20 * liveVp.zoom}px ${20 * liveVp.zoom}px`,
          transform: `translate3d(${liveGridTile.x - liveMajorGridStep}px, ${liveGridTile.y - liveMajorGridStep}px, 0)`,
        }}
      />

      {/* Main World Container with GPU-Composited Pan & Zoom Transform */}
      <div
        ref={worldRef}
        data-canvas-world="true"
        className="absolute origin-top-left z-10 will-change-transform"
        style={{
          transform: `translate3d(${liveVp.x}px, ${liveVp.y}px, 0) scale(${liveVp.zoom})`,
        }}
      >
        {/* Visual CAD Page Sheet Border (live-synced with active PDF page size at 100px/in = 1 major grid sq per inch) */}
        <div
          data-workspace-sheet="true"
          data-workspace-width-in={sheetGeometry.widthIn}
          data-workspace-height-in={sheetGeometry.heightIn}
          data-workspace-page-size={sheetGeometry.pageSize}
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            width: `${sheetGeometry.widthPx}px`,
            height: `${sheetGeometry.heightPx}px`,
            border: '2.5px solid rgba(148, 163, 184, 0.35)',
            boxShadow: '0 0 40px rgba(0, 0, 0, 0.8)',
            backgroundColor: 'rgba(11, 15, 25, 0.15)',
            pointerEvents: 'none',
          }}
          className="z-0"
        >
          {/* Top Inch Ruler (0" – sheet width) */}
          <div
            aria-hidden="true"
            className="pointer-events-none select-none font-mono"
            style={{
              position: 'absolute',
              top: '-28px',
              left: 0,
              width: `${sheetGeometry.widthPx}px`,
              height: '24px',
            }}
          >
            {Array.from({ length: sheetWidthInCeil + 1 }, (_, inch) => {
              const isMajor = inch === 0 || inch % 5 === 0 || inch === sheetWidthInCeil;
              return (
                <div
                  key={`rx-${inch}`}
                  style={{
                    position: 'absolute',
                    left: `${Math.min(inch * WORKSPACE_PX_PER_INCH, sheetGeometry.widthPx)}px`,
                    bottom: 0,
                    transform: 'translateX(-50%)',
                  }}
                  className="flex flex-col items-center"
                >
                  <span
                    className={`leading-none mb-1 whitespace-nowrap ${
                      isMajor
                        ? 'text-[15px] font-semibold text-slate-300/80'
                        : 'text-[11px] text-slate-500/55'
                    }`}
                  >
                    {inch}&quot;
                  </span>
                  <div
                    className={
                      isMajor ? 'w-[2px] h-2.5 bg-slate-400/70' : 'w-[1px] h-1.5 bg-slate-500/45'
                    }
                  />
                </div>
              );
            })}
          </div>

          {/* Left Inch Ruler (0" – sheet height) */}
          <div
            aria-hidden="true"
            className="pointer-events-none select-none font-mono"
            style={{
              position: 'absolute',
              top: 0,
              left: '-44px',
              width: '40px',
              height: `${sheetGeometry.heightPx}px`,
            }}
          >
            {Array.from({ length: sheetHeightInCeil + 1 }, (_, inch) => {
              const isMajor = inch === 0 || inch % 5 === 0 || inch === sheetHeightInCeil;
              return (
                <div
                  key={`ry-${inch}`}
                  style={{
                    position: 'absolute',
                    top: `${Math.min(inch * WORKSPACE_PX_PER_INCH, sheetGeometry.heightPx)}px`,
                    right: 0,
                    transform: 'translateY(-50%)',
                  }}
                  className="flex items-center gap-1"
                >
                  <span
                    className={`leading-none whitespace-nowrap ${
                      isMajor
                        ? 'text-[15px] font-semibold text-slate-300/80'
                        : 'text-[11px] text-slate-500/55'
                    }`}
                  >
                    {inch}&quot;
                  </span>
                  <div
                    className={
                      isMajor ? 'h-[2px] w-2.5 bg-slate-400/70' : 'h-[1px] w-1.5 bg-slate-500/45'
                    }
                  />
                </div>
              );
            })}
          </div>

          {/* Dashed PDF Printable Margin Guide */}
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              top: `${sheetGeometry.printMarginPx}px`,
              left: `${sheetGeometry.printMarginPx}px`,
              right: `${sheetGeometry.printMarginPx}px`,
              bottom: `${sheetGeometry.printMarginPx}px`,
              border: '1px dashed rgba(148, 163, 184, 0.22)',
              pointerEvents: 'none',
            }}
          />

          {/* Subtle PDF Title Block & Legend Reserved Band guide */}
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              left: `${sheetGeometry.printMarginPx}px`,
              right: `${sheetGeometry.printMarginPx}px`,
              bottom: `${sheetGeometry.printMarginPx + sheetGeometry.legendReserveBottomPx}px`,
              borderTop: '1px dashed rgba(56, 189, 248, 0.16)',
              pointerEvents: 'none',
            }}
          >
            <span className="absolute -top-3.5 left-1 font-mono text-[9px] uppercase tracking-wider text-sky-400/35 select-none">
              PDF Legend &amp; Title Block Clear Zone
            </span>
          </div>

          {/* Subtle watermarks/labels on the sheet borders */}
          <div className="absolute top-4 left-4 font-mono text-[11px] text-slate-400/55 uppercase tracking-widest select-none">
            {sheetGeometry.name} ({Math.round(sheetGeometry.widthIn * 100) / 100}&quot; × {Math.round(sheetGeometry.heightIn * 100) / 100}&quot;) · 1 Major Sq = 1&quot; · Origin (0&quot;, 0&quot;)
          </div>
          <div className="absolute top-4 right-4 font-mono text-[10px] text-slate-500/45 uppercase tracking-widest select-none">
            PDF Margin: {sheetGeometry.printMarginIn}&quot;
          </div>
          <div className="absolute bottom-4 left-4 font-mono text-[10px] text-slate-500/40 uppercase tracking-widest select-none">
            {Math.round(sheetGeometry.widthIn * 100) / 100}&quot;W × {Math.round(sheetGeometry.heightIn * 100) / 100}&quot;H Sheet ({sheetGeometry.widthPx} × {sheetGeometry.heightPx} px)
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

                <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                  {onOpenProjectMetadata && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onPress={onOpenProjectMetadata}
                      aria-label="Set Project Details and Revision History"
                      className="h-6 px-2 text-[10px] rounded-md border border-border gap-1 font-sans font-medium"
                    >
                      <FolderGit2 className="w-3 h-3 text-sky-400" />
                      <span>Edit Revs</span>
                    </Button>
                  )}
                  {onOpenSheetManager && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onPress={onOpenSheetManager}
                      aria-label="Manage Drawing Sheets"
                      className="h-6 px-2 text-[10px] rounded-md border border-border gap-1 font-sans font-medium"
                    >
                      <Layers className="w-3 h-3 text-sky-400" />
                      <span>Sheet</span>
                    </Button>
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
              <div className="mt-2 pt-1.5 border-t border-slate-800/80 flex items-center justify-between text-[9.5px] text-slate-400">
                <span className="uppercase tracking-wider">Sheet Size: {sheetGeometry.titleBlockLabel}</span>
                <span className="text-slate-500">1 sq = 1&quot; (100 px/in)</span>
              </div>
            </div>
          )}
        </div>

        {/* AVIXA Location Boundary Zones Layer (rendered behind cables and devices) */}
        {showLocationZones && (
          <LocationZoneLayer
            zones={locationGroups}
            memberCountByZoneId={memberCountByZoneId}
            selectedZoneId={selectedLocationGroupId}
            dropTargetZoneId={dropTargetZoneId}
            draftRect={draftZoneRect}
            isCommissionMode={isCommissionMode}
            isPanSurfaceLocked={isPanLocked}
            onSelectZone={(zoneId) => onSelectElement('location', zoneId)}
            onStartDragZone={handleStartDragLocationZone}
            onStartResizeZone={handleStartResizeLocationZone}
          />
        )}

        {/* SVG Plane for Cables, Wires, and Signal Waves */}
        <svg
          className="absolute inset-0 pointer-events-none overflow-visible"
          style={{ width: '6000px', height: '4500px', zIndex: 5 }}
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
            const commOverlay = isCommissionMode ? getCommissionCableOverlay(cable) : null;

            // Case 2: Outgoing Cross-Sheet Link (wire stub line)
            if (p1 && !p2) {
              const isSelected = selectedCableId === cable.id;
              const isTraced = tracedCableIds.has(cable.id);
              const cableColor = isTraced
                ? '#10b981'
                : commOverlay
                ? commOverlay.stroke
                : cable.color;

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
                    strokeDasharray={commOverlay?.dash}
                  />
                </g>
              );
            }

            // Case 3: Incoming Cross-Sheet Link (wire stub line)
            if (!p1 && p2) {
              const isSelected = selectedCableId === cable.id;
              const isTraced = tracedCableIds.has(cable.id);
              const cableColor = isTraced
                ? '#10b981'
                : commOverlay
                ? commOverlay.stroke
                : cable.color;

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
                    strokeDasharray={commOverlay?.dash}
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
            const cableIssues = issuesByCableId.get(cable.id) ?? EMPTY_VALIDATION_ISSUES;
            const hasError = cableIssues.some((i) => i.severity === 'error');

            const cablePathD =
              cable.lineStyle === 'orthogonal'
                ? buildPathWithJumpArcs(points, allVerticalSegments, cable.id)
                : pathResult.pathD;

            const cableColor = isTraced
              ? '#10b981'
              : commOverlay
              ? commOverlay.stroke
              : hasError
              ? '#ef4444'
              : cable.color;

            const baseStrokeWidth = isSelected
              ? '2.8'
              : commOverlay && (commOverlay.status === 'fault' || commOverlay.status === 'verified')
              ? '2.5'
              : '2';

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
                    strokeWidth={baseStrokeWidth}
                    strokeDasharray={commOverlay?.dash}
                  />
                  <line
                    x1={p2.x - 20}
                    y1={p2.y}
                    x2={p2.x}
                    y2={p2.y}
                    stroke={cableColor}
                    strokeWidth={baseStrokeWidth}
                    strokeDasharray={commOverlay?.dash}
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
                data-testid={`cable-line-${cable.id}`}
                data-commission-status={commOverlay ? commOverlay.status : undefined}
                className="pointer-events-auto cursor-pointer group"
                onClick={(e) => {
                  e.stopPropagation();
                  if (!isCommissionMode && currentTool === 'symbol' && containerRef.current) {
                    const rect = containerRef.current.getBoundingClientRect();
                    const cur = viewportRef.current;
                    const rawX = (e.clientX - rect.left - cur.x) / cur.zoom;
                    const rawY = (e.clientY - rect.top - cur.y) / cur.zoom;
                    placeSymbolAtCanvasPoint(activeSymbolPreset, { x: rawX, y: rawY }, cable.id);
                  } else {
                    onSelectElement('cable', cable.id);
                  }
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
                  strokeWidth={baseStrokeWidth}
                  strokeDasharray={commOverlay?.dash}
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
            const commOverlay = isCommissionMode ? getCommissionCableOverlay(cable) : null;

            // Case 2: Outgoing Cross-Sheet Link Badges
            if (p1 && !p2) {
              const destDev = allProjectDevicesById.get(cable.toDeviceId);
              const destSheet =
                sheetByDeviceId.get(cable.toDeviceId) ||
                (cable.toSheetId ? sheetsById.get(cable.toSheetId) : undefined);
              const destPort = destDev
                ? [...destDev.inputs, ...destDev.outputs].find((p) => p.id === cable.toPortId)
                : null;

              const isSelected = selectedCableId === cable.id;
              const isTraced = tracedCableIds.has(cable.id);
              const cableColor = isTraced
                ? '#10b981'
                : commOverlay
                ? commOverlay.stroke
                : cable.color;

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
              const statusW = commOverlay ? Math.max(44, commOverlay.label.length * 5.2 + 10) : 0;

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
                      strokeDasharray={commOverlay?.dash ? '3 2' : undefined}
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

                  {/* Explicit Commissioning Status Marker beside cross-sheet chevron */}
                  {commOverlay && (
                    <g
                      data-testid={`cable-status-marker-${cable.id}`}
                      transform={`translate(${chevX + chevWidth + 4}, ${p1.y})`}
                      className="cursor-pointer"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectElement('cable', cable.id);
                      }}
                    >
                      <rect
                        x="0"
                        y="-7.5"
                        width={statusW}
                        height="15"
                        rx="2.5"
                        fill={commOverlay.fill}
                        stroke={commOverlay.stroke}
                        strokeWidth="1.1"
                      />
                      <text
                        x={statusW / 2}
                        y="2.8"
                        textAnchor="middle"
                        fill={commOverlay.text}
                        fontSize="7"
                        fontFamily="monospace"
                        fontWeight="700"
                      >
                        {commOverlay.label}
                      </text>
                    </g>
                  )}
                </g>
              );
            }

            // Case 3: Incoming Cross-Sheet Link Badges
            if (!p1 && p2) {
              const srcDev = allProjectDevicesById.get(cable.fromDeviceId);
              const srcSheet =
                sheetByDeviceId.get(cable.fromDeviceId) ||
                (cable.fromSheetId ? sheetsById.get(cable.fromSheetId) : undefined);
              const srcPort = srcDev
                ? [...srcDev.inputs, ...srcDev.outputs].find((p) => p.id === cable.fromPortId)
                : null;

              const isSelected = selectedCableId === cable.id;
              const isTraced = tracedCableIds.has(cable.id);
              const cableColor = isTraced
                ? '#10b981'
                : commOverlay
                ? commOverlay.stroke
                : cable.color;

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
              const statusW = commOverlay ? Math.max(44, commOverlay.label.length * 5.2 + 10) : 0;

              return (
                <g key={`label-in-${cable.id}`} className="pointer-events-auto">
                  {/* Explicit Commissioning Status Marker left of incoming chevron */}
                  {commOverlay && (
                    <g
                      data-testid={`cable-status-marker-${cable.id}`}
                      transform={`translate(${chevX - statusW - 4}, ${p2.y})`}
                      className="cursor-pointer"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectElement('cable', cable.id);
                      }}
                    >
                      <rect
                        x="0"
                        y="-7.5"
                        width={statusW}
                        height="15"
                        rx="2.5"
                        fill={commOverlay.fill}
                        stroke={commOverlay.stroke}
                        strokeWidth="1.1"
                      />
                      <text
                        x={statusW / 2}
                        y="2.8"
                        textAnchor="middle"
                        fill={commOverlay.text}
                        fontSize="7"
                        fontFamily="monospace"
                        fontWeight="700"
                      >
                        {commOverlay.label}
                      </text>
                    </g>
                  )}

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
                      strokeDasharray={commOverlay?.dash ? '3 2' : undefined}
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

            const { pathResult, fromDirection, toDirection } = routeData;
            const isSelected = selectedCableId === cable.id;
            const isTraced = tracedCableIds.has(cable.id);
            const isBidirCable = isCableBidirectional(cable, devices);
            const cableIssues = issuesByCableId.get(cable.id) ?? EMPTY_VALIDATION_ISSUES;
            const hasError = cableIssues.some((i) => i.severity === 'error');
            const hasWarning = cableIssues.some((i) => i.severity === 'warning');

            const badgeWidth = getCableBadgeWidth(cable.cableIdTag);
            const cableColor = isTraced
              ? '#10b981'
              : commOverlay
              ? commOverlay.stroke
              : hasError
              ? '#ef4444'
              : cable.color;

            // Read shared collision-free badge placement(s) (100% parity with PDF export)
            const resolvedBadges = cableBadgePlacementMap.get(cable.id) || [];
            const singleBadge = resolvedBadges.find((b) => b.role === 'single');
            const srcBadge = resolvedBadges.find((b) => b.role === 'source');
            const dstBadge = resolvedBadges.find((b) => b.role === 'destination');
            const isShortCable = Boolean(singleBadge);

            const sourceBadgeX = srcBadge
              ? srcBadge.x
              : fromDirection === 'right'
              ? p1.x + 20
              : p1.x - 20 - badgeWidth;
            const destBadgeX = dstBadge
              ? dstBadge.x
              : toDirection === 'left'
              ? p2.x - 20 - badgeWidth
              : p2.x + 20;

            const statusMarkerW = commOverlay
              ? Math.max(46, commOverlay.label.length * 5.2 + 10)
              : 0;

            return (
              <g key={`labels-${cable.id}`} className="pointer-events-auto">
                {/* Cable Tag Label Badge(s) */}
                {isShortCable && singleBadge ? (
                  /* Single Centered Badge for Short Runs / Tight S-Patterns */
                  <g
                    transform={`translate(${singleBadge.x - (commOverlay ? (statusMarkerW + 3) / 2 : 0)}, ${singleBadge.y})`}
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
                      strokeDasharray={commOverlay?.dash ? '3 2' : undefined}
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
                    {commOverlay && (
                      <g
                        data-testid={`cable-status-marker-${cable.id}`}
                        transform={`translate(${badgeWidth + 3}, 0)`}
                      >
                        <rect
                          x="0"
                          y="-8"
                          width={statusMarkerW}
                          height="16"
                          rx="2.5"
                          fill={commOverlay.fill}
                          stroke={commOverlay.stroke}
                          strokeWidth="1.2"
                        />
                        <text
                          x={statusMarkerW / 2}
                          y="3"
                          textAnchor="middle"
                          fill={commOverlay.text}
                          fontSize="7"
                          fontFamily="monospace"
                          fontWeight="700"
                        >
                          {commOverlay.label}
                        </text>
                      </g>
                    )}
                  </g>
                ) : (
                  <>
                    {/* Cable Tag Label Badge at SOURCE / OUT PORT */}
                    <g
                      transform={`translate(${sourceBadgeX}, ${p1.y})`}
                      className="cursor-pointer"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectElement('cable', cable.id);
                      }}
                    >
                      <title>{isBidirCable ? `${cable.cableIdTag} · Bidirectional I/O Link` : cable.cableIdTag}</title>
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
                        strokeDasharray={commOverlay?.dash ? '3 2' : undefined}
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
                      transform={`translate(${destBadgeX}, ${p2.y})`}
                      className="cursor-pointer"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectElement('cable', cable.id);
                      }}
                    >
                      <title>{isBidirCable ? `${cable.cableIdTag} · Bidirectional I/O Link` : cable.cableIdTag}</title>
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
                        strokeDasharray={commOverlay?.dash ? '3 2' : undefined}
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

                    {/* Explicit Midpoint Commissioning Status Marker (text + icon, never color-only) */}
                    {commOverlay && (() => {
                      const rawX = pathResult.midPoint.x - statusMarkerW / 2;
                      const rawY = pathResult.midPoint.y;
                      const sLeft = rawX - 2;
                      const sRight = rawX + statusMarkerW + 2;
                      const sTop = rawY - 9;
                      const sBottom = rawY + 9;
                      const overlapsSrc =
                        sRight > sourceBadgeX - 2 &&
                        sLeft < sourceBadgeX + badgeWidth + 2 &&
                        sBottom > p1.y - 11 &&
                        sTop < p1.y + 11;
                      const overlapsDst =
                        sRight > destBadgeX - 2 &&
                        sLeft < destBadgeX + badgeWidth + 2 &&
                        sBottom > p2.y - 11 &&
                        sTop < p2.y + 11;
                      const markerY = overlapsSrc || overlapsDst ? rawY + 18 : rawY;
                      return (
                        <g
                          data-testid={`cable-status-marker-${cable.id}`}
                          transform={`translate(${rawX}, ${markerY})`}
                          className="cursor-pointer"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectElement('cable', cable.id);
                          }}
                        >
                          <rect
                            x="0"
                            y="-8"
                            width={statusMarkerW}
                            height="16"
                            rx="2.5"
                            fill={commOverlay.fill}
                            stroke={isSelected ? '#38bdf8' : commOverlay.stroke}
                            strokeWidth={isSelected ? '1.6' : '1.2'}
                          />
                          <text
                            x={statusMarkerW / 2}
                            y="3"
                            textAnchor="middle"
                            fill={commOverlay.text}
                            fontSize="7"
                            fontFamily="monospace"
                            fontWeight="700"
                          >
                            {commOverlay.label}
                          </text>
                        </g>
                      );
                    })()}
                  </>
                )}

                {/* Manual Cable Bend Waypoint Nodes (Design Mode Only) */}
                {isSelected && !isCommissionMode && (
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
                      singleBadge
                        ? singleBadge.x + singleBadge.width
                        : p1
                        ? sourceBadgeX + badgeWidth
                        : pathResult.midPoint.x
                    }, ${
                      singleBadge
                        ? singleBadge.y - 10
                        : p1
                        ? p1.y - 10
                        : pathResult.midPoint.y - 14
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

                const previewFromDir: 'left' | 'right' = wiringStart.isOutput ? 'right' : 'left';
                const previewToDir: 'left' | 'right' = hoveredTargetPort
                  ? hoveredTargetPort.isOutput
                    ? 'right'
                    : 'left'
                  : p2.x >= wiringStart.startPoint.x
                  ? 'left'
                  : 'right';

                const pathResult =
                  routingStyle === 'orthogonal'
                    ? generateSmartOrthogonalPath(wiringStart.startPoint, p2, {
                        obstacles,
                        fromDeviceId: wiringStart.deviceId,
                        toDeviceId: hoveredTargetPort?.deviceId,
                        signalCategory: wiringStart.port.signalCategory,
                        radius: 0,
                        fromDirection: previewFromDir,
                        toDirection: previewToDir,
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
            const draggedDev = deviceById.get(activeDraggingIds[0]);
            if (!draggedDev) return null;
            const dLay = getLayoutForDevice(draggedDev);

            return (
              <g className="pointer-events-none">
                {devices
                  .filter((other) => other.id !== draggedDev.id)
                  .map((other) => {
                    const otherLay = getLayoutForDevice(other);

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

          {/* Layer 3: Cable-Attached & Canvas Text Boxes, AVIXA Symbols, and Page References */}
          {symbols.map((sym) => {
            const geom =
              resolvedSymbolGeometryMap.get(sym.id) ||
              resolveSymbolWorldPosition(sym, cables, cablePolylineMap);
            const targetSheet = sym.targetSheetId
              ? sheetsById.get(sym.targetSheetId)
              : undefined;
            const isSelected = selectedSymbolId === sym.id;

            return (
              <CableSymbolSvg
                key={sym.id}
                symbol={sym}
                geometry={geom}
                isSelected={isSelected}
                targetSheetNumber={targetSheet?.sheetNumber}
                onSelect={(e) => {
                  e.stopPropagation();
                  if (!isCommissionMode) {
                    onSelectElement('symbol', sym.id);
                  }
                }}
                onStartDragBody={(e) => {
                  if (isCommissionMode || e.button !== 0 || isPanLocked || e.altKey) return;
                  e.stopPropagation();
                  onSelectElement('symbol', sym.id);
                  const rect = containerRef.current?.getBoundingClientRect();
                  const cur = viewportRef.current;
                  const rawX = rect ? (e.clientX - rect.left - cur.x) / cur.zoom : 0;
                  const rawY = rect ? (e.clientY - rect.top - cur.y) / cur.zoom : 0;
                  setDraggingSymbol({
                    id: sym.id,
                    mode: 'body',
                    startRawMouse: { x: rawX, y: rawY },
                    initialOffset: { x: sym.offsetX ?? 0, y: sym.offsetY ?? 0 },
                    initialWorld: { x: sym.x, y: sym.y },
                  });
                }}
                onStartDragAnchor={(e) => {
                  if (isCommissionMode || e.button !== 0 || isPanLocked || e.altKey) return;
                  e.stopPropagation();
                  onSelectElement('symbol', sym.id);
                  const rect = containerRef.current?.getBoundingClientRect();
                  const cur = viewportRef.current;
                  const rawX = rect ? (e.clientX - rect.left - cur.x) / cur.zoom : 0;
                  const rawY = rect ? (e.clientY - rect.top - cur.y) / cur.zoom : 0;
                  setDraggingSymbol({
                    id: sym.id,
                    mode: 'anchor',
                    startRawMouse: { x: rawX, y: rawY },
                    initialOffset: { x: sym.offsetX ?? 0, y: sym.offsetY ?? 0 },
                    initialWorld: { x: sym.x, y: sym.y },
                  });
                }}
                onNavigateTargetSheet={onNavigateToSheet}
              />
            );
          })}

          {/* Live Cable Snap Preview Ring while Dragging or Stamping a Symbol */}
          {symbolSnapPreview && (
            <g
              transform={`translate(${symbolSnapPreview.point.x}, ${symbolSnapPreview.point.y})`}
              className="pointer-events-none"
            >
              <circle
                cx="0"
                cy="0"
                r="11"
                fill="#38bdf8"
                fillOpacity="0.18"
                stroke="#38bdf8"
                strokeWidth="1.8"
                strokeDasharray="3, 2"
              />
              <circle cx="0" cy="0" r="3.2" fill="#38bdf8" />
            </g>
          )}
        </svg>

        {/* Render Placed Hardware Devices */}
        {devices.map((device) => {
          const isSelected = selectedIds.has(device.id);
          const isTraced = tracedDeviceIds.has(device.id);
          const deviceIssues = issuesByDeviceId.get(device.id) ?? EMPTY_VALIDATION_ISSUES;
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
              workspaceMode={workspaceMode}
              wiredPortIds={wiredPortMap.get(device.id)}
              euroblockMode={euroblockMode}
              onTogglePortExpand={(portId, isOutput) => {
                if (isCommissionMode) return;
                const devWired = wiredPortMap.get(device.id);
                onUpdateDevices(
                  devices.map((d) => {
                    if (d.id !== device.id) return d;
                    const toggleList = (list: PortDefinition[]) =>
                      list.map((p) => {
                        if (p.id !== portId) return p;
                        const currentlyExpanded = shouldExpandEuroblock(
                          p,
                          Boolean(devWired?.has(p.id)),
                          euroblockMode
                        );
                        return { ...p, isExpanded: !currentlyExpanded };
                      });
                    return isOutput
                      ? { ...d, outputs: toggleList(d.outputs) }
                      : { ...d, inputs: toggleList(d.inputs) };
                  })
                );
              }}
              onEditPortPinout={
                isCommissionMode
                  ? undefined
                  : (port, isOutput) => {
                      setEditingEuroblockPort({
                        deviceId: device.id,
                        deviceTag: device.deviceTag || device.customName || device.model,
                        port: {
                          ...port,
                          euroblockPins: port.euroblockPins
                            ? port.euroblockPins.map((p) => ({ ...p }))
                            : undefined,
                        },
                        isOutput,
                      });
                    }
              }
              isSelected={isSelected}
              isTraced={isTraced}
              hasErrors={hasErrors}
              isSimulating={isSimulatingSignal}
              isWiringActive={!isCommissionMode && Boolean(wiringStart)}
              validTargetPortIds={validTargetPortIds}
              isAnyPortHovered={Boolean(hoveredTargetPort)}
              is70vOverloaded={Boolean(speakerZone?.isOverloaded)}
              amp70vLoadSummary={!isSpeaker && amp70vSummary.length > 0 ? amp70vSummary : undefined}
              recommendedTapWatts={speakerZone?.recommendedSmartTapWatts}
              onOpenSmartTap={isCommissionMode ? undefined : onOpenSmartTap}
              onSelect={(e) => {
                if (isPanLocked || e.altKey) {
                  return;
                }
                e.stopPropagation();
                if (didJustDragDeviceRef.current) {
                  didJustDragDeviceRef.current = false;
                  return;
                }
                onSelectElement(
                  'device',
                  device.id,
                  isCommissionMode ? false : e.shiftKey || e.metaKey || e.ctrlKey
                );
              }}
              onStartDrag={(e) => handleStartDeviceDrag(device.id, e)}
              onPortMouseDown={(port, isOutput, e) => {
                if (isCommissionMode) {
                  e.stopPropagation();
                  onSelectElement('device', device.id, false);
                  return;
                }
                if (wiringStart) {
                  handleCompleteWire(port, isOutput, device.id);
                } else {
                  handlePortMouseDown(port, isOutput, device.id, e);
                }
              }}
              onPortMouseUp={(port, isOutput, e) => {
                if (isCommissionMode) return;
                handlePortMouseUp(port, isOutput, device.id, e);
              }}
              onPortMouseEnter={(port, isOutput) => {
                if (isCommissionMode) return;
                handlePortMouseEnter(port, isOutput, device.id);
              }}
              onPortMouseLeave={handlePortMouseLeave}
              highlightedPortId={
                searchPortFocus?.deviceId === device.id ? searchPortFocus.portId : undefined
              }
              hoveredPortId={
                !isCommissionMode && hoveredTargetPort?.deviceId === device.id
                  ? hoveredTargetPort.port.id
                  : null
              }
              onDelete={() => {
                if (isCommissionMode) return;
                onUpdateDevices(devices.filter((d) => d.id !== device.id));
                onUpdateCables(
                  cables.filter(
                    (c) => c.fromDeviceId !== device.id && c.toDeviceId !== device.id
                  )
                );
                onSelectElement(null, null);
              }}
              onEdit={() => {
                if (isCommissionMode) return;
                setSelectedPropEuroblockKey(null);
                setEditingDevice(device);
              }}
              onTraceSignal={() => {
                onSelectTool?.('tracer');
                onSelectElement('device', device.id);
              }}
              onCrossSheetLink={
                isCommissionMode
                  ? undefined
                  : (port, isOutput) => {
                      setCrossSheetModal({
                        isOpen: true,
                        sourceDeviceId: device.id,
                        sourcePort: port,
                        isOutput,
                      });
                    }
              }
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

        {/* Redline markup drawn directly on the sheet (under annotation pins) */}
        <svg
          className="pointer-events-none absolute left-0 top-0 z-20 overflow-visible"
          width={sheetGeometry.widthPx}
          height={sheetGeometry.heightPx}
          viewBox={`0 0 ${sheetGeometry.widthPx} ${sheetGeometry.heightPx}`}
          aria-hidden="true"
        >
          {annotations.map((pin) =>
            getAnnotationKind(pin) === 'redline' && pin.redline ? (
              <RedlineShapeSvg key={`redline-${pin.id}`} redline={pin.redline} />
            ) : null
          )}
          {draftRedline && currentTool === 'redline' && (
            <RedlineShapeSvg
              redline={makeRedlineMarkup(
                redlineShape,
                redlineShape === 'freehand'
                  ? [...draftRedline.points, draftRedline.current]
                  : [draftRedline.start, draftRedline.current],
                redlineColor
              )}
              preview
            />
          )}
        </svg>

        {/* Render Review Annotation Pins (comments and redline markers) */}
        {annotations.map((pin, idx) => {
          const position = resolvePinPosition(pin);
          const isRedline = getAnnotationKind(pin) === 'redline';
          const targetType = getAnnotationTargetType(pin);
          const targetLabel = getAnnotationTargetLabel(pin);
          const pinBadgeClass =
            pin.status === 'approved'
              ? 'bg-emerald-600 ring-2 ring-emerald-400'
              : pin.status === 'resolved'
              ? 'bg-sky-600 ring-2 ring-sky-400'
              : isRedline
              ? 'bg-rose-600 ring-2 ring-rose-400'
              : 'bg-amber-600 ring-2 ring-amber-400';
          return (
            <div
              key={pin.id}
              data-annotation-pin={pin.id}
              style={{ transform: `translate(${position.x}px, ${position.y}px)` }}
              className="absolute z-25 group"
            >
              <div
                className={`w-6 h-6 flex items-center justify-center font-bold text-[10px] text-white shadow-lg cursor-pointer ${pinBadgeClass} ${
                  isRedline ? 'rounded-md' : 'rounded-full'
                }`}
              >
                {idx + 1}
              </div>

              {/* Hover Tooltip Card */}
              <Surface className="hidden group-hover:block absolute left-7 top-0 w-72 bg-surface/95 border border-border rounded-lg p-2.5 shadow-xl text-xs z-30 backdrop-blur-md">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="font-semibold text-foreground truncate">{pin.author}</span>
                  <span className="text-[10px] text-muted shrink-0">{pin.createdAt}</span>
                </div>
                {(isRedline || targetType !== 'sheet') && (
                  <div className="flex flex-wrap gap-1 mb-1.5">
                    {isRedline && pin.redline && (
                      <Chip
                        size="sm"
                        variant="soft"
                        color="danger"
                        className="font-mono text-[10px] h-5"
                      >
                        Redline · {getRedlineShapeLabel(pin.redline.shape)}
                      </Chip>
                    )}
                    {targetType !== 'sheet' && (
                      <Chip
                        size="sm"
                        variant="soft"
                        color="accent"
                        className="font-mono text-[10px] h-5"
                      >
                        {targetType === 'device' ? 'Device' : 'Cable'} · {targetLabel}
                      </Chip>
                    )}
                  </div>
                )}
                <p className="text-muted text-[11px] mb-2 break-words">{pin.comment}</p>
                {pin.replies && pin.replies.length > 0 && (
                  <p className="text-[10px] text-muted mb-2 truncate">
                    {pin.replies.length} repl{pin.replies.length === 1 ? 'y' : 'ies'} ·{' '}
                    {pin.replies[pin.replies.length - 1].author}:{' '}
                    {pin.replies[pin.replies.length - 1].comment}
                  </p>
                )}
                <div className="flex items-center justify-between gap-2 text-[10px]">
                  <Chip
                    size="sm"
                    variant="soft"
                    color={
                      pin.status === 'approved'
                        ? 'success'
                        : pin.status === 'resolved'
                        ? 'accent'
                        : 'warning'
                    }
                    className="capitalize font-mono text-[10px] h-5"
                  >
                    {pin.status}
                  </Chip>
                  {canEditAnnotations && (
                    <div className="flex items-center gap-1">
                      {pin.status === 'open' && (
                        <Button
                          size="sm"
                          variant="secondary"
                          onPress={() => {
                            onUpdateAnnotations(
                              annotations.map((entry) =>
                                entry.id === pin.id
                                  ? applyAnnotationStatus(entry, 'resolved', annotationAuthor)
                                  : entry
                              )
                            );
                          }}
                          className="h-6 px-2 text-[10px]"
                        >
                          Resolve
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="danger-soft"
                        onPress={() => {
                          onUpdateAnnotations(annotations.filter((a) => a.id !== pin.id));
                        }}
                        className="h-6 px-2 text-[10px]"
                      >
                        Delete
                      </Button>
                    </div>
                  )}
                </div>
              </Surface>
            </div>
          );
        })}
      </div>

      {/* Pan Surface Shield: sits above canvas world (z-10) and below floating HUDs (z-30+)
          so Pan mode and Option+drag block all accidental selection, hover, dragging, and wiring */}
      {isPanLocked && (
        <div
          data-testid="canvas-pan-shield"
          className={`absolute inset-0 z-20 ${isPanning ? 'cursor-grabbing' : 'cursor-grab'}`}
        />
      )}

      {/* Floating Real-Time Wire Compatibility HUD during Connection */}
      {wiringStart && hoveredTargetPort && (
        <Surface data-canvas-hud="true" className="absolute bottom-5 left-1/2 -translate-x-1/2 bg-surface/95 border border-border rounded-xl px-4 py-2.5 shadow-2xl z-40 text-xs flex items-center gap-3 select-none backdrop-blur-md">
          {wirePreviewValidation && wirePreviewValidation.length > 0 ? (
            wirePreviewValidation[0].severity === 'error' ? (
              <div className="flex items-center gap-2 text-rose-400">
                <XCircle className="w-4 h-4 shrink-0" />
                <div>
                  <div className="font-semibold">{wirePreviewValidation[0].title}</div>
                  <div className="text-[11px] text-muted">
                    {wirePreviewValidation[0].recommendation}
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2 text-amber-400">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <div>
                  <div className="font-semibold">{wirePreviewValidation[0].title}</div>
                  <div className="text-[11px] text-muted">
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
                <div className="text-[11px] text-muted">
                  {wiringStart.port.signalCategory} ({wiringStart.port.connectorType}) →{' '}
                  {hoveredTargetPort.port.connectorType}
                </div>
              </div>
            </div>
          )}

          <Separator orientation="vertical" className="h-5" />
          <span className="text-[10px] text-muted whitespace-nowrap">
            Click to drop cable
          </span>
          <Button
            size="sm"
            variant="primary"
            onPress={() => {
              setCrossSheetModal({
                isOpen: true,
                sourceDeviceId: wiringStart.deviceId,
                sourcePort: wiringStart.port,
                isOutput: wiringStart.isOutput,
              });
              setWiringStart(null);
            }}
            className="h-7 px-2.5 text-[11px] shrink-0"
          >
            <Link2 className="w-3 h-3" />
            Link to Other Sheet
          </Button>
        </Surface>
      )}

      {/* Floating Bottom Wire Helper when Dragging in Open Canvas */}
      {wiringStart && !hoveredTargetPort && (
        <Surface data-canvas-hud="true" className="absolute bottom-6 left-1/2 -translate-x-1/2 bg-surface/95 border border-accent/50 px-4 py-2 rounded-xl shadow-2xl flex items-center gap-3 z-40 backdrop-blur-md text-xs select-none">
          <div className="flex items-center gap-2 text-sky-300">
            <Zap className="w-4 h-4 text-sky-400 animate-pulse" />
            <span>
              Wiring from <strong>{wiringStart.port.name}</strong> ({wiringStart.port.connectorType})
            </span>
          </div>
          <Separator orientation="vertical" className="h-4" />
          <Button
            size="sm"
            variant="primary"
            onPress={() => {
              setCrossSheetModal({
                isOpen: true,
                sourceDeviceId: wiringStart.deviceId,
                sourcePort: wiringStart.port,
                isOutput: wiringStart.isOutput,
              });
              setWiringStart(null);
            }}
            className="h-7 px-2.5 text-xs"
          >
            <Link2 className="w-3.5 h-3.5" />
            Connect to Another Sheet...
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onPress={() => setWiringStart(null)}
            className="h-7 px-2 text-[11px] text-muted"
          >
            Cancel
          </Button>
        </Surface>
      )}

      {/* Floating Bottom Symbol Stamp Bar when Symbol Tool (S) is active */}
      {currentTool === 'symbol' && !wiringStart && (
        <Surface
          data-testid="symbol-stamp-hud"
          data-canvas-hud="true"
          className="absolute bottom-5 left-1/2 -translate-x-1/2 bg-surface/95 border border-accent/50 px-3 py-2 rounded-xl shadow-2xl flex items-center gap-2 z-40 backdrop-blur-md text-xs select-none max-w-[92%]"
        >
          <div className="flex items-center gap-1.5 text-sky-300 shrink-0">
            <Shapes className="w-3.5 h-3.5 text-sky-400" />
            <span className="font-medium whitespace-nowrap">Click any cable to attach:</span>
          </div>
          <Separator orientation="vertical" className="h-4" />
          <div className="flex items-center gap-1 overflow-x-auto">
            {[
              'textbox-callout',
              'textbox-inline',
              'avixa-conduit-callout',
              'avixa-signal-flag',
              'avixa-shield-ground',
              'avixa-wall-plate',
              'page-ref-out',
              'page-ref-detail',
            ].map((variant) => {
              const preset = getPresetByVariant(variant as CanvasSymbol['variant']);
              const isActive = activeSymbolPreset.variant === preset.variant;
              return (
                <Button
                  key={preset.id}
                  size="sm"
                  variant={isActive ? 'primary' : 'secondary'}
                  onPress={() => onChangeActiveSymbolPreset?.(preset)}
                  className="h-6 px-2 text-[10px] rounded-md whitespace-nowrap shrink-0"
                >
                  {preset.shortName}
                </Button>
              );
            })}
          </div>
          <Separator orientation="vertical" className="h-4" />
          <Button
            size="sm"
            variant="ghost"
            onPress={() => onSelectTool?.('select')}
            className="h-6 px-2 text-[10px] text-muted shrink-0"
          >
            Done
          </Button>
        </Surface>
      )}

      {/* Floating Bottom Location Zone HUD when Zone Tool (Z) is active */}
      {!isCommissionMode && currentTool === 'zone' && !wiringStart && (
        <Surface
          data-testid="location-zone-tool-hud"
          data-canvas-hud="true"
          className="absolute bottom-5 left-1/2 -translate-x-1/2 bg-surface/95 border border-accent/50 px-3 py-2 rounded-xl shadow-2xl flex items-center gap-2 z-40 backdrop-blur-md text-xs select-none max-w-[92%]"
        >
          <div className="flex items-center gap-1.5 text-sky-300 shrink-0">
            <BoxSelect className="w-3.5 h-3.5 text-sky-400" />
            <span className="font-medium whitespace-nowrap">
              Drag on canvas to draw an AVIXA Location Zone
            </span>
          </div>
          {onGenerateLocationZones && (
            <>
              <Separator orientation="vertical" className="h-4" />
              <Button
                size="sm"
                variant="secondary"
                onPress={onGenerateLocationZones}
                className="h-6 px-2.5 text-[10.5px] rounded-md gap-1 whitespace-nowrap shrink-0"
              >
                <MapPin className="w-3 h-3 text-sky-400" />
                <span>Generate from Locations</span>
              </Button>
            </>
          )}
          {onArrangeByLocation && (
            <Button
              size="sm"
              variant="secondary"
              onPress={onArrangeByLocation}
              className="h-6 px-2.5 text-[10.5px] rounded-md gap-1 whitespace-nowrap shrink-0"
            >
              <Layers className="w-3 h-3 text-sky-400" />
              <span>Arrange by Location</span>
            </Button>
          )}
          <Separator orientation="vertical" className="h-4" />
          <Button
            size="sm"
            variant="ghost"
            onPress={() => onSelectTool?.('select')}
            className="h-6 px-2 text-[10px] text-muted shrink-0"
          >
            Done
          </Button>
        </Surface>
      )}

      {/* Floating Bottom Redline Tool HUD when Redline Tool (R) is active */}
      {!isCommissionMode && currentTool === 'redline' && !wiringStart && (
        <Surface
          data-testid="redline-tool-hud"
          data-canvas-hud="true"
          className="absolute bottom-5 left-1/2 -translate-x-1/2 bg-surface/95 border border-rose-500/40 px-3 py-2 rounded-xl shadow-2xl flex items-center gap-2 z-40 backdrop-blur-md text-xs select-none max-w-[94%] overflow-x-auto"
        >
          <div className="flex items-center gap-1.5 text-rose-300 shrink-0">
            <Highlighter className="w-3.5 h-3.5 text-rose-400" />
            <span className="font-medium whitespace-nowrap">Drag on canvas to draw a redline</span>
          </div>
          <Separator orientation="vertical" className="h-4" />
          <div className="flex items-center gap-1 shrink-0">
            {(['rectangle', 'arrow', 'freehand'] as RedlineShape[]).map((shape) => (
              <Button
                key={shape}
                size="sm"
                variant={redlineShape === shape ? 'primary' : 'secondary'}
                aria-label={`Redline shape ${getRedlineShapeLabel(shape)}`}
                aria-pressed={redlineShape === shape}
                onPress={() => setRedlineShape(shape)}
                className="h-6 px-2 text-[10px] rounded-md whitespace-nowrap shrink-0"
              >
                {getRedlineShapeLabel(shape)}
              </Button>
            ))}
          </div>
          <Separator orientation="vertical" className="h-4" />
          <div className="flex items-center gap-1.5 shrink-0">
            {REDLINE_COLORS.map((color) => (
              <button
                key={color}
                type="button"
                aria-label={`Redline color ${color}`}
                aria-pressed={redlineColor === color}
                title={`Redline color ${color}`}
                onClick={() => setRedlineColor(color)}
                className={`h-4 w-4 rounded-full border transition-transform cursor-pointer ${
                  redlineColor === color ? 'ring-2 ring-white/80 scale-110 border-white' : 'border-white/40'
                }`}
                style={{ backgroundColor: color }}
              />
            ))}
          </div>
          <Separator orientation="vertical" className="h-4" />
          <Button
            size="sm"
            variant="ghost"
            onPress={() => onSelectTool?.('select')}
            className="h-6 px-2 text-[10px] text-muted shrink-0"
          >
            Done
          </Button>
        </Surface>
      )}

      {/* Floating Multi-Device Selection Action Bar (Design mode only) */}
      {!isCommissionMode && selectedIds.size > 1 && (
        <Surface data-canvas-hud="true" className="absolute top-4 left-1/2 -translate-x-1/2 bg-surface/95 border border-border px-3 py-1.5 rounded-xl shadow-2xl flex items-center gap-2 z-40 backdrop-blur-md text-xs select-none">
          <Chip size="sm" variant="soft" color="accent" className="font-semibold text-xs h-6">
            <Layers className="w-3.5 h-3.5 mr-1" />
            {selectedIds.size} devices selected
          </Chip>
          <Separator orientation="vertical" className="h-4" />
          <Button
            size="sm"
            variant="ghost"
            onPress={() => {
              const selectedDevs = devices.filter((d) => selectedIds.has(d.id));
              if (selectedDevs.length === 0) return;
              const minX = Math.min(...selectedDevs.map((d) => d.x));
              const snapX = Math.round(minX / 20) * 20;
              onUpdateDevices(
                devices.map((d) => (selectedIds.has(d.id) ? { ...d, x: snapX } : d))
              );
            }}
            className="h-7 px-2 text-xs whitespace-nowrap"
          >
            <AlignLeft className="w-3.5 h-3.5" /> Align Left
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onPress={() => {
              const selectedDevs = devices.filter((d) => selectedIds.has(d.id));
              if (selectedDevs.length === 0) return;
              const minY = Math.min(...selectedDevs.map((d) => d.y));
              const snapY = Math.round(minY / 20) * 20;
              onUpdateDevices(
                devices.map((d) => (selectedIds.has(d.id) ? { ...d, y: snapY } : d))
              );
            }}
            className="h-7 px-2 text-xs whitespace-nowrap"
          >
            <AlignStartVertical className="w-3.5 h-3.5" /> Align Top
          </Button>
          {onUpdateLocationGroups && (
            <Button
              size="sm"
              variant="secondary"
              onPress={() => {
                const selectedDevs = devices.filter((d) => selectedIds.has(d.id));
                const bounds = computeBoundingRectForDevices(
                  selectedDevs,
                  wiredPortMap,
                  euroblockMode
                );
                if (!bounds) return;
                const commonLocs = new Set(
                  selectedDevs
                    .map((d) => normalizeBaseLocation(d.location))
                    .filter((l): l is string => Boolean(l))
                );
                const zoneName =
                  commonLocs.size === 1
                    ? Array.from(commonLocs)[0]
                    : `Location Zone ${locationGroups.length + 1}`;
                const newZone = createLocationGroup({
                  name: zoneName,
                  ...bounds,
                });
                onUpdateLocationGroups([...locationGroups, newZone]);
                onSelectElement('location', newZone.id);
              }}
              className="h-7 px-2.5 text-xs whitespace-nowrap gap-1.5 border border-border"
            >
              <BoxSelect className="w-3.5 h-3.5 text-sky-400" /> Group in Zone
            </Button>
          )}
          <Separator orientation="vertical" className="h-4" />
          <Button
            size="sm"
            variant="danger-soft"
            onPress={() => {
              onUpdateDevices(devices.filter((d) => !selectedIds.has(d.id)));
              onUpdateCables(
                cables.filter(
                  (c) => !selectedIds.has(c.fromDeviceId) && !selectedIds.has(c.toDeviceId)
                )
              );
              onSelectElement(null, null);
            }}
            className="h-7 px-2.5 text-xs"
          >
            <Trash2 className="w-3.5 h-3.5" /> Delete
          </Button>
        </Surface>
      )}

      {/* Floating 70V Smart Tap Quick Inspector Panel when a 70V Speaker or Amp is Selected (Design mode only) */}
      {(() => {
        if (isCommissionMode || selectedCable || selectedIds.size !== 1) return null;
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
            <Surface data-canvas-hud="true" className="absolute top-4 right-4 bg-surface/95 border border-border rounded-xl p-3.5 shadow-2xl w-76 z-35 text-xs backdrop-blur-md">
              <div className="flex items-center justify-between pb-2.5 mb-2.5 border-b border-separator">
                <div className="flex items-center gap-1.5 font-semibold text-foreground">
                  <Zap className="w-3.5 h-3.5 text-amber-400" />
                  <span>70V Smart Tap Calculator</span>
                </div>
                <Chip
                  size="sm"
                  variant="soft"
                  color={zone.isOverloaded ? 'warning' : 'success'}
                  className="text-[10px] font-mono font-bold h-5"
                >
                  {zone.isOverloaded ? '>80% OVERLOAD' : '80% SAFE'}
                </Chip>
              </div>

              <div className="space-y-2.5">
                <div>
                  <div className="text-[10px] text-muted font-mono uppercase">Feeding Amplifier</div>
                  <div className="text-foreground font-medium font-mono text-[11px] truncate">
                    {zone.ampDeviceName} [{zone.ampPortName}]
                  </div>
                  <div className="text-[10px] text-muted font-mono">
                    Rating: {zone.ampChannelRatedWatts}W • 80% Safe Cap: <strong className="text-emerald-400">{zone.maxSafeCapacityWatts}W</strong>
                  </div>
                </div>

                <Card className="p-2.5 bg-background/80 border border-border space-y-1">
                  <div className="flex items-center justify-between text-[10px] font-mono">
                    <span className="text-muted">Circuit Speakers:</span>
                    <strong className="text-foreground">{zone.speakerCount} hooked together</strong>
                  </div>
                  <div className="flex items-center justify-between text-[10px] font-mono">
                    <span className="text-muted">Total Line Load:</span>
                    <strong className={zone.isOverloaded ? 'text-amber-400' : 'text-foreground'}>
                      {zone.totalTapWatts}W ({zone.loadPercentage}%)
                    </strong>
                  </div>
                  <div className="flex items-center justify-between text-[10px] font-mono">
                    <span className="text-muted">Safe Headroom:</span>
                    <strong className={zone.headroomWatts >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                      {zone.headroomWatts}W
                    </strong>
                  </div>

                  {/* Load bar with 80% safe threshold */}
                  <div className="relative h-2 bg-surface-secondary rounded-full overflow-hidden mt-1 border border-border">
                    <div
                      className="absolute top-0 bottom-0 w-0.5 bg-amber-400 z-10"
                      style={{ left: '80%' }}
                    />
                    <div
                      className={`h-full ${zone.isOverloaded ? 'bg-amber-500' : 'bg-emerald-500'}`}
                      style={{ width: `${Math.min(100, zone.loadPercentage)}%` }}
                    />
                  </div>
                </Card>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-[10px] text-muted font-mono uppercase">Tap Setting ({selDev.speakerTapWatts || availableTaps[availableTaps.length - 1]}W)</span>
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
                        <Button
                          key={tap}
                          size="sm"
                          variant={isCurrent ? 'primary' : isSafe ? 'secondary' : 'danger-soft'}
                          onPress={() => {
                            const updated = devices.map((d) => (d.id === selDev.id ? { ...d, speakerTapWatts: safeTap } : d));
                            onUpdateDevices(updated);
                          }}
                          className="h-6 min-w-0 px-2 text-[10px] font-mono rounded-md"
                        >
                          {tap}W
                        </Button>
                      );
                    })}
                  </div>
                </div>

                <div className="pt-1 flex flex-col gap-1.5">
                  <Button
                    size="sm"
                    variant="primary"
                    fullWidth
                    onPress={() => {
                      const optimizations = optimizeZoneTaps(zone);
                      const optMap = new Map(optimizations.map((o) => [o.speakerId, o.newTapWatts]));
                      const updated = devices.map((d) =>
                        optMap.has(d.id) ? { ...d, speakerTapWatts: optMap.get(d.id) } : d
                      );
                      onUpdateDevices(updated);
                    }}
                    className="h-8 text-xs font-semibold"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Auto-Calculate All ({zone.recommendedSmartTapWatts}W)</span>
                  </Button>

                  {onOpenSmartTap && (
                    <Button
                      size="sm"
                      variant="secondary"
                      fullWidth
                      onPress={onOpenSmartTap}
                      className="h-7 text-[11px] font-mono"
                    >
                      Open Smart Tap Calculator
                    </Button>
                  )}
                </div>
              </div>
            </Surface>
          );
        }

        if (isAmp) {
          const ampZones = constantVoltageZones.filter((z) => z.ampDeviceId === selDev.id);
          if (ampZones.length === 0) return null;

          return (
            <Surface data-canvas-hud="true" className="absolute top-4 right-4 bg-surface/95 border border-border rounded-xl p-3.5 shadow-2xl w-76 z-35 text-xs backdrop-blur-md">
              <div className="flex items-center justify-between pb-2.5 mb-2.5 border-b border-separator">
                <div className="flex items-center gap-1.5 font-semibold text-foreground">
                  <Zap className="w-3.5 h-3.5 text-amber-400" />
                  <span>70V Amplifier Channels</span>
                </div>
                <Chip size="sm" variant="soft" className="text-[10px] font-mono h-5">
                  80% Max Cap
                </Chip>
              </div>

              <div className="space-y-2">
                {ampZones.map((z) => (
                  <Card key={z.id} className="p-2.5 bg-background/80 border border-border space-y-1.5">
                    <div className="flex items-center justify-between font-mono text-[10px]">
                      <span className="text-sky-400 font-semibold">{z.ampPortName}</span>
                      <Chip
                        size="sm"
                        variant="soft"
                        color={z.isOverloaded ? 'warning' : 'success'}
                        className="text-[9.5px] font-mono h-5"
                      >
                        {z.isOverloaded ? 'Over 80%' : 'Safe'}
                      </Chip>
                    </div>
                    <div className="flex items-center justify-between text-[10px] font-mono text-muted">
                      <span>{z.speakerCount} speakers connected</span>
                      <span>{z.totalTapWatts}W / {z.maxSafeCapacityWatts}W ({z.loadPercentage}%)</span>
                    </div>
                    {/* Bar */}
                    <div className="relative h-2 bg-surface-secondary rounded-full overflow-hidden border border-border">
                      <div className="absolute top-0 bottom-0 w-0.5 bg-amber-400 z-10" style={{ left: '80%' }} />
                      <div
                        className={`h-full ${z.isOverloaded ? 'bg-amber-500' : 'bg-emerald-500'}`}
                        style={{ width: `${Math.min(100, z.loadPercentage)}%` }}
                      />
                    </div>
                    <Button
                      size="sm"
                      variant="secondary"
                      fullWidth
                      onPress={() => {
                        const optimizations = optimizeZoneTaps(z);
                        const optMap = new Map(optimizations.map((o) => [o.speakerId, o.newTapWatts]));
                        const updated = devices.map((d) =>
                          optMap.has(d.id) ? { ...d, speakerTapWatts: optMap.get(d.id) } : d
                        );
                        onUpdateDevices(updated);
                      }}
                      className="h-7 text-[10px] font-semibold mt-0.5"
                    >
                      <Sparkles className="w-3 h-3 text-sky-400" />
                      <span>Auto-Calculate ({z.recommendedSmartTapWatts}W taps)</span>
                    </Button>
                  </Card>
                ))}

                {onOpenSmartTap && (
                  <Button
                    size="sm"
                    variant="secondary"
                    fullWidth
                    onPress={onOpenSmartTap}
                    className="h-7 text-[11px] font-mono"
                  >
                    Open Smart Tap Calculator
                  </Button>
                )}
              </div>
            </Surface>
          );
        }

        return null;
      })()}

      {/* Floating Selected Cable Inspector Panel (Design mode only) */}
      {!isCommissionMode && selectedCable && (
        <Surface data-canvas-hud="true" className="absolute top-4 right-4 bg-surface/95 border border-border rounded-xl p-3.5 shadow-2xl w-76 max-h-[calc(100%-2rem)] overflow-y-auto z-35 text-xs backdrop-blur-md">
          <div className="flex items-center justify-between pb-2.5 mb-2.5 border-b border-separator">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: selectedCable.color }}
              />
              <span className="font-semibold text-foreground font-mono truncate">
                {selectedCable.cableIdTag}
              </span>
            </div>
            <Button
              isIconOnly
              size="sm"
              variant="danger-soft"
              onPress={() => {
                onUpdateCables(cables.filter((c) => c.id !== selectedCable.id));
                onSelectElement(null, null);
              }}
              aria-label="Delete Cable"
              className="h-7 w-7 min-w-7"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </Button>
          </div>

          <div className="space-y-3">
            {/* Cable ID Tag */}
            <div>
              <Label className="text-[10px] text-muted uppercase tracking-wider font-mono block mb-1">
                Cable ID Tag
              </Label>
              <Input
                type="text"
                aria-label="Cable ID Tag"
                value={selectedCable.cableIdTag}
                onChange={(e) => {
                  const updated = cables.map((c) =>
                    c.id === selectedCable.id ? { ...c, cableIdTag: e.target.value } : c
                  );
                  onUpdateCables(updated);
                }}
                className="w-full h-8 text-xs px-2.5 font-mono"
              />
            </div>

            {/* Attached Symbols: Text Boxes, AVIXA Symbols & Page References */}
            <Card className="p-2.5 bg-background/80 border border-border space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[9.5px] font-semibold text-muted uppercase tracking-wider">
                  Attach to Cable
                </span>
                <span className="text-[9.5px] font-mono text-sky-400 tabular-nums">
                  {symbols.filter((s) => s.attachedCableId === selectedCable.id).length} attached
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1">
                <Button
                  size="sm"
                  variant="secondary"
                  onPress={() => handleQuickAttachSymbolToCable(selectedCable.id, 'textbox-callout')}
                  aria-label="Attach Text Box to selected cable"
                  className="h-7 px-1.5 text-[10px] gap-1 whitespace-nowrap"
                >
                  <Type className="w-3 h-3 text-sky-400 shrink-0" />
                  <span>Text Box</span>
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onPress={() => handleQuickAttachSymbolToCable(selectedCable.id, 'avixa-conduit-callout')}
                  aria-label="Attach AVIXA Symbol to selected cable"
                  className="h-7 px-1.5 text-[10px] gap-1 whitespace-nowrap"
                >
                  <Compass className="w-3 h-3 text-amber-400 shrink-0" />
                  <span>AVIXA</span>
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onPress={() => handleQuickAttachSymbolToCable(selectedCable.id, 'page-ref-out')}
                  aria-label="Attach Page Reference to selected cable"
                  className="h-7 px-1.5 text-[10px] gap-1 whitespace-nowrap"
                >
                  <FileSymlink className="w-3 h-3 text-cyan-400 shrink-0" />
                  <span>Page Ref</span>
                </Button>
              </div>

              {symbols.some((s) => s.attachedCableId === selectedCable.id) && (
                <div className="space-y-1 pt-1.5 border-t border-separator max-h-24 overflow-y-auto">
                  {symbols
                    .filter((s) => s.attachedCableId === selectedCable.id)
                    .map((sym) => (
                      <div
                        key={sym.id}
                        className="flex items-center justify-between gap-1.5 px-2 py-1 bg-surface/80 rounded-md border border-border/80 text-[10px]"
                      >
                        <button
                          type="button"
                          onClick={() => onSelectElement('symbol', sym.id)}
                          className="flex-1 text-left truncate font-mono text-foreground hover:text-sky-300 cursor-pointer"
                        >
                          {sym.text}
                        </button>
                        <Button
                          isIconOnly
                          size="sm"
                          variant="ghost"
                          onPress={() =>
                            onUpdateSymbols?.(symbols.filter((s) => s.id !== sym.id))
                          }
                          aria-label={`Remove symbol ${sym.text}`}
                          className="h-5 w-5 min-w-5 text-muted hover:text-rose-400"
                        >
                          <X className="w-3 h-3" />
                        </Button>
                      </div>
                    ))}
                </div>
              )}
            </Card>

            {/* Quick AV CAD Labeling Tools */}
            <Card className="p-2.5 bg-background/80 border border-border space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[9.5px] font-semibold text-muted uppercase tracking-wider">AV CAD Tools</span>
                <span className="text-[9.5px] font-mono text-sky-400">{selectedCable.cableIdTag}</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <Button
                  size="sm"
                  variant="secondary"
                  onPress={() => {
                    const newTag = addConverterHopToTag(selectedCable.cableIdTag);
                    onUpdateCables(
                      cables.map((c) => (c.id === selectedCable.id ? { ...c, cableIdTag: newTag } : c))
                    );
                  }}
                  className="h-7 text-[10px] font-mono text-sky-300"
                >
                  +100 Hop
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onPress={() => {
                    const newTag = subtractConverterHopFromTag(selectedCable.cableIdTag);
                    onUpdateCables(
                      cables.map((c) => (c.id === selectedCable.id ? { ...c, cableIdTag: newTag } : c))
                    );
                  }}
                  className="h-7 text-[10px] font-mono"
                >
                  -100 Hop
                </Button>
              </div>

              {/* Stereo Split Options */}
              <div className="flex items-center justify-between pt-1.5 border-t border-separator">
                <span className="text-[10px] text-muted">Stereo:</span>
                <ToggleButtonGroup
                  selectionMode="single"
                  disallowEmptySelection
                  size="sm"
                  selectedKeys={
                    new Set([
                      selectedCable.cableIdTag.endsWith('-L')
                        ? 'L'
                        : selectedCable.cableIdTag.endsWith('-R')
                        ? 'R'
                        : 'MONO',
                    ])
                  }
                  onSelectionChange={(keys) => {
                    const val = Array.from(keys)[0] as 'MONO' | 'L' | 'R' | undefined;
                    if (!val) return;
                    const newTag = toggleStereoChannel(selectedCable.cableIdTag, val);
                    onUpdateCables(
                      cables.map((c) => (c.id === selectedCable.id ? { ...c, cableIdTag: newTag } : c))
                    );
                  }}
                >
                  <ToggleButton id="MONO" className="h-6 px-2 text-[10px]">Mono</ToggleButton>
                  <ToggleButton id="L" className="h-6 px-2 text-[10px]">-L</ToggleButton>
                  <ToggleButton id="R" className="h-6 px-2 text-[10px]">-R</ToggleButton>
                </ToggleButtonGroup>
              </div>

              {/* Toggle Input vs Output */}
              <div className="flex items-center justify-between pt-1.5 border-t border-separator">
                <span className="text-[10px] text-muted">Direction:</span>
                <Button
                  size="sm"
                  variant="secondary"
                  onPress={() => {
                    const newTag = toggleTagTier(selectedCable.cableIdTag);
                    onUpdateCables(
                      cables.map((c) => (c.id === selectedCable.id ? { ...c, cableIdTag: newTag } : c))
                    );
                  }}
                  className="h-6 px-2 text-[10px] font-mono"
                >
                  In (100X) ↔ Out (200X)
                </Button>
              </div>
            </Card>

            {/* Cable Color Swatches */}
            <div>
              <Label className="text-[10px] text-muted uppercase tracking-wider font-mono block mb-1.5">
                Cable Color
              </Label>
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
                    type="button"
                    aria-label={`Set cable color ${color}`}
                    onClick={() => {
                      const updated = cables.map((c) =>
                        c.id === selectedCable.id ? { ...c, color, isCustomColor: true } : c
                      );
                      onUpdateCables(updated);
                    }}
                    style={{ backgroundColor: color }}
                    className={`w-5 h-5 rounded-full border-2 transition-transform cursor-pointer ${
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
                <Label className="text-[10px] text-muted uppercase tracking-wider font-mono">
                  Cable Model &amp; Spec
                </Label>
                <Button
                  size="sm"
                  variant="ghost"
                  onPress={() => setIsCableLibraryOpen(true)}
                  className="h-6 px-1.5 text-[10px] text-sky-400"
                >
                  <CableIcon className="w-3 h-3" />
                  <span>Choose Model...</span>
                </Button>
              </div>

              {/* Active Model Badge if assigned */}
              {selectedCable.cableModelName ? (
                <Card className="mb-1.5 p-2 bg-sky-950/35 border border-sky-500/30 flex-row items-start justify-between gap-1.5">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[11px] font-semibold text-foreground font-mono">
                        {selectedCable.cableModelName}
                      </span>
                      {selectedCable.cableManufacturer && (
                        <Chip size="sm" variant="soft" color="accent" className="text-[9px] font-mono h-4 px-1.5">
                          {selectedCable.cableManufacturer}
                        </Chip>
                      )}
                      {selectedCable.cablePartNumber && (
                        <span className="text-[9px] text-muted font-mono">
                          #{selectedCable.cablePartNumber}
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] text-muted truncate mt-0.5">
                      {selectedCable.cableType}
                    </div>
                  </div>
                  <Button
                    isIconOnly
                    size="sm"
                    variant="ghost"
                    onPress={() => {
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
                    aria-label="Clear selected model"
                    className="h-5 w-5 min-w-5 text-muted hover:text-rose-400"
                  >
                    <X className="w-3 h-3" />
                  </Button>
                </Card>
              ) : null}

              {/* Freeform Specification Input */}
              <Input
                type="text"
                aria-label="Cable specification"
                value={selectedCable.cableType || ''}
                onChange={(e) => {
                  const updated = cables.map((c) =>
                    c.id === selectedCable.id ? { ...c, cableType: e.target.value } : c
                  );
                  onUpdateCables(updated);
                }}
                placeholder="e.g. Belden 2183P Cat6A Shielded"
                className="w-full h-8 text-xs px-2.5"
              />

              {/* Quick Pick Models based on cable signal category */}
              <div className="mt-1.5 flex items-center gap-1 flex-wrap">
                <span className="text-[9.5px] text-muted">Quick:</span>
                {getAllCableModels()
                  .filter((m) => m.signalCategory === selectedCable.signalCategory)
                  .slice(0, 3)
                  .map((m) => (
                    <Button
                      key={m.id}
                      size="sm"
                      variant="secondary"
                      onPress={() => {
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
                      className="h-6 min-w-0 px-1.5 text-[9.5px] font-mono max-w-[105px] truncate"
                    >
                      {m.model}
                    </Button>
                  ))}
              </div>
            </div>

            {/* Routing Style Override */}
            <div>
              <Label className="text-[10px] text-muted uppercase tracking-wider font-mono block mb-1">
                Line Style
              </Label>
              <ToggleButtonGroup
                selectionMode="single"
                disallowEmptySelection
                size="sm"
                selectedKeys={new Set([selectedCable.lineStyle || 'orthogonal'])}
                onSelectionChange={(keys) => {
                  const style = Array.from(keys)[0] as 'orthogonal' | 'curved' | 'direct' | 'wireless' | undefined;
                  if (!style) return;
                  const updated = cables.map((c) =>
                    c.id === selectedCable.id ? { ...c, lineStyle: style } : c
                  );
                  onUpdateCables(updated);
                }}
                className="w-full grid grid-cols-4"
              >
                {(['orthogonal', 'curved', 'direct', 'wireless'] as const).map((style) => (
                  <ToggleButton key={style} id={style} className="h-7 px-1 text-[10px] capitalize">
                    {style}
                  </ToggleButton>
                ))}
              </ToggleButtonGroup>
            </div>

            {/* Cable Length & Unit Controller (Imperial & Metric) */}
            <Card className="p-2.5 bg-background/80 border border-border space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-foreground">
                  <Ruler className="w-3.5 h-3.5 text-sky-400" />
                  <span className="text-[10px] font-semibold tracking-wider uppercase font-mono">
                    Run Length
                  </span>
                </div>

                {/* Imperial vs Metric Toggle */}
                <ToggleButtonGroup
                  selectionMode="single"
                  disallowEmptySelection
                  size="sm"
                  selectedKeys={new Set([cableLengthUnit])}
                  onSelectionChange={(keys) => {
                    const unit = Array.from(keys)[0] as 'meters' | 'feet' | undefined;
                    if (unit) setMeasurementSystem(unit === 'feet' ? 'imperial' : 'metric');
                  }}
                >
                  <ToggleButton id="meters" className="h-6 px-2 text-[10px] font-mono">m</ToggleButton>
                  <ToggleButton id="feet" className="h-6 px-2 text-[10px] font-mono">ft</ToggleButton>
                </ToggleButtonGroup>
              </div>

              {/* Direct Numeric Input with Fine-Tune Steppers */}
              {(() => {
                const currentMeters = selectedCable.lengthMeters ?? 5.0;
                const displayValue = fromMeters(currentMeters, measurementSystem);

                const updateLengthMeters = (meters: number) => {
                  const safeMeters = Math.max(0.5, meters);
                  onUpdateCables(
                    cables.map((c) =>
                      c.id === selectedCable.id
                        ? {
                            ...c,
                            lengthMeters: safeMeters,
                            lengthUnit: cableLengthUnit,
                            lengthSource: 'manual' as const,
                            lengthEstimate: undefined,
                          }
                        : c
                    )
                  );
                };

                const handleSetDisplayLength = (newDisplayValue: number) => {
                  updateLengthMeters(toMeters(Math.max(0, newDisplayValue), measurementSystem));
                };

                return (
                  <div>
                    <div className="flex items-center gap-1.5">
                      <Button
                        isIconOnly
                        size="sm"
                        variant="secondary"
                        onPress={() => {
                          const step = cableLengthUnit === 'meters' ? 1 : 5;
                          handleSetDisplayLength(displayValue - step);
                        }}
                        aria-label={cableLengthUnit === 'meters' ? 'Decrease by 1 meter' : 'Decrease by 5 feet'}
                        className="h-7 w-7 min-w-7 font-mono font-bold text-xs shrink-0"
                      >
                        -
                      </Button>

                      <div className="relative flex-1">
                        <LengthInput
                          key={`${selectedCable.id}|${measurementSystem}`}
                          ariaLabel="Cable length"
                          valueMeters={currentMeters}
                          system={measurementSystem}
                          minMeters={0.5}
                          step={cableLengthUnit === 'meters' ? 0.5 : 1}
                          onCommitMeters={updateLengthMeters}
                          className="w-full h-7 font-mono text-xs font-semibold pl-2.5 pr-8"
                        />
                        <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] font-mono text-muted uppercase pointer-events-none">
                          {cableLengthUnit === 'meters' ? 'm' : 'ft'}
                        </span>
                      </div>

                      <Button
                        isIconOnly
                        size="sm"
                        variant="secondary"
                        onPress={() => {
                          const step = cableLengthUnit === 'meters' ? 1 : 5;
                          handleSetDisplayLength(displayValue + step);
                        }}
                        aria-label={cableLengthUnit === 'meters' ? 'Increase by 1 meter' : 'Increase by 5 feet'}
                        className="h-7 w-7 min-w-7 font-mono font-bold text-xs shrink-0"
                      >
                        +
                      </Button>
                    </div>

                    {/* Dual Readout Conversion Subtitle */}
                    <div className="flex items-center justify-between text-[10px] font-mono text-muted mt-1 px-0.5">
                      <span>Equiv:</span>
                      <span className="text-sky-400">
                        ≈ {formatOtherSystem(currentMeters, measurementSystem)}
                      </span>
                    </div>

                    {/* Quick Preset Buttons */}
                    <div className="mt-2 pt-1.5 border-t border-separator">
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-[9.5px] text-muted">Quick Presets:</span>
                        <Button
                          size="sm"
                          variant="ghost"
                          onPress={() => {
                            const p1 = getPortCoordinates(selectedCable.fromDeviceId, selectedCable.fromPortId, true);
                            const p2 = getPortCoordinates(selectedCable.toDeviceId, selectedCable.toPortId, false);
                            if (p1 && p2) {
                              const dx = Math.abs(p2.x - p1.x);
                              const dy = Math.abs(p2.y - p1.y);
                              const measuredMeters = Math.max(2, Math.round(((dx + dy) / 40 + 2) * 10) / 10);
                              onUpdateCables(
                                cables.map((c) =>
                                  c.id === selectedCable.id
                                    ? {
                                        ...c,
                                        lengthMeters: measuredMeters,
                                        lengthSource: 'manual' as const,
                                        lengthEstimate: undefined,
                                      }
                                    : c
                                )
                              );
                            }
                          }}
                          className="h-5 px-1 text-[9.5px] text-sky-400 font-mono"
                        >
                          Auto CAD Measure
                        </Button>
                      </div>

                      <div className="grid grid-cols-5 gap-1">
                        {cableLengthUnit === 'meters'
                          ? [2, 5, 10, 15, 25].map((val) => (
                              <Button
                                key={val}
                                size="sm"
                                variant={displayValue === val ? 'primary' : 'secondary'}
                                onPress={() => handleSetDisplayLength(val)}
                                className="h-6 min-w-0 px-0 text-[9.5px] font-mono"
                              >
                                {val}m
                              </Button>
                            ))
                          : [10, 15, 25, 50, 100].map((val) => (
                              <Button
                                key={val}
                                size="sm"
                                variant={displayValue === val ? 'primary' : 'secondary'}
                                onPress={() => handleSetDisplayLength(val)}
                                className="h-6 min-w-0 px-0 text-[9.5px] font-mono"
                              >
                                {val}ft
                              </Button>
                            ))}
                      </div>
                    </div>
                  </div>
                );
              })()}
            </Card>

            {/* Manual Cable Routing Bend Nodes */}
            <div className="pt-2 border-t border-separator">
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-[10px] text-muted font-semibold uppercase tracking-wider font-mono">
                  Manual Bend Nodes
                </span>
                <Chip size="sm" variant="soft" color="accent" className="text-[10px] font-mono h-5">
                  {(selectedCable.waypoints || []).length} active
                </Chip>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <Button
                  size="sm"
                  variant="secondary"
                  onPress={() => {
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
                  className="h-7 text-[10px] font-mono text-sky-300"
                >
                  + Add Bend Node
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  isDisabled={!(selectedCable.waypoints && selectedCable.waypoints.length > 0)}
                  onPress={() => {
                    onUpdateCables(
                      cables.map((c) =>
                        c.id === selectedCable.id ? { ...c, waypoints: [] } : c
                      )
                    );
                  }}
                  className="h-7 text-[10px] font-mono"
                >
                  Reset Auto-Route
                </Button>
              </div>

              {/* List of active nodes with delete buttons */}
              {(selectedCable.waypoints || []).length > 0 && (
                <div className="mt-2 space-y-1 max-h-24 overflow-y-auto">
                  {(selectedCable.waypoints || []).map((wp, idx) => (
                    <div
                      key={`node-list-${idx}`}
                      className="flex items-center justify-between px-2 py-0.5 bg-background rounded-md text-[9.5px] font-mono text-muted border border-border"
                    >
                      <span>Node #{idx + 1}: ({wp.x}, {wp.y})</span>
                      <Button
                        isIconOnly
                        size="sm"
                        variant="ghost"
                        onPress={() => {
                          const cur = selectedCable.waypoints || [];
                          onUpdateCables(
                            cables.map((c) =>
                              c.id === selectedCable.id
                                ? { ...c, waypoints: cur.filter((_, i) => i !== idx) }
                                : c
                            )
                          );
                        }}
                        aria-label={`Delete bend node ${idx + 1}`}
                        className="h-5 w-5 min-w-5 text-rose-400 hover:text-rose-300"
                      >
                        <X className="w-3 h-3" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}

              <p className="text-[9.5px] text-muted mt-1.5 leading-normal">
                Drag blue nodes on canvas (Right-click node to delete). Labels remain locked to ports.
              </p>
            </div>
          </div>
        </Surface>
      )}

      {/* Floating Selected Symbol Inspector Panel (Design mode only) */}
      {!isCommissionMode && selectedSymbol && !selectedCable && (
        <SymbolInspectorPanel
          symbol={selectedSymbol}
          cables={cables}
          sheets={sheets}
          onUpdateSymbol={(id, updates) => {
            onUpdateSymbols?.(symbols.map((s) => (s.id === id ? { ...s, ...updates } : s)));
          }}
          onDeleteSymbol={(id) => {
            onUpdateSymbols?.(symbols.filter((s) => s.id !== id));
            onSelectElement(null, null);
          }}
          onClose={() => onSelectElement(null, null)}
          onNavigateToSheet={onNavigateToSheet}
        />
      )}

      {/* Floating Selected Location Zone Inspector Panel (Design mode only) */}
      {!isCommissionMode &&
        selectedLocationGroup &&
        !selectedCable &&
        !selectedSymbol &&
        selectedIds.size === 0 && (
          <LocationZoneInspectorPanel
            zone={selectedLocationGroup}
            enclosedDevices={enclosedDevicesByZoneId.get(selectedLocationGroup.id) || []}
            onUpdateZone={(id, updates, options) => {
              if (!onUpdateLocationGroups) return;
              onUpdateLocationGroups(
                locationGroups.map((z) => (z.id === id ? { ...z, ...updates } : z))
              );
              if (
                typeof updates.name === 'string' &&
                updates.name.trim().length > 0 &&
                options?.syncMemberLocations
              ) {
                const members = enclosedDevicesByZoneId.get(id) || [];
                if (members.length > 0) {
                  const memberIdSet = new Set(members.map((m) => m.id));
                  onUpdateDevices(
                    devices.map((d) =>
                      memberIdSet.has(d.id)
                        ? { ...d, location: mergeLocationWithRackSuffix(updates.name!, d.location) }
                        : d
                    )
                  );
                }
              }
            }}
            onFitToEnclosed={(id) => {
              if (!onUpdateLocationGroups) return;
              const members = enclosedDevicesByZoneId.get(id) || [];
              if (members.length === 0) return;
              onUpdateLocationGroups(
                locationGroups.map((z) =>
                  z.id === id ? fitZoneToDevices(z, members, wiredPortMap, euroblockMode) : z
                )
              );
            }}
            onDeleteZone={(id) => {
              onUpdateLocationGroups?.(locationGroups.filter((z) => z.id !== id));
              onSelectElement(null, null);
            }}
            onSelectDevice={(deviceId) => onSelectElement('device', deviceId)}
            onClose={() => onSelectElement(null, null)}
          />
        )}

      {/* Pending Annotation Modal */}
      <AppModal
        isOpen={Boolean(pendingAnnotationPos)}
        onClose={() => setPendingAnnotationPos(null)}
        maxWidthClass="max-w-md"
        icon={<MessageSquare className="w-4 h-4" />}
        title="Add Engineering Review Pin"
        subtitle="Drop an actionable design comment directly on the schematic"
        footer={
          <>
            <Button size="sm" variant="ghost" onPress={() => setPendingAnnotationPos(null)}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="primary"
              onPress={() => {
                if (pendingAnnotationPos && annotationText.trim() && canEditAnnotations) {
                  const newPin = createReviewAnnotation({
                    x: pendingAnnotationPos.x,
                    y: pendingAnnotationPos.y,
                    author: annotationAuthor,
                    comment: annotationText,
                  });
                  onUpdateAnnotations([...annotations, newPin]);
                }
                setPendingAnnotationPos(null);
                setAnnotationText('');
              }}
            >
              Place Pin
            </Button>
          </>
        }
      >
        <div className="space-y-2">
          <Label className="text-[10px] font-mono uppercase text-muted block">Review Note</Label>
          <TextArea
            aria-label="Engineering review comment"
            value={annotationText}
            onChange={(e) => setAnnotationText(e.target.value)}
            placeholder="e.g. Verify conduit bend radius or confirm EDID emulation mode..."
            rows={3}
            autoFocus
            className="w-full text-xs"
          />
        </div>
      </AppModal>

      {/* Pending Redline Markup Modal */}
      <AppModal
        isOpen={Boolean(pendingRedline)}
        onClose={() => {
          setPendingRedline(null);
          setRedlineNote('');
        }}
        maxWidthClass="max-w-md"
        icon={<Highlighter className="w-4 h-4" />}
        title="Add Redline Markup"
        subtitle={
          pendingRedline
            ? `${getRedlineShapeLabel(pendingRedline.shape)} markup on this sheet`
            : undefined
        }
        footer={
          <>
            <Button
              size="sm"
              variant="ghost"
              onPress={() => {
                setPendingRedline(null);
                setRedlineNote('');
              }}
            >
              Cancel
            </Button>
            <Button
              size="sm"
              variant="primary"
              onPress={() => {
                if (pendingRedline && canEditAnnotations) {
                  const newPin = createReviewAnnotation({
                    author: annotationAuthor,
                    comment: redlineNote,
                    redline: {
                      shape: pendingRedline.shape,
                      points: pendingRedline.points,
                      color: pendingRedline.color,
                      strokeWidth: 6,
                    },
                  });
                  onUpdateAnnotations([...annotations, newPin]);
                }
                setPendingRedline(null);
                setRedlineNote('');
              }}
            >
              Save Redline
            </Button>
          </>
        }
      >
        <div className="space-y-2">
          <Label className="text-[10px] font-mono uppercase text-muted block">
            Redline Note (optional)
          </Label>
          <TextArea
            aria-label="Redline markup comment"
            value={redlineNote}
            onChange={(e) => setRedlineNote(e.target.value)}
            placeholder="e.g. Move this block left to clear the raceway..."
            rows={3}
            autoFocus
            className="w-full text-xs"
          />
          <p className="text-[10px] text-muted">
            The markup appears on the canvas and in the Design Review list. Resolve it before sign-off approval.
          </p>
        </div>
      </AppModal>

      {/* Edit Device Name / Properties Modal */}
      <AppModal
        isOpen={Boolean(editingDevice)}
        onClose={() => {
          setEditingDevice(null);
          setSelectedPropEuroblockKey(null);
        }}
        maxWidthClass="max-w-2xl"
        icon={<Edit2 className="w-4 h-4" />}
        title="Edit Device Properties & Network"
        subtitle={editingDevice ? `${editingDevice.manufacturer} ${editingDevice.model}` : undefined}
        footer={
          <>
            <Button
              size="sm"
              variant="ghost"
              onPress={() => {
                setEditingDevice(null);
                setSelectedPropEuroblockKey(null);
              }}
            >
              Cancel
            </Button>
            <Button
              size="sm"
              variant="primary"
              onPress={() => {
                if (!editingDevice) return;
                const nextDevices = devices.map((d) =>
                  d.id === editingDevice.id ? editingDevice : d
                );
                onUpdateDevices(nextDevices);
                if (locationGroups.length > 0 && onUpdateLocationGroups) {
                  const expandedZones = expandZonesToFitDevices(
                    locationGroups,
                    nextDevices,
                    cables,
                    euroblockMode,
                    undefined,
                    sheetGeometry.safeBounds
                  );
                  if (expandedZones !== locationGroups) {
                    onUpdateLocationGroups(expandedZones);
                  }
                }
                setEditingDevice(null);
                setSelectedPropEuroblockKey(null);
              }}
            >
              Save Changes
            </Button>
          </>
        }
      >
        {editingDevice && (
          <div className="space-y-3.5">
            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <Label className="text-[10px] text-muted font-mono uppercase block mb-1">
                  Device Tag / ID
                </Label>
                <Input
                  type="text"
                  aria-label="Device Tag or ID"
                  value={editingDevice.deviceTag || ''}
                  placeholder="e.g. SW-01"
                  onChange={(e) =>
                    setEditingDevice({ ...editingDevice, deviceTag: e.target.value })
                  }
                  className="w-full h-8 text-xs px-2.5 font-mono font-bold uppercase"
                />
              </div>
              <div className="col-span-2">
                <Label className="text-[10px] text-muted font-mono uppercase block mb-1">
                  Custom Display Name
                </Label>
                <Input
                  type="text"
                  aria-label="Custom Display Name"
                  value={editingDevice.customName || editingDevice.productName || editingDevice.model}
                  onChange={(e) =>
                    setEditingDevice({ ...editingDevice, customName: e.target.value })
                  }
                  className="w-full h-8 text-xs px-2.5"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <Label className="text-[10px] text-muted font-mono uppercase block mb-1">
                  Product Name
                </Label>
                <Input
                  type="text"
                  aria-label="Product Name"
                  value={editingDevice.productName || ''}
                  placeholder="e.g. Core 110f DSP"
                  onChange={(e) =>
                    setEditingDevice({ ...editingDevice, productName: e.target.value })
                  }
                  className="w-full h-8 text-xs px-2.5"
                />
              </div>
              <div>
                <Label className="text-[10px] text-muted font-mono uppercase block mb-1">
                  Model / SKU Number
                </Label>
                <Input
                  type="text"
                  aria-label="Model or SKU Number"
                  value={editingDevice.modelNumber || editingDevice.model || ''}
                  placeholder="e.g. QSC-CORE-110F"
                  onChange={(e) =>
                    setEditingDevice({ ...editingDevice, modelNumber: e.target.value, model: e.target.value })
                  }
                  className="w-full h-8 text-xs px-2.5 font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <Label className="text-[10px] text-muted font-mono uppercase block mb-1">
                  Network Hostname
                </Label>
                <Input
                  type="text"
                  aria-label="Network Hostname"
                  value={editingDevice.hostname || ''}
                  placeholder="e.g. dsp-01.av.local"
                  onChange={(e) =>
                    setEditingDevice({ ...editingDevice, hostname: e.target.value })
                  }
                  className="w-full h-8 text-xs px-2.5 font-mono"
                />
              </div>
              <div>
                <Label className="text-[10px] text-muted font-mono uppercase block mb-1">
                  IP Address
                </Label>
                <Input
                  type="text"
                  aria-label="IP Address"
                  value={editingDevice.ipAddress || ''}
                  placeholder="e.g. 192.168.10.50"
                  onChange={(e) =>
                    setEditingDevice({ ...editingDevice, ipAddress: e.target.value })
                  }
                  className="w-full h-8 text-xs px-2.5 font-mono"
                />
              </div>
            </div>

            <div>
              <Label className="text-[10px] text-muted font-mono uppercase block mb-1">
                Location / Mounting Position
              </Label>
              <Input
                type="text"
                aria-label="Location or Mounting Position"
                value={editingDevice.location || ''}
                placeholder="e.g. AV Rack 01 / U14, Conference Table, Ceiling Grid, Wall Plate"
                onChange={(e) =>
                  setEditingDevice({ ...editingDevice, location: e.target.value })
                }
                className="w-full h-8 text-xs px-2.5 font-mono"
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
                <Card className="p-3 bg-amber-950/20 border border-amber-500/30 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-semibold text-amber-300 uppercase tracking-wider flex items-center gap-1.5">
                      <Zap className="w-3.5 h-3.5 text-amber-400" /> 70V / 100V Transformer Tap
                    </span>
                    <AppSelect
                      ariaLabel="Speaker Voltage Mode"
                      size="xs"
                      value={editingDevice.speakerVoltageMode || '70v'}
                      onChange={(val) =>
                        setEditingDevice({
                          ...editingDevice,
                          speakerVoltageMode: val as '70v' | '100v',
                        })
                      }
                      options={[
                        { value: '70v', label: '70.7V (US)' },
                        { value: '100v', label: '100V (EU)' },
                      ]}
                      fullWidth={false}
                      className="w-28"
                    />
                  </div>

                  {speakerZone && (
                    <div className="p-2.5 bg-background/80 rounded-lg border border-border text-[11px] font-mono space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="text-muted">Feeding Amplifier:</span>
                        <span className="text-foreground font-medium">
                          {speakerZone.ampDeviceName} [{speakerZone.ampPortName}]
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-muted">Circuit Speakers:</span>
                        <span className="text-foreground">{speakerZone.speakerCount} hooked together</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-muted">Total Hooked Load:</span>
                        <span className={speakerZone.isOverloaded ? 'text-amber-400 font-bold' : 'text-foreground'}>
                          {speakerZone.totalTapWatts}W / {speakerZone.maxSafeCapacityWatts}W ({speakerZone.loadPercentage}%)
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-muted">Status:</span>
                        <Chip
                          size="sm"
                          variant="soft"
                          color={speakerZone.isOverloaded ? 'warning' : 'success'}
                          className="text-[9.5px] font-mono h-5"
                        >
                          {speakerZone.isOverloaded ? 'Over 80% Limit' : '20% Headroom Safe'}
                        </Chip>
                      </div>
                    </div>
                  )}

                  <div className="flex items-center justify-between">
                    <span className="text-[10px] text-muted font-mono">Current Tap Setting:</span>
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
                        <Button
                          key={tap}
                          size="sm"
                          variant={isCurrent ? 'primary' : isSafe ? 'secondary' : 'danger-soft'}
                          onPress={() => setEditingDevice({ ...editingDevice, speakerTapWatts: safeTap })}
                          className="h-7 min-w-0 px-2 text-[10px] font-mono"
                        >
                          {tap}W
                        </Button>
                      );
                    })}
                  </div>

                  {speakerZone && (
                    <div className="pt-1 flex items-center gap-2">
                      <Button
                        size="sm"
                        variant="primary"
                        onPress={() => setEditingDevice({ ...editingDevice, speakerTapWatts: speakerZone.recommendedSmartTapWatts })}
                        className="flex-1 text-xs"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>Apply Smart Tap ({speakerZone.recommendedSmartTapWatts}W)</span>
                      </Button>

                      <Button
                        size="sm"
                        variant="secondary"
                        onPress={() => {
                          const optimizations = optimizeZoneTaps(speakerZone);
                          const optMap = new Map(optimizations.map((o) => [o.speakerId, o.newTapWatts]));
                          const updated = devices.map((d) =>
                            optMap.has(d.id) ? { ...d, speakerTapWatts: optMap.get(d.id) } : d
                          );
                          onUpdateDevices(updated);
                          setEditingDevice({ ...editingDevice, speakerTapWatts: speakerZone.recommendedSmartTapWatts });
                        }}
                        className="flex-1 text-xs"
                      >
                        Auto-Balance All {speakerZone.speakerCount}
                      </Button>
                    </div>
                  )}

                  <p className="text-[10px] text-muted">
                    80% Continuous Capacity Rule: Ensures total tapped load does not exceed 80% of amplifier channel output to preserve 20% dynamic headroom.
                  </p>
                </Card>
              );
            })()}

            {/* 70V / 100V Amplifier Channel Rating */}
            {(editingDevice.category === 'amplifier' ||
              editingDevice.outputs.some((p) => p.voltageOrLevel === 'speaker-70v')) && (() => {
              const ampZones = constantVoltageZones.filter((z) => z.ampDeviceId === editingDevice.id);

              return (
                <Card className="p-3 bg-amber-950/20 border border-amber-500/30 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-semibold text-amber-300 uppercase tracking-wider flex items-center gap-1.5">
                      <Zap className="w-3.5 h-3.5 text-amber-400" /> 70V Output Channel Rating
                    </span>
                    <Chip size="sm" variant="soft" color="success" className="text-[10px] font-mono h-5">
                      80% Safe Cap: {Math.round((editingDevice.amplifierChannelWatts || 600) * 0.8)}W
                    </Chip>
                  </div>

                  <div className="flex items-center gap-3">
                    <Label className="text-[10px] text-muted font-mono shrink-0">Rated Channel Power:</Label>
                    <Input
                      type="number"
                      aria-label="Rated Channel Power in Watts"
                      step="50"
                      min="10"
                      value={String(editingDevice.amplifierChannelWatts || 600)}
                      onChange={(e) =>
                        setEditingDevice({
                          ...editingDevice,
                          amplifierChannelWatts: parseFloat(e.target.value) || 600,
                        })
                      }
                      className="w-24 h-7 font-mono text-xs px-2"
                    />
                    <span className="text-[10px] font-mono text-muted">Watts / ch</span>
                  </div>

                  {ampZones.length > 0 && (
                    <div className="space-y-1.5 pt-1">
                      <div className="text-[10px] text-muted font-mono uppercase">Connected 70V Speaker Lines:</div>
                      {ampZones.map((z) => (
                        <div key={z.id} className="p-2 bg-background/80 rounded-lg border border-border font-mono text-[11px] space-y-1.5">
                          <div className="flex items-center justify-between">
                            <span className="text-sky-400 font-semibold">{z.ampPortName}</span>
                            <Chip
                              size="sm"
                              variant="soft"
                              color={z.isOverloaded ? 'warning' : 'success'}
                              className="text-[9.5px] font-mono h-5"
                            >
                              {z.isOverloaded ? 'Over 80% Limit' : 'Headroom Safe'}
                            </Chip>
                          </div>
                          <div className="flex items-center justify-between text-muted text-[10px]">
                            <span>{z.speakerCount} speakers connected</span>
                            <span>{z.totalTapWatts}W / {z.maxSafeCapacityWatts}W ({z.loadPercentage}%)</span>
                          </div>
                          <Button
                            size="sm"
                            variant="secondary"
                            fullWidth
                            onPress={() => {
                              const optimizations = optimizeZoneTaps(z);
                              const optMap = new Map(optimizations.map((o) => [o.speakerId, o.newTapWatts]));
                              const updated = devices.map((d) =>
                                optMap.has(d.id) ? { ...d, speakerTapWatts: optMap.get(d.id) } : d
                              );
                              onUpdateDevices(updated);
                            }}
                            className="h-7 text-[10px] font-semibold"
                          >
                            <Sparkles className="w-3 h-3 text-sky-400" />
                            <span>Auto-Calculate {z.ampPortName} ({z.recommendedSmartTapWatts}W taps)</span>
                          </Button>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              );
            })()}

            {/* Port Direction (IN / BI ↔ / OUT) & Block Edge (Left / Right) Editor */}
            {(() => {
              const allPorts = getDeviceAllPorts(editingDevice);
              if (allPorts.length === 0) return null;

              return (
                <div className="space-y-2 pt-1 border-t border-border">
                  <div className="flex items-center justify-between">
                    <Label className="text-[10px] text-cyan-400 font-mono uppercase tracking-wider flex items-center gap-1.5">
                      <ArrowLeftRight className="w-3 h-3" />
                      <span>Port Direction &amp; Edge ({allPorts.length})</span>
                    </Label>
                    <span className="text-[9.5px] font-mono text-muted">
                      Set USB-C / data ports to BI ↔ or flip side
                    </span>
                  </div>

                  <div className="space-y-1 max-h-48 overflow-y-auto pr-1">
                    {allPorts.map(({ port, side }) => {
                      const isPwrInlet = isPowerPort(port) && port.direction === 'input';
                      return (
                        <div
                          key={port.id}
                          className="flex items-center justify-between gap-2 px-2 py-1 rounded-md bg-surface/80 border border-border text-[10.5px]"
                        >
                          <div className="min-w-0 flex items-center gap-1.5">
                            <span className="font-mono font-semibold text-foreground truncate">
                              {port.name}
                            </span>
                            <span className="text-[9px] font-mono px-1 py-0.2 rounded bg-background border border-border text-muted shrink-0">
                              {port.connectorType}
                            </span>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {/* Direction Segmented Control: IN / BI / OUT */}
                            <div
                              className="inline-flex rounded border border-border bg-background overflow-hidden"
                              role="group"
                              aria-label={`${port.name} direction`}
                            >
                              {(
                                [
                                  { value: 'input', label: 'IN' },
                                  { value: 'bidirectional', label: 'BI ↔' },
                                  { value: 'output', label: 'OUT' },
                                ] as const
                              ).map((opt) => {
                                const active = port.direction === opt.value;
                                return (
                                  <button
                                    key={opt.value}
                                    type="button"
                                    aria-label={`Set ${port.name} direction to ${opt.value}`}
                                    aria-pressed={active}
                                    onClick={() =>
                                      setEditingDevice(
                                        setPortDirectionOnDevice(
                                          editingDevice,
                                          port.id,
                                          opt.value
                                        )
                                      )
                                    }
                                    className={`px-1.5 py-0.5 font-mono text-[9px] font-semibold transition-colors cursor-pointer ${
                                      active
                                        ? opt.value === 'bidirectional'
                                          ? 'bg-cyan-500/25 text-cyan-300'
                                          : 'bg-sky-500/25 text-sky-300'
                                        : 'text-muted hover:text-foreground hover:bg-surface'
                                    }`}
                                  >
                                    {opt.label}
                                  </button>
                                );
                              })}
                            </div>

                            {/* Side Flip Button: Left <-> Right */}
                            <button
                              type="button"
                              disabled={isPwrInlet}
                              aria-label={`Move ${port.name} to ${side === 'left' ? 'right' : 'left'} edge`}
                              title={
                                isPwrInlet
                                  ? 'Power inlets stay on the left edge'
                                  : `Currently on ${side} edge — click to move to ${side === 'left' ? 'right' : 'left'}`
                              }
                              onClick={() =>
                                setEditingDevice(
                                  movePortSideOnDevice(
                                    editingDevice,
                                    port.id,
                                    side === 'left' ? 'right' : 'left'
                                  )
                                )
                              }
                              className={`px-1.5 py-0.5 rounded border font-mono text-[9px] font-semibold transition-colors ${
                                isPwrInlet
                                  ? 'border-border/50 text-muted/40 cursor-not-allowed'
                                  : 'border-border bg-background text-slate-300 hover:border-cyan-400/70 hover:text-cyan-300 cursor-pointer'
                              }`}
                            >
                              {side === 'left' ? 'L → R' : 'L ← R'}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            {/* CS-X Euroblock Pinouts & Wire Colors Editor */}
            {(() => {
              const euroPorts: { key: string; port: PortDefinition; isOutput: boolean }[] = [
                ...editingDevice.inputs
                  .filter(isEuroblockPort)
                  .map((port) => ({ key: `in:${port.id}`, port, isOutput: false })),
                ...editingDevice.outputs
                  .filter(isEuroblockPort)
                  .map((port) => ({ key: `out:${port.id}`, port, isOutput: true })),
              ];
              if (euroPorts.length === 0) return null;

              const activeEntry =
                euroPorts.find((e) => e.key === selectedPropEuroblockKey) || euroPorts[0];

              return (
                <div className="space-y-2.5 pt-1 border-t border-border">
                  <div className="flex items-center justify-between">
                    <Label className="text-[10px] text-sky-400 font-mono uppercase tracking-wider flex items-center gap-1.5">
                      <SlidersHorizontal className="w-3 h-3" />
                      <span>CS-X Euroblock Pinouts &amp; Wire Colors ({euroPorts.length})</span>
                    </Label>
                  </div>

                  <div className="flex flex-wrap gap-1">
                    {euroPorts.map((entry) => {
                      const isActive = entry.key === activeEntry.key;
                      return (
                        <button
                          key={entry.key}
                          type="button"
                          onClick={() => setSelectedPropEuroblockKey(entry.key)}
                          className={`px-2 py-1 rounded border font-mono text-[10px] transition-colors cursor-pointer ${
                            isActive
                              ? 'bg-sky-500/20 border-sky-400 text-sky-300 font-semibold'
                              : 'bg-surface border-border text-muted hover:text-foreground hover:border-slate-500'
                          }`}
                        >
                          {getCleanPortLabel(entry.port)} ({getShortConnectorTag(entry.port)})
                        </button>
                      );
                    })}
                  </div>

                  <EuroblockPinoutEditor
                    port={activeEntry.port}
                    onChange={(updatedPort) => {
                      setEditingDevice({
                        ...editingDevice,
                        inputs: activeEntry.isOutput
                          ? editingDevice.inputs
                          : editingDevice.inputs.map((p) =>
                              p.id === activeEntry.port.id ? updatedPort : p
                            ),
                        outputs: activeEntry.isOutput
                          ? editingDevice.outputs.map((p) =>
                              p.id === activeEntry.port.id ? updatedPort : p
                            )
                          : editingDevice.outputs,
                      });
                    }}
                  />
                </div>
              );
            })()}

            <div>
              <Label className="text-[10px] text-muted font-mono uppercase block mb-1">
                Engineering Notes
              </Label>
              <TextArea
                aria-label="Engineering Notes"
                value={editingDevice.notes || ''}
                onChange={(e) =>
                  setEditingDevice({ ...editingDevice, notes: e.target.value })
                }
                rows={2}
                className="w-full text-xs"
              />
            </div>
          </div>
        )}
      </AppModal>

      {/* Direct CS-X Euroblock Pinout & Wire Color Modal */}
      <AppModal
        isOpen={Boolean(editingEuroblockPort)}
        onClose={() => setEditingEuroblockPort(null)}
        maxWidthClass="max-w-2xl"
        icon={<SlidersHorizontal className="w-4 h-4" />}
        title="Customize CS-X Euroblock Pinout & Wire Colors"
        subtitle={
          editingEuroblockPort
            ? `${editingEuroblockPort.deviceTag} · ${getCleanPortLabel(editingEuroblockPort.port)} (${getShortConnectorTag(editingEuroblockPort.port)})`
            : undefined
        }
        footer={
          <>
            <Button size="sm" variant="ghost" onPress={() => setEditingEuroblockPort(null)}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="primary"
              onPress={() => {
                if (!editingEuroblockPort) return;
                onUpdateDevices(
                  devices.map((d) => {
                    if (d.id !== editingEuroblockPort.deviceId) return d;
                    return editingEuroblockPort.isOutput
                      ? {
                          ...d,
                          outputs: d.outputs.map((p) =>
                            p.id === editingEuroblockPort.port.id ? editingEuroblockPort.port : p
                          ),
                        }
                      : {
                          ...d,
                          inputs: d.inputs.map((p) =>
                            p.id === editingEuroblockPort.port.id ? editingEuroblockPort.port : p
                          ),
                        };
                  })
                );
                setEditingEuroblockPort(null);
              }}
            >
              Save Pinout
            </Button>
          </>
        }
      >
        {editingEuroblockPort && (
          <EuroblockPinoutEditor
            port={editingEuroblockPort.port}
            onChange={(updatedPort) =>
              setEditingEuroblockPort({
                ...editingEuroblockPort,
                port: updatedPort,
              })
            }
          />
        )}
      </AppModal>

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
                crossSheetModal.sourcePort.signalCategory,
                crossSheetModal.isOutput
              );
            }
            setCrossSheetModal(null);
          }}
        />
      )}
    </div>
  );
};
