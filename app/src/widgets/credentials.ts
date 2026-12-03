// Mint / store / clear the scoped widget token (ADR-015). The token goes straight into native storage
// (shared Keychain on iOS, EncryptedSharedPreferences on Android); JS keeps only a device id + mint time.
import * as SecureStore from 'expo-secure-store';
import Constants from 'expo-constants';
import { clearWidgetCredentials, setWidgetCredentials } from '../../modules/couple-widget-actions';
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

/** Call after sign-in, after pairing, and on app open (re-mints only when missing or older than 80 days). */
export async function ensureWidgetCredentials(partnerName: string, force = false): Promise<void> {
  try {
    const minted = Number(await SecureStore.getItemAsync(MINTED_KEY)) || null;
    if (!force && !needsRemint(minted)) return;
    const token = await mintWidgetToken(await deviceId());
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

/** Wipe the native stores only (no network): used after sign-out, when the session is already gone. */
export async function clearWidgetCredentialsLocal(): Promise<void> {
  clearWidgetCredentials();
  try { await SecureStore.deleteItemAsync(MINTED_KEY); } catch { /* ignore */ }
}

/** Sign-out, unpair, delete-account: revoke server-side (best effort) and wipe the native stores. */
export async function clearWidgetCredentialsEverywhere(): Promise<void> {
  try { await revokeWidgetTokens(); } catch { /* offline or already signed out: server expiry still applies */ }
  clearWidgetCredentials();
  try { await SecureStore.deleteItemAsync(MINTED_KEY); } catch { /* ignore */ }
}
