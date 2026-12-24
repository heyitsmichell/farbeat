// The memories added during one past visit, newest first.
import { FlatList } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Images } from 'lucide-react-native';
import { Body, Button, Card, EmptyState, H1, LoadingSkeleton, Screen } from '../../src/ui';
import { BackRow } from '../../src/components/PlaceholderScreen';
import { InlineError } from '../../src/components/InlineError';
import { MemoryRow } from '../../src/components/MemoryRow';
import { friendlyError } from '../../src/lib/errors';
import { fetchMemoriesBetween, memoryPhotoUrls } from '../../src/lib/memoriesApi';
import { OFFLINE_TEXT, offlineNoData } from '../../src/lib/queryState';
import { visitDates, visitHeading, visitLines } from '../../src/lib/visitHistory';
import { useVisitHistory } from '../../src/lib/visitHistoryQuery';
import { spacing } from '../../src/theme/tokens';

export default function VisitMemories() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { q: history, coupleId } = useVisitHistory();
  const visit = history.data?.visits.find((v) => v.id === id);
  const from = visit?.arrive ?? '';
  const to = visit?.leave ?? '';
  const q = useQuery({
    // Under the memories key, so adding, editing or deleting a memory refreshes it.
    queryKey: ['memories', coupleId, 'between', from, to],
    queryFn: () => fetchMemoriesBetween(coupleId!, from, to),
    enabled: !!coupleId && !!from && !!to,
  });
  const items = q.data ?? [];
  const paths = items.filter((m) => m.kind === 'photo' && m.storage_path).map((m) => m.storage_path as string);
  const thumbs = useQuery({ queryKey: ['memory-thumbs', paths.join('|')], queryFn: () => memoryPhotoUrls(paths), enabled: paths.length > 0, staleTime: 5 * 60_000 });
  const found = !!from && !!to;
  // Only a history that loaded can say the visit is not there.
  const missing = !!history.data && !found;
  const count = visitLines({ nights: null, ideas_done: 0, memories: items.length })[0];
  const failed = !history.data && history.isError ? history : q.isError ? q : null;

  let empty: React.ReactElement | undefined;
  if (missing) {
    empty = (
      <Card>
        <Body style={{ textAlign: 'center' }}>We couldn’t find that visit.</Body>
        <Button title="Our visits" onPress={() => router.replace('/visit/history' as never)} />
      </Card>
    );
  } else if (!failed) {
    if (offlineNoData(q)) empty = <EmptyState icon={Images} text={OFFLINE_TEXT} />;
    else if (!q.data) empty = <LoadingSkeleton rows={3} />;
    else empty = <Body muted style={{ textAlign: 'center', marginTop: spacing.xl }}>No memories from this visit any more.</Body>;
  }

  return (
    <Screen style={{ padding: 0 }}>
      <FlatList
        data={found ? items : []}
        keyExtractor={(m) => m.id}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ padding: spacing.lg }}
        renderItem={({ item }) => <MemoryRow item={item} uri={item.storage_path ? thumbs.data?.[item.storage_path] : undefined} />}
        ListHeaderComponent={
          <>
            <BackRow />
            {visit && found ? (
              <>
                <H1 style={{ marginBottom: spacing.xs }}>{visitHeading(visit).heading}</H1>
                <Body muted style={{ marginBottom: spacing.md }}>{[visitDates(visit), count].filter(Boolean).join(' · ')}</Body>
              </>
            ) : null}
            {failed ? <InlineError message={friendlyError(failed.error)} onRetry={() => void failed.refetch()} busy={failed.isFetching} /> : null}
          </>
        }
        ListEmptyComponent={empty}
      />
    </Screen>
  );
}
