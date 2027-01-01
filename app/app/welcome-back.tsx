// Shown once after the first sign-in on a new install when the account already had a couple. Reads the server summary.
import { Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Body, Button, Caption, Card, H1, Screen } from '../src/ui';
import { useTheme } from '../src/theme/useTheme';
import { fonts } from '../src/theme/tokens';
import { useProStatus } from '../src/lib/pro';
import { useMyProfile } from '../src/lib/phase2Hooks';
import { fetchWelcomeSummary, keptLine, markSignedInOnce } from '../src/lib/welcomeBack';
import { Mochi } from '../src/components/Mochi';
import { useMochiColours } from '../src/lib/mochiColours';

function InfoRow({ title, sub }: { title: string; sub: string }) {
  const { c } = useTheme();
  return (
    <View accessible accessibilityLabel={`${title}. ${sub}`} style={{ gap: 2 }}>
      <Text style={{ fontFamily: fonts.bold, fontSize: 15, lineHeight: 21, color: c.text }}>{title}</Text>
      <Text style={{ fontFamily: fonts.medium, fontSize: 14, lineHeight: 20, color: c.textMuted }}>{sub}</Text>
    </View>
  );
}

export default function WelcomeBack() {
  const { me: mochiMe, them: mochiThem, meWear, themWear } = useMochiColours();
  const router = useRouter();
  const { data: me } = useMyProfile();
  const pro = useProStatus();
  const q = useQuery({ queryKey: ['welcome-back'], queryFn: fetchWelcomeSummary, staleTime: Infinity, retry: 1 });
  const s = q.data;
  const name = s?.my_name || me?.display_name || '';
  const kept = s ? keptLine(s) : '';
  const payer = pro.status.is_payer ? (name || 'You') : (s?.partner_name || 'Your person');
  const payerLine = `On for both of you · ${payer} ${payer === 'You' ? 'pay' : 'pays'}`;
  const open = () => { markSignedInOnce(); router.replace('/(tabs)' as never); };
  return (
    <Screen>
      <View style={{ flex: 1, justifyContent: 'center', gap: 16 }}>
        <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={{ flexDirection: 'row', justifyContent: 'center', gap: 18 }}>
          <Mochi mood="happy" size={92} color={mochiThem} wear={themWear} />
          <Mochi mood="happy" size={92} color={mochiMe} wear={meWear} />
        </View>
        <H1 style={{ textAlign: 'center' }}>{name ? `Welcome back, ${name}` : 'Welcome back'}</H1>
        <Body muted style={{ textAlign: 'center' }}>Everything is still here. It lives safely with your account, not on this phone.</Body>
        <Card style={{ gap: 14 }}>
          {s ? (
            <>
              <InfoRow title={`You and ${s.partner_name || 'your person'}`} sub={`${s.days} ${s.days === 1 ? 'day' : 'days'} of us, still counting`} />
              {s.pro ? <InfoRow title="Farbeat Pro" sub={payerLine} /> : null}
              {kept ? <InfoRow title="Kept for you" sub={kept.replace(/, /g, ' · ')} /> : null}
              {s.prefs_restored ? <InfoRow title="Your settings" sub="Look, bedtime and reminders came back too" /> : null}
            </>
          ) : (
            <Body muted>{q.isError ? 'We could not load your summary, but everything is still here.' : 'Gathering everything…'}</Body>
          )}
        </Card>
        <Caption style={{ textAlign: 'center' }}>Notifications and widgets need a tap on this phone again.</Caption>
      </View>
      <Button title="Open Farbeat" onPress={open} />
    </Screen>
  );
}
