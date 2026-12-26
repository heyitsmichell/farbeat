import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { QueryClient, QueryClientProvider, focusManager, onlineManager, useQuery } from '@tanstack/react-query';
import NetInfo from '@react-native-community/netinfo';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { loadFirstSession } from './firstSession';
import { configurePurchases, identifyPurchaser, logOutPurchaser } from './purchases';
import { fetchMyCouple } from './data';
import { disposeListenChannel } from './listenApi';
import { forgetMaps } from './mapStore';
import { forgetPendingCities } from './pendingCity';
import { subscribeCouple } from '../sync/realtime';
import { setOutboxUser, startOutboxTriggers, wipeOutbox } from '../sync/outboxClient';
import { useWidgetSync } from './useWidgetSync';
import { useDistanceWidget } from './useDistanceWidget';
import { clearWidgetCredentialsEverywhere, ensureWidgetCredentials, signOutWidgets, widgetsSignedIn } from '../widgets/credentials';
import { haptics } from '../theme/haptics';
import { fetchMySharingPrefs, resetAcks } from './phase2Api';
import { setSharePresence } from '../sync/presence';
import { clearLocalPrefs, hydratePrefs, startPrefsFlushOnBackground } from './prefsSync';
import { registerPushIfGranted } from './pushRegistration';

// QA-E04: bring the app to the front and the queries refetch.
if (Platform.OS !== 'web') focusManager.setEventListener((handle) => { const sub = AppState.addEventListener('change', (s) => handle(s === 'active')); return () => sub.remove(); });

// QA-O59: tell react-query when the device is offline so queries pause/fail fast and resume on reconnect.
onlineManager.setEventListener((setOnline) => NetInfo.addEventListener((s) => setOnline(!!s.isConnected)));

const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: 2 }, mutations: { networkMode: 'always' } } }); // QA-P2-221: offline actions fail at once instead of pausing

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
    const stopFirstLoad = loadFirstSession(() => supabase.auth.getSession(), (s) => {
      setSession(s);
      if (s) { lastUid.current = s.user.id; widgetsSignedIn(); }
      setLoading(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((e, s) => {
      if (e === 'INITIAL_SESSION' && !s) return; // may only mean the store was unreadable: the first load decides
      if (e === 'SIGNED_IN' && s) { stopFirstLoad(); setLoading(false); }
      setSession(s);
      // Sign-out / delete-account: the widget token was revoked before signOut (signOutEverywhere); here only wipe local copies.
      if (s?.user.id) { lastUid.current = s.user.id; widgetsSignedIn(); }
      // R18-05: widgets show 'Signed out' (no partner data), not a frozen copy of the last card.
      if (e === 'SIGNED_OUT') { void signOutWidgets(); void wipeOutbox(); forgetMaps(); forgetPendingCities(); resetAcks(); void logOutPurchaser(); clearLocalPrefs(lastUid.current); lastUid.current = null; queryClient.clear(); }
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
    identifyPurchaser(session.user.id).catch(() => {}); // Pro comes back: RevenueCat app user id = Supabase uid
    void registerPushIfGranted(session.user.id); // new install = new token
    startPrefsFlushOnBackground();
    hydratePrefs(session.user.id).catch(() => {}); // server prefs -> MMKV/theme
    return startOutboxTriggers();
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

  // Widget token: mint on sign-in / pairing (re-mint is throttled to 80 days); clear when the couple is gone (unpair).
  const active = pair?.couple.status === 'active';
  useEffect(() => {
    if (!session) return;
    if (active) {
      const ensure = () => void ensureWidgetCredentials(pair?.partner?.display_name ?? 'Your person');
      ensure();
      // A heart refused while we were away removes the native token: mint again on return.
      const sub = AppState.addEventListener('change', (s) => { if (s === 'active') ensure(); });
      return () => sub.remove();
    }
    // Only when the couple query succeeded and says there is no couple: an error must never wipe credentials (C-01).
    if ((pairOk && pair === null) || pair?.couple.status === 'archived') void clearWidgetCredentialsEverywhere();
  }, [session?.user.id, active, pairOk, pair === null, pair?.couple.status, pair?.partner?.display_name]);

  // Our world: the saved map goes when the couple does.
  useEffect(() => { if (session && pairOk && !active) forgetMaps(); }, [session?.user.id, active, pairOk]);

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
