// Shown when notifications are off: why they matter and how to turn them back on.
import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';
import { useRouter } from 'expo-router';
import { Mochi } from '../src/components/Mochi';
import { PermissionScreen } from '../src/components/PermissionScreen';
import { getPermission, openAppSettings } from '../src/lib/permissions';

export default function NotificationsOff() {
  const router = useRouter();
  const leave = () => { if (router.canGoBack()) router.back(); else router.replace('/'); };

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void getPermission('notifications').then((g) => { if (g === 'granted') leave(); });
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const steps = Platform.OS === 'ios'
    ? ['Open Settings', 'Tap Farbeat', 'Tap Notifications', 'Turn on Allow Notifications']
    : ['Open Settings', 'Tap Apps, then Farbeat', 'Tap Notifications', 'Turn on All Farbeat notifications'];
  return (
    <PermissionScreen
      illustration={<Mochi mood="happy" color="#DCCBFF" size={96} />}
      title="Notifications are off"
      body="Farbeat uses them for hearts from your person, prompts for the two of you, and your visit day. Without them, you could miss the little things."
      cardTitle={Platform.OS === 'ios' ? 'Settings › Farbeat › Notifications' : 'Settings › Apps › Farbeat › Notifications'}
      items={steps}
      numbered
      primaryLabel="Open Settings"
      onPrimary={() => void openAppSettings()}
      secondaryLabel="Not now"
      onSecondary={leave}
    />
  );
}
