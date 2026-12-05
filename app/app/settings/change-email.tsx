import { useEffect, useState } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';
import { KeyboardAvoid } from '../../src/components/KeyboardAvoid';
import { useRouter } from 'expo-router';
import { useT } from '../../src/i18n';
import { Screen } from '../../src/ui';
import { AuthBody, AuthTitle, BackButton, NoteCard } from '../../src/components/AuthBits';
import { PrimaryPill, TextLink } from '../../src/components/AuthButtons';
import { OtpBoxes } from '../../src/components/OtpBoxes';
import { useAuth } from '../../src/lib/AppProvider';
import { useTheme } from '../../src/theme/useTheme';
import { fonts, radii } from '../../src/theme/tokens';
import {
  PROVIDER_NOTE, RESEND_SECONDS, canChangeEmail, checkNewEmail, confirmEmailChange, emailErrorCopy, emailErrorKind, maskEmail, requestEmailChange, resendLabel,
} from '../../src/lib/accountApi';

export default function ChangeEmail() {
  const { c, mode } = useTheme();
  const t = useT();
  const router = useRouter();
  const { session } = useAuth();
  const current = session?.user?.email ?? '';
  const allowed = canChangeEmail(session);
  const [email, setEmail] = useState('');
  const [step, setStep] = useState<'form' | 'code' | 'done'>('form');
  const [code, setCode] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [focus, setFocus] = useState(false);
  const [left, setLeft] = useState(0);

  useEffect(() => {
    if (left <= 0) return;
    const id = setTimeout(() => setLeft((n) => n - 1), 1000);
    return () => clearTimeout(id);
  }, [left]);

  const check = checkNewEmail(email, current);
  const send = async () => {
    if (busy || !allowed) return;
    if (!check.ok) { setErr(check.message); return; }
    setBusy(true); setErr(null);
    const { error } = await requestEmailChange(check.email);
    setBusy(false);
    if (error) {
      setErr(emailErrorCopy(error));
      if (emailErrorKind(error) !== 'rate') return;
    }
    setEmail(check.email); setCode(''); setLeft(RESEND_SECONDS); setStep('code');
  };
  const verify = async (token: string) => {
    if (busy || token.length !== 6) return;
    setBusy(true); setErr(null);
    const { error } = await confirmEmailChange(email.trim(), token);
    setBusy(false);
    if (error) { setErr(emailErrorCopy(error)); setCode(''); return; }
    setStep('done');
  };
  const onCode = (d: string) => { setCode(d); setErr(null); if (d.length === 6) void verify(d); };
  const resend = async () => {
    if (left > 0 || busy) return;
    setBusy(true); setErr(null);
    const { error } = await requestEmailChange(email.trim());
    setBusy(false);
    if (error) setErr(emailErrorCopy(error));
    setLeft(RESEND_SECONDS);
  };
  const back = () => (router.canGoBack() ? router.back() : router.replace('/settings' as never));
  const errText = err ? <Text accessibilityLiveRegion="polite" style={{ color: c.danger, fontFamily: fonts.semibold, fontSize: 14, textAlign: 'center' }}>{err}</Text> : null;

  return (
    <Screen style={{ paddingHorizontal: 24 }}>
      <BackButton onPress={step === 'code' ? () => { setStep('form'); setErr(null); } : back} />
      <KeyboardAvoid behavior="padding" style={{ flex: 1 }}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', gap: 14, paddingVertical: 12 }}>
          {step === 'form' ? (
            <>
              <AuthTitle>{t('settings.changeEmail.title')}</AuthTitle>
              <AuthBody>{t('settings.changeEmail.now')}<Text style={{ fontFamily: fonts.bold, color: c.text }}>{maskEmail(current) || t('settings.changeEmail.notSet')}</Text></AuthBody>
              <TextInput value={email} onChangeText={(t) => { setEmail(t); setErr(null); }} editable={allowed} placeholder={t('settings.changeEmail.placeholder')} placeholderTextColor={c.textMuted}
                autoCapitalize="none" autoCorrect={false} autoComplete="email" textContentType="emailAddress" keyboardType="email-address" returnKeyType="send" onSubmitEditing={send}
                onFocus={() => setFocus(true)} onBlur={() => setFocus(false)} accessibilityLabel={t('settings.changeEmail.inputA11y')}
                style={{ height: 54, borderRadius: radii.pill, paddingHorizontal: 22, fontSize: 17, fontFamily: fonts.medium, color: c.text, opacity: allowed ? 1 : 0.5, backgroundColor: c.surface, borderWidth: 2, borderColor: err ? c.danger : focus ? c.primary : mode === 'light' ? '#E9C9D2' : c.border }} />
              {errText}
              <View><PrimaryPill title={busy ? t('settings.changeEmail.sending') : t('settings.changeEmail.send')} onPress={send} disabled={busy || !allowed || !check.ok} /></View>
              {!allowed ? <NoteCard tint="lavenderTint" title={t('settings.changeEmail.providerTitle')}>{PROVIDER_NOTE}</NoteCard> : null}
            </>
          ) : step === 'code' ? (
            <>
              <AuthTitle>{t('settings.changeEmail.checkTitle')}</AuthTitle>
              <AuthBody>{t('settings.changeEmail.sentTo')}<Text style={{ fontFamily: fonts.bold, color: c.text }}>{email}</Text></AuthBody>
              <OtpBoxes code={code} onChange={onCode} disabled={busy} />
              {errText}
              <View><PrimaryPill title={busy ? t('settings.changeEmail.checking') : t('settings.changeEmail.confirm')} onPress={() => verify(code)} disabled={busy || code.length !== 6} /></View>
              <View style={{ alignItems: 'center' }}>
                {left > 0
                  ? <View style={{ minHeight: 44, justifyContent: 'center' }}><Text style={{ color: c.textMuted, fontFamily: fonts.bold, fontSize: 15 }}>{resendLabel(left)}</Text></View>
                  : <TextLink label={t('settings.changeEmail.resend')} onPress={resend} />}
                <TextLink label={t('settings.changeEmail.different')} onPress={() => { setStep('form'); setCode(''); setErr(null); setEmail(''); }} />
              </View>
            </>
          ) : (
            <>
              <AuthTitle>{t('settings.changeEmail.allSet')}</AuthTitle>
              <AuthBody>{t('settings.changeEmail.isNow')}<Text style={{ fontFamily: fonts.bold, color: c.text }}>{email}</Text></AuthBody>
              <View><PrimaryPill title={t('settings.changeEmail.backToSettings')} onPress={back} /></View>
            </>
          )}
        </ScrollView>
      </KeyboardAvoid>
    </Screen>
  );
}
