// Shown once after the first sign-in on a new install when the account already had a couple. Reads the server summary.
import { Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Check } from 'lucide-react-native';
import { Body, Button, Caption, Card, H1, Screen } from '../src/ui';
import { useTheme } from '../src/theme/useTheme';
import { fonts } from '../src/theme/tokens';
import { useMyProfile } from '../src/lib/phase2Hooks';
import { fetchWelcomeSummary, keptLine, markSignedInOnce } from '../src/lib/welcomeBack';
import { Mochi } from '../src/components/Mochi';

function CheckRow({ text }: { text: string }) {
  const { c } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
      <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={{ marginTop: 2 }}><Check size={18} color={c.success} /></View>
      <Text style={{ flex: 1, fontFamily: fonts.semibold, fontSize: 15, lineHeight: 21, color: c.text }}>{text}</Text>
    </View>
  );
}

export default function WelcomeBack() {
  const router = useRouter();
  const { data: me } = useMyProfile();
  const q = useQuery({ queryKey: ['welcome-back'], queryFn: fetchWelcomeSummary, staleTime: Infinity, retry: 1 });
  const s = q.data;
  const name = s?.my_name || me?.display_name || '';
  const kept = s ? keptLine(s) : '';
  const open = () => { markSignedInOnce(); router.replace('/(tabs)' as never); };
  return (
    <Screen>
      <View style={{ flex: 1, justifyContent: 'center', gap: 16 }}>
        <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={{ flexDirection: 'row', justifyContent: 'center', gap: 18 }}>
          <Mochi mood="happy" size={92} />
          <Mochi mood="happy" size={92} color="#DCCBFF" />
        </View>
        <H1 style={{ textAlign: 'center' }}>{name ? `Welcome back, ${name}` : 'Welcome back'}</H1>
        <Body muted style={{ textAlign: 'center' }}>Everything is still here. It lives safely with your account, not on this phone.</Body>
        <Card style={{ gap: 14 }}>
          {s ? (
            <>
              <CheckRow text={`You and ${s.partner_name || 'your person'} · ${s.days} ${s.days === 1 ? 'day' : 'days'} of us`} />
              <CheckRow text={s.pro ? 'Farbeat Pro is on for both of you' : 'You are on the free plan'} />
              {kept ? <CheckRow text={`Kept for you: ${kept}`} /> : null}
              {s.prefs_restored ? <CheckRow text="Your settings came back" /> : null}
            </>
          ) : (
            <Body muted>{q.isError ? 'We could not load your summary, but everything is still here.' : 'Gathering everything...'}</Body>
          )}
        </Card>
        <Caption style={{ textAlign: 'center' }}>Notifications and widgets need a tap on this phone again.</Caption>
      </View>
      <Button title="Open Farbeat" onPress={open} />
    </Screen>
  );
}
