// Farbeat Pro paywall (design: docs/design/couple-pro-source/Main.dc.html). One subscription, both of you. Billed price is the most prominent number.
import { useEffect, useState } from 'react';
import { ActivityIndicator, Linking, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth } from '../src/lib/AppProvider';
import { isLiveMoment, useOfferings, useProStatus } from '../src/lib/pro';
import { PURCHASES_UNAVAILABLE, PurchasesUnavailableError, isUserCancel, purchasePlan, purchasesConfigured, restorePurchases } from '../src/lib/purchases';
import { PLAN_NAMES, PLAN_ORDER, billedLine, ctaText, finePrint, paywallView, pickPlan, planRow, trialTimeline, withTrialEligibility, type PlanId } from '../src/lib/proLogic';
import { friendlyError } from '../src/lib/errors';
import { Mochi } from '../src/components/Mochi';
import { HeartIcon } from '../src/components/icons';
import { RestoreResultCard, type RestoreView } from '../src/components/ErrorScreen';
import { StoreMissing } from '../src/components/StoreMissing';
import { useT } from '../src/i18n';
import { Body, Button, Caption, PressableScale, Screen } from '../src/ui';
import { haptics } from '../src/theme/haptics';
import { useTheme } from '../src/theme/useTheme';
import { fonts, radii, spacing } from '../src/theme/tokens';

import { TERMS_URL, PRIVACY_URL } from '../src/lib/links';
import { goBack } from '../src/lib/goBack';
import { useMapOn } from '../src/lib/mapApi';
import { useVideoState } from '../src/lib/videoSend';
import { useMochiColours } from '../src/lib/mochiColours';

const PERKS: [string, string, 'blush' | 'butter' | 'lavender' | 'sky' | 'mint'][] = [
  ['Morning voice', 'the first thing they hear', 'blush'], ['Letters & memories', 'as many photos as you like', 'butter'],
  ['Hold hands', 'live, from anywhere', 'lavender'], ['Doodle widgets', 'on their home screen', 'sky'],
  ['All the rituals', 'tea, cooking, songs, moon', 'mint'], ['Date Vault', 'swipe on dates, match together', 'blush'],
  ['More games', 'quiz, 20 questions, hunts, stories', 'sky'], ['Listening extras', 'saved nights, hearts, weekly dates', 'butter'],
  ['Visits & date nights', 'plans and cosy evenings', 'blush'], ['After goodbye', 'letters that open later', 'butter'],
];
const TINT = { blush: 'blushTint', butter: 'butterTint', lavender: 'lavenderTint', sky: 'skyTint', mint: 'mintTint' } as const;
/** Takes the last place once both little videos and the map are on (Figma 204:5635). */
const LATER: (typeof PERKS)[number] = ['Videos & photos', 'sharper, with more room', 'butter'];

export default function Paywall() {
  const { me: mochiMe, them: mochiThem, meWear, themWear } = useMochiColours();
  const { c } = useTheme();
  const t = useT();
  const router = useRouter();
  const large = useWindowDimensions().fontScale >= 1.35; // one column for the tiles, rows for the trial
  const { session } = useAuth();
  const userId = session?.user.id;
  const pro = useProStatus();
  const videos = useVideoState().data?.enabled === true;
  const perks = useMapOn() && videos ? [...PERKS.slice(0, -1), LATER] : PERKS;
  const { loaded, state, retry } = useOfferings();
  const offers = withTrialEligibility(loaded.offers, pro.status);
  const [picked, setPlan] = useState<PlanId>('annual');
  const plan = pickPlan(offers, picked);
  const [busy, setBusy] = useState<'buy' | 'restore' | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [activating, setActivating] = useState(false);
  const [restoreView, setRestoreView] = useState<RestoreView>('idle');

  // Never during a live moment (hold hands, ritual in progress).
  useEffect(() => { if (isLiveMoment()) goBack(); }, [router]);

  // Webhook lag after a purchase: poll the server status for up to a minute.
  useEffect(() => {
    if (!activating || pro.pro) return;
    let n = 0;
    const t = setInterval(() => { n += 1; void pro.refetch(); if (n > 15) { clearInterval(t); setActivating(false); setMsg('Still getting things ready. It will switch on by itself in a moment.'); } }, 4000);
    return () => clearInterval(t);
  }, [activating, pro.pro]); // eslint-disable-line react-hooks/exhaustive-deps

  const fail = (e: unknown) => {
    if (isUserCancel(e)) return;
    setMsg(e instanceof PurchasesUnavailableError ? PURCHASES_UNAVAILABLE : friendlyError(e));
  };
  const buy = async () => {
    if (!plan) return;
    setMsg(null); setBusy('buy');
    try { await purchasePlan(plan, loaded, userId); haptics.vibeSent(); setActivating(true); void pro.refetch(); } catch (e) { fail(e); }
    setBusy(null);
  };
  const restore = async () => {
    setMsg(null); setBusy('restore'); setRestoreView('checking');
    const outcome = await restorePurchases(userId);
    setRestoreView(outcome);
    if (outcome === 'found') { setActivating(true); void pro.refetch(); }
    setBusy(null);
  };

  const heads = (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'flex-end', gap: spacing.md }}>
      <Mochi mood="happy" size={86} color={mochiThem} wear={themWear} />
      <View style={{ alignSelf: 'flex-start' }}><HeartIcon size={28} color={c.primary} fill={c.primary} /></View>
      {/* The "call" face laughs and brings its own small sparkle. */}
      <Mochi mood="call" size={86} color={mochiMe} wear={meWear} />
    </View>
  );
  const top = (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', columnGap: 12 }}>
      <PressableScale onPress={() => goBack()} accessibilityLabel={pro.pro ? 'Close' : 'Maybe later'} accessibilityRole="link" style={{ minHeight: 44, minWidth: 44, justifyContent: 'center', alignItems: 'center', paddingHorizontal: spacing.lg, borderRadius: radii.pill, borderWidth: 1.5, borderColor: c.border, backgroundColor: c.surface }}>
        <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.textMuted }}>{pro.pro ? 'Close' : 'Maybe later'}</Text>
      </PressableScale>
      {!pro.pro ? (
        <PressableScale onPress={() => void restore()} disabled={busy !== null} accessibilityLabel="Restore purchases" style={{ minHeight: 44, minWidth: 44, justifyContent: 'center', alignItems: 'center' }}>
          {busy === 'restore' ? <ActivityIndicator color={c.link} accessibilityLabel="Checking your purchases" /> : <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.link }}>Restore</Text>}
        </PressableScale>
      ) : null}
    </View>
  );

  // Already Pro: never offer a second purchase. Someone (or a gift) covers us, or I pay.
  const view = paywallView(pro.status, userId);
  if (view.kind !== 'plans') {
    const mine = view.kind === 'mine';
    const headline = mine ? 'You already have Farbeat Pro'
      : view.by === 'partner' ? `${pro.partnerName} already covers you both`
      : view.by === 'me' ? 'Your gift covers you both' : 'A gift already covers you both';
    const line = mine ? `One subscription covers you and ${pro.partnerName}.` : 'Nothing to pay. Farbeat Pro is on for both of you.';
    return (
      <Screen>
        {top}
        <ScrollView contentContainerStyle={{ alignItems: 'center', paddingTop: spacing.xl, gap: spacing.md }}>
          {heads}
          <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 28, color: c.text, textAlign: 'center' }}>{headline}</Text>
          <Body muted style={{ textAlign: 'center' }}>{line}</Body>
          <View style={{ alignSelf: 'stretch', marginTop: spacing.md }}>
            {mine ? <Button title="Farbeat Pro settings" onPress={() => router.replace('/settings/pro' as never)} /> : null}
            <Button title="Done" variant={mine ? 'ghost' : 'primary'} onPress={() => goBack()} />
          </View>
          <RestoreResultCard view={restoreView} unavailableCopy={purchasesConfigured() ? null : PURCHASES_UNAVAILABLE}
            onDone={() => goBack()} onRetry={() => void restore()} onSeePlans={() => setRestoreView('idle')} onHelp={() => router.push('/settings/help' as never)} />
          <PressableScale onPress={() => void restore()} disabled={busy !== null} accessibilityLabel="Restore purchases" style={{ minHeight: 44, justifyContent: 'center' }}>
            {busy === 'restore' ? <ActivityIndicator color={c.link} accessibilityLabel="Checking your purchases" /> : <Text style={{ fontFamily: fonts.medium, fontSize: 12, color: c.link }}>Restore purchases</Text>}
          </PressableScale>
        </ScrollView>
      </Screen>
    );
  }

  const o = plan ? offers[plan] : undefined; // none while the prices load or when the store gave none
  return (
    <Screen style={{ paddingBottom: spacing.md }}>
      {top}
      <ScrollView contentContainerStyle={{ gap: spacing.md, paddingTop: spacing.md, paddingBottom: spacing.lg }} showsVerticalScrollIndicator={false}>
        {heads}
        <View style={{ alignItems: 'center' }}>
          <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 30, color: c.text }}>Farbeat Pro</Text>
          <Text style={{ fontFamily: fonts.semibold, fontSize: 16, color: c.textMuted, textAlign: 'center' }}>One subscription. Both of you.</Text>
        </View>

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
          {perks.map(([t, s, tint]) => (
            <View key={t} accessible accessibilityLabel={`${t}, ${s}`} style={{ width: large ? '100%' : '48.5%', backgroundColor: c[TINT[tint]], borderRadius: 16, borderWidth: 2, borderColor: c.surface, paddingVertical: 9, paddingHorizontal: 11 }}>
              <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: c.text }}>{t}</Text>
              <Text style={{ fontFamily: fonts.medium, fontSize: 12, color: c.text }}>{s}</Text>
            </View>
          ))}
        </View>

        {state === 'loading' ? (
          <View style={{ gap: spacing.sm }}>
            {PLAN_ORDER.map((id) => {
              const on = id === picked;
              const small = id === 'lifetime';
              // Same card as a priced row, with still blocks where the store's words will go.
              return (
                <View key={id} accessible accessibilityLabel={t('proStore.loadingPlan', { plan: PLAN_NAMES[id] })}
                  style={{ minHeight: small ? 46 : 56, borderRadius: 18, paddingHorizontal: 14, paddingVertical: small ? 4 : 6, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: c.surface, borderWidth: on ? 3 : 2, borderColor: on ? c.primary : c.border }}>
                  <View style={{ flex: 1, paddingRight: spacing.sm, gap: 4 }}>
                    <Text style={{ fontFamily: fonts.bold, fontSize: small ? 14 : 16, color: c.text }}>{PLAN_NAMES[id]}</Text>
                    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ height: 10, width: id === 'annual' ? 150 : 120, maxWidth: '100%', borderRadius: radii.pill, backgroundColor: c.border }} />
                  </View>
                  <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: 72, height: 18, borderRadius: radii.pill, backgroundColor: c.border }} />
                </View>
              );
            })}
          </View>
        ) : !o ? <StoreMissing text={t('proStore.missingText')} /> : (
        <View accessibilityRole="radiogroup" style={{ gap: spacing.sm }}>
          {PLAN_ORDER.map((id) => {
            const offer = offers[id];
            if (!offer) return null;
            const row = planRow(offer);
            const on = id === plan;
            const small = id === 'lifetime';
            return (
              <PressableScale key={id} onPress={() => { haptics.select(); setPlan(id); }} accessibilityRole="radio" accessibilityState={{ checked: on, selected: on }}
                accessibilityLabel={`${row.name}, ${row.price}${row.sub ? `. ${row.sub}` : ''}${row.badge ? '. Best value' : ''}`}
                style={{ minHeight: small ? 46 : 56, borderRadius: 18, paddingHorizontal: 14, paddingVertical: small ? 4 : 6, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: c.surface, borderWidth: on ? 3 : 2, borderColor: on ? c.primary : c.border }}>
                <View style={{ flex: 1, paddingRight: spacing.sm }}>
                  <Text style={{ fontFamily: fonts.bold, fontSize: small ? 14 : 16, color: c.text }}>{row.name}</Text>
                  {row.sub ? <Text style={{ fontFamily: fonts.medium, fontSize: 12, color: c.textMuted }}>{row.sub}</Text> : null}
                </View>
                <View style={{ alignItems: 'flex-end', gap: 2 }}>
                  <Text style={{ fontFamily: fonts.bold, fontSize: small ? 15 : 17, color: c.text }}>{row.price}</Text>
                  {row.badge ? <View style={{ backgroundColor: c.blushTint, borderRadius: radii.pill, paddingHorizontal: 8, minHeight: 20, justifyContent: 'center' }}><Text style={{ fontFamily: fonts.bold, fontSize: 11, color: c.onBlush }}>Best value</Text></View> : null}
                </View>
              </PressableScale>
            );
          })}
        </View>
        )}

        {plan === 'annual' && o?.hasTrial ? (
          <View accessible accessibilityLabel={trialTimeline(o).map((s) => `${s.when}: ${s.what}`).join('. ')} style={{ flexDirection: large ? 'column' : 'row', gap: spacing.sm }}>
            {trialTimeline(o).map((s, i) => (
              <View key={s.when} style={{ flex: large ? undefined : 1, gap: spacing.xs }}>
                <View style={{ height: 4, borderRadius: radii.pill, backgroundColor: i === 0 ? c.primary : c.blushTint }} />
                <Text style={{ fontFamily: fonts.medium, fontSize: 12, color: c.textMuted, textAlign: 'center' }}>{`${s.when}: ${s.what}`}</Text>
              </View>
            ))}
          </View>
        ) : null}

        <RestoreResultCard view={restoreView} unavailableCopy={purchasesConfigured() ? null : PURCHASES_UNAVAILABLE}
          onDone={() => goBack()} onRetry={() => void restore()} onSeePlans={() => setRestoreView('idle')} onHelp={() => router.push('/settings/help' as never)} />
        {o ? <Text accessibilityLiveRegion="polite" style={{ fontFamily: fonts.bold, fontSize: 20, color: c.text, textAlign: 'center', marginTop: spacing.xs }}>{billedLine(o)}</Text> : null}
        {msg ? <Text accessibilityRole="alert" style={{ fontFamily: fonts.semibold, fontSize: 14, color: c.text, textAlign: 'center' }}>{msg}</Text> : null}
        <Button title={activating ? 'Switching it on…' : busy === 'buy' ? 'One moment…' : o ? ctaText(o) : t(state === 'loading' ? 'proStore.gettingPrices' : 'proStore.tryAgain')}
          onPress={() => { if (o) void buy(); else retry(); }} disabled={busy !== null || activating || state === 'loading'} busy={state === 'loading'} />
        {o ? <Caption style={{ textAlign: 'center' }}>{finePrint(o)}</Caption> : null}
        <View style={{ flexDirection: 'row', justifyContent: 'center', gap: spacing.lg }}>
          {[['Terms', TERMS_URL], ['Privacy', PRIVACY_URL]].map(([label, url]) => (
            <PressableScale key={label} onPress={() => void Linking.openURL(url)} accessibilityRole="link" accessibilityLabel={`${label} (opens in your browser)`} style={{ minHeight: 44, minWidth: 44, justifyContent: 'center', alignItems: 'center' }}>
              <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: c.link }}>{label}</Text>
            </PressableScale>
          ))}
        </View>
      </ScrollView>
    </Screen>
  );
}
