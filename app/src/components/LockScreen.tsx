// Lock overlay + app-switcher cover. The Stack stays mounted under it, so navigation state survives.
import { useEffect, useRef, useState } from 'react';
import { AppState, Modal, Platform, Text, View } from 'react-native';
import { FullWindowOverlay } from 'react-native-screens';
import { Body, Button } from '../ui';
import { Mochi } from './Mochi';
import { useTheme } from '../theme/useTheme';
import { fonts, spacing } from '../theme/tokens';
import { authenticate, biometryMethod, useAppLockWatcher, useIsLocked, useShouldCover, type Method } from '../lib/appLock';
import { noteFirstLaunch } from '../lib/review';
import { CONTENT_MAX } from '../lib/windowClass';
import { setWindowColor } from '../../modules/fold-state';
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
  const asking = useRef(false); // never two questions at once
  const left = useRef(false); // really gone to the background
  const cancelledAt = useRef(0);
  const unlock = async () => {
    if (asking.current) return;
    asking.current = true; left.current = false;
    setBusy(true); setFailed(false);
    const answer = await authenticate();
    asking.current = false; cancelledAt.current = answer === 'cancelled' ? Date.now() : 0;
    setBusy(false);
    if (answer === 'ok') return;
    if (answer === 'failed') setFailed(true);
    if (AppState.currentState !== 'active') return; // the return to the app decides
    const wasLeft = left.current;
    left.current = false;
    // Back already, and the system took the question away: ask once more. Never after Cancel, or it loops.
    if (wasLeft && answer === 'interrupted') void unlock();
  };
  const latestUnlock = useRef(unlock);
  latestUnlock.current = unlock;
  useEffect(() => {
    void biometryMethod().then(setMethod);
    if (!prompted.current) { prompted.current = true; void unlock(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Ask again by itself when they left and came back.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'background') left.current = true;
      if (s !== 'active' || !left.current || asking.current) return;
      left.current = false;
      // Older Android's PIN page is an activity of its own, so cancelling it looks like leaving and coming back at once.
      if (Date.now() - cancelledAt.current < 1000) return;
      void latestUnlock.current();
    });
    return () => sub.remove();
  }, []);
  const label = method === 'generic' ? t('lock.unlock') : t('lock.unlockWith', { method: t(METHOD_KEY[method]) });
  return (
    <View accessibilityViewIsModal style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: c.bg, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.xl, gap: spacing.md }}>
      <Mochi mood="sleeping" size={132} />
      <Wordmark />
      <Text style={{ fontFamily: fonts.display, fontSize: 26, color: c.text, textAlign: 'center' }}>{t('lock.title')}</Text>
      <Body muted style={{ textAlign: 'center' }}>{t('lock.body')}</Body>
      {failed ? <Body style={{ color: c.warning, textAlign: 'center' }}>{t('lock.failed')}</Body> : null}
      <View style={{ width: '100%', maxWidth: CONTENT_MAX, alignSelf: 'center', marginTop: spacing.md }}>
        <Button title={label} onPress={unlock} disabled={busy} />
      </View>
    </View>
  );
}

function Cover() {
  const { c } = useTheme();
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: c.bg, alignItems: 'center', justifyContent: 'center' }}>
      <Wordmark />
    </View>
  );
}

/** Mount once in the root layout, after the providers. */
export function LockGate() {
  useAppLockWatcher();
  useEffect(() => { noteFirstLaunch(); }, []);
  const locked = useIsLocked();
  const cover = useShouldCover();
  const { c } = useTheme();
  // Android paints the window's colour while the app comes back, so it follows the theme.
  useEffect(() => { if (Platform.OS === 'android') setWindowColor(c.bg); }, [c.bg]);
  // A window above the pages, their modal screens and the sheets (R2-C-01, C-03).
  if (Platform.OS === 'ios') {
    return locked || cover ? <FullWindowOverlay>{locked ? <LockScreen /> : <Cover />}</FullWindowOverlay> : null;
  }
  if (Platform.OS !== 'android') return locked ? <LockScreen /> : null;
  return locked ? (
    <Modal visible animationType="none" backdropColor={c.bg} statusBarTranslucent navigationBarTranslucent onRequestClose={() => {}}>
      <LockScreen />
    </Modal>
  ) : null;
}
