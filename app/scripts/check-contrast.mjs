// WCAG 2.x contrast check for the design tokens (doc 02 §2.1). Exit 1 if any pair < 4.5:1.
// Single source of truth: src/theme/palette.json (imported by tokens.ts).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const palette = JSON.parse(readFileSync(join(here, '..', 'src/theme/palette.json'), 'utf8'));

export function luminance(hex) {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}
export function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

export const PAIRS = [
  ['text', 'bg'], ['text', 'surface'], ['text', 'surfaceAlt'], ['text', 'glow'],
  ['textMuted', 'bg'], ['textMuted', 'surface'], ['textMuted', 'surfaceAlt'],
  ['onPrimary', 'primary'],
  ['accent', 'bg'], ['accent', 'surface'], ['highlight', 'bg'], ['highlight', 'surface'],
  ['link', 'bg'], ['link', 'surface'], ['link', 'blushTint'], ['link', 'blush'],
  ['primary', 'bg'], ['primary', 'surface'],
  ['success', 'bg'], ['success', 'surface'],
  ['danger', 'bg'], ['danger', 'surface'], ['danger', 'surfaceAlt'],
  // Body text on every pastel fill and tint (tiles, bubbles, chips).
  ['text', 'blush'], ['text', 'butter'], ['text', 'lavender'], ['text', 'sky'], ['text', 'mint'],
  ['text', 'blushTint'], ['text', 'butterTint'], ['text', 'lavenderTint'], ['text', 'skyTint'], ['text', 'mintTint'],
  ['textMuted', 'blushTint'], ['textMuted', 'lavenderTint'],
  // Vibe ink on its own tint and on the plain surfaces.
  ['onBlush', 'blushTint'], ['onBlush', 'surface'], ['onBlush', 'bg'],
  ['onButter', 'butterTint'], ['onButter', 'surface'], ['onButter', 'bg'],
  ['onLavender', 'lavenderTint'], ['onLavender', 'surface'], ['onLavender', 'bg'],
  ['onSky', 'skyTint'], ['onSky', 'surface'], ['onSky', 'bg'],
  ['text', 'glow'], ['text', 'mintTint'], ['success', 'bg'], ['warning', 'bg'], ['onPrimary', 'primary'], ['link', 'glow'], ['onMint', 'mintTint'], ['onMint', 'surface'], ['onMint', 'bg'], ['link', 'lavenderTint'], ['onLavender', 'lavenderTint'], ['text', 'lavenderTint'], ['onBlush', 'blushTint'], ['text', 'mintTint'], ['text', 'surfaceAlt'], ['textMuted', 'surfaceAlt'], ['warning', 'surface'], ['warning', 'surfaceAlt'], ['link', 'butterTint'], ['textMuted', 'butterTint'],
];
/** v2 dark looks: tile text on tile fill (Dusk tiles; Midnight tiles are black, text = the outline colour), plus the felt-green and lamp-gold pairs. */
export const TILE_PAIRS = [['tileInkBlush', 'blush'], ['tileInkButter', 'butter'], ['tileInkLavender', 'lavender'], ['tileInkSky', 'sky'], ['tileInkMint', 'mint'], ['tileInkBlush', 'bg'], ['tileInkButter', 'bg'], ['tileInkLavender', 'bg'], ['tileInkSky', 'bg'], ['tileInkMint', 'bg'], ['text', 'tabBar'], ['link', 'tabBar'], ['textMuted', 'tabBar'], ['textMuted', 'glow']];
export const MIN = 4.5;
/** Onboarding / sign-in fixed hexes (Figma + provider branding): status pills, link/bg, Google and Apple buttons. */
export const FIXED_PAIRS = [['#2F6B54', '#E3F4EB'], ['#A63759', '#FDE3E9'], ['#A63759', '#FFF7F1'], ['#1F1F1F', '#FFFFFF'], ['#FFFFFF', '#000000'], ['#000000', '#FFFFFF'], ['#FFFFFF', '#C2456A'], ['#FFFFFF', '#A3304E']];


export function run(p = palette) {
  const failures = [];
  const rows = [];
  for (const mode of ['light', 'dark', 'midnight', 'bedtime']) {
    for (const [fg, bg] of [...PAIRS, ...TILE_PAIRS]) {
      const ratio = contrast(p[mode][fg], p[mode][bg]);
      rows.push({ mode, fg, bg, ratio });
      if (ratio < MIN) failures.push({ mode, fg, bg, ratio });
    }
  }
  for (const [fg, bg] of FIXED_PAIRS) {
    const ratio = contrast(fg, bg);
    rows.push({ mode: 'fixed', fg, bg, ratio });
    if (ratio < MIN) failures.push({ mode: 'fixed', fg, bg, ratio });
  }
  return { rows, failures };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { rows, failures } = run();
  for (const r of rows) {
    console.log(`${r.ratio >= MIN ? 'ok  ' : 'FAIL'} ${r.mode.padEnd(5)} ${r.fg}/${r.bg} ${r.ratio.toFixed(2)}`);
  }
  if (failures.length) {
    console.error(`\n${failures.length} pair(s) below ${MIN}:1`);
    process.exit(1);
  }
  console.log('\nAll pairs >= 4.5:1');
}
