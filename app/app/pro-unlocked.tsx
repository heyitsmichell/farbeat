// Partner celebration (design: Unlocked.dc.html): "{payer} included you in Farbeat Pro". Shown once, then acknowledged.
import { useEffect, useRef, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { queueTap } from '../src/lib/data';
import { useAckProCelebration, useProStatus } from '../src/lib/pro';
import { Mochi } from '../src/components/Mochi';
import { Body, Button, Caption, Screen } from '../src/ui';
import { haptics } from '../src/theme/haptics';
import { useTheme } from '../src/theme/useTheme';
import { fonts, radii, spacing } from '../src/theme/tokens';

export default function ProUnlocked() {
  const { c } = useTheme();
  const router = useRouter();
  const { partnerName: name } = useProStatus();
  const ack = useAckProCelebration();
  const acked = useRef(false);
  const [busy, setBusy] = useState(false);

  // Once per unlock: acknowledge as soon as it is on screen.
  useEffect(() => { if (!acked.current) { acked.current = true; void ack(); } }, [ack]);

  const close = () => (router.canGoBack() ? router.back() : router.replace('/' as never));
  const thank = async () => {
    setBusy(true);
    try { await queueTap(); haptics.vibeSent(); } catch { /* a missed heart is fine; they will feel the next one */ }
    setBusy(false);
    close();
  };
  const ideas = [`Leave ${name} a morning voice tonight`, `Put ${name}'s doodles on your home screen`, `Write ${name} a letter to open later`];
  return (
    <Screen>
      <ScrollView contentContainerStyle={{ alignItems: 'center', gap: spacing.md, paddingTop: spacing.xl, paddingBottom: spacing.lg }}>
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ flexDirection: 'row', alignItems: 'flex-end', gap: spacing.md }}>
          <Mochi mood="happy" size={96} />
          <Mochi mood="hug" size={96} color="#DCCBFF" />
        </View>
        <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 28, lineHeight: 34, color: c.text, textAlign: 'center' }}>{`${name} included you in Farbeat Pro`}</Text>
        <Body muted style={{ textAlign: 'center' }}>One subscription covers you both. Nothing to pay, nothing to set up. It's already on.</Body>
        <View style={{ alignSelf: 'stretch', backgroundColor: c.lavenderTint, borderRadius: radii.card, padding: spacing.lg, gap: spacing.xs }}>
          <Text style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 1, color: c.onLavender }}>NEW FOR YOU TWO</Text>
          {ideas.map((t) => <Text key={t} style={{ fontFamily: fonts.medium, fontSize: 15, color: c.text }}>{`· ${t}`}</Text>)}
        </View>
        <View style={{ alignSelf: 'stretch' }}>
          <Button title={`Say thank you to ${name}`} onPress={() => void thank()} disabled={busy} />
          <Button title="Look around first" variant="ghost" onPress={close} />
        </View>
        <Caption style={{ textAlign: 'center' }}>Saying thank you sends a heart.</Caption>
      </ScrollView>
    </Screen>
  );
}
