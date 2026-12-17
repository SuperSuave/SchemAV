import {
  CableConnection,
  CanvasSheet,
  ConnectorType,
  PlacedDevice,
  PortDefinition,
  SignalCategory,
} from '../types/cad';
import { getEuroblockPins, isEuroblockPort } from '../utils/euroblock';
import { getUniqueProjectCables } from '../utils/commissioning';

export type TerminationCategoryId =
  | 'audio-phoenix'
  | 'audio-jack'
  | 'audio-xlr'
  | 'control-phoenix'
  | 'rj45-data';

export type TerminationGeometry =
  | 'phoenix'
  | 'trs'
  | 'ts'
  | 'rca'
  | 'xlr-m'
  | 'xlr-f'
  | 'db9'
  | 'rj45-plug'
  | 'rj45-keystone';

export type CollarColorKey = 'black' | 'blue' | 'purple' | 'strain-black';

export interface TerminationPinSpec {
  terminal: string; // e.g. "+", "-", "G", "TX", "RX", "TIP", "RING", "PIN 2"
  wireColor: string; // e.g. "RED", "BLK", "SHIELD", "WHT", "GRN", "NC"
  wireLabel: string; // Display text next to wire (e.g. "RED", "BLACK", "SHIELD", "N/C", "BLACK/SHIELD")
  isShield?: boolean;
  isNc?: boolean;
  liftedShield?: boolean; // Folded back & wire-tied or left loose in connector
  jumperToIndex?: number; // 0-based index of pin jumpered to (e.g. shield jumpered to "-" on unbalanced input)
  cableGroup?: 0 | 1; // For 2-cable dual-jacket terminations (e.g. 103, 109, 124)
  groupLabel?: string; // Optional outer bracket label (e.g. "L", "R", "1", "2")
}

export interface TerminationDetailSpec {
  id: string;
  code: string; // Standard CAD detail number (e.g. "101", "109", "122A", "131")
  sheetRef: 'C-01' | 'C-02';
  title: string;
  shortTitle: string;
  category: TerminationCategoryId;
  geometry: TerminationGeometry;
  collarColor: CollarColorKey;
  collarLabel: string;
  shieldMode: 'tied' | 'lifted' | 'none' | 'drain-grounded';
  dualCable?: boolean;
  isShieldedRj45?: boolean;
  stripSpecs: {
    bareConductor: string;
    clearShrink?: string;
    collarLength: string;
    labelOffset: string;
    jacketStrip?: string;
  };
  pins: TerminationPinSpec[];
  workmanshipNotes: string[];
  recommendedFor: string;
  matchingConnectors: ConnectorType[];
  matchingSignals: SignalCategory[];
  searchAliases?: string[];
}

export const TERMINATION_CATEGORIES: {
  id: TerminationCategoryId;
  label: string;
  sheetRef: 'C-01' | 'C-02';
  description: string;
}[] = [
  {
    id: 'audio-phoenix',
    label: 'Audio Captive Screw',
    sheetRef: 'C-01',
    description: 'Speaker, balanced, and unbalanced captive-screw audio terminations (101–111)',
  },
  {
    id: 'audio-jack',
    label: 'TRS / TS / RCA',
    sheetRef: 'C-01',
    description: '3.5mm TRS, 1/4" TRS/TS, and RCA plug solder terminations (112–116)',
  },
  {
    id: 'audio-xlr',
    label: '3-Pin XLR',
    sheetRef: 'C-01',
    description: 'Balanced 3-pin XLR Male & Female with shield tied or lifted (117–120)',
  },
  {
    id: 'control-phoenix',
    label: 'Control / eBUS / DB9',
    sheetRef: 'C-02',
    description: 'IR, Digital I/O, Relays, RS-232 Captive Screw, DB9, and Extron eBUS (121–128)',
  },
  {
    id: 'rj45-data',
    label: 'RJ45 & XTP/DTP 568B',
    sheetRef: 'C-02',
    description: 'Standard Cat6 and shielded XTP/DTP 22 plugs & keystones (129–132)',
  },
];

export const COLLAR_COLOR_META: Record<
  CollarColorKey,
  { hex: string; strokeHex: string; label: string; shortLabel: string }
> = {
  black: {
    hex: '#1e293b',
    strokeHex: '#64748b',
    label: 'Black Heat Shrink Collar Tubing',
    shortLabel: 'Black Collar',
  },
  blue: {
    hex: '#0284c7',
    strokeHex: '#38bdf8',
    label: 'Blue Heat Shrink Collar Tubing',
    shortLabel: 'Blue Collar',
  },
  purple: {
    hex: '#7c3aed',
    strokeHex: '#a78bfa',
    label: 'Purple Heat Shrink Collar Tubing',
    shortLabel: 'Purple Collar',
  },
  'strain-black': {
    hex: '#0f172a',
    strokeHex: '#94a3b8',
    label: '3:1 Black Heat Shrink Strain Relief',
    shortLabel: '3:1 Strain Relief',
  },
};

export const WORKMANSHIP_LEGEND_RULES = [
  {
    spec: '3/16" / 1/4"',
    title: 'Bare Conductor Strip (Zero Visible Copper)',
    detail: 'Strip 3/16" for 3.5mm captive screw & solder cups (1/4" for 5.08mm speaker blocks); seat fully so NO bare copper is visible once assembled. Do not tin captive screw leads.',
  },
  {
    spec: '1/4"',
    title: 'Colored Heat Shrink Collar Overhang',
    detail: 'Blue = All Audio (Speaker, Line & Mic) · Purple = Control / Relay / RS-232 / eBUS · 3:1 Black = RJ45. On XLR, leave 1/4"–1/2" exposed past housing boot.',
  },
  {
    spec: '1"',
    title: 'Heat Shrink Collar Tubing Length',
    detail: 'Shrink 1" colored collar over jacket break (1/4" overhang past jacket edge) and clear sleeve on shield/drain. Always capture outer jacket in connector strain relief.',
  },
  {
    spec: '1/4"',
    title: 'Self-Laminating Wire Label Gap',
    detail: 'Place repeating Cable ID label 1/4" behind collar tubing (1" wrap, closest to connector).',
  },
];

const T568B_PLUG_BOTTOM_PINS: TerminationPinSpec[] = [
  { terminal: '8', wireColor: 'BRN', wireLabel: '8. BROWN' },
  { terminal: '7', wireColor: 'BRN/WHT', wireLabel: '7. BROWN/WHITE' },
  { terminal: '6', wireColor: 'GRN', wireLabel: '6. GREEN' },
  { terminal: '5', wireColor: 'BLU/WHT', wireLabel: '5. BLUE/WHITE' },
  { terminal: '4', wireColor: 'BLU', wireLabel: '4. BLUE' },
  { terminal: '3', wireColor: 'GRN/WHT', wireLabel: '3. GREEN/WHITE' },
  { terminal: '2', wireColor: 'ORG', wireLabel: '2. ORANGE' },
  { terminal: '1', wireColor: 'ORG/WHT', wireLabel: '1. ORANGE/WHITE' },
];

const T568B_KEYSTONE_PINS: TerminationPinSpec[] = [
  { terminal: '1', wireColor: 'ORG/WHT', wireLabel: '1. ORANGE/WHITE' },
  { terminal: '2', wireColor: 'ORG', wireLabel: '2. ORANGE' },
  { terminal: '3', wireColor: 'GRN/WHT', wireLabel: '3. GREEN/WHITE' },
  { terminal: '4', wireColor: 'BLU', wireLabel: '4. BLUE' },
  { terminal: '5', wireColor: 'BLU/WHT', wireLabel: '5. BLUE/WHITE' },
  { terminal: '6', wireColor: 'GRN', wireLabel: '6. GREEN' },
  { terminal: '7', wireColor: 'BRN/WHT', wireLabel: '7. BROWN/WHITE' },
  { terminal: '8', wireColor: 'BRN', wireLabel: '8. BROWN' },
];

export const TERMINATION_DETAILS: TerminationDetailSpec[] = [
  // ===================== C-01: AUDIO CAPTIVE SCREW (101–111) =====================
  {
    id: '101',
    code: '101',
    sheetRef: 'C-01',
    title: 'MONO SPEAKER – 2-POLE CAPTIVE SCREW',
    shortTitle: 'Mono Speaker (2-Pole Captive Screw)',
    category: 'audio-phoenix',
    geometry: 'phoenix',
    collarColor: 'blue',
    collarLabel: 'BLUE HEAT SHRINK COLLAR TUBING',
    shieldMode: 'none',
    stripSpecs: { bareConductor: '1/4"', jacketStrip: '3/4"–1"', collarLength: '1/4"', clearShrink: 'N/A', labelOffset: '1/4"' },
    pins: [
      { terminal: '-', wireColor: 'BLK', wireLabel: 'BLACK' },
      { terminal: '+', wireColor: 'RED', wireLabel: 'RED' },
    ],
    workmanshipNotes: [
      'Maintain consistent polarity (+ RED, - BLACK) across all 70V and 8-ohm speaker runs.',
      'Strip 3/4"–1" outer jacket and 1/4" bare conductor for 5.08mm speaker blocks; do NOT tin stranded wire.',
      'Seat fully so NO bare copper is visible outside the captive screw cage; apply 1" blue collar (1/4" overhang).',
    ],
    recommendedFor: '70V/100V or 8-ohm amplifier & ceiling/wall speaker 2-pole captive screw terminals',
    matchingConnectors: ['Euroblock'],
    matchingSignals: ['audio-speaker'],
    searchAliases: ['phoenix', 'euroblock', 'cs-2', 'speaker'],
  },
  {
    id: '102',
    code: '102',
    sheetRef: 'C-01',
    title: 'MONO SPEAKER – 3-POLE CAPTIVE SCREW (SHIELD TIED)',
    shortTitle: 'Mono Speaker (3-Pole, Shield Tied)',
    category: 'audio-phoenix',
    geometry: 'phoenix',
    collarColor: 'blue',
    collarLabel: 'BLUE HEAT SHRINK COLLAR TUBING',
    shieldMode: 'tied',
    stripSpecs: { bareConductor: '1/4"', jacketStrip: '3/4"–1"', collarLength: '1/4"', clearShrink: 'Clear Sleeve', labelOffset: '1/4"' },
    pins: [
      { terminal: 'G', wireColor: 'SH', wireLabel: 'SHIELD', isShield: true },
      { terminal: '-', wireColor: 'BLK', wireLabel: 'BLACK' },
      { terminal: '+', wireColor: 'RED', wireLabel: 'RED' },
    ],
    workmanshipNotes: [
      'Strip 3/4"–1" outer jacket and 1/4" bare conductor (5.08mm block); do NOT tin; NO bare copper visible once seated.',
      'Sleeve drain/shield in clear heat shrink before landing on G terminal.',
      'Use 1" blue heat-shrink collar tubing (1/4" overhang) for all audio terminations.',
    ],
    recommendedFor: 'Shielded speaker or line-level 3-pole captive screw runs with ground tied',
    matchingConnectors: ['Euroblock'],
    matchingSignals: ['audio-speaker'],
    searchAliases: ['phoenix', 'euroblock', 'cs-3', 'speaker'],
  },
  {
    id: '103',
    code: '103',
    sheetRef: 'C-01',
    title: 'STEREO BALANCED – 5-POLE CAPTIVE SCREW (SHIELD LIFTED)',
    shortTitle: 'Stereo Balanced (5-Pole, Shield Lifted)',
    category: 'audio-phoenix',
    geometry: 'phoenix',
    collarColor: 'blue',
    collarLabel: 'BLUE HEAT SHRINK COLLAR TUBING',
    shieldMode: 'lifted',
    dualCable: true,
    stripSpecs: { bareConductor: '3/16"', collarLength: '1/4"', clearShrink: 'Lifted / Tied', labelOffset: '1/4"' },
    pins: [
      { terminal: '-', wireColor: 'BLK', wireLabel: 'BLACK', cableGroup: 0, groupLabel: 'R' },
      { terminal: '+', wireColor: 'RED', wireLabel: 'RED', cableGroup: 0, groupLabel: 'R' },
      { terminal: 'G', wireColor: 'NC', wireLabel: 'N/C', isShield: true, isNc: true, liftedShield: true, cableGroup: 0 },
      { terminal: '-', wireColor: 'BLK', wireLabel: 'BLACK', cableGroup: 1, groupLabel: 'L' },
      { terminal: '+', wireColor: 'RED', wireLabel: 'RED', cableGroup: 1, groupLabel: 'L' },
    ],
    workmanshipNotes: [
      'Fold both drain/shields back cleanly over jacket and secure with wire tie under blue heat shrink.',
      'Leave G terminal unconnected (N/C) at the receiving/far end to prevent ground loops.',
      'Label both L and R stereo cable jackets 1/4" behind collar tubing.',
    ],
    recommendedFor: 'Balanced stereo line audio inputs (receiving end) on switchers & DSPs',
    matchingConnectors: ['Euroblock'],
    matchingSignals: ['audio-line'],
    searchAliases: ['phoenix', 'euroblock', 'cs-5', 'stereo'],
  },
  {
    id: '104',
    code: '104',
    sheetRef: 'C-01',
    title: 'STEREO UNBALANCED INPUT – 5-POLE CAPTIVE SCREW',
    shortTitle: 'Stereo Unbalanced Input (5-Pole)',
    category: 'audio-phoenix',
    geometry: 'phoenix',
    collarColor: 'blue',
    collarLabel: 'BLUE HEAT SHRINK COLLAR TUBING',
    shieldMode: 'tied',
    stripSpecs: { bareConductor: '3/16"', collarLength: '1/4"', clearShrink: 'Clear Sleeve', labelOffset: '1/4"' },
    pins: [
      { terminal: '-', wireColor: 'SH', wireLabel: 'SHIELD (JUMPER)', isShield: true, jumperToIndex: 2, groupLabel: 'R' },
      { terminal: '+', wireColor: 'BLK', wireLabel: 'BLACK', groupLabel: 'R' },
      { terminal: 'G', wireColor: 'SH', wireLabel: 'SHIELD', isShield: true },
      { terminal: '-', wireColor: 'SH', wireLabel: 'SHIELD (JUMPER)', isShield: true, jumperToIndex: 2, groupLabel: 'L' },
      { terminal: '+', wireColor: 'RED', wireLabel: 'RED', groupLabel: 'L' },
    ],
    workmanshipNotes: [
      'Jumper G (shield) cleanly to both L- and R- terminals on unbalanced stereo inputs.',
      'Red lands on L+, Black lands on R+; sleeve exposed shield wire in clear heat shrink.',
    ],
    recommendedFor: 'Unbalanced consumer stereo sources (3.5mm/RCA) feeding balanced 5-pole captive screw inputs',
    matchingConnectors: ['Euroblock'],
    matchingSignals: ['audio-line'],
    searchAliases: ['phoenix', 'euroblock', 'cs-5', 'unbalanced'],
  },
  {
    id: '105',
    code: '105',
    sheetRef: 'C-01',
    title: 'MONO BALANCED – 3-POLE CAPTIVE SCREW (SHIELD LIFTED)',
    shortTitle: 'Mono Balanced (3-Pole, Shield Lifted)',
    category: 'audio-phoenix',
    geometry: 'phoenix',
    collarColor: 'blue',
    collarLabel: 'BLUE HEAT SHRINK COLLAR TUBING',
    shieldMode: 'lifted',
    stripSpecs: { bareConductor: '3/16"', collarLength: '1/4"', clearShrink: 'Lifted / Tied', labelOffset: '1/4"' },
    pins: [
      { terminal: 'G', wireColor: 'NC', wireLabel: 'N/C', isShield: true, isNc: true, liftedShield: true },
      { terminal: '-', wireColor: 'BLK', wireLabel: 'BLACK' },
      { terminal: '+', wireColor: 'RED', wireLabel: 'RED' },
    ],
    workmanshipNotes: [
      'Fold shield back over jacket, insulate/secure with wire tie, and leave G terminal N/C.',
      'Use at the receiving end of balanced mono line runs (tie shield at source end via Detail 108).',
    ],
    recommendedFor: 'Balanced mono line audio inputs (receiving end) to break ground loops',
    matchingConnectors: ['Euroblock'],
    matchingSignals: ['audio-line'],
    searchAliases: ['phoenix', 'euroblock', 'cs-3', 'mono'],
  },
  {
    id: '106',
    code: '106',
    sheetRef: 'C-01',
    title: 'MONO UNBALANCED INPUT – 3-POLE CAPTIVE SCREW',
    shortTitle: 'Mono Unbalanced Input (3-Pole)',
    category: 'audio-phoenix',
    geometry: 'phoenix',
    collarColor: 'blue',
    collarLabel: 'BLUE HEAT SHRINK COLLAR TUBING',
    shieldMode: 'tied',
    stripSpecs: { bareConductor: '3/16"', collarLength: '1/4"', clearShrink: 'Clear Sleeve', labelOffset: '1/4"' },
    pins: [
      { terminal: 'G', wireColor: 'SH', wireLabel: 'SHIELD', isShield: true },
      { terminal: '-', wireColor: 'SH', wireLabel: 'SHIELD (JUMPER)', isShield: true, jumperToIndex: 0 },
      { terminal: '+', wireColor: 'RED', wireLabel: 'RED' },
    ],
    workmanshipNotes: [
      'Tie shield/drain to G and jumper directly to the (-) terminal for unbalanced input reference.',
      'Land signal hot conductor (RED) on (+) terminal.',
    ],
    recommendedFor: 'Unbalanced mono input feeding a 3-pole balanced captive screw terminal',
    matchingConnectors: ['Euroblock'],
    matchingSignals: ['audio-line'],
    searchAliases: ['phoenix', 'euroblock', 'cs-3', 'unbalanced'],
  },
  {
    id: '107',
    code: '107',
    sheetRef: 'C-01',
    title: 'MONO UNBALANCED OUTPUT – 3-POLE CAPTIVE SCREW',
    shortTitle: 'Mono Unbalanced Output (3-Pole)',
    category: 'audio-phoenix',
    geometry: 'phoenix',
    collarColor: 'blue',
    collarLabel: 'BLUE HEAT SHRINK COLLAR TUBING',
    shieldMode: 'tied',
    stripSpecs: { bareConductor: '3/16"', collarLength: '1/4"', clearShrink: 'Clear Sleeve', labelOffset: '1/4"' },
    pins: [
      { terminal: 'G', wireColor: 'SH', wireLabel: 'SHIELD', isShield: true },
      { terminal: '-', wireColor: 'NC', wireLabel: 'N/C', isNc: true },
      { terminal: '+', wireColor: 'RED', wireLabel: 'RED' },
    ],
    workmanshipNotes: [
      'NEVER short (-) to G on an active balanced output stage—leave (-) terminal N/C!',
      'Land (+) hot to RED and shield/return to G.',
    ],
    recommendedFor: 'Balanced mono captive screw output driving an unbalanced destination (RCA/TS)',
    matchingConnectors: ['Euroblock'],
    matchingSignals: ['audio-line'],
    searchAliases: ['phoenix', 'euroblock', 'cs-3', 'unbalanced'],
  },
  {
    id: '108',
    code: '108',
    sheetRef: 'C-01',
    title: 'BALANCED I/O – 3-POLE CAPTIVE SCREW (SHIELD TIED)',
    shortTitle: 'Balanced I/O (3-Pole, Shield Tied)',
    category: 'audio-phoenix',
    geometry: 'phoenix',
    collarColor: 'blue',
    collarLabel: 'BLUE HEAT SHRINK COLLAR TUBING',
    shieldMode: 'tied',
    stripSpecs: { bareConductor: '3/16"', collarLength: '1/4"', clearShrink: 'Clear Sleeve', labelOffset: '1/4"' },
    pins: [
      { terminal: 'G', wireColor: 'SH', wireLabel: 'SHIELD', isShield: true },
      { terminal: '-', wireColor: 'BLK', wireLabel: 'BLACK' },
      { terminal: '+', wireColor: 'RED', wireLabel: 'RED' },
    ],
    workmanshipNotes: [
      'Standard 3-pole balanced mic/line termination with shield tied to G.',
      'Always keep shield tied at BOTH ends on phantom-powered (+48V) microphone circuits.',
      'Sleeve drain wire in clear heat shrink and use blue collar tubing (1/4" overhang).',
    ],
    recommendedFor: 'Balanced microphones (+48V phantom) and source-end mono balanced line outputs',
    matchingConnectors: ['Euroblock'],
    matchingSignals: ['audio-mic', 'audio-line'],
    searchAliases: ['phoenix', 'euroblock', 'cs-3', 'mic'],
  },
  {
    id: '109',
    code: '109',
    sheetRef: 'C-01',
    title: 'STEREO BALANCED – 5-POLE CAPTIVE SCREW (SHIELD TIED)',
    shortTitle: 'Stereo Balanced (5-Pole, Shield Tied)',
    category: 'audio-phoenix',
    geometry: 'phoenix',
    collarColor: 'blue',
    collarLabel: 'BLUE HEAT SHRINK COLLAR TUBING',
    shieldMode: 'tied',
    dualCable: true,
    stripSpecs: { bareConductor: '3/16"', collarLength: '1/4"', clearShrink: 'Clear Sleeve', labelOffset: '1/4"' },
    pins: [
      { terminal: '-', wireColor: 'BLK', wireLabel: 'BLACK', cableGroup: 0, groupLabel: 'R' },
      { terminal: '+', wireColor: 'RED', wireLabel: 'RED', cableGroup: 0, groupLabel: 'R' },
      { terminal: 'G', wireColor: 'SH', wireLabel: 'SHIELD (BOTH)', isShield: true, cableGroup: 0 },
      { terminal: '-', wireColor: 'BLK', wireLabel: 'BLACK', cableGroup: 1, groupLabel: 'L' },
      { terminal: '+', wireColor: 'RED', wireLabel: 'RED', cableGroup: 1, groupLabel: 'L' },
    ],
    workmanshipNotes: [
      'Twist both L and R drain wires together inside clear heat-shrink sleeve before landing on shared G.',
      'Apply blue heat-shrink collar tubing to both jackets; label each jacket 1/4" behind collar.',
    ],
    recommendedFor: 'Balanced stereo line audio outputs (source/rack end) on switchers & DSPs',
    matchingConnectors: ['Euroblock'],
    matchingSignals: ['audio-line'],
    searchAliases: ['phoenix', 'euroblock', 'cs-5', 'stereo'],
  },
  {
    id: '110',
    code: '110',
    sheetRef: 'C-01',
    title: 'STEREO UNBALANCED OUTPUT – 5-POLE CAPTIVE SCREW',
    shortTitle: 'Stereo Unbalanced Output (5-Pole)',
    category: 'audio-phoenix',
    geometry: 'phoenix',
    collarColor: 'blue',
    collarLabel: 'BLUE HEAT SHRINK COLLAR TUBING',
    shieldMode: 'tied',
    stripSpecs: { bareConductor: '3/16"', collarLength: '1/4"', clearShrink: 'Clear Sleeve', labelOffset: '1/4"' },
    pins: [
      { terminal: '-', wireColor: 'NC', wireLabel: 'N/C', isNc: true, groupLabel: 'R' },
      { terminal: '+', wireColor: 'BLK', wireLabel: 'BLACK', groupLabel: 'R' },
      { terminal: 'G', wireColor: 'SH', wireLabel: 'SHIELD', isShield: true },
      { terminal: '-', wireColor: 'NC', wireLabel: 'N/C', isNc: true, groupLabel: 'L' },
      { terminal: '+', wireColor: 'RED', wireLabel: 'RED', groupLabel: 'L' },
    ],
    workmanshipNotes: [
      'Leave both L- and R- terminals unconnected (N/C) to avoid shorting active output drivers.',
      'Land L+ (RED), R+ (BLACK), and shared Shield on G.',
    ],
    recommendedFor: 'Balanced 5-pole stereo captive screw output feeding an unbalanced stereo input (3.5mm/RCA)',
    matchingConnectors: ['Euroblock'],
    matchingSignals: ['audio-line'],
    searchAliases: ['phoenix', 'euroblock', 'cs-5', 'unbalanced'],
  },
  {
    id: '111',
    code: '111',
    sheetRef: 'C-01',
    title: 'STEREO BALANCED TO MONO – 5-POLE CAPTIVE SCREW',
    shortTitle: 'Stereo Balanced to Mono (5-Pole)',
    category: 'audio-phoenix',
    geometry: 'phoenix',
    collarColor: 'blue',
    collarLabel: 'BLUE HEAT SHRINK COLLAR TUBING',
    shieldMode: 'tied',
    stripSpecs: { bareConductor: '3/16"', collarLength: '1/4"', clearShrink: 'Clear Sleeve', labelOffset: '1/4"' },
    pins: [
      { terminal: '-', wireColor: 'BLK', wireLabel: 'BLACK', groupLabel: 'R' },
      { terminal: '+', wireColor: 'NC', wireLabel: 'N/C', isNc: true, groupLabel: 'R' },
      { terminal: 'G', wireColor: 'SH', wireLabel: 'SHIELD', isShield: true },
      { terminal: '-', wireColor: 'NC', wireLabel: 'N/C', isNc: true, groupLabel: 'L' },
      { terminal: '+', wireColor: 'RED', wireLabel: 'RED', groupLabel: 'L' },
    ],
    workmanshipNotes: [
      'Used where a single balanced stereo captive screw output feeds a mono bridged/summed path per shop standard.',
      'Sleeve drain wire in clear heat shrink and dress unused pins cleanly with zero exposed copper.',
    ],
    recommendedFor: 'Stereo balanced captive screw output adapted into a mono balanced run',
    matchingConnectors: ['Euroblock'],
    matchingSignals: ['audio-line'],
    searchAliases: ['phoenix', 'euroblock', 'cs-5', 'mono'],
  },

  // ===================== C-01: TRS / TS / RCA (112–116) =====================
  {
    id: '112',
    code: '112',
    sheetRef: 'C-01',
    title: '3.5mm TRS',
    shortTitle: '3.5mm TRS Plug',
    category: 'audio-jack',
    geometry: 'trs',
    collarColor: 'blue',
    collarLabel: 'BLUE HEAT SHRINK COLLAR TUBING',
    shieldMode: 'tied',
    stripSpecs: { bareConductor: '3/16"', jacketStrip: '3/8"–1/2"', collarLength: '1/4"', clearShrink: 'Clear Sleeve', labelOffset: '1/4"' },
    pins: [
      { terminal: 'TIP', wireColor: 'RED', wireLabel: 'RED (TIP)' },
      { terminal: 'RING', wireColor: 'BLK', wireLabel: 'BLACK (RING)' },
      { terminal: 'SLEEVE', wireColor: 'SH', wireLabel: 'SHIELD', isShield: true },
    ],
    workmanshipNotes: [
      'Tip = Left (RED), Ring = Right (BLACK), Sleeve = Ground/Shield.',
      'Strip 3/8"–1/2" outer jacket and 3/16" bare; crimp strain-relief tabs onto outer jacket—NO bare copper visible.',
      'Apply blue heat-shrink collar tubing behind barrel and repeating label 1/4" back.',
    ],
    recommendedFor: 'Laptop/BYOD 3.5mm stereo audio cables and unbalanced aux jacks',
    matchingConnectors: ['3.5mm'],
    matchingSignals: ['audio-line'],
  },
  {
    id: '113',
    code: '113',
    sheetRef: 'C-01',
    title: '1/4" TRS (SHIELD TIED)',
    shortTitle: '1/4" TRS (Shield Tied)',
    category: 'audio-jack',
    geometry: 'trs',
    collarColor: 'blue',
    collarLabel: 'BLUE HEAT SHRINK COLLAR TUBING',
    shieldMode: 'tied',
    stripSpecs: { bareConductor: '3/16"', jacketStrip: '5/8"', collarLength: '1/4"', clearShrink: 'Clear Sleeve', labelOffset: '1/4"' },
    pins: [
      { terminal: 'TIP', wireColor: 'RED', wireLabel: 'RED (TIP)' },
      { terminal: 'RING', wireColor: 'BLK', wireLabel: 'BLACK (RING)' },
      { terminal: 'SLEEVE', wireColor: 'SH', wireLabel: 'SHIELD', isShield: true },
    ],
    workmanshipNotes: [
      'Tip = Hot (+) / Left (RED), Ring = Cold (-) / Right (BLACK), Sleeve = Shield.',
      'Strip 5/8" outer jacket and 3/16" bare; capture jacket in strain relief with NO bare copper visible.',
      'Slip insulating sleeve inside connector shell before threading barrel.',
    ],
    recommendedFor: 'Balanced mono or unbalanced stereo 1/4" TRS runs (source end)',
    matchingConnectors: ['3.5mm'],
    matchingSignals: ['audio-line', 'audio-mic'],
  },
  {
    id: '114',
    code: '114',
    sheetRef: 'C-01',
    title: '1/4" TRS (SHIELD LIFTED)',
    shortTitle: '1/4" TRS (Shield Lifted)',
    category: 'audio-jack',
    geometry: 'trs',
    collarColor: 'blue',
    collarLabel: 'BLUE HEAT SHRINK COLLAR TUBING',
    shieldMode: 'lifted',
    stripSpecs: { bareConductor: '3/16"', jacketStrip: '5/8"', collarLength: '1/4"', clearShrink: 'Clear Sleeve', labelOffset: '1/4"' },
    pins: [
      { terminal: 'TIP', wireColor: 'RED', wireLabel: 'RED (TIP)' },
      { terminal: 'RING', wireColor: 'BLK', wireLabel: 'BLACK (RING)' },
      { terminal: 'SLEEVE', wireColor: 'NC', wireLabel: 'SHIELD LIFTED', isShield: true, isNc: true, liftedShield: true },
    ],
    workmanshipNotes: [
      'Strip 5/8" outer jacket and 3/16" bare; capture outer jacket in strain relief with NO bare copper visible.',
      'Insulate drain/shield in clear heat shrink and leave loose inside connector shell so it cannot contact sleeve lug.',
      'Use at receiving end of balanced 1/4" TRS interconnect to prevent hum.',
    ],
    recommendedFor: 'Balanced 1/4" TRS receiving end requiring ground lift',
    matchingConnectors: ['3.5mm'],
    matchingSignals: ['audio-line'],
  },
  {
    id: '115',
    code: '115',
    sheetRef: 'C-01',
    title: '1/4" TS',
    shortTitle: '1/4" TS Plug',
    category: 'audio-jack',
    geometry: 'ts',
    collarColor: 'blue',
    collarLabel: 'BLUE HEAT SHRINK COLLAR TUBING',
    shieldMode: 'tied',
    stripSpecs: { bareConductor: '3/16"', jacketStrip: '5/8"', collarLength: '1/4"', clearShrink: 'Clear Sleeve', labelOffset: '1/4"' },
    pins: [
      { terminal: 'TIP', wireColor: 'RED', wireLabel: 'RED (TIP)' },
      { terminal: 'SLEEVE', wireColor: 'SH', wireLabel: 'SHIELD', isShield: true },
    ],
    workmanshipNotes: [
      'Unbalanced mono TS plug: Tip = Signal (RED), Sleeve = Shield/Ground.',
      'Strip 5/8" outer jacket and 3/16" bare; sleeve drain in clear heat shrink; NO bare copper visible.',
    ],
    recommendedFor: 'Unbalanced mono instrument or line-level 1/4" TS connections',
    matchingConnectors: ['3.5mm'],
    matchingSignals: ['audio-line'],
  },
  {
    id: '116',
    code: '116',
    sheetRef: 'C-01',
    title: 'RCA',
    shortTitle: 'RCA Plug',
    category: 'audio-jack',
    geometry: 'rca',
    collarColor: 'blue',
    collarLabel: 'BLUE HEAT SHRINK COLLAR TUBING',
    shieldMode: 'tied',
    stripSpecs: { bareConductor: '3/16"', jacketStrip: '1/2"', collarLength: '1/4"', clearShrink: 'Clear Sleeve', labelOffset: '1/4"' },
    pins: [
      { terminal: 'TIP', wireColor: 'RED', wireLabel: 'RED (TIP)' },
      { terminal: 'SLEEVE', wireColor: 'SH', wireLabel: 'SHIELD', isShield: true },
    ],
    workmanshipNotes: [
      'Center pin (Tip) = RED signal conductor; Outer barrel/tab = SHIELD.',
      'Strip 1/2" outer jacket and 3/16" bare; capture jacket in strain relief with NO bare copper visible.',
      'Verify zero solder bridge between center pin cup and outer ground skirt with continuity meter.',
    ],
    recommendedFor: 'Unbalanced consumer audio players, assisted listening, and legacy RCA inputs',
    matchingConnectors: ['RCA'],
    matchingSignals: ['audio-line'],
  },

  // ===================== C-01: 3-PIN XLR (117–120) =====================
  {
    id: '117',
    code: '117',
    sheetRef: 'C-01',
    title: '3 PIN XLR MALE',
    shortTitle: '3-Pin XLR Male (Shield Tied)',
    category: 'audio-xlr',
    geometry: 'xlr-m',
    collarColor: 'blue',
    collarLabel: 'BLUE HEAT SHRINK COLLAR TUBING',
    shieldMode: 'tied',
    stripSpecs: { bareConductor: '3/16"', jacketStrip: '5/8"–3/4"', collarLength: '1/4"–1/2"', clearShrink: 'Clear Sleeve', labelOffset: '1/4"' },
    pins: [
      { terminal: 'PIN 1', wireColor: 'SH', wireLabel: 'SHIELD (PIN 1)', isShield: true },
      { terminal: 'PIN 2', wireColor: 'RED', wireLabel: 'RED (PIN 2)' },
      { terminal: 'PIN 3', wireColor: 'BLK', wireLabel: 'BLACK (PIN 3)' },
    ],
    workmanshipNotes: [
      'AES14 standard: Pin 1 = Shield, Pin 2 = Hot (+ RED), Pin 3 = Cold (- BLACK).',
      'Strip 5/8"–3/4" outer jacket and 3/16" bare; chuck must clamp outer jacket with NO bare copper visible.',
      'Leave 1/4"–1/2" of blue heat shrink exposed past connector housing; do NOT jumper Pin 1 to shell.',
    ],
    recommendedFor: 'Microphone inputs, balanced XLR wall plates, and mixer/DSP XLR outputs',
    matchingConnectors: ['XLR'],
    matchingSignals: ['audio-mic', 'audio-line'],
  },
  {
    id: '118',
    code: '118',
    sheetRef: 'C-01',
    title: '3 PIN XLR MALE (SHIELD LIFTED)',
    shortTitle: '3-Pin XLR Male (Shield Lifted)',
    category: 'audio-xlr',
    geometry: 'xlr-m',
    collarColor: 'blue',
    collarLabel: 'BLUE HEAT SHRINK COLLAR TUBING',
    shieldMode: 'lifted',
    stripSpecs: { bareConductor: '3/16"', jacketStrip: '5/8"–3/4"', collarLength: '1/4"–1/2"', clearShrink: 'Clear Sleeve', labelOffset: '1/4"' },
    pins: [
      { terminal: 'PIN 1', wireColor: 'NC', wireLabel: 'SHIELD (PIN 1) — LEAVE LOOSE', isShield: true, isNc: true, liftedShield: true },
      { terminal: 'PIN 2', wireColor: 'RED', wireLabel: 'RED (PIN 2)' },
      { terminal: 'PIN 3', wireColor: 'BLK', wireLabel: 'BLACK (PIN 3)' },
    ],
    workmanshipNotes: [
      'Strip 5/8"–3/4" outer jacket and 3/16" bare; leave 1/4"–1/2" blue heat shrink exposed past housing; NO bare copper visible.',
      'Insulate Shield (Pin 1) in clear heat shrink and leave loose inside connector shell.',
      'For line-level balanced interconnects only—never lift shield on +48V phantom mic runs.',
    ],
    recommendedFor: 'Line-level balanced XLR Male receiving end requiring shield lift',
    matchingConnectors: ['XLR'],
    matchingSignals: ['audio-line'],
  },
  {
    id: '119',
    code: '119',
    sheetRef: 'C-01',
    title: '3 PIN XLR FEMALE',
    shortTitle: '3-Pin XLR Female (Shield Tied)',
    category: 'audio-xlr',
    geometry: 'xlr-f',
    collarColor: 'blue',
    collarLabel: 'BLUE HEAT SHRINK COLLAR TUBING',
    shieldMode: 'tied',
    stripSpecs: { bareConductor: '3/16"', jacketStrip: '5/8"–3/4"', collarLength: '1/4"–1/2"', clearShrink: 'Clear Sleeve', labelOffset: '1/4"' },
    pins: [
      { terminal: 'PIN 1', wireColor: 'SH', wireLabel: 'SHIELD (PIN 1)', isShield: true },
      { terminal: 'PIN 2', wireColor: 'RED', wireLabel: 'RED (PIN 2)' },
      { terminal: 'PIN 3', wireColor: 'BLK', wireLabel: 'BLACK (PIN 3)' },
    ],
    workmanshipNotes: [
      'Note mirrored pin face on XLR Female: Pin 1 (left), Pin 2 (right), Pin 3 (bottom center).',
      'Strip 5/8"–3/4" outer jacket and 3/16" bare; chuck must clamp outer jacket with NO bare copper visible.',
      'Leave 1/4"–1/2" of blue heat shrink exposed past connector housing and place label 1/4" back.',
    ],
    recommendedFor: 'Microphone outputs, balanced XLR sources, and active speaker inputs',
    matchingConnectors: ['XLR'],
    matchingSignals: ['audio-mic', 'audio-line'],
  },
  {
    id: '120',
    code: '120',
    sheetRef: 'C-01',
    title: '3 PIN XLR FEMALE (SHIELD LIFTED)',
    shortTitle: '3-Pin XLR Female (Shield Lifted)',
    category: 'audio-xlr',
    geometry: 'xlr-f',
    collarColor: 'blue',
    collarLabel: 'BLUE HEAT SHRINK COLLAR TUBING',
    shieldMode: 'lifted',
    stripSpecs: { bareConductor: '3/16"', jacketStrip: '5/8"–3/4"', collarLength: '1/4"–1/2"', clearShrink: 'Clear Sleeve', labelOffset: '1/4"' },
    pins: [
      { terminal: 'PIN 1', wireColor: 'NC', wireLabel: 'SHIELD (PIN 1) — LEAVE LOOSE', isShield: true, isNc: true, liftedShield: true },
      { terminal: 'PIN 2', wireColor: 'RED', wireLabel: 'RED (PIN 2)' },
      { terminal: 'PIN 3', wireColor: 'BLK', wireLabel: 'BLACK (PIN 3)' },
    ],
    workmanshipNotes: [
      'Strip 5/8"–3/4" outer jacket and 3/16" bare; leave 1/4"–1/2" blue heat shrink exposed past housing; NO bare copper visible.',
      'Insulate Shield (Pin 1) in clear heat shrink and leave loose inside connector shell.',
      'Use only on line-level interconnects to eliminate 60Hz ground loops.',
    ],
    recommendedFor: 'Line-level balanced XLR Female receiving end requiring ground lift',
    matchingConnectors: ['XLR'],
    matchingSignals: ['audio-line'],
  },

  // ===================== C-02: CONTROL / RELAY / eBUS / DB9 (121–128) =====================
  {
    id: '121',
    code: '121',
    sheetRef: 'C-02',
    title: 'IR EMITTER – 2-POLE CAPTIVE SCREW',
    shortTitle: 'IR Emitter (2-Pole Captive Screw)',
    category: 'control-phoenix',
    geometry: 'phoenix',
    collarColor: 'purple',
    collarLabel: 'PURPLE HEAT SHRINK COLLAR TUBING',
    shieldMode: 'none',
    stripSpecs: { bareConductor: '3/16"', collarLength: '1/4"', labelOffset: '1/4"' },
    pins: [
      { terminal: 'G', wireColor: 'BLK', wireLabel: 'BLACK' },
      { terminal: 'S', wireColor: 'RED', wireLabel: 'RED' },
    ],
    workmanshipNotes: [
      'Signal (S) = RED (striped wire on emitter lead), Ground (G) = BLACK.',
      'Apply 1" purple heat-shrink collar tubing (1/4" overhang) to identify control wiring.',
    ],
    recommendedFor: 'Extron/Crestron 2-pole IR/S control ports driving IR emitters',
    matchingConnectors: ['Euroblock'],
    matchingSignals: ['control'],
    searchAliases: ['phoenix', 'euroblock', 'cs-2', 'ir'],
  },
  {
    id: '122A',
    code: '122A',
    sheetRef: 'C-02',
    title: 'DIGITAL I/O – 2-POLE CAPTIVE SCREW',
    shortTitle: 'Digital I/O (2-Pole Captive Screw)',
    category: 'control-phoenix',
    geometry: 'phoenix',
    collarColor: 'purple',
    collarLabel: 'PURPLE HEAT SHRINK COLLAR TUBING',
    shieldMode: 'none',
    stripSpecs: { bareConductor: '3/16"', collarLength: '1/4"', labelOffset: '1/4"' },
    pins: [
      { terminal: 'I/O', wireColor: 'GRN', wireLabel: 'GREEN' },
      { terminal: 'G', wireColor: 'WHT', wireLabel: 'WHITE' },
    ],
    workmanshipNotes: [
      'Terminate Digital I/O contact closure / sensor pairs cleanly with purple control collar (1/4" overhang).',
      'Verify pull-up / sense voltage configuration in control processor.',
    ],
    recommendedFor: 'Occupancy sensors, screen limit switches, and contact-closure Digital I/O',
    matchingConnectors: ['Euroblock'],
    matchingSignals: ['control'],
    searchAliases: ['phoenix', 'euroblock', 'cs-2', '122', 'dio'],
  },
  {
    id: '122B',
    code: '122B',
    sheetRef: 'C-02',
    title: 'SINGLE RELAY – 2-POLE CAPTIVE SCREW',
    shortTitle: 'Single Relay (2-Pole Captive Screw)',
    category: 'control-phoenix',
    geometry: 'phoenix',
    collarColor: 'purple',
    collarLabel: 'PURPLE HEAT SHRINK COLLAR TUBING',
    shieldMode: 'none',
    stripSpecs: { bareConductor: '3/16"', collarLength: '1/4"', labelOffset: '1/4"' },
    pins: [
      { terminal: 'C', wireColor: 'BLK', wireLabel: 'BLACK' },
      { terminal: 'NO', wireColor: 'RED', wireLabel: 'RED' },
    ],
    workmanshipNotes: [
      'Low-voltage dry contact closure only—verify relay current rating before connecting.',
      'Apply 1" purple collar tubing (1/4" overhang) and repeating Cable ID label 1/4" back.',
    ],
    recommendedFor: 'Single-channel relay triggers (shades, screen relays, lighting triggers)',
    matchingConnectors: ['Euroblock', 'Relay'],
    matchingSignals: ['control'],
    searchAliases: ['phoenix', 'euroblock', 'cs-2', '122', 'relay'],
  },
  {
    id: '123',
    code: '123',
    sheetRef: 'C-02',
    title: 'DUAL RELAY (SHARED COMMON) – 3-POLE CAPTIVE SCREW',
    shortTitle: 'Dual Relay Shared Common (3-Pole)',
    category: 'control-phoenix',
    geometry: 'phoenix',
    collarColor: 'purple',
    collarLabel: 'PURPLE HEAT SHRINK COLLAR TUBING',
    shieldMode: 'tied',
    stripSpecs: { bareConductor: '3/16"', collarLength: '1/4"', clearShrink: 'Clear Sleeve', labelOffset: '1/4"' },
    pins: [
      { terminal: 'C', wireColor: 'SH', wireLabel: 'SHIELD', isShield: true },
      { terminal: '2', wireColor: 'BLK', wireLabel: 'BLACK' },
      { terminal: '1', wireColor: 'RED', wireLabel: 'RED' },
    ],
    workmanshipNotes: [
      'Used for Up/Down projection screen low-voltage relays sharing a common return (C).',
      'Pin 1 = UP (RED), Pin 2 = DOWN (BLACK), C = Common (SHIELD/3rd conductor).',
    ],
    recommendedFor: 'Extron 3-pole dual relay ports (1 / 2 / C) controlling motorized screens or lifts',
    matchingConnectors: ['Euroblock', 'Relay'],
    matchingSignals: ['control'],
    searchAliases: ['phoenix', 'euroblock', 'cs-3', 'relay'],
  },
  {
    id: '124',
    code: '124',
    sheetRef: 'C-02',
    title: 'DUAL RELAY (SEPARATE COMMON) – 4-POLE CAPTIVE SCREW',
    shortTitle: 'Dual Relay Separate Common (4-Pole)',
    category: 'control-phoenix',
    geometry: 'phoenix',
    collarColor: 'purple',
    collarLabel: 'PURPLE HEAT SHRINK COLLAR TUBING',
    shieldMode: 'none',
    dualCable: true,
    stripSpecs: { bareConductor: '3/16"', collarLength: '1/4"', labelOffset: '1/4"' },
    pins: [
      { terminal: 'C', wireColor: 'BLK', wireLabel: 'BLACK', cableGroup: 0, groupLabel: '2' },
      { terminal: 'NO', wireColor: 'RED', wireLabel: 'RED', cableGroup: 0, groupLabel: '2' },
      { terminal: 'C', wireColor: 'BLK', wireLabel: 'BLACK', cableGroup: 1, groupLabel: '1' },
      { terminal: 'NO', wireColor: 'RED', wireLabel: 'RED', cableGroup: 1, groupLabel: '1' },
    ],
    workmanshipNotes: [
      'Two independent isolated relay circuits landing on a 4-pole captive screw block.',
      'Apply purple heat-shrink collar (1/4" overhang) and separate Cable ID labels to both jackets.',
    ],
    recommendedFor: '4-pole isolated dual relay blocks driving two separate dry-contact loads',
    matchingConnectors: ['Euroblock', 'Relay'],
    matchingSignals: ['control'],
    searchAliases: ['phoenix', 'euroblock', 'cs-4', 'relay'],
  },
  {
    id: '125',
    code: '125',
    sheetRef: 'C-02',
    title: 'DUAL RELAY (TIED COMMON) – 4-POLE CAPTIVE SCREW',
    shortTitle: 'Dual Relay Tied Common (4-Pole)',
    category: 'control-phoenix',
    geometry: 'phoenix',
    collarColor: 'purple',
    collarLabel: 'PURPLE HEAT SHRINK COLLAR TUBING',
    shieldMode: 'tied',
    stripSpecs: { bareConductor: '3/16"', collarLength: '1/4"', clearShrink: 'Clear Sleeve', labelOffset: '1/4"' },
    pins: [
      { terminal: 'C1', wireColor: 'SH', wireLabel: 'SHIELD (JUMPER)', isShield: true, jumperToIndex: 2, groupLabel: '2' },
      { terminal: 'NO1', wireColor: 'BLK', wireLabel: 'BLACK', groupLabel: '2' },
      { terminal: 'C2', wireColor: 'SH', wireLabel: 'SHIELD', isShield: true, groupLabel: '1' },
      { terminal: 'NO2', wireColor: 'RED', wireLabel: 'RED', groupLabel: '1' },
    ],
    workmanshipNotes: [
      'Jumper common terminals C1 and C2 cleanly using sleeved drain/common wire.',
      'Ideal for 4-pole relay strips controlling a 3-wire motorized screen (Up/Down/Common).',
    ],
    recommendedFor: '4-pole relay block wired to a 3-conductor shared-common screen controller',
    matchingConnectors: ['Euroblock', 'Relay'],
    matchingSignals: ['control'],
    searchAliases: ['phoenix', 'euroblock', 'cs-4', 'relay'],
  },
  {
    id: '126',
    code: '126',
    sheetRef: 'C-02',
    title: 'RS-232 – 3-POLE CAPTIVE SCREW',
    shortTitle: 'RS-232 (3-Pole Captive Screw)',
    category: 'control-phoenix',
    geometry: 'phoenix',
    collarColor: 'purple',
    collarLabel: 'PURPLE HEAT SHRINK COLLAR TUBING',
    shieldMode: 'tied',
    stripSpecs: { bareConductor: '3/16"', collarLength: '1/4"', clearShrink: 'Clear Sleeve', labelOffset: '1/4"' },
    pins: [
      { terminal: 'G', wireColor: 'SH', wireLabel: 'SHIELD', isShield: true },
      { terminal: 'RX', wireColor: 'BLK', wireLabel: 'BLACK' },
      { terminal: 'TX', wireColor: 'RED', wireLabel: 'RED' },
    ],
    workmanshipNotes: [
      'TX = RED, RX = BLACK, G = SHIELD (verify TX ↔ RX null-modem crossover against far-end device!).',
      'Always keep shield/G connected at both ends on RS-232—ground is the signal reference.',
    ],
    recommendedFor: 'Extron/Crestron/Q-SYS 3-pole or 5-pole COM RS-232 serial control ports',
    matchingConnectors: ['Euroblock', 'RS-232'],
    matchingSignals: ['control'],
    searchAliases: ['phoenix', 'euroblock', 'cs-3', 'rs232', 'serial'],
  },
  {
    id: '127',
    code: '127',
    sheetRef: 'C-02',
    title: 'DB9 RS-232',
    shortTitle: 'DB9 RS-232 (Male / Female)',
    category: 'control-phoenix',
    geometry: 'db9',
    collarColor: 'purple',
    collarLabel: 'PURPLE HEAT SHRINK COLLAR TUBING',
    shieldMode: 'tied',
    stripSpecs: { bareConductor: '3/16"', collarLength: '1/4"', clearShrink: 'Clear Sleeve', labelOffset: '1/4"' },
    pins: [
      { terminal: 'PIN 2 (RX)', wireColor: 'RED', wireLabel: 'RX (PIN 2) RED' },
      { terminal: 'PIN 3 (TX)', wireColor: 'BLK', wireLabel: 'TX (PIN 3) BLACK' },
      { terminal: 'PIN 5 (GND)', wireColor: 'SH', wireLabel: 'GND (PIN 5) SHIELD', isShield: true },
    ],
    workmanshipNotes: [
      'Verify Male vs Female front pin numbering (1–5 top row, 6–9 bottom row).',
      'Pin 2 = RX (RED), Pin 3 = TX (BLACK), Pin 5 = Signal Ground (SHIELD).',
      'Secure backshell strain-relief saddle tightly over jacket + purple collar (1/4" overhang).',
    ],
    recommendedFor: 'Projectors, flat-panel displays, and DSPs with DE-9 (DB9) RS-232 ports',
    matchingConnectors: ['RS-232'],
    matchingSignals: ['control'],
    searchAliases: ['db9', 'de9', 'rs232', 'serial'],
  },
  {
    id: '128',
    code: '128',
    sheetRef: 'C-02',
    title: 'EXTRON eBUS – STP20-2P (5-POLE CAPTIVE SCREW)',
    shortTitle: 'Extron eBUS (STP20-2P, 5-Pole)',
    category: 'control-phoenix',
    geometry: 'phoenix',
    collarColor: 'purple',
    collarLabel: 'PURPLE HEAT SHRINK COLLAR TUBING',
    shieldMode: 'drain-grounded',
    stripSpecs: { bareConductor: '3/16"', collarLength: '1/4"', clearShrink: 'Clear Sleeve', labelOffset: '1/4"' },
    pins: [
      { terminal: 'N/C', wireColor: 'NC', wireLabel: 'N/C (Unused — 4-pole on some units)', isNc: true },
      { terminal: 'G (GROUND)', wireColor: 'BLK', wireLabel: 'BLACK / SHIELD', isShield: true },
      { terminal: '-S (-SIGNAL)', wireColor: 'WHT', wireLabel: 'WHITE' },
      { terminal: '+S (+SIGNAL)', wireColor: 'GRN', wireLabel: 'GREEN' },
      { terminal: '+V (+12 VDC)', wireColor: 'RED', wireLabel: 'RED' },
    ],
    workmanshipNotes: [
      'TIE DRAIN WIRES TO GROUND (G) together with the BLACK power-return conductor.',
      'Extron STP20-2P standard: +V = RED, +S = GREEN, -S = WHITE, G = BLACK + Drain (5th pole unused on 5-pole blocks).',
      'Double-check +12 VDC polarity before powering eBUS button panels!',
    ],
    recommendedFor: 'Extron IPCP Pro eBUS ports and eBUS wall button panels using STP20-2P',
    matchingConnectors: ['Euroblock'],
    matchingSignals: ['control'],
    searchAliases: ['phoenix', 'euroblock', 'cs-5', 'ebus', 'extron'],
  },

  // ===================== C-02: RJ45 & XTP/DTP 568B (129–132) =====================
  {
    id: '129',
    code: '129',
    sheetRef: 'C-02',
    title: 'RJ45 568B',
    shortTitle: 'RJ45 Plug (T568B)',
    category: 'rj45-data',
    geometry: 'rj45-plug',
    collarColor: 'strain-black',
    collarLabel: '3:1 BLACK HEAT SHRINK TUBING FOR STRAIN RELIEF',
    shieldMode: 'none',
    isShieldedRj45: false,
    stripSpecs: { bareConductor: '5/8"', collarLength: '1"', labelOffset: '1/4"', jacketStrip: '5/8"' },
    pins: T568B_PLUG_BOTTOM_PINS,
    workmanshipNotes: [
      'Cable jacket MUST extend inside connector body past strain-relief crimp bar.',
      'Maintain pair twists as close to guide bar as possible (max 1/2" untwist).',
      'Install 1" of 3:1 black heat shrink behind boot for strain relief + repeating label 1/4" back.',
    ],
    recommendedFor: 'Standard unshielded Cat6 network, control LAN, and Dante RJ45 plug runs',
    matchingConnectors: ['RJ45'],
    matchingSignals: ['network', 'dante', 'control'],
  },
  {
    id: '130',
    code: '130',
    sheetRef: 'C-02',
    title: 'RJ45 KEYSTONE 568B – CAT6 22 CABLE',
    shortTitle: 'RJ45 Keystone (T568B Cat6)',
    category: 'rj45-data',
    geometry: 'rj45-keystone',
    collarColor: 'strain-black',
    collarLabel: 'SELF-LAMINATING WRAP LABEL AT 1"',
    shieldMode: 'none',
    isShieldedRj45: false,
    stripSpecs: { bareConductor: '1/2"', collarLength: 'N/A', labelOffset: '1"', jacketStrip: '1/2"' },
    pins: T568B_KEYSTONE_PINS,
    workmanshipNotes: [
      'Punch down strictly to T568B color code (1: O/W, 2: O, 3: G/W, 4: B, 5: B/W, 6: G, 7: Br/W, 8: Br).',
      'Keep outer jacket within 1/2" of IDC termination towers; trim flush with punch tool.',
      'Apply repeating Cable ID label 1" behind keystone strain cap.',
    ],
    recommendedFor: 'Wall-plate, floor-box, and patch-panel Cat6 keystone jacks',
    matchingConnectors: ['RJ45'],
    matchingSignals: ['network', 'dante', 'control'],
  },
  {
    id: '131',
    code: '131',
    sheetRef: 'C-02',
    title: 'SHIELDED RJ45 568B – XTP/DTP 22 CABLE',
    shortTitle: 'Shielded RJ45 Plug (XTP/DTP)',
    category: 'rj45-data',
    geometry: 'rj45-plug',
    collarColor: 'strain-black',
    collarLabel: '3:1 BLACK HEAT SHRINK TUBING FOR STRAIN RELIEF',
    shieldMode: 'drain-grounded',
    isShieldedRj45: true,
    stripSpecs: { bareConductor: '3/4"', collarLength: '1"', labelOffset: '1/4"', jacketStrip: '3/4"' },
    pins: T568B_PLUG_BOTTOM_PINS,
    workmanshipNotes: [
      'FOLD BACK AND TWIST DRAIN WIRE toward top of connector; CRIMP WING TIPS OVER DRAIN.',
      'Trim excess drain past wing tips so no whiskers protrude from shield shell.',
      'Verify shield continuity end-to-end with cable certifier (critical for Extron XTP/DTP & HDBaseT).',
      'Install 3:1 black heat shrink strain relief behind shielded housing.',
    ],
    recommendedFor: 'Extron DTP / XTP, HDBaseT, and shielded Cat6A F/UTP or S/FTP video runs',
    matchingConnectors: ['HDBaseT', 'RJ45'],
    matchingSignals: ['video', 'network', 'dante'],
  },
  {
    id: '132',
    code: '132',
    sheetRef: 'C-02',
    title: 'SHIELDED RJ45 KEYSTONE 568B – XTP/DTP 22 CABLE',
    shortTitle: 'Shielded RJ45 Keystone (XTP/DTP)',
    category: 'rj45-data',
    geometry: 'rj45-keystone',
    collarColor: 'strain-black',
    collarLabel: 'GROUNDING TIE & 1" WIRE LABEL',
    shieldMode: 'drain-grounded',
    isShieldedRj45: true,
    stripSpecs: { bareConductor: '5/8"', collarLength: 'N/A', labelOffset: '1"', jacketStrip: '5/8"' },
    pins: T568B_KEYSTONE_PINS,
    workmanshipNotes: [
      'FOLD BRAID OVER JACKET AND REMOVE FOIL cleanly down to jacket edge.',
      'Secure metal keystone grounding tie around folded braid; trim excess past grounding tie.',
      'Punch down T568B pairs and verify 360-degree shield bond before snapping cap.',
    ],
    recommendedFor: 'Shielded XTP/DTP/HDBaseT wall plates, lectern bulkheads, and rack patch panels',
    matchingConnectors: ['HDBaseT', 'RJ45'],
    matchingSignals: ['video', 'network'],
  },
];

export const TERMINATION_DETAIL_BY_ID = new Map<string, TerminationDetailSpec>(
  TERMINATION_DETAILS.map((d) => [d.id, d])
);

export function getTerminationDetailById(id?: string): TerminationDetailSpec | undefined {
  if (!id) return undefined;
  return TERMINATION_DETAIL_BY_ID.get(id);
}

/**
 * Resolves the exact termination detail for a cable end—preferring an explicit
 * user-assigned detail ID on the cable, otherwise intelligently auto-matching
 * from the port connector, CS-X pin count, signal category, and direction.
 */
export function resolvePortTerminationDetail(
  port: PortDefinition,
  cable?: CableConnection,
  direction?: 'in' | 'out'
): { detail: TerminationDetailSpec | null; isExplicit: boolean } {
  if (cable && direction) {
    const explicitId =
      direction === 'out' ? cable.fromTerminationDetailId : cable.toTerminationDetailId;
    const explicit = getTerminationDetailById(explicitId);
    if (explicit) return { detail: explicit, isExplicit: true };
  }

  const lowerPort = `${port.name} ${port.description || ''} ${port.connectorLabel || ''}`.toLowerCase();
  const lowerCable = `${cable?.cableType || ''} ${cable?.cableModelName || ''}`.toLowerCase();
  const signal = cable?.signalCategory || port.signalCategory;
  const isInput = direction ? direction === 'in' : port.direction === 'input';

  // 1. HDBaseT / DTP / XTP / Shielded RJ45
  if (port.connectorType === 'HDBaseT' || port.connectorType === 'RJ45') {
    const isShieldedRun =
      port.connectorType === 'HDBaseT' ||
      signal === 'video' ||
      lowerPort.includes('dtp') ||
      lowerPort.includes('xtp') ||
      lowerPort.includes('hdbt') ||
      lowerCable.includes('dtp') ||
      lowerCable.includes('xtp') ||
      lowerCable.includes('stp') ||
      lowerCable.includes('f/utp') ||
      lowerCable.includes('s/ftp') ||
      lowerCable.includes('shield');

    const isKeystone =
      lowerPort.includes('wall') ||
      lowerPort.includes('plate') ||
      lowerPort.includes('keystone') ||
      lowerPort.includes('jack') ||
      lowerPort.includes('patch');

    if (isShieldedRun) {
      return {
        detail: TERMINATION_DETAIL_BY_ID.get(isKeystone ? '132' : '131') || null,
        isExplicit: false,
      };
    }
    return {
      detail: TERMINATION_DETAIL_BY_ID.get(isKeystone ? '130' : '129') || null,
      isExplicit: false,
    };
  }

  // 2. XLR
  if (port.connectorType === 'XLR') {
    if (signal === 'audio-mic') {
      return {
        detail: TERMINATION_DETAIL_BY_ID.get(isInput ? '117' : '119') || null,
        isExplicit: false,
      };
    }
    return {
      detail: TERMINATION_DETAIL_BY_ID.get(isInput ? '118' : '119') || null,
      isExplicit: false,
    };
  }

  // 3. 3.5mm / RCA / DB9
  if (port.connectorType === '3.5mm') {
    return { detail: TERMINATION_DETAIL_BY_ID.get('112') || null, isExplicit: false };
  }
  if (port.connectorType === 'RCA') {
    return { detail: TERMINATION_DETAIL_BY_ID.get('116') || null, isExplicit: false };
  }
  if (port.connectorType === 'RS-232' && !isEuroblockPort(port)) {
    return { detail: TERMINATION_DETAIL_BY_ID.get('127') || null, isExplicit: false };
  }

  // 4. Phoenix / Euroblock (CS-X) & Relays
  if (isEuroblockPort(port) || port.connectorType === 'Relay') {
    const pins = getEuroblockPins(port);
    const pinCount = pins?.length ?? 3;

    if (signal === 'audio-speaker') {
      return {
        detail: TERMINATION_DETAIL_BY_ID.get(pinCount >= 3 ? '102' : '101') || null,
        isExplicit: false,
      };
    }

    if (signal === 'audio-mic') {
      return { detail: TERMINATION_DETAIL_BY_ID.get('108') || null, isExplicit: false };
    }

    if (signal === 'audio-line') {
      const isStereo =
        pinCount >= 5 ||
        lowerPort.includes('stereo') ||
        lowerPort.includes('l/r') ||
        lowerPort.includes('1-2') ||
        lowerPort.includes('3-4');
      const isUnbalanced = lowerPort.includes('unbal');

      if (isStereo) {
        if (isUnbalanced) {
          return {
            detail: TERMINATION_DETAIL_BY_ID.get(isInput ? '104' : '110') || null,
            isExplicit: false,
          };
        }
        // Best practice: Shield Tied at source/output (109), Shield Lifted at input (103)
        return {
          detail: TERMINATION_DETAIL_BY_ID.get(isInput ? '103' : '109') || null,
          isExplicit: false,
        };
      }

      if (isUnbalanced) {
        return {
          detail: TERMINATION_DETAIL_BY_ID.get(isInput ? '106' : '107') || null,
          isExplicit: false,
        };
      }
      return {
        detail: TERMINATION_DETAIL_BY_ID.get(isInput ? '105' : '108') || null,
        isExplicit: false,
      };
    }

    if (signal === 'control') {
      if (lowerPort.includes('ebus')) {
        return { detail: TERMINATION_DETAIL_BY_ID.get('128') || null, isExplicit: false };
      }
      if (lowerPort.includes('rs-232') || lowerPort.includes('rs232') || lowerPort.includes('com') || lowerPort.includes('serial')) {
        return { detail: TERMINATION_DETAIL_BY_ID.get('126') || null, isExplicit: false };
      }
      if (lowerPort.includes('relay')) {
        return {
          detail: TERMINATION_DETAIL_BY_ID.get(pinCount >= 4 ? '124' : pinCount === 3 ? '123' : '122B') || null,
          isExplicit: false,
        };
      }
      if (lowerPort.includes('digital i/o') || lowerPort.includes('dio') || lowerPort.includes('i/o')) {
        return { detail: TERMINATION_DETAIL_BY_ID.get('122A') || null, isExplicit: false };
      }
      if (lowerPort.includes('ir')) {
        return { detail: TERMINATION_DETAIL_BY_ID.get('121') || null, isExplicit: false };
      }
      return { detail: TERMINATION_DETAIL_BY_ID.get('126') || null, isExplicit: false };
    }
  }

  return { detail: null, isExplicit: false };
}

export interface ProjectTerminationUsage {
  detail: TerminationDetailSpec;
  cableTags: string[];
  usageCount: number;
}

/**
 * Collects every termination detail used across a SchemAV project (combining
 * explicit per-end detail overrides and smart auto-matched details) so the
 * Library "Used in Project" filter and PDF C-01 Detail Sheet show only relevant standards.
 */
export function collectProjectTerminationUsage(
  sheets: CanvasSheet[],
  scopeSheetIds?: string[]
): ProjectTerminationUsage[] {
  const allDevices = sheets.flatMap((s) => s.devices);
  const deviceMap = new Map<string, PlacedDevice>(allDevices.map((d) => [d.id, d]));

  const scopedSheets = scopeSheetIds
    ? sheets.filter((s) => scopeSheetIds.includes(s.id))
    : sheets;

  const uniqueCables = getUniqueProjectCables(scopedSheets);
  const usageMap = new Map<string, Set<string>>();

  for (const entry of uniqueCables) {
    const cable = entry.cable;
    const fromDev = deviceMap.get(cable.fromDeviceId);
    const toDev = deviceMap.get(cable.toDeviceId);

    const fromPort = fromDev
      ? [...fromDev.outputs, ...fromDev.inputs].find((p) => p.id === cable.fromPortId)
      : undefined;
    const toPort = toDev
      ? [...toDev.inputs, ...toDev.outputs].find((p) => p.id === cable.toPortId)
      : undefined;

    if (fromPort) {
      const { detail } = resolvePortTerminationDetail(fromPort, cable, 'out');
      if (detail) {
        if (!usageMap.has(detail.id)) usageMap.set(detail.id, new Set());
        usageMap.get(detail.id)!.add(cable.cableIdTag);
      }
    }

    if (toPort) {
      const { detail } = resolvePortTerminationDetail(toPort, cable, 'in');
      if (detail) {
        if (!usageMap.has(detail.id)) usageMap.set(detail.id, new Set());
        usageMap.get(detail.id)!.add(cable.cableIdTag);
      }
    }
  }

  const results: ProjectTerminationUsage[] = [];
  for (const detail of TERMINATION_DETAILS) {
    const tags = usageMap.get(detail.id);
    if (tags && tags.size > 0) {
      results.push({
        detail,
        cableTags: Array.from(tags).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
        usageCount: tags.size,
      });
    }
  }

  return results;
}
