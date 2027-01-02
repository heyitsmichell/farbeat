import { useEffect, useState } from 'react';
import { Linking, ScrollView, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { BellOff, ChevronRight, Moon } from 'lucide-react-native';
import { Body, Caption, Card, H1, PressableScale, Screen } from '../../src/ui';
import { SwitchRow } from '../../src/components/SwitchRow';
import { BackRow } from '../../src/components/PlaceholderScreen';
import { getNotificationStatus, requestNotifications, openSystemSettings, type NotifStatus } from '../../src/lib/notifications';
import { useMyCouple } from '../../src/lib/AppProvider';
import { useMyProfile } from '../../src/lib/phase2Hooks';
import { useVideoState } from '../../src/lib/videoSend';
import { formatClockMinutes, useUses24h } from '../../src/lib/clockFormat';
import { notifyOn, notifyRows, urgentBreaksQuiet } from '../../src/lib/prefsLogic';
import { setNotifyCategory, setUrgentBreaksQuiet, useNotifyPrefs, useUrgentBreaksQuiet } from '../../src/lib/prefsSync';
import { useTheme } from '../../src/theme/useTheme';
import { fonts } from '../../src/theme/tokens';
import { useT } from '../../src/i18n';

function hmClock(v: string, use24: boolean): string {
  const [h, m] = v.split(':').map(Number);
  return Number.isFinite(h) && Number.isFinite(m) ? formatClockMinutes(h * 60 + m, use24) : v.slice(0, 5);
}

function ToggleRow({ label, hint, value, onChange }: { label: string; hint: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <SwitchRow label={label} hint={hint} value={value} onChange={onChange}>
      <Body>{label}</Body><Caption>{hint}</Caption>
    </SwitchRow>
  );
}

export default function NotificationSettings() {
  const { c } = useTheme();
  const t = useT();
  const router = useRouter();
  const { data: pair } = useMyCouple();
  const { data: profile } = useMyProfile();
  const use24 = useUses24h();
  const notify = useNotifyPrefs();
  const videosOn = useVideoState().data?.enabled === true;
  const urgent = urgentBreaksQuiet(useUrgentBreaksQuiet());
  const who = pair?.partner?.display_name ?? t('settings.notifications.whoFallback');
  const [status, setStatus] = useState<NotifStatus | null>(null);
  useEffect(() => { void getNotificationStatus().then(setStatus); }, []);
  const heading = (label: string) => <Text accessibilityRole="header" style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 1, color: c.textMuted, marginTop: 8 }}>{label}</Text>;
  const off = status === 'denied' || status === 'undetermined';
  const bannerTap = async () => {
    if (status === 'undetermined') setStatus(await requestNotifications());
    else { try { await openSystemSettings(); } catch { await Linking.openSettings(); } }
  };
  const sleep = profile?.sleep_start && profile?.sleep_end
    ? t('settings.notifications.followsWindow', { from: hmClock(profile.sleep_start, use24), to: hmClock(profile.sleep_end, use24) })
    : t('settings.notifications.follows');

  return (
    <Screen style={{ padding: 0 }}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 16, paddingBottom: 32 }}>
        <BackRow />
        <H1>{t('settings.notifications.title')}</H1>
        {off ? (
          <PressableScale onPress={() => void bannerTap()} accessibilityRole="button" accessibilityLabel={status === 'undetermined' ? t('settings.notifications.offAskA11y') : t('settings.notifications.offA11y')}>
            <Card quiet style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <BellOff size={20} color={c.warning} />
              <View style={{ flex: 1 }}>
                <Body>{t('settings.notifications.offTitle')}</Body>
                <Caption>{status === 'undetermined' ? t('settings.notifications.tapOn') : t('settings.notifications.willNot')}</Caption>
              </View>
              <Text style={{ fontFamily: fonts.bold, color: c.primary }}>{status === 'undetermined' ? t('settings.notifications.turnOn') : t('settings.notifications.openSettings')}</Text>
            </Card>
          </PressableScale>
        ) : null}
        {heading(t('settings.notifications.whatHeader'))}
        <Card quiet style={{ gap: 16 }}>
          {notifyRows(who).filter((r) => r.key !== 'videos' || videosOn).map((r) => (
            <ToggleRow key={r.key} label={r.label} hint={r.hint} value={notifyOn(notify, r.key)} onChange={(v) => setNotifyCategory(r.key, v)} />
          ))}
        </Card>
        {heading(t('settings.notifications.quietHeader'))}
        <PressableScale onPress={() => router.push('/settings/profile' as never)} accessibilityRole="link" accessibilityLabel={t('settings.notifications.quietA11y')}>
          <Card quiet style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Moon size={20} color={c.textMuted} />
            <View style={{ flex: 1 }}>
              <Body>{t('settings.notifications.quiet')}</Body>
              <Caption>{sleep}</Caption>
            </View>
            <ChevronRight size={18} color={c.textMuted} />
          </Card>
        </PressableScale>
        <Card quiet>
          <ToggleRow label={t('settings.notifications.urgent')} hint={t('settings.notifications.urgentHint', { who })} value={urgent} onChange={setUrgentBreaksQuiet} />
        </Card>
      </ScrollView>
    </Screen>
  );
}
