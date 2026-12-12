import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import zlib from 'node:zlib';

// Pure-Node anti-aliased rasterizer matching public/logo.svg (32x32 viewBox):
// - Rounded square background: rect(0,0,32,32, rx=7) fill #0F172A
// - Signal trace polyline: (21,8)->(11,8)->(9,10)->(9,14)->(11,16)->(21,16)->(23,18)->(23,22)->(21,24)->(11,24), stroke #0284C7, width 2
// - Two terminal port circles: (23,8) and (9,24), r=2, fill #0F172A, stroke #00E5FF, width 2

const BG = [0x0f, 0x17, 0x2a];
const TRACE = [0x02, 0x84, 0xc7];
const PORT = [0x00, 0xe5, 0xff];

const SEGMENTS = [
  [21, 8, 11, 8],
  [11, 8, 9, 10],
  [9, 10, 9, 14],
  [9, 14, 11, 16],
  [11, 16, 21, 16],
  [21, 16, 23, 18],
  [23, 18, 23, 22],
  [23, 22, 21, 24],
  [21, 24, 11, 24],
];

const PORTS = [
  [23, 8],
  [9, 24],
];

function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function roundedRectSdf(px, py, cx, cy, halfW, halfH, radius) {
  const qx = Math.abs(px - cx) - (halfW - radius);
  const qy = Math.abs(py - cy) - (halfH - radius);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - radius;
}

function blend(dst, src, alpha) {
  const a = Math.max(0, Math.min(1, alpha));
  return [
    dst[0] * (1 - a) + src[0] * a,
    dst[1] * (1 - a) + src[1] * a,
    dst[2] * (1 - a) + src[2] * a,
  ];
}

function sampleLogo(x, y, options = {}) {
  const { roundMask = false, paddingRatio = 0, fullBleed = false } = options;
  // Map [0..1] into SVG [0..32] coordinates with optional safe padding (e.g. Android adaptive foreground)
  const scale = 1 - paddingRatio * 2;
  const u = ((x - paddingRatio) / scale) * 32;
  const v = ((y - paddingRatio) / scale) * 32;

  const aa = 0.25;
  let alpha = 0;
  let rgb = [...BG];

  if (fullBleed) {
    alpha = 1;
  } else if (roundMask) {
    const d = Math.hypot(x - 0.5, y - 0.5) - 0.5;
    alpha = Math.max(0, Math.min(1, 0.5 - d * 64));
  } else {
    const dRect = roundedRectSdf(u, v, 16, 16, 16, 16, 7);
    alpha = Math.max(0, Math.min(1, 0.5 - dRect / aa));
  }

  if (alpha <= 0) {
    return [0, 0, 0, 0];
  }

  // Signal trace (stroke-width 2 -> half-width 1.0)
  let minSegDist = Infinity;
  for (const [x1, y1, x2, y2] of SEGMENTS) {
    const d = distToSegment(u, v, x1, y1, x2, y2);
    if (d < minSegDist) minSegDist = d;
  }
  const traceCov = Math.max(0, Math.min(1, 0.5 - (minSegDist - 1.0) / aa));
  if (traceCov > 0) {
    rgb = blend(rgb, TRACE, traceCov);
  }

  // Terminal ports (r=2, stroke-width=2 -> inner fill r=1.0, outer stroke r=3.0)
  for (const [cx, cy] of PORTS) {
    const d = Math.hypot(u - cx, v - cy);
    const outerCov = Math.max(0, Math.min(1, 0.5 - (d - 3.0) / aa));
    if (outerCov > 0) {
      rgb = blend(rgb, PORT, outerCov);
    }
    const innerCov = Math.max(0, Math.min(1, 0.5 - (d - 1.15) / aa));
    if (innerCov > 0) {
      rgb = blend(rgb, BG, innerCov);
    }
  }

  return [
    Math.round(rgb[0]),
    Math.round(rgb[1]),
    Math.round(rgb[2]),
    Math.round(alpha * 255),
  ];
}

export function renderLogoPng(size, options = {}) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const sub = size <= 64 ? 4 : 2;
  const invSubSq = 1 / (sub * sub);

  for (let py = 0; py < size; py++) {
    const rowStart = py * (size * 4 + 1);
    raw[rowStart] = 0; // PNG filter type 0 (None)
    for (let px = 0; px < size; px++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < sub; sy++) {
        for (let sx = 0; sx < sub; sx++) {
          const nx = (px + (sx + 0.5) / sub) / size;
          const ny = (py + (sy + 0.5) / sub) / size;
          const [sr, sg, sb, sa] = sampleLogo(nx, ny, options);
          r += sr * sa;
          g += sg * sa;
          b += sb * sa;
          a += sa;
        }
      }
      const outAlpha = a * invSubSq;
      const offset = rowStart + 1 + px * 4;
      if (a > 0) {
        raw[offset] = Math.round(r / a);
        raw[offset + 1] = Math.round(g / a);
        raw[offset + 2] = Math.round(b / a);
        raw[offset + 3] = Math.round(outAlpha);
      }
    }
  }

  return encodePng(size, size, raw);
}

const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rawScanlines) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = zlib.deflateSync(rawScanlines, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

export function encodeIcoFromPngs(entries) {
  // ICONDIR header (6 bytes) + N * ICONDIRENTRY (16 bytes) + PNG payloads
  const count = entries.length;
  const header = Buffer.alloc(6 + count * 16);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: 1 = ICO
  header.writeUInt16LE(count, 4);

  let offset = header.length;
  for (let i = 0; i < count; i++) {
    const { size, png } = entries[i];
    const base = 6 + i * 16;
    header[base] = size >= 256 ? 0 : size;
    header[base + 1] = size >= 256 ? 0 : size;
    header[base + 2] = 0; // color palette
    header[base + 3] = 0; // reserved
    header.writeUInt16LE(1, base + 4); // color planes
    header.writeUInt16LE(32, base + 6); // bits per pixel
    header.writeUInt32LE(png.length, base + 8);
    header.writeUInt32LE(offset, base + 12);
    offset += png.length;
  }

  return Buffer.concat([header, ...entries.map((e) => e.png)]);
}

function main() {
  const outDir = path.resolve(process.cwd(), 'electron', 'assets');
  fs.mkdirSync(outDir, { recursive: true });

  const png512 = renderLogoPng(512);
  fs.writeFileSync(path.join(outDir, 'icon.png'), png512);

  const icoSizes = [16, 24, 32, 48, 64, 128, 256];
  const icoEntries = icoSizes.map((size) => ({
    size,
    png: renderLogoPng(size),
  }));
  const icoBuffer = encodeIcoFromPngs(icoEntries);
  fs.writeFileSync(path.join(outDir, 'icon.ico'), icoBuffer);

  console.log(`Generated ${path.relative(process.cwd(), path.join(outDir, 'icon.png'))} (512x512)`);
  console.log(`Generated ${path.relative(process.cwd(), path.join(outDir, 'icon.ico'))} (${icoSizes.join(', ')}px)`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main();
}
