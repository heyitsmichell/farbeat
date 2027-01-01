import { useEffect } from 'react';
import { Pressable, Text, View, useWindowDimensions } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { Grain, Hand, NO_BREAK, softShadow } from '../ui';
import { Mochi } from './Mochi';
import { CloseIcon } from './icons';
import { useTheme } from '../theme/useTheme';
import { fonts, radii, spacing, type MochiWear } from '../theme/tokens';
import type { Digest } from '../lib/digest';

/** A small paper note pinned above the sky: what my partner did while I slept. Unfolds in; fades under reduced motion. */
export function DigestCard({ digest, mochiColor, mochiWear, onDismiss }: { digest: Digest; mochiColor?: string; mochiWear?: MochiWear | null; onDismiss: () => void }) {
  const { c } = useTheme();
  const reduce = useReducedMotion();
  // Large Dynamic Type: stack the text under the mochi so it gets the full width (RT-iOS-04).
  const stack = useWindowDimensions().fontScale >= 1.35;
  const p = useSharedValue(0);
  useEffect(() => { p.value = withTiming(1, { duration: reduce ? 280 : 620, easing: Easing.out(Easing.cubic) }); }, [p, reduce]);
  const anim = useAnimatedStyle(() => reduce
    ? { opacity: p.value }
    : { opacity: Math.min(1, p.value * 1.6), transform: [{ perspective: 700 }, { translateY: -10 * (1 - p.value) }, { rotateX: `${-70 * (1 - p.value)}deg` }, { rotate: '-0.7deg' }] });
  return (
    <Animated.View style={[{ transformOrigin: 'top', marginBottom: spacing.md }, anim]}>
      <View accessible accessibilityLabel={`${digest.sentence} ${digest.vibeLine ?? ''} ${digest.note ?? ''}`.trim()} accessibilityLiveRegion="polite"
        style={{ backgroundColor: c.surfaceAlt, borderRadius: radii.card, borderWidth: 1.5, borderColor: c.border, padding: spacing.lg, paddingRight: 56, overflow: 'hidden', flexDirection: stack ? 'column' : 'row', gap: spacing.md, ...softShadow(c, 0.5) }}>
        <Grain opacity={0.06} />
        <Mochi mood="happy" color={mochiColor} wear={mochiWear} size={44} still />
        <View style={stack ? { minWidth: 0 } : { flex: 1, minWidth: 0 }}>
          <Text maxFontSizeMultiplier={1.6} {...NO_BREAK} style={{ fontFamily: fonts.bold, fontSize: 16, lineHeight: 23, color: c.text }}>{digest.sentence}</Text>
          {digest.vibeLine ? <Text maxFontSizeMultiplier={1.6} {...NO_BREAK} style={{ fontFamily: fonts.semibold, fontSize: 13, color: c.textMuted, marginTop: 2 }}>{digest.vibeLine}</Text> : null}
          {digest.note ? <Hand style={{ marginTop: spacing.xs }}>{digest.note}</Hand> : null}
        </View>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel="Dismiss good morning note" onPress={onDismiss} hitSlop={4}
        style={{ position: 'absolute', top: 2, right: 2, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
        <CloseIcon size={20} color={c.textMuted} />
      </Pressable>
    </Animated.View>
  );
}
