// Farbeat Pro paywall (design: docs/design/couple-pro-source/Main.dc.html). One subscription, both of you. Billed price is the most prominent number.
import { useEffect, useState } from 'react';
import { Linking, ScrollView, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth } from '../src/lib/AppProvider';
import { isLiveMoment, useOfferings, useProStatus } from '../src/lib/pro';
import { PURCHASES_UNAVAILABLE, PurchasesUnavailableError, isUserCancel, purchasePlan, restorePurchases } from '../src/lib/purchases';
import { PLAN_ORDER, billedLine, ctaText, finePrint, planRow, trialTimeline, withTrialEligibility, type PlanId } from '../src/lib/proLogic';
import { friendlyError } from '../src/lib/errors';
import { Mochi } from '../src/components/Mochi';
import { Body, Button, Caption, PressableScale, Screen } from '../src/ui';
import { haptics } from '../src/theme/haptics';
import { useTheme } from '../src/theme/useTheme';
import { fonts, radii, spacing } from '../src/theme/tokens';

import { TERMS_URL, PRIVACY_URL } from '../src/lib/links';

const PERKS: [string, string, 'blush' | 'butter' | 'lavender' | 'sky' | 'mint'][] = [
  ['Morning voice', 'the first thing they hear', 'blush'], ['Letters & memories', 'kept forever, for two', 'butter'],
  ['Hold hands', 'live, from anywhere', 'lavender'], ['Doodle widgets', 'on their home screen', 'sky'],
  ['All the rituals', 'tea, cooking, songs, moon', 'mint'], ['Date Vault', 'swipe on dates, match together', 'blush'],
];
const TINT = { blush: 'blushTint', butter: 'butterTint', lavender: 'lavenderTint', sky: 'skyTint', mint: 'mintTint' } as const;

export default function Paywall() {
  const { c } = useTheme();
  const router = useRouter();
  const { session } = useAuth();
  const userId = session?.user.id;
  const pro = useProStatus();
  const { loaded } = useOfferings();
  const offers = withTrialEligibility(loaded.offers, pro.status);
  const [plan, setPlan] = useState<PlanId>('annual');
  const [busy, setBusy] = useState<'buy' | 'restore' | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [activating, setActivating] = useState(false);

  // Never during a live moment (hold hands, ritual in progress).
  useEffect(() => { if (isLiveMoment()) router.back(); }, [router]);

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
    setMsg(null); setBusy('buy');
    try { await purchasePlan(plan, loaded, userId); haptics.vibeSent(); setActivating(true); void pro.refetch(); } catch (e) { fail(e); }
    setBusy(null);
  };
  const restore = async () => {
    setMsg(null); setBusy('restore');
    try { await restorePurchases(userId); setActivating(true); void pro.refetch(); setMsg('Checking your purchases…'); } catch (e) { fail(e); }
    setBusy(null);
  };

  const heads = (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'flex-end', gap: spacing.md }}>
      <Mochi mood="happy" size={86} />
      <Mochi mood="happy" size={86} color="#DCCBFF" />
    </View>
  );
  const top = (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', columnGap: 12 }}>
      <PressableScale onPress={() => router.back()} accessibilityLabel={pro.pro ? 'Close' : 'Maybe later'} accessibilityRole="link" style={{ minHeight: 44, justifyContent: 'center' }}>
        <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.link }}>{pro.pro ? 'Close' : 'Maybe later'}</Text>
      </PressableScale>
      {!pro.pro ? (
        <PressableScale onPress={() => void restore()} disabled={busy !== null} accessibilityLabel="Restore purchases" style={{ minHeight: 44, justifyContent: 'center' }}>
          <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.link }}>Restore</Text>
        </PressableScale>
      ) : null}
    </View>
  );

  // Already Pro: a partner (or a gift) covers us, or I pay.
  if (pro.pro) {
    const mine = pro.status.is_payer;
    return (
      <Screen>
        {top}
        <ScrollView contentContainerStyle={{ alignItems: 'center', paddingTop: spacing.xl, gap: spacing.md }}>
          {heads}
          <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 28, color: c.text, textAlign: 'center' }}>
            {mine ? 'Farbeat Pro is on for both of you' : `You're covered by ${pro.partnerName}`}
          </Text>
          <Body muted style={{ textAlign: 'center' }}>
            {mine ? `One subscription covers you and ${pro.partnerName}.` : `${pro.partnerName} included you in Farbeat Pro. Nothing to pay, nothing to set up.`}
          </Body>
          <View style={{ alignSelf: 'stretch', marginTop: spacing.md }}>
            {mine ? <Button title="Farbeat Pro settings" onPress={() => router.replace('/settings/pro' as never)} /> : null}
            <Button title={mine ? 'Done' : 'Lovely, thank you'} variant={mine ? 'ghost' : 'primary'} onPress={() => router.back()} />
          </View>
        </ScrollView>
      </Screen>
    );
  }

  const o = offers[plan];
  return (
    <Screen style={{ paddingBottom: spacing.md }}>
      {top}
      <ScrollView contentContainerStyle={{ gap: spacing.md, paddingBottom: spacing.lg }} showsVerticalScrollIndicator={false}>
        {heads}
        <View style={{ alignItems: 'center' }}>
          <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 30, color: c.text }}>Farbeat Pro</Text>
          <Text style={{ fontFamily: fonts.semibold, fontSize: 16, color: c.textMuted, textAlign: 'center' }}>One subscription. Both of you.</Text>
        </View>

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
          {PERKS.map(([t, s, tint]) => (
            <View key={t} accessible accessibilityLabel={`${t}, ${s}`} style={{ width: '48.5%', backgroundColor: c[TINT[tint]], borderRadius: 16, borderWidth: 2, borderColor: c.surface, paddingVertical: 9, paddingHorizontal: 11 }}>
              <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: c.text }}>{t}</Text>
              <Text style={{ fontFamily: fonts.medium, fontSize: 12, color: c.text }}>{s}</Text>
            </View>
          ))}
        </View>

        <View accessibilityRole="radiogroup" style={{ gap: spacing.sm }}>
          {PLAN_ORDER.map((id) => {
            const row = planRow(offers[id]);
            const on = id === plan;
            const small = id === 'lifetime';
            return (
              <PressableScale key={id} onPress={() => { haptics.select(); setPlan(id); }} accessibilityRole="radio" accessibilityState={{ checked: on, selected: on }}
                accessibilityLabel={`${row.name}, ${row.price}. ${row.sub}${row.badge ? '. Best value' : ''}`}
                style={{ minHeight: small ? 46 : 56, borderRadius: 18, paddingHorizontal: 14, paddingVertical: small ? 4 : 6, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: c.surface, borderWidth: on ? 3 : 2, borderColor: on ? c.primary : c.border }}>
                <View style={{ flex: 1, paddingRight: spacing.sm }}>
                  <Text style={{ fontFamily: fonts.bold, fontSize: small ? 14 : 16, color: c.text }}>{row.name}</Text>
                  <Text style={{ fontFamily: fonts.medium, fontSize: 12, color: c.textMuted }}>{row.sub}</Text>
                </View>
                <View style={{ alignItems: 'flex-end', gap: 2 }}>
                  <Text style={{ fontFamily: fonts.bold, fontSize: small ? 15 : 17, color: c.text }}>{row.price}</Text>
                  {row.badge ? <View style={{ backgroundColor: c.blushTint, borderRadius: radii.pill, paddingHorizontal: 8, minHeight: 20, justifyContent: 'center' }}><Text style={{ fontFamily: fonts.bold, fontSize: 11, color: c.onBlush }}>Best value</Text></View> : null}
                </View>
              </PressableScale>
            );
          })}
        </View>

        {plan === 'annual' && o.hasTrial ? (
          <View accessible accessibilityLabel={trialTimeline(offers).map((t) => `${t.when}: ${t.what}`).join('. ')} style={{ backgroundColor: c.surfaceAlt, borderRadius: 16, padding: spacing.md, gap: 2 }}>
            {trialTimeline(offers).map((t, i) => (
              <Text key={t.when} style={{ fontFamily: i === 2 ? fonts.bold : fonts.medium, fontSize: 14, color: c.text }}>{`${t.when}: ${t.what}`}</Text>
            ))}
          </View>
        ) : null}

        <Text accessibilityLiveRegion="polite" style={{ fontFamily: fonts.bold, fontSize: 20, color: c.text, textAlign: 'center', marginTop: spacing.xs }}>{billedLine(plan, offers)}</Text>
        {msg ? <Text accessibilityRole="alert" style={{ fontFamily: fonts.semibold, fontSize: 14, color: c.text, textAlign: 'center' }}>{msg}</Text> : null}
        <Button title={activating ? 'Switching it on…' : busy === 'buy' ? 'One moment…' : ctaText(plan, offers)} onPress={() => void buy()} disabled={busy !== null || activating} />
        <Caption style={{ textAlign: 'center' }}>{finePrint(plan, offers)}</Caption>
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
