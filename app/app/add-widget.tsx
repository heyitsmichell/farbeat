// Add the Farbeat widget to the Home Screen. Reached from Settings.
import { useState } from 'react';
import { Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Button, Screen } from '../src/ui';
import { BackRow } from '../src/components/PlaceholderScreen';
import { Mochi } from '../src/components/Mochi';
import { useMyCouple } from '../src/lib/AppProvider';
import { defaultWidgetPlatform, WIDGET_STEPS, type WidgetPlatform } from '../src/lib/notificationsLogic';
import { useTheme } from '../src/theme/useTheme';
import { fonts, radii, spacing } from '../src/theme/tokens';
import { useMochiColours } from '../src/lib/mochiColours';

export default function AddWidget() {
  const { them: mochiThem, themWear } = useMochiColours();
  const { c } = useTheme();
  const router = useRouter();
  const { data: pair } = useMyCouple();
  const partner = pair?.partner?.display_name ?? 'Your person';
  const [os, setOs] = useState<WidgetPlatform>(defaultWidgetPlatform(Platform.OS));
  const done = () => { if (router.canGoBack()) router.back(); else router.replace('/'); };
  return (
    <Screen style={{ padding: 0 }}>
      <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.lg * 2 }} showsVerticalScrollIndicator={false}>
        <BackRow />
        <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 26, lineHeight: 32, color: c.text, textAlign: 'center' }}>Add the widget</Text>
        <Text style={{ fontFamily: fonts.body, fontSize: 15, lineHeight: 22, color: c.textMuted, textAlign: 'center', marginTop: spacing.sm }}>Keep {partner} on your Home Screen, even when Farbeat is closed.</Text>
        <View accessibilityRole="tablist" style={{ flexDirection: 'row', backgroundColor: c.surfaceAlt, borderRadius: radii.md, padding: 4, marginTop: spacing.lg }}>
          {(['ios', 'android'] as const).map((k) => (
            <Pressable key={k} onPress={() => setOs(k)} accessibilityRole="tab" accessibilityState={{ selected: os === k }} accessibilityLabel={k === 'ios' ? 'iOS' : 'Android'}
              style={{ flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: radii.md - 2, backgroundColor: os === k ? c.surface : 'transparent' }}>
              <Text style={{ fontFamily: os === k ? fonts.bold : fonts.medium, fontSize: 14, color: c.text }}>{k === 'ios' ? 'iOS' : 'Android'}</Text>
            </Pressable>
          ))}
        </View>
        <View style={{ backgroundColor: c.surface, borderRadius: radii.card, padding: spacing.lg, gap: spacing.md, marginTop: spacing.lg }}>
          {WIDGET_STEPS[os].map((line, i) => (
            <View key={line} style={{ flexDirection: 'row', gap: spacing.md }}>
              <Text style={{ fontFamily: fonts.bold, fontSize: 14, lineHeight: 21, color: c.primary, minWidth: 18 }}>{i + 1}.</Text>
              <Text style={{ flex: 1, fontFamily: fonts.medium, fontSize: 14, lineHeight: 21, color: c.text }}>{line}</Text>
            </View>
          ))}
        </View>
        <View accessible accessibilityLabel={`Widget preview: ${partner} on your Home Screen`}
          style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: c.lavenderTint, borderRadius: radii.card, padding: spacing.lg, marginTop: spacing.lg }}>
          <Mochi mood="happy" color={mochiThem} wear={themWear} size={56} still />
          <View style={{ flex: 1 }}>
            <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.text }}>{partner}</Text>
            <Text style={{ fontFamily: fonts.body, fontSize: 13, color: c.textMuted }}>Thinking of you</Text>
          </View>
        </View>
        <View style={{ marginTop: spacing.lg }}><Button title="Done" onPress={done} /></View>
      </ScrollView>
    </Screen>
  );
}
