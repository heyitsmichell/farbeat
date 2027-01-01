// Your Mochi colour (CONTRACT-mochi-colours-2026-12-30, section 4). Each person picks their own; the partner's phone
// refetches on the `profile_changed` broadcast. Pure rules live in theme/tokens.ts (resolveMochiColours).
import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from './supabase';
import { useAuth, useMyCouple } from './AppProvider';
import { useMyProfile } from './phase2Hooks';
import type { Profile } from './data';
import { isMochiColourKey, isMochiWearKey, resolveMochiColours, resolveMochiWear, type MochiColourKey, type MochiWear, type MochiWearKey } from '../theme/tokens';

/** Save what my Mochi wears. null = nothing. Errors: INVALID_ITEM, PRO_REQUIRED (feature mochi_wear), RATE_LIMITED, NO_PROFILE, UNAUTHENTICATED. */
export async function setMochiWear(item: MochiWearKey | null): Promise<void> {
  const { error } = await supabase.rpc('set_mochi_wear', { p_wear: item });
  if (error) throw error;
}

/** Save my colour. null = back to the default. Errors: INVALID_COLOR, RATE_LIMITED, UNAUTHENTICATED. */
export async function setMochiColour(colour: MochiColourKey | null): Promise<void> {
  const { error } = await supabase.rpc('set_mochi_colour', { p_colour: colour });
  if (error) throw error;
}

/**
 * The colours this phone shows, and what each Mochi wears: `me` for my Mochi, `them` for my partner's, and my own pick (null = not picked).
 * `loaded` is false until my profile has arrived, so a screen can tell "not picked" from "not loaded yet";
 * `failed` is true when loading it failed.
 */
export function useMochiColours(): { me: string; them: string; mine: MochiColourKey | null; theirs: MochiColourKey | null; meWear: MochiWear | null; themWear: MochiWear | null; wearing: MochiWearKey | null; loaded: boolean; failed: boolean } {
  // Optional chaining: some screen tests mock these hooks without a query result.
  const q = useMyProfile();
  const profile = q?.data;
  const pair = useMyCouple()?.data;
  const mine = isMochiColourKey(profile?.mochi_colour) ? profile!.mochi_colour as MochiColourKey : null;
  const raw = pair?.partner?.mochi_colour;
  const theirs = isMochiColourKey(raw) ? raw : null;
  const colours = resolveMochiColours(mine, theirs);
  const worn = profile?.mochi_wear;
  // meWear and themWear go straight into <Mochi wear>; a vibe changes the body colour only, never these.
  return { ...colours, ...resolveMochiWear(worn, pair?.partner?.mochi_wear, colours), wearing: isMochiWearKey(worn) ? worn : null, mine, theirs, loaded: profile != null, failed: !!q?.isError && profile == null };
}

/** Shows a change to my profile at once, saves it, and puts the old value back if saving fails (then rethrows). */
function useProfilePick<K extends 'mochi_colour' | 'mochi_wear'>(field: K, save: (v: Profile[K] & (string | null)) => Promise<void>) {
  const userId = useAuth().session?.user.id;
  const qc = useQueryClient();
  return useCallback(async (value: Profile[K] & (string | null)) => {
    const key = ['my-profile', userId];
    // A refetch still running from the last change holds the older value and would flick it back on.
    void qc.cancelQueries({ queryKey: key });
    const before = qc.getQueryData<Profile | null>(key);
    if (before) qc.setQueryData<Profile | null>(key, { ...before, [field]: value });
    try {
      await save(value);
    } catch (e) {
      // Only undo what we changed: with nothing cached there was no early value to take back. Only this field, so a
      // colour saved meanwhile stays.
      if (before) qc.setQueryData<Profile | null>(key, (now) => ({ ...(now ?? before), [field]: before[field] }));
      throw e;
    } finally {
      void qc.invalidateQueries({ queryKey: ['my-profile'] });
    }
  }, [qc, userId, field, save]);
}

/** Returns pick(colour). */
export function useSetMochiColour(): (colour: MochiColourKey | null) => Promise<void> {
  return useProfilePick('mochi_colour', setMochiColour as (v: string | null) => Promise<void>);
}

/** Returns wear(item). */
export function useSetMochiWear(): (item: MochiWearKey | null) => Promise<void> {
  return useProfilePick('mochi_wear', setMochiWear as (v: string | null) => Promise<void>);
}
