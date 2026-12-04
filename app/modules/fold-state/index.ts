// Foldable hinge + posture (Android, Jetpack WindowManager). iOS has no public hinge API: everything returns null there.
// Never throws: layouts just fall back to the normal posture.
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
