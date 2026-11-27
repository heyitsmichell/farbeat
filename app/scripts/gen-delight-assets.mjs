// Generates ORIGINAL PLACEHOLDER art: 24 sky images (4 phases x 6 conditions) and 21 plane-position images.
// Final Ember & Dusk illustrations are TBD (see assets/delight/README.md). Uses pngjs (already in node_modules).
// Run: node scripts/gen-delight-assets.mjs
import { PNG } from 'pngjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'delight');
mkdirSync(join(root, 'sky'), { recursive: true });
mkdirSync(join(root, 'plane'), { recursive: true });

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));

function canvas(w, h) {
  const png = new PNG({ width: w, height: h });
  const px = (x, y, c, a = 1) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const i = (w * y + x) << 2;
    for (let k = 0; k < 3; k++) png.data[i + k] = Math.round(png.data[i + k] * (1 - a) + c[k] * a);
    png.data[i + 3] = 255;
  };
  const disc = (cx, cy, r, c, a = 1) => { for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r) px(cx + x, cy + y, c, a); };
  return { png, w, h, px, disc };
}

const PHASES = {
  dawn: [hex('#4A3550'), hex('#F2A488')],
  day: [hex('#7DB4DD'), hex('#CFE3F2')],
  dusk: [hex('#3A2742'), hex('#E8806A')],
  night: [hex('#0B0A1C'), hex('#2B2750')],
};
const CONDITIONS = ['clear', 'cloudy', 'rain', 'snow', 'storm', 'fog'];

function sky(phase, cond) {
  const W = 320, H = 160;
  const { png, px, disc } = canvas(W, H);
  const [top, bot] = PHASES[phase];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) px(x, y, mix(top, bot, y / H));
  const grey = cond === 'clear' ? null : mix(phase === 'night' ? hex('#3A3858') : hex('#9AA3AE'), [255, 255, 255], 0.0);
  if (cond === 'clear') {
    if (phase === 'night') { for (let i = 0; i < 40; i++) disc((i * 97) % W, (i * 53) % (H - 40), 1, [255, 255, 255], 0.9); disc(250, 36, 14, hex('#F4ECE8')); }
    else disc(phase === 'day' ? 240 : 80, phase === 'day' ? 36 : 110, 18, hex('#FFE7A8'));
  } else {
    for (let i = 0; i < 6; i++) { const cx = 30 + i * 52, cy = 40 + (i % 2) * 18; disc(cx, cy, 20, grey, 0.95); disc(cx + 16, cy + 6, 16, grey, 0.95); disc(cx - 16, cy + 6, 14, grey, 0.95); }
  }
  if (cond === 'rain' || cond === 'storm') for (let i = 0; i < 70; i++) { const x = (i * 37) % W, y = 70 + ((i * 29) % 80); for (let k = 0; k < 8; k++) px(x - (k >> 1), y + k, hex('#BFD7EA'), 0.8); }
  if (cond === 'storm') for (let k = 0; k < 40; k++) { const x = 200 + Math.round(10 * Math.sin(k / 4)) - (k >> 2), y = 60 + k; px(x, y, hex('#FFE98A')); px(x + 1, y, hex('#FFE98A')); }
  if (cond === 'snow') for (let i = 0; i < 60; i++) disc((i * 41) % W, 70 + ((i * 31) % 85), 2, [255, 255, 255], 0.95);
  if (cond === 'fog') for (let b = 0; b < 5; b++) for (let y = 40 + b * 22; y < 54 + b * 22; y++) for (let x = 0; x < W; x++) px(x, y, [235, 235, 240], 0.45);
  return png;
}

function plane(step) {
  const W = 320, H = 96;
  const { png, px, disc } = canvas(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) px(x, y, hex('#FBF6F1'));
  const P0 = [16, 80], P1 = [160, -30], P2 = [304, 80];
  const at = (t) => { const u = 1 - t; return [u * u * P0[0] + 2 * u * t * P1[0] + t * t * P2[0], u * u * P0[1] + 2 * u * t * P1[1] + t * t * P2[1]]; };
  for (let i = 0; i <= 60; i++) { const [x, y] = at(i / 60); if (i % 2 === 0) disc(Math.round(x), Math.round(y), 2, hex('#B9AAB0')); }
  disc(P0[0], P0[1], 5, hex('#5B4BB7')); disc(P2[0], P2[1], 5, hex('#B3423A'));
  const t = step / 20; const [x, y] = at(t); const [x2, y2] = at(Math.min(1, t + 0.01));
  const ang = Math.atan2(y2 - y, x2 - x);
  // paper-plane triangle
  const pts = [[10, 0], [-8, -6], [-4, 0], [-8, 6]].map(([a, b]) => [x + a * Math.cos(ang) - b * Math.sin(ang), y + a * Math.sin(ang) + b * Math.cos(ang)]);
  for (let yy = Math.floor(y - 14); yy <= y + 14; yy++) for (let xx = Math.floor(x - 14); xx <= x + 14; xx++) {
    // point in polygon (even-odd)
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i], [xj, yj] = pts[j];
      if ((yi > yy) !== (yj > yy) && xx < ((xj - xi) * (yy - yi)) / (yj - yi) + xi) inside = !inside;
    }
    if (inside) px(xx, yy, hex('#B3423A'));
  }
  return png;
}

let n = 0;
for (const p of Object.keys(PHASES)) for (const c of CONDITIONS) { writeFileSync(join(root, 'sky', `sky-${p}-${c}.png`), PNG.sync.write(sky(p, c))); n++; }
for (let s = 0; s <= 20; s++) { writeFileSync(join(root, 'plane', `plane-${String(s).padStart(2, '0')}.png`), PNG.sync.write(plane(s))); n++; }
console.log(`wrote ${n} placeholder images to ${root}`);
