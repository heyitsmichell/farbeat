// Geometry of the sky card's plane arc, in a 320 x 80 box.
export const ARC_W = 320;
export const ARC_H = 80;
export const P0 = [66, 78] as const, P1 = [112, 0] as const, P2 = [208, 0] as const, P3 = [254, 78] as const;
/** The paper plane, nose to the right, centred on its own origin. */
export const PLANE_POINTS = [[-10, -6], [12, 0], [-10, 6], [-5, 0]];
/** The drawn plane stays this far (in curve time) from each end, so it is never cut off by the box. */
const INSET = 0.08;

/** Where to draw the plane for a trip that is `progress` (0..1) done. Only the drawing: spoken text keeps the real value. */
export const drawnPlaneT = (progress: number): number => INSET + (1 - 2 * INSET) * Math.min(1, Math.max(0, progress));

export type Cubic = readonly [readonly [number, number], readonly [number, number], readonly [number, number], readonly [number, number]];
export function splitCubic(points: Cubic, t: number) {
  const l = (a: readonly number[], b: readonly number[]) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const [p0, p1, p2, p3] = points;
  const a = l(p0, p1), b = l(p1, p2), c = l(p2, p3), d = l(a, b), e = l(b, c), at = l(d, e);
  return { a, b, c, d, e, at, angle: (Math.atan2(e[1] - d[1], e[0] - d[0]) * 180) / Math.PI };
}

export function cubicPath(points: Cubic, t = 1): string {
  const { a, d, at } = splitCubic(points, t);
  return `M${points[0][0]} ${points[0][1]} C${a[0]} ${a[1]} ${d[0]} ${d[1]} ${at[0]} ${at[1]}`;
}

/** Point on the arc, the control points of the part already flown (de Casteljau), and the heading in degrees. */
export function splitArc(t: number) {
  const { a, d, at, angle } = splitCubic([P0, P1, P2, P3], t);
  return { a, d, at, angle };
}
