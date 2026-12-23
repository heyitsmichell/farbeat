// The sky card of the visit screens: two Mochis, home cities, and the paper-plane arc (frames 188:84, 189:628).
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { Mochi } from '../Mochi';
import { ARC_H, ARC_W, P0, P1, P2, P3, PLANE_POINTS, drawnPlaneT, splitArc } from '../../lib/visitArc';
import { useTheme } from '../../theme/useTheme';
import { fonts, radii, spacing } from '../../theme/tokens';

export type Side = { who: 'me' | 'partner'; city: string };
const BODY = { me: '#FFE7A8', partner: '#FBC9D5' }; // you are yellow, your person is pink
/** A soft puffy cloud, 128 x 42, that a Mochi sits in (one path, so the see-through fill never doubles). */
const CLOUD = 'M18 41 C3 41 -1 25 14 22 C12 12 27 7 36 14 C41 0 72 -3 82 13 C94 5 111 11 109 22 C126 21 134 39 112 41 Z';

/** `progress` null draws the dotted arc only (nothing planned). */
export function SkyCard({ left, right, progress, label, children }: { left: Side; right: Side; progress: number | null; label: string; children?: React.ReactNode }) {
  const { c, mode } = useTheme();
  const full = `M${P0} C${P1} ${P2} ${P3}`;
  const s = progress === null ? null : splitArc(drawnPlaneT(progress));
  const dark = mode !== 'light';
  // Percent heights left a strip unpainted at the bottom on both phones, so the sky is drawn at the measured size.
  const [box, setBox] = useState({ w: 0, h: 0 });
  return (
    <View onLayout={(e) => { const { width, height } = e.nativeEvent.layout; if (width !== box.w || height !== box.h) setBox({ w: width, h: height }); }}
      style={{ borderRadius: radii.hero, overflow: 'hidden', borderWidth: 3, borderColor: mode === 'oled' ? c.border : c.edgeSoft, backgroundColor: c.surface, marginBottom: spacing.md }}>
      {box.w > 0 ? (
        <Svg width={box.w} height={box.h} style={StyleSheet.absoluteFill} pointerEvents="none">
          <Defs>
            <LinearGradient id="visitSky" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={c.sky} /><Stop offset="0.4" stopColor={c.lavender} /><Stop offset="0.75" stopColor={c.blush} /><Stop offset="1" stopColor={c.butter} />
            </LinearGradient>
          </Defs>
          <Rect x={0} y={0} width={box.w} height={box.h} fill="url(#visitSky)" />
        </Svg>
      ) : null}
      {/* Sun by day; in the dark looks the pale moon and halo of SkyHeader. */}
      <Svg width={52} height={52} viewBox="262 32 64 64" style={{ position: 'absolute', top: 6, right: 6 }} pointerEvents="none">
        <Circle cx={294} cy={64} r={31} fill={dark ? '#FFD89A' : '#FFF3C9'} opacity={dark ? 0.1 : 0.45} />
        {dark
          ? <Path d="M303 36 C284 38 272 54 275 70 C279 86 297 94 313 88 C298 82 291 64 297 50 C299 44 301 40 303 36 Z" fill="#FFF3C9" />
          : <Circle cx={294} cy={64} r={21} fill="#FFF3C9" />}
      </Svg>
      <View style={{ padding: spacing.lg, paddingBottom: spacing.sm }}>
        {children}
        <View accessible accessibilityLabel={label}>
          <Svg width="100%" style={{ aspectRatio: ARC_W / ARC_H }} viewBox={`0 0 ${ARC_W} ${ARC_H}`}>
            <Path d={full} stroke={c.primary} strokeOpacity={0.55} strokeWidth={2.5} strokeDasharray="2 7" strokeLinecap="round" fill="none" />
            {s ? (
              <>
                <Path d={`M${P0} C${s.a} ${s.d} ${s.at}`} stroke={c.primary} strokeWidth={2.5} strokeLinecap="round" fill="none" />
                <Path d={`M${PLANE_POINTS.join(' L')} Z`} fill={c.surface} stroke={c.primary} strokeWidth={1.8} strokeLinejoin="round" transform={`translate(${s.at[0]} ${s.at[1]}) rotate(${s.angle})`} />
              </>
            ) : null}
          </Svg>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md }}>
            {[left, right].map((side) => (
              <View key={side.who} style={{ alignItems: 'center', flexShrink: 1, width: 128 }}>
                <View style={{ width: 128, height: 72, alignItems: 'center' }}>
                  <Svg width={128} height={42} viewBox="0 0 128 42" style={{ position: 'absolute', left: 0, bottom: 0 }}>
                    <Path d={CLOUD} fill={dark ? '#6B5C9E' : '#FFFFFF'} fillOpacity={dark ? 0.5 : 0.92} />
                  </Svg>
                  <Mochi size={72} color={BODY[side.who]} />
                </View>
                <Text maxFontSizeMultiplier={1.6} style={{ fontFamily: fonts.semibold, fontSize: 14, color: c.text, textAlign: 'center', marginTop: spacing.xs }}>{side.city}</Text>
              </View>
            ))}
          </View>
        </View>
      </View>
    </View>
  );
}
