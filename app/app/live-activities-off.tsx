// iOS only: how to turn Live Activities back on so the visit-day countdown can sit on the Lock Screen.
import { useEffect } from 'react';
import { Linking, Platform, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Screen } from '../src/ui';
import { Mochi } from '../src/components/Mochi';
import { PermissionScreen } from '../src/components/PermissionScreen';
import { useMyCouple } from '../src/lib/AppProvider';
import { useTheme } from '../src/theme/useTheme';
import { fonts, radii } from '../src/theme/tokens';

function BannerPreview({ partner }: { partner: string }) {
  const { c } = useTheme();
  return (
    <View accessible accessibilityLabel={`Preview: ${partner}, visit day, landing in 1 hour 59 minutes`}
      style={{ backgroundColor: c.surface, borderRadius: radii.card, padding: 14, gap: 6, width: '100%' }}>
      <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: c.textMuted }}>{partner} · Visit day</Text>
      <Text style={{ fontFamily: fonts.display, fontSize: 22, color: c.text }}>Landing in 1h 59m</Text>
      <View style={{ height: 6, borderRadius: 3, backgroundColor: c.border, overflow: 'hidden' }}>
        <View style={{ width: '78%', height: 6, backgroundColor: c.primary }} />
      </View>
    </View>
  );
}

export default function LiveActivitiesOff() {
  const router = useRouter();
  const { data: pair } = useMyCouple();
  const partner = pair?.partner?.display_name ?? 'Your person';
  const leave = () => { if (router.canGoBack()) router.back(); else router.replace('/'); };
  useEffect(() => { if (Platform.OS !== 'ios') leave(); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (Platform.OS !== 'ios') return <Screen><View /></Screen>;
  return (
    <PermissionScreen
      illustration={<Mochi mood="missing" color="#DCCBFF" size={96} />}
      title="Live Activities are off"
      body="On visit day, Farbeat can keep the countdown on your Lock Screen so you can watch the hours go by."
      preview={<BannerPreview partner={partner} />}
      cardTitle="Settings › Farbeat › Live Activities"
      items={['Open Settings', 'Tap Farbeat', 'Turn on Live Activities']}
      numbered
      primaryLabel="Open Settings"
      onPrimary={() => void Linking.openSettings()}
      secondaryLabel="Not now"
      onSecondary={leave}
    />
  );
}
