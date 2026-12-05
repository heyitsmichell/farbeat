// Guess my answer: ask a question with a secret answer, or guess the one your partner asked. No scores, no streaks.
import { useEffect, useMemo, useState } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';
import { KeyboardAvoid } from '../src/components/KeyboardAvoid';
import { useRouter } from 'expo-router';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { useAuth, useMyCouple } from '../src/lib/AppProvider';
import { MAX_OPTION, MAX_QUESTION, cleanCustom, roundLine, roundStatus, shuffle, type GameQuestion, type GameRound } from '../src/lib/moments4b';
import { useGameActions, useGameQuestions, useGameRounds } from '../src/lib/moments4bHooks';
import { friendlyError } from '../src/lib/errors';
import { useProGate } from '../src/components/ProMomentSheet';
import { BackIcon } from '../src/components/icons';
import { Body, Button, Caption, Card, Chip, H1, Hand, IconButton, LoadingSkeleton, PressableScale, Screen } from '../src/ui';
import { useTheme } from '../src/theme/useTheme';
import { fonts, radii, spacing } from '../src/theme/tokens';
import { haptics } from '../src/theme/haptics';
import { OFFLINE_TEXT, offlineNoData } from '../src/lib/queryState';

function Options({ options, value, onChange, disabled }: { options: string[]; value: number | null; onChange: (i: number) => void; disabled?: boolean }) {
  const { c } = useTheme();
  return (
    <View accessibilityRole="radiogroup" style={{ gap: spacing.sm, marginVertical: spacing.sm }}>
      {options.map((o, i) => (
        <PressableScale key={i} disabled={disabled} onPress={() => { haptics.select(); onChange(i); }} accessibilityLabel={o} accessibilityRole="radio" accessibilityState={{ selected: value === i }}
          style={{ minHeight: 48, borderRadius: radii.input, borderWidth: value === i ? 2.5 : 1.5, borderColor: value === i ? c.primary : c.border, backgroundColor: value === i ? c.glow : c.surface, paddingHorizontal: 14, paddingVertical: 10, justifyContent: 'center' }}>
          <Text style={{ fontFamily: fonts.semibold, fontSize: 16, color: c.text }}>{o}</Text>
        </PressableScale>
      ))}
    </View>
  );
}

/** Card that flips in (rotateY), or simply fades under reduced motion. */
function Flip({ children }: { children: React.ReactNode }) {
  const reduce = useReducedMotion();
  const p = useSharedValue(0);
  useEffect(() => { p.value = withTiming(1, { duration: reduce ? 250 : 520 }); }, [p, reduce]);
  const style = useAnimatedStyle(() => (reduce ? { opacity: p.value } : { opacity: p.value < 0.5 ? p.value * 2 : 1, transform: [{ perspective: 700 }, { rotateY: `${(1 - p.value) * 90}deg` }] }));
  return <Animated.View style={style}>{children}</Animated.View>;
}

function Question({ text }: { text: string }) {
  const { c } = useTheme();
  return <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 22, lineHeight: 29, color: c.text }}>{text}</Text>;
}

export default function Guess() {
  const { c } = useTheme();
  const router = useRouter();
  const { session } = useAuth();
  const { data: pair } = useMyCouple();
  const me = session?.user.id ?? '';
  const partner = pair?.partner?.display_name ?? 'Your person';
  const { rounds, mine, theirs, isLoading } = useGameRounds();
  const questions = useGameQuestions();
  const act = useGameActions();
  const gate = useProGate();
  const [err, setErr] = useState<string | null>(null);

  // answering their round
  const [guessPick, setGuessPick] = useState<number | null>(null);
  const [result, setResult] = useState<{ round: GameRound; correct: boolean; askerChoice: number } | null>(null);
  // asking
  const [mode, setMode] = useState<'pick' | 'own'>('pick');
  const [seed, setSeed] = useState(() => Date.now() % 100000);
  const [skip, setSkip] = useState(0);
  const [secret, setSecret] = useState<number | null>(null);
  const [ownQ, setOwnQ] = useState('');
  const [ownOpts, setOwnOpts] = useState(['', '']);
  const [ownSecret, setOwnSecret] = useState<number | null>(null);
  const [cancelAsk, setCancelAsk] = useState(false);

  const deck = useMemo(() => shuffle<GameQuestion>(questions.data ?? [], seed), [questions.data, seed]);
  const q = deck.length ? deck[skip % deck.length] : null;
  useEffect(() => { setSecret(null); }, [q?.id]);

  const submit = async () => {
    if (!theirs || guessPick === null) return;
    setErr(null);
    try {
      const r = await act.guess(theirs.id, guessPick);
      haptics.promptReveal();
      setResult({ round: { ...theirs, guess_choice: guessPick }, correct: r.correct, askerChoice: r.asker_choice });
      setGuessPick(null);
    } catch (e) { setErr(friendlyError(e)); }
  };
  const sendPicked = async () => {
    if (!q || secret === null) return;
    setErr(null);
    try { await act.start({ questionId: q.id, choice: secret }); haptics.vibeSent(); setSecret(null); } catch (e) { setErr(friendlyError(e)); }
  };
  const cleaned = cleanCustom(ownQ, ownOpts);
  // The secret index refers to the typed slot; remap if blanks were dropped.
  const ownChoice = (() => {
    if (ownSecret === null || !ownOpts[ownSecret]?.trim()) return null;
    return ownOpts.slice(0, ownSecret).filter((x) => x.trim()).length;
  })();
  const sendOwn = async () => {
    if (!cleaned.ok || ownChoice === null) return;
    setErr(null);
    try {
      await act.start({ custom: cleaned.question, options: cleaned.options, choice: ownChoice });
      haptics.vibeSent(); setOwnQ(''); setOwnOpts(['', '']); setOwnSecret(null);
    } catch (e) { if (!gate.handleError(e)) setErr(friendlyError(e)); }
  };
  const cancel = async () => {
    if (!mine) return;
    try { await act.cancel(mine.id); setCancelAsk(false); } catch (e) { setErr(friendlyError(e)); }
  };

  const field = { minHeight: 48, borderRadius: radii.input, borderWidth: 1.5, borderColor: c.border, backgroundColor: c.surface, color: c.text, fontFamily: fonts.medium, fontSize: 16, paddingHorizontal: 14 } as const;
  const past = rounds.filter((r) => { const s = roundStatus(r, me); return s !== 'waiting' && s !== 'incoming'; });

  return (
    <Screen style={{ padding: 0 }}>
      <KeyboardAvoid behavior="padding" style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xxl }} keyboardShouldPersistTaps="handled">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginBottom: spacing.sm }}>
          <IconButton icon={BackIcon} label="Back" role="link" onPress={() => router.back()} />
          <H1 style={{ marginBottom: 0 }}>Guess my answer</H1>
        </View>

        {isLoading ? <LoadingSkeleton rows={2} /> : null}

        {result ? (
          <Flip>
            <Card style={{ backgroundColor: result.correct ? c.mintTint : c.blushTint }}>
              <Caption>{`${partner} asked`}</Caption>
              <Question text={result.round.question} />
              <View accessibilityLiveRegion="polite" style={{ marginTop: spacing.md }}>
                <Hand>{result.correct ? 'You knew it' : 'Not quite'}</Hand>
                {!result.correct ? <Caption>{`You guessed “${result.round.options[result.round.guess_choice ?? 0] ?? ''}”. ${partner}’s answer was “${result.round.options[result.askerChoice] ?? 'something else'}”.`}</Caption> : null}
              </View>
              <Button title="Done" variant="ghost" onPress={() => setResult(null)} />
            </Card>
          </Flip>
        ) : theirs ? (
          <Card>
            <Caption>{`${partner} asked you something`}</Caption>
            <Question text={theirs.question} />
            <Body muted>{`Which one did ${partner} pick?`}</Body>
            <Options options={theirs.options} value={guessPick} onChange={setGuessPick} />
            <Button title="This one" onPress={() => void submit()} disabled={guessPick === null || act.busy} />
          </Card>
        ) : null}

        {mine ? (
          <Card quiet>
            <Caption>You asked</Caption>
            <Question text={mine.question} />
            {mine.asker_choice !== null && mine.options[mine.asker_choice] ? <Body muted>{`Your answer: ${mine.options[mine.asker_choice]}`}</Body> : null}
            <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.link, marginTop: spacing.sm }}>{`Waiting for ${partner} to guess`}</Text>
            {cancelAsk ? (
              <>
                <Body>Put this question away? They will not see it.</Body>
                <Button title="Put it away" onPress={() => void cancel()} disabled={act.busy} />
                <Button title="Keep it" variant="ghost" onPress={() => setCancelAsk(false)} />
              </>
            ) : <Button title="Cancel this question" variant="ghost" onPress={() => setCancelAsk(true)} />}
          </Card>
        ) : (
          <Card>
            <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 20, color: c.text, marginBottom: spacing.sm }}>Ask something</Text>
            <View style={{ flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.sm }}>
              <Chip label="Pick one" tint="butter" selected={mode === 'pick'} onPress={() => setMode('pick')} />
              <Chip label={gate.pro ? 'Write your own' : 'Write your own · Pro'} tint="lavender" selected={mode === 'own'} onPress={() => { if (gate.check('guess_custom')) setMode('own'); }} />
            </View>
            {mode === 'pick' ? (
              questions.isLoading ? <LoadingSkeleton rows={1} /> : q ? (
                <>
                  <Question text={q.body} />
                  <Body muted>Choose your answer. Only you can see it.</Body>
                  <Options options={q.options} value={secret} onChange={setSecret} />
                  <Button title={`Ask ${partner}`} onPress={() => void sendPicked()} disabled={secret === null || act.busy} />
                  <Button title="Another one" variant="ghost" onPress={() => { setSkip((n) => n + 1); if (skip + 1 >= deck.length) { setSeed((s) => s + 1); setSkip(0); } }} />
                </>
              ) : <Body muted>{offlineNoData(questions) ? OFFLINE_TEXT : 'No questions to pick from right now. You can write your own.'}</Body>
            ) : (
              <>
                <TextInput value={ownQ} onChangeText={setOwnQ} maxLength={MAX_QUESTION} multiline placeholder="Your question" placeholderTextColor={c.textMuted} accessibilityLabel="Your question" style={[field, { paddingVertical: 10 }]} />
                <Caption style={{ textAlign: 'right' }}>{`${ownQ.length}/${MAX_QUESTION}`}</Caption>
                {ownOpts.map((o, i) => (
                  <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.xs }}>
                    <PressableScale onPress={() => { haptics.select(); setOwnSecret(i); }} accessibilityLabel={`Mark answer ${i + 1} as mine`} accessibilityRole="radio" accessibilityState={{ selected: ownSecret === i }}
                      style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
                      <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: ownSecret === i ? c.primary : c.textMuted, alignItems: 'center', justifyContent: 'center' }}>
                        {ownSecret === i ? <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: c.primary }} /> : null}
                      </View>
                    </PressableScale>
                    <TextInput value={o} onChangeText={(t) => setOwnOpts((p) => p.map((x, j) => (j === i ? t : x)))} maxLength={MAX_OPTION} placeholder={`Answer ${i + 1}`} placeholderTextColor={c.textMuted} accessibilityLabel={`Answer ${i + 1}`} style={[field, { flex: 1 }]} />
                  </View>
                ))}
                <Caption>Tap the circle beside your own answer.</Caption>
                {ownOpts.length < 4 ? <Button title="Add an answer" variant="ghost" onPress={() => setOwnOpts((p) => [...p, ''])} /> : null}
                <Button title={`Ask ${partner}`} onPress={() => void sendOwn()} disabled={!cleaned.ok || ownChoice === null || act.busy} />
              </>
            )}
          </Card>
        )}
        {err ? <Text accessibilityLiveRegion="polite" style={{ fontFamily: fonts.medium, fontSize: 14, color: c.warning, marginBottom: spacing.sm }}>{err}</Text> : null}

        {past.length ? (
          <>
            <Text accessibilityRole="header" style={{ fontFamily: fonts.bold, fontSize: 13, color: c.textMuted, marginTop: spacing.md, marginBottom: spacing.xs }}>Recent</Text>
            {past.slice(0, 10).map((r) => (
              <Card key={r.id} quiet style={{ paddingVertical: spacing.md, marginBottom: spacing.sm }}>
                <Text numberOfLines={2} style={{ fontFamily: fonts.semibold, fontSize: 15, color: c.text }}>{r.question}</Text>
                <Caption>{roundLine(r, me, partner)}</Caption>
              </Card>
            ))}
          </>
        ) : null}
      </ScrollView>
      </KeyboardAvoid>
      {gate.sheet}
    </Screen>
  );
}
