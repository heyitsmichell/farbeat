import { Text } from 'react-native';
import { useRouter } from 'expo-router';
import { useTheme } from '../../theme/useTheme';
import { fonts, spacing } from '../../theme/tokens';
import { Card, PressableScale } from '../../ui';
import { useT } from '../../i18n';
import { buildGameSections, translatedGameNameKey } from '../../lib/games';
import { useGames, useLadderToday, useMyGameId } from '../../lib/gamesHooks';

export function GamesTurnCard() {
  const t = useT(); const { c } = useTheme(); const router = useRouter();
  const me = useMyGameId(); const games = useGames(); const ladder = useLadderToday();
  const sections = buildGameSections(games.data ?? [], me ?? '', new Set((games.data ?? []).filter((g) => g.kind === 'remember' && g.state.answered?.includes(me ?? '')).map((g) => g.id)), ladder.data ?? null);
  const g = sections.yourTurn[0];
  if (!g) return null;
  const title = t('games.hubYourTurn', { game: t(`games.${translatedGameNameKey(g.kind)}` as never) });
  return <PressableScale onPress={() => router.push(g.kind === 'ladder' ? '/games/ladder' as never : `/games/${g.id}` as never)} accessibilityLabel={title} accessibilityRole="link" style={{ marginBottom: spacing.sm }}>
    <Card quiet style={{ marginBottom: 0, minHeight: 52, justifyContent: 'center' }}><Text style={{ fontFamily: fonts.bold, fontSize: 14, color: c.text }}>{title}</Text></Card>
  </PressableScale>;
}
