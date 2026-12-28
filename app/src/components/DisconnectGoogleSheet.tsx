// Bottom sheet confirming "Disconnect Google": the same shape as the sign-out sheet.
import { ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PressableScale } from '../ui';
import { Mochi } from './Mochi';
import { SheetModal } from './SheetModal';
import { signOutSheetPadding } from './SignOutSheet';
import { useTheme } from '../theme/useTheme';
import { fonts, radii, spacing } from '../theme/tokens';
import { useWindowClass } from '../lib/windowClass';
import { useT } from '../i18n';

export function DisconnectGoogleSheet({ visible, email, busy, error, onConfirm, onCancel }: { visible: boolean; email: string | null; busy: boolean; error: string | null; onConfirm: () => void; onCancel: () => void }) {
  const { c } = useTheme();
  const t = useT();
  const insets = useSafeAreaInsets();
  const { short } = useWindowClass(); // short window: no mochi, the sheet scrolls (R15-59)
  return (
    <SheetModal visible={visible} dismissable={!busy} onClose={() => { if (!busy) onCancel(); }} closeLabel={t('settings.disconnectSheet.keep')} panelStyle={{ maxHeight: '100%' }}>
      <View accessibilityViewIsModal style={{ flexShrink: 1, backgroundColor: c.surface, borderTopLeftRadius: radii.hero, borderTopRightRadius: radii.hero, borderWidth: 1.5, borderColor: c.edgeRose }}>
        <ScrollView bounces={false} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: spacing.xl, paddingTop: short ? spacing.lg : spacing.xl, paddingBottom: signOutSheetPadding(insets.bottom), gap: spacing.md, alignItems: 'center' }}>
          {short ? null : <Mochi mood="sleeping" color="#DCCBFF" size={92} />}
          <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 26, color: c.text, textAlign: 'center' }}>{t('settings.disconnectSheet.title')}</Text>
          <Text style={{ fontFamily: fonts.medium, fontSize: 15, lineHeight: 22, color: c.textMuted, textAlign: 'center' }}>
            {email ? t('settings.disconnectSheet.body', { email }) : t('settings.disconnectSheet.bodyNoEmail')}
          </Text>
          {error ? <Text accessibilityLiveRegion="polite" style={{ fontFamily: fonts.semibold, fontSize: 14, lineHeight: 20, color: c.warning, textAlign: 'center' }}>{error}</Text> : null}
          <View style={{ alignSelf: 'stretch', gap: spacing.sm, marginTop: spacing.xs }}>
            <PressableScale onPress={onConfirm} disabled={busy} haptic accessibilityLabel={t('settings.disconnectSheet.confirm')} style={{ minHeight: 52, borderRadius: radii.pill, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center', opacity: busy ? 0.6 : 1 }}>
              <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: c.onPrimary }}>{busy ? t('settings.disconnectSheet.busy') : t('settings.disconnectSheet.confirm')}</Text>
            </PressableScale>
            <PressableScale onPress={onCancel} disabled={busy} accessibilityLabel={t('settings.disconnectSheet.keep')} style={{ minHeight: 52, borderRadius: radii.pill, borderWidth: 2, borderColor: c.edgeRose, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: c.text }}>{t('settings.disconnectSheet.keep')}</Text>
            </PressableScale>
          </View>
        </ScrollView>
      </View>
    </SheetModal>
  );
}
