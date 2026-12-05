import { useCallback, useRef, useState } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';
import { KeyboardAvoid } from '../../src/components/KeyboardAvoid';
import { useFocusEffect, useRouter } from 'expo-router';
import { Screen } from '../../src/ui';
import { AuthBody, AuthTitle, BackButton } from '../../src/components/AuthBits';
import { PrimaryPill, TextLink } from '../../src/components/AuthButtons';
import { useTheme } from '../../src/theme/useTheme';
import { fonts, radii } from '../../src/theme/tokens';
import { CaptchaGate, type CaptchaHandle } from '../../src/components/CaptchaGate';
import { friendlyError } from '../../src/lib/errors';
import { hasLiveCode, sendOtp, takeDifferentEmail } from '../../src/lib/otpFlow';
import { EMAIL_HINT, isFullEmail } from '../../src/lib/authCopy';

export default function EmailEntry() {
  const { c, mode } = useTheme();
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [prev, setPrev] = useState<string | null>(null);
  const captcha = useRef<CaptchaHandle>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [focus, setFocus] = useState(false);
  const [touched, setTouched] = useState(false);

  // Coming back from "Use a different email": start with an empty field and offer the old address again.
  useFocusEffect(useCallback(() => {
    const old = takeDifferentEmail();
    if (old) { setEmail(''); setPrev(old); setErr(null); setTouched(false); }
  }, []));

  const valid = isFullEmail(email);
  const showHint = touched && email.trim().length > 0 && !valid;
  const toCode = (e: string) => router.push({ pathname: '/(onboarding)/code', params: { email: e } } as never);
  const send = async () => {
    if (busy) return;
    const clean = email.trim();
    if (!isFullEmail(clean)) { setTouched(true); return; }
    setErr(null);
    // A code for this address is still valid (R15-52: also after "Use a different email" > "Use … again"): go on to the
    // code screen instead of a new human check and a new email. Resend lives on the code screen.
    if (hasLiveCode(clean)) { toCode(clean); return; }
    setBusy(true);
    try {
      const token = await captcha.current?.getToken();
      const r = await sendOtp(clean, token);
      if (r.error) setErr(r.error);
      if (r.proceed) toCode(clean);
    } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); }
  };
  return (
    <Screen style={{ paddingHorizontal: 24 }}>
      <BackButton onPress={() => (router.canGoBack() ? router.back() : router.replace('/(onboarding)/log-in' as never))} />
      <KeyboardAvoid behavior="padding" style={{ flex: 1 }}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', gap: 14, paddingVertical: 12 }}>
          <AuthTitle>Continue with email</AuthTitle>
          <AuthBody>We will send you a 6-digit code. No password to remember.</AuthBody>
          <TextInput value={email} onChangeText={(t) => { setEmail(t); setErr(null); }} placeholder="you@example.com" placeholderTextColor={c.textMuted}
            autoCapitalize="none" autoCorrect={false} autoComplete="email" textContentType="emailAddress" keyboardType="email-address" returnKeyType="send" onSubmitEditing={send}
            onFocus={() => setFocus(true)} onBlur={() => { setFocus(false); setTouched(true); }} accessibilityLabel="Email address"
            style={{ height: 54, borderRadius: radii.pill, paddingHorizontal: 22, fontSize: 17, fontFamily: fonts.medium, color: c.text, backgroundColor: c.surface, borderWidth: 2, borderColor: showHint ? c.danger : focus ? c.primary : mode === 'light' ? '#E9C9D2' : c.border }} />
          {prev && !email ? <View style={{ alignItems: 'center' }}><TextLink label={`Use ${prev} again`} onPress={() => { setEmail(prev); setPrev(null); }} /></View> : null}
          {showHint ? <Text accessibilityLiveRegion="polite" style={{ color: c.danger, fontFamily: fonts.semibold, fontSize: 14, textAlign: 'center' }}>{EMAIL_HINT}</Text> : null}
          {err ? <Text accessibilityLiveRegion="polite" style={{ color: c.danger, fontFamily: fonts.semibold, fontSize: 14, textAlign: 'center' }}>{err}</Text> : null}
          <CaptchaGate ref={captcha} onVisibleChange={setChecking} />
          <View><PrimaryPill title={checking ? 'Tick the box above' : busy ? 'Sending…' : 'Send code'} onPress={send} disabled={busy || !valid} /></View>
        </ScrollView>
      </KeyboardAvoid>
    </Screen>
  );
}
