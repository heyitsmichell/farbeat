// Your Mochi colour (CONTRACT-mochi-colours-2026-12-30, section 4). Each person picks their own; the partner's phone
// refetches on the `profile_changed` broadcast. Pure rules live in theme/tokens.ts (resolveMochiColours).
import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from './supabase';
import { useAuth, useMyCouple } from './AppProvider';
import { useMyProfile } from './phase2Hooks';
import type { Profile } from './data';
import { isMochiColourKey, resolveMochiColours, type MochiColourKey } from '../theme/tokens';

/** Save my colour. null = back to the default. Errors: INVALID_COLOR, RATE_LIMITED, UNAUTHENTICATED. */
export async function setMochiColour(colour: MochiColourKey | null): Promise<void> {
  const { error } = await supabase.rpc('set_mochi_colour', { p_colour: colour });
  if (error) throw error;
}

/**
 * The colours this phone shows: `me` for my Mochi, `them` for my partner's, and my own pick (null = not picked).
 * `loaded` is false until my profile has arrived, so a screen can tell "not picked" from "not loaded yet";
 * `failed` is true when loading it failed.
 */
export function useMochiColours(): { me: string; them: string; mine: MochiColourKey | null; theirs: MochiColourKey | null; loaded: boolean; failed: boolean } {
  // Optional chaining: some screen tests mock these hooks without a query result.
  const q = useMyProfile();
  const profile = q?.data;
  const pair = useMyCouple()?.data;
  const mine = isMochiColourKey(profile?.mochi_colour) ? profile!.mochi_colour as MochiColourKey : null;
  const raw = pair?.partner?.mochi_colour;
  const theirs = isMochiColourKey(raw) ? raw : null;
  return { ...resolveMochiColours(mine, theirs), mine, theirs, loaded: profile != null, failed: !!q?.isError && profile == null };
}

/** Returns pick(colour): shows the new colour at once, saves it, and puts the old one back if saving fails (then rethrows). */
export function useSetMochiColour() {
  const userId = useAuth().session?.user.id;
  const qc = useQueryClient();
  return useCallback(async (colour: MochiColourKey | null) => {
    const key = ['my-profile', userId];
    const before = qc.getQueryData<Profile | null>(key);
    if (before) { const next: Profile = { ...before, mochi_colour: colour }; qc.setQueryData(key, next); }
    try {
      await setMochiColour(colour);
    } catch (e) {
      // Only undo what we changed: with nothing cached there was no early colour to take back.
      if (before) qc.setQueryData<Profile | null>(key, before);
      throw e;
    } finally {
      void qc.invalidateQueries({ queryKey: ['my-profile'] });
    }
  }, [qc, userId]);
}
