// Time zone auto-follow: compare the phone's zone with profiles.timezone on sign-in and each foreground.
// follow_tz: MMKV cache, synced to the server prefs (allow-listed in migration 0014).
import { useEffect, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { prefs as kv } from './mmkv';
import { decideTimezone } from './time';
import { deviceTimezone } from './profile';
import { useMyProfile, useUpdateMyProfile } from './phase2Hooks';
import { useAuth } from './AppProvider';
import { placeFromTz } from './place';
import { savePrefs } from './prefsSync';

const FOLLOW_KEY = 'follow_tz';
const KEPT_KEY = 'tz.kept.for';
/** undefined until the user has answered the banner once: we never change someone's time zone without asking first. */
export const getFollowTz = (): boolean | undefined => { try { return kv.getBool(FOLLOW_KEY); } catch { return undefined; } };
export const setFollowTz = (on: boolean) => { try { kv.set(FOLLOW_KEY, on); } catch { /* best effort */ } savePrefs({ follow_tz: on }); };
const getKept = (): string | null => { try { return kv.getString(KEPT_KEY) ?? null; } catch { return null; } };
export const setKeptFor = (tz: string) => { try { kv.set(KEPT_KEY, tz); } catch { /* best effort */ } };

export const cityOf = (tz: string): string => placeFromTz(tz) || tz.replace(/_/g, ' ');

export type TzUi = { kind: 'none' } | { kind: 'ask'; device: string; old: string } | { kind: 'status'; text: string };
let state: TzUi = { kind: 'none' };
const listeners = new Set<() => void>();
export const setTzUi = (s: TzUi) => { state = s; listeners.forEach((l) => l()); };
export const getTzUi = () => state;
export function useTzUi(): TzUi {
  return useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, getTzUi, getTzUi);
}

/** Mount once (Gate). Silent follow when follow_tz is on, otherwise raises the banner state. */
export function useTimezoneWatcher(): void {
  const { session } = useAuth();
  const { data: profile } = useMyProfile();
  const update = useUpdateMyProfile();
  const [fg, setFg] = useState(0);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') setFg((n) => n + 1); });
    return () => sub.remove();
  }, []);
  const current = profile?.timezone;
  useEffect(() => {
    if (!session || !profile) return;
    const device = deviceTimezone();
    const d = decideTimezone({ device, profile: current, follow: getFollowTz(), keptFor: getKept() });
    if (d === 'auto' && device) {
      update({ timezone: device })
        .then(() => setTzUi({ kind: 'status', text: `Updated to ${cityOf(device)}. Farbeat follows your phone’s time zone.` }))
        .catch((e) => console.warn('[tz] auto update failed', e));
    } else if (d === 'ask' && device && current) setTzUi({ kind: 'ask', device, old: current });
    else if (d === 'none' && state.kind === 'ask') setTzUi({ kind: 'none' });
  }, [session?.user.id, profile, current, fg]); // eslint-disable-line react-hooks/exhaustive-deps
}
