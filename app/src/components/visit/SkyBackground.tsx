// Shared measured gradient wash for Trip and Fund cards.
import { useId, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useTheme } from '../../theme/useTheme';

export function SkyBackground({ children, style }: { children?: React.ReactNode; style?: import('react-native').ViewStyle }) {
  const { c } = useTheme();
  const [size, setSize] = useState({ width: 0, height: 0 });
  const gradientId = `visitSkyWash-${useId().replace(/:/g, '')}`;

  const onLayout = (event: import('react-native').LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    if (width !== size.width || height !== size.height) setSize({ width, height });
  };

  return <View onLayout={onLayout} style={[{ flex: 1 }, style]}>
    {size.width > 0 ? <Svg width={size.width} height={size.height} style={StyleSheet.absoluteFill} pointerEvents="none">
      <Defs>
        <LinearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={c.sky} />
          <Stop offset="0.4" stopColor={c.lavender} />
          <Stop offset="0.75" stopColor={c.blush} />
          <Stop offset="1" stopColor={c.butter} />
        </LinearGradient>
      </Defs>
      <Rect x={0} y={0} width={size.width} height={size.height} fill={`url(#${gradientId})`} />
    </Svg> : null}
    {children}
  </View>;
}
