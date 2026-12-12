import {
  CableConnection,
  EuroblockDisplayMode,
  EuroblockPin,
  PortDefinition,
} from '../types/cad';

export interface WireColorOption {
  code: string;
  label: string;
  stroke: string;
}

export const WIRE_COLOR_OPTIONS: WireColorOption[] = [
  { code: 'RED', label: 'Red (RED)', stroke: '#f87171' },
  { code: 'WHT', label: 'White (WHT)', stroke: '#f1f5f9' },
  { code: 'BLU', label: 'Blue (BLU)', stroke: '#60a5fa' },
  { code: 'BLK', label: 'Black (BLK)', stroke: '#94a3b8' },
  { code: 'SH', label: 'Shield (SH)', stroke: '#64748b' },
  { code: 'GRN', label: 'Green (GRN)', stroke: '#4ade80' },
  { code: 'YEL', label: 'Yellow (YEL)', stroke: '#facc15' },
  { code: 'ORG', label: 'Orange (ORG)', stroke: '#fb923c' },
  { code: 'BRN', label: 'Brown (BRN)', stroke: '#d97706' },
  { code: 'VIO', label: 'Violet (VIO)', stroke: '#c084fc' },
  { code: 'GRY', label: 'Gray (GRY)', stroke: '#cbd5e1' },
  { code: 'PNK', label: 'Pink (PNK)', stroke: '#f472b6' },
  { code: 'NC', label: 'No Connect (NC)', stroke: '#475569' },
  { code: '', label: 'Unlabeled (—)', stroke: '#cbd5e1' },
];

export type WireColorSchemeId = 'crestron' | 'standard-av' | 'extron-serial' | 'clear';

export interface WireColorScheme {
  id: WireColorSchemeId;
  name: string;
  shortLabel: string;
  preview: string;
}

export const EUROBLOCK_COLOR_SCHEMES: WireColorScheme[] = [
  {
    id: 'crestron',
    name: 'Crestron (RED / WHT / BLU / BLK / SH)',
    shortLabel: 'Crestron',
    preview: 'RED · WHT · BLU · BLK · SH',
  },
  {
    id: 'standard-av',
    name: 'Standard AV Audio (RED / BLK / SH / WHT / GRN)',
    shortLabel: 'Standard AV',
    preview: 'RED · BLK · SH · WHT · GRN',
  },
  {
    id: 'extron-serial',
    name: 'Extron Serial / Control (RED / WHT / SH / BLU / BLK)',
    shortLabel: 'Extron',
    preview: 'RED · WHT · SH · BLU · BLK',
  },
  {
    id: 'clear',
    name: 'Clear Wire Colors',
    shortLabel: 'Clear',
    preview: 'Unlabeled',
  },
];

// --- STANDARD PRO-AV & EXTRON / CRESTRON PINOUT CONSTANTS ---

export const CS5_STEREO_AUDIO_PINS: EuroblockPin[] = [
  { pinNumber: 1, label: 'L+', wireColor: 'RED' },
  { pinNumber: 2, label: 'L-', wireColor: 'BLK' },
  { pinNumber: 3, label: 'GND', wireColor: 'SH' },
  { pinNumber: 4, label: 'R+', wireColor: 'WHT' },
  { pinNumber: 5, label: 'R-', wireColor: 'GRN' },
];

export const CS5_RS232_IR_PINS: EuroblockPin[] = [
  { pinNumber: 1, label: 'TX', wireColor: 'WHT' },
  { pinNumber: 2, label: 'RX', wireColor: 'RED' },
  { pinNumber: 3, label: 'GND', wireColor: 'SH' },
  { pinNumber: 4, label: 'IR S', wireColor: 'GRN' },
  { pinNumber: 5, label: 'IR G', wireColor: 'BLK' },
];

// Extron IPCP Pro 250 xi rear-panel silkscreen pinouts
export const CS5_EXTRON_COM_PINS: EuroblockPin[] = [
  { pinNumber: 1, label: 'Tx', wireColor: 'RED' },
  { pinNumber: 2, label: 'Rx', wireColor: 'WHT' },
  { pinNumber: 3, label: 'G', wireColor: 'SH' },
  { pinNumber: 4, label: 'RTS', wireColor: 'BLU' },
  { pinNumber: 5, label: 'CTS', wireColor: 'BLK' },
];

export const CS3_EXTRON_COM_PINS: EuroblockPin[] = [
  { pinNumber: 1, label: 'Tx', wireColor: 'RED' },
  { pinNumber: 2, label: 'Rx', wireColor: 'BLK' },
  { pinNumber: 3, label: 'G', wireColor: 'SH' },
];

export const CS5_EXTRON_DIO_PINS: EuroblockPin[] = [
  { pinNumber: 1, label: '1', wireColor: 'RED' },
  { pinNumber: 2, label: '2', wireColor: 'WHT' },
  { pinNumber: 3, label: '3', wireColor: 'BLU' },
  { pinNumber: 4, label: '4', wireColor: 'GRN' },
  { pinNumber: 5, label: 'G', wireColor: 'BLK' },
];

export const CS3_EXTRON_VOL_PINS: EuroblockPin[] = [
  { pinNumber: 1, label: 'V', wireColor: 'RED' },
  { pinNumber: 2, label: 'C', wireColor: 'WHT' },
  { pinNumber: 3, label: 'G', wireColor: 'BLK' },
];

export const CS3_EXTRON_RELAYS_PINS: EuroblockPin[] = [
  { pinNumber: 1, label: '1', wireColor: 'RED' },
  { pinNumber: 2, label: '2', wireColor: 'WHT' },
  { pinNumber: 3, label: 'C', wireColor: 'BLK' },
];

export const CS4_EXTRON_EBUS_PINS: EuroblockPin[] = [
  { pinNumber: 1, label: '+V', wireColor: 'RED' },
  { pinNumber: 2, label: '+S', wireColor: 'WHT' },
  { pinNumber: 3, label: '-S', wireColor: 'BLU' },
  { pinNumber: 4, label: 'G', wireColor: 'BLK' },
];

export const CS2_EXTRON_IRS_PINS: EuroblockPin[] = [
  { pinNumber: 1, label: 'S', wireColor: 'RED' },
  { pinNumber: 2, label: 'G', wireColor: 'BLK' },
];

export const CS2_DC_POWER_PINS: EuroblockPin[] = [
  { pinNumber: 1, label: '+', wireColor: 'RED' },
  { pinNumber: 2, label: '-', wireColor: 'BLK' },
];

// Crestron standard pinouts
export const CS5_CRESTRON_COM_PINS: EuroblockPin[] = [
  { pinNumber: 1, label: 'TX', wireColor: 'RED' },
  { pinNumber: 2, label: 'RX', wireColor: 'WHT' },
  { pinNumber: 3, label: 'RTS', wireColor: 'BLU' },
  { pinNumber: 4, label: 'CTS', wireColor: 'BLK' },
  { pinNumber: 5, label: 'GND', wireColor: 'SH' },
];

export const CS4_CRESTRON_CRESNET_PINS: EuroblockPin[] = [
  { pinNumber: 1, label: '24V', wireColor: 'RED' },
  { pinNumber: 2, label: 'Y', wireColor: 'WHT' },
  { pinNumber: 3, label: 'Z', wireColor: 'BLU' },
  { pinNumber: 4, label: 'G', wireColor: 'BLK' },
];

export const CS3_BALANCED_MONO_PINS: EuroblockPin[] = [
  { pinNumber: 1, label: '+', wireColor: 'RED' },
  { pinNumber: 2, label: '-', wireColor: 'BLK' },
  { pinNumber: 3, label: 'GND', wireColor: 'SH' },
];

export const CS3_RS232_PINS: EuroblockPin[] = [
  { pinNumber: 1, label: 'TX', wireColor: 'RED' },
  { pinNumber: 2, label: 'RX', wireColor: 'BLK' },
  { pinNumber: 3, label: 'GND', wireColor: 'SH' },
];

export const CS2_SPEAKER_70V_PINS: EuroblockPin[] = [
  { pinNumber: 1, label: '70V+', wireColor: 'RED' },
  { pinNumber: 2, label: 'COM-', wireColor: 'BLK' },
];

export const CS2_SPEAKER_STD_PINS: EuroblockPin[] = [
  { pinNumber: 1, label: '+', wireColor: 'RED' },
  { pinNumber: 2, label: '-', wireColor: 'BLK' },
];

export const CS2_CONTROL_PINS: EuroblockPin[] = [
  { pinNumber: 1, label: 'S/+', wireColor: 'RED' },
  { pinNumber: 2, label: 'G/-', wireColor: 'BLK' },
];

export interface EuroblockPinoutPreset {
  id: string;
  label: string;
  pins: EuroblockPin[];
}

export const EUROBLOCK_PINOUT_PRESETS: EuroblockPinoutPreset[] = [
  { id: 'extron-stereo-cs5', label: 'Extron Stereo Audio (CS-5 · L+ L- GND R+ R-)', pins: CS5_STEREO_AUDIO_PINS },
  { id: 'extron-com1-cs5', label: 'Extron COM 1 (CS-5 · Tx Rx G RTS CTS)', pins: CS5_EXTRON_COM_PINS },
  { id: 'extron-com2-cs3', label: 'Extron COM 2 (CS-3 · Tx Rx G)', pins: CS3_EXTRON_COM_PINS },
  { id: 'extron-rs232-ir-cs5', label: 'Extron DTP RS-232/IR (CS-5 · TX RX GND IR S/G)', pins: CS5_RS232_IR_PINS },
  { id: 'extron-dio-cs5', label: 'Extron Digital I/O (CS-5 · 1 2 3 4 G)', pins: CS5_EXTRON_DIO_PINS },
  { id: 'extron-ebus-cs4', label: 'Extron eBUS (CS-4 · +V +S -S G)', pins: CS4_EXTRON_EBUS_PINS },
  { id: 'extron-vol-cs3', label: 'Extron VOL (CS-3 · V C G)', pins: CS3_EXTRON_VOL_PINS },
  { id: 'extron-relays-cs3', label: 'Extron Relays (CS-3 · 1 2 C)', pins: CS3_EXTRON_RELAYS_PINS },
  { id: 'extron-irs-cs2', label: 'Extron IR/S (CS-2 · S G)', pins: CS2_EXTRON_IRS_PINS },
  { id: 'crestron-com-cs5', label: 'Crestron COM (CS-5 · TX RX RTS CTS GND)', pins: CS5_CRESTRON_COM_PINS },
  { id: 'crestron-cresnet-cs4', label: 'Crestron Cresnet (CS-4 · 24V Y Z G)', pins: CS4_CRESTRON_CRESNET_PINS },
  { id: 'balanced-mono-cs3', label: 'Balanced Mic / Mono Audio (CS-3 · + - GND)', pins: CS3_BALANCED_MONO_PINS },
  { id: 'speaker-70v-cs2', label: '70V / 100V Speaker Output (CS-2 · 70V+ COM-)', pins: CS2_SPEAKER_70V_PINS },
  { id: 'dc-power-cs2', label: '12V / 24V DC Power (CS-2 · + -)', pins: CS2_DC_POWER_PINS },
];

/**
 * Checks whether a pin label represents a Ground / Shield / Drain terminal.
 */
function isGroundOrShieldLabel(label: string): boolean {
  const clean = label.trim().toUpperCase();
  return clean === 'G' || clean === 'GND' || clean === 'SH' || clean === 'SHD' || clean === 'SHIELD';
}

/**
 * Applies a standardized AV wire color convention (Crestron, Standard AV, Extron, or Clear)
 * to an existing pin list while preserving the user's custom pin numbers and pin labels.
 *
 * Crestron 5-wire convention uses Red, White, Blue, Black, Shield:
 * - For 2-pin: RED, BLK
 * - For 3-pin: RED, WHT, SH (or BLK if no ground)
 * - For 4-pin (e.g. Cresnet): RED, WHT, BLU, BLK
 * - For 5-pin+: assigns SH to the first ground/shield pin (if labeled G/GND) and
 *   fills signal pins in Crestron order RED, WHT, BLU, BLK, GRN, YEL, ORG, BRN.
 */
export function applyColorSchemeToPins(
  pins: EuroblockPin[],
  schemeId: WireColorSchemeId
): EuroblockPin[] {
  if (schemeId === 'clear') {
    return pins.map((p) => ({ ...p, wireColor: '' }));
  }

  if (schemeId === 'crestron') {
    if (pins.length === 2) {
      const palette = ['RED', 'BLK'];
      return pins.map((p, idx) => ({ ...p, wireColor: palette[idx] || 'BLK' }));
    }
    if (pins.length === 4) {
      // Classic 4-conductor Crestron Cresnet / eBUS order
      const palette = ['RED', 'WHT', 'BLU', 'BLK'];
      return pins.map((p, idx) => ({ ...p, wireColor: palette[idx] || 'BLK' }));
    }
    const signalPalette = ['RED', 'WHT', 'BLU', 'BLK', 'GRN', 'YEL', 'ORG', 'BRN'];
    const gndIndex = pins.findIndex((p) => isGroundOrShieldLabel(p.label));
    let sigCursor = 0;
    return pins.map((p, idx) => {
      if (pins.length >= 3 && idx === gndIndex) {
        return { ...p, wireColor: 'SH' };
      }
      if (pins.length === 5 && gndIndex === -1 && idx === 4) {
        return { ...p, wireColor: 'SH' };
      }
      const color = signalPalette[sigCursor % signalPalette.length];
      sigCursor++;
      return { ...p, wireColor: color };
    });
  }

  if (schemeId === 'extron-serial') {
    const signalPalette = ['RED', 'WHT', 'BLU', 'BLK', 'GRN', 'YEL', 'ORG', 'BRN'];
    const gndIndex = pins.findIndex((p) => isGroundOrShieldLabel(p.label));
    if (pins.length === 2) {
      return pins.map((p, idx) => ({ ...p, wireColor: idx === 0 ? 'RED' : 'BLK' }));
    }
    let sigCursor = 0;
    return pins.map((p, idx) => {
      if (idx === gndIndex && pins.length >= 3 && pins.length !== 4) {
        return { ...p, wireColor: 'SH' };
      }
      const color = signalPalette[sigCursor % signalPalette.length];
      sigCursor++;
      return { ...p, wireColor: color };
    });
  }

  // 'standard-av': RED, BLK, SH, WHT, GRN, BLU, YEL, ORG
  const stdSignalPalette = ['RED', 'BLK', 'WHT', 'GRN', 'BLU', 'YEL', 'ORG', 'BRN'];
  const gndIndex = pins.findIndex((p) => isGroundOrShieldLabel(p.label));
  if (pins.length === 2) {
    return pins.map((p, idx) => ({ ...p, wireColor: idx === 0 ? 'RED' : 'BLK' }));
  }
  let sigCursor = 0;
  return pins.map((p, idx) => {
    if (idx === gndIndex && pins.length >= 3) {
      return { ...p, wireColor: 'SH' };
    }
    const color = stdSignalPalette[sigCursor % stdSignalPalette.length];
    sigCursor++;
    return { ...p, wireColor: color };
  });
}

/**
 * Resizes a CS-X Euroblock pinout to `targetCount` poles (clamped 2..8),
 * preserving existing pin labels and wire colors for retained positions.
 */
export function resizeEuroblockPins(
  currentPins: EuroblockPin[],
  targetCount: number
): EuroblockPin[] {
  const count = Math.max(2, Math.min(8, Math.round(targetCount)));
  const fallbackColors = ['RED', 'WHT', 'BLU', 'BLK', 'SH', 'GRN', 'YEL', 'ORG'];
  const result: EuroblockPin[] = [];

  for (let i = 0; i < count; i++) {
    const existing = currentPins[i];
    if (existing) {
      result.push({ ...existing, pinNumber: i + 1 });
    } else {
      result.push({
        pinNumber: i + 1,
        label: `P${i + 1}`,
        wireColor: fallbackColors[i % fallbackColors.length],
      });
    }
  }
  return result;
}

/**
 * Returns true if the port terminates on a Captive Screw (Euroblock) connector.
 */
export function isEuroblockPort(port: PortDefinition): boolean {
  return (
    port.connectorType === 'Euroblock' ||
    Boolean(port.euroblockPins && port.euroblockPins.length > 0)
  );
}

/**
 * Resolves the exact captive screw pinout for any Euroblock port.
 * Uses explicit `port.euroblockPins` when defined, otherwise infers standard
 * pro-AV commercial pinouts (CS-2, CS-3, CS-4, CS-5) from signal category and label.
 */
export function getEuroblockPins(port: PortDefinition): EuroblockPin[] | null {
  if (port.euroblockPins && port.euroblockPins.length > 0) {
    return port.euroblockPins;
  }
  if (port.connectorType !== 'Euroblock') {
    return null;
  }

  const lowerName = `${port.name} ${port.description || ''}`.toLowerCase();

  if (port.signalCategory === 'power') {
    return CS2_DC_POWER_PINS;
  }

  if (port.signalCategory === 'audio-speaker') {
    if (port.voltageOrLevel === 'speaker-70v' || lowerName.includes('70v') || lowerName.includes('100v')) {
      return CS2_SPEAKER_70V_PINS;
    }
    return CS2_SPEAKER_STD_PINS;
  }

  if (port.signalCategory === 'control') {
    if (lowerName.includes('ebus')) {
      return CS4_EXTRON_EBUS_PINS;
    }
    if (lowerName.includes('cresnet')) {
      return CS4_CRESTRON_CRESNET_PINS;
    }
    if (lowerName.includes('digital i/o') || lowerName.includes('digital io')) {
      return CS5_EXTRON_DIO_PINS;
    }
    if (lowerName.includes('relay')) {
      return CS3_EXTRON_RELAYS_PINS;
    }
    if (lowerName.includes('rs-232') && lowerName.includes('ir')) {
      return CS5_RS232_IR_PINS;
    }
    if (lowerName.includes('rs-232') || lowerName.includes('com') || lowerName.includes('serial')) {
      return CS3_RS232_PINS;
    }
    return CS2_CONTROL_PINS;
  }

  if (port.signalCategory === 'audio-mic') {
    return CS3_BALANCED_MONO_PINS;
  }

  if (port.signalCategory === 'audio-line') {
    const isStereoOrDual =
      lowerName.includes('l/r') ||
      lowerName.includes('stereo') ||
      lowerName.includes('1-2') ||
      lowerName.includes('3-4') ||
      lowerName.includes('fixed') ||
      lowerName.includes('var') ||
      lowerName.includes('aud in') ||
      lowerName.includes('audio in');
    return isStereoOrDual ? CS5_STEREO_AUDIO_PINS : CS3_BALANCED_MONO_PINS;
  }

  return CS3_BALANCED_MONO_PINS;
}

/**
 * Returns the standardized short external connector tag rendered on the device border.
 * Euroblocks are normalized strictly to CS-X (Captive Screw - Number of Slots).
 */
export function getShortConnectorTag(port: PortDefinition): string {
  if (port.connectorLabel) {
    return port.connectorLabel;
  }
  if (isEuroblockPort(port)) {
    const pins = getEuroblockPins(port);
    return `CS-${pins ? pins.length : 3}`;
  }

  switch (port.connectorType) {
    case 'DisplayPort':
      return 'DP';
    case 'HDBaseT':
      return 'HDBT';
    case 'IEC-AC':
      return 'IEC';
    case 'DC-Barrel':
      return 'DC';
    case 'Speakon':
      return 'NL4';
    case 'RS-232':
      return 'DB9';
    case 'Relay':
      return 'RLY';
    default:
      return port.connectorType;
  }
}

/**
 * Strips redundant inline connector suffixes from legacy port names
 * (e.g., "AUD IN 1-2 (Euroblock)" -> "AUD IN 1-2") so inside labels stay clean
 * now that connector types live cleanly on the device border.
 */
export function getCleanPortLabel(port: PortDefinition): string {
  return port.name
    .replace(/\s*\((?:euroblock|rj45|hdmi|xlr|3\.5mm|usb-b|usb-c|rs-232)\)\s*$/i, '')
    .trim();
}

/**
 * Determines whether a Euroblock port should render expanded (showing individual
 * pin slots, signal functions, conductor wire colors, and jacket capsule) or compact (CS-X tab).
 */
export function shouldExpandEuroblock(
  port: PortDefinition,
  isWired: boolean,
  mode: EuroblockDisplayMode = 'wired'
): boolean {
  if (!isEuroblockPort(port)) return false;
  if (typeof port.isExpanded === 'boolean') return port.isExpanded;
  if (mode === 'expanded') return true;
  if (mode === 'collapsed') return false;
  return isWired;
}

/**
 * Returns the odd number of 20px CAD grid rows spanned by an expanded CS-X block
 * so the central cable exit point ALWAYS sits strictly on a 20px grid line.
 * - CS-2 / CS-3: 3 grid rows (60px band, center at row + 1)
 * - CS-4 / CS-5: 5 grid rows (100px band, center at row + 2)
 * - CS-6 / CS-7: 7 grid rows (140px band, center at row + 3)
 * - CS-8: 9 grid rows (180px band, center at row + 4)
 */
export function getExpandedEuroblockRowSpan(pinCount: number): number {
  if (pinCount <= 3) return 3;
  return pinCount % 2 === 1 ? pinCount : pinCount + 1;
}

/**
 * Maps standard AV conductor color abbreviations to crisp dark-CAD stroke tints.
 */
export function getConductorStrokeColor(wireColor?: string): string {
  const code = (wireColor || '').trim().toUpperCase();
  const match = WIRE_COLOR_OPTIONS.find((opt) => opt.code === code);
  if (match) return match.stroke;
  switch (code) {
    case 'SHD':
    case 'DRN':
    case 'SHIELD':
      return '#64748b';
    default:
      return '#cbd5e1';
  }
}

/**
 * Returns true if a pin is marked Not Connected (NC).
 */
export function isNoConnectPin(pin: EuroblockPin): boolean {
  return (pin.wireColor || '').trim().toUpperCase() === 'NC';
}

/**
 * Builds a lookup of wired port IDs per device from the active sheet's cables.
 */
export function buildWiredPortMap(cables: CableConnection[]): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  for (const cable of cables) {
    if (!map.has(cable.fromDeviceId)) map.set(cable.fromDeviceId, new Set());
    if (!map.has(cable.toDeviceId)) map.set(cable.toDeviceId, new Set());
    map.get(cable.fromDeviceId)!.add(cable.fromPortId);
    map.get(cable.toDeviceId)!.add(cable.toPortId);
  }
  return map;
}
