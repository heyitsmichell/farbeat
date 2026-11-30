import { useState } from 'react';
import { Linking, ScrollView, Text, View } from 'react-native';
import Constants from 'expo-constants';
import { ExternalLink, FileText, Scale, Shield } from 'lucide-react-native';
import { Body, Caption, Card, H1, PressableScale, Screen } from '../../src/ui';
import { BackRow } from '../../src/components/PlaceholderScreen';
import { LICENCES_URL, PRIVACY_URL, TERMS_URL } from '../../src/lib/links';
import { useTheme } from '../../src/theme/useTheme';
import { fonts } from '../../src/theme/tokens';

// expo-web-browser and expo-application are not installed, so links open with Linking and version info comes from expo-constants.
export default function Legal() {
  const { c } = useTheme();
  const [fallback, setFallback] = useState<string | null>(null);
  const version = Constants.expoConfig?.version ?? 'unknown';
  const build = Constants.expoConfig?.ios?.buildNumber ?? (Constants.expoConfig?.android?.versionCode != null ? String(Constants.expoConfig.android.versionCode) : 'unknown');
  const link = (Icon: typeof Shield, label: string, url: string) => (
    <PressableScale onPress={() => { setFallback(null); Linking.openURL(url).catch(() => setFallback(url)); }} accessibilityRole="link" accessibilityLabel={`${label}. Opens in your browser`} style={{ minHeight: 44, justifyContent: 'center' }}>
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
        <H1>Privacy and terms</H1>
        <Card quiet style={{ gap: 4 }}>
          {link(Shield, 'Privacy policy', PRIVACY_URL)}
          {link(FileText, 'Terms of use', TERMS_URL)}
          {link(Scale, 'Licences', LICENCES_URL)}
          {fallback ? (
            <View accessibilityLiveRegion="polite" style={{ paddingVertical: 8, gap: 2 }}>
              <Caption>Nothing on this phone could open that. Press and hold to copy:</Caption>
              <Text selectable style={{ fontFamily: fonts.bold, fontSize: 15, color: c.text }}>{fallback}</Text>
            </View>
          ) : null}
        </Card>
        <Card quiet style={{ gap: 8, marginTop: 12 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Body>Version</Body><Body muted>{version}</Body></View>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Body>Build</Body><Body muted>{build}</Body></View>
        </Card>
      </ScrollView>
    </Screen>
  );
}
