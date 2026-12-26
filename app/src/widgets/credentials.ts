// Mint / store / clear the scoped widget token (ADR-015). The token goes straight into native storage
// (shared Keychain on iOS, EncryptedSharedPreferences on Android); JS keeps only a device id + mint time.
import * as SecureStore from 'expo-secure-store';
import Constants from 'expo-constants';
import { clearWidgetCredentials, hasWidgetToken, setWidgetCredentials, setWidgetsSignedOut } from '../../modules/couple-widget-actions';
import { emptyWidgetProps, resetCoupleWidget, signedOutWidgetProps } from './CoupleWidget';
import { mintWidgetToken, revokeWidgetTokens } from '../lib/delightApi';
import { newId } from '../lib/data';

const DEVICE_KEY = 'widget_device_id';
const MINTED_KEY = 'widget_token_minted_at';
export const TOKEN_REMINT_AFTER_MS = 80 * 86_400_000; // tokens expire at 90 days; re-mint silently on app open

export function supabaseUrl(): string {
  const extra = (Constants.expoConfig?.extra ?? {}) as { supabaseUrl?: string };
  return process.env.EXPO_PUBLIC_SUPABASE_URL ?? extra.supabaseUrl ?? '';
}

export function needsRemint(mintedAtMs: number | null, nowMs = Date.now()): boolean {
  return mintedAtMs == null || nowMs - mintedAtMs > TOKEN_REMINT_AFTER_MS;
}

async function deviceId(): Promise<string> {
  let id = await SecureStore.getItemAsync(DEVICE_KEY);
  if (!id) { id = newId(); await SecureStore.setItemAsync(DEVICE_KEY, id); }
  return id;
}

/** This phone's device id, or null when it has none. Never creates one; throws when it cannot be read. */
export async function storedDeviceId(): Promise<string | null> {
  return (await SecureStore.getItemAsync(DEVICE_KEY)) || null;
}

let running: Promise<void> | null = null;
let clearing: Promise<void> | null = null; // a clear still waiting for the server would wipe a token minted meanwhile
let wipes = 0; // a mint still in flight when the widgets are wiped must not write its token back
function forgetRunningMint() { wipes++; running = null; }

/** Call after sign-in, after pairing, and on app open (re-mints only when the token is gone or older than 80 days). */
export function ensureWidgetCredentials(partnerName: string, force = false): Promise<void> {
  if (!running) { // calls at the same time share one mint
    const p: Promise<void> = mintIfNeeded(partnerName, force, wipes).finally(() => { if (running === p) running = null; });
    running = p;
  }
  return running;
}

async function mintIfNeeded(partnerName: string, force: boolean, started: number): Promise<void> {
  if (clearing) await clearing;
  try {
    const minted = Number(await SecureStore.getItemAsync(MINTED_KEY)) || null;
    // The native token is removed when the server refuses it, however recently it was minted.
    if (!force && !needsRemint(minted) && hasWidgetToken()) return;
    const token = await mintWidgetToken(await deviceId());
    if (started !== wipes) return;
    const saved = setWidgetCredentials({ token, supabaseUrl: supabaseUrl(), partnerName });
    if (!saved) {
      // iOS keychain write failed (QA-I07): do not record the mint, so the next app open retries; tell Sentry once per attempt.
      try { require('@sentry/react-native').captureMessage('widget token keychain write failed', 'warning'); } catch { /* ignore */ }
      return;
    }
    await SecureStore.setItemAsync(MINTED_KEY, String(Date.now()));
  } catch (e) {
    console.warn('[widget] credential mint failed', e); // widgets keep working read-only; retried on next open
  }
}

/**
 * The visit-day notification and Live Activity name the partner too. Not awaited, so they never hold up the wipe.
 * Required late: most of the app loads this file, and these two bring native widget code with them.
 */
function endVisitSurfaces(): void {
  void (async () => require('./VisitNotification').endVisitNotification())().catch(() => {});
  void (async () => require('./VisitLiveActivity').endVisitActivity())().catch(() => {});
}

/** No active couple: revoke server-side (best effort), wipe the native stores, Couple widget back to 'Pair up to begin'. */
export function clearWidgetCredentialsEverywhere(): Promise<void> {
  forgetRunningMint();
  const p: Promise<void> = Promise.all([clearing, clearWidgets()]).then(() => {}).finally(() => { if (clearing === p) clearing = null; });
  clearing = p;
  return p;
}

async function clearWidgets(): Promise<void> {
  endVisitSurfaces(); // first: neither a slow server nor the early return below may keep them up
  // No token on this phone (a later start while still unpaired): nothing to revoke, the widgets are reset all the same.
  if (hasWidgetToken()) {
    try { await revokeWidgetTokens(); } catch { /* offline or already signed out: server expiry still applies */ }
  }
  // Signed out while waiting: the widgets are wiped already and must keep saying 'Signed out'.
  try { if (kv()?.getBoolean(SIGNED_OUT_KEY)) return; } catch { /* storage broken: wipe */ }
  clearWidgetCredentials();
  resetCoupleWidget(emptyWidgetProps);
  try { await SecureStore.deleteItemAsync(MINTED_KEY); } catch { /* ignore */ }
}

// R18-05: JS-side marker so sign-in only resets the widgets when they are actually showing the signed-out state.
const SIGNED_OUT_KEY = 'widgets-signed-out';
const kv = (): { getBoolean: (k: string) => boolean | undefined; set: (k: string, v: boolean) => void; remove?: (k: string) => boolean; delete?: (k: string) => void } | null => {
  try { return require('../lib/mmkv').storage; } catch { return null; }
};

/** Sign out (any cause): wipe every widget and show 'Signed out / Tap to sign in' (Figma 154:147). No network. */
export async function signOutWidgets(): Promise<void> {
  forgetRunningMint();
  endVisitSurfaces();
  setWidgetsSignedOut(true);
  resetCoupleWidget(signedOutWidgetProps);
  try { kv()?.set(SIGNED_OUT_KEY, true); } catch { /* best effort */ }
  try { await SecureStore.deleteItemAsync(MINTED_KEY); } catch { /* ignore */ }
}

/** Called whenever a session exists. Only acts after a sign out: clears the flag and shows the neutral card until the couple loads. */
export function widgetsSignedIn(): void {
  const s = kv();
  try { if (!s?.getBoolean(SIGNED_OUT_KEY)) return; } catch { return; }
  setWidgetsSignedOut(false);
  resetCoupleWidget(emptyWidgetProps);
  try { if (s?.remove) s.remove(SIGNED_OUT_KEY); else s?.delete?.(SIGNED_OUT_KEY); } catch { /* best effort */ }
}
