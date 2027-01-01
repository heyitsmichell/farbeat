// Own-profile writes. Owner-updatable columns (rls.sql grant): display_name, avatar_path, timezone, sleep_start, sleep_end,
// do_not_wake, weather_lat, weather_lon (+ share_* from Phase 2). Coordinates are coarse: numeric(4,1) = 1 decimal (~11 km).
import { supabase } from './supabase';
import { requireSession } from './requireSession';
import type { Profile } from './data';

export type ProfilePatch = Partial<{
  display_name: string; timezone: string; sleep_start: string; sleep_end: string; weather_lat: number | null; weather_lon: number | null;
}>;

/** Round to 1 decimal (column is numeric(4,1); privacy rule: coarse coordinates only). */
export const roundCoord = (n: number): number => Math.round(n * 10) / 10;

/** True when the profile has no usable display name (first-run setup). */
export function needsProfileSetup(profile: Pick<Profile, 'display_name'> | null | undefined): boolean {
  return !profile || !profile.display_name || profile.display_name.trim().length === 0;
}

export const deviceTimezone = (): string | null => {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || null; } catch { return null; }
};

/** Normalize a patch: trim name, round/validate coords (both or neither; null clears), HH:MM times. Pure. */
export function sanitizeProfilePatch(p: ProfilePatch): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (p.display_name !== undefined) out.display_name = p.display_name.trim().slice(0, 40);
  if (p.timezone !== undefined && p.timezone) out.timezone = p.timezone;
  for (const k of ['sleep_start', 'sleep_end'] as const) {
    const v = p[k];
    if (v !== undefined && /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(v)) out[k] = v.slice(0, 5);
  }
  for (const [k, lim] of [['weather_lat', 90], ['weather_lon', 180]] as const) {
    const v = p[k];
    if (v === null) out[k] = null;
    else if (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= lim) out[k] = roundCoord(v);
  }
  return out;
}

const COLS = 'id, display_name, timezone, sleep_start, sleep_end, weather_lat, weather_lon, share_felt_receipts, share_presence, mochi_colour, mochi_wear';
export async function fetchMyProfile(userId: string): Promise<Profile | null> {
  await requireSession();
  const { data, error } = await supabase.from('profiles').select(COLS).eq('id', userId).maybeSingle();
  if (error) throw error;
  return (data as Profile | null) ?? null;
}

export async function updateMyProfile(patch: ProfilePatch): Promise<void> {
  const { data: s } = await supabase.auth.getSession();
  const uid = s.session?.user.id;
  if (!uid) throw new Error('UNAUTHENTICATED');
  const clean = sanitizeProfilePatch(patch);
  if (!Object.keys(clean).length) return;
  const { error } = await supabase.from('profiles').update(clean).eq('id', uid);
  if (error) throw error;
}
