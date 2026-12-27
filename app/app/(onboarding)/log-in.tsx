import { ScrollView, Text, View } from 'react-native';
import { useNavigation, useRouter } from 'expo-router';
import { Screen } from '../../src/ui';
import { Mochi } from '../../src/components/Mochi';
import { AuthBody, AuthTitle, BackButton, FinePrint, NoteCard, OrDivider } from '../../src/components/AuthBits';
import { EmailButton, ProviderButtons, currentProviders } from '../../src/components/AuthButtons';
import { useTheme } from '../../src/theme/useTheme';
import { fonts } from '../../src/theme/tokens';
import { useProviderSignIn } from '../../src/lib/useProviderSignIn';
import { useT } from '../../src/i18n';

export default function LogIn() {
  const { c } = useTheme();
  const router = useRouter();
  const t = useT();
  const { msg, busy, pick } = useProviderSignIn();
  const hasProviders = currentProviders().length > 0;
  // First screen when signed out on a used install: nothing to go back to.
  // R15-60: after a sign-out, canGoBack() is true because the signed-in screens (e.g. Settings) are still in the
  // root history; going back there made the gate bounce straight back here, so Back looked dead. Only go back
  // when the screen underneath is part of onboarding; otherwise open the welcome pages.
  const nav = useNavigation();
  const goBack = () => {
    const st = nav.getState();
    const prev = st ? st.routes[st.index - 1]?.name : undefined;
    if (prev?.startsWith('(onboarding)/')) router.back();
    else router.replace('/(onboarding)/welcome' as never);
  };
  return (
    <Screen style={{ paddingHorizontal: 24 }}>
      <BackButton onPress={goBack} />
      <ScrollView contentContainerStyle={{ flexGrow: 1, gap: 14, paddingVertical: 12 }} showsVerticalScrollIndicator={false}>
        {/* Centred in the free space, so the fine print sits at the bottom of the page. */}
        <View style={{ flexGrow: 1, justifyContent: 'center', gap: 14 }}>
          <View style={{ alignItems: 'center' }}><Mochi mood="happy" size={96} /></View>
          <AuthTitle>Welcome back</AuthTitle>
          <AuthBody>Use the same way you signed up, so your space and Farbeat Pro come with you.</AuthBody>
          <View>
            <ProviderButtons appleLabel="Sign in with Apple" googleLabel="Sign in with Google" disabled={busy} onPick={(o) => void pick(o)} />
            {hasProviders && <OrDivider />}
            <EmailButton disabled={busy} onPress={() => router.push({ pathname: '/(onboarding)/email', params: { mode: 'log-in' } } as never)} />
          </View>
          {busy ? <Text accessibilityLiveRegion="polite" style={{ color: c.textMuted, fontFamily: fonts.semibold, fontSize: 14, textAlign: 'center' }}>{t('auth.signingIn')}</Text> : null}
          {msg ? <Text accessibilityLiveRegion="polite" style={{ color: c.danger, fontFamily: fonts.semibold, fontSize: 14, textAlign: 'center' }}>{msg}</Text> : null}
          {/* R18-03: only when there is a choice, and without naming a way this build may not offer. */}
          {hasProviders && <NoteCard tint="butterTint" title="Not sure which one you used?">Pick the one with the address you use most. They open the same account when the address matches.</NoteCard>}
          <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center' }}>
            <Text style={{ color: c.textMuted, fontFamily: fonts.medium, fontSize: 15 }}>New here? </Text>
            <Text accessibilityRole="link" onPress={() => router.replace('/(onboarding)/sign-up' as never)} style={{ color: c.link, fontFamily: fonts.bold, fontSize: 15, paddingVertical: 12 }}>Create your space</Text>
          </View>
        </View>
        {hasProviders && <FinePrint />}
      </ScrollView>
    </Screen>
  );
}
