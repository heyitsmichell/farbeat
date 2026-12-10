// Bottom sheet confirming sign-out (QA-O01/D23): always fully visible, padded for the gesture bar.
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PressableScale } from '../ui';
import { Mochi } from './Mochi';
import { useTheme } from '../theme/useTheme';
import { fonts, radii, spacing } from '../theme/tokens';
import { useWindowClass } from '../lib/windowClass';
import { useT } from '../i18n';
import { signOutBodyKey } from '../lib/proLogic';

export function signOutSheetPadding(bottomInset: number) { return Math.max(bottomInset, 24); }

export function SignOutSheet({ visible, partnerName, pro, busy, onConfirm, onCancel }: { visible: boolean; partnerName: string; pro: boolean; busy: boolean; onConfirm: () => void; onCancel: () => void }) {
  const { c, mode } = useTheme();
  const t = useT();
  const insets = useSafeAreaInsets();
  // R15-59: in a short window (split-screen, landscape) the sheet was taller than the window and the mochi was cut off
  // at the top. There the mochi goes and the sheet scrolls if it still does not fit.
  const { short } = useWindowClass();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onCancel} statusBarTranslucent navigationBarTranslucent>
      <View style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable accessibilityLabel={t('settings.signOutSheet.stay')} accessibilityRole="button" onPress={onCancel} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(59,42,47,0.45)' }} />
        <View accessibilityViewIsModal style={{ maxHeight: '100%', backgroundColor: c.surface, borderTopLeftRadius: radii.hero, borderTopRightRadius: radii.hero, borderWidth: 1.5, borderColor: c.edgeRose }}>
          <ScrollView bounces={false} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: spacing.xl, paddingTop: short ? spacing.lg : spacing.xl, paddingBottom: signOutSheetPadding(insets.bottom), gap: spacing.md, alignItems: 'center' }}>
          {short ? null : <Mochi mood="sleeping" color="#DCCBFF" size={92} />}
          <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 26, color: c.text, textAlign: 'center' }}>{t('settings.signOutSheet.title')}</Text>
          <Text style={{ fontFamily: fonts.medium, fontSize: 15, lineHeight: 22, color: c.textMuted, textAlign: 'center' }}>
            {t(signOutBodyKey(pro), { name: partnerName })}
          </Text>
          <View style={{ alignSelf: 'stretch', gap: spacing.sm, marginTop: spacing.xs }}>
            <PressableScale onPress={onConfirm} disabled={busy} haptic accessibilityLabel={t('settings.signOutSheet.confirm')} style={{ minHeight: 52, borderRadius: radii.pill, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center', opacity: busy ? 0.6 : 1 }}>
              <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: c.onPrimary }}>{busy ? t('settings.signOutSheet.busy') : t('settings.signOutSheet.confirm')}</Text>
            </PressableScale>
            <PressableScale onPress={onCancel} disabled={busy} accessibilityLabel={t('settings.signOutSheet.stay')} style={{ minHeight: 52, borderRadius: radii.pill, borderWidth: 2, borderColor: c.edgeRose, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: c.text }}>{t('settings.signOutSheet.stay')}</Text>
            </PressableScale>
          </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
