export type SignalCategory =
  | 'video'
  | 'audio-line'
  | 'audio-mic'
  | 'audio-speaker'
  | 'dante'
  | 'network'
  | 'control'
  | 'power'
  | 'usb';

export type ConnectorType =
  | 'HDMI'
  | 'SDI'
  | 'DisplayPort'
  | 'HDBaseT'
  | 'HD15'
  | 'XLR'
  | 'Euroblock'
  | 'Speakon'
  | 'RCA'
  | '3.5mm'
  | 'RJ45'
  | 'Fiber'
  | 'USB-C'
  | 'USB-A'
  | 'USB-B'
  | 'RS-232'
  | 'Relay'
  | 'IEC-AC'
  | 'DC-Barrel';

export type EuroblockDisplayMode = 'wired' | 'expanded' | 'collapsed';

export interface EuroblockPin {
  pinNumber: number; // 1-based captive screw slot index (e.g. 1..5)
  label: string; // Pin function label inside bracket (e.g. "L+", "L-", "⏚", "TX", "RX", "GND")
  wireColor?: string; // Conductor color code outside pin box (e.g. "RED", "BLK", "SH", "WHT", "GRN")
}

export interface PortDefinition {
  id: string;
  name: string;
  direction: 'input' | 'output' | 'bidirectional';
  signalCategory: SignalCategory;
  connectorType: ConnectorType;
  description?: string;
  voltageOrLevel?: 'mic' | 'line' | 'speaker-8ohm' | 'speaker-70v' | 'poe' | 'line-ac' | 'low-voltage';
  maxBandwidthOrFormat?: string; // e.g. "4K60 4:4:4", "1080p", "1Gbps Dante", "+4dBu"
  amplifierRatedPowerWatts?: number; // Rated output power for 70V/100V or 8-ohm amplifier channels (e.g. 600W)
  portGroup?: string; // Optional section group label for tall devices (e.g. "VIDEO / AUDIO IN", "DTP INPUTS")
  connectorLabel?: string; // Optional explicit external border tag (e.g. "CS-5", "HD15", "RJ45")
  euroblockPins?: EuroblockPin[]; // Captive screw terminal pinout & conductor color mapping
  isExpanded?: boolean; // Optional per-port override for expanding/collapsing CS-X conductor breakout
}

export type EquipmentCategory =
  | 'video-source'
  | 'video-switch'
  | 'display'
  | 'audio-source'
  | 'dsp'
  | 'amplifier'
  | 'speaker'
  | 'network'
  | 'control'
  | 'conferencing'
  | 'power';

export interface DeviceTemplate {
  id: string;
  deviceTag?: string; // Standardized schematic reference designator (e.g. "SW-01", "ERX-07", "DSP-01")
  model: string; // Model number or primary identifier
  productName?: string; // Product name (e.g. "Core 110f Unified DSP")
  modelNumber?: string; // Specific model / SKU (e.g. "Q-SYS-CORE-110F")
  manufacturer: string;
  category: EquipmentCategory;
  rackUnits?: number; // e.g. 1U, 2U, or 0 for surface mount
  width: number;
  height: number;
  inputs: PortDefinition[];
  outputs: PortDefinition[];
  hostname?: string; // e.g. "dsp-core-01.corp.local"
  ipAddress?: string; // e.g. "192.168.10.45"
  location?: string; // e.g. "Rack 01 / U14", "Conf Table", "Ceiling Grid"
  colorTheme?: string;
  icon?: string;
  powerConsumptionWatts?: number;
  rackWidth?: RackWidthFraction;
  rackDepthInches?: number; // Physical chassis depth in inches (e.g. 3, 6, 9, 12) for RSU shelf compatibility
  rackHorizontalPosition?: number;
  rackScrewCount?: number; // #10-32 rack rail mounting screws (omit for EIA-310-E automatic default)
  speakerTapWatts?: number; // Current 70V/100V transformer tap wattage
  speakerVoltageMode?: '70v' | '100v'; // Constant-voltage system mode
  availableTaps?: number[]; // Available multi-tap selector options (e.g. [1.87, 3.75, 7.5, 15, 30])
  amplifierChannelWatts?: number; // Rated output wattage per amplifier channel (e.g. 600W)
  poeBudgetWatts?: number; // Total PoE/PoE+ power budget for switches and injectors
  notes?: string;
  /** Revision number of this reusable template. Increments when saved content changes. */
  templateVersion?: number;
  templateCreatedAt?: string;
  templateUpdatedAt?: string;
  templateUpdatedBy?: string;
  templateVersionNote?: string;
  /** Prior versions of this template, newest first. */
  templateHistory?: DeviceTemplateVersionSnapshot[];
  /** True when the template is an unmodified copy from a reviewed vendor pack. */
  verified?: boolean;
  verifiedAt?: string;
  verifiedBy?: string;
  vendorPackId?: string;
  vendorPackVersion?: string;
}

export interface DeviceTemplateVersionSnapshot {
  version: number;
  savedAt: string;
  savedBy: string;
  note?: string;
  template: Omit<DeviceTemplate, 'templateHistory'>;
}

export interface VerifiedVendorPack {
  id: string;
  name: string;
  vendor: string;
  version: string;
  verifiedAt: string;
  verifiedBy: string;
  verificationNote: string;
  templates: DeviceTemplate[];
}

export interface InstalledVendorPack {
  packId: string;
  version: string;
  installedAt: string;
}

export interface TeamLibrarySnapshot {
  /** Custom library templates. */
  templates: DeviceTemplate[];
  /** Gear (standard) library templates, including verified pack metadata and edits. */
  standardTemplates?: DeviceTemplate[];
  installedPacks: InstalledVendorPack[];
  updatedAt: string;
}

export interface PlacedDevice {
  id: string;
  templateId: string;
  deviceTag?: string; // Standardized schematic reference designator (e.g. "SW-01", "DSP-01")
  customName?: string;
  model: string;
  productName?: string;
  modelNumber?: string;
  manufacturer: string;
  category: EquipmentCategory;
  rackUnits?: number;
  x: number;
  y: number;
  width: number;
  height: number;
  inputs: PortDefinition[];
  outputs: PortDefinition[];
  hostname?: string;
  ipAddress?: string;
  location?: string;
  rackUnitPosition?: number; // rack U index if placed in rack (e.g. 1 to 48)
  rackWidth?: RackWidthFraction;
  rackDepthInches?: number; // Physical chassis depth in inches (e.g. 3, 6, 9, 12)
  rackHorizontalPosition?: number;
  rackScrewCount?: number; // Optional per-device #10-32 rack rail screw override (0 when bolted to RSU shelf)
  rackShelfId?: string; // Parent Extron RSU shelf accessory ID when shelf-mounted
  rackShelfBay?: number; // 0..7 starting 1/8-rack bay index inside parent RSU shelf
  rackShelfRow?: RsuShelfRow; // 'front' | 'rear' mounting row on parent RSU shelf
  speakerTapWatts?: number; // Current 70V/100V transformer tap wattage
  speakerVoltageMode?: '70v' | '100v'; // Constant-voltage system mode
  availableTaps?: number[]; // Available multi-tap selector options (e.g. [1.87, 3.75, 7.5, 15, 30])
  amplifierChannelWatts?: number; // Rated output wattage per amplifier channel (e.g. 600W)
  poeBudgetWatts?: number; // Total PoE/PoE+ power budget for switches and injectors
  powerConsumptionWatts?: number;
  notes?: string;
  commissioning?: DeviceCommissioningRecord;
}

export type RackWidthFraction = 'full' | 'half' | 'quarter' | 'eighth';

export type RsuShelfRow = 'front' | 'rear';

export type ExtronRsuModel = 'RSU-129' | 'RSU-126' | 'RSU-123';

export type RackAccessoryType =
  | 'blank-solid'
  | 'blank-vented'
  | 'shelf'
  | 'rsu-shelf'
  | 'cable-manager';

export interface RackAccessory {
  id: string;
  name: string;
  type: RackAccessoryType;
  rackUnits: number;
  uStart: number;
  notes?: string;
  /** Extron RSU Universal Rack Shelf specifications (when type === 'rsu-shelf') */
  rsuModel?: ExtronRsuModel;
  rsuDepthInches?: 9.5 | 6.5 | 3.5;
  rsuPartNumber?: string;
  /** Whether Extron False Front Faceplate Kits fill unused front bays (default true for RSU kits) */
  includeFalseFronts?: boolean;
  /** Optional #10-32 rack rail mounting screw override (defaults to EIA-310-E count by RU) */
  rackScrewCount?: number;
}

export type MeasurementSystem = 'imperial' | 'metric';

export type LengthSource = 'manual' | 'estimated';

export type LocationRouteType =
  | 'cable-tray'
  | 'conduit'
  | 'floor-box'
  | 'wall-chase'
  | 'free-air'
  | 'other';

export interface CableLengthEstimate {
  status: 'estimated' | 'unrouted' | 'unresolved';
  sameLocation: boolean;
  routeLocationKeys: string[];
  routeLinkIds: string[];
  routeHorizontalMeters: number;
  routeVerticalMeters: number;
  baseMeters: number;
  endpointLoopTotalMeters: number;
  subtotalMeters: number;
  slackPercent: number;
  slackMeters: number;
  rawMeters: number;
  roundingIncrementMeters: number;
  plannedMeters: number | null;
}

export interface PhysicalLocationNode {
  /** Stable location key derived from the zone name or device location label. */
  key: string;
  /** Diagram position on the Location Map (not a real-world scale). */
  x: number;
  y: number;
}

export interface LocationRouteLink {
  id: string;
  fromLocationKey: string;
  toLocationKey: string;
  horizontalMeters: number;
  verticalMeters: number;
  routeType?: LocationRouteType;
  notes?: string;
}

export interface LengthEstimateSettings {
  /** Default cable length for two endpoints inside the same location. */
  sameLocationMeters: number;
  /** Extra cable length added at each endpoint (service loop). */
  endpointLoopMeters: number;
  /** Extra allowance as a percentage of the route plus loops. */
  slackPercent: number;
  /** Round the final planned length up to this step. Use 0 to disable. */
  roundingIncrementMeters: number;
}

export interface PhysicalLayout {
  nodes: PhysicalLocationNode[];
  links: LocationRouteLink[];
  settings: LengthEstimateSettings;
  /** Last edit timestamp used to pick the newer Location Map during team sync. */
  updatedAt?: string;
}

export interface CableConnection {
  id: string;
  cableIdTag: string; // e.g. "C-VID-01"
  fromDeviceId: string;
  fromPortId: string;
  toDeviceId: string;
  toPortId: string;
  fromSheetId?: string; // Source sheet ID for cross-sheet links
  toSheetId?: string; // Destination sheet ID for cross-sheet links
  isCrossSheet?: boolean; // True when cable connects devices on different drawing sheets
  fromTerminalPoint?: { x: number; y: number }; // Optional off-page connector anchor on source sheet
  toTerminalPoint?: { x: number; y: number }; // Optional off-page connector anchor on destination sheet
  color: string;
  signalCategory: SignalCategory;
  cableType: string; // e.g. "Cat6A F/UTP", "Belden 1505A RG6 SDI", "Canare 2-Conductor", "High-Speed HDMI"
  cableModelId?: string; // ID referencing CableModel (e.g. "belden-2183p")
  cableModelName?: string; // Model name (e.g. "Belden 2183P")
  cableManufacturer?: string; // Manufacturer (e.g. "Belden")
  cablePartNumber?: string; // SKU / Part number (e.g. "2183P 0101000")
  lengthUnit?: 'meters' | 'feet';
  lineStyle: 'orthogonal' | 'curved' | 'direct' | 'wireless';
  lengthMeters?: number;
  /** Where the planned length came from. Missing values are treated as manual/stored. */
  lengthSource?: LengthSource;
  /** Breakdown from the most recently applied Location Map estimate. */
  lengthEstimate?: CableLengthEstimate;
  notes?: string;
  isCustomColor?: boolean;
  waypoints?: { x: number; y: number }[]; // Manual user-defined bend nodes
  fromTerminationDetailId?: string; // Assigned termination detail spec ID at source end (e.g. "109", "131")
  toTerminationDetailId?: string; // Assigned termination detail spec ID at destination end (e.g. "103", "132")
  commissioning?: CableCommissioningRecord;
}

export interface ValidationIssue {
  id: string;
  cableId: string;
  severity: 'error' | 'warning' | 'info';
  title: string;
  message: string;
  recommendation?: string;
  fromDeviceId: string;
  fromPortName: string;
  toDeviceId: string;
  toPortName: string;
  zoneId?: string; // Optional 70V/100V zone reference for 1-click optimization
  /** Set for project preflight checks so the rule can be managed or disabled. */
  ruleId?: PreflightRuleId;
  category?: 'preflight';
}

export type PreflightRuleId =
  | 'duplicate-ip'
  | 'duplicate-hostname'
  | 'duplicate-mac'
  | 'switch-ports'
  | 'poe-budget'
  | 'video-bandwidth'
  | 'video-distance'
  | 'rack-power';

export interface PreflightRuleException {
  reason: string;
  disabledAt?: string;
}

export interface PreflightSettings {
  disabledRules?: Partial<Record<PreflightRuleId, PreflightRuleException>>;
}

export type AnnotationStatus = 'open' | 'resolved' | 'approved';
export type AnnotationKind = 'pin' | 'redline';
export type AnnotationTargetType = 'sheet' | 'device' | 'cable';

export interface AnnotationReply {
  id: string;
  author: string;
  comment: string;
  createdAt: string;
}

export type RedlineShape = 'rectangle' | 'arrow' | 'freehand';

export interface RedlineMarkup {
  shape: RedlineShape;
  points: Array<{ x: number; y: number }>;
  color: string;
  strokeWidth?: number;
}

export interface AnnotationPin {
  id: string;
  x: number;
  y: number;
  author: string;
  comment: string;
  status: AnnotationStatus;
  createdAt: string;
  /** Pin comment (default) or drawn redline markup. */
  kind?: AnnotationKind;
  /** What the comment refers to. Missing targetType means 'sheet' for older data. */
  targetType?: AnnotationTargetType;
  targetId?: string;
  targetLabel?: string;
  replies?: AnnotationReply[];
  redline?: RedlineMarkup;
  resolvedBy?: string;
  resolvedAt?: string;
  approvedBy?: string;
  approvedAt?: string;
  updatedAt?: string;
}

export type CableSymbolCategory = 'textbox' | 'avixa' | 'page-ref';

export type CableSymbolVariant =
  // Text Box variants
  | 'textbox-callout'
  | 'textbox-inline'
  | 'textbox-note'
  // AVIXA Standard Schematic Symbols (AVIXA F501.01 / F502.01)
  | 'avixa-signal-flag'
  | 'avixa-conduit-callout'
  | 'avixa-shield-ground'
  | 'avixa-wall-plate'
  | 'avixa-rack-boundary'
  | 'avixa-inline-pad'
  | 'avixa-bulkhead'
  | 'avixa-bundle-slash'
  // Page Reference / Off-Page Connector Symbols
  | 'page-ref-out'
  | 'page-ref-in'
  | 'page-ref-bi'
  | 'page-ref-detail';

export type TextBoxBorderStyle = 'solid' | 'dashed' | 'none';

export interface CanvasSymbol {
  id: string;
  category: CableSymbolCategory;
  variant: CableSymbolVariant;
  /** Primary display text (e.g. text box content, AVIXA tag like '1" EMT', or sheet ref like 'AV-102') */
  text: string;
  /** Optional secondary line (e.g. signal description, grid zone 'C4', or conductor spec) */
  subtext?: string;
  /** Optional cable ID this symbol is attached to. When set, position tracks the cable path dynamically. */
  attachedCableId?: string | null;
  /** Normalized position along the attached cable polyline [0.05..0.95] */
  cablePositionT?: number;
  /** Offset from cable anchor point (e.g. for leader callouts, text boxes, or above/below cable flags) */
  offsetX?: number;
  offsetY?: number;
  /** World coordinates used when freestanding (not attached to a cable) or as fallback */
  x: number;
  y: number;
  /** Optional target sheet ID for Page Reference symbols to enable click-to-jump */
  targetSheetId?: string;
  /** Optional drawing zone coordinate for Page Reference symbols (e.g. 'B4') */
  sheetZone?: string;
  /** Optional custom stroke/accent color (if omitted and attached to cable, inherits cable color) */
  color?: string;
  /** Whether to inherit color from the attached cable (default true) */
  inheritCableColor?: boolean;
  /** Text box styling */
  borderStyle?: TextBoxBorderStyle;
  fontSize?: number;
  width?: number;
  /** Optional flip direction for directional flags & page references */
  flipped?: boolean;
}

export type LocationZoneKind =
  | 'rack'
  | 'room'
  | 'lectern'
  | 'ceiling'
  | 'wall'
  | 'custom';

export type LocationZoneBorderStyle = 'dashed' | 'dash-dot' | 'dotted' | 'solid';

export interface LocationGroup {
  id: string;
  /** Canonical physical location name shown in header tab (e.g. "AV Rack 01", "Instructor Lectern") */
  name: string;
  /** Optional room, floor, or IDF reference (e.g. "IDF Room 104B") */
  subtitle?: string;
  /** Architectural equipment location category */
  kind: LocationZoneKind;
  /** Grid-snapped world coordinates and dimensions */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Optional custom drafting accent color (defaults to architectural slate) */
  color?: string;
  /** AVIXA boundary line pattern (defaults to 'dashed') */
  borderStyle?: LocationZoneBorderStyle;
  /** Render subtle translucent tint behind enclosed devices (default true) */
  showFill?: boolean;
  /** Prevent accidental move/resize of the boundary box (default false) */
  locked?: boolean;
  /** Automatically update device.location when dropped inside this zone (default true) */
  autoAssignOnDrop?: boolean;
}

export interface CanvasSheet {
  id: string;
  name: string;
  sheetNumber: string; // e.g. "AV-101"
  description: string;
  devices: PlacedDevice[];
  cables: CableConnection[];
  annotations: AnnotationPin[];
  symbols?: CanvasSymbol[];
  locationGroups?: LocationGroup[];
}

export interface RevisionEntry {
  id: string;
  rev: string; // e.g. "0", "A", "B", "1.0"
  date: string; // e.g. "2026-10-12"
  description: string; // e.g. "Initial Schematic Release", "Added 70V speaker tap layout"
  approvedBy: string; // e.g. "CTS-D", "JS"
}

export type BomExtraCategory = 'connector' | 'mount' | 'patch-cord' | 'license' | 'other';

export interface BomPriceEntry {
  /** Unit cost in the project estimating currency. For cables this is the cost per 1,000 ft (305 m) box. */
  unitCost: number;
  supplier?: string;
  partNumber?: string;
}

export interface BomExtraItem {
  id: string;
  category: BomExtraCategory;
  name: string;
  description?: string;
  supplier?: string;
  partNumber?: string;
  unit: string;
  quantity: number;
  unitCost: number;
}

export interface BomEquipmentEstimateLine {
  key: string;
  model: string;
  rawModel: string;
  manufacturer: string;
  category: string;
  qty: number;
  unitCost: number;
  totalCost: number;
}

export interface BomCableEstimateLine {
  key: string;
  modelName: string;
  manufacturer: string;
  signalCategory: string;
  count: number;
  totalMeters: number;
  totalFeet: number;
  spools: number;
  unitCost: number;
  totalCost: number;
}

export interface BomExtraEstimateLine {
  id: string;
  category: BomExtraCategory;
  name: string;
  quantity: number;
  unit: string;
  unitCost: number;
  totalCost: number;
}

export interface BomRevisionSnapshot {
  id: string;
  label: string;
  createdAt: string;
  projectRevision: string;
  currency: string;
  equipment: BomEquipmentEstimateLine[];
  cables: BomCableEstimateLine[];
  extras: BomExtraEstimateLine[];
  labor: { hours: number; rate: number; cost: number };
  totals: {
    equipment: number;
    cables: number;
    extras: number;
    material: number;
    labor: number;
    total: number;
  };
}

export interface BomEstimatingSettings {
  currency: string;
  /** Hourly installation labor rate in the estimating currency. */
  laborRate: number;
  /** Installation labor hours per cable run. */
  cableLaborHoursPerRun: number;
  /** Supplier prices keyed by equipment group key (`manufacturer___model`). */
  equipmentPrices?: Record<string, BomPriceEntry>;
  /** Installation labor hours per unit keyed by equipment group key. */
  equipmentLaborHours?: Record<string, number>;
  /** Supplier prices keyed by cable model/type. Unit cost is per 1,000 ft (305 m) box. */
  cablePrices?: Record<string, BomPriceEntry>;
  /** Connectors, mounts, patch cords, licenses, and other buy-out items. */
  extraItems?: BomExtraItem[];
  /** Saved estimate snapshots used to compare revisions. */
  revisionSnapshots?: BomRevisionSnapshot[];
  updatedAt?: string;
}

export interface ProjectMetadata {
  id: string;
  name: string;
  client: string;
  location: string;
  engineer: string;
  company: string;
  revision: string;
  date: string;
  notes: string;
  revisions?: RevisionEntry[];
  signOff?: {
    signed: boolean;
    signee: string;
    signedAt?: string;
    /** ISO timestamp used to resolve approve/revoke conflicts during team sync. */
    updatedAt?: string;
  };
  commissioningSignOff?: ProjectCommissioningSignOff;
  /** Field test plan and punch list tied to sheets, devices, cables, and ports. */
  fieldTestPlan?: FieldTestPlan;
  /** Project-wide Location Map positions, cable routes, and length rules. */
  physicalLayout?: PhysicalLayout;
  /** Project-wide preflight rule exceptions with written reasons. */
  preflight?: PreflightSettings;
  /** BOM pricing, labor, buy-out items, and saved revision snapshots. */
  bomEstimating?: BomEstimatingSettings;
  /** Last title-block metadata edit timestamp used for team sync conflict resolution. */
  metadataUpdatedAt?: string;
}

export type WorkspaceMode = 'design' | 'commission';

export type CableCommissioningStatus =
  | 'unpulled'
  | 'pulled'
  | 'terminated'
  | 'tested'
  | 'verified'
  | 'fault';

export type ContinuityTestResult = 'not-tested' | 'pass' | 'fail';

export type CommissioningEvidenceKind = 'photo' | 'screenshot' | 'signature';

export interface CommissioningEvidence {
  id: string;
  kind: CommissioningEvidenceKind;
  /** Compressed image or signature PNG as a data URL, stored offline with the project. */
  dataUrl: string;
  caption?: string;
  capturedAt: string;
  capturedBy?: string;
  fileName?: string;
}

export interface CableCommissioningRecord {
  status: CableCommissioningStatus;
  measuredLengthMeters?: number;
  continuityResult?: ContinuityTestResult;
  signalTestNote?: string;
  faultNote?: string;
  testedBy?: string;
  updatedAt?: string;
  /** Field evidence photos, screenshots, and signatures attached to this cable. */
  evidence?: CommissioningEvidence[];
}

export type DeviceCommissioningStatus =
  | 'pending'
  | 'mounted'
  | 'powered'
  | 'configured'
  | 'verified'
  | 'fault';

export interface DeviceCommissioningRecord {
  status: DeviceCommissioningStatus;
  serialNumber?: string;
  macAddress?: string;
  firmwareVersion?: string;
  verifiedIp?: string;
  installedLocation?: string;
  verifiedBy?: string;
  updatedAt?: string;
  notes?: string;
  /** Field evidence photos, screenshots, and signatures attached to this device. */
  evidence?: CommissioningEvidence[];
}

export interface ProjectCommissioningSignOff {
  leadTechnician?: string;
  clientRepresentative?: string;
  commissioningDate?: string;
  acceptanceStatus?: 'in-progress' | 'conditional' | 'accepted';
  generalNotes?: string;
}

export type FieldTestCategory =
  | 'functional'
  | 'continuity'
  | 'signal'
  | 'audio'
  | 'display'
  | 'network'
  | 'control'
  | 'power'
  | 'safety'
  | 'other';

export type FieldTestStatus = 'planned' | 'passed' | 'failed' | 'blocked';
export type FieldTestTargetType = 'sheet' | 'device' | 'cable' | 'port';

export interface FieldTestTarget {
  sheetId: string;
  targetType: FieldTestTargetType;
  deviceId?: string;
  portId?: string;
  portDirection?: 'input' | 'output';
  cableId?: string;
  /** Last known label used as a fallback when the target was removed. */
  targetLabel?: string;
}

export interface FieldTestCase {
  id: string;
  title: string;
  description?: string;
  category: FieldTestCategory;
  target: FieldTestTarget;
  status: FieldTestStatus;
  expectedResult?: string;
  actualResult?: string;
  testedBy?: string;
  testedAt?: string;
  evidence?: CommissioningEvidence[];
  createdAt: string;
  updatedAt: string;
}

export type PunchSeverity = 'low' | 'medium' | 'high' | 'critical';
export type PunchItemStatus = 'open' | 'in-progress' | 'resolved';

export interface PunchListItem {
  id: string;
  title: string;
  description?: string;
  severity: PunchSeverity;
  status: PunchItemStatus;
  target: FieldTestTarget;
  assignedTo?: string;
  dueDate?: string;
  resolutionNote?: string;
  resolvedBy?: string;
  resolvedAt?: string;
  evidence?: CommissioningEvidence[];
  sourceTestId?: string;
  createdAt: string;
  updatedAt: string;
  createdBy?: string;
}

export interface FieldTestPlan {
  tests: FieldTestCase[];
  punchItems: PunchListItem[];
  updatedAt?: string;
}

export interface CableColorStandard {
  id: string;
  name: string;
  description: string;
  mapping: Record<SignalCategory, string>;
}
