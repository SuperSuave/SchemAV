import {
  ConnectorType,
  DeviceTemplate,
  EquipmentCategory,
  PortDefinition,
  SignalCategory,
} from '../types/cad';
import {
  normalizeConnectorType,
  normalizeEquipmentCategory,
  normalizeSignalCategory,
} from './deviceListImport';

export interface RawDraftPort {
  name?: string;
  direction?: string;
  signalCategory?: string;
  connectorType?: string;
  count?: number;
}

export interface RawDraftTemplate {
  manufacturer?: string;
  model?: string;
  productName?: string;
  modelNumber?: string;
  category?: string;
  rackUnits?: number;
  powerConsumptionWatts?: number;
  poeBudgetWatts?: number;
  amplifierChannelWatts?: number;
  speakerTapWatts?: number;
  speakerVoltageMode?: string;
  availableTaps?: number[];
  notes?: string;
  ports?: RawDraftPort[];
}

const KNOWN_BRANDS = [
  'Extron', 'Crestron', 'Q-SYS', 'QSC', 'Biamp', 'BSS', 'Shure', 'Sennheiser', 'Audio-Technica',
  'Yamaha', 'Allen & Heath', 'Symetrix', 'Crown', 'AtlasIED', 'JBL', 'Bose', 'Kramer', 'Atlona',
  'Sony', 'Samsung', 'LG', 'Panasonic', 'NEC', 'Barco', 'Christie', 'Epson', 'BenQ', 'Cisco',
  'Poly', 'Logitech', 'Blackmagic', 'Epiphan', 'BirdDog', 'Bolin', 'Vaddio', 'PTZOptics', 'Aver',
  'Axis', 'Netgear', 'Luxul', 'Araknis', 'Furman', 'SurgeX', 'Middle Atlantic', 'Chief', 'Peerless',
  'Audinate', 'Lowell', 'Bogen', 'Electro-Voice', 'Meyer Sound', 'Danley', 'Linea Research', 'Powersoft',
];

const CATEGORY_RULES: { category: EquipmentCategory; pattern: RegExp }[] = [
  { category: 'dsp', pattern: /\b(digital signal processor|audio processor|dsp|matrix mixer|audio mixer|sound processor)\b/i },
  { category: 'video-switch', pattern: /\b(matrix switcher|video switcher|presentation switcher|hdmi switcher|hdmi switching|seamless switcher|multi-window processor|video processor|switcher|video endpoint|network video endpoint|hdmi encoder|hdmi decoder|video encoder|video decoder|av encoder|av decoder|hdmi matrix|(?:hdmi|hdbaset|video|av)\s+(?:transmitter|extender|receiver))\b/i },
  { category: 'amplifier', pattern: /\b(power amplifier|amplifier|\bamp\b|amplifier channel)\b/i },
  { category: 'speaker', pattern: /\b(loudspeaker|ceiling speaker|surface mount speaker|subwoofer|column speaker|line array|pendant speaker|horn speaker)\b/i },
  { category: 'display', pattern: /\b(interactive display|flat panel|display|projector|led wall|monitor)\b/i },
  { category: 'video-source', pattern: /\b(ptz camera|conference camera|camera|document camera|video source)\b/i },
  { category: 'audio-source', pattern: /\b(microphone|wireless receiver|lavalier|handheld transmitter|audio source|\bmic\b|ceilingmic|dante (?:audio )?receiver|network(?:ed)? audio receiver)\b/i },
  { category: 'network', pattern: /\b(network switch|ethernet switch|poe\+? switch|gigabit switch|av over ip switch)\b/i },
  { category: 'conferencing', pattern: /\b(video conferencing|videoconferencing|conferencing codec|conference codec|\bcodec\b|conference system|(?:conferencing|conference) hub|web-based conferencing)\b/i },
  { category: 'power', pattern: /\b(power conditioners?|power distribution(?: units?)?|intelligent power|pdus?|uninterruptible power|\bups\b|power sequencers?|power strips?|surge protectors?|outlets?|receptacles?|racklink|power switche?s?)\b/i },
];

interface PortGroupPattern {
  pattern: RegExp;
  connector: ConnectorType;
  signal: SignalCategory;
}

const PORT_GROUP_PATTERNS: PortGroupPattern[] = [
  { pattern: /\bHDBaseT\b|\bDTP\b/gi, connector: 'HDBaseT', signal: 'video' },
  { pattern: /DisplayPort/gi, connector: 'DisplayPort', signal: 'video' },
  { pattern: /\bHDMI\b/gi, connector: 'HDMI', signal: 'video' },
  { pattern: /\bHD-?15\b|\bVGA\b/gi, connector: 'HD15', signal: 'video' },
  { pattern: /\bSDI\b/gi, connector: 'SDI', signal: 'video' },
  { pattern: /\bDante\b/gi, connector: 'RJ45', signal: 'dante' },
  { pattern: /\bRJ-?45\b|\bEthernet\b|\bPoE\b/gi, connector: 'RJ45', signal: 'network' },
  { pattern: /\bEuroblock\b|\bPhoenix\b/gi, connector: 'Euroblock', signal: 'audio-line' },
  { pattern: /\bSpeakon\b/gi, connector: 'Speakon', signal: 'audio-speaker' },
  { pattern: /\bXLR\b/gi, connector: 'XLR', signal: 'audio-line' },
  { pattern: /\bRCA\b/gi, connector: 'RCA', signal: 'audio-line' },
  { pattern: /3\.5\s?mm|\bmini-jack\b/gi, connector: '3.5mm', signal: 'audio-line' },
  { pattern: /\bUSB[-\s]*(?:type[-\s]*)?C\b/gi, connector: 'USB-C', signal: 'usb' },
  { pattern: /\bUSB[-\s]*(?:type[-\s]*)?A\b|\bUSB\s+(?:host|port)\b/gi, connector: 'USB-A', signal: 'usb' },
  { pattern: /\bUSB[-\s]*(?:type[-\s]*)?B\b|\bmini[-\s]?USB\b/gi, connector: 'USB-B', signal: 'usb' },
  { pattern: /\bRS-?232\b|\bserial\b/gi, connector: 'RS-232', signal: 'control' },
  { pattern: /\bGPIO\s+(?:ports?|connectors?|interfaces?)\b/gi, connector: 'Euroblock', signal: 'control' },
  { pattern: /\brelays\b|\brelay\s+(?:ports?|outputs?|inputs?|connectors?|terminals?)\b|\b(?:ports?|outputs?|inputs?)\s+relays?\b/gi, connector: 'Relay', signal: 'control' },
  { pattern: /\bIEC[-\s]?(?:AC|C13|C14)\b/gi, connector: 'IEC-AC', signal: 'power' },
  { pattern: /\bDC\s+barrel\b|\bDC\s+(?:power\s+)?(?:jack|plug|connector)\b/gi, connector: 'DC-Barrel', signal: 'power' },
];

function cleanLine(value: unknown, maxLength = 160): string {
  return typeof value === 'string'
    ? value.replace(/\s+/g, ' ').trim().slice(0, maxLength)
    : '';
}

function clampNumber(value: unknown, min: number, max: number): number | undefined {
  const num = typeof value === 'number' ? value : typeof value === 'string' ? Number.parseFloat(value) : NaN;
  if (!Number.isFinite(num)) return undefined;
  return Math.min(max, Math.max(min, num));
}

function categoryFromText(text: string): EquipmentCategory {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  // The page title, product name, and first heading carry more product-identity
  // signal than technology words (DSP, Dante) repeated in the body copy.
  const identityParts: string[] = [];
  for (let i = 0; i < Math.min(lines.length, 10); i += 1) {
    const line = lines[i];
    if (/^category\s*[:\-]/i.test(line)) continue;
    if (/^(?:product\s*name|product|title)\s*[:\-]/i.test(line)) {
      identityParts.push(line);
      continue;
    }
    if (i <= 1) identityParts.push(line);
  }
  const identityText = identityParts.join(' ');
  const countMatches = (source: string, pattern: RegExp) =>
    (source.match(new RegExp(pattern.source, 'gi')) || []).length;

  const CATEGORY_BOOSTS: { category: EquipmentCategory; pattern: RegExp; weight: number }[] = [
    { category: 'conferencing', pattern: /\b(?:conferencing|conference)\s+hub\b/gi, weight: 6 },
  ];
  let best: { category: EquipmentCategory; score: number } | null = null;
  for (const rule of CATEGORY_RULES) {
    const identityScore = countMatches(identityText, rule.pattern);
    const bodyScore = countMatches(text, rule.pattern);
    let score = bodyScore + identityScore * 4;
    for (const boost of CATEGORY_BOOSTS) {
      if (boost.category === rule.category) score += countMatches(text, boost.pattern) * boost.weight;
    }
    if (score > 0 && (!best || score > best.score)) {
      best = { category: rule.category, score };
    }
  }
  return best?.category || 'control';
}

function detectManufacturer(text: string): string {
  const explicit = text.match(/(?:manufacturer|brand|vendor|made by)\s*[:\-]\s*([^\n|,]{2,60})/i);
  if (explicit) {
    const value = cleanLine(explicit[1], 60);
    if (value) return value;
  }
  let bestBrand = '';
  let bestCount = 0;
  for (const brand of KNOWN_BRANDS) {
    const escaped = brand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const matches = text.match(new RegExp(`\\b${escaped}\\b`, 'gi'));
    const count = matches ? matches.length : 0;
    if (count > bestCount) {
      bestCount = count;
      bestBrand = brand;
    }
  }
  if (bestBrand) return bestBrand;
  // Infer unknown vendor names from the lead heading (e.g. "AVCorp DSP-X Audio Processor").
  const leadLine = text.split(/\r?\n/).map((line) => line.trim()).find(Boolean) || '';
  const leadTokens = leadLine.split(/\s+/);
  const leadToken = leadTokens[0] || '';
  const secondToken = leadTokens[1] || '';
  const genericLeadWords = new Set([
    'audio', 'video', 'digital', 'network', 'wireless', 'professional', 'compact', 'high', 'model',
    'product', 'specification', 'specifications', 'datasheet', 'features', 'overview', 'description',
    'power', 'camera', 'speaker', 'amplifier', 'processor', 'switcher', 'display', 'projector', 'the',
    'this', 'a', 'an', 'new',
  ]);
  const looksLikeVendor =
    leadToken.length >= 3 &&
    leadToken.length <= 24 &&
    /^[A-Z][A-Za-z-]*$/.test(leadToken) &&
    !genericLeadWords.has(leadToken.toLowerCase());
  if (
    looksLikeVendor &&
    /^[A-Z][A-Za-z0-9-]*(?:corp|corporation|inc|llc|ltd|co|technologies|tech|systems|labs|electronics|instruments|solutions)$/i.test(
      leadToken
    )
  ) {
    return leadToken;
  }
  // Lead heading of the form "Vendor Model-Name ..." where the second token is a model identifier.
  if (looksLikeVendor && /[A-Za-z]/.test(secondToken) && /[A-Z]{2,}|\d/.test(secondToken)) {
    return leadToken;
  }
  return 'Unknown';
}

const RELATED_SECTION_PATTERN =
  /^(?:related products|accessories\s*&\s*compatible products|compatible products|optional accessories|recommended products|you may also like|customers also viewed|frequently bought together|related items|shop accessories|similar products)\s*:?$/i;

const RESOURCE_LINE_PATTERN =
  /\b(?:user\s+(?:guide|manual)|hardware\s+(?:user\s+)?guide|installation\s+guide|quick\s*start(?:\s+guide)?|spec(?:ification)?s?\s+sheets?|spec\s+sheet|technical\s+notes?|tech\s+notes?|application\s+(?:guide|note)|brochure|datasheets?|data\s+sheet|declaration\s+of\s+conformity|compliance\s+documents?|drawings?|revit|image\s+gallery|available\s+for\s+download|translated\s+documents?|release\s+notes?|firmware|software\s+(?:download|update|release)|white\s?papers?|case\s+stud(?:y|ies)|cad\s+files?|bim\s+files?)\b/i;

const ACCESSORY_MENTION_PATTERN =
  /\b(?:sold separately|available separately|purchased separately|optional accessory|aux power supply accessory|power supply accessory|poe injector|injector)\b/i;

/** Removes related-product and accessory sections that follow the main product copy. */
function getProductContent(text: string): string {
  const lines = String(text || '').split(/\r?\n/);
  const cutIndex = lines.findIndex(
    (line, index) => index > 4 && RELATED_SECTION_PATTERN.test(line.trim())
  );
  return (cutIndex > 2 ? lines.slice(0, cutIndex) : lines).join('\n').trim();
}

const PRODUCT_DESCRIPTOR_SUFFIX =
  /\s+(?:(?:meeting|conference|classroom|huddle)\s+room\s+)?(?:(?:network(?:ed)?|digital|compact|powered|active|scaling|presentation|seamless|multi-?format|audio|video|conferencing|wireless|matrix)\s+)*(?:matrix switcher|switcher|dsp|processor|microphone|speaker|loudspeaker|amplifier|hub|codec|transmitter|receiver|extender|controller)\b.*$/i;

/** Removes download/resource list lines and v2 "removed feature" changelog notes. */
function removeAccessoryMentions(line: string): string {
  if (!ACCESSORY_MENTION_PATTERN.test(line)) return line;
  const pipeIndex = line.indexOf('|');
  if (pipeIndex > 0 && ACCESSORY_MENTION_PATTERN.test(line.slice(0, pipeIndex))) return '';
  let cleaned = line.replace(
    /\s*\([^)]*(?:sold separately|available separately|purchased separately|optional accessory|injector|accessor(?:y|ies))[^)]*\)/gi,
    ''
  );
  cleaned = cleaned
    .split(/,\s+/)
    .filter((part) => !ACCESSORY_MENTION_PATTERN.test(part))
    .join(', ');
  if (ACCESSORY_MENTION_PATTERN.test(cleaned)) return '';
  return cleaned.trim();
}

function getProductScanText(text: string): string {
  return getProductContent(text)
    .split(/\r?\n/)
    .filter((line) => {
      const trimmed = line.trim();
      if (!trimmed) return false;
      // Keep pipe-delimited spec rows even when a feature word such as firmware
      // appears inside the row (for example an RJ45 firmware/control port).
      if (!trimmed.includes('|') && RESOURCE_LINE_PATTERN.test(trimmed)) return false;
      return !/^(?:resources|documents|software|specifications|image gallery|drawings|revit|english|translated documents|title|close|previous slide|next slide|click to enlarge)$/i.test(
        trimmed
      );
    })
    .map((line) => {
      const maskedRemoved = /\b(?:no\s+longer\s+(?:feature|features|include|includes|have|support)|have\s+been\s+(?:replaced|removed)|has\s+been\s+(?:replaced|removed)|are\s+no\s+longer|not\s+included\s+on\s+v2|removed\s+in\s+v2)\b/i.test(
        line
      )
        ? ' '.repeat(Math.min(line.length, 160))
        : line;
      return removeAccessoryMentions(maskedRemoved);
    })
    .filter((line) => line.trim().length > 0)
    .join('\n');
}

function cleanExplicitModel(value: string): string {
  const firstSentence = value
    .replace(/^#\s*/, '')
    .split(/\r?\n/)[0]
    .split(/(?:\.\s+|\s*[,;|]\s*|\s+\()/)[0];
  return cleanLine(firstSentence, 60).replace(/[.,;]+$/, '').trim();
}

function detectModel(text: string): string {
  const main = getProductContent(text);
  const lines = main.split(/\r?\n/).map((line) => line.trim());
  const modelLinePattern =
    /^(?:model(?:\s*(?:number|no\.?|#))?|part\s*(?:number|no\.?|#)|sku)\s*(?:[:\-=|]\s*|\s+)([^\n|]{2,60})$/i;
  for (const line of lines) {
    // Skip accessory model rows such as "Model: PW-2407WU (sold separately)".
    if (/\b(?:sold separately|optional|not included|accessor(?:y|ies)|power pack)\b/i.test(line)) continue;
    const modelMatch = line.match(modelLinePattern);
    if (modelMatch) {
      const cleaned = cleanExplicitModel(modelMatch[1]);
      // Values such as "AD4Q-DC=-A" are internal SKU codes, not the product model.
      if (cleaned && !cleaned.includes('=')) return cleaned;
    }
  }
  const inlineModel = main.match(
    /(?:model(?:\s*(?:number|no\.?|#))?|part\s*(?:number|no\.?|#)|sku)\s*[:=]\s*([^\n|]{2,60})/i
  );
  if (inlineModel && !/\b(?:sold separately|optional|not included|accessor(?:y|ies)|power pack)\b/i.test(inlineModel[0])) {
    const cleaned = cleanExplicitModel(inlineModel[1]);
    if (cleaned && !cleaned.includes('=')) return cleaned;
  }
  // Prefer an explicit Product Name line when present; otherwise use the page title.
  const productNameMatch = main.match(/^\s*product\s*name\s*[:\-]\s*([^\n]{2,90})$/im);
  const titleLine = productNameMatch
    ? cleanLine(productNameMatch[1], 90)
    : lines.find(
        (line) =>
          line.length >= 2 &&
          !/^https?:\/\//i.test(line) &&
          !RESOURCE_LINE_PATTERN.test(line) &&
          !/^(?:spec(?:ification)?s?|features|overview|description|technical|category|resources|documents)\b/i.test(
            line
          )
      );
  if (titleLine) {
    let titleLead = titleLine
      .split(/\s+[|\u2013\u2014]\s+|\s+-\s+/)[0]
      .replace(/\s*\([^)]*\)\s*$/, '')
      .trim();
    for (const brand of KNOWN_BRANDS) {
      const escaped = brand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const prefix = new RegExp(`^${escaped}[\\s|:\\-]+`, 'i');
      if (prefix.test(titleLead)) {
        titleLead = titleLead.replace(prefix, '').trim();
        break;
      }
    }
    const titleTokens = titleLead.split(/\s+/).filter(Boolean);
    if (
      titleLead.length >= 2 &&
      titleLead.length <= 28 &&
      titleTokens.length <= 2 &&
      /[A-Za-z]/.test(titleLead) &&
      /\d/.test(titleLead)
    ) {
      return titleLead;
    }
    const descriptorStripped = titleLead.replace(PRODUCT_DESCRIPTOR_SUFFIX, '').trim();
    if (
      descriptorStripped !== titleLead &&
      descriptorStripped.length >= 2 &&
      descriptorStripped.length <= 40 &&
      descriptorStripped.split(/\s+/).filter(Boolean).length <= 3 &&
      /[A-Za-z]/.test(descriptorStripped) &&
      /\d/.test(descriptorStripped) &&
      !/\b(?:4K|8K|UHD|HDR|HDCP|1080[pi]?|2160p|4x4|8x8|60\s*Hz)\b/i.test(descriptorStripped)
    ) {
      return descriptorStripped;
    }
    const modelToken = titleTokens
      .map((token) => token.replace(/^[(\[]+|[)\],.;:]+$/g, ''))
      .find(
        (token) =>
          token.length >= 3 &&
          token.length <= 28 &&
          /[A-Za-z]/.test(token) &&
          /\d/.test(token) &&
          !/^(?:19|1U|2U|1RU|2RU|4K\d*|1080[PI]?)$/i.test(token)
      );
    if (modelToken) return modelToken;
  }
  // Look for an alphanumeric token containing both letters and digits (common model format).
  const candidates = getProductScanText(text).slice(0, 1800).match(/\b[A-Z][A-Z0-9]*[-]?[A-Z0-9-]*(?:\.[0-9A-Z]+)?\b/g) || [];
  const ignored = new Set([
    'HDMI', 'HDBaseT', 'DisplayPort', 'Speakon', 'Euroblock', 'Dante', 'RJ45', 'RS232', 'RS-232',
    'USB-C', 'USB-A', 'USB-B', 'PoE', 'PoE+', 'LED', 'LCD', 'OLED', 'UHD', '4K60', '1080P', 'IP',
    'AES67', 'AES70', 'AVB', 'HDCP', 'GPIO', 'SIP', 'VOIP', 'USB', 'CAT6', 'CAT5E',
    'RJ-45', 'HD-15', 'DC-BARREL', 'USB-A', 'USB-B', 'USB-C',
  ]);
  for (const candidate of candidates) {
    const token = candidate.trim();
    if (token.length < 3 || token.length > 28) continue;
    if (ignored.has(token.toUpperCase())) continue;
    if (/^(?:RJ-?45|RS-?232|HD-?15|USB-[ABC]|DC-BARREL|IEC(?:-AC)?)$/i.test(token)) continue;
    if (!/[A-Za-z]/.test(token) || !/\d/.test(token)) continue;
    if (/^(?:19|1U|2U|1RU|2RU|AV-?\d+)$/i.test(token)) continue;
    return token;
  }
  return '';
}

function parseRackUnits(text: string): number | undefined {
  const patterns = [
    /(\d+(?:\.\d+)?)\s*(?:RU|rack\s*units?|U)\b/i,
    /(?:rack\s*(?:height|units?|size)|height)\s*[:\-]?\s*(\d+(?:\.\d+)?)\s*(?:RU|U)\b/i,
    /rack\s*(?:units?|size)\s*[:\-]\s*(\d+(?:\.\d+)?)\b/i,
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match) {
      const value = Number.parseFloat(match[1]);
      if (Number.isFinite(value) && value >= 0 && value <= 12) return Math.round(value);
    }
  }
  if (
    /\b(?:surface[- ]mount(?:ed)?|wall[- ]mount(?:ed)?|tabletop|shelf[- ]mount(?:ed)?|in[- ]wall|desktop(?![\s-]+(?:software|app|application|tool|configuration|controller|control|client|browser|web|program|utility|suite|management|monitoring|console|interface)))\b/i.test(
      text
    ) &&
    !/\brack[- ]mount/i.test(text)
  ) {
    return 0;
  }
  return undefined;
}

function parseWattage(text: string, keywords: string[]): number | undefined {
  for (const keyword of keywords) {
    const regex = new RegExp(`${keyword}[^.\\n]{0,50}?(\\d+(?:\\.\\d+)?)\\s*(kW|W)\\b`, 'i');
    const match = text.match(regex);
    if (match) {
      const value = Number.parseFloat(match[1]);
      if (Number.isFinite(value)) return Math.round(value * (match[2].toLowerCase() === 'kw' ? 1000 : 1));
    }
  }
  return undefined;
}

interface NetworkAudioSourceFacts {
  ports: RawDraftPort[];
  notes: string[];
}

// "Dante Controller", "Dante-ready", and similar text does not mean this device
// has a Dante audio port.
const DANTE_SOFTWARE_REFERENCE =
  /\bsoftware[\s-]+based\s+dante\b|\bdante[\s-]+(?:controller|domain\s+manager|virtual\s+soundcard|software|ready|compatible|option(?:al)?|card|upgrade)\b/gi;

/** Replaces non-port Dante mentions with spaces so string indexes stay stable. */
function maskDanteSoftwareReferences(text: string): string {
  return text.replace(DANTE_SOFTWARE_REFERENCE, (match) => ' '.repeat(match.length));
}

/**
 * Models networked audio devices (Dante/AES67/AV-over-IP). Microphones get an
 * AV-facing RJ45 output and, when the text names a separate pendant/transmitter
 * RJ45 or drop-cable link, a microphone-link RJ45 input. Dante receivers get an
 * RJ45 input instead of an output.
 */
function getNetworkAudioSourceFacts(text: string): NetworkAudioSourceFacts | null {
  const withoutDanteSoftware = maskDanteSoftwareReferences(text);
  const dante = /\bdante\b|\baudinate\b/i.test(withoutDanteSoftware);
  const poe = /\bpoe\b|power over ethernet/i.test(withoutDanteSoftware);
  const rj45OrCat = /\b(?:rj-?45|cat(?:egory)?[\s-]?[56][ae]?|ethernet)\b/i.test(
    withoutDanteSoftware
  );
  const nonDanteNetworkAudio = /\b(?:networked?\s+audio|audio\s+over\s+ip|av\s+over\s+ip|aes67|ip\s+audio)\b/i.test(
    withoutDanteSoftware
  );
  const hasDanteTransport =
    /\b(?:networked?\s+audio|audio\s+over\s+ip|av\s+over\s+ip|aes67|ip\s+audio|network switch|network port|network audio)\b/i.test(
      withoutDanteSoftware
    ) ||
    poe ||
    rj45OrCat ||
    /\bdante\s+(?:microphone|ceilingmic|ceiling\s*microphone|mic|receiver|transmitter|interface|endpoint|audio)\b/i.test(
      withoutDanteSoftware
    );
  const networkedAudio = dante ? hasDanteTransport : nonDanteNetworkAudio;
  if (!networkedAudio || (!dante && !rj45OrCat && !poe)) return null;

  const receiverLike =
    /\b(?:receiver|decoder)\b/i.test(withoutDanteSoftware) &&
    !/\b(?:microphone|ceilingmic|ceiling\s*microphone|mic|pendant|transmitter|wireless\s+receiver|microphone\s+receiver)\b/i.test(
      withoutDanteSoftware
    );
  // Split into sentences so an unrelated RJ45 sentence cannot combine with a
  // transmitter+cable sentence. Keep units like "3 ft." inside one sentence.
  const sentences = text
    .replace(/\b(ft|in|mm|cm|m|oz|lb|approx|no|vs|etc)\./gi, '$1\u0001')
    .split(/(?<=[.!?])\s+|\r?\n+/)
    .map((sentence) => sentence.replace(/\u0001/g, '.'));
  const hasSeparateMicLink =
    !receiverLike &&
    sentences.some((sentence) => {
      const lower = sentence.toLowerCase();
      if (!/\b(?:rj-?45|drop cable|cat(?:egory)?[\s-]?[56][ae]?|ethernet)\b/.test(lower)) return false;
      const hasMicWord = /\b(?:microphone|mic|pendant)\b/.test(lower);
      const hasLinkPeer = /\b(?:pendant|interface box|transmitter|base unit|mic box)\b/.test(lower);
      return hasMicWord && hasLinkPeer;
    });
  const redundantPorts =
    /\b(?:redundant|primary\s+and\s+secondary|primary\/secondary|dual\s+(?:dante|network|rj-?45)|two\s+rj-?45|2\s*x?\s*rj-?45)\b/i.test(
      withoutDanteSoftware
    );
  const portCount = redundantPorts ? 2 : 1;
  const direction: 'input' | 'output' = receiverLike ? 'input' : 'output';
  const portName = dante
    ? receiverLike
      ? poe
        ? 'Dante In / PoE'
        : 'Dante In'
      : poe
      ? 'Dante / PoE'
      : 'Dante'
    : receiverLike
    ? 'Network Audio In'
    : poe
    ? 'Network Audio / PoE'
    : 'Network Audio';

  const ports: RawDraftPort[] = [];
  if (hasSeparateMicLink) {
    ports.push({
      name: 'Mic Link',
      direction: 'input',
      signalCategory: 'audio-mic',
      connectorType: 'RJ45',
      count: 1,
    });
  }
  ports.push({
    name: portName,
    direction,
    signalCategory: dante ? 'dante' : 'network',
    connectorType: 'RJ45',
    count: portCount,
  });

  const notes: string[] = [];
  const portWord = portCount === 2 ? 'two redundant RJ45 ports' : 'one RJ45 port';
  if (dante) {
    notes.push(
      poe && !receiverLike
        ? `Dante audio, PoE power, and control share ${portWord}`
        : `Dante audio uses ${portWord}`
    );
  } else {
    notes.push(
      poe && !receiverLike ? `Network audio and PoE share ${portWord}` : `Network audio uses ${portWord}`
    );
  }
  if (hasSeparateMicLink) notes.push('Microphone connects with a separate RJ45 cable');
  return { ports, notes };
}

const INPUT_DIRECTION_WORD = /\b(inputs?|in|ingest|receive|rx|mic|microphone)\b/i;
const OUTPUT_DIRECTION_WORD = /\b(outputs?|out|send|display|loop|tx|amplified|amplifier|speaker)\b/i;
const WORD_NUMBER_VALUES: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, sixteen: 16,
};

function directionWordIndex(text: string, pattern: RegExp, prefer: 'first' | 'last'): number {
  const re = new RegExp(pattern.source, 'gi');
  let index = -1;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    index = match.index;
    if (prefer === 'first') return index;
  }
  return index;
}

/** Picks the nearest direction word instead of treating a whole sentence as both directions. */
function resolveDirectionFromClause(
  text: string,
  prefer: 'first' | 'last'
): 'input' | 'output' | 'bidirectional' | undefined {
  const lower = text.toLowerCase();
  if (/\b(?:inputs?\s*\/\s*outputs?|inputs?\s+(?:and|&)\s+outputs?|bi-?directional|in\s*\/\s*out)\b/i.test(lower)) {
    return 'bidirectional';
  }
  const inputIndex = directionWordIndex(lower, INPUT_DIRECTION_WORD, prefer);
  const outputIndex = directionWordIndex(lower, OUTPUT_DIRECTION_WORD, prefer);
  if (inputIndex < 0 && outputIndex < 0) return undefined;
  if (inputIndex < 0) return 'output';
  if (outputIndex < 0) return 'input';
  return prefer === 'first'
    ? outputIndex < inputIndex
      ? 'output'
      : 'input'
    : outputIndex > inputIndex
    ? 'output'
    : 'input';
}

function findSectionDirection(scanText: string, index: number): 'input' | 'output' | undefined {
  const context = scanText.slice(Math.max(0, index - 320), index);
  const headingMatches = [
    ...context.matchAll(/^[ \t]*(inputs?|outputs?|ports?|connectors?)[ \t]*:?[ \t]*$/gim),
  ];
  if (headingMatches.length === 0) return undefined;
  const heading = headingMatches[headingMatches.length - 1][1].toLowerCase();
  if (heading.startsWith('output')) return 'output';
  if (heading.startsWith('input')) return 'input';
  return undefined;
}

function collectPortGroupsFromText(
  scanText: string,
  options: {
    forcedDirection?: 'input' | 'output';
    skipConnectors?: Set<string>;
    name?: string;
    maxResults?: number;
  } = {}
): RawDraftPort[] {
  const results: RawDraftPort[] = [];
  const maxResults = options.maxResults ?? 24;
  for (const group of PORT_GROUP_PATTERNS) {
    if (options.skipConnectors?.has(group.connector)) continue;
    const groupPorts: RawDraftPort[] = [];
    group.pattern.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = group.pattern.exec(scanText)) !== null) {
      const idx = match.index;
      const before = scanText.slice(Math.max(0, idx - 55), idx);
      const after = scanText.slice(idx + match[0].length, idx + match[0].length + 36);
      // Reject "16 x 16 Dante" channel matrices while allowing "2 x locking XLR".
      const isMatrixBefore = /(?<![\d.])\d{1,2}[ \t]*[x×][ \t]*\d{1,2}[ \t]*$/.test(before);
      const prefixMatch = isMatrixBefore
        ? null
        : before.match(
            /(?<![\d.])(\d{1,2})[ \t]*[x×][ \t]*(?:[A-Za-z][A-Za-z0-9()/.-]*[ \t]+){0,2}$/i
          ) || before.match(/(?<![\d.])(\d{1,2})[ \t]*(?:ports?|ch(?:annel)?s?)?[ \t]*$/i);
      const wordPrefixMatch = isMatrixBefore
        ? null
        : before.match(
            /\b(one|two|three|four|five|six|seven|eight|nine|ten|twelve|sixteen)[ \t]+(?:[A-Za-z][A-Za-z0-9()/.-]*[ \t]+){0,2}$/i
          );
      let count = prefixMatch
        ? Number.parseInt(prefixMatch[1], 10)
        : wordPrefixMatch
        ? WORD_NUMBER_VALUES[wordPrefixMatch[1].toLowerCase()] ?? 1
        : 1;
      if (!prefixMatch && !wordPrefixMatch && !isMatrixBefore) {
        const rangeMatch = after.match(
          /^[ \t]*(?:(?:ports?|input[s]?|output[s]?|channels?)[ \t]*[:\-]?|:)[ \t]*(\d{1,2})\b/i
        );
        const rangeParenMatch = after.match(
          /^[ \t]*(?:in(?:put)?s?|out(?:put)?s?)?[ \t]*(\d{1,2})[ \t]*-[ \t]*(\d{1,2})[ \t]*\((\d{1,2})\)/i
        );
        if (rangeMatch) count = Number.parseInt(rangeMatch[1], 10);
        else if (rangeParenMatch) {
          const explicitCount = Number.parseInt(rangeParenMatch[3], 10);
          count = explicitCount >= 1 && explicitCount <= 24 ? explicitCount : Math.abs(Number.parseInt(rangeParenMatch[2], 10) - Number.parseInt(rangeParenMatch[1], 10)) + 1;
        }
      }
      if (!Number.isFinite(count) || count < 1 || count > 24) count = 1;
      // Direction is decided from the clause right next to the connector first
      // ("2 Euroblock inputs"), then from the clause immediately before it.
      const afterClause = after.slice(0, 36).split(/[.,;\n]/)[0];
      const beforeClause = (before.split(/[.,;\n]/).pop() || '').slice(-30);
      let direction: 'input' | 'output' | 'bidirectional' = 'input';
      if (options.forcedDirection) {
        direction = options.forcedDirection;
      } else {
        const afterDir =
          resolveDirectionFromClause(afterClause, 'first') || resolveDirectionFromClause(match[0], 'first');
        if (afterDir) direction = afterDir;
        else {
          const beforeDir = resolveDirectionFromClause(beforeClause, 'last');
          if (beforeDir) direction = beforeDir;
          else {
            // List-style rows such as "Outputs: 2 HDMI, 1 DTP." put the direction
            // word before a comma-separated list item.
            const linePrefix = before.split(/\n/).pop() || '';
            const lineDir = resolveDirectionFromClause(linePrefix, 'last');
            direction = lineDir || findSectionDirection(scanText, idx) || 'input';
          }
        }
      }
      const context = `${beforeClause} ${afterClause}`.toLowerCase();
      if (group.connector === 'RJ45') {
        const lineStart = scanText.lastIndexOf('\n', Math.max(0, idx - 1)) + 1;
        const lineEnd = scanText.indexOf('\n', idx + match[0].length);
        const line = scanText.slice(lineStart, lineEnd < 0 ? undefined : lineEnd).trim();
        const beforeMatchOnLine = scanText.slice(lineStart, idx);
        const prevLineStart = scanText.lastIndexOf('\n', Math.max(0, lineStart - 2));
        const prevLine = scanText.slice(Math.max(0, prevLineStart + 1), Math.max(0, lineStart - 1)).trim();
        const nextLineEnd = lineEnd < 0 ? -1 : scanText.indexOf('\n', lineEnd + 1);
        const nextLine = lineEnd < 0 ? '' : scanText.slice(lineEnd + 1, nextLineEnd < 0 ? undefined : nextLineEnd).trim();
        const cableProductLine =
          /\bcables?\b/i.test(beforeMatchOnLine) &&
          !/\b(?:connections?|ports?|connectors?|interfaces?|jacks?)\b/i.test(beforeMatchOnLine);
        const adjacentCableLabel = /^cables?$/i.test(nextLine) || /^cables?$/i.test(prevLine);
        const bareEthernetNearCable =
          /^ethernet$/i.test(line) && /\bcables?\b/i.test(scanText.slice(Math.max(0, idx - 240), idx));
        if (cableProductLine || adjacentCableLabel || bareEthernetNearCable) continue;
      }
      if (group.connector === 'DisplayPort' || group.connector === 'HDBaseT') {
        const explicitPortStart = /^(?:inputs?|outputs?|ports?|connectors?|in|out)\b/i.test(afterClause.trimStart());
        const beforeHasPortWord = /\b(?:inputs?|outputs?|ports?|connectors?)\b/i.test(beforeClause);
        // Skip compatibility/prose mentions such as "Dual-Mode DisplayPort compatible"
        // and "HDMI over HDBaseT" when no physical port is described.
        if (!prefixMatch && !wordPrefixMatch && !explicitPortStart && !beforeHasPortWord) continue;
      }
      let signal: SignalCategory = group.signal;
      if (group.connector === 'XLR' || group.connector === 'Euroblock' || group.connector === 'RCA' || group.connector === '3.5mm') {
        if (/\b(mic|microphone|phantom)\b/i.test(context)) signal = 'audio-mic';
        else if (/\b(speaker|70v|100v|amplifier output)\b/i.test(context)) signal = 'audio-speaker';
      }
      groupPorts.push({
        name: options.name || '',
        direction,
        signalCategory: signal,
        connectorType: group.connector,
        count,
      });
      if (groupPorts.length >= 200) break;
    }
    results.push(...mergeDuplicatePortGroups(groupPorts));
    if (results.length >= maxResults) return results;
  }
  return results;
}

function mergeDuplicatePortGroups(ports: RawDraftPort[]): RawDraftPort[] {
  const byKey = new Map<string, RawDraftPort>();
  for (const port of ports) {
    const key = `${port.connectorType || ''}|${port.signalCategory || ''}|${port.direction || ''}|${port.name || ''}`;
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, { ...port });
      continue;
    }
    existing.count = Math.max(existing.count ?? 1, port.count ?? 1);
  }
  return [...byKey.values()];
}

/** Reads a quantity-only table cell such as "10", "10 ports", or "(4)". */
function parseQuantityCell(value: string): number | null {
  const match = value
    .trim()
    .match(/^\(?(\d{1,2})\)?\s*(?:x|×|pcs?\.?|qty|ports?|channels?|jacks?|connectors?|inputs?|outputs?)?$/i);
  if (!match) return null;
  const count = Number.parseInt(match[1], 10);
  return Number.isFinite(count) && count >= 1 && count <= 64 ? count : null;
}

function parseLabeledSpecRow(label: string, value: string): RawDraftPort[] {
  const cleanLabel = cleanLine(label, 48);
  if (!cleanLabel) return [];
  const quantity = parseQuantityCell(value);
  if (/^lan(?:\s+[a-z0-9]+)?$/i.test(cleanLabel)) {
    return [
      {
        name: cleanLabel.toUpperCase(),
        direction: 'input',
        signalCategory: 'network',
        connectorType: 'RJ45',
        count: quantity ?? 1,
      },
    ];
  }
  if (/^rs-?232(?:\s+port)?$/i.test(cleanLabel)) {
    return [{ name: 'RS-232', direction: 'input', signalCategory: 'control', connectorType: 'RS-232', count: quantity ?? 1 }];
  }
  if (/^gpio$/i.test(cleanLabel)) {
    return [{ name: 'GPIO', direction: 'input', signalCategory: 'control', connectorType: 'Euroblock', count: quantity ?? 1 }];
  }
  if (/^input(?:s)?(?:\s+type)?$/i.test(cleanLabel) && /^usb\b/i.test(value.trim())) {
    return [{ name: 'USB', direction: 'input', signalCategory: 'usb', connectorType: 'USB-B', count: quantity ?? 1 }];
  }
  const lowerLabel = cleanLabel.toLowerCase();
  if (/\b(?:accessory|accessories|optional|sold separately|kit)\b/i.test(lowerLabel)) return [];
  const portLabelPattern =
    /\b(?:inputs?|outputs?|connectors?|ports?|interfaces?|hdmi|hdbaset|displayport|sdi|analog|usb|rs-?232|serial|lan(?:\s+[a-z])?|ethernet|network|dante|aes(?:3|67)?|xlr|euroblock|rj-?45|speaker|power input|power output|ac power input|dc input|gpio|relay|line (?:in|out)|mic(?:rophone)? (?:in|out)|audio i\/o)\b/i;
  if (!portLabelPattern.test(cleanLabel)) return [];
  const labelHasInput = /\binputs?\b/i.test(lowerLabel);
  const labelHasOutput = /\boutputs?\b/i.test(lowerLabel);
  let forcedDirection: 'input' | 'output' | undefined;
  if (labelHasInput && !labelHasOutput) forcedDirection = 'input';
  if (labelHasOutput && !labelHasInput) forcedDirection = 'output';
  const valuePorts = mergeDuplicatePortGroups(
    collectPortGroupsFromText(value, { forcedDirection, maxResults: 12 })
  );
  if (valuePorts.length > 0) return valuePorts;
  // Connector / Quantity tables put the count in a separate column from the port name.
  if (quantity !== null) {
    const labelPorts = mergeDuplicatePortGroups(
      collectPortGroupsFromText(cleanLabel, { forcedDirection, maxResults: 12 })
    );
    if (labelPorts.length === 1) return [{ ...labelPorts[0], count: quantity }];
  }
  return [];
}

function parseSpecTablePorts(scanText: string): RawDraftPort[] {
  const ports: RawDraftPort[] = [];
  let inConnectorList = false;
  for (const rawLine of scanText.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) {
      inConnectorList = false;
      continue;
    }
    const pipeIndex = line.indexOf('|');
    const hasPipe = pipeIndex > 0 && pipeIndex < line.length - 1;
    if (hasPipe) {
      const label = line.slice(0, pipeIndex).trim();
      const value = line.slice(pipeIndex + 1).trim();
      inConnectorList = /^connectors?$/i.test(label);
      if (!value) continue;
      if (inConnectorList) {
        ports.push(...mergeDuplicatePortGroups(collectPortGroupsFromText(value, { maxResults: 12 })));
      } else {
        ports.push(...parseLabeledSpecRow(label, value));
      }
      continue;
    }
    if (inConnectorList) {
      const rowPorts = mergeDuplicatePortGroups(collectPortGroupsFromText(line, { maxResults: 12 }));
      if (rowPorts.length > 0) ports.push(...rowPorts);
      else inConnectorList = false;
    }
  }
  return ports;
}

/** Reads connector heading rows such as "HDMI IN 1 - 2" followed by "(2) 19-pin HDMI...". */
function parseHeadingConnectorRows(scanText: string): RawDraftPort[] {
  const lines = scanText.split(/\r?\n/).map((line) => line.trim());
  const ports: RawDraftPort[] = [];
  for (let i = 0; i < lines.length - 1; i += 1) {
    const heading = lines[i];
    if (!/^[A-Za-z0-9][A-Za-z0-9 /+.-]{1,32}$/.test(heading)) continue;
    if (/^(?:inputs?|outputs?|ports?|connectors?|dimensions)$/i.test(heading)) continue;
    if (/^IR\b/i.test(heading)) continue;
    const countMatch = lines[i + 1].match(/^\((\d{1,2})\)\s*(.+)$/);
    if (!countMatch) continue;
    const count = Number.parseInt(countMatch[1], 10);
    if (!Number.isFinite(count) || count < 1 || count > 24) continue;
    const detailLines = [countMatch[2]];
    for (let j = i + 2; j < lines.length && detailLines.length < 4; j += 1) {
      const nextLine = lines[j];
      if (!nextLine) continue;
      if (/^\(\d{1,2}\)\s*/.test(nextLine)) break;
      // Stop before the next heading, such as "HDMI OUT" or "COM".
      if (/^[A-Za-z0-9][A-Za-z0-9 /+.-]{1,32}$/.test(nextLine) && !/[;:,.!?]$/.test(nextLine)) break;
      detailLines.push(nextLine);
    }
    const detailLower = detailLines.join(' ').toLowerCase();
    // Connector rows describe hardware (pin/jack/female/Type A); skip LED indicator rows.
    if (
      !/\b(?:connectors?|jacks?|plugs?|receptacles?|terminal\s+blocks?|female|male|\d+-pin\b|type[-\s]*(?:a|b|c)\b|hd-?15\b|rj-?45\b|mini[-\s]?phone)\b/i.test(
        detailLower
      )
    ) {
      continue;
    }
    const combined = `${heading} ${detailLines.join(' ')}`.toLowerCase();
    const headingLower = heading.toLowerCase();
    let connector: ConnectorType | null = null;
    let signal: SignalCategory = 'control';
    if (/\brs-?232\b|\bserial\b/.test(detailLower)) {
      connector = 'RS-232';
    } else if (/\bhdmi\b/.test(combined)) {
      connector = 'HDMI';
      signal = 'video';
    } else if (/\brj-?45\b/.test(detailLower) || /\b(?:dm|hdbaset)\b/.test(headingLower)) {
      if (/\b(?:dm|hdbaset|8g\+?)\b/.test(combined) && !/^lan\b/i.test(heading)) {
        connector = 'HDBaseT';
        signal = 'video';
      } else {
        connector = 'RJ45';
        signal = 'network';
      }
    } else if (/\busb\b/.test(combined)) {
      if (/\btype[-\s]*c\b/.test(detailLower)) {
        connector = 'USB-C';
        signal = 'usb';
      } else if (/\btype[-\s]*b\b|\bmini[-\s]?usb\b|\bmicro[-\s]?usb\b/.test(detailLower)) {
        connector = 'USB-B';
        signal = 'usb';
      } else if (/\btype[-\s]*a\b/.test(detailLower)) {
        connector = 'USB-A';
        signal = 'usb';
      }
    } else if (/\bhd-?15\b|\bvga\b/.test(combined)) {
      connector = 'HD15';
      signal = 'video';
    } else if (/\bdc\b[^.;]{0,30}\bpower\b/.test(combined)) {
      connector = 'DC-Barrel';
      signal = 'power';
    } else if (/\b3\.5\s?mm\b/.test(detailLower)) {
      connector = '3.5mm';
      signal = 'audio-line';
    }
    if (!connector) continue;
    let direction: 'input' | 'output' = 'input';
    if (/\b(?:out|output|outputs)\b/i.test(headingLower) || /\boutput\b/i.test(detailLines[1])) {
      direction = 'output';
    }
    ports.push({ direction, signalCategory: signal, connectorType: connector, count });
  }
  return ports;
}

interface AnalogIoSummary {
  ports: RawDraftPort[];
  note: string;
}

function getAnalogIoSummary(scanText: string): AnalogIoSummary {
  const summary = scanText.match(
    /\b(\d{1,2})\s+channels?\s+of\s+analog\s+(?:audio\s+)?(?:i\/?o|inputs?\s*(?:and|\/|&)\s*outputs?)\b/i
  );
  if (!summary) return { ports: [], note: '' };
  const total = Number.parseInt(summary[1], 10);
  if (!Number.isFinite(total) || total < 2 || total > 32) return { ports: [], note: '' };
  const flex = scanText.match(/\b(\d{1,2})\s+(?:configurable\s+)?flex\s+channels?\b/i);
  const flexCount = flex ? Number.parseInt(flex[1], 10) : 0;
  const fixed = flexCount >= 2 && flexCount < total ? total - flexCount : total;
  const inputCount = Math.floor(fixed / 2);
  const outputCount = fixed - inputCount;
  if (inputCount < 1 || outputCount < 1) return { ports: [], note: '' };
  const inputSignal = /\b(?:mic(?:rophone)?|mic\/line)\b/i.test(scanText) ? 'audio-mic' : 'audio-line';
  const ports: RawDraftPort[] = [
    { direction: 'input', signalCategory: inputSignal, connectorType: 'Euroblock', count: inputCount },
    { direction: 'output', signalCategory: 'audio-line', connectorType: 'Euroblock', count: outputCount },
  ];
  const flexNote =
    flexCount >= 2 && flexCount < total
      ? `; ${flexCount} Flex channels configurable as input or output`
      : '';
  return {
    ports,
    note: `${total} channels of analog I/O (${inputCount} inputs, ${outputCount} outputs${flexNote})`,
  };
}

function extractAnalogIoNotes(text: string): string[] {
  const summary = getAnalogIoSummary(getProductScanText(text));
  return summary.note ? [summary.note] : [];
}

function extractPortsFromText(
  text: string,
  category: EquipmentCategory,
  networkAudioFacts: NetworkAudioSourceFacts | null = null
): RawDraftPort[] {
  const portScanText = getProductScanText(text);
  const firstChunk = maskDanteSoftwareReferences(portScanText).slice(0, 18000);
  const skipRj45Groups = category === 'audio-source' && Boolean(networkAudioFacts);
  const specPorts = [...parseSpecTablePorts(portScanText), ...parseHeadingConnectorRows(portScanText)];
  const analogSummary = getAnalogIoSummary(portScanText);
  const results: RawDraftPort[] =
    category === 'audio-source' && networkAudioFacts ? [...networkAudioFacts.ports] : [];
  results.push(...specPorts, ...analogSummary.ports);
  const skipConnectors = new Set<string>();
  for (const port of [...specPorts, ...analogSummary.ports]) {
    if (port.connectorType) skipConnectors.add(port.connectorType);
  }
  if (skipRj45Groups) skipConnectors.add('RJ45');
  if (
    /\bsoftware[\s-]+based\s+dante\b/i.test(portScanText) &&
    !/\b(?:rj-?45|lan\s+[a-z]\b|dante\s+(?:port|primary|secondary))\b/i.test(portScanText)
  ) {
    skipConnectors.add('RJ45');
  }
  const genericPorts = mergeDuplicatePortGroups(
    collectPortGroupsFromText(firstChunk, { skipConnectors, maxResults: 32 })
  );
  results.push(...genericPorts);
  const hasExplicitNetworkPorts = results.some(
    (port) => port.connectorType === 'RJ45' && port.signalCategory === 'network'
  );
  if (
    hasExplicitNetworkPorts &&
    !/\bdante\s+(?:port|ports|output|outputs|input|inputs|interface|connector|primary|secondary)\b/i.test(
      portScanText
    )
  ) {
    // Dante channels that travel over Ethernet ports are not a separate physical jack.
    for (let i = results.length - 1; i >= 0; i -= 1) {
      if (results[i].connectorType === 'RJ45' && results[i].signalCategory === 'dante') {
        results.splice(i, 1);
      }
    }
  }
  if (category === 'audio-source') {
    const channelWord = portScanText.match(
      /\b(one|two|three|four|five|six|eight)[-\s]+channel\s+(?:digital\s+)?wireless\s+receiver\b/i
    );
    const xlrOutputs =
      /\b(?:xlr|aes3?)\b[^\n.]{0,30}\boutputs?\b|\boutputs?\b[^\n.]{0,20}\b(?:xlr|aes3?)\b/i.test(
        portScanText
      );
    const wordNumbers: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, eight: 8 };
    const channelCount = channelWord ? wordNumbers[channelWord[1].toLowerCase()] ?? 0 : 0;
    if (channelCount >= 2 && xlrOutputs) {
      const existingXlrOutput = results.find(
        (port) => port.connectorType === 'XLR' && port.direction === 'output'
      );
      if (existingXlrOutput) {
        existingXlrOutput.count = Math.max(existingXlrOutput.count ?? 1, channelCount);
      } else {
        results.push({
          direction: 'output',
          signalCategory: 'audio-line',
          connectorType: 'XLR',
          count: channelCount,
        });
      }
    }
  }

  // Generic channel counts without a named connector: "8 mic/line inputs, 8 outputs".
  // Only runs when the connector is not named explicitly, so named-connector
  // groups above are never duplicated.
  const namedConnector = /\b(?:HDMI|HDBaseT|DisplayPort|HD-?15|VGA|SDI|Dante|RJ-?45|Ethernet|PoE|Speakon|XLR|RCA|USB|RS-?232|GPIO|Relay|IEC)\b/i;
  const audioCategory =
    category === 'dsp' || category === 'amplifier' || category === 'conferencing' || category === 'audio-source';
  const audioContext =
    audioCategory && /\b(?:audio|dsp|mic(?:rophone)?|mixer|processor|dante|amplifier)\b/i.test(firstChunk);
  const addGenericChannels = (
    match: RegExpExecArray,
    label: string,
    kind: 'input' | 'output',
    signalCategory: SignalCategory
  ) => {
    if (results.length >= 20) return;
    const idx = match.index;
    const beforeClause = firstChunk.slice(Math.max(0, idx - 55), idx).split(/[.,;\n]/).pop() || '';
    const afterStart = idx + match[0].length;
    const afterClause = (firstChunk.slice(afterStart, afterStart + 40).split(/[.,;\n]/)[0] || '').toLowerCase();
    if (namedConnector.test(`${beforeClause} ${afterClause}`)) return;
    const count = Number.parseInt(match[1], 10);
    if (!Number.isFinite(count) || count < 1 || count > 24) return;
    const signal = /\bmic(?:rophone)?\b/i.test(label) ? 'audio-mic' : signalCategory;
    if (
      results.some(
        (port) =>
          port.connectorType === 'Euroblock' &&
          port.direction === kind &&
          port.count === count &&
          (port.signalCategory === signal ||
            (label === '' && port.signalCategory !== 'control' && signal !== 'control') ||
            (signal === 'audio-line' &&
              /^analog$/i.test(label) &&
              port.signalCategory === 'audio-mic'))
      )
    ) {
      return;
    }
    results.push({
      name: '',
      direction: kind,
      signalCategory: signal,
      connectorType: 'Euroblock',
      count,
    });
  };
  const channelRegex =
    /(?<![\d.])(\d{1,2})[ \t]*(?:x[ \t]*)?(mic(?:rophone)?[ \t/-]*(?:line)?|line[ \t/-]*(?:level|mic)?|analog(?:[ \t]+audio)?)[ \t]+(inputs?|outputs?)\b/gi;
  let channelMatch: RegExpExecArray | null;
  while ((channelMatch = channelRegex.exec(firstChunk)) !== null) {
    addGenericChannels(
      channelMatch,
      channelMatch[2],
      /^output/i.test(channelMatch[3]) ? 'output' : 'input',
      'audio-line'
    );
  }
  if (audioContext) {
    const bareChannelRegex = /(?<![\d.])(\d{1,2})[ \t]+(?:analog[ \t]+|line[ \t-]*)?(inputs?|outputs?)\b/gi;
    let bareMatch: RegExpExecArray | null;
    while ((bareMatch = bareChannelRegex.exec(firstChunk)) !== null) {
      addGenericChannels(
        bareMatch,
        '',
        /^output/i.test(bareMatch[2]) ? 'output' : 'input',
        'audio-line'
      );
    }
  }
  return results;
}

function defaultPortsForCategory(category: EquipmentCategory): RawDraftPort[] {
  switch (category) {
    case 'dsp':
      return [
        { name: 'IN', direction: 'input', signalCategory: 'audio-line', connectorType: 'Euroblock', count: 4 },
        { name: 'OUT', direction: 'output', signalCategory: 'audio-line', connectorType: 'Euroblock', count: 4 },
      ];
    case 'video-switch':
      return [
        { name: 'HDMI IN', direction: 'input', signalCategory: 'video', connectorType: 'HDMI', count: 4 },
        { name: 'HDMI OUT', direction: 'output', signalCategory: 'video', connectorType: 'HDMI', count: 2 },
      ];
    case 'display':
      return [{ name: 'HDMI IN', direction: 'input', signalCategory: 'video', connectorType: 'HDMI', count: 1 }];
    case 'video-source':
      return [
        { name: 'HDMI OUT', direction: 'output', signalCategory: 'video', connectorType: 'HDMI', count: 1 },
        { name: 'Network', direction: 'output', signalCategory: 'network', connectorType: 'RJ45', count: 1 },
      ];
    case 'audio-source':
      return [{ name: 'Audio OUT', direction: 'output', signalCategory: 'audio-mic', connectorType: 'XLR', count: 1 }];
    case 'amplifier':
      return [
        { name: 'IN', direction: 'input', signalCategory: 'audio-line', connectorType: 'Euroblock', count: 2 },
        { name: 'Speaker OUT', direction: 'output', signalCategory: 'audio-speaker', connectorType: 'Speakon', count: 2 },
      ];
    case 'speaker':
      return [{ name: 'Speaker IN', direction: 'input', signalCategory: 'audio-speaker', connectorType: 'Speakon', count: 1 }];
    case 'network':
      return [
        { name: 'Uplink', direction: 'input', signalCategory: 'network', connectorType: 'RJ45', count: 1 },
        { name: 'Port', direction: 'output', signalCategory: 'network', connectorType: 'RJ45', count: 8 },
      ];
    case 'conferencing':
      return [
        { name: 'HDMI IN', direction: 'input', signalCategory: 'video', connectorType: 'HDMI', count: 1 },
        { name: 'HDMI OUT', direction: 'output', signalCategory: 'video', connectorType: 'HDMI', count: 1 },
        { name: 'Network', direction: 'output', signalCategory: 'network', connectorType: 'RJ45', count: 1 },
      ];
    case 'power':
      return [
        { name: 'AC IN', direction: 'input', signalCategory: 'power', connectorType: 'IEC-AC', count: 1 },
        { name: 'AC OUT', direction: 'output', signalCategory: 'power', connectorType: 'IEC-AC', count: 4 },
      ];
    default:
      return [
        { name: 'Network', direction: 'input', signalCategory: 'network', connectorType: 'RJ45', count: 1 },
        { name: 'Control OUT', direction: 'output', signalCategory: 'control', connectorType: 'Relay', count: 1 },
      ];
  }
}

function extractOutletCount(text: string): number | undefined {
  const regex = /\b(\d{1,2})\s*(?:x\s*)?(?:AC\s*)?(?:outlets?|receptacles?)\b/gi;
  let best: number | undefined;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const count = Number.parseInt(match[1], 10);
    if (Number.isFinite(count) && count >= 1 && count <= 24) {
      best = Math.max(best ?? 0, count);
    }
  }
  return best;
}

/**
 * Builds power-distribution ports (PDU/sequencer) from outlet count and control
 * language. Returns null when the text has no clear outlet or network-control facts.
 */
function extractPowerPortsFromText(text: string): RawDraftPort[] | null {
  const outletCount = extractOutletCount(text);
  const hasNetworkControl =
    /\b(?:rj-?45|ethernet|snmp|ssh|telnet|ip control|ip outlet|network control|network interface|network port|network security|network monitoring|remote monitoring|remote control|racklink|cloud platform|cloud enabled|cloud management)\b/i.test(
      text
    );
  if (!outletCount && !hasNetworkControl) return null;
  const acInputName = /\bhardwired\b|\bterminal block\b|\bbare wire\b/i.test(text) ? 'AC Feed' : 'AC IN';
  const ports: RawDraftPort[] = [
    { name: acInputName, direction: 'input', signalCategory: 'power', connectorType: 'IEC-AC', count: 1 },
  ];
  if (hasNetworkControl) {
    ports.push({
      name: 'Network',
      direction: 'input',
      signalCategory: 'network',
      connectorType: 'RJ45',
      count: 1,
    });
  }
  if (outletCount) {
    ports.push({
      name: 'AC OUT',
      direction: 'output',
      signalCategory: 'power',
      connectorType: 'IEC-AC',
      count: outletCount,
    });
  }
  return ports;
}

function extractPowerSpecNotes(text: string): string[] {
  const notes: string[] = [];
  const ampsMatch = text.match(/\b(\d{1,3})\s*(?:Amps?|Amperes?|A)\b/i);
  if (ampsMatch) {
    const amps = Number.parseInt(ampsMatch[1], 10);
    if (amps >= 1 && amps <= 400) notes.push(`${amps} A rating`);
  }
  const outletCount = extractOutletCount(text);
  if (outletCount) notes.push(`${outletCount} outlets`);
  const individualMatch = text.match(/\bindividual(?:ly)?\b[^.\n]{0,50}?\b(\d{1,2})\s+outlets?\b/i);
  if (individualMatch) {
    const count = Number.parseInt(individualMatch[1], 10);
    if (Number.isFinite(count) && count >= 1 && count <= 24) {
      notes.push(`${count} individually controllable`);
    }
  }
  const voltsMatch = text.match(/\b(100|110|120|125|200|208|220|230|240|277)\s?V\b/i);
  if (voltsMatch) notes.push(`${voltsMatch[1]} V`);
  return notes;
}

function normalizePortList(
  rawPorts: RawDraftPort[],
  side: 'inputs' | 'outputs'
): PortDefinition[] {
  const ports: PortDefinition[] = [];
  const usedNames = new Set<string>();
  for (const raw of rawPorts) {
    const rawDirection = (raw.direction || '').toLowerCase();
    const isInput = rawDirection === 'input' || rawDirection === 'in';
    const isOutput = rawDirection === 'output' || rawDirection === 'out';
    const isBidirectional = rawDirection === 'bidirectional' || rawDirection === 'io' || rawDirection === 'both';
    if (side === 'inputs' && !isInput) continue;
    if (side === 'outputs' && !isOutput && !isBidirectional) continue;

    const count = Math.round(clampNumber(raw.count, 1, 32) ?? 1);
    const connector = normalizeConnectorType(raw.connectorType);
    const signal = normalizeSignalCategory(raw.signalCategory);
    const baseName =
      cleanLine(raw.name, 28) ||
      (side === 'inputs' ? 'IN' : 'OUT');
    const preferredDirection: PortDefinition['direction'] =
      side === 'inputs' ? 'input' : isBidirectional ? 'bidirectional' : 'output';
    for (let i = 0; i < count; i += 1) {
      if (ports.length >= 48) break;
      let name = count > 1 || usedNames.has(baseName) ? `${baseName} ${i + 1}` : baseName;
      if (usedNames.has(name)) {
        let suffix = 2;
        while (usedNames.has(`${baseName} ${suffix}`)) suffix += 1;
        name = `${baseName} ${suffix}`;
      }
      usedNames.add(name);
      ports.push({
        id: `${side === 'inputs' ? 'in' : 'out'}-draft-${ports.length + 1}`,
        name,
        direction: preferredDirection,
        signalCategory: signal,
        connectorType: connector,
      });
    }
  }
  return ports;
}

function normalizeDraftCategory(value: unknown): EquipmentCategory {
  const cleaned = cleanLine(value, 80);
  const key = cleaned.toLowerCase().replace(/[^a-z0-9]+/g, '');
  if (!key) return 'control';
  // Specific compound names come before generic words such as "switch" or "power".
  if (
    /(?:network|ethernet|poe|gigabit|avoverip|switchport|router)/.test(key) &&
    /(?:switch|router)/.test(key) &&
    !/videoswitch|switcher|matrix|hdmi|presentation/.test(key)
  ) {
    return 'network';
  }
  if (key === 'network' || key === 'lan') return 'network';
  if (/(?:pdus?|powerdistribution|intelligentpower|powerconditioner|powersequencer|powerstrip|powerswitch|surgeprotector|uninterruptiblepower|ups|outlets?|receptacles?|racklink)/.test(key)) {
    return 'power';
  }
  if (/codec|conferenc/.test(key)) return 'conferencing';
  if (/amplifier|poweramp/.test(key) || key === 'amp' || key.endsWith('amp')) return 'amplifier';
  if (/speaker|subwoofer/.test(key)) return 'speaker';
  if (/camera|webcam|videosource/.test(key)) return 'video-source';
  if (/microphone|mic|audiosource/.test(key)) return 'audio-source';
  if (/display|projector|monitor|panel|ledwall/.test(key)) return 'display';
  if (/dsp|audioprocessor|matrixmixer|mixer|soundprocessor|digitalsignal/.test(key)) return 'dsp';
  if (/videoswitch|matrixswitch|hdmiswitch|presentationswitch|seamlessswitch|videoprocessor/.test(key)) {
    return 'video-switch';
  }
  if (/switch|matrix|switcher|extender|transmitter/.test(key)) return 'video-switch';
  if (/network|ethernet/.test(key)) return 'network';
  if (/control|controller/.test(key)) return 'control';
  if (/processor/.test(key)) return 'dsp';
  return normalizeEquipmentCategory(cleaned || 'control');
}

/** Normalizes an AI- or text-derived draft into a valid custom DeviceTemplate. */
export function normalizeDraftTemplate(
  raw: RawDraftTemplate,
  options: { id?: string; sourceNote?: string } = {}
): DeviceTemplate {
  const manufacturer = cleanLine(raw.manufacturer, 60) || 'Unknown';
  const productName = cleanLine(raw.productName, 90);
  const model = cleanLine(raw.model, 60) || productName || 'Draft Device';
  const category = normalizeDraftCategory(raw.category || 'control');
  const rawPorts = Array.isArray(raw.ports) ? raw.ports.slice(0, 32) : [];
  let inputs = normalizePortList(rawPorts, 'inputs');
  let outputs = normalizePortList(rawPorts, 'outputs');
  if (inputs.length === 0 && outputs.length === 0) {
    const fallback = defaultPortsForCategory(category);
    inputs = normalizePortList(fallback, 'inputs');
    outputs = normalizePortList(fallback, 'outputs');
  }

  const rackUnits = clampNumber(raw.rackUnits, 0, 12);
  const maxPortsPerSide = Math.max(inputs.length, outputs.length, 2);
  const height = Math.min(480, Math.max(110, 76 + maxPortsPerSide * 18));
  const notesParts: string[] = [];
  const modelNotes = cleanLine(raw.notes, 400);
  if (modelNotes) notesParts.push(modelNotes);
  if (options.sourceNote) notesParts.push(options.sourceNote);
  const taps = Array.isArray(raw.availableTaps)
    ? raw.availableTaps
        .map((t) => (typeof t === 'number' ? t : Number.parseFloat(String(t))))
        .filter((t) => Number.isFinite(t) && t > 0)
        .slice(0, 12)
    : undefined;

  const template: DeviceTemplate = {
    id: options.id || `custom-spec-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    model,
    productName: productName || undefined,
    modelNumber: cleanLine(raw.modelNumber, 60) || undefined,
    manufacturer,
    category,
    width: 180,
    height,
    inputs,
    outputs,
    notes: notesParts.length > 0 ? notesParts.join(' | ') : undefined,
  };
  if (rackUnits !== undefined) template.rackUnits = Math.round(rackUnits);
  const power = clampNumber(raw.powerConsumptionWatts, 0, 100000);
  if (power !== undefined) template.powerConsumptionWatts = Math.round(power);
  const poe = clampNumber(raw.poeBudgetWatts, 0, 100000);
  if (poe !== undefined) template.poeBudgetWatts = Math.round(poe);
  const ampWatts = clampNumber(raw.amplifierChannelWatts, 0, 100000);
  if (ampWatts !== undefined) template.amplifierChannelWatts = Math.round(ampWatts);
  const tapWatts = clampNumber(raw.speakerTapWatts, 0, 10000);
  if (tapWatts !== undefined) template.speakerTapWatts = tapWatts;
  if (raw.speakerVoltageMode === '70v' || raw.speakerVoltageMode === '100v') {
    template.speakerVoltageMode = raw.speakerVoltageMode;
  }
  if (taps && taps.length > 0) template.availableTaps = taps;
  return template;
}

/** Deterministic local parser used as a fallback when the AI endpoint is unavailable. */
export function extractDeviceTemplateFromSpecText(
  text: string,
  options: { url?: string; fileName?: string; id?: string } = {}
): DeviceTemplate {
  // Normalize typographic dashes so rows such as "RS–232" and "RJ–45" match ASCII patterns.
  const source = (text || '').replace(/[\u2010-\u2015\u2212]/g, '-').trim();
  const explicitCategoryLine = source.match(/^\s*category\s*[:\-]\s*([^\n]{2,60})$/im);
  const explicitCategoryLabel = explicitCategoryLine ? cleanLine(explicitCategoryLine[1], 60) : '';
  // A broad label such as "Audio" or "Video" comes from many store catalogs;
  // infer the specific category from the product title and description instead.
  const isBroadCategoryLabel =
    /^(?:audio|audio device|audio equipment|pro ?audio|sound|video|video device|video equipment|pro ?video|av|audiovisual)$/i.test(
      explicitCategoryLabel
    );
  const category =
    explicitCategoryLabel && !isBroadCategoryLabel
      ? normalizeDraftCategory(explicitCategoryLabel)
      : categoryFromText(source);
  const manufacturer = detectManufacturer(source);
  const detectedModel = detectModel(source);
  const productNameCandidate = (() => {
    const explicit = source.match(/(?:product\s*name|product|title)\s*[:\-]\s*([^\n]{2,90})/i);
    if (explicit) return cleanLine(explicit[1], 90);
    const firstLine = source
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find(
        (line) =>
          line.length >= 3 &&
          line.length <= 90 &&
          !/^https?:\/\//i.test(line) &&
          !/^(spec|specification|features|overview|description|technical)/i.test(line)
      );
    return firstLine ? cleanLine(firstLine, 90) : '';
  })();
  const productName = productNameCandidate || (detectedModel ? `${manufacturer} ${detectedModel}`.trim() : '');
  const model = detectedModel || cleanLine(productName, 60) || 'Draft Device';
  const rackUnits = parseRackUnits(getProductContent(source));
  const networkAudioFacts = category === 'audio-source' ? getNetworkAudioSourceFacts(source) : null;
  const ports =
    category === 'power'
      ? extractPowerPortsFromText(source) || []
      : extractPortsFromText(source, category, networkAudioFacts);
  const specNotes =
    category === 'power'
      ? extractPowerSpecNotes(source)
      : [...(networkAudioFacts?.notes ?? []), ...extractAnalogIoNotes(source)];
  const powerScanText = getProductScanText(source);
  const powerConsumptionWatts =
    parseWattage(powerScanText, ['power consumption', 'power draw', 'maximum power', 'power']) ??
    (category === 'amplifier' ? parseWattage(powerScanText, ['rated output', 'output power', 'per channel']) : undefined);
  const poeBudgetWatts = parseWattage(powerScanText, ['poe budget', 'poe power budget', 'poe total', 'poe']);
  const amplifierChannelWatts =
    category === 'amplifier' ? parseWattage(powerScanText, ['per channel', 'output power', 'rated power', 'power']) : undefined;
  const tapMatch = source.match(/\b(70\s?V|100\s?V)\b/i);
  const sourceNote = options.url
    ? `Drafted from ${options.url}`
    : options.fileName
    ? `Drafted from ${options.fileName}`
    : 'Drafted from pasted spec text';

  return normalizeDraftTemplate(
    {
      manufacturer,
      model,
      productName,
      category,
      rackUnits,
      powerConsumptionWatts,
      poeBudgetWatts,
      amplifierChannelWatts,
      speakerVoltageMode: tapMatch ? (tapMatch[1].replace(/\s/g, '').toLowerCase() as '70v' | '100v') : undefined,
      notes:
        specNotes.length > 0
          ? `Local rule-based spec draft. ${specNotes.join(' · ')}.`
          : 'Local rule-based spec draft.',
      ports: ports.length > 0 ? ports : defaultPortsForCategory(category),
    },
    { id: options.id, sourceNote }
  );
}

/** Parses the AI endpoint's raw JSON text into a normalized draft template. */
export function parseDraftTemplateJson(
  jsonText: string,
  options: { id?: string; sourceNote?: string } = {}
): DeviceTemplate {
  let parsed: unknown;
  const cleaned = (jsonText || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```$/i, '')
    .trim();
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        parsed = JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        throw new Error('The AI response was not valid JSON.');
      }
    } else {
      throw new Error('The AI response was not valid JSON.');
    }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('The AI response was not a valid JSON device draft object.');
  }
  return normalizeDraftTemplate(parsed as RawDraftTemplate, options);
}

export function summarizePortDraft(template: DeviceTemplate): string {
  return `${template.inputs.length} input${template.inputs.length === 1 ? '' : 's'} · ${template.outputs.length} output${template.outputs.length === 1 ? '' : 's'}`;
}
