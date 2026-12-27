// Lock overlay + app-switcher cover. The Stack stays mounted under it, so navigation state survives.
import { useEffect, useRef, useState } from 'react';
import { Modal, Platform, Text, View } from 'react-native';
import { FullWindowOverlay } from 'react-native-screens';
import { Body, Button } from '../ui';
import { Mochi } from './Mochi';
import { useTheme } from '../theme/useTheme';
import { fonts, spacing } from '../theme/tokens';
import { authenticate, biometryMethod, useAppLockWatcher, useIsLocked, useShouldCover, type Method } from '../lib/appLock';
import { noteFirstLaunch } from '../lib/review';
import { useT, type TKey } from '../i18n';

const METHOD_KEY: Record<Exclude<Method, 'generic'>, TKey> = { faceId: 'lock.faceId', touchId: 'lock.touchId', fingerprint: 'lock.fingerprint', face: 'lock.face' };

function Wordmark() {
  const { c } = useTheme();
  return <Text accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 30, color: c.primary }}>Farbeat</Text>;
}

export function LockScreen() {
  const { c } = useTheme();
  const t = useT();
  const [method, setMethod] = useState<Method>('generic');
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const prompted = useRef(false);
  const unlock = async () => {
    if (busy) return;
    setBusy(true); setFailed(false);
    const ok = await authenticate();
    setBusy(false);
    if (!ok) setFailed(true);
  };
  useEffect(() => {
    void biometryMethod().then(setMethod);
    if (!prompted.current) { prompted.current = true; void unlock(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const label = method === 'generic' ? t('lock.unlock') : t('lock.unlockWith', { method: t(METHOD_KEY[method]) });
  return (
    <View accessibilityViewIsModal style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: c.bg, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.xl, gap: spacing.md }}>
      <Mochi mood="sleeping" size={132} />
      <Wordmark />
      <Text style={{ fontFamily: fonts.display, fontSize: 26, color: c.text, textAlign: 'center' }}>{t('lock.title')}</Text>
      <Body muted style={{ textAlign: 'center' }}>{t('lock.body')}</Body>
      {failed ? <Body style={{ color: c.warning, textAlign: 'center' }}>{t('lock.failed')}</Body> : null}
      <View style={{ alignSelf: 'stretch', gap: spacing.sm, marginTop: spacing.md }}>
        <Button title={label} onPress={unlock} disabled={busy} />
        <Button title={t('lock.usePasscode')} variant="ghost" onPress={unlock} disabled={busy} />
      </View>
    </View>
  );
}

function Cover() {
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: '#FFF7F1', alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ fontFamily: fonts.display, fontSize: 30, color: '#C2456A' }}>Farbeat</Text>
    </View>
  );
}

/** Mount once in the root layout, after the providers. */
export function LockGate() {
  useAppLockWatcher();
  useEffect(() => { noteFirstLaunch(); }, []);
  const locked = useIsLocked();
  const cover = useShouldCover();
  // A window above the pages, their modal screens and the sheets (R2-C-01, C-03).
  if (Platform.OS === 'ios') {
    return locked || cover ? <FullWindowOverlay>{locked ? <LockScreen /> : <Cover />}</FullWindowOverlay> : null;
  }
  if (Platform.OS !== 'android') return locked ? <LockScreen /> : null;
  return locked ? (
    <Modal visible animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={() => {}}>
      <LockScreen />
    </Modal>
  ) : null;
}
