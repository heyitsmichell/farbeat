// Android visit-day "paper plane" ongoing notification (ADR-020). Baseline: createCustomNotification (all Android versions)
// with a LinearProgressIndicator + plane glyph. Optional enhancement: native Android 16+ ProgressStyle via couple-widget-actions.
// iOS uses the Live Activity (VisitLiveActivity.tsx); everything here is a no-op on iOS.
import { Platform } from 'react-native';
import { Column, Text, LinearProgressIndicator } from '@expo/ui/jetpack-compose';
import { fillMaxWidth, height } from '@expo/ui/jetpack-compose/modifiers';
import { createCustomNotification } from 'expo-widgets';
import { cancelVisitLiveUpdate, postVisitLiveUpdate } from '../../modules/couple-widget-actions';

export type VisitNotificationProps = {
  partnerName: string;
  label: string;
  etaText: string;
  statusText: string;
  progress: number; // 0..1 (planeProgress)
  landed: boolean;
  landsText: string; // '' when landed
  initial: string;
  planeStep: number; // 0..20
};

const NOTIFICATION_ID = 'visit-day';

export const VisitNotification = createCustomNotification<VisitNotificationProps>('VisitNotification', (props, env) => {
  'widget';
  // Compose Text defaults to black, which vanished on the dark shade (R4-AND-02): colour from the system scheme.
  const dark = env?.colorScheme === 'dark';
  const strong = dark ? '#F4ECEF' : '#3B2A2F';
  const muted = dark ? '#B9AAB0' : '#7A6268';
  const rose = dark ? '#E0607F' : '#C2456A';
  const track = dark ? '#4A3D45' : '#F3DCE3';
  const pct = props.progress;
  const header = `${props.partnerName} · ${props.label}`;
  return {
    collapsed: (
      <Column>
        <Text color={muted} style={{ fontSize: 13 }}>{header}</Text>
        <Text color={strong} style={{ fontSize: 15, fontWeight: '600' }}>{props.statusText}</Text>
      </Column>
    ),
    expanded: (
      <Column>
        <Text color={muted} style={{ fontSize: 13 }}>{header}</Text>
        <Text color={strong} style={{ fontSize: 17, fontWeight: '600' }}>{props.statusText}</Text>
        {/* Full-width track so it reads as a bar, not a stray chip (R4-AND-03). */}
        {props.landed ? null : <LinearProgressIndicator progress={pct} color={rose} trackColor={track} modifiers={[fillMaxWidth(), height(6)]} />}
        {props.landed ? null : <Text color={muted} style={{ fontSize: 13 }}>{props.landsText}</Text>}
      </Column>
    ),
  };
});

const NATIVE_LIVE_UPDATE = process.env.EXPO_PUBLIC_ANDROID_LIVE_UPDATE === '1'; // feature flag (ADR-020)

/** Post or update the visit notification. Returns which surface was used. */
export async function updateVisitNotification(
  props: VisitNotificationProps,
  arrival: Date,
): Promise<'native' | 'custom' | 'none'> {
  if (Platform.OS !== 'android') return 'none';
  try {
    if (NATIVE_LIVE_UPDATE && postVisitLiveUpdate(props.progress, props.etaText, props.statusText, props.landsText)) {
      await VisitNotification.cancelAll().catch(() => {});
      return 'native';
    }
    await VisitNotification.post(props, {
      id: NOTIFICATION_ID, ongoing: true, alertOnlyOnce: true,
      title: `${props.partnerName} · ${props.label}`, text: props.statusText,
      timeoutAfter: Math.max(60_000, arrival.getTime() + 3_600_000 - Date.now()), // ends 1 h after arrival
      url: 'farbeat://visit', color: '#C2456A',
    });
    return 'custom';
  } catch (e) {
    console.warn('[visit-notification] failed', e);
    return 'none';
  }
}

export async function endVisitNotification() {
  if (Platform.OS !== 'android') return;
  cancelVisitLiveUpdate();
  try { await VisitNotification.cancelAll(); } catch { /* ignore */ }
}
