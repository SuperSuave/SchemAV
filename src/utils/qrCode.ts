/**
 * Minimal in-house QR Code encoder (byte mode, ECC level M, versions 1-10).
 * Supports up to 213 UTF-8 bytes, enough for field deep links. No external
 * dependency is required, so QR labels work fully offline.
 */

export interface QrMatrix {
  version: number;
  size: number;
  mask: number;
  modules: boolean[][];
}

interface QrBlockGroup {
  count: number;
  dataCodewords: number;
}

interface QrVersionSpec {
  version: number;
  size: number;
  dataCodewords: number;
  ecPerBlock: number;
  blocks: QrBlockGroup[];
  alignment: number[];
}

// Reed-Solomon block structures for error correction level M.
const VERSION_SPECS: QrVersionSpec[] = [
  { version: 1, size: 21, dataCodewords: 16, ecPerBlock: 10, blocks: [{ count: 1, dataCodewords: 16 }], alignment: [] },
  { version: 2, size: 25, dataCodewords: 28, ecPerBlock: 16, blocks: [{ count: 1, dataCodewords: 28 }], alignment: [6, 18] },
  { version: 3, size: 29, dataCodewords: 44, ecPerBlock: 26, blocks: [{ count: 1, dataCodewords: 44 }], alignment: [6, 22] },
  { version: 4, size: 33, dataCodewords: 64, ecPerBlock: 18, blocks: [{ count: 2, dataCodewords: 32 }], alignment: [6, 26] },
  { version: 5, size: 37, dataCodewords: 86, ecPerBlock: 24, blocks: [{ count: 2, dataCodewords: 43 }], alignment: [6, 30] },
  { version: 6, size: 41, dataCodewords: 108, ecPerBlock: 16, blocks: [{ count: 4, dataCodewords: 27 }], alignment: [6, 34] },
  { version: 7, size: 45, dataCodewords: 124, ecPerBlock: 18, blocks: [{ count: 4, dataCodewords: 31 }], alignment: [6, 22, 38] },
  {
    version: 8,
    size: 49,
    dataCodewords: 154,
    ecPerBlock: 22,
    blocks: [{ count: 2, dataCodewords: 38 }, { count: 2, dataCodewords: 39 }],
    alignment: [6, 24, 42],
  },
  {
    version: 9,
    size: 53,
    dataCodewords: 182,
    ecPerBlock: 22,
    blocks: [{ count: 3, dataCodewords: 36 }, { count: 2, dataCodewords: 37 }],
    alignment: [6, 26, 46],
  },
  {
    version: 10,
    size: 57,
    dataCodewords: 216,
    ecPerBlock: 26,
    blocks: [{ count: 4, dataCodewords: 43 }, { count: 1, dataCodewords: 44 }],
    alignment: [6, 28, 50],
  },
];

export const QR_MAX_BYTES = 213;

function maxPayloadBytes(spec: QrVersionSpec): number {
  const countBits = spec.version >= 10 ? 16 : 8;
  const dataBits = spec.dataCodewords * 8;
  return Math.floor((dataBits - 4 - countBits - 4) / 8);
}

// --- GF(256) arithmetic for Reed-Solomon ---
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(function initGaloisField() {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMultiply(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPolynomial(degree: number): number[] {
  let poly = [1];
  for (let i = 0; i < degree; i += 1) {
    const next = new Array(poly.length + 1).fill(0);
    const root = GF_EXP[i];
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMultiply(poly[j], root);
    }
    poly = next;
  }
  return poly;
}

function rsRemainder(data: number[], ecCount: number): number[] {
  const generator = rsGeneratorPolynomial(ecCount);
  const remainder = new Array(ecCount).fill(0);
  for (const byte of data) {
    const factor = byte ^ remainder[0];
    remainder.shift();
    remainder.push(0);
    for (let i = 0; i < ecCount; i += 1) {
      remainder[i] ^= gfMultiply(generator[i + 1], factor);
    }
  }
  return remainder;
}

function appendBits(bits: number[], value: number, length: number): void {
  for (let i = length - 1; i >= 0; i -= 1) {
    bits.push((value >>> i) & 1);
  }
}

function buildCodewords(bytes: Uint8Array, spec: QrVersionSpec): number[] {
  const countBits = spec.version >= 10 ? 16 : 8;
  const bits: number[] = [];
  appendBits(bits, 0b0100, 4); // Byte mode
  appendBits(bits, bytes.length, countBits);
  for (const byte of bytes) appendBits(bits, byte, 8);

  const dataCapacityBits = spec.dataCodewords * 8;
  const terminatorLength = Math.min(4, dataCapacityBits - bits.length);
  appendBits(bits, 0, terminatorLength);
  while (bits.length % 8 !== 0) bits.push(0);

  const dataCodewords: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let value = 0;
    for (let j = 0; j < 8; j += 1) value = (value << 1) | bits[i + j];
    dataCodewords.push(value);
  }
  let padToggle = 0;
  while (dataCodewords.length < spec.dataCodewords) {
    dataCodewords.push(padToggle === 0 ? 0xec : 0x11);
    padToggle ^= 1;
  }

  const dataBlocks: number[][] = [];
  const ecBlocks: number[][] = [];
  let offset = 0;
  for (const group of spec.blocks) {
    for (let i = 0; i < group.count; i += 1) {
      const block = dataCodewords.slice(offset, offset + group.dataCodewords);
      offset += group.dataCodewords;
      dataBlocks.push(block);
      ecBlocks.push(rsRemainder(block, spec.ecPerBlock));
    }
  }

  const result: number[] = [];
  const maxBlockLength = Math.max(...dataBlocks.map((block) => block.length));
  for (let i = 0; i < maxBlockLength; i += 1) {
    for (const block of dataBlocks) {
      if (i < block.length) result.push(block[i]);
    }
  }
  for (let i = 0; i < spec.ecPerBlock; i += 1) {
    for (const block of ecBlocks) result.push(block[i]);
  }
  return result;
}

function getFormatBits(mask: number): number {
  // Error correction level M uses format indicator 0b00.
  const data = (0b00 << 3) | mask;
  let remainder = data;
  for (let i = 0; i < 10; i += 1) {
    remainder = (remainder << 1) ^ ((remainder >>> 9) * 0x537);
  }
  return ((data << 10) | remainder) ^ 0x5412;
}

function getVersionBits(version: number): number {
  let remainder = version;
  for (let i = 0; i < 12; i += 1) {
    remainder = (remainder << 1) ^ ((remainder >>> 11) * 0x1f25);
  }
  return (version << 12) | remainder;
}

function maskPredicate(mask: number, x: number, y: number): boolean {
  switch (mask) {
    case 0:
      return (x + y) % 2 === 0;
    case 1:
      return y % 2 === 0;
    case 2:
      return x % 3 === 0;
    case 3:
      return (x + y) % 3 === 0;
    case 4:
      return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0;
    case 5:
      return ((x * y) % 2) + ((x * y) % 3) === 0;
    case 6:
      return ((((x * y) % 2) + ((x * y) % 3)) % 2) === 0;
    default:
      return ((((x + y) % 2) + ((x * y) % 3)) % 2) === 0;
  }
}

class QrBuilder {
  readonly size: number;
  readonly modules: boolean[][];
  readonly isFunction: boolean[][];
  readonly version: number;

  constructor(version: number) {
    this.version = version;
    this.size = version * 4 + 17;
    this.modules = Array.from({ length: this.size }, () => new Array<boolean>(this.size).fill(false));
    this.isFunction = Array.from({ length: this.size }, () => new Array<boolean>(this.size).fill(false));
  }

  setFunction(x: number, y: number, dark: boolean): void {
    if (x < 0 || y < 0 || x >= this.size || y >= this.size) return;
    this.modules[y][x] = dark;
    this.isFunction[y][x] = true;
  }

  drawFinder(centerX: number, centerY: number): void {
    for (let dy = -4; dy <= 4; dy += 1) {
      for (let dx = -4; dx <= 4; dx += 1) {
        const dist = Math.max(Math.abs(dx), Math.abs(dy));
        this.setFunction(centerX + dx, centerY + dy, dist !== 2 && dist !== 4);
      }
    }
  }

  drawAlignment(centerX: number, centerY: number): void {
    for (let dy = -2; dy <= 2; dy += 1) {
      for (let dx = -2; dx <= 2; dx += 1) {
        this.setFunction(
          centerX + dx,
          centerY + dy,
          Math.max(Math.abs(dx), Math.abs(dy)) !== 1
        );
      }
    }
  }

  drawFunctionPatterns(spec: QrVersionSpec): void {
    for (let i = 0; i < this.size; i += 1) {
      this.setFunction(6, i, i % 2 === 0);
      this.setFunction(i, 6, i % 2 === 0);
    }
    this.drawFinder(3, 3);
    this.drawFinder(this.size - 4, 3);
    this.drawFinder(3, this.size - 4);

    const positions = spec.alignment;
    for (let i = 0; i < positions.length; i += 1) {
      for (let j = 0; j < positions.length; j += 1) {
        const isCorner =
          (i === 0 && j === 0) ||
          (i === 0 && j === positions.length - 1) ||
          (i === positions.length - 1 && j === 0);
        if (!isCorner) this.drawAlignment(positions[i], positions[j]);
      }
    }
    this.drawFormatBits(0);
    this.drawVersionBits();
  }

  drawFormatBits(mask: number): void {
    const bits = getFormatBits(mask);
    const bit = (i: number) => ((bits >>> i) & 1) !== 0;
    for (let i = 0; i <= 5; i += 1) this.setFunction(8, i, bit(i));
    this.setFunction(8, 7, bit(6));
    this.setFunction(8, 8, bit(7));
    this.setFunction(7, 8, bit(8));
    for (let i = 9; i < 15; i += 1) this.setFunction(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i += 1) this.setFunction(this.size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i += 1) this.setFunction(8, this.size - 15 + i, bit(i));
    this.setFunction(8, this.size - 8, true); // Fixed dark module
  }

  drawVersionBits(): void {
    if (this.version < 7) return;
    const bits = getVersionBits(this.version);
    for (let i = 0; i < 18; i += 1) {
      const dark = ((bits >>> i) & 1) !== 0;
      const a = this.size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      this.setFunction(a, b, dark);
      this.setFunction(b, a, dark);
    }
  }

  drawCodewords(codewords: number[]): void {
    let bitIndex = 0;
    const totalBits = codewords.length * 8;
    for (let right = this.size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let vert = 0; vert < this.size; vert += 1) {
        for (let j = 0; j < 2; j += 1) {
          const x = right - j;
          const upward = ((right + 1) & 2) === 0;
          const y = upward ? this.size - 1 - vert : vert;
          if (!this.isFunction[y][x] && bitIndex < totalBits) {
            this.modules[y][x] = ((codewords[bitIndex >>> 3] >>> (7 - (bitIndex & 7))) & 1) !== 0;
            bitIndex += 1;
          }
        }
      }
    }
  }

  applyMask(mask: number): void {
    for (let y = 0; y < this.size; y += 1) {
      for (let x = 0; x < this.size; x += 1) {
        if (!this.isFunction[y][x] && maskPredicate(mask, x, y)) {
          this.modules[y][x] = !this.modules[y][x];
        }
      }
    }
  }
}

function penaltyScore(modules: boolean[][]): number {
  const size = modules.length;
  let penalty = 0;

  // Rule 1: runs of 5+ identical modules in rows and columns.
  const scoreLine = (getter: (i: number) => boolean) => {
    let runColor = getter(0);
    let runLength = 1;
    for (let i = 1; i < size; i += 1) {
      const color = getter(i);
      if (color === runColor) {
        runLength += 1;
        if (runLength === 5) penalty += 3;
        else if (runLength > 5) penalty += 1;
      } else {
        runColor = color;
        runLength = 1;
      }
    }
  };
  for (let y = 0; y < size; y += 1) scoreLine((x) => modules[y][x]);
  for (let x = 0; x < size; x += 1) scoreLine((y) => modules[y][x]);

  // Rule 2: 2x2 blocks of the same color.
  for (let y = 0; y < size - 1; y += 1) {
    for (let x = 0; x < size - 1; x += 1) {
      const color = modules[y][x];
      if (
        color === modules[y][x + 1] &&
        color === modules[y + 1][x] &&
        color === modules[y + 1][x + 1]
      ) {
        penalty += 3;
      }
    }
  }

  // Rule 3: finder-like 1:1:3:1:1 patterns with 4 light modules on either side.
  const patternA = [true, false, true, true, true, false, true, false, false, false, false];
  const patternB = [false, false, false, false, true, false, true, true, true, false, true];
  const matchesPattern = (getter: (i: number) => boolean, start: number, pattern: boolean[]) => {
    for (let k = 0; k < pattern.length; k += 1) {
      if (getter(start + k) !== pattern[k]) return false;
    }
    return true;
  };
  for (let y = 0; y < size; y += 1) {
    const getter = (x: number) => modules[y][x];
    for (let x = 0; x <= size - 11; x += 1) {
      if (matchesPattern(getter, x, patternA)) penalty += 40;
      if (matchesPattern(getter, x, patternB)) penalty += 40;
    }
  }
  for (let x = 0; x < size; x += 1) {
    const getter = (y: number) => modules[y][x];
    for (let y = 0; y <= size - 11; y += 1) {
      if (matchesPattern(getter, y, patternA)) penalty += 40;
      if (matchesPattern(getter, y, patternB)) penalty += 40;
    }
  }

  // Rule 4: balance of dark and light modules.
  let darkCount = 0;
  for (const row of modules) {
    for (const cell of row) if (cell) darkCount += 1;
  }
  const total = size * size;
  const percent = (darkCount * 100) / total;
  const k = Math.floor(Math.abs(percent - 50) / 5);
  penalty += k * 10;

  return penalty;
}

function cloneModules(modules: boolean[][]): boolean[][] {
  return modules.map((row) => row.slice());
}

export function encodeQr(text: string): QrMatrix {
  if (typeof text !== 'string' || text.length === 0) {
    throw new Error('QR content cannot be empty.');
  }
  const bytes = new TextEncoder().encode(text);
  const spec = VERSION_SPECS.find((candidate) => bytes.length <= maxPayloadBytes(candidate));
  if (!spec) {
    throw new Error(
      `Content is too long for a QR label (${bytes.length} bytes; maximum ${QR_MAX_BYTES}).`
    );
  }

  const codewords = buildCodewords(bytes, spec);
  const builder = new QrBuilder(spec.version);
  builder.drawFunctionPatterns(spec);
  builder.drawCodewords(codewords);

  let bestMask = 0;
  let bestPenalty = Infinity;
  let bestModules: boolean[][] | null = null;
  for (let mask = 0; mask < 8; mask += 1) {
    const candidate = new QrBuilder(spec.version);
    candidate.modules.splice(0, candidate.modules.length, ...cloneModules(builder.modules));
    candidate.isFunction.splice(0, candidate.isFunction.length, ...cloneModules(builder.isFunction));
    candidate.applyMask(mask);
    candidate.drawFormatBits(mask);
    const penalty = penaltyScore(candidate.modules);
    if (penalty < bestPenalty) {
      bestPenalty = penalty;
      bestMask = mask;
      bestModules = candidate.modules;
    }
  }

  return {
    version: spec.version,
    size: spec.size,
    mask: bestMask,
    modules: bestModules || builder.modules,
  };
}

/** Returns SVG path data (1x1 squares) for the QR matrix, including a quiet zone. */
export function qrToSvgPath(qr: QrMatrix, quietZone = 4): string {
  const parts: string[] = [];
  for (let y = 0; y < qr.size; y += 1) {
    for (let x = 0; x < qr.size; x += 1) {
      if (qr.modules[y][x]) {
        parts.push(`M${x + quietZone} ${y + quietZone}h1v1h-1z`);
      }
    }
  }
  return parts.join('');
}

/** Returns a complete standalone SVG string for previews and printing. */
export function qrToSvgString(qr: QrMatrix, options: { quietZone?: number; dark?: string; light?: string; size?: number } = {}): string {
  const quietZone = options.quietZone ?? 4;
  const dark = options.dark ?? '#000000';
  const light = options.light ?? '#ffffff';
  const dimension = qr.size + quietZone * 2;
  const pixelSize = options.size ?? 256;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dimension} ${dimension}" width="${pixelSize}" height="${pixelSize}" shape-rendering="crispEdges"><rect width="${dimension}" height="${dimension}" fill="${light}"/><path d="${qrToSvgPath(qr, quietZone)}" fill="${dark}"/></svg>`;
}

/** Reads back the 15 format bits from the top-left copy for validation/tests. */
export function readFormatBits(qr: QrMatrix): number {
  const get = (x: number, y: number) => (qr.modules[y]?.[x] ? 1 : 0);
  let bits = 0;
  const set = (i: number, value: number) => {
    if (value) bits |= 1 << i;
  };
  for (let i = 0; i <= 5; i += 1) set(i, get(8, i));
  set(6, get(8, 7));
  set(7, get(8, 8));
  set(8, get(7, 8));
  for (let i = 9; i < 15; i += 1) set(i, get(14 - i, 8));
  return bits;
}

/** Decodes the 5 data bits (EC level + mask) from a raw 15-bit format value. */
export function decodeFormatBits(rawBits: number): { eccFormat: number; mask: number } {
  const unmasked = rawBits ^ 0x5412;
  return {
    eccFormat: (unmasked >>> 13) & 0b11,
    mask: (unmasked >>> 10) & 0b111,
  };
}
