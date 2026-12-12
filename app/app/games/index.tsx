import { ScrollView, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { BackRow } from '../../src/components/PlaceholderScreen';
import { Body, Button, Card, H1, LoadingSkeleton, PressableScale, Screen } from '../../src/ui';
import { useTheme } from '../../src/theme/useTheme';
import { fonts, spacing } from '../../src/theme/tokens';
import { useT } from '../../src/i18n';
import { buildGameSections, finishedGameRowText, finishedGameTimeText, gameRowText, translatedGameNameKey, type GameRow } from '../../src/lib/games';
import { useGameTally, useGames, useHideGameTally, useLadderToday, useMyGameId } from '../../src/lib/gamesHooks';
import { tallyLine } from '../../src/lib/games';
import { friendlyError } from '../../src/lib/errors';
import { useMyCouple } from '../../src/lib/AppProvider';
import { ProChip } from '../../src/components/ProBits';
import { useGameRounds } from '../../src/lib/moments4bHooks';

export default function GamesIndex() {
  const t = useT(); const { c } = useTheme(); const router = useRouter(); const id = useMyGameId();
  const pair = useMyCouple();
  const game = useGameRounds();
  const games = useGames(); const ladder = useLadderToday(); const tally = useGameTally(); const hidden = useHideGameTally();
  const active = (games.data ?? []).filter((g) => g.status === 'open');
  const now = Date.now();
  const recentCutoff = now - 7 * 24 * 60 * 60 * 1000;
  const finished = (games.data ?? []).filter((g) => g.status === 'done' && g.finished_at != null && Date.parse(g.finished_at) >= recentCutoff)
    .sort((a, b) => Date.parse(b.finished_at!) - Date.parse(a.finished_at!)).slice(0, 5);
  const answered = new Set(active.filter((g) => g.kind === 'remember' && g.state.answered?.includes(id ?? '')).map((g) => g.id));
  const sections = buildGameSections(active, id ?? '', answered, ladder.data ?? null);
  const partnerNames = { subject: pair.data?.partner?.display_name ?? t('games.partnerTheyCap'), object: pair.data?.partner?.display_name ?? t('games.partnerThem') };
  const line = tallyLine(tally.data, id ?? '', pair.data?.partner?.id ?? null, pair.data?.partner?.display_name ?? t('games.partnerThey'), hidden);
  const row = (g: GameRow, isFinished = false) => {
    const copy = isFinished ? finishedGameRowText(g) : gameRowText(g, id ?? '', partnerNames, g.kind === 'ladder' ? ladder.data?.mine?.steps : undefined);
    const copyText = copy.suffix ? `${t(copy.key, copy.params)} · ${t(copy.suffix.key, copy.suffix.params)}` : t(copy.key, copy.params);
    const relativeTime = isFinished && g.finished_at ? finishedGameTimeText(g.finished_at, now) : null;
    const label = relativeTime ? `${copyText} · ${t(relativeTime.key, relativeTime.params)}` : copyText;
    const title = t(`games.${translatedGameNameKey(g.kind)}` as never);
    return <PressableScale key={g.id} onPress={() => router.push(!isFinished && g.kind === 'ladder' ? '/games/ladder' as never : `/games/${g.id}` as never)} accessibilityLabel={`${title}. ${label}`} accessibilityRole="link" style={{ marginBottom: spacing.sm }}><Card quiet style={{ marginBottom: 0 }}><Text style={{ fontFamily: fonts.bold, fontSize: 17, color: c.text }}>{title}</Text><Body muted>{label}</Body></Card></PressableScale>;
  };
  const section = (title: string, rows: GameRow[], finishedRows = false) => rows.length ? <View style={{ marginTop: spacing.md }}><Text accessibilityRole="header" style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 1, color: c.textMuted, marginBottom: spacing.sm }}>{title}</Text>{rows.map((g) => row(g, finishedRows))}</View> : null;
  return <Screen><BackRow/><ScrollView contentContainerStyle={{ paddingBottom: spacing.xl }}><H1>{t('games.title')}</H1>
    {line ? <Body muted>{t(line.key, line.params)}</Body> : null}
    {games.isError ? <Body>{friendlyError(games.error)}</Body> : null}
    {tally.isError ? <Body>{friendlyError(tally.error)}</Body> : null}
    {games.isLoading ? <LoadingSkeleton rows={3} /> : <>
      {section(t('games.yourTurn'), sections.yourTurn)}
      {section(t('games.waitingOn', { name: (pair.data?.partner?.display_name ?? t('games.partnerThem')).toLocaleUpperCase() }), sections.waiting)}
      {section(t('games.justFinished'), finished, true)}
    </>}
    <View style={{ marginTop: spacing.lg }}><Text accessibilityRole="header" style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 1, color: c.textMuted, marginBottom: spacing.sm }}>{t('games.startGame')}</Text>
      {[['draw_guess', t('games.draw'), 'games.drawLine'], ['ladder', t('games.ladder'), 'games.ladderLine'], ['guess', t('games.guess'), game.theirs ? 'games.guessAsked' : 'games.guessLine'], ['remember', t('games.remember'), 'games.rememberLine'], ['twenty', t('games.twenty'), 'games.twentyLine'], ['hunt', t('games.hunt'), 'games.huntLine'], ['story', t('games.story'), 'games.storyLine']].map(([kind,title,desc]) => {
        const description = desc === 'games.guessAsked' ? t(desc as never, { name: pair.data?.partner?.display_name ?? t('games.partnerTheyCap') }) : t(desc as never);
        return <PressableScale key={kind} onPress={() => router.push(kind === 'ladder' ? '/games/ladder' as never : kind === 'guess' ? '/guess' as never : `/games/new/${kind}` as never)} accessibilityRole="link" accessibilityLabel={`${title}. ${description}`} style={{ marginBottom: spacing.sm }}><Card quiet style={{ marginBottom: 0 }}><View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}><Text style={{ fontFamily: fonts.bold, fontSize: 17, color: c.text }}>{title}</Text>{['remember','twenty','hunt','story'].includes(kind) ? <ProChip label={t('games.pro')} /> : null}</View><Body muted>{description}</Body></Card></PressableScale>;
      })}
      <PressableScale onPress={()=>router.push('/games/stories' as never)} accessibilityRole="link" accessibilityLabel={t('games.stories')} style={{marginTop:spacing.xs}}><Card quiet style={{marginBottom:0}}><View style={{flexDirection:'row',justifyContent:'space-between',alignItems:'center'}}><Text style={{fontFamily:fonts.bold,fontSize:16,color:c.text}}>{t('games.stories')}</Text><ProChip label={t('games.pro')}/></View></Card></PressableScale>
    </View></ScrollView></Screen>;
}
