// Draws the icon into public/icon: node scripts/make-icons.mjs
// Two number tabs, one red and one blue, as in src/ui/logo.tsx and on the pins.
import { mkdirSync, writeFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';

const RED = [226, 69, 47];
const BLUE = [31, 85, 217];
const WHITE = [255, 255, 255];

/** How far a point is outside a box whose bottom left corner is square. Less than 0 is inside. */
function tab(x, y, left, top, size, round) {
  const half = size / 2;
  const dx = x - left - half;
  const dy = y - top - half;
  const r = dx < 0 && dy > 0 ? 0 : round;
  const qx = Math.abs(dx) - half + r;
  const qy = Math.abs(dy) - half + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

const stroke = (x, y, from, to, at, width) =>
  Math.hypot(x - Math.max(from, Math.min(x, to)), y - at) <= width / 2;

/** The colour at a point of a square of 32 by 32, or null for outside. */
function colourAt(x, y, small) {
  const front = tab(x, y, 1.5, 8, 22, 5);
  if (front <= -1.2 || (front <= 0 && small)) {
    // Two lines of writing. In the smallest size there is room for one.
    const line = small
      ? stroke(x, y, 7.5, 17.5, 19, 4)
      : stroke(x, y, 7.5, 17.5, 16, 2.8) || stroke(x, y, 7.5, 14, 21.5, 2.8);
    return line ? WHITE : BLUE;
  }
  if (front <= (small ? 2 : 1.2)) return WHITE;
  return tab(x, y, 9, 2, 21, 5) <= 0 ? RED : null;
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

function png(size) {
  const samples = 8;
  // The store wants clear space around the largest one.
  const edge = size === 128 ? 16 : 0;
  const art = size - edge * 2;
  const rows = Buffer.alloc((size * 4 + 1) * size);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const sum = [0, 0, 0, 0];
      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          const colour = colourAt(
            ((px + (sx + 0.5) / samples - edge) / art) * 32,
            ((py + (sy + 0.5) / samples - edge) / art) * 32,
            size <= 16,
          );
          if (!colour) continue;
          for (let c = 0; c < 3; c++) sum[c] += colour[c];
          sum[3]++;
        }
      }
      const at = py * (size * 4 + 1) + 1 + px * 4;
      for (let c = 0; c < 3; c++) rows[at + c] = sum[3] ? Math.round(sum[c] / sum[3]) : 0;
      rows[at + 3] = Math.round((sum[3] / (samples * samples)) * 255);
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

mkdirSync('public/icon', { recursive: true });
for (const size of [16, 32, 48, 96, 128]) writeFileSync(`public/icon/${size}.png`, png(size));
