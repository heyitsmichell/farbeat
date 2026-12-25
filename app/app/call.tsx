// "Good time to call": overlap bars, best window on both clocks, ask for a time, answer the partner's ask.
import { useMemo, useState } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';
import { KeyboardAvoid } from '../src/components/KeyboardAvoid';
import { useAuth, useMyCouple } from '../src/lib/AppProvider';
import { useMyProfile } from '../src/lib/phase2Hooks';
import { useCallActions, useCallProposals, useTick } from '../src/lib/togetherHooks';
import { axisLabels, callHeadline, callWindow, rangeLabel } from '../src/lib/callWindow';
import { CALL_NOTE_MAX, dayLabel, instantAt, slotLabel, suggestSlots, trimNote, windowInBothZones, type CallProposal } from '../src/lib/together';
import { friendlyError } from '../src/lib/errors';
import { CallBars } from '../src/components/CallBars';
import { BackRow } from '../src/components/PlaceholderScreen';
import { Body, Button, Caption, Card, Hand, PressableScale, Screen } from '../src/ui';
import { haptics } from '../src/theme/haptics';
import { useUses24h } from '../src/lib/clockFormat';
import { useTheme } from '../src/theme/useTheme';
import { fonts, radii, spacing } from '../src/theme/tokens';

const HOURS = Array.from({ length: 24 }, (_, h) => h);
const MINUTES = [0, 15, 30, 45];
const hourLabel = (h: number, use24: boolean) => (use24 ? String(h).padStart(2, '0') : `${h % 12 || 12} ${h < 12 ? 'am' : 'pm'}`);

export default function Call() {
  const { c } = useTheme();
  const use24 = useUses24h();
  const { session } = useAuth();
  const userId = session?.user.id;
  const { data: pair } = useMyCouple();
  const { data: me } = useMyProfile();
  const { board } = useCallProposals();
  const act = useCallActions();
  const nowMs = useTick(60_000);
  const now = useMemo(() => new Date(nowMs), [nowMs]);
  const partner = pair?.partner;
  const name = partner?.display_name ?? 'Your person';
  const myTz = me?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  const theirTz = partner?.timezone ?? 'UTC';
  const w = useMemo(() => callWindow(now, { tz: myTz, sleepStart: me?.sleep_start, sleepEnd: me?.sleep_end }, { tz: theirTz, sleepStart: partner?.sleep_start, sleepEnd: partner?.sleep_end }), [now, myTz, theirTz, me?.sleep_start, me?.sleep_end, partner?.sleep_start, partner?.sleep_end]);
  const slots = useMemo(() => suggestSlots(now, w, myTz, theirTz, 4, use24), [now, w, myTz, theirTz, use24]);
  const both = useMemo(() => windowInBothZones(now, w, myTz, theirTz, use24), [now, w, myTz, theirTz, use24]);

  const [picked, setPicked] = useState<Date | null>(null);
  const [custom, setCustom] = useState(false);
  const [day, setDay] = useState(0);
  const [hour, setHour] = useState(20);
  const [minute, setMinute] = useState(0);
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string | null>(null);

  const chosen = custom ? instantAt(now, myTz, hour * 60 + minute, day) : (picked ?? slots[0]?.at ?? null);
  const chosenLabel = chosen ? slotLabel(now, chosen, myTz, use24) : '';
  const weekday = new Intl.DateTimeFormat('en-US', { timeZone: myTz, weekday: 'long' }).format(now);
  const days = Array.from({ length: 7 }, (_, i) => ({ i, label: dayLabel(now, instantAt(now, myTz, 720, i), myTz) }));

  const run = async (fn: () => Promise<unknown>, ok?: () => void) => {
    setErr(null);
    try { await fn(); haptics.vibeSent(); ok?.(); } catch (e) { haptics.gentleFailure(); setErr(friendlyError(e)); }
  };
  const when = (p: CallProposal) => slotLabel(now, new Date(p.at), myTz, use24);

  const field = { minHeight: 48, borderRadius: radii.input, borderWidth: 1.5, borderColor: c.border, backgroundColor: c.surface, color: c.text, fontFamily: fonts.medium, fontSize: 16, paddingHorizontal: 14 } as const;
  const pill = (label: string, on: boolean, onPress: () => void, a11y?: string) => (
    <PressableScale key={label} onPress={() => { haptics.select(); onPress(); }} accessibilityLabel={a11y ?? label} accessibilityRole="radio" accessibilityState={{ selected: on }}
      style={{ minHeight: 44, minWidth: 44, paddingHorizontal: 16, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? c.glow : c.surface, borderWidth: 2, borderColor: on ? c.primary : c.border }}>
      <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: on ? c.link : c.text }}>{label}</Text>
    </PressableScale>
  );

  return (
    <Screen style={{ padding: 0 }}>
      <KeyboardAvoid behavior="padding" style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xxl }} keyboardShouldPersistTaps="handled">
        <BackRow />
        <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 30, color: c.text, marginBottom: spacing.md }}>Good time to call</Text>

        {board.incoming ? (
          <Card style={{ gap: spacing.sm, borderWidth: 2, borderColor: c.primary }}>
            <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: c.text }}>{`${name} asked for ${when(board.incoming)} yours`}</Text>
            {board.incoming.note ? <Hand style={{ fontSize: 24 }}>{board.incoming.note}</Hand> : null}
            <View style={{ flexDirection: 'row', gap: spacing.sm }}>
              <View style={{ flex: 1 }}><Button title="I’ll be there" disabled={act.busy} onPress={() => void run(() => act.respond(board.incoming!.id, 'accepted'))} /></View>
              <View style={{ flex: 1 }}><Button title="Another time" variant="ghost" disabled={act.busy} onPress={() => void run(() => act.respond(board.incoming!.id, 'declined'))} /></View>
            </View>
          </Card>
        ) : null}

        {board.accepted ? (
          <Card style={{ gap: spacing.xs }}>
            <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: c.text }}>{`Call with ${name}: ${when(board.accepted)} yours`}</Text>
            <Caption>{`${slotLabel(now, new Date(board.accepted.at), theirTz, use24)} for ${name}`}</Caption>
            {board.accepted.proposer_id === userId ? <Button title="Cancel the call" variant="ghost" disabled={act.busy} onPress={() => void run(() => act.cancel(board.accepted!.id))} /> : null}
          </Card>
        ) : null}

        <Card style={{ gap: spacing.md }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <Text style={{ fontFamily: fonts.bold, fontSize: 18, color: c.text }}>{weekday}</Text>
            <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: c.textMuted }}>When you’re both awake</Text>
          </View>
          <CallBars w={w} tall />
          <View importantForAccessibility="no-hide-descendants" style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            {axisLabels(use24).map((t, i) => <Text key={i} style={{ fontFamily: fonts.medium, fontSize: 12, color: c.textMuted }}>{t}</Text>)}
          </View>
          <View style={{ flexDirection: 'row', gap: spacing.lg }}>
            {[['You', c.fillSky], [name, c.fillBlush], ['Both', c.primary]].map(([l, col]) => (
              <View key={l} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: col }} />
                <Text style={{ fontFamily: fonts.semibold, fontSize: 13, color: c.text }}>{l}</Text>
              </View>
            ))}
          </View>
          <Text style={{ fontFamily: fonts.medium, fontSize: 15, lineHeight: 22, color: c.text }}>
            {both ? `Best window: ${both.mine} yours, which is ${both.theirs} for ${name}.` : callHeadline(w, use24)}
          </Text>
          {w.shared.length > 1 ? <Caption>{`Also: ${w.shared.filter((r) => r !== w.best).map((r) => rangeLabel(r, use24)).join(', ')} yours`}</Caption> : null}
        </Card>

        {board.mine ? (
          <Card style={{ gap: spacing.sm }}>
            <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: c.text }}>{`You asked ${name} for ${when(board.mine)}`}</Text>
            {board.mine.note ? <Caption>{board.mine.note}</Caption> : null}
            <Caption>Waiting for an answer.</Caption>
            <Button title="Cancel the ask" variant="ghost" disabled={act.busy} onPress={() => void run(() => act.cancel(board.mine!.id))} />
          </Card>
        ) : (
          <Card style={{ gap: spacing.sm }}>
            <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 22, color: c.text }}>{`Ask ${name} for a call`}</Text>
            {slots.length === 0 && !custom ? <Body muted>No shared awake time left today. Pick another time.</Body> : null}
            <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
              {slots.map((s) => pill(s.label, !custom && chosen?.getTime() === s.at.getTime(), () => { setCustom(false); setPicked(s.at); }, `${s.label} yours, ${s.partnerLabel} for ${name}`))}
              {pill('Pick another time', custom, () => setCustom(true))}
            </View>
            {custom ? (
              <View style={{ gap: spacing.sm }}>
                <Caption>Day</Caption>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.sm }}>{days.map((d) => pill(d.label, day === d.i, () => setDay(d.i)))}</ScrollView>
                <Caption>Hour</Caption>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.sm }}>{HOURS.map((h) => pill(hourLabel(h, use24), hour === h, () => setHour(h)))}</ScrollView>
                <Caption>Minute</Caption>
                <View style={{ flexDirection: 'row', gap: spacing.sm }}>{MINUTES.map((m) => pill(`:${String(m).padStart(2, '0')}`, minute === m, () => setMinute(m)))}</View>
                {chosen ? <Caption>{`That is ${slotLabel(now, chosen, theirTz, use24)} for ${name}.`}</Caption> : null}
              </View>
            ) : null}
            <Caption>A note (optional)</Caption>
            <TextInput value={note} onChangeText={setNote} maxLength={CALL_NOTE_MAX} placeholder="pancakes on the phone?" placeholderTextColor={c.textMuted} accessibilityLabel="A note, optional" style={field} />
            {chosen ? (
              <Button title={`Ask for ${chosenLabel}`} disabled={act.busy || chosen.getTime() <= Date.now()}
                onPress={() => void run(() => act.propose(chosen, trimNote(note)), () => { setNote(''); setCustom(false); setPicked(null); })} />
            ) : null}
          </Card>
        )}
        {err ? <Text accessibilityRole="alert" style={{ fontFamily: fonts.semibold, fontSize: 14, color: c.warning, marginTop: spacing.sm }}>{err}</Text> : null}
      </ScrollView>
      </KeyboardAvoid>
    </Screen>
  );
}
