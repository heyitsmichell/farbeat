import { useEffect, useState } from 'react';
import { Linking, ScrollView, Switch, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { BellOff, ChevronRight, Moon } from 'lucide-react-native';
import { Body, Caption, Card, H1, PressableScale, Screen } from '../../src/ui';
import { BackRow } from '../../src/components/PlaceholderScreen';
import { getNotificationStatus, requestNotifications, openSystemSettings, type NotifStatus } from '../../src/lib/notifications';
import { useMyCouple } from '../../src/lib/AppProvider';
import { useMyProfile } from '../../src/lib/phase2Hooks';
import { formatClockMinutes, useUses24h } from '../../src/lib/clockFormat';
import { notifyOn, notifyRows, urgentBreaksQuiet } from '../../src/lib/prefsLogic';
import { setNotifyCategory, setUrgentBreaksQuiet, useNotifyPrefs, useUrgentBreaksQuiet } from '../../src/lib/prefsSync';
import { useTheme } from '../../src/theme/useTheme';
import { fonts } from '../../src/theme/tokens';

function hmClock(v: string, use24: boolean): string {
  const [h, m] = v.split(':').map(Number);
  return Number.isFinite(h) && Number.isFinite(m) ? formatClockMinutes(h * 60 + m, use24) : v.slice(0, 5);
}

function ToggleRow({ label, hint, value, onChange }: { label: string; hint: string; value: boolean; onChange: (v: boolean) => void }) {
  const { c } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <View style={{ flex: 1 }}><Body>{label}</Body><Caption>{hint}</Caption></View>
      <Switch value={value} onValueChange={onChange} accessibilityLabel={label} trackColor={{ true: c.primary, false: c.border }} thumbColor={value ? c.onPrimary : c.textMuted} />
    </View>
  );
}

export default function NotificationSettings() {
  const { c } = useTheme();
  const router = useRouter();
  const { data: pair } = useMyCouple();
  const { data: profile } = useMyProfile();
  const use24 = useUses24h();
  const notify = useNotifyPrefs();
  const urgent = urgentBreaksQuiet(useUrgentBreaksQuiet());
  const who = pair?.partner?.display_name ?? 'they';
  const [status, setStatus] = useState<NotifStatus | null>(null);
  useEffect(() => { void getNotificationStatus().then(setStatus); }, []);
  const heading = (t: string) => <Text accessibilityRole="header" style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 1, color: c.textMuted, marginTop: 8 }}>{t}</Text>;
  const off = status === 'denied' || status === 'undetermined';
  const bannerTap = async () => {
    if (status === 'undetermined') setStatus(await requestNotifications());
    else { try { await openSystemSettings(); } catch { await Linking.openSettings(); } }
  };
  const sleep = profile?.sleep_start && profile?.sleep_end
    ? `Follows your sleep time, ${hmClock(profile.sleep_start, use24)} to ${hmClock(profile.sleep_end, use24)}`
    : 'Follows your sleep time';

  return (
    <Screen style={{ padding: 0 }}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 16, paddingBottom: 32 }}>
        <BackRow />
        <H1>Notifications</H1>
        {off ? (
          <PressableScale onPress={() => void bannerTap()} accessibilityRole="button" accessibilityLabel="Notifications are off on this phone. Open Settings">
            <Card quiet style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <BellOff size={20} color={c.warning} />
              <View style={{ flex: 1 }}>
                <Body>Notifications are off on this phone</Body>
                <Caption>{status === 'undetermined' ? 'Tap to turn them on.' : 'You will not hear from them until you turn them on.'}</Caption>
              </View>
              <Text style={{ fontFamily: fonts.bold, color: c.primary }}>{status === 'undetermined' ? 'Turn on' : 'Open Settings'}</Text>
            </Card>
          </PressableScale>
        ) : null}
        {heading('WHAT YOU HEAR ABOUT')}
        <Card quiet style={{ gap: 16 }}>
          {notifyRows(who).map((r) => (
            <ToggleRow key={r.key} label={r.label} hint={r.hint} value={notifyOn(notify, r.key)} onChange={(v) => setNotifyCategory(r.key, v)} />
          ))}
        </Card>
        {heading('QUIET HOURS')}
        <PressableScale onPress={() => router.push('/settings/profile' as never)} accessibilityRole="link" accessibilityLabel="Quiet hours. Change your sleep time">
          <Card quiet style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Moon size={20} color={c.textMuted} />
            <View style={{ flex: 1 }}>
              <Body>Quiet hours</Body>
              <Caption>{sleep}</Caption>
            </View>
            <ChevronRight size={18} color={c.textMuted} />
          </Card>
        </PressableScale>
        <Card quiet>
          <ToggleRow label="Urgent can break through" hint={`When ${who} really needs you, it can still come through while you sleep.`} value={urgent} onChange={setUrgentBreaksQuiet} />
        </Card>
      </ScrollView>
    </Screen>
  );
}
