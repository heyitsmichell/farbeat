import React, { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { supabase } from '../../src/lib/supabase';
import { friendlyError } from '../../src/lib/errors';
import { formatCountdown } from '../../src/lib/countdown';
import { sanitizeCode } from '../../src/lib/authProviders';
import { secondsLeft, sendOtp } from '../../src/lib/otpFlow';
import { Screen } from '../../src/ui';
import { AuthBody, AuthTitle, BackButton, NoteCard } from '../../src/components/AuthBits';
import { PrimaryPill, TextLink } from '../../src/components/AuthButtons';
import { useTheme } from '../../src/theme/useTheme';
import { fonts, radii } from '../../src/theme/tokens';

export default function CodeEntry() {
  const { c, mode } = useTheme();
  const router = useRouter();
  const { email = '' } = useLocalSearchParams<{ email?: string }>();
  const [code, setCode] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [focused, setFocused] = useState(true);
  const input = useRef<React.ElementRef<typeof TextInput>>(null);
  const submitted = useRef('');

  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id); }, []);
  const remaining = secondsLeft(now);
  const cooling = remaining > 0;

  const verify = async (token: string) => {
    if (busy || token.length !== 6) return;
    setErr(null); setBusy(true);
    try {
      const { error } = await supabase.auth.verifyOtp({ email, token, type: 'email' });
      if (error) { setErr(friendlyError(error)); submitted.current = ''; }
      // On success the root gate sees the session and routes onward.
    } finally { setBusy(false); }
  };
  const onChange = (t: string) => {
    const d = sanitizeCode(t);
    setCode(d); setErr(null);
    if (d.length === 6 && submitted.current !== d) { submitted.current = d; void verify(d); }
  };
  const resend = async () => {
    if (cooling || busy) return;
    setBusy(true); setErr(null);
    try {
      const r = await sendOtp(email);
      if (r.error) setErr(r.error);
      setCode(''); submitted.current = '';
      setNow(Date.now());
    } finally { setBusy(false); }
  };

  return (
    <Screen style={{ paddingHorizontal: 24 }}>
      <BackButton onPress={() => (router.canGoBack() ? router.back() : router.replace('/(onboarding)/log-in' as never))} />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', gap: 14, paddingVertical: 12 }}>
        <AuthTitle>Check your email</AuthTitle>
        <AuthBody>We sent a 6-digit code to <Text style={{ fontFamily: fonts.bold, color: c.text }}>{email}</Text></AuthBody>
        <Pressable onPress={() => input.current?.focus()} accessible={false} style={{ flexDirection: 'row', justifyContent: 'center', gap: 8, marginVertical: 6 }}>
          {[0, 1, 2, 3, 4, 5].map((i) => {
            const active = focused && i === Math.min(code.length, 5);
            return (
              <View key={i} style={{ width: 46, height: 56, borderRadius: radii.input, alignItems: 'center', justifyContent: 'center', backgroundColor: c.surface, borderWidth: 2, borderColor: active ? c.primary : mode === 'light' ? '#E9C9D2' : c.border }}>
                <Text style={{ fontFamily: fonts.number, fontSize: 26, color: c.text }}>{code[i] ?? ''}</Text>
              </View>
            );
          })}
          <TextInput ref={input} value={code} onChangeText={onChange} autoFocus maxLength={12} keyboardType="number-pad" textContentType="oneTimeCode" autoComplete="sms-otp"
            importantForAutofill="yes" onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} caretHidden
            accessibilityLabel="6-digit code" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, opacity: 0.02, color: 'transparent' }} />
        </Pressable>
        <AuthBody style={{ fontSize: 14 }}>Paste works too. The code expires in 10 minutes.</AuthBody>
        {err ? <Text accessibilityLiveRegion="polite" style={{ color: c.warning, fontFamily: fonts.semibold, fontSize: 14, textAlign: 'center' }}>{err}</Text> : null}
        <View><PrimaryPill title={busy ? 'Checking...' : 'Verify'} onPress={() => verify(code)} disabled={busy || code.length !== 6} /></View>
        <View style={{ alignItems: 'center' }}>
          {cooling
            ? <View style={{ minHeight: 44, justifyContent: 'center' }}><Text accessibilityLiveRegion="none" style={{ color: c.textMuted, fontFamily: fonts.bold, fontSize: 15 }}>{`Resend code in ${formatCountdown(remaining)}`}</Text></View>
            : <TextLink label="Resend code" onPress={resend} />}
          <TextLink label="Use a different email" onPress={() => router.back()} />
        </View>
        <NoteCard tint="lavenderTint" title="Can't find it?">Check Promotions or Spam. It comes from Farbeat, subject &quot;Your Farbeat code&quot;.</NoteCard>
      </ScrollView>
    </Screen>
  );
}
