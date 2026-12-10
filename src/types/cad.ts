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
  rackWidth?: 'full' | 'half' | 'quarter';
  rackHorizontalPosition?: number;
  speakerTapWatts?: number; // Current 70V/100V transformer tap wattage
  speakerVoltageMode?: '70v' | '100v'; // Constant-voltage system mode
  availableTaps?: number[]; // Available multi-tap selector options (e.g. [1.87, 3.75, 7.5, 15, 30])
  amplifierChannelWatts?: number; // Rated output wattage per amplifier channel (e.g. 600W)
  notes?: string;
}

export interface PlacedDevice {
  id: string;
  templateId: string;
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
  rackWidth?: 'full' | 'half' | 'quarter';
  rackHorizontalPosition?: number;
  speakerTapWatts?: number; // Current 70V/100V transformer tap wattage
  speakerVoltageMode?: '70v' | '100v'; // Constant-voltage system mode
  availableTaps?: number[]; // Available multi-tap selector options (e.g. [1.87, 3.75, 7.5, 15, 30])
  amplifierChannelWatts?: number; // Rated output wattage per amplifier channel (e.g. 600W)
  notes?: string;
}

export type RackAccessoryType = 'blank-solid' | 'blank-vented' | 'shelf' | 'cable-manager';

export interface RackAccessory {
  id: string;
  name: string;
  type: RackAccessoryType;
  rackUnits: number;
  uStart: number;
  notes?: string;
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

export interface CanvasSheet {
  id: string;
  name: string;
  sheetNumber: string; // e.g. "AV-101"
  description: string;
  devices: PlacedDevice[];
  cables: CableConnection[];
  annotations: AnnotationPin[];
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
}

export interface CableColorStandard {
  id: string;
  name: string;
  description: string;
  mapping: Record<SignalCategory, string>;
}
