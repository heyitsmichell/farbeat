// Change password: the current one, or (forgotten) a code to the signed-in email. Saving signs out the other phones.
// `?mode=add`: a first password for someone with only Google. The route alone proves nothing, so it is checked here.
import { useEffect, useRef, useState } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { onlineManager } from '@tanstack/react-query';
import { KeyboardAvoid } from '../../src/components/KeyboardAvoid';
import { Screen } from '../../src/ui';
import { AuthBody, AuthTitle, BackButton, NoteCard } from '../../src/components/AuthBits';
import { PrimaryPill, TextLink } from '../../src/components/AuthButtons';
import { OtpBoxes } from '../../src/components/OtpBoxes';
import { PasswordField } from '../../src/components/PasswordField';
import { CaptchaGate, type CaptchaHandle } from '../../src/components/CaptchaGate';
import { useAuth, useMyCouple } from '../../src/lib/AppProvider';
import { useTheme } from '../../src/theme/useTheme';
import { fonts } from '../../src/theme/tokens';
import { supabase } from '../../src/lib/supabase';
import { friendlyError } from '../../src/lib/errors';
import { RESEND_SECONDS, emailErrorCopy, resendLabel } from '../../src/lib/accountApi';
import { changePassword, forgetSentCode, sendCode } from '../../src/lib/otpFlow';
import { PASSWORD_MESSAGE, markPasswordAdded, passwordErrorKind, passwordProblem } from '../../src/lib/passwordLogic';
import { isRecentProof } from '../../src/lib/confirmCode';
import { useT } from '../../src/i18n';

const WAYS = '/settings/sign-in-methods' as never;

export default function ChangePassword() {
  const { c } = useTheme();
  const t = useT();
  const router = useRouter();
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  const [way, setWay] = useState<'checking' | 'add' | 'change'>(mode === 'add' ? 'checking' : 'change');
  const add = way === 'add';
  const { session } = useAuth();
  const email = session?.user?.email ?? '';
  const partner = useMyCouple().data?.partner?.display_name?.trim();
  const captcha = useRef<CaptchaHandle>(null);
  const nextRef = useRef<React.ElementRef<typeof TextInput>>(null);
  const [step, setStep] = useState<'form' | 'code' | 'done'>('form');
  const [recovered, setRecovered] = useState(false); // a right code: the current password is no longer asked
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [code, setCode] = useState('');
  const [currentErr, setCurrentErr] = useState<string | null>(null);
  const [nextErr, setNextErr] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [left, setLeft] = useState(0);

  useEffect(() => {
    if (left <= 0) return;
    const id = setTimeout(() => setLeft((n) => n - 1), 1000);
    return () => clearTimeout(id);
  }, [left]);

  // Add mode skips the current password, so it needs all of: no "email" way, a recent proof, only Google, no password yet.
  useEffect(() => {
    if (way !== 'checking') return;
    let live = true;
    void (async () => {
      try {
        const { data, error } = await supabase.auth.getUserIdentities();
        if (error) throw error;
        const ways = (data?.identities ?? []).map((i) => i.provider);
        if (ways.includes('email')) { if (live) setWay('change'); return; }
        const token = (await supabase.auth.getSession()).data.session?.access_token;
        if (!live) return;
        if (!isRecentProof(token, Date.now()) || !ways.length || ways.some((p) => p !== 'google')) { router.dismissTo(WAYS); return; }
        const has = await supabase.rpc('add_email_way');
        if (has.error) throw has.error;
        if (live) setWay(has.data === false ? 'add' : 'change'); // true: there is a password after all
      } catch (x) { if (live) setErr(friendlyError(x)); }
    })();
    return () => { live = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const needsCurrent = !add && !recovered;
  const save = async () => {
    if (busy || !next || (needsCurrent && !current)) return;
    const problem = passwordProblem(next);
    if (problem) { setNextErr(t(problem === 'long' ? 'auth.password.tooLong' : 'auth.password.tooShort')); return; }
    setBusy(true); setErr(null); setCurrentErr(null); setNextErr(null);
    try {
      const { error } = await changePassword(next, needsCurrent ? { email, password: current, captchaToken: await captcha.current?.getToken() } : undefined, add);
      if (error) {
        const kind = passwordErrorKind(error, next);
        const key = PASSWORD_MESSAGE[kind];
        if (!key || (add && kind === 'current_wrong')) setErr(friendlyError(error)); else if (kind === 'current_wrong') setCurrentErr(t(key)); else setNextErr(t(key));
        return;
      }
      setCurrent(''); setNext('');
      if (!add) { setStep('done'); return; }
      try { await supabase.rpc('add_email_way'); } catch { /* Ways to sign in tries again */ }
      markPasswordAdded();
      router.dismissTo(WAYS);
    } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); }
  };
  const send = async () => {
    if (busy || !email) return;
    setBusy(true); setErr(null);
    try {
      const token = await captcha.current?.getToken();
      const r = await sendCode('recovery', email, token);
      if (r.error) setErr(r.error);
      if (r.proceed) { setCode(''); setLeft(RESEND_SECONDS); setStep('code'); }
    } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); }
  };
  const verify = async (token: string) => {
    if (busy || token.length !== 6) return;
    setBusy(true); setErr(null);
    try {
      const { error } = await supabase.auth.verifyOtp({ email, token, type: 'recovery' });
      if (error) { setErr(emailErrorCopy(error)); setCode(''); return; }
      forgetSentCode(); onlineManager.setOnline(true);
      setRecovered(true); setCurrent(''); setCurrentErr(null); setStep('form');
    } catch (x) { setErr(friendlyError(x)); setCode(''); } finally { setBusy(false); }
  };
  const onCode = (d: string) => { setCode(d); setErr(null); if (d.length === 6) void verify(d); };
  const back = () => (router.canGoBack() ? router.back() : router.replace('/settings' as never));
  const note = { color: c.danger, fontFamily: fonts.semibold, fontSize: 14, textAlign: 'center' } as const;
  const errText = err ? <Text accessibilityLiveRegion="polite" style={note}>{err}</Text> : null;
  const label = { fontFamily: fonts.bold, fontSize: 12, letterSpacing: 1, color: c.textMuted, textTransform: 'uppercase', marginBottom: -6 } as const;

  if (way === 'checking') {
    return <Screen style={{ paddingHorizontal: 24 }}><BackButton onPress={back} />{errText}</Screen>;
  }

  return (
    <Screen style={{ paddingHorizontal: 24 }}>
      <BackButton onPress={step === 'code' ? () => { setStep('form'); setErr(null); } : back} />
      <KeyboardAvoid behavior="padding" style={{ flex: 1 }}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', gap: 14, paddingVertical: 12 }}>
          {step === 'form' ? (
            <>
              <AuthTitle>{t(add ? 'auth.password.addTitle' : 'auth.password.changeTitle')}</AuthTitle>
              <AuthBody>{t(add ? 'auth.password.addBody' : 'auth.password.changeBody', { email })}</AuthBody>
              {!needsCurrent ? null : (
                <>
                  <Text style={label}>{t('auth.password.currentLabel')}</Text>
                  <PasswordField labelShown kind="current" label={t('auth.password.currentLabel')} value={current} error={!!currentErr} onChangeText={(v) => { setCurrent(v); setCurrentErr(null); setErr(null); }} returnKeyType="next" onSubmitEditing={() => nextRef.current?.focus()} />
                  {currentErr ? <Text accessibilityLiveRegion="polite" style={note}>{currentErr}</Text> : null}
                  <View style={{ alignItems: 'center' }}><TextLink label={checking ? t('auth.password.tickBox') : t('auth.password.forgot')} onPress={() => void send()} /></View>
                </>
              )}
              <Text style={label}>{t(add ? 'auth.password.addLabel' : 'auth.password.newLabel')}</Text>
              <PasswordField labelShown ref={nextRef} kind="new" label={t(add ? 'auth.password.addLabel' : 'auth.password.newLabel')} value={next} error={!!nextErr} onChangeText={(v) => { setNext(v); setNextErr(null); setErr(null); }} returnKeyType="go" onSubmitEditing={() => void save()} />
              {nextErr ? <Text accessibilityLiveRegion="polite" style={note}>{nextErr}</Text>
                : <Text style={{ color: c.textMuted, fontFamily: fonts.medium, fontSize: 14, textAlign: 'center' }}>{t('auth.password.hint')}</Text>}
              {errText}
              <CaptchaGate ref={captcha} onVisibleChange={setChecking} />
              <View><PrimaryPill title={busy ? t('auth.password.saving') : t('auth.password.save')} onPress={() => void save()} disabled={busy || !next || (needsCurrent && !current)} /></View>
              <NoteCard tint="butterTint" title={t('auth.password.phonesTitle')}>{partner ? t('auth.password.phonesWithPartner', { partner }) : t('auth.password.phones')}</NoteCard>
            </>
          ) : step === 'code' ? (
            <>
              <AuthTitle>{t('settings.changeEmail.checkTitle')}</AuthTitle>
              <AuthBody>{t('settings.changeEmail.sentTo')}<Text style={{ fontFamily: fonts.bold, color: c.text }}>{email}</Text></AuthBody>
              <OtpBoxes code={code} onChange={onCode} disabled={busy} />
              {errText}
              <View><PrimaryPill title={busy ? t('settings.changeEmail.checking') : t('settings.changeEmail.confirm')} onPress={() => void verify(code)} disabled={busy || code.length !== 6} /></View>
              <CaptchaGate ref={captcha} onVisibleChange={setChecking} />
              <View style={{ alignItems: 'center' }}>
                {left > 0
                  ? <View style={{ minHeight: 44, justifyContent: 'center' }}><Text style={{ color: c.textMuted, fontFamily: fonts.bold, fontSize: 15 }}>{resendLabel(left)}</Text></View>
                  : <TextLink label={checking ? t('auth.password.tickBox') : t('settings.changeEmail.resend')} onPress={() => void send()} />}
              </View>
            </>
          ) : (
            <>
              <AuthTitle>{t('settings.changeEmail.allSet')}</AuthTitle>
              <AuthBody>{t('auth.password.changed')}</AuthBody>
              <View><PrimaryPill title={t('settings.changeEmail.backToSettings')} onPress={back} /></View>
            </>
          )}
        </ScrollView>
      </KeyboardAvoid>
    </Screen>
  );
}
