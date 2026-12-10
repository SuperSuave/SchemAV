import { SignalCategory, PlacedDevice, CableConnection } from '../types/cad';

export interface CableTagOptions {
  tier?: 1 | 2; // 1 = Input (1000 series), 2 = Output (2000 series)
  hopIndex?: number; // 0 = 00, 1 = 10 (+100 for converter), 2 = 20 (+200)
  stereoChannel?: 'L' | 'R' | null;
  sequenceOverride?: number;
}

/**
 * Parses an existing cable tag into components.
 * Format examples: V1001, V2001, V1101, V2101, A2001-L, U1001, C1001, C2001, M1001, P1001, A-2001, A201
 */
export function parseCableTag(tag: string): {
  prefix: string;
  tier: number;
  hop: number;
  sequence: number;
  stereoSuffix: string;
} | null {
  // Standard format with 4+ digits (e.g. A2001, A-2001, V1101, A2002)
  const match = tag.match(/^([A-Z]+(?:-[A-Z]+)?)-?(\d)(\d)(\d+)(-[LR])?$/i);
  if (match) {
    return {
      prefix: match[1].toUpperCase(),
      tier: parseInt(match[2], 10),
      hop: parseInt(match[3], 10),
      sequence: parseInt(match[4], 10),
      stereoSuffix: match[5] ? match[5].toUpperCase() : '',
    };
  }

  // 3-digit format (e.g. A201 -> tier 2, hop 0, sequence 1)
  const match3 = tag.match(/^([A-Z]+(?:-[A-Z]+)?)-?(\d)(\d)(\d)(-[LR])?$/i);
  if (match3) {
    return {
      prefix: match3[1].toUpperCase(),
      tier: parseInt(match3[2], 10),
      hop: parseInt(match3[3], 10),
      sequence: parseInt(match3[4], 10),
      stereoSuffix: match3[5] ? match3[5].toUpperCase() : '',
    };
  }

  return null;
}

/**
 * Generates next available cable tag according to the user's AV CAD numbering standard:
 * - V100X: Video Input (e.g. V1001, V1002)
 * - V200X: Video Output (e.g. V2001, V2002)
 * - +100 for converter / DA hop (e.g. V1001 -> V1101 -> V1201, V2001 -> V2101)
 * - U100X: USB (e.g. U1001)
 * - C100X: Control Input (e.g. C1001)
 * - C200X: Control Output (e.g. C2001)
 * - A100X: Audio Input (e.g. A1001)
 * - A200X: Audio Output (e.g. A2001, daisy chained +100 -> A2101, stereo split -> -L / -R)
 * - M100X: Mic Input (e.g. M1001)
 */
export function generateSmartCableTag(
  sigCategory: SignalCategory,
  fromDevice: PlacedDevice | null,
  toDevice: PlacedDevice | null,
  existingCables: CableConnection[],
  options: CableTagOptions = {}
): string {
  // 1. Determine Prefix
  let prefix = 'V';
  if (sigCategory === 'video') prefix = 'V';
  else if (sigCategory === 'audio-mic') prefix = 'M';
  else if (sigCategory === 'audio-speaker') prefix = 'A';
  else if (sigCategory === 'audio-line') prefix = 'A';
  else if (sigCategory === 'dante') prefix = 'D';
  else if (sigCategory === 'usb') prefix = 'U';
  else if (sigCategory === 'control') prefix = 'C';
  else if (sigCategory === 'power') prefix = 'P';
  else if (sigCategory === 'network') prefix = 'AVS';

  // 2. Determine Tier (1 = Input, 2 = Output)
  let tier: 1 | 2 = options.tier || 1;
  if (!options.tier) {
    if (sigCategory === 'audio-speaker') {
      tier = 2; // Speaker is always output from amplifier
    } else if (sigCategory === 'audio-mic') {
      tier = 1; // Mic is input to system
    } else if (sigCategory === 'power') {
      tier = 1;
    } else if (toDevice && (toDevice.category === 'display' || toDevice.category === 'speaker')) {
      tier = 2; // Signal feeding endpoint display/speaker is output
    } else if (fromDevice && (fromDevice.category === 'video-switch' || fromDevice.category === 'dsp' || fromDevice.category === 'amplifier')) {
      tier = 2; // Signal leaving switcher/DSP/amp is output
    } else if (fromDevice && (fromDevice.category === 'video-source' || fromDevice.category === 'conferencing')) {
      tier = 1; // Signal leaving primary source is input
    } else if (toDevice && (toDevice.category === 'video-switch' || toDevice.category === 'dsp')) {
      tier = 1; // Signal entering switcher/DSP is input
    }
  }

  // 3. Determine Hop Index & Daisy Chain Context
  // If fromDevice is a speaker or pass-through/daisy-chain device receiving an incoming cable,
  // automatically advance the hop index (+100) while keeping the same circuit sequence number
  let daisyHop: number | null = null;
  let daisySequence: number | null = null;
  let daisyTier: (1 | 2) | null = null;
  let daisyPrefix: string | null = null;

  if (
    options.hopIndex === undefined &&
    fromDevice &&
    fromDevice.category !== 'amplifier' &&
    fromDevice.category !== 'video-switch' &&
    fromDevice.category !== 'dsp' &&
    fromDevice.category !== 'video-source'
  ) {
    // 1. Try finding cable feeding INTO fromDevice
    let incoming = existingCables.find((c) => {
      if (c.toDeviceId !== fromDevice.id) return false;
      if (toDevice && (c.fromDeviceId === toDevice.id || c.toDeviceId === toDevice.id)) return false;
      if (c.signalCategory === sigCategory) return true;
      if (c.signalCategory.startsWith('audio') && sigCategory.startsWith('audio')) return true;
      if (c.signalCategory.startsWith('video') && sigCategory.startsWith('video')) return true;
      if (c.lineStyle === 'wireless' || c.cableType?.toLowerCase().includes('wireless')) return true;
      return false;
    });

    // 2. If not found and toDevice is a speaker/endpoint, check if wiring was done in reverse
    if (!incoming && toDevice && (toDevice.category === 'speaker' || toDevice.category === 'display')) {
      incoming = existingCables.find((c) => {
        if (c.toDeviceId !== toDevice.id) return false;
        if (c.fromDeviceId === fromDevice.id || c.toDeviceId === fromDevice.id) return false;
        if (c.signalCategory === sigCategory) return true;
        if (c.signalCategory.startsWith('audio') && sigCategory.startsWith('audio')) return true;
        if (c.signalCategory.startsWith('video') && sigCategory.startsWith('video')) return true;
        if (c.lineStyle === 'wireless' || c.cableType?.toLowerCase().includes('wireless')) return true;
        return false;
      });
    }

    // 3. Fallback: check any connected cable to fromDevice (bidirectional / loop-thru / wireless)
    if (!incoming) {
      incoming = existingCables.find((c) => {
        const isConnected = c.toDeviceId === fromDevice.id || c.fromDeviceId === fromDevice.id;
        if (!isConnected) return false;
        if (toDevice && (c.toDeviceId === toDevice.id || c.fromDeviceId === toDevice.id)) return false;
        if (c.signalCategory === sigCategory) return true;
        if (c.signalCategory.startsWith('audio') && sigCategory.startsWith('audio')) return true;
        if (c.signalCategory.startsWith('video') && sigCategory.startsWith('video')) return true;
        if (c.lineStyle === 'wireless' || c.cableType?.toLowerCase().includes('wireless')) return true;
        return false;
      });
    }

    if (incoming && incoming.cableIdTag) {
      const parsed = parseCableTag(incoming.cableIdTag);
      if (parsed) {
        daisyHop = (parsed.hop + 1) % 10;
        daisySequence = parsed.sequence;
        daisyTier = parsed.tier as 1 | 2;
        daisyPrefix = parsed.prefix;
      }
    }
  }

  if (daisyTier && !options.tier) {
    tier = daisyTier;
  }
  if (daisyPrefix) {
    prefix = daisyPrefix;
  }

  const hop = options.hopIndex !== undefined ? options.hopIndex : (daisyHop !== null ? daisyHop : 0);

  // 4. Find next available sequence number
  const basePrefix = `${prefix}${tier}${hop}`;
  const usedSequences = new Set<number>();

  existingCables.forEach((c) => {
    if (!c.cableIdTag) return;
    const cleanTag = c.cableIdTag.toUpperCase();
    if (cleanTag.startsWith(basePrefix)) {
      const rest = cleanTag.substring(basePrefix.length);
      const numMatch = rest.match(/^(\d+)/);
      if (numMatch) {
        usedSequences.add(parseInt(numMatch[1], 10));
      }
    }
  });

  let seq = options.sequenceOverride || (daisySequence !== null ? daisySequence : 1);
  if (!options.sequenceOverride) {
    // If daisy sequence is already taken by another branch, find next available sequence
    if (daisySequence !== null && usedSequences.has(seq)) {
      while (usedSequences.has(seq)) {
        seq++;
      }
    } else if (daisySequence === null) {
      while (usedSequences.has(seq)) {
        seq++;
      }
    }
  }

  const seqStr = String(seq).padStart(2, '0');
  let result = `${basePrefix}${seqStr}`;

  if (options.stereoChannel) {
    result += `-${options.stereoChannel}`;
  }

  return result;
}

/**
 * Bumps converter hop (+100): e.g. V1001 -> V1101 -> V1201, or V2001 -> V2101
 */
export function addConverterHopToTag(tag: string): string {
  const parsed = parseCableTag(tag);
  if (!parsed) {
    return tag.replace(/(\d)(\d)(\d+)/, (_, t, h, s) => {
      const nextHop = (parseInt(h, 10) + 1) % 10;
      return `${t}${nextHop}${s}`;
    });
  }

  const nextHop = (parsed.hop + 1) % 10;
  const seqStr = String(parsed.sequence).padStart(2, '0');
  return `${parsed.prefix}${parsed.tier}${nextHop}${seqStr}${parsed.stereoSuffix}`;
}

/**
 * Decrements converter hop (-100): e.g. V1101 -> V1001
 */
export function subtractConverterHopFromTag(tag: string): string {
  const parsed = parseCableTag(tag);
  if (!parsed) return tag;

  const prevHop = Math.max(0, parsed.hop - 1);
  const seqStr = String(parsed.sequence).padStart(2, '0');
  return `${parsed.prefix}${parsed.tier}${prevHop}${seqStr}${parsed.stereoSuffix}`;
}

/**
 * Toggles Input (1) vs Output (2) tier on tag: e.g. V1001 <-> V2001, C1001 <-> C2001
 */
export function toggleTagTier(tag: string): string {
  const parsed = parseCableTag(tag);
  if (!parsed) return tag;

  const nextTier = parsed.tier === 1 ? 2 : 1;
  const seqStr = String(parsed.sequence).padStart(2, '0');
  return `${parsed.prefix}${nextTier}${parsed.hop}${seqStr}${parsed.stereoSuffix}`;
}

/**
 * Splits or converts audio tag to stereo format (-L or -R or mono)
 */
export function toggleStereoChannel(tag: string, channel: 'L' | 'R' | 'MONO'): string {
  const base = tag.replace(/-[LR]$/i, '');
  if (channel === 'MONO') return base;
  return `${base}-${channel}`;
}
