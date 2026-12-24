// Reusable visit bottom sheet; only keyboard-aware sheets avoid the keyboard.
import { ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SheetModal } from '../SheetModal';
import { useTheme } from '../../theme/useTheme';
import { fonts, radii, spacing } from '../../theme/tokens';

export function Sheet({ visible, title, onClose, children, keyboardAware = false, onShow, onClosed }: {
  visible: boolean;
  /** Menus go without one. */
  title?: string;
  onClose: () => void;
  children: React.ReactNode;
  keyboardAware?: boolean;
  onShow?: () => void;
  onClosed?: () => void;
}) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const panel = <View accessibilityViewIsModal style={{ flexShrink: 1, backgroundColor: c.surface, borderTopLeftRadius: radii.hero, borderTopRightRadius: radii.hero, borderWidth: 1.5, borderColor: c.edgeRose }}>
    <ScrollView bounces={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{
      paddingHorizontal: spacing.xl,
      paddingTop: spacing.lg,
      paddingBottom: Math.max(insets.bottom, 24) + (keyboardAware ? spacing.xl : 0),
      gap: spacing.md,
    }}>
      {title ? <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 26, color: c.text, textAlign: 'center' }}>{title}</Text> : null}
      {children}
    </ScrollView>
  </View>;

  return <SheetModal visible={visible} onClose={onClose} onShow={onShow} onClosed={onClosed} closeLabel="Close" containerStyle={{ paddingTop: insets.top + spacing.xl }}
    keyboard={keyboardAware ? { behavior: 'padding', style: { flexShrink: 1 } } : undefined}>
    {panel}
  </SheetModal>;
}
