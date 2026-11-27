// F1: thinking-of-you tap. Big heart, today's count, no streaks and no penalty. Offline-safe via the outbox.
import { useState } from 'react';
import { Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withSpring, useReducedMotion } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { CheckIcon } from './icons';
import { useQueryClient } from '@tanstack/react-query';
import { queueTap } from '../lib/data';
import { tapLabel } from '../lib/delight/taps';
import { useTheme } from '../theme/useTheme';
import { fonts, motion, spacing, type } from '../theme/tokens';
import { haptics } from '../theme/haptics';
import { qk } from '../sync/realtime';
import { HardShadow, PressableScale } from '../ui';

// Hand-inked heart: a hair lopsided, white fill, thin ink outline.
const HEART = 'M12 20.4 C6.9 16.8 3.3 13.5 3.1 9.5 C3 6.8 5 4.9 7.4 5 C9.4 5.1 10.9 6.5 12.1 8.1 C13.2 6.5 14.8 5 16.9 5 C19.2 4.9 21.1 6.8 21 9.4 C20.8 13.5 17.3 16.8 12 20.4 Z';

export function TapHeart({ coupleId, count, partnerCount, partnerName, showHint, feltLine, asleep }: {
  coupleId: string; count: number; partnerCount: number; partnerName?: string;
  /** First-run hint: a handwritten "tap me" with an arrow, until the first heart today. */
  showHint?: boolean;
  /** Felt receipt, e.g. "Mika felt it · 2 min ago". Hidden until provided. */
  feltLine?: string | null;
  /** Partner is asleep: the heart is a note for the morning, the tuck-in is the main action. */
  asleep?: boolean;
}) {
  const { c, mode } = useTheme();
  const ring = mode === 'oled';
  const qc = useQueryClient();
  const reduce = useReducedMotion();
  const scale = useSharedValue(1);
  const [pending, setPending] = useState(0);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));

  const tap = async () => {
    haptics.heartSend();
    if (!reduce) scale.value = withSequence(withSpring(1.25, motion.spring), withSpring(1, motion.spring));
    setPending((n) => n + 1);
    try { await queueTap(); } finally {
      // Server count arrives via the taps query; drop the optimistic bump once refetched.
      await qc.invalidateQueries({ queryKey: qk.taps(coupleId) });
      setPending((n) => Math.max(0, n - 1));
    }
  };
  const shown = count + pending;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.lg, marginBottom: spacing.md, paddingTop: showHint ? 26 : 0 }}>
      {showHint ? (
        <View pointerEvents="none" style={{ position: 'absolute', left: 58, top: 0 }}>
          <Svg width={40} height={30} viewBox="0 0 40 30" style={{ position: 'absolute', left: 0, top: 6 }}>
            <Path d="M38 6 C26 3 12 9 7 21 M3 14 L6.5 22.5 L14.5 18.5" fill="none" stroke={c.textMuted} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
          </Svg>
          <Text style={{ marginLeft: 42, paddingRight: 8, fontFamily: fonts.hand, fontSize: 22, color: c.textMuted, transform: [{ rotate: '-4deg' }] }}>tap me</Text>
        </View>
      ) : null}
      <PressableScale onPress={tap} accessibilityLabel={asleep ? `Leave a heart for the morning. ${shown} sent today` : `Send ${partnerName ?? 'them'} a heart. ${shown} sent today`}>
        <Animated.View style={style}>
          <HardShadow color={ring ? 'transparent' : mode === 'light' ? 'rgba(169,58,92,0.38)' : 'rgba(0,0,0,0.45)'} offset={4} radius={42} style={{ width: 88 }}>
            <View style={{ width: 84, height: 84, borderRadius: 42, borderWidth: 3, borderColor: ring ? '#C2456A' : mode === 'light' ? '#FFF7F1' : c.border, backgroundColor: ring ? '#000000' : '#C2456A', alignItems: 'center', justifyContent: 'center' }}>
              <Svg width={44} height={44} viewBox="0 0 24 24"><Path d={HEART} fill="#FFFFFF" stroke="#3B2A2F" strokeOpacity={0.55} strokeWidth={0.9} strokeLinejoin="round" /></Svg>
            </View>
          </HardShadow>
        </Animated.View>
      </PressableScale>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ fontFamily: fonts.bold, fontSize: 18, lineHeight: 24, color: c.text }}>{asleep ? 'Leave a heart for the morning' : partnerName ? `Tap so ${partnerName} feels it` : 'Tap so they feel it'}</Text>
        <Text style={[type.caption, { color: c.textMuted, fontSize: 14 }]}>{shown > 0 ? tapLabel(shown) : 'Nothing sent yet today'}{partnerCount > 0 ? ` · ${partnerCount} from ${partnerName ?? 'them'}` : ''}</Text>
        {feltLine ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <CheckIcon size={14} color={c.success} strokeWidth={2.8} />
            <Text style={{ fontFamily: fonts.semibold, fontSize: 13, color: c.success }}>{feltLine}</Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}
