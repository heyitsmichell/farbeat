import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { QueryClient, QueryClientProvider, focusManager, onlineManager, useQuery } from '@tanstack/react-query';
import NetInfo from '@react-native-community/netinfo';
import type { Session } from '@supabase/supabase-js';
import { readStoredSession, supabase } from './supabase';
import { loadFirstSession } from './firstSession';
import { configurePurchases, identifyPurchaser, logOutPurchaser } from './purchases';
import { fetchMyCouple } from './data';
import { disposeListenChannel } from './listenApi';
import { forgetMaps } from './mapStore';
import { forgetPendingCities } from './pendingCity';
import { setPendingInvite } from '../gate';
import { subscribeCouple } from '../sync/realtime';
import { flushOutbox, setOutboxUser, startOutboxTriggers, wipeOutbox } from '../sync/outboxClient';
import { useWidgetSync } from './useWidgetSync';
import { useDistanceWidget } from './useDistanceWidget';
import { useClearWidgetsWhenUnpaired } from './useUnpairedWidgets';
import { ensureWidgetCredentials, signOutWidgets, widgetsSignedIn } from '../widgets/credentials';
import { haptics } from '../theme/haptics';
import { fetchMySharingPrefs, resetAcks } from './phase2Api';
import { setSharePresence } from '../sync/presence';
import { forgetChecked } from './checkedCopies';
import { clearLocalPrefs, hydratePrefs, startPrefsFlushOnBackground } from './prefsSync';
import { registerPushIfGranted } from './pushRegistration';
import { t } from '../i18n';

// QA-E04: bring the app to the front and the queries refetch.
if (Platform.OS !== 'web') focusManager.setEventListener((handle) => { const sub = AppState.addEventListener('change', (s) => handle(s === 'active')); return () => sub.remove(); });

// QA-O59: tell react-query when the device is offline so queries pause/fail fast and resume on reconnect.
onlineManager.setEventListener((setOnline) => NetInfo.addEventListener((s) => setOnline(!!s.isConnected)));

const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: 2 }, mutations: { networkMode: 'always' } } }); // QA-P2-221: offline actions fail at once instead of pausing

// hydratePrefs answers false both for "nothing saved yet" and "no network": then ask whether the server answers.
async function loadPrefs(uid: string): Promise<boolean> {
  if (await hydratePrefs(uid)) return true;
  const { data, error } = await supabase.from('user_prefs').select('prefs').eq('user_id', uid).maybeSingle();
  if (error) return false;
  return Object.keys(data?.prefs ?? {}).length ? hydratePrefs(uid) : true;
}

/**
 * What a signed-in start asks the network for. QA-P2-282: after an offline start these failed and the user id never
 * changes, so what failed runs again when the connection or the login is back, until it has worked once.
 */
function startSignedInSetup(uid: string): () => void {
  let todo: (() => Promise<boolean>)[] = [
    () => identifyPurchaser(uid).then(() => true), // Pro comes back: RevenueCat app user id = Supabase uid
    () => registerPushIfGranted(uid).then((r) => r.ok || r.reason === 'not_granted'), // new install = new token
    () => loadPrefs(uid), // server prefs -> MMKV/theme
  ];
  let stopped = false;
  let running = false;
  let again = false;
  const run = async () => {
    if (stopped || !todo.length) return;
    if (running) { again = true; return; } // the connection came back while an offline try was still waiting
    running = true;
    do {
      again = false;
      const done = await Promise.all(todo.map((step) => Promise.resolve().then(step).catch(() => false)));
      todo = todo.filter((_, i) => !done[i]);
    } while (again && !stopped && todo.length);
    running = false;
  };
  const offOnline = onlineManager.subscribe((online) => { if (online) void run(); });
  const { data: auth } = supabase.auth.onAuthStateChange((e) => {
    if (e === 'SIGNED_OUT') stopped = true; // never register a push token for someone who has left
    if (e === 'TOKEN_REFRESHED') setTimeout(() => void run(), 0); // outside auth-js’s callback
  });
  void run();
  return () => { stopped = true; offOnline(); auth.subscription.unsubscribe(); };
}

type AuthCtx = { session: Session | null; loading: boolean };
const Ctx = createContext<AuthCtx>({ session: null, loading: true });
export const useAuth = () => useContext(Ctx);

function Inner({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const lastUid = useRef<string | null>(null);

  useEffect(() => {
    configurePurchases();
    // QA-P2-269: keeps loading while the Keychain cannot be read (app started on a locked phone).
    const stopFirstLoad = loadFirstSession(() => supabase.auth.getSession(), readStoredSession, (s) => {
      setSession(s);
      if (s) { lastUid.current = s.user.id; widgetsSignedIn(); }
      setLoading(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((e, s) => {
      if (e === 'INITIAL_SESSION' && !s) return; // may only mean the store was unreadable: the first load decides
      // These are newer than a first load still waiting: it must not put an older or dead session back.
      if (e === 'SIGNED_OUT' || (s && (e === 'SIGNED_IN' || e === 'TOKEN_REFRESHED' || e === 'PASSWORD_RECOVERY'))) { stopFirstLoad(); setLoading(false); }
      setSession(s);
      // Sign-out / delete-account: the widget token was revoked before signOut (signOutEverywhere); here only wipe local copies.
      if (s?.user.id) { lastUid.current = s.user.id; widgetsSignedIn(); }
      // Back online after a start without network: the failed queries have the same keys, so ask again. Same for what waits to be sent.
      if (e === 'TOKEN_REFRESHED') { onlineManager.setOnline(true); void queryClient.refetchQueries({ predicate: (q) => q.state.status === 'error' }); flushOutbox(); }
      // R18-05: widgets show 'Signed out' (no partner data), not a frozen copy of the last card.
      if (e === 'SIGNED_OUT') { void signOutWidgets(); void wipeOutbox(); forgetMaps(); forgetPendingCities(); setPendingInvite(null); forgetChecked(); resetAcks(); void logOutPurchaser(); clearLocalPrefs(lastUid.current); lastUid.current = null; queryClient.clear(); }
    });
    return () => { stopFirstLoad(); sub.subscription.unsubscribe(); };
  }, []);

  // Supabase on RN: refresh tokens only while the app is in the foreground.
  useEffect(() => {
    if (Platform.OS === 'web') return;
    if (AppState.currentState === 'active') supabase.auth.startAutoRefresh();
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') supabase.auth.startAutoRefresh(); else supabase.auth.stopAutoRefresh();
    });
    return () => { sub.remove(); supabase.auth.stopAutoRefresh(); };
  }, []);

  // Outbox rows belong to one user: scope flushing to this session, drop anyone else's (B-01).
  useEffect(() => { void setOutboxUser(session?.user.id ?? null).catch(() => {}); }, [session?.user.id]);

  useEffect(() => {
    if (!session) return;
    startPrefsFlushOnBackground();
    const stopSetup = startSignedInSetup(session.user.id);
    const stopOutbox = startOutboxTriggers();
    return () => { stopSetup(); stopOutbox(); };
  }, [session?.user.id]);

  const { data: pair, isSuccess: pairOk } = useQuery({
    queryKey: ['my-couple', session?.user.id],
    queryFn: () => fetchMyCouple(session!.user.id),
    enabled: !!session,
  });
  useEffect(() => {
    if (!pair?.couple.id) return;
    return subscribeCouple(pair.couple.id, queryClient, (ev) => {
      // Live and foreground only (push can't carry custom haptics on either OS, ADR-016).
      if (ev === 'tap') haptics.vibeSent();
    }, session?.user.id);
  }, [pair?.couple.id, session?.user.id]);

  // Widget token: mint on sign-in / pairing (re-mint is throttled to 80 days). Cleared below when the couple is gone.
  const active = pair?.couple.status === 'active';
  useEffect(() => {
    if (!session || !active) return;
    const ensure = () => void ensureWidgetCredentials(pair?.partner?.display_name?.trim() || t('map.list.them')); // QA-P2-271
    ensure();
    // A heart refused while we were away removes the native token: mint again on return.
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') ensure(); });
    return () => sub.remove();
  }, [session?.user.id, active, pair?.partner?.display_name]);
  useClearWidgetsWhenUnpaired(session?.user.id, pairOk, pair);

  // Our world: the saved map goes when the couple does.
  useEffect(() => { if (session && pairOk && !active) { forgetMaps(); forgetChecked(); } }, [session?.user.id, active, pairOk]);

  // ADR-023: drop the reused listen room channel when there is no session or the couple is gone (a different couple is handled by acquireListenChannel).
  useEffect(() => {
    if (!session || (pairOk && !active)) void disposeListenChannel();
  }, [session?.user.id, active, pairOk]);

  useWidgetSync(active ? pair : null, session?.user.id);
  useDistanceWidget(active ? pair : null, session?.user.id);

  // Phase 2: my share_presence flag gates whether I am tracked on the couple channel (default on until loaded).
  const { data: prefs } = useQuery({
    queryKey: ['sharing-prefs', session?.user.id],
    queryFn: () => fetchMySharingPrefs(session!.user.id),
    enabled: !!session,
  });
  useEffect(() => { setSharePresence(prefs?.share_presence ?? true); }, [prefs?.share_presence, pair?.couple.id]);

  const value = useMemo(() => ({ session, loading }), [session, loading]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  return <QueryClientProvider client={queryClient}><Inner>{children}</Inner></QueryClientProvider>;
}

/** Current couple + partner; refetched when realtime invalidates ['couple', id]. */
export function useMyCouple() {
  const { session } = useAuth();
  return useQuery({
    queryKey: ['my-couple', session?.user.id],
    queryFn: () => fetchMyCouple(session!.user.id),
    enabled: !!session,
    networkMode: 'always', // run even when offline so the failure surfaces at once (QA-O59)
    retry: (n) => onlineManager.isOnline() && n < 2,
  });
}
