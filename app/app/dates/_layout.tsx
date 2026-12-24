// Everything under /dates is closed until date nights are live: any link into it lands on Together.
import { Redirect, Stack } from 'expo-router';
import { DATE_NIGHTS_LIVE } from '../../src/lib/dates';
import { useTheme } from '../../src/theme/useTheme';

export default function DatesLayout() {
  const { c } = useTheme();
  if (!DATE_NIGHTS_LIVE) return <Redirect href={'/(tabs)/together' as never} />;
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg } }} />;
}
