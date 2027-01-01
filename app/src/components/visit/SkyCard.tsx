// The sky card of the visit screens: two Mochis, home cities, and the paper-plane arc (frames 188:84, 189:628).
import { Text, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { Mochi } from '../Mochi';
import { SkyBackground } from './SkyBackground';
import { ARC_H, ARC_W, P0, P1, P2, P3, PLANE_POINTS, drawnPlaneT, splitArc } from '../../lib/visitArc';
import { useTheme } from '../../theme/useTheme';
import { fonts, radii, spacing } from '../../theme/tokens';
import { useMochiColours } from '../../lib/mochiColours';

export type Side = { who: 'me' | 'partner'; city: string };
/** A soft puffy cloud, 128 x 42, that a Mochi sits in (one path, so the see-through fill never doubles). */
const CLOUD = 'M18 41 C3 41 -1 25 14 22 C12 12 27 7 36 14 C41 0 72 -3 82 13 C94 5 111 11 109 22 C126 21 134 39 112 41 Z';

/** `progress` null draws the dotted arc only (nothing planned). */
export function SkyCard({ left, right, progress, label, children }: { left: Side; right: Side; progress: number | null; label: string; children?: React.ReactNode }) {
  const { me: mochiMe, them: mochiThem, meWear, themWear } = useMochiColours();
  const { c, mode } = useTheme();
  const full = `M${P0} C${P1} ${P2} ${P3}`;
  const s = progress === null ? null : splitArc(drawnPlaneT(progress));
  const dark = mode !== 'light';
  return (
    <View style={{ borderRadius: radii.hero, overflow: 'hidden', borderWidth: 3, borderColor: mode === 'oled' ? c.border : c.edgeSoft, backgroundColor: c.surface, marginBottom: spacing.md }}>
      <SkyBackground style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }} />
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
                  <Mochi size={72} color={side.who === 'me' ? mochiMe : mochiThem} wear={side.who === 'me' ? meWear : themWear} />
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
