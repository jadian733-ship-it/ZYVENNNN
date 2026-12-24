import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const SIZE = 512;
const outDir = path.resolve(process.cwd(), 'build');
fs.mkdirSync(outDir, { recursive: true });

const raw = Buffer.alloc((SIZE * 4 + 1) * SIZE);

function roundedRectDist(x, y, cx, cy, halfW, halfH, r) {
  const dx = Math.max(Math.abs(x - cx) - halfW + r, 0);
  const dy = Math.max(Math.abs(y - cy) - halfH + r, 0);
  return Math.hypot(dx, dy) - r;
}

function clamp01(v) {
  return Math.max(0, Math.min(1, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

for (let y = 0; y < SIZE; y++) {
  const rowOffset = y * (SIZE * 4 + 1);
  raw[rowOffset] = 0;

  for (let x = 0; x < SIZE; x++) {
    const px = rowOffset + 1 + x * 4;
    const cx = SIZE / 2;
    const cy = SIZE / 2;
    const bgDist = roundedRectDist(x, y, cx, cy, 232, 232, 108);
    const bgAlpha = clamp01(1 - (bgDist + 0.5));

    if (bgAlpha <= 0) {
      raw[px] = 0;
      raw[px + 1] = 0;
      raw[px + 2] = 0;
      raw[px + 3] = 0;
      continue;
    }

    const gy = y / SIZE;
    let r = lerp(0x2d, 0x18, gy);
    let g = lerp(0x2a, 0x17, gy);
    let b = lerp(0x26, 0x15, gy);

    const rimDist = Math.abs(bgDist + 10);
    const rim = clamp01(1 - rimDist / 3.5) * 0.14;
    r = lerp(r, 0xf2, rim);
    g = lerp(g, 0xee, rim);
    b = lerp(b, 0xe6, rim);

    const radial = Math.hypot(x - cx, y - cy) / 210;
    const glow = Math.pow(clamp01(1 - radial), 2.2) * 0.28;
    r = lerp(r, 0xd9, glow);
    g = lerp(g, 0x77, glow);
    b = lerp(b, 0x57, glow);

    const sx = Math.abs(x - cx) / 138;
    const sy = Math.abs(y - cy) / 138;
    const sparkField = Math.pow(sx, 0.56) + Math.pow(sy, 0.56);
    const sparkAlpha = clamp01((1.0 - sparkField) * 28);

    const coreDist = Math.hypot(x - cx, y - cy) / 28;
    const coreGlow = Math.pow(clamp01(1 - coreDist), 1.6) * 0.45;

    if (sparkAlpha > 0) {
      const sr = lerp(0xd9, 0xf2, coreGlow + (1 - gy) * 0.12);
      const sg = lerp(0x77, 0xb2, coreGlow + (1 - gy) * 0.12);
      const sb = lerp(0x57, 0x90, coreGlow + (1 - gy) * 0.12);
      r = lerp(r, sr, sparkAlpha);
      g = lerp(g, sg, sparkAlpha);
      b = lerp(b, sb, sparkAlpha);
    }

    raw[px] = Math.round(Math.max(0, Math.min(255, r)));
    raw[px + 1] = Math.round(Math.max(0, Math.min(255, g)));
    raw[px + 2] = Math.round(Math.max(0, Math.min(255, b)));
    raw[px + 3] = Math.round(bgAlpha * 255);
  }
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const t = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.concat([t, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(crcBuf), 0);
  return Buffer.concat([len, t, data, crc]);
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(SIZE, 0);
ihdr.writeUInt32BE(SIZE, 4);
ihdr[8] = 8;
ihdr[9] = 6;
ihdr[10] = 0;
ihdr[11] = 0;
ihdr[12] = 0;

const idat = zlib.deflateSync(raw, { level: 9 });
const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const png = Buffer.concat([signature, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))]);

const target = path.join(outDir, 'icon.png');
fs.writeFileSync(target, png);
console.log(`Generated ${target} (${png.length} bytes)`);
