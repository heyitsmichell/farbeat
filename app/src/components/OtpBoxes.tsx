// Six code boxes over one hidden input (same look and behavior as the sign-in code screen).
import { useRef, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { normalizeOtpInput } from '../lib/otpFlow';
import { useTheme } from '../theme/useTheme';
import { fonts, radii } from '../theme/tokens';

export function OtpBoxes({ code, onChange, autoFocus = true, disabled }: { code: string; onChange: (digits: string) => void; autoFocus?: boolean; disabled?: boolean }) {
  const { c, mode } = useTheme();
  const input = useRef<React.ElementRef<typeof TextInput>>(null);
  const [focused, setFocused] = useState(autoFocus);
  return (
    <Pressable onPress={() => input.current?.focus()} accessible={false} style={{ flexDirection: 'row', justifyContent: 'center', gap: 8, marginVertical: 6 }}>
      {[0, 1, 2, 3, 4, 5].map((i) => {
        const active = focused && i === Math.min(code.length, 5);
        return (
          <View key={i} style={{ width: 46, height: 56, borderRadius: radii.input, alignItems: 'center', justifyContent: 'center', backgroundColor: c.surface, borderWidth: 2, borderColor: active ? c.primary : mode === 'light' ? '#E9C9D2' : c.border }}>
            <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: fonts.number, fontSize: 26, color: c.text }}>{code[i] ?? ''}</Text>
          </View>
        );
      })}
      <TextInput ref={input} value={code} onChangeText={(t) => onChange(normalizeOtpInput(t))} autoFocus={autoFocus} editable={!disabled} maxLength={12} keyboardType="number-pad" textContentType="oneTimeCode" autoComplete="sms-otp"
        importantForAutofill="yes" onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} caretHidden
        accessibilityLabel="6-digit code" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, opacity: 0, color: 'transparent' }} selectionColor="transparent" cursorColor="transparent" />
    </Pressable>
  );
}
