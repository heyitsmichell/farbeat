// First launch after install: clear Keychain leftovers (iOS keeps SecureStore across uninstall) BEFORE the Supabase client
// reads its session. supabase.ts awaits runInstallCheck() inside every storage call, so ordering is guaranteed.
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { storage } from './mmkv';
import { rawChunked } from './secureChunked';
import { clearWidgetCredentials } from '../../modules/couple-widget-actions';
import { authStorageKeyFor, installVerdict, INSTALL_MARKER_KEY, secretKeysToWipe, SIGNED_IN_ONCE_KEY, type InstallVerdict } from './installState';

export function resolveSupabaseUrl(): string {
  const extra = (Constants.expoConfig?.extra ?? {}) as { supabaseUrl?: string };
  return process.env.EXPO_PUBLIC_SUPABASE_URL ?? extra.supabaseUrl ?? 'http://127.0.0.1:54321';
}
export const AUTH_STORAGE_KEY = authStorageKeyFor(resolveSupabaseUrl());

let started: Promise<InstallVerdict> | null = null;

async function doCheck(): Promise<InstallVerdict> {
  let verdict: InstallVerdict = 'ok';
  try {
    const keys = storage.getAllKeys();
    const has = storage.contains(INSTALL_MARKER_KEY);
    verdict = installVerdict(has, keys.filter((k) => k !== INSTALL_MARKER_KEY).length);
    if (verdict === 'fresh') {
      // iOS: before the first unlock after a restart MMKV may only look empty. The Keychain then throws: wipe nothing, set no
      // marker, and decide at a later start.
      if (Platform.OS === 'ios') { try { await rawChunked.getItem(AUTH_STORAGE_KEY); } catch { return 'ok'; } }
      for (const k of secretKeysToWipe(AUTH_STORAGE_KEY)) { try { await rawChunked.removeItem(k); } catch { try { if (Platform.OS === 'android') await rawChunked.forceRemove(k); } catch { /* keep wiping */ } } }
      try { clearWidgetCredentials(); } catch { /* native module absent (Expo Go / tests) */ }
    }
    if (verdict === 'upgrade') storage.set(SIGNED_IN_ONCE_KEY, true); // existing user on an old install: no welcome-back
    if (!has) storage.set(INSTALL_MARKER_KEY, new Date().toISOString());
  } catch (e) {
    console.warn('[install] check failed', e); // never block startup
  }
  return verdict;
}

/** Idempotent; the first call does the work, later calls return the same promise. */
export function runInstallCheck(): Promise<InstallVerdict> {
  if (!started) started = doCheck();
  return started;
}
