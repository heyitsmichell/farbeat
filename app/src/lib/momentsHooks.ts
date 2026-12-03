import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useAuth, useMyCouple } from './AppProvider';
import { prefs } from './mmkv';
import { savePrefs } from './prefsSync';
import { AWAY_MIN_MS, awayRows, shouldShowAway, wakeWindow } from './digest';
import { fetchAnchorTimezone, fetchAwaySummary, fetchMonthRows, fetchOurDates, fetchWhileYouSlept } from './momentsApi';
import { monthRange, summarizeMonth, type Recap } from './recap';
import { useMyProfile } from './phase2Hooks';

const seenKey = (uid: string) => `digest.seen.${uid}`;

/** The "while you slept" digest for this wake-day, or null (nothing happened, not morning yet, already seen). */
export function useDigest(now: Date, force?: boolean) {
  const { session } = useAuth();
  const { data: pair } = useMyCouple();
  const { data: me } = useMyProfile();
  const uid = session?.user.id;
  const partner = pair?.partner;
  const tz = me?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  const w = wakeWindow(now, tz, me?.sleep_start, me?.sleep_end);
  const seen = (() => { try { return uid && w ? prefs.getString(seenKey(uid)) === w.wakeDay : false; } catch { return false; } })();
  const q = useQuery({
    queryKey: ['digest', pair?.couple.id, w?.wakeDay],
    enabled: !!pair && !!partner && !!uid && !!w && (!seen || !!force),
    staleTime: Infinity,
    queryFn: () => fetchWhileYouSlept({ coupleId: pair!.couple.id, myId: uid!, partnerId: partner!.id, partnerName: partner!.display_name ?? 'Your person', startMs: w!.startMs, endMs: w!.endMs }),
  });
  const markSeen = () => { try { if (uid && w) { prefs.set(seenKey(uid), w.wakeDay); savePrefs({ digest_seen_at: w.wakeDay }); } } catch { /* best effort */ } };
  return { digest: q.data ?? null, wakeDay: w?.wakeDay, markSeen };
}

export function useAnchorTz(): string | undefined {
  const { data: pair } = useMyCouple();
  return useQuery({ queryKey: ['anchor-tz', pair?.couple.id], enabled: !!pair, staleTime: Infinity, queryFn: () => fetchAnchorTimezone(pair!.couple.id) }).data;
}

export function useRecap(year: number, month0: number, tz: string | undefined): { recap: Recap | null; isLoading: boolean; isError: boolean } {
  const { session } = useAuth();
  const { data: pair } = useMyCouple();
  const q = useQuery({
    queryKey: ['recap', pair?.couple.id, year, month0, tz],
    enabled: !!pair && !!tz && !!session,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const range = monthRange(year, month0, tz!);
      return summarizeMonth(await fetchMonthRows(pair!.couple.id, range.startMs, range.endMs), session!.user.id, tz!, range);
    },
  });
  return { recap: q.data ?? null, isLoading: q.isLoading, isError: q.isError };
}

const lastActiveKey = (uid: string) => `away.lastActive.${uid}`;
const awayDismissKey = (uid: string) => `away.dismissedFor.${uid}`;
const readNum = (k: string): number | null => { try { const v = prefs.getString(k); const n = v ? Number(v) : NaN; return Number.isFinite(n) ? n : null; } catch { return null; } };

/** "While you were away": stamps the time the app goes to the background, and on return after 8 h or more asks the server what arrived. */
export function useAway(digestShowing: boolean) {
  const { session } = useAuth();
  const { data: pair } = useMyCouple();
  const uid = session?.user.id;
  const [gap, setGap] = useState<{ since: number; awayMs: number } | null>(null);
  const [dismissed, setDismissed] = useState(false);
  useEffect(() => {
    if (!uid) return;
    const evaluate = () => {
      const last = readNum(lastActiveKey(uid)); const now = Date.now();
      if (last != null && now - last >= AWAY_MIN_MS && readNum(awayDismissKey(uid)) !== last) { setGap({ since: last, awayMs: now - last }); setDismissed(false); }
    };
    const mark = () => { try { prefs.set(lastActiveKey(uid), String(Date.now())); } catch { /* best effort */ } };
    evaluate();
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') evaluate(); else mark(); });
    return () => { mark(); sub.remove(); };
  }, [uid]);
  const q = useQuery({ queryKey: ['away', pair?.couple.id, gap?.since], enabled: !!pair?.partner && !!uid && !!gap, staleTime: Infinity, queryFn: () => fetchAwaySummary(gap!.since) });
  const rows = q.data ? awayRows(q.data) : [];
  const show = shouldShowAway({ awayMs: gap?.awayMs ?? null, itemCount: rows.length, digestShowing, dismissed });
  const dismiss = () => { setDismissed(true); try { if (uid && gap) prefs.set(awayDismissKey(uid), String(gap.since)); } catch { /* best effort */ } };
  return { rows: show ? rows : [], dismiss };
}

export function useOurDates() {
  const { session } = useAuth();
  const { data: pair } = useMyCouple();
  const uid = session?.user.id;
  return useQuery({ queryKey: ['our-dates', pair?.couple.id], enabled: !!pair && !!uid, staleTime: 60_000, queryFn: () => fetchOurDates(pair!.couple.id, uid!, pair!.partner?.id) });
}
