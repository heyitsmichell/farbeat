import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { configurePurchases, identifyPurchaser, logOutPurchaser } from './purchases';
import { fetchMyCouple } from './data';
import { subscribeCouple } from '../sync/realtime';
import { startOutboxTriggers } from '../sync/outboxClient';
import { useWidgetSync } from './useWidgetSync';
import { clearWidgetCredentialsEverywhere, ensureWidgetCredentials } from '../widgets/credentials';
import { haptics } from '../theme/haptics';
import { fetchMySharingPrefs, resetAcks } from './phase2Api';
import { setSharePresence } from '../sync/presence';
import { clearLocalPrefs, hydratePrefs, startPrefsFlushOnBackground } from './prefsSync';
import { registerPushIfGranted } from './pushRegistration';

const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: 2 } } });

type AuthCtx = { session: Session | null; loading: boolean };
const Ctx = createContext<AuthCtx>({ session: null, loading: true });
export const useAuth = () => useContext(Ctx);

function Inner({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const lastUid = useRef<string | null>(null);

  useEffect(() => {
    configurePurchases();
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setLoading(false); });
    const { data: sub } = supabase.auth.onAuthStateChange((e, s) => {
      setSession(s);
      // Sign-out / delete-account: wipe the widget token (revocation needs a session, so best effort).
      if (s?.user.id) lastUid.current = s.user.id;
      if (e === 'SIGNED_OUT') { void clearWidgetCredentialsEverywhere(); resetAcks(); void logOutPurchaser(); clearLocalPrefs(lastUid.current); lastUid.current = null; queryClient.clear(); }
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!session) return;
    identifyPurchaser(session.user.id).catch(() => {}); // Pro comes back: RevenueCat app user id = Supabase uid
    void registerPushIfGranted(session.user.id); // new install = new token
    startPrefsFlushOnBackground();
    hydratePrefs(session.user.id).catch(() => {}); // server prefs -> MMKV/theme
    return startOutboxTriggers();
  }, [session?.user.id]);

  const { data: pair } = useQuery({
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
    if (active) void ensureWidgetCredentials(pair?.partner?.display_name ?? 'Your person');
    else if (pair === null || pair?.couple.status === 'archived') void clearWidgetCredentialsEverywhere();
  }, [session?.user.id, active, pair === null, pair?.couple.status, pair?.partner?.display_name]);

  useWidgetSync(active ? pair : null, session?.user.id);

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
  });
}
