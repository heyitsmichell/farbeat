import { useEffect, useState } from 'react';
import { AppState, Text, TextInput, View } from 'react-native';
import { BlurView } from 'expo-blur';
import Animated, { useAnimatedProps, useSharedValue, withTiming, useReducedMotion } from 'react-native-reanimated';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ensureTodayPrompt, fetchResponses, submitAnswer, type Couple, type Profile } from '../lib/data';
import { Button, Card, Hand } from '../ui';
import { Mochi } from './Mochi';
import { ReactionBar, REACTION_META, type ReactionId } from './ReactionBar';
import { useRouter } from 'expo-router';
import { callNudgeLine, callWindow } from '../lib/callWindow';
import { useUses24h } from '../lib/clockFormat';
import { useMyProfile } from '../lib/phase2Hooks';
import { useAnswerReactions, useAnswerReactionActions, splitReactions } from '../lib/phase2Hooks';
import { friendlyError } from '../lib/errors';
import { useTheme } from '../theme/useTheme';
import { fonts, motion, radii, spacing } from '../theme/tokens';
import { haptics } from '../theme/haptics';
import { qk } from '../sync/realtime';
import { localDayKey } from '../lib/promptId';
import { useMochiColours } from '../lib/mochiColours';

const ABlur = Animated.createAnimatedComponent(BlurView);

/** Local day; changes at midnight or when the app returns to the foreground, so the prompt refetches (C-22). */
function useLocalDay(): string {
  const [day, setDay] = useState(() => localDayKey());
  useEffect(() => {
    const tick = () => setDay(localDayKey());
    const id = setInterval(tick, 60_000);
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') tick(); });
    return () => { clearInterval(id); sub.remove(); };
  }, []);
  return day;
}

/** Partner's answer is blurred until I answer. The server enforces this (ADR-006): the row isn't even sent before. */
export function PromptCard({ couple, userId, partnerName, partner }: {
  couple: Couple; userId: string; partnerName?: string; partner?: Profile | null;
}) {
  const { them: mochiThem } = useMochiColours();
  const router = useRouter();
  const { data: me } = useMyProfile();
  const use24 = useUses24h();
  const { c, mode } = useTheme();
  const qc = useQueryClient();
  const reduce = useReducedMotion();
  const [draft, setDraft] = useState('');
  const today = useLocalDay();
  const [busy, setBusy] = useState(false);
  const [submitErr, setSubmitErr] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null); // my answer shown right away until the server row arrives
  const prompt = useQuery({ queryKey: [...qk.prompt(couple.id), today], queryFn: ensureTodayPrompt });
  const cpId = prompt.data?.couple_prompt_id;
  const responses = useQuery({ queryKey: ['responses', cpId], queryFn: () => fetchResponses(cpId!), enabled: !!cpId });

  const mine = responses.data?.find((r) => r.user_id === userId);
  const theirs = responses.data?.find((r) => r.user_id !== userId);
  const revealed = !!mine && !!theirs;
  const nudge = revealed && partner ? callNudgeLine(callWindow(new Date(), { tz: me?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone, sleepStart: me?.sleep_start, sleepEnd: me?.sleep_end }, { tz: partner.timezone || 'UTC', sleepStart: partner.sleep_start, sleepEnd: partner.sleep_end }), use24) : null;
  const { reactions } = useAnswerReactions(cpId);
  const { react, clear } = useAnswerReactionActions(cpId);
  const [reactErr, setReactErr] = useState<string | null>(null);
  const onMine = mine ? splitReactions(reactions, mine.id, userId).theirs : null;
  const onTheirs = theirs ? splitReactions(reactions, theirs.id, userId).mine : null;
  const onSelect = (id: ReactionId | null) => {
    if (!theirs) return;
    setReactErr(null);
    if (id) haptics.select();
    (id ? react(theirs.id, id) : clear(theirs.id)).catch((e) => setReactErr(friendlyError(e)));
  };
  const sticker = REACTION_META.find((r) => r.id === onMine);

  const intensity = useSharedValue(100);
  useEffect(() => {
    if (revealed) {
      haptics.promptReveal();
      intensity.value = reduce ? 0 : withTiming(0, { duration: motion.revealMs });
    } else intensity.value = 100;
  }, [revealed, reduce, intensity]);
  const blurProps = useAnimatedProps(() => ({ intensity: intensity.value }));

  useEffect(() => { setPending(null); setSubmitErr(null); }, [cpId]);
  const submit = async () => {
    const text = draft.trim();
    if (busy || !text || !cpId) return;
    setBusy(true); setSubmitErr(null);
    try {
      await submitAnswer(cpId, couple.id, userId, text); // enqueue is what must succeed; sending retries on its own
      setPending(text);
      setDraft('');
      void qc.invalidateQueries({ queryKey: ['responses', cpId] });
    } catch (e) {
      setSubmitErr(friendlyError(e)); // draft stays so nothing typed is lost
    } finally { setBusy(false); }
  };
  const myBody = mine?.body ?? pending;

  const edge = c.edgeSoft;
  const name = partnerName ?? 'Them';
  return (
    <View style={{ gap: spacing.md, marginBottom: spacing.md }}>
      <View style={{ backgroundColor: c.surface, borderRadius: 30, padding: 20, borderWidth: 3, borderColor: c.blushTint,
        shadowColor: c.shadow, shadowOpacity: 0.1, shadowRadius: 16, shadowOffset: { width: 0, height: 8 }, elevation: 3 }}>
        <Text style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 1, color: c.link }}>{'TODAY’S QUESTION'}</Text>
        <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 25, lineHeight: 31, color: c.text, marginTop: 6 }}>{prompt.data?.body ?? '…'}</Text>
      </View>

      {myBody ? (
        <View style={{ backgroundColor: c.butterTint, borderRadius: 26, borderBottomLeftRadius: 8, padding: 16, borderWidth: 2, borderColor: edge }}>
          <Text style={{ fontFamily: fonts.bold, fontSize: 12, color: c.onButter }}>You</Text>
          <Text style={{ fontFamily: fonts.medium, fontSize: 15, lineHeight: 22, color: c.text, marginTop: 4 }}>{myBody}</Text>
          {sticker ? (
            <View accessible accessibilityLabel={`${name} reacted with ${sticker.label}`} style={{ position: 'absolute', right: 10, bottom: -12, flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: c[sticker.tint], borderRadius: radii.pill, paddingHorizontal: 10, paddingVertical: 4, borderWidth: 2, borderColor: edge }}>
              <sticker.Icon size={16} color={c.link} strokeWidth={2} />
              <Text style={{ fontFamily: fonts.bold, fontSize: 12, color: c.text }}>{name}</Text>
            </View>
          ) : null}
        </View>
      ) : (
        <View style={{ gap: spacing.xs }}>
          <TextInput value={draft} onChangeText={setDraft} multiline placeholder="Your answer" placeholderTextColor={c.textMuted} accessibilityLabel="Your answer"
            style={{ backgroundColor: c.butterTint, color: c.text, borderRadius: 26, borderBottomLeftRadius: 8, borderWidth: 2, borderColor: edge, padding: 16, minHeight: 88, fontSize: 15, fontFamily: fonts.medium, textAlignVertical: 'top' }} />
          <Button title={busy ? 'Sending…' : 'Answer'} onPress={submit} disabled={busy || !draft.trim() || !cpId} />
          {submitErr ? <Text accessibilityLiveRegion="polite" style={{ fontFamily: fonts.semibold, fontSize: 13, color: c.warning }}>{submitErr}</Text> : null}
        </View>
      )}

      <View style={{ backgroundColor: c.lavenderTint, borderRadius: 26, borderBottomRightRadius: 8, padding: 16, borderWidth: 2, borderColor: edge, overflow: 'hidden' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Mochi mood="happy" color={mochiThem} size={34} still />
          <Text style={{ fontFamily: fonts.bold, fontSize: 12, color: c.onLavender }}>{revealed ? `${name} · revealed` : name}</Text>
        </View>
        <View style={{ marginTop: 6, minHeight: 36, justifyContent: 'center', overflow: 'hidden', borderRadius: radii.sm }}>
          <Hand style={{ fontSize: 24 }}>{theirs ? theirs.body : 'Their answer will appear here'}</Hand>
          {!revealed && <ABlur animatedProps={blurProps} tint={mode === 'light' ? 'light' : 'dark'} style={{ position: 'absolute', inset: 0 }} />}
          {revealed && <ABlur animatedProps={blurProps} tint={mode === 'light' ? 'light' : 'dark'} pointerEvents="none" style={{ position: 'absolute', inset: 0 }} />}
        </View>
      </View>

      {revealed ? <ReactionBar selected={onTheirs} onSelect={onSelect} partnerName={partnerName} /> : null}
      {nudge ? (
        <Card quiet style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.text }}>Talk about it tonight?</Text>
            <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: c.textMuted }}>{nudge}</Text>
          </View>
          <Button title="Plan it" onPress={() => router.push('/call' as never)} />
        </Card>
      ) : null}
      {reactErr ? <Text accessibilityLiveRegion="polite" style={{ fontFamily: fonts.semibold, fontSize: 13, color: c.warning }}>{reactErr}</Text> : null}
    </View>
  );
}
