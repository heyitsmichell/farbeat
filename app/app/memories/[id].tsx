// Memory detail: big photo, caption, who added it and when. The author can edit the caption and date, or delete it.
import { useLocalSearchParams } from 'expo-router';
import { Screen } from '../../src/ui';
import { MemoryDetailView } from '../../src/components/MemoryDetailView';

export default function MemoryDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <Screen>
      <MemoryDetailView id={id} />
    </Screen>
  );
}
