"use strict";

/**
 * Dev-only icon generator (NOT part of the shipped extension).
 * Emits icons/icon-16/48/128.png — a teal rounded square with a dark "T"
 * monogram — using only Node built-ins (zlib), so there is no image
 * dependency to install. Re-run: `node scripts/make-icons.js`.
 */
const zlib = require("node:zlib");
const fs = require("node:fs");
const path = require("node:path");

const TEAL = [0x5e, 0xea, 0xd4, 0xff];
const INK = [0x04, 0x12, 0x0f, 0xff];
const CLEAR = [0, 0, 0, 0];

function crc32(buf) {
  let c = ~0;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (~c) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function encodePng(size, pixels /* Uint8Array RGBA, size*size*4 */) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  // 10,11,12 = compression/filter/interlace = 0
  const stride = size * 4;
  const raw = Buffer.alloc((stride + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (stride + 1)] = 0; // filter: none
    pixels.subarray(y * stride, y * stride + stride).forEach((b, i) => {
      raw[y * (stride + 1) + 1 + i] = b;
    });
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    sig,
    chunk("IHDR", ihdr),
    chunk("IDAT", idat),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function roundedInside(x, y, size, r) {
  // true if (x,y) is inside a rounded square filling the canvas with corner r
  const nearL = x < r, nearR = x >= size - r, nearT = y < r, nearB = y >= size - r;
  if (nearL && nearT) return (x - r) ** 2 + (y - r) ** 2 <= r * r;
  if (nearR && nearT) return (x - (size - 1 - r)) ** 2 + (y - r) ** 2 <= r * r;
  if (nearL && nearB) return (x - r) ** 2 + (y - (size - 1 - r)) ** 2 <= r * r;
  if (nearR && nearB) return (x - (size - 1 - r)) ** 2 + (y - (size - 1 - r)) ** 2 <= r * r;
  return true;
}

function drawIcon(size) {
  const px = new Uint8Array(size * size * 4);
  const r = Math.round(size * 0.22);
  const barW = Math.max(2, Math.round(size * 0.16));
  const pad = Math.round(size * 0.26);
  const topPad = Math.round(size * 0.28);
  const topBarBottom = topPad + barW;
  const stemL = Math.round(size / 2 - barW / 2);
  const stemR = stemL + barW;
  const bottom = size - pad;

  const set = (x, y, c) => {
    const i = (y * size + x) * 4;
    px[i] = c[0]; px[i + 1] = c[1]; px[i + 2] = c[2]; px[i + 3] = c[3];
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!roundedInside(x, y, size, r)) {
        set(x, y, CLEAR);
        continue;
      }
      const inTopBar = y >= topPad && y < topBarBottom && x >= pad && x < size - pad;
      const inStem = x >= stemL && x < stemR && y >= topPad && y < bottom;
      set(x, y, inTopBar || inStem ? INK : TEAL);
    }
  }
  return px;
}

const outDir = path.join(__dirname, "..", "icons");
fs.mkdirSync(outDir, { recursive: true });
for (const size of [16, 48, 128]) {
  const png = encodePng(size, drawIcon(size));
  fs.writeFileSync(path.join(outDir, `icon-${size}.png`), png);
  console.log(`wrote icons/icon-${size}.png (${png.length} bytes)`);
}
