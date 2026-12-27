// Small pieces shared by the onboarding / sign-in screens.
import React from 'react';
import { Linking, Text, View, type StyleProp, type TextStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { ChevronLeft } from 'lucide-react-native';
import { IconButton, LABEL_MAX_SCALE } from '../ui';
import { useTheme } from '../theme/useTheme';
import { fonts, radii } from '../theme/tokens';

import { TERMS_URL, PRIVACY_URL } from '../lib/links';
export { TERMS_URL, PRIVACY_URL };

export function BackButton({ onPress }: { onPress: () => void }) {
  return <View style={{ alignSelf: 'flex-start' }}><IconButton icon={ChevronLeft} label="Back" onPress={onPress} size={22} /></View>;
}

/** Fraunces title, centred. */
export function AuthTitle({ children, size = 34 }: { children: React.ReactNode; size?: number }) {
  const { c } = useTheme();
  return <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: size, lineHeight: Math.round(size * 1.35), color: c.text, textAlign: 'center', alignSelf: 'stretch' }}>{children}</Text>;
}
export function AuthBody({ children, style }: { children: React.ReactNode; style?: StyleProp<TextStyle> }) {
  const { c } = useTheme();
  return <Text style={[{ fontFamily: fonts.medium, fontSize: 16, lineHeight: 24, color: c.textMuted, textAlign: 'center' }, style]}>{children}</Text>;
}

export function OrDivider() {
  const { c, mode } = useTheme();
  const line = { flex: 1, height: 1, backgroundColor: c.edgeRose } as const;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginVertical: 8 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={line} /><Text style={{ color: c.textMuted, fontFamily: fonts.semibold, fontSize: 14 }}>or</Text><View style={line} />
    </View>
  );
}

/** Pastel note card with a bold title line and a body line. */
export function NoteCard({ tint, title, children }: { tint: 'butterTint' | 'lavenderTint'; title: string; children: React.ReactNode }) {
  const { c } = useTheme();
  return (
    <View style={{ backgroundColor: c[tint], borderRadius: radii.card, padding: 16, gap: 4, borderWidth: 1, borderColor: c.border }}>
      <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.text }}>{title}</Text>
      <Text style={{ fontFamily: fonts.medium, fontSize: 14, lineHeight: 20, color: c.text }}>{children}</Text>
    </View>
  );
}

export function FinePrint() {
  const { c } = useTheme();
  const base = { fontFamily: fonts.medium, fontSize: 13, lineHeight: 19, color: c.textMuted, textAlign: 'center' } as const;
  const link = { fontFamily: fonts.bold, color: c.link } as const;
  return (
    <Text maxFontSizeMultiplier={LABEL_MAX_SCALE} style={base}>
      By continuing you confirm you’re 18 or over and agree to the{' '}
      <Text accessibilityRole="link" style={link} onPress={() => Linking.openURL(TERMS_URL).catch(() => {})}>Terms of Use</Text>
      {' '}and{' '}
      <Text accessibilityRole="link" style={link} onPress={() => Linking.openURL(PRIVACY_URL).catch(() => {})}>Privacy Policy</Text>
      . We never post anything for you.
    </Text>
  );
}

export function Heart({ size = 22, color }: { size?: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M12 21s-7.5-4.6-9.6-9.2C1 8.6 2.8 5 6.2 5c2.1 0 3.8 1.2 5.8 3.4C14 6.2 15.7 5 17.8 5c3.4 0 5.2 3.6 3.8 6.8C19.5 16.4 12 21 12 21z" fill={color} />
    </Svg>
  );
}
