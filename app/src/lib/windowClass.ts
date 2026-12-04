import { useWindowDimensions } from 'react-native';

/**
 * Window size classes from Figma "12 · Responsive" (R15-14), in dp/pt:
 * compact < 600 (phones, fold cover screens), medium 600–839 (navigation rail), expanded ≥ 840 (rail + two panes).
 */
export type WindowClass = 'compact' | 'medium' | 'expanded';

export const MEDIUM_MIN = 600;
export const EXPANDED_MIN = 840;
/** Single-column screens never grow wider than this; on wide windows the column is centred. */
export const CONTENT_MAX = 600;
/** Height under this is "height constrained" (cover screens, landscape phones). */
export const SHORT_MAX = 480;

export function windowClass(width: number): WindowClass {
  return width >= EXPANDED_MIN ? 'expanded' : width >= MEDIUM_MIN ? 'medium' : 'compact';
}

export function useWindowClass() {
  const { width, height } = useWindowDimensions();
  const cls = windowClass(width);
  return { cls, width, height, rail: cls !== 'compact', short: height < SHORT_MAX };
}
