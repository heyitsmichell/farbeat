// Card-sized error for inside a screen: a message and a "Try again" button.
import { Text, View } from 'react-native';
import { Button, Card } from '../ui';
import { useTheme } from '../theme/useTheme';
import { fonts, spacing } from '../theme/tokens';

export function InlineError({ message = "We couldn't load this just now.", onRetry, busy }: { message?: string; onRetry: () => void; busy?: boolean }) {
  const { c } = useTheme();
  return (
    <Card quiet>
      <View style={{ gap: spacing.sm }}>
        <Text accessibilityRole="alert" style={{ fontFamily: fonts.semibold, fontSize: 15, color: c.text }}>{message}</Text>
        <Button title={busy ? 'Trying…' : 'Try again'} variant="ghost" disabled={busy} onPress={onRetry} />
      </View>
    </Card>
  );
}
