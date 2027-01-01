import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Pressable, ScrollView, Share, Text, TextInput, View } from 'react-native';
import { KeyboardAvoid } from '../../src/components/KeyboardAvoid';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { createInvite, joinByCode } from '../../src/lib/data';
import { partnerJustJoined } from '../../src/lib/alreadyPaired';
import { inviteUrl } from '../../src/lib/links';
import { errorCode, friendlyError, normalizeInviteCode } from '../../src/lib/errors';
import { useUses24h } from '../../src/lib/clockFormat';
import { expiryLine, formatExpiry, readyRows } from '../../src/lib/inviteFormat';
import { useMyProfile } from '../../src/lib/phase2Hooks';
import { parseClock } from '../../src/lib/time';
import { placeFromTz } from '../../src/lib/place';
import { signOutEverywhere } from '../../src/lib/signOut';
import { Body, Button, Card, Screen } from '../../src/ui';
import { BackButton, AuthBody, AuthTitle } from '../../src/components/AuthBits';
import { TextLink } from '../../src/components/AuthButtons';
import { useT } from '../../src/i18n';
import { useBlocks, useSafetyPerson } from '../../src/lib/safetyApi';
import { Mochi } from '../../src/components/Mochi';
import { TellMeWhenJoined } from '../../src/components/TellMeWhenJoined';
import { Check } from 'lucide-react-native';
import { useTheme } from '../../src/theme/useTheme';
import { fonts, radii, spacing } from '../../src/theme/tokens';
import { useMochiColours } from '../../src/lib/mochiColours';

const WRONG_CODE = "That code doesn’t match. Check the letters with them, it’s 6 characters.";
type Tab = 'invite' | 'waiting' | 'join';

export default function Pair() {
  const { me: mochiMe, them: mochiThem, meWear, themWear } = useMochiColours();
  const t = useT();
  const safetyPerson = useSafetyPerson();
  const hasSafety = !!useBlocks().data?.length || !!safetyPerson;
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
  const ready = readyRows(useMyProfile().data, use24, placeFromTz, parseClock);

  // Make the invite as soon as the screen opens (the server hands back the live one if it already exists).
  useEffect(() => {
    let alive = true;
    createInvite().then((r) => { if (alive) setInvite({ code: r.invite_code, expires: r.invite_expires_at }); })
      .catch(async (e) => { if (!(await partnerJustJoined(qc, e)) && alive) setErr(friendlyError(e)); });
    return () => { alive = false; };
  }, [qc]);

  // QA-D09: while this screen is up, look for the couple becoming active every 10 s; the root gate then moves us to Today.
  useEffect(() => {
    const id = setInterval(() => { void qc.invalidateQueries({ queryKey: ['my-couple'] }); }, 10000);
    return () => clearInterval(id);
  }, [qc]);

  const retry = async () => {
    setErr(null); setBusy(true);
    try { const r = await createInvite(); setInvite({ code: r.invite_code, expires: r.invite_expires_at }); }
    catch (e) { if (!(await partnerJustJoined(qc, e))) setErr(friendlyError(e)); } finally { setBusy(false); }
  };
  const join = async () => {
    setErr(null); setBusy(true);
    try { await joinByCode(code); await qc.invalidateQueries({ queryKey: ['my-couple'] }); }
    catch (e) { if (!(await partnerJustJoined(qc, e))) setErr(errorCode(e) === 'INVITE_NOT_FOUND' ? WRONG_CODE : friendlyError(e)); } finally { setBusy(false); }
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
      setTab((v) => (v === 'invite' ? 'waiting' : v)); // as sharing does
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

  // Under the code box when joining: at the end of the page the keyboard covered it (QA-P2-177).
  const errorLine = err ? <Text accessibilityLiveRegion="polite" style={{ color: c.danger, fontFamily: fonts.semibold, fontSize: 14, textAlign: 'center' }}>{err}</Text> : null;
  return (
    <Screen style={{ paddingHorizontal: 24 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <BackButton onPress={() => (router.canGoBack() ? router.back() : router.replace('/(onboarding)/about-you' as never))} />
        <Pressable accessibilityRole="button" accessibilityLabel="Sign out" onPress={signOut} hitSlop={6} style={{ minHeight: 44, minWidth: 44, justifyContent: 'center', paddingHorizontal: 8 }}>
          <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.link }}>Sign out</Text>
        </Pressable>
      </View>
      <KeyboardAvoid behavior="padding" style={{ flex: 1 }}>
        <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1, gap: spacing.md, paddingVertical: spacing.sm }}>
          <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'flex-end', gap: spacing.sm }}>
            <Mochi mood="happy" color={mochiMe} wear={meWear} size={84} />
            <View style={{ opacity: tab === 'waiting' ? 0.45 : 1 }}><Mochi mood={tab === 'waiting' ? 'happy' : 'sleeping'} color={mochiThem} wear={themWear} size={84} /></View>
          </View>
          <AuthTitle size={32}>{tab === 'waiting' ? 'Your space is ready' : tab === 'join' ? 'Pair with a code' : 'Invite your person'}</AuthTitle>
          <AuthBody>{tab === 'waiting' ? 'It opens up the moment they join.' : tab === 'join' ? 'Type the 6 characters your person sent you.' : 'Send them your code. When they join, your space opens for both of you.'}</AuthBody>
          {tab !== 'join' ? (
            <>
              <Card style={{ alignItems: 'center', gap: spacing.xs, marginBottom: 0 }}>
                {tab === 'waiting' && invite ? (
                  <Pressable accessibilityRole="button" accessibilityLabel={copied ? 'Code copied' : 'Copy code'} onPress={() => void copy(invite.code)} hitSlop={8}
                    style={{ position: 'absolute', top: 12, right: 12, minHeight: 32, paddingHorizontal: 14, borderRadius: radii.pill, justifyContent: 'center', backgroundColor: mode === 'light' ? '#E3F2E8' : '#24382D' }}>
                    <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: mode === 'light' ? '#2F6B4F' : '#A9D9BC' }}>{copied ? 'Copied' : 'Copy'}</Text>
                  </Pressable>
                ) : null}
                <Text style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 1, color: c.textMuted }}>YOUR CODE</Text>
                {/* R7-03: Figma 84:3162 / 84:3200 set the code in Nunito ExtraBold 46 (was Fraunces 40). */}
                <Text accessibilityLabel={invite ? `Your code ${invite.code.split('').join(' ')}` : 'Making your code'} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.2} style={{ fontFamily: fonts.bold, fontSize: 46, letterSpacing: 8, color: c.text, paddingVertical: spacing.sm }}>{invite ? invite.code : '......'}</Text>
                {invite ? <Body muted style={{ textAlign: 'center' }}>{tab === 'waiting' ? `Works ${formatExpiry(invite.expires, undefined, undefined, use24)}` : expiryLine(invite.expires, undefined, undefined, use24)}</Body> : null}
              </Card>
              {invite ? (
                <Button title={tab === 'waiting' ? 'Send the invite again' : 'Share invite'} onPress={() => void share(invite.code)} />
              ) : <Button title={busy ? 'Making your code…' : 'Make my code'} onPress={retry} disabled={busy} />}
              {invite && tab === 'invite' ? (
                <Button title={copied ? 'Copied' : 'Copy code'} variant="ghost" onPress={() => void copy(invite.code)} />
              ) : null}
              {tab === 'waiting' ? (
                <>
                  <TellMeWhenJoined disabled={busy} />
                  {ready.length ? (
                    <View style={{ gap: spacing.xs }}>
                      <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: c.text, marginLeft: 4 }}>Already set, just for you</Text>
                      <Card style={{ gap: 12, marginBottom: 0 }}>
                        {ready.map((r) => (
                          <View key={r.label} accessible accessibilityLabel={`Done: ${r.label}, ${r.value}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                            <Check size={18} strokeWidth={2.75} color={mode === 'light' ? '#2F6B4F' : '#A9D9BC'} />
                            <Text style={{ flex: 1, fontFamily: fonts.bold, fontSize: 14, color: c.text }}>{r.label}<Text style={{ fontFamily: fonts.semibold, color: c.textMuted }}>{` · ${r.value}`}</Text></Text>
                          </View>
                        ))}
                        <View style={{ height: 1, backgroundColor: border, opacity: 0.6 }} />
                        <Text style={{ fontFamily: fonts.bold, fontSize: 11, letterSpacing: 0.6, color: c.textMuted }}>ONCE THEY JOIN</Text>
                        {['Share your vibe', 'Add the Farbeat widget'].map((t) => (
                          <View key={t} accessible accessibilityLabel={`After they join: ${t}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                            <View style={{ width: 16, height: 16, borderRadius: 8, borderWidth: 1.5, borderColor: c.textMuted, marginLeft: 1 }} />
                            <Text style={{ flex: 1, fontFamily: fonts.semibold, fontSize: 14, color: c.textMuted }}>{t}</Text>
                          </View>
                        ))}
                      </Card>
                    </View>
                  ) : null}
                  <TextLink label={checking ? 'Checking…' : 'Check again'} onPress={() => { if (checking) return; setChecking(true); void qc.invalidateQueries({ queryKey: ['my-couple'] }).finally(() => setChecking(false)); }} />
                </>
              ) : (
                <Text accessibilityLiveRegion="polite" style={{ fontFamily: fonts.medium, fontSize: 14, color: c.textMuted, textAlign: 'center' }}>Waiting for them to join. This screen moves on by itself.</Text>
              )}
              {tab === 'invite' ? <TextLink label="Pair with a code instead" onPress={() => { setTab('join'); setErr(null); }} /> : null}
            </>
          ) : (
            <>
              <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: c.text }}>Their code</Text>
              <TextInput
                value={code} onChangeText={(t) => { setCode(normalizeInviteCode(t)); setErr(null); }} autoCapitalize="characters" autoCorrect={false} maxLength={6}
                placeholder="ABC234" placeholderTextColor={`${c.textMuted}80`} accessibilityLabel="Their code" returnKeyType="go" onSubmitEditing={() => { if (code.length === 6 && !busy) void join(); }}
                style={{ backgroundColor: c.surface, color: c.text, borderRadius: radii.input, borderWidth: 2, borderColor: err ? c.danger : border, minHeight: 56, paddingHorizontal: spacing.lg, fontSize: 24, letterSpacing: 4, fontFamily: fonts.bold }} />
              {errorLine}
              <Button title={busy ? 'Joining…' : 'Join their space'} onPress={join} disabled={busy || code.length !== 6} />
              <TextLink label="Invite your person instead" onPress={() => { setTab('invite'); setErr(null); }} />
            </>
          )}
          {hasSafety ? <TextLink muted label={t('safety.pairLink')} onPress={() => router.push('/safety' as never)} /> : null}
          {tab !== 'join' ? errorLine : null}
        </ScrollView>
      </KeyboardAvoid>
    </Screen>
  );
}
