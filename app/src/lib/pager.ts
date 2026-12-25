/** The page a scroll ended on, or null when the event was measured at another width (mid fold or rotation). */
export function pageAt(offsetX: number, viewWidth: number, pageWidth: number): number | null {
  if (!pageWidth || Math.abs(viewWidth - pageWidth) > 1) return null;
  return Math.round(offsetX / pageWidth);
}
