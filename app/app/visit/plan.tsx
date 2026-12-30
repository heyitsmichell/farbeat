// Set up: plan a visit or change the open one. Times are typed in the place's zone and become instants only on save.
import { useEffect, useRef, useState, type RefObject } from 'react';
import { Alert, Keyboard, ScrollView, Text, TextInput, View, useWindowDimensions, type ScrollViewInstance, type TextInputInstance } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { CONTROL_MAX_SCALE, LABEL_MAX_SCALE, Body, Button, Card, H1, LoadingSkeleton, PressableScale, Screen } from '../../src/ui';
import { BackRow } from '../../src/components/PlaceholderScreen';
import { InlineError } from '../../src/components/InlineError';
import { KeyboardAvoid, revealScrollY } from '../../src/components/KeyboardAvoid';
import { Mochi } from '../../src/components/Mochi';
import { DateSheet } from '../../src/components/visit/DateSheet';
import { SetOffCard } from '../../src/components/visit/SetOffCard';
import { Sheet } from '../../src/components/visit/Sheet';
import { VisitCityField } from '../../src/components/map/Entries';
import { setVisitCity, useRefreshMap } from '../../src/lib/mapApi';
import { cityFrom, type City, type CityParams } from '../../src/lib/cities';
import { COMMON_ZONES } from '../../src/components/visit/zones';
import { dayText, homeText, timeText } from '../../src/components/visit/format';
import { t as translate } from '../../src/i18n';
import { useUses24h } from '../../src/lib/clockFormat';
import { errorCode, friendlyError } from '../../src/lib/errors';
import { placeFromTz } from '../../src/lib/place';
import { cancelVisit, upsertVisit, type Visit } from '../../src/lib/visitApi';
import { usePeople, useRefreshVisit, useVisit } from '../../src/lib/visitHooks';
import {
  NOTE_MAX, PLACE_MAX, TITLE_MAX, cleanTitle, defaultArrive, defaultLeave, draftFromVisit, draftInstants, homeTimes, isDirty, keepPast, newDraft, validateDraft, withTraveler, zonedToInstant,
  departsToSend, moveArrive, pickSetOff, setOffError, setOffStart, travellers,
  type DraftOrigin, type SetOffWho, type Traveler, type VisitDraft, type VisitParts,
} from '../../src/lib/visitLogic';
import { useReleasedExit } from '../../src/lib/useReleasedExit';
import { uuidv7 } from '../../src/sync/uuidv7';
import { useTheme } from '../../src/theme/useTheme';
import { fonts, radii, spacing } from '../../src/theme/tokens';
import { useMochiColours } from '../../src/lib/mochiColours';

/** `id` is made once per draft, so a retried save is the same visit. `seen` is the server version this draft knows about. */
type Editing = { id: string; editing: boolean; origin: DraftOrigin; draft: VisitDraft; seen: string; /** Picked here, or on the map page before. Goes when the draft is replaced. */ city?: City; cityChanged?: boolean };
const versionOf = (v: Visit | null) => (v ? `${v.id} ${v.updated_at}` : '');
const hasEnded = (v: Visit) => Date.parse(v.leave_at ?? v.arrive_at) <= Date.now();

export default function VisitPlan() {
  const { me: mochiMe, them: mochiThem } = useMochiColours();
  const { c } = useTheme();
  const router = useRouter();
  const params = useLocalSearchParams<{ fresh?: string } & CityParams>();
  const { fresh } = params;
  const wide = useWindowDimensions().fontScale >= 1.35;
  const use24 = useUses24h();
  const q = useVisit();
  const people = usePeople();
  const { pair, zones, partner, myId, ready } = people;
  const refresh = useRefreshVisit();
  const refreshMap = useRefreshMap();

  const [state, setState] = useState<Editing | null>(null);
  const [sheet, setSheet] = useState<'arrive' | 'leave' | 'zone' | SetOffWho | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const leaving = useRef(false); // saved or cleared: no "changed" banner for our own write
  const scroller = useRef<ScrollViewInstance>(null);
  const placeBox = useRef<TextInputInstance>(null);
  const noteBox = useRef<TextInputInstance>(null);
  const titleBox = useRef<TextInputInstance>(null);
  const revealRun = useRef(0); // bumped to drop a reveal that has not scrolled yet

  // Once the keyboard and the avoiding padding have landed, bring the focused field above the pinned Save button.
  const reveal = (box: RefObject<TextInputInstance | null>) => () => {
    const mine = ++revealRun.current;
    const run = () => setTimeout(() => {
      if (mine !== revealRun.current) return;
      const view = scroller.current;
      const inner = view?.getInnerViewRef?.();
      const field = box.current;
      if (!view || !inner || !field) return;
      view.getNativeScrollRef()?.measureInWindow((_sx, sy, _sw, sh) => {
        const visibleHeight = Math.min(sy + sh, Keyboard.metrics()?.screenY ?? Infinity) - sy;
        field.measureLayout(inner, (_fx, fieldTop, _fw, fieldHeight) => {
          if (mine !== revealRun.current) return;
          view.scrollTo({ y: revealScrollY({ fieldTop, actionBottom: fieldTop + fieldHeight, visibleHeight }), animated: true });
        }, () => {});
      });
    }, 250);
    if (Keyboard.isVisible()) { run(); return; }
    const sub = Keyboard.addListener('keyboardDidShow', () => { sub.remove(); run(); });
    setTimeout(() => sub.remove(), 2000);
  };

  const open = q.data?.visit ?? null;
  const start = (v: Visit | null, asNew: boolean): Editing => {
    const editing = !!v && !asNew;
    const origin = editing ? draftFromVisit(v, myId, zones)
      : newDraft(new Date(), zones, v ? undefined : { at: pair?.couple.next_visit_at ? new Date(pair.couple.next_visit_at) : null, title: pair?.couple.reunion_title });
    return { id: editing ? v.id : uuidv7(), editing, origin, draft: origin.draft, seen: versionOf(v) };
  };
  const loaded = !!q.data && ready;
  useEffect(() => {
    if (!loaded || state) return;
    const s = start(open, fresh === '1');
    const wished = s.editing ? null : cityFrom(params); // "Plan a visit" on a someday place; never changes a visit that is already planned
    if (wished) {
      s.city = wished;
      s.draft = { ...s.draft, place: wished.label.slice(0, PLACE_MAX) };
      s.origin = { ...s.origin, draft: s.draft }; // nothing typed yet
    }
    setState(s);
  }, [loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  const dirty = !!state && (isDirty(state.draft, state.origin) || !!state.cityChanged);
  const changed = !!state && !!q.data && versionOf(open) !== state.seen && !busy && !leaving.current;
  // Nothing typed yet: just follow the newer version.
  useEffect(() => { if (changed && !dirty) setState(start(open, !state?.editing && !!open && hasEnded(open))); }, [changed, dirty]); // eslint-disable-line react-hooks/exhaustive-deps

  // The card sits at the top: bring it into view, or Save looks greyed out for no reason.
  const conflict = changed && dirty;
  useEffect(() => {
    if (!conflict) return;
    revealRun.current++;
    Keyboard.dismiss();
    scroller.current?.scrollTo({ y: 0, animated: true });
  }, [conflict]);

  const leave = useReleasedExit(dirty, (discard) => Alert.alert('Discard your changes?', 'This visit has not been saved.', [
    { text: 'Keep editing', style: 'cancel' },
    { text: 'Discard', style: 'destructive', onPress: discard },
  ]));
  const done = () => { leaving.current = true; leave(() => { if (router.canGoBack()) router.back(); else router.replace('/visit' as never); }); };

  if (!state) {
    return (
      <Screen>
        <BackRow />
        <H1>Plan a visit</H1>
        {q.isError || people.profileFailed ? (
          <InlineError message={q.isError ? friendlyError(q.error) : undefined} busy={q.isFetching || people.profileBusy}
            onRetry={() => { void q.refetch(); void people.retryProfile(); }} />
        ) : <LoadingSkeleton rows={3} />}
      </Screen>
    );
  }

  const { draft, origin, city } = state;
  const set = (patch: Partial<VisitDraft>) => { if (busy) return; setError(null); setState((s) => (s ? { ...s, draft: { ...s.draft, ...patch } } : s)); };
  const inZone = (patch: Partial<VisitDraft>) => set(keepPast(draft, { ...draft, ...patch }, origin, new Date()));
  const where = draft.place.trim() || placeFromTz(draft.tz);
  const keepMine = () => setState((s) => {
    if (!s) return s;
    // Theirs is still open: my draft replaces it. Gone, or an old one I am planning after: mine becomes a new visit.
    if (open && (open.id === s.id || !hasEnded(open))) return { ...s, id: open.id, editing: true, origin: draftFromVisit(open, myId, zones), seen: versionOf(open) };
    return { ...s, id: s.editing ? uuidv7() : s.id, editing: false, origin: { ...s.origin, arriveIso: null, leaveIso: null, knowsDeparts: false }, seen: versionOf(open) };
  });

  const save = async () => {
    const off = setOffError(draft, origin);
    const bad = validateDraft(draft, origin, new Date()) ?? (off && translate(off));
    if (bad) { setError(bad); return; }
    Keyboard.dismiss();
    setBusy(true); setError(null);
    const t = draftInstants(draft, origin);
    if (!t.arrive) { setBusy(false); return; } // validateDraft already said so
    try {
      await upsertVisit({
        id: state.id, arriveAt: t.arrive, leaveAt: t.leave, traveler: draft.who,
        title: draft.title === (origin.title ?? '') ? origin.title : cleanTitle(draft.title),
        place: draft.place.trim() || null, placeTz: draft.tz, travelNote: draft.note.trim() || null, status: draft.status,
        departs: departsToSend(draft, origin),
      });
      leaving.current = true;
      if (city) await setVisitCity(state.id, city).then(() => refreshMap(), () => Alert.alert(translate('map.visit.failed')));
      await refresh().catch(() => {});
      done();
    } catch (e) {
      if (errorCode(e) === 'VISIT_EXISTS') {
        leaving.current = true;
        await refresh().catch(() => {});
        Alert.alert(friendlyError(e));
        done();
        return;
      }
      setError(friendlyError(e));
      void q.refetch();
    } finally { setBusy(false); }
  };

  const clear = () => Alert.alert('Clear the visit?', 'You can set it again any time. Ideas you haven’t done come back if you plan again soon.', [
    { text: 'Keep it', style: 'cancel' },
    { text: 'Clear visit', style: 'destructive', onPress: () => {
      setBusy(true); setError(null);
      void (async () => {
        try {
          await cancelVisit(state.id);
          leaving.current = true;
          await refresh().catch(() => {});
          done();
        } catch (e) { setError(friendlyError(e)); void q.refetch(); } finally { setBusy(false); }
      })();
    } },
  ]);

  const half = (kind: 'arrive' | 'leave', label: string, value: VisitParts | null) => {
    const homes = value ? homeTimes(zonedToInstant(value, draft.tz), draft.tz, draft.who, zones) : [];
    const empty = kind === 'arrive' ? 'Pick a day' : 'Not sure yet';
    const lines = value ? [dayText(value), timeText(value, use24), ...homes.map((h) => homeText(h, use24, people))] : [empty];
    return (
      <PressableScale onPress={() => setSheet(kind)} accessibilityLabel={`${label}, ${lines.join(', ')}. Change`} containerStyle={{ flex: wide ? undefined : 1 }} style={{ minHeight: 44 }}>
        <Text maxFontSizeMultiplier={LABEL_MAX_SCALE} style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 0.5, color: c.textMuted }}>{label.toUpperCase()}</Text>
        {value ? (
          <>
            <Text style={{ fontFamily: fonts.semibold, fontSize: 15, color: c.text }}>{lines[0]}</Text>
            <Text maxFontSizeMultiplier={1.4} style={{ fontFamily: fonts.number, fontSize: 24, color: c.text }}>{lines[1]}</Text>
            {lines.slice(2).map((l) => <Text key={l} style={{ fontFamily: fonts.medium, fontSize: 13, color: c.textMuted }}>{l}</Text>)}
          </>
        ) : <Text style={{ fontFamily: fonts.semibold, fontSize: 16, color: c.link }}>{empty}</Text>}
      </PressableScale>
    );
  };

  const heading = { fontFamily: fonts.bold, fontSize: 12, letterSpacing: 0.5, color: c.textMuted, marginBottom: spacing.sm } as const;
  const input = { fontFamily: fonts.medium, fontSize: 16, color: c.text, borderWidth: 2, borderColor: c.edgeButton, borderRadius: radii.md, paddingHorizontal: spacing.md, minHeight: 48, marginBottom: spacing.md } as const;
  const choice = (key: string, label: string, selected: boolean, onPress: () => void, mochis?: string[]) => (
    <PressableScale key={key} onPress={onPress} accessibilityRole="radio" accessibilityLabel={label} accessibilityState={{ selected, checked: selected }} containerStyle={{ flexGrow: wide ? 0 : 1 }}
      style={{ minHeight: 48, borderRadius: radii.pill, borderWidth: 2, borderColor: selected ? c.primary : c.edgeButton, backgroundColor: selected ? c.glow : 'transparent', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xs, paddingHorizontal: spacing.sm, paddingVertical: spacing.xs }}>
      {mochis ? (
        // The pair sits tight, slightly overlapping, as in frame 188:125.
        <View style={{ flexDirection: 'row' }} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          {mochis.map((color, i) => <View key={i} style={{ marginLeft: i ? -6 : 0 }}><Mochi size={22} color={color} still /></View>)}
        </View>
      ) : null}
      <Text maxFontSizeMultiplier={CONTROL_MAX_SCALE} style={{ flexShrink: 1, fontFamily: fonts.bold, fontSize: 14, color: selected ? c.link : c.text, textAlign: 'center' }}>{label}</Text>
    </PressableScale>
  );
  // Buttons wrap whole onto a new line rather than squeezing a label until a word breaks.
  const row = { flexDirection: wide ? 'column' : 'row', flexWrap: wide ? 'nowrap' : 'wrap', gap: spacing.sm } as const;
  const travel = (who: Traveler) => () => inZone(withTraveler(draft, who, zones, origin));
  const zoneList = [...new Set([zones.mine, zones.theirs, ...COMMON_ZONES])].filter((z) => placeFromTz(z));
  const arriveStart = draft.arrive ?? defaultArrive(new Date(), draft.tz);
  const leaveStart = defaultLeave(draft, new Date());
  const zoneNote = `Time in ${where || 'that place'}`;
  const homeZone = (w: SetOffWho) => (w === 'me' ? zones.mine : zones.theirs);
  // '' when the zone names no city: the words then leave it out.
  const homeCity = (w: SetOffWho) => placeFromTz(homeZone(w));
  const setOffTitle = (w: SetOffWho) => (w === 'me' ? translate('distance.setOffTitleMe')
    : partner ? translate('distance.setOffTitleName', { name: partner }) : translate('distance.setOffTitleThey'));

  return (
    <Screen style={{ padding: 0 }}>
      <KeyboardAvoid behavior="padding" style={{ flex: 1 }}>
        <ScrollView ref={scroller} style={{ flex: 1 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: spacing.lg }}>
          <BackRow />
          <H1>{state.editing ? 'Change visit' : 'Plan a visit'}</H1>
          {state.editing && params.label ? <Body muted style={{ marginBottom: spacing.md }}>{translate('map.visit.already', { city: params.label })}</Body> : null}
          {/* No edits while saving, or they would be lost. Nothing changes look, so a quick save does not flicker. */}
          <View pointerEvents={busy ? 'none' : 'auto'}>
          {changed && dirty ? (
            <Card quiet>
              <Text accessibilityRole="alert" style={{ fontFamily: fonts.semibold, fontSize: 15, color: c.text }}>{`${partner ?? 'Your person'} just changed this visit`}</Text>
              <Button title="See theirs" variant="ghost" onPress={() => { setError(null); setState(start(open, !state.editing && !!open && hasEnded(open))); }} />
              <Button title="Keep mine" variant="ghost" onPress={keepMine} />
            </Card>
          ) : null}
          <Card>
            <View style={{ flexDirection: wide ? 'column' : 'row', gap: spacing.md }}>
              {half('arrive', where ? `Arrive in ${where}` : 'Arrive', draft.arrive)}
              <View style={wide ? { height: 1, backgroundColor: c.border } : { width: 1, backgroundColor: c.border }} />
              {half('leave', where ? `Leave ${where}` : 'Leave', draft.leave)}
            </View>
          </Card>
          <Card>
            <Text maxFontSizeMultiplier={LABEL_MAX_SCALE} style={heading}>WHO TRAVELS</Text>
            <View accessibilityRole="radiogroup" style={row}>
              {choice('me', 'Me', draft.who === 'me', travel('me'), [mochiMe])}
              {choice('partner', partner ?? 'They', draft.who === 'partner', travel('partner'), [mochiThem])}
              {choice('both', 'Both', draft.who === 'both', travel('both'), [mochiMe, mochiThem])}
            </View>
            {draft.who === 'both' ? (
              <PressableScale onPress={() => setSheet('zone')} accessibilityLabel={`Time zone, ${placeFromTz(draft.tz) || draft.tz}. Change`} style={{ minHeight: 44, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', marginTop: spacing.sm }}>
                <Text style={{ fontFamily: fonts.semibold, fontSize: 15, color: c.text }}>Time zone</Text>
                <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.link }}>{placeFromTz(draft.tz) || draft.tz}</Text>
              </PressableScale>
            ) : null}
          </Card>
          <SetOffCard who={draft.who} setOff={draft.setOff} partner={partner} homeZone={homeZone} use24={use24} onOpen={setSheet} />
          <Card>
            <Text maxFontSizeMultiplier={LABEL_MAX_SCALE} style={heading}>WHERE</Text>
            <TextInput ref={placeBox} onFocus={reveal(placeBox)} editable={!busy} value={draft.place} onChangeText={(v) => set({ place: v.slice(0, PLACE_MAX), placeCleared: undefined })} maxLength={PLACE_MAX} accessibilityLabel="Where"
              placeholder={placeFromTz(draft.tz) || 'City or place'} placeholderTextColor={c.textMuted} style={input} />
            <VisitCityField visitId={state.id} picked={city ?? null} disabled={busy}
              past={Date.parse(draftInstants(draft, origin).leave ?? '') <= Date.now()}
          onPick={(p) => { if (busy) return; setState((s) => (s ? { ...s, city: p, cityChanged: true } : s)); inZone({ ...(draft.place.trim() ? null : { place: p.label.slice(0, PLACE_MAX), placeCleared: undefined }), ...(draft.who === 'both' && p.tz ? { tz: p.tz, bothTz: p.tz } : null) }); }} />
        <Text maxFontSizeMultiplier={LABEL_MAX_SCALE} style={heading}>TRAVEL DETAILS (OPTIONAL)</Text>
            <TextInput ref={noteBox} onFocus={reveal(noteBox)} editable={!busy} value={draft.note} onChangeText={(v) => set({ note: v.slice(0, NOTE_MAX) })} maxLength={NOTE_MAX} multiline accessibilityLabel="Travel details, optional"
              placeholder="Flight, train, seat" placeholderTextColor={c.textMuted} style={[input, { paddingVertical: spacing.sm }]} />
            <Text maxFontSizeMultiplier={LABEL_MAX_SCALE} style={heading}>NAME (OPTIONAL)</Text>
            <TextInput ref={titleBox} onFocus={reveal(titleBox)} editable={!busy} value={draft.title} onChangeText={(v) => set({ title: v.slice(0, TITLE_MAX) })} maxLength={TITLE_MAX} accessibilityLabel="Visit name, optional"
              placeholder="Name this visit" placeholderTextColor={c.textMuted} style={[input, { marginBottom: 0 }]} />
          </Card>
          <Card>
            <Text maxFontSizeMultiplier={LABEL_MAX_SCALE} style={heading}>STATUS</Text>
            <View accessibilityRole="radiogroup" style={row}>
              {choice('thinking', 'Thinking about it', draft.status === 'thinking', () => set({ status: 'thinking' }))}
              {choice('booked', 'Booked', draft.status === 'booked', () => set({ status: 'booked' }))}
            </View>
          </Card>
          {/* A visit whose goodbye has passed is history: clearing it would undo that. */}
          {state.editing && !(open?.leave_at && Date.parse(open.leave_at) <= Date.now()) ? (
            <PressableScale onPress={clear} disabled={busy} accessibilityLabel="Clear visit" style={{ minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: c.link }}>Clear visit</Text>
            </PressableScale>
          ) : null}
          </View>
        </ScrollView>
        <View style={{ paddingHorizontal: spacing.lg, paddingBottom: spacing.sm }}>
          {error ? <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ fontFamily: fonts.semibold, fontSize: 14, color: c.text, textAlign: 'center' }}>{error}</Text> : null}
          <Button title={busy ? 'Saving...' : 'Save visit'} onPress={() => { void save(); }} disabled={busy || (changed && dirty)} />
        </View>
      </KeyboardAvoid>
      <DateSheet visible={sheet === 'arrive'} title="Arrive" value={arriveStart} zoneNote={zoneNote} use24={use24}
        onDone={(p) => { set(moveArrive(draft, origin, p, new Date())); setSheet(null); }} onCancel={() => setSheet(null)} />
      <DateSheet visible={sheet === 'leave'} title="Leave" value={leaveStart} zoneNote={zoneNote} use24={use24}
        onDone={(p) => { set({ leave: p }); setSheet(null); }} onClear={() => { set({ leave: null }); setSheet(null); }} onCancel={() => setSheet(null)} />
      {travellers(draft.who).map((w) => (
        <DateSheet key={w} visible={sheet === w} title={setOffTitle(w)} value={setOffStart(draft, origin, w, homeZone(w), new Date())}
          zoneNote={homeCity(w) ? translate('distance.setOffZone', { city: homeCity(w) }) : ''} use24={use24}
          onDone={(p) => { set(pickSetOff(draft, w, p, homeZone(w))); setSheet(null); }}
          clearTitle={translate('drawGuess.clear')} onClear={() => { set(pickSetOff(draft, w, null, homeZone(w))); setSheet(null); }} onCancel={() => setSheet(null)} />
      ))}
      <Sheet visible={sheet === 'zone'} title="Time zone" onClose={() => setSheet(null)}>
        <View accessibilityRole="radiogroup">
          {zoneList.map((z) => (
            <PressableScale key={z} onPress={() => { inZone({ tz: z, bothTz: z }); setSheet(null); }} accessibilityRole="radio" accessibilityLabel={placeFromTz(z)} accessibilityState={{ selected: z === draft.tz, checked: z === draft.tz }}
              style={{ minHeight: 48, justifyContent: 'center', borderRadius: radii.md, paddingHorizontal: spacing.md, backgroundColor: z === draft.tz ? c.glow : 'transparent' }}>
              <Text style={{ fontFamily: fonts.semibold, fontSize: 16, color: z === draft.tz ? c.link : c.text }}>{placeFromTz(z)}</Text>
            </PressableScale>
          ))}
        </View>
        <Button title="Close" variant="ghost" onPress={() => setSheet(null)} />
      </Sheet>
    </Screen>
  );
}
