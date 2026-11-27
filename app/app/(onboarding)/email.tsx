import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Screen } from '../../src/ui';
import { AuthBody, AuthTitle, BackButton } from '../../src/components/AuthBits';
import { PrimaryPill } from '../../src/components/AuthButtons';
import { useTheme } from '../../src/theme/useTheme';
import { fonts, radii } from '../../src/theme/tokens';
import { isValidEmail, lastCodeEmail, secondsLeft, sendOtp } from '../../src/lib/otpFlow';

export default function EmailEntry() {
  const { c, mode } = useTheme();
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [focus, setFocus] = useState(false);

  const toCode = (e: string) => router.push({ pathname: '/(onboarding)/code', params: { email: e } } as never);
  const send = async () => {
    if (busy) return;
    const clean = email.trim();
    if (!isValidEmail(clean)) { setErr('Please enter a valid email address.'); return; }
    setErr(null);
    // A code for this address was sent a moment ago: go on to the code screen instead of asking Supabase again.
    if (secondsLeft() > 0 && lastCodeEmail() === clean) { toCode(clean); return; }
    setBusy(true);
    try {
      const r = await sendOtp(clean);
      if (r.error) setErr(r.error);
      if (r.proceed) toCode(clean);
    } finally { setBusy(false); }
  };
  return (
    <Screen style={{ paddingHorizontal: 24 }}>
      <BackButton onPress={() => (router.canGoBack() ? router.back() : router.replace('/(onboarding)/log-in' as never))} />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, justifyContent: 'center', gap: 14 }}>
        <AuthTitle>Continue with email</AuthTitle>
        <AuthBody>We will send you a 6-digit code. No password to remember.</AuthBody>
        <TextInput value={email} onChangeText={(t) => { setEmail(t); setErr(null); }} placeholder="you@example.com" placeholderTextColor={c.textMuted}
          autoCapitalize="none" autoCorrect={false} autoComplete="email" textContentType="emailAddress" keyboardType="email-address" returnKeyType="send" onSubmitEditing={send}
          onFocus={() => setFocus(true)} onBlur={() => setFocus(false)} accessibilityLabel="Email address"
          style={{ height: 54, borderRadius: radii.pill, paddingHorizontal: 22, fontSize: 17, fontFamily: fonts.medium, color: c.text, backgroundColor: c.surface, borderWidth: 2, borderColor: focus ? c.primary : mode === 'light' ? '#E9C9D2' : c.border }} />
        {err ? <Text accessibilityLiveRegion="polite" style={{ color: c.warning, fontFamily: fonts.semibold, fontSize: 14, textAlign: 'center' }}>{err}</Text> : null}
        <View><PrimaryPill title={busy ? 'Sending...' : 'Send code'} onPress={send} disabled={busy || !email.trim()} /></View>
      </KeyboardAvoidingView>
    </Screen>
  );
}
