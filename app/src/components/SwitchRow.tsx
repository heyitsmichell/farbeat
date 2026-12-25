// A row with a switch: the whole row is the switch, for a finger and for a screen reader (QA-P2-224).
import { useState } from 'react';
import { Pressable, Switch, View, type StyleProp, type ViewStyle } from 'react-native';
// Not imported from ../ui, to keep this row free of the animation library.
import { useTheme } from '../theme/useTheme';

export function SwitchRow({ label, hint, value, onChange, disabled, style, frame, children }: {
  label: string; hint?: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean;
  /** The row's look. */
  style?: StyleProp<ViewStyle>;
  /** Puts the row's content inside a card of its own. */
  frame?: (content: React.ReactNode) => React.ReactNode;
  /** The visible texts. */
  children: React.ReactNode;
}) {
  const { c } = useTheme();
  const [focused, setFocused] = useState(false);
  const content = (
    <>
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ flex: 1 }}>{children}</View>
      {/* Touches go to the row, so one tap can never toggle twice. */}
      <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Switch value={value} disabled={disabled} trackColor={{ true: c.primary, false: c.border }} thumbColor={value ? c.onPrimary : c.textMuted} />
      </View>
    </>
  );
  return (
    <Pressable accessible accessibilityRole="switch" accessibilityState={{ checked: value, disabled: !!disabled }} accessibilityLabel={label} accessibilityHint={hint}
      disabled={disabled} onPress={() => onChange(!value)} android_ripple={{ color: 'transparent' }} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
      style={[{ minHeight: 44 }, frame ? null : { flexDirection: 'row', alignItems: 'center', gap: 12 }, style, focused ? { outlineWidth: 2, outlineColor: c.link, outlineOffset: 2, outlineStyle: 'solid' as const, borderRadius: 22 } : null]}>
      {frame ? frame(content) : content}
    </Pressable>
  );
}
