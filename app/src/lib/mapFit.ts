import { spacing } from '../theme/tokens';

/** Below this the map is not much use. */
export const MAP_MIN = 220;

/** The map's height so that everything under it opens on screen: `room` is the scrolling area, `below` what
 *  follows the map. Never taller than `usual`, never under MAP_MIN; then the page scrolls (QA-P2-260). */
export function fitMapHeight(usual: number, room: number, below: number): number {
  if (!room || !below) return usual;
  // The gap above `below` and the padding under it, as the page draws them.
  return Math.max(Math.min(MAP_MIN, usual), Math.min(usual, room - below - 2 * spacing.md));
}
