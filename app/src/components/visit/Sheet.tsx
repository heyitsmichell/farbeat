// Reusable visit bottom sheet; only keyboard-aware sheets avoid the keyboard.
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useReducedMotion } from 'react-native-reanimated';
import { KeyboardAvoid } from '../KeyboardAvoid';
import { useTheme } from '../../theme/useTheme';
import { fonts, radii, spacing } from '../../theme/tokens';

export function Sheet({ visible, title, onClose, children, keyboardAware = false, onShow }: {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  keyboardAware?: boolean;
  onShow?: () => void;
}) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  const panel = <View accessibilityViewIsModal style={{ flexShrink: 1, backgroundColor: c.surface, borderTopLeftRadius: radii.hero, borderTopRightRadius: radii.hero, borderWidth: 1.5, borderColor: c.edgeRose }}>
    <ScrollView bounces={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{
      paddingHorizontal: spacing.xl,
      paddingTop: spacing.lg,
      paddingBottom: Math.max(insets.bottom, 24) + (keyboardAware ? spacing.xl : 0),
      gap: spacing.md,
    }}>
      <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 26, color: c.text, textAlign: 'center' }}>{title}</Text>
      {children}
    </ScrollView>
  </View>;

  return <Modal visible={visible} transparent animationType={reduceMotion ? 'fade' : 'slide'} onRequestClose={onClose} onShow={onShow} statusBarTranslucent navigationBarTranslucent>
    <View style={{ flex: 1, justifyContent: 'flex-end', paddingTop: insets.top + spacing.xl }}>
      <Pressable accessibilityLabel="Close" accessibilityRole="button" onPress={onClose} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(59,42,47,0.45)' }} />
      {keyboardAware ? <KeyboardAvoid behavior="padding" style={{ flexShrink: 1 }}>{panel}</KeyboardAvoid> : panel}
    </View>
  </Modal>;
}
