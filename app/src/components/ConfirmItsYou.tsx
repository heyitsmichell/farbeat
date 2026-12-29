// "Confirm it's you": a code to the account's own email before something sensitive. Unmounting cancels it.
import { useEffect, useRef, useState } from 'react';
import { BackHandler, ScrollView } from 'react-native';
import { BackButton } from './AuthBits';
import type { CaptchaHandle } from './CaptchaGate';
import { CodeStep, useSecondsLeft, type CodeBusy } from './CodeStep';
import { KeyboardAvoid } from './KeyboardAvoid';
import { RESEND_SECONDS, resendLabel } from '../lib/accountApi';
import { checkConfirmCode, codeSentRecently, failKey, failKind, forgetCodeSent, markCodeSent, sendConfirmCode } from '../lib/confirmCode';
import { friendlyError } from '../lib/errors';
import { Screen } from '../ui';
import { useT } from '../i18n';
import type { TKey } from '../i18n/types';

export function ConfirmItsYou({ email, onBack, onConfirmed, sentence = 'settings.confirm.beforeGoogle' }: { email: string; onBack: () => void; onConfirmed: () => void; sentence?: TKey }) {
  const t = useT();
  const captcha = useRef<CaptchaHandle>(null);
  const alive = useRef(true);
  const running = useRef(false); // stays true after success, so it confirms once
  const [code, setCode] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState<CodeBusy>('send');
  const [err, setErr] = useState<string | null>(null);
  const [left, setLeft] = useSecondsLeft();

  const show = (error: unknown, hasCode: boolean) => {
    const key = failKey(failKind(error), hasCode);
    setErr(key ? t(key) : friendlyError(error));
  };
  const empty = () => { setCode(''); setAttempt((n) => n + 1); };
  const send = async () => {
    if (running.current) return;
    running.current = true; setBusy('send'); setErr(null);
    let error: unknown;
    try {
      const token = await captcha.current?.getToken();
      if (!alive.current) return;
      ({ error } = await sendConfirmCode(email, token));
    } catch (x) { error = x; }
    if (!alive.current) return;
    running.current = false; setBusy(null);
    if (!error) { markCodeSent(email); setSent(true); empty(); setLeft(RESEND_SECONDS); return; }
    if (failKind(error) === 'rate' && codeSentRecently(email)) setSent(true);
    // A wrong-code answer means nothing when sending.
    if (failKind(error) === 'wrong') setErr(friendlyError(error)); else show(error, code.length > 0);
  };
  const verify = async (token: string) => {
    if (running.current || !sent || token.length !== 6) return;
    running.current = true; setBusy('check'); setErr(null);
    let error: unknown;
    try { ({ error } = await checkConfirmCode(email, token)); } catch (x) { error = x; }
    if (!alive.current) return;
    if (!error) { forgetCodeSent(); onConfirmed(); return; }
    running.current = false; setBusy(null);
    const kind = failKind(error);
    if (kind === 'wrong' || kind === 'rate') empty();
    show(error, true);
  };
  const onCode = (d: string) => { if (d === code) return; setCode(d); setErr(null); if (d.length === 6) void verify(d); };

  useEffect(() => { alive.current = true; void send(); return () => { alive.current = false; }; }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { onBack(); return true; });
    return () => sub.remove();
  }, [onBack]);

  return (
    <Screen style={{ paddingHorizontal: 24 }}>
      <BackButton onPress={onBack} />
      <KeyboardAvoid behavior="padding" style={{ flex: 1 }}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, gap: 14, paddingVertical: 12 }}>
          <CodeStep title={t('settings.confirm.title')} email={email} hint={t('auth.password.codeRecovery')}
            lead={t(sent ? sentence : busy === 'send' ? 'settings.confirm.sendingTo' : 'settings.confirm.failedTo')}
            code={code} onCode={onCode} onConfirm={() => void verify(code)} attempt={attempt} sent={sent} busy={busy} err={err}
            left={left} waitLabel={resendLabel(left)} resendTitle={t('settings.changeEmail.resend')} onResend={() => void send()} captchaRef={captcha} />
        </ScrollView>
      </KeyboardAvoid>
    </Screen>
  );
}
