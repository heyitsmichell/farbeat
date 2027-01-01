// Fall asleep together. Always Dusk, whatever the app look. Two mochis on one cloud breathe on a shared 4 s wall-clock loop.
import { useEffect, useRef, useState } from 'react';
import { Pressable, Text, View, useWindowDimensions } from 'react-native';
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import Svg, { Circle, G, Path } from 'react-native-svg';
import Animated, { Easing, cancelAnimation, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppStatusBar } from '../src/components/AppStatusBar';
import { useMyCouple } from '../src/lib/AppProvider';
import { useMyProfile, usePartnerOnline } from '../src/lib/phase2Hooks';
import { useLogSleep, useTick } from '../src/lib/togetherHooks';
import { useUses24h } from '../src/lib/clockFormat';
import { BREATH_MS, breathPhase, breathWord, clockIn, dimMinutesLeft, dimOpacity, ringInBackdrop } from '../src/lib/sleepTogether';
import { setAsleepMode } from '../src/sync/presence';
import { Mochi } from '../src/components/Mochi';
import { PressableScale } from '../src/ui';
import { fonts, radii } from '../src/theme/tokens';
import { goBack } from '../src/lib/goBack';
import { useMochiColours } from '../src/lib/mochiColours';

const BG = '#1B1424';
const TEXT = '#F7EEF6';
const MUTED = '#CDBEDB';
const GOLD = '#FFD89A';

/** One shared value 0..1 that follows the wall clock, so two phones stay in step without any network. */
function useSharedBreath(reduce: boolean) {
  const phase = useSharedValue(0);
  useEffect(() => {
    if (reduce) { cancelAnimation(phase); phase.value = 0.5; return; }
    const p0 = breathPhase(Date.now());
    phase.value = p0;
    phase.value = withSequence(
      withTiming(1, { duration: (1 - p0) * BREATH_MS, easing: Easing.linear }),
      withRepeat(withSequence(withTiming(0, { duration: 0 }), withTiming(1, { duration: BREATH_MS, easing: Easing.linear })), -1),
    );
    return () => cancelAnimation(phase);
  }, [reduce, phase]);
  return phase;
}

/** The breathing ring and its faint glow. */
function Ring({ cx, cy }: { cx: number; cy: number }) {
  return (
    <>
      <Circle cx={cx} cy={cy} r={150} fill={GOLD} opacity={0.05} />
      <Circle cx={cx} cy={cy} r={104} fill="none" stroke={GOLD} strokeOpacity={0.25} strokeWidth={2} />
    </>
  );
}

// Short loopable rain bed (generated, ~20 s mono). Quiet by design; follows the phone's silent-mode defaults.
const RAIN = require('../assets/sounds/rain.wav');
const RAIN_VOLUME = 0.35;

export default function SleepTogether() {
  const { me: mochiMe, them: mochiThem, meWear, themWear } = useMochiColours();
  const reduce = useReducedMotion();
  const { width, height } = useWindowDimensions();
  const low = height < 720; // less air above, so the words stay clear of the buttons (QA-P2-249)
  const backdropRing = ringInBackdrop(width, height);
  const { data: pair } = useMyCouple();
  const { data: me } = useMyProfile();
  const here = usePartnerOnline();
  const logSleep = useLogSleep();
  const name = pair?.partner?.display_name ?? 'your person';
  const myTz = me?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  const theirTz = pair?.partner?.timezone;
  const start = useRef(Date.now());
  const dimFrom = useRef(Date.now());
  const everBoth = useRef(false);
  const now = useTick(1000);
  const use24 = useUses24h();
  if (here) everBoth.current = true;
  const [word, setWord] = useState(breathWord(breathPhase(Date.now())));
  const phase = useSharedBreath(!!reduce);
  const dim = useSharedValue(0);
  const elapsed = now - dimFrom.current;
  const [rain, setRain] = useState(false);
  const rainPlayer = useRef<AudioPlayer | null>(null);
  const stopRain = () => { try { rainPlayer.current?.pause(); rainPlayer.current?.remove(); } catch { /* already released */ } rainPlayer.current = null; };
  useEffect(() => stopRain, []);
  const toggleRain = async () => {
    if (rain) { stopRain(); setRain(false); return; }
    try {
      await setAudioModeAsync({ playsInSilentMode: false, allowsRecording: false, interruptionMode: 'mixWithOthers' });
      const p = createAudioPlayer(RAIN);
      p.loop = true; p.volume = RAIN_VOLUME; p.play();
      rainPlayer.current = p; setRain(true);
    } catch { setRain(false); }
  };

  useEffect(() => { setAsleepMode(true); return () => setAsleepMode(false); }, []);
  useEffect(() => {
    if (reduce) { setWord('breathe in… and out…'); return; }
    const i = setInterval(() => setWord(breathWord(breathPhase(Date.now()))), 400);
    return () => clearInterval(i);
  }, [reduce]);
  useEffect(() => { dim.value = withTiming(dimOpacity(Date.now() - dimFrom.current), { duration: 1000 }); }, [now, dim]);

  const lung = useAnimatedStyle(() => ({ transform: [{ scaleY: 1 + 0.04 * (0.5 - 0.5 * Math.cos(phase.value * 2 * Math.PI)) }] }));
  const dimStyle = useAnimatedStyle(() => ({ opacity: dim.value }));
  const undim = () => { dimFrom.current = Date.now(); dim.value = withTiming(0, { duration: 250 }); };
  const left = dimMinutesLeft(elapsed);

  const goodnight = () => {
    const ended = new Date();
    const started = new Date(start.current);
    logSleep(started, ended, everBoth.current).catch(() => { /* outbox keeps trying; never block goodnight */ });
    stopRain();
    goBack();
  };

  return (
    <View style={{ flex: 1, backgroundColor: BG }} onTouchStart={undim}>
      <Svg width="100%" height="100%" viewBox="0 0 390 844" preserveAspectRatio="xMidYMin slice" style={{ position: 'absolute' }} pointerEvents="none">
        <G fill="#FFF3C9" opacity={0.7}>
          <Circle cx={50} cy={120} r={1.5} /><Circle cx={330} cy={90} r={1.8} /><Circle cx={260} cy={200} r={1.2} /><Circle cx={90} cy={260} r={1.4} /><Circle cx={350} cy={320} r={1.3} /><Circle cx={170} cy={70} r={1.6} />
        </G>
        {backdropRing ? <Ring cx={195} cy={470} /> : null}
      </Svg>
      <AppStatusBar style="light" />
      <SafeAreaView style={{ flex: 1, paddingHorizontal: 24, paddingBottom: 24 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Pressable onPress={() => goBack()} accessibilityRole="link" accessibilityLabel="Leave" style={{ minHeight: 44, justifyContent: 'center', paddingRight: 16 }}>
            <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: GOLD }}>Leave</Text>
          </Pressable>
          <Text style={{ fontFamily: fonts.semibold, fontSize: 13, color: MUTED }}>{left > 0 ? `Screen dims in ${left} min` : 'Screen is resting'}</Text>
        </View>

        <View style={{ alignItems: 'center', marginTop: low ? 16 : 40 }}>
          <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 28, lineHeight: 34, color: TEXT, textAlign: 'center' }}>{here ? `Falling asleep with ${name}` : `${name} isn’t here yet`}</Text>
          <Text style={{ marginTop: 6, fontSize: 14, fontFamily: fonts.semibold, color: MUTED, textAlign: 'center' }}>
            {theirTz ? `Your ${clockIn(new Date(now), myTz, use24)} · ${clockIn(new Date(now), theirTz, use24)} for them` : `Your ${clockIn(new Date(now), myTz, use24)}`}
          </Text>
          {!here ? <Text style={{ marginTop: 4, fontSize: 13, fontFamily: fonts.medium, color: MUTED, textAlign: 'center' }}>You can still drift off. They’ll see you were here.</Text> : null}
        </View>

        <View style={{ alignSelf: 'center', marginTop: low ? 20 : 48, width: 300, height: 190 }}>
          {backdropRing ? null : (
            // Centred on the two Mochis, and first, so the cloud and they are drawn over it.
            <Svg width={300} height={300} style={{ position: 'absolute', top: -54 }} pointerEvents="none">
              <Ring cx={150} cy={150} />
            </Svg>
          )}
          <Svg width={300} height={190} viewBox="0 0 300 190" style={{ position: 'absolute' }}>
            <Path d="M10 168 C 60 130, 240 130, 290 168 C 250 190, 50 190, 10 168 Z" fill="#33284A" />
          </Svg>
          <Animated.View style={[{ position: 'absolute', left: 34, top: 46, transformOrigin: 'bottom', opacity: here ? 1 : 0.3 }, lung]}>
            <Mochi mood="sleeping" color={mochiThem} wear={themWear} size={118} still />
          </Animated.View>
          <Animated.View style={[{ position: 'absolute', right: 34, top: 46, transformOrigin: 'bottom' }, lung]}>
            <Mochi mood="happy" color={mochiMe} wear={meWear} size={118} still />
          </Animated.View>
        </View>

        <Text style={{ marginTop: low ? 16 : 36, textAlign: 'center', fontFamily: fonts.hand, fontSize: 26, color: GOLD }}>{word}</Text>
        <Text style={{ marginTop: 6, textAlign: 'center', fontSize: 13, fontFamily: fonts.semibold, color: MUTED, lineHeight: 20 }}>
          {here ? 'Your mochis breathe at the same pace.\nWhen one of you drifts off, the other sees it.' : 'Your mochi breathes on its own for now.\nIt will find the same pace when they arrive.'}
        </Text>

        <View style={{ flex: 1, minHeight: 12 }} />
        <PressableScale onPress={() => void toggleRain()} accessibilityLabel="Rain sounds" accessibilityRole="switch" accessibilityState={{ checked: rain }} containerStyle={{ marginBottom: 12 }}
          style={{ minHeight: 48, borderRadius: radii.pill, borderWidth: 1.5, borderColor: rain ? GOLD : '#4A3D63', backgroundColor: rain ? 'rgba(255,216,154,0.12)' : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: rain ? GOLD : MUTED }}>{rain ? 'Rain sounds · on' : 'Rain sounds'}</Text>
        </PressableScale>
        <PressableScale haptic onPress={goodnight} accessibilityLabel="Goodnight" style={{ minHeight: 52, borderRadius: radii.pill, backgroundColor: GOLD, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: '#2A1E14' }}>Goodnight</Text>
        </PressableScale>
      </SafeAreaView>
      <Animated.View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: '#000000' }, dimStyle]} />
    </View>
  );
}
