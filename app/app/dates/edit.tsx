// Edit or delete one of our own date nights.
import { Redirect, useLocalSearchParams } from 'expo-router';
import { DateEditor } from '../../src/components/dates/DateEditor';

export default function EditDate() {
  const { kit } = useLocalSearchParams<{ kit?: string }>();
  return kit ? <DateEditor key={kit} kitId={kit} /> : <Redirect href={'/dates' as never} />;
}
