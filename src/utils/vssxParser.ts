import JSZip from 'jszip';
import {
  ConnectorType,
  DeviceTemplate,
  EquipmentCategory,
  EuroblockPin,
  PortDefinition,
  RackWidthFraction,
  SignalCategory,
} from '../types/cad';
import { calculateDeviceHeight } from './cadLayout';
import {
  CS2_CONTROL_PINS,
  CS2_DC_POWER_PINS,
  CS2_EXTRON_IRS_PINS,
  CS2_SPEAKER_70V_PINS,
  CS2_SPEAKER_STD_PINS,
  CS3_BALANCED_MONO_PINS,
  CS3_EXTRON_RELAYS_PINS,
  CS3_EXTRON_VOL_PINS,
  CS3_RS232_PINS,
  CS4_CRESTRON_CRESNET_PINS,
  CS4_EXTRON_EBUS_PINS,
  CS5_EXTRON_COM_PINS,
  CS5_EXTRON_DIO_PINS,
  CS5_RS232_IR_PINS,
  CS5_STEREO_AUDIO_PINS,
  resizeEuroblockPins,
} from './euroblock';

// --- PUBLIC TYPES ---

export interface VssxParseOptions {
  /** Merge adjacent bracketed L/R stereo terminals into a single multi-pin stereo port (default true). */
  mergeStereoPairs?: boolean;
  /** Normalize power input pins found on the right edge into left-edge power inlets (default true). */
  standardizePowerToLeft?: boolean;
}

export interface ParsedVssxDevice {
  /** Unique key for review list selection within this import batch */
  parseId: string;
  /** Original Visio Master ID (from masters.xml or root Shape ID) */
  masterId: string;
  /** Original Visio Master Name / NameU */
  masterName: string;
  /** Source archive entry or file name (e.g., "master3.xml") */
  sourceFile: string;
  /** Ready-to-save SchemAV DeviceTemplate */
  template: DeviceTemplate;
  /** Whether checked by default for import (false for non-schematic / zero-port shapes) */
  selectedByDefault: boolean;
  /** Non-fatal parser notes or ambiguities shown in the review inspector */
  warnings: string[];
  /** Extracted raw Visio metadata properties (Web Page, Version, Drawing Type, etc.) */
  rawProperties: Record<string, string>;
  /** Count of raw Visio connection points discovered before stereo merging */
  rawConnectionCount: number;
  /** Number of stereo L/R pairs merged into unified ports */
  mergedStereoCount: number;
  /** Whether a power inlet was moved from right edge to lower-left */
  relocatedPowerToLeft: boolean;
  /** Whether a daisy-chain LOOP THRU output was automatically added for a single-input speaker */
  autoAddedLoopThru?: boolean;
}

export interface VssxParseResult {
  fileName: string;
  totalMastersFound: number;
  devices: ParsedVssxDevice[];
  skippedMasters: { name: string; reason: string }[];
  warnings: string[];
}

export interface ExistingDuplicateMatch {
  template: DeviceTemplate;
  source: 'custom' | 'standard';
  matchReason: 'part-number' | 'model-name';
}

// --- STEREO 4-POLE SPEAKER PINOUT ---

export const CS4_STEREO_SPEAKER_PINS: EuroblockPin[] = [
  { pinNumber: 1, label: 'L+', wireColor: 'RED' },
  { pinNumber: 2, label: 'L-', wireColor: 'BLK' },
  { pinNumber: 3, label: 'R+', wireColor: 'WHT' },
  { pinNumber: 4, label: 'R-', wireColor: 'GRN' },
];

// --- LIGHTWEIGHT PURE-TS XML PARSER (WORKS IDENTICALLY IN BROWSER & NODE) ---

interface XmlNode {
  tag: string;
  attrs: Record<string, string>;
  children: XmlNode[];
  text: string;
}

function decodeXmlEntities(input: string): string {
  return input.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (match, entity) => {
    switch (entity) {
      case 'amp':
        return '&';
      case 'lt':
        return '<';
      case 'gt':
        return '>';
      case 'quot':
        return '"';
      case 'apos':
        return "'";
      default:
        if (entity.startsWith('#x') || entity.startsWith('#X')) {
          const code = parseInt(entity.slice(2), 16);
          return Number.isFinite(code) ? String.fromCodePoint(code) : match;
        }
        if (entity.startsWith('#')) {
          const code = parseInt(entity.slice(1), 10);
          return Number.isFinite(code) ? String.fromCodePoint(code) : match;
        }
        return match;
    }
  });
}

function stripNamespace(tag: string): string {
  const idx = tag.indexOf(':');
  return idx >= 0 ? tag.slice(idx + 1) : tag;
}

function parseAttributes(attrText: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRegex = /([\w:.-]+)\s*=\s*(?:'([^']*)'|"([^"]*)")/g;
  let m: RegExpExecArray | null;
  while ((m = attrRegex.exec(attrText)) !== null) {
    const rawKey = m[1];
    const value = decodeXmlEntities(m[2] ?? m[3] ?? '');
    attrs[rawKey] = value;
    const localKey = stripNamespace(rawKey);
    if (localKey !== rawKey && !(localKey in attrs)) {
      attrs[localKey] = value;
    }
  }
  return attrs;
}

function parseXmlDocument(xml: string): XmlNode | null {
  const root: XmlNode = { tag: '__root__', attrs: {}, children: [], text: '' };
  const stack: XmlNode[] = [root];

  const len = xml.length;
  let i = 0;

  while (i < len) {
    const lt = xml.indexOf('<', i);
    if (lt === -1) {
      if (i < len) {
        stack[stack.length - 1].text += decodeXmlEntities(xml.slice(i));
      }
      break;
    }

    if (lt > i) {
      stack[stack.length - 1].text += decodeXmlEntities(xml.slice(i, lt));
    }

    // Comments
    if (xml.startsWith('<!--', lt)) {
      const end = xml.indexOf('-->', lt + 4);
      i = end === -1 ? len : end + 3;
      continue;
    }

    // CDATA
    if (xml.startsWith('<![CDATA[', lt)) {
      const end = xml.indexOf(']]>', lt + 9);
      const cdata = end === -1 ? xml.slice(lt + 9) : xml.slice(lt + 9, end);
      stack[stack.length - 1].text += cdata;
      i = end === -1 ? len : end + 3;
      continue;
    }

    // Processing instructions & DOCTYPE
    if (xml.startsWith('<?', lt)) {
      const end = xml.indexOf('?>', lt + 2);
      i = end === -1 ? len : end + 2;
      continue;
    }
    if (xml.startsWith('<!', lt)) {
      const end = xml.indexOf('>', lt + 2);
      i = end === -1 ? len : end + 1;
      continue;
    }

    // Find closing '>' outside quotes
    let gt = lt + 1;
    let quote: string | null = null;
    while (gt < len) {
      const ch = xml[gt];
      if (quote) {
        if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === '>') {
        break;
      }
      gt++;
    }
    if (gt >= len) break;

    const rawTag = xml.slice(lt + 1, gt).trim();
    i = gt + 1;

    if (!rawTag) continue;

    // Closing tag
    if (rawTag.startsWith('/')) {
      const closeName = stripNamespace(rawTag.slice(1).trim());
      for (let s = stack.length - 1; s >= 1; s--) {
        if (stack[s].tag === closeName) {
          stack.length = s;
          break;
        }
      }
      continue;
    }

    const selfClosing = rawTag.endsWith('/');
    const inner = selfClosing ? rawTag.slice(0, -1).trim() : rawTag;
    const spaceIdx = inner.search(/\s/);
    const tagName = stripNamespace(spaceIdx === -1 ? inner : inner.slice(0, spaceIdx));
    const attrStr = spaceIdx === -1 ? '' : inner.slice(spaceIdx + 1);

    const node: XmlNode = {
      tag: tagName,
      attrs: attrStr ? parseAttributes(attrStr) : {},
      children: [],
      text: '',
    };

    stack[stack.length - 1].children.push(node);
    if (!selfClosing) {
      stack.push(node);
    }
  }

  return root.children[0] ?? null;
}

function getDirectChildren(node: XmlNode, tag: string): XmlNode[] {
  return node.children.filter((c) => c.tag === tag);
}

function getDirectChild(node: XmlNode, tag: string): XmlNode | undefined {
  return node.children.find((c) => c.tag === tag);
}

function getDirectCellValue(node: XmlNode, cellName: string): string | undefined {
  for (const child of node.children) {
    if (child.tag === 'Cell' && child.attrs['N'] === cellName) {
      return child.attrs['V'];
    }
  }
  return undefined;
}

function getDirectCellNumber(node: XmlNode, cellName: string): number | undefined {
  const val = getDirectCellValue(node, cellName);
  if (val === undefined || val === '') return undefined;
  const num = Number(val);
  return Number.isFinite(num) ? num : undefined;
}

function getSection(node: XmlNode, sectionName: string): XmlNode | undefined {
  return node.children.find((c) => c.tag === 'Section' && c.attrs['N'] === sectionName);
}

function getUserCellValue(shape: XmlNode, rowName: string): string | undefined {
  const userSection = getSection(shape, 'User');
  if (!userSection) return undefined;
  const row = userSection.children.find((r) => r.tag === 'Row' && r.attrs['N'] === rowName);
  if (!row) return undefined;
  return getDirectCellValue(row, 'Value');
}

function extractNodeText(node: XmlNode): string {
  let out = node.text || '';
  for (const child of node.children) {
    out += extractNodeText(child);
  }
  return out;
}

// --- VISIO GEOMETRY EXTRACTION ---

interface VisioConnectionPin {
  x: number;
  y: number;
  edge: 'left' | 'right' | 'other';
  index: number;
}

interface VisioTextItem {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  hAlign: number | undefined; // 0=left, 0.5=center, 1=right
  text: string;
  isBracketConnector: boolean;
  isStubChannel: boolean;
}

interface VisioBracketMark {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Transform2D {
  offsetX: number;
  offsetY: number;
}

interface ExtractedGeometry {
  rootShape: XmlNode;
  rootWidth: number;
  rootHeight: number;
  properties: Record<string, string>;
  connections: VisioConnectionPin[];
  texts: VisioTextItem[];
  brackets: VisioBracketMark[];
}

function extractPropertiesFromShape(shape: XmlNode): Record<string, string> {
  const props: Record<string, string> = {};
  const section = getSection(shape, 'Property');
  if (!section) return props;

  for (const row of getDirectChildren(section, 'Row')) {
    const label = (getDirectCellValue(row, 'Label') || row.attrs['N'] || '').trim();
    const value = (getDirectCellValue(row, 'Value') || '').trim();
    if (label && value !== '') {
      props[label] = value;
    }
    const rowName = (row.attrs['N'] || '').trim();
    if (rowName && value !== '' && !(rowName in props)) {
      props[rowName] = value;
    }
  }
  return props;
}

function isBracketConnectorText(text: string): boolean {
  const trimmed = text.trim();
  return /^\[.+\]$/.test(trimmed);
}

function isStubChannelText(text: string): boolean {
  const trimmed = text.trim().toUpperCase();
  return /^\d{1,3}$/.test(trimmed) || trimmed === 'L' || trimmed === 'R';
}

function collectShapeGeometry(
  shape: XmlNode,
  rootWidth: number,
  rootHeight: number,
  parentTransform: Transform2D,
  isRoot: boolean,
  out: {
    connections: VisioConnectionPin[];
    texts: VisioTextItem[];
    brackets: VisioBracketMark[];
  }
): void {
  const pinX = getDirectCellNumber(shape, 'PinX') ?? 0;
  const pinY = getDirectCellNumber(shape, 'PinY') ?? 0;
  const width = getDirectCellNumber(shape, 'Width') ?? 0;
  const height = getDirectCellNumber(shape, 'Height') ?? 0;
  const locPinX = getDirectCellNumber(shape, 'LocPinX') ?? width * 0.5;
  const locPinY = getDirectCellNumber(shape, 'LocPinY') ?? height * 0.5;

  // Root group's local coordinate system IS [0..rootWidth] x [0..rootHeight]
  const localOriginX = isRoot ? 0 : parentTransform.offsetX + (pinX - locPinX);
  const localOriginY = isRoot ? 0 : parentTransform.offsetY + (pinY - locPinY);
  const worldPinX = isRoot ? pinX : parentTransform.offsetX + pinX;
  const worldPinY = isRoot ? pinY : parentTransform.offsetY + pinY;

  // Connection points defined on this shape (in this shape's local coordinate space)
  const connSection = getSection(shape, 'Connection');
  if (connSection) {
    const edgeTol = Math.max(0.12, rootWidth * 0.08);
    for (const row of getDirectChildren(connSection, 'Row')) {
      const cx = getDirectCellNumber(row, 'X');
      const cy = getDirectCellNumber(row, 'Y');
      if (cx === undefined || cy === undefined) continue;
      const wx = localOriginX + cx;
      const wy = localOriginY + cy;
      let edge: 'left' | 'right' | 'other' = 'other';
      if (wx <= edgeTol) edge = 'left';
      else if (wx >= rootWidth - edgeTol) edge = 'right';
      out.connections.push({
        x: wx,
        y: wy,
        edge,
        index: Number(row.attrs['IX'] ?? out.connections.length),
      });
    }
  }

  // Text content on this shape
  const textNode = getDirectChild(shape, 'Text');
  if (textNode) {
    const raw = extractNodeText(textNode)
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      .trim();
    if (raw) {
      const hAlignStr = getUserCellValue(shape, 'DWGTextHAlign');
      const hAlign = hAlignStr !== undefined && hAlignStr !== '' ? Number(hAlignStr) : undefined;
      // Compute center Y of text box for reliable vertical pairing
      const textCenterY = localOriginY + height * 0.5;
      // Use worldPinX (or box anchor) for side determination
      const normalizedX = worldPinX;
      out.texts.push({
        id: shape.attrs['ID'] || '',
        x: normalizedX,
        y: Number.isFinite(textCenterY) && height > 0 ? textCenterY : worldPinY,
        width,
        height,
        hAlign: Number.isFinite(hAlign) ? hAlign : undefined,
        text: raw,
        isBracketConnector: isBracketConnectorText(raw),
        isStubChannel: isStubChannelText(raw),
      });
    }
  }

  // Detect small stereo bracket polylines (e.g., Extron LWPOLYLINE horizontal/angled ticks)
  const entityType = getUserCellValue(shape, 'DWGEntityType');
  if (
    !isRoot &&
    entityType === 'LWPOLYLINE' &&
    width > 0.05 &&
    width < rootWidth * 0.4 &&
    height < 0.15
  ) {
    out.brackets.push({
      x: worldPinX,
      y: worldPinY,
      width,
      height,
    });
  }

  // Recurse into child <Shapes>
  const childShapesContainer = getDirectChild(shape, 'Shapes');
  if (childShapesContainer) {
    const nextTransform: Transform2D = {
      offsetX: localOriginX,
      offsetY: localOriginY,
    };
    for (const child of getDirectChildren(childShapesContainer, 'Shape')) {
      collectShapeGeometry(child, rootWidth, rootHeight, nextTransform, false, out);
    }
  }
}

function findRootDeviceShape(doc: XmlNode): XmlNode | null {
  const shapesContainer = getDirectChild(doc, 'Shapes') || doc;
  const topShapes = getDirectChildren(shapesContainer, 'Shape');
  if (topShapes.length === 0) return null;

  // Prefer the Group shape with Property or Connection sections, or largest bounding box
  let best = topShapes[0];
  let bestScore = -1;
  for (const s of topShapes) {
    let score = 0;
    if (s.attrs['Type'] === 'Group') score += 10;
    if (getSection(s, 'Property')) score += 20;
    if (getSection(s, 'Connection')) score += 30;
    const w = getDirectCellNumber(s, 'Width') ?? 0;
    const h = getDirectCellNumber(s, 'Height') ?? 0;
    score += w * h;
    if (score > bestScore) {
      bestScore = score;
      best = s;
    }
  }
  return best;
}

function extractMasterGeometry(xml: string): ExtractedGeometry | null {
  const doc = parseXmlDocument(xml);
  if (!doc) return null;
  const rootShape = findRootDeviceShape(doc);
  if (!rootShape) return null;

  const rootWidth = getDirectCellNumber(rootShape, 'Width') ?? 2.0;
  const rootHeight = getDirectCellNumber(rootShape, 'Height') ?? 2.5;
  const properties = extractPropertiesFromShape(rootShape);

  const out = {
    connections: [] as VisioConnectionPin[],
    texts: [] as VisioTextItem[],
    brackets: [] as VisioBracketMark[],
  };

  collectShapeGeometry(rootShape, rootWidth, rootHeight, { offsetX: 0, offsetY: 0 }, true, out);

  // If rootShape itself had no properties, check direct children (some vendors put Properties on sub-shapes)
  if (Object.keys(properties).length === 0) {
    const childContainer = getDirectChild(rootShape, 'Shapes');
    if (childContainer) {
      for (const child of getDirectChildren(childContainer, 'Shape')) {
        Object.assign(properties, extractPropertiesFromShape(child));
      }
    }
  }

  return {
    rootShape,
    rootWidth,
    rootHeight,
    properties,
    connections: out.connections,
    texts: out.texts,
    brackets: out.brackets,
  };
}

// --- CONNECTOR, SIGNAL, EUROBLOCK & CATEGORY INFERENCE ---

interface RawParsedPin {
  edge: 'left' | 'right';
  y: number;
  label: string;
  connectorTag: string;
  stubLabel?: string;
  isStereoMerged?: boolean;
}

interface MappedPortMeta {
  connectorType: ConnectorType;
  signalCategory: SignalCategory;
  direction: 'input' | 'output' | 'bidirectional';
  voltageOrLevel?: PortDefinition['voltageOrLevel'];
  euroblockPins?: EuroblockPin[];
  connectorLabel?: string;
  warning?: string;
}

interface DeviceSignalContext {
  inferredCategoryHint: EquipmentCategory | null;
  isSpeaker: boolean;
  is70vSpeaker: boolean;
  isAmplifier: boolean;
  isAudioDevice: boolean;
  isMicDevice: boolean;
  isControlDevice: boolean;
  isNetworkDevice: boolean;
  isPowerDevice: boolean;
}

function buildDeviceSignalContext(
  model: string,
  description: string,
  version: string,
  fallbackName: string
): DeviceSignalContext {
  const combined = `${model} ${description} ${version} ${fallbackName}`.toLowerCase();

  const isVideoBox =
    /\b(?:switcher|scaler|matrix|distribution\s*amp|transmitter|receiver|extender|projector|display|monitor|camera|ptz|codec|dtp\s*(?:t|r|hd|crosspoint)|in16|in18|dxp|xtp)\b/i.test(
      combined
    );

  const hasSpeakerKeyword =
    /\b(?:loudspeaker|speaker|speakers|subwoofer|pendant|in-?ceiling|in-?wall|ceiling\s*mount|surface\s*mount|soundfield|flat\s*field|soundbar|horn\s*speaker|column\s*array|woofer|transducer)\b/i.test(
      combined
    ) ||
    (!isVideoBox && /\b(?:sf|sm|ff|si|cs)\s*\d{2,4}[a-z]*\b/i.test(model));

  const isExplicitAmpModel =
    /\b(?:power\s*amplifier|\bxpa\b|\bmpa\b|\bcpa\b)\b/i.test(combined) ||
    (/\bamplifier\b/i.test(combined) && !hasSpeakerKeyword);

  const isSpeaker = hasSpeakerKeyword && !isVideoBox && !isExplicitAmpModel;
  const is70vSpeaker =
    isSpeaker &&
    (/\b(?:70\s*v|100\s*v|70\/100|hi-?z|high[\s-]*impedance|transformer|tap|constant\s*voltage)\b/i.test(
      combined
    ) ||
      /\b(?:sf|sm|ff|si|cs)\s*\d+[a-z]*t\b/i.test(model));

  const isAmplifier = isExplicitAmpModel && !isVideoBox;

  const isMicDevice =
    !isVideoBox &&
    !isSpeaker &&
    /\b(?:microphone|mic\s*array|voicelift|wireless\s*mic|gooseneck|boundary\s*mic|ceiling\s*mic)\b/i.test(
      combined
    );

  const isAudioDevice =
    !isVideoBox &&
    !isSpeaker &&
    !isAmplifier &&
    !isMicDevice &&
    /\b(?:dsp|digital\s*signal\s*processor|mixer|dmp|tesira|q-?sys\s*core|biamp|audio\s*processor|preamp|audio\s*interface)\b/i.test(
      combined
    );

  const isControlDevice =
    !isVideoBox &&
    !isSpeaker &&
    /\b(?:control\s*processor|ipcp|touchpanel|touch\s*panel|tlp|medialink|mlc|keypad|controller|e-?bus|button\s*panel)\b/i.test(
      combined
    );

  const isNetworkDevice =
    !isVideoBox &&
    !isSpeaker &&
    /\b(?:network\s*switch|poe\s*switch|ethernet\s*switch|managed\s*switch|router|access\s*point)\b/i.test(
      combined
    );

  const isPowerDevice =
    !isVideoBox &&
    !isSpeaker &&
    /\b(?:pdu|power\s*distribution|power\s*conditioner|power\s*supply|ups|sequencer)\b/i.test(
      combined
    );

  let inferredCategoryHint: EquipmentCategory | null = null;
  if (isSpeaker) inferredCategoryHint = 'speaker';
  else if (isAmplifier) inferredCategoryHint = 'amplifier';
  else if (isMicDevice) inferredCategoryHint = 'audio-source';
  else if (isAudioDevice) inferredCategoryHint = 'dsp';
  else if (isControlDevice) inferredCategoryHint = 'control';
  else if (isNetworkDevice) inferredCategoryHint = 'network';
  else if (isPowerDevice) inferredCategoryHint = 'power';

  return {
    inferredCategoryHint,
    isSpeaker,
    is70vSpeaker,
    isAmplifier,
    isAudioDevice,
    isMicDevice,
    isControlDevice,
    isNetworkDevice,
    isPowerDevice,
  };
}

function parsePoleCount(connectorTag: string): number | null {
  const m =
    connectorTag.match(/(\d+)\s*-?\s*(?:POLE|PIN|POS|WAY)?\s*(?:CS|CAPTIVE|EURO|PHOENIX|TB|TERM)/i) ||
    connectorTag.match(/CS[\s-]*(\d+)/i) ||
    connectorTag.match(/\b(\d+)\s*-?\s*(?:POLE|PIN)\b/i);
  if (!m) return null;
  const count = parseInt(m[1], 10);
  return Number.isFinite(count) && count >= 2 && count <= 12 ? count : null;
}

function normalizeConnectorAndSignal(
  rawLabel: string,
  rawConnector: string,
  edge: 'left' | 'right',
  isStereoMerged: boolean,
  deviceCtx?: DeviceSignalContext
): MappedPortMeta {
  const label = rawLabel.trim();
  const labelUpper = label.toUpperCase();
  const connClean = rawConnector.replace(/^\[|\]$/g, '').trim();
  const connUpper = connClean.toUpperCase();
  const poleCount = parsePoleCount(connUpper);

  // 1. Determine ConnectorType
  let connectorType: ConnectorType | null = null;
  let explicitConnectorLabel: string | undefined = undefined;

  if (
    poleCount !== null ||
    /\b(?:CS|CAPTIVE\s*SCREW|EUROBLOCK|PHOENIX|TERMINAL|BARRIER\s*STRIP|BINDING\s*POST|SCREW\s*TERM|SPRING\s*TERM|BARE\s*WIRE|FLYING\s*LEAD)\b/i.test(
      connUpper
    )
  ) {
    connectorType = 'Euroblock';
  } else if (/HD15|DE-?15|DB15|VGA/i.test(connUpper) || /\bRGBHV\b|\bVGA\b/i.test(labelUpper)) {
    connectorType = 'HD15';
  } else if (/F\s*TYPE\s*A|HDMI|TYPE\s*A\s*HDMI/i.test(connUpper) || /\bHDMI\b/i.test(labelUpper)) {
    connectorType = 'HDMI';
  } else if (/DISPLAYPORT|\bDP\b/i.test(connUpper) || /\bDISPLAYPORT\b|\bDP\s*(?:IN|OUT)/i.test(labelUpper)) {
    connectorType = 'DisplayPort';
  } else if (/\bBNC\b|\bSDI\b/i.test(connUpper) || /\b(?:3G|6G|12G|HD)?-?SDI\b/i.test(labelUpper)) {
    connectorType = 'SDI';
  } else if (/RJ-?45|8P8C|ETHERCON/i.test(connUpper)) {
    connectorType = 'RJ45';
  } else if (/HDBASET|HDBT/i.test(connUpper)) {
    connectorType = 'HDBaseT';
  } else if (/3\.5\s*(?:MM|JACK|TRS|TRRS)|MINI\s*JACK/i.test(connUpper)) {
    connectorType = '3.5mm';
  } else if (/XLR/i.test(connUpper)) {
    connectorType = 'XLR';
  } else if (/RCA|PHONO/i.test(connUpper)) {
    connectorType = 'RCA';
  } else if (/SPEAKON|NL2|NL4|NL8/i.test(connUpper)) {
    connectorType = 'Speakon';
  } else if (/FIBER|SFP|LC|SC|OPTICAL|TOSLINK|FOX/i.test(connUpper) || /\bSFP\+?\b|\bFIBER\b/i.test(labelUpper)) {
    connectorType = 'Fiber';
  } else if (/USB[\s-]*C|TYPE[\s-]*C/i.test(connUpper) || /\bUSB[\s-]*C\b/i.test(labelUpper)) {
    connectorType = 'USB-C';
  } else if (/USB[\s-]*B|TYPE[\s-]*B/i.test(connUpper) || /\bUSB[\s-]*B\b|\bUSB\s*HOST\b/i.test(labelUpper)) {
    connectorType = 'USB-B';
  } else if (/USB[\s-]*A|TYPE[\s-]*A|USB/i.test(connUpper) || /\bUSB\b/i.test(labelUpper)) {
    connectorType = 'USB-A';
  } else if (/DB-?9|DE-?9|RS-?232|RS-?422|RS-?485/i.test(connUpper)) {
    connectorType = 'RS-232';
  } else if (/RELAY/i.test(connUpper)) {
    connectorType = 'Relay';
  } else if (/IEC|C13|C14|AC\s*MAINS|MAINS/i.test(connUpper)) {
    connectorType = 'IEC-AC';
  } else if (/BARREL|DC\s*JACK|COAX\s*PWR/i.test(connUpper)) {
    connectorType = 'DC-Barrel';
  }

  // 2. Determine SignalCategory & voltageOrLevel
  let signalCategory: SignalCategory | null = null;
  let voltageOrLevel: PortDefinition['voltageOrLevel'] = undefined;

  const isPowerLabel =
    /\b(?:AC\s*)?POWER\b|\bAC\s*(?:IN|MAINS|INPUT)\b|\bMAINS\b|\b(?:12|24|48|5)V\s*DC\b|\bDC\s*(?:IN|PWR|POWER)\b|\bPWR\b/i.test(
      labelUpper
    ) && !/\bPOE\b|\bPOWER\s*AMP\b/i.test(labelUpper);

  const isExplicitVideoLabel =
    /\bHDMI\b|\bRGBHV\b|\bVGA\b|\bDVI\b|\bDISPLAYPORT\b|\bDP\s*(?:IN|OUT|\d)|\b(?:3G|6G|12G|HD)?-?SDI\b|\bVIDEO\b|\bCOMP(?:OSITE|ONENT)?\b|\bS-?VIDEO\b|\bDTP\b|\bXTP\b|\bHDBASET\b|\bHDBT\b|\bDM\b|\bDIGITAL\s*LINK\b|\bFOX\b/i.test(
      labelUpper
    );

  const isExplicitSpeakerLabel =
    connectorType === 'Speakon' ||
    /\b(?:70\s*V|100\s*V)\b|\bSPEAKER\b|\bSPK\b|\bAMP\s*OUT\b|\bMA\s*OUT\b|\bSA\s*OUT\b|\b(?:4|8|16)\s*(?:OHM|Ω|Ω)|\bHI-?Z\b|\bLO-?Z\b|\bHIGH\s*IMP\b|\bLOW\s*IMP\b|\bLOOP\s*THRU\b|\bPASS\s*THRU\b|\bDIRECT\s*8\b/i.test(
      labelUpper
    );

  if (isPowerLabel) {
    signalCategory = 'power';
    const isDc = /\b(?:5|12|15|19|24|48)V\b|\bDC\b/i.test(labelUpper) || connectorType === 'DC-Barrel' || connectorType === 'Euroblock';
    voltageOrLevel = isDc ? 'low-voltage' : 'line-ac';
    if (!connectorType) {
      connectorType = isDc ? 'DC-Barrel' : 'IEC-AC';
    }
  } else if (/\bDANTE\b|\bAES67\b|\bQ-LAN\b|\bCOBRANET\b|\bAVB\b/i.test(labelUpper)) {
    signalCategory = 'dante';
    if (!connectorType) connectorType = 'RJ45';
  } else if (
    /\bLAN\b|\bETHERNET\b|\bETH\b|\bNETWORK\b|\bNET\b|\bPOE\b|\bAV\s*LAN\b|\bCTRL\s*LAN\b|\bIP\s*LINK\b/i.test(
      labelUpper
    )
  ) {
    signalCategory = 'network';
    if (/\bPOE\b/i.test(labelUpper)) voltageOrLevel = 'poe';
    if (!connectorType) connectorType = 'RJ45';
  } else if (isExplicitSpeakerLabel) {
    signalCategory = 'audio-speaker';
    if (/\b(?:70\s*V|100\s*V)\b|\bMA\s*OUT\b|\bHI-?Z\b/i.test(labelUpper) || deviceCtx?.is70vSpeaker) {
      voltageOrLevel = 'speaker-70v';
    } else {
      voltageOrLevel = 'speaker-8ohm';
    }
    if (!connectorType) connectorType = 'Euroblock';
  } else if (/\bMIC\b|\bMIC\/LINE\b|\bMICROPHONE\b/i.test(labelUpper)) {
    signalCategory = 'audio-mic';
    voltageOrLevel = 'mic';
    if (!connectorType) connectorType = 'Euroblock';
  } else if (
    !deviceCtx?.isSpeaker &&
    /\bAUDIO\b|\bLINE\s*(?:IN|OUT)\b|\bFIXED\b|\bVAR(?:IABLE)?\b|\bAUX\b|\bSTEREO\b|\bMONO\b|\bSUB\b|\bHEADPHONE\b|\bPREAMP\b/i.test(
      labelUpper
    )
  ) {
    signalCategory = 'audio-line';
    voltageOrLevel = 'line';
    if (!connectorType) connectorType = 'Euroblock';
  } else if (
    /\bRS-?232\b|\bRS-?422\b|\bRS-?485\b|\bSERIAL\b|\bIR\b|\bTALLY\b|\bCONTACT\b|\bRELAY\b|\bGPIO\b|\bDIO\b|\bDIGITAL\s*I\/?O\b|\bEBUS\b|\bCRESNET\b|\bCONTROL\b|\bCTRL\b|\bVOL(?:UME)?\b|\bREMOTE\b|\bTRIGGER\b|\bOVER\s*DTP\b/i.test(
      labelUpper
    ) ||
    (!deviceCtx?.isSpeaker && /\bCOM\b/i.test(labelUpper))
  ) {
    signalCategory = 'control';
    if (!connectorType) {
      connectorType = /\bRELAY\b/i.test(labelUpper) ? 'Relay' : 'Euroblock';
    }
  } else if (/\bUSB\b|\bHOST\b|\bDEVICE\b|\bKVM\b|\bHID\b/i.test(labelUpper)) {
    signalCategory = 'usb';
    if (!connectorType) connectorType = 'USB-B';
  } else if (isExplicitVideoLabel) {
    signalCategory = 'video';
    if (!connectorType) {
      connectorType = /\bDTP\b|\bXTP\b|\bHDBASET\b|\bHDBT\b|\bDM\b|\bDIGITAL\s*LINK\b/i.test(labelUpper)
        ? 'RJ45'
        : 'HDMI';
    }
  }

  // 2b. Device-context-aware fallback for generic/unlabeled ports (e.g., "IN", "THRU", "LOOP", "IN 1", "OUT 1")
  if (!signalCategory) {
    if (deviceCtx?.isSpeaker) {
      signalCategory = 'audio-speaker';
      voltageOrLevel = deviceCtx.is70vSpeaker ? 'speaker-70v' : 'speaker-8ohm';
      if (!connectorType) connectorType = 'Euroblock';
    } else if (deviceCtx?.isAmplifier) {
      if (edge === 'right') {
        signalCategory = 'audio-speaker';
        voltageOrLevel = /\b70\s*v|100\s*v/i.test(connUpper) ? 'speaker-70v' : 'speaker-8ohm';
      } else {
        signalCategory = 'audio-line';
        voltageOrLevel = 'line';
      }
      if (!connectorType) connectorType = 'Euroblock';
    } else if (deviceCtx?.isMicDevice) {
      signalCategory = 'audio-mic';
      voltageOrLevel = 'mic';
      if (!connectorType) connectorType = 'XLR';
    } else if (deviceCtx?.isAudioDevice) {
      signalCategory = 'audio-line';
      voltageOrLevel = 'line';
      if (!connectorType) connectorType = 'Euroblock';
    } else if (deviceCtx?.isControlDevice) {
      signalCategory = 'control';
      if (!connectorType) connectorType = 'Euroblock';
    } else if (deviceCtx?.isNetworkDevice) {
      signalCategory = 'network';
      if (!connectorType) connectorType = 'RJ45';
    } else if (deviceCtx?.isPowerDevice) {
      signalCategory = 'power';
      voltageOrLevel = 'line-ac';
      if (!connectorType) connectorType = 'IEC-AC';
    } else if (connectorType === 'XLR' || connectorType === '3.5mm' || connectorType === 'RCA') {
      signalCategory = 'audio-line';
      voltageOrLevel = 'line';
    } else if (connectorType === 'RJ45') {
      signalCategory = 'network';
    } else if (connectorType === 'RS-232' || connectorType === 'Relay') {
      signalCategory = 'control';
    } else if (connectorType === 'USB-A' || connectorType === 'USB-B' || connectorType === 'USB-C') {
      signalCategory = 'usb';
    } else if (connectorType === 'IEC-AC' || connectorType === 'DC-Barrel') {
      signalCategory = 'power';
      voltageOrLevel = connectorType === 'DC-Barrel' ? 'low-voltage' : 'line-ac';
    } else if (connectorType === 'Euroblock') {
      signalCategory = poleCount === 3 || poleCount === 5 ? 'audio-line' : 'control';
      if (signalCategory === 'audio-line') voltageOrLevel = 'line';
    } else {
      signalCategory = 'video';
      if (!connectorType) connectorType = 'HDMI';
    }
  }

  let warning: string | undefined;
  if (!connectorType) {
    connectorType = 'Euroblock';
    warning = `Unrecognized connector "${connClean || 'none'}" on "${label}"; defaulted to Euroblock.`;
  }

  // 3. Determine electrical direction
  let direction: 'input' | 'output' | 'bidirectional' = edge === 'left' ? 'input' : 'output';

  if (signalCategory === 'power') {
    const isPowerOut = /\bOUT\b|\bOUTLET\b|\bBANK\b|\bTHRU\b|\bLOOP\b/i.test(labelUpper);
    direction = isPowerOut ? 'output' : 'input';
  } else if (
    /\bLAN\b|\bETHERNET\b|\bNETWORK\b|\bRS-?232\b|\bRS-?485\b|\bCOM\b|\bDIO\b|\bDIGITAL\s*I\/?O\b|\bGPIO\b|\bI\/O\b|\bUSB-?C\b|\bUSB\b|\bDANTE\b|\bEBUS\b|\bCRESNET\b/i.test(
      labelUpper
    ) &&
    !/\b(?:IN|INPUT|OUT|OUTPUT)\b/i.test(labelUpper)
  ) {
    direction = 'bidirectional';
  } else if (/\bCONTACT\s*IN\b|\bIN\b|\bINPUT\b/i.test(labelUpper) && !/\bOUT\b/i.test(labelUpper)) {
    direction = 'input';
  } else if (/\bTALLY\s*OUT\b|\bOUT\b|\bOUTPUT\b/i.test(labelUpper) && !/\bIN\b/i.test(labelUpper)) {
    direction = 'output';
  } else if (/\bRS-?232\/IR\b/i.test(labelUpper)) {
    // Extron DTP RS-232/IR pass-through ports follow side direction (or bidirectional for control)
    direction = edge === 'left' ? 'input' : 'output';
  }

  // 4. Infer accurate Euroblock (CS-X) pinout when connectorType === 'Euroblock'
  let euroblockPins: EuroblockPin[] | undefined = undefined;
  if (connectorType === 'Euroblock') {
    if (signalCategory === 'power') {
      euroblockPins = poleCount && poleCount !== 2 ? resizeEuroblockPins(CS2_DC_POWER_PINS, poleCount) : CS2_DC_POWER_PINS;
    } else if (signalCategory === 'audio-speaker') {
      if (poleCount === 4 || isStereoMerged || /\bSA\s*OUT\b|\bSTEREO\b/i.test(labelUpper)) {
        euroblockPins = CS4_STEREO_SPEAKER_PINS;
      } else if (voltageOrLevel === 'speaker-70v') {
        euroblockPins = CS2_SPEAKER_70V_PINS;
      } else {
        euroblockPins = poleCount && poleCount !== 2 ? resizeEuroblockPins(CS2_SPEAKER_STD_PINS, poleCount) : CS2_SPEAKER_STD_PINS;
      }
    } else if (signalCategory === 'audio-mic') {
      euroblockPins =
        poleCount && poleCount !== 3
          ? resizeEuroblockPins(CS3_BALANCED_MONO_PINS, poleCount)
          : CS3_BALANCED_MONO_PINS;
    } else if (signalCategory === 'audio-line') {
      if (poleCount === 5 || isStereoMerged) {
        euroblockPins = CS5_STEREO_AUDIO_PINS;
      } else if (poleCount === 3) {
        euroblockPins = CS3_BALANCED_MONO_PINS;
      } else if (poleCount) {
        euroblockPins = resizeEuroblockPins(CS5_STEREO_AUDIO_PINS, poleCount);
      } else {
        euroblockPins = CS5_STEREO_AUDIO_PINS;
      }
    } else if (signalCategory === 'control') {
      if (/\bRS-?232\s*\/\s*IR\b/i.test(labelUpper)) {
        euroblockPins = poleCount && poleCount !== 5 ? resizeEuroblockPins(CS5_RS232_IR_PINS, poleCount) : CS5_RS232_IR_PINS;
      } else if (/\bTALLY\b|\bCONTACT\b|\bDIO\b|\bDIGITAL\s*I\/?O\b|\bGPIO\b/i.test(labelUpper)) {
        euroblockPins = poleCount && poleCount !== 5 ? resizeEuroblockPins(CS5_EXTRON_DIO_PINS, poleCount) : CS5_EXTRON_DIO_PINS;
      } else if (/\bEBUS\b/i.test(labelUpper)) {
        euroblockPins = CS4_EXTRON_EBUS_PINS;
      } else if (/\bCRESNET\b/i.test(labelUpper)) {
        euroblockPins = CS4_CRESTRON_CRESNET_PINS;
      } else if (/\bRELAY\b/i.test(labelUpper)) {
        euroblockPins = poleCount && poleCount !== 3 ? resizeEuroblockPins(CS3_EXTRON_RELAYS_PINS, poleCount) : CS3_EXTRON_RELAYS_PINS;
      } else if (/\bVOL\b/i.test(labelUpper)) {
        euroblockPins = CS3_EXTRON_VOL_PINS;
      } else if (/\bIR\b/i.test(labelUpper) && !/\bRS-?232\b/i.test(labelUpper)) {
        euroblockPins = poleCount && poleCount !== 2 ? resizeEuroblockPins(CS2_EXTRON_IRS_PINS, poleCount) : CS2_EXTRON_IRS_PINS;
      } else if (/\bRS-?232\b|\bCOM\b|\bSERIAL\b/i.test(labelUpper)) {
        if (poleCount === 5) {
          euroblockPins = CS5_EXTRON_COM_PINS;
        } else if (poleCount && poleCount !== 3) {
          euroblockPins = resizeEuroblockPins(CS3_RS232_PINS, poleCount);
        } else {
          euroblockPins = CS3_RS232_PINS;
        }
      } else if (poleCount) {
        euroblockPins = resizeEuroblockPins(CS2_CONTROL_PINS, poleCount);
      } else {
        euroblockPins = CS2_CONTROL_PINS;
      }
    }

    if (euroblockPins) {
      explicitConnectorLabel = `CS-${euroblockPins.length}`;
    }
  }

  return {
    connectorType,
    signalCategory,
    direction,
    voltageOrLevel,
    euroblockPins,
    connectorLabel: explicitConnectorLabel,
    warning,
  };
}

// --- GEOMETRIC PIN-TO-LABEL PAIRING ---

interface LabelPairCandidate {
  y: number;
  signalText: string;
  connectorText: string;
  used: boolean;
}

function buildSideLabelPairs(
  texts: VisioTextItem[],
  edge: 'left' | 'right',
  rootWidth: number,
  rootHeight: number
): { labelPairs: LabelPairCandidate[]; stubs: VisioTextItem[] } {
  const stubs: VisioTextItem[] = [];
  const sideTexts: VisioTextItem[] = [];

  for (const t of texts) {
    // Ignore outside-body metadata (Equipment ID above top, IP:/Location below bottom)
    if (t.y > rootHeight - 0.12 || t.y < 0.05) continue;
    // Ignore centered header/model/part# text
    if (t.hAlign !== undefined && Math.abs(t.hAlign - 0.5) < 0.15) continue;
    if (
      t.hAlign === undefined &&
      t.x > rootWidth * 0.38 &&
      t.x < rootWidth * 0.62
    ) {
      continue;
    }

    // Stub channel markers sit close to the outer edges (left < 0.18*W, right > 0.85*W)
    if (t.isStubChannel) {
      if (edge === 'left' && t.x < rootWidth * 0.22) {
        stubs.push(t);
        continue;
      }
      if (edge === 'right' && t.x > rootWidth * 0.82) {
        stubs.push(t);
        continue;
      }
    }

    // Classify text to left or right edge
    const isLeftText =
      t.hAlign === 0
        ? t.x < rootWidth * 0.55
        : t.hAlign === 1
        ? false
        : t.x < rootWidth * 0.5;
    const isRightText =
      t.hAlign === 1
        ? t.x > rootWidth * 0.45
        : t.hAlign === 0
        ? false
        : t.x >= rootWidth * 0.5;

    if (edge === 'left' && isLeftText && !t.isStubChannel) {
      sideTexts.push(t);
    } else if (edge === 'right' && isRightText && !t.isStubChannel) {
      sideTexts.push(t);
    }
  }

  // Sort top-to-bottom (highest Y first in Visio coordinates)
  sideTexts.sort((a, b) => b.y - a.y);

  // Pair stacked [Signal Name] (top) + [[Connector]] (bottom) within ~0.14" vertical delta
  const usedIdx = new Set<number>();
  const labelPairs: LabelPairCandidate[] = [];

  for (let i = 0; i < sideTexts.length; i++) {
    if (usedIdx.has(i)) continue;
    const item = sideTexts[i];

    // Check if a single text shape contains multi-line "SIGNAL\n[CONNECTOR]"
    if (item.text.includes('\n')) {
      const lines = item.text
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      const bracketLine = lines.find((l) => isBracketConnectorText(l)) || '';
      const signalLines = lines.filter((l) => l !== bracketLine);
      usedIdx.add(i);
      labelPairs.push({
        y: item.y,
        signalText: signalLines.join(' ') || bracketLine,
        connectorText: bracketLine,
        used: false,
      });
      continue;
    }

    if (item.isBracketConnector) {
      // Look for an unmatched non-bracket text immediately above or below within 0.14"
      let matchIdx = -1;
      let bestDy = 0.15;
      for (let j = 0; j < sideTexts.length; j++) {
        if (j === i || usedIdx.has(j) || sideTexts[j].isBracketConnector) continue;
        const dy = Math.abs(sideTexts[j].y - item.y);
        if (dy < bestDy) {
          bestDy = dy;
          matchIdx = j;
        }
      }
      usedIdx.add(i);
      if (matchIdx >= 0) {
        usedIdx.add(matchIdx);
        labelPairs.push({
          y: (item.y + sideTexts[matchIdx].y) * 0.5,
          signalText: sideTexts[matchIdx].text,
          connectorText: item.text,
          used: false,
        });
      } else {
        labelPairs.push({
          y: item.y,
          signalText: item.text.replace(/^\[|\]$/g, ''),
          connectorText: item.text,
          used: false,
        });
      }
      continue;
    }

    // Normal signal text: look for a bracket connector immediately below (dy ~0.06–0.13")
    let connIdx = -1;
    let bestDy = 0.15;
    for (let j = 0; j < sideTexts.length; j++) {
      if (j === i || usedIdx.has(j) || !sideTexts[j].isBracketConnector) continue;
      const dy = item.y - sideTexts[j].y; // positive when connector is below signal
      if (dy >= -0.02 && dy < bestDy) {
        bestDy = dy;
        connIdx = j;
      }
    }

    usedIdx.add(i);
    if (connIdx >= 0) {
      usedIdx.add(connIdx);
      labelPairs.push({
        y: (item.y + sideTexts[connIdx].y) * 0.5,
        signalText: item.text,
        connectorText: sideTexts[connIdx].text,
        used: false,
      });
    } else {
      // Single-line label (e.g., "POWER" or generic Visio shape label like "HDMI IN 1 (HDMI)")
      const parenMatch = item.text.match(/^(.*?)\s*\(([^)]+)\)\s*$/);
      const bracketInline = item.text.match(/^(.*?)\s*(\[[^\]]+\])\s*$/);
      if (bracketInline) {
        labelPairs.push({
          y: item.y,
          signalText: bracketInline[1].trim(),
          connectorText: bracketInline[2].trim(),
          used: false,
        });
      } else if (parenMatch) {
        labelPairs.push({
          y: item.y,
          signalText: parenMatch[1].trim(),
          connectorText: `[${parenMatch[2].trim()}]`,
          used: false,
        });
      } else {
        labelPairs.push({
          y: item.y,
          signalText: item.text,
          connectorText: '',
          used: false,
        });
      }
    }
  }

  return { labelPairs, stubs };
}

function findNearestStub(stubs: VisioTextItem[], pinY: number): string | undefined {
  let best: VisioTextItem | undefined;
  let bestDy = 0.11;
  for (const s of stubs) {
    const dy = Math.abs(s.y - pinY);
    if (dy < bestDy) {
      bestDy = dy;
      best = s;
    }
  }
  return best?.text.trim();
}

function pairEdgePinsWithLabels(
  pins: VisioConnectionPin[],
  texts: VisioTextItem[],
  brackets: VisioBracketMark[],
  edge: 'left' | 'right',
  rootWidth: number,
  rootHeight: number,
  mergeStereoPairs: boolean
): { rawPins: RawParsedPin[]; mergedStereoCount: number } {
  // Sort pins top-to-bottom (Visio Y increases upward) and deduplicate near-identical Y
  const sortedPins = [...pins]
    .sort((a, b) => b.y - a.y)
    .filter((pin, idx, arr) => idx === 0 || Math.abs(pin.y - arr[idx - 1].y) > 0.04);

  const { labelPairs, stubs } = buildSideLabelPairs(texts, edge, rootWidth, rootHeight);

  // Check for bracket polylines near this edge
  const edgeBrackets = brackets.filter((b) =>
    edge === 'left' ? b.x < rootWidth * 0.5 : b.x > rootWidth * 0.5
  );

  const rawPins: RawParsedPin[] = [];
  let mergedStereoCount = 0;

  let i = 0;
  while (i < sortedPins.length) {
    const pin = sortedPins[i];
    const nextPin = i + 1 < sortedPins.length ? sortedPins[i + 1] : null;

    // 1. Check if `pin` has a direct label pair centered on it (within 0.085")
    const directLabel = labelPairs.find(
      (lp) => !lp.used && Math.abs(lp.y - pin.y) <= 0.085
    );

    // 2. Check if `pin` and `nextPin` form a stereo / bracketed 2-pin pair sharing a midpoint label
    if (!directLabel && nextPin) {
      const span = pin.y - nextPin.y;
      if (span >= 0.15 && span <= 0.4) {
        const midY = (pin.y + nextPin.y) * 0.5;
        const midLabel = labelPairs.find(
          (lp) => !lp.used && Math.abs(lp.y - midY) <= 0.075
        );
        const nextDirectLabel = labelPairs.find(
          (lp) => !lp.used && Math.abs(lp.y - nextPin.y) <= 0.07
        );

        if (midLabel && !nextDirectLabel) {
          const stubTop = findNearestStub(stubs, pin.y);
          const stubBot = findNearestStub(stubs, nextPin.y);
          const hasLRStubs =
            (stubTop?.toUpperCase() === 'L' && stubBot?.toUpperCase() === 'R') ||
            (stubTop?.toUpperCase() === 'R' && stubBot?.toUpperCase() === 'L');
          const hasBracketMarks = edgeBrackets.some(
            (b) => b.y >= nextPin.y - 0.05 && b.y <= pin.y + 0.05
          );
          const isMultiPoleStereo = /\[(?:4|5)\s*POLE\s*CS\]/i.test(midLabel.connectorText);

          midLabel.used = true;
          if (mergeStereoPairs && (hasLRStubs || hasBracketMarks || isMultiPoleStereo || true)) {
            rawPins.push({
              edge,
              y: midY,
              label: midLabel.signalText,
              connectorTag: midLabel.connectorText,
              stubLabel: hasLRStubs ? undefined : stubTop,
              isStereoMerged: true,
            });
            mergedStereoCount += 1;
          } else {
            rawPins.push({
              edge,
              y: pin.y,
              label: `${midLabel.signalText} ${stubTop || 'L'}`.trim(),
              connectorTag: midLabel.connectorText,
              stubLabel: stubTop,
            });
            rawPins.push({
              edge,
              y: nextPin.y,
              label: `${midLabel.signalText} ${stubBot || 'R'}`.trim(),
              connectorTag: midLabel.connectorText,
              stubLabel: stubBot,
            });
          }
          i += 2;
          continue;
        }
      }
    }

    // 3. Normal single-pin assignment (fallback tolerance up to 0.12")
    const matched =
      directLabel ||
      labelPairs
        .filter((lp) => !lp.used && Math.abs(lp.y - pin.y) <= 0.12)
        .sort((a, b) => Math.abs(a.y - pin.y) - Math.abs(b.y - pin.y))[0];

    const stub = findNearestStub(stubs, pin.y);

    if (matched) {
      matched.used = true;
      rawPins.push({
        edge,
        y: pin.y,
        label: matched.signalText,
        connectorTag: matched.connectorText,
        stubLabel: stub,
      });
    } else if (stub) {
      rawPins.push({
        edge,
        y: pin.y,
        label: `${edge === 'left' ? 'IN' : 'OUT'} ${parseInt(stub, 10) || stub}`,
        connectorTag: '',
        stubLabel: stub,
      });
    } else {
      rawPins.push({
        edge,
        y: pin.y,
        label: `${edge === 'left' ? 'IN' : 'OUT'} ${rawPins.length + 1}`,
        connectorTag: '',
      });
    }

    i += 1;
  }

  return { rawPins, mergedStereoCount };
}

// --- PORT NAMING & SECTION GROUPING ---

function cleanStubNumber(stub?: string): string | null {
  if (!stub) return null;
  const trimmed = stub.trim();
  if (/^\d+$/.test(trimmed)) {
    return String(parseInt(trimmed, 10));
  }
  return null;
}

function buildFinalPorts(
  rawPins: RawParsedPin[],
  side: 'left' | 'right',
  warnings: string[],
  deviceCtx?: DeviceSignalContext
): PortDefinition[] {
  // Count duplicate base labels so we know which ones need numbering
  const baseCounts = new Map<string, number>();
  for (const pin of rawPins) {
    const key = pin.label.trim().toUpperCase();
    baseCounts.set(key, (baseCounts.get(key) || 0) + 1);
  }

  const labelOrdinals = new Map<string, number>();
  let lastVideoChannelNum: string | null = null;
  let lastDtpChannelNum: string | null = null;
  const ports: PortDefinition[] = [];

  for (let idx = 0; idx < rawPins.length; idx++) {
    const pin = rawPins[idx];
    const base = pin.label.trim();
    const baseUpper = base.toUpperCase();
    const mapped = normalizeConnectorAndSignal(
      base,
      pin.connectorTag,
      side,
      Boolean(pin.isStereoMerged),
      deviceCtx
    );
    if (mapped.warning) {
      warnings.push(mapped.warning);
    }

    const stubNum = cleanStubNumber(pin.stubLabel);
    const totalOfBase = baseCounts.get(baseUpper) || 1;
    const ord = (labelOrdinals.get(baseUpper) || 0) + 1;
    labelOrdinals.set(baseUpper, ord);

    let finalName = base;

    if (mapped.signalCategory === 'power') {
      finalName =
        baseUpper === 'POWER'
          ? mapped.voltageOrLevel === 'low-voltage'
            ? 'DC PWR IN'
            : 'AC MAINS'
          : base;
    } else if (baseUpper === 'RS-232/IR' && lastDtpChannelNum && idx > 0) {
      const prevBase = rawPins[idx - 1].label.trim().toUpperCase();
      if (/\bDTP\b|\bXTP\b|\bHDBT\b/i.test(prevBase)) {
        finalName = `DTP ${lastDtpChannelNum} RS-232/IR`;
      } else if (totalOfBase > 1) {
        finalName = `${base} ${ord}`;
      }
    } else if (baseUpper === 'AUDIO') {
      if (side === 'left') {
        const num = stubNum || lastVideoChannelNum || (totalOfBase > 1 ? String(ord) : '');
        finalName = num ? `AUD IN ${num}` : 'AUD IN';
      } else {
        finalName = totalOfBase > 1 ? `AUDIO OUT ${ord}` : 'AUDIO OUT';
      }
    } else if (stubNum && !/\d+$/.test(base)) {
      if (side === 'right' && (baseUpper === 'HDMI' || baseUpper === 'RGBHV' || baseUpper === 'SDI')) {
        finalName = `${base} OUT ${stubNum}`;
      } else {
        finalName = `${base} ${stubNum}`;
      }
    } else if (totalOfBase > 1 && !/\d+$/.test(base)) {
      if (side === 'right' && (baseUpper === 'HDMI' || baseUpper === 'RGBHV' || baseUpper === 'SDI')) {
        finalName = `${base} OUT ${ord}`;
      } else {
        finalName = `${base} ${ord}`;
      }
    }

    // Track preceding video/DTP channel numbers for paired audio / RS-232/IR companion ports
    if (mapped.signalCategory === 'video') {
      const extractedNum = stubNum || (finalName.match(/(\d+)$/) || [])[1] || null;
      if (/\bDTP\b|\bXTP\b|\bHDBT\b/i.test(baseUpper)) {
        lastDtpChannelNum = extractedNum;
      } else {
        lastVideoChannelNum = extractedNum;
        lastDtpChannelNum = null;
      }
    } else if (mapped.signalCategory !== 'audio-line') {
      lastVideoChannelNum = null;
      if (baseUpper !== 'RS-232/IR') {
        lastDtpChannelNum = null;
      }
    }

    const slugId = `${side === 'left' ? 'in' : 'out'}-${finalName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')}-${idx + 1}`;

    ports.push({
      id: slugId,
      name: finalName,
      direction: mapped.direction,
      signalCategory: mapped.signalCategory,
      connectorType: mapped.connectorType,
      voltageOrLevel: mapped.voltageOrLevel,
      connectorLabel: mapped.connectorLabel,
      euroblockPins: mapped.euroblockPins,
    });
  }

  return ports;
}

function assignPortGroupsIfTall(ports: PortDefinition[], side: 'left' | 'right'): void {
  const signalPorts = side === 'left' ? ports.filter((p) => p.signalCategory !== 'power') : ports;
  if (signalPorts.length < 8) return;

  for (const p of signalPorts) {
    const upper = p.name.toUpperCase();
    if (side === 'left') {
      if (/\bDTP\b|\bXTP\b|\bHDBT\b/i.test(upper)) {
        p.portGroup = 'DTP / EXT INPUTS';
      } else if (p.signalCategory === 'audio-mic') {
        p.portGroup = 'MIC / LINE IN';
      } else if (p.signalCategory === 'control' || p.signalCategory === 'network') {
        p.portGroup = 'CONTROL / LAN';
      } else if (p.signalCategory === 'video' || p.signalCategory === 'audio-line') {
        p.portGroup = 'VIDEO / AUDIO IN';
      } else if (p.signalCategory === 'dante') {
        p.portGroup = 'DANTE / AUDIO NET';
      } else if (p.signalCategory === 'usb') {
        p.portGroup = 'USB / DATA';
      }
    } else {
      if (p.signalCategory === 'video' || /\bDTP\b.*\bRS-?232/i.test(upper)) {
        p.portGroup = 'VIDEO OUT';
      } else if (p.signalCategory === 'audio-line' || p.signalCategory === 'audio-speaker') {
        p.portGroup = 'AUDIO OUT';
      } else if (p.signalCategory === 'control' || p.signalCategory === 'network') {
        p.portGroup = 'CONTROL / LAN';
      } else if (p.signalCategory === 'dante') {
        p.portGroup = 'DANTE OUT';
      } else if (p.signalCategory === 'usb') {
        p.portGroup = 'USB / DATA';
      }
    }
  }
}

// --- METADATA & CATEGORY INFERENCE ---

function inferEquipmentCategory(
  model: string,
  description: string,
  version: string,
  inputs: PortDefinition[],
  outputs: PortDefinition[]
): EquipmentCategory {
  const combined = `${model} ${description} ${version}`.toLowerCase();

  if (/\b(?:switcher|scaler|matrix|distribution\s*amp|\bda\b|transmitter|receiver|extender|dtp\s*(?:t|r|hd|crosspoint)|in16|in18|dxp|xtp|sw\s*\d)/i.test(combined)) {
    return 'video-switch';
  }
  if (/\b(?:camera|ptz|doc\s*cam|media\s*player|blu-?ray|tuner|apple\s*tv)\b/i.test(combined)) {
    return 'video-source';
  }
  if (/\b(?:projector|display|monitor|tv|flat\s*panel|led\s*wall)\b/i.test(combined)) {
    return 'display';
  }
  if (/\b(?:dsp|digital\s*signal\s*processor|mixer|dmp|tesira|q-?sys\s*core|biamp|audio\s*processor)\b/i.test(combined)) {
    return 'dsp';
  }
  if (
    /\b(?:loudspeaker|speaker|speakers|subwoofer|pendant|in-?ceiling|in-?wall|ceiling\s*mount|surface\s*mount|soundfield|flat\s*field|soundbar|horn\s*speaker|column\s*array)\b/i.test(
      combined
    ) &&
    !/\b(?:power\s*amplifier|switcher|scaler|matrix|\bxpa\b|\bmpa\b|\bcpa\b)\b/i.test(combined)
  ) {
    return 'speaker';
  }
  if (/\b(?:power\s*amplifier|amplifier|\bxpa\b|\bmpa\b|\bcpa\b)\b/i.test(combined) && !/\b(?:switcher|scaler|matrix)\b/i.test(combined)) {
    return 'amplifier';
  }
  if (/\b(?:microphone|mic\s*array|voicelift|wireless\s*mic|receiver.*mic|audio\s*de-?embed)\b/i.test(combined)) {
    return 'audio-source';
  }
  if (/\b(?:control\s*processor|ipcp|touchpanel|touch\s*panel|tlp|medialink|mlc|keypad|controller|e-?bus)\b/i.test(combined)) {
    return 'control';
  }
  if (/\b(?:network\s*switch|poe\s*switch|ethernet\s*switch|router|access\s*point|wap)\b/i.test(combined)) {
    return 'network';
  }
  if (/\b(?:codec|conferencing|teams|zoom\s*room|uc\s*engine|poly|cisco\s*room)\b/i.test(combined)) {
    return 'conferencing';
  }
  if (/\b(?:pdu|power\s*conditioner|power\s*supply|ups|sequencer)\b/i.test(combined)) {
    return 'power';
  }

  // Fallback by port composition
  const videoIn = inputs.filter((p) => p.signalCategory === 'video').length;
  const videoOut = outputs.filter((p) => p.signalCategory === 'video').length;
  const spkIn = inputs.filter((p) => p.signalCategory === 'audio-speaker').length;
  const spkOut = outputs.filter((p) => p.signalCategory === 'audio-speaker').length;
  const micIn = inputs.filter((p) => p.signalCategory === 'audio-mic').length;
  const ctrlCount = [...inputs, ...outputs].filter((p) => p.signalCategory === 'control').length;

  if (spkIn >= 1 && videoIn === 0 && videoOut === 0) return 'speaker';
  if (videoIn >= 2 && videoOut >= 1) return 'video-switch';
  if (videoIn >= 1 && videoOut === 0) return 'display';
  if (videoOut >= 1 && videoIn === 0) return 'video-source';
  if (spkOut >= 1 && videoIn === 0) return 'amplifier';
  if (micIn >= 2) return 'dsp';
  if (ctrlCount >= 3 && videoIn === 0) return 'control';
  return 'video-switch';
}

function parseAmplifierWatts(version: string, description: string): number | undefined {
  const text = `${version} ${description}`;
  // "2 x 50 Watt" -> 50W per channel
  const stereoMatch = text.match(/2\s*[x×]\s*(\d+(?:\.\d+)?)\s*(?:w|watt)/i);
  if (stereoMatch) {
    return parseFloat(stereoMatch[1]);
  }
  // "100 Watt 70 V" or "70W"
  const monoMatch = text.match(/(\d+(?:\.\d+)?)\s*(?:w|watt)\b/i);
  if (monoMatch && /amp|70\s*v|100\s*v|mono|stereo/i.test(text)) {
    return parseFloat(monoMatch[1]);
  }
  return undefined;
}

function inferRackUnits(
  model: string,
  description: string,
  inputs: PortDefinition[],
  outputs: PortDefinition[],
  category?: EquipmentCategory
): { rackUnits: number; rackWidth?: RackWidthFraction } {
  const combined = `${model} ${description}`.toLowerCase();
  if (
    category === 'speaker' ||
    /\b(?:wall\s*plate|tabletop|ceiling|in-?ceiling|in-?wall|pendant|surface|under\s*table|decora|touchpanel|keypad|loudspeaker|speaker|subwoofer|soundfield|flat\s*field)\b/i.test(
      combined
    )
  ) {
    return { rackUnits: 0 };
  }
  const ruMatch = combined.match(/\b([1-4])\s*(?:u|ru)\b/i);
  if (ruMatch) {
    return { rackUnits: parseInt(ruMatch[1], 10), rackWidth: 'full' };
  }
  const totalPorts = inputs.length + outputs.length;
  if (totalPorts >= 18) return { rackUnits: 2, rackWidth: 'full' };
  if (totalPorts >= 8) return { rackUnits: 1, rackWidth: 'full' };
  if (totalPorts >= 4) return { rackUnits: 1, rackWidth: 'half' };
  return { rackUnits: 0 };
}

function buildStableTemplateId(manufacturer: string, modelNumber: string, model: string): string {
  const raw = `${manufacturer}-${modelNumber || model}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return `vssx-${raw || Date.now()}`;
}

function splitVisioMasterName(name: string): { model: string; partNumber: string } {
  const trimmed = name.trim();
  const commaIdx = trimmed.lastIndexOf(',');
  if (commaIdx > 0) {
    const left = trimmed.slice(0, commaIdx).trim();
    const right = trimmed.slice(commaIdx + 1).trim();
    if (right && /[\d-]/.test(right)) {
      return { model: left, partNumber: right };
    }
  }
  return { model: trimmed, partNumber: '' };
}

// --- CORE SINGLE-MASTER XML PARSER ---

export function parseVisioMasterXml(
  xml: string,
  meta: {
    masterId?: string;
    masterName?: string;
    sourceFile: string;
    index: number;
  },
  options: VssxParseOptions = {}
): ParsedVssxDevice | null {
  const mergeStereoPairs = options.mergeStereoPairs ?? true;
  const standardizePowerToLeft = options.standardizePowerToLeft ?? true;

  const geom = extractMasterGeometry(xml);
  if (!geom) return null;

  const props = geom.properties;
  const rootName = (geom.rootShape.attrs['Name'] || geom.rootShape.attrs['NameU'] || '').trim();
  const fallbackName = (meta.masterName || rootName || meta.sourceFile.replace(/\.xml$/i, '')).trim();
  const splitFromName = splitVisioMasterName(fallbackName);

  // Authoritative Property section overrides stale copy-pasted Shape NameU!
  const manufacturer =
    props['Make'] ||
    props['Manufacturer'] ||
    props['Brand'] ||
    props['Vendor'] ||
    (props['Web Page']?.toLowerCase().includes('extron') ? 'Extron' : '') ||
    'Unknown Manufacturer';

  const model =
    props['Model'] ||
    props['Model Name'] ||
    splitFromName.model ||
    fallbackName;

  const modelNumber =
    props['Part #'] ||
    props['Part Number'] ||
    props['SKU'] ||
    props['Model Number'] ||
    splitFromName.partNumber ||
    model;

  const description = props['Description'] || '';
  const version = props['Version'] || '';
  const equipmentId = props['Equipment ID'] || props['EquipmentID'] || '';
  const ipAddress = props['IP Address'] || props['IPAddress'] || '';
  const location = props['Equipment Location'] || props['EquipmentLocation'] || '';
  const webPage = props['Web Page'] || props['WebPage'] || '';

  const leftPins = geom.connections.filter((c) => c.edge === 'left');
  const rightPins = geom.connections.filter((c) => c.edge === 'right');

  const warnings: string[] = [];

  const leftPaired = pairEdgePinsWithLabels(
    leftPins,
    geom.texts,
    geom.brackets,
    'left',
    geom.rootWidth,
    geom.rootHeight,
    mergeStereoPairs
  );
  const rightPaired = pairEdgePinsWithLabels(
    rightPins,
    geom.texts,
    geom.brackets,
    'right',
    geom.rootWidth,
    geom.rootHeight,
    mergeStereoPairs
  );

  const deviceCtx = buildDeviceSignalContext(model, description, version, fallbackName);

  let inputs = buildFinalPorts(leftPaired.rawPins, 'left', warnings, deviceCtx);
  let outputs = buildFinalPorts(rightPaired.rawPins, 'right', warnings, deviceCtx);

  // Standardize right-edge power inlets to lower-left (user confirmed)
  let relocatedPowerToLeft = false;
  if (standardizePowerToLeft) {
    const rightPowerInlets = outputs.filter(
      (p) => p.signalCategory === 'power' && p.direction === 'input'
    );
    if (rightPowerInlets.length > 0) {
      outputs = outputs.filter((p) => !(p.signalCategory === 'power' && p.direction === 'input'));
      inputs = [
        ...inputs,
        ...rightPowerInlets.map((p, idx) => ({
          ...p,
          id: p.id.startsWith('out-') ? `in-${p.id.slice(4)}` : `${p.id}-in-${idx + 1}`,
          direction: 'input' as const,
        })),
      ];
      relocatedPowerToLeft = true;
    }
  }

  // Parse amplifier wattage (e.g. "100 Watt 70 V Mono Power Amplifier" or "2 x 50 Watt Stereo Power Amplifier")
  const ampWatts = deviceCtx.isSpeaker ? undefined : parseAmplifierWatts(version, description);
  if (ampWatts) {
    for (const outPort of outputs) {
      if (outPort.signalCategory === 'audio-speaker') {
        outPort.amplifierRatedPowerWatts = ampWatts;
      }
    }
  }

  const category =
    deviceCtx.inferredCategoryHint ||
    inferEquipmentCategory(model, description, version, inputs, outputs);

  // Auto-add a parallel/daisy-chain LOOP THRU output for single-input speakers with no outputs
  let autoAddedLoopThru = false;
  if (category === 'speaker' && outputs.length === 0) {
    const speakerInputs = inputs.filter((p) => p.signalCategory === 'audio-speaker');
    if (speakerInputs.length === 1) {
      const primarySpkIn = speakerInputs[0];
      outputs = [
        {
          id: 'out-spk-loop-thru',
          name: 'LOOP THRU',
          direction: 'output',
          signalCategory: 'audio-speaker',
          connectorType: primarySpkIn.connectorType,
          voltageOrLevel: primarySpkIn.voltageOrLevel,
          connectorLabel: primarySpkIn.connectorLabel,
          euroblockPins: primarySpkIn.euroblockPins
            ? primarySpkIn.euroblockPins.map((pin) => ({ ...pin }))
            : undefined,
        },
      ];
      autoAddedLoopThru = true;
    }
  }

  assignPortGroupsIfTall(inputs, 'left');
  assignPortGroupsIfTall(outputs, 'right');

  const { rackUnits, rackWidth } = inferRackUnits(model, description, inputs, outputs, category);

  const width = inputs.length + outputs.length >= 16 ? 340 : 280;
  const height = calculateDeviceHeight({ inputs, outputs, width });

  const notesParts = [description, version, webPage ? `Spec: ${webPage}` : ''].filter(
    (part) => part && part.trim().length > 0
  );

  const template: DeviceTemplate = {
    id: buildStableTemplateId(manufacturer, modelNumber, model),
    deviceTag: equipmentId ? equipmentId.toUpperCase().slice(0, 10) : undefined,
    model,
    productName: model,
    modelNumber,
    manufacturer,
    category,
    rackUnits,
    rackWidth: rackUnits > 0 ? rackWidth : undefined,
    rackDepthInches: rackUnits > 0 ? 6 : undefined,
    width,
    height,
    ipAddress: ipAddress || undefined,
    location: location || undefined,
    speakerVoltageMode:
      category === 'speaker' && deviceCtx.is70vSpeaker ? '70v' : undefined,
    amplifierChannelWatts: ampWatts,
    powerConsumptionWatts: ampWatts ? Math.round(ampWatts * 0.8) : undefined,
    notes: notesParts.join(' — '),
    inputs,
    outputs,
  };

  const totalPorts = inputs.length + outputs.length;
  if (totalPorts === 0) {
    warnings.push('No left/right connection points detected on this master shape.');
  }

  return {
    parseId: `${meta.sourceFile}::${meta.masterId || meta.index}`,
    masterId: meta.masterId || geom.rootShape.attrs['ID'] || String(meta.index + 1),
    masterName: fallbackName,
    sourceFile: meta.sourceFile,
    template,
    selectedByDefault: totalPorts > 0,
    warnings,
    rawProperties: props,
    rawConnectionCount: geom.connections.length,
    mergedStereoCount: leftPaired.mergedStereoCount + rightPaired.mergedStereoCount,
    relocatedPowerToLeft,
    autoAddedLoopThru,
  };
}

// --- MASTERS.XML + RELS RESOLUTION ---

interface MasterCatalogEntry {
  id: string;
  name: string;
  relId: string;
}

export function parseMastersIndexXml(xml: string): MasterCatalogEntry[] {
  const doc = parseXmlDocument(xml);
  if (!doc) return [];
  const entries: MasterCatalogEntry[] = [];
  for (const m of getDirectChildren(doc, 'Master')) {
    const id = m.attrs['ID'] || '';
    const name = (m.attrs['Name'] || m.attrs['NameU'] || '').trim();
    const rel = getDirectChild(m, 'Rel');
    const relId = rel?.attrs['id'] || rel?.attrs['r:id'] || '';
    entries.push({ id, name, relId });
  }
  return entries;
}

function parseMastersRelsXml(xml: string): Map<string, string> {
  const doc = parseXmlDocument(xml);
  const map = new Map<string, string>();
  if (!doc) return map;
  for (const rel of getDirectChildren(doc, 'Relationship')) {
    const id = rel.attrs['Id'] || '';
    const target = rel.attrs['Target'] || '';
    if (id && target) {
      map.set(id, target);
    }
  }
  return map;
}

// --- ARCHIVE & FILE ENTRYPOINTS ---

function findZipEntryCaseInsensitive(zip: JSZip, suffixPath: string): JSZip.JSZipObject | null {
  const target = suffixPath.toLowerCase().replace(/^\/+/, '');
  for (const [path, file] of Object.entries(zip.files)) {
    if (file.dir) continue;
    const norm = path.toLowerCase().replace(/\\/g, '/').replace(/^\/+/, '');
    if (norm === target || norm.endsWith(`/${target}`)) {
      return file;
    }
  }
  return null;
}

export async function parseVssxArchiveBuffer(
  buffer: ArrayBuffer | Uint8Array,
  fileName: string,
  options: VssxParseOptions = {}
): Promise<VssxParseResult> {
  const zip = await JSZip.loadAsync(buffer);
  const warnings: string[] = [];
  const skippedMasters: { name: string; reason: string }[] = [];
  const devices: ParsedVssxDevice[] = [];

  const mastersXmlFile = findZipEntryCaseInsensitive(zip, 'visio/masters/masters.xml');
  const relsXmlFile = findZipEntryCaseInsensitive(zip, 'visio/masters/_rels/masters.xml.rels');

  interface MasterJob {
    masterId?: string;
    masterName?: string;
    sourceFile: string;
    zipEntry: JSZip.JSZipObject;
  }

  const jobs: MasterJob[] = [];
  const queuedPaths = new Set<string>();

  if (mastersXmlFile && relsXmlFile) {
    const mastersXml = await mastersXmlFile.async('string');
    const relsXml = await relsXmlFile.async('string');
    const indexEntries = parseMastersIndexXml(mastersXml);
    const relsMap = parseMastersRelsXml(relsXml);

    for (const entry of indexEntries) {
      const target = relsMap.get(entry.relId);
      if (!target) continue;
      const cleanTarget = target.replace(/^\.?\//, '');
      const zipEntry =
        findZipEntryCaseInsensitive(zip, `visio/masters/${cleanTarget}`) ||
        findZipEntryCaseInsensitive(zip, cleanTarget);
      if (zipEntry) {
        queuedPaths.add(zipEntry.name);
        jobs.push({
          masterId: entry.id,
          masterName: entry.name,
          sourceFile: cleanTarget,
          zipEntry,
        });
      }
    }
  }

  // Fallback or supplement: scan any visio/masters/master*.xml not already queued
  const extraMasterFiles = Object.values(zip.files)
    .filter((f) => {
      if (f.dir || queuedPaths.has(f.name)) return false;
      const norm = f.name.toLowerCase().replace(/\\/g, '/');
      return /(?:^|\/)master\d+\.xml$/.test(norm);
    })
    .sort((a, b) => {
      const na = parseInt((a.name.match(/master(\d+)\.xml$/i) || [])[1] || '0', 10);
      const nb = parseInt((b.name.match(/master(\d+)\.xml$/i) || [])[1] || '0', 10);
      return na - nb;
    });

  for (const entry of extraMasterFiles) {
    const baseName = entry.name.split('/').pop() || entry.name;
    jobs.push({
      sourceFile: baseName,
      zipEntry: entry,
    });
  }

  if (jobs.length === 0) {
    throw new Error(
      'No Visio master shapes (visio/masters/master*.xml) were found inside this file. Make sure it is a Visio XML Stencil (.vssx), not legacy binary .vss.'
    );
  }

  for (let idx = 0; idx < jobs.length; idx++) {
    const job = jobs[idx];
    try {
      const xml = await job.zipEntry.async('string');
      const parsed = parseVisioMasterXml(
        xml,
        {
          masterId: job.masterId,
          masterName: job.masterName,
          sourceFile: job.sourceFile,
          index: idx,
        },
        options
      );
      if (parsed) {
        devices.push(parsed);
      } else {
        skippedMasters.push({
          name: job.masterName || job.sourceFile,
          reason: 'Empty or unsupported Visio master XML structure',
        });
      }
    } catch (err) {
      skippedMasters.push({
        name: job.masterName || job.sourceFile,
        reason: err instanceof Error ? err.message : 'Failed to parse XML',
      });
    }
  }

  // Ensure unique parseIds and template IDs inside a single stencil file
  deduplicateBatchTemplateIds(devices);

  return {
    fileName,
    totalMastersFound: jobs.length,
    devices,
    skippedMasters,
    warnings,
  };
}

export async function parseVssxFiles(
  files: File[],
  options: VssxParseOptions = {}
): Promise<VssxParseResult> {
  if (files.length === 0) {
    throw new Error('No files selected.');
  }

  // Handle single or multiple .vssx / .zip archives
  const archiveFiles = files.filter((f) => /\.(?:vssx|vsdx|zip)$/i.test(f.name));
  const xmlFiles = files.filter((f) => /\.xml$/i.test(f.name));

  if (archiveFiles.length === 0 && xmlFiles.length === 0) {
    const first = files[0].name;
    if (/\.vss$/i.test(first)) {
      throw new Error(
        'Legacy binary .vss files are not supported directly. Open the stencil in Visio and Save As "Visio Stencil (*.vssx)" first.'
      );
    }
    throw new Error('Please upload a Visio Stencil (.vssx), a .zip archive, or extracted Visio master*.xml files.');
  }

  const allDevices: ParsedVssxDevice[] = [];
  const allSkipped: { name: string; reason: string }[] = [];
  const allWarnings: string[] = [];
  let totalMastersFound = 0;

  for (const file of archiveFiles) {
    const buffer = await file.arrayBuffer();
    const res = await parseVssxArchiveBuffer(buffer, file.name, options);
    totalMastersFound += res.totalMastersFound;
    allDevices.push(...res.devices);
    allSkipped.push(...res.skippedMasters);
    allWarnings.push(...res.warnings);
  }

  // Handle directly dropped extracted XML files (e.g. master1.xml, master2.xml, optional masters.xml)
  if (xmlFiles.length > 0) {
    let mastersIndex: MasterCatalogEntry[] = [];
    const masterXmlEntries: { file: File; xml: string }[] = [];

    for (const file of xmlFiles) {
      const xml = await file.text();
      if (/<Masters\b/i.test(xml)) {
        mastersIndex = parseMastersIndexXml(xml);
      } else if (/<MasterContents\b/i.test(xml)) {
        masterXmlEntries.push({ file, xml });
      } else {
        allSkipped.push({ name: file.name, reason: 'Not a Visio MasterContents XML file' });
      }
    }

    // Sort master1.xml, master2.xml, ... numerically when present
    masterXmlEntries.sort((a, b) => {
      const na = parseInt((a.file.name.match(/master(\d+)/i) || [])[1] || '0', 10);
      const nb = parseInt((b.file.name.match(/master(\d+)/i) || [])[1] || '0', 10);
      return na - nb;
    });

    for (let idx = 0; idx < masterXmlEntries.length; idx++) {
      const { file, xml } = masterXmlEntries[idx];
      totalMastersFound += 1;
      const numMatch = file.name.match(/master(\d+)/i);
      const relKey = numMatch ? `rId${numMatch[1]}` : '';
      const matchedCatalog = mastersIndex.find((m) => m.relId === relKey);

      const parsed = parseVisioMasterXml(
        xml,
        {
          masterId: matchedCatalog?.id,
          masterName: matchedCatalog?.name,
          sourceFile: file.name,
          index: allDevices.length + idx,
        },
        options
      );
      if (parsed) {
        allDevices.push(parsed);
      } else {
        allSkipped.push({ name: file.name, reason: 'Could not extract device geometry from XML' });
      }
    }
  }

  deduplicateBatchTemplateIds(allDevices);

  const label =
    files.length === 1 ? files[0].name : `${files[0].name} + ${files.length - 1} more`;

  return {
    fileName: label,
    totalMastersFound,
    devices: allDevices,
    skippedMasters: allSkipped,
    warnings: allWarnings,
  };
}

function deduplicateBatchTemplateIds(devices: ParsedVssxDevice[]): void {
  const seenTemplateIds = new Map<string, number>();
  const seenParseIds = new Map<string, number>();
  for (const item of devices) {
    const baseTemplateId = item.template.id;
    const tplCount = seenTemplateIds.get(baseTemplateId) || 0;
    if (tplCount > 0) {
      item.template.id = `${baseTemplateId}-${tplCount + 1}`;
    }
    seenTemplateIds.set(baseTemplateId, tplCount + 1);

    const baseParseId = item.parseId;
    const parseCount = seenParseIds.get(baseParseId) || 0;
    if (parseCount > 0) {
      item.parseId = `${baseParseId}::${parseCount + 1}`;
    }
    seenParseIds.set(baseParseId, parseCount + 1);
  }
}

// --- DUPLICATE DETECTION AGAINST EXISTING SCHEMAV LIBRARIES ---

function normalizeMatchKey(val?: string): string {
  return (val || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

export function findExistingTemplateDuplicate(
  candidate: DeviceTemplate,
  customTemplates: DeviceTemplate[],
  standardTemplates: DeviceTemplate[]
): ExistingDuplicateMatch | null {
  const candMake = normalizeMatchKey(candidate.manufacturer);
  const candPart = normalizeMatchKey(candidate.modelNumber);
  const candModel = normalizeMatchKey(candidate.model);

  const checkList = (
    list: DeviceTemplate[],
    source: 'custom' | 'standard'
  ): ExistingDuplicateMatch | null => {
    for (const existing of list) {
      const exMake = normalizeMatchKey(existing.manufacturer);
      const sameMake = !candMake || !exMake || candMake === exMake;
      if (!sameMake) continue;

      const exPart = normalizeMatchKey(existing.modelNumber);
      if (candPart && exPart && candPart === exPart) {
        return { template: existing, source, matchReason: 'part-number' };
      }

      const exModel = normalizeMatchKey(existing.model);
      if (candModel && exModel && candModel === exModel) {
        return { template: existing, source, matchReason: 'model-name' };
      }
    }
    return null;
  };

  return (
    checkList(customTemplates, 'custom') || checkList(standardTemplates, 'standard')
  );
}
