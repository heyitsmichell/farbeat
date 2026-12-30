import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { joinByCode, peekInvite } from '../../src/lib/data';
import { INVITE_UNUSABLE_TITLE, friendlyError, inviteOutcome, type InviteOutcome } from '../../src/lib/errors';
import { signOutEverywhere } from '../../src/lib/signOut';
import { getPendingInvite, setPendingInvite } from '../../src/gate';
import { Screen } from '../../src/ui';
import { Mochi } from '../../src/components/Mochi';
import { AuthBody, AuthTitle } from '../../src/components/AuthBits';
import { PrimaryPill, SecondaryPill, TextLink } from '../../src/components/AuthButtons';
import { useTheme } from '../../src/theme/useTheme';
import { fonts } from '../../src/theme/tokens';
import { useMochiColours } from '../../src/lib/mochiColours';

type State =
  | { kind: 'loading' }
  | { kind: 'ready'; name: string | null }
  | { kind: 'fail'; outcome: InviteOutcome; message: string };

export default function Join() {
  const { them: mochiThem } = useMochiColours();
  const router = useRouter();
  const qc = useQueryClient();
  const { c } = useTheme();
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState<string | null>(null);

  const fail = useCallback((e: unknown) => {
    const outcome = inviteOutcome(e);
    if (outcome !== 'retry') setPendingInvite(null); // a hard error ends this invite
    setState({ kind: 'fail', outcome, message: friendlyError(e) });
  }, []);

  const peek = useCallback(async () => {
    const code = getPendingInvite();
    if (!code) { router.replace('/(onboarding)/pair' as never); return; }
    setState({ kind: 'loading' });
    try { const r = await peekInvite(code); setName(r.inviterName); setState({ kind: 'ready', name: r.inviterName }); }
    catch (e) { fail(e); }
  }, [fail, router]);
  useEffect(() => { void peek(); }, [peek]);

  const join = async () => {
    const code = getPendingInvite();
    if (!code || busy) return;
    setBusy(true);
    try {
      await joinByCode(code);
      setPendingInvite(null);
      await qc.invalidateQueries({ queryKey: ['my-couple'] }); // the root gate then moves us to Today
    } catch (e) { fail(e); } finally { setBusy(false); }
  };
  const differentEmail = async () => {
    setPendingInvite(null);
    await signOutEverywhere();
    router.replace('/(onboarding)/log-in' as never);
  };
  const toEnterCode = () => { setPendingInvite(null); router.replace({ pathname: '/(onboarding)/pair', params: { mode: 'code' } } as never); };
  const startOwn = () => { setPendingInvite(null); router.replace('/(onboarding)/pair' as never); };

  if (state.kind === 'loading') {
    return <Screen><View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={c.primary} accessibilityLabel="Checking your invite" /></View></Screen>;
  }

  if (state.kind === 'fail') {
    const o = state.outcome;
    const who = name ?? 'your person';
    const title = o === 'unusable' ? INVITE_UNUSABLE_TITLE : o === 'self' ? "That’s your own code" : o === 'already' ? "You’re already paired" : "We couldn’t check that invite";
    return (
      <Screen style={{ paddingHorizontal: 24 }}>
        <View style={{ flex: 1, justifyContent: 'center', gap: 16 }}>
          <View style={{ alignItems: 'center' }}><Mochi mood="sleeping" color="#DCCBFF" size={96} /></View>
          <AuthTitle>{title}</AuthTitle>
          <AuthBody>{state.message}</AuthBody>
          {o === 'unusable' ? (
            <View>
              <PrimaryPill title={`Ask ${who} for a new code`} onPress={toEnterCode} />
              <SecondaryPill title="Start your own space" onPress={startOwn} />
            </View>
          ) : o === 'self' ? (
            <PrimaryPill title="Send it to your person" onPress={startOwn} />
          ) : o === 'already' ? (
            <PrimaryPill title="Back to Today" onPress={() => router.replace('/(tabs)' as never)} />
          ) : (
            <View>
              <PrimaryPill title="Try again" onPress={() => void peek()} />
              <SecondaryPill title="Start your own space" onPress={startOwn} />
            </View>
          )}
        </View>
      </Screen>
    );
  }

  const initial = (state.name ?? '?').trim().charAt(0).toUpperCase() || '?';
  return (
    <Screen style={{ paddingHorizontal: 24 }}>
      <View style={{ flex: 1, justifyContent: 'center', gap: 16 }}>
        <View style={{ alignItems: 'center' }}>
          <View accessibilityLabel={state.name ?? 'Your person'} style={{ width: 88, height: 88, borderRadius: 44, backgroundColor: mochiThem, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ fontFamily: fonts.display, fontSize: 40, color: '#5B2A3A' }}>{initial}</Text>
          </View>
        </View>
        <AuthTitle>{state.name ? `${state.name} invited you` : 'You have an invite'}</AuthTitle>
        <AuthBody>Join {state.name ? `${state.name}’s` : 'their'} space and you will share your days from here.</AuthBody>
        <PrimaryPill title={busy ? 'Joining…' : state.name ? `Join ${state.name}’s space` : 'Join their space'} onPress={() => void join()} disabled={busy} />
        <TextLink label="Not you? Use a different email" onPress={() => void differentEmail()} muted />
      </View>
    </Screen>
  );
}
