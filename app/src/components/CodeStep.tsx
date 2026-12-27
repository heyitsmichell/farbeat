// The code page of "Confirm it's you" and of changing the email: words, six boxes, Confirm, resend, help note.
import { useEffect, useState, type ReactNode, type Ref } from 'react';
import { AccessibilityInfo, Platform, Text, View } from 'react-native';
import { AuthBody, AuthTitle, NoteCard } from './AuthBits';
import { PrimaryPill, TextLink } from './AuthButtons';
import { CaptchaGate, type CaptchaHandle } from './CaptchaGate';
import { OtpBoxes } from './OtpBoxes';
import { useTheme } from '../theme/useTheme';
import { fonts } from '../theme/tokens';
import { useT } from '../i18n';

/** Seconds left before another code may be asked for. */
export function useSecondsLeft() {
  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (left <= 0) return;
    const id = setTimeout(() => setLeft((n) => n - 1), 1000);
    return () => clearTimeout(id);
  }, [left]);
  return [left, setLeft] as const;
}

export type CodeBusy = 'send' | 'check' | null;
type Props = {
  title: string; lead: string; email: string; hint: string;
  code: string; onCode: (digits: string) => void; onConfirm: () => void;
  /** Bumped when the boxes are emptied, so they take the keyboard again. */
  attempt: number;
  /** False until a code is out: no boxes to type in and no help note. */
  sent: boolean;
  busy: CodeBusy; err: string | null;
  left: number; waitLabel: string; resendTitle: string; onResend: () => void;
  captchaRef?: Ref<CaptchaHandle>;
  children?: ReactNode;
};

export function CodeStep({ title, lead, email, hint, code, onCode, onConfirm, attempt, sent, busy, err, left, waitLabel, resendTitle, onResend, captchaRef, children }: Props) {
  const { c } = useTheme();
  const t = useT();
  // Android reads the live region by itself; iOS needs to be told.
  useEffect(() => { if (err && Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(err); }, [err]);
  const muted = (label: string) => <View style={{ minHeight: 44, justifyContent: 'center' }}><Text style={{ color: c.textMuted, fontFamily: fonts.bold, fontSize: 15 }}>{label}</Text></View>;
  return (
    <>
      <AuthTitle>{title}</AuthTitle>
      <AuthBody>{`${lead}\n`}<Text style={{ fontFamily: fonts.bold, color: c.text }}>{email}</Text></AuthBody>
      <View style={{ opacity: sent ? 1 : 0.5 }}>
        <OtpBoxes key={`${attempt}-${sent}`} code={code} onChange={onCode} autoFocus={sent} disabled={!sent || !!busy} />
      </View>
      {sent || busy === 'send' ? <AuthBody style={{ fontSize: 14 }}>{hint}</AuthBody> : null}
      {err ? <Text accessibilityLiveRegion="polite" style={{ color: c.danger, fontFamily: fonts.semibold, fontSize: 14, textAlign: 'center' }}>{err}</Text> : null}
      {captchaRef ? <CaptchaGate ref={captchaRef} /> : null}
      <View><PrimaryPill title={busy === 'check' ? t('settings.changeEmail.checking') : t('settings.changeEmail.confirm')} onPress={onConfirm} busy={busy === 'check'} disabled={!sent || !!busy || code.length !== 6} /></View>
      <View style={{ alignItems: 'center' }}>
        {busy === 'send' ? muted(t('settings.changeEmail.sending'))
          : !sent ? <TextLink label={t('auth.password.sendCode')} onPress={onResend} />
          : left > 0 ? muted(waitLabel)
          : <TextLink label={resendTitle} onPress={onResend} />}
        {children}
      </View>
      {sent || busy === 'send' ? <NoteCard tint="lavenderTint" title={t('auth.password.cantFind')}>{t('auth.password.findRecovery')}</NoteCard> : null}
    </>
  );
}
