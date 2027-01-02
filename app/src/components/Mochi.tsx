// Mochi: the cloud-mochi character (port of design/Mochi.dc.html). Six moods; gentle breathing; cross-fade on mood change.
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import Svg, { Circle, Ellipse, G, Path, Text as SvgText } from 'react-native-svg';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import { useTheme } from '../theme/useTheme';
import { MOCHI_THEM, VIBE_META, type Mood, type Vibe } from '../theme/tokens';

const INK = '#3B2A2F';
export const MOCHI_LABELS: Record<Mood, string> = {
  happy: 'Happy Mochi', missing: 'Mochi missing you', busy: 'Busy Mochi',
  hug: 'Mochi asking for a hug', call: 'Mochi ready to call', sleeping: 'Sleeping Mochi',
};

/** Mochi props for an app vibe (or a happy default when the vibe is unknown). */
export function mochiForVibe(vibe?: Vibe | null): { mood: Mood; color: string } {
  if (!vibe) return { mood: 'happy', color: MOCHI_THEM };
  return { mood: VIBE_META[vibe].mood, color: VIBE_META[vibe].body };
}

/** Stroke varies a hair per mood so no two faces are machine-identical. */
const BODY_STROKE: Record<Mood, number> = { happy: 2.4, missing: 2.2, busy: 2.5, hug: 2.3, call: 2.6, sleeping: 2.4 };

function MochiFace({ mood, color }: { mood: Mood; color: string }) {
  return (
    <Svg width="100%" height="100%" viewBox="0 0 120 102">
      {mood === 'sleeping' && (
        <G fill="#FFFFFF" opacity={0.95}><Ellipse cx={60} cy={94} rx={58} ry={9} /><Ellipse cx={22} cy={88} rx={20} ry={10} /><Ellipse cx={98} cy={88} rx={20} ry={10} /></G>
      )}
      {mood === 'hug' && (
        <>
          <Ellipse cx={11} cy={60} rx={11} ry={7} fill={color} stroke={INK} strokeWidth={2.2} transform="rotate(-28 11 60)" />
          <Ellipse cx={109} cy={60} rx={11} ry={7} fill={color} stroke={INK} strokeWidth={2.2} transform="rotate(28 109 60)" />
        </>
      )}
      <Path d="M14 72 C13 35 35 12 59 12 C85 11 107 33 106 73 C105 89 93 94.5 61 94 C28 93 15 87 14 72 Z" fill={color} stroke={INK} strokeWidth={BODY_STROKE[mood]} strokeLinejoin="round" />
      <Ellipse cx={42} cy={32} rx={12} ry={7} fill="#FFFFFF" opacity={0.7} transform="rotate(-24 42 32)" />
      <Ellipse cx={36} cy={69.5} rx={8} ry={4.5} fill="#F28CA6" opacity={0.55} />
      <Ellipse cx={84.5} cy={71} rx={8} ry={4.5} fill="#F28CA6" opacity={0.55} />

      {mood === 'happy' && (
        <>
          <Circle cx={46} cy={58} r={4} fill={INK} /><Circle cx={74} cy={58} r={4} fill={INK} />
          <Circle cx={47.5} cy={56.5} r={1.3} fill="#FFFFFF" /><Circle cx={75.5} cy={56.5} r={1.3} fill="#FFFFFF" />
          <Path d="M53 68 q3.5 4 7 0 q3.5 4 7 0" fill="none" stroke={INK} strokeWidth={2.2} strokeLinecap="round" />
        </>
      )}
      {mood === 'missing' && (
        <>
          <Ellipse cx={46} cy={56} rx={4.4} ry={5} fill={INK} /><Ellipse cx={74} cy={56} rx={4.4} ry={5} fill={INK} />
          <Circle cx={47.6} cy={53.6} r={1.6} fill="#FFFFFF" /><Circle cx={75.6} cy={53.6} r={1.6} fill="#FFFFFF" />
          <Path d="M38 47 q6 -4 11 -1 M82 47 q-6 -4 -11 -1" fill="none" stroke={INK} strokeWidth={2} strokeLinecap="round" />
          <Path d="M55 71 q5 -4 10 0" fill="none" stroke={INK} strokeWidth={2.2} strokeLinecap="round" />
          <Path d="M80 62 q3 5 0 8 q-3 -3 0 -8 Z" fill="#9CCBF2" />
          <Path d="M98 14 c0-4 6-5 7-1 c1-4 7-3 7 1 c0 5-7 9-7 9 s-7-4-7-9 Z" fill="#E0607F" />
        </>
      )}
      {mood === 'busy' && (
        <>
          <Path d="M40 58 h11 M69 58 h11" stroke={INK} strokeWidth={2.6} strokeLinecap="round" />
          <Path d="M54 70 h12" stroke={INK} strokeWidth={2.2} strokeLinecap="round" />
          <Path d="M94 34 q4 6 0 10 q-4 -4 0 -10 Z" fill="#9CCBF2" />
        </>
      )}
      {mood === 'hug' && (
        <>
          <Path d="M41 58 q5 -5 10 0 M69 58 q5 -5 10 0" fill="none" stroke={INK} strokeWidth={2.4} strokeLinecap="round" />
          <Path d="M52 70 q2 -3 4 0 q2 3 4 0 q2 -3 4 0 q2 3 4 0" fill="none" stroke={INK} strokeWidth={2} strokeLinecap="round" />
        </>
      )}
      {mood === 'call' && (
        <>
          <Path d="M41 59 q5 -6 10 0 M69 59 q5 -6 10 0" fill="none" stroke={INK} strokeWidth={2.4} strokeLinecap="round" />
          <Path d="M52 67 q8 10 16 0 Z" fill="#B23A5A" stroke={INK} strokeWidth={2} strokeLinejoin="round" />
          <Path d="M100 18 l2.5 6 6 2.5 -6 2.5 -2.5 6 -2.5 -6 -6 -2.5 6 -2.5 Z" fill="#F5B83D" />
        </>
      )}
      {mood === 'sleeping' && (
        <>
          <Path d="M40 60 q6 5 12 0 M68 60 q6 5 12 0" fill="none" stroke={INK} strokeWidth={2.4} strokeLinecap="round" />
          <Ellipse cx={60} cy={71} rx={3} ry={2.4} fill={INK} />
          <Path d="M30 24 C44 2 78 0 92 20 C80 16 46 16 30 24 Z" fill="#8F7CC9" stroke={INK} strokeWidth={2} strokeLinejoin="round" />
          <Circle cx={98} cy={14} r={6} fill="#FFF3C9" stroke={INK} strokeWidth={2} />
          <SvgText x={100} y={44} fontFamily="Nunito_800ExtraBold" fontSize={13} fill="#8F7CC9">z</SvgText>
          <SvgText x={108} y={34} fontFamily="Nunito_800ExtraBold" fontSize={10} fill="#8F7CC9">z</SvgText>
        </>
      )}
    </Svg>
  );
}

export function Mochi({ mood = 'happy', color = MOCHI_THEM, size = 120, still }: { mood?: Mood; color?: string; size?: number; still?: boolean }) {
  const reduce = useReducedMotion();
  const { bedtime } = useTheme();
  const w = size; const h = Math.round(size * 0.85);
  const [prev, setPrev] = useState<{ mood: Mood; color: string } | null>(null);
  const last = useRef({ mood, color });
  const fade = useSharedValue(1);
  const breath = useSharedValue(1);

  useEffect(() => {
    if (last.current.mood === mood && last.current.color === color) return;
    setPrev(last.current);
    last.current = { mood, color };
    fade.value = 0;
    fade.value = withTiming(1, { duration: reduce ? 200 : 320 }, (done) => { if (done) fade.value = 1; });
    const t = setTimeout(() => setPrev(null), reduce ? 220 : 360);
    return () => clearTimeout(t);
  }, [mood, color, reduce, fade]);

  useEffect(() => {
    if (reduce || still || bedtime) { breath.value = 1; return; }
    breath.value = withRepeat(withSequence(
      withTiming(1.03, { duration: 1500, easing: Easing.inOut(Easing.sin) }),
      withTiming(1, { duration: 1500, easing: Easing.inOut(Easing.sin) }),
    ), -1);
  }, [reduce, still, bedtime, breath]);

  const breathStyle = useAnimatedStyle(() => ({ transform: [{ scaleY: breath.value }] }));
  const inStyle = useAnimatedStyle(() => ({ opacity: fade.value }));
  const outStyle = useAnimatedStyle(() => ({ opacity: 1 - fade.value }));

  return (
    <View accessible accessibilityRole="image" accessibilityLabel={MOCHI_LABELS[mood] ?? 'Mochi'} style={{ width: w, height: h }}>
      <Animated.View style={[{ width: w, height: h, transformOrigin: 'bottom' }, breathStyle]}>
        {prev && <Animated.View pointerEvents="none" style={[{ position: 'absolute', width: w, height: h }, outStyle]}><MochiFace mood={prev.mood} color={prev.color} /></Animated.View>}
        <Animated.View style={[{ width: w, height: h }, prev ? inStyle : null]}><MochiFace mood={mood} color={color} /></Animated.View>
      </Animated.View>
    </View>
  );
}
