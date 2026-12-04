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
