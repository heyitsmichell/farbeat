// After a recovery code (or a sign-up whose password is gone from memory). The gate is held while this page is up.
import { useEffect, useRef, useState } from 'react';
import { BackHandler, Keyboard, ScrollView, Text, View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { KeyboardAvoid } from '../../src/components/KeyboardAvoid';
import { Screen } from '../../src/ui';
import { AuthBody, AuthTitle, BackButton } from '../../src/components/AuthBits';
import { PrimaryPill } from '../../src/components/AuthButtons';
import { PasswordField } from '../../src/components/PasswordField';
import { useTheme } from '../../src/theme/useTheme';
import { fonts } from '../../src/theme/tokens';
import { friendlyError } from '../../src/lib/errors';
import { saveNewPassword } from '../../src/lib/otpFlow';
import { PASSWORD_MESSAGE, passwordErrorKind, passwordProblem } from '../../src/lib/passwordLogic';
import { clearPendingPassword, isGateHeld, releaseGate } from '../../src/lib/recoveryHold';
import { signOutEverywhere } from '../../src/lib/signOut';
import { useT } from '../../src/i18n';

export default function NewPassword() {
  const { c } = useTheme();
  const router = useRouter();
  const t = useT();
  const [password, setPassword] = useState('');
  const [pwErr, setPwErr] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Only reachable while the gate is held (a link could open it otherwise).
  useEffect(() => {
    if (!isGateHeld()) router.replace('/' as never);
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, []);

  /** Leaving backwards signs out, then back to Log in. The hold goes only once the session is gone. */
  const leave = async () => {
    if (running.current) return;
    running.current = true; setBusy(true); setErr(null);
    try {
      const r = await signOutEverywhere();
      if (r?.error) { setErr(friendlyError(r.error)); return; }
      clearPendingPassword(); releaseGate();
      router.replace('/(onboarding)/log-in' as never);
    } catch (x) { setErr(friendlyError(x)); } finally { running.current = false; setBusy(false); }
  };
  const leaveRef = useRef(leave); leaveRef.current = leave;
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { void leaveRef.current(); return true; });
    return () => sub.remove();
  }, []);

  const save = async () => {
    if (running.current) return;
    const problem = passwordProblem(password);
    if (problem) { setPwErr(t(problem === 'long' ? 'auth.password.tooLong' : 'auth.password.tooShort')); return; }
    running.current = true; setBusy(true); setErr(null); setPwErr(null);
    let ok = false;
    try {
      const { error } = await saveNewPassword(password);
      if (error) {
        const key = PASSWORD_MESSAGE[passwordErrorKind(error, password)];
        if (key) setPwErr(t(key)); else setErr(friendlyError(error));
        return;
      }
      ok = true; Keyboard.dismiss(); // the gate moves on
      timer.current = setTimeout(() => { running.current = false; setBusy(false); }, 15_000);
    } catch (x) { setErr(friendlyError(x)); } finally { if (!ok) { running.current = false; setBusy(false); } }
  };
  const note = { color: c.danger, fontFamily: fonts.semibold, fontSize: 14, textAlign: 'center' } as const;

  return (
    <Screen style={{ paddingHorizontal: 24 }}>
      <Stack.Screen options={{ gestureEnabled: false }} />
      <BackButton onPress={() => void leave()} />
      <KeyboardAvoid behavior="padding" style={{ flex: 1 }}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', gap: 14, paddingVertical: 12 }}>
          <AuthTitle>{t('auth.password.newTitle')}</AuthTitle>
          <AuthBody>{t('auth.password.newBody')}</AuthBody>
          <PasswordField kind="new" label={t('auth.password.newLabel')} value={password} error={!!pwErr} onChangeText={(v) => { setPassword(v); setPwErr(null); setErr(null); }} returnKeyType="go" onSubmitEditing={() => void save()} />
          {pwErr ? <Text accessibilityLiveRegion="polite" style={note}>{pwErr}</Text>
            : <Text style={{ color: c.textMuted, fontFamily: fonts.medium, fontSize: 14, textAlign: 'center' }}>{t('auth.password.hint')}</Text>}
          {err ? <Text accessibilityLiveRegion="polite" style={note}>{err}</Text> : null}
          <View><PrimaryPill title={busy ? t('auth.password.saving') : t('auth.password.saveAndLogIn')} onPress={() => void save()} disabled={busy} /></View>
        </ScrollView>
      </KeyboardAvoid>
    </Screen>
  );
}
