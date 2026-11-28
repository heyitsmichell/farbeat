import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, Share, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { createInvite, joinByCode } from '../../src/lib/data';
import { inviteUrl } from '../../src/lib/links';
import { errorCode, friendlyError, normalizeInviteCode } from '../../src/lib/errors';
import { useUses24h } from '../../src/lib/clockFormat';
import { expiryLine } from '../../src/lib/inviteFormat';
import { signOutEverywhere } from '../../src/lib/signOut';
import { Body, Button, Card, Screen } from '../../src/ui';
import { BackButton, AuthBody, AuthTitle } from '../../src/components/AuthBits';
import { Mochi } from '../../src/components/Mochi';
import { useTheme } from '../../src/theme/useTheme';
import { fonts, radii, spacing } from '../../src/theme/tokens';

const WRONG_CODE = "That code doesn't match. Check the letters with them, it's 6 characters.";
type Tab = 'invite' | 'join';

export default function Pair() {
  const use24 = useUses24h();
  const { c, mode } = useTheme();
  const router = useRouter();
  const qc = useQueryClient();
  const [tab, setTab] = useState<Tab>('invite');
  const [invite, setInvite] = useState<{ code: string; expires: string } | null>(null);
  const [code, setCode] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const border = mode === 'light' ? '#E9C9D2' : c.border;

  // Make the invite as soon as the screen opens (the server hands back the live one if it already exists).
  useEffect(() => {
    let alive = true;
    createInvite().then((r) => { if (alive) setInvite({ code: r.invite_code, expires: r.invite_expires_at }); })
      .catch((e) => { if (alive) setErr(friendlyError(e)); });
    return () => { alive = false; };
  }, []);

  // QA-D09: while this screen is up, look for the couple becoming active every 5 s; the root gate then moves us to Today.
  useEffect(() => {
    const id = setInterval(() => { void qc.invalidateQueries({ queryKey: ['my-couple'] }); }, 5000);
    return () => clearInterval(id);
  }, [qc]);

  const retry = async () => {
    setErr(null); setBusy(true);
    try { const r = await createInvite(); setInvite({ code: r.invite_code, expires: r.invite_expires_at }); }
    catch (e) { setErr(friendlyError(e)); } finally { setBusy(false); }
  };
  const join = async () => {
    setErr(null); setBusy(true);
    try { await joinByCode(code); await qc.invalidateQueries({ queryKey: ['my-couple'] }); }
    catch (e) { setErr(errorCode(e) === 'INVITE_NOT_FOUND' ? WRONG_CODE : friendlyError(e)); } finally { setBusy(false); }
  };
  const signOut = async () => { await signOutEverywhere(); };

  const seg = (id: Tab, label: string) => {
    const on = tab === id;
    return (
      <Pressable key={id} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={label} onPress={() => { setTab(id); setErr(null); }}
        style={{ flex: 1, minHeight: 44, borderRadius: radii.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? c.primary : 'transparent' }}>
        <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: on ? c.onPrimary : c.text }}>{label}</Text>
      </Pressable>
    );
  };

  return (
    <Screen style={{ paddingHorizontal: 24 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <BackButton onPress={() => (router.canGoBack() ? router.back() : router.replace('/(onboarding)/about-you' as never))} />
        <Pressable accessibilityRole="button" accessibilityLabel="Sign out" onPress={signOut} hitSlop={6} style={{ minHeight: 44, minWidth: 44, justifyContent: 'center', paddingHorizontal: 8 }}>
          <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.link }}>Sign out</Text>
        </Pressable>
      </View>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1, gap: spacing.md, paddingVertical: spacing.sm }}>
          <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'flex-end', gap: spacing.sm }}>
            <Mochi mood="happy" color="#FBC9D5" size={84} />
            <Mochi mood="sleeping" color="#DCCBFF" size={84} />
          </View>
          <AuthTitle size={32}>Bring your person in</AuthTitle>
          <AuthBody>Send them your code. When they type it in, your space opens for both of you.</AuthBody>
          <View accessibilityRole="tablist" style={{ flexDirection: 'row', backgroundColor: c.surfaceAlt, borderRadius: radii.pill, padding: 4, borderWidth: 1.5, borderColor: border }}>
            {seg('invite', 'Invite them')}{seg('join', 'I have a code')}
          </View>

          {tab === 'invite' ? (
            <>
              <Card style={{ alignItems: 'center', gap: spacing.xs, marginBottom: 0 }}>
                <Text style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 1, color: c.textMuted }}>YOUR CODE</Text>
                <Text accessibilityLabel={invite ? `Your code ${invite.code.split('').join(' ')}` : 'Making your code'} style={{ fontFamily: fonts.number, fontSize: 40, letterSpacing: 8, color: c.text, paddingVertical: spacing.sm }}>{invite ? invite.code : '......'}</Text>
                {invite ? <Body muted style={{ textAlign: 'center' }}>{expiryLine(invite.expires, undefined, undefined, use24)}</Body> : null}
              </Card>
              {invite ? (
                <Button title="Send the code" onPress={() => Share.share({ message: `Join me on Farbeat: ${inviteUrl(invite.code)}  Code: ${invite.code}` })} />
              ) : <Button title={busy ? 'Making your code…' : 'Make my code'} onPress={retry} disabled={busy} />}
              <Text accessibilityLiveRegion="polite" style={{ fontFamily: fonts.medium, fontSize: 14, color: c.textMuted, textAlign: 'center' }}>Waiting for them to join. This screen moves on by itself.</Text>
            </>
          ) : (
            <>
              <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: c.text }}>Their code</Text>
              <TextInput
                value={code} onChangeText={(t) => { setCode(normalizeInviteCode(t)); setErr(null); }} autoCapitalize="characters" autoCorrect={false} maxLength={6}
                placeholder="ABC234" placeholderTextColor={`${c.textMuted}80`} accessibilityLabel="Their code" returnKeyType="go" onSubmitEditing={() => { if (code.length === 6 && !busy) void join(); }}
                style={{ backgroundColor: c.surface, color: c.text, borderRadius: radii.input, borderWidth: 2, borderColor: err ? c.danger : border, minHeight: 56, paddingHorizontal: spacing.lg, fontSize: 24, letterSpacing: 4, fontFamily: fonts.bold }} />
              <Button title={busy ? 'Joining…' : 'Join their space'} onPress={join} disabled={busy || code.length !== 6} />
            </>
          )}
          {err ? <Text accessibilityLiveRegion="polite" style={{ color: c.danger, fontFamily: fonts.semibold, fontSize: 14, textAlign: 'center' }}>{err}</Text> : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}
