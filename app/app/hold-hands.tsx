// F5 (Pro): hold hands. Realtime Presence `holding`; when both hold, the dots drift together and merge with a slow haptic pulse.
import { useEffect, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import { useAuth, useMyCouple } from '../src/lib/AppProvider';
import { useLiveMoment, useProStatus } from '../src/lib/pro';
import { insertHandHold } from '../src/lib/delightApi';
import { setHolding, subscribeHold, type HoldState } from '../src/sync/presence';
import { Body, Button, H1, Screen } from '../src/ui';
import { BackRow } from '../src/components/PlaceholderScreen';
import { useTheme } from '../src/theme/useTheme';
import { spacing, fonts } from '../src/theme/tokens';
import { Hand as HandIcon } from 'lucide-react-native';
import { haptics } from '../src/theme/haptics';
import { playPattern } from '../modules/couple-haptics';

const PULSE = [{ t_ms: 0, dur_ms: 60, intensity: 0.5 }, { t_ms: 180, dur_ms: 90, intensity: 0.8 }];

function fmt(ms: number) { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`; }

export default function HoldHands() {
  const { c } = useTheme();
  const router = useRouter();
  const reduce = useReducedMotion();
  const { session } = useAuth();
  const { data: pair } = useMyCouple();
  const pro = useProStatus().pro;
  const pname = pair?.partner?.display_name ?? 'your person';
  const [hs, setHs] = useState<HoldState>({ me: false, partner: false, merged: false, partnerOnline: false });
  const [last, setLast] = useState<number | null>(null);
  const mergedAt = useRef<number | null>(null);
  const prev = useRef<HoldState>(hs);
  useLiveMoment(hs.merged); // never a paywall while holding hands

  const gap = useSharedValue(110); // distance of each dot from center
  const glow = useSharedValue(1);
  useEffect(() => subscribeHold(setHs), []);
  useEffect(() => () => { void setHolding(false); }, []);

  useEffect(() => {
    const merged = hs.merged;
    gap.value = withTiming(merged ? 0 : 110, { duration: reduce ? 0 : 1400, easing: Easing.inOut(Easing.cubic) });
    glow.value = merged && !reduce ? withRepeat(withSequence(withTiming(1.25, { duration: 600 }), withTiming(1, { duration: 600 })), -1) : withTiming(1, { duration: 200 });
    if (merged && mergedAt.current == null) mergedAt.current = Date.now();
    // Whoever releases last writes the hold (so the row is written once).
    if (!merged && mergedAt.current != null) {
      const dur = Date.now() - mergedAt.current; const started = mergedAt.current; mergedAt.current = null;
      setLast(dur);
      // The merge ended because the partner let go while I still hold: I am the last holder, so I write the row.
      const iAmLast = hs.me && !hs.partner;
      if (iAmLast && pair && session) insertHandHold(pair.couple.id, session.user.id, new Date(started), new Date()).catch(() => {});
    }
    prev.current = hs;
  }, [hs.merged]);

  // Slow repeating haptic pulse while merged (Pro, foreground only).
  useEffect(() => {
    if (!hs.merged) return;
    const fire = () => { if (!playPattern(PULSE)) haptics.vibeSent(); };
    haptics.holdMerge(); fire();
    const t = setInterval(fire, 1600);
    return () => clearInterval(t);
  }, [hs.merged]);

  const left = useAnimatedStyle(() => ({ transform: [{ translateX: -gap.value }, { scale: glow.value }] }));
  const right = useAnimatedStyle(() => ({ transform: [{ translateX: gap.value }, { scale: glow.value }] }));

  if (!pro) {
    return (
      <Screen>
        <BackRow />
        <H1>Hold hands</H1>
        <Body muted>Holding hands together is part of Farbeat Pro. One subscription covers you both.</Body>
        <Button title="See Farbeat Pro" onPress={() => router.push('/paywall')} />
      </Screen>
    );
  }
  // Idle dots get a border so both places read before anyone presses (QA-O30).
  const dot = (bg: string) => ({ position: 'absolute' as const, width: 64, height: 64, borderRadius: 32, backgroundColor: bg, opacity: 0.9, borderWidth: 2, borderColor: c.border });
  return (
    <Screen>
      <BackRow />
      <H1>Hold hands</H1>
      <View accessible accessibilityLabel={hs.partnerOnline ? `${pname} is here` : `Waiting for ${pname}`} style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: hs.partnerOnline ? c.mintTint : c.surfaceAlt, borderRadius: 999, paddingHorizontal: 12, minHeight: 32, marginBottom: spacing.sm }}>
        <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: hs.partnerOnline ? c.onMint : c.textMuted }} />
        <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: hs.partnerOnline ? c.onMint : c.textMuted }}>{hs.partnerOnline ? `${pname} is here` : `Waiting for ${pname}`}</Text>
      </View>
      <Body muted>Both of you press and hold at the same time. Keep the app open on both phones.</Body>
      <View style={{ height: 220, alignItems: 'center', justifyContent: 'center' }}>
        <Animated.View style={[dot(hs.me ? c.primary : c.surfaceAlt), left]} />
        <Animated.View style={[dot(hs.partner ? c.accent : c.surfaceAlt), right]} />
      </View>
      <Text accessibilityLiveRegion="polite" style={{ color: c.text, textAlign: 'center', fontSize: 18, fontFamily: fonts.semibold }}>
        {hs.merged ? 'Holding hands' : !hs.partnerOnline ? `Waiting for ${pair?.partner?.display_name ?? 'your person'} to open the app` : hs.partner ? 'They are holding. Join them.' : 'Press and hold'}
      </Text>
      {last != null && !hs.merged && <Text style={{ color: c.textMuted, textAlign: 'center', marginTop: spacing.sm, fontFamily: fonts.semibold }}>{`Held hands for ${fmt(last)}.`}</Text>}
      <Pressable
        onPressIn={() => setHolding(true)} onPressOut={() => setHolding(false)}
        accessibilityRole="button" accessibilityLabel="Hold hands" accessibilityHint="Press and hold"
        style={{ alignSelf: 'center', marginTop: spacing.xl, width: 120, height: 120, borderRadius: 60, backgroundColor: hs.me ? c.primary : c.surfaceAlt, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: c.border }}>
        <HandIcon size={48} color={hs.me ? c.onPrimary : c.text} strokeWidth={1.75} />
      </Pressable>
    </Screen>
  );
}
