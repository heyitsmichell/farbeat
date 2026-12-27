import { useCallback, useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { ChevronRight, Mail } from 'lucide-react-native';
import { supabase } from '../../src/lib/supabase';
import { Body, Caption, Card, H1, PressableScale, Screen } from '../../src/ui';
import { AppleLogo, GoogleG, currentProviders } from '../../src/components/AuthButtons';
import { BackButton, NoteCard } from '../../src/components/AuthBits';
import { useTheme } from '../../src/theme/useTheme';
import { fonts, radii } from '../../src/theme/tokens';
import { isAppleRelay, type Provider, type ProviderOption } from '../../src/lib/authProviders';
import { connectProvider } from '../../src/lib/authActions';
import { ConfirmItsYou } from '../../src/components/ConfirmItsYou';
import { isRecentProof } from '../../src/lib/confirmCode';
import { COPY } from '../../src/lib/deleteAccountFlow';
import { t, useT } from '../../src/i18n';

type Row = { key: 'apple' | 'google' | 'email'; title: string; sub: string };

export default function SignInMethods() {
  const { c } = useTheme();
  useT(); // re-render when the language changes
  const router = useRouter();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [hasApple, setHasApple] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    const { data, error } = await supabase.auth.getUserIdentities();
    if (error) { setFailed(true); setRows([]); return; }
    const out: Row[] = [];
    for (const i of data?.identities ?? []) {
      const email = (i.identity_data as { email?: string } | undefined)?.email;
      if (i.provider === 'apple') out.push({ key: 'apple', title: t('settings.signInMethods.apple'), sub: isAppleRelay(email) ? t('settings.signInMethods.hiddenEmail') : email ?? t('settings.signInMethods.connected') });
      else if (i.provider === 'google') out.push({ key: 'google', title: t('settings.signInMethods.google'), sub: email ?? t('settings.signInMethods.connected') });
      else if (i.provider === 'email') out.push({ key: 'email', title: t('settings.signInMethods.emailPassword'), sub: email ?? t('settings.signInMethods.connected') });
    }
    setHasApple(out.some((r) => r.key === 'apple'));
    setRows(out);
  }, []);
  useEffect(() => { void load(); }, [load]);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const [confirming, setConfirming] = useState<{ option: ProviderOption; email: string } | null>(null);
  useFocusEffect(useCallback(() => () => setConfirming(null), [])); // leaving the page drops the step
  const link = async (o: ProviderOption) => {
    if (running.current) return;
    running.current = true; setBusy(true); setMsg(null);
    const r = await connectProvider(o);
    setMsg(r.msg); if (r.ok) await load();
    running.current = false; setBusy(false);
  };
  // Adding Google needs a password or email code from the last 5 minutes, or a new code first.
  const connect = async (o: ProviderOption) => {
    if (running.current) return;
    if (o.provider !== 'google' || o.mode === 'preview') return link(o);
    running.current = true; setMsg(null);
    const session = (await supabase.auth.getSession().catch(() => null))?.data.session;
    running.current = false;
    if (isRecentProof(session?.access_token, Date.now())) return link(o);
    if (session?.user.email) setConfirming({ option: o, email: session.user.email });
    else setMsg(COPY.noEmail);
  };
  const stopConfirm = useCallback(() => setConfirming(null), []);

  const connected = new Set((rows ?? []).map((r) => r.key));
  const connectable = currentProviders().filter((o) => !connected.has(o.provider));
  const pill = (label: string, bg: string, fg: string) => (
    <View style={{ backgroundColor: bg, borderRadius: radii.pill, paddingHorizontal: 12, minHeight: 32, justifyContent: 'center' }}>
      <Text style={{ color: fg, fontFamily: fonts.bold, fontSize: 13 }}>{label}</Text>
    </View>
  );
  const icon = (k: Row['key'] | Provider) => k === 'apple' ? <AppleLogo color={c.text} /> : k === 'google' ? <GoogleG /> : <Mail size={20} color={c.primary} />;
  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/settings' as never));
  const mint = { bg: c.mintTint, fg: c.onMint };
  const blush = { bg: c.blushTint, fg: c.onBlush };

  if (confirming) {
    return <ConfirmItsYou email={confirming.email} onBack={stopConfirm} onConfirmed={() => { setConfirming(null); void link(confirming.option); }} />;
  }

  return (
    <Screen>
      <BackButton onPress={goBack} />
      <H1 style={{ marginTop: 12 }}>{t('settings.signInMethods.title')}</H1>
      <Body muted style={{ marginBottom: 12 }}>{t('settings.signInMethods.intro')}</Body>
      <View style={{ gap: 10 }}>
        {rows === null && <Caption>{t('settings.signInMethods.loading')}</Caption>}
        {failed && <Body style={{ color: c.warning }}>{t('settings.signInMethods.failed')}</Body>}
        {(rows ?? []).map((r) => (
          <Card key={r.key} quiet style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            {icon(r.key)}
            <View style={{ flex: 1 }}><Body>{r.title}</Body><Caption>{r.sub}</Caption></View>
            {pill(t('settings.signInMethods.connected'), mint.bg, mint.fg)}
          </Card>
        ))}
        {rows !== null && connectable.map((o) => (
          <PressableScale key={o.provider} accessibilityLabel={t('settings.signInMethods.connectA11y', { provider: o.provider === 'apple' ? t('settings.signInMethods.apple') : t('settings.signInMethods.google') })} disabled={busy} onPress={() => void connect(o)}>
            <Card quiet style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 }}>
              {icon(o.provider)}
              <View style={{ flex: 1 }}><Body>{o.provider === 'apple' ? t('settings.signInMethods.apple') : t('settings.signInMethods.google')}</Body></View>
              {pill(busy ? t('auth.connecting') : t('settings.signInMethods.connect'), blush.bg, blush.fg)}
            </Card>
          </PressableScale>
        ))}
        {msg ? <Text accessibilityLiveRegion="polite" style={{ color: c.warning, fontFamily: fonts.semibold, fontSize: 14, lineHeight: 20, flexShrink: 1, paddingHorizontal: 8 }}>{msg}</Text> : null}
        {connected.has('email') ? (
          <PressableScale accessibilityLabel={t('auth.password.changeTitle')} onPress={() => router.push('/settings/change-password' as never)}>
            <Card quiet style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 }}>
              <View style={{ flex: 1 }}><Body>{t('auth.password.changeTitle')}</Body></View>
              <ChevronRight size={20} color={c.textMuted} />
            </Card>
          </PressableScale>
        ) : null}
        {hasApple ? (
          <NoteCard tint="butterTint" title={t('settings.signInMethods.noteTitle')}>{t('settings.signInMethods.note')}</NoteCard>
        ) : null}
      </View>
    </Screen>
  );
}
