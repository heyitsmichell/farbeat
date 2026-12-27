// Waiting page: ask to be told when the partner joins. Never asks for permission without a tap.
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Text, View } from 'react-native';
import { Bell, Check } from 'lucide-react-native';
import { PressableScale } from '../ui';
import { TextLink } from './AuthButtons';
import { markShown } from './NotificationsPrompt';
import { getNotificationStatus, requestNotifications, openSystemSettings, type NotifStatus } from '../lib/notifications';
import { registerPushIfGranted } from '../lib/pushRegistration';
import { tellMeState } from '../lib/notificationsLogic';
import { useTheme } from '../theme/useTheme';
import { fonts } from '../theme/tokens';
import { useT } from '../i18n';

export function TellMeWhenJoined({ disabled }: { disabled?: boolean }) {
  const t = useT();
  const { c, mode } = useTheme();
  const [state, setState] = useState<{ status: NotifStatus | null; registered: boolean | null }>({ status: null, registered: null });
  const [working, setWorking] = useState(false);
  const [failed, setFailed] = useState(false);
  const alive = useRef(true);
  const latest = useRef(0);

  // Permission plus push registration; true when granted but the phone could not be registered.
  const refresh = useCallback(async () => {
    const seq = ++latest.current;
    const status = await getNotificationStatus();
    const ok = status === 'granted' && (await registerPushIfGranted()).ok;
    // A success stays: a later offline retry does not take the green card away.
    if (alive.current && seq === latest.current) setState((p) => ({ status, registered: ok || (status === 'granted' && p.registered === true) }));
    return status === 'granted' && !ok;
  }, []);

  useEffect(() => {
    alive.current = true;
    void refresh();
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') void refresh(); }); // back from Settings
    return () => { alive.current = false; sub.remove(); };
  }, [refresh]);

  const ask = async () => {
    setFailed(false); setWorking(true);
    await requestNotifications();
    markShown(); // answered here: the question after pairing must not come again
    const notRegistered = await refresh();
    if (alive.current) { setFailed(notRegistered); setWorking(false); }
  };

  const view = tellMeState(state.status, state.registered);
  if (view === null) return null;
  if (view === 'on') {
    const green = mode === 'light' ? '#2F6B4F' : '#A9D9BC';
    return (
      <View accessible accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 22, padding: 16, backgroundColor: mode === 'light' ? '#E3F2E8' : '#24382D' }}>
        <Check size={22} strokeWidth={2.5} color={green} />
        <View style={{ flex: 1 }}>
          <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: green }}>{t('tellMe.onTitle')}</Text>
          <Text style={{ fontFamily: fonts.semibold, fontSize: 13.5, color: c.text }}>{t('tellMe.onText')}</Text>
        </View>
      </View>
    );
  }
  if (view === 'off') {
    return (
      <View style={{ borderRadius: 22, padding: 16, paddingBottom: 4, gap: 4, backgroundColor: c.butterTint, borderWidth: 2, borderColor: c.butter }}>
        <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.onButter }}>{t('tellMe.offTitle')}</Text>
        <Text style={{ fontFamily: fonts.semibold, fontSize: 13.5, color: c.text }}>{t('tellMe.offText')}</Text>
        <View style={{ alignSelf: 'flex-start', marginLeft: -8 }}>
          <TextLink label={t('tellMe.openSettings')} onPress={() => void openSystemSettings().catch(() => {})} />
        </View>
      </View>
    );
  }
  const off = disabled || working;
  return (
    <>
      <PressableScale accessibilityLabel={t('tellMe.button')} onPress={() => void ask()} disabled={off} accessibilityState={{ busy: working }} haptic
        style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, minHeight: 50, paddingVertical: 8, paddingHorizontal: 16, borderRadius: 25, backgroundColor: c.surface, borderWidth: 2, borderColor: mode === 'light' ? '#E9C9D2' : c.border, opacity: off ? 0.5 : 1 }}>
        <Bell size={20} color={c.link} />
        <Text style={{ flexShrink: 1, fontFamily: fonts.bold, fontSize: 16, color: c.link, textAlign: 'center' }}>{t('tellMe.button')}</Text>
      </PressableScale>
      {failed ? <Text accessibilityLiveRegion="polite" style={{ color: c.danger, fontFamily: fonts.semibold, fontSize: 14, textAlign: 'center' }}>{t('tellMe.failed')}</Text> : null}
    </>
  );
}
