import { useCallback, useEffect, useMemo, useRef, useState, type ElementRef, type ReactNode } from 'react';
import { KeyboardAvoid } from '../KeyboardAvoid';
import { Modal, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { Body, Button, H1 } from '../../ui';
import { friendlyError } from '../../lib/errors';
import { initialOf, type StoryLine } from '../../lib/twentyStory';
import { useT } from '../../i18n';
import { haptics } from '../../theme/haptics';
import { fonts, radii, spacing } from '../../theme/tokens';
import { useTheme } from '../../theme/useTheme';
import { scrollToEndWhenKeyboardUp } from '../KeyboardAvoid';
import { TwoPane } from '../TwoPane';
import { StoryBook } from './StoryBook';
import { useModalUp } from '../../lib/useModalUp';

export type { StoryLine };

export type StoryGameProps = {
  game: {
    id: string;
    status: 'open' | 'done' | 'cancelled';
    turn_user: string | null;
    state: { lines: number; last_by: string };
    result: null | { lines: number; ended_by: string | null };
  };
  lines: StoryLine[];
  myId: string;
  myName: string | null;
  partnerName: string | null;
  wide: boolean;
  onMove: (kind: 'line' | 'end', payload: Record<string, unknown>) => Promise<Record<string, unknown>>;
  onBack: () => void;
};

export function StoryGame(props: StoryGameProps) {
  const { c } = useTheme();
  const t = useT();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmEnd, setConfirmEnd] = useState(false);
  useModalUp(confirmEnd, () => setConfirmEnd(false));
  const busyRef = useRef(false);
  const phoneScroll = useRef<ElementRef<typeof ScrollView>>(null);
  const focusScroll = useMemo(() => scrollToEndWhenKeyboardUp(phoneScroll), []);
  const partner = props.partnerName?.trim() || null;
  const myName = props.myName?.trim() || null;
  const waitingCopy = partner
    ? t('story.waitingNamed', { name: partner })
    : t('story.waitingUnnamed');

  useEffect(() => {
    setText('');
    setError(null);
    setConfirmEnd(false);
  }, [props.game.id]);

  const move = useCallback(async (kind: 'line' | 'end', payload: Record<string, unknown>) => {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      await props.onMove(kind, payload);
      haptics.vibeSent();
      return true;
    } catch (reason) {
      haptics.gentleFailure();
      setError(friendlyError(reason));
      return false;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [props.onMove]);

  const addLine = async () => {
    const value = text.trim();
    if (!value || busyRef.current) return;
    if (await move('line', { text: value })) setText('');
  };

  const finishStory = async () => {
    if (await move('end', {})) setConfirmEnd(false);
  };

  const lineList: ReactNode = (
    <View style={{ gap: spacing.sm }}>
      {props.lines.map((line, index) => {
        const writer = line.user_id === props.myId ? t('story.you') : partner ?? t('story.partner');
        const initial = initialOf(line.user_id === props.myId ? myName : partner);
        return (
          <View
            key={`${line.created_at}-${index}`}
            accessible
            accessibilityLabel={t('story.lineAccessibility', { name: writer, text: line.text })}
            style={{ flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md, padding: spacing.md, borderRadius: radii.card, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface }}
          >
            <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: c.glow, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ color: c.link, fontFamily: fonts.bold, fontSize: 15 }}>{initial}</Text>
            </View>
            <Text style={{ flex: 1, color: c.text, fontFamily: fonts.medium, fontSize: 16, lineHeight: 23 }}>{line.text}</Text>
          </View>
        );
      })}
    </View>
  );
  const action: ReactNode = props.myId !== props.game.turn_user
    ? (
      <View style={{ gap: spacing.md }}>
        <H1>{waitingCopy}</H1>
        <Button title={t('story.back')} variant="ghost" onPress={props.onBack} />
      </View>
    )
    : (
      <View style={{ gap: spacing.md }}>
        <TextInput
          value={text}
          onChangeText={(value) => setText(value.replace(/[\r\n]+/g, ' ').slice(0, 140))}
          onSubmitEditing={() => void addLine()}
          onFocus={props.wide ? undefined : focusScroll}
          placeholder={t('story.sentencePlaceholder')}
          placeholderTextColor={c.textMuted}
          accessibilityLabel={t('story.sentencePlaceholder')}
          multiline
          submitBehavior="blurAndSubmit"
          numberOfLines={3}
          maxLength={140}
          returnKeyType="send"
          style={{ minHeight: 88, borderWidth: 1.5, borderColor: c.border, borderRadius: radii.input, backgroundColor: c.surface, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, color: c.text, fontFamily: fonts.medium, fontSize: 16, textAlignVertical: 'top' }}
        />
        <Body muted>{t('story.characterCount', { count: text.length })}</Body>
        <Button title={busy ? t('story.sending') : t('story.addLine')} onPress={() => void addLine()} disabled={!text.trim() || busy || props.game.state.lines >= 20} />
        <Button title={t('story.theEnd')} variant="ghost" onPress={() => setConfirmEnd(true)} disabled={props.game.state.lines < 2 || busy} />
      </View>
    );
  const board = (
    <View style={{ gap: spacing.md }}>
      <View style={{ gap: spacing.xs }}>
        <H1>{t('story.title')}</H1>
        <Body muted>{t('story.progress', { n: props.game.state.lines })}</Body>
      </View>
      {lineList}
    </View>
  );
  const canceled = props.game.status === 'cancelled';

  if (props.game.status === 'done') {
    const book = <StoryBook lines={props.lines} myId={props.myId} myName={myName} partnerName={partner} wide={props.wide} />;
    return props.wide
      ? <View style={{ flex: 1, gap: spacing.md }}>{book}<Button title={t('story.back')} onPress={props.onBack} /></View>
      : <ScrollView contentContainerStyle={{ gap: spacing.md, paddingBottom: spacing.xl }}>{book}<Button title={t('story.back')} onPress={props.onBack} /></ScrollView>;
  }

  const gameContent = canceled
    ? <View style={{ gap: spacing.md }}><H1>{t('story.gone')}</H1><Button title={t('story.back')} onPress={props.onBack} /></View>
    : props.wide
      ? <TwoPane showRight left={<ScrollView contentContainerStyle={{ gap: spacing.md, paddingBottom: spacing.xl }}>{board}</ScrollView>} right={<ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: spacing.md, paddingBottom: spacing.xl }}>{error ? <Body style={{ color: c.warning }}>{error}</Body> : null}{action}</ScrollView>} />
      : (
        <KeyboardAvoid style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView ref={phoneScroll} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: spacing.lg, paddingBottom: spacing.xl }}>
            {board}
            {error ? <Body style={{ color: c.warning }}>{error}</Body> : null}
            {action}
          </ScrollView>
        </KeyboardAvoid>
      );

  return (
    <>
      {gameContent}
      <Modal transparent visible={confirmEnd} animationType="fade" onRequestClose={() => setConfirmEnd(false)}>
        <View style={{ flex: 1, justifyContent: 'flex-end' }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('story.keepWriting')}
            onPress={() => setConfirmEnd(false)}
            style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: c.text, opacity: 0.45 }}
          />
          <View style={{ backgroundColor: c.bg, borderTopLeftRadius: 26, borderTopRightRadius: 26, padding: spacing.lg, gap: spacing.sm }}>
            <H1>{t('story.finishConfirm')}</H1>
            {error ? <Body style={{ color: c.warning }}>{error}</Body> : null}
            <Button title={busy ? t('story.sending') : t('story.finishIt')} onPress={() => void finishStory()} disabled={busy} />
            <Button title={t('story.keepWriting')} variant="ghost" onPress={() => setConfirmEnd(false)} />
          </View>
        </View>
      </Modal>
    </>
  );
}
