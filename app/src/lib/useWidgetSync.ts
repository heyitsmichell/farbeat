// Keeps every widget surface in step with app state (doc 02 §9, ADR-014/017/020).
// Realtime events invalidate the queries below; any change re-runs the effect, so tap / heartbeat / tuck_in /
// letter_* / weather_updated events all end in one idempotent "rewrite widgets" call. Also runs on foreground.
import { t as translate } from '../i18n';
import { useEffect, useMemo, useState } from 'react';
import { useUses24h } from './clockFormat';
import { useWidgetThemePref } from '../theme/appearanceStore';
import { placeFromTz } from './place';
import { AppState, Platform } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { fetchLatestVibes, type Couple, type Profile } from './data';
import { fetchMyRecentTuckIn, fetchPartnerWeather, fetchRecentTaps } from './delightApi';
import { formatPartnerTime, countdownDays, isInSleepWindow, partnerOffsetPill, type WidgetProps } from './time';
import { skyAsset, skyPhase, solarElevation } from './delight/sky';
import { planeProgress, planeStep, visitStartMs, visitSurfaceProps } from './delight/plane';
import { todayTapCount } from './delight/taps';
import { qk } from '../sync/realtime';
import { vibeLabels } from '../theme/tokens';
import { refreshCoupleWidget } from '../widgets/CoupleWidget';
import { setDoodleWidget, setDoodleWidgetLocked, setQuickHeartState, setSongWidget, setSongWidgetLocked } from '../../modules/couple-widget-actions';
import { fetchSongs } from './songsApi';
import { songForWidget, songWidgetData } from './songs';
import * as Notifications from 'expo-notifications';
import { latestDoodleForMe } from './togetherApi';
import { fetchProStatus } from './pro';
import { isCouplePremium } from './paywallState';
import { registerWidgetBackgroundTask } from './widgetBackground';
import { visitSurfaceShouldEnd, syncVisitActivity, listenPushToStart } from '../widgets/VisitLiveActivity';
import { supabase } from './supabase';
import { endVisitNotification, updateVisitNotification } from '../widgets/VisitNotification';

const CONDITION_WORD: Record<string, string> = {
  clear: 'Clear', cloudy: 'Cloudy', rain: 'Raining', snow: 'Snowing', storm: 'Stormy', fog: 'Foggy',
};

export function useWidgetSync(pair: { couple: Couple; partner: Profile | null } | null | undefined, userId: string | undefined) {
  const use24 = useUses24h();
  const widgetTheme = useWidgetThemePref();
  const couple = pair?.couple;
  const partner = pair?.partner ?? null;
  const cid = couple?.id;
  const [fg, setFg] = useState(0);
  useEffect(() => { void registerWidgetBackgroundTask(); }, []);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') setFg((n) => n + 1); });
    return () => sub.remove();
  }, []);

  // iOS 17.2+: hand the push-to-start token to the backend once per signed-in session (server T-8h start needs APNs keys).
  useEffect(() => {
    if (Platform.OS !== 'ios' || !userId) return;
    try {
      const sub = listenPushToStart((token) => {
        void Promise.resolve(supabase.rpc('set_live_activity_token', { p_token: token })).catch(() => {});
      });
      return () => sub.remove();
    } catch { return; }
  }, [userId]);

  const vibes = useQuery({ queryKey: cid ? qk.vibes(cid) : ['vibes'], queryFn: () => fetchLatestVibes(cid!), enabled: !!cid });
  const taps = useQuery({ queryKey: cid ? qk.taps(cid) : ['taps'], queryFn: () => fetchRecentTaps(cid!), enabled: !!cid });
  const weather = useQuery({ queryKey: cid ? qk.weather(cid) : ['weather'], queryFn: () => fetchPartnerWeather(partner!.id), enabled: !!cid && !!partner });
  const tucked = useQuery({ queryKey: cid ? qk.tuckIn(cid) : ['tuck-in'], queryFn: () => fetchMyRecentTuckIn(cid!, userId!), enabled: !!cid && !!userId });

  // Android doodle widget: latest doodle I received. Realtime 'doodle' invalidates this query; a foreground 'doodle' push refetches it.
  // Fetched by couple id here (not via useLatestDoodle/useProStatus): this hook runs inside AppProvider, above the
  // auth/couple contexts those hooks read, so they always came back empty and the doodle widget never updated.
  // Same query keys as the hooks, so realtime invalidations still apply.
  const doodle = useQuery({ queryKey: cid ? qk.doodle(cid) : ['doodle-off'], queryFn: latestDoodleForMe, enabled: !!cid });
  const refetchDoodle = doodle.refetch;
  useEffect(() => {
    const sub = Notifications.addNotificationReceivedListener((n) => {
      const d = n.request.content.data as { kind?: string } | undefined;
      if (d?.kind === 'doodle') void refetchDoodle();
    });
    return () => sub.remove();
  }, [refetchDoodle]);
  const dd = doodle.data;
  const proQ = useQuery({ queryKey: cid ? qk.proStatus(cid) : ['pro-status-off'], queryFn: fetchProStatus, enabled: !!cid, staleTime: 30_000, retry: 1 });
  const proOn = proQ.data ? proQ.data.pro : isCouplePremium(couple);
  useEffect(() => {
    if (!cid) return;
    if (!proOn) { setDoodleWidgetLocked(true); return; } // native also clears the stored doodle
    if (dd && dd.sender_id !== userId) setDoodleWidget(dd.kind === 'svg' && dd.svg ? JSON.stringify(dd.svg) : '', dd.caption ?? '', partner?.display_name ?? '', new Date(dd.created_at).getTime());
    setDoodleWidgetLocked(false);
  }, [cid, dd?.id, dd?.caption, partner?.display_name, userId, fg, proOn]);

  // Song widget (Pro): newest song from my partner in the last 7 days. Realtime 'song' invalidates qk.songs.
  // Unlock before writing: native drops setSong while locked.
  const songsQ = useQuery({ queryKey: cid ? qk.songs(cid) : ['songs-off'], queryFn: () => fetchSongs(cid!), enabled: !!cid });
  const widgetSong = songForWidget(songsQ.data, userId);
  useEffect(() => {
    if (!cid || !songsQ.isSuccess) return;
    if (!proOn) { setSongWidgetLocked(true); return; }
    setSongWidgetLocked(false);
    setSongWidget(songWidgetData(widgetSong, partner?.display_name ?? ''));
  }, [cid, songsQ.isSuccess, widgetSong?.id, widgetSong?.art_url, partner?.display_name, fg, proOn]);

  const theirVibe = vibes.data?.find((v) => v.user_id !== userId);
  const partnerSleeping = theirVibe?.vibe === 'sleeping';
  const myTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const partnerTz = partner?.timezone ?? 'UTC';
  const myCount = useMemo(() => todayTapCount((taps.data ?? []).filter((t) => t.sender_id === userId).map((t) => t.created_at), myTz), [taps.data, userId, myTz]);
  // R15-46: hearts received today on MY day (same as the tap push's today_count since 0035), so 'N from Mika' means my today.
  const theirCount = useMemo(() => todayTapCount((taps.data ?? []).filter((t) => t.sender_id !== userId).map((t) => t.created_at), myTz), [taps.data, userId, myTz]);

  // Quick Heart widget (native) display state.
  // Only write from fresh, foreground data. In the background (or mid-refetch on resume) the taps cache can be
  // stale and would overwrite the count the widget worker just got from the server (QA-E02).
  useEffect(() => {
    if (!cid || AppState.currentState !== 'active' || taps.isFetching) return;
    setQuickHeartState({ todayCount: myCount, partnerSleeping, tuckedIn: !!tucked.data });
  }, [cid, myCount, partnerSleeping, tucked.data, fg, taps.isFetching]);

  // CoupleWidget (expo-widgets) + Android visit notification.
  useEffect(() => {
    if (!couple || !partner) return;
    const now = new Date();
    const visit = couple.next_visit_at ? new Date(couple.next_visit_at) : null;
    const hasGeo = partner.weather_lat != null && partner.weather_lon != null;
    const lat = Number(partner.weather_lat); const lon = Number(partner.weather_lon);
    const cond = weather.data?.condition ?? null;
    const phase = hasGeo ? skyPhase(lat, lon, now) : undefined;
    const city = placeFromTz(partnerTz);
    const props: WidgetProps = {
      partnerName: partner.display_name?.trim() || translate('map.list.them'), // QA-P2-271
      vibe: theirVibe?.vibe ?? null, vibeLabel: theirVibe ? vibeLabels[theirVibe.vibe] : 'No vibe yet', note: theirVibe?.note ?? null,
      partnerTime: formatPartnerTime(now, partnerTz, use24), partnerTzLabel: city,
      isSleeping: isInSleepWindow(now, partnerTz, partner.sleep_start ?? '23:00', partner.sleep_end ?? '07:00'),
      countdownDays: countdownDays(now, visit), reunionTitle: couple.reunion_title, updatedAtMs: now.getTime(), stale: false,
      todayTaps: theirCount,
      offsetLabel: partnerOffsetPill(now, myTz, partnerTz, '') ?? undefined,
      golden: phase === 'day' && solarElevation(lat, lon, now) < 22,
      skyPhase: phase, skyAsset: phase ? skyAsset(phase, cond) : undefined,
      skyCaption: cond ? `${CONDITION_WORD[cond] ?? ''} in ${city}` : undefined,
      planeStep: visit ? planeStep(planeProgress(couple.countdown_started_at, visit, now)) : undefined,
    };
    refreshCoupleWidget({
      props: { ...props, widgetTheme }, partnerTz, nextVisitAt: visit, sleepStart: partner.sleep_start ?? undefined, sleepEnd: partner.sleep_end ?? undefined,
      extras: {
        use24,
        sky: hasGeo ? { lat, lon, condition: cond } : undefined,
        plane: visit ? { startedAt: couple.countdown_started_at ?? null, visitAt: visit } : undefined,
      },
    }, now);

    // Visit day: same 8 h window on both platforms. iOS Live Activity (local start, no APNs) / Android ongoing notification.
    const label = couple.reunion_title ?? 'Visit day';
    const vs = visitSurfaceProps(now, visit, couple.countdown_started_at, props.partnerName, label, use24);
    if (Platform.OS === 'ios') {
      if (AppState.currentState === 'active') void syncVisitActivity(now, visit, { partnerName: props.partnerName, label, ...vs, startMs: visitStartMs(couple.countdown_started_at, visit?.getTime() ?? 0), arrivalMs: visit?.getTime() ?? 0 });
    } else if (Platform.OS === 'android') {
      if (visit && !visitSurfaceShouldEnd(now, visit)) {
        void updateVisitNotification({
          partnerName: props.partnerName, label, ...vs, planeStep: props.planeStep ?? 0,
        }, visit);
      } else {
        void endVisitNotification();
      }
    }
  }, [theirVibe?.id, theirVibe?.vibe, couple?.next_visit_at, couple?.countdown_started_at, couple?.reunion_title, partner?.id, partner?.weather_lat, partner?.weather_lon, weather.data?.condition, theirCount, fg, use24, widgetTheme]);
}
