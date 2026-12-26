// "No prices" card for the Pro and gift pages: the store did not answer, so no amount is shown.
import { Text, View } from 'react-native';
import { useT } from '../i18n';
import { useTheme } from '../theme/useTheme';
import { fonts } from '../theme/tokens';

export function StoreMissing({ text }: { text: string }) {
  const { c } = useTheme();
  const t = useT();
  return (
    <View accessible accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ backgroundColor: c.surface, borderWidth: 2, borderColor: c.border, borderRadius: 18, padding: 18, gap: 6 }}>
      <Text style={{ fontFamily: fonts.display, fontSize: 22, lineHeight: 28, color: c.text, textAlign: 'center' }}>{t('proStore.missingTitle')}</Text>
      <Text style={{ fontFamily: fonts.semibold, fontSize: 15, lineHeight: 21, color: c.textMuted, textAlign: 'center' }}>{text}</Text>
    </View>
  );
}
