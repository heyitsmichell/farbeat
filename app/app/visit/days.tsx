// Day by day for the open visit: pin ideas to days, tag a day, leave a note for the goodbye day.
// Planning is Farbeat Pro; reading and unpinning are free.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, ScrollView, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Body, Button, Card, H1, LoadingSkeleton, Screen } from '../../src/ui';
import { BackRow } from '../../src/components/PlaceholderScreen';
import { InlineError } from '../../src/components/InlineError';
import { TwoPane } from '../../src/components/TwoPane';
import { DayPanel, GoodbyeTile, NoteSheet } from '../../src/components/visit/DayPanel';
import { DayList, DayStrip, type DayRow } from '../../src/components/visit/DayStrip';
import { PinIdeaSheet, PinnedIdeaSheet, UnpinnedList } from '../../src/components/visit/PinIdeaSheet';
import { VisitProSheet } from '../../src/components/visit/VisitProSheet';
import { timeText } from '../../src/components/visit/format';
import { useUses24h } from '../../src/lib/clockFormat';
import { sealedGoodbyeQuery } from '../../src/lib/delightApi';
import { showLetterRow } from '../../src/lib/goodbyeLetter';
import { friendlyError, isProRequired } from '../../src/lib/errors';
import { useIsLive, useProStatus } from '../../src/lib/pro';
import { moveVisitItem, setVisitDay, type VisitData, type VisitItem } from '../../src/lib/visitApi';
import {
  cleanNote, createDayWriter, createSerial, dayKeyOf, dayValue, initialDay, markedDays, nearestDay, noteConflict, noUnpinnedText,
  pinnedByDay, unpinnedIdeas, visitDays, withDayValue, type DayKind,
} from '../../src/lib/visitDays';
import { useFold } from '../../src/lib/useFold';
import { useNow, usePeople, useRefreshVisit, useVisit } from '../../src/lib/visitHooks';
import { instantToZoned, travelerOf, zoneFor } from '../../src/lib/visitLogic';
import { useWindowClass } from '../../src/lib/windowClass';
import { qk } from '../../src/sync/realtime';
import { useTheme } from '../../src/theme/useTheme';
import { fonts, radii, spacing } from '../../src/theme/tokens';

type NoteDraft = { visitId: string; day: string; opened: string | null; text: string; theirs: { note: string | null } | null };

export default function VisitDays() {
  const { c } = useTheme();
  const router = useRouter();
  const qc = useQueryClient();
  const q = useVisit();
  const { pair, zones, partner, myId } = usePeople();
  const refresh = useRefreshVisit();
  const pro = useProStatus();
  const live = useIsLive();
  const use24 = useUses24h();
  const now = useNow();
  const fold = useFold();
  const wide = useWindowClass().cls === 'expanded' || fold.book;

  const [picked, setPicked] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null); // the pinned idea whose sheet is open
  const [pinning, setPinning] = useState(false);
  const [note, setNote] = useState<NoteDraft | null>(null);
  const [noteBusy, setNoteBusy] = useState(false);
  const [noteError, setNoteError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [asked, setAsked] = useState(false); // the Pro sheet, opened by a tap or a PRO_REQUIRED answer
  const [onTop, setOnTop] = useState(true);
  // The sheets are modals: put them away while the paywall (or anything else) is over this screen.
  useFocusEffect(useCallback(() => { setOnTop(true); return () => { setOnTop(false); setAsked(false); }; }, []));

  const coupleId = pair?.couple.id ?? '';
  const visit = q.data?.visit ?? null;
  const items = visit ? q.data?.items ?? [] : [];
  const dayRows = visit ? q.data?.days ?? [] : [];

  // Days are counted in the visit's own zone, with the same fallback as the Trip page.
  const tz = visit ? visit.place_tz || zoneFor(travelerOf(visit.traveler_id, myId), zones) : zones.mine;
  const marked = markedDays(items, dayRows);
  const days = visit ? visitDays(visit.arrive_at, visit.leave_at, tz, marked) : [];
  const day = !days.length ? '' : picked ? nearestDay(days, picked) : initialDay(days, dayKeyOf(now, tz));
  useEffect(() => { if (day && day !== picked) setPicked(day); }, [day, picked]);

  const pinned = pinnedByDay(items);
  const free = unpinnedIdeas(items);
  const emptyText = noUnpinnedText(items);
  const goodbye = visit?.leave_at ? days[days.length - 1] : null;
  const arriveText = visit ? `Arrive ${timeText(instantToZoned(new Date(visit.arrive_at), tz), use24)}` : null;
  const rows: DayRow[] = days.map((key, n) => ({ key, ideas: pinned.get(key)?.length ?? 0, goodbye: key === goodbye, arrive: n === 0 ? arriveText : null }));
  const openItem = items.find((i) => i.id === openId && i.day) ?? null;

  const locked = pro.known && !pro.pro; // unknown status: neither a lock nor a paywall
  const gate = locked && !!visit && !marked.length; // nothing to read yet, so the sheet is the page

  const openPro = () => { setAsked(true); void pro.refetch(); };
  const closePro = () => {
    setAsked(false);
    if (gate) { if (router.canGoBack()) router.back(); else router.replace('/'); }
  };
  /** False (and the Pro sheet) when planning is locked. */
  const allowed = () => {
    if (locked) openPro();
    return !locked;
  };
  const report = (e: unknown) => {
    if (isProRequired(e)) openPro();
    else setError(friendlyError(e));
  };

  const visitId = visit?.id ?? '';
  const sealedLetter = useQuery(sealedGoodbyeQuery(coupleId, myId, visitId)).data === true;
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  const writer = useMemo(() => {
    const key = qk.visit(coupleId);
    return createDayWriter({
      cancel: () => qc.cancelQueries({ queryKey: key }),
      read: (d) => dayValue(qc.getQueryData<VisitData>(key)?.days ?? [], d),
      write: (d, patch) => { qc.setQueryData<VisitData>(key, (data) => data && withDayValue(data, visitId, d, patch)); },
      send: (d, value) => setVisitDay(visitId, d, value.kind, value.note),
      settled: () => { void refreshRef.current(); },
    });
  }, [qc, coupleId, visitId]);

  const moves = useRef(createSerial());
  /** Pin, move or unpin: shown at once, and put back if the server says no. */
  const move = async (item: VisitItem, to: string | null) => {
    const key = qk.visit(coupleId);
    const setDay = (expected: string | null, next: string | null) => qc.setQueryData<VisitData>(key, (d) => d && {
      ...d, items: d.items.map((i) => (i.id === item.id && i.day === expected ? { ...i, day: next } : i)),
    });
    setError(null);
    await qc.cancelQueries({ queryKey: key }); // an older fetch must not undo it
    setDay(item.day, to);
    try {
      await moves.current(() => moveVisitItem(item.id, to));
    } catch (e) {
      setDay(to, item.day);
      report(e);
    }
    void refresh();
  };

  const tag = (kind: DayKind | null) => {
    if (!allowed()) return;
    setError(null);
    writer.setKind(day, kind).catch(report);
  };

  const pin = (item: VisitItem) => {
    setPinning(false);
    if (!allowed()) return;
    void move(item, day);
  };
  // The page only changes once the sheet has gone (QA-P1-179).
  const toIdeas = useRef(false);
  const openPinSheet = () => { toIdeas.current = false; if (allowed()) setPinning(true); };
  const goToIdeas = () => {
    if (!pinning) { router.push('/visit/ideas' as never); return; } // two panes: the list is on the page, no sheet to wait for
    toIdeas.current = true; setPinning(false);
  };
  const onPinClosed = () => { if (!toIdeas.current) return; toIdeas.current = false; router.push('/visit/ideas' as never); };

  const editNote = () => {
    if (!goodbye || !allowed()) return;
    const current = dayValue(dayRows, goodbye).note;
    setNoteError(null);
    setNote({ visitId, day: goodbye, opened: current, text: current ?? '', theirs: null });
  };
  const closeNote = () => { setNote(null); setNoteError(null); };
  const cancelNote = () => {
    if (!note || noteBusy) return;
    if (cleanNote(note.text) === note.opened) { closeNote(); return; }
    Alert.alert('Discard your changes?', 'This note has not been saved.', [
      { text: 'Keep editing', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: closeNote },
    ]);
  };
  const saveNote = async () => {
    if (!note || noteBusy) return;
    const mine = cleanNote(note.text);
    setNoteBusy(true);
    setNoteError(null);
    try {
      await q.refetch({ throwOnError: true }); // the newest note, in case an update was missed
      const latest = qc.getQueryData<VisitData>(qk.visit(coupleId));
      if (latest?.visit?.id !== note.visitId) {
        setNoteError('This visit has changed. Copy your words before closing.');
        return;
      }
      const current = dayValue(latest.days, note.day).note;
      // Once shown, their words are what I am replacing.
      const seen = note.theirs ? note.theirs.note : note.opened;
      if (noteConflict(seen, current, mine)) {
        setNote({ ...note, theirs: { note: current } });
        return;
      }
      await writer.setNote(note.day, mine);
      closeNote();
    } catch (e) {
      setNoteError(friendlyError(e));
      if (isProRequired(e)) openPro();
    } finally {
      setNoteBusy(false);
    }
  };

  const badge = (
    <View accessible accessibilityLabel="Farbeat Pro" style={{ backgroundColor: c.lavenderTint, borderRadius: radii.chip, paddingHorizontal: 9, minHeight: 26, justifyContent: 'center' }}>
      <Text maxFontSizeMultiplier={1.5} style={{ fontFamily: fonts.bold, fontSize: 13, color: c.onLavender }}>Pro</Text>
    </View>
  );
  const failed = q.isError ? <InlineError message={friendlyError(q.error)} onRetry={() => void q.refetch()} busy={q.isFetching} /> : null;
  const openEnd = visit && !visit.leave_at
    ? <Body muted style={{ fontSize: 14, marginVertical: spacing.sm }}>Add when the visit ends to see every day.</Body>
    : null;

  const panel = (extra?: React.ReactNode) => (
    <DayPanel day={day} kind={dayValue(dayRows, day).kind} ideas={pinned.get(day) ?? []} myId={myId} partner={partner} error={error}
      onTag={tag} onOpen={(i) => setOpenId(i.id)} onPin={openPinSheet}>
      {extra}
    </DayPanel>
  );
  const tile = goodbye ? (
    <GoodbyeTile day={goodbye} note={dayValue(dayRows, goodbye).note} onPress={editNote}
      sealed={sealedLetter} showLetter={showLetterRow(visit, sealedLetter, now)} onLetter={() => router.push('/visit/letter' as never)} />
  ) : null;

  const twoPanes = wide && !!visit;
  const left = twoPanes ? (
    <View style={{ flex: 1, padding: spacing.lg, paddingBottom: 0 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.md, marginBottom: spacing.md }}>
        <BackRow />
        <H1 style={{ flexGrow: 1, marginBottom: 0 }}>Day by day</H1>
        {badge}
      </View>
      {failed}
      <DayList days={rows} selected={day} onSelect={(k) => { setError(null); setPicked(k); }} footer={openEnd} />
    </View>
  ) : (
    <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: spacing.lg }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <BackRow />
        {badge}
      </View>
      <H1 style={{ marginBottom: spacing.sm }}>Day by day</H1>
      {failed}
      {!q.data ? (q.isError ? null : <LoadingSkeleton rows={3} />) : !visit ? (
        <Card>
          <Body style={{ textAlign: 'center' }}>Days live with a visit. Plan one and fill them in together.</Body>
          <Button title="Plan a visit" onPress={() => router.push('/visit/plan' as never)} />
        </Card>
      ) : (
        <>
          <DayStrip days={rows} selected={day} onSelect={(k) => { setError(null); setPicked(k); }} />
          {openEnd}
          <View style={{ height: spacing.sm }} />
          {panel()}
          {tile}
        </>
      )}
    </ScrollView>
  );

  const right = twoPanes ? (
    <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: spacing.lg }}>
      {panel(
        <View style={{ marginTop: spacing.lg }}>
          <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 22, color: c.text, marginBottom: spacing.md }}>Not pinned yet</Text>
          <UnpinnedList ideas={free} emptyText={emptyText} myId={myId} partner={partner} onPin={pin} onIdeas={goToIdeas} />
        </View>,
      )}
      {day === goodbye ? tile : null}
    </ScrollView>
  ) : null;

  const busySheet = !!openItem || pinning || !!note;
  return (
    <Screen wide={twoPanes} style={{ padding: 0 }}>
      <TwoPane showRight={twoPanes} left={left} right={right} />
      {day ? <PinIdeaSheet visible={onTop && pinning} day={day} ideas={free} emptyText={emptyText} myId={myId} partner={partner}
        onPin={pin} onIdeas={goToIdeas} onClose={() => setPinning(false)} onClosed={onPinClosed} /> : null}
      <PinnedIdeaSheet item={onTop ? openItem : null} days={days} onClose={() => setOpenId(null)}
        canMove={() => { if (locked) setOpenId(null); return allowed(); }}
        onMove={(to) => { setOpenId(null); if (openItem && allowed()) void move(openItem, to); }}
        onUnpin={() => { setOpenId(null); if (openItem) void move(openItem, null); }} />
      {/* A PRO_REQUIRED answer steps over the note; the words are still there afterwards. */}
      <NoteSheet visible={onTop && !!note && !asked} text={note?.text ?? ''} theirs={note?.theirs ?? null} busy={noteBusy} error={noteError} partner={partner}
        onChange={(text) => setNote((n) => n && { ...n, text })} onSave={() => { void saveNote(); }} onCancel={cancelNote} onKeepTheirs={closeNote} />
      <VisitProSheet visible={onTop && !live && (asked || (gate && !busySheet))} onClose={closePro} />
    </Screen>
  );
}
