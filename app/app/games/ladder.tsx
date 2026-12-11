import { useState } from 'react';
import { Text, View, useWindowDimensions } from 'react-native';
import { BackRow } from '../../src/components/PlaceholderScreen';
import { LadderBoard } from '../../src/components/games/LadderBoard';
import { LadderResult } from '../../src/components/games/LadderResult';
import { Body, Button, H1, Screen } from '../../src/ui';
import { useTheme } from '../../src/theme/useTheme';
import { fonts, spacing } from '../../src/theme/tokens';
import { useT } from '../../src/i18n';
import { useForfeitCards, useGameActions, useGames, useLadderToday, useMyGameId } from '../../src/lib/gamesHooks';
import { friendlyError, errorCode } from '../../src/lib/errors';
import { useMyCouple } from '../../src/lib/AppProvider';

export default function DailyLadder() {
  const t = useT(); const { c } = useTheme(); const { width } = useWindowDimensions(); const wide = width >= 840; const today = useLadderToday(); const games = useGames(); const cards = useForfeitCards(); const act = useGameActions(); const me = useMyGameId(); const pair = useMyCouple();
  const [err, setErr] = useState<unknown>(null); const [badIndex, setBadIndex] = useState<number | null>(null);
  const data = today.data; const row = (games.data ?? []).find((g) => g.kind === 'ladder' && g.ladder_day === data?.day);
  const partnerName = pair.data?.partner?.display_name ?? null;
  const submit = async (chain: string[]) => { setErr(null); setBadIndex(null); try { await act.ladder(chain); } catch (e) { setErr(e); if (errorCode(e) === 'INVALID_STEPS') { const detail = Number((e as { details?: unknown }).details); setBadIndex(Number.isInteger(detail) ? detail : chain.length - 1); } } };
  const loadError = today.error ?? err;
  const gone = errorCode(today.error) === 'NO_PUZZLE_TODAY';
  const wait = data?.mine && !data.partner_done && !data.result;
  const retry = () => { void Promise.all([today.refetch(), games.refetch()]); };
  return <Screen wide={wide}><BackRow/>
    {gone ? <View style={{ flex: 1, justifyContent: 'center', gap: spacing.md }}><H1>{t('games.noPuzzleTitle')}</H1><Body muted>{t('games.noPuzzleBody')}</Body></View> : data?.result && games.isError ? <View style={{ gap: spacing.md }}><Text accessibilityRole="alert" style={{ color: c.warning, fontFamily: fonts.medium }}>{friendlyError(games.error)}</Text><Button title={t('games.tryAgain')} variant="ghost" onPress={retry}/></View> : !data ? <View style={{ flex: 1, justifyContent: 'center', gap: spacing.md }}>{loadError ? <Text accessibilityRole="alert" style={{ color: c.warning, fontFamily: fonts.medium }}>{friendlyError(loadError)}</Text> : <Body muted>{t('games.loading')}</Body>}{today.isError ? <Button title={t('games.tryAgain')} variant="ghost" onPress={retry}/>:null}</View> : data.result && !row ? <Body muted>{t('games.loading')}</Body> : data.result && row ? <LadderResult game={{ ...row, result: data.result }} myId={me ?? ''} partnerName={partnerName} cards={cards.data ?? []} /> : wait ? <View style={{ flex: 1, justifyContent: 'center', gap: spacing.md }}><H1>{t('games.ladderTitle', { num: data.num })}</H1><Body>{t('games.waitingLadder', { count: data.mine?.steps ?? 0, name: partnerName ?? t('games.partnerThey') })}</Body></View> : <>
      <H1>{t('games.ladderTitle', { num: data.num })}</H1><Body muted>{t('games.ladderRules')}</Body>
      {row?.result ? <LadderResult game={row} myId={me ?? ''} partnerName={partnerName} cards={cards.data ?? []} /> : <LadderBoard start={data.start_word} end={data.end_word} minSteps={data.min_steps} busy={act.busy} invalidIndex={badIndex} onClearInvalid={() => setBadIndex(null)} onSubmit={submit} />}
      {loadError && !gone ? <Text accessibilityRole="alert" style={{ color: c.warning, fontFamily: fonts.medium }}>{friendlyError(loadError)}</Text> : null}
    </>}
  </Screen>;
}
