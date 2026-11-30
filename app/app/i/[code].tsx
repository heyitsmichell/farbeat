import { useEffect, useRef } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Screen } from '../../src/ui';
import { Mochi } from '../../src/components/Mochi';
import { AuthBody, AuthTitle } from '../../src/components/AuthBits';
import { PrimaryPill } from '../../src/components/AuthButtons';
import { useAuth, useMyCouple } from '../../src/lib/AppProvider';
import { ERROR_COPY, normalizeInviteCode } from '../../src/lib/errors';
import { setPendingInvite } from '../../src/gate';

// farbeat://i/<code> (and later https://<site>/i/<code>): keep the code, then send the person where it makes sense.
export default function InviteLink() {
  const { code: raw } = useLocalSearchParams<{ code?: string }>();
  const router = useRouter();
  const { session, loading } = useAuth();
  const couple = useMyCouple();
  const code = normalizeInviteCode(String(Array.isArray(raw) ? raw[0] : raw ?? ''));
  const stored = useRef(false);

  useEffect(() => {
    if (stored.current) return;
    stored.current = true;
    if (code.length === 6) setPendingInvite(code);
  }, [code]);

  useEffect(() => {
    if (loading) return;
    if (code.length !== 6) { router.replace('/' as never); return; }
    if (!session) { router.replace('/(onboarding)/sign-up' as never); return; }
    if (couple.isLoading) return;
    if (couple.data?.couple.status === 'active') { setPendingInvite(null); return; } // stay and show the friendly message
    router.replace('/(onboarding)/join' as never);
  }, [loading, session, couple.isLoading, couple.data, code, router]);

  const paired = !!session && couple.data?.couple.status === 'active';
  if (!paired) return <Screen><View /></Screen>;
  return (
    <Screen style={{ paddingHorizontal: 24 }}>
      <View style={{ flex: 1, justifyContent: 'center', gap: 16 }}>
        <View style={{ alignItems: 'center' }}><Mochi mood="happy" color="#DCCBFF" size={96} /></View>
        <AuthTitle>You&apos;re already paired</AuthTitle>
        <AuthBody>Unpair first to join a different couple.</AuthBody>
        <PrimaryPill title="Back to Today" onPress={() => router.replace('/(tabs)' as never)} />
      </View>
    </Screen>
  );
}
