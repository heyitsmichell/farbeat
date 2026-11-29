// Bottom sheet confirming sign-out (QA-O01/D23): always fully visible, padded for the gesture bar.
import { Modal, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PressableScale } from '../ui';
import { Mochi } from './Mochi';
import { useTheme } from '../theme/useTheme';
import { fonts, radii, spacing } from '../theme/tokens';

export function signOutSheetPadding(bottomInset: number) { return Math.max(bottomInset, 24); }

export function SignOutSheet({ visible, partnerName, busy, onConfirm, onCancel }: { visible: boolean; partnerName: string; busy: boolean; onConfirm: () => void; onCancel: () => void }) {
  const { c, mode } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onCancel} statusBarTranslucent navigationBarTranslucent>
      <View style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable accessibilityLabel="Stay signed in" accessibilityRole="button" onPress={onCancel} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(59,42,47,0.45)' }} />
        <View accessibilityViewIsModal style={{ backgroundColor: c.surface, borderTopLeftRadius: radii.hero, borderTopRightRadius: radii.hero, paddingHorizontal: spacing.xl, paddingTop: spacing.xl, paddingBottom: signOutSheetPadding(insets.bottom), gap: spacing.md, alignItems: 'center', borderWidth: 1.5, borderColor: c.edgeRose }}>
          <Mochi mood="sleeping" color="#DCCBFF" size={92} />
          <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 26, color: c.text, textAlign: 'center' }}>Sign out on this phone?</Text>
          <Text style={{ fontFamily: fonts.medium, fontSize: 15, lineHeight: 22, color: c.textMuted, textAlign: 'center' }}>
            {`Your space with ${partnerName} stays exactly as it is. Hearts and voices wait for you, and Farbeat Pro keeps running. Sign back in any time.`}
          </Text>
          <View style={{ alignSelf: 'stretch', gap: spacing.sm, marginTop: spacing.xs }}>
            <PressableScale onPress={onConfirm} disabled={busy} haptic accessibilityLabel="Sign out" style={{ minHeight: 52, borderRadius: radii.pill, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center', opacity: busy ? 0.6 : 1 }}>
              <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: c.onPrimary }}>{busy ? 'Signing out…' : 'Sign out'}</Text>
            </PressableScale>
            <PressableScale onPress={onCancel} disabled={busy} accessibilityLabel="Stay signed in" style={{ minHeight: 52, borderRadius: radii.pill, borderWidth: 2, borderColor: c.edgeRose, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: c.text }}>Stay signed in</Text>
            </PressableScale>
          </View>
        </View>
      </View>
    </Modal>
  );
}
