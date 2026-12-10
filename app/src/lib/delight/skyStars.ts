// Night stars for the partner's sky card (SkyHeader), in the scene's 384x272 viewBox: [x, y, radius].
// R15-32: kept out of the name/time/pill block in the phone layout (Figma 135:537 rule 4).
export const STARS: [number, number, number][] = [[206, 22, 1.6], [238, 60, 1.2], [196, 96, 1.3], [260, 96, 1.6], [350, 160, 1.5], [372, 226, 1.3], [14, 196, 1.4]];

/** R15-33: the compact scene is scaled to cover the card and anchored bottom-right, so a star can land in the
 *  name/time/city column. Drop stars whose on-screen spot falls inside the text block (w x h card, textW x textH block). */
export function compactStars(w: number, h: number, textW: number, textH: number): [number, number, number][] {
  if (!w || !h) return [];
  const s = Math.max(w / 384, h / 272);
  const ox = w - 384 * s; const oy = h - 272 * s;
  return STARS.filter(([x, y]) => !(ox + x * s < textW + 8 && oy + y * s < textH + 8));
}

/** R15-44: on the compact card the scene covers the card, so a taller card (e.g. with 'here now') scaled the sun/moon
 *  up and slid it left over the time. Instead the sun/moon (with its glow and the cloud beside it) keeps its own spot in
 *  the top-right corner: scale k (dp per viewBox unit, at most 0.9), shrunk to stay 8 dp clear of the text column, and
 *  hidden when that would make it smaller than half size. Returns an SVG transform for a group drawn in viewBox units
 *  around (300, cy), or null (not measured yet, or no room). textRight = right edge of the text column in dp. */
export function compactSun(w: number, h: number, textRight: number, cy: number): string | null {
  if (!w || !h) return null;
  const k = Math.min(0.9, (w - textRight - 8) / 114); // 114 = 84 (centre to right edge) + 30 (body half-width)
  if (k < 0.5) return null;
  const s = Math.max(w / 384, h / 272);
  const ox = w - 384 * s; const oy = h - 272 * s;
  const cx = w - 84 * k; const cyS = cy * k;
  return `translate(${(cx - ox) / s} ${(cyS - oy) / s}) scale(${k / s}) translate(-300 -${cy})`;
}
