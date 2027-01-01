// The drawn cover: shown until a video is played, because someone may be sitting next to you. Never a still from the video.
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, Ellipse, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useTheme } from '../../theme/useTheme';
import { Mochi } from '../Mochi';
import { useMochiColours } from '../../lib/mochiColours';

const SKY = {
  day: { stops: ['#CFE4FF', '#DCCBFF', '#F9CBDD'], hill: '#FFFFFF' },
  night: { stops: ['#2B2A4C', '#4A3B6B', '#7A5478'], hill: '#3A3158' },
};
export function VideoCover({ mine }: { mine: boolean }) {
  const { me: mochiMe, them: mochiThem, meWear, themWear } = useMochiColours();
  const { mode } = useTheme();
  const s = mode === 'light' ? SKY.day : SKY.night;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width="100%" height="100%" viewBox="0 0 350 380" preserveAspectRatio="xMidYMid slice">
        <Defs><LinearGradient id="videoSky" x1="0" y1="0" x2="0" y2="1">{s.stops.map((c, i) => <Stop key={c} offset={i / 2} stopColor={c} />)}</LinearGradient></Defs>
        <Rect width={350} height={380} fill="url(#videoSky)" />
        <Ellipse cx={175} cy={400} rx={270} ry={112} fill={s.hill} />
      </Svg>
      <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'flex-end', paddingBottom: '20%' }]}><Mochi mood="happy" color={mine ? mochiMe : mochiThem} wear={mine ? meWear : themWear} size={104} /></View>
    </View>
  );
}
