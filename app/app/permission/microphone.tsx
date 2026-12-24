// Microphone explainer. Pre-ask (before the system dialog) or the denied/blocked variant.
import { useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Mic } from 'lucide-react-native';
import { PermissionScreen } from '../../src/components/PermissionScreen';
import { getPermission, openAppSettings, requestPermission } from '../../src/lib/permissions';
import { useTheme } from '../../src/theme/useTheme';

export default function MicrophonePermission() {
  const { c } = useTheme();
  const router = useRouter();
  const { denied } = useLocalSearchParams<{ denied?: string }>();
  const [isDenied, setIsDenied] = useState(denied === '1');
  const leave = () => { if (router.canGoBack()) router.back(); else router.replace('/'); };
  const grantedGoVoice = () => router.replace({ pathname: '/voice', params: { mic: 'granted' } });

  useEffect(() => {
    if (!isDenied) return;
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void getPermission('microphone').then((g) => { if (g === 'granted') grantedGoVoice(); });
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDenied]);

  const icon = <Mic size={56} color={c.primary} strokeWidth={2.2} />;
  if (isDenied) {
    return (
      <PermissionScreen
        illustration={icon}
        title="Microphone is off"
        body="Farbeat only listens while you record a morning voice for your person. You can turn it on in Settings whenever you like."
        cardTitle="Settings › Farbeat › Microphone"
        items={['Open Settings', 'Tap Farbeat', 'Turn on Microphone']}
        numbered
        primaryLabel="Open Settings"
        onPrimary={() => void openAppSettings()}
        secondaryLabel="Not now"
        onSecondary={leave}
      />
    );
  }
  return (
    <PermissionScreen
      illustration={icon}
      title="Your voice, first thing in the morning"
      body="To leave a morning voice, Farbeat needs to use your microphone. Next, your phone will ask you to allow it."
      cardTitle="Why we ask"
      items={['It records only while you make a morning voice', 'Your person hears it when they wake up', 'Nothing is recorded in the background']}
      primaryLabel="Continue"
      onPrimary={() => void requestPermission('microphone').then((s) => { if (s === 'granted') grantedGoVoice(); else setIsDenied(true); })}
      secondaryLabel={Platform.OS === 'ios' ? undefined : 'Not now'} // Apple: only one button before the phone's own question
      onSecondary={leave}
    />
  );
}
