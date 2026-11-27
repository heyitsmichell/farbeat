// Deep link farbeat://vault/matches. Matches stay readable after a Pro lapse (ADR-010).
import { FlatList } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useMyCouple } from '../../src/lib/AppProvider';
import { fetchMatches } from '../../src/lib/data';
import { qk } from '../../src/sync/realtime';
import { Body, Card, H1, Screen } from '../../src/ui';

export default function Matches() {
  const { data: pair } = useMyCouple();
  const q = useQuery({ queryKey: pair ? qk.matches(pair.couple.id) : ['matches'], queryFn: () => fetchMatches(pair!.couple.id), enabled: !!pair });
  return (
    <Screen>
      <H1>Your matches</H1>
      <FlatList data={q.data ?? []} keyExtractor={(m) => m.card_id}
        ListEmptyComponent={<Body muted>Only dates you both liked appear here.</Body>}
        renderItem={({ item }) => <Card><Body>{item.date_cards?.title}</Body><Body muted>{item.date_cards?.description ?? ''}</Body></Card>} />
    </Screen>
  );
}
