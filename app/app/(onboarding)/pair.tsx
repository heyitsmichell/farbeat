import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, KeyboardAvoidingView, Pressable, ScrollView, Share, Text, TextInput, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { createInvite, joinByCode } from '../../src/lib/data';
import { inviteUrl } from '../../src/lib/links';
import { errorCode, friendlyError, normalizeInviteCode } from '../../src/lib/errors';
import { useUses24h } from '../../src/lib/clockFormat';
import { expiryLine } from '../../src/lib/inviteFormat';
import { signOutEverywhere } from '../../src/lib/signOut';
import { Body, Button, Card, Screen } from '../../src/ui';
import { BackButton, AuthBody, AuthTitle } from '../../src/components/AuthBits';
import { TextLink } from '../../src/components/AuthButtons';
import { Mochi } from '../../src/components/Mochi';
import { useTheme } from '../../src/theme/useTheme';
import { fonts, radii, spacing } from '../../src/theme/tokens';

const WRONG_CODE = "That code doesn't match. Check the letters with them, it's 6 characters.";
type Tab = 'invite' | 'waiting' | 'join';

export default function Pair() {
  const use24 = useUses24h();
  const { c, mode } = useTheme();
  const router = useRouter();
  const qc = useQueryClient();
  const { mode: startMode } = useLocalSearchParams<{ mode?: string }>();
  const [tab, setTab] = useState<Tab>(startMode === 'code' ? 'join' : 'invite');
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

  // QA-D09: while this screen is up, look for the couple becoming active every 10 s; the root gate then moves us to Today.
  useEffect(() => {
    const id = setInterval(() => { void qc.invalidateQueries({ queryKey: ['my-couple'] }); }, 10000);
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
  const [checking, setChecking] = useState(false);
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (copiedTimer.current) clearTimeout(copiedTimer.current); }, []);
  const copy = async (c6: string) => {
    try {
      // Lazy: dev clients built before expo-clipboard was added have no native module; a top-level import crashes app start.
      const Clipboard = require('expo-clipboard') as typeof import('expo-clipboard');
      await Clipboard.setStringAsync(c6);
      setCopied(true);
      AccessibilityInfo.announceForAccessibility('Code copied');
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
      copiedTimer.current = setTimeout(() => setCopied(false), 1800);
    } catch { /* clipboard unavailable */ }
  };
  const share = async (c6: string) => {
    try {
      const r = await Share.share({ message: `Join me on Farbeat: ${inviteUrl(c6)}  Code: ${c6}` });
      if (r.action === Share.sharedAction) setTab('waiting');
    } catch { /* share sheet failed to open; stay put */ }
  };
  const signOut = async () => { await signOutEverywhere(); };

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
          <AuthTitle size={32}>{tab === 'waiting' ? 'Your space is ready' : tab === 'join' ? 'Pair with a code' : 'Invite your person'}</AuthTitle>
          <AuthBody>{tab === 'waiting' ? 'Your invite is out. Once they join, this opens up for both of you.' : tab === 'join' ? 'Type the 6 characters your person sent you.' : 'Send them your code. When they join, your space opens for both of you.'}</AuthBody>
          {tab !== 'join' ? (
            <>
              <Card style={{ alignItems: 'center', gap: spacing.xs, marginBottom: 0 }}>
                <Text style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 1, color: c.textMuted }}>YOUR CODE</Text>
                <Text accessibilityLabel={invite ? `Your code ${invite.code.split('').join(' ')}` : 'Making your code'} style={{ fontFamily: fonts.number, fontSize: 40, letterSpacing: 8, color: c.text, paddingVertical: spacing.sm }}>{invite ? invite.code : '......'}</Text>
                {invite ? <Body muted style={{ textAlign: 'center' }}>{expiryLine(invite.expires, undefined, undefined, use24)}</Body> : null}
              </Card>
              {invite ? (
                <Button title={tab === 'waiting' ? 'Send the invite again' : 'Share invite'} onPress={() => void share(invite.code)} />
              ) : <Button title={busy ? 'Making your code…' : 'Make my code'} onPress={retry} disabled={busy} />}
              {invite ? (
                <Button title={copied ? 'Copied' : 'Copy code'} variant="ghost" onPress={() => void copy(invite.code)} />
              ) : null}
              {tab === 'waiting' ? (
                <Button title={checking ? 'Checking…' : 'Check again'} variant="ghost" disabled={checking} onPress={() => { setChecking(true); void qc.invalidateQueries({ queryKey: ['my-couple'] }).finally(() => setChecking(false)); }} />
              ) : null}
              <Text accessibilityLiveRegion="polite" style={{ fontFamily: fonts.medium, fontSize: 14, color: c.textMuted, textAlign: 'center' }}>Waiting for them to join. This screen moves on by itself.</Text>
              {tab === 'invite' ? <TextLink label="Pair with a code instead" onPress={() => { setTab('join'); setErr(null); }} /> : null}
            </>
          ) : (
            <>
              <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: c.text }}>Their code</Text>
              <TextInput
                value={code} onChangeText={(t) => { setCode(normalizeInviteCode(t)); setErr(null); }} autoCapitalize="characters" autoCorrect={false} maxLength={6}
                placeholder="ABC234" placeholderTextColor={`${c.textMuted}80`} accessibilityLabel="Their code" returnKeyType="go" onSubmitEditing={() => { if (code.length === 6 && !busy) void join(); }}
                style={{ backgroundColor: c.surface, color: c.text, borderRadius: radii.input, borderWidth: 2, borderColor: err ? c.danger : border, minHeight: 56, paddingHorizontal: spacing.lg, fontSize: 24, letterSpacing: 4, fontFamily: fonts.bold }} />
              <Button title={busy ? 'Joining…' : 'Join their space'} onPress={join} disabled={busy || code.length !== 6} />
              <TextLink label="Invite your person instead" onPress={() => { setTab('invite'); setErr(null); }} />
            </>
          )}
          {err ? <Text accessibilityLiveRegion="polite" style={{ color: c.danger, fontFamily: fonts.semibold, fontSize: 14, textAlign: 'center' }}>{err}</Text> : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}
