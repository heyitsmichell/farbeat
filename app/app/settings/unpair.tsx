import { useState } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Body, Card, H1, PressableScale, Screen } from '../../src/ui';
import { BackRow } from '../../src/components/PlaceholderScreen';
import { Mochi } from '../../src/components/Mochi';
import { useMyCouple } from '../../src/lib/AppProvider';
import { unpairAndClear } from '../../src/lib/unpairApi';
import { friendlyError } from '../../src/lib/errors';
import { useTheme } from '../../src/theme/useTheme';
import { fonts, radii, spacing } from '../../src/theme/tokens';
import { useT } from '../../src/i18n';

export default function Unpair() {
  const { c } = useTheme();
  const t = useT();
  const router = useRouter();
  const qc = useQueryClient();
  const insets = useSafeAreaInsets();
  const { data: pair } = useMyCouple();
  const name = pair?.partner?.display_name ?? t('settings.unpair.partnerFallback');
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const go = async () => {
    setBusy(true); setErr(null);
    try {
      await unpairAndClear(qc);
      setConfirm(false);
      router.replace('/(onboarding)/pair' as never);
    } catch (e) { setBusy(false); setConfirm(false); setErr(friendlyError(e)); }
  };
  const point = (t: string) => (
    <View key={t} style={{ flexDirection: 'row', gap: 10 }}>
      <Text style={{ color: c.textMuted, fontFamily: fonts.bold }}>{'·'}</Text>
      <View style={{ flex: 1 }}><Body>{t}</Body></View>
    </View>
  );
  return (
    <Screen style={{ padding: 0 }}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 16, paddingBottom: 32 }}>
        <BackRow />
        <H1>{t('settings.unpair.title', { name })}</H1>
        <Body muted>{t('settings.unpair.intro')}</Body>
        <Card quiet style={{ gap: 12, marginTop: spacing.md }}>
          {point(t('settings.unpair.points.archived'))}
          {point(t('settings.unpair.points.ownOnly'))}
          {point(t('settings.unpair.points.memories'))}
          {point(t('settings.unpair.points.sealed'))}
          {point(t('settings.unpair.points.pro'))}
          {point(t('settings.unpair.points.fresh'))}
        </Card>
        {err ? <Body style={{ color: c.warning, marginTop: spacing.sm }}>{err}</Body> : null}
        <PressableScale onPress={() => setConfirm(true)} accessibilityRole="button" accessibilityLabel={t('settings.unpair.title', { name })} style={{ marginTop: spacing.lg }}>
          <Card quiet style={{ alignItems: 'center' }}><Body style={{ color: c.danger, fontFamily: fonts.bold }}>{t('settings.unpair.button')}</Body></Card>
        </PressableScale>
      </ScrollView>
      <Modal visible={confirm} transparent animationType="slide" onRequestClose={() => { if (!busy) setConfirm(false); }} statusBarTranslucent navigationBarTranslucent>
        <View style={{ flex: 1, justifyContent: 'flex-end' }}>
          <Pressable accessibilityLabel={t('settings.unpair.stay')} accessibilityRole="button" onPress={() => !busy && setConfirm(false)} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(59,42,47,0.45)' }} />
          <View accessibilityViewIsModal style={{ backgroundColor: c.surface, borderTopLeftRadius: radii.hero, borderTopRightRadius: radii.hero, paddingHorizontal: spacing.xl, paddingTop: spacing.xl, paddingBottom: Math.max(insets.bottom, 24), gap: spacing.md, alignItems: 'center', borderWidth: 1.5, borderColor: c.edgeRose }}>
            <Mochi mood="sleeping" color="#DCCBFF" size={92} />
            <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 26, color: c.text, textAlign: 'center' }}>{t('settings.unpair.confirmTitle', { name })}</Text>
            <Text style={{ fontFamily: fonts.medium, fontSize: 15, lineHeight: 22, color: c.textMuted, textAlign: 'center' }}>{t('settings.unpair.confirmBody', { name })}</Text>
            <View style={{ alignSelf: 'stretch', gap: spacing.sm, marginTop: spacing.xs }}>
              <PressableScale onPress={go} disabled={busy} haptic accessibilityLabel={t('settings.unpair.button')} style={{ minHeight: 52, borderRadius: radii.pill, backgroundColor: c.danger, alignItems: 'center', justifyContent: 'center', opacity: busy ? 0.6 : 1 }}>
                <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: c.onPrimary }}>{busy ? t('settings.unpair.unpairing') : t('settings.unpair.button')}</Text>
              </PressableScale>
              <PressableScale onPress={() => setConfirm(false)} disabled={busy} accessibilityLabel={t('settings.unpair.stay')} style={{ minHeight: 52, borderRadius: radii.pill, borderWidth: 2, borderColor: c.edgeRose, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: c.text }}>{t('settings.unpair.stay')}</Text>
              </PressableScale>
            </View>
          </View>
        </View>
      </Modal>
    </Screen>
  );
}
