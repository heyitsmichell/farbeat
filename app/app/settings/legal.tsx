import { useState } from 'react';
import { Linking, ScrollView, Text, View } from 'react-native';
import Constants from 'expo-constants';
import { ChevronRight, ExternalLink, FileText, Scale, Shield } from 'lucide-react-native';
import { useRouter } from 'expo-router';
import { Body, Caption, Card, H1, PressableScale, Screen } from '../../src/ui';
import { BackRow } from '../../src/components/PlaceholderScreen';
import { PRIVACY_URL, TERMS_URL } from '../../src/lib/links';
import { useTheme } from '../../src/theme/useTheme';
import { fonts } from '../../src/theme/tokens';
import { useT } from '../../src/i18n';

// expo-web-browser and expo-application are not installed, so links open with Linking and version info comes from expo-constants.
export default function Legal() {
  const { c } = useTheme();
  const t = useT();
  const router = useRouter();
  const [fallback, setFallback] = useState<string | null>(null);
  const version = Constants.expoConfig?.version ?? t('settings.legal.unknown');
  const build = Constants.expoConfig?.ios?.buildNumber ?? (Constants.expoConfig?.android?.versionCode != null ? String(Constants.expoConfig.android.versionCode) : t('settings.legal.unknown'));
  const link = (Icon: typeof Shield, label: string, url: string) => (
    <PressableScale onPress={() => { setFallback(null); Linking.openURL(url).catch(() => setFallback(url)); }} accessibilityRole="link" accessibilityLabel={t('settings.legal.opensInBrowser', { label })} style={{ minHeight: 44, justifyContent: 'center' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 }}>
        <Icon size={20} color={c.textMuted} />
        <View style={{ flex: 1 }}><Body>{label}</Body></View>
        <ExternalLink size={18} color={c.textMuted} />
      </View>
    </PressableScale>
  );
  return (
    <Screen style={{ padding: 0 }}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 16, paddingBottom: 32 }}>
        <BackRow />
        <H1>{t('settings.legal.title')}</H1>
        <Card quiet style={{ gap: 4 }}>
          {link(Shield, t('settings.legal.privacy'), PRIVACY_URL)}
          {link(FileText, t('settings.legal.terms'), TERMS_URL)}
          <PressableScale onPress={() => router.push('/settings/licences' as never)} accessibilityRole="link" accessibilityLabel={t('settings.legal.licences')} style={{ minHeight: 44, justifyContent: 'center' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 }}>
              <Scale size={20} color={c.textMuted} />
              <View style={{ flex: 1 }}><Body>{t('settings.legal.licences')}</Body></View>
              <ChevronRight size={18} color={c.textMuted} />
            </View>
          </PressableScale>
          {fallback ? (
            <View accessibilityLiveRegion="polite" style={{ paddingVertical: 8, gap: 2 }}>
              <Caption>{t('settings.legal.fallback')}</Caption>
              <Text selectable style={{ fontFamily: fonts.bold, fontSize: 15, color: c.text }}>{fallback}</Text>
            </View>
          ) : null}
        </Card>
        <Card quiet style={{ gap: 8, marginTop: 12 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Body>{t('settings.legal.version')}</Body><Body muted>{version}</Body></View>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Body>{t('settings.legal.build')}</Body><Body muted>{build}</Body></View>
        </Card>
      </ScrollView>
    </Screen>
  );
}
