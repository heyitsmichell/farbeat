import 'react-native-url-polyfill/auto';
import { createClient, type Session } from '@supabase/supabase-js';
import Constants from 'expo-constants';
import { rawChunked } from './secureChunked';
import { withTimeout } from './fetchTimeout';
import { keepSessionOnRefresh } from './refreshGuard';
import { AUTH_STORAGE_KEY, runInstallCheck } from './installCheck';

// Every session read/write waits for the install check, so a stale iOS Keychain session is wiped before it is restored.
export const secureChunkedStorage = {
  async getItem(key: string): Promise<string | null> { await runInstallCheck(); return rawChunked.getItem(key); },
  async setItem(key: string, value: string): Promise<void> { await runInstallCheck(); return rawChunked.setItem(key, value); },
  async removeItem(key: string): Promise<void> { await runInstallCheck(); return rawChunked.removeItem(key); },
};

/** The session as stored, expired or not: for a start without network. Throws when storage cannot be read. */
export async function readStoredSession(): Promise<Session | null> {
  const raw = await secureChunkedStorage.getItem(AUTH_STORAGE_KEY);
  try {
    const s = JSON.parse(raw ?? 'null') as Session | null;
    return s?.user?.id && s.refresh_token ? s : null;
  } catch { return null; }
}

const extra = (Constants.expoConfig?.extra ?? {}) as { supabaseUrl?: string; supabaseAnonKey?: string };
const url = process.env.EXPO_PUBLIC_SUPABASE_URL ?? extra.supabaseUrl ?? 'http://127.0.0.1:54321';
const anon = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? extra.supabaseAnonKey ?? 'anon-key-missing';

export const supabaseUrl = url;
export const supabaseAnonKey = anon;
export const supabase = createClient(url, anon, {
  global: { fetch: withTimeout(keepSessionOnRefresh((...a) => fetch(...a))) },
  auth: {
    storage: secureChunkedStorage,
    storageKey: AUTH_STORAGE_KEY, // same value supabase-js derives by default, pinned so the wipe targets the right key
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});
