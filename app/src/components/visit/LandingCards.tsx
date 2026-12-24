// Today after a visit: "plan a proper call" and "plan the next one".
import { Text, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { Button, Card, PressableScale, StickerTile, TileText } from '../../ui';
import { useTheme } from '../../theme/useTheme';
import { fonts, spacing } from '../../theme/tokens';

export function CallCard() {
  const router = useRouter();
  return (
    <StickerTile pastel="lavender" style={{ padding: spacing.lg, gap: spacing.sm, marginBottom: spacing.md }}>
      <View accessible accessibilityRole="header" accessibilityLabel="The first days after are hard. Plan a proper call?">
        <TileText style={{ fontFamily: fonts.display, fontSize: 22, lineHeight: 29 }}>{'The first days after are hard.\nPlan a proper call?'}</TileText>
      </View>
      <Button title="Find a time" onPress={() => router.push('/call' as Href)} />
    </StickerTile>
  );
}

export function PlanNextCard() {
  const { c } = useTheme();
  const router = useRouter();
  return (
    <PressableScale onPress={() => router.push('/visit/plan?fresh=1' as never)} accessibilityRole="link" accessibilityLabel="Plan the next one. Pick a date when you’re ready.">
      <Card style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.md }}>
        <View style={{ flexGrow: 1, flexShrink: 1 }}>
          <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.text }}>Plan the next one</Text>
          <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: c.textMuted, marginTop: spacing.xs }}>Pick a date when you’re ready.</Text>
        </View>
        <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: c.link, paddingHorizontal: spacing.sm }}>Plan</Text>
      </Card>
    </PressableScale>
  );
}
