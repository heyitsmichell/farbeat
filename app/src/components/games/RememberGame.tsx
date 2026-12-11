import { useMemo, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { Body, Button, Card, PressableScale } from '../../ui';
import { useTheme } from '../../theme/useTheme';
import { fonts, radii, spacing } from '../../theme/tokens';
import { useT } from '../../i18n';
import { haptics } from '../../theme/haptics';
import { friendlyError } from '../../lib/errors';
import { rememberPickChips, rememberPromptKey, type GameRow, type RememberQuestion } from '../../lib/games';
import { TwoPane } from '../TwoPane';

const categoryKey = { song: 'fromSong', memory: 'fromMemory', letter: 'fromLetter', doodle: 'fromDoodle' } as const;
export function RememberGame({ game, myId, partnerName, onAnswer, onPlayAgain, onBack, wide = false }: { game: GameRow; myId: string; partnerName: string | null; onAnswer: (answers: number[]) => Promise<unknown>; onPlayAgain: () => void; onBack: () => void; wide?: boolean }) {
  const t = useT(); const { c } = useTheme(); const [step, setStep] = useState(0); const [answers, setAnswers] = useState<number[]>([]); const [busy, setBusy] = useState(false); const [localSubmitted, setLocalSubmitted] = useState(false); const [error, setError] = useState<unknown>(null);
  const qs = (game.state.questions ?? []) as RememberQuestion[];
  const answered = game.state.answered ?? [];
  const submitted = localSubmitted || answered.includes(myId);
  const result = game.result as { correct?: number[]; scores?: Record<string, number>; both_right?: number; picks?: Record<string, number[]> } | null;
  const category = (q: RememberQuestion) => t(`games.${categoryKey[q.item.category]}` as never);
  const rightMonths = useMemo(() => qs.map((q, i) => { const answer = result?.correct?.[i]; return typeof answer === 'number' ? q.options[answer] ?? '' : ''; }), [qs, result]);
  const send = async () => { if (answers.length !== 5 || answers.some((x) => x < 0)) return; setBusy(true); setError(null); try { await onAnswer(answers); setLocalSubmitted(true); } catch (e) { setError(e); } finally { setBusy(false); } };
  if (game.status === 'done' && result) return <ScrollView contentContainerStyle={{ gap: spacing.md }}>
    <Text accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 26, color: c.text }}>{result.both_right === 0 ? t('games.rememberedNone') : t('games.remembered')}</Text>
    <Text style={{ fontFamily: fonts.hand, fontSize: 28, color: c.link }}>{t('games.scoreOfFive', { count: result.both_right ?? 0 })}</Text>
    <Body>{t('games.scorePair', { mine: result.scores?.[myId] ?? 0, name: partnerName ?? t('games.partnerThem'), theirs: Object.entries(result.scores ?? {}).find(([id]) => id !== myId)?.[1] ?? 0 })}</Body>
    {qs.map((q, i) => { const chips = rememberPickChips(result, myId, partnerName ?? t('games.partnerTheyCap'), i); return <Card key={q.i} quiet><Text style={{ fontFamily: fonts.medium, fontSize: 12, color: c.textMuted }}>{category(q)}</Text><Text style={{ fontFamily: fonts.bold, fontSize: 18, color: c.text }}>{q.item.label}</Text><Body muted>{rightMonths[i]}</Body>{chips.length ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginTop: spacing.sm }}>{chips.map((chip) => <View key={chip.who} accessible accessibilityLabel={t(chip.accessibilityLabel.key, chip.accessibilityLabel.params)} style={{ minHeight: 26, borderRadius: radii.pill, borderWidth: 1, borderColor: chip.correct ? c.onMint : c.warning, backgroundColor: chip.correct ? c.mintTint : c.surface, paddingHorizontal: spacing.sm, alignItems: 'center', justifyContent: 'center' }}><Text style={{ fontFamily: fonts.semibold, fontSize: 12, color: chip.correct ? c.onMint : c.warning }}>{t(chip.label.key, chip.label.params)}</Text></View>)}</View> : null}</Card>; })}
    <Button title={t('games.playAgain')} onPress={onPlayAgain} /><Button title={t('games.back')} variant="ghost" onPress={onBack} />
  </ScrollView>;
  if (submitted) return <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', padding: spacing.md }}><View style={{ width: '100%', maxWidth: 560, gap: spacing.md }}><Text accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 25, color: c.text }}>{t('games.waitingFor', { name: partnerName ?? t('games.partnerThem') })}</Text><Body muted>{t('games.waitingBoth')}</Body><Button title={t('games.back')} variant="ghost" onPress={onBack} /></View></View>;
  const q = qs[step];
  if (!q) return <Body muted>{t('games.loading')}</Body>;
  const promptKey = rememberPromptKey(q.item.category);
  const promptText = promptKey ? t(promptKey) : q.prompt;
  const prompt = <View style={{ gap: spacing.md, flex: 1, justifyContent: 'center' }}><Text accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 26, color: c.text }}>{t('games.remember')}</Text><View accessible accessibilityLabel={t('games.rememberQuestion', { n: step + 1 })} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}><Text style={{ fontFamily: fonts.bold, fontSize: 13, color: c.textMuted, marginRight: spacing.xs }}>{t('games.rememberQuestion', { n: step + 1 })}</Text>{Array.from({ length: 5 }, (_, i) => <View key={i} style={{ width: 22, height: 6, borderRadius: 3, backgroundColor: i <= step ? c.primary : c.border }} />)}</View><Text accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 24, color: c.text }}>{promptText}</Text><View style={{ gap: 4 }}><Text style={{ fontFamily: fonts.medium, fontSize: 13, color: c.textMuted }}>{category(q)}</Text><Text style={{ fontFamily: fonts.hand, fontSize: 28, color: c.text }}>{q.item.label}</Text></View></View>;
  const options = <View style={{ gap: spacing.md, flex: 1, justifyContent: 'center' }}>
    {q.options.map((o, i) => <PressableScale key={`${q.i}-${o}`} onPress={() => { const next = answers.slice(); next[step] = i; setAnswers(next); haptics.select(); }} accessibilityLabel={o} accessibilityRole="radio" accessibilityState={{ selected: answers[step] === i }} style={{ minHeight: 50, borderRadius: radii.input, borderWidth: answers[step] === i ? 2.5 : 1.5, borderColor: answers[step] === i ? c.primary : c.border, backgroundColor: answers[step] === i ? c.glow : c.surface, padding: spacing.md, justifyContent: 'center' }}><Text style={{ fontFamily: fonts.semibold, color: c.text }}>{o}</Text></PressableScale>)}
    {error ? <Text accessibilityRole="alert" style={{ color: c.warning, fontFamily: fonts.medium }}>{friendlyError(error)}</Text> : null}
    <Button title={busy ? t('games.sending') : step === 4 ? t('games.seeResults') : t('games.next')} disabled={answers[step] == null || busy} onPress={() => step < 4 ? setStep(step + 1) : void send()} />
  </View>;
  return wide ? <TwoPane left={prompt} right={options} showRight /> : <ScrollView contentContainerStyle={{ gap: spacing.md }}>{prompt}{options}</ScrollView>;
}
