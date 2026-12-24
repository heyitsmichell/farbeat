// Backup for a link from outside the app that is old, cut off or mistyped (QA-P2-188). Links inside the app are checked by __tests__/links.test.ts.
import { Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Button, Screen } from '../src/ui';
import { Mochi } from '../src/components/Mochi';
import { useT } from '../src/i18n';
import { useTheme } from '../src/theme/useTheme';
import { fonts, spacing } from '../src/theme/tokens';

export default function NotFound() {
  const { c } = useTheme();
  const t = useT();
  const router = useRouter();
  return (
    <Screen>
      <View style={{ alignItems: 'center', marginTop: spacing.xl }}>
        <Mochi mood="sleeping" color="#DCCBFF" size={110} />
      </View>
      <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 26, lineHeight: 32, color: c.text, textAlign: 'center', marginTop: spacing.lg }}>{t('notFound.title')}</Text>
      <Text style={{ fontFamily: fonts.body, fontSize: 15, lineHeight: 22, color: c.textMuted, textAlign: 'center', marginTop: spacing.sm }}>{t('notFound.body')}</Text>
      <View style={{ marginTop: spacing.lg }}>
        <Button title={t('notFound.back')} onPress={() => router.replace('/')} />
      </View>
    </Screen>
  );
}
