// Password input with a show/hide eye. Same 54 pill as the email field; paste and password managers work.
import { forwardRef, useEffect, useState } from 'react';
import { Platform, Pressable, TextInput, View, type ReturnKeyTypeOptions } from 'react-native';
import { Eye, EyeOff } from 'lucide-react-native';
import { useTheme } from '../theme/useTheme';
import { fonts, radii } from '../theme/tokens';
import { useT } from '../i18n';

type Props = {
  value: string;
  onChangeText: (v: string) => void;
  /** 'new' offers a strong password to save, 'current' fills the saved one. */
  kind: 'new' | 'current';
  label: string;
  /** The page already writes the label above the field, so it is not repeated inside it. */
  labelShown?: boolean;
  error?: boolean;
  editable?: boolean;
  returnKeyType?: ReturnKeyTypeOptions;
  onSubmitEditing?: () => void;
};

export const PasswordField = forwardRef<React.ElementRef<typeof TextInput>, Props>(function PasswordField({ value, onChangeText, kind, label, labelShown, error, editable = true, returnKeyType = 'done', onSubmitEditing }, ref) {
  const { c, mode } = useTheme();
  const t = useT();
  const [shown, setShown] = useState(false);
  const [focus, setFocus] = useState(false);
  // A shown password must not turn up as a word suggestion, nor be learned by the Android keyboard (QA-P2-301). Set a
  // moment after secureTextEntry: in one update React Native clears the flag again and the field ends up without a type.
  const [plain, setPlain] = useState(false);
  useEffect(() => {
    if (!shown || Platform.OS !== 'android') { setPlain(false); return; }
    const id = setTimeout(() => setPlain(true), 100);
    return () => clearTimeout(id);
  }, [shown]);
  const Icon = shown ? EyeOff : Eye;
  return (
    <View style={{ justifyContent: 'center' }}>
      <TextInput ref={ref} value={value} onChangeText={onChangeText} editable={editable} secureTextEntry={!shown} autoCapitalize="none" autoCorrect={false} spellCheck={false}
        keyboardType={shown && plain ? 'visible-password' : 'default'}
        textContentType={kind === 'new' ? 'newPassword' : 'password'} autoComplete={kind === 'new' ? 'new-password' : 'current-password'}
        passwordRules={kind === 'new' ? 'minlength: 12;' : undefined} importantForAutofill="yes"
        returnKeyType={returnKeyType} onSubmitEditing={onSubmitEditing} onFocus={() => setFocus(true)} onBlur={() => setFocus(false)} accessibilityLabel={label}
        placeholder={labelShown ? undefined : label} placeholderTextColor={c.textMuted}
        style={{ height: 54, borderRadius: radii.pill, paddingLeft: 22, paddingRight: 56, fontSize: 17, fontFamily: fonts.medium, color: c.text, backgroundColor: c.surface, borderWidth: 2, borderColor: error ? c.danger : focus ? c.primary : mode === 'light' ? '#E9C9D2' : c.border }} />
      <Pressable onPress={() => setShown((s) => !s)} accessibilityRole="button" accessibilityLabel={t(shown ? 'auth.password.hide' : 'auth.password.show')}
        style={{ position: 'absolute', right: 6, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
        <Icon size={22} color={c.textMuted} />
      </Pressable>
    </View>
  );
});
