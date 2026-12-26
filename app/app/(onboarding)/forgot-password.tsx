// Forgot password: send a recovery code. The answer is the same whether or not the address has an account.
import { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { KeyboardAvoid } from '../../src/components/KeyboardAvoid';
import { Screen } from '../../src/ui';
import { AuthBody, AuthTitle, BackButton } from '../../src/components/AuthBits';
import { PrimaryPill } from '../../src/components/AuthButtons';
import { CaptchaGate, type CaptchaHandle } from '../../src/components/CaptchaGate';
import { useTheme } from '../../src/theme/useTheme';
import { fonts, radii } from '../../src/theme/tokens';
import { friendlyError } from '../../src/lib/errors';
import { hasLiveCode, sendCode, takeDifferentEmail } from '../../src/lib/otpFlow';
import { EMAIL_HINT, isFullEmail } from '../../src/lib/authCopy';
import { useT } from '../../src/i18n';

export default function ForgotPassword() {
  const { c, mode } = useTheme();
  const router = useRouter();
  const t = useT();
  const params = useLocalSearchParams<{ email?: string }>();
  const [email, setEmail] = useState(params.email ?? '');
  const captcha = useRef<CaptchaHandle>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [focus, setFocus] = useState(false);
  const [touched, setTouched] = useState(false);
  const gone = useRef(false); // left the page: a late answer must not open the code page
  useEffect(() => { gone.current = false; return () => { gone.current = true; }; }, []);

  useFocusEffect(useCallback(() => {
    if (takeDifferentEmail()) { setEmail(''); setErr(null); setTouched(false); }
  }, []));

  const valid = isFullEmail(email);
  const showHint = touched && email.trim().length > 0 && !valid;
  const toCode = (e: string) => router.push({ pathname: '/(onboarding)/code', params: { email: e, purpose: 'recovery' } } as never);
  const send = async () => {
    if (busy) return;
    const clean = email.trim();
    if (!isFullEmail(clean)) { setTouched(true); return; }
    setErr(null);
    if (hasLiveCode(clean, 'recovery')) { toCode(clean); return; }
    setBusy(true);
    try {
      const token = await captcha.current?.getToken();
      if (gone.current) return;
      const r = await sendCode('recovery', clean, token);
      if (gone.current) return;
      if (r.error) setErr(r.error);
      if (r.proceed) toCode(clean);
    } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); }
  };
  const note = { color: c.danger, fontFamily: fonts.semibold, fontSize: 14, textAlign: 'center' } as const;

  return (
    <Screen style={{ paddingHorizontal: 24 }}>
      <BackButton onPress={() => (router.canGoBack() ? router.back() : router.replace('/(onboarding)/log-in' as never))} />
      <KeyboardAvoid behavior="padding" style={{ flex: 1 }}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', gap: 14, paddingVertical: 12 }}>
          <AuthTitle>{t('auth.password.forgotTitle')}</AuthTitle>
          <AuthBody>{t('auth.password.forgotBody')}</AuthBody>
          <TextInput value={email} onChangeText={(v) => { setEmail(v); setErr(null); }} placeholder="you@example.com" placeholderTextColor={c.textMuted}
            autoCapitalize="none" autoCorrect={false} autoComplete="email" textContentType="username" keyboardType="email-address" returnKeyType="send" onSubmitEditing={send}
            onFocus={() => setFocus(true)} onBlur={() => { setFocus(false); setTouched(true); }} accessibilityLabel={t('auth.password.emailLabel')}
            style={{ height: 54, borderRadius: radii.pill, paddingHorizontal: 22, fontSize: 17, fontFamily: fonts.medium, color: c.text, backgroundColor: c.surface, borderWidth: 2, borderColor: showHint ? c.danger : focus ? c.primary : mode === 'light' ? '#E9C9D2' : c.border }} />
          {showHint ? <Text accessibilityLiveRegion="polite" style={note}>{EMAIL_HINT}</Text> : null}
          {err ? <Text accessibilityLiveRegion="polite" style={note}>{err}</Text> : null}
          <CaptchaGate ref={captcha} onVisibleChange={setChecking} />
          <View><PrimaryPill title={checking ? t('auth.password.tickBox') : busy ? t('auth.password.sending') : t('auth.password.sendCode')} onPress={send} disabled={busy || !valid} /></View>
        </ScrollView>
      </KeyboardAvoid>
    </Screen>
  );
}
