// Our visits: the ones already behind us, newest first.
import { FlatList, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Body, H1, LoadingSkeleton, PressableScale, Screen, StickerTile, TileText } from '../../src/ui';
import { BackRow } from '../../src/components/PlaceholderScreen';
import { InlineError } from '../../src/components/InlineError';
import { ProChip } from '../../src/components/ProBits';
import { PastVisitCard, tiltAt } from '../../src/components/visit/PastVisitCard';
import { friendlyError } from '../../src/lib/errors';
import { olderTitle, pastelAt } from '../../src/lib/visitHistory';
import { useVisitHistory } from '../../src/lib/visitHistoryQuery';
import { fonts, spacing } from '../../src/theme/tokens';

export default function VisitHistory() {
  const router = useRouter();
  const { q, pro, known } = useVisitHistory();
  const visits = q.data?.visits ?? [];
  const older = q.data?.older_count ?? 0;
  const free = known && !pro; // while Pro is unknown: no badge and no locked tile
  // Loading and errors must never read as "no visits"; with only hidden visits the footer speaks.
  let empty: React.ReactElement | undefined;
  if (!q.data) {
    if (!q.isError) empty = <LoadingSkeleton rows={3} />;
  } else if (!q.isError && older === 0) {
    empty = <Body muted style={{ textAlign: 'center', marginTop: spacing.xl }}>Your visits will gather here. The first one appears after you’ve been together.</Body>;
  }

  return (
    <Screen style={{ padding: 0 }}>
      <FlatList
        data={visits}
        keyExtractor={(v) => v.id}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ padding: spacing.lg }}
        renderItem={({ item, index }) => <PastVisitCard visit={item} index={index} badge={free && index === 0 ? 'Free for everyone' : undefined}
          onPress={() => router.push({ pathname: '/visit/memories', params: { id: item.id } } as never)} />}
        ListHeaderComponent={
          <>
            <BackRow />
            <H1>Our visits</H1>
            {q.isError ? <InlineError message={friendlyError(q.error)} onRetry={() => void q.refetch()} busy={q.isFetching} /> : null}
          </>
        }
        ListEmptyComponent={empty}
        ListFooterComponent={
          free && older > 0 ? (
            <PressableScale onPress={() => router.push('/paywall' as never)} haptic accessibilityRole="link" accessibilityLabel={`${olderTitle(older)}. See them all with Farbeat Pro`}>
              <StickerTile pastel={pastelAt(visits.length)} style={[{ padding: spacing.lg, gap: spacing.xs, marginBottom: spacing.xl }, tiltAt(visits.length)]}>
                <TileText style={{ fontFamily: fonts.display, fontSize: 24 }}>{olderTitle(older)}</TileText>
                <TileText style={{ fontFamily: fonts.medium, fontSize: 14 }}>See them all with Farbeat Pro</TileText>
                <View style={{ alignSelf: 'flex-end' }}><ProChip label="Pro" /></View>
              </StickerTile>
            </PressableScale>
          ) : undefined
        }
      />
    </Screen>
  );
}
