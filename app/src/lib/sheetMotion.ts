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

// Sheets that are up, from mounting until really gone. A page change under one blanks the whole app on Android
// (QA-P1-179), so whoever changes pages asks them to close and waits.
const up = new Set<object>();
const upListeners = new Set<() => void>();
const upChanged = () => upListeners.forEach((l) => l());
let closeAll = false;

export function startUp(sheet: object) { if (!up.has(sheet)) { up.add(sheet); upChanged(); } }
export function stopUp(sheet: object) { if (up.delete(sheet)) upChanged(); }
export const sheetsUp = () => up.size;
export const sheetsMustClose = () => closeAll;
// While the app is locked a sheet that wants to open waits: it would come up over the lock.
let held = false;
export const sheetsHeld = () => held;
export function holdSheets(on: boolean) { if (held !== on) { held = on; upChanged(); } }
export function closeAllSheets() { if (!closeAll) { closeAll = true; upChanged(); } }
export function releaseSheets() { if (closeAll) { closeAll = false; upChanged(); } }
export function onUpChange(listener: () => void) {
  upListeners.add(listener);
  return () => { upListeners.delete(listener); };
}

/** A sheet that has not reported gone by then is not waited for any longer: never leave the app stuck. */
export const SHEET_CLOSE_LIMIT_MS = 1500;

/**
 * For the root gate. Call `step` each time it has decided, with whether it wants to change pages; true = do it now.
 * While sheets are up it asks them to close and says no. `retry` asks for a new decision once the limit has passed.
 */
export function createSheetGate(retry: () => void, limitMs = SHEET_CLOSE_LIMIT_MS) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let expired = false;
  let asked = false; // only take back its own request: whenSheetsGone may be waiting for the same sheets
  const stop = () => { clearTimeout(timer); timer = undefined; expired = false; if (asked) { asked = false; releaseSheets(); } };
  return {
    step(wantsToGo: boolean): boolean {
      if (wantsToGo && up.size && !expired) {
        timer ??= setTimeout(() => { expired = true; retry(); }, limitMs);
        asked = true;
        closeAllSheets();
        return false;
      }
      stop();
      return wantsToGo;
    },
    stop,
  };
}

/** For a one-off page change: closes any sheet and resolves when it is gone, or after the limit. */
export function whenSheetsGone(limitMs = SHEET_CLOSE_LIMIT_MS): Promise<void> {
  if (!up.size) return Promise.resolve();
  return new Promise((done) => {
    const end = () => { clearTimeout(timer); off(); releaseSheets(); done(); };
    const off = onUpChange(() => { if (!up.size) end(); });
    const timer = setTimeout(end, limitMs);
    closeAllSheets();
  });
}
