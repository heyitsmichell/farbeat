// F7: paper-plane countdown. Dotted SVG arc between the two cities; the plane rides a cubic Bezier via Reanimated.
import { useEffect } from 'react';
import { Text, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import Animated, { Easing, useAnimatedProps, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { useTheme } from '../theme/useTheme';
import { fonts } from '../theme/tokens';

const AnimatedPath = Animated.createAnimatedComponent(Path);
const W = 318; const H = 34;
const P0 = { x: 8, y: 26 }; const P1 = { x: 80, y: 2 }; const P2 = { x: 170, y: 2 }; const P3 = { x: 310, y: 22 };
const FULL = `M ${P0.x} ${P0.y} C ${P1.x} ${P1.y}, ${P2.x} ${P2.y}, ${P3.x} ${P3.y}`;
const PLANE = 'M-10 -6 L12 0 L-10 6 L-5 0 Z';

/** Point (and tangent) on the cubic at t. Also returns the control points of the [0,t] sub-curve (de Casteljau). */
function cubic(t: number) {
  'worklet';
  const lerp = (a: number, b: number) => a + (b - a) * t;
  const ax = lerp(P0.x, P1.x), ay = lerp(P0.y, P1.y), bx = lerp(P1.x, P2.x), by = lerp(P1.y, P2.y), cx = lerp(P2.x, P3.x), cy = lerp(P2.y, P3.y);
  const dx = lerp(ax, bx), dy = lerp(ay, by), ex = lerp(bx, cx), ey = lerp(by, cy);
  const x = lerp(dx, ex), y = lerp(dy, ey);
  return { x, y, ax, ay, dx, dy, tx: ex - dx, ty: ey - dy };
}

export function PaperPlane({ progress, from, to, label }: { progress: number; from: string; to: string; label: string }) {
  const { c } = useTheme();
  const reduce = useReducedMotion();
  const p = useSharedValue(reduce ? progress : 0);
  useEffect(() => { p.value = reduce ? progress : withTiming(progress, { duration: 900, easing: Easing.out(Easing.cubic) }); }, [progress, reduce, p]);
  const planeStyle = useAnimatedStyle(() => {
    const s = cubic(Math.min(1, Math.max(0, p.value)));
    return { transform: [{ translateX: s.x - 12 }, { translateY: s.y - 12 }, { rotate: `${Math.atan2(s.ty, s.tx)}rad` }] };
  });
  const doneProps = useAnimatedProps(() => {
    const s = cubic(Math.min(1, Math.max(0.001, p.value)));
    return { d: `M ${P0.x} ${P0.y} C ${s.ax} ${s.ay}, ${s.dx} ${s.dy}, ${s.x} ${s.y}` };
  });
  return (
    <View accessible accessibilityLabel={`Plane ${Math.round(progress * 100)} percent of the way from ${from} to ${to}. ${label}`}>
      <View style={{ width: W, height: H, alignSelf: 'center', marginTop: 4 }}>
        <Svg width={W} height={H}>
          <Path d={FULL} stroke={c.border} strokeWidth={2.5} strokeDasharray="2 7" strokeLinecap="round" fill="none" />
          <AnimatedPath animatedProps={doneProps} stroke={c.primary} strokeWidth={2.5} strokeDasharray="2 7" strokeLinecap="round" fill="none" />
          <Circle cx={P0.x} cy={P0.y} r={4} fill={c.primary} />
          <Circle cx={P3.x} cy={P3.y} r={4} fill={c.surface} stroke={c.primary} strokeWidth={2} />
        </Svg>
        <Animated.View style={[{ position: 'absolute', left: 0, top: 0, width: 24, height: 24 }, planeStyle]}>
          <Svg width={24} height={24} viewBox="-12 -12 24 24"><Path d={PLANE} fill={c.surface} stroke={c.primary} strokeWidth={1.8} strokeLinejoin="round" /></Svg>
        </Animated.View>
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', width: W, alignSelf: 'center' }}>
        <Text style={{ color: c.textMuted, fontSize: 12, fontFamily: fonts.semibold }}>{from}</Text>
        <Text style={{ color: c.textMuted, fontSize: 12, fontFamily: fonts.semibold }}>{to}</Text>
      </View>
    </View>
  );
}
