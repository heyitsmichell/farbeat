// Deep link farbeat://visit (also the Live Activity url). The Trip page, or the way to plan a visit.
import { useCallback, useState } from 'react';
import { Platform, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { CalendarDays, Luggage, Pencil } from 'lucide-react-native';
import { Body, Button, Card, H1, LoadingSkeleton, PressableScale, Screen, StickerTile, TileIcon, TileText, type Pastel } from '../../src/ui';
import { BackRow } from '../../src/components/PlaceholderScreen';
import { TwoPane } from '../../src/components/TwoPane';
import { useVisitPanes } from '../../src/lib/useVisitPanes';
import { InlineError } from '../../src/components/InlineError';
import { ProChip } from '../../src/components/ProBits';
import { SkyCard, type Side } from '../../src/components/visit/SkyCard';
import { dayText, homeText, timeText } from '../../src/components/visit/format';
import { useUses24h } from '../../src/lib/clockFormat';
import { daysToGo } from '../../src/lib/bedtime';
import { useT } from '../../src/i18n';
import { planeProgress } from '../../src/lib/delight/plane';
import { friendlyError } from '../../src/lib/errors';
import { sortPack } from '../../src/lib/packing';
import { useProStatus } from '../../src/lib/pro';
import { FundTile } from '../../src/components/visit/FundTile';
import { useFund, useNow, usePeople, useVisit } from '../../src/lib/visitHooks';
import type { Visit } from '../../src/lib/visitApi';
import { homeTimes, ideasCount, instantToZoned, nightsBetween, landingLine, stayDayLabel, travelerOf, tripPhase, zoneFor, type Traveler } from '../../src/lib/visitLogic';
import { inVisitWindow, visitActivityRunning } from '../../src/widgets/VisitLiveActivity';
import { markedDays, visitDays } from '../../src/lib/visitDays';
import { useTheme } from '../../src/theme/useTheme';
import { fonts, radii, spacing } from '../../src/theme/tokens';

type People = ReturnType<typeof usePeople>;

/** The traveller is on the left; when both travel, me to them, as on Today. */
function sides(who: Traveler, p: People): [Side, Side] {
  const me: Side = { who: 'me', city: p.myCity };
  const them: Side = { who: 'partner', city: p.theirCity };
  return who === 'partner' ? [them, me] : [me, them];
}

function Countdown({ now, arrive, leave, tz, status, who, partnerName }: { now: Date; arrive: Date; leave: Date | null; tz: string; status?: Visit['status']; who: Traveler | null; partnerName: string | null }) {
  const { c } = useTheme();
  const t = useT();
  const phase = tripPhase(now, arrive, leave);
  const days = daysToGo(now, arrive);
  const counting = phase === 'far' || phase === 'week';
  const heading = counting ? 'Together again in' : phase === 'together' ? stayDayLabel(now, arrive, leave, tz) : 'Together again';
  const big = counting ? String(days) : phase === 'today' ? landingLine(who, partnerName, t) : phase === 'together' ? 'Together now' : 'Goodbye for now';
  return (
    <View>
      {/* The right padding keeps the pill clear of the sun or moon in the corner. */}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, paddingRight: 48 }}>
        <Text style={{ fontFamily: fonts.semibold, fontSize: 15, color: c.text }}>{heading}</Text>
        {status && (counting || phase === 'today') ? (
          <View style={{ backgroundColor: status === 'booked' ? c.mintTint : c.surface, borderRadius: radii.pill, paddingHorizontal: spacing.md, paddingVertical: spacing.xs }}>
            <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: status === 'booked' ? c.onMint : c.text }}>{status === 'booked' ? 'Booked' : 'Thinking about it'}</Text>
          </View>
        ) : null}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', gap: spacing.sm }}>
        <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: fonts.number, fontSize: counting ? 54 : 34, color: c.reunionAccent, flexShrink: 1 }}>
          {counting ? `${big} ${days === 1 ? 'day' : 'days'}` : big}
        </Text>
        {phase === 'week' ? <Text style={{ fontFamily: fonts.hand, fontSize: 24, color: c.text, transform: [{ rotate: '-4deg' }] }}>This week</Text> : null}
      </View>
    </View>
  );
}

/** A tile for one visit tool. `locked` adds the Pro badge. */
function ToolTile({ pastel, icon, title, line, locked, basis, onPress }: {
  pastel: Pastel; icon: typeof Pencil; title: string; line: string; locked: boolean; basis: '45%' | '100%'; onPress: () => void;
}) {
  return (
    <PressableScale onPress={onPress} haptic accessibilityRole="link" accessibilityLabel={`${title}, ${line}${locked ? ', Farbeat Pro' : ''}`} containerStyle={{ flexGrow: 1, flexBasis: basis }}>
      <StickerTile pastel={pastel} style={{ minHeight: 100, padding: spacing.md, gap: spacing.xs }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <TileIcon icon={icon} size={24} />
          {locked ? <ProChip label="Pro" /> : null}
        </View>
        <TileText style={{ fontFamily: fonts.bold, fontSize: 18 }}>{title}</TileText>
        <TileText style={{ fontFamily: fonts.medium, fontSize: 14 }}>{line}</TileText>
      </StickerTile>
    </PressableScale>
  );
}

export default function VisitTrip() {
  const { c } = useTheme();
  const router = useRouter();
  const wide = useWindowDimensions().fontScale >= 1.35;
  const panes = useVisitPanes();
  const [headerH, setHeaderH] = useState(0);
  const use24 = useUses24h();
  const now = useNow();
  const q = useVisit();
  const [liveRunning, setLiveRunning] = useState(() => visitActivityRunning());
  // Asked again when the page gets focus and on every tick of the clock.
  useFocusEffect(useCallback(() => { setLiveRunning(visitActivityRunning()); }, [now]));
  const fundQ = useFund();
  const pro = useProStatus();
  const people = usePeople();
  const { pair, zones, partner, myId } = people;

  const visit = q.data?.visit ?? null;
  const coupleAt = pair?.couple.next_visit_at ? new Date(pair.couple.next_visit_at) : null;
  // get_visit failed: the couple row still knows the date. An error must never read as "nothing planned".
  const fallbackAt = !q.data && coupleAt ? coupleAt : null;
  const arrive = visit ? new Date(visit.arrive_at) : fallbackAt;
  const leave = visit?.leave_at ? new Date(visit.leave_at) : null;
  const who: Traveler = visit ? travelerOf(visit.traveler_id, myId) : 'both';
  const tz = visit?.place_tz || zoneFor(who, zones);
  const [left, right] = sides(who, people);
  const plan = (fresh?: boolean) => router.push((fresh ? '/visit/plan?fresh=1' : '/visit/plan') as never);
  const title = visit?.title ?? (q.data ? null : pair?.couple.reunion_title) ?? 'Next visit';
  const failed = q.isError ? <InlineError message={friendlyError(q.error)} onRetry={() => void q.refetch()} busy={q.isFetching} /> : null;
  const progress = arrive ? planeProgress(pair?.couple.countdown_started_at, arrive, now) : null;

  const half = (label: string, at: Date | null) => {
    const inner = (
      <>
        <Text style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 0.5, color: c.textMuted }}>{label}</Text>
        {at ? (
          <>
            <Text style={{ fontFamily: fonts.semibold, fontSize: 15, color: c.text }}>{dayText(instantToZoned(at, tz), now)}</Text>
            <Text maxFontSizeMultiplier={1.4} style={{ fontFamily: fonts.number, fontSize: 24, color: c.text }}>{timeText(instantToZoned(at, tz), use24)}</Text>
            {homeTimes(at, tz, who, zones).map((h) => (
              <Text key={h.who} style={{ fontFamily: fonts.medium, fontSize: 13, color: c.textMuted }}>{homeText(h, use24, people)}</Text>
            ))}
          </>
        ) : <Text style={{ fontFamily: fonts.semibold, fontSize: 16, color: c.link }}>Not sure yet</Text>}
      </>
    );
    return at
      ? <View accessible style={{ flex: wide ? undefined : 1 }}>{inner}</View>
      : <PressableScale onPress={() => plan()} accessibilityLabel="Leave, not sure yet. Set a date" containerStyle={{ flex: wide ? undefined : 1 }} style={{ minHeight: 44 }}>{inner}</PressableScale>;
  };

  let meta = '';
  if (visit) {
    const nights = leave ? nightsBetween(new Date(visit.arrive_at), leave, tz) : 0;
    // A visit carried over from the old screen has neither zone nor traveller: who travels is unknown, not "both".
    const known = visit.traveler_id !== null || visit.place_tz !== null;
    meta = [
      nights > 0 ? `${nights} ${nights === 1 ? 'night' : 'nights'}` : '',
      !known ? '' : who === 'me' ? 'You travel' : who === 'partner' ? `${partner ?? 'They'} ${partner ? 'travels' : 'travel'}` : 'You both travel',
      visit.travel_note?.replace(/\s+/g, ' ') ?? '',
    ].filter(Boolean).join(' · ');
  }
  const ideas = q.data ? ideasCount(q.data.items) : null;
  const phase = arrive ? tripPhase(now, arrive, leave) : null;
  const locked = pro.known && !pro.pro; // unknown status: no badge
  const basis = wide ? '100%' : '45%'; // one column at large text
  const items = q.data?.items ?? [];
  const packing = [...sortPack(items, 'pack', myId), ...sortPack(items, 'shared_pack', myId)];
  const packLine = packing.length ? `${packing.filter((i) => i.done).length} of ${packing.length} packed` : 'Start a list';
  // The same list as the strip on Day by day, so the two counts cannot differ.
  const stay = visit?.leave_at ? visitDays(visit.arrive_at, visit.leave_at, tz, markedDays(items, q.data?.days ?? [])).length : null;
  const daysLine = stay ? `${stay} ${stay === 1 ? 'day' : 'days'}` : 'Add when it ends';

  const two = panes && !!visit;
  const side = (
    <>
                {/* Tile grid: other visit tools join here as they ship. */}
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, marginBottom: spacing.md }}>
                  <PressableScale onPress={() => router.push('/visit/ideas' as never)} haptic accessibilityRole="link" accessibilityLabel={`Ideas, ${ideas ?? 'add the first one'}`} containerStyle={{ flexGrow: 1, flexBasis: basis }}>
                    <StickerTile pastel="butter" style={{ minHeight: 100, padding: spacing.md, gap: spacing.xs }}>
                      <TileIcon icon={Pencil} size={24} />
                      <TileText style={{ fontFamily: fonts.bold, fontSize: 18 }}>Ideas</TileText>
                      <TileText style={{ fontFamily: fonts.medium, fontSize: 14 }}>{ideas ?? 'Add the first one'}</TileText>
                    </StickerTile>
                  </PressableScale>
                  <View style={{ flexGrow: 1, flexBasis: basis }}><FundTile fund={fundQ.data?.fund ?? null} unavailable={fundQ.isError || fundQ.isLoading} onPress={() => router.push('/visit/fund' as never)} /></View>
                  <ToolTile pastel="sky" icon={Luggage} title="Packing" line={packLine} locked={locked} basis={basis} onPress={() => router.push('/visit/packing' as never)} />
                  <ToolTile pastel="lavender" icon={CalendarDays} title="Day by day" line={daysLine} locked={locked} basis={basis} onPress={() => router.push('/visit/days' as never)} />
                </View>
                <Button title="Change visit" variant="ghost" onPress={() => plan()} />
                {phase === 'ended' || (phase === 'together' && !leave) ? (
                  <PressableScale onPress={() => plan(true)} accessibilityLabel="Plan the next one" style={{ minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
                    <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: c.link }}>Plan the next one</Text>
                  </PressableScale>
                ) : null}
    </>
  );
  const past = q.data?.last_visit ? (
          <PressableScale onPress={() => router.push('/visit/history' as never)} accessibilityRole="link" accessibilityLabel="Our past visits" style={{ minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: c.link }}>Our past visits</Text>
          </PressableScale>
        ) : null;

  const main = (
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1, padding: spacing.lg, paddingBottom: spacing.lg * 2 }}>
        <View onLayout={(e) => setHeaderH(e.nativeEvent.layout.height)} style={two ? { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginBottom: spacing.md } : undefined}>
          <BackRow />
          <H1 style={two ? { flex: 1, marginBottom: 0 } : undefined}>{title}</H1>
        </View>
        {Platform.OS === 'ios' && inVisitWindow(now, arrive) && !liveRunning ? (
          <PressableScale onPress={() => router.push('/live-activities-off' as never)} accessibilityLabel="Turn on Live Activities" accessibilityRole="link" style={{ minHeight: 44, justifyContent: 'center' }}>
            <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: c.link }}>Turn on Live Activities</Text>
          </PressableScale>
        ) : null}
        {failed}
        {!q.data && !arrive ? (
          q.isError ? null : <LoadingSkeleton rows={3} />
        ) : arrive ? (
          <>
            <SkyCard left={left} right={right} progress={progress}
              label={`${left.city} to ${right.city}. Plane ${Math.round((progress ?? 0) * 100)} percent of the way.`}>
              <Countdown now={now} arrive={arrive} leave={leave} tz={tz} status={visit?.status} who={visit ? who : null} partnerName={partner} />
            </SkyCard>
            {visit ? (
              <>
                <Card>
                  <View style={{ flexDirection: wide ? 'column' : 'row', gap: spacing.md }}>
                    {half('ARRIVE', arrive)}
                    <View style={wide ? { height: 1, backgroundColor: c.border } : { width: 1, backgroundColor: c.border }} />
                    {half('LEAVE', leave)}
                  </View>
                  {meta ? <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: c.textMuted, textAlign: 'center', borderTopWidth: 1, borderTopColor: c.border, paddingTop: spacing.md, marginTop: spacing.md }}>{meta}</Text> : null}
                </Card>
                {two ? null : side}
              </>
            ) : null}
          </>
        ) : (
          <>
            <SkyCard left={{ who: 'partner', city: people.theirCity }} right={{ who: 'me', city: people.myCity }} progress={null} label={`${people.theirCity} and ${people.myCity}`} />
            <H1 style={{ textAlign: 'center', fontSize: 26, lineHeight: 32, marginBottom: spacing.sm }}>When will you two be in the same place?</H1>
            <Body muted style={{ textAlign: 'center' }}>Far off is fine, and so is not sure yet.</Body>
            {fundQ.data?.fund ? <View style={{ marginTop: spacing.lg }}><FundTile fund={fundQ.data.fund} unavailable={false} onPress={() => router.push('/visit/fund' as never)} /></View> : null}
            <View style={{ flexGrow: 1, minHeight: spacing.xl }} />
            <Button title="Plan a visit" onPress={() => plan()} />
          </>
        )}
        {two ? null : past}
      </ScrollView>
  );

  return (
    <Screen wide style={{ padding: 0 }}>
      <TwoPane showRight={two} left={main} right={two ? (
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: spacing.lg }}>
          <View style={{ height: headerH + (headerH ? spacing.md : 0) }} />
          {side}
          {past}
        </ScrollView>
      ) : null} />
    </Screen>
  );
}
