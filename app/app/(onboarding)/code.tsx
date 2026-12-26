import React, { useEffect, useRef, useState } from 'react';
import { Keyboard, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { onlineManager } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { supabase } from '../../src/lib/supabase';
import { friendlyError } from '../../src/lib/errors';
import { otpErrorCopy, otpErrorKind, type OtpErrorKind } from '../../src/lib/authCopy';
import { formatCountdown } from '../../src/lib/countdown';
import { CaptchaGate, type CaptchaHandle } from '../../src/components/CaptchaGate';
import { forgetSentCode, markDifferentEmail, normalizeOtpInput, secondsLeft, sendOtp } from '../../src/lib/otpFlow';
import { ThemeFreezeContext, holdTheme, releaseTheme } from '../../src/theme/themeHold';
import { Screen } from '../../src/ui';
import { AuthBody, AuthTitle, BackButton, NoteCard } from '../../src/components/AuthBits';
import { PrimaryPill, TextLink } from '../../src/components/AuthButtons';
import { useTheme } from '../../src/theme/useTheme';
import { fonts, radii, type ThemeMode } from '../../src/theme/tokens';

export default function CodeEntry() {
  const [frozen, setFrozen] = useState<ThemeMode | null>(null); // R15-56 (iOS): this screen's look from Verify until it leaves
  const { c, mode } = useTheme(frozen ?? undefined);
  const captcha = useRef<CaptchaHandle>(null);
  const router = useRouter();
  const { email = '' } = useLocalSearchParams<{ email?: string }>();
  const [code, setCode] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [errKind, setErrKind] = useState<OtpErrorKind | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [focused, setFocused] = useState(true);
  const input = useRef<React.ElementRef<typeof TextInput>>(null);
  const submitted = useRef('');

  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id); }, []);
  useEffect(() => () => releaseTheme(), []); // never leave a hold behind
  const remaining = secondsLeft(now);
  const cooling = remaining > 0;

  const verify = async (token: string) => {
    if (busy || token.length !== 6) return;
    setErr(null); setErrKind(null); setBusy(true);
    let ok = false;
    setFrozen(mode); holdTheme(mode); // R15-56: the saved look arrives with the session; keep this screen's look until the gate moves on
    try {
      const { error } = await supabase.auth.verifyOtp({ email, token, type: 'email' });
      if (error) {
        releaseTheme(); setFrozen(null);
        const k = otpErrorKind(error); setErrKind(k); setErr(otpErrorCopy(k, friendlyError(error))); submitted.current = ''; setCode(''); setTimeout(() => input.current?.focus(), 50);
        if (k === 'expired') forgetSentCode(); // R15-52: never route back to a dead code
      } else {
        Keyboard.dismiss(); forgetSentCode(); // the code is spent; a later sign-in sends a new one
        onlineManager.setOnline(true); // the server just answered: a missed “back online” must not hold up the first load (QA-P2-292)
        // R18-04: stay on "Checking…" until the gate moves on (it loads the couple first); a fallback so it never sticks.
        ok = true; setTimeout(() => setBusy(false), 15_000);
      }
      // On success the root gate sees the session and routes onward.
    } finally { if (!ok) setBusy(false); }
  };
  const onChange = (t: string) => {
    const d = normalizeOtpInput(t);
    setCode(d); setErr(null); setErrKind(null);
    if (d.length === 6 && submitted.current !== d) { submitted.current = d; void verify(d); }
  };
  const resend = async () => {
    if (cooling || busy) return;
    setBusy(true); setErr(null); setErrKind(null);
    try {
      const token = await captcha.current?.getToken();
      const r = await sendOtp(email, token);
      if (r.error) setErr(r.error);
      setCode(''); submitted.current = '';
      setNow(Date.now());
    } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); }
  };

  return (
    <ThemeFreezeContext.Provider value={frozen}>
    <Screen style={{ paddingHorizontal: 24 }}>
      <BackButton onPress={() => (router.canGoBack() ? router.back() : router.replace('/(onboarding)/log-in' as never))} />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', gap: 14, paddingVertical: 12 }}>
        <AuthTitle>Check your email</AuthTitle>
        {/* Address on its own line so it wraps as a whole (QA-O40). */}
        <AuthBody>{'We sent a 6-digit code to\n'}<Text style={{ fontFamily: fonts.bold, color: c.text }}>{email}</Text></AuthBody>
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
            accessibilityLabel="6-digit code" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, opacity: 0, color: 'transparent' }} selectionColor="transparent" cursorColor="transparent" />
        </Pressable>
        <AuthBody style={{ fontSize: 14 }}>Paste works too. The code expires in 10 minutes.</AuthBody>
        {err ? <Text accessibilityLiveRegion="polite" style={{ color: c.danger, fontFamily: fonts.semibold, fontSize: 14, textAlign: 'center' }}>{err}</Text> : null}
        {errKind === 'expired' && !cooling ? <View style={{ alignItems: 'center' }}><TextLink label="Send a new code" onPress={resend} /></View> : null}
        <View><PrimaryPill title={busy ? 'Checking…' : 'Verify'} onPress={() => verify(code)} disabled={busy || code.length !== 6} /></View>
        <CaptchaGate ref={captcha} onVisibleChange={setChecking} />
        <View style={{ alignItems: 'center' }}>
          {cooling
            ? <View style={{ minHeight: 44, justifyContent: 'center' }}><Text accessibilityLiveRegion="none" style={{ color: c.textMuted, fontFamily: fonts.bold, fontSize: 15 }}>{`Resend code in ${formatCountdown(remaining)}`}</Text></View>
            : <TextLink label={checking ? 'Tick the box above' : 'Resend code'} onPress={resend} />}
          <TextLink label="Use a different email" onPress={() => { markDifferentEmail(email); router.back(); }} />
        </View>
        <NoteCard tint="lavenderTint" title="Can’t find it?">Check Promotions or Spam. It comes from Farbeat, subject &quot;Your Farbeat code&quot;.</NoteCard>
      </ScrollView>
    </Screen>
    </ThemeFreezeContext.Provider>
  );
}
