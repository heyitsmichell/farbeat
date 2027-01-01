// Partner's sky hero (F3): phase-tinted sky with a hand-inked sun/moon and clouds, the partner's Mochi and a vibe speech bubble.
// The gradient follows the real local light: dawn, day, golden hour (low sun), dusk, night.
import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Svg, { Circle, Defs, G, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import type { SkyCondition, SkyPhase } from '../lib/delight/sky';
import { Mochi } from './Mochi';
import { STARS, compactStars, compactSun } from '../lib/delight/skyStars';
import { CloseIcon, HeartIcon } from './icons';
import { Grain, softShadow } from '../ui';
import { useTheme } from '../theme/useTheme';
import { fonts, radii, type MochiWear, type Mood } from '../theme/tokens';
import { useMochiColours } from '../lib/mochiColours';

const INK = '#3B2A2F';
type SkyTheme = { stops: [string, string, string, string]; fg: string; fg2: string; night?: boolean };
export const SKY_TINT: Record<SkyPhase | 'golden', SkyTheme> = {
  dawn: { stops: ['#D9CBEF', '#EBC9DD', '#F9CDB9', '#FFE3B0'], fg: '#3B2A2F', fg2: '#5E4950' },
  day: { stops: ['#CFE4F7', '#E3EEF5', '#F6F0E4', '#FFF3DA'], fg: '#3B2A2F', fg2: '#5E4950' },
  golden: { stops: ['#F7D7B8', '#F9C79E', '#F4A98E', '#E98FA0'], fg: '#3B2A2F', fg2: '#5A3D3D' },
  dusk: { stops: ['#8F83C9', '#B995C9', '#E6A1B5', '#F6BFA4'], fg: '#2A1B27', fg2: '#432B3A' },
  night: { stops: ['#1F1630', '#2B2147', '#3A3068', '#4F4A8A'], fg: '#F7EEF6', fg2: '#CDBEDB', night: true },
};
const WORD: Record<SkyCondition, string> = { clear: 'Clear', cloudy: 'Cloudy', rain: 'Raining', snow: 'Snowing', storm: 'Stormy', fog: 'Foggy' };
// R15-32: no stars in the name/time/pill block (top-left); (120,40) used to read as a full stop after the title.

/** Hand-inked cloud, about 82 x 32 at scale 1: slightly lopsided bumps, thin ink outline, white fill. */
const CLOUD = 'M8 31 C0 30 -1 19 9 18.5 C9 8 21 5 29 11.5 C34 3 51 2.5 56 12 C66 8.5 77 16 72 24.5 C81 25 80 32.5 69 31.5 C45 32.5 28 30.5 8 31 Z';
function Cloud({ x, y, s = 1, night, o = 1 }: { x: number; y: number; s?: number; night?: boolean; o?: number }) {
  return (
    <G transform={`translate(${x} ${y}) scale(${s})`} opacity={o}>
      <Path d={CLOUD} fill={night ? '#6B5C9E' : '#FFFFFF'} fillOpacity={night ? 0.5 : 0.96} stroke={night ? '#CDBEDB' : INK} strokeOpacity={night ? 0.35 : 0.35} strokeWidth={1.7 / s} strokeLinejoin="round" />
    </G>
  );
}

/** Wobbly (not-quite-round) ink circle path around (cx, cy). */
/** Card widths below this (dp) get the compact layout. A 360-dp phone card is 328 wide. */
export const COMPACT_MAX = 320;

const wobble = (cx: number, cy: number, r: number) =>
  `M${cx} ${cy - r} C${cx + r * 0.58} ${cy - r * 1.02} ${cx + r * 1.03} ${cy - r * 0.5} ${cx + r * 0.99} ${cy + 0.02 * r} C${cx + r * 0.96} ${cy + r * 0.58} ${cx + r * 0.52} ${cy + r * 1.03} ${cx - r * 0.02} ${cy + r} C${cx - r * 0.6} ${cy + r * 0.97} ${cx - r * 1.02} ${cy + r * 0.5} ${cx - r} ${cy - r * 0.04} C${cx - r * 0.97} ${cy - r * 0.58} ${cx - r * 0.5} ${cy - r * 1.0} ${cx} ${cy - r} Z`;

function MochiStage({ mood, color, wear, hop, online, onOnlinePress, stacked, compact }: { stacked?: boolean; compact?: boolean; mood: Mood; color: string; wear: MochiWear | null; hop: number; online?: boolean; onOnlinePress?: () => void }) {
  const reduceMotion = useReducedMotion();
  const { bedtime } = useTheme();
  const reduce = reduceMotion || bedtime;
  const y = useSharedValue(0);
  const ring = useSharedValue(0);
  useEffect(() => {
    if (!hop || reduce) return;
    y.value = withSequence(withTiming(-16, { duration: 160, easing: Easing.out(Easing.quad) }), withTiming(0, { duration: 200, easing: Easing.in(Easing.quad) }),
      withTiming(-7, { duration: 120, easing: Easing.out(Easing.quad) }), withTiming(0, { duration: 140, easing: Easing.in(Easing.quad) }));
  }, [hop, reduce, y]);
  useEffect(() => {
    if (!online || reduce) { ring.value = 0; return; }
    ring.value = withRepeat(withTiming(1, { duration: 1800, easing: Easing.inOut(Easing.sin) }), -1, true);
  }, [online, reduce, ring]);
  const hopStyle = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  const ringStyle = useAnimatedStyle(() => ({ opacity: reduce ? 0.55 : 0.7 - 0.45 * ring.value, transform: [{ scale: reduce ? 1.04 : 1 + 0.1 * ring.value }] }));
  const body = (
    <View style={compact ? { width: 92, height: 80, alignItems: 'center', justifyContent: 'center' } : { width: 160, height: 130, alignItems: 'center', justifyContent: 'center' }}>
      {online ? <Animated.View pointerEvents="none" style={[compact ? { position: 'absolute', width: 88, height: 76, borderRadius: 40, borderWidth: 3, borderColor: '#FFFFFF' } : { position: 'absolute', width: 150, height: 124, borderRadius: 70, borderWidth: 3, borderColor: '#FFFFFF' }, ringStyle]} /> : null}
      <Animated.View style={hopStyle}><Mochi mood={mood} color={color} wear={wear} size={compact ? 80 : 140} /></Animated.View>
    </View>
  );
  return (
    <View style={compact ? undefined : stacked ? { alignItems: 'center', marginTop: 8 } : { position: 'absolute', left: 0, right: 0, top: 128, alignItems: 'center' }}>
      {online && onOnlinePress ? <Pressable accessibilityRole="button" accessibilityLabel="Hold hands, you are both here" onPress={onOnlinePress}>{body}</Pressable> : body}
    </View>
  );
}

export function SkyHeader({ phase, condition, city, time, name, mood, moodColor, moodLabel, elevation, hop = 0, banner, onDismissBanner, online, onOnlinePress, quickReply, asleepLine, offsetLabel }: {
  phase: SkyPhase | null; condition: SkyCondition | null; city: string; time: string;
  name?: string; mood?: Mood; moodColor?: string; moodLabel?: string;
  /** Solar elevation in degrees at the partner's place; refines the day gradient into golden hour. */
  elevation?: number | null;
  /** Bump to make Mochi hop (a touch just arrived). */
  hop?: number;
  /** Small dismissible banner on the sky, e.g. "Mika sent you a hug". */
  banner?: string | null; onDismissBanner?: () => void;
  /** Both of you are here right now: glow ring + "here now" chip; tap goes to hold hands. */
  online?: boolean; onOnlinePress?: () => void;
  /** One-tap reply button slot (bottom right of the sky). */
  quickReply?: ReactNode;
  /** Partner is asleep: night sky, sleeping Mochi, and this line (e.g. "1:12 am, wakes around 8") under their name. */
  asleepLine?: string;
  /** Small white pill under the city, e.g. "7 h behind you" (no city: R15-27) (build with partnerOffsetPill in lib/time). */
  offsetLabel?: string | null;
}) {
  const { them: mochiThem, themWear } = useMochiColours();
  const { c } = useTheme();
  const { fontScale } = useWindowDimensions();
  // Large text: stack the card content in normal flow so nothing overlaps and the card grows.
  const [box, setBox] = useState({ w: 0, h: 0 });
  // R15-35: a compact card (< COMPACT_MAX) has no room for the time beside the moon once text is enlarged, so it
  // stacks from 1.15x (phone-width cards keep stacking from 1.35x).
  const stacked = fontScale >= 1.35 || (fontScale >= 1.15 && box.w > 0 && box.w < COMPACT_MAX);
  const [textBox, setTextBox] = useState({ w: 0, h: 0 });
  // R15-26: narrower than a phone card (two-pane Today on foldables, split-screen): the phone layout overlaps, so use a
  // compact flow layout (smaller Mochi beside its bubble, chips on one wrapping row). Figma 84:1992 'Partner sky card' 316 wide.
  const compact = !stacked && box.w > 0 && box.w < COMPACT_MAX;
  const flow = stacked || compact;
  // R15-31 (Figma 135:537): on phone-width cards 'here now' / the quick reply sit on a ground band under Mochi, so the card grows.
  const phoneH = online || quickReply ? 328 : 272;
  const base: SkyPhase = asleepLine ? 'night' : (phase ?? 'day');
  const golden = base === 'day' && elevation != null && elevation < 22;
  const key: SkyPhase | 'golden' = golden ? 'golden' : base;
  const sky = SKY_TINT[key];
  const nightSky = !!sky.night;
  const caption = asleepLine ?? `${city}${condition ? ` · ${WORD[condition]}` : ''}`;
  const title = asleepLine ? `${name ?? 'Your person'} is asleep` : name ? `${name}’s sky` : 'Your person’s sky';
  const cloudy = condition && condition !== 'clear';
  const low = base === 'dusk' || base === 'dawn' || golden;
  const sunY = low ? 86 : 62;
  // R15-44: compact cards place the sun/moon in the top-right corner beside the text (null = no room, hidden).
  const sunAt = compact ? compactSun(box.w, box.h, 16 + textBox.w, sunY) : undefined;
  const showSun = sunAt !== null && !(compact && !textBox.w);
  return (
    <View accessible accessibilityLabel={asleepLine ? `${title}. ${asleepLine}` : `${title}: ${time}, ${caption}${moodLabel ? `. ${moodLabel}` : ''}`}
      onLayout={(e) => { const { width, height } = e.nativeEvent.layout; if (width !== box.w || height !== box.h) setBox({ w: width, h: height }); }}
      style={{ ...(stacked ? { minHeight: 272, paddingHorizontal: 20, paddingVertical: 16 } : compact ? { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 18 } : { height: phoneH }), borderRadius: radii.hero, overflow: 'hidden', borderWidth: 3, borderColor: nightSky ? c.border : '#FFFFFF', ...softShadow(c, 1.6), opacity: box.w > 0 ? 1 : 0 /* R15-55: phone vs compact layout is known only after the first layout; don't show the guess */ }}>
      {/* FINAL-01: the scene gets the card's measured size, so it fills the card when large text makes it grow. */}
      <Svg width={box.w || '100%'} height={flow ? (box.h || '100%') : 272} viewBox="0 0 384 272" preserveAspectRatio={compact ? 'xMaxYMax slice' : 'xMidYMid slice'} style={StyleSheet.absoluteFill} pointerEvents="none">
        <Defs>
          <LinearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={sky.stops[0]} /><Stop offset="0.48" stopColor={sky.stops[1]} />
            <Stop offset="0.78" stopColor={sky.stops[2]} /><Stop offset="1" stopColor={sky.stops[3]} />
          </LinearGradient>
          <RadialGradient id="warm" cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor="#FFE3A3" stopOpacity={0.85} /><Stop offset="0.6" stopColor="#FFD0A0" stopOpacity={0.32} /><Stop offset="1" stopColor="#FFC49A" stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect x={0} y={0} width={384} height={272} fill="url(#sky)" />
        {nightSky ? (
          <>
            {showSun ? (
              <G transform={sunAt}>
                <Circle cx={300} cy={62} r={50} fill="#FFD89A" opacity={0.1} />
                <Path d="M303 36 C284 38 272 54 275 70 C279 86 297 94 313 88 C298 82 291 64 297 50 C299 44 301 40 303 36 Z" fill="#FFF3C9" />
              </G>
            ) : null}
            <G fill="#FFF3C9">{(compact ? compactStars(box.w, box.h, 16 + textBox.w, 14 + textBox.h) : STARS).map(([x, y, r], i) => <Circle key={i} cx={x} cy={y} r={r} />)}</G>
          </>
        ) : (
          showSun ? (
            <G transform={sunAt}>
              <Circle cx={300} cy={sunY} r={64} fill="url(#warm)" />
              <Path d={wobble(300, sunY, 25)} fill="#FFE9A6" stroke={INK} strokeOpacity={0.4} strokeWidth={1.8} strokeLinejoin="round" />
            </G>
          ) : null
        )}
        {showSun ? <G transform={sunAt}><Cloud x={262} y={10} s={0.7} night={nightSky} o={nightSky ? 0.7 : 1} /></G> : null}
        <Cloud x={206} y={102} s={0.85} night={nightSky} o={nightSky ? 0.6 : 0.92} />
        {cloudy ? <Cloud x={20} y={112} s={0.75} night={nightSky} o={nightSky ? 0.6 : 0.92} /> : null}
        <Path d="M-4 272 L-4 238 C26 214 80 212 116 232 C160 250 214 232 262 236 C310 224 356 228 390 242 L390 272 Z"
          fill={nightSky ? '#4B3E75' : '#FFFFFF'} stroke={nightSky ? '#CDBEDB' : INK} strokeOpacity={0.3} strokeWidth={1.7} strokeLinejoin="round" />
        {condition === 'rain' || condition === 'storm' ? <Path d="M120 150 l-3 8 M150 160 l-3 8 M310 140 l-3 8 M330 170 l-3 8" stroke="#9CCBF2" strokeWidth={2.4} strokeLinecap="round" /> : null}
      </Svg>
      {!flow && phoneH > 272 ? <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 271, bottom: 0, backgroundColor: nightSky ? '#4B3E75' : '#FFFFFF' }} /> : null}
      <Grain opacity={0.07} />
      <View onLayout={compact ? (e) => { const { width, height } = e.nativeEvent.layout; if (width !== textBox.w || height !== textBox.h) setTextBox({ w: width, h: height }); } : undefined}
        style={stacked ? undefined : compact ? { maxWidth: '72%', alignSelf: 'flex-start' /* R15-44: hug the text so its real right edge is measured */ } : { position: 'absolute', left: 20, top: 16, maxWidth: banner ? '50%' : '62%' }}>
        <Text accessibilityRole="header" maxFontSizeMultiplier={1.5} style={{ fontFamily: fonts.display, fontSize: 22, color: sky.fg }}>{title}</Text>
        {asleepLine ? null : <Text maxFontSizeMultiplier={1.5} style={{ fontFamily: fonts.bold, fontSize: 34, lineHeight: 40, color: sky.fg, letterSpacing: -0.5 }}>{time}</Text>}
        <Text maxFontSizeMultiplier={1.5} style={{ fontFamily: fonts.medium, fontSize: 14, color: sky.fg2 }}>{caption}</Text>
        {offsetLabel ? (
          <View style={{ alignSelf: 'flex-start', marginTop: 6, backgroundColor: '#FFFFFF', borderRadius: radii.pill, paddingHorizontal: 10, paddingVertical: 3 }}>
            <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: fonts.semibold, fontSize: 12, color: '#3B2A2F' }}>{offsetLabel}</Text>
          </View>
        ) : null}
      </View>
      {compact ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 }}>
          <MochiStage stacked={stacked} compact={compact} mood={asleepLine ? 'sleeping' : (mood ?? 'happy')} color={asleepLine ? mochiThem : moodColor ?? mochiThem} wear={themWear} hop={hop} online={online} onOnlinePress={onOnlinePress} />
          {moodLabel && !asleepLine ? (
        <View style={compact ? { flexShrink: 1, backgroundColor: c.surface, borderRadius: radii.chip, borderBottomLeftRadius: 4, paddingHorizontal: 12, paddingVertical: 8, borderWidth: 1.5, borderColor: c.border } : stacked ? { alignSelf: 'center', marginTop: 4, backgroundColor: c.surface, borderRadius: radii.chip, paddingHorizontal: 12, paddingVertical: 8, borderWidth: 1.5, borderColor: c.border }
          : { position: 'absolute', right: 16, top: 110, backgroundColor: c.surface, borderRadius: radii.chip, borderBottomLeftRadius: 4, paddingHorizontal: 12, paddingVertical: 8, borderWidth: 1.5, borderColor: c.border }}>
          <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: fonts.semibold, fontSize: 13, color: c.link }}>{moodLabel.toLowerCase()}</Text>
        </View>
      ) : null}
        </View>
      ) : (
        <>
          <MochiStage stacked={stacked} compact={compact} mood={asleepLine ? 'sleeping' : (mood ?? 'happy')} color={asleepLine ? mochiThem : moodColor ?? mochiThem} wear={themWear} hop={hop} online={online} onOnlinePress={onOnlinePress} />
          {moodLabel && !asleepLine ? (
        <View style={compact ? { flexShrink: 1, backgroundColor: c.surface, borderRadius: radii.chip, borderBottomLeftRadius: 4, paddingHorizontal: 12, paddingVertical: 8, borderWidth: 1.5, borderColor: c.border } : stacked ? { alignSelf: 'center', marginTop: 4, backgroundColor: c.surface, borderRadius: radii.chip, paddingHorizontal: 12, paddingVertical: 8, borderWidth: 1.5, borderColor: c.border }
          : { position: 'absolute', right: 16, top: 110, backgroundColor: c.surface, borderRadius: radii.chip, borderBottomLeftRadius: 4, paddingHorizontal: 12, paddingVertical: 8, borderWidth: 1.5, borderColor: c.border }}>
          <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: fonts.semibold, fontSize: 13, color: c.link }}>{moodLabel.toLowerCase()}</Text>
        </View>
      ) : null}
        </>
      )}
      {compact && (online || quickReply) ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 10 }}>
      {online ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Here now. Hold hands" onPress={onOnlinePress} hitSlop={8}
          style={{ ...(compact ? {} : stacked ? { alignSelf: 'flex-start', marginTop: 8 } : { position: 'absolute', left: 14, bottom: 14 }), flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: c.surface, borderRadius: radii.chip, paddingHorizontal: 10, paddingVertical: 6, borderWidth: 1.5, borderColor: c.border }}>
          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c.success }} />
          <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: fonts.bold, fontSize: 12, color: c.text }}>here now</Text>
        </Pressable>
      ) : null}
      {quickReply ? <View style={compact ? { marginLeft: 'auto' } : stacked ? { alignSelf: 'flex-end', marginTop: 10 } : { position: 'absolute', right: 14, bottom: 14 }}>{quickReply}</View> : null}
        </View>
      ) : (
        <>
      {online ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Here now. Hold hands" onPress={onOnlinePress} hitSlop={8}
          style={{ ...(compact ? {} : stacked ? { alignSelf: 'flex-start', marginTop: 8 } : { position: 'absolute', left: 14, bottom: 14 }), flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: c.surface, borderRadius: radii.chip, paddingHorizontal: 10, paddingVertical: 6, borderWidth: 1.5, borderColor: c.border }}>
          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c.success }} />
          <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: fonts.bold, fontSize: 12, color: c.text }}>here now</Text>
        </Pressable>
      ) : null}
      {quickReply ? <View style={compact ? { marginLeft: 'auto' } : stacked ? { alignSelf: 'flex-end', marginTop: 10 } : { position: 'absolute', right: 14, bottom: 14 }}>{quickReply}</View> : null}
        </>
      )}
      {banner ? (
        <View accessibilityLiveRegion="polite" style={{ ...(flow ? { alignSelf: 'flex-end', marginTop: 8 } : { position: 'absolute', right: 12, top: 12, maxWidth: box.w ? Math.min(170, box.w / 2 - 40) : 170 }), zIndex: 2, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: c.surface, borderRadius: radii.chip, paddingLeft: 10, paddingRight: 4, paddingVertical: 4, borderWidth: 1.5, borderColor: c.border }}>
          <HeartIcon size={16} color={c.primary} strokeWidth={2.4} />
          <Text numberOfLines={2} style={{ flexShrink: 1, fontFamily: fonts.bold, fontSize: 13, color: c.text }}>{banner}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Dismiss" onPress={onDismissBanner} hitSlop={10} style={{ padding: 6 }}>
            <CloseIcon size={12} color={c.textMuted} strokeWidth={2.6} />
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}
