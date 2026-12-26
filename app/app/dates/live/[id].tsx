// The live date night. The server owns the step; this screen shows it, sends moves and says who is here.
import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, Text, View } from 'react-native';
import { Redirect, Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useKeepAwake } from 'expo-keep-awake';
import { Body, Button, LoadingSkeleton, Screen } from '../../../src/ui';
import { useOffline } from '../../../src/components/OfflineBanner';
import { InlineError } from '../../../src/components/InlineError';
import { Sheet } from '../../../src/components/visit/Sheet';
import { LinkButton } from '../../../src/components/dates/live/Bits';
import { ReadyCheck } from '../../../src/components/dates/live/ReadyCheck';
import { SaveDate } from '../../../src/components/dates/live/SaveDate';
import { StepView } from '../../../src/components/dates/live/StepView';
import { useT } from '../../../src/i18n';
import { useAuth, useMyCouple } from '../../../src/lib/AppProvider';
import { useUses24h } from '../../../src/lib/clockFormat';
import { dateClockKept, DATE_NIGHTS_LIVE } from '../../../src/lib/dates';
import { endsAt, presenceOf, sessionView } from '../../../src/lib/dateLive';
import { isGone, useDateActions, useDatePresence, useDateSession } from '../../../src/lib/dateLiveHooks';
import { friendlyError } from '../../../src/lib/errors';
import { useTheme } from '../../../src/theme/useTheme';
import { fonts, spacing } from '../../../src/theme/tokens';

export default function LiveDateRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  if (!DATE_NIGHTS_LIVE) return <Redirect href={'/(tabs)/together' as never} />;
  return <LiveDate key={String(id)} id={String(id ?? '')} />;
}

function KeepAwake() {
  useKeepAwake();
  return null;
}

function LiveDate({ id }: { id: string }) {
  const { c } = useTheme();
  const t = useT();
  const router = useRouter();
  const use24 = useUses24h();
  const { session: auth } = useAuth();
  const { data: pair } = useMyCouple();
  const myId = auth?.user.id ?? '';
  const coupleId = pair?.couple.id;
  const partnerId = pair?.partner?.id ?? null;
  const name = pair?.partner?.display_name || null;

  const [focused, setFocused] = useState(true);
  useFocusEffect(useCallback(() => { setFocused(true); return () => setFocused(false); }, []));
  const q = useDateSession(id, focused);
  const actions = useDateActions(id, myId);
  const s = q.data;

  // The two hour window can close with nothing arriving from the server.
  const [, setTick] = useState(0);
  useEffect(() => { const i = setInterval(() => setTick((n) => n + 1), 30_000); return () => clearInterval(i); }, []);

  const gone = q.isError && isGone(q.error);
  const view = s && !gone ? sessionView(s, Date.now()) : null;
  const live = view === 'ready' || view === 'step';
  // Stays joined while a feature (drawing, listening) is open on top: they are still on the date.
  const presence = useDatePresence(coupleId, myId, live, () => { void q.refetch(); });
  const who = presenceOf(presence.here, presence.seen, useOffline());

  const [leaving, setLeaving] = useState(false);
  const toExit = useRef(false); // the page only changes once the sheet has gone (QA-P1-179)
  useEffect(() => { if (view !== 'step') setLeaving(false); }, [view]);
  useFocusEffect(useCallback(() => {
    if (view !== 'step') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { setLeaving(true); return true; });
    return () => sub.remove();
  }, [view]));

  const toDates = () => router.dismissTo('/dates' as never);
  const exit = () => (router.canGoBack() ? router.back() : router.replace('/dates' as never));

  let body: React.ReactNode;
  if (gone) {
    body = (
      <Screen>
        <View style={{ flex: 1, justifyContent: 'center' }}><Body style={{ textAlign: 'center' }}>{t('datesLive.gone')}</Body></View>
        <Button title={t('datesLive.toDates')} onPress={toDates} />
      </Screen>
    );
  } else if (!s) {
    body = (
      <Screen>
        <View style={{ flex: 1, gap: spacing.md }}>
          {q.isError
            ? <InlineError message={friendlyError(q.error)} onRetry={() => void q.refetch()} busy={q.isFetching} />
            : <><Body muted>{t('datesLive.loading')}</Body><LoadingSkeleton rows={2} /></>}
        </View>
        <LinkButton title={t('datesLive.toDates')} onPress={toDates} />
      </Screen>
    );
  } else if (view === 'ready') {
    body = (
      <Screen>
        <ReadyCheck title={s.title} name={name} presence={who} meReady={s.me_ready} partnerReady={s.partner_ready} error={actions.error}
          onReady={() => { void actions.ready(); }} onBegin={() => { void actions.begin(); }} onBack={exit} />
      </Screen>
    );
  } else if (view === 'save') {
    body = (
      <Screen>
        <SaveDate session={s} coupleId={coupleId ?? ''} myId={myId} name={name} refetch={async () => (await q.refetch()).data}
          onClose={toDates} onMemories={() => router.replace('/memories' as never)} />
      </Screen>
    );
  } else {
    body = (
      <StepView session={s} myId={myId} partnerId={partnerId} name={name} presence={who} error={actions.error}
        onStep={(from, to) => { void actions.step(from, to); }} onTimer={(step, a) => { void actions.timer(step, a); }}
        onOpen={(route) => router.push(route as never)} onClose={() => { toExit.current = false; setLeaving(true); }} />
    );
  }

  const until = s ? new Date(endsAt(s)) : null;
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      {/* A swipe back would skip the leave sheet. */}
      <Stack.Screen options={{ gestureEnabled: view !== 'step' }} />
      {focused && live ? <KeepAwake /> : null}
      {body}
      <Sheet visible={focused && leaving && view === 'step'} title={t('datesLive.leaveTitle')} onClose={() => setLeaving(false)}
        onClosed={() => { if (toExit.current) { toExit.current = false; exit(); } }}>
        {s && until && Number.isFinite(until.getTime()) ? (
          <Text maxFontSizeMultiplier={1.8} style={{ fontFamily: fonts.medium, fontSize: 15, color: c.textMuted, textAlign: 'center' }}>
            {t('datesLive.leaveBody', { step: s.step, time: dateClockKept({ hour: until.getHours(), minute: until.getMinutes() }, use24) })}
          </Text>
        ) : null}
        <Button title={t('datesLive.stay')} onPress={() => setLeaving(false)} />
        <Button title={t('datesLive.leave')} variant="ghost" onPress={() => { toExit.current = true; setLeaving(false); }} />
        <LinkButton title={t('datesLive.finishHere')} onPress={() => { setLeaving(false); void actions.finish(); }} />
      </Sheet>
    </View>
  );
}
