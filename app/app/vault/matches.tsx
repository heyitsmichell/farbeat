// Deep link farbeat://vault/matches. Matches stay readable after a Pro lapse (ADR-010).
import { FlatList } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useMyCouple } from '../../src/lib/AppProvider';
import { fetchMatches } from '../../src/lib/data';
import { qk } from '../../src/sync/realtime';
import { Body, Card, EmptyState, H1, LoadingSkeleton, Screen } from '../../src/ui';
import { BackRow } from '../../src/components/PlaceholderScreen';
import { CalendarHeart } from 'lucide-react-native';
import { OFFLINE_TEXT, offlineNoData } from '../../src/lib/queryState';
import { DATE_NIGHTS_LIVE } from '../../src/lib/dates';
import { GuidedRow } from '../../src/components/dates/Entries';

export default function Matches() {
  const { data: pair } = useMyCouple();
  const q = useQuery({ queryKey: pair ? qk.matches(pair.couple.id) : ['matches'], queryFn: () => fetchMatches(pair!.couple.id), enabled: !!pair });
  return (
    <Screen>
      <BackRow />
      <H1>Your matches</H1>
      {q.isLoading ? <LoadingSkeleton rows={2} /> : offlineNoData(q) ? <EmptyState icon={CalendarHeart} text={OFFLINE_TEXT} /> : q.isError ? <EmptyState icon={CalendarHeart} text="We couldn’t load your matches. Try again." actionLabel="Try again" onAction={() => void q.refetch()} /> : <FlatList data={q.data ?? []} keyExtractor={(m) => m.card_id}
        ListEmptyComponent={<Body muted>Only dates you both liked appear here.</Body>}
        renderItem={({ item }) => (
          <Card>
            <Body>{item.date_cards?.title}</Body><Body muted>{item.date_cards?.description ?? ''}</Body>
            {DATE_NIGHTS_LIVE && item.date_cards?.kit_id ? <GuidedRow kitId={item.date_cards.kit_id} /> : null}
          </Card>
        )} />}
    </Screen>
  );
}
