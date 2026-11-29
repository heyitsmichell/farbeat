// Tiny stand-in for features that arrive later: title, a Mochi, one warm line, a way back.
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Body, H1, IconButton, Screen } from '../ui';
import { Mochi } from './Mochi';
import { BackIcon } from './icons';
import { spacing } from '../theme/tokens';

export function BackRow() {
  const router = useRouter();
  return <View style={{ flexDirection: 'row', marginBottom: spacing.xs }}><IconButton icon={BackIcon} label="Back" role="link" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} /></View>;
}

export function PlaceholderScreen({ title, line, children }: { title: string; line: string; children?: React.ReactNode }) {
  return (
    <Screen>
      <BackRow />
      <H1 style={{ marginTop: spacing.md }}>{title}</H1>
      <View style={{ alignItems: 'center', marginVertical: spacing.xl }}><Mochi mood="happy" size={110} /></View>
      <Body style={{ textAlign: 'center' }}>{line}</Body>
      {children}
    </Screen>
  );
}
