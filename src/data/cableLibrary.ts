import { SignalCategory, ConnectorType } from '../types/cad';

export interface CableModel {
  id: string;
  model: string; // e.g. "2183P", "L-4E6S"
  manufacturer: string; // e.g. "Belden", "Canare", "West Penn Wire", "Extron", "Crestron", "Mogami"
  partNumber?: string;
  fullName: string; // e.g. "Belden 2183P 4K UHD MediaCable"
  description: string;
  signalCategory: SignalCategory;
  jacketRating: 'CMP (Plenum)' | 'CMR (Riser)' | 'LSZH' | 'Direct Burial' | 'PVC / Flexible';
  gaugeOrConstruction: string; // e.g. "23 AWG 4-Pair F/UTP", "22 AWG 1-Pair Shielded", "RG6 Precision 4.5GHz"
  defaultColorHex?: string;
  recommendedMaxDistanceMeters?: number;
  isCustom?: boolean;
}

export const DEFAULT_CABLE_MODELS: CableModel[] = [
  // --- BELDEN ---
  {
    id: 'belden-2183p',
    model: '2183P',
    manufacturer: 'Belden',
    partNumber: '2183P 0101000',
    fullName: 'Belden 2183P 4K UHD MediaCable',
    description: '4K Ultra-HD HDBaseT Certified Shielded Category Cable. Optimized for 4K60 4:4:4 runs up to 100m.',
    signalCategory: 'video',
    jacketRating: 'CMP (Plenum)',
    gaugeOrConstruction: '23 AWG 4-Pair F/UTP Shielded',
    defaultColorHex: '#EAB308',
    recommendedMaxDistanceMeters: 100,
  },
  {
    id: 'belden-1505a',
    model: '1505A',
    manufacturer: 'Belden',
    partNumber: '1505A 0101000',
    fullName: 'Belden 1505A Precision RG6 4.5GHz SDI Coax',
    description: 'Industry-standard RG59/RG6 precision 4.5GHz serial digital coax for 3G-SDI & HD-SDI broadcast signal runs.',
    signalCategory: 'video',
    jacketRating: 'CMR (Riser)',
    gaugeOrConstruction: '20 AWG Solid Copper Precision 75-Ohm Coax',
    defaultColorHex: '#EAB308',
    recommendedMaxDistanceMeters: 90,
  },
  {
    id: 'belden-1694a',
    model: '1694A',
    manufacturer: 'Belden',
    partNumber: '1694A 0101000',
    fullName: 'Belden 1694A Low-Loss 12G-SDI Precision Coax',
    description: 'Low-loss 6GHz/12GHz UHD precision coaxial cable for 4K broadcast video links.',
    signalCategory: 'video',
    jacketRating: 'CMR (Riser)',
    gaugeOrConstruction: '18 AWG Solid Copper RG6 Precision 75-Ohm',
    defaultColorHex: '#EAB308',
    recommendedMaxDistanceMeters: 120,
  },
  {
    id: 'belden-8451',
    model: '8451',
    manufacturer: 'Belden',
    partNumber: '8451 0101000',
    fullName: 'Belden 8451 22 AWG Shielded Audio Pair',
    description: 'The global benchmark for balanced line-level audio interconnects and control wiring.',
    signalCategory: 'audio-line',
    jacketRating: 'CMR (Riser)',
    gaugeOrConstruction: '22 AWG 1-Pair Stranded TC with Beldfoil Shield',
    defaultColorHex: '#A855F7',
    recommendedMaxDistanceMeters: 150,
  },
  {
    id: 'belden-9451',
    model: '9451',
    manufacturer: 'Belden',
    partNumber: '9451 0101000',
    fullName: 'Belden 9451 Bonded-Shield Audio Interconnect',
    description: 'Easy-strip bonded foil shield audio pair for rapid rack patchbay wiring and line runs.',
    signalCategory: 'audio-line',
    jacketRating: 'CMR (Riser)',
    gaugeOrConstruction: '22 AWG 1-Pair TC Bonded Foil Shield',
    defaultColorHex: '#A855F7',
    recommendedMaxDistanceMeters: 150,
  },
  {
    id: 'belden-1309a',
    model: '1309A',
    manufacturer: 'Belden',
    partNumber: '1309A 0101000',
    fullName: 'Belden 1309A 14 AWG 2-Conductor Speaker Cable',
    description: 'High-strand oxygen-free copper speaker cable for low-loss 8-ohm and 70V commercial speaker runs.',
    signalCategory: 'audio-speaker',
    jacketRating: 'CMR (Riser)',
    gaugeOrConstruction: '14 AWG 2-Conductor Bare Copper High-Flex',
    defaultColorHex: '#F97316',
    recommendedMaxDistanceMeters: 75,
  },
  {
    id: 'belden-10gxe00',
    model: '10GXE00',
    manufacturer: 'Belden',
    partNumber: '10GXE00 0091000',
    fullName: 'Belden 10GX Cat6A 10GbE Network Cable',
    description: 'Category 6A 625MHz UTP data cable for high-throughput Dante audio-over-IP and 10GbE backbones.',
    signalCategory: 'network',
    jacketRating: 'CMP (Plenum)',
    gaugeOrConstruction: '23 AWG 4-Pair U/UTP 625MHz',
    defaultColorHex: '#3B82F6',
    recommendedMaxDistanceMeters: 100,
  },

  // --- CANARE ---
  {
    id: 'canare-l-4e6s',
    model: 'L-4E6S',
    manufacturer: 'Canare',
    partNumber: 'L-4E6S-BLK',
    fullName: 'Canare L-4E6S Star Quad Microphone Cable',
    description: 'Premier 4-conductor Star Quad microphone cable virtually eliminating EMI and RFI noise in stage and studio runs.',
    signalCategory: 'audio-mic',
    jacketRating: 'PVC / Flexible',
    gaugeOrConstruction: '24 AWG 4-Conductor Star Quad High-Density Braid',
    defaultColorHex: '#EC4899',
    recommendedMaxDistanceMeters: 100,
  },
  {
    id: 'canare-l-2t2s',
    model: 'L-2T2S',
    manufacturer: 'Canare',
    partNumber: 'L-2T2S-BLK',
    fullName: 'Canare L-2T2S 2-Conductor Audio Cable',
    description: 'Flexible 2-conductor braided copper shield cable for balanced patch cables and portable run lines.',
    signalCategory: 'audio-line',
    jacketRating: 'PVC / Flexible',
    gaugeOrConstruction: '23 AWG 2-Conductor Braided Copper Shield',
    defaultColorHex: '#A855F7',
    recommendedMaxDistanceMeters: 120,
  },
  {
    id: 'canare-4s11',
    model: '4S11',
    manufacturer: 'Canare',
    partNumber: '4S11-BLK',
    fullName: 'Canare 4S11 Star Quad 14 AWG Speaker Cable',
    description: '4-conductor star quad speaker cable designed to attenuate magnetic field radiation from high-current amplifier outputs.',
    signalCategory: 'audio-speaker',
    jacketRating: 'PVC / Flexible',
    gaugeOrConstruction: '14 AWG 4-Conductor Star Quad Flexible',
    defaultColorHex: '#F97316',
    recommendedMaxDistanceMeters: 80,
  },
  {
    id: 'canare-l-5cfb',
    model: 'L-5CFB',
    manufacturer: 'Canare',
    partNumber: 'L-5CFB-BLK',
    fullName: 'Canare L-5CFB 75-Ohm HD-SDI Coax',
    description: 'Solid conductor foam PE dielectric 75-ohm coaxial cable for long-distance SDI video transmission.',
    signalCategory: 'video',
    jacketRating: 'CMR (Riser)',
    gaugeOrConstruction: '18 AWG Solid Copper Foil + Braid Shield 75-Ohm',
    defaultColorHex: '#EAB308',
    recommendedMaxDistanceMeters: 100,
  },

  // --- WEST PENN WIRE ---
  {
    id: 'westpenn-254246',
    model: '254246',
    manufacturer: 'West Penn Wire',
    partNumber: 'WP-254246-BL',
    fullName: 'West Penn 254246 Category 6 CMP Plenum',
    description: 'High-performance Category 6 4-pair unshielded twisted pair CMP plenum rated for commercial ceiling spaces.',
    signalCategory: 'network',
    jacketRating: 'CMP (Plenum)',
    gaugeOrConstruction: '23 AWG 4-Pair Solid Bare Copper U/UTP',
    defaultColorHex: '#3B82F6',
    recommendedMaxDistanceMeters: 100,
  },
  {
    id: 'westpenn-25246',
    model: '25246',
    manufacturer: 'West Penn Wire',
    partNumber: 'WP-25246-BL',
    fullName: 'West Penn 25246 Category 6A Shielded Plenum',
    description: 'Cat6A 10GbE F/UTP shielded plenum cable engineered for high-noise commercial and AV infrastructure.',
    signalCategory: 'network',
    jacketRating: 'CMP (Plenum)',
    gaugeOrConstruction: '23 AWG 4-Pair F/UTP Overall Foil Shield',
    defaultColorHex: '#3B82F6',
    recommendedMaxDistanceMeters: 100,
  },
  {
    id: 'westpenn-291',
    model: '291',
    manufacturer: 'West Penn Wire',
    partNumber: 'WP-291-GR',
    fullName: 'West Penn 291 22 AWG Shielded Audio/Control Plenum',
    description: 'CMP plenum rated 22 AWG single-pair shielded cable for ceiling and raised-floor commercial audio and serial control.',
    signalCategory: 'audio-line',
    jacketRating: 'CMP (Plenum)',
    gaugeOrConstruction: '22 AWG 1-Pair Stranded TC 100% Foil Shield',
    defaultColorHex: '#A855F7',
    recommendedMaxDistanceMeters: 150,
  },
  {
    id: 'westpenn-227',
    model: '227',
    manufacturer: 'West Penn Wire',
    partNumber: 'WP-227-GY',
    fullName: 'West Penn 227 12 AWG 2-Conductor Speaker Cable',
    description: 'Heavy 12-gauge oxygen-free stranded copper speaker line for stadium and auditorium constant-voltage (70V/100V) or low-Z arrays.',
    signalCategory: 'audio-speaker',
    jacketRating: 'CMR (Riser)',
    gaugeOrConstruction: '12 AWG 2-Conductor Stranded Bare Copper',
    defaultColorHex: '#F97316',
    recommendedMaxDistanceMeters: 120,
  },

  // --- CRESTRON ---
  {
    id: 'crestron-dm-cbl-ultra',
    model: 'DM-CBL-ULTRA-NP',
    manufacturer: 'Crestron',
    partNumber: '6507211',
    fullName: 'Crestron DM Ultra 10Gbps DigitalMedia Cable',
    description: 'Ultra high-bandwidth shielded CAT cable engineered for 4K60 4:4:4 DigitalMedia 8G+ and HDBaseT links up to 100m.',
    signalCategory: 'video',
    jacketRating: 'CMR (Riser)',
    gaugeOrConstruction: '23 AWG 4-Pair S/FTP Individually Shielded Pairs',
    defaultColorHex: '#EAB308',
    recommendedMaxDistanceMeters: 100,
  },
  {
    id: 'crestron-cresnet-np',
    model: 'CRESNET-NP',
    manufacturer: 'Crestron',
    partNumber: '6500057',
    fullName: 'Crestron Cresnet Control Bus Cable',
    description: 'Combination data and DC power cable for Cresnet touch screens, keypads, and lighting modules (18/2 + 22/2).',
    signalCategory: 'control',
    jacketRating: 'CMR (Riser)',
    gaugeOrConstruction: '18 AWG 2C Power + 22 AWG 1-Pair Data Shielded',
    defaultColorHex: '#10B981',
    recommendedMaxDistanceMeters: 150,
  },

  // --- EXTRON ---
  {
    id: 'extron-stp201',
    model: 'STP201-1',
    manufacturer: 'Extron',
    partNumber: '22-141-03',
    fullName: 'Extron STP201 Shielded Audio & Control Cable',
    description: 'Precision shielded single-pair 24 AWG audio/RS-232 cable with drain wire for professional AV racks.',
    signalCategory: 'control',
    jacketRating: 'CMR (Riser)',
    gaugeOrConstruction: '24 AWG 1-Pair Stranded TC with 100% Foil Shield',
    defaultColorHex: '#10B981',
    recommendedMaxDistanceMeters: 100,
  },
  {
    id: 'extron-xtp-dtp-24p',
    model: 'XTP DTP 24P',
    manufacturer: 'Extron',
    partNumber: '22-236-03',
    fullName: 'Extron XTP DTP 24P Shielded Twisted Pair Plenum',
    description: 'Engineered specifically for Extron XTP Systems and DTP Systems digital video, audio, and bidirectional control extension.',
    signalCategory: 'video',
    jacketRating: 'CMP (Plenum)',
    gaugeOrConstruction: '24 AWG 4-Pair SF/UTP Shielded Twisted Pair',
    defaultColorHex: '#EAB308',
    recommendedMaxDistanceMeters: 100,
  },
  {
    id: 'extron-pro-hdmi-4k',
    model: 'Pro Series 4K HDMI',
    manufacturer: 'Extron',
    partNumber: '26-663-06',
    fullName: 'Extron Pro Series Ultra-Flexible 4K HDMI Cable',
    description: 'High Speed HDMI cable with Ethernet supporting 4K/60 @ 4:4:4, HDR, and 18Gbps data rates with ultra-compact headshells.',
    signalCategory: 'video',
    jacketRating: 'PVC / Flexible',
    gaugeOrConstruction: '30 AWG Ultra-Flexible Triple-Shielded HDMI 2.0b',
    defaultColorHex: '#EAB308',
    recommendedMaxDistanceMeters: 15,
  },

  // --- MOGAMI ---
  {
    id: 'mogami-w2549',
    model: 'W2549',
    manufacturer: 'Mogami',
    partNumber: 'W2549-00',
    fullName: 'Mogami W2549 Neglex Long-Run Balanced Cable',
    description: 'Famous Neglex OFC balanced microphone and line cable designed for maximum preservation of high frequencies over long runs.',
    signalCategory: 'audio-mic',
    jacketRating: 'PVC / Flexible',
    gaugeOrConstruction: '22 AWG 2-Conductor OFC with 100% Spiral Shield',
    defaultColorHex: '#EC4899',
    recommendedMaxDistanceMeters: 120,
  },
  {
    id: 'mogami-w2932',
    model: 'W2932',
    manufacturer: 'Mogami',
    partNumber: 'W2932-00',
    fullName: 'Mogami W2932 8-Channel Multicore Audio Snake',
    description: '8 individually shielded and numbered balanced audio pairs in a compact, flexible master jacket for studio and stage.',
    signalCategory: 'audio-line',
    jacketRating: 'PVC / Flexible',
    gaugeOrConstruction: '8-Pair 26 AWG Individually Shielded OFC Snake',
    defaultColorHex: '#A855F7',
    recommendedMaxDistanceMeters: 60,
  },

  // --- WINDY CITY WIRE ---
  {
    id: 'wcw-cat6a-smartwire',
    model: 'SmartWire Cat6A',
    manufacturer: 'Windy City Wire',
    partNumber: '006430',
    fullName: 'Windy City Wire SmartWire Cat6A Shielded CMP',
    description: 'Installer favorite with Smartube payout box. 10Gbps Category 6A F/UTP plenum cable for rapid structured pulling.',
    signalCategory: 'network',
    jacketRating: 'CMP (Plenum)',
    gaugeOrConstruction: '23 AWG 4-Pair F/UTP 100% Aluminum Mylar',
    defaultColorHex: '#3B82F6',
    recommendedMaxDistanceMeters: 100,
  },
  {
    id: 'wcw-18-2-cmp',
    model: '18/2 Shielded CMP',
    manufacturer: 'Windy City Wire',
    partNumber: '002160',
    fullName: 'Windy City Wire 18/2 CMP Control & Sensor',
    description: '18 AWG 2-conductor shielded plenum cable for low-voltage power, relay closures, and RS-485 automation networks.',
    signalCategory: 'control',
    jacketRating: 'CMP (Plenum)',
    gaugeOrConstruction: '18 AWG 2-Conductor Stranded Bare Copper Shielded',
    defaultColorHex: '#10B981',
    recommendedMaxDistanceMeters: 150,
  },

  // --- DANTE / AOIP SPECIALTY ---
  {
    id: 'neutrik-ethercon-cat6a',
    model: 'etherCON Tactical Cat6A',
    manufacturer: 'Neutrik',
    partNumber: 'NK6A-0100',
    fullName: 'Neutrik etherCON Rugged Tactical Dante Cable',
    description: 'Ruggedized PUR jacket tactical Cat6A cable with IP65 etherCON connectors for live touring and critical Dante broadcast networks.',
    signalCategory: 'dante',
    jacketRating: 'Direct Burial',
    gaugeOrConstruction: '24 AWG 4-Pair S/FTP Rugged Tactical Polyurethane',
    defaultColorHex: '#EF4444',
    recommendedMaxDistanceMeters: 90,
  },

  // --- USB & FIBER ---
  {
    id: 'liberty-hdmi-aoc',
    model: 'DL-HDM-AOC',
    manufacturer: 'Liberty AV',
    partNumber: 'DL-HDM-AOC-15M',
    fullName: 'Liberty Active Optical 4K60 HDMI 2.0 Cable',
    description: 'Plenum-rated Active Optical Cable (AOC) transmitting uncompressed 18Gbps 4K60 4:4:4 HDR HDMI video up to 50m.',
    signalCategory: 'video',
    jacketRating: 'CMP (Plenum)',
    gaugeOrConstruction: 'Hybrid OM3 Fiber + Copper HDMI 2.0 AOC',
    defaultColorHex: '#EAB308',
    recommendedMaxDistanceMeters: 50,
  },
  {
    id: 'liberty-usb3-aoc',
    model: 'DL-USB3-AOC',
    manufacturer: 'Liberty AV',
    partNumber: 'DL-USB3-AOC-10M',
    fullName: 'Liberty Active Optical USB 3.2 Gen 2 Cable',
    description: 'Active Optical Cable (AOC) delivering full 10Gbps SuperSpeed+ USB-C video, data, and audio conferencing up to 30m without dropouts.',
    signalCategory: 'usb',
    jacketRating: 'CMP (Plenum)',
    gaugeOrConstruction: 'Fiber Optic Hybrid Multi-Conductor USB 3.2',
    defaultColorHex: '#06B6D4',
    recommendedMaxDistanceMeters: 30,
  },
  {
    id: 'corning-om4-duplex',
    model: 'ClearCurve OM4 Duplex',
    manufacturer: 'Corning',
    partNumber: '057502Q5120001M',
    fullName: 'Corning ClearCurve Multimode OM4 LC-LC Fiber',
    description: 'Laser-optimized 50/125um OM4 multimode duplex fiber optic cable for 10G/40G/100G AV network switch interconnects.',
    signalCategory: 'network',
    jacketRating: 'CMP (Plenum)',
    gaugeOrConstruction: '50/125um Bend-Insensitive Duplex Zipcord Fiber',
    defaultColorHex: '#3B82F6',
    recommendedMaxDistanceMeters: 400,
  },
  {
    id: 'standard-iec-ac-14awg',
    model: 'Heavy-Duty 14AWG IEC',
    manufacturer: 'Tripp Lite / Eaton',
    partNumber: 'P005-006',
    fullName: '14 AWG Heavy-Duty IEC-C13 to NEMA 5-15P AC',
    description: 'Commercial 15A 125V heavy-gauge power cord for power amplifiers, DSPs, and enterprise rack PDUs.',
    signalCategory: 'power',
    jacketRating: 'PVC / Flexible',
    gaugeOrConstruction: '14 AWG 3-Conductor SJT 105°C 300V',
    defaultColorHex: '#64748B',
    recommendedMaxDistanceMeters: 10,
  },
];

const LOCAL_STORAGE_KEY = 'av_custom_cable_models';

export function getCustomCableModels(): CableModel[] {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveCustomCableModel(model: CableModel): CableModel[] {
  const current = getCustomCableModels();
  const exists = current.some((m) => m.id === model.id);
  const updated = exists
    ? current.map((m) => (m.id === model.id ? model : m))
    : [...current, model];
  localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(updated));
  return updated;
}

export function deleteCustomCableModel(id: string): CableModel[] {
  const current = getCustomCableModels();
  const updated = current.filter((m) => m.id !== id);
  localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(updated));
  return updated;
}

export function getAllCableModels(): CableModel[] {
  const customs = getCustomCableModels();
  return [...DEFAULT_CABLE_MODELS, ...customs];
}

// Unit conversion helpers
export const METERS_TO_FEET = 3.28084;
export const FEET_TO_METERS = 0.3048;

export function metersToFeet(meters: number): number {
  return Math.round(meters * METERS_TO_FEET * 10) / 10;
}

export function feetToMeters(feet: number): number {
  return Math.round(feet * FEET_TO_METERS * 10) / 10;
}
