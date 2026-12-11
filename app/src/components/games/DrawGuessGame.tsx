import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { KeyboardAvoid } from '../KeyboardAvoid';
import { Platform, ScrollView, Text, TextInput, View } from 'react-native';
import { Body, Button, H1, PressableScale } from '../../ui';
import { friendlyError } from '../../lib/errors';
import { drawGuessScreen, gamePayloadFits, letterBoxes, triesList } from '../../lib/drawGuess';
import type { DoodleColor } from '../../lib/stepD';
import { useT } from '../../i18n';
import { haptics } from '../../theme/haptics';
import { fonts, radii, spacing } from '../../theme/tokens';
import { useTheme } from '../../theme/useTheme';
import { TwoPane } from '../TwoPane';
import { GameCanvas, GameCanvasTools, useGameCanvasController } from './GameCanvas';
import { StrokeReplay } from './StrokeReplay';

export type GameStroke = {
  color: DoodleColor;
  width: number;
  points: ([number, number] | [number, number, number])[];
};

export type DrawGuessGameProps = {
  game: {
    id: string;
    status: 'open' | 'done' | 'cancelled';
    turn_user: string | null;
    state: { phase: 'pick' | 'draw' | 'guess'; drawer: string; misses: number; hint: string; length?: number };
    result: null | { word: string; guesses: number | null; drawer?: string; guesser?: string; gave_up?: boolean };
  };
  myId: string;
  partnerName: string | null;
  choices: { level: 'easy' | 'medium' | 'hard'; word: string }[] | null;
  drawing: { strokes: GameStroke[]; fills: unknown[] } | null;
  guesses: string[];
  teamScore: number | null;
  wide: boolean;
  onMove: (kind: 'pick' | 'draw' | 'guess' | 'give_up', payload: Record<string, unknown>) => Promise<Record<string, unknown>>;
  onPlayAgain: () => void;
  onBack: () => void;
};

export function DrawGuessGame(props: DrawGuessGameProps) {
  const { c } = useTheme();
  const t = useT();
  const canvas = useGameCanvasController();
  const name = props.partnerName?.trim() || null;
  const [selectedChoice, setSelectedChoice] = useState<number | null>(null);
  const [pickedWord, setPickedWord] = useState<string | null>(null);
  const [guessText, setGuessText] = useState('');
  const [localGuesses, setLocalGuesses] = useState<string[]>([]);
  const [rpcError, setRpcError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [replayKey, setReplayKey] = useState(0);
  const screen = drawGuessScreen(props.game, props.myId);
  const levelKeys = {
    easy: 'drawGuess.easy',
    medium: 'drawGuess.medium',
    hard: 'drawGuess.hard',
  } as const;
  const sortedChoices = useMemo(() => {
    const levelOrder = { easy: 0, medium: 1, hard: 2 };
    return (props.choices ?? [])
      .map((choice, index) => ({ ...choice, serverIndex: index }))
      .sort((a, b) => levelOrder[a.level] - levelOrder[b.level]);
  }, [props.choices]);

  useEffect(() => {
    setSelectedChoice(null);
    setPickedWord(null);
    setGuessText('');
    setLocalGuesses([]);
    setRpcError(null);
    canvas.clear();
  }, [props.game.id, canvas.clear]);

  const allGuesses = useMemo(() => {
    const merged = [...props.guesses];
    if (localGuesses.length > props.guesses.length) merged.push(...localGuesses.slice(props.guesses.length));
    return merged;
  }, [localGuesses, props.guesses]);

  const move = useCallback(async (kind: 'pick' | 'draw' | 'guess' | 'give_up', payload: Record<string, unknown>) => {
    if (busyRef.current) return null;
    busyRef.current = true;
    setRpcError(null);
    setBusy(true);
    try {
      const response = await props.onMove(kind, payload);
      if (kind === 'pick' && typeof payload.index === 'number') {
        setPickedWord(props.choices?.[payload.index]?.word ?? null);
      }
      const guess = payload.text;
      if (kind === 'guess' && response.correct === false && typeof guess === 'string') {
        setLocalGuesses((current) => [...current, guess]);
        setGuessText('');
        haptics.select();
      } else {
        haptics.vibeSent();
      }
      return response;
    } catch (error) {
      haptics.gentleFailure();
      setRpcError(friendlyError(error));
      return null;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [props.onMove, props.choices]);

  const sendDrawing = useCallback(async () => {
    if (canvas.strokes.length === 0) {
      setRpcError(t('drawGuess.emptyDraw'));
      return;
    }
    const payload = { strokes: canvas.strokes, fills: [] };
    if (!gamePayloadFits(payload)) {
      setRpcError(t('drawGuess.tooDetailed'));
      return;
    }
    await move('draw', payload);
  }, [canvas.strokes, move, t]);

  const choiceList = (
    <View style={{ gap: spacing.sm }}>
      {sortedChoices.map((choice) => (
        <PressableScale
          key={`${choice.level}-${choice.word}`}
          onPress={() => { haptics.select(); setSelectedChoice(choice.serverIndex); }}
          accessibilityLabel={t('drawGuess.drawWord', { word: choice.word })}
          accessibilityRole="radio"
          accessibilityState={{ selected: selectedChoice === choice.serverIndex }}
          style={{ minHeight: 64, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: spacing.lg, borderRadius: radii.card, backgroundColor: selectedChoice === choice.serverIndex ? c.glow : c.surface, borderWidth: 2, borderColor: selectedChoice === choice.serverIndex ? c.primary : c.border }}
        >
          <View>
            <Text style={{ color: c.text, fontFamily: fonts.bold, fontSize: 12, textTransform: 'uppercase' }}>{t(levelKeys[choice.level])}</Text>
            <Text style={{ color: c.text, fontFamily: fonts.bold, fontSize: 20 }}>{choice.word}</Text>
          </View>
        </PressableScale>
      ))}
    </View>
  );

  const leftPane = (() => {
    if (screen === 'pick' && props.wide) return choiceList;
    if (screen === 'drawing') return <GameCanvas controller={canvas} wide={props.wide} />;
    if (screen === 'waiting' || screen === 'guess') {
      return props.drawing
        ? <StrokeReplay strokes={props.drawing.strokes} replayKey={replayKey} wide={props.wide} label={t('drawGuess.canvasA11y')} />
        : <View style={{ minHeight: 180 }} />;
    }
    if (screen === 'done') {
      return (
        <View style={{ minHeight: 220, justifyContent: 'center', alignItems: 'center', padding: spacing.xl, borderRadius: radii.card, backgroundColor: c.glow }}>
          <Text style={{ color: c.text, fontFamily: fonts.display, fontSize: 36, textAlign: 'center' }}>{props.game.result?.word ?? t('drawGuess.yourDrawing')}</Text>
        </View>
      );
    }
    return null;
  })();

  const content = (() => {
    if (screen === 'pick') {
      const selected = selectedChoice == null ? null : props.choices?.[selectedChoice] ?? null;
      return (
        <View style={{ gap: spacing.md }}>
          <H1>{t('games.draw')}</H1>
          <Body>{name ? t('drawGuess.pickForNamed', { name }) : t('drawGuess.pickForUnnamed')}</Body>
          {!props.wide ? choiceList : null}
          <Button
            title={selected ? t('drawGuess.drawWord', { word: selected.word }) : t('games.draw')}
            onPress={() => selected && void move('pick', { index: selectedChoice })}
            disabled={!selected || busy}
          />
        </View>
      );
    }

    if (screen === 'drawing') {
      const title = pickedWord ? t('drawGuess.drawWord', { word: pickedWord }) : t('drawGuess.yourDrawing');
      return (
        <View style={{ gap: spacing.md }}>
          <H1>{title}</H1>
          <Body muted>{name ? t('drawGuess.seesWhenSentNamed', { name }) : t('drawGuess.seesWhenSentUnnamed')}</Body>
          <GameCanvasTools controller={canvas} />
          <Body muted>{name ? t('drawGuess.orderKept', { name }) : t('drawGuess.orderKeptUnnamed')}</Body>
          <Button
            title={name ? t('drawGuess.sendNamed', { name }) : t('drawGuess.sendUnnamed')}
            onPress={() => void sendDrawing()}
            disabled={busy}
          />
        </View>
      );
    }

    if (screen === 'waiting') {
      return (
        <View style={{ gap: spacing.md }}>
          <H1>{name ? t('drawGuess.waitingNamed', { name }) : t('drawGuess.waitingUnnamed')}</H1>
          {allGuesses.length ? <Body>{t('drawGuess.tries', { list: triesList(allGuesses) })}</Body> : null}
          <Button title={t('drawGuess.backToGames')} variant="ghost" onPress={props.onBack} />
        </View>
      );
    }

    if (screen === 'guess') {
      const boxes = letterBoxes(props.game.state.length, props.game.state.hint);
      return (
        <View style={{ gap: spacing.md }}>
          <H1>{name ? t('drawGuess.whatNamed', { name }) : t('drawGuess.whatUnnamed')}</H1>
          {props.drawing ? <Button title={t('drawGuess.replay')} variant="ghost" onPress={() => setReplayKey((value) => value + 1)} /> : null}
          {boxes.length ? (
            <View accessibilityLabel={t('drawGuess.letters', { count: boxes.length })} style={{ flexDirection: 'row', gap: spacing.xs, flexWrap: 'wrap' }}>
              {boxes.map((letter, index) => (
                <View key={index} style={{ width: 38, height: 48, justifyContent: 'center', alignItems: 'center', borderBottomWidth: 2, borderColor: c.border }}>
                  <Text style={{ color: c.text, fontFamily: fonts.bold, fontSize: 24 }}>{letter.toUpperCase()}</Text>
                </View>
              ))}
            </View>
          ) : null}
          {boxes.length ? <Body muted>{t('drawGuess.letters', { count: boxes.length })}</Body> : null}
          <TextInput
            value={guessText}
            onChangeText={setGuessText}
            placeholder={t('drawGuess.guessPlaceholder')}
            placeholderTextColor={c.text}
            accessibilityLabel={t('drawGuess.guessInputA11y')}
            maxLength={40}
            returnKeyType="send"
            onSubmitEditing={() => {
              const text = guessText.trim();
              if (!busy && !busyRef.current && text) void move('guess', { text });
            }}
            style={{ minHeight: 52, borderWidth: 1, borderColor: c.border, borderRadius: radii.input, paddingHorizontal: spacing.md, color: c.text, backgroundColor: c.surface, fontFamily: fonts.medium, fontSize: 16 }}
          />
          <Button
            title={t('drawGuess.guess')}
            onPress={() => void move('guess', { text: guessText.trim() })}
            disabled={!guessText.trim() || busy}
          />
          {allGuesses.length ? <Body>{t('drawGuess.tries', { list: triesList(allGuesses) })}</Body> : null}
          <Body muted>{t('drawGuess.triesHint')}</Body>
          <PressableScale onPress={() => void move('give_up', {})} accessibilityLabel={t('drawGuess.giveUp')} accessibilityRole="button" style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }}>
            <Text style={{ color: c.link, fontFamily: fonts.bold, fontSize: 14 }}>{t('drawGuess.giveUp')}</Text>
          </PressableScale>
        </View>
      );
    }

    if (screen === 'drawer_waits') {
      return <View style={{ gap: spacing.md }}><H1>{name ? t('drawGuess.drawingForNamed', { name }) : t('drawGuess.drawingForUnnamed')}</H1></View>;
    }

    if (screen === 'done') {
      const result = props.game.result;
      const gaveUp = result?.gave_up === true || result?.guesses === null;
      const heading = gaveUp
        ? t('drawGuess.wordWas', { word: result?.word ?? '' })
        : result?.guesser === props.myId
          ? t('drawGuess.gotItIn', { count: result?.guesses ?? 0 })
          : name
            ? t('drawGuess.partnerGotItNamed', { name, count: result?.guesses ?? 0 })
            : t('drawGuess.partnerGotItUnnamed', { count: result?.guesses ?? 0 });
      return (
        <View style={{ gap: spacing.md }}>
          <H1>{heading}</H1>
          {gaveUp ? <Body>{t('drawGuess.noScore')}</Body> : props.teamScore != null ? <Body>{t('drawGuess.teamScore', { score: props.teamScore })}</Body> : null}
          <Button title={t('drawGuess.yourTurnToDraw')} onPress={props.onPlayAgain} />
          <Button title={t('drawGuess.backToGames')} variant="ghost" onPress={props.onBack} />
        </View>
      );
    }

    return (
      <View style={{ gap: spacing.md }}>
        <H1>{t('drawGuess.gameGone')}</H1>
        <Button title={t('drawGuess.backToGames')} onPress={props.onBack} />
      </View>
    );
  })();

  const rightPane = (
    <View style={{ gap: spacing.md, paddingBottom: spacing.xl }}>
      {rpcError ? <Body style={{ color: c.primary }}>{rpcError}</Body> : null}
      {content}
    </View>
  );

  if (props.wide) return <TwoPane showRight left={leftPane} right={rightPane} />;
  return (
    <KeyboardAvoid style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ gap: spacing.lg, paddingBottom: spacing.xl }}
        keyboardShouldPersistTaps="handled"
      >
        {leftPane}
        {rightPane}
      </ScrollView>
    </KeyboardAvoid>
  );
}
