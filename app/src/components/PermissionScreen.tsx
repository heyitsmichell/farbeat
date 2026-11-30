// Shared layout for permission explainers (notifications off, microphone, later photos).
import { ReactNode } from 'react';
import { Text, View } from 'react-native';
import { Button, Screen } from '../ui';
import { useTheme } from '../theme/useTheme';
import { fonts, radii, spacing } from '../theme/tokens';

export type PermissionScreenProps = {
  illustration: ReactNode;
  title: string;
  body: string;
  cardTitle?: string;
  preview?: ReactNode;
  items: string[];
  numbered?: boolean;
  primaryLabel: string;
  onPrimary: () => void;
  secondaryLabel?: string;
  onSecondary?: () => void;
};

export function PermissionScreen(p: PermissionScreenProps) {
  const { c } = useTheme();
  return (
    <Screen>
      <View style={{ alignItems: 'center', marginTop: spacing.xl }}>
        <View style={{ width: 140, height: 140, borderRadius: 70, backgroundColor: c.lavenderTint, alignItems: 'center', justifyContent: 'center' }}>{p.illustration}</View>
      </View>
      <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 26, lineHeight: 32, color: c.text, textAlign: 'center', marginTop: spacing.lg }}>{p.title}</Text>
      <Text style={{ fontFamily: fonts.body, fontSize: 15, lineHeight: 22, color: c.textMuted, textAlign: 'center', marginTop: spacing.sm }}>{p.body}</Text>
      {p.preview ? <View style={{ marginTop: spacing.lg }}>{p.preview}</View> : null}
      <View style={{ backgroundColor: c.surface, borderRadius: radii.card, padding: spacing.lg, gap: spacing.md, marginTop: spacing.lg }}>
        {p.cardTitle ? <Text accessibilityRole="header" style={{ fontFamily: fonts.bold, fontSize: 14, color: c.text }}>{p.cardTitle}</Text> : null}
        {p.items.map((line, i) => (
          <View key={line} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md }}>
            <Text style={{ fontFamily: fonts.bold, fontSize: 14, lineHeight: 21, color: c.primary, minWidth: 18 }}>{p.numbered ? `${i + 1}.` : '•'}</Text>
            <Text style={{ flex: 1, fontFamily: fonts.medium, fontSize: 14, lineHeight: 21, color: c.text }}>{line}</Text>
          </View>
        ))}
      </View>
      <View style={{ marginTop: spacing.lg, gap: spacing.xs }}>
        <Button title={p.primaryLabel} onPress={p.onPrimary} />
        {p.secondaryLabel && p.onSecondary ? <Button title={p.secondaryLabel} variant="ghost" onPress={p.onSecondary} /> : null}
      </View>
    </Screen>
  );
}
