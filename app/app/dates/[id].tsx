// One date night.
import { useLocalSearchParams } from 'expo-router';
import { Screen } from '../../src/ui';
import { DateDetail } from '../../src/components/dates/DateDetail';
import { usePeople } from '../../src/lib/visitHooks';

export default function DatePage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { partner } = usePeople();
  return (
    <Screen style={{ padding: 0 }}>
      <DateDetail key={id} kitId={id} partner={partner} />
    </Screen>
  );
}
