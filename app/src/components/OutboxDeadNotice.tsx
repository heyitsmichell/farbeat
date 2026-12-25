// One gentle notice when a queued send failed for good (C-04). Shown once per batch, dismissible.
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { acknowledgeDead, subscribeDead } from '../sync/outboxClient';
import { useTheme } from '../theme/useTheme';
import { fonts, radii, spacing } from '../theme/tokens';

export const DEAD_NOTICE = "Something didn’t send. Please try again.";

export function OutboxDeadNotice() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const [n, setN] = useState(0);
  useEffect(() => subscribeDead(setN), []);
  useEffect(() => {
    if (n === 0) return;
    const id = setTimeout(acknowledgeDead, 8000);
    return () => clearTimeout(id);
  }, [n]);
  if (n === 0) return null;
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: spacing.lg, right: spacing.lg, top: insets.top + spacing.sm }}>
      <Pressable onPress={acknowledgeDead} accessibilityRole="alert" accessibilityLiveRegion="polite" accessibilityLabel={`${DEAD_NOTICE} Tap to dismiss.`}
        style={{ minHeight: 44, justifyContent: 'center', backgroundColor: c.butterTint, borderRadius: radii.card, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, borderWidth: 1.5, borderColor: c.edgeRose }}>
        <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: c.text }}>{DEAD_NOTICE}</Text>
      </Pressable>
    </View>
  );
}
