// Countdown as an event: big Fraunces number in the reunion accent, the plane on its dotted path, a handwritten
// "This week" under 7 days, and a one-time paper-confetti drift on landing day (static "Today" sticker with reduced motion).
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { PaperPlane } from './PaperPlane';
import { countdownPhase, daysToGo } from '../lib/bedtime';
import { etaText, planeProgress } from '../lib/delight/plane';
import { prefs } from '../lib/mmkv';
import { landingLine, type Traveler } from '../lib/visitLogic';
import { useT } from '../i18n';
import { useTheme } from '../theme/useTheme';
import { fonts } from '../theme/tokens';

const HEART = 'M12 20.4 C6.9 16.8 3.3 13.5 3.1 9.5 C3 6.8 5 4.9 7.4 5 C9.4 5.1 10.9 6.5 12.1 8.1 C13.2 6.5 14.8 5 16.9 5 C19.2 4.9 21.1 6.8 21 9.4 C20.8 13.5 17.3 16.8 12 20.4 Z';
const BIT = 'M3 4 L19 2.5 L20.5 17 L4.5 19.5 Z';
const COLORS = ['#F28CA6', '#FFD89A', '#DCCBFF', '#9CCBF2', '#CDEBDB'];

function Piece({ i }: { i: number }) {
  const t = useSharedValue(0);
  useEffect(() => { t.value = withDelay((i % 5) * 70, withTiming(1, { duration: 1200, easing: Easing.out(Easing.quad) })); }, [i, t]);
  const left = 8 + ((i * 37) % 84);
  const drift = ((i % 3) - 1) * 22;
  const style = useAnimatedStyle(() => ({
    opacity: t.value < 0.75 ? 1 : (1 - t.value) * 4,
    transform: [{ translateY: -14 + t.value * 120 }, { translateX: drift * t.value }, { rotate: `${(i % 2 ? 1 : -1) * t.value * 160}deg` }],
  }));
  const size = 14 + (i % 3) * 3;
  return (
    <Animated.View pointerEvents="none" style={[{ position: 'absolute', top: 0, left: `${left}%`, width: size, height: size }, style]}>
      <Svg width={size} height={size} viewBox="0 0 24 24">
        <Path d={i % 3 === 2 ? BIT : HEART} fill={COLORS[i % COLORS.length]} stroke="#3B2A2F" strokeOpacity={0.45} strokeWidth={1.2} strokeLinejoin="round" />
      </Svg>
    </Animated.View>
  );
}

/** True once, on the first time landing day is shown (remembered locally). */
function useFirstShowToday(visit: Date | null, enabled: boolean): boolean {
  const [play, setPlay] = useState(false);
  const key = visit ? `landed-${visit.getFullYear()}-${visit.getMonth()}-${visit.getDate()}` : '';
  useEffect(() => {
    if (!enabled || !key) return;
    try { if (prefs.getBool(key)) return; prefs.set(key, true); } catch { /* storage unavailable: just play */ }
    setPlay(true);
    const t = setTimeout(() => setPlay(false), 1700);
    return () => clearTimeout(t);
  }, [enabled, key]);
  return play;
}

export function ReunionCountdown({ now, visit, startedAt, from, to, title, dateLabel, celebrate, onPick, who = null, partnerName }: {
  now: Date; visit: Date | null; startedAt?: string | null; from: string; to: string; title?: string | null; dateLabel?: string; celebrate?: boolean; onPick?: () => void; who?: Traveler | null; partnerName?: string | null;
}) {
  const { c } = useTheme();
  const t = useT();
  const reduce = useReducedMotion();
  const phase = countdownPhase(now, visit);
  const live = phase === 'far' || phase === 'week' || phase === 'today';
  const showConfetti = useFirstShowToday(visit, !!celebrate && phase === 'today' && !reduce);
  if (!visit || !live) {
    // With onPick it is its own button; without, the parent card is the pressable (no nested buttons).
    if (onPick) {
      return (
        <Pressable accessibilityRole="button" accessibilityLabel="Pick the day you land" onPress={onPick} hitSlop={8} style={{ minHeight: 44, justifyContent: 'center' }}>
          <Text style={{ fontFamily: fonts.bold, fontSize: 18, color: c.link }}>Pick the day you land</Text>
        </Pressable>
      );
    }
    return <Text accessibilityRole="button" accessibilityLabel="Pick the day you land" style={{ fontFamily: fonts.bold, fontSize: 18, color: c.link, paddingVertical: 8 }}>Pick the day you land</Text>;
  }
  const days = daysToGo(now, visit);
  const today = phase === 'today';
  return (
    <View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text style={{ fontFamily: fonts.semibold, fontSize: 13, color: c.textMuted }}>{title || (today ? 'Together again' : 'Until you’re together again')}</Text>
        {dateLabel ? <Text style={{ fontFamily: fonts.semibold, fontSize: 13, color: c.textMuted }}>{dateLabel}</Text> : null}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 12 }}>
        <Text style={{ fontFamily: fonts.number, fontSize: today ? 34 : 56, lineHeight: today ? 44 : 62, color: c.reunionAccent, flexShrink: 1 }}>
          {today ? landingLine(who, partnerName, t) : days}
        </Text>
        {!today ? <Text style={{ fontFamily: fonts.number, fontSize: 20, lineHeight: 26, color: c.reunionAccent, paddingBottom: 10 }}>{days === 1 ? 'day' : 'days'}</Text> : null}
        {phase === 'week' ? (
          <Text style={{ fontFamily: fonts.hand, fontSize: 24, lineHeight: 28, color: c.textMuted, paddingBottom: 12, transform: [{ rotate: '-4deg' }] }}>This week</Text>
        ) : null}
        {today && reduce ? (
          <View style={{ alignSelf: 'center', backgroundColor: c.glow, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 4, transform: [{ rotate: '4deg' }] }}>
            <Text style={{ fontFamily: fonts.hand, fontSize: 22, color: c.text }}>Today</Text>
          </View>
        ) : null}
      </View>
      <PaperPlane progress={today ? 1 : planeProgress(startedAt, visit, now)} from={from} to={to} label={today ? 'Landing today' : `Landing in ${etaText(now, visit)}`} />
      {showConfetti ? <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 140 }}>{Array.from({ length: 14 }, (_, i) => <Piece key={i} i={i} />)}</View> : null}
    </View>
  );
}
