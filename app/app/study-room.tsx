// Study room (Phase 1): focus side by side. One timer per person; joining takes the partner's end time so both rings match.
// 25 minutes is free; other lengths and the weekly total are Farbeat Pro (server-gated in start_focus / focus_week_together).
import { useEffect, useRef, useState } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';
import { SwitchRow } from '../src/components/SwitchRow';
import Svg, { Circle } from 'react-native-svg';
import { useMyCouple } from '../src/lib/AppProvider';
import { useMochiColours } from '../src/lib/mochiColours';
import { clock, FOCUS_FREE_MINUTES, FOCUS_LENGTHS, formatMinutes, useFocus, useFocusActions, useFocusWeek } from '../src/lib/phase1';
import { friendlyError } from '../src/lib/errors';
import { useProGate } from '../src/components/ProMomentSheet';
import { KeyboardAvoid } from '../src/components/KeyboardAvoid';
import { BackRow } from '../src/components/PlaceholderScreen';
import { Mochi } from '../src/components/Mochi';
import { Body, Button, Card, H1, PressableScale, Screen, StickerTile, TileText } from '../src/ui';
import { haptics } from '../src/theme/haptics';
import { useTheme } from '../src/theme/useTheme';
import { fonts, radii, spacing } from '../src/theme/tokens';

const R = 104;
const CIRC = 2 * Math.PI * R;
const TASK_MAX = 60;

export default function StudyRoom() {
  const { c } = useTheme();
  const { data: pair } = useMyCouple();
  const name = pair?.partner?.display_name ?? 'your person';
  const pro = useProGate();
  const { mine, theirs, now } = useFocus();
  const { me: myColour, meWear } = useMochiColours(); // QA-P2-368: the start page Mochi is you, so it takes your colour
  const act = useFocusActions();
  const week = useFocusWeek();
  const [minutes, setMinutes] = useState<number>(FOCUS_FREE_MINUTES);
  const [task, setTask] = useState('');
  const [notify, setNotify] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [finished, setFinished] = useState<number | null>(null);
  const wasRunning = useRef<string | null>(null);
  const endsAt = useRef(0);

  // The ring reaching zero: a soft haptic and a "done" line (the server row simply runs out, nothing to write).
  // Ending early also clears `mine`, so only a session that reached its end time counts as done.
  useEffect(() => {
    if (mine) { wasRunning.current = mine.id; endsAt.current = Date.parse(mine.ends_at); setFinished(null); return; }
    if (wasRunning.current) {
      wasRunning.current = null;
      if (Date.now() >= endsAt.current - 2_000) { haptics.letterOpen(); setFinished(Date.now()); }
    }
  }, [mine]);

  const pick = (m: number) => {
    haptics.select();
    if (m !== FOCUS_FREE_MINUTES && !pro.pro) { pro.show('focus_length'); return; }
    setMinutes(m);
  };
  const run = async (fn: () => Promise<unknown>) => {
    setErr(null);
    try { await fn(); haptics.vibeSent(); } catch (e) { if (pro.handleError(e)) return; haptics.gentleFailure(); setErr(friendlyError(e)); }
  };
  const taskOrNull = () => task.trim().slice(0, TASK_MAX) || null;

  if (mine) {
    const total = mine.minutes * 60_000;
    // Clamp: a phone clock a few seconds behind the server would otherwise show 50:03 of 50.
    const left = Math.min(total, Date.parse(mine.ends_at) - now);
    const frac = Math.min(1, Math.max(0, left / total));
    const together = !!theirs && theirs.ends_at === mine.ends_at;
    return (
      <Screen>
        <BackRow />
        <H1>{theirs ? 'Focusing together' : 'Focusing'}</H1>
        {theirs ? pill(together ? `${name} is here with you` : `${name} is focusing too`, true) : pill(`${name} isn’t here yet`)}
        <View accessible accessibilityRole="timer" accessibilityLabel={`${clock(left)} left of ${mine.minutes} minutes`} style={{ alignSelf: 'center', marginTop: spacing.lg, width: R * 2 + 28, height: R * 2 + 28, alignItems: 'center', justifyContent: 'center' }}>
          <Svg width={R * 2 + 28} height={R * 2 + 28} style={{ position: 'absolute' }}>
            <Circle cx={R + 14} cy={R + 14} r={R} stroke={c.border} strokeWidth={14} fill="none" />
            <Circle cx={R + 14} cy={R + 14} r={R} stroke={c.primary} strokeWidth={14} fill="none" strokeLinecap="round"
              strokeDasharray={`${CIRC} ${CIRC}`} strokeDashoffset={CIRC * (1 - frac)} transform={`rotate(-90 ${R + 14} ${R + 14})`} />
          </Svg>
          <Text style={{ fontFamily: fonts.display, fontSize: 52, color: c.text, fontVariant: ['tabular-nums'] }}>{clock(left)}</Text>
          <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: c.textMuted }}>{`left of ${mine.minutes} min`}</Text>
        </View>
        <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.lg }}>
          {person('blush', 'You', mine.task)}
          {theirs ? person('lavender', name, theirs.task, true) : null}
        </View>
        {week != null && week > 0 ? (
          <Card style={{ marginTop: spacing.md, backgroundColor: c.butterTint }}>
            <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: c.text }}>{`This week you focused together for ${formatMinutes(week)}`}</Text>
          </Card>
        ) : null}
        {err ? <Text accessibilityRole="alert" style={{ marginTop: spacing.sm, fontFamily: fonts.semibold, fontSize: 14, color: c.warning }}>{err}</Text> : null}
        <View style={{ marginTop: spacing.lg, marginBottom: spacing.xl }}>
          <Button title="End early" variant="ghost" onPress={() => void run(() => act.end(mine.id))} disabled={act.busy} />
        </View>
        {pro.sheet}
      </Screen>
    );
  }

  return (
    <Screen>
      <BackRow />
      <KeyboardAvoid behavior="padding" style={{ flex: 1 }}>
        <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} style={{ marginHorizontal: -spacing.lg }} contentContainerStyle={{ flexGrow: 1, paddingHorizontal: spacing.lg }}>
          <H1>Study room</H1>
          <Body muted>{`Focus side by side. ${name} sees you are here and can join.`}</Body>
          {finished && Date.now() - finished < 10 * 60_000 ? <Body style={{ marginTop: spacing.sm }}>Done. Nice work.</Body> : null}

          {theirs ? (
            <StickerTile pastel="mint" style={{ marginTop: spacing.md, padding: spacing.md, gap: 6 }}>
              <TileText style={{ fontFamily: fonts.bold, fontSize: 16 }}>{`${name} is focusing. ${Math.min(theirs.minutes, Math.max(1, Math.ceil((Date.parse(theirs.ends_at) - now) / 60_000)))} min left`}</TileText>
              {theirs.task ? <TileText style={{ fontFamily: fonts.hand, fontSize: 22, lineHeight: 24 }}>{theirs.task}</TileText> : null}
              <View style={{ marginTop: 4 }}>
                <Button title={`Join ${name}`} onPress={() => void run(() => act.join(theirs.id, taskOrNull()))} disabled={act.busy} />
              </View>
            </StickerTile>
          ) : null}

          <Text style={{ marginTop: spacing.md, fontFamily: fonts.bold, fontSize: 16, color: c.text }}>How long?</Text>
          <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs }} accessibilityRole="radiogroup">
            {FOCUS_LENGTHS.map((m) => {
              const on = minutes === m;
              return (
                <PressableScale key={m} onPress={() => pick(m)} accessibilityRole="radio" accessibilityState={{ selected: on }}
                  accessibilityLabel={`${m} minutes${m !== FOCUS_FREE_MINUTES && !pro.pro ? ', Farbeat Pro' : ''}`} containerStyle={{ flex: 1 }}
                  style={{ minHeight: 44, borderRadius: radii.chip, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? c.glow : c.surface, borderWidth: 2, borderColor: on ? c.primary : c.border }}>
                  <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: on ? c.link : c.text }}>{`${m} min`}</Text>
                </PressableScale>
              );
            })}
          </View>
          {!pro.pro ? <Body muted style={{ marginTop: spacing.xs }}>25 minutes is free. 50 and 90 come with Farbeat Pro.</Body> : null}

          <Text style={{ marginTop: spacing.md, fontFamily: fonts.bold, fontSize: 16, color: c.text }}>What are you working on? (optional)</Text>
          <TextInput value={task} onChangeText={(t) => setTask(t.slice(0, TASK_MAX))} placeholder="Thesis, chapter 3" placeholderTextColor={c.textMuted} maxLength={TASK_MAX} accessibilityLabel="What you are working on"
            style={{ marginTop: spacing.xs, minHeight: 52, borderRadius: radii.input, borderWidth: 1.5, borderColor: c.border, backgroundColor: c.surface, color: c.text, fontFamily: fonts.medium, fontSize: 16, paddingHorizontal: 14 }} />
          <Body muted style={{ marginTop: 4 }}>{`${name} sees this.`}</Body>

          {!theirs ? (
            <SwitchRow label={`Tell ${name} I started`} hint="A quiet notification, never while they sleep" value={notify} onChange={setNotify}
              style={{ marginTop: spacing.md, gap: spacing.sm, padding: 14, borderRadius: radii.card, backgroundColor: c.surface, borderWidth: 1.5, borderColor: c.border }}>
              <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.text }}>{`Tell ${name} I started`}</Text>
              <Text style={{ fontFamily: fonts.semibold, fontSize: 13, color: c.textMuted }}>A quiet notification, never while they sleep</Text>
            </SwitchRow>
          ) : null}

          {!theirs ? <View style={{ alignItems: 'center', marginTop: spacing.md }}><Mochi size={96} color={myColour} wear={meWear} still /></View> : null}
          {err ? <Text accessibilityRole="alert" style={{ marginTop: spacing.sm, fontFamily: fonts.semibold, fontSize: 14, color: c.warning }}>{err}</Text> : null}
          <View style={{ marginTop: spacing.md, marginBottom: spacing.xl }}>
            <Button title={`Start ${minutes} minutes`} variant={theirs ? 'ghost' : 'primary'} onPress={() => void run(() => act.start(minutes, taskOrNull(), notify))} disabled={act.busy} />
          </View>
        </ScrollView>
      </KeyboardAvoid>
      {pro.sheet}
    </Screen>
  );

  function pill(text: string, on = false) {
    return (
      <View accessible accessibilityLabel={text} style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: on ? c.mintTint : c.surfaceAlt, borderRadius: 999, paddingHorizontal: 12, minHeight: 32 }}>
        <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: on ? c.onMint : c.textMuted }} />
        <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: on ? c.onMint : c.textMuted }}>{text}</Text>
      </View>
    );
  }
  function person(pastel: 'blush' | 'lavender', who: string, t: string | null, hand = false) {
    return (
      <StickerTile pastel={pastel} style={{ flex: 1, padding: 14, minHeight: 112, gap: 6 }}>
        <TileText style={{ fontFamily: fonts.bold, fontSize: 15 }}>{who}</TileText>
        {t ? <TileText style={hand ? { fontFamily: fonts.hand, fontSize: 22, lineHeight: 24 } : { fontFamily: fonts.semibold, fontSize: 13 }}>{t}</TileText>
          : <TileText style={{ fontFamily: fonts.semibold, fontSize: 13 }}>Focusing</TileText>}
      </StickerTile>
    );
  }
}
