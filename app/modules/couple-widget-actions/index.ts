// JS API for the native widget-action pipeline (ADR-014/015). All calls are safe no-ops when the native module is absent
// (Expo Go, web, tests).
import { requireOptionalNativeModule } from 'expo-modules-core';

export type WidgetCredentials = { token: string; supabaseUrl: string; partnerName: string };
export type QuickHeartState = { todayCount: number; partnerSleeping: boolean; tuckedIn: boolean };
/** Song widget content. title '' = no song (empty state). artUrl must already be allow-listed (songs.allowedArt); native downloads it. */
export type SongWidgetData = { title: string; artist: string; note: string; sender: string; sentAtMs: number; artUrl: string };
const NO_SONG: SongWidgetData = { title: '', artist: '', note: '', sender: '', sentAtMs: 0, artUrl: '' };

type Native = {
  setWidgetCredentials(c: WidgetCredentials): boolean | void;
  clearWidgetCredentials(): void;
  // R18-05: missing on dev clients built before 2026-12-10, hence the optional call below.
  setWidgetsSignedOut?(signedOut: boolean): void;
  setQuickHeartState(s: QuickHeartState): void;
  setDoodle(json: string, caption: string, sender: string, createdAtMs: number): void;
  setDoodleLocked(locked: boolean): void;
  // Added with the song widget: missing on dev clients built before it, hence the optional calls below.
  setSong?(s: SongWidgetData): void;
  setSongLocked?(locked: boolean): void;
  postVisitLiveUpdate(progress: number, etaText: string, statusText: string, landsText: string): boolean;
  cancelVisitLiveUpdate(): void;
};

const native = requireOptionalNativeModule<Native>('CoupleWidgetActions');

function safe<T>(fn: () => T, fallback: T): T {
  try { return fn(); } catch (e) { console.warn('[couple-widget-actions]', e); return fallback; }
}

/** Returns false only when iOS reported a failed keychain write (the Quick Heart widget then stays unpaired); true/void otherwise. */
export function setWidgetCredentials(c: WidgetCredentials): boolean {
  const ok = safe(() => native?.setWidgetCredentials(c), undefined);
  if (ok === false) console.warn('[couple-widget-actions] widget credentials were not saved to the keychain');
  return ok !== false;
}
export function clearWidgetCredentials(): void { safe(() => native?.clearWidgetCredentials(), undefined); }
/** R18-05: true = wipe all widget data and show "Signed out / Tap to sign in"; false = back to the normal states. Older native builds: plain clear. */
export function setWidgetsSignedOut(signedOut: boolean): void {
  safe(() => { if (native?.setWidgetsSignedOut) native.setWidgetsSignedOut(signedOut); else if (signedOut) native?.clearWidgetCredentials(); }, undefined);
}
export function setQuickHeartState(s: QuickHeartState): void { safe(() => native?.setQuickHeartState(s), undefined); }
/** Android 16+ ProgressStyle notification. Returns false (no-op) elsewhere. */
export function postVisitLiveUpdate(progress: number, etaText: string, statusText: string, landsText: string): boolean {
  return safe(() => native?.postVisitLiveUpdate(progress, etaText, statusText, landsText) ?? false, false);
}
export function cancelVisitLiveUpdate(): void { safe(() => native?.cancelVisitLiveUpdate(), undefined); }
/** Android "Farbeat doodle" widget. `json` = the stored svg jsonb as a string ('' for a photo doodle). */
export function setDoodleWidget(json: string, caption: string, sender: string, createdAtMs: number): void {
  safe(() => native?.setDoodle(json, caption, sender, createdAtMs), undefined);
}
/** Pro gate for the Doodle widget. true = show the locked state (native also wipes the stored doodle); false = unlocked. */
export function setDoodleWidgetLocked(locked: boolean): void {
  safe(() => native?.setDoodleLocked(locked), undefined);
}
/** Song widget (iOS + Android). null = empty state. Ignored natively while the widget is locked. */
export function setSongWidget(s: SongWidgetData | null): void {
  safe(() => native?.setSong?.(s ?? NO_SONG), undefined);
}
/** Pro gate for the song widget. Locking also wipes the stored song and artwork. */
export function setSongWidgetLocked(locked: boolean): void {
  safe(() => native?.setSongLocked?.(locked), undefined);
}
