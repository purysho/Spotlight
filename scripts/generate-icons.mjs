#!/usr/bin/env node
// Generate deterministic PNG icons (PWA 192/512 and electron-builder build/icon.png)
// from the same geometry as public/icons/icon.svg. Pure Node: no browser or native image library.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NAVY = [0x18, 0x28, 0x3d];
const AMBER = [0xf4, 0xc6, 0x5d];
const CREAM = [0xfa, 0xf7, 0xef];
const TEAL = [0x24, 0x7d, 0x78];

function mix(base, top, alpha) {
  return [0, 1, 2].map((i) => Math.round(base[i] * (1 - alpha) + top[i] * alpha));
}

function insideTriangle(px, py, a, b, c) {
  const d1 = (px - b[0]) * (a[1] - b[1]) - (a[0] - b[0]) * (py - b[1]);
  const d2 = (px - c[0]) * (b[1] - c[1]) - (b[0] - c[0]) * (py - c[1]);
  const d3 = (px - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (py - a[1]);
  const neg = d1 < 0 || d2 < 0 || d3 < 0;
  const pos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(neg && pos);
}

function insideRoundedRect(px, py, size, radius) {
  const cx = Math.min(Math.max(px, radius), size - radius);
  const cy = Math.min(Math.max(py, radius), size - radius);
  const dx = px - cx;
  const dy = py - cy;
  return dx * dx + dy * dy <= radius * radius;
}

/** Colour at a point on the 512-unit design grid. Returns [r,g,b,a] with alpha 0..1. */
function sample(x, y) {
  const u = (x / 512) * 512;
  const v = (y / 512) * 512;
  if (!insideRoundedRect(u, v, 512, 112)) return [0, 0, 0, 0];
  let color = NAVY;
  if (insideTriangle(u, v, [256, 70], [368, 302], [144, 302])) {
    color = AMBER;
    if (insideTriangle(u, v, [256, 132], [326, 302], [186, 302])) color = mix(AMBER, CREAM, 0.75);
  }
  const ex = (u - 256) / 150;
  const ey = (v - 366) / 62;
  const ed = ex * ex + ey * ey;
  if (ed <= 1) color = TEAL;
  if (ed <= 1 && Math.abs(Math.sqrt(ed) - 1) < 0.07) color = mix(color, CREAM, 0.55);
  const ix = (u - 256) / 70;
  const iy = (v - 366) / 28;
  if (ix * ix + iy * iy <= 1) color = AMBER;
  return [color[0], color[1], color[2], 1];
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const name = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([name, data])), 0);
  return Buffer.concat([length, name, data, crc]);
}

function encodePng(size, pixels) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const stride = size * 4;
  const raw = Buffer.alloc((stride + 1) * size);
  for (let y = 0; y < size; y += 1) {
    raw[y * (stride + 1)] = 0; // filter: none
    pixels.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  return Buffer.concat([
    signature,
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function render(size) {
  const pixels = Buffer.alloc(size * size * 4);
  const SS = 3; // 3x3 supersampling for smooth edges
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < SS; sy += 1) {
        for (let sx = 0; sx < SS; sx += 1) {
          const s = sample((x + (sx + 0.5) / SS) * (512 / size), (y + (sy + 0.5) / SS) * (512 / size));
          r += s[0] * s[3];
          g += s[1] * s[3];
          b += s[2] * s[3];
          a += s[3];
        }
      }
      const offset = (y * size + x) * 4;
      const cover = a / (SS * SS);
      if (a > 0) {
        pixels[offset] = Math.round(r / a);
        pixels[offset + 1] = Math.round(g / a);
        pixels[offset + 2] = Math.round(b / a);
      }
      pixels[offset + 3] = Math.round(cover * 255);
    }
  }
  return encodePng(size, pixels);
}

await mkdir(path.join(root, 'public/icons'), { recursive: true });
await mkdir(path.join(root, 'build'), { recursive: true });
await writeFile(path.join(root, 'public/icons/icon-192.png'), render(192));
await writeFile(path.join(root, 'public/icons/icon-512.png'), render(512));
await writeFile(path.join(root, 'build/icon.png'), render(512));
console.log('Generated public/icons/icon-192.png, public/icons/icon-512.png and build/icon.png');
