/*
 * Generates every PWA icon locally (no dependencies, no network).
 *
 *   node frontend/scripts/gen-icons.mjs
 *
 * Output: frontend/public/icons/{icon-192,icon-512,maskable-512,apple-touch-icon}.png
 *
 * The artwork is a clapperboard + play mark on the app's dark cinema
 * background, drawn with signed distance fields and3x supersampling so the
 * edges stay crisp at every size. Re-run it only if the branding changes.
 */
import zlib from 'node:zlib';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'icons');
const SS = 3; // supersampling factor

// ---------------------------------------------------------------- palette
const BG_TOP = [21, 22, 29];
const BG_BOTTOM = [10, 11, 14];
const ROSE = [244, 63, 94];
const VIOLET = [139, 92, 246];
const BOARD_TOP = [26, 28, 37];
const BOARD_BOTTOM = [14, 15, 20];
const ARM_DARK = [16, 17, 22];
const WHITE = [255, 255, 255];

const clamp = (x, lo = 0, hi = 1) => (x < lo ? lo : x > hi ? hi : x);
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const smoothstep = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};
const over = (dst, src, alpha) => [
  dst[0] + (src[0] - dst[0]) * alpha,
  dst[1] + (src[1] - dst[1]) * alpha,
  dst[2] + (src[2] - dst[2]) * alpha,
];

// ------------------------------------------------------- distance fields
function sdRoundRect(px, py, cx, cy, hw, hh, r) {
  const qx = Math.abs(px - cx) - (hw - r);
  const qy = Math.abs(py - cy) - (hh - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

// Signed distance to a right-pointing triangle given its three vertices.
// A convex polygon is the intersection of half-planes, so the min of the
// exact half-plane distances IS the signed distance (negative inside) — good
// enough for anti-aliasing at ~1px.
function sdTriangle(px, py, apexX, apexY, topX, topY, botX, botY) {
  const pts = [
    [apexX, apexY],
    [topX, topY],
    [botX, botY],
  ];
  let minD = Infinity;
  let maxD = -Infinity;
  for (let i = 0; i < 3; i++) {
    const [ax, ay] = pts[i];
    const [bx, by] = pts[(i + 1) % 3];
    const ex = bx - ax;
    const ey = by - ay;
    const len = Math.hypot(ex, ey) || 1;
    const d = (ex * (py - ay) - ey * (px - ax)) / len;
    if (d < minD) minD = d;
    if (d > maxD) maxD = d;
  }
  // Pick the sign convention that is positive inside (test at the centroid).
  const cx = (apexX + topX + botX) / 3;
  const cy = (apexY + topY + botY) / 3;
  let inside = 0;
  for (let i = 0; i < 3; i++) {
    const [ax, ay] = pts[i];
    const [bx, by] = pts[(i + 1) % 3];
    const ex = bx - ax;
    const ey = by - ay;
    const len = Math.hypot(ex, ey) || 1;
    inside = Math.min(inside, (ex * (cy - ay) - ey * (cx - ax)) / len);
  }
  return inside > 0 ? -minD : maxD;
}

// ---------------------------------------------------------------- drawing
// Everything is expressed in unit coordinates of the finished icon.
function paint(u, v, { scale, radius }) {
  // background: vertical gradient inside a rounded square
  let col = mix(BG_TOP, BG_BOTTOM, clamp(v * 1.1));
  const bgSd = radius > 0 ? sdRoundRect(u, v, 0.5, 0.5, 0.5, 0.5, radius) : -1;
  const bgCover = radius > 0 ? smoothstep(0.004, -0.004, bgSd) : 1;

  // soft rose glow behind the mark
  const gd = Math.hypot(u - 0.5, (v - 0.46) * 1.15);
  col = over(col, ROSE, 0.18 * smoothstep(0.6, 0.05, gd));

  // ---- mark, scaled about its centre for the maskable safe zone
  const mx = 0.5 + (u - 0.5) / scale;
  const my = 0.5 + (v - 0.5) / scale;
  const px = 1 / 512; // ~1 device pixel at 512px, in mark space
  const aa = px * 1.4;

  // clapper arm (hinged bar on top), diagonal black/white stripes
  const armSd = sdRoundRect(mx, my, 0.5, 0.315, 0.32, 0.078, 0.035);
  const armCov = smoothstep(aa, -aa, armSd);
  if (armCov > 0) {
    const stripe = (((mx + my) * 14) % 1 + 1) % 1;
    const on = stripe < 0.5;
    let armCol = on ? WHITE : ROSE;
    armCol = over(ARM_DARK, armCol, 0.92);
    col = over(col, armCol, armCov);
  }

  // board (the body of the clapper)
  const boardSd = sdRoundRect(mx, my, 0.5, 0.565, 0.32, 0.2, 0.055);
  const boardCov = smoothstep(aa, -aa, boardSd);
  if (boardCov > 0) {
    const t = clamp((my - 0.36) / 0.4);
    col = over(col, mix(BOARD_TOP, BOARD_BOTTOM, t), boardCov);
  }

  // board outline in brand rose
  const stroke = smoothstep(aa, -aa, boardSd) - smoothstep(aa, -aa, boardSd + 0.014);
  if (stroke > 0) col = over(col, mix(ROSE, VIOLET, clamp((mx - 0.2) / 0.6)), stroke);

  // play triangle, pointing right (apex on the right, flat edge on the left)
  const playSd = sdTriangle(mx, my, 0.64, 0.565, 0.44, 0.455, 0.44, 0.675);
  const playCov = smoothstep(aa, -aa, playSd);
  if (playCov > 0) col = over(col, WHITE, playCov);

  // punch the rounded-square background out of the corners
  return [col[0], col[1], col[2], bgCover * 255];
}

// ---------------------------------------------------------------- PNG out
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

function encodePng(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const stride = 1 + width * 4;
  const raw = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0; // filter: none
    rgba.copy(raw, y * stride + 1, y * width * 4, (y + 1) * width * 4);
  }
  return Buffer.concat([
    sig,
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function render(size, { maskable = false, opaque = false } = {}) {
  const W = size * SS;
  const big = Buffer.alloc(W * W * 4);
  const opts = {
    scale: maskable ? 0.72 : 1,
    radius: maskable || opaque ? 0 : 0.215,
  };
  for (let y = 0; y < W; y++) {
    for (let x = 0; x < W; x++) {
      const [r, g, b, a] = paint((x + 0.5) / W, (y + 0.5) / W, opts);
      const i = (y * W + x) * 4;
      big[i] = Math.round(clamp(r, 0, 255));
      big[i + 1] = Math.round(clamp(g, 0, 255));
      big[i + 2] = Math.round(clamp(b, 0, 255));
      big[i + 3] = opaque ? 255 : Math.round(clamp(a, 0, 255));
    }
  }

  // box downsample SS×SS →1
  const out = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const i = ((y * SS + sy) * W + (x * SS + sx)) * 4;
          const w = big[i + 3] / 255; // premultiply so transparent pixels don't darken edges
          r += big[i] * w;
          g += big[i + 1] * w;
          b += big[i + 2] * w;
          a += big[i + 3];
        }
      }
      const n = SS * SS;
      const alpha = a / n;
      const o = (y * size + x) * 4;
      const safe = alpha > 0 ? 255 / (alpha * n) : 0;
      out[o] = Math.round(clamp(r * safe, 0, 255));
      out[o + 1] = Math.round(clamp(g * safe, 0, 255));
      out[o + 2] = Math.round(clamp(b * safe, 0, 255));
      out[o + 3] = Math.round(clamp(alpha, 0, 255));
    }
  }
  return encodePng(size, size, out);
}

fs.mkdirSync(OUT_DIR, { recursive: true });
const targets = [
  ['icon-192.png', 192, {}],
  ['icon-512.png', 512, {}],
  ['maskable-512.png', 512, { maskable: true }],
  ['apple-touch-icon.png', 180, { opaque: true }],
];
for (const [name, size, opts] of targets) {
  const file = path.join(OUT_DIR, name);
  fs.writeFileSync(file, render(size, opts));
  console.log(`wrote ${name} (${size}x${size})`);
}
