// Generates brand icon PNGs (mochi) into assets/icon. Run: node scripts/gen-icons.js
const { PNG } = require('pngjs');
const fs = require('fs');
const path = require('path');
const OUT = path.join(__dirname, '..', 'assets', 'icon');
const N = 1024, SS = 3;
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const BLUSH = hex('#FBC9D5'), INK = hex('#3B2A2F'), CREAM = hex('#FFF7F1'), CHEEK = hex('#F59BB0');

// Shape tests in 1024 space; scale s grows the mochi (icon.png uses larger one).
function sample(x, y, s, mode) {
  const cx = 512, cy = 540;
  const dx = (x - cx) / s, dy = (y - cy) / s;
  // squished rounded blob: superellipse
  const rx = 255, ry = 215, p = 2.6;
  const v = Math.pow(Math.abs(dx) / rx, p) + Math.pow(Math.abs(dy) / ry, p);
  const outer = v <= 1;
  const inner = Math.pow(Math.abs(dx) / (rx - 24), p) + Math.pow(Math.abs(dy) / (ry - 24), p) <= 1;
  const eye = (ex) => (dx - ex) ** 2 + (dy + 10) ** 2 <= 26 * 26;
  const eyes = eye(-92) || eye(92);
  // smile: arc of circle centered (0,-30) r 60, lower half, thickness 12
  const r = Math.hypot(dx, dy - 30);
  const smile = dy > 40 && dy < 100 && Math.abs(r - 55) <= 8 && dy - 30 > 15;
  const cheek = (ex) => ((dx - ex) / 34) ** 2 + ((dy - 45) / 20) ** 2 <= 1;
  const cheeks = cheek(-150) || cheek(150);
  if (mode === 'mono') { // silhouette with face cut out
    if (!outer) return null;
    if (eyes || smile) return [0, 0, 0, 0];
    return [0, 0, 0, 255];
  }
  if (!outer) return null;
  if (!inner) return [...INK, 255];
  if (eyes || smile) return [...INK, 255];
  if (cheeks) return [...CHEEK, 255];
  return [...BLUSH, 255];
}
function render(file, { s, bg, mode }) {
  const png = new PNG({ width: N, height: N });
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
      let c = sample(x + (sx + .5) / SS, y + (sy + .5) / SS, s, mode);
      if (!c && bg) c = [...bg, 255];
      if (c) { const al = c[3] / 255; r += c[0] * al; g += c[1] * al; b += c[2] * al; a += al; }
    }
    const i = (y * N + x) * 4;
    if (a > 0) { png.data[i] = r / a; png.data[i + 1] = g / a; png.data[i + 2] = b / a; png.data[i + 3] = Math.round(255 * a / (SS * SS)); }
  }
  fs.writeFileSync(path.join(OUT, file), PNG.sync.write(png));
}
render('icon.png', { s: 1.3, bg: CREAM });            // full-bleed square (iOS rounds it)
render('adaptive-icon.png', { s: 0.95 });              // foreground, transparent; mochi width ~485px < 676 safe zone
render('monochrome.png', { s: 0.95, mode: 'mono' });
console.log('ok');
