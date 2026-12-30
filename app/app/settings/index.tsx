import { useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import Constants from 'expo-constants';
import { Ban, Bell, HeartHandshake, Lock, ChevronRight, Download, Globe, Mail, KeyRound, LifeBuoy, LogOut, Palette, Shield, Smartphone, Sparkles, Trash2, Unlink, UserRound } from 'lucide-react-native';
import { Body, Caption, Card, H1, PressableScale, Screen } from '../../src/ui';
import { SignOutSheet } from '../../src/components/SignOutSheet';
import { SwitchRow } from '../../src/components/SwitchRow';
import { BackRow } from '../../src/components/PlaceholderScreen';
import { YourCityRow } from '../../src/components/map/Entries';
import { HighQualityRow } from '../../src/components/video/Entries';
import { getNotificationStatus } from '../../src/lib/notifications';
import { useMyCouple } from '../../src/lib/AppProvider';
import { useTheme } from '../../src/theme/useTheme';
import { useMyProfile, useMySharingPrefs, useUpdateSharingPrefs } from '../../src/lib/phase2Hooks';
import { friendlyError } from '../../src/lib/errors';
import { useBlocks } from '../../src/lib/safetyApi';
import { useProStatus } from '../../src/lib/pro';
import { signOutEverywhere } from '../../src/lib/signOut';
import { fonts, MOCHI_COLOURS, MOCHI_COLOUR_ORDER } from '../../src/theme/tokens';
import { Mochi } from '../../src/components/Mochi';
import { useMochiColours } from '../../src/lib/mochiColours';
import { useBedtimePref } from '../../src/theme/bedtimeStore';
import { formatClockMinutes, useUses24h } from '../../src/lib/clockFormat';
import { useLanguagePref, useLockEnabled, useLookPref } from '../../src/theme/appearanceStore';
import { deviceLanguageCode, languageName, resolveLanguage, useT, type TKey } from '../../src/i18n';

const LOOK_KEYS: Record<'system' | 'light' | 'dusk' | 'midnight', TKey> = { system: 'settings.index.looks.system', light: 'settings.index.looks.light', dusk: 'settings.index.looks.dusk', midnight: 'settings.index.looks.midnight' };

function Row({ label, hint, value, onChange }: { label: string; hint: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <SwitchRow label={label} hint={hint} value={value} onChange={onChange}>
      <Body>{label}</Body><Caption>{hint}</Caption>
    </SwitchRow>
  );
}

export default function Settings() {
  const { c } = useTheme();
  const t = useT();
  const mochi = useMochiColours();
  // Only name a colour once my profile has loaded: before that the default would read as a pick.
  const mochiName = mochi.loaded ? t(`settings.mochi.colours.${MOCHI_COLOUR_ORDER.find((k) => MOCHI_COLOURS[k] === mochi.me) ?? 'butter'}` as const) : '';
  const router = useRouter();
  const blocks = useBlocks().data;
  const langPref = useLanguagePref();
  const prefs = useMySharingPrefs();
  const updatePrefs = useUpdateSharingPrefs();
  const { data: profile } = useMyProfile();
  const bedtimePref = useBedtimePref();
  const look = useLookPref();
  const lockOn = useLockEnabled();
  const use24 = useUses24h();
  const pro = useProStatus();
  const { data: pair } = useMyCouple();
  const partnerName = pair?.partner?.display_name ?? t('settings.index.partnerFallback');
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
  const heading = (label: string) => <Text accessibilityRole="header" style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 1, color: c.textMuted, marginTop: 8 }}>{label}</Text>;
  const langName = languageName(resolveLanguage(langPref, deviceLanguageCode()));
  return (
    <Screen style={{ padding: 0 }}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 16, paddingBottom: 32 }}>
      <BackRow />
      <H1>{t('settings.index.title')}</H1>
      {heading(t('settings.index.sections.you'))}
      <PressableScale onPress={() => router.push('/settings/profile')} accessibilityRole="link" accessibilityLabel={t('settings.index.profile.a11y')}>
        <Card quiet style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <UserRound size={20} color={c.textMuted} />
          <View style={{ flex: 1 }}>
            <Body>{profile?.display_name || t('settings.index.profile.fallbackName')}</Body>
            <Caption>{profile?.sleep_start && profile?.sleep_end ? t('settings.index.profile.asleep', { from: hmClock(profile.sleep_start, use24), to: hmClock(profile.sleep_end, use24) }) : t('settings.index.profile.caption')}</Caption>
          </View>
          <ChevronRight size={18} color={c.textMuted} />
        </Card>
      </PressableScale>
      <YourCityRow />
      <PressableScale onPress={() => router.push('/settings/sign-in-methods' as never)} accessibilityRole="link" accessibilityLabel={t('settings.index.signIn.a11y')}>
        <Card quiet style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <KeyRound size={20} color={c.textMuted} />
          <View style={{ flex: 1 }}>
            <Body>{t('settings.index.signIn.title')}</Body>
            <Caption>{t('settings.index.signIn.caption')}</Caption>
          </View>
          <ChevronRight size={18} color={c.textMuted} />
        </Card>
      </PressableScale>
      <PressableScale onPress={() => router.push('/settings/change-email' as never)} accessibilityRole="link" accessibilityLabel={t('settings.index.email.a11y')}>
        <Card quiet style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Mail size={20} color={c.textMuted} />
          <View style={{ flex: 1 }}>
            <Body>{t('settings.index.email.title')}</Body>
            <Caption>{t('settings.index.email.caption')}</Caption>
          </View>
          <ChevronRight size={18} color={c.textMuted} />
        </Card>
      </PressableScale>
      <PressableScale onPress={() => router.push('/settings/data-export' as never)} accessibilityRole="link" accessibilityLabel={t('settings.index.download.a11y')}>
        <Card quiet style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Download size={20} color={c.textMuted} />
          <View style={{ flex: 1 }}>
            <Body>{t('settings.index.download.title')}</Body>
            <Caption>{t('settings.index.download.caption')}</Caption>
          </View>
          <ChevronRight size={18} color={c.textMuted} />
        </Card>
      </PressableScale>
      <HighQualityRow heading={heading} />
      {heading(t('settings.index.sections.pro'))}
      <PressableScale onPress={() => router.push('/settings/pro' as never)} accessibilityRole="link" accessibilityLabel={t('settings.index.pro.a11y')}>
        <Card quiet style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Sparkles size={20} color={c.textMuted} />
          <View style={{ flex: 1 }}>
            <Body>{t('settings.index.pro.title')}</Body>
            <Caption>{pro.pro ? t('settings.index.pro.on') : t('settings.index.pro.off')}</Caption>
          </View>
          <ChevronRight size={18} color={c.textMuted} />
        </Card>
      </PressableScale>
      {heading(t('settings.index.sections.look'))}
      <PressableScale onPress={() => router.push('/settings/appearance' as never)} accessibilityRole="link" accessibilityLabel={t('settings.index.appearance.a11y')}>
        <Card quiet style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Palette size={20} color={c.textMuted} />
          <View style={{ flex: 1 }}>
            <Body>{t('settings.index.appearance.title')}</Body>
            <Caption>{t(LOOK_KEYS[look])}{bedtimePref ? t('settings.index.appearance.bedtimeSuffix') : ''}</Caption>
          </View>
          <ChevronRight size={18} color={c.textMuted} />
        </Card>
      </PressableScale>
      <PressableScale onPress={() => router.push('/settings/mochi' as never)} accessibilityRole="link" accessibilityLabel={mochiName ? t('settings.index.mochi.a11y', { name: mochiName }) : t('settings.index.mochi.title')}>
        <Card quiet style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Mochi mood="happy" color={mochi.me} size={22} still />
          <View style={{ flex: 1 }}>
            <Body>{t('settings.index.mochi.title')}</Body>
            {mochiName ? <Caption>{mochiName}</Caption> : null}
          </View>
          <ChevronRight size={18} color={c.textMuted} />
        </Card>
      </PressableScale>
      <PressableScale onPress={() => router.push('/settings/language' as never)} accessibilityRole="link" accessibilityLabel={t('settings.index.language.a11y', { name: langName })}>
        <Card quiet style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Globe size={20} color={c.textMuted} />
          <View style={{ flex: 1 }}>
            <Body>{t('settings.index.language.row', { name: langName })}</Body>
          </View>
          <ChevronRight size={18} color={c.textMuted} />
        </Card>
      </PressableScale>
      <PressableScale onPress={() => router.push('/add-widget' as never)} accessibilityRole="link" accessibilityLabel={t('settings.index.widget.a11y')}>
        <Card quiet style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Smartphone size={20} color={c.textMuted} />
          <View style={{ flex: 1 }}>
            <Body>{t('settings.index.widget.title')}</Body>
            <Caption>{t('settings.index.widget.caption')}</Caption>
          </View>
          <ChevronRight size={18} color={c.textMuted} />
        </Card>
      </PressableScale>
      {heading(t('settings.index.sections.notifications'))}
      <PressableScale onPress={() => router.push('/settings/notifications' as never)} accessibilityRole="link" accessibilityLabel={t('settings.index.notifications.a11y', { state: notif === 'granted' ? t('settings.index.notifications.stateOn') : notif === 'denied' ? t('settings.index.notifications.stateOff') : t('settings.index.notifications.stateNotSet') })}>
        <Card quiet style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Bell size={20} color={c.textMuted} />
          <View style={{ flex: 1 }}>
            <Body>{t('settings.index.notifications.title')}</Body>
            <Caption>{notif === 'granted' ? t('settings.index.notifications.granted') : notif === 'denied' ? t('settings.index.notifications.denied') : notif === 'undetermined' ? t('settings.index.notifications.undetermined') : ' '}</Caption>
          </View>
          <ChevronRight size={18} color={c.textMuted} />
        </Card>
      </PressableScale>
      {heading(t('settings.index.sections.privacy'))}
      <Card quiet style={{ gap: 16 }}>
        <Row label={t('settings.index.privacy.presence.label')} hint={t('settings.index.privacy.presence.hint')} value={prefs.share_presence} onChange={(v) => set({ share_presence: v })} />
        <Row label={t('settings.index.privacy.felt.label')} hint={t('settings.index.privacy.felt.hint')} value={prefs.share_felt_receipts} onChange={(v) => set({ share_felt_receipts: v })} />
        {err ? <Body style={{ color: c.warning }}>{err}</Body> : null}
      </Card>
      <PressableScale onPress={() => router.push('/settings/app-lock' as never)} accessibilityRole="link" accessibilityLabel={t('settings.appLock.rowA11y', { state: lockOn ? t('settings.appLock.on') : t('settings.appLock.off') })}>
        <Card quiet style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Lock size={20} color={c.textMuted} />
          <View style={{ flex: 1 }}>
            <Body>{t('settings.appLock.title')}</Body>
            <Caption>{lockOn ? t('settings.appLock.on') : t('settings.appLock.off')}</Caption>
          </View>
          <ChevronRight size={18} color={c.textMuted} />
        </Card>
      </PressableScale>
      <PressableScale onPress={() => router.push('/safety' as never)} accessibilityRole="link" accessibilityLabel={t('safety.title')}>
        <Card quiet style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <HeartHandshake size={20} color={c.textMuted} />
          <View style={{ flex: 1 }}><Body>{t('safety.title')}</Body></View>
          <ChevronRight size={18} color={c.textMuted} />
        </Card>
      </PressableScale>
      {blocks?.length ? (
        <PressableScale onPress={() => router.push('/safety/blocked' as never)} accessibilityRole="link" accessibilityLabel={t('safety.blocked')}>
          <Card quiet style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Ban size={20} color={c.textMuted} />
            <View style={{ flex: 1 }}><Body>{t('safety.blocked')}</Body></View>
            <ChevronRight size={18} color={c.textMuted} />
          </Card>
        </PressableScale>
      ) : null}
      {heading(t('settings.index.sections.about'))}
      <PressableScale onPress={() => router.push('/settings/help' as never)} accessibilityRole="link" accessibilityLabel={t('settings.index.help')}>
        <Card quiet style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <LifeBuoy size={20} color={c.textMuted} />
          <View style={{ flex: 1 }}><Body>{t('settings.index.help')}</Body></View>
          <ChevronRight size={18} color={c.textMuted} />
        </Card>
      </PressableScale>
      <PressableScale onPress={() => router.push('/settings/legal' as never)} accessibilityRole="link" accessibilityLabel={t('settings.index.legal')}>
        <Card quiet style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Shield size={20} color={c.textMuted} />
          <View style={{ flex: 1 }}><Body>{t('settings.index.legal')}</Body></View>
          <ChevronRight size={18} color={c.textMuted} />
        </Card>
      </PressableScale>
      <View style={{ marginTop: 16, gap: 10 }}>
        <PressableScale onPress={() => setConfirmOut(true)} accessibilityRole="button" accessibilityLabel={t('settings.index.signOut')}>
          <Card quiet style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <LogOut size={20} color={c.textMuted} />
            <Body>{t('settings.index.signOut')}</Body>
          </Card>
        </PressableScale>
        {pair?.partner ? (
          <PressableScale onPress={() => router.push('/settings/unpair' as never)} accessibilityRole="link" accessibilityLabel={t('settings.index.unpair', { name: partnerName })}>
            <Card quiet style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <Unlink size={20} color={c.danger} />
              <Body style={{ color: c.danger }}>{t('settings.index.unpair', { name: partnerName })}</Body>
            </Card>
          </PressableScale>
        ) : null}
        <PressableScale onPress={() => router.push('/settings/delete-account')} accessibilityRole="link" accessibilityLabel={t('settings.index.deleteAccount')}>
          <Card quiet style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Trash2 size={20} color={c.danger} />
            <Body style={{ color: c.danger }}>{t('settings.index.deleteAccount')}</Body>
          </Card>
        </PressableScale>
        {version ? <Caption style={{ textAlign: 'center' }}>{t('settings.index.version', { version })}</Caption> : null}
      </View>
      </ScrollView>
      <SignOutSheet visible={confirmOut} partnerName={partnerName} pro={pro.pro} busy={signingOut} onConfirm={signOut} onCancel={() => setConfirmOut(false)} />
    </Screen>
  );
}

function hmClock(v: string, use24: boolean): string {
  const [h, m] = v.split(':').map(Number);
  return Number.isFinite(h) && Number.isFinite(m) ? formatClockMinutes(h * 60 + m, use24) : v.slice(0, 5);
}
