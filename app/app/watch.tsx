// Movie night: a shared list plus a synced 3-2-1 so both press play on the same second.
import { useState } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';
import { KeyboardAvoid } from '../src/components/KeyboardAvoid';
import { useReducedMotion } from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';
import { useAuth, useMyCouple } from '../src/lib/AppProvider';
import { usePartnerOnline } from '../src/lib/phase2Hooks';
import { useWatchActions, useWatchCountdown, useWatchItems } from '../src/lib/togetherHooks';
import { CALL_NOTE_MAX, ringProgress, validWatchTitle, WATCH_TITLE_MAX, type WatchItem } from '../src/lib/together';
import { friendlyError } from '../src/lib/errors';
import { BackRow } from '../src/components/PlaceholderScreen';
import { Button, Caption, Card, PressableScale, Screen } from '../src/ui';
import { haptics } from '../src/theme/haptics';
import { useTheme } from '../src/theme/useTheme';
import { fonts, radii, spacing } from '../src/theme/tokens';

const R = 66;
const CIRC = 2 * Math.PI * R;

export default function Watch() {
  const { c } = useTheme();
  const reduce = useReducedMotion();
  const { session } = useAuth();
  const me = session?.user.id;
  const { data: pair } = useMyCouple();
  const name = pair?.partner?.display_name ?? 'Your person';
  const online = usePartnerOnline();
  const { items } = useWatchItems();
  const act = useWatchActions();
  const cd = useWatchCountdown((step) => { if (step === 0) haptics.letterOpen(); else haptics.heartSend(); });
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [tonightId, setTonightId] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const tonight = items.find((i) => i.id === (cd.active?.itemId ?? tonightId)) ?? items.find((i) => i.status === 'watching') ?? items.find((i) => i.status === 'queued') ?? null;
  const v = cd.view;
  const counting = !!v && v.phase !== 'done';
  const big = !v ? '3' : v.phase === 'play' ? 'Play' : String(v.n);
  const cta = counting ? (v!.phase === 'play' ? 'Enjoy' : 'Counting') : v ? 'Again' : 'Count us in';
  const who = (i: WatchItem) => (i.added_by === me ? 'you' : name);
  const canStart = !!tonight && online && !counting;

  const run = async (fn: () => Promise<unknown>, ok?: () => void) => {
    setErr(null);
    try { await fn(); ok?.(); } catch (e) { haptics.gentleFailure(); setErr(friendlyError(e)); }
  };
  const field = { minHeight: 48, borderRadius: radii.input, borderWidth: 1.5, borderColor: c.border, backgroundColor: c.surface, color: c.text, fontFamily: fonts.medium, fontSize: 16, paddingHorizontal: 14 } as const;
  const small = (label: string, onPress: () => void, a11y: string) => (
    <PressableScale onPress={onPress} accessibilityLabel={a11y} style={{ minHeight: 44, paddingHorizontal: 12, justifyContent: 'center' }}>
      <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: c.link }}>{label}</Text>
    </PressableScale>
  );

  return (
    <Screen style={{ padding: 0 }}>
      <KeyboardAvoid behavior="padding" style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xxl }} keyboardShouldPersistTaps="handled">
        <BackRow />
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginBottom: spacing.md }}>
          <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 30, color: c.text }}>Movie night</Text>
          {online ? (
            <View accessible accessibilityLabel={`${name} is here`} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: c.mintTint, borderRadius: 999, paddingHorizontal: 12, minHeight: 32 }}>
              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c.onMint }} />
              <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: c.onMint }}>{`${name} is here`}</Text>
            </View>
          ) : null}
        </View>

        <Card style={{ gap: spacing.md, alignItems: 'center' }}>
          <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: fonts.display, fontSize: 22, color: c.text, alignSelf: 'flex-start' }}>Movie night</Text>
          <Text style={{ fontFamily: fonts.medium, fontSize: 14, color: c.textMuted, alignSelf: 'flex-start' }}>Open your film on any app, pause at the start.</Text>
          <View accessible accessibilityRole="timer" accessibilityLiveRegion="polite" accessibilityLabel={counting ? (v!.phase === 'play' ? 'Press play now' : `${v!.n}`) : 'Countdown not started'}
            style={{ width: 160, height: 160, alignItems: 'center', justifyContent: 'center' }}>
            {!reduce ? (
              <Svg width={160} height={160} style={{ position: 'absolute' }} importantForAccessibility="no-hide-descendants">
                <Circle cx={80} cy={80} r={R} stroke={c.border} strokeWidth={10} fill="none" />
                <Circle cx={80} cy={80} r={R} stroke={c.primary} strokeWidth={10} fill="none" strokeLinecap="round" rotation={-90} origin="80, 80"
                  strokeDasharray={`${CIRC}`} strokeDashoffset={CIRC * (1 - (v ? ringProgress(v) : 1))} />
              </Svg>
            ) : null}
            <Text style={{ fontFamily: fonts.number, fontSize: big === 'Play' ? 40 : 64, color: c.text }}>{big}</Text>
          </View>
          <Text style={{ fontFamily: fonts.semibold, fontSize: 14, color: c.textMuted, textAlign: 'center' }}>
            {tonight ? `Tonight: ${tonight.title}` : 'Add something below to pick a film.'}
          </Text>
          {!online ? <Text style={{ fontFamily: fonts.medium, fontSize: 15, color: c.text, textAlign: 'center' }}>{`${name} needs to be here for the countdown.`}</Text> : null}
          <View style={{ alignSelf: 'stretch' }}>
            <Button title={cta} disabled={!canStart || act.busy} onPress={() => void run(() => cd.start(tonight!.id))} />
          </View>
        </Card>

        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginTop: spacing.lg, marginBottom: spacing.sm }}>
          <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 22, color: c.text }}>On your list</Text>
        </View>
        <Card style={{ gap: spacing.sm }}>
          <TextInput value={title} onChangeText={setTitle} maxLength={WATCH_TITLE_MAX} placeholder="A film or series" placeholderTextColor={c.textMuted} accessibilityLabel="Title to add" style={field} />
          <TextInput value={note} onChangeText={setNote} maxLength={CALL_NOTE_MAX} placeholder="A note (optional)" placeholderTextColor={c.textMuted} accessibilityLabel="Note, optional" style={field} />
          <Button title="Add" variant="ghost" disabled={!validWatchTitle(title) || act.busy}
            onPress={() => void run(() => act.add(title, note.trim() || null), () => { setTitle(''); setNote(''); haptics.vibeSent(); })} />
        </Card>
        {items.length === 0 ? <Caption style={{ marginTop: spacing.md }}>Nothing yet. Add the first one.</Caption> : null}
        {items.map((i) => (
          <Card key={i.id} style={{ gap: 2 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
              <Text style={{ flex: 1, fontFamily: fonts.bold, fontSize: 16, color: c.text }}>{i.title}</Text>
              {tonight?.id === i.id ? <Text style={{ fontFamily: fonts.bold, fontSize: 12, color: c.onButter, backgroundColor: c.butterTint, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, overflow: 'hidden' }}>tonight</Text> : null}
              {i.status === 'watched' ? <Text style={{ fontFamily: fonts.bold, fontSize: 12, color: c.onMint, backgroundColor: c.mintTint, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, overflow: 'hidden' }}>watched</Text> : null}
            </View>
            <Text style={{ fontFamily: fonts.hand, fontSize: 17, color: c.textMuted }}>{`Added by ${who(i)}${i.note ? ` · ${i.note}` : ''}`}</Text>
            <View style={{ flexDirection: 'row', marginLeft: -12 }}>
              {i.status !== 'watched' && tonight?.id !== i.id ? small('Tonight', () => setTonightId(i.id), `Pick ${i.title} for tonight`) : null}
              {i.status === 'watched'
                ? small('Back on the list', () => void run(() => act.update(i.id, { status: 'queued' })), `Put ${i.title} back on the list`)
                : small('Watched', () => void run(() => act.update(i.id, { status: 'watched' })), `Mark ${i.title} as watched`)}
              {small('Remove', () => void run(() => act.remove(i.id)), `Remove ${i.title}`)}
            </View>
          </Card>
        ))}
        {err ? <Text accessibilityRole="alert" style={{ fontFamily: fonts.semibold, fontSize: 14, color: c.warning, marginTop: spacing.sm }}>{err}</Text> : null}
      </ScrollView>
      </KeyboardAvoid>
    </Screen>
  );
}
