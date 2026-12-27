// Email sign-up and log-in, both with a password. Apple and Google stay on the pages before this one.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Keyboard, ScrollView, Text, TextInput, View } from 'react-native';
import { onlineManager } from '@tanstack/react-query';
import { KeyboardAvoid } from '../../src/components/KeyboardAvoid';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Screen } from '../../src/ui';
import { AuthBody, AuthTitle, BackButton, FinePrint } from '../../src/components/AuthBits';
import { PrimaryPill, TextLink } from '../../src/components/AuthButtons';
import { PasswordField } from '../../src/components/PasswordField';
import { useTheme } from '../../src/theme/useTheme';
import { holdTheme, releaseTheme } from '../../src/theme/themeHold';
import { fonts, radii } from '../../src/theme/tokens';
import { CaptchaGate, type CaptchaHandle } from '../../src/components/CaptchaGate';
import { captchaOptions } from '../../src/lib/captcha';
import { supabase } from '../../src/lib/supabase';
import { friendlyError } from '../../src/lib/errors';
import { hasLiveCode, sendCode, signUpWithPassword, takeDifferentEmail } from '../../src/lib/otpFlow';
import { PASSWORD_MESSAGE, passwordErrorKind, passwordProblem, type PasswordErrorKind } from '../../src/lib/passwordLogic';
import { clearPendingPassword, pendingPasswordFor, setPendingPassword } from '../../src/lib/recoveryHold';
import { EMAIL_HINT, isFullEmail } from '../../src/lib/authCopy';
import { useT } from '../../src/i18n';

export default function EmailEntry() {
  const { c, mode: look } = useTheme();
  const router = useRouter();
  const t = useT();
  const params = useLocalSearchParams<{ mode?: string; email?: string }>();
  const [mode, setMode] = useState<'sign-up' | 'log-in'>(params.mode === 'log-in' ? 'log-in' : 'sign-up');
  const signUp = mode === 'sign-up';
  const [email, setEmail] = useState(params.email ?? '');
  const [password, setPassword] = useState('');
  const [prev, setPrev] = useState<string | null>(null);
  const captcha = useRef<CaptchaHandle>(null);
  const passwordRef = useRef<React.ElementRef<typeof TextInput>>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [pwErr, setPwErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [focus, setFocus] = useState(false);
  const [touched, setTouched] = useState(false);
  const attempt = useRef(0); // goes up when the person moves on: a late answer must not open a page or show an error

  // Leaving the flow forgets the typed password.
  useEffect(() => () => { attempt.current++; clearPendingPassword(); if (timer.current) clearTimeout(timer.current); }, []);

  // Coming back from "Use a different email": start with an empty field and offer the old address again.
  useFocusEffect(useCallback(() => {
    const old = takeDifferentEmail();
    if (old) { setEmail(''); setPrev(old); setErr(null); setPwErr(null); setTouched(false); }
  }, []));

  const valid = isFullEmail(email);
  const showHint = touched && email.trim().length > 0 && !valid;
  const toCode = (e: string) => router.push({ pathname: '/(onboarding)/code', params: { email: e, purpose: 'signup' } } as never);
  const showError = (kind: PasswordErrorKind, fallback: string) => {
    const key = PASSWORD_MESSAGE[kind];
    if (key && kind !== 'rate') setPwErr(t(key)); else setErr(key ? t(key) : fallback);
  };
  const switchMode = (next: 'sign-up' | 'log-in') => {
    attempt.current++; setBusy(false); clearPendingPassword(); setMode(next); setPassword(''); setErr(null); setPwErr(null);
  };

  const create = async (clean: string) => {
    const problem = passwordProblem(password);
    if (problem) { setPwErr(t(problem === 'long' ? 'auth.password.tooLong' : 'auth.password.tooShort')); return; }
    // A code for this address and password is still valid (R15-52): no new human check and no new email.
    const live = hasLiveCode(clean, 'signup') && pendingPasswordFor(clean) === password;
    setPendingPassword(clean, password);
    const mine = ++attempt.current; const stale = () => mine !== attempt.current;
    if (live) { toCode(clean); return; }
    setBusy(true);
    try {
      const token = await captcha.current?.getToken();
      if (stale()) return;
      const r = await signUpWithPassword(clean, password, token);
      if (stale()) return;
      if (r.signedIn) { clearPendingPassword(); onlineManager.setOnline(true); return; }
      if (r.proceed) { if (r.error) setErr(r.error); toCode(clean); return; }
      clearPendingPassword();
      showError(r.kind ?? 'other', r.error ?? '');
    } catch (x) { if (!stale()) { clearPendingPassword(); setErr(friendlyError(x)); } } finally { if (!stale()) setBusy(false); }
  };

  const logIn = async (clean: string) => {
    if (!password) return;
    setBusy(true);
    let signedIn = false;
    const mine = ++attempt.current; const stale = () => mine !== attempt.current;
    try {
      const token = await captcha.current?.getToken();
      if (stale()) return;
      holdTheme(look); // R15-56: the saved look arrives with the session; keep this one until the gate moves on
      const { error } = await supabase.auth.signInWithPassword({ email: clean, password, options: captchaOptions(token) });
      if (!error) {
        signedIn = true;
        Keyboard.dismiss(); clearPendingPassword(); onlineManager.setOnline(true);
        timer.current = setTimeout(() => setBusy(false), 15_000); // stays busy until the gate moves on (R18-04), but never for good
        return;
      }
      releaseTheme();
      if (stale()) return;
      const kind = passwordErrorKind(error);
      if (kind !== 'not_confirmed') { showError(kind, friendlyError(error)); return; }
      // Right password, address never confirmed: send a new sign-up code.
      const again = await captcha.current?.getToken();
      if (stale()) return;
      const r = await sendCode('signup', clean, again);
      if (stale()) return;
      if (r.error) setErr(r.error);
      if (r.proceed) { setPendingPassword(clean, password); toCode(clean); }
    } catch (x) { releaseTheme(); if (!stale()) setErr(friendlyError(x)); } finally { if (!signedIn && !stale()) setBusy(false); }
  };

  const submit = async () => {
    if (busy) return;
    const clean = email.trim();
    if (!isFullEmail(clean)) { setTouched(true); return; }
    setErr(null); setPwErr(null);
    await (signUp ? create(clean) : logIn(clean));
  };
  // Emptied first, or the phone offers to save a password that did not work.
  const forgot = () => { attempt.current++; setBusy(false); setPassword(''); setPwErr(null); router.push({ pathname: '/(onboarding)/forgot-password', params: { email: email.trim() } } as never); };
  const note = { color: c.danger, fontFamily: fonts.semibold, fontSize: 14, textAlign: 'center' } as const;
  const title = checking ? t('auth.password.tickBox') : busy ? (signUp ? t('auth.password.sending') : t('auth.signingIn')) : t(signUp ? 'auth.password.create' : 'auth.password.logIn');

  return (
    <Screen style={{ paddingHorizontal: 24 }}>
      <BackButton onPress={() => (router.canGoBack() ? router.back() : router.replace('/(onboarding)/log-in' as never))} />
      <KeyboardAvoid behavior="padding" style={{ flex: 1 }}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, gap: 14, paddingVertical: 12 }}>
          {/* Centred in the free space, so the fine print sits at the bottom of the page. */}
          <View style={{ flexGrow: 1, justifyContent: 'center', gap: 14 }}>
            <AuthTitle>{t(signUp ? 'auth.password.signUpTitle' : 'auth.password.logInTitle')}</AuthTitle>
            <AuthBody>{t(signUp ? 'auth.password.signUpBody' : 'auth.password.logInBody')}</AuthBody>
            <TextInput value={email} onChangeText={(v) => { setEmail(v); setErr(null); setPwErr(null); }} placeholder="you@example.com" placeholderTextColor={c.textMuted}
              autoCapitalize="none" autoCorrect={false} autoComplete="email" textContentType="username" keyboardType="email-address" returnKeyType="next" submitBehavior="submit" onSubmitEditing={() => passwordRef.current?.focus()}
              onFocus={() => setFocus(true)} onBlur={() => { setFocus(false); setTouched(true); }} accessibilityLabel={t('auth.password.emailLabel')}
              style={{ height: 54, borderRadius: radii.pill, paddingHorizontal: 22, fontSize: 17, fontFamily: fonts.medium, color: c.text, backgroundColor: c.surface, borderWidth: 2, borderColor: showHint ? c.danger : focus ? c.primary : look === 'light' ? '#E9C9D2' : c.border }} />
            {prev && !email ? <View style={{ alignItems: 'center' }}><TextLink label={`Use ${prev} again`} onPress={() => { setEmail(prev); setPrev(null); }} /></View> : null}
            {showHint ? <Text accessibilityLiveRegion="polite" style={note}>{EMAIL_HINT}</Text> : null}
            <PasswordField key={mode} ref={passwordRef} kind={signUp ? 'new' : 'current'} label={t('auth.password.label')} value={password} error={!!pwErr}
              onChangeText={(v) => { setPassword(v); setErr(null); setPwErr(null); }} returnKeyType="go" onSubmitEditing={() => void submit()} />
            {pwErr ? <Text accessibilityLiveRegion="polite" style={note}>{pwErr}</Text>
              : signUp ? <Text style={{ color: c.textMuted, fontFamily: fonts.medium, fontSize: 14, textAlign: 'center' }}>{t('auth.password.hint')}</Text> : null}
            {err ? <Text accessibilityLiveRegion="polite" style={note}>{err}</Text> : null}
            <CaptchaGate ref={captcha} onVisibleChange={setChecking} />
            {signUp ? null : <View style={{ alignItems: 'center' }}><TextLink label={t('auth.password.forgot')} onPress={forgot} /></View>}
            <View><PrimaryPill title={title} onPress={() => void submit()} disabled={busy || !valid || (!signUp && !password)} /></View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center' }}>
              <Text style={{ color: c.textMuted, fontFamily: fonts.medium, fontSize: 15 }}>{t(signUp ? 'auth.password.haveAccount' : 'auth.password.newHere')}</Text>
              <Text accessibilityRole="link" onPress={() => switchMode(signUp ? 'log-in' : 'sign-up')} style={{ color: c.link, fontFamily: fonts.bold, fontSize: 15, paddingVertical: 12 }}>{t(signUp ? 'auth.password.logIn' : 'auth.password.createSpace')}</Text>
            </View>
          </View>
          {signUp && <FinePrint />}
        </ScrollView>
      </KeyboardAvoid>
    </Screen>
  );
}
