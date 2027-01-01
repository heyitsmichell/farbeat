// Fund progress art and the matching setup sky, built from the Trip sky tokens.
import { Text, View } from 'react-native';
import Svg, { Circle, Ellipse, Path, Polygon } from 'react-native-svg';
import { Mochi } from '../Mochi';
import { SkyBackground } from './SkyBackground';
import { FUND_ARC, fundArcPath } from '../../lib/fundArc';
import { drawnPlaneT, splitCubic } from '../../lib/visitArc';
import { formatMoney } from '../../lib/money';
import { useTheme } from '../../theme/useTheme';
import { fonts, radii, spacing } from '../../theme/tokens';
import { useMochiColours } from '../../lib/mochiColours';

// Soft wide clouds as [cx, cy, rx, ry]; each set runs off the bottom edge of its card.
const FUND_CLOUD = [[172, 254, 150, 42], [70, 232, 54, 29], [276, 235, 62, 28]] as const;
const SETUP_CLOUD = [[172, 142, 150, 38], [74, 122, 52, 27], [266, 124, 56, 25]] as const;
// Placed like the confetti in the approved "reached" image.
const CONFETTI = [[41, 27], [88, 59], [152, 17], [196, 52], [252, 28], [302, 60], [322, 73], [20, 94], [117, 92], [211, 82], [38, 165], [324, 174]] as const;

function CloudBase({ shapes }: { shapes: readonly (readonly [number, number, number, number])[] }) {
  const { c } = useTheme();
  return <>{shapes.map(([cx, cy, rx, ry]) => <Ellipse key={cx} cx={cx} cy={cy} rx={rx} ry={ry} fill={c.surface} />)}</>;
}

export function FundSetupSky() {
  const { me: mochiMe, them: mochiThem, meWear, themWear } = useMochiColours();
  const { c } = useTheme();
  return <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ height: 148, borderRadius: radii.hero, overflow: 'hidden', borderWidth: 3, borderColor: c.surface, marginBottom: spacing.md }}>
    <SkyBackground style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }} />
    <Svg width="100%" height="100%" viewBox="0 0 344 148" preserveAspectRatio="none" style={{ position: 'absolute' }}>
      <CloudBase shapes={SETUP_CLOUD} />
    </Svg>
    <View style={{ position: 'absolute', left: 0, right: 0, top: 53, flexDirection: 'row', justifyContent: 'center' }}>
      <Mochi size={65} color={mochiMe} wear={meWear} />
      <Mochi size={65} color={mochiThem} wear={themWear} />
    </View>
  </View>;
}

export function FundSky({ percent, amount, target, title, currency, hidden, reached = false }: { percent: number; amount: number | null; target: number | null; title: string; currency: string; hidden: boolean; reached?: boolean }) {
  const { me: mochiMe, them: mochiThem, meWear, themWear } = useMochiColours();
  const { c, mode } = useTheme();
  const dark = mode !== 'light';
  // The dark looks use the sky cloud colours of SkyCard.
  const cloudFill = dark ? '#6B5C9E' : '#FFFFFF';
  const cloudOpacity = dark ? 0.5 : 0.92;
  const confettiColors = [c.primary, c.accent, c.warning, c.success, c.onSky, c.onBlush];
  const progress = Math.max(0, Math.min(100, percent));
  const planeT = drawnPlaneT(progress / 100);
  const plane = splitCubic(FUND_ARC, planeT);
  const number = hidden ? `${progress}%` : formatMoney(amount, currency);
  const sub = reached ? 'You made it, together' : hidden ? `of the way to ${title}` : `of ${formatMoney(target, currency)} for ${title}`;
  const planePoints = [[-10, -6], [12, 0], [-10, 6], [-5, 0]].map(([x, y]) => {
    const radians = (plane.angle * Math.PI) / 180;
    const px = plane.at[0] + x * Math.cos(radians) - y * Math.sin(radians);
    const py = plane.at[1] + x * Math.sin(radians) + y * Math.cos(radians);
    return `${px},${py}`;
  }).join(' ');
  const description = hidden ? `${progress} percent of the way to ${title}` : `${number}, ${sub}`;

  return <View accessible accessibilityLabel={description} style={{ minHeight: 270, borderRadius: radii.hero, overflow: 'hidden', borderWidth: 3, borderColor: c.surface, marginBottom: spacing.md }}>
    <SkyBackground style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }} />
    <Svg width="100%" height="100%" viewBox="0 0 344 270" preserveAspectRatio="none" style={{ position: 'absolute' }}>
      {reached ? CONFETTI.map(([x, y], index) => <Path key={index} d={`M${x} ${y}h9v5h-9z`} fill={confettiColors[index % confettiColors.length]} transform={`rotate(${index % 2 ? 25 : -25} ${x} ${y})`} />) : null}
      {progress < 100 ? <Path d={fundArcPath()} stroke={c.primary} strokeOpacity={0.5} strokeWidth={2.5} strokeDasharray="2 8" strokeLinecap="round" fill="none" /> : null}
      {progress > 0 ? <Path d={fundArcPath(planeT * 100)} stroke={c.primary} strokeWidth={3} strokeLinecap="round" fill="none" /> : null}
      <Path d="M23 39 C28 29 42 29 49 34 C58 24 72 26 77 35 C89 32 99 38 99 45 C89 52 40 52 23 45 Z" fill={cloudFill} fillOpacity={cloudOpacity} />
      <Path d="M205 94 C211 84 224 85 231 90 C239 80 254 82 259 91 C271 88 281 94 281 101 C268 108 222 108 205 101 Z" fill={cloudFill} fillOpacity={cloudOpacity} />
      {[25, 50, 75].map((mark) => {
        const point = splitCubic(FUND_ARC, drawnPlaneT(mark / 100)).at;
        return <Circle key={mark} cx={point[0]} cy={point[1]} r={3.5} fill={progress >= mark ? c.primary : c.surface} stroke={c.primary} strokeWidth={1.5} />;
      })}
      <Polygon points={planePoints} fill={c.surface} stroke={c.primary} strokeWidth={2} strokeLinejoin="round" />
      <CloudBase shapes={FUND_CLOUD} />
    </Svg>
    <View pointerEvents="none" style={{ position: 'absolute', left: '67.2%', top: '37.4%' }}><Mochi size={54} color={mochiMe} wear={meWear} /></View>
    <View pointerEvents="none" style={{ position: 'absolute', left: '81.1%', top: '37.4%' }}><Mochi size={54} color={mochiThem} wear={themWear} /></View>
    <View style={{ paddingTop: 153, paddingHorizontal: spacing.md, paddingBottom: spacing.md, alignItems: 'center' }}>
      <Text accessibilityElementsHidden numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.72} maxFontSizeMultiplier={1.2} style={{ fontFamily: fonts.number, fontSize: 54, lineHeight: 62, color: c.reunionAccent, textAlign: 'center', maxWidth: '100%' }}>{number}</Text>
      <Text accessibilityElementsHidden numberOfLines={2} style={{ fontFamily: fonts.semibold, fontSize: 13, lineHeight: 18, color: c.text, textAlign: 'center', marginTop: spacing.xs }}>{sub}</Text>
    </View>
  </View>;
}
