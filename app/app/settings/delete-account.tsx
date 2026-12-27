import { useRef, useState } from 'react';
import { CaptchaGate, type CaptchaHandle } from '../../src/components/CaptchaGate';
import { captchaOptions } from '../../src/lib/captcha';
import { forgetVideos } from '../../src/lib/videoSend';
import { useAuth } from '../../src/lib/AppProvider';
import { COPY, confirmDelete, isReauthError, sendDeleteCode, type DeleteDeps } from '../../src/lib/deleteAccountFlow';
import { OtpBoxes } from '../../src/components/OtpBoxes';
import { Linking, Platform, ScrollView, Text, TextInput, View } from 'react-native';
import { KeyboardAvoid } from '../../src/components/KeyboardAvoid';
import { useRouter } from 'expo-router';
import { supabase } from '../../src/lib/supabase';
import { logOutPurchaser, STORE_SUBSCRIPTIONS_URL } from '../../src/lib/purchases';
import { useProStatus } from '../../src/lib/pro';
import { friendlyError } from '../../src/lib/errors';
import { Body, Card, H1, PressableScale, Screen } from '../../src/ui';
import { BackButton, AuthBody } from '../../src/components/AuthBits';
import { useTheme } from '../../src/theme/useTheme';
import { fonts, radii, spacing } from '../../src/theme/tokens';
import { useT } from '../../src/i18n';
import { goBack } from '../../src/lib/goBack';

const DANGER = '#A3304E';

const makeDeps = (getToken: () => Promise<string | undefined>): DeleteDeps => ({
  sendCode: async (email) => {
    let token: string | undefined;
    try { token = await getToken(); } catch (e) { return { error: e as Error }; }
    return { error: (await supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: false, ...captchaOptions(token) } })).error };
  },
  verifyCode: async (email, token) => { const r = await supabase.auth.verifyOtp({ email, token, type: 'email' }); return { error: r.error, accessToken: r.data?.session?.access_token ?? null }; },
  // The fresh session's token goes in explicitly: its amr entry proves the code was entered in the last 5 minutes.
  deleteAccount: async (accessToken) => ({ error: (await supabase.functions.invoke('delete-account', { method: 'POST', ...(accessToken ? { headers: { Authorization: `Bearer ${accessToken}` } } : {}) })).error }),
  isReauthRequired: isReauthError,
});

// Calls the `delete-account` Edge Function (doc 02 §6.4). Deletes your content; unpairs; shared timeline stays for 30 days for your partner.
export default function DeleteAccount() {
  const { c, mode } = useTheme();
  const t = useT();
  const captcha = useRef<CaptchaHandle>(null);
  const deps = makeDeps(() => captcha.current?.getToken() ?? Promise.resolve(undefined));
  const router = useRouter();
  const pro = useProStatus();
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const ready = typed.trim().toUpperCase() === 'DELETE' && !busy;
  const border = c.edgeRose;
  const { session } = useAuth();
  const email = session?.user.email ?? null;
  const [step, setStep] = useState<'confirm' | 'code'>('confirm');
  const [code, setCode] = useState('');
  const store = t(Platform.OS === 'ios' ? 'settings.deleteAccount.storeIos' : 'settings.deleteAccount.storeAndroid');

  const run = async () => {
    if (!ready) return;
    setErr(null); setBusy(true);
    if (!email) { // no email on file to send a code to: try directly; the server decides
      const { error } = await deps.deleteAccount();
      if (error) { setBusy(false); setErr((await isReauthError(error)) ? COPY.noEmail : friendlyError(error)); return; }
      await finish();
      return;
    }
    const r = await sendDeleteCode(email, deps);
    setBusy(false);
    if (!r.ok) { setErr(friendlyError(r.error)); return; }
    setCode(''); setStep('code');
  };
  const finish = async () => { if (session) forgetVideos(session.user.id); await logOutPurchaser(); await supabase.auth.signOut(); };
  const resend = async () => {
    if (!email || busy) return;
    setErr(null); setBusy(true);
    const r = await sendDeleteCode(email, deps);
    setBusy(false); setCode('');
    if (!r.ok) setErr(friendlyError(r.error));
  };
  const onCode = (digits: string) => { setCode(digits); setErr(null); }
  const submitCode = async () => {
    if (code.length !== 6 || busy || !email) return;
    setErr(null); setBusy(true);
    const r = await confirmDelete(email, code, deps);
    if (r.kind === 'deleted') { await finish(); return; }
    setBusy(false); setCode('');
    if (r.kind === 'wrong_code') setErr(COPY.wrong);
    else if (r.kind === 'reauth') setErr(COPY.expired);
    else setErr(friendlyError(r.error));
  };

  return (
    <Screen>
      <View style={{ flexDirection: 'row' }}><BackButton onPress={() => (router.canGoBack() ? router.back() : router.replace('/settings' as never))} /></View>
      <KeyboardAvoid behavior="padding" style={{ flex: 1 }}>
      <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: spacing.xl }}>
        <H1 style={{ marginTop: spacing.md, marginBottom: spacing.sm }}>{t('settings.deleteAccount.title')}</H1>
        <AuthBody style={{ textAlign: 'left', marginBottom: spacing.md }}>{t('settings.deleteAccount.intro')}</AuthBody>
        <Card>
          <Text style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 1, color: c.textMuted, marginBottom: spacing.xs }}>{t('settings.deleteAccount.whatTitle')}</Text>
          <Body>{t('settings.deleteAccount.what')}</Body>
        </Card>
        {pro.known && pro.status.is_payer ? (
          <View style={{ backgroundColor: c.butterTint, borderRadius: radii.card, padding: spacing.lg, gap: spacing.xs, borderWidth: 1.5, borderColor: border, marginBottom: spacing.md }}>
            <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: c.text }}>{t('settings.deleteAccount.payTitle')}</Text>
            <Text style={{ fontFamily: fonts.medium, fontSize: 14, lineHeight: 20, color: c.text }}>{t('settings.deleteAccount.payBody')}</Text>
            <PressableScale onPress={() => { if (STORE_SUBSCRIPTIONS_URL) void Linking.openURL(STORE_SUBSCRIPTIONS_URL).catch(() => {}); }} accessibilityRole="link" accessibilityLabel={t('settings.deleteAccount.manage', { store })} style={{ minHeight: 44, justifyContent: 'center' }}>
              <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.link }}>{t('settings.deleteAccount.manage', { store })}</Text>
            </PressableScale>
          </View>
        ) : null}
        {step === 'code' && email ? (
          <View style={{ gap: spacing.sm, marginBottom: spacing.md }}>
            <Body>{COPY.sent(email)}</Body>
            <OtpBoxes code={code} onChange={onCode} disabled={busy} />
            {err ? <Text accessibilityLiveRegion="polite" style={{ color: c.warning, fontFamily: fonts.semibold, fontSize: 14, textAlign: 'center' }}>{err}</Text> : null}
            {code.length === 6 ? (
              <PressableScale onPress={() => void submitCode()} disabled={busy} haptic accessibilityLabel={t('settings.deleteAccount.deleteBtn')} style={{ minHeight: 52, borderRadius: radii.pill, backgroundColor: DANGER, alignItems: 'center', justifyContent: 'center', opacity: busy ? 0.45 : 1 }}>
                <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: '#FFFFFF' }}>{busy ? t('settings.deleteAccount.deleting') : t('settings.deleteAccount.deleteBtn')}</Text>
              </PressableScale>
            ) : null}
        <CaptchaGate ref={captcha} onVisibleChange={setChecking} />
            <PressableScale onPress={() => void resend()} disabled={busy} accessibilityRole="button" accessibilityLabel={t('settings.deleteAccount.newCode')} style={{ minHeight: 44, minWidth: 44, justifyContent: 'center', alignItems: 'center' }}>
              <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.link }}>{t('settings.deleteAccount.newCode')}</Text>
            </PressableScale>
          </View>
        ) : (
        <>
        <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: c.text, marginBottom: spacing.xs }}>{t('settings.deleteAccount.typePrompt')}</Text>
        <TextInput value={typed} onChangeText={setTyped} autoCapitalize="characters" autoCorrect={false} placeholder={t('settings.deleteAccount.typePlaceholder')} placeholderTextColor={c.textMuted} accessibilityLabel={t('settings.deleteAccount.typePrompt')}
          style={{ backgroundColor: c.surface, color: c.text, borderRadius: radii.input, borderWidth: 2, borderColor: border, minHeight: 52, paddingHorizontal: spacing.lg, fontSize: 18, fontFamily: fonts.bold, letterSpacing: 2, marginBottom: spacing.md }} />
        {err ? <Text accessibilityLiveRegion="polite" style={{ color: c.warning, fontFamily: fonts.semibold, fontSize: 14, marginBottom: spacing.sm }}>{err}</Text> : null}
        <CaptchaGate ref={captcha} onVisibleChange={setChecking} />
        <PressableScale onPress={() => void run()} disabled={!ready} haptic accessibilityLabel={t('settings.deleteAccount.deleteBtn')} style={{ minHeight: 52, borderRadius: radii.pill, backgroundColor: DANGER, alignItems: 'center', justifyContent: 'center', opacity: ready ? 1 : 0.45 }}>
          <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: '#FFFFFF' }}>{checking ? 'Tick the box above' : busy ? t('settings.deleteAccount.deleting') : t('settings.deleteAccount.deleteBtn')}</Text>
        </PressableScale>
        </>
        )}
        <View style={{ height: spacing.sm }} />
        <PressableScale onPress={goBack} disabled={busy} accessibilityLabel={t('settings.deleteAccount.keep')} style={{ minHeight: 52, borderRadius: radii.pill, borderWidth: 2, borderColor: border, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: c.text }}>{t('settings.deleteAccount.keep')}</Text>
        </PressableScale>
      </ScrollView>
      </KeyboardAvoid>
    </Screen>
  );
}
