import { Share, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Body, Button, Card } from '../../ui';
import { useTheme } from '../../theme/useTheme';
import { fonts, spacing } from '../../theme/tokens';
import { useT } from '../../i18n';
import type { GameRow } from '../../lib/games';

type LadderResultData = { num: number; steps: Record<string, string[]>; counts: Record<string, number>; winner: string | null; forfeit?: { card?: string; custom?: string; by: string } };
export function LadderPathCard({ words, label }: { words: string[]; label: string }) {
  const {c}=useTheme();
  return <Card quiet style={{flex:1}}><Text style={{fontFamily:fonts.bold,color:c.text}}>{label}</Text><View style={{flexDirection:'row',flexWrap:'wrap',gap:spacing.xs,marginVertical:spacing.sm}}>{words.map((word,i)=><Text key={`${word}-${i}`} style={{fontFamily:fonts.bold,color:c.text}}>{word.toUpperCase()}</Text>)}</View></Card>;
}
export function LadderResult({ game, myId, partnerName, cards = [] }: { game: GameRow; myId: string; partnerName: string | null; cards?: { id: string; title: string; route: string }[] }) {
  const t = useT(); const { c } = useTheme(); const router = useRouter(); const r = game.result as LadderResultData | null;
  if (!r) return null;
  const otherId = Object.keys(r.steps ?? {}).find((id) => id !== myId) ?? '';
  const mine = r.steps?.[myId] ?? []; const theirs = r.steps?.[otherId] ?? [];
  const myCount = r.counts?.[myId] ?? Math.max(0, mine.length - 1); const theirCount = r.counts?.[otherId] ?? Math.max(0, theirs.length - 1);
  const name = partnerName ?? t('games.partnerThem'); const isWinner = r.winner === myId; const forfeit = r.forfeit;
  const card = forfeit?.card ? cards.find((x) => x.id === forfeit.card) : null;
  const forfeitText = forfeit?.custom ?? card?.title ?? '';
  const onShare = () => { void Share.share({ message: t('games.shareText', { num: r.num, count: myCount }) }).catch(() => {}); };
  return <View style={{ gap: spacing.md }}>
    <Text accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 26, color: c.text }}>{t('games.bothFinished')}</Text>
    <View style={{ flexDirection: 'row', gap: spacing.sm }}>
      {[{ label: t('games.you'), words: mine, count: myCount }, { label: partnerName ?? t('games.partnerTheyCap'), words: theirs, count: theirCount }].map((p) => <Card key={p.label} quiet style={{ flex: 1 }}><Text style={{ fontFamily: fonts.bold, color: c.text }}>{p.label}</Text><Text style={{ fontFamily: fonts.medium, color: c.text, marginVertical: spacing.sm }}>{p.words.join(' → ')}</Text><Body muted>{t('games.steps', { count: p.count })}</Body></Card>)}
    </View>
    <Body>{t('games.ladderSummary', { num: r.num, mine: myCount, name: partnerName ?? t('games.partnerThem'), theirs: theirCount })}</Body>
    <Body>{r.winner == null ? t('games.tie') : isWinner ? t('games.shorterPathMine', { name }) : t('games.shorterPathTheirs', { name: partnerName ?? t('games.partnerTheyCap') })}</Body>
    {forfeit ? <Card quiet><Body>{t('games.picked', { picker: forfeit.by === myId ? t('games.you') : partnerName ?? t('games.partnerTheyCap'), forfeit: forfeitText })}</Body>{forfeit.by !== myId && card?.route ? <Button title={t('games.doIt')} onPress={() => router.push(card.route as never)} /> : null}</Card> : null}
    {!forfeit && isWinner ? <Button title={t('games.pickForfeit', { name })} onPress={() => router.push(`/games/forfeit/${game.id}` as never)} /> : null}
    <Button title={t('games.share')} variant="ghost" onPress={onShare} />
  </View>;
}
