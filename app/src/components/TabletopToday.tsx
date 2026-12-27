// R15-14 tabletop posture (foldable half-open, hinge across the middle): TOP half is for looking (partner's sky,
// countdown), BOTTOM half is for touching (heart, hold hands, vibe). Nothing is drawn in the hinge band.
// Rail and tabs are hidden by the tabs layout in this posture; this component only fills the window.
import { placeFromTz } from '../lib/place';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { useIsFocused, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMyCouple, useAuth } from '../lib/AppProvider';
import { fetchLatestVibes, queueTap, sendVibe } from '../lib/data';
import { fetchPartnerWeather } from '../lib/delightApi';
import { skyPhase, skyPhaseByClock, solarElevation, type SkyCondition } from '../lib/delight/sky';
import { planeProgress } from '../lib/delight/plane';
import { countdownPhase, daysToGo } from '../lib/bedtime';
import { countedTraveler, landingLine } from '../lib/visitLogic';
import { partnerPlace, skyWeatherFits, todayState } from '../lib/todayVisit';
import { useVisit } from '../lib/visitHooks';
import { useT } from '../i18n';
import { skyStatusBarStyle } from '../lib/skyStatusBar';
import { useUses24h } from '../lib/clockFormat';
import { formatPartnerTime, localMinutes } from '../lib/time';
import { qk } from '../sync/realtime';
import { DATE_NIGHTS_LIVE } from '../lib/dates';
import { DateTonightCard } from './dates/Entries';
import { SKY_TINT } from './SkyHeader';
import { PressableScale, Chip } from '../ui';
import { useTheme } from '../theme/useTheme';
import { fonts, radii, spacing, VIBES, VIBE_META, vibeLabels, type Vibe } from '../theme/tokens';
import { haptics } from '../theme/haptics';

const WORD: Record<SkyCondition, string> = { clear: 'clear', cloudy: 'cloudy', rain: 'rain', snow: 'snow', storm: 'stormy', fog: 'foggy' };
const MIN_HINGE = 24;
const DAY_MS = 86_400_000;

export function TabletopToday({ hingeTop, hingeHeight }: { hingeTop: number; hingeHeight: number }) {
  const { c, mode } = useTheme();
  const focused = useIsFocused();
  const router = useRouter();
  const qc = useQueryClient();
  const use24 = useUses24h();
  const { session } = useAuth();
  const { data: pair } = useMyCouple();
  const [now, setNow] = useState(new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 30_000); return () => clearInterval(t); }, []);

  const couple = pair?.couple;
  const cid = couple?.id;
  const partnerId = pair?.partner?.id;
  const userId = session?.user.id ?? '';
  const t = useT();
  const visitQ = useVisit();
  const partnerName = pair?.partner?.display_name ?? 'Your person';
  const partnerTz = pair?.partner?.timezone ?? 'UTC';
  const vibes = useQuery({ queryKey: cid ? qk.vibes(cid) : ['vibes'], queryFn: () => fetchLatestVibes(cid!), enabled: !!cid });
  const weather = useQuery({ queryKey: cid ? qk.weather(cid) : ['weather'], queryFn: () => fetchPartnerWeather(partnerId!), enabled: !!cid && !!partnerId });
  const myVibe = vibes.data?.find((v) => v.user_id === userId);

  const visit = couple?.next_visit_at ? new Date(couple.next_visit_at) : null;
  const together = !!visitQ.data?.visit && todayState(visitQ.data, now) === 'together';
  const traveler = countedTraveler(visitQ.data?.visit, visit, userId);
  const fits = skyWeatherFits({ visit: visitQ.data?.visit, together, traveler, destination: couple?.destination_city, myId: userId, partnerTz: pair?.partner?.timezone });
  const lat = fits ? pair?.partner?.weather_lat : null; const lon = fits ? pair?.partner?.weather_lon : null;
  const phase = lat != null && lon != null ? skyPhase(Number(lat), Number(lon), now) : skyPhaseByClock(localMinutes(now, partnerTz));
  const elevation = lat != null && lon != null ? solarElevation(Number(lat), Number(lon), now) : null;
  const key = phase === 'day' && elevation != null && elevation < 22 ? 'golden' : (phase ?? 'day');
  const sky = SKY_TINT[key];
  const barStyle = skyStatusBarStyle(!!sky.night, mode, focused);

  const live = (() => { const p = countdownPhase(now, visit); return p === 'far' || p === 'week' || p === 'today'; })();
  const days = live && visit ? daysToGo(now, visit) : null;
  const started = couple?.countdown_started_at ? new Date(couple.countdown_started_at) : null;
  const totalDays = live && visit && started ? Math.max(1, Math.round((visit.getTime() - started.getTime()) / DAY_MS)) : null;
  const dayNo = totalDays ? Math.min(totalDays, Math.max(1, Math.floor((now.getTime() - started!.getTime()) / DAY_MS) + 1)) : null;
  const progress = live && visit && started ? planeProgress(started, visit, now) : 0;

  const city = partnerPlace({
    traveler, together,
    destination: couple?.destination_city, zone: placeFromTz(partnerTz),
  });
  const time = formatPartnerTime(now, partnerTz, use24);
  const temp = fits ? weather.data?.temp_c : null;
  const cond = fits ? weather.data?.condition : null;
  const weatherBit = [cond ? WORD[cond] : null, temp != null ? `${Math.round(temp)}°` : null].filter(Boolean).join(', ');
  const visitDate = visit ? visit.toLocaleDateString('en', { weekday: 'short', day: 'numeric', month: 'short' }) : '';

  const sendHeart = async () => {
    if (!cid) return;
    haptics.heartSend();
    try { await queueTap(); } finally { await qc.invalidateQueries({ queryKey: qk.taps(cid) }); }
  };
  const sendMyVibe = async (v: Vibe) => {
    if (!cid) return;
    haptics.vibeSent();
    await sendVibe(cid, userId, v);
    qc.invalidateQueries({ queryKey: qk.vibes(cid) });
  };

  const band = Math.max(MIN_HINGE, hingeHeight);
  const top = Math.max(0, hingeTop);
  const landingToday = countdownPhase(now, visit) === 'today';
  const big = landingToday ? landingLine(countedTraveler(visitQ.data?.visit, visit, userId), pair?.partner?.display_name, t) : days != null ? `${days} ${days === 1 ? 'day' : 'days'}` : time;
  const sub = landingToday ? t('visit.togetherAgain') : days != null
    ? `until you see ${partnerName}.${visitDate ? ` ${visitDate}.` : ''}`
    : `${partnerName}’s time right now.`;
  const line = days != null ? `${partnerName} is at ${time}${weatherBit ? `, ${weatherBit}` : ''}` : weatherBit;

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      {barStyle ? <StatusBar style={barStyle} /> : null}
      {/* Top half: for looking. */}
      <View accessible accessibilityLabel={`${partnerName}’s sky${city ? `, ${city}` : ''}. ${big} ${sub} ${line}`}
        style={{ height: top || undefined, flex: top ? undefined : 1, overflow: 'hidden', justifyContent: 'center', paddingHorizontal: spacing.xxl, paddingVertical: spacing.lg }}>
        {/* Wrapper spans the padded box; an Svg sized "100%" directly would only cover the content width. */}
        <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }}>
        <Svg width="100%" height="100%">
          <Defs>
            <LinearGradient id="tsky" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={sky.stops[0]} /><Stop offset="0.5" stopColor={sky.stops[1]} />
              <Stop offset="0.8" stopColor={sky.stops[2]} /><Stop offset="1" stopColor={sky.stops[3]} />
            </LinearGradient>
          </Defs>
          <Rect x="0" y="0" width="100%" height="100%" fill="url(#tsky)" />
        </Svg>
        </View>
        <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: fonts.bold, fontSize: 14, color: sky.fg2 }}>{`${partnerName}’s sky${city ? `, ${city}` : ''}`}</Text>
        <Text maxFontSizeMultiplier={1.2} adjustsFontSizeToFit minimumFontScale={0.4} numberOfLines={1} style={{ fontFamily: fonts.number, fontSize: 88, lineHeight: 113, color: sky.fg }}>{big}</Text>
        <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: fonts.semibold, fontSize: 18, color: sky.fg }}>{sub}</Text>
        {line ? <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: fonts.medium, fontSize: 15, color: sky.fg2, marginTop: spacing.xs }}>{line}</Text> : null}
        {dayNo && totalDays ? (
          <View style={{ marginTop: spacing.md, maxWidth: 520 }}>
            <View accessibilityRole="progressbar" accessibilityLabel={`Day ${dayNo} of ${totalDays} apart`} accessibilityValue={{ min: 0, max: 100, now: Math.round(progress * 100) }}
              style={{ height: 8, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.45)', overflow: 'hidden' }}>
              <View style={{ width: `${Math.round(progress * 100)}%`, height: 8, borderRadius: 4, backgroundColor: sky.fg }} />
            </View>
            <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: fonts.semibold, fontSize: 13, color: sky.fg2, marginTop: spacing.xs }}>{`Day ${dayNo} of ${totalDays} apart`}</Text>
          </View>
        ) : null}
      </View>

      {/* Hinge band: intentionally empty. */}
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ height: band }} />

      {/* Bottom half: for touching. */}
      <View style={{ flex: 1, paddingHorizontal: spacing.xxl, paddingTop: spacing.xl, paddingBottom: spacing.lg, justifyContent: 'flex-start', gap: spacing.lg }}>
        {DATE_NIGHTS_LIVE ? <DateTonightCard now={now} /> : null}
        <View style={{ flexDirection: 'row', gap: spacing.lg }}>
          <PressableScale onPress={sendHeart} accessibilityLabel="Send a heart" containerStyle={{ flex: 1 }}
            style={{ minHeight: 96, borderRadius: radii.hero, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center' }}>
            <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: fonts.display, fontSize: 28, color: c.onPrimary }}>Send a heart</Text>
          </PressableScale>
          <View style={{ flex: 1 }}>
            <PressableScale onPress={() => router.push('/hold-hands')} accessibilityLabel="Hold hands" accessibilityHint="Press and hold. Your partner feels it when they hold too."
              style={{ minHeight: 96, borderRadius: radii.hero, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, alignItems: 'center', justifyContent: 'center' }}>
              <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: fonts.display, fontSize: 28, color: c.text }}>Hold hands</Text>
            </PressableScale>
            <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: fonts.medium, fontSize: 13, color: c.textMuted, marginTop: spacing.xs, textAlign: 'center' }}>{`Press and hold. ${partnerName} feels it when they hold too.`}</Text>
          </View>
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, alignItems: 'center' }}>
          {VIBES.map((v) => (
            <Chip key={v} label={vibeLabels[v]} tint={VIBE_META[v].pastel} selected={myVibe?.vibe === v} onPress={() => sendMyVibe(v)} />
          ))}
        </View>
      </View>
    </View>
  );
}
