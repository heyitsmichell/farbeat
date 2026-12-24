// The seal on a goodbye letter: a dashed ring with a lock, then the wax stamp once it is sealed.
import { useEffect } from 'react';
import { View } from 'react-native';
import { Lock } from 'lucide-react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { haptics } from '../../theme/haptics';
import { paperCard, springs } from '../../theme/tokens';

const SIZE = 64;

export function WaxSeal({ stamped }: { stamped: boolean }) {
  const reduce = useReducedMotion();
  const opacity = useSharedValue(0);
  const scale = useSharedValue(1);

  useEffect(() => {
    if (!stamped) {
      opacity.value = 0;
      return;
    }
    if (!reduce) {
      scale.value = 1.6;
      scale.value = withSpring(1, springs.bouncy);
    }
    opacity.value = withTiming(1, { duration: reduce ? 400 : 160 });
    haptics.letterBreak();
  }, [stamped, reduce, opacity, scale]);

  const wax = useAnimatedStyle(() => ({ opacity: opacity.value, transform: [{ scale: scale.value }] }));

  return (
    <View accessible accessibilityRole="image" accessibilityLabel={stamped ? 'Sealed with wax' : 'Not sealed yet'} style={{ width: SIZE, height: SIZE }}>
      <View style={{ width: SIZE, height: SIZE, borderRadius: SIZE / 2, borderWidth: 2, borderStyle: 'dashed', borderColor: paperCard.accent, alignItems: 'center', justifyContent: 'center' }}>
        <Lock size={26} color={paperCard.accent} strokeWidth={2.2} />
      </View>
      {stamped ? (
        <Animated.View style={[{ position: 'absolute', width: SIZE, height: SIZE, borderRadius: SIZE / 2, backgroundColor: paperCard.accent, alignItems: 'center', justifyContent: 'center' }, wax]}>
          <Lock size={28} color={paperCard.paper} strokeWidth={2.4} />
        </Animated.View>
      ) : null}
    </View>
  );
}
