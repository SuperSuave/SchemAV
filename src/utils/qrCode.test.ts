import test from 'node:test';
import assert from 'node:assert/strict';
import {
  QR_MAX_BYTES,
  decodeFormatBits,
  encodeQr,
  qrToSvgPath,
  qrToSvgString,
  readFormatBits,
} from './qrCode';

test('encodeQr builds a valid QR matrix with finder patterns and format bits', () => {
  const qr = encodeQr('https://example.com/schemav?field=1&p=proj-1&s=sheet-1&c=cable-1');
  assert.ok(qr.version >= 1 && qr.version <= 10);
  assert.equal(qr.size, qr.version * 4 + 17);
  assert.equal(qr.modules.length, qr.size);
  assert.equal(qr.modules[0].length, qr.size);

  // Top-left finder center is dark and its inner ring is light.
  assert.equal(qr.modules[3][3], true);
  assert.equal(qr.modules[3][1], false);
  assert.equal(qr.modules[0][0], true);
  assert.equal(qr.modules[7][7], false);
  // Bottom-left fixed dark module
  assert.equal(qr.modules[qr.size - 8][8], true);
  // Timing pattern alternates on row 6 between finders
  assert.equal(qr.modules[6][8], true);
  assert.equal(qr.modules[6][9], false);

  const decoded = decodeFormatBits(readFormatBits(qr));
  assert.equal(decoded.eccFormat, 0b00, 'ECC level M indicator');
  assert.equal(decoded.mask, qr.mask);

  const secondCopy = (() => {
    const get = (x: number, y: number) => (qr.modules[y][x] ? 1 : 0);
    let bits = 0;
    for (let i = 0; i < 8; i += 1) if (get(qr.size - 1 - i, 8)) bits |= 1 << i;
    for (let i = 8; i < 15; i += 1) if (get(8, qr.size - 15 + i)) bits |= 1 << i;
    return bits;
  })();
  assert.equal(secondCopy, readFormatBits(qr));
});

test('encodeQr is deterministic, increases version with length, and rejects oversized content', () => {
  const short = encodeQr('HELLO');
  const again = encodeQr('HELLO');
  assert.deepEqual(short, again);
  assert.equal(short.version, 1);

  const medium = encodeQr('A'.repeat(60));
  assert.ok(medium.version >= 4);
  assert.ok(medium.version <= 10);

  const long = encodeQr('B'.repeat(QR_MAX_BYTES));
  assert.equal(long.version, 10);

  assert.throws(() => encodeQr('C'.repeat(QR_MAX_BYTES + 1)), /too long/i);
  assert.throws(() => encodeQr(''), /empty/i);
});

test('encodeQr handles multi-byte UTF-8 links', () => {
  const qr = encodeQr('https://example.com/?field=1&t=Résumé-Ø');
  assert.ok(qr.size >= 21);
  assert.ok(qr.modules.some((row) => row.some(Boolean)));
});

test('qrToSvgPath and qrToSvgString render quiet-zone SVG output', () => {
  const qr = encodeQr('SCHEMAV-QR-TEST');
  const path = qrToSvgPath(qr, 4);
  const darkCount = qr.modules.flat().filter(Boolean).length;
  assert.equal((path.match(/M/g) || []).length, darkCount);
  assert.ok(path.startsWith('M4 4') || /^M\d+ \d+/.test(path));

  const svg = qrToSvgString(qr, { size: 128 });
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.match(svg, /width="128"/);
  assert.ok(svg.includes(`viewBox="0 0 ${qr.size + 8} ${qr.size + 8}"`));
});
