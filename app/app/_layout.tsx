import { useEffect, useRef, useState } from 'react';
import * as SplashScreen from 'expo-splash-screen';
import { useFonts, Fraunces_600SemiBold, Fraunces_500Medium_Italic, Fraunces_600SemiBold_Italic } from '@expo-google-fonts/fraunces';
import { Nunito_500Medium, Nunito_600SemiBold, Nunito_700Bold, Nunito_800ExtraBold } from '@expo-google-fonts/nunito';
import { Caveat_600SemiBold } from '@expo-google-fonts/caveat';
import { Stack, ThemeProvider, DefaultTheme, DarkTheme, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { View } from 'react-native';
import { Body, Button, Screen } from '../src/ui';
import { spacing } from '../src/theme/tokens';
import { OutboxDeadNotice } from '../src/components/OutboxDeadNotice';
import { useTheme } from '../src/theme/useTheme';
import * as Sentry from '@sentry/react-native';
import * as Updates from 'expo-updates';
import { sentryOptions } from '../src/lib/sentryConfig';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { decideRoute } from '../src/gate';
import { useMyProfile } from '../src/lib/phase2Hooks';
import { useTimezoneWatcher } from '../src/lib/timezoneSync';
import { NotificationsPrompt } from '../src/components/NotificationsPrompt';
import { useBedtimeSync } from '../src/lib/useBedtimeSync';
import { MomentsHost } from '../src/components/MomentsHost';
import { needsProfileSetup } from '../src/lib/profile';
import { AppProvider, useAuth, useMyCouple } from '../src/lib/AppProvider';
import { useProStatus } from '../src/lib/pro';
import { decideWelcome } from '../src/lib/installState';
import { needsNewOrPaired } from '../src/lib/authProviders';
import { hasSeenWelcome, markSeenWelcome, setNewSpaceAck, useNewSpaceAck } from '../src/lib/authFlow';
import { hasSignedInOnce, markSignedInOnce, setWelcomePending, useWelcomePending } from '../src/lib/welcomeBack';

Sentry.init(sentryOptions({ dsn: process.env.EXPO_PUBLIC_SENTRY_DSN, isDev: __DEV__, channel: Updates.channel }));

SplashScreen.preventAutoHideAsync().catch(() => {});

function Gate() {
  const { c, mode } = useTheme();
  const base = mode === 'light' ? DefaultTheme : DarkTheme;
  const { session, loading } = useAuth();
  const { data: pair, isLoading: coupleLoading, isError: coupleIsError, refetch: refetchCouple, isRefetching } = useMyCouple();
  // Couple lookup failed and there is nothing cached: do not guess (onboarding/pair) from a network error (C-01).
  const coupleErr = !!session && coupleIsError && pair === undefined;
  const isLoading = coupleLoading || coupleErr;
  const profileQ = useMyProfile();
  const segments = useSegments();
  const router = useRouter();
  useBedtimeSync();
  useTimezoneWatcher(); // follows the phone's zone, or raises the Today banner (no-op until signed in)
  const pro = useProStatus();
  const celebrated = useRef(false);
  const welcomePending = useWelcomePending();
  const newSpaceAck = useNewSpaceAck();
  useEffect(() => { if (session) markSeenWelcome(); else setNewSpaceAck(false); }, [session]);
  // Once per install: first sign-in for an account that already had a couple -> Welcome back; otherwise just note the sign-in.
  const coupleActive = pair?.couple.status === 'active';
  useEffect(() => {
    const d = decideWelcome({ signedIn: !!session, signedInOnce: hasSignedInOnce(), coupleSettled: !(session && isLoading), coupleActive });
    if (d === 'show') setWelcomePending(true);
    else if (d === 'skip') markSignedInOnce();
  }, [session, isLoading, coupleActive]);
  // Partner unlock: celebrate once per session; the screen acknowledges it server-side.
  useEffect(() => {
    if (pro.known && pro.status.celebrate_partner_unlock && !celebrated.current && pair?.couple.status === 'active' && !(segments as string[]).includes('pro-unlocked')) {
      celebrated.current = true;
      router.push('/pro-unlocked' as never);
    }
  }, [pro.known, pro.status.celebrate_partner_unlock, pair?.couple.status, segments, router]);

  useEffect(() => {
    const to = decideRoute({
      loading, signedIn: !!session,
      profileReady: profileQ.isSuccess,
      needsProfile: needsProfileSetup(profileQ.data),
      coupleReady: !(session && isLoading),
      coupleActive: pair?.couple.status === 'active',
      segments: segments as string[],
      welcomePending,
      seenWelcome: hasSeenWelcome(),
      askNewOrPaired: !newSpaceAck && needsNewOrPaired({ email: session?.user.email, hasCouple: !!pair, profileNew: needsProfileSetup(profileQ.data) }),
    });
    if (to) router.replace(to as never);
  }, [session, loading, pair, isLoading, segments, profileQ.isSuccess, profileQ.data, router, welcomePending, newSpaceAck]);

  if (coupleErr) {
    return (
      <Screen>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, paddingHorizontal: spacing.xl }}>
          <Body style={{ textAlign: 'center' }}>We couldn&apos;t reach Farbeat. Check your connection and try again.</Body>
          <Button title={isRefetching ? 'Trying…' : 'Try again'} disabled={isRefetching} onPress={() => void refetchCouple()} />
        </View>
      </Screen>
    );
  }

  return (
    <>
    <ThemeProvider value={{ ...base, colors: { ...base.colors, background: c.bg, card: c.surface, text: c.text, border: c.border, primary: c.link } }}>
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg } }}>
      <Stack.Screen name="settings/index" />
      <Stack.Screen name="settings/sign-in-methods" />
      <Stack.Screen name="welcome-back" options={{ gestureEnabled: false }} />
      <Stack.Screen name="vibe" options={{ presentation: 'modal' }} />
      <Stack.Screen name="paywall" options={{ presentation: 'modal' }} />
      <Stack.Screen name="pro-unlocked" options={{ presentation: 'modal' }} />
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
    </>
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
