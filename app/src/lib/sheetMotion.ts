// Timing and hand-over rules for SheetModal, kept free of React Native so they can be tested.

/** Milliseconds. Reduced motion is a short fade only, both ways. */
export function sheetDurations(reduce: boolean) {
  return reduce ? { scrimIn: 150, panelIn: 150, out: 150 } : { scrimIn: 200, panelIn: 300, out: 200 };
}

/** iOS reports a dismissed Modal through onDismiss; after this long we stop waiting for it. */
export const DISMISS_FALLBACK_MS = 500;

/** How far below its place the panel sits. `open` runs from 0 (away) to 1 (in place). Reduced motion never moves it. */
export function panelOffset(open: number, height: number, reduce: boolean): number {
  'worklet';
  return reduce ? 0 : (1 - open) * height;
}

// iOS cannot present a Modal while another is still up, so a sheet that opens while one is closing waits for it.
const leaving = new Set<object>();
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());

export function startLeaving(sheet: object) { if (!leaving.has(sheet)) { leaving.add(sheet); changed(); } }
export function stopLeaving(sheet: object) { if (leaving.delete(sheet)) changed(); }
export const sheetsLeaving = () => leaving.size;
export function onLeavingChange(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
