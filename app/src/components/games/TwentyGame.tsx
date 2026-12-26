import { useCallback, useEffect, useMemo, useRef, useState, type ElementRef, type ReactNode } from 'react';
import { KeyboardAvoid } from '../KeyboardAvoid';
import { Modal, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { Body, Button, H1, PressableScale } from '../../ui';
import { friendlyError } from '../../lib/errors';
import { twentyLog, type TwentyAnswer, type TwentyMove } from '../../lib/twentyStory';
import { useT } from '../../i18n';
import { haptics } from '../../theme/haptics';
import { fonts, radii, spacing } from '../../theme/tokens';
import { useTheme } from '../../theme/useTheme';
import { scrollToEndWhenKeyboardUp } from '../KeyboardAvoid';
import { TwoPane } from '../TwoPane';
import { useModalUp } from '../../lib/useModalUp';

export type { TwentyMove };

export type TwentyGameProps = {
  game: {
    id: string;
    status: 'open' | 'done' | 'cancelled';
    turn_user: string | null;
    state: { holder: string; mode: 'us' | 'any'; asked: number; phase: 'ask' | 'answer'; pending: null | { text: string; guess: boolean } };
    result: null | { secret: string; won: boolean; asked: number; holder: string; asker: string; gave_up?: boolean };
  };
  moves: TwentyMove[];
  secret: string | null;
  myId: string;
  partnerName: string | null;
  wide: boolean;
  /** First refetch of a cached game is running: the waiting headings may be out of date. */
  checking?: boolean;
  onMove: (kind: 'ask' | 'guess' | 'answer' | 'give_up', payload: Record<string, unknown>) => Promise<Record<string, unknown>>;
  onPlayAgain: () => void;
  onBack: () => void;
};

function answerTime(createdAt: string, t: ReturnType<typeof useT>): string {
  const elapsed = Date.now() - Date.parse(createdAt);
  if (!Number.isFinite(elapsed) || elapsed < 60_000) return t('twenty.justNow');
  const minutes = Math.floor(elapsed / 60_000);
  if (minutes < 60) return t('twenty.minutesAgo', { count: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t('twenty.hoursAgo', { count: hours });
  return t('twenty.daysAgo', { count: Math.floor(hours / 24) });
}

export function TwentyGame(props: TwentyGameProps) {
  const { c } = useTheme();
  const t = useT();
  const [text, setText] = useState('');
  const [guessMode, setGuessMode] = useState(false);
  const [secretVisible, setSecretVisible] = useState(false);
  const [confirmGiveUp, setConfirmGiveUp] = useState(false);
  useModalUp(confirmGiveUp, () => setConfirmGiveUp(false));
  const [answeredPendingKey, setAnsweredPendingKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);
  const phoneScroll = useRef<ElementRef<typeof ScrollView>>(null);
  const logScroll = useRef<ElementRef<typeof ScrollView>>(null);
  const focusScroll = useMemo(() => scrollToEndWhenKeyboardUp(phoneScroll), []);
  const partner = props.partnerName?.trim() || null;
  const isHolder = props.myId === props.game.state.holder;
  const pending = props.game.state.pending;
  const pendingKey = pending ? JSON.stringify([props.game.id, props.game.state.asked, pending.guess, pending.text]) : null;
  const waitingForNextQuestion = pendingKey !== null && answeredPendingKey === pendingKey;
  const entries = useMemo(() => twentyLog(props.moves), [props.moves]);
  const noneAskedYet = props.game.state.asked === 0 && entries.length === 0;
  const latestAnswer = [...props.moves].reverse().find((move) => move.kind === 'answer');

  useEffect(() => {
    setText('');
    setGuessMode(false);
    setSecretVisible(false);
    setConfirmGiveUp(false);
    setError(null);
    setAnsweredPendingKey(null);
  }, [props.game.id]);

  const move = useCallback(async (kind: 'ask' | 'guess' | 'answer' | 'give_up', payload: Record<string, unknown>) => {
    if (busyRef.current) return null;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const result = await props.onMove(kind, payload);
      haptics.vibeSent();
      return result;
    } catch (reason) {
      haptics.gentleFailure();
      setError(friendlyError(reason));
      return null;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [props.onMove]);

  const submitText = async () => {
    const value = text.trim();
    if (!value || busyRef.current) return;
    const result = await move(guessMode ? 'guess' : 'ask', { text: value });
    if (result) setText('');
  };
  const submitAnswer = async (answer: TwentyAnswer) => {
    if (!pendingKey) return;
    if (await move('answer', { answer })) setAnsweredPendingKey(pendingKey);
  };
  const confirmGiveUpMove = async () => {
    if (await move('give_up', {})) setConfirmGiveUp(false);
  };

  const logContents = (
    <View style={{ gap: spacing.sm }}>
      {entries.length === 0 && props.game.status !== 'done' ? (
        <Body muted>{isHolder
          ? partner
            ? t('twenty.holderEmptyLogNamed', { name: partner })
            : t('twenty.holderEmptyLogUnnamed')
          : t('twenty.emptyLog')}</Body>
      ) : null}
      {entries.map((entry, index) => {
        const autoWonGuess = entry.guess
          && entry.answer === null
          && props.game.status === 'done'
          && props.game.result?.won === true
          && index === entries.length - 1;
        const answerCopy = entry.guess
          ? entry.answer === 'yes' || autoWonGuess
            ? t('twenty.right')
            : entry.answer === 'no' ? t('twenty.notIt') : null
          : entry.answer
            ? t(`twenty.${entry.answer === 'sort_of' ? 'sortOf' : entry.answer}`)
            : null;
        const prompt = entry.guess ? t('twenty.guessPrefix', { text: entry.text }) : entry.text;
        return (
          <View
            key={`${index}-${entry.text}`}
            accessible
            accessibilityLabel={answerCopy ? `${prompt}. ${answerCopy}` : prompt}
            style={{ padding: spacing.md, borderRadius: radii.card, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface, gap: spacing.sm }}
          >
            <Text style={{ color: c.text, fontFamily: fonts.medium, fontSize: 16 }}>{prompt}</Text>
            {answerCopy ? (
              <View style={{ alignSelf: 'flex-start', borderRadius: radii.pill, backgroundColor: c.glow, paddingHorizontal: spacing.md, paddingVertical: spacing.xs }}>
                <Text style={{ color: c.link, fontFamily: fonts.bold, fontSize: 13 }}>{answerCopy}</Text>
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
  const log = props.wide
    ? (
      <ScrollView
        ref={logScroll}
        onContentSizeChange={() => logScroll.current?.scrollToEnd({ animated: true })}
        contentContainerStyle={{ gap: spacing.md, paddingBottom: spacing.xl }}
      >
        {logContents}
      </ScrollView>
    )
    : logContents;

  let action: ReactNode;
  if (props.game.status === 'cancelled') {
    action = <View style={{ gap: spacing.md }}><H1>{t('twenty.gameGone')}</H1><Button title={t('twenty.back')} onPress={props.onBack} /></View>;
  } else if (props.game.status === 'done' && props.game.result) {
    const result = props.game.result;
    const askerName = result.asker === props.myId ? t('story.you') : partner ?? t('story.partner');
    const heading = result.gave_up
      ? result.asker === props.myId ? t('twenty.youGaveUp') : t('twenty.partnerGaveUp', { name: partner ?? t('story.partner') })
      : result.won
        ? result.asker === props.myId
          ? t('twenty.gotItYou', { count: result.asked })
          : t('twenty.gotItPartner', { name: askerName, count: result.asked })
        : t('twenty.secretStayedSafe');
    action = (
      <View style={{ gap: spacing.md }}>
        <H1>{heading}</H1>
        <Body>{t('twenty.itWas', { secret: result.secret })}</Body>
        <Button title={t('twenty.playAgain')} onPress={props.onPlayAgain} />
        <Button title={t('twenty.back')} variant="ghost" onPress={props.onBack} />
      </View>
    );
  } else if (!isHolder && props.game.state.phase === 'ask') {
    const intro = guessMode
      ? latestAnswer
        ? partner
          ? t('twenty.answeredGuessAtNamed', { name: partner, time: answerTime(latestAnswer.created_at, t) })
          : t('twenty.answeredGuessAtUnnamed', { time: answerTime(latestAnswer.created_at, t) })
        : t('twenty.firstGuess')
      : latestAnswer
        ? partner
          ? t('twenty.answeredAtNamed', { name: partner, time: answerTime(latestAnswer.created_at, t) })
          : t('twenty.answeredAtUnnamed', { time: answerTime(latestAnswer.created_at, t) })
        : t('twenty.firstQuestion');
    action = (
      <View style={{ gap: spacing.md }}>
        <Body>{intro}</Body>
        <TextInput
          value={text}
          onChangeText={setText}
          onSubmitEditing={() => void submitText()}
          onFocus={props.wide ? undefined : focusScroll}
          placeholder={t(guessMode ? 'twenty.guessPlaceholder' : 'twenty.askPlaceholder')}
          placeholderTextColor={c.textMuted}
          accessibilityLabel={t(guessMode ? 'twenty.guessPlaceholder' : 'twenty.askPlaceholder')}
          maxLength={guessMode ? 60 : 140}
          returnKeyType="send"
          style={{ minHeight: 54, borderWidth: 1.5, borderColor: c.border, borderRadius: radii.input, backgroundColor: c.surface, paddingHorizontal: spacing.md, color: c.text, fontFamily: fonts.medium, fontSize: 16 }}
        />
        <Body muted>{t('twenty.characterCount', { count: text.length, max: guessMode ? 60 : 140 })}</Body>
        <Button
          title={busy ? t('twenty.sending') : t(guessMode ? 'twenty.guess' : 'twenty.ask')}
          onPress={() => void submitText()}
          disabled={!text.trim() || busy}
        />
        <PressableScale
          onPress={() => { setGuessMode((current) => !current); setText(''); }}
          accessibilityLabel={t(guessMode ? 'twenty.backToQuestions' : 'twenty.makeGuess')}
          style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }}
        >
          <Text style={{ color: c.link, fontFamily: fonts.bold, fontSize: 14 }}>{t(guessMode ? 'twenty.backToQuestions' : 'twenty.makeGuess')}</Text>
        </PressableScale>
        <PressableScale
          onPress={() => setConfirmGiveUp(true)}
          accessibilityLabel={t('twenty.giveUp')}
          accessibilityRole="button"
          style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }}
        >
          <Text style={{ color: c.textMuted, fontFamily: fonts.medium, fontSize: 14 }}>{t('twenty.giveUp')}</Text>
        </PressableScale>
      </View>
    );
  } else if (!isHolder) {
    action = (
      <View style={{ gap: spacing.md }}>
        <H1>{props.checking ? t('games.checkingMoves') : partner ? t('twenty.waitingAnswerNamed', { name: partner }) : t('twenty.waitingAnswerUnnamed')}</H1>
        <Button title={t('twenty.back')} variant="ghost" onPress={props.onBack} />
      </View>
    );
  } else if (props.game.state.phase === 'answer' && waitingForNextQuestion) {
    action = (
      <View style={{ gap: spacing.md }}>
        <H1>{props.checking ? t('games.checkingMoves') : noneAskedYet ? (partner ? t('twenty.waitingFirstQuestionNamed', { name: partner }) : t('twenty.waitingFirstQuestionUnnamed')) : partner ? t('twenty.waitingQuestionNamed', { name: partner }) : t('twenty.waitingQuestionUnnamed')}</H1>
        <Button title={t('twenty.back')} variant="ghost" onPress={props.onBack} />
      </View>
    );
  } else if (props.game.state.phase === 'answer') {
    const answerOptions: { value: TwentyAnswer; label: string }[] = pending?.guess
      ? [{ value: 'yes', label: t('twenty.yesThatsIt') }, { value: 'no', label: t('twenty.no') }]
      : [{ value: 'yes', label: t('twenty.yes') }, { value: 'no', label: t('twenty.no') }, { value: 'sort_of', label: t('twenty.sortOf') }];
    action = (
      <View style={{ gap: spacing.md }}>
        <H1>{pending?.guess ? t('twenty.guessPrefix', { text: pending.text }) : pending?.text ?? t('games.loading')}</H1>
        {answerOptions.map((option) => (
          <Button
            key={option.value}
            title={busy ? t('twenty.sending') : option.label}
            onPress={() => void submitAnswer(option.value)}
            disabled={busy || !pending}
          />
        ))}
      </View>
    );
  } else {
    action = (
      <View style={{ gap: spacing.md }}>
        <H1>{props.checking ? t('games.checkingMoves') : noneAskedYet ? (partner ? t('twenty.waitingFirstQuestionNamed', { name: partner }) : t('twenty.waitingFirstQuestionUnnamed')) : partner ? t('twenty.waitingQuestionNamed', { name: partner }) : t('twenty.waitingQuestionUnnamed')}</H1>
        <Button title={t('twenty.back')} variant="ghost" onPress={props.onBack} />
      </View>
    );
  }

  const header = (
    <View style={{ gap: spacing.xs }}>
      <H1>{t('twenty.title')}</H1>
      <Body muted>{t('twenty.progress', { mode: t(props.game.state.mode === 'us' ? 'twenty.aboutUs' : 'twenty.anything'), count: props.game.state.asked + (props.game.state.pending && !props.game.state.pending.guess ? 1 : 0) })}</Body>
    </View>
  );
  const secretCard = isHolder && props.game.status !== 'done' && props.secret ? (
    <View style={{ padding: spacing.md, borderRadius: radii.card, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface, gap: spacing.xs }}>
      <Button
        title={secretVisible ? t('twenty.hideSecret') : t('twenty.showSecret')}
        variant="ghost"
        onPress={() => setSecretVisible((visible) => !visible)}
      />
      {secretVisible ? <Body>{t('twenty.yourSecret', { secret: props.secret })}</Body> : null}
    </View>
  ) : null;
  const content = (
    <View style={{ gap: spacing.md, paddingBottom: spacing.xl }}>
      {error ? <Body style={{ color: c.warning }}>{error}</Body> : null}
      {secretCard}
      {action}
    </View>
  );

  if (props.wide) {
    return <>
      <TwoPane showRight left={log} right={<View style={{ flex: 1, gap: spacing.md }}>{header}{content}</View>} />
      <Modal transparent visible={confirmGiveUp} animationType="fade" onRequestClose={() => setConfirmGiveUp(false)}>
        <View style={{ flex: 1, justifyContent: 'flex-end' }}>
          <Pressable accessibilityRole="button" accessibilityLabel={t('twenty.keepGoing')} onPress={() => setConfirmGiveUp(false)} style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: c.text, opacity: 0.45 }} />
          <View style={{ backgroundColor: c.bg, borderTopLeftRadius: 26, borderTopRightRadius: 26, padding: spacing.lg, gap: spacing.sm }}>
            <H1>{t('twenty.giveUpConfirm')}</H1>
            {error ? <Body style={{ color: c.warning }}>{error}</Body> : null}
            <Button title={busy ? t('twenty.sending') : t('twenty.giveUpYes')} onPress={() => void confirmGiveUpMove()} disabled={busy} />
            <Button title={t('twenty.keepGoing')} variant="ghost" onPress={() => setConfirmGiveUp(false)} />
          </View>
        </View>
      </Modal>
    </>;
  }
  return (
    <>
      <KeyboardAvoid style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          ref={phoneScroll}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ gap: spacing.lg, paddingBottom: spacing.xl }}
        >
          {header}
          {secretCard}
          {log}
          {error ? <Body style={{ color: c.warning }}>{error}</Body> : null}
          {action}
        </ScrollView>
      </KeyboardAvoid>
      <Modal transparent visible={confirmGiveUp} animationType="fade" onRequestClose={() => setConfirmGiveUp(false)}>
        <View style={{ flex: 1, justifyContent: 'flex-end' }}>
          <Pressable accessibilityRole="button" accessibilityLabel={t('twenty.keepGoing')} onPress={() => setConfirmGiveUp(false)} style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: c.text, opacity: 0.45 }} />
          <View style={{ backgroundColor: c.bg, borderTopLeftRadius: 26, borderTopRightRadius: 26, padding: spacing.lg, gap: spacing.sm }}>
            <H1>{t('twenty.giveUpConfirm')}</H1>
            {error ? <Body style={{ color: c.warning }}>{error}</Body> : null}
            <Button title={busy ? t('twenty.sending') : t('twenty.giveUpYes')} onPress={() => void confirmGiveUpMove()} disabled={busy} />
            <Button title={t('twenty.keepGoing')} variant="ghost" onPress={() => setConfirmGiveUp(false)} />
          </View>
        </View>
      </Modal>
    </>
  );
}
