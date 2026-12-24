// The live date's session query, its optimistic writes and presence on the private `date:{couple}` topic.
// The server owns the step; `dates_updated` refreshes everything under qk.dates, and a slow poll covers a missed one.
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { onlineManager, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMyCouple } from './AppProvider';
import { dateBegin, dateReady, dateStep, dateTimer, finishDate, getDateSession } from './datesApi';
import { isSession, newerSession, POLL_MS, stampSession, withStep, type LiveSession } from './dateLive';
import { errorCode, friendlyError } from './errors';
import { supabase } from './supabase';
import { qk } from '../sync/realtime';

const sessionKey = (coupleId: string, id: string) => [...qk.dates(coupleId), 'session', id] as const;

async function fetchSession(id: string): Promise<LiveSession> {
  const sent = Date.now();
  const s = await getDateSession(id);
  if (!isSession(s)) throw new Error('NOT_FOUND');
  return stampSession(s, sent, Date.now());
}

/** An unknown, foreign or malformed id: nothing to wait for. */
export const isGone = (e: unknown) => errorCode(e) === 'NOT_FOUND' || (e as { code?: string } | null)?.code === '22P02';

export function useDateSession(id: string, onScreen: boolean) {
  const coupleId = useMyCouple().data?.couple.id;
  const qc = useQueryClient();
  return useQuery({
    queryKey: sessionKey(coupleId ?? '', id),
    queryFn: async () => {
      const fresh = await fetchSession(id);
      return newerSession(qc.getQueryData<LiveSession>(sessionKey(coupleId ?? '', id)), fresh);
    },
    enabled: !!coupleId && !!id,
    networkMode: 'always',
    retry: (n, e) => n < 1 && !isGone(e),
    refetchInterval: onScreen ? POLL_MS : false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
  });
}

export function useDateActions(id: string, myId: string) {
  const qc = useQueryClient();
  const coupleId = useMyCouple().data?.couple.id ?? '';
  const flying = useRef(new Set<string>());
  const [error, setError] = useState<string | null>(null);

  /** One write per group at a time: a double press does nothing. */
  const run = useCallback(async (group: string, call: () => Promise<unknown>, optimistic?: (s: LiveSession) => LiveSession): Promise<boolean> => {
    if (flying.current.has(group)) return false;
    flying.current.add(group);
    setError(null);
    const key = sessionKey(coupleId, id);
    try {
      await qc.cancelQueries({ queryKey: key });
      const was = qc.getQueryData<LiveSession>(key);
      const applied = !!(optimistic && was);
      if (optimistic && was) qc.setQueryData<LiveSession>(key, optimistic(was));
      try {
        const sent = Date.now();
        const res = await call();
        if (isSession(res)) {
          await qc.cancelQueries({ queryKey: key });
          const answer = stampSession(res, sent, Date.now());
          qc.setQueryData<LiveSession>(key, (cached) => newerSession(cached, answer));
        } else await qc.invalidateQueries({ queryKey: qk.dates(coupleId) });
        return true;
      } catch (e) {
        if (applied && was) qc.setQueryData<LiveSession>(key, (cached) => newerSession(cached, was));
        setError(friendlyError(e));
        void qc.invalidateQueries({ queryKey: key });
        return false;
      }
    } finally {
      flying.current.delete(group);
    }
  }, [qc, coupleId, id]);

  return {
    error,
    step: (from: number, to: number) => run('step', () => dateStep(id, from, to), (s) => withStep(s, to, myId, Date.now())),
    finish: () => run('step', () => finishDate(id), (s) => withStep(s, s.step_count + 1, myId, Date.now())),
    timer: (step: number, action: 'start' | 'pause' | 'reset') => run('timer', () => dateTimer(id, step, action)),
    ready: () => run('ready', () => dateReady(id), (s) => ({ ...s, me_ready: true })),
    begin: () => run('ready', () => dateBegin(id)),
  };
}

/** Who else is on the date topic. `here` is null until the channel has told us. */
export function useDatePresence(coupleId: string | undefined, myId: string, enabled: boolean, onJoined: () => void) {
  const [state, setState] = useState<{ here: boolean | null; seen: boolean }>({ here: null, seen: false });
  const joined = useRef(onJoined);
  joined.current = onJoined;

  useEffect(() => {
    if (!coupleId || !myId || !enabled) return;
    let alive = true;
    let channel: ReturnType<typeof supabase.channel> | null = null;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let active = AppState.currentState !== 'background';
    const topic = `date:${coupleId}`;

    const connect = async () => {
      if (retry) { clearTimeout(retry); retry = null; }
      // A channel left over from a moment ago would be handed back already subscribed: remove it first.
      const old = supabase.getChannels().filter((c) => c.topic === `realtime:${topic}`);
      channel = null;
      for (const c of old) await supabase.removeChannel(c);
      if (!alive) return;
      await supabase.realtime.setAuth().catch(() => {});
      if (!alive) return;
      const ch = supabase.channel(topic, { config: { private: true, presence: { key: myId } } });
      channel = ch;
      ch.on('presence', { event: 'sync' }, () => {
        if (!alive || channel !== ch) return;
        const here = Object.keys(ch.presenceState()).some((k) => k !== myId);
        setState((s) => ({ here, seen: s.seen || here }));
      });
      ch.subscribe((status: string) => {
        if (!alive || channel !== ch) return;
        if (status === 'SUBSCRIBED') {
          if (active) void ch.track({ on: true }).catch(() => {});
          joined.current();
        } else if ((status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') && !retry) {
          setState((s) => ({ here: null, seen: s.seen }));
          retry = setTimeout(() => { retry = null; void connect(); }, 5000);
        }
      });
    };

    void connect();
    const app = AppState.addEventListener('change', (next) => {
      active = next === 'active';
      if (!channel || channel.state !== 'joined') { if (active) void connect(); return; }
      if (active) void channel.track({ on: true }).catch(() => {});
      else if (next === 'background') void channel.untrack().catch(() => {});
    });
    let online = onlineManager.isOnline();
    const net = onlineManager.subscribe((next) => {
      const back = next && !online;
      online = next;
      if (back) void connect();
    });

    return () => {
      alive = false;
      if (retry) clearTimeout(retry);
      app.remove();
      net();
      if (channel) { void channel.untrack().catch(() => {}); void supabase.removeChannel(channel); }
    };
  }, [coupleId, myId, enabled]);

  return state;
}
