import { useEffect, useRef, useState } from 'react';
import { BackHandler, ScrollView, Text, TextInput, View } from 'react-native';
import { KeyboardAvoid } from '../../src/components/KeyboardAvoid';
import { useRouter } from 'expo-router';
import { useT } from '../../src/i18n';
import { Screen } from '../../src/ui';
import { AuthBody, AuthTitle, BackButton, NoteCard } from '../../src/components/AuthBits';
import { PrimaryPill, TextLink } from '../../src/components/AuthButtons';
import { CodeStep, useSecondsLeft, type CodeBusy } from '../../src/components/CodeStep';
import { afterEmailSend, emailStep, failKey, failKind } from '../../src/lib/confirmCode';
import { formatCountdown } from '../../src/lib/countdown';
import { friendlyError } from '../../src/lib/errors';
import { useAuth } from '../../src/lib/AppProvider';
import { useTheme } from '../../src/theme/useTheme';
import { fonts, radii } from '../../src/theme/tokens';
import {
  PROVIDER_NOTE, RESEND_SECONDS, canChangeEmail, checkNewEmail, confirmEmailChange, emailErrorCopy, maskEmail, requestEmailChange,
} from '../../src/lib/accountApi';

export default function ChangeEmail() {
  const { c, mode } = useTheme();
  const t = useT();
  const router = useRouter();
  const { session } = useAuth();
  const current = session?.user?.email ?? '';
  const allowed = canChangeEmail(session);
  const [email, setEmail] = useState('');
  const [step, setStep] = useState<'form' | 'current' | 'new' | 'done'>('form');
  const [code, setCode] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<CodeBusy>(null);
  const [focus, setFocus] = useState(false);
  const [left, setLeft] = useSecondsLeft();
  const from = useRef(current); // the address the first code went to
  const sentFor = useRef<string | null>(null);
  const confirmed = useRef(false); // the first code was accepted
  const running = useRef(false);
  const visit = useRef(0); // bumped by Back, so a late answer is ignored

  const check = checkNewEmail(email, current);
  const empty = () => { setCode(''); setAttempt((n) => n + 1); };
  const message = (error: unknown, hasCode: boolean) => {
    const key = failKey(failKind(error), hasCode);
    return key ? t(key) : friendlyError(error);
  };
  /** Asks for a new pair of codes. Null when Back was pressed meanwhile. */
  const askCodes = async (wanted: string) => {
    const at = visit.current;
    running.current = true; setBusy('send'); setErr(null);
    let error: unknown;
    try { ({ error } = await requestEmailChange(wanted)); } catch (x) { error = x; }
    if (at !== visit.current) return null;
    running.current = false; setBusy(null);
    if (!error) { sentFor.current = wanted; confirmed.current = false; from.current = current; setLeft(RESEND_SECONDS); }
    return { error };
  };
  const send = async () => {
    if (running.current || !allowed) return;
    if (!check.ok) { setErr(check.message); return; }
    const r = await askCodes(check.email);
    if (!r) return;
    const next = afterEmailSend(r.error, check.email, sentFor.current, confirmed.current);
    const kind = r.error ? failKind(r.error) : null;
    if (next === 'stay') { setErr(kind === 'offline' ? t('settings.confirm.offline') : emailErrorCopy(r.error as Parameters<typeof emailErrorCopy>[0])); return; }
    setEmail(check.email); empty(); setStep(next);
    if (r.error) setErr(message(r.error, false));
  };
  const verify = async (token: string) => {
    if (running.current || (step !== 'current' && step !== 'new') || token.length !== 6) return;
    const at = visit.current;
    running.current = true; setBusy('check'); setErr(null);
    let r: { error: unknown; email: string | null };
    try { r = await confirmEmailChange(step === 'current' ? from.current : email, token); } catch (x) { r = { error: x, email: null }; }
    if (!r.error && step === 'current') confirmed.current = true;
    if (at !== visit.current) return;
    running.current = false; setBusy(null);
    if (r.error) {
      const kind = failKind(r.error);
      if (kind === 'wrong' || kind === 'rate') empty();
      setErr(message(r.error, true));
      return;
    }
    const next = emailStep(step, r.email, email);
    if (next === 'done') { setStep('done'); return; }
    empty();
    if (next === 'next') setStep('new');
    else setErr(friendlyError(null)); // accepted, but the address did not change: never "All set"
  };
  const onCode = (d: string) => { if (d === code) return; setCode(d); setErr(null); if (d.length === 6) void verify(d); };
  // Supabase starts over with a new pair, so this goes back to the first code.
  const resend = async () => {
    if (left > 0 || running.current) return;
    const r = await askCodes(email);
    if (!r) return;
    if (!r.error) { empty(); setStep('current'); return; }
    if (failKind(r.error) === 'rate') setLeft(RESEND_SECONDS);
    setErr(message(r.error, code.length > 0));
  };
  const toForm = () => { visit.current += 1; running.current = false; setBusy(null); setStep('form'); setCode(''); setErr(null); };
  const onCodePage = step === 'current' || step === 'new';
  useEffect(() => {
    if (!onCodePage) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { toForm(); return true; });
    return () => sub.remove();
  }, [onCodePage]); // eslint-disable-line react-hooks/exhaustive-deps
  const back = () => (router.canGoBack() ? router.back() : router.replace('/settings' as never));
  const errText = err ? <Text accessibilityLiveRegion="polite" style={{ color: c.danger, fontFamily: fonts.semibold, fontSize: 14, textAlign: 'center' }}>{err}</Text> : null;

  return (
    <Screen style={{ paddingHorizontal: 24 }}>
      <BackButton onPress={onCodePage ? toForm : back} />
      <KeyboardAvoid behavior="padding" style={{ flex: 1 }}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, justifyContent: onCodePage ? 'flex-start' : 'center', gap: 14, paddingVertical: 12 }}>
          {step === 'form' ? (
            <>
              <AuthTitle>{t('settings.changeEmail.title')}</AuthTitle>
              <AuthBody>{t('settings.changeEmail.now')}<Text style={{ fontFamily: fonts.bold, color: c.text }}>{maskEmail(current) || t('settings.changeEmail.notSet')}</Text></AuthBody>
              <TextInput value={email} onChangeText={(t) => { setEmail(t); setErr(null); }} editable={allowed} placeholder={t('settings.changeEmail.placeholder')} placeholderTextColor={c.textMuted}
                autoCapitalize="none" autoCorrect={false} autoComplete="email" textContentType="emailAddress" keyboardType="email-address" returnKeyType="send" onSubmitEditing={send}
                onFocus={() => setFocus(true)} onBlur={() => setFocus(false)} accessibilityLabel={t('settings.changeEmail.inputA11y')}
                style={{ height: 54, borderRadius: radii.pill, paddingHorizontal: 22, fontSize: 17, fontFamily: fonts.medium, color: c.text, opacity: allowed ? 1 : 0.5, backgroundColor: c.surface, borderWidth: 2, borderColor: err ? c.danger : focus ? c.primary : mode === 'light' ? '#E9C9D2' : c.border }} />
              {errText}
              <View><PrimaryPill title={busy ? t('settings.changeEmail.sending') : t('settings.changeEmail.send')} onPress={send} busy={!!busy} disabled={!!busy || !allowed || !check.ok} /></View>
              {!allowed ? <NoteCard tint="lavenderTint" title={t('settings.changeEmail.providerTitle')}>{PROVIDER_NOTE}</NoteCard> : null}
            </>
          ) : onCodePage ? (
            <CodeStep title={t(step === 'current' ? 'settings.confirm.title' : 'settings.confirm.newTitle')}
              lead={t(step === 'current' ? 'settings.confirm.beforeEmail' : 'settings.confirm.thanks')}
              email={step === 'current' ? from.current : email}
              hint={t(step === 'current' ? 'settings.confirm.hintNext' : 'auth.password.codeRecovery')}
              code={code} onCode={onCode} onConfirm={() => void verify(code)} attempt={attempt} sent busy={busy} err={err}
              left={left} waitLabel={t('settings.confirm.resendBothIn', { time: formatCountdown(left) })} resendTitle={t('settings.confirm.resendBoth')} onResend={() => void resend()}>
              {step === 'new' ? <TextLink label={t('settings.changeEmail.different')} onPress={() => { toForm(); setEmail(''); }} /> : null}
            </CodeStep>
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
