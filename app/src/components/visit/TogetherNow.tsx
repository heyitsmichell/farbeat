// Today while you are in the same place: one tall shared sky with both Mochis, and when the visit ends.
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { Mochi } from '../Mochi';
import { SKY_TINT } from '../SkyHeader';
import { CloseIcon, HeartIcon } from '../icons';
import { Card, PressableScale, softShadow } from '../../ui';
import { dayText, homeText, timeText } from './format';
import { useUses24h } from '../../lib/clockFormat';
import type { SkyCondition } from '../../lib/delight/sky';
import { placeFromTz } from '../../lib/place';
import { partnerWeatherFits, placeSky } from '../../lib/todayVisit';
import type { Visit } from '../../lib/visitApi';
import { usePeople } from '../../lib/visitHooks';
import { homeTimes, instantToZoned, stayDayLabel, travelerOf, zoneFor } from '../../lib/visitLogic';
import { useTheme } from '../../theme/useTheme';
import { fonts, radii, spacing } from '../../theme/tokens';
import { useMochiColours } from '../../lib/mochiColours';

const WEATHER: Record<SkyCondition, string> = { clear: 'Clear', cloudy: 'Cloudy', rain: 'Raining', snow: 'Snowing', storm: 'Stormy', fog: 'Foggy' };
/** The soft ground the two Mochis sit on. */
const GROUND = 'M0 22 C24 2 82 0 120 18 C160 10 232 10 262 17 C292 5 346 10 360 26 L360 110 L0 110 Z';

type Weather = { condition: SkyCondition; temp_c: number | null } | null | undefined;

export function TogetherNow({ now, visit, weather, banner, onDismissBanner }: {
  now: Date; visit: Visit; weather: Weather;
  /** A hug or heart that just arrived. */
  banner: string | null; onDismissBanner: () => void;
}) {
  const { me: mochiMe, them: mochiThem, meWear, themWear } = useMochiColours();
  const { c, mode } = useTheme();
  const router = useRouter();
  const use24 = useUses24h();
  const people = usePeople();
  const [box, setBox] = useState({ w: 0, h: 0 });

  const who = travelerOf(visit.traveler_id, people.myId);
  const tz = visit.place_tz || zoneFor(who, people.zones);
  const arrive = new Date(visit.arrive_at);
  const leave = visit.leave_at ? new Date(visit.leave_at) : null;

  const day = stayDayLabel(now, arrive, leave, tz);
  const city = visit.place_label || placeFromTz(tz);
  const fits = partnerWeatherFits(visit, people.myId, people.pair?.partner?.timezone);
  const condition = fits && weather ? WEATHER[weather.condition] : null;
  const temp = fits && weather?.temp_c != null ? `${Math.round(weather.temp_c)}°` : null;
  const placeLine = [city, condition, temp].filter(Boolean).join(' · ');

  const sky = placeSky(now, tz);
  // By day the sky follows the app's look; dawn and night use the same tints as the partner's sky.
  const stops = sky === 'day' ? [c.sky, c.lavender, c.blush, c.blush] : SKY_TINT[sky].stops;
  const fg = sky === 'day' ? c.text : SKY_TINT[sky].fg;
  const fg2 = sky === 'day' ? c.textMuted : SKY_TINT[sky].fg2;
  const moon = sky === 'night' || (sky === 'day' && mode !== 'light');
  const ground = sky === 'night' ? '#4B3E75' : c.surface;

  const leaveAt = leave ? instantToZoned(leave, tz) : null;
  const leaves = leaveAt ? `Leaves ${dayText(leaveAt, now)} · ${timeText(leaveAt, use24)}` : 'No goodbye date yet';
  const zoneCity = placeFromTz(tz);
  const zoneLine = leave
    ? [zoneCity ? `${zoneCity} time` : 'Local time', ...homeTimes(leave, tz, who, people.zones).map((h) => homeText(h, use24, people))].join(' · ')
    : null;

  return (
    <>
      <View onLayout={(e) => { const { width, height } = e.nativeEvent.layout; if (width !== box.w || height !== box.h) setBox({ w: width, h: height }); }}
        style={{ minHeight: 430, borderRadius: radii.hero, overflow: 'hidden', borderWidth: 3, borderColor: mode === 'light' ? c.edgeSoft : c.border, backgroundColor: c.surface, marginBottom: spacing.lg, ...softShadow(c, 1.6) }}>
        {box.w > 0 ? (
          <Svg width={box.w} height={box.h} style={StyleSheet.absoluteFill} pointerEvents="none">
            <Defs>
              <LinearGradient id="togetherSky" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={stops[0]} />
                <Stop offset="0.45" stopColor={stops[1]} />
                <Stop offset="0.75" stopColor={stops[2]} />
                <Stop offset="1" stopColor={stops[3]} />
              </LinearGradient>
            </Defs>
            <Rect x={0} y={0} width={box.w} height={box.h} fill="url(#togetherSky)" />
          </Svg>
        ) : null}
        <Svg width={80} height={80} viewBox="0 0 80 80" style={{ position: 'absolute', top: 14, right: 10 }} pointerEvents="none">
          <Circle cx={40} cy={40} r={40} fill={moon ? '#FFD89A' : '#FFF3C9'} opacity={moon ? 0.1 : 0.4} />
          {moon
            ? <Path d="M43 14 C24 16 12 32 15 48 C19 64 37 72 53 66 C38 60 31 42 37 28 C39 22 41 18 43 14 Z" fill="#FFF3C9" />
            : <Circle cx={40} cy={40} r={26} fill="#FFF3C9" />}
        </Svg>
        <View accessible accessibilityLabel={['Together now', day, placeLine].filter(Boolean).join('. ')} style={{ padding: 20 }}>
          <Text accessibilityRole="header" maxFontSizeMultiplier={1.3} style={{ fontFamily: fonts.display, fontSize: 34, color: fg, paddingRight: 64 }}>Together now</Text>
          <Text maxFontSizeMultiplier={1.5} style={{ fontFamily: fonts.bold, fontSize: 18, color: fg, marginTop: spacing.sm }}>{day}</Text>
          {placeLine ? <Text maxFontSizeMultiplier={1.5} style={{ fontFamily: fonts.medium, fontSize: 13, color: fg2, marginTop: spacing.xs }}>{placeLine}</Text> : null}
        </View>
        {banner ? (
          <View accessibilityLiveRegion="polite" style={{ alignSelf: 'flex-end', marginRight: 12, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: c.surface, borderRadius: radii.chip, paddingLeft: 10, borderWidth: 1.5, borderColor: c.border }}>
            <HeartIcon size={16} color={c.primary} strokeWidth={2.4} />
            <Text style={{ flexShrink: 1, fontFamily: fonts.bold, fontSize: 13, color: c.text }}>{banner}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Dismiss" onPress={onDismissBanner} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
              <CloseIcon size={12} color={c.textMuted} strokeWidth={2.6} />
            </Pressable>
          </View>
        ) : null}
        <View style={{ flexGrow: 1 }} />
        <View style={{ height: 210, justifyContent: 'flex-end' }}>
          <Svg width="100%" height={115} viewBox="0 0 360 110" preserveAspectRatio="none" pointerEvents="none">
            <Path d={GROUND} fill={ground} />
          </Svg>
          <View style={{ position: 'absolute', left: 0, right: 0, bottom: 100, flexDirection: 'row', justifyContent: 'center' }}>
            <View style={{ marginRight: -12 }}><Mochi size={112} color={mochiMe} wear={meWear} /></View>
            <View style={{ marginLeft: -12 }}><Mochi size={112} color={mochiThem} wear={themWear} /></View>
          </View>
        </View>
      </View>

      <PressableScale onPress={() => router.push('/visit')} accessibilityRole="link" accessibilityLabel={[leaves, zoneLine, 'Open the visit'].filter(Boolean).join('. ')}>
        <Card>
          <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: c.text }}>{leaves}</Text>
          {zoneLine ? <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: c.textMuted, marginTop: spacing.sm }}>{zoneLine}</Text> : null}
        </Card>
      </PressableScale>
    </>
  );
}
