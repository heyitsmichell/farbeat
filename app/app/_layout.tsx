import { useQueryClient } from '@tanstack/react-query';
import { qk } from '../src/sync/realtime';
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createSheetGate, onUpChange, sheetsUp, whenSheetsGone } from '../src/lib/sheetMotion';
import '../src/i18n'; // sets up translations before any screen renders
import * as SplashScreen from 'expo-splash-screen';
import { useFonts, Fraunces_600SemiBold, Fraunces_500Medium_Italic, Fraunces_600SemiBold_Italic } from '@expo-google-fonts/fraunces';
import { Nunito_500Medium, Nunito_600SemiBold, Nunito_700Bold, Nunito_800ExtraBold } from '@expo-google-fonts/nunito';
import { Caveat_600SemiBold } from '@expo-google-fonts/caveat';
import { Stack, ThemeProvider, DefaultTheme, DarkTheme, useRouter, useSegments, usePathname, useGlobalSearchParams } from 'expo-router';
import { useStatusBarOptions } from '../src/components/AppStatusBar';
import { StatusBar } from 'expo-status-bar';
import { Linking, View } from 'react-native';
import * as Notifications from 'expo-notifications';
import { fetchCallProposals } from '../src/lib/togetherApi';
import { fetchLetters } from '../src/lib/delightApi';
import { DATE_NIGHTS_LIVE, DATES_PART2_ROUTES } from '../src/lib/dates';
import { decideTapTarget, foregroundBehavior, isTargetAlreadyOnTop, listenNotificationMatchesCouple, tapNeedsCoupleRefetch } from '../src/lib/notificationsLogic';
import { ErrorScreen, UpdateAvailableSheet } from '../src/components/ErrorScreen';
import { hasPromptedFor, markPromptedFor, openStore, useAppStatus } from '../src/lib/appStatus';
import UpdateRequiredScreen from './update-required';
import MaintenanceScreen from './maintenance';
import { Body, Button, Screen } from '../src/ui';
import { spacing } from '../src/theme/tokens';
import { OutboxDeadNotice } from '../src/components/OutboxDeadNotice';
import { useTheme } from '../src/theme/useTheme';
import * as Sentry from '@sentry/react-native';
import * as Updates from 'expo-updates';
import { sentryLateHooks, sentryOptions } from '../src/lib/sentryConfig';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { HOLD_LEAVES, decideRoute, linkAfterGate, showCoupleError, type WantedLink } from '../src/gate';
import { clearPendingPassword, isGateHeld, releaseGate, useGateHold } from '../src/lib/recoveryHold';
import { useEndedCouple } from '../src/lib/unpairApi';
import { usePendingCity } from '../src/lib/pendingCityHooks';
import { useMyProfile } from '../src/lib/phase2Hooks';
import { useTimezoneWatcher } from '../src/lib/timezoneSync';
import { NotificationsPrompt } from '../src/components/NotificationsPrompt';
import { useVideoOutboxSync } from '../src/lib/videoSend';
import { useBedtimeSync } from '../src/lib/useBedtimeSync';
import { MomentsHost } from '../src/components/MomentsHost';
import { needsProfileSetup } from '../src/lib/profile';
import { AppProvider, useAuth, useMyCouple } from '../src/lib/AppProvider';
import { useProStatus } from '../src/lib/pro';
import { LockGate } from '../src/components/LockScreen';
import { isLockedNow, useLockUp } from '../src/lib/appLock';
import { holdUntilUnlock, setLinkOpener } from '../src/lib/lockGateQueue';
import { prefs } from '../src/lib/mmkv';
import { giftSeenKey, shouldCelebrateGift } from '../src/lib/proLogic';
import { decideWelcome, welcomeDue } from '../src/lib/installState';
import { needsNewOrPaired } from '../src/lib/authProviders';
import { hasSeenWelcome, markSeenWelcome, setNewSpaceAck, useNewSpaceAck } from '../src/lib/authFlow';
import { hasSignedInOnce, markSignedInOnce, setWelcomePending, useWelcomePending } from '../src/lib/welcomeBack';
import { releaseTheme } from '../src/theme/themeHold';

Sentry.init(sentryOptions({ dsn: process.env.EXPO_PUBLIC_SENTRY_DSN, isDev: __DEV__, channel: Updates.channel }));
Object.assign(Sentry.getClient()?.getOptions() ?? {}, sentryLateHooks);

SplashScreen.preventAutoHideAsync().catch(() => {});

// Replaces the library's default (show everything) to keep one push quiet while the app is open.
Notifications.setNotificationHandler({ handleNotification: async (n) => foregroundBehavior(n.request.content.data) });

function Gate() {
  const { c, mode } = useTheme();
  const statusBar = useStatusBarOptions(mode === 'light' ? 'dark' : 'light'); // iOS only
  const base = mode === 'light' ? DefaultTheme : DarkTheme;
  const { session, loading } = useAuth();
  const { data: pair, isLoading: coupleLoading, isError: coupleIsError, refetch: refetchCouple, isFetching: coupleFetching } = useMyCouple();
  // Couple lookup failed and there is nothing cached: do not guess (onboarding/pair) from a network error (C-01).
  // R15-51: stays up through a retry (the query goes back to 'pending' while it refetches) until data arrives.
  const [coupleFailed, setCoupleFailed] = useState(false);
  useEffect(() => {
    if (coupleIsError && pair === undefined) setCoupleFailed(true);
    else if (pair !== undefined || !session) setCoupleFailed(false);
  }, [coupleIsError, pair, session]);
  const coupleErr = showCoupleError({ signedIn: !!session, hasData: pair !== undefined, isError: coupleIsError, hadError: coupleFailed });
  const isLoading = coupleLoading || coupleErr;
  const profileQ = useMyProfile();
  usePendingCity(); // the city picked at About you, once paired
  const segments = useSegments();
  const router = useRouter();
  const pathname = usePathname();
  const pathRef = useRef(pathname); // read at tap time: the tap handler is async
  pathRef.current = pathname;
  const params = useGlobalSearchParams();
  const qc = useQueryClient();
  useBedtimeSync();
  useVideoOutboxSync();
  useTimezoneWatcher(); // follows the phone's zone, or raises the Today banner (no-op until signed in)
  const pro = useProStatus();
  const celebrated = useRef(false);
  const welcomePending = useWelcomePending();
  const newSpaceAck = useNewSpaceAck();
  const ended = useEndedCouple(); // partner unpaired -> show partner-left once
  useEffect(() => { if (session) markSeenWelcome(); else setNewSpaceAck(false); }, [session]);
  // A password still to be set holds the gate. Away from the two pages that can set it, the hold is dropped.
  const gateHeld = useGateHold();
  useEffect(() => {
    if (session && isGateHeld() && !((segments as string[])[0] === '(onboarding)' && HOLD_LEAVES.includes((segments as string[])[1]))) releaseGate();
  }, [session, segments, gateHeld]);
  // Signed in another way: the password typed at sign-up is no longer needed.
  useEffect(() => { if (session && !isGateHeld()) clearPendingPassword(); }, [session]);
  // Once per install: first sign-in for an account that already had a couple -> Welcome back; otherwise just note the sign-in.
  const coupleActive = pair?.couple.status === 'active';
  const welcomeDecision = decideWelcome({ signedIn: !!session, signedInOnce: hasSignedInOnce(), coupleSettled: !(session && isLoading), coupleActive });
  useEffect(() => {
    if (welcomeDecision === 'show') setWelcomePending(true);
    else if (welcomeDecision === 'skip') markSignedInOnce();
  }, [welcomeDecision]);
  // A link opened while offline: the gate unmounts the Stack and the page is lost. Remember it and push it once after
  // the first successful couple load. A gate that appears after that load never remembers anything.
  const wantedLink = useRef<WantedLink | null>(null);
  const coupleLoaded = useRef(false);
  useEffect(() => {
    // This render's values still name the linked page: the Stack goes away only in this commit.
    if (coupleErr && !coupleLoaded.current) wantedLink.current = { pathname, params, segments: segments as string[] };
  }, [coupleErr]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!session) wantedLink.current = null;
    if (pair === undefined || coupleLoaded.current) return;
    coupleLoaded.current = true;
    // The profile may still be failed from the offline start; an active couple already means setup is done.
    const href = linkAfterGate(wantedLink.current, {
      signedIn: !!session, coupleActive: pair?.couple.status === 'active',
      needsProfile: profileQ.isSuccess && needsProfileSetup(profileQ.data), welcomePending: welcomeDue(welcomePending, welcomeDecision),
    });
    wantedLink.current = null;
    // A tick later, so the Stack that just came back is ready. Not cancelled: this runs once.
    const push = () => router.push(href as never);
    if (href) setTimeout(() => { if (isLockedNow()) holdUntilUnlock(push); else push(); }, 0);
  }, [session, pair]); // eslint-disable-line react-hooks/exhaustive-deps
  // No page change while a sheet is up (see sheetMotion): the pushes wait for it, the gate closes it.
  const sheets = useSyncExternalStore(onUpChange, sheetsUp);
  const [sheetRetry, setSheetRetry] = useState(0);
  const [sheetGate] = useState(() => createSheetGate(() => setSheetRetry((n) => n + 1)));
  useEffect(() => sheetGate.stop, [sheetGate]);
  // While the app is locked nothing opens and no page changes (R2-C-01); what arrived meanwhile opens afterwards.
  const lockUp = useLockUp();
  const [heldHref, setHeldHref] = useState<string | null>(null);
  useEffect(() => setLinkOpener(setHeldHref), []);
  // Partner unlock: celebrate once per session; the screen acknowledges it server-side.
  // Gift arrived: celebrate each opened gift once per device (local per-gift flag; there is no server flag for gifts).
  const giftCelebrated = useRef(false);
  useEffect(() => {
    const g = pro.status.gift;
    if (lockUp || gateHeld || sheets || !pro.known || !g || giftCelebrated.current || pair?.couple.status !== 'active' || (segments as string[]).includes('gift-arrived')) return;
    let seen = true;
    try { seen = prefs.getBool(giftSeenKey(g)) === true; } catch { /* storage broken: never nag */ }
    if (shouldCelebrateGift(pro.status, session?.user.id, seen)) { giftCelebrated.current = true; router.push('/gift-arrived' as never); }
  }, [pro.known, pro.status, session?.user.id, pair?.couple.status, segments, router, sheets, gateHeld, lockUp]);
  useEffect(() => {
    if (!lockUp && !gateHeld && !sheets && pro.known && pro.status.celebrate_partner_unlock && pro.status.source !== 'gift' && !celebrated.current && pair?.couple.status === 'active' && !(segments as string[]).includes('pro-unlocked')) {
      celebrated.current = true;
      router.push('/pro-unlocked' as never);
    }
  }, [pro.known, pro.status.celebrate_partner_unlock, pair?.couple.status, segments, router, sheets, gateHeld, lockUp]);

  useEffect(() => {
    if (lockUp || isGateHeld()) return; // read live: it is set before the call that creates the session
    const to = decideRoute({
      loading, signedIn: !!session,
      profileReady: profileQ.isSuccess,
      needsProfile: needsProfileSetup(profileQ.data),
      coupleReady: !(session && isLoading),
      coupleActive: pair?.couple.status === 'active',
      segments: segments as string[],
      welcomePending: welcomeDue(welcomePending, welcomeDecision), // R15-58: same render, no detour through the tabs
      seenWelcome: hasSeenWelcome(),
      askNewOrPaired: !newSpaceAck && needsNewOrPaired({ email: session?.user.email, hasCouple: !!pair, profileNew: needsProfileSetup(profileQ.data) }),
      partnerLeft: !!ended.ended && !ended.ended.left_by_me && !ended.seen,
      endedLoading: ended.isLoading,
    });
    // Sheets close first; this runs again when they are gone and decides from what is true by then.
    if (sheetGate.step(!!to) && to) { releaseTheme(); router.replace(to as never); } // R15-56: the user's look switches in with the new screen
  }, [session, loading, pair, isLoading, segments, profileQ.isSuccess, profileQ.data, router, welcomePending, welcomeDecision, newSpaceAck, ended.ended, ended.seen, ended.isLoading, sheets, sheetRetry, gateHeld, lockUp]);

  // A link held by the lock: after the gate's own decision, once there are pages to open it on.
  useEffect(() => {
    if (!heldHref || lockUp || loading || (session && isLoading)) return;
    setHeldHref(null);
    // Not cancelled by the next render: it runs once.
    setTimeout(() => void whenSheetsGone().then(() => {
      if (isLockedNow()) holdUntilUnlock(() => setHeldHref(heldHref));
      else router.navigate(heldHref as never);
    }), 0);
  }, [heldHref, lockUp, loading, session, isLoading, router]);

  // Your person joined while the app is open: open the space now.
  useEffect(() => {
    const sub = Notifications.addNotificationReceivedListener((n) => {
      if (n.request.content.data?.kind === 'partner_joined') void qc.invalidateQueries({ queryKey: ['my-couple'] });
    });
    return () => sub.remove();
  }, [qc]);

  // Tapping a push: open its target, or "That moment has passed" when a call window closed / a letter is already open.
  const lastTap = Notifications.useLastNotificationResponse();
  const tapHandled = useRef<string | null>(null);
  const tapRefetched = useRef<string | null>(null);
  const tapHeld = useRef<string | null>(null);
  const latestTap = useRef(0);
  const tapContextRef = useRef({
    userId: session?.user.id ?? null,
    coupleId: pair?.couple.id ?? null,
    coupleStatus: pair?.couple.status ?? null,
  });
  useLayoutEffect(() => {
    tapContextRef.current = {
      userId: session?.user.id ?? null,
      coupleId: pair?.couple.id ?? null,
      coupleStatus: pair?.couple.status ?? null,
    };
    latestTap.current += 1;
    return () => { latestTap.current += 1; };
  }, [session?.user.id, pair?.couple.id, pair?.couple.status]);

  useEffect(() => {
    if (!lastTap) return;
    const tapId = lastTap.notification.request.identifier;
    // Locked: the tap takes the one waiting place. This effect handles it after unlock, unless something newer did.
    if (lockUp || isLockedNow()) {
      if (tapHeld.current !== tapId && tapHandled.current !== tapId) {
        tapHeld.current = tapId;
        holdUntilUnlock(() => {}, () => { tapHandled.current = tapId; });
      }
      return;
    }
    if (!session || isGateHeld()) return;
    if (tapRefetched.current !== tapId && tapNeedsCoupleRefetch(lastTap.notification.request.content.data, pair?.couple.status)) {
      tapRefetched.current = tapId;
      void qc.invalidateQueries({ queryKey: ['my-couple'] }); // once active, this runs again and handles the tap
    }
    if (pair?.couple.status !== 'active') return;
    if (tapHandled.current === tapId) return;
    tapHandled.current = tapId;
    const tapUserId = session.user.id;
    const tapCoupleId = pair.couple.id;
    const isCurrentTap = () => latestTap.current === tapSequence
      && tapContextRef.current.userId === tapUserId
      && tapContextRef.current.coupleId === tapCoupleId
      && tapContextRef.current.coupleStatus === 'active';
    const data = lastTap.notification.request.content.data as Record<string, unknown> | undefined;
    const kind = data?.kind;
    if (typeof kind !== 'string' || !kind) return;
    if (!listenNotificationMatchesCouple(data, pair.couple.id)) return;
    const tapSequence = ++latestTap.current;
    void (async () => {
      const [proposals, letters] = await Promise.all([
        kind === 'call_proposal' ? fetchCallProposals().catch(() => null) : null,
        kind === 'letter_sent' ? fetchLetters(pair.couple.id).catch(() => null) : null,
      ]);
      if (!isCurrentTap()) return;
      const to = decideTapTarget(data, {
        now: Date.now(), myId: session.user.id, proposals, letters,
        datesLive: DATE_NIGHTS_LIVE, liveRoute: DATES_PART2_ROUTES,
      });
      if (!to) return;
      // The lock can have come up while the lookups ran.
      const unlocked = (go: () => void) => { if (isLockedNow()) holdUntilUnlock(go); else go(); };
      // A Spotify Jam link opens in Spotify; decideTapTarget already checked it against the Jam URL rule.
      if (to.pathname.startsWith('https://')) {
        if (!isCurrentTap()) return;
        unlocked(() => void Linking.openURL(to.pathname).catch(async () => {
          await whenSheetsGone();
          if (isCurrentTap()) router.push('/listen' as never);
        }));
        return;
      }
      if (!isCurrentTap()) return;
      if (typeof data?.game_id === 'string' && data.game_id) {
        void qc.invalidateQueries({ queryKey: qk.game(tapCoupleId, data.game_id) });
        void qc.invalidateQueries({ queryKey: qk.gameMoves(tapCoupleId, data.game_id) });
      }
      if (kind === 'visit_planned') {
        void qc.invalidateQueries({ queryKey: qk.visit(tapCoupleId) });
        void qc.invalidateQueries({ queryKey: ['my-couple'] });
      }
      if (DATE_NIGHTS_LIVE && kind.startsWith('date_')) void qc.invalidateQueries({ queryKey: qk.dates(tapCoupleId) });
      if (kind === 'fund_milestone') void qc.invalidateQueries({ queryKey: qk.fund(tapCoupleId) });
      if (isTargetAlreadyOnTop(to, pathRef.current)) return;
      await whenSheetsGone();
      if (!isCurrentTap()) return;
      unlocked(() => {
        if (to.pathname === '/') router.dismissTo('/'); // back to Today, never a second copy of the tabs
        else router.push((to.params ? { pathname: to.pathname, params: to.params } : to.pathname) as never);
      });
    })();
  }, [lastTap, session, pair?.couple.status, pair?.couple.id, router, qc, gateHeld, lockUp]);

  const app = useAppStatus();
  const [laterVersion, setLaterVersion] = useState<string | null>(null);
  const promptKey = app.latest ?? 'latest';
  const showUpdateSheet = app.status === 'update-available' && laterVersion !== promptKey && !hasPromptedFor(promptKey);
  const dismissUpdate = () => { markPromptedFor(promptKey); setLaterVersion(promptKey); };

  // The lock stays mounted whatever is shown under it.
  const underLock = (page: React.ReactNode) => <>{page}<LockGate /></>;
  if (app.status === 'update-required') return underLock(<UpdateRequiredScreen />);
  if (app.status === 'maintenance') return underLock(<MaintenanceScreen message={app.message} busy={app.refetching} onRetry={() => void app.refetch()} />);

  if (coupleErr && !gateHeld) { // held: keep the Stack, or the new-password page would be lost
    return underLock(
      <Screen>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, paddingHorizontal: spacing.xl }}>
          <Body style={{ textAlign: 'center' }}>We couldn’t reach Farbeat. Check your connection and try again.</Body>
          <Button title={coupleFetching ? 'Trying…' : 'Try again'} disabled={coupleFetching} onPress={() => void refetchCouple()} />
        </View>
      </Screen>,
    );
  }

  return underLock(
    <>
    <ThemeProvider value={{ ...base, colors: { ...base.colors, background: c.bg, card: c.surface, text: c.text, border: c.border, primary: c.link } }}>
    <Stack screenOptions={({ route }) => ({ headerShown: false, contentStyle: { backgroundColor: c.bg }, ...statusBar(route.key ?? '') })}>
      <Stack.Screen name="settings/index" />
      <Stack.Screen name="settings/sign-in-methods" />
      <Stack.Screen name="welcome-back" options={{ gestureEnabled: false }} />
      <Stack.Screen name="vibe" options={{ presentation: 'modal' }} />
      <Stack.Screen name="paywall" options={{ presentation: 'modal' }} />
      <Stack.Screen name="pro-unlocked" options={{ presentation: 'modal' }} />
      <Stack.Screen name="gift-arrived" options={{ presentation: 'modal' }} />
      <Stack.Screen name="gift" />
      <Stack.Screen name="heartbeat" options={{ presentation: 'modal' }} />
      <Stack.Screen name="heartbeat-play" options={{ presentation: 'modal' }} />
      <Stack.Screen name="hold-hands" options={{ presentation: 'modal' }} />
      <Stack.Screen name="letters/compose" options={{ presentation: 'modal' }} />
      <Stack.Screen name="touches" />
      <Stack.Screen name="cargo" />
      <Stack.Screen name="guess" />
    </Stack>
    </ThemeProvider>
    <MomentsHost />
    <NotificationsPrompt />
    <OutboxDeadNotice />
    <UpdateAvailableSheet visible={showUpdateSheet} onLater={dismissUpdate} onUpdate={() => { dismissUpdate(); void openStore(); }} />
    </>,
  );
}

/** expo-router error boundary. Self-contained: no data providers, only theme + ui, so it works after a crash anywhere below. */
export function ErrorBoundary({ error, retry }: { error: Error; retry: () => void | Promise<unknown> }) {
  const router = useRouter();
  const [eventId] = useState(() => { try { return Sentry.captureException(error); } catch { return ''; } });
  return (
    <ErrorScreen title="Something went wrong"
      body="That wasn’t supposed to happen. Nothing you made is lost, and a fresh start usually sorts it out."
      note="We’ve been told about it."
      footnote={eventId ? `Error ID ${eventId.slice(0, 8)}` : undefined}
      primary={{ title: 'Try again', onPress: () => void retry() }}
      secondary={{ title: 'Go to Today', onPress: () => { try { router.replace('/'); } catch { void retry(); } } }} />
  );
}

export default Sentry.wrap(function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Fraunces_600SemiBold, Fraunces_500Medium_Italic, Fraunces_600SemiBold_Italic,
    Nunito_500Medium, Nunito_600SemiBold, Nunito_700Bold, Nunito_800ExtraBold, Caveat_600SemiBold,
  });
  const ready = fontsLoaded || !!fontError;
  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(() => {});
    // Safety net: never block the app on fonts.
    const t = setTimeout(() => SplashScreen.hideAsync().catch(() => {}), 4000);
    return () => clearTimeout(t);
  }, [ready]);
  const [timedOut, setTimedOut] = useState(false);
  useEffect(() => { const t = setTimeout(() => setTimedOut(true), 4000); return () => clearTimeout(t); }, []);
  if (!ready && !timedOut) return null;
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <AppProvider>
        <ThemedStatusBar />
        <Gate />
      </AppProvider>
    </GestureHandlerRootView>
  );
});

// Status bar text follows the look chosen in Farbeat (Dusk/Midnight are dark even when the phone is in light mode).
function ThemedStatusBar() {
  const { mode } = useTheme();
  return <StatusBar style={mode === 'light' ? 'dark' : 'light'} />;
}
