// Partner celebration (design: Unlocked.dc.html): "{payer} included you in Farbeat Pro". Shown once, then acknowledged.
import { useEffect, useRef, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useRouter } from 'expo-router';
import { queueTap } from '../src/lib/data';
import { useAckProCelebration, useProStatus } from '../src/lib/pro';
import { Mochi } from '../src/components/Mochi';
import { HeartIcon } from '../src/components/icons';
import { Body, Button, Caption, Screen } from '../src/ui';
import { haptics } from '../src/theme/haptics';
import { useTheme } from '../src/theme/useTheme';
import { fonts, radii, spacing } from '../src/theme/tokens';
import { useMochiColours } from '../src/lib/mochiColours';

export default function ProUnlocked() {
  const { me: mochiMe, them: mochiThem, meWear, themWear } = useMochiColours();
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
  const ideas = [`Leave ${name} a morning voice tonight`, `Put ${name}’s doodles on your home screen`, `Write ${name} a letter to open later`, 'Plan your next visit, day by day'];
  const heart = (size: number, at: { top: number; left?: `${number}%`; right?: `${number}%` }) => (
    <View style={{ position: 'absolute', opacity: 0.6, ...at }}><HeartIcon size={size} color={c.primary} fill={c.primary} /></View>
  );
  const backdrop = (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: '60%' }}>
      <Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
        <Defs><LinearGradient id="unlocked" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor={c.blushTint} /><Stop offset="1" stopColor={c.bg} /></LinearGradient></Defs>
        <Rect x={0} y={0} width={100} height={100} fill="url(#unlocked)" />
      </Svg>
    </View>
  );
  return (
    <Screen backdrop={backdrop}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1, alignItems: 'center', gap: spacing.md, paddingTop: spacing.xl, paddingBottom: spacing.lg }}>
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ alignSelf: 'stretch', flexDirection: 'row', justifyContent: 'center', alignItems: 'flex-end', gap: spacing.xl, paddingTop: spacing.xl }}>
          {heart(18, { top: 8, left: '8%' })}
          {heart(12, { top: 0, right: '18%' })}
          {heart(16, { top: 36, right: '5%' })}
          {/* The "call" face laughs and brings its own small sparkle. */}
          <Mochi mood="call" size={96} color={mochiThem} wear={themWear} />
          <Mochi mood="happy" size={96} color={mochiMe} wear={meWear} />
        </View>
        <Text style={{ fontFamily: fonts.hand, fontSize: 26, color: c.link }}>surprise</Text>
        <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 28, lineHeight: 34, color: c.text, textAlign: 'center' }}>{`${name} included you in Farbeat Pro`}</Text>
        <Body muted style={{ textAlign: 'center' }}>One subscription covers you both. Nothing to pay, nothing to set up. It’s already on.</Body>
        <View style={{ alignSelf: 'stretch', backgroundColor: c.surface, borderWidth: 1.5, borderColor: c.border, borderRadius: radii.card, padding: spacing.lg, gap: spacing.sm }}>
          <Text accessibilityRole="header" style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 1, color: c.textMuted }}>NEW FOR YOU TWO</Text>
          {ideas.map((t) => <Text key={t} style={{ fontFamily: fonts.bold, fontSize: 15, color: c.text }}>{t}</Text>)}
        </View>
        <View style={{ flexGrow: 1 }} />
        <View style={{ alignSelf: 'stretch' }}>
          <Button title={`Say thank you to ${name}`} onPress={() => void thank()} disabled={busy} />
          <Button title="Look around first" variant="ghost" onPress={close} />
        </View>
        <Caption style={{ textAlign: 'center' }}>Saying thank you sends a heart.</Caption>
      </ScrollView>
    </Screen>
  );
}
