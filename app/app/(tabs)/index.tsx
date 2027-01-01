import { useEffect, useMemo, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth, useMyCouple } from '../../src/lib/AppProvider';
import { fetchLatestVibes, queueTap, sendVibe } from '../../src/lib/data';
import { useUses24h } from '../../src/lib/clockFormat';
import { agoLabel, formatPartnerTime, localMinutes, partnerOffsetPill } from '../../src/lib/time';
import { TwoPane } from '../../src/components/TwoPane';
import { TogetherHub } from '../../src/components/TogetherHub';
import { useWindowClass } from '../../src/lib/windowClass';
import { useFold } from '../../src/lib/useFold';
import { TabletopToday } from '../../src/components/TabletopToday';
import { PromptCard } from '../../src/components/PromptCard';
import { Body, Card, Chip, IconButton, LoadingSkeleton, PressableScale, Reveal, Screen, ShortcutTile } from '../../src/ui';
import { useTheme } from '../../src/theme/useTheme';
import { fonts, spacing, VIBES, VIBE_META, vibeLabels, type Vibe } from '../../src/theme/tokens';
import { haptics } from '../../src/theme/haptics';
import { qk } from '../../src/sync/realtime';
import { fetchLatestHeartbeat, fetchMyRecentTuckIn, fetchPartnerWeather, fetchRecentTaps } from '../../src/lib/delightApi';
import { skyPhase, skyPhaseByClock, solarElevation } from '../../src/lib/delight/sky';
import { showFeltLine, todayTapCount } from '../../src/lib/delight/taps';
import { TapHeart } from '../../src/components/TapHeart';
import { SkyHeader } from '../../src/components/SkyHeader';
import { GoodnightCard } from '../../src/components/GoodnightCard';
import { ReunionCountdown } from '../../src/components/ReunionCountdown';
import { asleepLine, bedtimeChip, countdownPhase, daysToGo, partnerAsleep } from '../../src/lib/bedtime';
import { useBedtimeActive } from '../../src/theme/bedtimeStore';
import { Mochi } from '../../src/components/Mochi';
import { useMochiColours } from '../../src/lib/mochiColours';
import { DoodleCard, VoiceCard } from '../../src/components/IncomingCards';
import { SongCard } from '../../src/components/SongCard';
import { DigestCard } from '../../src/components/DigestCard';
import { useAnchorTz, useAway, useDigest, useOurDates } from '../../src/lib/momentsHooks';
import { AwayCard } from '../../src/components/AwayCard';
import { DateMomentCard, type DateMoment } from '../../src/components/DateMomentCard';
import { anniversaryTitle, anniversaryYears, isBirthday, localDay, ymdOf } from '../../src/lib/digest';
import { prefs } from '../../src/lib/mmkv';
import { monthKey, monthName, recapMonth } from '../../src/lib/recap';
import { QuickReply } from '../../src/components/QuickReply';
import { OfflineBanner } from '../../src/components/OfflineBanner';
import { TimezoneBanner } from '../../src/components/TimezoneBanner';
import { TrialChip } from '../../src/components/ProBits';
import { ProNoticeCard } from '../../src/components/ProNoticeCard';
import { CargoBoxIcon, GearIcon, HandsIcon, HeartIcon, HeartbeatIcon, EnvelopeIcon } from '../../src/components/icons';
import { useGameRounds } from "../../src/lib/moments4bHooks";
import { ackFelt } from '../../src/lib/phase2Api';
import { placeFromTz } from '../../src/lib/place';
import { useIncomingTouches, useLastFelt, useMyProfile, usePartnerOnline, useSendHug, useTogetherDays } from '../../src/lib/phase2Hooks';
import { useLatestDoodle, useVoices } from '../../src/lib/togetherHooks';
import { useSongs } from '../../src/lib/phase1';
import { GamesTurnCard } from '../../src/components/games/GamesTurnCard';
import { TogetherNow } from '../../src/components/visit/TogetherNow';
import { CallCard, PlanNextCard } from '../../src/components/visit/LandingCards';
import { partnerPlace, plannedAhead, skyWeatherFits, todayState } from '../../src/lib/todayVisit';
import { useVisit } from '../../src/lib/visitHooks';
import { countedTraveler, landingLine, planeEnds } from '../../src/lib/visitLogic';
import { useT } from '../../src/i18n';
import { DATE_NIGHTS_LIVE } from '../../src/lib/dates';
import { DateTonightCard } from '../../src/components/dates/Entries';
import { useWaitingVideos, VideoWaitingCard } from '../../src/components/video/Entries';

/** "Show the usual Today" during a visit lasts until the app restarts. */
let usualShownThisRun = false;

export default function Home() {
  const use24 = useUses24h();
  const expanded = useWindowClass().cls === 'expanded';
  const fold = useFold();
  const { c } = useTheme();
  const t = useT();
  const router = useRouter();
  const qc = useQueryClient();
  const { session } = useAuth();
  const { data: pair } = useMyCouple();
  const [now, setNow] = useState(new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 30_000); return () => clearInterval(t); }, []);

  const couple = pair?.couple;
  const userId = session?.user.id ?? '';
  const vibes = useQuery({ queryKey: couple ? qk.vibes(couple.id) : ['vibes'], queryFn: () => fetchLatestVibes(couple!.id), enabled: !!couple });
  const theirVibe = vibes.data?.find((v) => v.user_id !== userId);
  const myVibe = vibes.data?.find((v) => v.user_id === userId);

  const partnerTz = pair?.partner?.timezone ?? 'UTC';
  const myTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const visit = couple?.next_visit_at ? new Date(couple.next_visit_at) : null;
  const cPhase = countdownPhase(now, visit);
  const bedtime = useBedtimeActive();
  const { data: me } = useMyProfile();
  // The partner's own Mochi colour when no vibe shows (contract rule 3): the Away and Digest cards default to pink otherwise.
  const mochi = useMochiColours();
  const { digest, markSeen } = useDigest(now);
  const [digestGone, setDigestGone] = useState(false);
  const anchorTz = useAnchorTz();
  const away = useAway(!!digest && !digestGone);
  const ourDates = useOurDates();
  const [momentsGone, setMomentsGone] = useState<string[]>([]);
  const recapNote = anchorTz ? recapMonth(now, anchorTz) : null;

  // Widgets are rewritten centrally by useWidgetSync (AppProvider) whenever these queries change.
  const cid = couple?.id;
  const partnerId = pair?.partner?.id;
  const taps = useQuery({ queryKey: cid ? qk.taps(cid) : ['taps'], queryFn: () => fetchRecentTaps(cid!), enabled: !!cid });
  const weather = useQuery({ queryKey: cid ? qk.weather(cid) : ['weather'], queryFn: () => fetchPartnerWeather(partnerId!), enabled: !!cid && !!partnerId });
  const tucked = useQuery({ queryKey: cid ? qk.tuckIn(cid) : ['tuck-in'], queryFn: () => fetchMyRecentTuckIn(cid!, userId), enabled: !!cid && !!userId });
  const heartbeat = useQuery({ queryKey: cid ? qk.heartbeat(cid) : ['heartbeat'], queryFn: () => fetchLatestHeartbeat(cid!, partnerId!), enabled: !!cid && !!partnerId });
  const voicesQ = useVoices();
  const doodleQ = useLatestDoodle();
  const songsQ = useSongs();
  const visitQ = useVisit();
  const videosLoading = useWaitingVideos().loading;
  const [usualShown, setUsualShown] = useState(usualShownThisRun);
  const myCount = todayTapCount((taps.data ?? []).filter((t) => t.sender_id === userId).map((t) => t.created_at), myTz, now);
  // Both counts use MY calendar day so "today" means the same thing on both sides of the line (QA-O25).
  const theirCount = todayTapCount((taps.data ?? []).filter((t) => t.sender_id !== userId).map((t) => t.created_at), myTz, now);
  const partnerSleeping = partnerAsleep({ vibe: theirVibe?.vibe, now, tz: partnerTz, start: pair?.partner?.sleep_start, end: pair?.partner?.sleep_end });
  const partnerCity = placeFromTz(partnerTz);
  const myCity = couple?.origin_city || placeFromTz(me?.timezone || myTz) || 'You';
  const partnerName = pair?.partner?.display_name ?? 'Your person';
  const togetherDays = useTogetherDays();
  const lastFelt = useLastFelt();
  const online = usePartnerOnline();
  const sendHug = useSendHug();
  const { touch, dismiss } = useIncomingTouches();
  const [hop, setHop] = useState(0);
  useEffect(() => {
    if (!touch) return;
    haptics.heartReceive();
    setHop((n) => n + 1);
    // Hugs are rows in `taps` too (id = client_id), so both kinds ack as 'tap'.
    void ackFelt('tap', touch.id).catch(() => {});
    const t = setTimeout(dismiss, 4000);
    return () => clearTimeout(t);
  }, [touch?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const send = async (v: Vibe) => {
    if (!couple) return;
    haptics.vibeSent();
    await sendVibe(couple.id, userId, v);
    qc.invalidateQueries({ queryKey: qk.vibes(couple.id) });
  };

  const sendHeartBack = async () => {
    if (!cid) return;
    haptics.heartSend();
    try { await queueTap(); } finally { await qc.invalidateQueries({ queryKey: qk.taps(cid) }); }
  };

  const dismissKey = (kind: string) => `dateMoment.${userId}.${kind}`;
  const moments: DateMoment[] = [];
  if (pair?.partner || ourDates.data) {
    const nowMs = now.getTime();
    const myLocal = me?.timezone || myTz;
    const years = anniversaryYears(ourDates.data?.togetherSince, ymdOf(nowMs, myLocal));
    const pName = pair?.partner?.display_name ?? 'they';
    if (years != null) moments.push({ kind: 'anniversary', title: anniversaryTitle(years), sub: `${years === 1 ? 'One year' : `${years} years`} of you and ${pName}.` });
    const pb = ourDates.data?.partnerBirth;
    if (pb && isBirthday(pb.month, pb.day, nowMs, partnerTz)) moments.push({ kind: 'partner-birthday', title: `It’s ${pName}’s birthday`, sub: 'A few kind words will mean a lot.' });
    const mb = ourDates.data?.myBirth;
    if (mb && isBirthday(mb.month, mb.day, nowMs, myLocal)) moments.push({ kind: 'my-birthday', title: 'Happy birthday', sub: `${pName} is thinking of you today.` });
  }
  const todayKey = localDay(now.getTime(), me?.timezone || myTz);
  const visibleMoments = moments.filter((m) => {
    if (momentsGone.includes(m.kind)) return false;
    try { return prefs.getString(dismissKey(m.kind)) !== todayKey; } catch { return true; }
  });
  const hideMoment = (kind: string) => { setMomentsGone((g) => [...g, kind]); try { prefs.set(dismissKey(kind), todayKey); } catch { /* best effort */ } };

  // R15-53: the voice, doodle and song cards sit above the sky card and the vibe sets its look, so hold the skeleton until
  // their first load settles; otherwise the sky card and heart jump down ~2 cards under a finger. isLoading is false
  // for queries paused offline, so this never hangs without a connection.
  const settling = vibes.isLoading || taps.isLoading || voicesQ.isLoading || doodleQ.isLoading || songsQ.isLoading || videosLoading
    // Only a date that has passed can change the layout, so only then is the first visit load worth waiting for.
    || (visitQ.isLoading && !!visit && visit.getTime() <= now.getTime());
  // R16-02: on an open foldable the skeleton keeps the two-pane split (and the hub once the couple is known), so the
  // layout does not jump from one wide column to two panes when Today arrives.
  if (!couple || !pair || settling) {
    const skeleton = <View style={{ padding: spacing.lg }}><LoadingSkeleton rows={4} /></View>;
    return <Screen tabbed wide style={{ padding: 0 }}><TwoPane showRight={expanded} right={couple && pair ? <TogetherHub /> : skeleton} left={skeleton} /></Screen>;
  }
  // R15-14: half-open with the hinge across the middle → tabletop layout (top half to look at, bottom half to touch).
  if (fold.tabletop && fold.state?.bounds) return <TabletopToday hingeTop={fold.state.bounds.y} hingeHeight={fold.state.bounds.height} />;
  const theirMeta = theirVibe ? VIBE_META[theirVibe.vibe] : null;
  const visitDate = visit ? visit.toLocaleDateString('en', { month: 'short', day: 'numeric' }) : '';
  const state = todayState(visitQ.data, now);
  const openVisit = visitQ.data?.visit ?? null;
  const traveler = countedTraveler(openVisit, visit, userId);
  const plane = planeEnds(traveler, { mine: myCity, theirs: partnerCity, destination: couple.destination_city, myHome: placeFromTz(me?.timezone || myTz) });
  const together = state === 'together' && !!openVisit;
  const landing = state === 'landing';
  const theirPlace = partnerPlace({ traveler, together, destination: couple.destination_city, zone: partnerCity });
  // Weather that is not from the named place is left out: no word, and day or night comes from the clock shown.
  const fits = skyWeatherFits({ visit: openVisit, together, traveler, destination: couple.destination_city, myId: userId, partnerTz: pair.partner?.timezone });
  const lat = fits ? pair.partner?.weather_lat : null; const lon = fits ? pair.partner?.weather_lon : null;
  const phase = lat != null && lon != null ? skyPhase(Number(lat), Number(lon), now) : skyPhaseByClock(localMinutes(now, partnerTz));
  const elevation = lat != null && lon != null ? solarElevation(Number(lat), Number(lon), now) : null;
  const ahead = plannedAhead(visitQ.data, now);
  // After a visit the old countdown would be about the visit that just ended.
  const showCountdown = !landing || ahead;
  const touchBanner = touch ? `${partnerName} sent you ${touch.kind === 'hug' ? 'a hug' : 'a heart'}` : null;
  const showUsual = () => {
    usualShownThisRun = true;
    setUsualShown(true);
  };

  const recapCard = (
    recapNote?.isNew ? (
      <PressableScale onPress={() => router.push({ pathname: '/recap', params: { m: monthKey(recapNote.year, recapNote.month0) } } as never)} accessibilityLabel={`${monthName(recapNote.month0)}, together. See your month`} accessibilityRole="link" style={{ marginBottom: spacing.sm }}>
        <Card quiet style={{ paddingVertical: spacing.sm, marginBottom: 0, minHeight: 44, justifyContent: 'center' }}>
          <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: c.text }}>{`${monthName(recapNote.month0)}, together  ·  see your month`}</Text>
        </Card>
      </PressableScale>
    ) : null
  );

  const skyBlock = (
    <>
      <Reveal index={0}>
        <SkyHeader phase={phase} condition={(fits ? weather.data?.condition : null) ?? null} city={theirPlace} time={formatPartnerTime(now, partnerTz, use24)}
          name={pair.partner?.display_name ?? undefined} mood={theirMeta?.mood} moodColor={theirMeta?.body} moodLabel={theirVibe ? vibeLabels[theirVibe.vibe] : undefined}
          asleepLine={partnerSleeping ? asleepLine({ now, tz: partnerTz, end: pair.partner?.sleep_end ?? null, use24 }) : undefined}
          offsetLabel={partnerOffsetPill(now, me?.timezone ?? myTz, partnerTz, '') /* R15-27: city already shows on the line above */} elevation={elevation} hop={hop} online={online} onOnlinePress={() => router.push('/hold-hands')}
          banner={together ? null : touchBanner} onDismissBanner={dismiss}
          quickReply={
            theirVibe?.vibe === 'need_a_hug' ? <QuickReply label="Send a hug" icon={HandsIcon} onPress={sendHug} />
            : theirVibe?.vibe === 'ready_to_call' && myVibe?.vibe !== 'ready_to_call' ? <QuickReply label="I’m free too" icon={HeartbeatIcon} onPress={() => send('ready_to_call')} />
            : theirVibe?.vibe === 'missing_you' ? <QuickReply label="Send a heart back" icon={HeartIcon} onPress={sendHeartBack} />
            : null
          } />
      </Reveal>
      {theirVibe?.note ? <View style={{ marginTop: spacing.sm }}><Chip label={theirVibe.note} tint={theirMeta?.pastel} /></View> : null}

      <View style={{ height: spacing.lg }} />
    </>
  );

  const heartBlock = (
    <>
      {partnerSleeping && <Reveal index={1}><GoodnightCard coupleId={couple.id} name={partnerName} tuckedIn={!!tucked.data} compact /></Reveal>}
      <Reveal index={1}>
        <TapHeart coupleId={couple.id} count={myCount} partnerCount={theirCount} partnerName={pair.partner?.display_name ?? undefined}
          showHint={state !== 'landing' && !taps.isLoading && myCount === 0 && !partnerSleeping} asleep={partnerSleeping}
          feltLine={lastFelt && showFeltLine(lastFelt.feltAt, myCount, myTz, now) ? `${partnerName} felt it · ${agoLabel(lastFelt.feltAt, now)}` : null} />
      </Reveal>
    </>
  );

  const heartbeatCard = (
    heartbeat.data && !heartbeat.data.played_at && (
      <PressableScale onPress={() => router.push('/heartbeat-play')} accessibilityLabel={`${partnerName} sent you a heartbeat. Play it`} style={{ marginBottom: spacing.md }}>
        <Card style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginBottom: 0 }}>
          <HeartbeatIcon size={22} color={c.primary} />
          <View style={{ flex: 1 }}><Body>{`${partnerName} sent you a heartbeat`}</Body></View>
        </Card>
      </PressableScale>
    )
  );

  const countdownCard = (
    <PressableScale onPress={() => router.push('/visit')} accessibilityLabel={cPhase === 'none' || cPhase === 'past' ? 'Pick the day you land' : `Next visit, ${cPhase === 'today' ? landingLine(traveler, pair.partner?.display_name, t) : `${daysToGo(now, visit!)} ${daysToGo(now, visit!) === 1 ? 'day' : 'days'} to go`}`} accessibilityRole="link">
      <Card outline style={{ paddingVertical: 14, paddingHorizontal: 18 }}>
        <ReunionCountdown now={now} visit={visit} startedAt={couple.countdown_started_at} from={plane.from} to={plane.to} who={traveler} partnerName={pair.partner?.display_name}
          title={couple.reunion_title} dateLabel={visitDate} celebrate />
      </Card>
    </PressableScale>
  );

  const lowerBlock = (
    <>
      <Reveal index={2}>
        <View style={{ gap: 10, marginBottom: spacing.md }}>
          <ShortcutTile icon={HeartbeatIcon} label="Heartbeat" pastel="butter" wide caption="Send them your pulse" tilt={0.6} onPress={() => router.push('/heartbeat')} />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <ShortcutTile icon={HandsIcon} label="Hold hands" pastel="lavender" tilt={-0.8} onPress={() => router.push('/hold-hands')} />
            <ShortcutTile icon={EnvelopeIcon} label="Letters" pastel="sky" tilt={0.8} onPress={() => router.push('/letters')} />
          </View>
        </View>
      </Reveal>

      <Reveal index={3}>
        {state === 'next' ? <PlanNextCard /> : showCountdown ? countdownCard : null}
        <PressableScale onPress={() => router.push('/cargo' as Href)} accessibilityLabel="What the plane carried" accessibilityRole="link" containerStyle={{ alignSelf: 'flex-end', marginTop: -spacing.xs, marginBottom: spacing.md }}>
          <View style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: spacing.sm }}>
            <CargoBoxIcon size={18} color={c.link} />
            <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: c.link }}>cargo</Text>
          </View>
        </PressableScale>
      </Reveal>

      <Reveal index={4}>
        <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: c.textMuted, marginBottom: spacing.xs }}>How’s your heart right now?</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.md, alignItems: 'center' }}>
          {myVibe ? <Mochi mood={VIBE_META[myVibe.vibe].mood} color={VIBE_META[myVibe.vibe].body} wear={mochi.meWear} size={44} still /> : null}
          {VIBES.map((v) => (
            <Chip key={v} label={vibeLabels[v]} tint={VIBE_META[v].pastel} selected={myVibe?.vibe === v} onPress={() => send(v)} />
          ))}
        </View>
      </Reveal>
    </>
  );

  const promptBlock = (
    <Reveal index={5}><PromptCard couple={couple} userId={userId} partnerName={pair.partner?.display_name ?? undefined} /></Reveal>
  );
  return (
    <Screen tabbed wide style={{ padding: 0 }}>
      {/* R15-14: Today stays mounted at the same spot; the Together hub joins on the right when expanded. */}
      <TwoPane showRight={expanded} right={<TogetherHub />} left={
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: spacing.lg, paddingBottom: spacing.xl }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, paddingVertical: spacing.sm }}>
          <Text accessibilityRole="header" maxFontSizeMultiplier={1.3} numberOfLines={1} style={{ fontFamily: fonts.display, fontSize: 24, color: c.link }}>farbeat</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', gap: spacing.sm, flexShrink: 1 }}>
            {bedtime && me?.sleep_end ? <Chip label={bedtimeChip(me.sleep_end, use24)} /> : null}
            {togetherDays && !bedtime ? <Chip label={`${togetherDays} ${togetherDays === 1 ? 'day' : 'days'} of us`} tint="blush" icon={HeartIcon} /> : null}
            <IconButton icon={GearIcon} label="Settings" role="link" onPress={() => router.push('/settings' as Href)} />
          </View>
        </View>

        <ProNoticeCard />
        <OfflineBanner partnerName={partnerName} skyAt={weather.dataUpdatedAt ? new Date(weather.dataUpdatedAt) : null} />
        <TimezoneBanner />
        {together || landing ? null : <TrialChip />}
        {digest && !digestGone ? <DigestCard digest={digest} mochiColor={theirMeta?.body ?? mochi.them} mochiWear={mochi.themWear} onDismiss={() => { markSeen(); setDigestGone(true); }} /> : null}
        {away.rows.length ? <AwayCard name={partnerName} rows={away.rows} mochiColor={theirMeta?.body ?? mochi.them} mochiWear={mochi.themWear} onLater={away.dismiss}
          onOpen={(r) => { away.dismiss(); if (r.route !== '/(tabs)') router.push(r.route as Href); }} /> : null}
        {visibleMoments.map((m) => <DateMomentCard key={m.kind} moment={m} partnerColor={theirMeta?.body} myColor={myVibe ? VIBE_META[myVibe.vibe].body : undefined}
          onNote={() => { hideMoment(m.kind); router.push('/letters/compose' as Href); }} onDismiss={() => hideMoment(m.kind)} />)}
        {together ? null : <GamesTurnCard />}
        {together || landing ? null : recapCard}

        <VoiceCard partnerName={partnerName} />
        <DoodleCard partnerName={partnerName} />
        <SongCard partnerName={partnerName} />
        {together ? (
          <>
            <TogetherNow now={now} visit={openVisit!} weather={weather.data} banner={touchBanner} onDismissBanner={dismiss} />
            <VideoWaitingCard />
            {heartbeatCard}
            {usualShown ? (
              <>
                <TrialChip />
                <GamesTurnCard />
                {recapCard}
                {skyBlock}
                {heartBlock}
                {lowerBlock}
                {promptBlock}
              </>
            ) : (
              <PressableScale onPress={showUsual} accessibilityLabel="Show the usual Today" style={{ minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: c.link }}>Show the usual Today</Text>
              </PressableScale>
            )}
          </>
        ) : (
          <>
            {skyBlock}
            <VideoWaitingCard />
            {landing ? <CallCard /> : null}
            {landing && !ahead ? <PlanNextCard /> : null}
            {DATE_NIGHTS_LIVE ? <DateTonightCard now={now} /> : null}
            {heartBlock}
            {heartbeatCard}
            {lowerBlock}
            {landing ? null : promptBlock}
          </>
        )}
      </ScrollView>
      } />
    </Screen>
  );
}
