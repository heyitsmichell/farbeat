// Foldable hinge + posture (Android, Jetpack WindowManager). iOS has no public hinge API: everything returns null there.
// Never throws: layouts just fall back to the normal posture.
// Also holds the app lock's recents preview switch (Android 13+), as it needs the Activity too.
import { requireOptionalNativeModule } from 'expo-modules-core';

export type FoldBounds = { x: number; y: number; width: number; height: number };
export type FoldState = {
  /** null when the device has no folding feature. */
  posture: 'flat' | 'half-opened' | null;
  orientation: 'vertical' | 'horizontal' | null;
  separating: boolean;
  /** Hinge fully hides content (occlusionType FULL). */
  occludes: boolean;
  /** dp, relative to the app window; null when there is no fold. */
  bounds: FoldBounds | null;
};

type Sub = { remove(): void };
type Native = {
  getCurrent(): FoldState;
  isRecentsPreviewSupported(): boolean;
  setRecentsPreview(enabled: boolean): void;
  setShield?(on: boolean, afterMs: number): void;
  hidePages(): void;
  showPages(): void;
  wasStopped(): boolean;
  setWindowColor?(hex: string): void;
  addListener(event: 'onChange', cb: (s: FoldState) => void): Sub;
};

const native = requireOptionalNativeModule<Native>('FoldState');

export function isFoldStateAvailable(): boolean { return !!native; }

export function getFoldState(): FoldState | null {
  try { return native?.getCurrent() ?? null; } catch { return null; }
}

/** Subscribes to hinge/posture changes; returns an unsubscribe function (a no-op when unavailable). */
export function subscribeFoldState(cb: (s: FoldState) => void): () => void {
  try {
    const sub = native?.addListener('onChange', cb);
    return () => { try { sub?.remove(); } catch { /* ignore */ } };
  } catch { return () => {}; }
}

/** Whether the app's picture in recents can be turned off (Android 13 and newer). */
export function isRecentsPreviewSupported(): boolean {
  try { return native?.isRecentsPreviewSupported() ?? false; } catch { return false; }
}

export function setRecentsPreview(enabled: boolean): void {
  try { native?.setRecentsPreview(enabled); } catch { /* older build: the preview stays */ }
}

/** The colour behind the app's pages (Android), as #RRGGBB. Does nothing on iOS and older builds. */
export function setWindowColor(hex: string): void {
  try { native?.setWindowColor?.(hex); } catch { /* the window keeps its colour */ }
}

/** The app lock's native shield (Android). Null on iOS and on builds without it. */
export type Shield = {
  setShield(on: boolean, afterMs: number): void;
  hidePages(): void;
  showPages(): void;
  /** True when the activity was really stopped since the last call. */
  wasStopped(): boolean;
};

export function getShield(): Shield | null {
  const n = native;
  if (!n?.setShield) return null;
  return {
    setShield: (on, afterMs) => { try { n.setShield!(on, afterMs); } catch { /* ignore */ } },
    hidePages: () => { try { n.hidePages(); } catch { /* ignore */ } },
    showPages: () => { try { n.showPages(); } catch { /* ignore */ } },
    // Unknown counts as stopped: better to lock once too often.
    wasStopped: () => { try { return n.wasStopped(); } catch { return true; } },
  };
}
