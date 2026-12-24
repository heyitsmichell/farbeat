// All shared visit-fund entries.
import { useEffect, useRef } from 'react';
import { FlatList, View } from 'react-native';
import { useRouter } from 'expo-router';
import { BackRow } from '../../../src/components/PlaceholderScreen';
import { InlineError } from '../../../src/components/InlineError';
import { FundEntryRow } from '../../../src/components/visit/FundEntryRow';
import { H1, LoadingSkeleton, Screen } from '../../../src/ui';
import { useFundUndo } from '../../../src/lib/useFundUndo';
import { useFund, usePeople } from '../../../src/lib/visitHooks';
import { newestOwnEntry } from '../../../src/lib/fundLogic';
import { friendlyError } from '../../../src/lib/errors';
import { useTheme } from '../../../src/theme/useTheme';
import { spacing } from '../../../src/theme/tokens';

export default function FundEntries() {
  const { c } = useTheme();
  const query = useFund();
  const people = usePeople();
  const undo = useFundUndo();
  const fund = query.data?.fund;
  const entries = query.data?.entries ?? [];
  const newestOwnId = newestOwnEntry(entries, people.myId)?.id;
  const router = useRouter();
  const gone = !!query.data && !query.data.fund && !query.isError;
  const left = useRef(false);
  useEffect(() => {
    if (!gone || left.current) return;
    left.current = true;
    router.dismissTo('/visit/fund' as never);
  }, [gone, router]);

  if (!query.data) {
    return <Screen>
      <BackRow />
      <H1>What you put aside</H1>
      {query.isError ? <InlineError message={friendlyError(query.error)} busy={query.isFetching} onRetry={() => void query.refetch()} /> : <LoadingSkeleton rows={4} />}
    </Screen>;
  }

  return <Screen style={{ padding: 0 }}>
    <FlatList
      data={entries}
      keyExtractor={(entry) => entry.id}
      contentContainerStyle={{ paddingHorizontal: spacing.lg, paddingBottom: spacing.xl }}
      ListHeaderComponent={<View style={{ paddingTop: spacing.md }}>
        <BackRow />
        <H1>What you put aside</H1>
        {undo.error ? <InlineError message={undo.error} onRetry={() => { undo.clearError(); void query.refetch(); }} /> : null}
      </View>}
      ItemSeparatorComponent={() => <View style={{ height: 1, backgroundColor: c.border }} />}
      renderItem={({ item }) => <FundEntryRow entry={item} myId={people.myId} partner={people.partner ?? 'Your person'} currency={fund?.currency ?? 'USD'} hidden={!!fund?.percent_only} newestOwnId={newestOwnId} onUndo={undo.undo} disabled={undo.busy} />}
    />
  </Screen>;
}
