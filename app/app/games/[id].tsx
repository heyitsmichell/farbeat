import { useEffect, useRef, useState } from 'react';
import { AppState, Modal, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { BackRow } from '../../src/components/PlaceholderScreen';
import { DrawGuessGame, type DrawGuessGameProps } from '../../src/components/games/DrawGuessGame';
import { RememberGame } from '../../src/components/games/RememberGame';
import { LadderResult } from '../../src/components/games/LadderResult';
import { HuntGame } from '../../src/components/games/HuntGame';
import { TwentyGame } from '../../src/components/games/TwentyGame';
import { StoryGame, type StoryLine } from '../../src/components/games/StoryGame';
import { Body, Button, H1, PressableScale, Screen } from '../../src/ui';
import { useTheme } from '../../src/theme/useTheme';
import { fonts, spacing } from '../../src/theme/tokens';
import { useT } from '../../src/i18n';
import { useGame, useGameActions, useGameMoves, useGameTally, useMyGameId, useForfeitCards, useTwentySecret } from '../../src/lib/gamesHooks';
import { useMyCouple } from '../../src/lib/AppProvider';
import { useMyProfile } from '../../src/lib/phase2Hooks';
import { startGameWithId } from '../../src/lib/gamesApi';
import { friendlyError } from '../../src/lib/errors';
import { isCheckingMoves } from '../../src/lib/games';
import type { GameStroke } from '../../src/components/games/DrawGuessGame';
import { useModalUp } from '../../src/lib/useModalUp';

/** True while the cached game may be out of date: its first refetch since opening, or since the app came back to the front. */
function useCheckingMoves(id: string, gameQ: ReturnType<typeof useGame>, movesQ: ReturnType<typeof useGameMoves>): boolean {
  const [first, setFirst] = useState(() => ({ id, pending: gameQ.data != null }));
  if (first.id !== id) setFirst({ id, pending: gameQ.data != null });
  const fetchStatuses = [gameQ.fetchStatus, movesQ.fetchStatus];
  const fetching = fetchStatuses.includes('fetching');
  // Success, failure or a paused (offline) fetch ends it, so later background refetches stay quiet.
  useEffect(() => { if (first.pending && !fetching) setFirst((f) => ({ ...f, pending: false })); }, [first.pending, fetching]);
  const latest = useRef({ id, gameQ, movesQ });
  latest.current = { id, gameQ, movesQ };
  useEffect(() => {
    let away = false;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') away = true;
      if (state !== 'active' || !away) return;
      away = false;
      const now = latest.current;
      if (now.gameQ.data?.status !== 'open') return;
      // Refetch here so there is always a first refetch to wait for, even if the cache still counts as fresh.
      void now.gameQ.refetch();
      void now.movesQ.refetch();
      setFirst({ id: now.id, pending: true });
    });
    return () => sub.remove();
  }, []);
  return isCheckingMoves({ firstRefetch: first.pending && first.id === id, status: gameQ.data?.status, fetchStatuses });
}

export default function GameDetail() {
  const t = useT(); const { c } = useTheme(); const router = useRouter(); const { id = '' } = useLocalSearchParams<{ id: string }>(); const { width } = useWindowDimensions();
  const wide = width >= 840; const gameQ = useGame(id); const movesQ = useGameMoves(id); const tally = useGameTally(); const me = useMyGameId() ?? ''; const pair = useMyCouple(); const profile = useMyProfile(); const actions = useGameActions(); const cards = useForfeitCards();
  const [choices, setChoices] = useState<DrawGuessGameProps['choices']>(null); const [err, setErr] = useState<unknown>(null); const [confirm, setConfirm] = useState(false); useModalUp(confirm, () => setConfirm(false));
  const game = gameQ.data;
  const checking = useCheckingMoves(id, gameQ, movesQ);
  const secretQ = useTwentySecret(id, !!game && game.kind==='twenty' && game.status==='open' && game.state.holder===me);
  useEffect(() => { if (game?.status === 'open' && game.kind === 'draw_guess' && game.state.phase === 'pick' && game.state.drawer === me) void startGameWithId(game.id, 'draw_guess').then((x) => setChoices(Array.isArray(x.choices) ? x.choices as DrawGuessGameProps['choices'] : null)).catch(setErr); }, [game?.id, game?.kind, game?.status, game?.state.phase, game?.state.drawer, me]);
  const back = () => router.replace('/games' as never);
  const gone = (!!game && game.status === 'cancelled') || (gameQ.isSuccess && !game);
  const onMove: DrawGuessGameProps['onMove'] = async (kind, payload) => { try { setErr(null); return await actions.move(id, kind, payload); } catch (e) { setErr(e); throw e; } };
  const startAgain = async () => { try { const g = await actions.start('draw_guess'); if (typeof g.id === 'string') router.replace(`/games/${g.id}` as never); } catch (e) { setErr(e); } };
  const drawingMove = (movesQ.data ?? []).filter((m) => m.kind === 'draw').at(-1);
  const drawing = drawingMove?.payload as { strokes: GameStroke[]; fills: unknown[] } | undefined;
  const guesses = (movesQ.data ?? []).filter((m) => m.kind === 'guess').map((m) => String(m.payload.text ?? ''));
  const content = gone ? <View style={{ flex: 1, justifyContent: 'center', gap: spacing.md }}><H1>{t('games.gone')}</H1><Button title={t('games.back')} onPress={back}/></View>
    : !game ? <Body muted>{t('games.loading')}</Body>
    : game.kind === 'draw_guess' ? <DrawGuessGame game={game as DrawGuessGameProps['game']} myId={me} partnerName={pair.data?.partner?.display_name ?? null} choices={choices} drawing={drawing ?? null} guesses={guesses} teamScore={tally.data?.team_draws ?? null} wide={wide} onMove={onMove} onPlayAgain={() => void startAgain()} onBack={back}/>
    : game.kind === 'remember' ? <RememberGame key={game.id} game={game} myId={me} partnerName={pair.data?.partner?.display_name ?? null} onAnswer={(answers) => actions.move(id, 'answer', { answers })} onPlayAgain={() => router.replace('/games/new/remember' as never)} onBack={back} wide={wide}/>
    : game.kind === 'twenty' ? <TwentyGame game={game as never} moves={(movesQ.data??[]) as never} secret={secretQ.data??null} myId={me} partnerName={pair.data?.partner?.display_name??null} wide={wide} checking={checking} onMove={(kind,payload)=>actions.move(id,kind,payload)} onPlayAgain={()=>router.replace('/games/new/twenty' as never)} onBack={back}/>
    : game.kind === 'hunt' ? <HuntGame game={game} myId={me} partnerName={pair.data?.partner?.display_name??null} wide={wide} onBack={back}/>
    : game.kind === 'story' ? <StoryGame game={game as never} lines={(movesQ.data??[]).filter(m=>m.kind==='line').map(m=>({user_id:m.user_id,text:String(m.payload.text??''),created_at:m.created_at})) as StoryLine[]} myId={me} myName={profile.data?.display_name??null} partnerName={pair.data?.partner?.display_name??null} wide={wide} onMove={(kind,payload)=>actions.move(id,kind,payload)} onBack={back}/>
    : <LadderResult game={game} myId={me} partnerName={pair.data?.partner?.display_name ?? null} cards={cards.data ?? []}/>;
  return <Screen wide={wide}><BackRow/>
    {game && !gone && game.status === 'open' && (game.kind === 'draw_guess' || game.kind === 'remember') ? <View style={{ alignItems: 'flex-end' }}><PressableScale onPress={() => setConfirm(true)} accessibilityRole="button" accessibilityLabel={t('games.cancel')} style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.sm }}><Text style={{ fontFamily: fonts.bold, color: c.link }}>{t('games.cancel')}</Text></PressableScale></View> : null}
    {gameQ.isLoading ? <Body muted>{t('games.loading')}</Body> : null}
    {gameQ.isError || movesQ.isError || tally.isError || secretQ.isError || err ? <Text accessibilityRole="alert" style={{ color: c.warning, fontFamily: fonts.medium, marginBottom: spacing.sm }}>{friendlyError(err ?? gameQ.error ?? movesQ.error ?? tally.error ?? secretQ.error)}</Text> : null}
    {checking && game?.kind !== 'twenty' ? <Text style={{ color: c.textMuted, fontFamily: fonts.medium, fontSize: 13, marginBottom: spacing.sm }}>{t('games.checkingMoves')}</Text> : null}
    <View style={{ flex: 1 }}>{content}</View>
    <Modal transparent visible={confirm} animationType="fade" onRequestClose={() => setConfirm(false)}>
      <Pressable accessibilityRole="button" accessibilityLabel={t('games.keepPlaying')} onPress={() => setConfirm(false)} style={{ flex: 1, justifyContent: 'flex-end' }}>
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: c.text, opacity: 0.45 }]} />
        <Pressable accessible={false} onPress={() => {}} style={{ backgroundColor: c.bg, borderTopLeftRadius: 26, borderTopRightRadius: 26, padding: spacing.lg, gap: spacing.sm }}>
          <H1>{t('games.cancelConfirmTitle')}</H1><Body>{t('games.cancelConfirmBody')}</Body>
          <Button title={t('games.cancelConfirm')} onPress={() => { setConfirm(false); void actions.cancel(id).then(back).catch(setErr); }}/><Button title={t('games.keepPlaying')} variant="ghost" onPress={() => setConfirm(false)}/>
        </Pressable>
      </Pressable>
    </Modal>
  </Screen>;
}
