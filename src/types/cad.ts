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
  notes?: string;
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
}

export interface AnnotationPin {
  id: string;
  x: number;
  y: number;
  author: string;
  comment: string;
  status: 'open' | 'resolved' | 'approved';
  createdAt: string;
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
  };
  commissioningSignOff?: ProjectCommissioningSignOff;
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

export interface CableCommissioningRecord {
  status: CableCommissioningStatus;
  measuredLengthMeters?: number;
  continuityResult?: ContinuityTestResult;
  signalTestNote?: string;
  faultNote?: string;
  testedBy?: string;
  updatedAt?: string;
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
}

export interface ProjectCommissioningSignOff {
  leadTechnician?: string;
  clientRepresentative?: string;
  commissioningDate?: string;
  acceptanceStatus?: 'in-progress' | 'conditional' | 'accepted';
  generalNotes?: string;
}

export interface CableColorStandard {
  id: string;
  name: string;
  description: string;
  mapping: Record<SignalCategory, string>;
}
