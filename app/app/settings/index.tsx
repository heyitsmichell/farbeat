import { useState } from 'react';
import { ScrollView, Switch, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ChevronRight, KeyRound, LogOut, Palette, Sparkles, Trash2, UserRound } from 'lucide-react-native';
import { Body, Caption, Card, H1, PressableScale, Screen } from '../../src/ui';
import { useTheme } from '../../src/theme/useTheme';
import { useMyProfile, useMySharingPrefs, useUpdateSharingPrefs } from '../../src/lib/phase2Hooks';
import { friendlyError } from '../../src/lib/errors';
import { useProStatus } from '../../src/lib/pro';
import { supabase } from '../../src/lib/supabase';
import { unregisterPush } from '../../src/lib/pushRegistration';
import { fonts } from '../../src/theme/tokens';
import { useBedtimePref } from '../../src/theme/bedtimeStore';
import { useLookPref } from '../../src/theme/appearanceStore';

const LOOK_NAMES = { system: 'Match phone', light: 'Light', dusk: 'Dusk', midnight: 'Midnight' } as const;

function Row({ label, hint, value, onChange }: { label: string; hint: string; value: boolean; onChange: (v: boolean) => void }) {
  const { c } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <View style={{ flex: 1 }}><Body>{label}</Body><Caption>{hint}</Caption></View>
      <Switch value={value} onValueChange={onChange} accessibilityLabel={label} trackColor={{ true: c.primary }} />
    </View>
  );
}

export default function Settings() {
  const { c } = useTheme();
  const router = useRouter();
  const prefs = useMySharingPrefs();
  const updatePrefs = useUpdateSharingPrefs();
  const { data: profile } = useMyProfile();
  const bedtimePref = useBedtimePref();
  const look = useLookPref();
  const pro = useProStatus();
  const [err, setErr] = useState<string | null>(null);
  const [confirmOut, setConfirmOut] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const signOut = async () => {
    setSigningOut(true);
    await unregisterPush(); // this phone stops getting pushes; SIGNED_OUT handling then clears local state
    const { error } = await supabase.auth.signOut();
    if (error) { setSigningOut(false); setErr(friendlyError(error)); }
  };
  const set = (patch: Parameters<typeof updatePrefs>[0]) => { setErr(null); updatePrefs(patch).catch((e) => setErr(friendlyError(e))); };
  const heading = (t: string) => <Text accessibilityRole="header" style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 1, color: c.textMuted, marginTop: 8 }}>{t}</Text>;
  return (
    <Screen>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 24 }}>
      <H1>Settings</H1>
      {heading('YOU')}
      <PressableScale onPress={() => router.push('/settings/profile')} accessibilityRole="link" accessibilityLabel="Edit your name and sleep hours">
        <Card quiet style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <UserRound size={20} color={c.textMuted} />
          <View style={{ flex: 1 }}>
            <Body>{profile?.display_name || 'Your name'}</Body>
            <Caption>{profile?.sleep_start && profile?.sleep_end ? `Asleep ${profile.sleep_start.slice(0, 5)} to ${profile.sleep_end.slice(0, 5)}` : 'Name and sleep hours'}</Caption>
          </View>
          <ChevronRight size={18} color={c.textMuted} />
        </Card>
      </PressableScale>
      <PressableScale onPress={() => router.push('/settings/sign-in-methods' as never)} accessibilityRole="link" accessibilityLabel="Ways to sign in. Apple, Google and email code">
        <Card quiet style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <KeyRound size={20} color={c.textMuted} />
          <View style={{ flex: 1 }}>
            <Body>Ways to sign in</Body>
            <Caption>Any of them opens the same space</Caption>
          </View>
          <ChevronRight size={18} color={c.textMuted} />
        </Card>
      </PressableScale>
      {heading('FARBEAT PRO')}
      <PressableScale onPress={() => router.push('/settings/pro' as never)} accessibilityRole="link" accessibilityLabel="Farbeat Pro. Who pays, your plan, gifts and restore">
        <Card quiet style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Sparkles size={20} color={c.textMuted} />
          <View style={{ flex: 1 }}>
            <Body>Farbeat Pro</Body>
            <Caption>{pro.pro ? 'On for both of you' : 'One subscription, both of you'}</Caption>
          </View>
          <ChevronRight size={18} color={c.textMuted} />
        </Card>
      </PressableScale>
      {heading('LOOK')}
      <PressableScale onPress={() => router.push('/settings/appearance' as never)} accessibilityRole="link" accessibilityLabel="Appearance. Light, Dusk, Midnight and bedtime look">
        <Card quiet style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Palette size={20} color={c.textMuted} />
          <View style={{ flex: 1 }}>
            <Body>Appearance</Body>
            <Caption>{LOOK_NAMES[look]}{bedtimePref ? ' · Bedtime look on' : ''}</Caption>
          </View>
          <ChevronRight size={18} color={c.textMuted} />
        </Card>
      </PressableScale>
      {heading('PRIVACY')}
      <Card quiet style={{ gap: 16 }}>
        <Row label="Show when I'm here" hint="They see a small dot when you are both in the app." value={prefs.share_presence} onChange={(v) => set({ share_presence: v })} />
        <Row label="Let them know I felt it" hint="They see when you have felt their tap or heartbeat." value={prefs.share_felt_receipts} onChange={(v) => set({ share_felt_receipts: v })} />
        {err ? <Body style={{ color: c.warning }}>{err}</Body> : null}
      </Card>
      <View style={{ marginTop: 16, gap: 10 }}>
        {confirmOut ? (
          <Card quiet style={{ gap: 12 }}>
            <Body>Sign out of Farbeat on this phone?</Body>
            <Caption>Your space and your person stay exactly as they are. Sign back in any time.</Caption>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <PressableScale containerStyle={{ flex: 1 }} onPress={() => setConfirmOut(false)} disabled={signingOut} accessibilityLabel="Stay signed in"
                style={{ minHeight: 48, borderRadius: 24, borderWidth: 2, borderColor: c.border, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ fontFamily: fonts.bold, color: c.text, fontSize: 15 }}>Stay</Text>
              </PressableScale>
              <PressableScale containerStyle={{ flex: 1 }} onPress={signOut} disabled={signingOut} accessibilityLabel="Sign out"
                style={{ minHeight: 48, borderRadius: 24, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ fontFamily: fonts.bold, color: c.onPrimary, fontSize: 15 }}>{signingOut ? 'Signing out...' : 'Sign out'}</Text>
              </PressableScale>
            </View>
          </Card>
        ) : (
          <PressableScale onPress={() => setConfirmOut(true)} accessibilityRole="button" accessibilityLabel="Sign out">
            <Card quiet style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <LogOut size={20} color={c.textMuted} />
              <Body>Sign out</Body>
            </Card>
          </PressableScale>
        )}
        <PressableScale onPress={() => router.push('/settings/delete-account')} accessibilityRole="link" accessibilityLabel="Delete account">
          <Card quiet style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Trash2 size={20} color={c.warning} />
            <Body style={{ color: c.warning }}>Delete account</Body>
          </Card>
        </PressableScale>
      </View>
      </ScrollView>
    </Screen>
  );
}
