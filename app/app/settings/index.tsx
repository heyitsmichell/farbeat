import { useEffect, useState } from 'react';
import { ScrollView, Switch, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import Constants from 'expo-constants';
import { Bell, ChevronRight, Download, Mail, KeyRound, LifeBuoy, LogOut, Palette, Shield, Smartphone, Sparkles, Trash2, Unlink, UserRound } from 'lucide-react-native';
import { Body, Caption, Card, H1, PressableScale, Screen } from '../../src/ui';
import { SignOutSheet } from '../../src/components/SignOutSheet';
import { BackRow } from '../../src/components/PlaceholderScreen';
import { getNotificationStatus } from '../../src/lib/notifications';
import { useMyCouple } from '../../src/lib/AppProvider';
import { useTheme } from '../../src/theme/useTheme';
import { useMyProfile, useMySharingPrefs, useUpdateSharingPrefs } from '../../src/lib/phase2Hooks';
import { friendlyError } from '../../src/lib/errors';
import { useProStatus } from '../../src/lib/pro';
import { signOutEverywhere } from '../../src/lib/signOut';
import { fonts } from '../../src/theme/tokens';
import { useBedtimePref } from '../../src/theme/bedtimeStore';
import { formatClockMinutes, useUses24h } from '../../src/lib/clockFormat';
import { useLookPref } from '../../src/theme/appearanceStore';

const LOOK_NAMES = { system: 'Match phone', light: 'Light', dusk: 'Dusk', midnight: 'Midnight' } as const;

function Row({ label, hint, value, onChange }: { label: string; hint: string; value: boolean; onChange: (v: boolean) => void }) {
  const { c } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <View style={{ flex: 1 }}><Body>{label}</Body><Caption>{hint}</Caption></View>
      <Switch value={value} onValueChange={onChange} accessibilityLabel={label} trackColor={{ true: c.primary, false: c.border }} thumbColor={value ? c.onPrimary : c.textMuted} />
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
  const use24 = useUses24h();
  const pro = useProStatus();
  const { data: pair } = useMyCouple();
  const partnerName = pair?.partner?.display_name ?? 'your person';
  const [notif, setNotif] = useState<string | null>(null);
  useEffect(() => { void getNotificationStatus().then((s) => setNotif(s)); }, []);
  const [err, setErr] = useState<string | null>(null);
  const [confirmOut, setConfirmOut] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const signOut = async () => {
    setSigningOut(true);
    const { error } = await signOutEverywhere(); // revokes the widget token, stops pushes, then signs out
    if (error) { setSigningOut(false); setErr(friendlyError(error)); }
  };
  const set = (patch: Parameters<typeof updatePrefs>[0]) => { setErr(null); updatePrefs(patch).catch((e) => setErr(friendlyError(e))); };
  const version = Constants.expoConfig?.version ?? '';
  const heading = (t: string) => <Text accessibilityRole="header" style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 1, color: c.textMuted, marginTop: 8 }}>{t}</Text>;
  return (
    <Screen style={{ padding: 0 }}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 16, paddingBottom: 32 }}>
      <BackRow />
      <H1>Settings</H1>
      {heading('YOU')}
      <PressableScale onPress={() => router.push('/settings/profile')} accessibilityRole="link" accessibilityLabel="Edit your name and sleep hours">
        <Card quiet style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <UserRound size={20} color={c.textMuted} />
          <View style={{ flex: 1 }}>
            <Body>{profile?.display_name || 'Your name'}</Body>
            <Caption>{profile?.sleep_start && profile?.sleep_end ? `Asleep ${hmClock(profile.sleep_start, use24)} to ${hmClock(profile.sleep_end, use24)}` : 'Name and sleep hours'}</Caption>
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
      <PressableScale onPress={() => router.push('/settings/change-email' as never)} accessibilityRole="link" accessibilityLabel="Change email. Use a different address">
        <Card quiet style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Mail size={20} color={c.textMuted} />
          <View style={{ flex: 1 }}>
            <Body>Change email</Body>
            <Caption>Use a different address</Caption>
          </View>
          <ChevronRight size={18} color={c.textMuted} />
        </Card>
      </PressableScale>
      <PressableScale onPress={() => router.push('/settings/data-export' as never)} accessibilityRole="link" accessibilityLabel="Download my data. A copy of what you added">
        <Card quiet style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Download size={20} color={c.textMuted} />
          <View style={{ flex: 1 }}>
            <Body>Download my data</Body>
            <Caption>A copy of what you added</Caption>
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
      <PressableScale onPress={() => router.push('/add-widget' as never)} accessibilityRole="link" accessibilityLabel="Add the widget to your Home Screen">
        <Card quiet style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Smartphone size={20} color={c.textMuted} />
          <View style={{ flex: 1 }}>
            <Body>Add the widget</Body>
            <Caption>Keep them on your Home Screen</Caption>
          </View>
          <ChevronRight size={18} color={c.textMuted} />
        </Card>
      </PressableScale>
      {heading('NOTIFICATIONS')}
      <PressableScale onPress={() => router.push('/settings/notifications' as never)} accessibilityRole="link" accessibilityLabel={`Notifications. ${notif === 'granted' ? 'On' : notif === 'denied' ? 'Off on this phone' : 'Not set'}. Choose what you hear about`}>
        <Card quiet style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Bell size={20} color={c.textMuted} />
          <View style={{ flex: 1 }}>
            <Body>Notifications</Body>
            <Caption>{notif === 'granted' ? 'Choose what you hear about' : notif === 'denied' ? 'Off on this phone' : notif === 'undetermined' ? 'Not set yet' : ' '}</Caption>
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
      {heading('ABOUT')}
      <PressableScale onPress={() => router.push('/settings/help' as never)} accessibilityRole="link" accessibilityLabel="Help and contact">
        <Card quiet style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <LifeBuoy size={20} color={c.textMuted} />
          <View style={{ flex: 1 }}><Body>Help and contact</Body></View>
          <ChevronRight size={18} color={c.textMuted} />
        </Card>
      </PressableScale>
      <PressableScale onPress={() => router.push('/settings/legal' as never)} accessibilityRole="link" accessibilityLabel="Privacy and terms">
        <Card quiet style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Shield size={20} color={c.textMuted} />
          <View style={{ flex: 1 }}><Body>Privacy and terms</Body></View>
          <ChevronRight size={18} color={c.textMuted} />
        </Card>
      </PressableScale>
      <View style={{ marginTop: 16, gap: 10 }}>
        <PressableScale onPress={() => setConfirmOut(true)} accessibilityRole="button" accessibilityLabel="Sign out">
          <Card quiet style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <LogOut size={20} color={c.textMuted} />
            <Body>Sign out</Body>
          </Card>
        </PressableScale>
        {pair?.partner ? (
          <PressableScale onPress={() => router.push('/settings/unpair' as never)} accessibilityRole="link" accessibilityLabel={`Unpair from ${partnerName}`}>
            <Card quiet style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <Unlink size={20} color={c.danger} />
              <Body style={{ color: c.danger }}>{`Unpair from ${partnerName}`}</Body>
            </Card>
          </PressableScale>
        ) : null}
        <PressableScale onPress={() => router.push('/settings/delete-account')} accessibilityRole="link" accessibilityLabel="Delete account">
          <Card quiet style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Trash2 size={20} color={c.danger} />
            <Body style={{ color: c.danger }}>Delete account</Body>
          </Card>
        </PressableScale>
        {version ? <Caption style={{ textAlign: 'center' }}>{`Farbeat ${version}`}</Caption> : null}
      </View>
      </ScrollView>
      <SignOutSheet visible={confirmOut} partnerName={partnerName} busy={signingOut} onConfirm={signOut} onCancel={() => setConfirmOut(false)} />
    </Screen>
  );
}

function hmClock(v: string, use24: boolean): string {
  const [h, m] = v.split(':').map(Number);
  return Number.isFinite(h) && Number.isFinite(m) ? formatClockMinutes(h * 60 + m, use24) : v.slice(0, 5);
}
