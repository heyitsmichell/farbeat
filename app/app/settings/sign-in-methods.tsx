import { useCallback, useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Mail } from 'lucide-react-native';
import { supabase } from '../../src/lib/supabase';
import { Body, Caption, Card, H1, PressableScale, Screen } from '../../src/ui';
import { AppleLogo, GoogleG, currentProviders } from '../../src/components/AuthButtons';
import { BackButton, NoteCard } from '../../src/components/AuthBits';
import { useTheme } from '../../src/theme/useTheme';
import { fonts, radii } from '../../src/theme/tokens';
import { isAppleRelay, type Provider } from '../../src/lib/authProviders';
import { startProviderSignIn } from '../../src/lib/authActions';

type Row = { key: 'apple' | 'google' | 'email'; title: string; sub: string };

export default function SignInMethods() {
  const { c, mode } = useTheme();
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
      if (i.provider === 'apple') out.push({ key: 'apple', title: 'Apple', sub: isAppleRelay(email) ? 'Hidden email · relay address' : email ?? 'Connected' });
      else if (i.provider === 'google') out.push({ key: 'google', title: 'Google', sub: email ?? 'Connected' });
      else if (i.provider === 'email') out.push({ key: 'email', title: 'Email code', sub: email ?? 'Connected' });
    }
    setHasApple(out.some((r) => r.key === 'apple'));
    setRows(out);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const connected = new Set((rows ?? []).map((r) => r.key));
  const connectable = currentProviders().filter((o) => !connected.has(o.provider));
  const pill = (label: string, bg: string, fg: string) => (
    <View style={{ backgroundColor: bg, borderRadius: radii.pill, paddingHorizontal: 12, minHeight: 32, justifyContent: 'center' }}>
      <Text style={{ color: fg, fontFamily: fonts.bold, fontSize: 13 }}>{label}</Text>
    </View>
  );
  const icon = (k: Row['key'] | Provider) => k === 'apple' ? <AppleLogo color={c.text} /> : k === 'google' ? <GoogleG /> : <Mail size={20} color={c.primary} />;
  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/settings' as never));
  const mint = mode === 'light' ? { bg: '#E3F4EB', fg: '#2F6B54' } : { bg: c.mintTint, fg: c.onMint };
  const blush = mode === 'light' ? { bg: '#FDE3E9', fg: '#A63759' } : { bg: c.blushTint, fg: c.onBlush };

  return (
    <Screen>
      <BackButton onPress={goBack} />
      <H1 style={{ marginTop: 12 }}>Ways to sign in</H1>
      <Body muted style={{ marginBottom: 12 }}>Any of these opens the same space. Keep at least one.</Body>
      <View style={{ gap: 10 }}>
        {rows === null && <Caption>Loading...</Caption>}
        {failed && <Body style={{ color: c.warning }}>We could not load your sign-in methods. Please try again.</Body>}
        {(rows ?? []).map((r) => (
          <Card key={r.key} quiet style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            {icon(r.key)}
            <View style={{ flex: 1 }}><Body>{r.title}</Body><Caption>{r.sub}</Caption></View>
            {pill('Connected', mint.bg, mint.fg)}
          </Card>
        ))}
        {rows !== null && connectable.map((o) => (
          <PressableScale key={o.provider} accessibilityLabel={`Connect ${o.provider === 'apple' ? 'Apple' : 'Google'}`} onPress={async () => setMsg(await startProviderSignIn(o))}>
            <Card quiet style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 }}>
              {icon(o.provider)}
              <View style={{ flex: 1 }}><Body>{o.provider === 'apple' ? 'Apple' : 'Google'}</Body></View>
              {pill('Connect', blush.bg, blush.fg)}
            </Card>
          </PressableScale>
        ))}
        {msg ? <Text accessibilityLiveRegion="polite" style={{ color: c.warning, fontFamily: fonts.semibold, fontSize: 14 }}>{msg}</Text> : null}
        {hasApple ? (
          <NoteCard tint="butterTint" title="About Apple hidden email">Apple can hide your real address behind a relay address. It works like any email, but it will not match a Google or email sign-in, so keep a second method connected.</NoteCard>
        ) : null}
      </View>
    </Screen>
  );
}
