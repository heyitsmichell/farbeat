import { useState } from 'react';
import { Linking, Platform, ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import Constants from 'expo-constants';
import { ChevronDown, ChevronRight, ChevronUp, FlagTriangleRight, HeartHandshake, Mail } from 'lucide-react-native';
import { Body, Caption, Card, H1, PressableScale, Screen } from '../../src/ui';
import { BackRow } from '../../src/components/PlaceholderScreen';
import { SUPPORT_EMAIL } from '../../src/lib/links';
import { useTheme } from '../../src/theme/useTheme';
import { fonts, spacing } from '../../src/theme/tokens';
import { useT, type TKey } from '../../src/i18n';

const FAQ: { q: TKey; a: TKey }[] = [
  { q: 'settings.help.faq.pairing.q', a: 'settings.help.faq.pairing.a' },
  { q: 'settings.help.faq.notifications.q', a: 'settings.help.faq.notifications.a' },
  { q: 'settings.help.faq.widgets.q', a: 'settings.help.faq.widgets.a' },
  { q: 'settings.help.faq.pro.q', a: 'settings.help.faq.pro.a' },
  { q: 'settings.help.faq.deleting.q', a: 'settings.help.faq.deleting.a' },
];

export default function Help() {
  const { c } = useTheme();
  const t = useT();
  const router = useRouter();
  const [open, setOpen] = useState<number | null>(null);
  const mail = () => {
    const body = `\n\n---\n${t('settings.help.mailVersion', { version: Constants.expoConfig?.version ?? t('settings.help.unknown'), os: Platform.OS })}`;
    void Linking.openURL(`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(t('settings.help.mailSubject'))}&body=${encodeURIComponent(body)}`).catch(() => undefined);
  };
  return (
    <Screen style={{ padding: 0 }}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 16, paddingBottom: 32 }}>
        <BackRow />
        <H1>{t('settings.help.title')}</H1>
        {FAQ.map((f, i) => {
          const on = open === i;
          const Chev = on ? ChevronUp : ChevronDown;
          return (
            // The answer sits outside the button: a button's label hides the words inside it from screen readers (QA-P2-388).
            <Card key={f.q} quiet style={{ padding: 0 }}>
              <PressableScale onPress={() => setOpen(on ? null : i)} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={t('settings.help.qState', { q: t(f.q), state: on ? t('settings.help.open') : t('settings.help.closed') })}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: spacing.lg }}>
                <View style={{ flex: 1 }}><Body style={{ fontFamily: fonts.bold }}>{t(f.q)}</Body></View>
                <Chev size={18} color={c.textMuted} />
              </PressableScale>
              {on ? <View style={{ paddingHorizontal: spacing.lg, paddingBottom: spacing.lg, marginTop: -8 }}><Body muted>{t(f.a)}</Body></View> : null}
            </Card>
          );
        })}
        <View style={{ marginTop: 16, gap: 10 }}>
          <PressableScale onPress={mail} accessibilityRole="link" accessibilityLabel={t('settings.help.email')}>
            <Card quiet style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <Mail size={20} color={c.textMuted} />
              <View style={{ flex: 1 }}><Body>{t('settings.help.email')}</Body><Caption>{SUPPORT_EMAIL}</Caption></View>
              <ChevronRight size={18} color={c.textMuted} />
            </Card>
          </PressableScale>
          <PressableScale onPress={() => router.push('/settings/report' as never)} accessibilityRole="link" accessibilityLabel={t('settings.help.report')}>
            <Card quiet style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <FlagTriangleRight size={20} color={c.textMuted} />
              <View style={{ flex: 1 }}><Body>{t('settings.help.report')}</Body></View>
              <ChevronRight size={18} color={c.textMuted} />
            </Card>
          </PressableScale>
          <PressableScale onPress={() => router.push('/safety' as never)} accessibilityRole="link" accessibilityLabel={t('safety.title')}>
            <Card quiet style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <HeartHandshake size={20} color={c.textMuted} />
              <View style={{ flex: 1 }}><Body>{t('safety.title')}</Body></View>
              <ChevronRight size={18} color={c.textMuted} />
            </Card>
          </PressableScale>
        </View>
      </ScrollView>
    </Screen>
  );
}
