// Pulsing heart used by the heartbeat player and recorder. `beat` increments to trigger one pulse.
import { useEffect } from 'react';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { useTheme } from '../theme/useTheme';

const HEART = 'M12 21s-7.5-4.6-9.6-9.2C.9 8.5 3 4.5 6.8 4.5c2.1 0 3.6 1.2 5.2 3 1.6-1.8 3.1-3 5.2-3 3.8 0 5.9 4 4.4 7.3C19.5 16.4 12 21 12 21z';

export function HeartPulse({ beat, size = 120 }: { beat: number; size?: number }) {
  const { c } = useTheme();
  const reduce = useReducedMotion();
  const s = useSharedValue(1);
  useEffect(() => { if (beat > 0 && !reduce) s.value = withSequence(withTiming(1.3, { duration: 90 }), withTiming(1, { duration: 220 })); }, [beat, reduce, s]);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: s.value }] }));
  return (
    <Animated.View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[{ alignItems: 'center' }, style]}>
      <Svg width={size} height={size} viewBox="0 0 24 24"><Path d={HEART} fill={c.primary} /></Svg>
    </Animated.View>
  );
}
