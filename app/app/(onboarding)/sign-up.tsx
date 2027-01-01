import { ScrollView, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Screen } from '../../src/ui';
import { Mochi } from '../../src/components/Mochi';
import { AuthBody, AuthTitle, BackButton, FinePrint, OrDivider } from '../../src/components/AuthBits';
import { EmailButton, ProviderButtons, currentProviders } from '../../src/components/AuthButtons';
import { useTheme } from '../../src/theme/useTheme';
import { fonts } from '../../src/theme/tokens';
import { useProviderSignIn } from '../../src/lib/useProviderSignIn';
import { useT } from '../../src/i18n';
import { useMochiColours } from '../../src/lib/mochiColours';

export default function SignUp() {
  const { me: mochiMe, them: mochiThem, meWear, themWear } = useMochiColours();
  const { c } = useTheme();
  const router = useRouter();
  const t = useT();
  const { msg, busy, pick } = useProviderSignIn();
  const hasProviders = currentProviders().length > 0;
  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/(onboarding)/welcome' as never));
  return (
    <Screen style={{ paddingHorizontal: 24 }}>
      <BackButton onPress={goBack} />
      <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', gap: 14, paddingVertical: 12 }} showsVerticalScrollIndicator={false}>
        <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 4 }}>
          <Mochi mood="happy" color={mochiThem} wear={themWear} size={84} /><Mochi mood="happy" color={mochiMe} wear={meWear} size={84} />
        </View>
        <AuthTitle>Create your space</AuthTitle>
        <AuthBody>Pick how you sign in. Your person joins later with their own account.</AuthBody>
        <View>
          <ProviderButtons disabled={busy} onPick={(o) => void pick(o)} />
          {hasProviders && <OrDivider />}
          <EmailButton disabled={busy} onPress={() => router.push({ pathname: '/(onboarding)/email', params: { mode: 'sign-up' } } as never)} />
        </View>
        {busy ? <Text accessibilityLiveRegion="polite" style={{ color: c.textMuted, fontFamily: fonts.semibold, fontSize: 14, textAlign: 'center' }}>{t('auth.signingIn')}</Text> : null}
        {msg ? <Text accessibilityLiveRegion="polite" style={{ color: c.danger, fontFamily: fonts.semibold, fontSize: 14, textAlign: 'center' }}>{msg}</Text> : null}
        <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center' }}>
          <Text style={{ color: c.textMuted, fontFamily: fonts.medium, fontSize: 15 }}>Already have an account? </Text>
          <Text accessibilityRole="link" onPress={() => router.replace('/(onboarding)/log-in' as never)} style={{ color: c.link, fontFamily: fonts.bold, fontSize: 15, paddingVertical: 12 }}>Log in</Text>
        </View>
      </ScrollView>
      <FinePrint />
    </Screen>
  );
}
