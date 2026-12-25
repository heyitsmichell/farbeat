// Shared visit fund: progress, recent entries, and reached/booking actions.
import { useEffect, useRef, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Button, Card, H1, LoadingSkeleton, PressableScale, Screen } from '../../../src/ui';
import { BackRow } from '../../../src/components/PlaceholderScreen';
import { TwoPane } from '../../../src/components/TwoPane';
import { useVisitPanes } from '../../../src/lib/useVisitPanes';
import { useFold } from '../../../src/lib/useFold';
import { InlineError } from '../../../src/components/InlineError';
import { AddFundSheet } from '../../../src/components/visit/AddFundSheet';
import { FundEntryRow } from '../../../src/components/visit/FundEntryRow';
import { FundForm } from '../../../src/components/visit/FundForm';
import { FundSky } from '../../../src/components/visit/FundSky';
import { useFundUndo } from '../../../src/lib/useFundUndo';
import { useFund, usePeople, usePutFundCache, useRefreshVisit, useVisit } from '../../../src/lib/visitHooks';
import { newestOwnEntry, planNeedsFresh, reachedState } from '../../../src/lib/fundLogic';
import { upsertVisit } from '../../../src/lib/visitApi';
import { travelerOf } from '../../../src/lib/visitLogic';
import { friendlyError } from '../../../src/lib/errors';
import { useTheme } from '../../../src/theme/useTheme';
import { fonts, spacing } from '../../../src/theme/tokens';

function TextLink({ title, onPress }: { title: string; onPress: () => void }) {
  const { c } = useTheme();
  return <PressableScale onPress={onPress} accessibilityRole="button" style={{ minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
    <Text style={{ color: c.link, fontFamily: fonts.bold }}>{title}</Text>
  </PressableScale>;
}

export default function VisitFund() {
  const { c } = useTheme();
  const router = useRouter();
  const panes = useVisitPanes();
  const fold = useFold();
  const [headerH, setHeaderH] = useState(0);
  const query = useFund();
  const visitQuery = useVisit();
  const people = usePeople();
  const putCache = usePutFundCache();
  const refreshVisit = useRefreshVisit();
  const undoState = useFundUndo();
  const [addOpen, setAddOpen] = useState(false);
  const [reachedStay, setReachedStay] = useState(true);
  const [setupDirty, setSetupDirty] = useState(false);
  const [setupDone, setSetupDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fund = query.data?.fund ?? null;
  const hidden = !!fund?.percent_only;
  const visit = visitQuery.data?.visit ?? null;
  const state = reachedState(visit, !!visitQuery.data, Date.now());
  // The fund was deleted: forget the finished set up, so the next one behaves like the first.
  const hadFund = useRef(false);
  useEffect(() => {
    if (hadFund.current && !fund && setupDone) { setSetupDone(false); setSetupDirty(false); }
    hadFund.current = !!fund;
  }, [fund, setupDone]);

  const book = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await visitQuery.refetch();
      if (result.isError) throw result.error;
      const fresh = result.data?.visit ?? null;
      if (fresh?.status === 'booked' && fresh.place_tz && reachedState(fresh, true) === 'see-visit') {
        router.dismissTo('/visit' as never);
        return;
      }
      if (!fresh || !fresh.place_tz || reachedState(fresh, true) !== 'book') {
        router.push(`/visit/plan${planNeedsFresh(fresh, !!result.data?.last_visit) ? '?fresh=1' : ''}` as never);
        return;
      }
      await upsertVisit({ id: fresh.id, arriveAt: fresh.arrive_at, leaveAt: fresh.leave_at, traveler: travelerOf(fresh.traveler_id, people.myId), title: fresh.title, place: fresh.place_label, placeTz: fresh.place_tz, travelNote: fresh.travel_note, status: 'booked' });
      await Promise.all([refreshVisit(), visitQuery.refetch()]);
      router.dismissTo('/visit' as never);
    } catch (cause) {
      setError(friendlyError(cause));
    } finally {
      setBusy(false);
    }
  };

  if (!query.data && query.isError) return <Screen><BackRow /><H1>Our visit fund</H1><InlineError message={friendlyError(query.error)} busy={query.isFetching} onRetry={() => void query.refetch()} /></Screen>;
  if (!query.data) return <Screen><BackRow /><H1>Our visit fund</H1><LoadingSkeleton rows={3} /></Screen>;
  if (!fund || (setupDirty && !setupDone)) return <FundForm setup onDirtyChange={setSetupDirty} onDone={() => setSetupDone(true)} />;

  const entries = query.data?.entries ?? [];
  const newestOwnId = newestOwnEntry(entries, people.myId)?.id;
  const isReached = fund.percent >= 100 && reachedStay;
  const endForNow = () => setReachedStay(false);

  // A reached fund has nothing for a second pane, but in book posture it still stays clear of the hinge.
  const two = panes && (!isReached || fold.book);
  const edit = !isReached ? <PressableScale onPress={() => router.push('/visit/fund/edit' as never)} accessibilityRole="button" accessibilityLabel="Edit" style={{ minHeight: 44, paddingHorizontal: spacing.md, borderRadius: 22, borderWidth: 1.5, borderColor: c.edgeRose, backgroundColor: c.surface, justifyContent: 'center' }}>
          <Text style={{ fontFamily: fonts.bold, color: c.link }}>Edit</Text>
        </PressableScale> : null;
  const latest = <>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.xs }}>
          <Text style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 0.6, color: c.textMuted }}>LATEST</Text>
          {entries.length > 3 ? <PressableScale onPress={() => router.push('/visit/fund/all' as never)} accessibilityRole="link" style={{ minHeight: 44, justifyContent: 'center' }}><Text style={{ fontFamily: fonts.bold, color: c.link }}>See all</Text></PressableScale> : null}
        </View>
        <Card style={{ paddingVertical: spacing.xs }}>
          {entries.length ? entries.slice(0, 3).map((entry, index) => <View key={entry.id}>
            {index ? <View style={{ height: 1, backgroundColor: c.border }} /> : null}
            <FundEntryRow entry={entry} myId={people.myId} partner={people.partner ?? 'Your person'} currency={fund.currency} hidden={hidden} newestOwnId={newestOwnId} onUndo={undoState.undo} disabled={undoState.busy} />
          </View>) : <Text style={{ textAlign: 'center', fontFamily: fonts.medium, color: c.text, paddingVertical: spacing.md }}>Nothing yet. Even a little counts.</Text>}
        </Card>
  </>;
  const actions = <View style={{ gap: spacing.xs, paddingHorizontal: spacing.lg, paddingBottom: spacing.sm }}>
      {isReached ? state === 'book' ? <>
        <Button title="Book it" disabled={busy} onPress={() => void book()} />
        <TextLink title="Not yet" onPress={endForNow} />
      </> : state === 'see-visit' ? <>
        <Button title="See our visit" onPress={() => router.dismissTo('/visit' as never)} />
        <TextLink title="See what we put aside" onPress={endForNow} />
      </> : state === 'not-loaded' ? <Button title="Checking…" disabled onPress={() => {}} /> : <>
        <Button title="Plan a visit" onPress={() => router.push(`/visit/plan${planNeedsFresh(visit, !!visitQuery.data?.last_visit) ? '?fresh=1' : ''}` as never)} />
        <TextLink title="Not yet" onPress={endForNow} />
      </> : <Button title="Add what I put aside" onPress={() => setAddOpen(true)} />}
    </View>;

  return <Screen wide style={{ padding: 0 }}>
    <TwoPane showRight={two} left={<View style={{ flex: 1 }}>
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.lg }}>
      <View onLayout={(e) => setHeaderH(e.nativeEvent.layout.height)}>
        {two ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginBottom: spacing.md }}>
          <BackRow />
          <H1 style={{ flex: 1, marginBottom: 0 }}>Our visit fund</H1>
          {edit}
        </View> : <>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.xs }}>
            <BackRow />
            {edit}
          </View>
          <H1>Our visit fund</H1>
        </>}
      </View>
      {query.isError ? <InlineError message={friendlyError(query.error)} busy={query.isFetching} onRetry={() => void query.refetch()} /> : null}
      {visitQuery.isError ? <InlineError message={friendlyError(visitQuery.error)} busy={visitQuery.isFetching} onRetry={() => void visitQuery.refetch()} /> : null}
      {undoState.error ? <InlineError message={undoState.error} onRetry={() => { undoState.clearError(); void query.refetch(); }} /> : null}
      {error ? <InlineError message={error} onRetry={() => setError(null)} /> : null}

      {isReached ? <>
        <FundSky percent={100} amount={hidden ? null : fund.total_minor} target={hidden ? null : fund.target_minor} currency={fund.currency} title={fund.title} hidden={hidden} reached />
        {state === 'book' ? <>
          <Text style={{ fontFamily: fonts.display, fontSize: 25, color: c.text, textAlign: 'center', marginTop: spacing.md }}>Ready to book?</Text>
          <Text style={{ fontFamily: fonts.semibold, fontSize: 15, color: c.textMuted, textAlign: 'center', marginTop: spacing.sm, paddingHorizontal: spacing.md }}>Book it wherever you like. Farbeat only marks the visit as booked.</Text>
        </> : state === 'see-visit' ? <Text style={{ fontFamily: fonts.medium, color: c.textMuted, textAlign: 'center', marginTop: spacing.lg }}>It’s booked. Not long now.</Text>
          : state === 'not-loaded' ? <Text style={{ fontFamily: fonts.medium, color: c.textMuted, textAlign: 'center' }}>Checking your visit…</Text>
            : <Text style={{ fontFamily: fonts.display, fontSize: 25, color: c.text, textAlign: 'center', marginTop: spacing.md }}>Ready to plan it?</Text>}
      </> : <>
        <FundSky percent={fund.percent} amount={hidden ? null : fund.total_minor} target={hidden ? null : fund.target_minor} currency={fund.currency} title={fund.title} hidden={hidden} />
        {fund.percent >= 100 ? <PressableScale onPress={() => setReachedStay(true)} accessibilityRole="button" style={{ minHeight: 44, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: c.link, fontFamily: fonts.bold }}>Ready to book?</Text></PressableScale> : null}
        {two ? actions : latest}
        <Text style={{ textAlign: 'center', fontFamily: fonts.medium, fontSize: 12, color: c.textMuted, marginTop: spacing.sm }}>Farbeat only keeps count. Your money stays with you.</Text>
      </>}
    </ScrollView>
    {two && !isReached ? null : actions}
    </View>} right={two && !isReached ? <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: spacing.lg }}>
      <View style={{ height: Math.max(0, headerH - spacing.xl) }} />
      {latest}
    </ScrollView> : null} />
    <AddFundSheet visible={addOpen} currency={fund.currency} hidden={hidden} partner={people.partner ?? 'Your person'} onClose={() => setAddOpen(false)} onSaved={(view) => { void putCache(view); setError(null); }} onNoFund={() => { setError(friendlyError({ message: 'NO_FUND' })); void query.refetch(); }} />
  </Screen>;
}
