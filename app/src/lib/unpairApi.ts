// Unpair + "your person left" data layer. RPCs: public.unpair_couple(), public.get_my_ended_couple() (migration 0020).
import { useQuery } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { supabase } from './supabase';
import { requireSession } from './requireSession';
import { prefs } from './mmkv';
import { useAuth, useMyCouple } from './AppProvider';

export const ENDED_WINDOW_DAYS = 30;

export type EndedCouple = { couple_id: string; partner_name: string | null; archived_at: string; left_by_me: boolean };

/** Calls public.unpair_couple(), then drops every cached couple row so nothing shared lingers on screen. */
export async function unpairAndClear(client: Pick<QueryClient, 'removeQueries' | 'resetQueries' | 'invalidateQueries'>, rpc: (fn: string) => PromiseLike<{ error: unknown }> = (fn) => supabase.rpc(fn)): Promise<void> {
  const { error } = await rpc('unpair_couple');
  if (error) throw error;
  // Same data signOut clears (the whole cache), but we stay signed in, so keep only what is about the person.
  client.removeQueries({ predicate: (q) => !['my-profile', 'ended-couple', 'my-couple'].includes(q.queryKey[0] as string) });
  // Reset, not removed: a removed query tells nobody, so the root gate and the widgets never saw the unpair.
  await client.resetQueries({ queryKey: ['my-couple'] });
  await client.invalidateQueries({ queryKey: ['ended-couple'] });
}

export async function fetchEndedCouple(): Promise<EndedCouple | null> {
  await requireSession();
  const { data, error } = await supabase.rpc('get_my_ended_couple');
  if (error) throw error;
  const row = (Array.isArray(data) ? data[0] : data) as EndedCouple | undefined;
  return row ?? null;
}

/** Only ask once we know there is no active couple (signed in, couple query settled, empty or archived). */
export function endedCoupleEnabled(signedIn: boolean, coupleSettled: boolean, couple: { couple: { status: string } } | null | undefined): boolean {
  // 'pending' too: an unpaired person's app creates a fresh invite (pending couple) right away, which hid partner-left (R7-01).
  return signedIn && coupleSettled && (!couple || couple.couple.status === 'archived' || couple.couple.status === 'pending');
}

const seenKey = (coupleId: string) => `partnerLeftSeen:${coupleId}`;
export const hasSeenEnded = (coupleId: string): boolean => prefs.getBool(seenKey(coupleId)) === true;
export const markEndedSeen = (coupleId: string): void => prefs.set(seenKey(coupleId), true);
/** Last day the person can still read shared memories. */
export const deletionDate = (archivedAt: string): Date => new Date(new Date(archivedAt).getTime() + ENDED_WINDOW_DAYS * 86400000);

/** The archived space the signed-in person was left in, or null. `seen` is true once partner-left was shown for it. */
export function useEndedCouple() {
  const { session } = useAuth();
  const mine = useMyCouple();
  const q = useQuery({
    queryKey: ['ended-couple', session?.user.id],
    queryFn: fetchEndedCouple,
    enabled: endedCoupleEnabled(!!session, mine.isSuccess, mine.data),
    networkMode: 'always',
  });
  const ended = q.data ?? null;
  return { ...q, ended, seen: ended ? hasSeenEnded(ended.couple_id) : false };
}

// ---- Report a problem (used by settings/report.tsx; kept here so it is testable without a screen)
export type ReportInput = { text: string; includeLogs: boolean; platform: string; version: string };
type SentryLike = {
  getClient: () => { getOptions: () => { dsn?: string; enabled?: boolean } } | undefined;
  withScope: (cb: (scope: { setTags: (t: Record<string, string>) => void; clearBreadcrumbs: () => void }) => void) => void;
  captureFeedback: (f: { message: string }) => string;
};
export const REPORT_MAX = 2000;

/** Sends to Sentry user feedback when Sentry is live, otherwise returns a mailto URL for the caller to open. */
export function sendReport(input: ReportInput, sentry: SentryLike, supportEmail: string): { via: 'sentry' } | { via: 'mailto'; url: string } {
  const message = input.text.trim().slice(0, REPORT_MAX);
  const opts = sentry.getClient()?.getOptions();
  if (opts?.dsn && opts.enabled !== false) {
    sentry.withScope((scope) => {
      scope.setTags({ platform: input.platform, app_version: input.version, source: 'settings_report' });
      if (!input.includeLogs) scope.clearBreadcrumbs();
      sentry.captureFeedback({ message });
    });
    return { via: 'sentry' };
  }
  const body = `${message}\n\n---\nFarbeat ${input.version} (${input.platform})`;
  return { via: 'mailto', url: `mailto:${supportEmail}?subject=${encodeURIComponent('Farbeat problem report')}&body=${encodeURIComponent(body)}` };
}
