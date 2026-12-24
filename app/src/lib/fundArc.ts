import { cubicPath, splitCubic, type Cubic } from './visitArc';

/** Fund arc uses the same cubic geometry functions as the trip plane. */
export const FUND_ARC: Cubic = [[28, 121], [94, 44], [160, 44], [226, 121]];
export function fundArcPoint(percent: number): [number, number] {
  const point = splitCubic(FUND_ARC, Math.max(0, Math.min(1, percent / 100))).at;
  return [point[0], point[1]];
}
export function fundArcPath(percent = 100): string {
  return cubicPath(FUND_ARC, Math.max(0, Math.min(1, percent / 100)));
}
