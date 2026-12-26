// Settings > Farbeat Pro (design: Manage.dc.html): who pays, plan, renewal, manage in the store, gift, restore, how cancelling works.
import { useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Platform, ScrollView, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ChevronRight } from 'lucide-react-native';
import { useAuth } from '../../src/lib/AppProvider';
import { useOfferings, useProStatus } from '../../src/lib/pro';
import { PURCHASES_UNAVAILABLE, PurchasesUnavailableError, STORE_SUBSCRIPTIONS_URL, isUserCancel, localPlan, purchasePlan, purchasesConfigured, restorePurchases } from '../../src/lib/purchases';
import { GRACE_WHY, giftScheduledCopy, graceNotice, lapsedProDate, shortDate, statusCard, storeLabel, trialSoonCopy, type PlanId } from '../../src/lib/proLogic';
import { friendlyError } from '../../src/lib/errors';
import { RestoreResultCard, type RestoreView } from '../../src/components/ErrorScreen';
import { BackRow } from '../../src/components/PlaceholderScreen';
import { Body, Button, Caption, Card, H1, PressableScale, Screen } from '../../src/ui';
import { useTheme } from '../../src/theme/useTheme';
import { fonts, spacing } from '../../src/theme/tokens';
import { useT } from '../../src/i18n';

export default function ProSettings() {
  const { c } = useTheme();
  const t = useT();
  const PLATFORM_STORE = t(Platform.OS === 'ios' ? 'settings.pro.storeIos' : 'settings.pro.storeAndroid');
  const router = useRouter();
  const { session } = useAuth();
  const userId = session?.user.id;
  const pro = useProStatus();
  const { loaded } = useOfferings();
  const [plan, setPlan] = useState<PlanId | null>(null);
  const [how, setHow] = useState(false);
  const [why, setWhy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [restoreView, setRestoreView] = useState<RestoreView>('idle');
  const doRestore = async () => {
    setMsg(null); setBusy(true); setRestoreView('checking');
    const outcome = await restorePurchases(userId);
    setRestoreView(outcome);
    if (outcome === 'found') void pro.refetch();
    setBusy(false);
  };
  useEffect(() => { void localPlan().then(setPlan); }, []);

  const s = pro.status;
  const STORE = s.is_payer ? storeLabel(s.store, Platform.OS === 'ios') : PLATFORM_STORE;
  const grace = graceNotice(s);
  const lapsed = lapsedProDate(s);
  const trialSoon = trialSoonCopy(s, pro.partnerName, loaded.offers.annual?.priceString);
  const scheduled = giftScheduledCopy(s, userId, pro.partnerName);
  const card = statusCard(s, pro.partnerName, plan, plan ? loaded.offers[plan]?.priceString : null);
  const run = async (fn: () => Promise<unknown>, done?: string) => {
    setMsg(null); setBusy(true);
    try { await fn(); void pro.refetch(); if (done) setMsg(done); }
    catch (e) { if (!isUserCancel(e)) setMsg(e instanceof PurchasesUnavailableError ? PURCHASES_UNAVAILABLE : friendlyError(e)); }
    setBusy(false);
  };
  const row = (label: string, onPress: () => void, hint?: string) => (
    <PressableScale key={label} onPress={onPress} accessibilityRole="link" accessibilityLabel={label} accessibilityHint={hint} disabled={busy}>
      <Card quiet style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44, marginBottom: spacing.sm }}>
        <Text style={{ flex: 1, fontFamily: fonts.bold, fontSize: 16, color: c.text }}>{label}</Text>
        <ChevronRight size={18} color={c.textMuted} />
      </Card>
    </PressableScale>
  );
  const lifetime = loaded.offers.lifetime;
  const upsell = s.pro && s.is_payer && s.source === 'subscription' && s.period_type !== 'trial';

  return (
    <Screen style={{ paddingBottom: 0 }}>
      <ScrollView contentContainerStyle={{ paddingBottom: spacing.xxl }} showsVerticalScrollIndicator={false}>
        <BackRow />
        <H1>{t('settings.pro.title')}</H1>
        <Card style={{ backgroundColor: s.pro ? c.mintTint : c.lavenderTint, borderWidth: 0 }}>
          <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 22, color: c.text }}>{card.headline}</Text>
          <Text style={{ fontFamily: fonts.medium, fontSize: 15, color: c.text, marginTop: 4 }}>{card.line}</Text>
        </Card>

        {grace ? (
          <Card style={{ backgroundColor: c.butterTint, borderWidth: 0, marginTop: spacing.sm }}>
            <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 20, color: c.onButter }}>{t('settings.pro.graceTitle')}</Text>
            <Text style={{ fontFamily: fonts.medium, fontSize: 15, color: c.onButter, marginTop: 4 }}>
              {t('settings.pro.graceBody', { until: grace.until ? t('settings.pro.graceUntil', { date: shortDate(grace.until) }) : '' })}
            </Text>
            <Button title={t('settings.pro.updatePayment', { store: STORE })} onPress={() => void Linking.openURL(STORE_SUBSCRIPTIONS_URL)} />
            <Button title={t('settings.pro.why')} variant="ghost" onPress={() => setWhy((v) => !v)} />
            {why ? <Text style={{ fontFamily: fonts.medium, fontSize: 14, color: c.onButter }}>{GRACE_WHY}</Text> : null}
          </Card>
        ) : null}
        {trialSoon ? (
          <Card style={{ backgroundColor: c.skyTint, borderWidth: 0, marginTop: spacing.sm }}>
            <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 20, color: c.onSky }}>{trialSoon.headline}</Text>
            {trialSoon.lines.map((l) => <Text key={l} style={{ fontFamily: fonts.medium, fontSize: 15, color: c.onSky, marginTop: 4 }}>{l}</Text>)}
            {trialSoon.manage ? <Button title={t('settings.pro.manage', { store: STORE })} variant="ghost" onPress={() => void Linking.openURL(STORE_SUBSCRIPTIONS_URL)} /> : null}
          </Card>
        ) : null}
        {scheduled ? (
          <Card style={{ backgroundColor: c.lavenderTint, borderWidth: 0, marginTop: spacing.sm }}>
            <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 20, color: c.onLavender }}>{scheduled.headline}</Text>
            <Text style={{ fontFamily: fonts.medium, fontSize: 15, color: c.onLavender, marginTop: 4 }}>{scheduled.line}</Text>
          </Card>
        ) : null}

        {lapsed ? <Text style={{ fontFamily: fonts.medium, fontSize: 15, color: c.textMuted, marginTop: spacing.sm }}>{t('settings.pro.lapsed', { date: lapsed })}</Text> : null}
        {!s.pro ? <Button title={t('settings.pro.see')} onPress={() => router.push('/paywall' as never)} /> : null}
        {s.pro && s.is_payer && s.source !== 'gift' && s.source !== 'lifetime' && !grace && !trialSoon?.manage ? row(t('settings.pro.manage', { store: STORE }), () => void Linking.openURL(STORE_SUBSCRIPTIONS_URL), t('settings.pro.manageHint')) : null}
        {row(t('settings.pro.gift', { partner: pro.partnerName }), () => router.push('/gift' as never))}
        {restoreView === 'checking' ? (
          <Card quiet style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44, marginBottom: spacing.sm, opacity: 0.7 }}>
            <Text style={{ flex: 1, fontFamily: fonts.bold, fontSize: 16, color: c.text }}>{t('settings.pro.checking')}</Text>
            <ActivityIndicator color={c.text} />
          </Card>
        ) : row(t('settings.pro.restore'), () => void doRestore())}
        {restoreView !== 'checking' ? (
          <RestoreResultCard view={restoreView} unavailableCopy={purchasesConfigured() ? null : PURCHASES_UNAVAILABLE}
            onDone={() => setRestoreView('idle')} onRetry={() => void doRestore()} onSeePlans={s.pro ? undefined : () => router.push('/paywall' as never)} onHelp={() => router.push('/settings/help' as never)} />
        ) : null}
        {row(t('settings.pro.how'), () => setHow((v) => !v))}
        {how ? (
          <Card quiet>
            <Body>{t('settings.pro.howBody', { store: STORE })}</Body>
          </Card>
        ) : null}
        {msg ? <Text accessibilityRole="alert" style={{ fontFamily: fonts.semibold, fontSize: 14, color: c.text, marginBottom: spacing.sm }}>{msg}</Text> : null}

        {upsell && lifetime ? ( // no price, no offer to buy
          <Card style={{ marginTop: spacing.sm }}>
            <Text style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 1, color: c.link }}>{t('settings.pro.anniversary')}</Text>
            <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: fonts.display, fontSize: 20, color: c.text, marginTop: 4 }}>{t('settings.pro.keepForever', { price: lifetime.priceString })}</Text>
            <Caption>{t('settings.pro.planStops', { plan: plan === 'monthly' ? t('settings.pro.planMonthly') : plan === 'annual' ? t('settings.pro.planYearly') : t('settings.pro.planCurrent') })}</Caption>
            <Button title={t('settings.pro.getLifetime', { price: lifetime.priceString })} variant="ghost" disabled={busy} onPress={() => void run(() => purchasePlan('lifetime', loaded, userId))} />
          </Card>
        ) : null}

        <View style={{ marginTop: spacing.md }}>
          <Text style={{ fontFamily: fonts.medium, fontSize: 14, color: c.textMuted }}>
            <Text style={{ fontFamily: fonts.bold, color: c.text }}>{t('settings.pro.endsLead')}</Text>
            {t('settings.pro.endsBody')}
          </Text>
        </View>
      </ScrollView>
    </Screen>
  );
}
