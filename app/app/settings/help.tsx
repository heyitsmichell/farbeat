import { useState } from 'react';
import { Linking, Platform, ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import Constants from 'expo-constants';
import { ChevronDown, ChevronRight, ChevronUp, FlagTriangleRight, Mail } from 'lucide-react-native';
import { Body, Caption, Card, H1, PressableScale, Screen } from '../../src/ui';
import { BackRow } from '../../src/components/PlaceholderScreen';
import { SUPPORT_EMAIL } from '../../src/lib/links';
import { useTheme } from '../../src/theme/useTheme';
import { fonts } from '../../src/theme/tokens';

const FAQ: { q: string; a: string }[] = [
  { q: 'Pairing with your person', a: 'One of you creates an invite and shares the link or code. The other opens it and joins. Invites expire after a while, so if one stops working, make a fresh one.' },
  { q: 'Notifications', a: 'Farbeat only nudges you when your person does something for you, like a tap, a letter or a voice note. If you are not getting them, check that notifications are on in Settings and in your phone settings.' },
  { q: 'Widgets', a: 'Add the Farbeat widget from your home screen and it fills in once you are signed in and paired. If it looks empty, open the app once so it can refresh.' },
  { q: 'Farbeat Pro', a: 'One subscription covers both of you. Whoever pays keeps Pro if you ever unpair, and the other person returns to the free plan. Manage or restore it under Settings, Farbeat Pro.' },
  { q: 'Deleting your account', a: 'You can delete your account in Settings. Your shared space is archived and deleted after 30 days, and your own notes and letters go with your account. This cannot be undone.' },
];

export default function Help() {
  const { c } = useTheme();
  const router = useRouter();
  const [open, setOpen] = useState<number | null>(null);
  const mail = () => {
    const body = `\n\n---\nFarbeat ${Constants.expoConfig?.version ?? 'unknown'} (${Platform.OS})`;
    void Linking.openURL(`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('Farbeat help')}&body=${encodeURIComponent(body)}`).catch(() => undefined);
  };
  return (
    <Screen style={{ padding: 0 }}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 16, paddingBottom: 32 }}>
        <BackRow />
        <H1>Help and contact</H1>
        {FAQ.map((f, i) => {
          const on = open === i;
          const Chev = on ? ChevronUp : ChevronDown;
          return (
            <PressableScale key={f.q} onPress={() => setOpen(on ? null : i)} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={`${f.q}. ${on ? "Open" : "Closed"}`}>
              <Card quiet style={{ gap: 8 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <View style={{ flex: 1 }}><Body style={{ fontFamily: fonts.bold }}>{f.q}</Body></View>
                  <Chev size={18} color={c.textMuted} />
                </View>
                {on ? <Body muted>{f.a}</Body> : null}
              </Card>
            </PressableScale>
          );
        })}
        <View style={{ marginTop: 16, gap: 10 }}>
          <PressableScale onPress={mail} accessibilityRole="link" accessibilityLabel="Email us">
            <Card quiet style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <Mail size={20} color={c.textMuted} />
              <View style={{ flex: 1 }}><Body>Email us</Body><Caption>{SUPPORT_EMAIL}</Caption></View>
              <ChevronRight size={18} color={c.textMuted} />
            </Card>
          </PressableScale>
          <PressableScale onPress={() => router.push('/settings/report' as never)} accessibilityRole="link" accessibilityLabel="Report a problem">
            <Card quiet style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <FlagTriangleRight size={20} color={c.textMuted} />
              <View style={{ flex: 1 }}><Body>Report a problem</Body></View>
              <ChevronRight size={18} color={c.textMuted} />
            </Card>
          </PressableScale>
        </View>
      </ScrollView>
    </Screen>
  );
}
