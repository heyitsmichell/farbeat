// Gift arrived (recipient): "{giver} gave you a year of Farbeat Pro", with the buyer's note. Celebrated once per gift per device.
import { useEffect, useRef, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { queueTap } from '../src/lib/data';
import { prefs } from '../src/lib/mmkv';
import { useAckProCelebration, useProStatus } from '../src/lib/pro';
import { giftSeenKey, shortDate } from '../src/lib/proLogic';
import { Mochi } from '../src/components/Mochi';
import { Body, Button, Caption, Screen } from '../src/ui';
import { haptics } from '../src/theme/haptics';
import { useTheme } from '../src/theme/useTheme';
import { fonts, radii, spacing } from '../src/theme/tokens';
import { useMochiColours } from '../src/lib/mochiColours';

const DOTS = ['#FBC9D5', '#CFE6FF', '#DCCBFF', '#FFE7A8', '#CDEBDB', '#FBC9D5', '#FFE7A8', '#CFE6FF'];

export default function GiftArrived() {
  const { me: mochiMe, them: mochiThem, meWear, themWear } = useMochiColours();
  const { c } = useTheme();
  const router = useRouter();
  const { status, partnerName } = useProStatus();
  const ack = useAckProCelebration();
  const done = useRef(false);
  const [busy, setBusy] = useState(false);
  const g = status.gift;
  const giver = g?.from_name ?? partnerName;

  // Once per gift: mark it seen as soon as it is on screen.
  useEffect(() => {
    if (done.current || !g) return;
    done.current = true;
    try { prefs.set(giftSeenKey(g), true); } catch { /* best effort */ }
    void ack();
  }, [g, ack]);

  const close = () => (router.canGoBack() ? router.back() : router.replace('/' as never));
  const thank = async () => {
    setBusy(true);
    try { await queueTap(); haptics.vibeSent(); } catch { /* a missed heart is fine; they will feel the next one */ }
    setBusy(false);
    close();
  };
  return (
    <Screen>
      <ScrollView contentContainerStyle={{ alignItems: 'center', gap: spacing.md, paddingTop: spacing.xl, paddingBottom: spacing.lg }}>
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ alignSelf: 'stretch', alignItems: 'center' }}>
          <View style={{ flexDirection: 'row', justifyContent: 'center', gap: spacing.sm, marginBottom: spacing.sm }}>
            {DOTS.map((d, i) => <View key={i} style={{ width: 8 + (i % 3) * 3, height: 8 + (i % 3) * 3, borderRadius: 8, backgroundColor: d, marginTop: (i % 2) * 8 }} />)}
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: spacing.md }}>
            <Mochi mood="happy" size={96} color={mochiThem} wear={themWear} />
            <Mochi mood="hug" size={96} color={mochiMe} wear={meWear} />
          </View>
        </View>
        <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 28, lineHeight: 34, color: c.text, textAlign: 'center' }}>{`${giver} gave you a year of Farbeat Pro`}</Text>
        {g?.note ? (
          <View style={{ alignSelf: 'stretch', backgroundColor: c.butterTint, borderRadius: radii.card, padding: spacing.lg, gap: spacing.xs }}>
            <Text style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 1, color: c.onButter }}>{`${giver.toUpperCase()} WROTE`}</Text>
            <Text style={{ fontFamily: fonts.hand, fontSize: 24, lineHeight: 29, color: c.text }}>{g.note}</Text>
          </View>
        ) : null}
        <Body muted style={{ textAlign: 'center' }}>{g?.until ? `It’s yours for a year, until ${shortDate(g.until)}.` : "It’s yours for a year."}</Body>
        <View style={{ alignSelf: 'stretch' }}>
          <Button title={`Say thank you to ${giver}`} onPress={() => void thank()} disabled={busy} />
          <Button title="Look around first" variant="ghost" onPress={close} />
        </View>
        <Caption style={{ textAlign: 'center' }}>Saying thank you sends a heart.</Caption>
      </ScrollView>
    </Screen>
  );
}
